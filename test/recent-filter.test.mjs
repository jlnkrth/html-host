import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildApp } from '../src/app.mjs';
import { hashPassword } from '../src/auth.mjs';
import { RECENT_FILTER_SCRIPT } from '../src/templates.mjs';

const ORIGIN = 'https://reports.example.com';
const UPLOAD_PASSWORD = 'team upload password';
const ADMIN_PASSWORD = 'team admin password';
const OWNER_KEY = 'owner-key-for-recent-filter-tests';
const CLIENTS = [
  { slug: 'emberly', name: 'Emberly', status: 'active', website: 'https://www.emberly.example' },
  { slug: 'northwind', name: 'Northwind', status: 'active', website: 'northwind.example' },
  { slug: 'ottoline', name: 'Ottoline', status: 'paused', website: 'https://ottoline.example' },
  { slug: 'nosite', name: 'No Site', status: 'active', website: '' },
];

async function createFixture(t, { clientProvider = async () => CLIENTS, clientIconFetch = undefined } = {}) {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-recent-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword(ADMIN_PASSWORD),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    clientProvider,
    clientIconFetch,
    secureCookies: false,
    logger: false,
  });
  t.after(() => app.close());
  return { app, storageDir };
}

function multipart(fields, html = '<!doctype html><h1>Page</h1>') {
  const boundary = '----host-recent-filter-boundary';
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

async function apiPublish(app, fields, { replace = false, headers = {} } = {}) {
  const body = multipart(replace ? { ...fields, slug: undefined } : fields);
  return app.inject({
    method: 'POST',
    url: replace ? `/upload/api/reports/${fields.slug}/replace` : '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': OWNER_KEY,
      'content-type': `multipart/form-data; boundary=${body.boundary}`,
      ...headers,
    },
    payload: body.payload,
  });
}

async function setDetails(app, slug, payload) {
  return app.inject({
    method: 'POST',
    url: `/upload/api/reports/${slug}/details`,
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': OWNER_KEY },
    payload,
  });
}

async function loginUploader(app) {
  const login = await app.inject({
    method: 'POST',
    url: '/upload/login',
    headers: { origin: ORIGIN },
    payload: { password: UPLOAD_PASSWORD },
  });
  const cookie = login.headers['set-cookie'].split(';', 1)[0];
  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  const csrf = page.body.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  return { cookie, csrf, page };
}

async function storedMetadata(storageDir, slug) {
  return JSON.parse(await readFile(join(storageDir, 'reports', slug, 'metadata.json'), 'utf8'));
}

function rowFor(body, slug) {
  const row = body.match(new RegExp(`<li class="recent-item[^>]*>\\s*<button[^>]*data-preview-slug="${slug}"`));
  assert.ok(row, `no row for ${slug}`);
  return row[0];
}

// ── audience: the one detail the filter needed that uploads did not have ──

test('audience is optional, validated, and stored with the upload', async (t) => {
  const { app, storageDir } = await createFixture(t);

  const bogus = await apiPublish(app, { slug: 'bogus-audience', audience: 'public' });
  assert.equal(bogus.statusCode, 400);
  assert.equal(bogus.json().error, 'INVALID_AUDIENCE');

  // An upload from a caller that does not know the field: nothing is stored.
  const plain = await apiPublish(app, { slug: 'plain-upload' });
  assert.equal(plain.statusCode, 201);
  assert.equal('audience' in await storedMetadata(storageDir, 'plain-upload'), false);

  const tagged = await apiPublish(app, { slug: 'tagged-upload', audience: 'External' });
  assert.equal(tagged.statusCode, 201);
  assert.equal((await storedMetadata(storageDir, 'tagged-upload')).audience, 'external');
});

test('audience stays on replace, changes when sent, and clears with an empty value', async (t) => {
  const { app, storageDir } = await createFixture(t);
  await apiPublish(app, { slug: 'kept-audience', audience: 'internal' });

  const filesOnly = await apiPublish(app, { slug: 'kept-audience' }, { replace: true });
  assert.equal(filesOnly.statusCode, 200);
  assert.equal((await storedMetadata(storageDir, 'kept-audience')).audience, 'internal');

  await apiPublish(app, { slug: 'kept-audience', audience: 'external' }, { replace: true });
  assert.equal((await storedMetadata(storageDir, 'kept-audience')).audience, 'external');

  await apiPublish(app, { slug: 'kept-audience', audience: '' }, { replace: true });
  assert.equal('audience' in await storedMetadata(storageDir, 'kept-audience'), false);
});

