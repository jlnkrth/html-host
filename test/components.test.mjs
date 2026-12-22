import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

import { buildApp } from '../src/app.mjs';
import { hashPassword } from '../src/auth.mjs';
import { CLIENT_SHELL_CSS } from '../src/client-shell.mjs';
import {
  COMPONENT_NAMES,
  COMPONENTS_CSS,
  COMPONENTS_SCRIPT,
  componentFixture,
  injectComponents,
} from '../src/components/index.mjs';
import { GALLERY_ITEMS, copyText } from '../src/components/gallery.mjs';
import { componentLibraryPage } from '../src/templates.mjs';

const ORIGIN = 'https://reports.example';
const UPLOAD_PASSWORD = 'team upload password';
const OWNER_KEY = 'owner-key-for-component-tests';

async function createFixture(t) {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-components-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword('team admin password'),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    secureCookies: false,
    logger: false,
  });
  t.after(() => app.close());
  return app;
}

async function uploaderCookie(app) {
  const login = await app.inject({
    method: 'POST',
    url: '/upload/login',
    headers: { origin: ORIGIN },
    payload: { password: UPLOAD_PASSWORD },
  });
  return login.headers['set-cookie'].split(';', 1)[0];
}

function multipart(fields, html) {
  const boundary = '----host-components-boundary';
  const chunks = Object.entries(fields).map(([name, value]) => Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
  ));
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="index.html"\r\nContent-Type: text/html\r\n\r\n`,
  ));
  chunks.push(Buffer.from(html));
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { boundary, payload: Buffer.concat(chunks) };
}

/** The browser script's pure renderers, run without a document. */
function renderers() {
  const window = {};
  vm.runInNewContext(COMPONENTS_SCRIPT, { window });
  return window.HostComponents;
}

test('the shared stylesheet, script and fonts are public; the gallery is for signed-in uploaders', async (t) => {
  const app = await createFixture(t);

  const css = await app.inject({ method: 'GET', url: '/html/components.css?v=1' });
  assert.equal(css.statusCode, 200);
  assert.match(css.headers['content-type'], /^text\/css/);
  assert.equal(css.body, COMPONENTS_CSS);

  const script = await app.inject({ method: 'GET', url: '/html/components.js?v=1' });
  assert.equal(script.statusCode, 200);
  assert.match(script.headers['content-type'], /^text\/javascript/);
  assert.equal(script.body, COMPONENTS_SCRIPT);

  // Every font the stylesheet names is served, and nothing else is.
  const fonts = [...COMPONENTS_CSS.matchAll(/url\(\/html\/fonts\/([a-z-]+\.woff2)\)/g)].map((m) => m[1]);
  assert.equal(fonts.length, 4);
  for (const name of fonts) {
    const font = await app.inject({ method: 'GET', url: `/html/fonts/${name}` });
    assert.equal(font.statusCode, 200, name);
    assert.equal(font.headers['content-type'], 'font/woff2');
    assert.equal(font.rawPayload.subarray(0, 4).toString('latin1'), 'wOF2');
  }
  assert.equal((await app.inject({ method: 'GET', url: '/html/fonts/other.woff2' })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/html/fonts/..%2Fcomponents.css' })).statusCode, 404);

  // Signed out, the gallery shows the uploader's sign-in page and none of the demo data.
  const signedOut = await app.inject({ method: 'GET', url: '/html/components' });
  assert.equal(signedOut.statusCode, 200);
  assert.doesNotMatch(signedOut.body, /data-mc=/);
  assert.match(signedOut.body, /type="password"/);

  const gallery = await app.inject({ method: 'GET', url: '/html/components', headers: { cookie: await uploaderCookie(app) } });
  assert.equal(gallery.statusCode, 200);
  assert.match(gallery.headers['content-security-policy'], /script-src 'self' 'unsafe-inline'/);
  assert.match(gallery.headers['content-security-policy'], /font-src 'self'/);
  assert.match(gallery.body, /<link rel="stylesheet" href="\/html\/components\.css\?v=2">/);
  assert.match(gallery.body, /<script src="\/html\/components\.js\?v=2" defer><\/script>/);
  for (const name of COMPONENT_NAMES) {
    assert.ok(gallery.body.includes(`<section class="lib-item" id="${name}">`), name);
    assert.match(gallery.body, new RegExp(`<div data-mc="${name}"(?: id="lib-[a-z-]+")?><script type="application/json">`), name);
  }
});

test('the gallery has the client shell\'s sidebar: contents, the first component marked, shared files at the bottom', () => {
  const page = componentLibraryPage();
  assert.ok(page.includes(CLIENT_SHELL_CSS));
  const nav = page.match(/<nav class="host-client-shell mcs-slot lib-nav" id="lib-nav"[\s\S]*?<\/nav>/)[0];
  assert.match(nav, /<span class="mcs-client">Component library<\/span><span class="mcs-report">29 components<\/span>/);
  const links = [...nav.matchAll(/<a href="#([a-z-]+)" data-lib-sec="\1"( aria-current="true")?><span class="mcs-t">([^<]+)<\/span><\/a>/g)];
  assert.deepEqual(links.map((m) => m[1]), COMPONENT_NAMES);
  assert.deepEqual(links.map((m) => Boolean(m[2])), COMPONENT_NAMES.map((_, i) => i === 0));
  for (const [, id] of links) assert.ok(page.includes(`<section class="lib-item" id="${id}">`), id);
  assert.match(nav, /<div class="mcs-archive">\s*<p class="mcs-h">Shared files<\/p>/);
  assert.match(nav, /href="\/html\/components\.css\?v=2"[^>]*><span class="mcs-rt">Stylesheet<\/span>/);
  assert.match(nav, /href="\/html\/components\.js\?v=2"[^>]*><span class="mcs-rt">Script<\/span>/);
});

test('each gallery card is a name, a Copy button and the live component; Copy carries the rest', () => {
  const page = componentLibraryPage();
  assert.deepEqual(GALLERY_ITEMS.map((item) => item.id), COMPONENT_NAMES);
  for (const item of GALLERY_ITEMS) {
    const card = page.match(new RegExp(`<section class="lib-item" id="${item.id}">[\\s\\S]*?</section>`))[0];
    assert.ok(card.includes(`<div class="lib-item-head"><h2>${item.title}</h2><button type="button" class="lib-copy" data-lib-copy>Copy</button></div>`), item.id);
    assert.match(card, new RegExp(`<div class="lib-stage"><div data-mc="${item.id}"(?: id="lib-[a-z-]+")?>`), item.id);
    // Nothing else is shown: no markup block, no field table, no variant labels.
    assert.doesNotMatch(card, /<pre|<table class="lib|lib-variant|lib-lede/);
    // The clipboard text, as the hidden field holds it (HTML-escaped once).
    const held = card.match(/<textarea class="lib-copy-text" hidden readonly>([\s\S]*?)<\/textarea>/)[1]
      .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
    assert.equal(held, copyText(item));
    assert.ok(held.startsWith(`${item.title} (data-mc="${item.id}")\n${item.lede}\n`), item.id);
    assert.ok(held.includes(`<div data-mc="${item.id}"><script type="application/json">\n{`), item.id);
    assert.doesNotThrow(() => JSON.parse(held.match(/<script type="application\/json">\n([\s\S]*?)\n<\/script>/)[1]), item.id);
    for (const [name, what] of item.fields) assert.ok(held.includes(`- ${name}: ${what}`), `${item.id} ${name}`);
  }
  // The footer button is shown once, with both directions.
  assert.equal(page.match(/<div data-mc="section-nav">/g).length, 1);
  assert.doesNotMatch(page, /Next only/);
});

test('the gallery page: every data block parses, and its inline script compiles', () => {
  const page = componentLibraryPage();
  const blocks = [...page.matchAll(/<script type="application\/json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, COMPONENT_NAMES.length);
  for (const [, json] of blocks) assert.doesNotThrow(() => JSON.parse(json));
  for (const [, source] of page.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(source);
  // No credential or unresolved template content rides along with the report data.
  const plaintext = page.replace(/data:[^,]+;base64,[A-Za-z0-9+/=]+/g, '');
  assert.doesNotMatch(plaintext, /Bearer\s+[a-zA-Z0-9_-]{20,}|sk-ant-|ghp_|\$\{|undefined<|TBD/);
});

test('a served page that uses a component gets the stylesheet and the script, once', async (t) => {
  const withComponent = '<title>t</title><div data-mc="section-nav"><script type="application/json">{"next":{"href":"#a","title":"A"}}</script></div>';
  const injected = injectComponents(withComponent);
  assert.match(injected, /<head><link rel="stylesheet" href="\/html\/components\.css\?v=2" data-host-components-style>/);
  assert.match(injected, /<script src="\/html\/components\.js\?v=2" defer data-host-components><\/script><\/body>/);
  assert.equal(injectComponents(injected), injected);

  // A page without a component is left as it is; one that links the files keeps its own tags.
  const plain = '<!doctype html><html><head><title>t</title></head><body><p data-mcx="1">x</p></body></html>';
  assert.equal(injectComponents(plain), plain);
  const own = '<!doctype html><html><head><link rel="stylesheet" href="https://reports.example/html/components.css"></head>'
    + '<body><div data-mc="trend-table"></div><script src="https://reports.example/html/components.js"></script></body></html>';
  assert.equal(injectComponents(own), own);

  const app = await createFixture(t);
  const send = async (slug, html) => {
    const { boundary, payload } = multipart({ slug }, html);
    const response = await app.inject({
      method: 'POST',
      url: '/upload/api',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'x-upload-password': UPLOAD_PASSWORD,
        'x-owner-key': OWNER_KEY,
      },
      payload,
    });
    assert.equal(response.statusCode, 201, response.body);
  };
  await send('with-component', withComponent);
  await send('without-component', plain);
  const served = await app.inject({ method: 'GET', url: '/reports/with-component/' });
  assert.equal(served.body.match(/data-host-components-style/g).length, 1);
  assert.equal(served.body.match(/data-host-components>/g).length, 1);
  assert.doesNotMatch((await app.inject({ method: 'GET', url: '/reports/without-component/' })).body, /html\/components\./);
});

test('sparklines keep the weekly client review\'s geometry', () => {
  const { render } = renderers();
  const card = (name) => componentFixture('spark-cards').cards.find((c) => c.name === name).series;
  assert.equal(
    render.sparkArea(card('Kindred'), { w: 120, h: 28, pad: 2 }),
    'M2.0,26 L2.0,13.5 L18.6,16.8 L35.1,10.5 L51.7,8.5 L68.3,11.5 L84.9,5.9 L101.4,26.0 L118.0,2.0 L118.0,26 Z',
  );
  assert.equal(
    render.sparkArea(card('Stackly'), { w: 120, h: 28, pad: 2 }),
    'M2.0,26 L2.0,12.0 L18.6,10.9 L35.1,5.6 L51.7,2.0 L68.3,10.5 L84.9,19.5 L101.4,22.2 L118.0,26.0 L118.0,26 Z',
  );
  const row = (name) => componentFixture('trend-table').rows.find((r) => r.client === name).series;
  assert.equal(
    render.sparkArea(row('Gridworks'), { w: 132, h: 32, pad: 3 }),
    'M3.0,29 L3.0,3.0 L21.0,4.3 L39.0,3.6 L57.0,5.5 L75.0,13.2 L93.0,21.1 L111.0,25.5 L129.0,29.0 L129.0,29 Z',
  );
  assert.equal(
    render.sparkArea(row('Brightside'), { w: 132, h: 32, pad: 3 }),
    'M3.0,29 L3.0,25.9 L21.0,29.0 L39.0,15.6 L57.0,18.7 L75.0,9.1 L93.0,3.0 L111.0,12.2 L129.0,9.3 L129.0,29 Z',
  );
  // Green when the series ends at or above its start, red otherwise; a flat series still draws.
  assert.match(render.sparkline([1, 2, 3]), /stroke="#12793a"/);
  assert.match(render.sparkline([3, 2, 1]), /stroke="#c03328"/);
  assert.match(render.sparkline([5, 5, 5], { w: 120, h: 28, pad: 2 }), /cy="14\.0"/);
  assert.equal(render.sparkline([]), '');
});

test('the bar chart keeps the relaunch audit\'s geometry', () => {
  const { render } = renderers();
  const data = componentFixture('bar-chart-card');
  const svg = render.barChartSvg(data, 760);
  const bars = [...svg.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+" rx="1.5" fill="#8530c4" opacity="([\d.]+)"><title>([^<]+)</g)];
  assert.equal(bars.length, data.series.length);
  // Bar positions at this width: Nov 6, Nov 20 and the relaunch day.
  assert.deepEqual(bars[0].slice(1, 5), ['37.4', '14.5', '0.4', '2026-11-06: 38 impressions']);
  assert.deepEqual(bars[14].slice(1, 4), ['336.4', '14.5', '0.8']);
  assert.deepEqual(bars[28].slice(1, 5), ['635.4', '14.5', '1', '2026-12-04: 34 impressions']);
  assert.deepEqual([...new Set(bars.map((b) => b[3]))], ['0.4', '0.8', '1']);
  // Axis, weekly date labels, the marker and both averages.
  assert.deepEqual([...svg.matchAll(/text-anchor="end" font-size="11" fill="#667085">(\d+)</g)].map((m) => m[1]), ['0', '25', '50', '75', '100']);
  assert.deepEqual([...svg.matchAll(/text-anchor="middle" font-size="11" fill="#667085">([^<]+)</g)].map((m) => m[1]), ['Nov 6', 'Nov 13', 'Nov 20', 'Nov 27', 'Dec 4']);
  assert.match(svg, /<line x1="631\.93[\d]*" x2="631\.93[\d]*" y1="12" y2="204" stroke="#667085" stroke-dasharray="3 3"\/>/);
  assert.match(svg, />Relaunch<\/text>/);
  assert.match(svg, /<line x1="332\.96[\d]*" x2="629\.93[\d]*"[^>]*stroke="#434a59"[^>]*\/><text[^>]*fill="#434a59">71<\/text>/);
  assert.match(svg, /<line x1="633\.93[\d]*" x2="696"[^>]*stroke="#c03328"[^>]*\/><text x="702"[^>]*fill="#c03328">31 a day<\/text>/);
  // Narrow charts keep one date label in fourteen.
  assert.equal([...render.barChartSvg(data, 400).matchAll(/text-anchor="middle"/g)].length, 3);
});

test('the line chart keeps the weekly report\'s geometry, in the library\'s colours', () => {
  const { render } = renderers();
  const data = componentFixture('line-chart-card');
  // The size and positions of the chart this component came from (1082 x 370, last week selected).
  const svg = render.lineChartSvg(data, 1082, 370, 15);
  assert.match(svg, /^<svg viewBox="0 0 1082 370" font-family="Geist, sans-serif" role="img" aria-label="Organic clicks by week, Aug 17 – 23 to Nov 30 – Dec 6">/);
  assert.match(svg, /<rect x="1024\.4666666666667" y="26" width="41\.5333333333333" height="280" rx="6" fill="rgba\(58,134,240,0\.12\)" opacity="\.55"\/>/);
  assert.deepEqual(
    [...svg.matchAll(/<line x1="52" x2="1058" y1="([\d.]+)" y2="\1" stroke="#eef0f3"\/><text x="44" y="[\d.]+" text-anchor="end">(\d+)</g)].map((m) => `${m[2]}@${m[1]}`),
    ['200@238', '400@170', '600@102', '800@34'],
  );
  assert.match(svg, /<text x="44" y="310" text-anchor="end">0<\/text>/);
  assert.match(svg, /<line x1="52" x2="1058" y1="306" y2="306" stroke="#e3e6eb"\/>/);
  assert.match(svg, /<text x="52" y="323" text-anchor="middle">Aug 17<\/text><text x="119\.06666666666666" y="323" text-anchor="middle">Aug 24<\/text>/);
  // Eight weeks had posts; the selected week's pill is filled and its value is written on the chart.
  const pills = [...svg.matchAll(/height="22" rx="11" fill="([^"]+)" stroke="[^"]+"\/><text[^>]*fill="([^"]+)">(\d+)</g)];
  assert.deepEqual(pills.map((m) => m[3]), ['2', '1', '4', '2', '3', '1', '5', '2']);
  assert.deepEqual(pills.at(-1).slice(1, 3), ['#8530c4', '#ffffff']);
  assert.deepEqual(pills[0].slice(1, 3), ['rgba(133,48,196,0.1)', '#131722']);
  assert.match(svg, /<circle cx="1058" cy="117\.9[78]\d*" r="5\.5" fill="#3a86f0" stroke="#ffffff" stroke-width="2\.5"\/>/);
  assert.match(svg, /<text x="1058" y="105\.9[78]\d*" text-anchor="middle" font-size="12" font-weight="600" fill="#131722">553<\/text>/);
  assert.equal([...svg.matchAll(/<rect class="mc-hit" data-i="(\d+)"/g)].length, 16);
  assert.match(svg, />POSTS<\/text>/);

  // Another week selected: the band and the value move there. Narrow: every second date, the short lane label.
  const first = render.lineChartSvg(data, 1082, 370, 0);
  assert.match(first, /<rect x="44" y="26" width="41\.53333333333333" height="280" rx="6"/);
  assert.match(first, />612<\/text><rect class="mc-hit"/);
  const narrow = render.lineChartSvg(data, 400, 320);
  assert.equal([...narrow.matchAll(/text-anchor="middle">[A-Z][a-z]{2} \d+</g)].length, 8);
  assert.match(narrow, />NEW<\/text>/);

  // A note draws a dashed line with its label; without counts there is no lane.
  const noted = render.lineChartSvg({ points: [{ label: 'a', value: 5 }, { label: 'b', value: 8, note: 'Google spam update' }] }, 800, 370);
  assert.match(noted, /stroke="#c27400" stroke-width="1\.5" stroke-dasharray="4 4"\/><text[^>]*>Google spam update<\/text>/);
  assert.doesNotMatch(noted, /rx="11"/);
  // The axis: about four round steps, topped just above the highest value.
  assert.deepEqual({ ...render.niceScale(390) }, { max: 500, ticks: 5 });
  assert.deepEqual({ ...render.niceScale(1790) }, { max: 2000, ticks: 4 });
  assert.equal(render.lineChartSvg({ points: [] }, 800, 370), '');
});

test('the client bar chart keeps the weekly client review\'s geometry', () => {
  const { render } = renderers();
  const data = componentFixture('client-bar-chart');
  const svg = render.clientBarsSvg(data);
  assert.match(svg, /^<svg viewBox="0 0 788 208"/);
  assert.deepEqual(
    [...svg.matchAll(/<line x1="([\d.]+)" y1="8" x2="[\d.]+" y2="188" stroke="(#[0-9a-f]+)"\/><text[^>]*>([^<]+)</g)].map((m) => `${m[1]} ${m[3]} ${m[2]}`),
    ['225.5 -40% #eef0f3', '338.9 -20% #eef0f3', '452.4 0% #c4c9d2', '565.8 +20% #eef0f3', '679.2 +40% #eef0f3'],
  );
  const bar = (name) => svg.match(new RegExp(`<rect x="([\\d.]+)" y="(\\d+)" width="([\\d.]+)" height="14" rx="3" fill="([^"]+)" data-client="${name}" class="mc-bw-bar"><title>([^<]+)</title></rect><text x="([\\d.]+)"[^>]*>([^<]+)<`)).slice(1);
  assert.deepEqual(bar('Kindred'), ['452.4', '12', '275.6', 'rgba(18,121,58,.55)', 'Kindred: blog clicks +48.6%', '733.0', '+48.6%']);
  assert.deepEqual(bar('Stackly'), ['321.4', '144', '131.0', 'rgba(192,51,40,.5)', 'Stackly: blog clicks −23.1%', '457.4', '−23.1%']);
  assert.deepEqual(bar('Gridworks'), ['200.0', '166', '252.4', 'rgba(192,51,40,.5)', 'Gridworks Cloud: blog clicks −44.5%', '457.4', '−44.5%']);
  // Every card of the spark-cards demo opens a client this chart has, with the same change and the same two weeks.
  for (const c of componentFixture('spark-cards').cards) {
    const client = data.clients.find((x) => x.name === c.client);
    assert.deepEqual([c.series.at(-1), c.series.at(-2)], [client.now, client.prev], c.client);
    assert.equal(c.value, `${client.pct < 0 ? '−' : '+'}${Math.abs(client.pct).toFixed(1)}%`, c.client);
  }

  // The Brightside breakdown: 17 articles and a remainder that add up to the client's change, on an axis from -10 to +50.
  const brightside = data.clients.find((c) => c.name === 'Brightside');
  const deltas = brightside.rows.map((r) => r.now - r.prev);
  assert.equal(brightside.rows.length, 17);
  assert.equal(deltas.reduce((a, b) => a + b, 0) + brightside.other.delta, brightside.now - brightside.prev);
  const scale = render.drillScale(
    [{ v: brightside.now - brightside.prev, lw: 110 }, ...deltas.map((v) => ({ v, lw: 60 })), { v: brightside.other.delta, lw: 110 }],
    250,
  );
  assert.deepEqual([...scale.ticks], [-10, 0, 10, 20, 30, 40, 50]);
  // Every value label ends inside the 788-wide chart.
  for (const [i, r] of scale.rows.entries()) assert.ok(r.vx + (i === 0 ? 110 : 60) <= 780 + 1e-6, `row ${i}`);
});

