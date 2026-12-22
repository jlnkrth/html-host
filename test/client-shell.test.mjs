import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildApp, DEMO_CLIENT } from '../src/app.mjs';
import { hashPassword } from '../src/auth.mjs';
import { CLIENT_SHELL_CSS, CLIENT_SHELL_SCRIPT, PAGER_CARDS_CSS } from '../src/client-shell.mjs';
import { injectHostHeader } from '../src/report-tools.mjs';

const ORIGIN = 'https://reports.example.com';
const UPLOAD_PASSWORD = 'team upload password';
const ADMIN_PASSWORD = 'team admin password';
const OWNER_KEY = 'owner-key-for-client-shell-tests';
const CLIENTS = [
  { slug: 'northwind', name: 'Northwind' },
  { slug: 'brightside', name: 'Brightside' },
  { slug: 're', name: 'Re' },
];

async function createFixture(t) {
  return (await createFixtureWithDir(t)).app;
}

async function createFixtureWithDir(t) {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-client-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword(ADMIN_PASSWORD),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    clientProvider: async () => CLIENTS,
    secureCookies: false,
    logger: false,
  });
  t.after(() => app.close());
  return { app, storageDir };
}

function multipart(fields, html) {
  const boundary = '----host-client-shell-boundary';
  const chunks = [];
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="index.html"\r\nContent-Type: text/html\r\n\r\n`,
  ));
  chunks.push(Buffer.from(html));
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { boundary, payload: Buffer.concat(chunks) };
}

const PAGE = (title) => `<!doctype html><html><head><title>${title}</title></head><body>
<nav class="toc" id="toc"></nav>
<section class="sec" id="one" data-nav-title="One"><h2>One</h2><p>${title} part one</p></section>
<section class="sec" id="two" data-nav-title="Two"><h2>Two</h2></section>
</body></html>`;

async function apiUpload(app, fields, html = PAGE(fields.slug), { replace = false, ownerKey = OWNER_KEY } = {}) {
  const body = multipart(fields, html);
  return app.inject({
    method: 'POST',
    url: replace ? `/upload/api/reports/${fields.slug}/replace` : '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': ownerKey,
      'content-type': `multipart/form-data; boundary=${body.boundary}`,
    },
    payload: replace ? multipart({ ...fields, slug: undefined }, html).payload : body.payload,
  });
}

async function setClientPassword(app, client, password, { admin = true } = {}) {
  return app.inject({
    method: 'POST',
    url: `/upload/api/clients/${client}/password`,
    headers: admin
      ? { 'x-admin-password': ADMIN_PASSWORD }
      : { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': OWNER_KEY },
    payload: { password },
  });
}

async function unlock(app, slug, password) {
  return app.inject({
    method: 'POST',
    url: `/reports/${slug}/unlock`,
    headers: { origin: ORIGIN },
    payload: { password },
  });
}

function cookieOf(response) {
  return String(response.headers['set-cookie']).split(';', 1)[0];
}

test('uploads carry report details; the client must be an active client', async (t) => {
  const app = await createFixture(t);
  const published = await apiUpload(app, {
    slug: 'northwind-weekly-a',
    title: '  Weekly   report ',
    reportDate: '2026-11-27',
    reportType: 'Weekly',
    clientSlug: 'northwind',
  });
  assert.equal(published.statusCode, 201);

  const page = await app.inject({ method: 'GET', url: '/reports/northwind-weekly-a/' });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /data-host-client-shell data-client="northwind" data-slug="northwind-weekly-a"/);
  assert.match(page.body, /data-archive="\/reports\/_clients\/northwind\/index\.json"/);

  const archive = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' });
  assert.equal(archive.statusCode, 200);
  const listed = archive.json();
  // Upload time breaks ties on one report date, in the archive and in the shell.
  assert.match(listed.reports[0].createdAt, /^\d{4}-\d\d-\d\dT/);
  delete listed.reports[0].createdAt;
  assert.deepEqual(listed, {
    client: { slug: 'northwind', name: 'Northwind' },
    reports: [{
      slug: 'northwind-weekly-a',
      title: 'Weekly report',
      reportDate: '2026-11-27',
      reportType: 'weekly',
      url: '/reports/northwind-weekly-a/',
    }],
  });

  const unknownClient = await apiUpload(app, { slug: 'bad-client', clientSlug: 'nobody-here' });
  assert.equal(unknownClient.statusCode, 400);
  assert.equal(unknownClient.json().error, 'INVALID_CLIENT');
  const badDate = await apiUpload(app, { slug: 'bad-date', reportDate: '2026-02-30' });
  assert.equal(badDate.statusCode, 400);
  assert.equal(badDate.json().error, 'INVALID_REPORT_DATE');
  const badType = await apiUpload(app, { slug: 'bad-type', reportType: 'weekly report!' });
  assert.equal(badType.statusCode, 400);
});

test('the reserved demo client needs no entry in the client list and shows its own name', async (t) => {
  const app = await createFixture(t);
  assert.ok(!CLIENTS.some((client) => client.slug === DEMO_CLIENT.slug));

  const published = await apiUpload(app, {
    slug: 'demo-weekly-a', title: 'Weekly report', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'demo',
  });
  assert.equal(published.statusCode, 201);
  const page = await app.inject({ method: 'GET', url: '/reports/demo-weekly-a/' });
  assert.match(page.body, /data-host-client-shell data-client="demo" data-slug="demo-weekly-a"/);

  // The details route tags an existing report with it too.
  await apiUpload(app, { slug: 'demo-roadmap' });
  const tagged = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/demo-roadmap/details',
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': OWNER_KEY },
    payload: { title: 'Roadmap', reportDate: '2026-12-07', reportType: 'roadmap', clientSlug: 'demo' },
  });
  assert.equal(tagged.statusCode, 200);

  const archive = (await app.inject({ method: 'GET', url: '/reports/_clients/demo/index.json' })).json();
  assert.deepEqual(archive.client, { slug: 'demo', name: 'Demo client' });
  assert.deepEqual(archive.reports.map((report) => report.slug), ['demo-roadmap', 'demo-weekly-a']);

  // Only that slug: any other client the list does not name is still refused.
  const lookalike = await apiUpload(app, { slug: 'demo-lookalike', clientSlug: 'demo-co' });
  assert.equal(lookalike.statusCode, 400);
  assert.equal(lookalike.json().error, 'INVALID_CLIENT');
});

test('the admin client route takes the demo client and still refuses unknown ones', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'admin-tagged' });
  const login = await app.inject({
    method: 'POST', url: '/upload/admin/login', headers: { origin: ORIGIN }, payload: { password: ADMIN_PASSWORD },
  });
  const cookie = cookieOf(login);
  const dashboard = await app.inject({ method: 'GET', url: '/upload/admin', headers: { cookie } });
  const csrf = dashboard.body.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  assert.ok(csrf);
  const assign = (clientSlug) => app.inject({
    method: 'POST',
    url: '/upload/admin/reports/admin-tagged/client',
    headers: { origin: ORIGIN, cookie, 'x-csrf-token': csrf },
    payload: { clientSlug },
  });

  const demo = await assign('demo');
  assert.equal(demo.statusCode, 200);
  assert.deepEqual(demo.json(), { ok: true, slug: 'admin-tagged', clientSlug: 'demo' });
  const unknown = await assign('nobody-here');
  assert.equal(unknown.statusCode, 400);
  assert.equal(unknown.json().error, 'INVALID_CLIENT');
  const listed = await assign('northwind');
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.json().clientSlug, 'northwind');
});

test('details survive a replace, can change with it, and a team replace cannot touch them', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, {
    slug: 'kept-details', title: 'Roadmap', reportDate: '2026-12-07', reportType: 'roadmap', clientSlug: 'northwind',
  });

  const replaced = await apiUpload(app, { slug: 'kept-details' }, PAGE('second version'), { replace: true });
  assert.equal(replaced.statusCode, 200);
  let archive = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).json();
  assert.deepEqual(archive.reports.map((r) => [r.slug, r.title, r.reportDate, r.reportType]),
    [['kept-details', 'Roadmap', '2026-12-07', 'roadmap']]);

  const retitled = await apiUpload(app, { slug: 'kept-details', title: 'Roadmap v2' }, PAGE('third'), { replace: true });
  assert.equal(retitled.statusCode, 200);
  archive = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).json();
  assert.equal(archive.reports[0].title, 'Roadmap v2');

  const teammate = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/kept-details/replace',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': 'someone-elses-owner-key-1234',
      'x-team-replace': '1',
      'content-type': `multipart/form-data; boundary=${multipart({}, 'x').boundary}`,
    },
    payload: multipart({ clientSlug: 'brightside' }, PAGE('teammate')).payload,
  });
  assert.equal(teammate.statusCode, 403);
  assert.equal(teammate.json().error, 'TEAM_REPLACE_FILES_ONLY');
});

test('the details route tags an existing report without a new version', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'older-weekly', password: 'weekly viewer password' });
  const unlocked = await unlock(app, 'older-weekly', 'weekly viewer password');
  assert.equal(unlocked.statusCode, 200);
  const reportCookie = cookieOf(unlocked);

  const tagged = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/older-weekly/details',
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': OWNER_KEY },
    payload: { title: 'Weekly · Nov 6', reportDate: '2026-11-06', reportType: 'weekly', clientSlug: 'northwind' },
  });
  assert.equal(tagged.statusCode, 200);
  assert.deepEqual(tagged.json(), {
    ok: true, slug: 'older-weekly', title: 'Weekly · Nov 6', reportDate: '2026-11-06', reportType: 'weekly', clientSlug: 'northwind', redirectTo: null, audience: null,
  });
  // Same version: the viewer's existing unlock still opens it.
  const page = await app.inject({ method: 'GET', url: '/reports/older-weekly/', headers: { cookie: reportCookie } });
  assert.match(page.body, /older-weekly part one/);

  const notOwner = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/older-weekly/details',
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': 'someone-elses-owner-key-1234' },
    payload: { title: 'Hijacked' },
  });
  assert.equal(notOwner.statusCode, 403);

  // Client slugs can be 2 characters ("re").
  const shortClient = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/older-weekly/details',
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': OWNER_KEY },
    payload: { clientSlug: 're' },
  });
  assert.equal(shortClient.statusCode, 200);
  assert.equal(shortClient.json().clientSlug, 're');

  const cleared = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/older-weekly/details',
    headers: { 'x-admin-password': ADMIN_PASSWORD },
    payload: { reportType: '' },
  });
  assert.equal(cleared.json().reportType, null);
  const archive = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).json();
  assert.deepEqual(archive.reports, []);
});

test('one client password opens every report of that client, not another client\'s', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'northwind-plan', reportDate: '2026-10-16', reportType: 'plan', clientSlug: 'northwind', password: 'plan own password' });
  await apiUpload(app, { slug: 'northwind-weekly', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'brightside-weekly', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'brightside', password: 'brightside own password' });

  const byUploader = await setClientPassword(app, 'northwind', 'northwind client password', { admin: false });
  assert.equal(byUploader.statusCode, 403);
  const set = await setClientPassword(app, 'northwind', 'northwind client password');
  assert.equal(set.statusCode, 200);
  assert.deepEqual(set.json(), { ok: true, clientSlug: 'northwind', protected: true });

  // The open weekly is gated now; the archive is closed to anonymous viewers.
  const gate = await app.inject({ method: 'GET', url: '/reports/northwind-weekly/' });
  assert.match(gate.body, /type="password"/);
  assert.doesNotMatch(gate.body, /northwind-weekly part one/);
  const lockedArchive = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' });
  assert.equal(lockedArchive.statusCode, 401);

  const wrong = await unlock(app, 'northwind-weekly', 'not the password');
  assert.equal(wrong.statusCode, 401);
  const unlocked = await unlock(app, 'northwind-weekly', 'northwind client password');
  assert.equal(unlocked.statusCode, 200);
  assert.deepEqual(unlocked.json(), { ok: true, scope: 'client' });
  assert.match(unlocked.headers['set-cookie'], /^html_host_client_northwind=/);
  assert.match(unlocked.headers['set-cookie'], /Path=\/reports\/;/);
  const cookie = cookieOf(unlocked);

  // One unlock: both Northwind reports (one with its own password too) and the archive.
  for (const slug of ['northwind-weekly', 'northwind-plan']) {
    const page = await app.inject({ method: 'GET', url: `/reports/${slug}/`, headers: { cookie } });
    assert.match(page.body, new RegExp(`${slug} part one`));
  }
  const archive = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json', headers: { cookie } });
  assert.equal(archive.statusCode, 200);
  assert.deepEqual(archive.json().reports.map((r) => r.slug), ['northwind-weekly', 'northwind-plan']);
  // Not Brightside's.
  const other = await app.inject({ method: 'GET', url: '/reports/brightside-weekly/', headers: { cookie } });
  assert.match(other.body, /type="password"/);

  // The report's own (older) password still works, and in a locked folder it
  // opens the folder too: its report cookie plus the client cookie.
  const own = await unlock(app, 'northwind-plan', 'plan own password');
  assert.equal(own.statusCode, 200);
  assert.deepEqual(own.json(), { ok: true, scope: 'client' });
  const ownCookies = [].concat(own.headers['set-cookie']);
  assert.equal(ownCookies.length, 2);
  assert.match(ownCookies[0], /^html_host_page_northwind-plan=.*Path=\/reports\/northwind-plan\//);
  assert.match(ownCookies[1], /^html_host_client_northwind=.*Path=\/reports\/;/);

  // A replace (new version) keeps the client unlock working.
  await apiUpload(app, { slug: 'northwind-weekly' }, PAGE('northwind-weekly v2'), { replace: true });
  const afterReplace = await app.inject({ method: 'GET', url: '/reports/northwind-weekly/', headers: { cookie } });
  assert.match(afterReplace.body, /northwind-weekly v2 part one/);

  // Changing the client password signs everyone out.
  await setClientPassword(app, 'northwind', 'a new northwind password');
  const signedOut = await app.inject({ method: 'GET', url: '/reports/northwind-weekly/', headers: { cookie } });
  assert.match(signedOut.body, /type="password"/);

  // Removing it opens the folder again (reports without their own password).
  await setClientPassword(app, 'northwind', '');
  const open = await app.inject({ method: 'GET', url: '/reports/northwind-weekly/' });
  assert.match(open.body, /northwind-weekly v2 part one/);
});

test('the archive is newest first, lists only typed client reports, and hides password reports from anonymous viewers', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'w-oct-30', title: 'Weekly · Oct 30', reportDate: '2026-10-30', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'roadmap-q4', title: 'Roadmap', reportDate: '2026-12-07', reportType: 'roadmap', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'w-dec-04', title: 'Weekly · Dec 4', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'northwind', password: 'dec four password' });
  await apiUpload(app, { slug: 'article-page', clientSlug: 'northwind' }); // no reportType: not in the archive
  await apiUpload(app, { slug: 'brightside-plan', reportDate: '2026-12-01', reportType: 'plan', clientSlug: 'brightside' });

  const anonymous = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).json();
  assert.deepEqual(anonymous.reports.map((r) => r.slug), ['roadmap-q4', 'w-oct-30']);

  const login = await app.inject({ method: 'POST', url: '/upload/login', headers: { origin: ORIGIN }, payload: { password: UPLOAD_PASSWORD } });
  const teammate = (await app.inject({
    method: 'GET', url: '/reports/_clients/northwind/index.json', headers: { cookie: cookieOf(login) },
  })).json();
  assert.deepEqual(teammate.reports.map((r) => r.slug), ['roadmap-q4', 'w-dec-04', 'w-oct-30']);

  const latest = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/latest' });
  assert.equal(latest.statusCode, 302);
  assert.equal(latest.headers.location, '/reports/roadmap-q4/');
  const none = await app.inject({ method: 'GET', url: '/reports/_clients/nobody-here/latest' });
  assert.equal(none.statusCode, 404);
});

test('the shell and the client header are only added to client reports in the archive', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'typed-report', reportDate: '2026-12-07', reportType: 'plan', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'untyped-client-page', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'no-client-report' });

  const typed = (await app.inject({ method: 'GET', url: '/reports/typed-report/' })).body;
  assert.match(typed, /<script src="\/html\/client-shell\.js\?v=1" defer data-host-client-shell/);
  assert.match(typed, /data-host-client-shell-style/);
  // Fragments get a viewport meta so phones use the shell's phone layout.
  assert.match(typed, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  // Anonymous viewer: logo (to the client's newest report) and Copy link, no app nav.
  assert.match(typed, /<a class="host-brand" href="\/reports\/typed-report\/"/);
  assert.doesNotMatch(typed, /class="host-nav-group"/);
  assert.match(typed, /data-host-label>Copy link</);

  const untyped = (await app.inject({ method: 'GET', url: '/reports/untyped-client-page/' })).body;
  assert.doesNotMatch(untyped, /data-host-client-shell/);
  // A page filed under the client without a type still leads to its newest report.
  assert.match(untyped, /<a class="host-brand" href="\/reports\/typed-report\/"/);
  const plain = (await app.inject({ method: 'GET', url: '/reports/no-client-report/' })).body;
  assert.doesNotMatch(plain, /data-host-client-shell/);
  assert.match(plain, /<span class="host-brand"/);

  const script = await app.inject({ method: 'GET', url: '/html/client-shell.js' });
  assert.equal(script.statusCode, 200);
  assert.match(script.headers['content-type'], /text\/javascript/);
  assert.match(script.body, /host-client-shell/);
});

test('the latest link follows the archive: it never names a report the viewer could not list', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'roadmap-q4', title: 'Roadmap', reportDate: '2026-12-01', reportType: 'roadmap', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'w-dec-04', title: 'Weekly · Dec 4', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'northwind', password: 'dec four password' });

  // Anonymous: the newest report has its own password, so the link skips it.
  let latest = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/latest' });
  assert.equal(latest.statusCode, 302);
  assert.equal(latest.headers.location, '/reports/roadmap-q4/');
  assert.match(String(latest.headers['cache-control']), /no-store/);

  // A teammate sees every report.
  const login = await app.inject({ method: 'POST', url: '/upload/login', headers: { origin: ORIGIN }, payload: { password: UPLOAD_PASSWORD } });
  latest = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/latest', headers: { cookie: cookieOf(login) } });
  assert.equal(latest.headers.location, '/reports/w-dec-04/');

  // A client password locks the link like the archive: it shows the client's
  // own password page, which names no report. Its cookie opens both.
  assert.equal((await setClientPassword(app, 'northwind', 'northwind client password')).statusCode, 200);
  latest = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/latest' });
  assert.equal(latest.statusCode, 200);
  assert.equal(latest.headers.location, undefined);
  assert.match(latest.body, /id="unlock-form"/);
  assert.match(latest.body, /<meta name="unlock-url" content="\/reports\/_clients\/northwind\/unlock">/);
  assert.match(latest.body, /Northwind(&#39;|&#x27;|')s reports/);
  assert.doesNotMatch(latest.body, /w-dec-04|roadmap-q4/);
  const client = cookieOf(await unlock(app, 'roadmap-q4', 'northwind client password'));
  latest = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/latest', headers: { cookie: client } });
  assert.equal(latest.headers.location, '/reports/w-dec-04/');
});

function cookiesOf(response) {
  return [].concat(response.headers['set-cookie'] ?? []).map((cookie) => cookie.split(';', 1)[0]).join('; ');
}

test('an older report password opens a locked client\'s folder: archive, other reports and logo', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'w-nov-27', title: 'Weekly · Nov 27', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'w-dec-04', title: 'Weekly · Dec 4', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'northwind', password: 'dec four password' });
  await setClientPassword(app, 'northwind', 'northwind client password');

  const own = await unlock(app, 'w-dec-04', 'dec four password');
  assert.equal(own.statusCode, 200);
  const cookie = cookiesOf(own);
  const archive = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json', headers: { cookie } });
  assert.equal(archive.statusCode, 200);
  assert.deepEqual(archive.json().reports.map((r) => r.slug), ['w-dec-04', 'w-nov-27']);
  // The other report opens without another password, and the logo leads to the newest.
  const other = await app.inject({ method: 'GET', url: '/reports/w-nov-27/', headers: { cookie } });
  assert.match(other.body, /w-nov-27 part one/);
  assert.match(other.body, /<a class="host-brand" href="\/reports\/w-dec-04\/"/);

  // With no client password there is no folder to open: just the report.
  await setClientPassword(app, 'northwind', '');
  const plain = await unlock(app, 'w-dec-04', 'dec four password');
  assert.deepEqual(plain.json(), { ok: true });
  assert.equal(typeof plain.headers['set-cookie'], 'string');
});

test('the latest link\'s password page unlocks the client, then lands on the newest report', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'roadmap-q4', reportDate: '2026-12-07', reportType: 'roadmap', clientSlug: 'northwind', password: 'plan own password' });
  await apiUpload(app, { slug: 'w-dec-04', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'brightside-weekly', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'brightside' });
  await setClientPassword(app, 'northwind', 'northwind client password');
  const clientUnlock = (password, headers = { origin: ORIGIN }, client = 'northwind') => app.inject({
    method: 'POST', url: `/reports/_clients/${client}/unlock`, headers, payload: { password },
  });

  assert.equal((await clientUnlock('northwind client password', {})).json().error, 'INVALID_ORIGIN');
  assert.equal((await clientUnlock('not the password')).statusCode, 401);
  // The gate for the whole folder takes the client password only.
  assert.equal((await clientUnlock('plan own password')).statusCode, 401);
  assert.equal((await clientUnlock('anything at all', { origin: ORIGIN }, 'brightside')).json().error, 'CLIENT_NOT_PROTECTED');

  const opened = await clientUnlock('northwind client password');
  assert.equal(opened.statusCode, 200);
  assert.deepEqual(opened.json(), { ok: true, scope: 'client' });
  assert.match(opened.headers['set-cookie'], /^html_host_client_northwind=.*Path=\/reports\/;/);
  const latest = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/latest', headers: { cookie: cookieOf(opened) } });
  assert.equal(latest.statusCode, 302);
  assert.equal(latest.headers.location, '/reports/roadmap-q4/');
});

test('the shell carries the open report\'s own entry, which the archive leaves out for its viewer', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'w-oct-30', title: 'Weekly · Oct 30', reportDate: '2026-10-30', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'w-dec-04', title: 'Weekly "Dec 4" & more', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'northwind', password: 'dec four password' });

  const own = cookieOf(await unlock(app, 'w-dec-04', 'dec four password'));
  const page = await app.inject({ method: 'GET', url: '/reports/w-dec-04/', headers: { cookie: own } });
  assert.match(page.body, /data-title="Weekly &quot;Dec 4&quot; &amp; more" data-date="2026-12-04" data-url="\/reports\/w-dec-04\/"/);
  // The archive does not count a report's own cookie (a browser never even sends it there),
  // so the shell has to place the open report itself.
  const archive = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json', headers: { cookie: own } })).json();
  assert.deepEqual(archive.reports.map((r) => r.slug), ['w-oct-30']);

  // An undated report gets an empty date, and the browser script still parses.
  await apiUpload(app, { slug: 'undated', reportType: 'update', clientSlug: 'northwind' });
  const undated = await app.inject({ method: 'GET', url: '/reports/undated/' });
  assert.match(undated.body, /data-title="undated" data-date="" data-url="\/reports\/undated\/"/);
  const script = await app.inject({ method: 'GET', url: '/html/client-shell.js' });
  assert.doesNotThrow(() => new Function(script.body));
});

test('the logo leads to the newest report this viewer can open, never to an error', async (t) => {
  const app = await createFixture(t);
  // A client with no password whose reports all have their own passwords: nothing is public.
  await apiUpload(app, { slug: 'a-older', reportDate: '2026-11-01', reportType: 'weekly', clientSlug: 'brightside', password: 'older own password' });
  await apiUpload(app, { slug: 'a-newer', reportDate: '2026-12-01', reportType: 'weekly', clientSlug: 'brightside', password: 'newer own password' });
  await apiUpload(app, { slug: 'a-notes', clientSlug: 'brightside' });

  const latest = await app.inject({ method: 'GET', url: '/reports/_clients/brightside/latest' });
  assert.equal(latest.statusCode, 404);
  // Opened with its own password, the older report's logo leads to itself, not to that 404.
  const own = cookieOf(await unlock(app, 'a-older', 'older own password'));
  const page = await app.inject({ method: 'GET', url: '/reports/a-older/', headers: { cookie: own } });
  assert.match(page.body, /<a class="host-brand" href="\/reports\/a-older\/"/);
  assert.doesNotMatch(page.body, /_clients\/brightside\/latest/);
  // An untyped page with nothing it may open: the logo is not a link.
  const notes = await app.inject({ method: 'GET', url: '/reports/a-notes/' });
  assert.match(notes.body, /<span class="host-brand"/);
});

test('reports on one date keep the archive\'s order in the shell (newest upload first)', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'same-day-a', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'same-day-b', reportDate: '2026-12-04', reportType: 'update', clientSlug: 'northwind' });
  const archive = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).json();
  assert.deepEqual(archive.reports.map((r) => r.slug), ['same-day-b', 'same-day-a']);
  const page = (await app.inject({ method: 'GET', url: '/reports/same-day-a/' })).body;
  assert.match(page, new RegExp(`data-created="${archive.reports[1].createdAt.replaceAll('.', '\\.')}"`));

  // The browser script places a report the archive left out by date, then upload time.
  const source = (await app.inject({ method: 'GET', url: '/html/client-shell.js' })).body;
  const start = source.indexOf('function withOpenReport');
  const body = source.slice(start, source.indexOf('\n  function ', start + 1));
  const place = (cfg) => new Function('cfg', 'window', `${body}; return withOpenReport;`)(cfg, { location: { pathname: '/x/' } });
  const list = [
    { slug: 'b', reportDate: '2026-12-04', createdAt: '2026-12-04T12:00:00.000Z' },
    { slug: 'a', reportDate: '2026-12-04', createdAt: '2026-12-04T09:00:00.000Z' },
    { slug: 'z', reportDate: '2026-11-27', createdAt: '2026-11-27T09:00:00.000Z' },
  ];
  const order = (cfg) => place(cfg)(list).map((r) => r.slug);
  assert.deepEqual(order({ slug: 'c', date: '2026-12-04', created: '2026-12-04T10:00:00.000Z' }), ['b', 'c', 'a', 'z']);
  assert.deepEqual(order({ slug: 'c', date: '2026-12-04', created: '2026-12-04T13:00:00.000Z' }), ['c', 'b', 'a', 'z']);
  assert.deepEqual(order({ slug: 'c', date: '', created: '' }), ['b', 'a', 'z', 'c']);
});

test('a superseded copy redirects to the report that replaced it, and stays out of the archive', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'w-nov-27', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'w-nov-27-v2', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'a-guide', kind: 'guide' });
  const details = (slug, payload, headers = { 'x-admin-password': ADMIN_PASSWORD }) => app.inject({
    method: 'POST', url: `/upload/api/reports/${slug}/details`, headers, payload,
  });

  const set = await details('w-nov-27', { redirectTo: 'w-nov-27-v2' });
  assert.equal(set.statusCode, 200);
  assert.equal(set.json().redirectTo, 'w-nov-27-v2');
  for (const url of ['/reports/w-nov-27/', '/reports/w-nov-27/index.html']) {
    const hop = await app.inject({ method: 'GET', url });
    assert.equal(hop.statusCode, 302, url);
    assert.equal(hop.headers.location, '/reports/w-nov-27-v2/');
    assert.match(String(hop.headers['cache-control']), /no-store/);
  }
  let archive = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).json();
  assert.deepEqual(archive.reports.map((r) => r.slug), ['w-nov-27-v2']);

  // One hop, no loops, only to reports that exist; owners and admins only.
  assert.equal((await details('w-nov-27-v2', { redirectTo: 'w-nov-27-v2' })).json().error, 'INVALID_REDIRECT');
  assert.equal((await details('w-nov-27-v2', { redirectTo: 'no-such-report' })).json().error, 'INVALID_REDIRECT');
  assert.equal((await details('w-nov-27-v2', { redirectTo: 'w-nov-27' })).json().error, 'INVALID_REDIRECT');
  assert.equal((await details('w-nov-27-v2', { redirectTo: 'a-guide' })).json().error, 'INVALID_REDIRECT');
  assert.equal((await details('w-nov-27-v2', { redirectTo: 'Not A Slug' })).json().error, 'INVALID_SLUG');
  const stranger = await details('w-nov-27', { redirectTo: '' }, { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': 'someone-elses-owner-key-1234' });
  assert.equal(stranger.statusCode, 403);

  // A replace keeps the redirect; clearing it brings the copy back.
  assert.equal((await apiUpload(app, { slug: 'w-nov-27' }, PAGE('w-nov-27 again'), { replace: true })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/reports/w-nov-27/' })).statusCode, 302);
  assert.equal((await details('w-nov-27', { redirectTo: '' })).json().redirectTo, null);
  const back = await app.inject({ method: 'GET', url: '/reports/w-nov-27/' });
  assert.equal(back.statusCode, 200);
  assert.match(back.body, /w-nov-27 again part one/);
  archive = (await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).json();
  assert.deepEqual(archive.reports.map((r) => r.slug).sort(), ['w-nov-27', 'w-nov-27-v2']);
});

test('pager cards: the shell carries their stylesheet and the script draws them', async (t) => {
  assert.ok(CLIENT_SHELL_CSS.includes(PAGER_CARDS_CSS));
  // The column the sections sit in fills the screen; the cards after the open section take the slack above them.
  assert.match(CLIENT_SHELL_CSS, /html\.mcs-ready \.mcs-col\{display:flex;flex-direction:column;/);
  assert.match(CLIENT_SHELL_CSS, /\.mcs-col > \.mcs-pager\{margin-top:auto;margin-bottom:0\}/);
  for (const variant of ['.mcs-pager-card.mcs-next', '.mcs-pager.mcs-stack']) assert.ok(PAGER_CARDS_CSS.includes(variant), variant);

  const app = await createFixture(t);
  const script = await app.inject({ method: 'GET', url: '/html/client-shell.js' });
  assert.match(script.body, /mcs-pager-card/);
  assert.doesNotMatch(script.body, /mcs-btn/);
});

test('the host header keeps 64px (24px on phones) unless the client shell lines it up with the report', () => {
  const page = '<!doctype html><html><head><title>t</title></head><body><p>x</p></body></html>';
  const html = injectHostHeader(page, { brandHref: '/reports/_clients/northwind/latest' });
  assert.match(html, /left:var\(--host-inset-left,64px\)/);
  assert.match(html, /right:var\(--host-inset-right,64px\)/);
  assert.match(html, /\.host-brand\{left:var\(--host-inset-left,24px\)\}/);
});

test('a superseded copy leads on from any path, and its redirect is checked on every visit', async (t) => {
  const { app, storageDir } = await createFixtureWithDir(t);
  for (const slug of ['w-old', 'w-new', 'w-newest', 'x-one', 'x-two']) {
    await apiUpload(app, { slug, reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  }
  await apiUpload(app, { slug: 'a-guide', kind: 'guide' });
  const admin = { 'x-admin-password': ADMIN_PASSWORD };
  const details = (slug, payload) => app.inject({ method: 'POST', url: `/upload/api/reports/${slug}/details`, headers: admin, payload });
  const visit = (url) => app.inject({ method: 'GET', url });
  assert.equal((await details('w-old', { redirectTo: 'w-new' })).statusCode, 200);

  // Any path leads on, including one the copy does not have (it used to answer 404).
  for (const url of ['/reports/w-old/', '/reports/w-old/index.html', '/reports/w-old/missing.png', '/reports/w-old/a/b.html']) {
    const res = await visit(url);
    assert.equal(res.statusCode, 302, url);
    assert.equal(res.headers.location, '/reports/w-new/', url);
  }

  // A target superseded later: still one hop, straight to the end of the chain.
  assert.equal((await details('w-new', { redirectTo: 'w-newest' })).statusCode, 200);
  assert.equal((await visit('/reports/w-old/')).headers.location, '/reports/w-newest/');
  assert.equal((await visit('/reports/w-old/missing.png')).headers.location, '/reports/w-newest/');

  // A deleted target: copies that led to it stop leading there, also once its slug is reused.
  assert.equal((await app.inject({ method: 'DELETE', url: '/upload/api/reports/w-newest', headers: admin })).statusCode, 200);
  assert.equal((await details('w-new', {})).json().redirectTo, null);
  assert.equal((await visit('/reports/w-new/')).statusCode, 200);
  assert.equal((await visit('/reports/w-old/')).headers.location, '/reports/w-new/');
  assert.equal((await apiUpload(app, { slug: 'w-newest', title: 'Someone else' })).statusCode, 201);
  assert.equal((await visit('/reports/w-new/')).statusCode, 200);

  // A delete clears its redirects before the slug is free. One after the other: a redirect saved
  // before the delete goes with the deleted package; one saved after it, to a package uploaded
  // under the slug, stays, and the old copies do not lead to that package.
  const remove = (slug) => app.inject({ method: 'DELETE', url: `/upload/api/reports/${slug}`, headers: admin });
  const redirectOf = async (slug) => (await details(slug, {})).json().redirectTo;
  assert.equal((await details('w-new', { redirectTo: 'w-newest' })).statusCode, 200);
  assert.equal((await details('x-one', { redirectTo: 'w-newest' })).statusCode, 200);
  assert.equal((await remove('w-newest')).statusCode, 200);
  assert.equal(await redirectOf('w-new'), null);
  assert.equal(await redirectOf('x-one'), null);
  assert.equal((await apiUpload(app, { slug: 'w-newest', title: 'Someone else again' })).statusCode, 201);
  assert.equal((await details('x-one', { redirectTo: 'w-newest' })).statusCode, 200);
  assert.equal((await visit('/reports/w-new/')).statusCode, 200);
  assert.equal(await redirectOf('x-one'), 'w-newest');
  await details('x-one', { redirectTo: '' });

  // The same three at once. Each request first checks its password on the thread pool, so the
  // order they reach the store in differs by machine and by run: the audit log says which order
  // it was. Saved before the delete, the redirect is cleared with the package it named; saved
  // after it (to the package uploaded under the slug), it stays.
  assert.equal((await details('w-new', { redirectTo: 'w-newest' })).statusCode, 200);
  const auditLog = async () => (await readFile(join(storageDir, 'audit.jsonl'), 'utf8'))
    .trim().split('\n').map((line) => JSON.parse(line));
  const before = (await auditLog()).length;
  const [removed, uploaded, saved] = await Promise.all([
    remove('w-newest'),
    apiUpload(app, { slug: 'w-newest', title: 'Someone else once more' }),
    (async () => {
      await new Promise((resolve) => setImmediate(resolve));
      return details('x-one', { redirectTo: 'w-newest' });
    })(),
  ]);
  assert.equal(removed.statusCode, 200);
  assert.ok([201, 409].includes(uploaded.statusCode), `upload answered ${uploaded.statusCode}`);
  assert.ok([200, 400].includes(saved.statusCode), `save answered ${saved.statusCode}`);
  const events = (await auditLog()).slice(before);
  const deletedAt = events.findIndex((event) => event.action === 'delete' && event.slug === 'w-newest');
  const savedAt = events.findIndex((event) => event.action === 'update-details' && event.slug === 'x-one');
  assert.notEqual(deletedAt, -1);
  assert.equal(savedAt !== -1, saved.statusCode === 200);
  const savedAfterDelete = saved.statusCode === 200 && savedAt > deletedAt;
  assert.equal((await visit('/reports/w-new/')).statusCode, 200);
  assert.equal(await redirectOf('x-one'), savedAfterDelete ? 'w-newest' : null);
  await details('x-one', { redirectTo: '' });

  // Two saves at once cannot point two reports at each other.
  const both = await Promise.all([details('x-one', { redirectTo: 'x-two' }), details('x-two', { redirectTo: 'x-one' })]);
  assert.deepEqual(both.map((res) => res.statusCode).sort(), [200, 400]);
  assert.equal(both.find((res) => res.statusCode === 400).json().error, 'INVALID_REDIRECT');

  // A loop, or a guide as the target, written straight into the metadata: the copy serves its own pages.
  const plant = async (slug, redirectTo) => {
    const file = join(storageDir, 'reports', slug, 'metadata.json');
    const metadata = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...metadata, redirectTo }));
  };
  await plant('x-one', 'x-two');
  await plant('x-two', 'x-one');
  assert.equal((await visit('/reports/x-one/')).statusCode, 200);
  assert.equal((await visit('/reports/x-two/index.html')).statusCode, 200);
  await plant('x-one', 'a-guide');
  assert.equal((await visit('/reports/x-one/')).statusCode, 200);
});

test("in the side column, the client's reports sit at the bottom of the sidebar", () => {
  assert.match(CLIENT_SHELL_CSS, /\.host-client-shell\.mcs-slot:not\(\.mcs-stacked\)\{display:flex;flex-direction:column;/);
  // From its sticky top to 24px above the window's bottom; svh is the visible screen, vh the fallback.
  assert.match(CLIENT_SHELL_CSS, /height:calc\(100svh - var\(--mcs-slot-top, 104px\) - 24px\)!important;\s*max-height:calc\(100svh - var\(--mcs-slot-top, 104px\) - 24px\)!important\}/);
  // The pager cards end the column with no margin of their own: the script sets the gap.
  assert.match(CLIENT_SHELL_CSS, /\.mcs-col > \.mcs-pager\{margin-top:auto;margin-bottom:0\}/);
  assert.match(CLIENT_SHELL_CSS, /\.host-client-shell\.mcs-slot:not\(\.mcs-stacked\) \.mcs-archive\{margin-top:auto\}/);
  // The collapsed box (stacked) keeps its own height rules.
  assert.match(CLIENT_SHELL_CSS, /\.host-client-shell\.mcs-slot\.mcs-stacked\{position:static!important;top:auto!important;height:auto!important;max-height:none!important/);
});

test('on small screens the sidebar becomes section tabs on the right of the open section', () => {
  // Out of the slot, so none of the side column's sizes apply: right-aligned, in the heading row or above the section.
  assert.match(CLIENT_SHELL_CSS, /\.host-client-shell\.mcs-tabs\{position:static!important;top:auto!important;width:auto!important;height:auto!important;max-height:none!important;\s*overflow:visible!important;flex:0 1 auto;max-width:100%;margin:0 0 0 auto!important;padding:0!important;/);
  assert.match(CLIENT_SHELL_CSS, /\.host-client-shell\.mcs-tabs:not\(\.mcs-in-bar\)\{display:flex;justify-content:flex-end;/);
  // Tabs carry the sections only; a long row scrolls sideways instead of wrapping.
  assert.match(CLIENT_SHELL_CSS, /\.mcs-tabs \.mcs-head,\.mcs-tabs \.mcs-archive\{display:none\}/);
  assert.match(CLIENT_SHELL_CSS, /\.mcs-tabs \.mcs-toc\{display:flex;[^}]*overflow-x:auto/);
  assert.match(CLIENT_SHELL_CSS, /\.mcs-tabs \.mcs-toc a\[aria-current="true"\]\{background:#fff;/);
  // The script measures the slot with the sidebar in it, then moves the tabs into the open section's .bar.
  assert.match(CLIENT_SHELL_SCRIPT, /slotMark = document\.createComment\('mcs-slot'\)/);
  assert.match(CLIENT_SHELL_SCRIPT, /nav\.classList\.remove\('mcs-slot'\);\s*nav\.classList\.add\('mcs-tabs'\);\s*placeTabs\(\);/);
  assert.match(CLIENT_SHELL_SCRIPT, /if \(bar\) \{ if \(nav\.parentNode !== bar \|\| bar\.lastElementChild !== nav\) bar\.appendChild\(nav\); \}/);
  // Every section switch brings the tabs along, before the old section is left behind.
  assert.match(CLIENT_SHELL_SCRIPT, /current = target;\s*updateToc\(\);\s*placeTabs\(\);/);
  // The collapsed box is gone from the shell's own script; the component library keeps the class for its menu.
  assert.doesNotMatch(CLIENT_SHELL_SCRIPT, /mcs-stacked/);
});

async function loginUploaderCookie(app) {
  const login = await app.inject({ method: 'POST', url: '/upload/login', headers: { origin: ORIGIN }, payload: { password: UPLOAD_PASSWORD } });
  assert.equal(login.statusCode, 200);
  return cookieOf(login);
}

test('the upload page shows a client password beside its reports: fetched on demand, gone once cleared', async (t) => {
  const logLines = [];
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-client-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword(ADMIN_PASSWORD),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    clientProvider: async () => CLIENTS,
    secureCookies: false,
    logger: { level: 'trace', stream: { write: (line) => logLines.push(line) } },
  });
  t.after(() => app.close());
  await apiUpload(app, { slug: 'northwind-weekly', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  await apiUpload(app, { slug: 'brightside-weekly', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'brightside' });
  assert.equal((await setClientPassword(app, 'northwind', 'northwind client password')).statusCode, 200);

  const record = JSON.parse(await readFile(join(storageDir, 'clients', 'northwind.json'), 'utf8'));
  assert.match(record.encryptedPassword, /^aes256gcm\$/);
  assert.equal(JSON.stringify(record).includes('northwind client password'), false);

  const cookie = await loginUploaderCookie(app);
  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.match(page.body, /data-client-secret="northwind" data-secret-stored="true"/);
  assert.match(page.body, /aria-label="Show client password for northwind"/);
  assert.match(page.body, /Copy client password for northwind/);
  // Brightside has no client password: no chip for it.
  assert.doesNotMatch(page.body, /data-client-secret="brightside"/);
  // The password itself is never in the page.
  assert.doesNotMatch(page.body, /northwind client password/);
  assert.doesNotMatch(page.body, /aes256gcm/);

  const revealed = await app.inject({ method: 'GET', url: '/upload/clients/northwind/password', headers: { cookie } });
  assert.equal(revealed.statusCode, 200);
  assert.deepEqual(revealed.json(), { clientSlug: 'northwind', password: 'northwind client password' });
  assert.equal(revealed.headers['cache-control'], 'no-store');

  const none = await app.inject({ method: 'GET', url: '/upload/clients/brightside/password', headers: { cookie } });
  assert.equal(none.statusCode, 404);
  assert.equal(none.json().error, 'CLIENT_NOT_PROTECTED');

  // A changed password is what the next reveal shows.
  await setClientPassword(app, 'northwind', 'a newer northwind password');
  const changed = await app.inject({ method: 'GET', url: '/upload/clients/northwind/password', headers: { cookie } });
  assert.equal(changed.json().password, 'a newer northwind password');

  // Cleared: no stored copy, no chip, nothing to reveal.
  await setClientPassword(app, 'northwind', '');
  const cleared = JSON.parse(await readFile(join(storageDir, 'clients', 'northwind.json'), 'utf8'));
  assert.equal(cleared.passwordHash, null);
  assert.equal(cleared.encryptedPassword, null);
  const afterClear = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.doesNotMatch(afterClear.body, /data-client-secret=/);
  const gone = await app.inject({ method: 'GET', url: '/upload/clients/northwind/password', headers: { cookie } });
  assert.equal(gone.statusCode, 404);
  assert.equal(gone.json().error, 'CLIENT_NOT_PROTECTED');

  assert.ok(logLines.length > 0);
  const logged = logLines.join('\n');
  assert.equal(logged.includes('northwind client password'), false);
  assert.equal(logged.includes('a newer northwind password'), false);
  assert.equal(logged.includes('aes256gcm'), false);
});

test('a client password is not shown to anonymous or client-only viewers, nor in the archive', async (t) => {
  const app = await createFixture(t);
  await apiUpload(app, { slug: 'northwind-weekly', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  await setClientPassword(app, 'northwind', 'northwind client password');

  const anonymous = await app.inject({ method: 'GET', url: '/upload/clients/northwind/password' });
  assert.equal(anonymous.statusCode, 401);
  assert.doesNotMatch(anonymous.body, /northwind client password/);

  // A client viewer who unlocked the folder still has no teammate session.
  const unlocked = await unlock(app, 'northwind-weekly', 'northwind client password');
  const clientCookie = cookieOf(unlocked);
  const asClient = await app.inject({ method: 'GET', url: '/upload/clients/northwind/password', headers: { cookie: clientCookie } });
  assert.equal(asClient.statusCode, 401);
  const uploadAsClient = await app.inject({ method: 'GET', url: '/upload', headers: { cookie: clientCookie } });
  assert.doesNotMatch(uploadAsClient.body, /data-client-secret=/);

  // The archive, the report and its gate never carry it, or its encrypted copy.
  for (const url of ['/reports/_clients/northwind/index.json', '/reports/northwind-weekly/']) {
    for (const headers of [{}, { cookie: clientCookie }]) {
      const response = await app.inject({ method: 'GET', url, headers });
      assert.doesNotMatch(response.body, /northwind client password|aes256gcm|encryptedPassword/);
    }
  }
});

test('a client password set before it was kept shows as set, with a hint to set it again', async (t) => {
  const { app, storageDir } = await createFixtureWithDir(t);
  await apiUpload(app, { slug: 'northwind-weekly', reportDate: '2026-11-27', reportType: 'weekly', clientSlug: 'northwind' });
  await setClientPassword(app, 'northwind', 'northwind client password');
  const recordPath = join(storageDir, 'clients', 'northwind.json');
  const record = JSON.parse(await readFile(recordPath, 'utf8'));
  delete record.encryptedPassword;
  await writeFile(recordPath, JSON.stringify(record));

  const cookie = await loginUploaderCookie(app);
  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.match(page.body, /data-client-secret="northwind" data-secret-stored="false"/);
  assert.match(page.body, /Not stored — an admin has to set it again/);
  assert.doesNotMatch(page.body, /Copy client password for northwind/);

  const revealed = await app.inject({ method: 'GET', url: '/upload/clients/northwind/password', headers: { cookie } });
  assert.equal(revealed.statusCode, 404);
  assert.equal(revealed.json().error, 'PASSWORD_NOT_STORED');
  assert.match(revealed.json().message, /administrator has to set it again/);

  // The hash still opens the folder.
  const unlocked = await unlock(app, 'northwind-weekly', 'northwind client password');
  assert.equal(unlocked.statusCode, 200);

  // Setting it again makes it showable.
  await setClientPassword(app, 'northwind', 'northwind client password');
  const again = await app.inject({ method: 'GET', url: '/upload/clients/northwind/password', headers: { cookie } });
  assert.equal(again.json().password, 'northwind client password');
});

test('admin-cli sets a generated client password nobody sees, and sets report details', async (t) => {
  const { runAdminCommand, generatePassword } = await import('../src/admin-cli.mjs');
  const { app, storageDir } = await createFixtureWithDir(t);
  await apiUpload(app, { slug: 'w-cli', reportDate: '2026-12-04', reportType: 'weekly', clientSlug: 'northwind' });
  assert.match(generatePassword(), /^[a-z2-9]{5}(-[a-z2-9]{5}){3}$/);
  const options = {
    storageDir, uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD), sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN, clientProvider: async () => CLIENTS, secureCookies: false,
  };

  const set = await runAdminCommand(['client-password', 'northwind'], options);
  assert.match(set.join('\n'), /northwind: client password set \(not shown here\)/);
  assert.equal((await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' })).statusCode, 401);
  // Teammates can read it; anyone else cannot.
  assert.equal((await app.inject({ method: 'GET', url: '/upload/clients/northwind/password' })).statusCode, 401);
  const login = await app.inject({ method: 'POST', url: '/upload/login', headers: { origin: ORIGIN }, payload: { password: UPLOAD_PASSWORD } });
  const shown = (await app.inject({ method: 'GET', url: '/upload/clients/northwind/password', headers: { cookie: cookieOf(login) } })).json();
  assert.match(shown.password, /^[a-z2-9]{5}(-[a-z2-9]{5}){3}$/);
  assert.equal((await unlock(app, 'w-cli', shown.password)).json().scope, 'client');
  // An existing password stays unless --replace.
  assert.match((await runAdminCommand(['client-password', 'northwind'], options)).join(' '), /already has a client password/);
  assert.match((await runAdminCommand(['client-password', 'northwind', '--replace'], options)).join(' '), /replaced/);

  const details = JSON.parse((await runAdminCommand(['details', 'w-cli', '--title', 'Weekly report', '--type', 'weekly'], options))[0]);
  assert.equal(details.title, 'Weekly report');
  await assert.rejects(runAdminCommand(['details', 'w-cli', '--client', 'not-a-client'], options), /INVALID_CLIENT/);
  await assert.rejects(runAdminCommand(['details', 'w-cli', '--colour', 'red'], options), /unknown flag/);
});