test('the details route sets and clears audience without a new version', async (t) => {
  const { app, storageDir } = await createFixture(t);
  await apiPublish(app, { slug: 'detail-audience' });
  const { versionId } = await storedMetadata(storageDir, 'detail-audience');

  const set = await setDetails(app, 'detail-audience', { audience: 'internal' });
  assert.equal(set.statusCode, 200);
  assert.equal(set.json().audience, 'internal');
  const stored = await storedMetadata(storageDir, 'detail-audience');
  assert.equal(stored.audience, 'internal');
  assert.equal(stored.versionId, versionId);

  const invalid = await setDetails(app, 'detail-audience', { audience: 'clients' });
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error, 'INVALID_AUDIENCE');

  const cleared = await setDetails(app, 'detail-audience', { audience: '' });
  assert.equal(cleared.json().audience, null);
  assert.equal('audience' in await storedMetadata(storageDir, 'detail-audience'), false);
});

test('a team replace cannot change the audience', async (t) => {
  const { app, storageDir } = await createFixture(t);
  await apiPublish(app, { slug: 'team-audience', audience: 'internal' });
  const teammate = await apiPublish(app, { slug: 'team-audience', audience: 'external' }, {
    replace: true,
    headers: { 'x-owner-key': 'a-teammates-owner-key-123456', 'x-team-replace': '1' },
  });
  assert.equal(teammate.statusCode, 403);
  assert.equal(teammate.json().error, 'TEAM_REPLACE_FILES_ONLY');
  assert.equal((await storedMetadata(storageDir, 'team-audience')).audience, 'internal');
});

// ── the list: every row carries what the search and the filter read ──

test('each recent upload carries its type, client, audience and search text', async (t) => {
  const { app } = await createFixture(t);
  await apiPublish(app, { slug: 'northwind-weekly-2026-12-04' });
  await apiPublish(app, { slug: 'mockup-ottoline-sidebar-cta-2026-11-30' });
  await apiPublish(app, { slug: 'review-2026-11-22-28' });
  await apiPublish(app, {
    slug: 'emberly-core-update',
    clientSlug: 'emberly',
    reportType: 'review',
    title: 'Core update review',
    reportDate: '2026-12-07',
    audience: 'internal',
  });

  const { page } = await loginUploader(app);
  const { body } = page;

  // Read from the slug: nothing was stored on these three.
  const weekly = rowFor(body, 'northwind-weekly-2026-12-04');
  assert.match(weekly, /data-type="weekly" data-client="northwind" data-audience="external"/);
  assert.match(weekly, /data-search="northwind-weekly-2026-12-04 northwind northwind weekly weekly report external report"/);
  // A paused client still owns its old uploads.
  assert.match(rowFor(body, 'mockup-ottoline-sidebar-cta-2026-11-30'), /data-type="mockup" data-client="ottoline" data-audience="external"/);
  assert.match(rowFor(body, 'review-2026-11-22-28'), /data-type="review" data-client="" data-audience="internal"/);
  // Stored details win, and the title and date are searchable.
  const stored = rowFor(body, 'emberly-core-update');
  assert.match(stored, /data-type="review" data-client="emberly" data-audience="internal"/);
  assert.match(stored, /data-search="[^"]*core update review 2026-12-07[^"]*"/);

  // The slug-derived values are for the list only.
  const archive = await app.inject({ method: 'GET', url: '/reports/_clients/northwind/index.json' });
  assert.deepEqual(archive.json().reports, []);
});