test('the page breakdown names the largest movers per metric and keeps the rows adding up', () => {
  const { render } = renderers();
  const data = componentFixture('page-bar-chart');
  assert.deepEqual(data.metrics.map((m) => m.label), ['Impressions', 'Clicks']);

  // Clicks: the same rows the weekly client review shows for Brightside.
  const clicks = render.pageBreakdown(data.pages, 'clicks');
  assert.deepEqual([clicks.now, clicks.prev], [294, 241]);
  assert.deepEqual(clicks.rows.map((r) => `${r.label.slice(0, 22)} ${r.prev}>${r.now}`), [
    'abandoned-cart-email-t 6>27', 'plain-text-vs-html-ema 0>16', 'welcome-email-sequence 21>33', 'product-launch-email-t 0>11',
    'newsletter-name-ideas 12>22', 're-engagement-email-ex 5>13', 'double-opt-in-explaine 2>9', 'best-time-to-send-emai 19>24',
    'birthday-email-ideas 2>7', 'unsubscribe-page-examp 1>6', 'email-copywriting-form 7>3', 'email-ab-testing-guide 9>4',
    'email-preheader-text-t 15>9', 'email-footer-design 13>6', 'drip-campaign-examples 16>8', 'holiday-email-calendar 14>5',
    'email-list-cleaning-gu 27>15',
  ]);
  assert.deepEqual({ ...clicks.other }, { delta: 4, count: 13, up: 5, down: 4 });
  const reviewed = componentFixture('client-bar-chart').clients.find((c) => c.name === data.client.name);
  assert.deepEqual([reviewed.now, reviewed.prev, reviewed.other], [clicks.now, clicks.prev, { ...clicks.other }]);
  assert.deepEqual(reviewed.rows, clicks.rows.map((r) => ({ url: r.url, label: r.label, now: r.now, prev: r.prev })));

  // Impressions: other pages lead, and the rows still add up to the total change.
  const impressions = render.pageBreakdown(data.pages, 'impressions');
  assert.equal(impressions.rows.length, 17);
  assert.equal(impressions.rows[0].label, 'email-segmentation-ideas');                 // +385: 1,505 to 1,890
  assert.equal(impressions.rows[1].label, 'plain-text-vs-html-email');                 // +318: 254 to 572
  assert.equal(
    impressions.rows.reduce((t, r) => t + r.now - r.prev, 0) + impressions.other.delta,
    impressions.now - impressions.prev,
  );
  assert.equal(impressions.rows.length + impressions.other.count, data.pages.length);
  assert.notDeepEqual(impressions.rows.map((r) => r.label), clicks.rows.map((r) => r.label));

  // A falling total leads with the losses; few movers need no remainder row; given totals set the remainder.
  const pages = [
    { url: 'https://x.test/a', label: 'a', clicks: [1, 9] },
    { url: 'https://x.test/b', label: 'b', clicks: [6, 2] },
    { url: 'https://x.test/c', label: 'c', clicks: [3, 3] },
    { url: 'https://x.test/d', label: 'd', clicks: [0, 0] },
  ];
  const falling = render.pageBreakdown(pages, 'clicks');
  assert.deepEqual(falling.rows.map((r) => r.label), ['a', 'b']);
  assert.deepEqual({ ...falling.other }, { delta: 0, count: 1, up: 0, down: 0 });
  assert.equal(render.pageBreakdown(pages.slice(0, 2), 'clicks').other, null);
  assert.deepEqual({ ...render.pageBreakdown(pages.slice(0, 2), 'clicks', 18, [20, 11]).other }, { delta: 13, count: 0, up: 0, down: 0 });
  // Two movers fit two rows; a third pushes all but the largest into the remainder row.
  assert.deepEqual(render.pageBreakdown(pages, 'clicks', 2).rows.map((r) => r.label), ['a', 'b']);
  const third = [...pages, { url: 'https://x.test/e', label: 'e', clicks: [5, 4] }];
  assert.deepEqual(render.pageBreakdown(third, 'clicks', 2).rows.map((r) => r.label), ['a']);
  assert.deepEqual({ ...render.pageBreakdown(third, 'clicks', 2).other }, { delta: 5, count: 3, up: 2, down: 0 });
  assert.equal(JSON.stringify(render.pageBreakdown([], 'clicks')), '{"now":0,"prev":0,"rows":[],"others":[],"other":null}');

  // The pages behind the "Other" row, for its list: every page not named, as given in the data.
  assert.equal(clicks.others.length, 13);
  assert.ok(clicks.others.every((p) => data.pages.includes(p) && !clicks.rows.some((r) => r.url === p.url)));
  const byClicks = render.sortPages(clicks.others, 'clicks');
  assert.deepEqual(byClicks.slice(0, 3).map((p) => `${p.label} ${p.clicks[1]}>${p.clicks[0]}`), [
    'thank-you-email-templates 1>5', 'newsletter-signup-form-examples 0>4', 'email-subject-line-examples 44>41',
  ]);
  assert.equal(render.sortPages(clicks.others, 'clicks', 'up').length, 5);
  assert.equal(render.sortPages(clicks.others, 'clicks', 'down').length, 4);
  assert.ok(render.sortPages(clicks.others, 'clicks', 'down').every((p) => p.clicks[0] < p.clicks[1]));
  // Sorted by another metric, the same pages come in another order.
  assert.equal(render.sortPages(clicks.others, 'impressions')[0].label, 'email-segmentation-ideas');   // +385 impressions
  assert.equal(render.sortPages(clicks.others, 'impressions').length, 13);
});

test('share bars: largest group first, bars against the largest, shares of the total', () => {
  const { render } = renderers();
  const data = componentFixture('share-bars');
  const s = render.shareRows(data);
  assert.equal(s.total, 629);
  assert.equal(s.rows.length, data.items.length);
  assert.deepEqual(s.rows.slice(0, 4).map((r) => `${r.label} ${r.value} ${r.pct} ${r.width}`), [
    'Blog 208 33% 100', 'Homepage & About 143 23% 68.8', 'Guides 84 13% 40.4', 'Templates 61 10% 29.3',
  ]);
  // A small group keeps a visible stub and never rounds to 0%; an empty one has no bar.
  const small = s.rows.find((r) => r.label === 'Community');
  assert.deepEqual([small.pct, small.width], ['<1%', 2.5]);
  const empty = s.rows.find((r) => r.label === 'Status page');
  assert.deepEqual([empty.pct, empty.width], ['0%', 0]);
  // Colours follow the order given, not the sorted order, so a group keeps its colour between weeks.
  assert.equal(s.rows.find((r) => r.label === 'Guides').color, 'visits');
  assert.equal(render.shareRows({ items: [{ label: 'a', value: 1, color: '#123456' }] }).rows[0].color, '#123456');
  // sort: false keeps the order given; no items and all-zero items draw nothing odd.
  assert.deepEqual(render.shareRows({ ...data, sort: false }).rows.map((r) => r.label).slice(0, 2), ['Guides', 'Pricing']);
  assert.equal(JSON.stringify(render.shareRows({})), '{"total":0,"rows":[]}');
  assert.deepEqual(render.shareRows({ items: [{ label: 'a', value: 0 }] }).rows.map((r) => `${r.pct} ${r.width}`), ['0% 0']);
});