test('the list header has the search field and a filter with every value in use', async (t) => {
  const { app } = await createFixture(t);
  await apiPublish(app, { slug: 'northwind-weekly-2026-12-04' });
  await apiPublish(app, { slug: 'emberly-weekly-2026-11-18' });
  await apiPublish(app, { slug: 'sops' });

  const { page } = await loginUploader(app);
  const { body } = page;

  assert.match(body, /<span class="recent-count" id="recent-count" aria-live="polite">3 uploads<\/span>/);
  assert.match(body, /<button type="button" class="recent-tool" id="recent-search-toggle" aria-label="Search uploads" title="Search uploads" aria-expanded="false" aria-controls="recent-search-reveal">/);
  assert.match(body, /<input type="search" id="recent-search-input" placeholder="Type to search…" aria-label="Search uploads"[^>]* tabindex="-1">/);
  assert.match(body, /id="recent-filter-toggle" aria-label="Filter uploads" title="Filter uploads" aria-expanded="false" aria-controls="recent-filter-panel">/);
  assert.match(body, /<select id="recent-filter-type"><option value="">All types<\/option><option value="sop">SOP \(1\)<\/option><option value="weekly">Weekly report \(2\)<\/option><\/select>/);
  assert.match(body, /<select id="recent-filter-client"><option value="">All clients<\/option><option value="emberly">Emberly \(1\)<\/option><option value="northwind">Northwind \(1\)<\/option><option value="__none__">No client \(1\)<\/option><\/select>/);
  assert.match(body, /<select id="recent-filter-audience"><option value="">Internal and external<\/option><option value="internal">Internal \(1\)<\/option><option value="external">External \(2\)<\/option><\/select>/);
  assert.match(body, /id="recent-empty" hidden>No uploads match\./);

  // The page's inline script, with the filter script in it, parses.
  const script = body.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.ok(script.includes(RECENT_FILTER_SCRIPT));
  assert.doesNotThrow(() => new Function(script));
});

test('the list still renders when the client directory is down', async (t) => {
  const { app } = await createFixture(t, {
    clientProvider: async () => { throw new Error('the client list is down'); },
  });
  await apiPublish(app, { slug: 'northwind-weekly-2026-12-04' });
  const { page } = await loginUploader(app);
  assert.equal(page.statusCode, 200);
  // No client list: the slug names no known client, so the upload counts as internal.
  assert.match(rowFor(page.body, 'northwind-weekly-2026-12-04'), /data-type="weekly" data-client="" data-audience="internal"/);
  assert.match(page.body, /<button type="button" class="client-picker-button" id="detail-client-button"[^>]* disabled>/);
  assert.match(page.body, /The client list is unavailable right now\./);
});

// ── the upload form: audience, client and type ──

test('the upload form is internal by default; external adds client, type and date', async (t) => {
  const { app } = await createFixture(t);
  const { page } = await loginUploader(app);
  const { body } = page;
  // Two choices, Internal checked: an upload from the form always says which it is.
  assert.match(body, /<input type="radio" name="audience" value="internal" checked><span>Internal<\/span>/);
  assert.match(body, /<input type="radio" name="audience" value="external"><span>External<\/span>/);
  assert.doesNotMatch(body, /<span>Auto<\/span>/);
  // Client, type and date stay out of sight (and out of the upload) until External is chosen.
  assert.match(body, /<div class="external-fields" id="external-fields" hidden>/);
  assert.match(body, /<input id="detail-type" type="text" list="detail-type-options" pattern="\[a-z\]\[a-z0-9\\-\]\{1,31\}"[^>]* disabled>/);
  assert.match(body, /<input id="detail-date" type="date" disabled>/);
  assert.match(body, /<datalist id="detail-type-options">.*<option value="weekly"><\/option>.*<\/datalist>/);

  // The client picker: the active clients, each with its favicon and its initial behind it.
  const list = body.match(/<ul class="menu-pop client-picker-list"[\s\S]*?<\/ul>/)[0];
  const options = [...list.matchAll(/<li class="menu-item client-option" role="option" id="client-option-\d+" data-value="([^"]*)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(options, ['', 'emberly', 'nosite', 'northwind']);
  assert.match(list, /<span class="client-icon" data-initial="N"><img src="\/upload\/client-icons\/northwind" alt="" width="16" height="16" loading="lazy"><\/span><span>Northwind<\/span>/);
  // A client without a website has no favicon to ask for: only its initial.
  assert.match(list, /<span class="client-icon" data-initial="N"><\/span><span>No Site<\/span>/);
  // A paused client is not offered for new uploads, and neither is the demo client.
  assert.doesNotMatch(list, /ottoline|demo/);
  // The page may load images from this host: the favicons.
  assert.match(page.headers['content-security-policy'], /img-src 'self' data:/);
});

// ── client favicons, fetched from the client's own site ──

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('icon')]);

function siteFetch(routes, calls = []) {
  return async (url) => {
    const key = String(url);
    calls.push(key);
    const route = routes[key];
    if (!route) return new Response('not found', { status: 404 });
    if (route.redirect) return new Response(null, { status: 302, headers: { location: route.redirect } });
    return new Response(route.body, { status: 200, headers: { 'content-type': route.type ?? 'text/html' } });
  };
}

test('a client favicon comes from the icon its site links, and is fetched once', async (t) => {
  const calls = [];
  const { app } = await createFixture(t, {
    clientIconFetch: siteFetch({
      'https://www.emberly.example/': { body: '<html><head><link rel="apple-touch-icon" href="/touch.png"><link rel="shortcut icon" href="/assets/fav.png?v=2"></head></html>' },
      'https://www.emberly.example/assets/fav.png?v=2': { body: PNG, type: 'application/octet-stream' },
    }, calls),
  });
  const { cookie } = await loginUploader(app);

  const anonymous = await app.inject({ method: 'GET', url: '/upload/client-icons/emberly' });
  assert.equal(anonymous.statusCode, 401);

  const icon = await app.inject({ method: 'GET', url: '/upload/client-icons/emberly', headers: { cookie } });
  assert.equal(icon.statusCode, 200);
  // The type is read from the bytes, not from what the site claims.
  assert.equal(icon.headers['content-type'], 'image/png');
  assert.equal(icon.headers['x-content-type-options'], 'nosniff');
  assert.match(icon.headers['cache-control'], /max-age=86400/);
  assert.deepEqual(icon.rawPayload, PNG);

  await app.inject({ method: 'GET', url: '/upload/client-icons/emberly', headers: { cookie } });
  assert.deepEqual(calls, ['https://www.emberly.example/', 'https://www.emberly.example/assets/fav.png?v=2']);
});

test('a site without an icon link falls back to /favicon.ico; no icon is a 404', async (t) => {
  const { app } = await createFixture(t, {
    clientIconFetch: siteFetch({
      // This website is configured without a scheme; the site redirects to www.
      'https://northwind.example/': { redirect: 'https://www.northwind.example/' },
      'https://www.northwind.example/': { body: '<html><head><title>Northwind</title></head></html>' },
      'https://www.northwind.example/favicon.ico': { body: Buffer.from([0, 0, 1, 0, 1, 0, 16, 16]), type: 'image/vnd.microsoft.icon' },
      // Answers with a page where the icon should be.
      'https://ottoline.example/': { body: '<html></html>' },
      'https://ottoline.example/favicon.ico': { body: '<html>Not an icon</html>' },
    }),
  });
  const { cookie } = await loginUploader(app);
  const get = (client) => app.inject({ method: 'GET', url: `/upload/client-icons/${client}`, headers: { cookie } });

  const ico = await get('northwind');
  assert.equal(ico.statusCode, 200);
  assert.equal(ico.headers['content-type'], 'image/x-icon');

  assert.equal((await get('ottoline')).statusCode, 404);
  // No website configured, and a client the list does not know.
  assert.equal((await get('nosite')).statusCode, 404);
  assert.equal((await get('unknown-client')).statusCode, 404);
});

test('favicon fetches stay on public hosts, redirects included', async (t) => {
  const calls = [];
  const { app } = await createFixture(t, {
    clientProvider: async () => [
      { slug: 'inside', name: 'Inside', status: 'active', website: 'http://internal-api:8085' },
      { slug: 'address', name: 'Address', status: 'active', website: 'http://127.0.0.1/' },
      { slug: 'bounce', name: 'Bounce', status: 'active', website: 'https://bounce.example' },
    ],
    clientIconFetch: siteFetch({
      'https://bounce.example/': { redirect: 'http://localhost:8085/clients' },
      'https://bounce.example/favicon.ico': { redirect: 'http://169.254.169.254/latest/' },
    }, calls),
  });
  const { cookie } = await loginUploader(app);
  for (const client of ['inside', 'address', 'bounce']) {
    const response = await app.inject({ method: 'GET', url: `/upload/client-icons/${client}`, headers: { cookie } });
    assert.equal(response.statusCode, 404);
  }
  // Only the public site was asked; neither redirect was followed.
  assert.deepEqual(calls, ['https://bounce.example/', 'https://bounce.example/favicon.ico']);
});