test('task table: counts follow the viewer\'s ticks, and a description is shown as written', () => {
  const { render } = renderers();
  const data = componentFixture('task-table');
  const plain = (v) => JSON.parse(JSON.stringify(v));
  // As built: 4 of 9 done, both groups started.
  assert.deepEqual(plain(render.taskSummary(data.groups)), {
    total: 9, done: 4, open: 5,
    groups: [{ total: 4, done: 2, state: 'started' }, { total: 5, done: 2, state: 'started' }],
  });
  // A viewer ticks the two open website tasks and unticks one SEO task.
  const ticks = { 'web-103': true, 'web-104': true, 'seo-201': false };
  assert.deepEqual(plain(render.taskSummary(data.groups, ticks)), {
    total: 9, done: 5, open: 4,
    groups: [{ total: 4, done: 4, state: 'done' }, { total: 5, done: 1, state: 'started' }],
  });
  assert.equal(render.taskSummary([{ tasks: [{ title: 'a' }, { title: 'b' }] }], { '0-1': true }).groups[0].done, 1);
  assert.equal(render.taskSummary([{ tasks: [{ title: 'a' }] }]).groups[0].state, 'open');
  // Every task has a unique id (ticks are stored by it) and an owner.
  const ids = data.groups.flatMap((g) => g.tasks.map((t) => t.id));
  assert.equal(new Set(ids).size, 9);
  assert.ok(data.groups.every((g) => g.tasks.every((t) => t.owner && t.title)));

  // Team and impact columns: the four standard teams have set colours, impact fills one to three bars.
  assert.deepEqual(data.columns.map((c) => c.key), ['team', 'impact', 'owner', 'due']);
  const seen = [];
  assert.deepEqual(['Strategy', 'Engineering', 'Content', 'Client'].map((t) => render.teamColor(t, null, seen)), ['ctr', 'clicks', 'impr', 'pos']);
  assert.equal(render.teamColor('content', { Content: '#ff0000' }, seen), '#ff0000');
  // "Content Team" is the Content team; the Type chip takes the group's colour, else its team colour.
  assert.equal(render.teamColor('Content Team', null, seen), 'impr');
  assert.equal(render.taskTypeChip({ title: 'Content Team' }, null, seen), '<span class="mc-task-type" style="--mc-c:var(--mc-impr)"><i></i>Content Team</span>');
  assert.equal(render.taskTypeChip({ title: 'A & B', color: '#123456' }, null, seen), '<span class="mc-task-type" style="--mc-c:#123456"><i></i>A &amp; B</span>');
  assert.deepEqual(['Design', 'Paid', 'Design'].map((t) => render.teamColor(t, null, seen)), ['visits', 'impr', 'visits']);
  assert.deepEqual(['Very low', 'Low', 'Medium', 'High', 'Very high', 'high', 2, 9, '', 'soon'].map((v) => render.impactLevel(v)), [1, 1, 2, 3, 3, 3, 2, 3, 0, 0]);
  const teams = new Set(data.groups.flatMap((g) => g.tasks.map((t) => t.team)));
  assert.deepEqual([...teams].sort(), ['Client', 'Content', 'Engineering', 'Strategy']);
  assert.ok(data.groups.every((g) => g.tasks.every((t) => render.impactLevel(t.impact) > 0)));

  // Owner avatars: two initials, and a colour that is the same every time for the same name.
  assert.deepEqual(['Mara Ellison', 'Theo Okafor', 'Rosa Maria Delgado', 'Sol', ' ada ', ''].map((n) => render.personInitials(n)), ['ME', 'TO', 'RD', 'S', 'A', '']);
  const owners = [...new Set(data.groups.flatMap((g) => g.tasks.map((t) => t.owner)))];
  assert.deepEqual(owners, ['Mara Ellison', 'Theo Okafor', 'Priya Raman']);
  for (const name of owners) assert.equal(render.personColor(name), render.personColor(` ${name.toUpperCase()} `), name);
  assert.equal(new Set(owners.map((n) => render.personColor(n))).size, 3, 'the three owners in the demo differ in colour');

  // Descriptions: headings, bullets, paragraphs and links; markup in the text stays text.
  assert.equal(
    render.richText('First line\nsame paragraph\n\n# To do\n- one <b>\n- see https://example.com/a?b=1&c=2.\n\nLast.'),
    '<p>First line<br>same paragraph</p><p class="mc-rt-h">To do</p><ul class="mc-pts"><li>one &lt;b&gt;</li>'
      + '<li>see <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener">https://example.com/a?b=1&amp;c=2</a>.</li></ul><p>Last.</p>',
  );
  assert.equal(render.richText(''), '');
  assert.equal(render.richText('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  const tracking = data.groups[0].tasks.find((t) => t.title === 'Add ad tracking to the website');
  assert.match(render.richText(tracking.description), /paste into the &lt;head&gt; of every page\.<\/li><\/ul>$/);
});

test('task table: one card with the tabs in its head and one table for every task', () => {
  // Title and tabs share the card head, tabs at the right like the other tables; the table is the shared one.
  assert.match(COMPONENTS_SCRIPT, /<div class="mc-card mc-task-card"><div class="mc-card-head mc-art-head"><h4>/);
  assert.doesNotMatch(COMPONENTS_SCRIPT + COMPONENTS_CSS, /mc-task-tabs/);
  // Open comes first and is the tab it opens on; All is last.
  assert.match(COMPONENTS_SCRIPT, /var tabs = \[\['open', L\('open', 'Open'\), sum\.open\], \['done', L\('done', 'Done'\), sum\.done\], \['all', L\('all', 'All'\), sum\.total\]\];/);
  assert.match(COMPONENTS_SCRIPT, /var filter = d\.show === 'done' \|\| d\.show === 'all' \? d\.show : 'open'/);
  assert.match(COMPONENTS_SCRIPT, /tableBox\(d\.maxHeight\) \+ '<table class="mc-table mc-tasks">/);
  // No card per group, no group heads, no outside heading or tabs.
  assert.doesNotMatch(COMPONENTS_SCRIPT, /mc-task-group|mc-task-ghead|mc-task-count|mc-task-flat|d\.flat/);
  assert.doesNotMatch(COMPONENTS_CSS, /mc-task-group|mc-task-ghead|mc-task-count|mc-task-flat|mc-tasks-wrap/);
  // A tab hides rows instead of dropping them, and the columns are locked from the full table.
  assert.match(COMPONENTS_SCRIPT, /'<tr data-task="' \+ esc\(r\.id\) \+ '"' \+ \(done \? ' class="mc-task-done"' : ''\) \+ \(on \? '' : ' hidden'\)/);
  assert.match(COMPONENTS_SCRIPT, /lockColumns\(table, \[\]\.slice\.call\(table\.querySelectorAll\('tbody tr\[data-task\]'\)\)\)/);
  // Groups stay in the data: their title is the chip in the Type column; a plain d.tasks list has none.
  assert.match(COMPONENTS_SCRIPT, /groups = d\.groups \|\| \(d\.tasks \? \[\{ tasks: d\.tasks \}\] : \[\]\)/);
  assert.match(COMPONENTS_SCRIPT, /var typed = d\.groupColumn !== false && groups\.some\(/);
  const data = componentFixture('task-table');
  assert.deepEqual(data.groups.map((g) => g.title), ['Website', 'SEO']);
});

test('article table: clicks, change and average come from the weekly series; headers sort', () => {
  const { render } = renderers();
  const data = componentFixture('article-table');
  const rows = render.articleRows(data);
  assert.equal(rows.length, 12);
  const row = (label) => { const r = rows.find((x) => x.label === label); return `${r.clicks} | ${r.wowText} | ${r.avgText} | ${r.impressions} | ${r.ctrText} | ${r.positionText}`; };
  assert.equal(row('email-subject-line-examples'), '41 | −6.8% | 47.0 | 1056 | 3.88% | 13.1');
  assert.equal(row('abandoned-cart-email-templates'), '27 | +350.0% | 6.1 | 959 | 2.82% | 6.5');
  assert.equal(row('plain-text-vs-html-email'), '16 | New | 2.0 | 572 | 2.80% | 5.4');   // no clicks the week before
  assert.equal(row('drip-campaign-examples'), '8 | −50.0% | 14.8 | 148 | 5.41% | 11.7');
  // This week and last week are the same numbers the page breakdown chart shows for these articles.
  const pages = componentFixture('page-bar-chart').pages;
  for (const r of data.rows) {
    const page = pages.find((p) => p.url === r.url);
    assert.deepEqual(r.series.slice(-2).reverse(), page.clicks, r.label);
  }
  // Sorting: largest first, position best first, and a missing value goes last either way.
  const labels = (list) => list.map((r) => r.label.slice(0, 12));
  assert.deepEqual(labels(render.sortArticles(rows, 'clicks', false)).slice(0, 3), ['email-subjec', 'welcome-emai', 'abandoned-ca']);
  assert.deepEqual(labels(render.sortArticles(rows, 'position', true)).slice(0, 2), ['plain-text-v', 'email-prehea']);   // both 5.4: more clicks first
  assert.deepEqual(labels(render.sortArticles(rows, 'wow', false)).slice(0, 3), ['plain-text-v', 'product-laun', 'abandoned-ca']);
  assert.equal(render.sortArticles(rows, 'impressions', false)[0].label, 'email-subject-line-examples');
  const gaps = render.articleRows({ rows: [{ label: 'a', series: [4, 2], impressions: 50 }, { label: 'b', series: [0, 0] }, { label: 'c', clicks: 9 }] });
  assert.deepEqual(gaps.map((r) => `${r.wowText} ${r.ctrText} ${r.positionText} ${r.avgText}`), ['−50.0% 4.00% – 3.0', '+0.0% – – 0.0', '– – – 9.0']);
  assert.deepEqual(render.sortArticles(gaps, 'position', true).map((r) => r.label), ['c', 'a', 'b']);

  // Tabs: up is a rise on last week (a first click counts), down a fall; no change or no week before is in neither.
  const up = render.filterArticles(rows, 'up'), down = render.filterArticles(rows, 'down');
  assert.ok(up.some((r) => r.label === 'plain-text-vs-html-email') && up.some((r) => r.label === 'abandoned-cart-email-templates'));
  assert.ok(down.some((r) => r.label === 'email-subject-line-examples') && down.some((r) => r.label === 'drip-campaign-examples'));
  assert.ok(up.every((r) => r.wow > 0) && down.every((r) => r.wow < 0) && up.length + down.length <= rows.length);
  assert.equal(render.filterArticles(rows, 'all').length, 12);
  assert.deepEqual(['up', 'down', 'all'].map((k) => render.filterArticles(gaps, k).map((r) => r.label).join('')), ['', 'a', 'abc']);

  // Both tables can scroll inside a maximum height with the header kept in view.
  assert.equal(data.maxHeight, 380);
  assert.equal(componentFixture('trend-table').maxHeight, 420);
  assert.match(COMPONENTS_CSS, /\.mc-scroll thead th\{position:sticky;top:0;/);
});

test('kpi row: values are formatted, and a change reads good or bad the right way round', () => {
  const { render } = renderers();
  const view = (it) => { const v = render.kpiView(it); return `${v.value} | ${v.change} ${v.tone}`; };
  assert.deepEqual([
    { value: 77975, change: '+26.0%' },
    { value: '9.8', change: '−0.4', lowerIsBetter: true },
    { value: '9.8', change: '+1.2', lowerIsBetter: true },
    { value: 12, change: '-3' },
    { value: 5, change: '0.0%' },
    { value: '#1' },
  ].map(view), ['77,975 | +26.0% up', '9.8 | −0.4 up', '9.8 | +1.2 down', '12 | -3 down', '5 | 0.0% flat', '#1 |  flat']);
  // The demo is the standard set of four, each with eight weeks behind it.
  const data = componentFixture('kpi-row');
  assert.deepEqual(data.items.map((it) => `${it.label}: ${render.kpiView(it).value} ${it.change} ${render.kpiView(it).tone}`), [
    'Clicks: 3,554 +2.1% up', 'Impressions: 121,440 +23.0% up', 'Average position: 9.4 −0.6 up', 'Key conversions: 214 −18.3% down',
  ]);
  assert.ok(data.items.every((it) => it.series.length === 8 && String(it.series.at(-1)) === String(it.value)));
  // Site clicks for the last two weeks are the ones the client trend table shows for Brightside.
  const brightside = componentFixture('trend-table').rows.find((r) => r.client === 'Brightside');
  assert.deepEqual(data.items[0].series.slice(-2), brightside.series.slice(-2));
  assert.equal(data.items[0].change, brightside.wow);
  // A trend line keeps its direction colour unless the tile fixes one; lower-is-better is drawn upside down.
  assert.match(render.sparkline([3, 2, 1]), /stroke="#c03328"/);
  assert.match(render.sparkline([3, 2, 1], { color: 'clicks' }), /stroke="#3a86f0"/);
  const worse = render.sparkline([2, 12], { invert: true, label: 'Position' });
  assert.match(worse, /stroke="#c03328"/);                       // position 2 to 12: worse, so red
  assert.match(worse, /<circle cx="118\.0" cy="26\.0"/);          // and the line ends at the bottom
  assert.match(worse, /aria-label="Position: 2, 12"/);           // read out with its real values
  assert.match(render.sparkline([12, 2], { invert: true }), /stroke="#12793a"/);
});

test('milestones: the predefined types write their own title and badge', () => {
  const { render } = renderers();
  const view = (it) => { const v = render.milestoneView(it); return `${v.badge} | ${v.title} | ${v.color} ${v.icon}`; };
  assert.deepEqual([
    { type: 'page-one', value: 25 },
    { type: 'page-one', value: 1 },
    { type: 'top-three', value: 8 },
    { type: 'position-one', keyword: 'launch checklist' },
    { type: 'position-one', value: 2 },
    { type: 'clicks', value: 1250 },
    { type: 'clicks', value: 40000, period: 'a month' },
    { type: 'streak', value: 3 },
    { type: 'articles', value: 1 },
    { type: 'custom', title: 'First demo request from search' },
    { type: 'not-a-type', title: 'Something else', badge: 7, color: 'demos', icon: 'flag' },
  ].map(view), [
    '25 | 25 keywords on page 1 | impr flag',
    '1 | 1 keyword on page 1 | impr flag',
    '8 | 8 keywords in the top 3 | ctr medal',
    '#1 | #1 for “launch checklist” | tip trophy',
    '2 | 2 keywords at position 1 | tip trophy',
    '1.3k | 1,250 clicks in a week | clicks trend',
    '40k | 40,000 clicks in a month | clicks trend',
    '3 | 3 week growth streak | pos flame',
    '1 | 1 article published | visits pen',
    ' | First demo request from search | ink-3 star',
    '7 | Something else | demos flag',
  ]);
  // The demo: Northwind's two first places, its page-1 count and the posts that went live, with a note each.
  const data = componentFixture('milestones');
  assert.deepEqual(data.items.map((it) => render.milestoneView(it).title), [
    '#1 for “product launch checklist”', '#1 for “launch plan template”', '5 keywords on page 1', '3 articles published',
  ]);
  assert.ok(data.items.every((it) => it.note));
  // Those numbers come from the keyword plan the keyword table shows.
  const plan = componentFixture('keyword-table').rows;
  assert.equal(plan.filter((r) => r.results.some((x) => x.us)).length, 5);
  assert.deepEqual(plan.filter((r) => r.badge).map((r) => r.keyword).sort(), ['launch plan template', 'product launch checklist']);
});

test('the copy block scrolls inside a maximum height, and a page may give its text as plain text', () => {
  // The box has a default maximum height and scrolls inside it; wrapping is a class on the text.
  assert.match(COMPONENTS_CSS, /\.mc-copy pre\{[^}]*max-height:320px;overflow:auto;/);
  assert.match(COMPONENTS_CSS, /\.mc-copy pre\.mc-wrap\{white-space:pre-wrap;/);
  const demoText = componentFixture('copy-block');
  assert.equal(demoText.label, 'prompt');
  assert.ok(demoText.text.split('\n').length > 20, 'the demo is long enough to scroll');
  // The demo prompt names every component the library has.
  for (const name of COMPONENT_NAMES) assert.ok(demoText.text.includes(`- ${name}: `), name);
  // A page that carries only a plain-text block still counts as using a component.
  const page = '<title>t</title><div data-mc="copy-block" data-label="prompt"><script type="text/plain">\nWrite "this" & <that>.\n</script></div>';
  assert.match(injectComponents(page), /<script src="\/html\/components\.js\?v=2" defer data-host-components><\/script>/);
  assert.match(COMPONENTS_SCRIPT, /function plainText\(el\)/);
});

test('the keyword table is built like the other tables: controls in the card head, one scroll box', () => {
  // Title and tabs share the card head, the hint sits under it, and the table uses the shared scroll box.
  assert.match(COMPONENTS_SCRIPT, /<div class="mc-card mc-kw-card">' \+\s*'<div class="mc-card-head mc-art-head"><h4>/);
  assert.match(COMPONENTS_SCRIPT, /tableBox\(d\.maxHeight === undefined \? 560 : d\.maxHeight\) \+ '<table class="mc-table mc-kwt">/);
  // Nothing of its own scroll frame, bottom fade or outside heading is left.
  assert.doesNotMatch(COMPONENTS_SCRIPT, /mc-kw-frame|mc-kw-scroll|fitTable/);
  assert.doesNotMatch(COMPONENTS_CSS, /mc-kw-frame|mc-kw-scroll|mc-at-end/);
  // The keyword is set in the text font like the first column of the other tables, not in mono blue.
  assert.match(COMPONENTS_CSS, /\.mc-kwt \.mc-kw\{font:500 12\.5px\/1\.35 var\(--mc-f-ui\);color:var\(--mc-ink\)/);
  assert.doesNotMatch(COMPONENTS_CSS, /\.mc-kwt \.mc-kw-btn \.mc-kw\{color:var\(--mc-link\)\}/);
  const data = componentFixture('keyword-table');
  assert.equal(data.title, 'Keywords');
  assert.deepEqual(data.tabs.map((t) => t.label), ['All', 'New keywords', 'Optimizations', 'On Hold']);
});

test('keyword table: a tab and a keyword filter decide which rows show, and a metric shows its change', () => {
  const { render } = renderers();
  const rows = [{ keyword: 'Harborline Pricing', tab: 'live' }, { keyword: 'castellan pricing', tab: 'live' }, { keyword: 'tamarack alternatives', tab: 'planned' }];
  const shown = (tab, list) => rows.filter((r) => render.keywordShows(r, tab, list)).map((r) => r.keyword);
  assert.deepEqual(shown('live', null), ['Harborline Pricing', 'castellan pricing']);
  assert.deepEqual(shown('all', null).length, 3);
  // Another element's filter keeps the listed keywords, whatever their case; an empty list keeps none.
  assert.deepEqual(shown('all', ['harborline pricing', 'TAMARACK alternatives']), ['Harborline Pricing', 'tamarack alternatives']);
  assert.deepEqual(shown('live', ['harborline pricing', 'tamarack alternatives']), ['Harborline Pricing']);
  assert.deepEqual(shown('all', []), []);
  // A metric: plain text, a dash when there is none, or a value with its change under it.
  assert.equal(render.keywordMetric('12'), '12');
  assert.equal(render.keywordMetric(''), '<span class="mc-kw-none-v">–</span>');
  assert.equal(render.keywordMetric({ value: '1,639', change: '510', dir: 'up', title: 'Week before: 1,129' }),
    '1,639<span class="mc-chg mc-up" title="Week before: 1,129"><i>▲</i>510</span>');
  assert.equal(render.keywordMetric({ value: '9.1', change: '1.5', dir: 'down' }), '9.1<span class="mc-chg mc-down"><i>▼</i>1.5</span>');
  assert.equal(render.keywordMetric({ value: '4', change: 'new' }), '4<span class="mc-chg mc-flat">new</span>');
  assert.equal(render.keywordMetric({ value: '7' }), '7');
  // Columns a tab leaves out are hidden by a rule on the card, and the widths are measured again.
  assert.match(COMPONENTS_SCRIPT, /css \+= '\.' \+ scope \+ '\[data-tab="' \+ t\.id \+ '"\] \[data-c="' \+ k \+ '"\]\{display:none\}'/);
  assert.match(COMPONENTS_SCRIPT, /if \(swapped\) \{ lockedAt = -1; relock\(true\); \}/);
  // A tab click drops the filter; the filter is public, and reduced motion switches at once.
  assert.match(COMPONENTS_SCRIPT, /function setTab\(t, quiet\) \{\s*if \(TABS\.indexOf\(t\) < 0\) return;\s*go\(t, null, quiet\);/);
  assert.match(COMPONENTS_SCRIPT, /return \{ setTab: setTab, filter: filter, view: /);
  // A filter can borrow another tab's columns; a tab click goes back to the tab's own.
  assert.match(COMPONENTS_SCRIPT, /var cols = like != null && TABS\.indexOf\(like\) >= 0 \? like : t;/);
  assert.match(COMPONENTS_SCRIPT, /swapped = hidden\(cols\) !== hidden\(colT\);/);
  assert.match(COMPONENTS_SCRIPT, /card\.setAttribute\('data-tab', colT\);/);
  assert.match(COMPONENTS_SCRIPT, /function still\(\) \{ return d\.motion === false \|\| stillMotion\(\) \|\| doc\.hidden \|\| !el\.animate \|\| !box\.getClientRects\(\)\.length; \}/);
});

test('tables with tabs keep their column widths when a tab hides rows', () => {
  // Widths are measured with every row showing and then fixed; both tabbed tables use the one helper.
  assert.match(COMPONENTS_SCRIPT, /function lockColumns\(table, rows\)[\s\S]*?table\.style\.tableLayout = 'fixed';/);
  assert.match(COMPONENTS_SCRIPT, /if \(lockColumns\(table, ROWS\)\) lockedAt = w;/);                       // keyword table
  assert.match(COMPONENTS_SCRIPT, /lockColumns\(table, \[\]\.slice\.call\(table\.querySelectorAll\('tbody tr\[data-row\]'\)\)\)/);   // article table
  // The article table renders every row and hides the ones a tab leaves out, so there is a full table to measure.
  assert.match(COMPONENTS_SCRIPT, /'<tr data-row' \+ \(shown\.indexOf\(r\) < 0 \? ' hidden' : ''\)/);
  // Sorting moves nothing either: every sortable header is measured with room for the sort arrow.
  assert.match(COMPONENTS_SCRIPT, /table\.classList\.add\('mc-measuring'\);[\s\S]{0,160}getBoundingClientRect\(\)\.width[\s\S]{0,80}table\.classList\.remove\('mc-measuring'\);/);
  assert.match(COMPONENTS_CSS, /\.mc-articles th:not\(\[aria-sort\]\) \.mc-sort-i\{display:none\}/);
  assert.match(COMPONENTS_CSS, /\.mc-articles\.mc-measuring th \.mc-sort-i\{display:inline-block\}/);
  assert.match(COMPONENTS_CSS, /\.mc-articles\.mc-measuring th button\{font-weight:600\}/);   // as if every column were the sorted one
  // A scrollbar that comes and goes with the row count would change the width too.
  assert.match(COMPONENTS_CSS, /\.mc-scroll\{overflow:auto;scrollbar-gutter:stable\}/);
});

test('update list: changes are grouped by day in the order given, and a row shows its first kinds', () => {
  const { render } = renderers();
  const data = componentFixture('update-list');
  const days = render.updateDays(data.items);
  assert.deepEqual([...days].map((d) => `${d.day} ${d.items.length}`), ['Dec 9 2', 'Dec 4 1', 'Dec 3 2']);
  assert.equal(render.updateDays([]).length, 0);
  // Two chips, then how many more; the hidden ones are named in the title.
  const chips = render.updateChips(['meta', 'rewrite', 'headings'], 2);
  assert.equal((chips.match(/class="mc-task-type"/g) || []).length, 2);
  assert.match(chips, /Title &amp; meta<\/span>.*Rewrite<\/span><span class="mc-upd-more" title="Headings">\+1<\/span>$/);
  // A report's own kind comes before the built-in ones; an unknown key shows as written.
  assert.match(render.updateChips(['links'], 2, { links: { label: 'Links', color: '#123456' } }), /--mc-c:#123456"><i><\/i>Links</);
  assert.match(render.updateChips(['schema'], 2), /<i><\/i>schema</);
  // Every row is finished work: a tick that is not a checkbox, and a panel that opens on click.
  assert.match(COMPONENTS_SCRIPT, /class="mc-upd-row" data-u="' \+ esc\(ids\[items\.indexOf\(it\)\]\) \+ '" aria-haspopup="dialog">/);
  assert.doesNotMatch(COMPONENTS_SCRIPT, /mc-upd-row[^\n]*role="checkbox"/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-day\{position:sticky;top:0/);
  // One line per change: the chip leads, the title fades out at the end, and there is no tick.
  assert.match(COMPONENTS_SCRIPT, /'<span class="mc-upd-kinds">' \+ updateChips\(it\.kinds, max, d\.kinds\) \+ '<\/span>' : ''\) \+\n\s+'<span class="mc-upd-title" title="/);
  assert.match(COMPONENTS_SCRIPT, /var max = d\.maxKinds == null \? 1 : Number\(d\.maxKinds\);/);
  assert.doesNotMatch(COMPONENTS_SCRIPT, /mc-upd-tick/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-title\{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;[^}]*mask-image:linear-gradient\(to right,#000 calc\(100% - 32px\),transparent\)\}/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-total\{display:inline-flex;[^}]*border-radius:999px/);
  // The head's button opens the whole list in a wide dialog: a head that stays in view, then one row per change:
  // full title and every kind, the page's numbers as the article table shows them, and when.
  assert.match(COMPONENTS_SCRIPT, /var canExpand = d\.expand !== false && items\.length > 0;/);
  assert.match(COMPONENTS_SCRIPT, /\(canExpand \? '<button type="button" class="mc-upd-expand" aria-haspopup="dialog" aria-label="/);
  assert.match(COMPONENTS_SCRIPT, /dialog\.className = 'mc-dialog mc-upd-dialog' \+ \(FULL\.length \? ' mc-upd-wide' : ''\);/);
  assert.match(COMPONENTS_SCRIPT, /return \{ open: open, close: close, expand: expand, collapse: collapse \};/);
  assert.doesNotMatch(COMPONENTS_SCRIPT, /mc-upd-filter/);
  assert.doesNotMatch(COMPONENTS_CSS, /mc-upd-filter/);
  // The numbers are an article-table row's, under the same names, worked out and drawn by the article table's functions.
  assert.ok(data.items.every((it) => it.series.length === 8 && it.impressions > 0 && it.position > 0));
  assert.match(COMPONENTS_SCRIPT, /var stats = articleRows\(\{ rows: items\.map\(function \(it\) \{\n\s+return \{ url: it\.url, label: it\.title, series: it\.series, impressions: it\.impressions, ctr: it\.ctr, position: it\.position \};/);
  const stats = render.articleRows({ rows: data.items.map((it) => ({ label: it.title, series: it.series, impressions: it.impressions, ctr: it.ctr, position: it.position })) });
  assert.deepEqual([stats[0].clicks, stats[0].wowText, stats[0].ctrText, stats[0].positionText], [13, '+18.2%', '0.82%', '8.7']);
  assert.equal(render.articleWow(stats[0]), '<span class="mc-pct mc-up">+18.2%</span>');
  assert.equal(render.articleWow(stats[2]), '<span class="mc-pct mc-down">' + stats[2].wowText + '</span>');
  assert.match(COMPONENTS_SCRIPT, /<td class="mc-r">' \+ articleWow\(r\) \+ '<\/td>/);   // the article table's own cell
  assert.match(COMPONENTS_SCRIPT, /key === 'wow' \? \(on \? articleWow\(r\) : '–'\)/);   // and the dialog's
  assert.match(COMPONENTS_SCRIPT, /key === 'ctr' \? \(it\.ctr == null && !on \? '–' : esc\(r\.ctrText\)\)/);   // no made-up 0% without clicks
  // A group with no data on any item is left out: no series, no clicks, change and trend; no impressions, CTR or position, none of those.
  assert.match(COMPONENTS_SCRIPT, /var FULL = \(hasTrend \? \[\['clicks', cols\.clicks \|\| 'Clicks', \d+\], \['wow', cols\.wow \|\| 'WoW', \d+\], \['spark', cols\.spark \|\| '8-wk trend', \d+\]\] : \[\]\)\n\s+\.concat\(hasStats \? \[\['impressions', cols\.impressions \|\| 'Impr\.', \d+\], \['ctr', cols\.ctr \|\| 'CTR', \d+\], \['position', cols\.position \|\| 'Avg pos\.', \d+\]\] : \[\]\);/);
  // One sparkline for every trend column.
  assert.equal((COMPONENTS_SCRIPT.match(/<td class="mc-spark-c">' \+ trendSpark\(r\.series, label\)/g) || []).length, 2);   // trend-table and article-table
  assert.match(COMPONENTS_SCRIPT, /if \(key === 'spark'\) return '<span class="mc-upd-trend">' \+ \(on \? trendSpark\(r\.series, /);
  assert.doesNotMatch(COMPONENTS_SCRIPT, /sparkline\(r\.series, \{ w: 132/);
  const trend = render.trendSpark(data.items[0].series, 'A page clicks, 8 weeks');
  assert.match(trend, /^<svg class="mc-spark" viewBox="0 0 132 32" width="132" height="32" role="img" aria-label="A page clicks, 8 weeks: 4, 6, 5, 7, 9, 8, 11, 13">/);
  assert.match(trend, /stroke-width="1\.6"[^>]*\/><circle [^>]*r="2\.6"/);
  // A click on the dialog's own padding is not the backdrop.
  assert.match(COMPONENTS_SCRIPT, /var out = ev\.target === dialog && \(ev\.clientX < box\.left \|\| ev\.clientX > box\.right \|\| ev\.clientY < box\.top \|\| ev\.clientY > box\.bottom\);/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-dialog\{width:min\(980px,calc\(100vw - 32px\)\);max-height:80vh;padding:24px 24px 20px;/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-full-head\{position:sticky;top:0;z-index:1;display:grid;grid-template-columns:var\(--mc-upd-cols,minmax\(0,1fr\) 4\.5rem\);/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-dialog \.mc-upd-row\{display:grid;grid-template-columns:var\(--mc-upd-cols,minmax\(0,1fr\) 4\.5rem\);align-items:center;/);
  // The title heads the dialog on a line with the cross, above the columns' heads.
  assert.match(COMPONENTS_SCRIPT, /dialog\.innerHTML = '<div class="mc-upd-full-top"><button type="button" class="mc-upd-back" tabindex="-1" aria-hidden="true" aria-label="'[^\n]+TASK_ICON\.go \+ '<\/button>' \+\n\s+'<h4 id="' \+ dialog\.id \+ '-t">'[^\n]+\n\s+'<button type="button" class="mc-dialog-x" aria-label="Close">' \+ TASK_ICON\.close \+ '<\/button><\/div>' \+/);
  // The arrow back stands in line before the title and pushes it aside as it comes: its width opens in a transition.
  assert.match(COMPONENTS_CSS, /\.mc-upd-back\{appearance:none;flex:none;display:grid;place-items:center;width:0;[^}]*transition:width \.24s cubic-bezier\(\.2,\.8,\.2,1\),/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-open \.mc-upd-back\{width:22px;margin:0 -2px 0 -8px;opacity:1;visibility:visible;transition-delay:0s\}/);
  assert.match(COMPONENTS_CSS, /@media \(prefers-reduced-motion:reduce\)\{\.mc-upd-back\{transition:none\}\}/);
  // A row of the dialog opens in place, not in the side panel: it moves to the top, the others move away, and its detail
  // opens under it from the same parts the side panel shows. The head's button, the row or Esc brings the list back.
  assert.match(COMPONENTS_SCRIPT, /if \(dialog && dialog\.contains\(b\)\) showDetail\(b\.getAttribute\('data-u'\)\); else open\(b\.getAttribute\('data-u'\)\);/);
  assert.match(COMPONENTS_SCRIPT, /'<div class="mc-drawer-body">' \+ part\.meta \+ part\.changes \+ part\.since \+ part\.perf \+ part\.link \+ '<\/div>';/);   // the side panel: stacked, as before
  // The dialog's two columns: what was done and the page's numbers on the left; the chart, page 1 and how it went since on the right.
  assert.match(COMPONENTS_SCRIPT, /box\.innerHTML = '<div class="mc-upd-detail-a">' \+ part\.meta \+ part\.changes \+ \(part\.parts\.kpis \|\| ''\) \+ '<\/div>' \+\n\s+'<div class="mc-upd-detail-b mc-rt mc-perf">' \+ \(part\.parts\.chart \|\| ''\) \+ \(part\.parts\.serp \|\| ''\) \+\n\s+'<div class="mc-upd-since">' \+ part\.since \+ part\.link \+ '<\/div><\/div>';/);
  assert.match(COMPONENTS_SCRIPT, /return part \? '<div class="mc-rt mc-perf">' \+ part\.chart \+ part\.note \+ part\.kpis \+ part\.statsNote \+ part\.serp \+ '<\/div>' : '';/);
  assert.match(COMPONENTS_SCRIPT, /row\.animate\(\[\{ transform: 'translateY\(' \+ dy \+ 'px\)' \}, \{ transform: 'none' \}\]/);
  assert.match(COMPONENTS_SCRIPT, /root\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches/);   // no movement where the reader asked for none
  // Nothing else moves: the title stands before "All changes", the dialog keeps the size it opened with, and the rows that
  // leave fade as a still copy that takes no room. The detail's parts come down one after the other, the gaps shrinking.
  assert.match(COMPONENTS_SCRIPT, /if \(tall > 0 && !dialog\.style\.height\) dialog\.style\.height = Math\.ceil\(tall\) \+ 'px';/);
  assert.match(COMPONENTS_SCRIPT, /STEPS = \[0, 45, 80, 110, 135, 155\]/);
  assert.match(COMPONENTS_SCRIPT, /node\.animate\(\[\{ opacity: 0, transform: 'translateY\(-' \+ \(n < 2 \? 10 : 6\) \+ 'px\)' \}, \{ opacity: 1, transform: 'none' \}\],\n\s+\{ duration: 220, delay: base \+ STEPS\[Math\.min\(n, STEPS\.length - 1\)\], easing: EASE, fill: 'backwards' \}\);/);
  // The other rows stay under the detail: the open row goes first in the list, its detail after it, and it returns to its place.
  assert.match(COMPONENTS_SCRIPT, /list\.insertBefore\(row, list\.firstChild\);\n\s+list\.insertBefore\(box, row\.nextSibling\);/);
  assert.match(COMPONENTS_SCRIPT, /list\.insertBefore\(row, order\[order\.indexOf\(row\) \+ 1\] \|\| null\);/);
  assert.match(COMPONENTS_SCRIPT, /var room = scroller\.clientHeight - dialog\.querySelector\('\.mc-upd-full-head'\)\.offsetHeight - 3 \* \(row\.offsetHeight \+ 2\) - 24;\n\s+if \(room > 240\) box\.style\.maxHeight = room \+ 'px';/);   // only a detail longer than the room scrolls inside itself: two more rows always show
  assert.match(COMPONENTS_SCRIPT, /WAVE = \[0, 14, 26, 36, 44, 50, 54, 57, 59, 60\]/);   // they move down one a touch after the other, the gaps shrinking
  assert.doesNotMatch(COMPONENTS_CSS, /\.mc-upd-open \.mc-upd-list li:not\(\.mc-upd-on\)\{display:none\}/);
  // In the detail the chart and the page 1 list are each one element, and the small date labels are left out.
  assert.match(COMPONENTS_SCRIPT, /chart: clicks\.length > 1 \? '<div class="mc-perf-chart">' \+ head\(perf\.title \|\| 'Clicks', perf\.range\) \+/);
  assert.match(COMPONENTS_SCRIPT, /'<div class="mc-perf-serp">' \+ head\(serp\.title \|\| 'Page 1', serp\.note\) \+ '<ol class="mc-p1-list">'/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-detail \.mc-goal-count\{display:none\}/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-detail \.mc-perf-chart\{padding:10px 12px 8px;border:1px solid var\(--mc-line\);border-radius:10px;/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-detail \.mc-perf-serp\{padding:10px 12px;border-radius:10px;background:var\(--mc-sunk\)\}/);
  assert.match(COMPONENTS_CSS, /\.mc-perf > \.mc-rt-h:first-child,\.mc-perf > :first-child > \.mc-rt-h:first-child\{margin-top:0\}/);   // the side panels look as before
  assert.match(COMPONENTS_SCRIPT, /function stopMotion\(\) \{\n\s+if \(dialog\.getAnimations\) dialog\.getAnimations\(\{ subtree: true \}\)\.forEach\(function \(a\) \{ a\.cancel\(\); \}\);/);   // an interrupted run ends at once
  assert.match(COMPONENTS_CSS, /\.mc-upd-ghost\{position:absolute;left:0;width:100%;overflow:hidden;pointer-events:none\}/);
  assert.match(COMPONENTS_SCRIPT, /dialog\.addEventListener\('cancel', function \(ev\) \{[^\n]*\n\s+if \(shown\) \{ ev\.preventDefault\(\); hideDetail\(\); \}/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-dialog \.mc-upd-list > li\.mc-upd-detail,\.mc-upd-ghost > \.mc-upd-detail\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,440px\);/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-full-top\{display:flex;align-items:center;flex:none;/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-full-top \.mc-dialog-x\{width:28px;height:28px;margin:0 -6px 0 auto\}/);   // the cross keeps the far end
  // One line per change: nothing wraps, a long title fades out before its kinds, and the last column is the day alone.
  // On a phone the kinds leave the line to the title: they cannot shrink, and the opened change names them all.
  assert.match(COMPONENTS_CSS, /@media \(max-width:560px\)\{\.mc-upd-dialog\{padding:18px 16px 16px\}\.mc-upd-dialog \.mc-upd-main \.mc-upd-kinds\{display:none\}\}/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-main\{display:flex;align-items:center;min-width:0;padding:0 4px;overflow:hidden\}/);
  assert.match(COMPONENTS_CSS, /\.mc-upd-dialog \.mc-upd-title\{flex:0 1 auto;padding-right:20px;[^}]*mask-image:linear-gradient\(to right,#000 calc\(100% - 20px\),transparent\)\}/);
  assert.match(COMPONENTS_SCRIPT, /'<span class="mc-upd-kinds">' \+ updateChips\(it\.kinds, 2, d\.kinds\) \+ '<\/span>' : ''\) \+ '<\/span>' \+/);
  assert.match(COMPONENTS_SCRIPT, /'<span class="mc-upd-when">' \+ esc\(it\.day \|\| ''\) \+ '<\/span><\/button><\/li>';/);
  assert.match(COMPONENTS_SCRIPT, /esc\(cols\.updated \|\| 'Updated'\)/);
  assert.match(COMPONENTS_CSS, /@media \(max-width:900px\)\{\.mc-upd-x,\.mc-upd-num,\.mc-upd-trend\{display:none\}/);   // a narrow window keeps title and when
  assert.match(COMPONENTS_CSS, /\.mc-upd-dialog \.mc-upd-list > li\{margin:0 0 2px;border:0\}/);   // its own rows only: the detail's lists keep their look
  // The side panel ends with the page's clicks: a sparkline with a dashed mark where an update went live.
  const perf = data.items.find((it) => it.perf).perf;
  const spark = render.perfSpark(perf.clicks, perf.marks, 'Clicks a day');
  assert.match(spark, /^<svg class="mc-spark" viewBox="0 0 420 76"/);
  assert.equal((spark.match(/<g class="mc-perf-mark">/g) || []).length, 2);
  assert.match(spark, /<title>Dec 3<\/title><line x1="([\d.]+)" x2="\1" y1="2" y2="74" stroke="#c27400"/);
  // A mark outside the series is left out, and no clicks is no chart.
  assert.equal((render.perfSpark([1, 2, 3], [{ at: 7, label: 'later' }, { at: -1, label: 'before' }]).match(/mc-perf-mark/g) || []).length, 0);
  assert.equal(render.perfSpark([], [{ at: 0, label: 'x' }]), '');
  // It is made of the library's own pieces, and a goal's description is a callout.
  assert.match(COMPONENTS_SCRIPT, /'<div class="mc-card mc-kpis mc-perf-kpis"/);
  assert.match(COMPONENTS_SCRIPT, /head\(serp\.title \|\| 'Page 1', serp\.note\) \+ '<ol class="mc-p1-list">'/);
  assert.match(COMPONENTS_SCRIPT, /'<div class="mc-callout">' \+ ICON\.info \+ '<div>' \+ richText\(g\.description\)/);
});

test('goal list: progress comes from value and target, else from the tasks done', () => {
  const { render } = renderers();
  const data = componentFixture('goal-list');
  const p = (g, isDone) => JSON.parse(JSON.stringify(render.goalProgress(g, isDone)));
  // 22 of 60 articles; a rank goal counts from where it began; a goal without numbers counts its tasks.
  assert.deepEqual(p(data.goals[0]), { pct: 22 / 60, label: '22 of 60 articles live', reached: false, done: 2, total: 2 });
  assert.equal(p(data.goals[1]).label, 'Position 12.6, target #1');
  assert.ok(Math.abs(p(data.goals[1]).pct - (19 - 12.6) / 18) < 1e-9);
  assert.deepEqual(p(data.goals[2]), { pct: 1 / 3, label: '1 of 3 tasks done', reached: false, done: 1, total: 3 });
  assert.deepEqual(p(data.goals[3]), { pct: 1, label: '1 of 1 task done', reached: true, done: 1, total: 1 });
  // A tick made in the task table counts: isDone overrides the data.
  assert.equal(p(data.goals[2], () => true).label, '3 of 3 tasks done');
  assert.equal(p(data.goals[2], () => true).reached, true);
  // Progress stays between 0 and 1; reached and progress can be set by hand; no tasks is no progress.
  assert.equal(p({ value: 90, target: 75 }).pct, 1);
  assert.equal(p({ value: 30, target: 1, start: 19 }).pct, 0);
  assert.deepEqual(p({ progress: 0.5, reached: true }), { pct: 0.5, label: '50%', reached: true, done: 0, total: 0 });
  assert.deepEqual(p({}), { pct: 0, label: '0 of 0 tasks done', reached: false, done: 0, total: 0 });
  // The card listens for ticks, and a task in the goal's panel opens in its own table.
  assert.match(COMPONENTS_SCRIPT, /doc\.addEventListener\('mc:task-toggle', refresh\);/);
  // add: true lets a reader add goals of their own; they are kept in that browser only, and the head has no tint.
  assert.match(COMPONENTS_SCRIPT, /var canAdd = d\.add === true;/);
  // shared: true keeps them on the host instead, beside the report; a host without the route leaves them in the browser.
  assert.match(COMPONENTS_SCRIPT, /var sharedUrl = canAdd && d\.shared === true && root\.fetch \? \(d\.sharedUrl \|\| '_shared\/goals'\) : null/);
  assert.match(COMPONENTS_SCRIPT, /root\.fetch\(sharedUrl, \{ method: 'POST', credentials: 'same-origin'/);
  assert.match(COMPONENTS_SCRIPT, /\.catch\(function \(\) \{ \/\* stays in this browser \*\/ \}\);/);
  assert.match(COMPONENTS_SCRIPT, /var storeKey = 'mc-goals:' \+ \(root\.location \? root\.location\.pathname : ''\) \+ ':' \+ \(d\.storageKey \|\| el\.id \|\| 'goals'\);/);
  assert.deepEqual(p({ title: 'Mine', label: 'Added by you', progress: 1, own: true }), { pct: 1, label: 'Added by you', reached: true, done: 0, total: 0 });
  assert.match(COMPONENTS_CSS, /\.mc-goals-head\{flex:none;padding:16px 16px 14px;border-bottom:1px solid var\(--mc-hair\)\}/);
  assert.match(COMPONENTS_SCRIPT, /if \(t && tb && tb\.open && tb\.done\(t\.getAttribute\('data-t'\)\) != null\) \{ close\(\); tb\.open\(t\.getAttribute\('data-t'\)\); \}/);
});

test('multi-line chart: one line per series, with gaps where a series has no value', () => {
  const { render } = renderers();
  const data = componentFixture('multi-line-chart');
  const plain = (v) => JSON.parse(JSON.stringify(v));
  assert.deepEqual(plain(render.multiLineRuns([null, 1, 2, null, 3])), [[[1, 1], [2, 2]], [[4, 3]]]);
  assert.deepEqual(plain(render.multiLineRuns([])), []);
  const svg = render.multiLineSvg(data, 800, 300);
  assert.match(svg, /^<svg viewBox="0 0 800 300" font-family="Geist, sans-serif" role="img" aria-label="Visibility by AI engine, Sunday, Nov 8 to Saturday, Dec 5">/);
  // Six engines, one group each; every day can be hovered.
  assert.deepEqual([...svg.matchAll(/<g class="mc-mlc-s" data-s="(\d+)" opacity="1">/g)].map((m) => m[1]).sort(), ['0', '1', '2', '3', '4', '5']);
  assert.equal([...svg.matchAll(/<rect class="mc-hit" data-i="\d+"/g)].length, data.labels.length);
  // The axis is in percent, with round steps; a date is printed every fourth day, ending at the last one.
  assert.deepEqual([...svg.matchAll(/text-anchor="end">(\d+%)<\/text>/g)].map((m) => m[1]), ['0%', '20%', '40%', '60%']);
  assert.deepEqual([...svg.matchAll(/text-anchor="middle">((?:Oct|Nov|Dec) \d+)<\/text>/g)].map((m) => m[1]),
    ['Nov 11', 'Nov 15', 'Nov 19', 'Nov 23', 'Nov 27', 'Dec 1', 'Dec 5']);
  // Copilot stops on Nov 13: one run. A muted line is dashed and has no end dot.
  const copilot = /<g class="mc-mlc-s" data-s="4" opacity="1">(.*?)<\/g>/.exec(svg)[1];
  assert.equal([...copilot.matchAll(/<path /g)].length, 1);
  assert.match(copilot, /stroke="#98a0ae" stroke-width="1\.5" stroke-dasharray="4 4"/);
  assert.doesNotMatch(copilot, /r="4"/);
  const gemini = /<g class="mc-mlc-s" data-s="1" opacity="1">(.*?)<\/g>/.exec(svg)[1];
  assert.match(gemini, /stroke="#3a86f0" stroke-width="2\.25" stroke-linejoin/);
  assert.match(gemini, /<circle cx="[\d.]+" cy="[\d.]+" r="4" fill="#3a86f0" stroke="#ffffff" stroke-width="2"\/>$/);
  // The report week sits in a band and the day the engines changed carries a note.
  assert.match(svg, /rx="6" fill="#f4f5f8"\/><text [^>]*>Report week<\/text>/);
  assert.match(svg, /stroke="#c27400" stroke-width="1\.5" stroke-dasharray="4 4"\/><text [^>]*text-anchor="middle"[^>]*>Engines changed<\/text>/);
  // A series brought forward fades the others and is drawn last; a hidden one is not drawn.
  const hot = render.multiLineSvg(data, 800, 300, 0);
  assert.equal([...hot.matchAll(/data-s="\d+" opacity="0\.22"/g)].length, 5);
  assert.equal([...hot.matchAll(/<g class="mc-mlc-s" data-s="(\d+)"/g)].at(-1)[1], '0');
  assert.equal([...render.multiLineSvg(data, 800, 300, null, { 1: true }).matchAll(/<g class="mc-mlc-s"/g)].length, 5);
  // Narrow: fewer dates and the note's short label. No labels: nothing to draw.
  const narrow = render.multiLineSvg(data, 400, 300);
  assert.equal([...narrow.matchAll(/text-anchor="middle">(?:Oct|Nov|Dec) \d+<\/text>/g)].length, 4);
  assert.match(narrow, />Changed<\/text>/);
  assert.equal(render.multiLineSvg({}, 800, 300), '');
  assert.match(COMPONENTS_CSS, /\.mc-mlc \.mc-lc-tip\{transform:none/);
});

test('share bars: a row can carry its own text, a change, a note and a link; views are tabs', () => {
  const { render } = renderers();
  const s = render.shareRows({ items: [
    { label: 'Harborline', value: 70.5, text: '71%', change: '−0.5' },
    { label: 'Fernhill', value: 37.4, text: '37%', change: '+3.5', strong: true, note: '#5', href: 'https://fernhill.example' },
  ] });
  assert.deepEqual([...s.rows].map((r) => `${r.label} ${r.text} ${r.change} ${r.width} ${r.strong}`), ['Harborline 71% −0.5 100 false', 'Fernhill 37% +3.5 53 true']);
  assert.deepEqual([s.rows[1].note, s.rows[1].href], ['#5', 'https://fernhill.example']);
  // A row without them is as before.
  assert.deepEqual(Object.entries(render.shareRows({ items: [{ label: 'a', value: 1 }] }).rows[0]).filter(([k]) => ['text', 'change', 'note', 'href', 'strong'].includes(k)),
    [['text', null], ['change', ''], ['note', ''], ['href', ''], ['strong', false]]);
  assert.match(COMPONENTS_SCRIPT, /var views = d\.views && d\.views\.length \? d\.views : null, at = 0;/);
  assert.match(COMPONENTS_SCRIPT, /emit\('mc:share-view', \{ id: el\.id \|\| '', view: at \}\);/);
  assert.match(COMPONENTS_CSS, /\.mc-share-strong \.mc-share-bar\{background:color-mix\(in srgb,var\(--c\) 16%,var\(--mc-bg\)\)\}/);
});

test('callout: a headline and its points, as text', () => {
  const { render } = renderers();
  const html = render.calloutHtml(componentFixture('callout'));
  assert.match(html, /^<div class="mc-callout mc-callout-card" style="--mc-c:var\(--mc-link\)"><svg /);
  assert.match(html, /<p class="mc-callout-title">A note on the holidays<\/p><ul class="mc-pts"><li>Expect clicks to dip/);
  assert.equal([...html.matchAll(/<li>/g)].length, 3);
  // Text is escaped, a URL becomes a link, and a tone picks the icon's colour.
  const warn = render.calloutHtml({ title: 'A <b>', by: 'Sam', tone: 'warn', text: 'See https://example.com/a now.', items: ['one\ntwo'] });
  assert.match(warn, /--mc-c:var\(--mc-tip\)/);
  assert.match(warn, /<p class="mc-callout-title">A &lt;b&gt;<span>Sam<\/span><\/p><p>See <a href="https:\/\/example\.com\/a" target="_blank" rel="noopener">https:\/\/example\.com\/a<\/a> now\.<\/p><ul class="mc-pts"><li>one two<\/li><\/ul>/);
  assert.match(render.calloutHtml({}), /<div><\/div><\/div>$/);
});

test('callout with shared: the note the team saved on the host, and an Edit button for the team only', () => {
  const { render } = renderers();
  // The Edit button sits at the right of the headline, beside by; without edit the markup is the built one.
  const built = { title: 'Week 2 on the new site', by: 'Robin', items: ['Clicks up 65%.'] };
  assert.match(render.calloutHtml(built, 'Edit'), /<p class="mc-callout-title">Week 2 on the new site<span>Robin<button type="button" class="mc-btn mc-callout-edit">Edit<\/button><\/span><\/p>/);
  assert.doesNotMatch(render.calloutHtml(built), /mc-callout-edit/);
  assert.match(render.calloutHtml({ items: ['Only a point'] }, 'Edit'), /<p class="mc-callout-title"><span><button type="button" class="mc-btn mc-callout-edit">Edit<\/button><\/span><\/p>/);
  // The box takes one point per line; list marks and empty lines are dropped.
  assert.deepEqual([...render.notePoints('- Clicks up 65%.\n\n* Five articles live.\r\n\u2022 A spam update ran.\n   plain line  \n-not a mark')],
    ['Clicks up 65%.', 'Five articles live.', 'A spam update ran.', 'plain line', '-not a mark']);
  assert.deepEqual([...render.notePoints('')], []);
  // It reads the host's note beside the report; only a writable read shows Edit, and saving goes back to the host.
  assert.match(COMPONENTS_SCRIPT, /var sharedUrl = d\.shared === true && root\.fetch \? \(d\.sharedUrl \|\| '_shared\/note'\) : null;/);
  assert.match(COMPONENTS_SCRIPT, /writable = j\.writable === true;/);
  // What was typed stays in the box while it is saved, and after a failed save.
  assert.match(COMPONENTS_SCRIPT, /draft = n;\n      change\(\{ op: 'save', title: n\.title, items: n\.items \}\);/);
  assert.match(COMPONENTS_SCRIPT, /if \(draft\) note = draft;/);
  assert.match(COMPONENTS_SCRIPT, /el\.innerHTML = calloutHtml\(note, writable \? L\('edit', 'Edit'\) : ''\);/);
  assert.match(COMPONENTS_SCRIPT, /\.catch\(function \(\) \{ reveal\(\); \/\* the built note stays \*\/ \}\);/);
  // Until the host answers (a second at most) the panel keeps its place but shows nothing, so the built note never flashes.
  assert.match(COMPONENTS_SCRIPT, /var wait = root\.setTimeout\(reveal, 1000\);\n      el\.style\.visibility = 'hidden';/);
  assert.match(COMPONENTS_SCRIPT, /L\('sharedNote', 'Saved for everyone who can open this report\.'\)/);
  assert.match(COMPONENTS_CSS, /\.mc-note-form textarea\{box-sizing:border-box;width:100%;/);
  assert.match(COMPONENTS_CSS, /@media print\{\.mc-callout-edit\{display:none\}\}/);
});

test('line chart: last year as a dashed line, running on into weeks still to come', () => {
  const { render } = renderers();
  const base = componentFixture('line-chart-card');
  const before = render.lineChartSvg(base, 1082, 370, 15);
  // Without compare values nothing changes.
  assert.doesNotMatch(before, /stroke-dasharray="5 4"/);
  const points = base.points.map((p, i) => (i >= 10 ? { ...p, compare: 400 + i } : p))
    .concat([{ label: 'Dec 7 – 13', short: 'Dec 7', value: null, compare: 424 }, { label: 'Dec 14 – 20', short: 'Dec 14', value: null, compare: 348 }]);
  const svg = render.lineChartSvg({ ...base, points }, 1082, 370);
  // One dashed grey line through the eight weeks that have a value for last year.
  const cmp = /<path class="mc-lc-cmp" d="([^"]+)" fill="none" stroke="#98a0ae" stroke-width="1\.75" stroke-dasharray="5 4"/.exec(svg);
  assert.equal(cmp[1].split('L').length, 8);
  // The selected week is the last one with a value, not the last column; weeks to come have no dot.
  assert.match(svg, />553<\/text><rect class="mc-hit"/);
  assert.equal([...svg.matchAll(/<circle /g)].length, 16);
  assert.equal([...svg.matchAll(/<rect class="mc-hit" data-i="(\d+)"/g)].length, 18);
  // The axis grows to hold last year's values.
  assert.ok(render.lineChartSvg({ ...base, points: points.map((p) => (p.compare ? { ...p, compare: 900 } : p)) }, 1082, 370).includes('>1k</text>'));
  // Dates thin out when the columns get narrow, counted from the last week with a value.
  const tight = render.lineChartSvg({ ...base, points }, 620, 370);
  assert.deepEqual([...tight.matchAll(/text-anchor="middle">([A-Z][a-z]{2} \d+)</g)].map((m) => m[1]).slice(-3), ['Nov 16', 'Nov 30', 'Dec 14']);
});

test('line chart: a compact lane gives its height to the plot; a card can drop its legend and keep a corner clear', () => {
  const { render } = renderers();
  const base = componentFixture('line-chart-card');
  const svg = render.lineChartSvg({ ...base, compact: true }, 1082, 370, 15);
  // The lane is 28px high instead of 40: the axis sits 12px lower, so the plot is 12px taller.
  assert.match(render.lineChartSvg(base, 1082, 370, 15), /<line x1="52" x2="1058" y1="306" y2="306" stroke="#e3e6eb"\/>/);
  assert.match(svg, /<line x1="52" x2="1058" y1="318" y2="318" stroke="#e3e6eb"\/>/);
  assert.match(svg, /<rect x="1024\.4666666666667" y="26" width="41\.5333333333333" height="292" rx="6"/);
  // A thinner band that ends inside the drawing, 17px pills and 10px numbers; the same counts as before.
  assert.match(svg, /<rect x="40" y="344\.5" width="1030" height="23" rx="6" fill="#f4f5f8"\/>/);
  const pills = [...svg.matchAll(/<rect x="([\d.]+)" y="347\.5" width="(\d+)" height="17" rx="8\.5" fill="([^"]+)" stroke="[^"]+"\/><text x="[\d.]+" y="359\.5" text-anchor="middle" font-size="10" font-weight="600" fill="([^"]+)">(\d+)</g)];
  assert.deepEqual(pills.map((m) => m[5]), ['2', '1', '4', '2', '3', '1', '5', '2']);
  assert.deepEqual(pills.at(-1).slice(2, 5), ['20', '#8530c4', '#ffffff']);
  assert.doesNotMatch(svg, /height="22" rx="11"|height="30" rx="8"/);
  // A count of two digits still fits its pill.
  assert.match(render.lineChartSvg({ compact: true, points: [{ label: 'a', value: 5, count: 13 }, { label: 'b', value: 8 }] }, 800, 370), /width="22" height="17" rx="8\.5"/);
  // Without counts there is no lane, compact or not.
  assert.doesNotMatch(render.lineChartSvg({ compact: true, points: [{ label: 'a', value: 5 }, { label: 'b', value: 8 }] }, 800, 370), /rx="8\.5"/);
  // The card: legend false leaves the legend out; compact and corner are classes the stylesheet reads.
  assert.match(COMPONENTS_SCRIPT, /if \(data\.legend === false\) legend = '';/);
  assert.match(COMPONENTS_SCRIPT, /el\.classList\.toggle\('mc-lc-compact', !!data\.compact\);\s*el\.classList\.toggle\('mc-lc-corner', !!corner\);/);
  assert.match(COMPONENTS_SCRIPT, /el\.style\.setProperty\('--mc-corner-w', corner \? \(Number\(corner\.width\) \|\| 0\) \+ 'px' : ''\);/);
  assert.match(COMPONENTS_CSS, /\.mc-lc-compact \.mc-card-head\{margin-bottom:0\}\s*\.mc-lc-compact \.mc-line-chart\{margin-top:4px\}/);
  // The head keeps clear of the page's control beside it and is as tall as it, so the plot and its note labels start below.
  assert.match(COMPONENTS_CSS, /\.mc-lc-corner \.mc-card-head,\.mc-lc-corner \.mc-card-hint\{padding-right:var\(--mc-corner-w,0px\)\}/);
  assert.match(COMPONENTS_CSS, /\.mc-lc-corner \.mc-card-head\{min-height:max\(0px,calc\(var\(--mc-corner-h,0px\) - 14px\)\)\}/);
  assert.match(COMPONENTS_SCRIPT, /\(data\.title \|\| corner \? '<div class="mc-card-head"><h4>'/);
  const fields = GALLERY_ITEMS.find((item) => item.id === 'line-chart-card').fields.map(([name]) => name);
  for (const name of ['legend', 'compact', 'corner']) assert.ok(fields.includes(name), name);
});

test('article table: rows can be search queries, with a tag and without the 8-week columns', () => {
  const { render } = renderers();
  const rows = render.articleRows({ rows: [
    { label: 'fernhill app', series: [20, 37], impressions: 89, position: 1, tag: { label: 'Branded', tone: 'info' } },
    { label: 'castellan pricing', series: [2, 0] },
  ] });
  assert.deepEqual([...rows].map((r) => `${r.label} ${r.clicks} ${r.wowText} ${r.ctrText} ${r.tag ? r.tag.label : '-'}`),
    ['fernhill app 37 +85.0% 41.6% Branded', 'castellan pricing 0 −100.0% – -']);
  assert.match(COMPONENTS_SCRIPT, /var trendOn = d\.trend !== false, tagOn = rows\.some\(function \(r\) \{ return r\.tag; \}\);/);
  assert.match(COMPONENTS_SCRIPT, /\(tagOn \? '<th scope="col">' \+ esc\(cols\.tag \|\| 'Type'\) \+ '<\/th>' : ''\)/);
  assert.match(COMPONENTS_CSS, /\.mc-articles td\.mc-art-tag\{white-space:nowrap/);
});

test('keyword table: a solo row shows on its own tab only', () => {
  const { render } = renderers();
  const tracked = { keyword: 'harborline pricing', tab: 'live' }, mover = { keyword: 'harborline one', tab: 'page1', solo: true };
  assert.deepEqual([['all', tracked], ['all', mover], ['page1', mover], ['live', mover], ['page1', tracked]].map(([t, r]) => render.keywordShows(r, t)),
    [true, false, true, false, false]);
  // A keyword filter on "all" never brings a solo row in, even for the same keyword.
  assert.equal(render.keywordShows({ ...mover, keyword: 'harborline pricing' }, 'all', ['harborline pricing']), false);
  assert.match(COMPONENTS_SCRIPT, /var n = t\.id === 'all' \? rows\.filter\(function \(r\) \{ return !r\.solo; \}\)\.length : \(count\[t\.id\] \|\| 0\);/);
});

test('keyword table: a row can be highlighted in gold, and the table can fill the box a page gives it', () => {
  // highlight: true marks the row; the tint is the badge's gold, and a badge in it gets a little confetti with room of its own.
  assert.match(COMPONENTS_SCRIPT, /'<tr data-w="' \+ esc\(r\.tab\) \+ '" data-d="' \+ det \+ '"'[^\n]*\(r\.highlight \? ' class="mc-hl"' : ''\) \+ '>'/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt tbody tr\.mc-hl > td\{background:#fffaeb\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt tbody tr\.mc-hl:not\(\.mc-open\):hover > td\{background:#fff3cf\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt tr\.mc-hl \.mc-kw-btn \+ \.mc-win-badge,\.mc-kwt tr\.mc-hl \.mc-kw-btn \+ \.mc-kw-tip \+ \.mc-win-badge\{position:relative;margin-right:24px\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt tr\.mc-hl \.mc-kw-btn \+ \.mc-win-badge::after,\.mc-kwt tr\.mc-hl \.mc-kw-btn \+ \.mc-kw-tip \+ \.mc-win-badge::after\{content:"";position:absolute;left:100%;[^}]*pointer-events:none;\s*box-shadow:/);
  // A row takes one badge or a list of them (New, Holy grail); the confetti goes with the first only.
  assert.match(COMPONENTS_SCRIPT, /var badge = \[\]\.concat\(r\.badge \|\| \[\]\)\.map\(function \(b\) \{\s*return '<span class="mc-win-badge"'/);
  assert.match(COMPONENTS_SCRIPT, /keywordHtml\(r, oneLine\) \+ '<\/span>'\) \+\n\s+\(oneLine && r\.tip \? tipIcon\(r\) : ''\) \+ badge \+/);
  // The hover rule comes after the table's own, which has the same weight.
  assert.ok(COMPONENTS_CSS.indexOf('tr.mc-hl:not(.mc-open):hover') > COMPONENTS_CSS.indexOf('.mc-kwt tbody tr[data-w]:not(.mc-open):hover td'));
  const rows = componentFixture('keyword-table').rows;
  assert.deepEqual(rows.filter((r) => r.highlight).map((r) => `${r.keyword} ${r.badge.label}`), ['product launch checklist #1', 'launch plan template #1']);
  // maxHeight "fill": the scroll box carries no height of its own; the card and the box take the element's.
  assert.match(COMPONENTS_SCRIPT, /if \(max === 'fill'\) return '<div class="mc-tw mc-scroll" tabindex="0">';/);
  assert.match(COMPONENTS_SCRIPT, /el\.classList\.toggle\('mc-kw-fill', d\.maxHeight === 'fill'\);/);
  assert.match(COMPONENTS_CSS, /\.mc\.mc-kw-fill\{display:flex;flex-direction:column;height:100%;min-height:0\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kw-fill > \.mc-kw-card\{flex:1 1 auto;min-height:0;display:flex;flex-direction:column\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kw-fill \.mc-card-head,\.mc-kw-fill \.mc-card-hint\{flex:none\}\s*\.mc-kw-fill \.mc-tw\{flex:1 1 auto;min-height:0\}/);
  const fields = GALLERY_ITEMS.find((item) => item.id === 'keyword-table').fields.map(([name]) => name);
  for (const name of ['highlight', 'maxHeight', 'Narrow box']) assert.ok(fields.includes(name), name);
});

test('keyword table: a read-only table, and a Top 5 that shows its row in another table', () => {
  // expand: false: the keyword is text, not a button; no details are written; a click opens nothing.
  assert.match(COMPONENTS_SCRIPT, /expands = d\.expand !== false,/);
  assert.match(COMPONENTS_SCRIPT, /: '<span class="mc-kw-btn"' \+ \(r\.tip \? ' aria-describedby="' \+ tipId \+ '"' : ''\) \+ '>' \+ keywordHtml\(r, oneLine\) \+ '<\/span>'\)/);
  assert.match(COMPONENTS_SCRIPT, /\(!expands \? '' : '<tr class="mc-det" id="' \+ det \+ '" hidden>/);
  assert.match(COMPONENTS_SCRIPT, /if \(!expands \|\| ev\.target\.closest\('a, tr\.mc-det'\)\) return;/);
  assert.match(COMPONENTS_SCRIPT, /card\.classList\.toggle\('mc-kw-static', !expands\);/);
  // Nothing about a read-only row says it can be clicked: no pointer, no hover tint, no underline.
  assert.match(COMPONENTS_CSS, /\.mc-kw-static \.mc-kwt tbody tr\[data-w\],\.mc-kw-static \.mc-kwt \.mc-kw-btn,\.mc-kw-static \.mc-stack\{cursor:default\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kw-static \.mc-kwt tbody tr\[data-w\]:not\(\.mc-open\):hover td\{background:none\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kw-static \.mc-kwt tbody tr\.mc-hl:not\(\.mc-open\):hover > td\{background:#fffaeb\}/);
  assert.ok(COMPONENTS_CSS.indexOf('.mc-kw-static .mc-kwt tbody tr.mc-hl') > COMPONENTS_CSS.indexOf('tr.mc-hl:not(.mc-open):hover > td{background:#fff3cf}'));
  // Rows carry an id; the instance opens one by it: its tab without a filter, at once, then the row.
  assert.match(COMPONENTS_SCRIPT, /\(r\.id != null \? ' data-id="' \+ esc\(r\.id\) \+ '"' : ''\)/);
  assert.match(COMPONENTS_SCRIPT, /function openRow\(rid\) \{\s*var i = rowAt\(rid\);\s*if \(i < 0 \|\| !expands\) return false;[\s\S]{0,120}go\(rows\[i\]\.tab, null, true\);\s*setOpen\(tr, true\);/);
  assert.match(COMPONENTS_SCRIPT, /open: openRow, has: function \(rid\) \{ return rowAt\(rid\) >= 0; \} \};/);
  // The row lands just under the sticky header, once the table has a layout (its section may only now be shown).
  // It waits on timers, which also run in a background tab, and jumps there at once: no smooth scroll.
  assert.match(COMPONENTS_SCRIPT, /if \(!box\.getClientRects\(\)\.length\) \{ if \(tries\+\+ < 200\) root\.setTimeout\(place, tries < 20 \? 0 : 30\); return; \}/);
  assert.match(COMPONENTS_SCRIPT, /relock\(\);[^\n]*\n\s*var head = table\.querySelector\('thead'\), b = box\.getBoundingClientRect\(\);/);
  assert.match(COMPONENTS_SCRIPT, /box\.scrollTop = Math\.max\(0, box\.scrollTop \+ tr\.getBoundingClientRect\(\)\.top - b\.top - \(head \? head\.offsetHeight : 0\) - 2\);/);
  assert.doesNotMatch(COMPONENTS_SCRIPT.match(/function openRow[\s\S]*?return true;\n    \}/)[0], /smooth|requestAnimationFrame/);
  // Two opens in a row: the later one wins, an earlier one still waiting for the layout stops.
  assert.match(COMPONENTS_SCRIPT, /var tr = ROWS\[i\], tries = 0, mine = \+\+placing;/);
  assert.match(COMPONENTS_SCRIPT, /\(function place\(\) \{\s*if \(mine !== placing\) return;/);
  // opens: only a row the other table holds gets a button, which a keyboard reaches; rows are matched by id, not by text.
  assert.match(COMPONENTS_SCRIPT, /if \(rid == null \|\| !st \|\| !t\.has\(rid\)\) return;\s*var b = doc\.createElement\('button'\);/);
  assert.match(COMPONENTS_SCRIPT, /b\.setAttribute\('aria-label', st\.getAttribute\('aria-label'\) \+ '\. ' \+ \(d\.opensLabel \|\| 'Show this keyword in the full table'\)\);/);
  // The whole Top 5 cell takes the click, and shows it: the pointer, and the stack lifting from anywhere in the cell.
  assert.match(COMPONENTS_SCRIPT, /st\.parentNode\.classList\.add\('mc-go'\);/);
  assert.match(COMPONENTS_SCRIPT, /var cell = ev\.target\.closest\('td\.mc-go'\), jump = cell \? cell\.querySelector\('button\.mc-stack-go'\) : null;\s*if \(jump\) \{ openThere\(jump\.getAttribute\('data-go'\)\); return; \}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt td\.mc-go\{cursor:pointer\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt td\.mc-go:hover \.mc-av,\.mc-kwt button\.mc-stack-go:focus-visible \.mc-av\{transform:translateY\(-1px\)\}/);
  // The other table may mount later, and may sit in a section the page has hidden: that section is opened by its address.
  assert.match(COMPONENTS_SCRIPT, /link\(\);\s*root\.setTimeout\(link, 0\);/);
  assert.match(COMPONENTS_SCRIPT, /if \(sec && !host\.getClientRects\(\)\.length\) \{ try \{ root\.location\.hash = '#' \+ sec\.id; \}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt button\.mc-stack-go:focus-visible\{outline:2px solid var\(--mc-link\);outline-offset:2px\}/);
  const fields = GALLERY_ITEMS.find((item) => item.id === 'keyword-table').fields.map(([name]) => name);
  for (const name of ['expand', 'opens', 'row.id', 'Open a row']) assert.ok(fields.includes(name), name);
});

test('keyword table: wrap false keeps a row on one line and the table inside its box', () => {
  // The keyword and its badges sit in one line; the keyword is cut with an ellipsis and its title has all of it.
  assert.match(COMPONENTS_SCRIPT, /oneLine = d\.wrap === false;/);
  assert.match(COMPONENTS_SCRIPT, /\(oneLine \? '<div class="mc-k1-line" title="' \+ esc\(r\.keyword\) \+ '">' : ''\)/);
  assert.match(COMPONENTS_SCRIPT, /\+ badge \+ \(oneLine \? '<\/div>' : ''\) \+/);
  // The badges stay beside the keyword, which gives way first; only when they cannot stand beside even a short cut
  // of it do they go under it, so they are never clipped. The tip stands beside the cut keyword, never inside it.
  assert.match(COMPONENTS_CSS, /\.mc-kwt \.mc-k1-line\{display:flex;flex-wrap:wrap;align-items:center;row-gap:3px;min-width:0\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt \.mc-k1-line \.mc-kw-btn\{flex:1 1 2\.5em;min-width:2\.5em;max-width:max-content;overflow:hidden;text-overflow:ellipsis;white-space:nowrap\}/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt \.mc-k1-line \.mc-kw-tip,\.mc-kwt \.mc-k1-line \.mc-win-badge\{flex:none\}/);
  assert.match(COMPONENTS_SCRIPT, /function keywordHtml\(r, bare\) \{\s*if \(!r\.tip \|\| bare\) return/);
  assert.match(COMPONENTS_SCRIPT, /'>' \+ keywordHtml\(r, oneLine\) \+ '<\/span>'\) \+\n\s+\(oneLine && r\.tip \? tipIcon\(r\) : ''\) \+ badge \+/);
  assert.match(COMPONENTS_CSS, /\.mc-kwt tr\.mc-hl \.mc-kw-btn \+ \.mc-kw-tip \+ \.mc-win-badge::after\{/);   // the confetti, also after a tip
  // On a phone the action and the topic stand beside a one-line keyword, not under it.
  const phone = COMPONENTS_CSS.split('@media (max-width:700px){').slice(1).map((s) => s.split('\n}')[0]).find((s) => s.includes('.mc-m-act{'));
  assert.match(phone, /\.mc-kwt \.mc-m-act\{display:inline-block;margin-left:6px;vertical-align:1px\}\s*\.mc-kwt \.mc-k1-line\{display:inline-flex;max-width:100%;vertical-align:middle\}/);
  // The keyword column gets no fixed width: the other columns keep theirs and it takes the rest.
  assert.match(COMPONENTS_SCRIPT, /table\.classList\.toggle\('mc-flex-first', oneLine\);/);
  assert.match(COMPONENTS_SCRIPT, /var flex = table\.classList\.contains\('mc-flex-first'\);\s*ths\.forEach\(function \(th, i\) \{ if \(widths\[i\] > 0 && !\(flex && i === 0\)\) th\.style\.width = widths\[i\] \+ 'px'; \}\);/);
  assert.match(COMPONENTS_CSS, /\.mc-kw-nowrap \.mc-kwt td\.mc-k1\{min-width:0;overflow:hidden\}/);
  const fields = GALLERY_ITEMS.find((item) => item.id === 'keyword-table').fields.map(([name]) => name);
  assert.ok(fields.includes('wrap'));
});

test('keyword table: an opened row is tinted, and its details sit in two capped columns when the table has the room', () => {
  // The opened row and the details cell under it share one light tint, also over a gold row.
  assert.match(COMPONENTS_CSS, /\.mc-kwt\{--mc-open:color-mix\(in srgb,var\(--mc-sel\) 55%,var\(--mc-bg\)\)\}\s*\.mc-kwt tbody tr\.mc-open > td,\.mc-kwt tbody tr\.mc-det > td\{background:var\(--mc-open\)\}/);
  assert.ok(COMPONENTS_CSS.indexOf('tr.mc-open > td,') > COMPONENTS_CSS.indexOf('.mc-kwt tbody tr.mc-hl > td{background:#fffaeb}'));
  assert.match(COMPONENTS_CSS, /\.mc-kwt tbody tr\.mc-det > td\{border-bottom-color:var\(--mc-sel-line\)\}/);
  // The tint alone marks the open row: its keyword keeps its weight.
  assert.doesNotMatch(COMPONENTS_CSS, /tr\.mc-open \.mc-kw-btn \.mc-kw\{[^}]*font-weight/);
  // Two columns follow the table's own width, not the window's: page 1 beside the details above 520px, stacked below.
  const wide = COMPONENTS_CSS.match(/@container mc-kw \(min-width:521px\)\{([\s\S]*?)\n\}/)[1];
  assert.match(wide, /\.mc-kwt \.mc-det-grid\{grid-template-columns:minmax\(0,1\.5fr\) minmax\(0,1fr\);gap:24px\}/);
  assert.match(wide, /\.mc-kwt \.mc-det-grid\.mc-det-solo\{grid-template-columns:minmax\(0,1fr\);gap:0\}/);
  // Each column is capped and scrolls inside, so an open row never makes the page long.
  assert.match(wide, /\.mc-kwt \.mc-det-grid > \*\{max-height:340px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin\}/);
  // A capped column scrolls inside, so a keyboard reaches it too.
  assert.match(COMPONENTS_SCRIPT, /'"><div class="mc-det-main" tabindex="0">' \+/);
  assert.match(COMPONENTS_SCRIPT, /'<aside class="mc-det-notes" tabindex="0" aria-label="'/);
  assert.match(wide, /\.mc-kwt \.mc-det-grid > :focus-visible\{outline:2px solid var\(--mc-link\);outline-offset:2px;border-radius:4px\}/);
  const stacked = COMPONENTS_CSS.match(/@container mc-kw \(max-width:520px\)\{([\s\S]*?)\n\}/)[1];
  assert.match(stacked, /\.mc-kwt \.mc-det-grid\{grid-template-columns:minmax\(0,1fr\);gap:14px\}\s*\.mc-kwt \.mc-det-notes\{border-left:0;border-top:1px solid var\(--mc-hair\);padding:12px 0 0\}/);
  // The window's own rule (stack at 860px or less) is weaker than the table's, so a wide table in a narrow window keeps two columns.
  assert.match(COMPONENTS_CSS, /@media \(max-width:860px\)\{\.mc-det-grid\{grid-template-columns:minmax\(0,1fr\)/);
  // In a details column of 330px or less a fact's label sits above its value.
  assert.match(COMPONENTS_CSS, /\.mc-kwt \.mc-det-notes\{container:mc-kw-notes \/ inline-size\}/);
  assert.match(COMPONENTS_CSS, /@container mc-kw-notes \(max-width:330px\)\{\s*\.mc-kwt \.mc-det-notes \.mc-dn-facts > div\{grid-template-columns:minmax\(0,1fr\);gap:1px\}/);
});

test('keyword table: in a narrow box it keeps every column', () => {
  // The scroll box is a container; under 560px the cells tighten, and no column is hidden.
  assert.match(COMPONENTS_CSS, /\.mc-kw-card \.mc-tw\{container:mc-kw \/ inline-size\}/);
  const narrow = COMPONENTS_CSS.match(/@container mc-kw \(max-width:559px\)\{([\s\S]*?)\n\}/)[1];
  assert.doesNotMatch(narrow, /display:none/);
  assert.match(narrow, /\.mc-kwt thead th\[scope\],\.mc-kwt tbody tr\[data-w\] > td\{padding-left:4px;padding-right:4px\}/);
  assert.match(narrow, /\.mc-kwt td\.mc-k1\{min-width:120px\}/);
  assert.match(narrow, /\.mc-kwt td\.mc-top \.mc-stack \.mc-av\{width:20px;height:20px;margin-left:-11px\}/);
  // A long topic label is cut with an ellipsis; the chip's title has all of it.
  assert.match(narrow, /\.mc-kwt td\.mc-cl \.mc-clu\{display:inline-block;max-width:92px;overflow:hidden;text-overflow:ellipsis/);
  assert.match(COMPONENTS_SCRIPT, /'<span class="mc-clu" title="' \+ esc\(c\.label\) \+ '" style="--c:'/);
  // The phone layout comes later in the stylesheet, so it still wins there.
  assert.ok(COMPONENTS_CSS.indexOf('@container mc-kw') < COMPONENTS_CSS.indexOf('.mc-kwt td.mc-k1{min-width:0}'));
});

test('a picked share row filters a table by tag', () => {
  const { render } = renderers();
  const rows = render.articleRows({ rows: [
    { label: 'fernhill app', series: [20, 37], tag: { label: 'Branded' } },
    { label: 'fernhill', series: [18, 13], tag: { label: 'Branded' } },
    { label: 'castellan pricing', series: [2, 0], tag: { label: 'Non-branded' } },
    { label: 'no tag', series: [1, 2] },
  ] });
  const names = (key, tag) => [...render.filterArticles(rows, key, tag)].map((r) => r.label).join(', ');
  assert.equal(names('all', 'Branded'), 'fernhill app, fernhill');
  assert.equal(names('down', 'Branded'), 'fernhill');
  assert.equal(names('up', 'Non-branded'), '');
  assert.equal(names('all', 'Private queries'), '');
  assert.equal(names('all', null), 'fernhill app, fernhill, castellan pricing, no tag');
  assert.equal(names('all'), names('all', null));
  // The table takes the tag from outside; the share card's rows are buttons that say which one is picked.
  assert.match(COMPONENTS_SCRIPT, /tag: function \(label, emptyText\) \{ tagOnly = label == null \|\| label === '' \? null : String\(label\); tagNone = emptyText \|\| ''; render\(\); \}/);
  assert.match(COMPONENTS_SCRIPT, /emit\('mc:share-select', \{ id: el\.id \|\| '', label: picked, selected: picked != null \}\);/);
  assert.match(COMPONENTS_SCRIPT, /role="button" tabindex="0" data-pick="' \+ esc\(r\.label\) \+ '" aria-pressed="/);
  assert.match(COMPONENTS_CSS, /\.mc-share-picked \.mc-share-pick\[aria-pressed="false"\]\{opacity:\.55\}/);
});

test('a count in a tab sits in a round badge', () => {
  assert.match(COMPONENTS_CSS, /\.mc-seg button b\{display:inline-flex;[^}]*border-radius:999px;\s*background:color-mix\(in srgb,var\(--mc-ink\) 8%,transparent\)/);
  assert.match(COMPONENTS_CSS, /\.mc-seg button\[aria-pressed="true"\] b\{background:var\(--mc-sunk\);color:var\(--mc-ink\)\}/);
});

test('task table: a reader can add tasks, kept in the browser or on the host', () => {
  const { render } = renderers();
  // The counts take the reader's own tasks as one more group.
  const sum = render.taskSummary([{ tasks: [{ id: 'a', done: true }, { id: 'b' }] }, { tasks: [{ id: 'own-1', done: false }, { id: 'own-2', done: true }] }]);
  assert.deepEqual([sum.total, sum.done, sum.open], [4, 2, 2]);
  assert.match(COMPONENTS_SCRIPT, /var canAdd = d\.add === true, adding = false, own = \[\];/);
  assert.match(COMPONENTS_SCRIPT, /var sharedUrl = canAdd && d\.shared === true && root\.fetch \? \(d\.sharedUrl \|\| '_shared\/tasks'\) : null/);
  assert.match(COMPONENTS_SCRIPT, /if \(r\.own\) \{ change\(\{ op: 'done', id: r\.id, done: next \}, shown\); return; \}/);
  assert.match(COMPONENTS_SCRIPT, /change\(\{ op: 'remove', id: openId \}, function \(ok\) \{/);
  assert.match(COMPONENTS_SCRIPT, /esc\(L\('add', 'Add a task'\)\)/);
  assert.match(COMPONENTS_CSS, /\.mc-task-add\{flex:none;margin-top:6px;padding-top:6px;border-top:1px solid var\(--mc-hair\)\}/);
});

test('side panels: the name is in the head, and a goal lists one property with one value', () => {
  const { render } = renderers();
  const facts = (g, p) => [...render.goalFacts(g, p)].map((f) => `${f.label}: ${f.value}`);
  // The goal's own facts win; rows without a value are left out.
  assert.deepEqual(facts({ metric: 'ignored', facts: [{ label: 'Now', value: 'Position 12.6' }, { label: 'Target', value: 'Position 1' }, { label: 'Empty', value: '' }] }),
    ['Now: Position 12.6', 'Target: Position 1']);
  assert.deepEqual(facts({ metric: '9 demo requests last week' }), ['Now: 9 demo requests last week']);
  assert.deepEqual(facts({ value: 22, target: 60, unit: 'articles live' }), ['Now: 22 articles live', 'Target: 60 articles live']);
  assert.deepEqual(facts({}, { done: 2, total: 4 }), ['Tasks: 2 of 4 done']);
  assert.deepEqual(facts({ own: true }, { done: 0, total: 0 }), []);
  // Each panel's head carries its name; the small label is gone.
  assert.equal([...COMPONENTS_SCRIPT.matchAll(/'<div class="mc-drawer-head"><h4 class="mc-drawer-title" id="' \+ drawer\.id \+ '-t">'/g)].length, 3);
  assert.doesNotMatch(COMPONENTS_SCRIPT, /mc-drawer-kicker/);
  assert.match(COMPONENTS_SCRIPT, /bar\(p\.pct\) \+ '<span>' \+ Math\.round\(p\.pct \* 100\) \+ '%<\/span><\/span>'/);
  assert.match(COMPONENTS_CSS, /\.mc-goal-prog\{display:flex;align-items:center;gap:10px;min-width:0\}/);
});

test('added goals and tasks go to the host only when it takes writes', () => {
  // A report without a password can be read but not written: the host says writable: false, and the list stays in the browser.
  assert.match(COMPONENTS_SCRIPT, /if \(Array\.isArray\(j\.goals\) && j\.writable !== false\) \{ own = j\.goals; onHost = true; refresh\(\); \}/);
  assert.match(COMPONENTS_SCRIPT, /if \(!Array\.isArray\(j\.tasks\) \|\| j\.writable === false\) return;/);
});

test('the demo data is invented: every address is on a reserved name and every image is an inline SVG', () => {
  const texts = COMPONENT_NAMES.map((name) => [name, JSON.stringify(componentFixture(name))])
    .concat(GALLERY_ITEMS.map((item) => [`${item.id} (gallery)`, copyText(item)]));
  for (const [name, text] of texts) {
    // .example is reserved for documentation (RFC 2606), as is example.com; w3.org is the SVG namespace.
    for (const [, host] of text.matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*)/gi)) {
      assert.match(host, /(^|\.)example$|^(www\.)?example\.com$|^www\.w3\.org$/, `${name}: ${host}`);
    }
    for (const [uri] of text.matchAll(/data:[a-z]+\/[a-z0-9.+-]+/gi)) assert.equal(uri, 'data:image/svg+xml', name);
  }
});

test('every component in the library has a renderer, demo data and styles', () => {
  const { names } = renderers();
  assert.deepEqual([...names].sort(), [...COMPONENT_NAMES].sort());
  for (const name of COMPONENT_NAMES) assert.equal(typeof componentFixture(name), 'object', name);
  // Every mc- class the script writes is styled or documented as a hook; spot-check one per component.
  for (const cls of ['.mc-chart', '.mc-line-chart', '.mc-lc-tip', '.mc-secnav-btn', '.mc-kwt', '.mc-spark-card', '.mc-cbc', '.mc-pbc', '.mc-pbc-other', '.mc-dialog', '.mc-pages', '.mc-copy pre', '.mc-copy-label', '.mc-share-bar', '.mc-share-val', '.mc-tasks', '.mc-check', '.mc-drawer', '.mc-rt', '.mc-team', '.mc-impact-bars', '.mc-person', '.mc-avatar', '.mc-milestone', '.mc-ms-badge', '.mc-articles', '.mc-scroll thead th', '.mc-kpis', '.mc-kpi-value', '.mc-trend', '.mc-pill.mc-ok', '.mc-pill.mc-bad']) {
    assert.ok(COMPONENTS_CSS.includes(cls), cls);
  }
  // The stylesheet stays in its own namespace: no bare token names a report might define.
  assert.doesNotMatch(COMPONENTS_CSS, /var\(--(?!mc-|c\))/);
});

test('line chart: several lanes of counts stack under the axis, and one lane draws as before', () => {
  const { render } = renderers();
  const points = [
    { label: 'October 2026', short: 'Oct', value: 88410, counts: [12, 118] },
    { label: 'November 2026', short: 'Nov', value: 71260, counts: [21, 0] },
  ];
  const lanes = [{ label: 'New articles', color: 'impr' }, { label: 'Changes', color: 'ctr' }];
  const rows = render.lineChartLanes({ points, lanes });
  assert.deepEqual(rows.map((r) => [r.def.label, [...r.counts].join(',')]), [['New articles', '12,21'], ['Changes', '118,0']]);
  // A lane nobody counts in is left out, and the old single lane reads the same way.
  assert.equal(render.lineChartLanes({ points: points.map((p) => ({ ...p, counts: [p.counts[0], 0] })), lanes }).length, 1);
  assert.deepEqual([...render.lineChartLanes({ points: [{ value: 1, count: 3 }, { value: 2 }], lane: { label: 'Posts' } })[0].counts], [3, 0]);
  assert.equal(render.lineChartLanes({ points: [{ value: 1 }] }).length, 0);

  const svg = render.lineChartSvg({ points, lanes }, 1000, 370);
  // Two bands, each with its label; only the first lane drops a line from the curve.
  assert.equal([...svg.matchAll(/fill="#f4f5f8"\/>/g)].length, 2);
  assert.match(svg, />NEW ARTICLES<\/text>/);
  assert.match(svg, />CHANGES<\/text>/);
  assert.equal([...svg.matchAll(/stroke-dasharray="2 3"/g)].length, 2);
  assert.match(svg, />118<\/text>/);
  // The plot gives up one more lane of height: the baseline sits 40px higher than with a single lane.
  const one = render.lineChartSvg({ points: points.map((p) => ({ ...p, count: p.counts[0] })), lane: lanes[0] }, 1000, 370);
  const base = (s) => Number(s.match(/<line x1="52" x2="976" y1="(\d+)" y2="\1" stroke="#e3e6eb"\/>/)[1]);
  assert.equal(base(one) - base(svg), 40);
});

test('chart views: a view lays its fields over the card and leaves the rest', () => {
  const { render } = renderers();
  const base = { title: 'Sessions', caption: 'GA4', views: [{ label: 'Organic', points: [1] }, { label: 'Blog', title: 'Blog sessions', points: [2] }] };
  const second = render.withView(base, 1);
  assert.deepEqual({ ...second, points: [...second.points] }, { title: 'Blog sessions', caption: 'GA4', points: [2] });
  assert.equal(render.withView(base, 0).title, 'Sessions');
  const plain = { title: 'No views' };
  assert.equal(render.withView(plain, 0), plain);
  assert.match(COMPONENTS_SCRIPT, /viewTabs\(base, view, 'mc-lc-views'\)/);
  assert.ok(COMPONENTS_CSS.includes('.mc-lc-views'));
});

test('ranking table: a position reads by its page, and the change by the position before', () => {
  const { render } = renderers();
  const view = (r) => { const v = render.rankView(r); return `${v.position} ${v.tone} ${v.move} | ${v.change}`; };
  assert.deepEqual([
    { position: 7, previous: 5 },
    { position: 3, previous: 14 },
    { position: 12, previous: 12 },
    { position: 37 },
    { position: null, previous: 9 },
    { position: 8.4, previous: 9.1 },
    { position: 2, previous: 4, change: 'Back on page 1' },
  ].map(view), [
    '7 ok down | ↓ from 5', '3 ok up | ↑ from 14', '12 warn flat | No change', '37 neutral new | New', '– mute none | Was 9',
    '8.4 ok up | ↑ from 9.1', '2 ok up | Back on page 1',
  ]);
  // The demo is Tidepool's priority keywords for November: one rose, three slipped, one held and one is new.
  const data = componentFixture('ranking-table');
  assert.ok(data.rows.length >= 5);
  assert.deepEqual(data.rows.map((r) => render.rankView(r).move), ['up', 'down', 'flat', 'down', 'new', 'down']);
  assert.ok(data.rows.every((r) => r.top && r.top.domain.endsWith('.example') && r.top.href.includes(r.top.domain)));
});

test('lift table: a cell is green when its value rose and red when it fell', () => {
  const { render } = renderers();
  const cell = (c) => { const v = render.liftCell(c); return `${v.from}>${v.to} ${v.tone}`; };
  assert.deepEqual([
    { from: '30%', to: '43%' }, { from: '36%', to: '35%' }, { from: '9%', to: '9%' }, { from: '36%', to: '35%', tone: 'flat' }, { to: 'New' }, '12%', null,
  ].map(cell), ['30%>43% up', '36%>35% down', '9%>9% flat', '36%>35% flat', '>New flat', '>12% flat', '> flat']);
  const data = componentFixture('lift-table');
  // Every row has a cell per column; the benchmark row closes the table and opens nothing.
  assert.ok(data.rows.every((r) => r.cells.length === data.columns.length));
  assert.equal(data.rows.at(-1).benchmark, true);
  assert.equal(data.rows.at(-1).details, undefined);
  assert.ok(data.rows.slice(0, -1).every((r) => r.details.length > 0));
});

test('heatmap table: a value sits between the ends of its scale', () => {
  const { render } = renderers();
  assert.deepEqual([0, 50, 100, 140, -5].map((v) => render.heatLevel(v, { min: 0, max: 100 })), [0, 50, 100, 100, 0]);
  assert.equal(render.heatLevel(15, { min: 10, max: 20 }), 50);
  assert.equal(render.heatLevel(43), 43);
  assert.equal(render.heatLevel(null), null);
  assert.equal(render.heatLevel('', { min: 0, max: 10 }), null);
  assert.equal(render.heatLevel(5, { min: 5, max: 5 }), 0);
  const data = componentFixture('heatmap-table');
  assert.ok(data.rows.every((r) => r.values.length === data.columns.length && r.lead.length === data.lead.length));
  assert.equal(data.columns.filter((c) => c.me).length, 1);
});

test('the new tables are styled, and the competitor table marks the client', () => {
  for (const cls of ['.mc-cmp-me', '.mc-cmp-logo', '.mc-rank-pos', '.mc-rank-top', '.mc-lift-tog', '.mc-lift-det', '.mc-heat-cell', '.mc-heat-me', '.mc-heat-legend', '.mc-card-sum', '.mc-kpi-label-x']) {
    assert.ok(COMPONENTS_CSS.includes(cls), cls);
  }
  // The ranking table: a third for the keyword, the rest shared evenly, and no typewriter font.
  assert.ok(COMPONENTS_CSS.includes('.mc-rank{table-layout:fixed;min-width:620px}'));
  assert.ok(COMPONENTS_CSS.includes('.mc-rank th:first-child{width:32%}'));
  assert.match(COMPONENTS_CSS, /\.mc-rank \.mc-kw\{font:500 13px\/1\.35 var\(--mc-f-ui\)/);
  const data = componentFixture('competitor-table');
  assert.equal(data.rows.filter((r) => r.me).length, 1);
  assert.ok(data.rows.every((r) => r.values.length === data.columns.length && r.series.length > 1));
});

test('month tabs: a year runs Jan to Dec, and the year of the current month starts open', () => {
  const { render } = renderers();
  // spread: the renderers run in their own realm, and deepEqual compares prototypes
  const view = [...render.monthTabsView({
    current: '2026-02',
    months: ['2025-11', { id: '2025-12', href: '/reports/dec/' }, '2026-01', { id: '2026-02', href: '/reports/feb/', title: 'February' }, 'soon', '2026-13', null],
  })];
  assert.deepEqual(view.map((g) => `${g.year} ${g.open}`), ['2026 true', '2025 false']);
  assert.ok(view.every((g) => g.months.length === 12));
  assert.equal([...view[0].months].map((m) => m.state).slice(0, 3).join(), 'on,current,off');
  assert.equal(view[0].months.filter((m) => m.state === 'off').length, 10);
  assert.equal(view[1].months.filter((m) => m.state === 'on').map((m) => m.label).join(' '), 'Nov Dec');
  assert.deepEqual({ ...view[0].months[1] }, { id: '2026-02', label: 'Feb', state: 'current', href: '/reports/feb/', title: 'February' });
  assert.equal(view[1].months[11].href, '/reports/dec/');
  // No current month: the newest year opens. Other month names replace Jan to Dec.
  const names = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const plain = [...render.monthTabsView({ months: ['2024-05', '2026-03'], monthNames: names })];
  assert.deepEqual(plain.map((g) => `${g.year} ${g.open}`), ['2026 true', '2024 false']);
  assert.equal(plain[0].months[2].label, 'Mär');
  assert.equal(render.monthTabsView({}).length, 0);
});

test('the client title and the month tabs are drawn from a monthly report\'s top bar', () => {
  const title = componentFixture('client-title');
  assert.equal(`${title.name} ${title.report}`, 'Tidepool monthly reports');
  // dock: true moves the title into the report host's top bar, where there is one and room for it.
  assert.match(COMPONENTS_SCRIPT, /var slot = d\.dock === true && doc\.querySelector \? doc\.querySelector\('\[data-host-title\]'\) : null;/);
  // Docking goes by the layout width: a zoomed-out phone reports a wider innerWidth.
  assert.match(COMPONENTS_SCRIPT, /var page = \(doc\.documentElement && doc\.documentElement\.clientWidth\) \|\| root\.innerWidth;\s*var dock = !\(page <= 720\);/);
  assert.ok(COMPONENTS_CSS.includes('.mc-ct-docked{display:none}'));
  assert.match(title.logo, /^data:image\/svg\+xml,/);
  const tabs = componentFixture('month-tabs');
  assert.ok(tabs.months.includes(tabs.current));
  const { render } = renderers();
  const [year] = render.monthTabsView(tabs);
  assert.equal(year.months.filter((m) => m.state === 'off').map((m) => m.label).join(), 'Dec');
  for (const cls of ['.mc-ct-logo', '.mc-mt-tog', '.mc-mt-months[hidden]', '.mc-mt-m[aria-current]', '.mc-mt-m:disabled']) {
    assert.ok(COMPONENTS_CSS.includes(cls), cls);
  }
  assert.match(COMPONENTS_SCRIPT, /mc:month-select/);
});

test('multi-line chart: endValues prints each line’s last value at its end, moved apart where two would meet', () => {
  const { render } = renderers();
  assert.deepEqual([...render.spreadLabels([50, 10, 52, 100], 13)], [50, 10, 63, 100]);
  assert.deepEqual([...render.spreadLabels([90, 95, 99], 13, 100)], [74, 87, 100]);
  assert.deepEqual([...render.spreadLabels([20, 60], 13, 100)], [20, 60]);
  assert.equal(render.spreadLabels([], 13, 100).length, 0);
  const data = {
    title: 'Visibility over time', suffix: '%', labels: ['Sep', 'Oct', 'Nov'],
    series: [
      { label: 'All', color: 'ink', values: [41, 44, 43] },
      { label: 'ChatGPT', color: 'visits', values: [42, 47, 55] },
      { label: 'Overviews', color: 'clicks', values: [44, 54, 54] },
      { label: 'Gone', muted: true, values: [28, null, null] },
    ],
  };
  // Off by default: the plot keeps its right edge and nothing is printed at the ends.
  const plain = render.multiLineSvg(data, 800, 300);
  assert.doesNotMatch(plain, /mc-mlc-end/);
  assert.equal(render.multiLineGeometry(data, 800, 300).R, 20);
  const on = { ...data, endValues: true };
  const g = render.multiLineGeometry(on, 800, 300);
  assert.ok(g.R >= 16 + 3 * 6.6);
  const svg = render.multiLineSvg(on, 800, 300);
  const ends = [...svg.matchAll(/<text class="mc-mlc-end" x="([\d.]+)" y="([\d.]+)"[^>]*fill="(#[0-9a-f]+)">([^<]+)<\/text>/g)];
  // One per line that reaches the last period, right of the last point, in the line's colour.
  assert.deepEqual(ends.map((m) => `${m[4]} ${m[3]}`), ['43% #131722', '55% #1f9d55', '54% #3a86f0']);
  assert.ok(ends.every((m) => Number(m[1]) === g.x(2) + 10));
  // 55% and 54% are a point apart: their labels keep 13px between them.
  const ys = ends.map((m) => Number(m[2])).sort((a, b) => a - b);
  assert.ok(ys.every((v, i) => !i || v - ys[i - 1] >= 13));
  // A series with its own value text ends in that text, as in the legend (42.6 would round to 43%).
  const own = render.multiLineSvg({ ...on, series: [{ label: 'All', values: [41, 44, 42.6], value: '42%' }] }, 800, 300);
  assert.match(own, /class="mc-mlc-end"[^>]*>42%<\/text>/);
  // A hidden line has no label, and the plot does not move.
  const fewer = render.multiLineSvg(on, 800, 300, null, { 1: true });
  assert.equal([...fewer.matchAll(/mc-mlc-end/g)].length, 2);
  assert.match(COMPONENTS_SCRIPT, /logoImg\(s\.logo\) \+ esc\(s\.label\)/);
  for (const rule of ['.mc-mlc-head .mc-card-hint{margin:0 0 0 auto;text-align:right}', '.mc-lc-views{margin:8px 0 14px}', '.mc-mlc-k .mc-logo{background:none}']) {
    assert.ok(COMPONENTS_CSS.includes(rule), rule);
  }
});

test('monthly priorities: the goals card with other words, a step where a goal has a task', () => {
  const { render } = renderers();
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const data = componentFixture('monthly-priorities');
  const card = plain(render.prioritiesAsGoals(data));
  // Tidepool's November priorities: two, each due by the end of the year. One step of four is done.
  assert.deepEqual(card.goals.map((g) => `${g.title} | ${g.label} | ${g.due} | ${g.tasks.length}`),
    ['Website redesign | ETA: EoY | EoY | 2', 'Technical fixes | ETA: EoY | EoY | 2']);
  assert.deepEqual(card.goals[0].tasks[0], {
    id: 'p0-s0', title: 'Website launch', done: true,
    note: 'The new site is live. We are checking redirects, indexing and tracking to make sure everything carried over.',
  });
  assert.deepEqual(card.goals[0].facts, [{ label: 'Steps', value: '1 of 2 done' }]);
  // The goals card works out the rest: half of the first priority, none of the second.
  assert.deepEqual(card.goals.map((g) => plain(render.goalProgress(g))).map((p) => `${p.pct} ${p.label} ${p.reached}`), ['0.5 ETA: EoY false', '0 ETA: EoY false']);
  // Its words are a priority's, and a report's own labels win.
  assert.equal(card.title, 'Monthly priorities');
  assert.equal(card.add, true);
  assert.equal(card.shared, false);
  assert.equal(`${card.labels.add} | ${card.labels.addTitle} | ${card.labels.due} | ${card.labels.reached}`, 'Add a priority | Priority | ETA | done');
  assert.equal(render.prioritiesAsGoals({ labels: { add: 'New priority' } }).labels.add, 'New priority');
  // What a reader adds is kept apart from added goals: its own place in the browser and on the host.
  assert.equal(`${card.storageKey} ${card.sharedUrl} ${card.sharedKey}`, 'priorities _shared/priorities priorities');
  assert.match(COMPONENTS_SCRIPT, /function listOf\(j\) \{ if \(j && d\.sharedKey && Array\.isArray\(j\[d\.sharedKey\]\)\) j\.goals = j\[d\.sharedKey\]; return j; \}/);
  assert.match(COMPONENTS_SCRIPT, /mounts\['monthly-priorities'\] = function \(el, d\) \{ return mounts\['goal-list'\]\(el, prioritiesAsGoals\(d\)\); \};/);
  // A priority's impact is the task table's mark: three bars and the word, in a column of its own.
  assert.deepEqual(card.goals.map((g) => g.impact), ['High', 'Medium']);
  assert.equal(render.impactHtml('Medium'), '<span class="mc-impact" title="Impact: Medium"><span class="mc-impact-bars" aria-hidden="true"><i class="mc-on"></i><i class="mc-on"></i><i></i></span><span>Medium</span></span>');
  assert.match(render.impactHtml(3, 'Effort'), /title="Effort: High".*(<i class="mc-on"><\/i>){3}<\/span><span>High<\/span>/);
  assert.match(COMPONENTS_SCRIPT, /if \(type === 'impact'\) return impactHtml\(v, col\.label\);/);
  assert.match(COMPONENTS_SCRIPT, /var showImpact = !detail && goals\.some\(function \(g\) \{ return g\.impact != null && g\.impact !== ''; \}\);/);
  assert.ok(COMPONENTS_CSS.includes('.mc-goals-impact .mc-goal-row,.mc-goal-cols{grid-template-columns:20px minmax(0,1fr) 82px 14px}'));
  assert.equal(card.labels.name, 'Priority');
  // Each priority is a detailed item: numbered, its eta beside the tag, its steps' text as the summary, the steps done in the chip.
  assert.equal(`${card.rows} ${card.numbered}`, 'detail true');
  assert.deepEqual(card.goals.map((g) => `${g.context} | ${g.chip}`), ['ETA: EoY | 1 of 2 steps done', 'ETA: EoY | 0 of 2 steps done']);
  assert.match(card.goals[0].summary, /^Website launch: The new site is live\. .* Blog redesign: Next we turn to the blog/);
  assert.equal(render.prioritiesAsGoals({ priorities: [{ title: 'a', summary: 'In short.', tag: 'Quick win', progress: 0.5, steps: ['x'] }] }).goals[0].summary, 'In short.');
  assert.equal(render.prioritiesAsGoals({ priorities: [{ title: 'a', tag: 'Quick win', progress: 0.5, steps: ['x'] }] }).goals[0].chip, undefined);
  assert.match(COMPONENTS_SCRIPT, /var detail = d\.rows === 'detail';/);
  assert.match(COMPONENTS_SCRIPT, /'<span class="mc-goal-chip"><b>' \+ esc\(L\('progress', 'Progress'\)\) \+ ':<\/b>' \+ bar\(p\.pct\)/);
  for (const cls of ['.mc-goal-rich{', '.mc-goal-tag{', '.mc-goal-sum{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2', '.mc-goal-chip .mc-goal-bar{flex:none;width:96px}']) {
    assert.ok(COMPONENTS_CSS.includes(cls), cls);
  }
  // Without an eta the row counts steps; plain text is a step; no steps is no facts row.
  const bare = plain(render.prioritiesAsGoals({ priorities: [{ title: 'Links', steps: ['Audit', { title: 'Fix', done: true }] }, { title: 'Later', progress: 0.25 }] }));
  assert.deepEqual(bare.goals.map((g) => g.label), ['1 of 2 steps done', '0 of 0 steps done']);
  assert.deepEqual(bare.goals[0].tasks.map((t) => `${t.id} ${t.title} ${t.done}`), ['p0-s0 Audit false', 'p0-s1 Fix true']);
  assert.equal(bare.goals[1].facts, undefined);
  assert.equal(bare.goals[1].progress, 0.25);
  // The add form's inputs show focus by their border, not by a blue ring; a step's text sits under its title.
  assert.ok(COMPONENTS_CSS.includes('.mc-goal-form input:focus,.mc-goal-form input:focus-visible{outline:none;border-color:var(--mc-ink-3)}'));
  assert.ok(COMPONENTS_CSS.includes('.mc-goal-task-t small{display:inline-block;'));
  assert.doesNotMatch(COMPONENTS_CSS, /mc-prio/);
});

test('news card: the month in words, beside a number and a chart that show it', () => {
  const { render } = renderers();
  assert.deepEqual([14200, 10200, 1250000, 950, 0.527, 13000].map((v) => render.shortNumber(v)), ['14.2k', '10.2k', '1.3M', '950', '0.53', '13k']);
  const tone = (k) => render.newsKpiTone(k);
  assert.deepEqual([
    { change: '−30%' }, { change: '-3 points' }, { change: '+8 points' }, { change: 'No change' }, { change: '+2', lowerIsBetter: true },
    { change: '−4', lowerIsBetter: true }, { change: '−30%', tone: 'flat' }, {}, null,
  ].map(tone), ['down', 'down', 'up', 'flat', 'down', 'up', 'flat', 'flat', 'flat']);
  // Bars: one group each, its text above it, grey for the week before; the axis runs in round steps.
  const chart = { type: 'bar', label: 'Google clicks', bars: [{ label: 'Week before', value: 14200, color: 'before' }, { label: 'Week after', value: 10200 }] };
  const svg = render.newsBarsSvg(chart, 520, 250);
  assert.match(svg, /^<svg viewBox="0 0 520 250" font-family="Geist, sans-serif" role="img" aria-label="Google clicks: Week before 14.2k, Week after 10.2k">/);
  assert.equal([...svg.matchAll(/<g class="mc-news-bar">/g)].length, 2);
  assert.deepEqual([...svg.matchAll(/font-weight="600" fill="#131722">([^<]+)<\/text>/g)].map((m) => m[1]), ['14.2k', '10.2k']);
  assert.deepEqual([...svg.matchAll(/<rect [^>]*fill="(#[0-9a-f]+)"/g)].map((m) => m[1]), ['#c4c9d2', '#3a86f0']);
  assert.deepEqual([...svg.matchAll(/text-anchor="end">([^<]+)<\/text>/g)].map((m) => m[1]), ['0', '5k', '10k', '15k']);
  // A bar's own text and a suffix; logos sit under the axis, above the labels.
  const engines = render.newsBarsSvg({ type: 'bar', suffix: '%', bars: [{ label: 'ChatGPT', value: 59, logo: 'data:image/svg+xml,%3Csvg/%3E' }, { label: 'Perplexity', value: 26, text: '26% (−12)' }] }, 520, 250);
  assert.match(engines, /<image href="data:image\/svg\+xml,%3Csvg\/%3E"/);
  assert.match(engines, />59%<\/text>/);
  assert.match(engines, />26% \(−12\)<\/text>/);
  assert.equal(render.newsBarsSvg({ bars: [] }, 520, 250), '');
  // The demo is Tidepool's November: the core update, in words and as the months of the year.
  const data = componentFixture('news-card');
  assert.equal(data.label, 'November news');
  assert.deepEqual(data.views.map((v) => `${v.label} | ${v.chart.type} | ${v.kpi.value} | ${v.kpi.change}`),
    ['Organic clicks | line | 62,580 | −13%', 'Organic impressions | line | 3.12M | −16%', 'AEO | line | 41% | −2 points']);
  // Every tab runs over the same months, so the plot stays where it is; AEO has values from September on.
  assert.deepEqual(data.views.map((v) => v.chart.points.map((p) => p.short).join(' ')), Array(3).fill('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov'));
  assert.deepEqual(data.views[2].chart.points.map((p) => p.value), [null, null, null, null, null, null, null, null, 38, 42.3, 40.6]);
  const frames = data.views.map((v) => render.newsLineSvg(v.chart, 452, 250));
  const xs = (svg) => [...svg.matchAll(/text-anchor="middle">(Jan|Mar|May|Jul|Sep|Nov)<\/text>/g)].map((m) => m.index > 0 && /x="([\d.]+)" y="[\d.]+" text-anchor="middle">$/.exec(svg.slice(0, m.index + 'text-anchor="middle">'.length))[1]);
  assert.deepEqual(xs(frames[1]), xs(frames[0]));
  assert.deepEqual(xs(frames[2]), xs(frames[0]));
  assert.equal(xs(frames[0]).length, 6);
  // A line view: round steps on the axis, the update marks, and a gap before the first value.
  assert.deepEqual([...frames[0].matchAll(/text-anchor="end">([^<]+)<\/text>/g)].map((m) => m[1]), ['0', '20k', '40k', '60k', '80k', '100k']);
  assert.equal([...frames[0].matchAll(/stroke="#c27400"/g)].length, 3);
  assert.equal([...frames[0].matchAll(/<circle class="mc-news-pt"/g)].length, 11);
  assert.equal([...frames[2].matchAll(/<circle class="mc-news-pt"/g)].length, 3);
  // The number is the KPI above the plot; a point says its own as a tooltip.
  assert.match(frames[0], /<title>November 2026: 62,580<\/title>/);
  assert.match(frames[1], /<title>November 2026: 3\.1M<\/title>/);
  assert.match(frames[2], /<title>November 2026: 41%<\/title>/);
  assert.doesNotMatch(frames[0], /mc-news-end/);
  assert.match(frames[2], /text-anchor="end">60%<\/text>/);
  assert.equal(render.newsLineSvg({ points: [{ label: 'a', value: null }] }, 452, 250), '');
  assert.equal(render.newsLineSvg({}, 452, 250), '');
  assert.ok(data.items.every((i) => i.lead && typeof i.text === 'string'));
  // A line view has its own plot, in the bars' frame.
  assert.match(COMPONENTS_SCRIPT, /typeOf\(v\) === 'bar' \? newsBarsSvg\(v\.chart, W, H\) : newsLineSvg\(v\.chart, W, H\)/);
  // A tab carries its view's name.
  assert.match(COMPONENTS_SCRIPT, /if \(d\.viewTabs !== 'icons'\) return '<button type="button" data-v="' \+ i \+ '" aria-pressed="' \+ \(i === view \? 'true' : 'false'\) \+ '">' \+ esc\(name\) \+ '<\/button>';/);
  assert.match(COMPONENTS_SCRIPT, /aria-label="' \+ esc\(name\) \+ '" title="' \+ esc\(name\) \+ '">/);
  // The card stacks by its own width, so it also fits a column beside another card.
  assert.ok(COMPONENTS_CSS.includes('.mc-news-box{container:mc-news / inline-size}'));
  assert.ok(COMPONENTS_CSS.includes('@container mc-news (max-width:560px){.mc-news{grid-template-columns:minmax(0,1fr)}'));
  assert.match(COMPONENTS_SCRIPT, /el\.classList\.add\('mc-news-box'\);/);
  for (const cls of ['.mc-news{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)', '.mc-news-side{', '.mc-news-kpi-v b{font-size:26px', '.mc-news-chart{position:relative;width:100%;height:250px']) {
    assert.ok(COMPONENTS_CSS.includes(cls), cls);
  }
});

test('news card: a percentage that fell or rose is marked, by its sign or by the words around it', () => {
  const { render } = renderers();
  const marks = (t) => [...render.trendParts(t)].filter((p) => p.pct).map((p) => `${p.pct} ${p.dir}`);
  // The demo's November note: both falls are found, the plain numbers are left alone.
  const note = componentFixture('news-card').items;
  assert.deepEqual(marks(`${note[1].lead} ${note[1].text}`), ['28% down', '37% down']);
  assert.deepEqual(marks('Tidepool’s Google clicks fell 28% week on week (14.2k to 10.2k), and the holiday itself was down 37% (1.9k to 1.2k).'), ['28% down', '37% down']);
  assert.deepEqual(marks('Blog clicks fell from 3.1k the week before the update to 1.7k after it.'), []);
  // A sign decides; so does a word up to three words before, or the noun right after.
  assert.deepEqual(marks('Sign-ups −10% and sessions +8.5%.'), ['−10% down', '+8.5% up']);
  assert.deepEqual(marks('Visibility rose by nearly 12%. Traffic dropped 5 %.'), ['12% up', '5 % down']);
  assert.deepEqual(marks('A 12% increase in clicks, after a 7% drop.'), ['12% up', '7% down']);
  assert.deepEqual(marks('ChatGPT is at 59%, up from 51%.'), ['51% up']);
  // No direction, another sentence, or a range: plain text.
  assert.deepEqual(marks('Tidepool is named in 41% of answers.'), []);
  assert.deepEqual(marks('Traffic fell. Now 30% of visits are branded.'), []);
  assert.deepEqual(marks('We expect a move of 10-30% this quarter.'), []);
  // The parts keep the whole text, in order, and the mark is a small graph before the number.
  const text = 'Clicks fell 30% week on week.';
  assert.equal([...render.trendParts(text)].map((p) => p.pct || p.text).join(''), text);
  assert.deepEqual([...render.trendParts('No numbers here <b>')].map((p) => ({ ...p })), [{ text: 'No numbers here <b>' }]);
  const html = render.trendHtml('Clicks fell 30%, <b> then +8%');
  assert.match(html, /^Clicks fell <span class="mc-trend mc-down"><svg [^>]*>.*?<\/svg>30%<\/span>, &lt;b&gt; then <span class="mc-trend mc-up"><svg/);
  assert.match(COMPONENTS_SCRIPT, /function words\(t\) \{ return d\.trends === false \? esc\(t\) : trendHtml\(t\); \}/);
  for (const rule of ['.mc-trend.mc-down{color:var(--mc-bad)}', '.mc-trend.mc-up{color:var(--mc-good)}', '.mc-trend svg{display:inline-block;']) {
    assert.ok(COMPONENTS_CSS.includes(rule), rule);
  }
});

test('activity calendar: a month in weeks, its work by kind and by day, and every item a finished task', () => {
  const { render } = renderers();
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const weeks = (m, start) => [...render.calendarWeeks(m, start)].map((w) => [...w].map((n) => (n == null ? '.' : n)).join(' '));
  // November 2026 starts on a Sunday: five full rows from Sunday, six from Monday.
  assert.deepEqual(weeks('2026-11'), ['1 2 3 4 5 6 7', '8 9 10 11 12 13 14', '15 16 17 18 19 20 21', '22 23 24 25 26 27 28', '29 30 . . . . .']);
  assert.deepEqual(weeks('2026-11', 'monday'), ['. . . . . . 1', '2 3 4 5 6 7 8', '9 10 11 12 13 14 15', '16 17 18 19 20 21 22', '23 24 25 26 27 28 29', '30 . . . . . .']);
  assert.deepEqual(weeks('2028-02').at(-1), '27 28 29 . . . .');
  assert.deepEqual(weeks('2026-13'), []);
  assert.deepEqual(weeks('soon'), []);
  const by = render.activityByDay([{ date: '2026-11-06', title: 'a' }, { date: '2026-11-06', title: 'b' }, { date: '2026-11-30', title: 'c' }, { date: '2026-10-31', title: 'x' }, { title: 'y' }, null], '2026-11');
  assert.deepEqual(Object.keys(by), ['6', '30']);
  assert.deepEqual([...by[6]].map((i) => i.title), ['a', 'b']);
  // The demo is Tidepool's November: 18 new articles on 8 days, the busiest the 6th; the other work has no day on record.
  const data = componentFixture('activity-calendar');
  const days = render.activityByDay(data.items, data.month);
  assert.equal(data.items.length, 18);
  assert.equal(Object.keys(days).length, 8);
  assert.equal(days[6].length, 5);
  // Its kinds, in order: what is counted, what the tab says, and a shade of green each.
  const kinds = plain(render.activityKinds(data));
  assert.deepEqual(kinds.map((k) => `${k.key} | ${k.label} | ${k.count} | ${k.dated}`), [
    'type:article | New articles published | 18 | true', 'total:0 | Full content refreshes | 4 | false', 'total:1 | Articles updated | 96 | false',
    'total:2 | Backlinks built | 11 | false', 'total:3 | AI citations live | 13 | false',
  ]);
  assert.deepEqual(kinds.map((k) => k.color), ['#12793a', '#1f9d55', '#00937a', '#4aa86f', '#7dbb8f']);
  assert.equal(render.activityKinds({ types: [{ id: 'a', label: 'post', color: 'impr' }] })[0].color, 'impr');
  // Every item is a finished task; a total is one task that reads as a sentence. A tab keeps one kind, a day one day.
  const all = plain(render.activityTasks(data, 'all', null));
  assert.equal(all.reduce((n, g) => n + g.tasks.length, 0), 22);
  assert.ok(all.every((g) => g.tasks.every((t) => t.done === true)));
  assert.deepEqual(all.slice(1).map((g) => g.tasks[0].title), ['4 full content refreshes', '96 articles updated', '11 backlinks built', '13 AI citations live']);
  assert.deepEqual(all[0].tasks[0], { id: 'act-0', title: data.items[0].title, done: true, date: 'Nov 2', links: [{ label: 'Open', href: data.items[0].href }] });
  assert.deepEqual(plain(render.activityTasks(data, 'total:1', null)).map((g) => `${g.title} ${g.tasks.length}`), ['Articles updated 1']);
  const sixth = plain(render.activityTasks(data, 'all', 6));
  assert.deepEqual(sixth.map((g) => `${g.title} ${g.tasks.length}`), ['New article 5']);
  assert.equal(render.activityTasks(data, 'total:1', 6).length, 0);
  // The table is the task table itself, without its own tabs; the Type column shows where it has the whole width.
  assert.match(COMPONENTS_SCRIPT, /mounts\['task-table'\]\(box\.firstChild, tableData\(\)\);/);
  assert.match(COMPONENTS_SCRIPT, /title: '', tabs: false, wrap: false, remember: false, storageKey: 'activity-' \+ month, maxHeight: bodyH - 2, groupColumn: view === 'tasks'/);
  assert.match(COMPONENTS_SCRIPT, /if \(d\.tabs === false\) filter = 'all';/);
  // Square days: the body is as tall as the month's weeks, five or six of them, and so is the list.
  assert.deepEqual([5, 6, 4].map((w) => render.activityBodyHeight(w)), [235, 279, 192]);
  assert.match(COMPONENTS_SCRIPT, /style="--mc-act-h:' \+ bodyH \+ 'px"/);
  assert.ok(COMPONENTS_CSS.includes('aspect-ratio:1 / 1;min-width:0;'));
  // The notes beside the counts are blue.
  assert.match(COMPONENTS_SCRIPT, /\(k\.note \? pillHtml\(k\.note, 'info'\) : ''\)/);
  // A picked day narrows the table only in the Calendar view, and a task takes one line.
  assert.match(COMPONENTS_SCRIPT, /function shownDay\(\) \{ return view === 'calendar' \? day : null; \}/);
  assert.match(COMPONENTS_SCRIPT, /if \(table && d\.wrap === false\) \{ table\.classList\.add\('mc-flex-first'\); table\.classList\.add\('mc-task-oneline'\); \}/);
  assert.ok(COMPONENTS_CSS.includes('.mc-task-oneline .mc-task-title{flex:1 1 auto;overflow:hidden;white-space:nowrap;'));
  assert.doesNotMatch(COMPONENTS_CSS, /mc-act-legend|mc-act-bar|mc-act-foot/);
  // One height for both views: the month's column closes and the table takes the room.
  for (const cls of ['.mc-act-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))', '.mc-act-on{background:color-mix(in srgb,var(--mc-heat,var(--mc-visits)) var(--mc-heat-p,18%),var(--mc-bg))',
    '.mc-act-box{container:mc-act / inline-size}', '.mc-act-table .mc-task-card{padding:0;border:0', '.mc-tasks-bare .mc-task-card > .mc-card-head{display:none}',
    '.mc-act-body{grid-template-columns:320px minmax(0,1fr);gap:0;height:var(--mc-act-h,236px);', '.mc-act[data-view="tasks"] .mc-act-body{grid-template-columns:0px minmax(0,1fr)}']) {
    assert.ok(COMPONENTS_CSS.includes(cls), cls);
  }
});

test('handover chart: from under to, the totals of the last day, and a dated marker', () => {
  const { render } = renderers();
  const data = componentFixture('handover-chart');
  assert.equal(data.series.length, 28);
  const tot = render.handoverTotals(data);
  assert.deepEqual([tot.from, tot.to, tot.days], [9, 307, 28]);                 // Dec 19: 9 clicks still on the old address, 307 on the new
  assert.ok(tot.to > tot.from && tot.toSum < tot.fromSum);                       // the new address leads by the end; over four weeks the old one still has more
  const svg = render.handoverSvg(data, 760);
  assert.match(svg, /<polygon class="mc-hand-from"[^>]*fill="#c4c9d2"/);      // the old state in the "before" grey, drawn first
  assert.match(svg, /<polygon class="mc-hand-to"[^>]*fill="#3a86f0"/);        // the new state in clicks blue, on top
  assert.equal((svg.match(/stroke-dasharray="3 3"/g) || []).length, 2);         // two markers
  assert.match(svg, />Move started</);
  assert.match(svg, />Core update done</);
  assert.match(svg, /<circle [^>]*fill="#3a86f0"/);                             // the end dot sits on the stacked top
  assert.equal(render.handoverSvg({ series: [] }, 600), '');
});

test('pair table: rows sort by both states together, the change reads against the baseline, bars scale to the largest row', () => {
  const { render } = renderers();
  const data = componentFixture('pair-table');
  const rows = render.pairRows(data);
  assert.equal(rows[0].label, 'Headline Generator');
  assert.deepEqual([rows[0].from, rows[0].to, rows[0].both, rows[0].before], [72, 649, 721, 423]);
  assert.equal(rows[0].change, '+70%');
  assert.equal(rows[0].tone, 'up');
  assert.equal(rows[0].fromW + rows[0].toW, 100);                                // the largest row fills its bar
  assert.ok(rows.every((r, i) => !i || rows[i - 1].both >= r.both));           // largest first
  // The demo has every case: pages that gained on the move, one whose old address is still live, one that lost, and new ones.
  assert.deepEqual(rows.map((r) => r.change), ['+70%', '+103%', '+143%', '−16%', '−46%', 'new', 'new']);
  // A row's two weeks are the last fourteen days of its 28-day trend.
  const week = (list, from) => list.slice(from, from + 7).reduce((a, b) => a + b, 0);
  for (const r of data.rows) {
    for (const side of [r.from, r.to]) assert.deepEqual([side.value, side.was], [week(side.series, 21), week(side.series, 14)], r.label);
  }
  // A page with no baseline shows "new" when it has clicks, nothing when it has none; sort: false keeps the order.
  const small = render.pairRows({ sort: false, rows: [{ label: 'b', from: { value: 0 }, to: { value: 3 }, before: 0 }, { label: 'a', from: { value: 5 }, to: { value: 5 }, before: 20 }] });
  assert.deepEqual(small.map((r) => `${r.label} ${r.both} ${r.change} ${r.tone}`), ['b 3 new up', 'a 10 −50% down']);
  // The stacked strip draws two polygons and nothing for an empty row.
  assert.equal((render.stackSpark([1, 2], [0, 3]).match(/<polygon/g) || []).length, 2);
  assert.equal(render.stackSpark([], []), '');
});

test('goal list: a reader adds tasks in a goal\'s side panel, kept as the task table\'s reader tasks', () => {
  const { render } = renderers();
  const p = (g, isDone) => JSON.parse(JSON.stringify(render.goalProgress(g, isDone)));
  const goal = { id: 'demos', title: 'Demos', tasks: [{ id: 't1', title: 'Ship the form', done: true }] };
  // The reader's tasks for a goal come after its own, and count in "n / m" and in its progress.
  const mine = [{ id: 'own-1', title: 'Send the topic list', done: false }, { id: 'own-2', title: 'Approve the brief', done: true }];
  const withMine = render.goalWithTasks(goal, mine);
  assert.deepEqual(withMine.tasks.map((t) => t.id), ['t1', 'own-1', 'own-2']);
  assert.deepEqual(p(withMine), { pct: 2 / 3, label: '2 of 3 tasks done', reached: false, done: 2, total: 3 });
  assert.equal(p(withMine, () => true).reached, true);
  // The goal itself is left as it was; without reader tasks it is passed through.
  assert.equal(goal.tasks.length, 1);
  assert.equal(render.goalWithTasks(goal, []), goal);
  assert.equal(render.goalWithTasks(goal, null), goal);
  // A goal measured by numbers keeps its progress and still counts the task; so does a reader's own goal.
  assert.deepEqual(p(render.goalWithTasks({ id: 'map', value: 22, target: 60, unit: 'articles live' }, mine)),
    { pct: 22 / 60, label: '22 of 60 articles live', reached: false, done: 1, total: 2 });
  assert.deepEqual(p(render.goalWithTasks({ id: 'g-1', title: 'Mine', label: 'Added by you', progress: 0, own: true }, mine)),
    { pct: 0, label: 'Added by you', reached: false, done: 1, total: 2 });

  // The task table keeps the goal's id on the task, in the browser and in what it sends to the host.
  assert.match(COMPONENTS_SCRIPT, /own\.push\(\{ id: 'own-' \+ Date\.now\(\)\.toString\(36\), title: c\.title, note: c\.note, done: false, goal: c\.goal \}\);/);
  assert.match(COMPONENTS_SCRIPT, /function addTask\(title, note, after, goal\) \{/);
  assert.match(COMPONENTS_SCRIPT, /if \(goal != null && goal !== ''\) c\.goal = String\(goal\)\.slice\(0, 80\);/);
  // Its own form opens and closes only for tasks added under the table.
  assert.match(COMPONENTS_SCRIPT, /if \(c\.goal == null\) adding = !ok;/);
  // One form for both places, and the table tells the goals when its reader tasks change.
  assert.match(COMPONENTS_SCRIPT, /\(canAdd \? '<div class="mc-task-add">' \+ addHtml\(adding\) \+ '<\/div>' : ''\)/);
  assert.match(COMPONENTS_SCRIPT, /\(addable \? '<div class="mc-task-add">' \+ table\(\)\.addForm\(addingTask\) \+ '<\/div>' : ''\)/);
  assert.match(COMPONENTS_SCRIPT, /new root\.CustomEvent\('mc:tasks-change', \{ bubbles: true, detail: \{ id: el\.id \|\| '' \} \}\)/);
  assert.match(COMPONENTS_SCRIPT, /doc\.addEventListener\('mc:tasks-change', refresh\);/);
  // The form shows only where the linked table takes reader tasks and the goal has an id to keep them by.
  assert.match(COMPONENTS_SCRIPT, /function canTask\(g\) \{ var tb = table\(\); return !!\(g\.id != null && tb && tb\.canAdd && tb\.add && tb\.forGoal && tb\.addForm\); \}/);
  assert.match(COMPONENTS_SCRIPT, /table\(\)\.add\(f\.title\.value, f\.note\.value, function \(ok\) \{ addingTask = !ok; refresh\(\); \}, g\.id\);/);
  // A reader's own goal lists tasks only where one can be added.
  assert.match(COMPONENTS_SCRIPT, /\(addable \? taskList : ''\)/);
  // In the side panel the form has one field a line.
  assert.match(COMPONENTS_CSS, /\.mc-drawer \.mc-task-add \.mc-goal-form\{grid-template-columns:minmax\(0,1fr\)\}/);

  // The gallery shows it: the goal list's demo points at the task table's, which takes reader tasks.
  const page = componentLibraryPage();
  assert.match(page, /<div data-mc="task-table" id="lib-tasks"><script type="application\/json">/);
  const block = (name) => JSON.parse(page.match(new RegExp(`<div data-mc="${name}"[^>]*><script type="application/json">([\\s\\S]*?)</script>`))[1]);
  assert.equal(block('task-table').add, true);
  assert.equal(block('goal-list').taskTable, 'lib-tasks');
  assert.ok(block('goal-list').goals.every((g) => g.id));
});