test('the browser upload accepts a client, a type, a date and an audience', async (t) => {
  const { app, storageDir } = await createFixture(t);
  const { cookie, csrf } = await loginUploader(app);
  const body = multipart({
    slug: 'form-upload',
    kind: 'report',
    clientSlug: 'northwind',
    reportType: 'weekly',
    reportDate: '2026-12-10',
    audience: 'external',
  });
  const response = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${body.boundary}`,
    },
    payload: body.payload,
  });
  assert.equal(response.statusCode, 201);
  const stored = await storedMetadata(storageDir, 'form-upload');
  assert.equal(stored.clientSlug, 'northwind');
  assert.equal(stored.reportType, 'weekly');
  assert.equal(stored.reportDate, '2026-12-10');
  assert.equal(stored.audience, 'external');
});

test('uploads stored before audience existed are read from their client', async (t) => {
  const { app, storageDir } = await createFixture(t);
  await apiPublish(app, { slug: 'old-client-report', clientSlug: 'northwind', reportType: 'weekly', audience: 'internal' });
  const path = join(storageDir, 'reports', 'old-client-report', 'metadata.json');
  const raw = JSON.parse(await readFile(path, 'utf8'));
  delete raw.audience;
  await writeFile(path, JSON.stringify(raw));
  const { page } = await loginUploader(app);
  assert.match(rowFor(page.body, 'old-client-report'), /data-client="northwind" data-audience="external"/);
});

// ── the browser script's matching, called the way the page calls it ──

const { recentMatches, recentCountLabel } = new Function(
  `${RECENT_FILTER_SCRIPT}; return { recentMatches, recentCountLabel };`,
)();

const ROWS = {
  weekly: { type: 'weekly', client: 'northwind', audience: 'external', search: 'northwind-weekly-2026-12-04 northwind northwind weekly weekly report external report' },
  mockup: { type: 'mockup', client: 'emberly', audience: 'external', search: 'mockup-emberly-homepage emberly emberly mockup mockup external report' },
  sops: { type: 'sop', client: '', audience: 'internal', search: 'sops sop sop internal report' },
};
const NONE = { query: '', type: '', client: '', audience: '' };

test('search matches every word, in any order and any case', () => {
  assert.equal(recentMatches(ROWS.weekly, NONE), true);
  assert.equal(recentMatches(ROWS.weekly, { ...NONE, query: 'northwind' }), true);
  assert.equal(recentMatches(ROWS.weekly, { ...NONE, query: '  WEEKLY  Northwind ' }), true);
  assert.equal(recentMatches(ROWS.weekly, { ...NONE, query: 'northwind mockup' }), false);
  assert.equal(recentMatches(ROWS.mockup, { ...NONE, query: 'weekly report' }), false);
  assert.equal(recentMatches(ROWS.sops, { ...NONE, query: 'internal' }), true);
});

test('filters narrow by type, client and audience, and combine with search', () => {
  assert.equal(recentMatches(ROWS.weekly, { ...NONE, type: 'weekly' }), true);
  assert.equal(recentMatches(ROWS.mockup, { ...NONE, type: 'weekly' }), false);
  assert.equal(recentMatches(ROWS.mockup, { ...NONE, client: 'emberly' }), true);
  assert.equal(recentMatches(ROWS.weekly, { ...NONE, client: 'emberly' }), false);
  assert.equal(recentMatches(ROWS.sops, { ...NONE, client: '__none__' }), true);
  assert.equal(recentMatches(ROWS.weekly, { ...NONE, client: '__none__' }), false);
  assert.equal(recentMatches(ROWS.sops, { ...NONE, audience: 'internal' }), true);
  assert.equal(recentMatches(ROWS.weekly, { ...NONE, audience: 'internal' }), false);
  assert.equal(recentMatches(ROWS.weekly, { query: '2026-12', type: 'weekly', client: 'northwind', audience: 'external' }), true);
  assert.equal(recentMatches(ROWS.weekly, { query: '2026-11', type: 'weekly', client: 'northwind', audience: 'external' }), false);
});

test('the count reads "n of N" only while the list is narrowed', () => {
  assert.equal(recentCountLabel(273, 273, false), '273 uploads');
  assert.equal(recentCountLabel(1, 1, false), '1 upload');
  assert.equal(recentCountLabel(12, 273, true), '12 of 273');
  assert.equal(recentCountLabel(0, 273, true), '0 of 273');
});
