import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildApp, MAX_UPLOAD_BYTES } from '../src/app.mjs';
import { hashPassword, issueToken } from '../src/auth.mjs';

const ORIGIN = 'https://reports.example.com';
const UPLOAD_PASSWORD = 'team upload password';
const ADMIN_PASSWORD = 'team admin password';

async function createFixture(t) {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-app-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword(ADMIN_PASSWORD),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    secureCookies: false,
    logger: false,
  });
  t.after(() => app.close());
  return app;
}

function cookieFrom(response) {
  return response.headers['set-cookie'].split(';', 1)[0];
}

async function loginUploader(app) {
  const login = await app.inject({
    method: 'POST',
    url: '/upload/login',
    headers: { origin: ORIGIN },
    payload: { password: UPLOAD_PASSWORD },
  });
  const cookie = cookieFrom(login);
  const page = await app.inject({
    method: 'GET',
    url: '/upload',
    headers: { cookie },
  });
  const csrf = page.body.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  return { cookie, csrf };
}

function multipartPayload({ slug, password, kind, html, filename = 'index.html' }) {
  const boundary = '----host-report-test-boundary';
  const chunks = [];
  const field = (name, value) => {
    chunks.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    ));
  };
  if (slug !== undefined) field('slug', slug);
  if (kind !== undefined) field('kind', kind);
  if (password !== undefined) field('password', password);
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/html\r\n\r\n`,
  ));
  chunks.push(Buffer.from(html));
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return {
    boundary,
    payload: Buffer.concat(chunks),
  };
}

test('shared password creates an uploader session', async (t) => {
  const app = await createFixture(t);

  const loginPage = await app.inject({ method: 'GET', url: '/upload' });
  assert.equal(loginPage.statusCode, 200);
  assert.match(loginPage.body, /type="password"/);
  assert.doesNotMatch(loginPage.body, /Upload HTML report/);

  const crossOrigin = await app.inject({
    method: 'POST',
    url: '/upload/login',
    headers: { origin: 'https://evil.example' },
    payload: { password: UPLOAD_PASSWORD },
  });
  assert.equal(crossOrigin.statusCode, 403);

  const wrongPassword = await app.inject({
    method: 'POST',
    url: '/upload/login',
    headers: { origin: ORIGIN },
    payload: { password: 'wrong password' },
  });
  assert.equal(wrongPassword.statusCode, 401);

  const login = await app.inject({
    method: 'POST',
    url: '/upload/login',
    headers: { origin: ORIGIN },
    payload: { password: UPLOAD_PASSWORD },
  });
  assert.equal(login.statusCode, 200);
  assert.equal(login.json().ok, true);
  assert.match(login.headers['set-cookie'], /HttpOnly/);
  assert.match(login.headers['set-cookie'], /SameSite=Strict/);

  const uploader = await app.inject({
    method: 'GET',
    url: '/upload',
    headers: { cookie: cookieFrom(login) },
  });
  assert.equal(uploader.statusCode, 200);
  assert.match(uploader.body, /Upload HTML report/);
  assert.match(uploader.body, /name="csrf-token"/);
});

test('authenticated uploader publishes trusted HTML without stripping scripts', async (t) => {
  const app = await createFixture(t);
  const { cookie, csrf } = await loginUploader(app);
  const html = '<!doctype html><html><head><title>Public</title></head><body><style>h1{color:red}</style><h1 onclick="window.clicked=true">Public</h1><img src="https://example.com/report.png"><form><textarea>Prompt</textarea><button type="button">Run</button></form><script>window.reportReady=true</script></body></html>';
  const multipart = multipartPayload({
    slug: 'public-report',
    html,
  });

  const missingCsrf = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(missingCsrf.statusCode, 403);

  const upload = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(upload.statusCode, 201);
  assert.deepEqual(upload.json(), {
    slug: 'public-report',
    kind: 'report',
    protected: false,
    url: `${ORIGIN}/reports/public-report/`,
  });

  const report = await app.inject({ method: 'GET', url: '/reports/public-report/' });
  assert.equal(report.statusCode, 200);
  assert.match(report.body, /<img src="https:\/\/example\.com\/report\.png">/);
  assert.match(report.body, /<form><textarea>Prompt<\/textarea><button type="button">Run<\/button><\/form>/);
  assert.match(report.body, /<script>window\.reportReady=true<\/script>/);
  assert.match(report.body, /name="robots"/);
  assert.match(report.body, /noindex,nofollow,noarchive/);
  assert.equal(report.headers['content-security-policy'], undefined);
  assert.match(report.headers['x-robots-tag'], /noindex/);
  assert.match(report.headers['cache-control'], /private/);
  assert.equal(report.headers['referrer-policy'], 'no-referrer');

  const duplicate = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.json().error, 'SLUG_EXISTS');
});

test('POST /upload/api publishes with the uploader password', async (t) => {
  const app = await createFixture(t);
  const html = '<!doctype html><html><head></head><body><h1>API</h1><script>window.ok=1</script></body></html>';
  const multipart = multipartPayload({ slug: 'api-report', html });

  const missingAuth = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(missingAuth.statusCode, 401);

  const wrong = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: 'Bearer wrong password',
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(wrong.statusCode, 401);

  const upload = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(upload.statusCode, 201);
  const { ownerKey, ...published } = upload.json();
  assert.deepEqual(published, {
    slug: 'api-report',
    kind: 'report',
    protected: false,
    url: `${ORIGIN}/reports/api-report/`,
  });
  assert.match(ownerKey, /^[A-Za-z0-9_-]{40,}$/);

  const report = await app.inject({ method: 'GET', url: '/reports/api-report/' });
  assert.equal(report.statusCode, 200);
  assert.match(report.body, /window\.ok=1/);
  assert.match(report.body, /name="robots"/);
  assert.match(report.headers['x-robots-tag'], /noindex/);
});

test('POST /upload/api accepts X-Upload-Password and optional viewer password', async (t) => {
  const app = await createFixture(t);
  const multipart = multipartPayload({
    slug: 'api-private',
    password: 'viewer password',
    html: '<!doctype html><h1>Private via API</h1>',
  });
  const upload = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      'x-upload-password': UPLOAD_PASSWORD,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(upload.statusCode, 201);
  assert.equal(upload.json().protected, true);

  const gate = await app.inject({ method: 'GET', url: '/reports/api-private/' });
  assert.match(gate.body, /type="password"/);
  assert.doesNotMatch(gate.body, /Private via API/);
});

test('the root leads to the uploader, and both health paths answer', async (t) => {
  const app = await createFixture(t);
  const root = await app.inject({ method: 'GET', url: '/' });
  assert.equal(root.statusCode, 302);
  assert.equal(root.headers.location, '/upload');
  for (const url of ['/health', '/healthz']) {
    assert.deepEqual((await app.inject({ method: 'GET', url })).json(), { ok: true });
  }
});

test('the uploader shows the configured host before the slug and carries no other brand', async (t) => {
  const app = await createFixture(t);
  const { cookie } = await loginUploader(app);
  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.match(page.body, /<span class="slug-prefix" id="slug-prefix" aria-hidden="true">reports\.example\.com\/reports\/<\/span>/);
  assert.match(page.body, /<a class="brand" href="\/upload"[^>]*>[\s\S]*?<span>HTML Host<\/span><\/a>/);
  assert.doesNotMatch(page.body, /href="\/directory"|href="\/upload\/health"/);
});

test('robots.txt disallows reports and upload', async (t) => {
  const app = await createFixture(t);
  const robots = await app.inject({ method: 'GET', url: '/robots.txt' });
  assert.equal(robots.statusCode, 200);
  assert.match(robots.body, /Disallow: \/reports\//);
  assert.match(robots.body, /Disallow: \/guides\//);
  assert.match(robots.body, /Disallow: \/upload/);
});

test('protected reports require their own password session', async (t) => {
  const app = await createFixture(t);
  const { cookie, csrf } = await loginUploader(app);
  const multipart = multipartPayload({
    slug: 'private-report',
    password: 'viewer password',
    html: '<!doctype html><h1>Private report content</h1>',
  });
  const upload = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(upload.statusCode, 201);

  const gate = await app.inject({ method: 'GET', url: '/reports/private-report/' });
  assert.equal(gate.statusCode, 200);
  assert.match(gate.body, /type="password"/);
  assert.doesNotMatch(gate.body, /Private report content/);

  const wrong = await app.inject({
    method: 'POST',
    url: '/reports/private-report/unlock',
    headers: { origin: ORIGIN },
    payload: { password: 'wrong password' },
  });
  assert.equal(wrong.statusCode, 401);

  const unlock = await app.inject({
    method: 'POST',
    url: '/reports/private-report/unlock',
    headers: { origin: ORIGIN },
    payload: { password: 'viewer password' },
  });
  assert.equal(unlock.statusCode, 200);
  assert.match(unlock.headers['set-cookie'], /Path=\/reports\/private-report\//);

  const report = await app.inject({
    method: 'GET',
    url: '/reports/private-report/',
    headers: { cookie: cookieFrom(unlock) },
  });
  assert.equal(report.statusCode, 200);
  assert.match(report.body, /Private report content/);
});

test('uploads enforce authentication, HTML type, size limits, and cleanup', async (t) => {
  const app = await createFixture(t);
  const { cookie, csrf } = await loginUploader(app);
  const valid = multipartPayload({
    slug: 'validated-report',
    html: '<!doctype html><h1>Validated</h1>',
  });

  const unauthenticated = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${valid.boundary}`,
    },
    payload: valid.payload,
  });
  assert.equal(unauthenticated.statusCode, 401);

  const wrongType = multipartPayload({
    slug: 'validated-report',
    filename: 'report.txt',
    html: '<h1>Wrong extension</h1>',
  });
  const invalidFile = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${wrongType.boundary}`,
    },
    payload: wrongType.payload,
  });
  assert.equal(invalidFile.statusCode, 400);
  assert.equal(invalidFile.json().error, 'INVALID_FILE_TYPE');

  const tooLarge = multipartPayload({
    slug: 'validated-report',
    html: Buffer.alloc(MAX_UPLOAD_BYTES + 1, 97),
  });
  const oversized = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${tooLarge.boundary}`,
    },
    payload: tooLarge.payload,
  });
  assert.equal(oversized.statusCode, 413);

  const afterFailure = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': csrf,
      'content-type': `multipart/form-data; boundary=${valid.boundary}`,
    },
    payload: valid.payload,
  });
  assert.equal(afterFailure.statusCode, 201);
});

// ── Ownership: uploader self-service delete / replace ────────────────────

async function browserUpload(app, session, { slug, html, password }) {
  const multipart = multipartPayload({ slug, html, password });
  return app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
}

async function browserReplace(app, session, slug, { html, password, slugField }) {
  const multipart = multipartPayload({ slug: slugField, html, password });
  return app.inject({
    method: 'POST',
    url: `/upload/reports/${slug}/replace`,
    headers: {
      origin: ORIGIN,
      cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
}

async function loginAdmin(app) {
  const login = await app.inject({
    method: 'POST',
    url: '/upload/admin/login',
    headers: { origin: ORIGIN },
    payload: { password: ADMIN_PASSWORD },
  });
  const cookie = cookieFrom(login);
  const page = await app.inject({ method: 'GET', url: '/upload/admin', headers: { cookie } });
  const csrf = page.body.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  return { cookie, csrf };
}

test('browser uploaders can replace and delete their own reports, not others', async (t) => {
  const app = await createFixture(t);
  const owner = await loginUploader(app);
  const stranger = await loginUploader(app);

  const upload = await browserUpload(app, owner, {
    slug: 'owned-report',
    html: '<!doctype html><h1>Version one</h1>',
    password: 'viewer password',
  });
  assert.equal(upload.statusCode, 201);
  assert.equal(upload.json().ownerKey, undefined);

  // The upload page only offers Delete to the owning session (Replace stays API-only).
  const ownerPage = await app.inject({ method: 'GET', url: '/upload', headers: { cookie: owner.cookie } });
  assert.match(ownerPage.body, /data-delete-slug="owned-report"/);
  assert.doesNotMatch(ownerPage.body, /data-replace-slug=/);
  const strangerPage = await app.inject({ method: 'GET', url: '/upload', headers: { cookie: stranger.cookie } });
  assert.doesNotMatch(strangerPage.body, /data-delete-slug="owned-report"/);

  // Another uploader session cannot touch it.
  const strangerReplace = await browserReplace(app, stranger, 'owned-report', {
    html: '<!doctype html><h1>Hijacked</h1>',
  });
  assert.equal(strangerReplace.statusCode, 403);
  assert.equal(strangerReplace.json().error, 'NOT_OWNER');
  const strangerDelete = await app.inject({
    method: 'DELETE',
    url: '/upload/reports/owned-report',
    headers: { origin: ORIGIN, cookie: stranger.cookie, 'x-csrf-token': stranger.csrf },
  });
  assert.equal(strangerDelete.statusCode, 403);
  assert.equal(strangerDelete.json().error, 'NOT_OWNER');

  // CSRF still applies to the owner.
  const noCsrf = await app.inject({
    method: 'DELETE',
    url: '/upload/reports/owned-report',
    headers: { origin: ORIGIN, cookie: owner.cookie },
  });
  assert.equal(noCsrf.statusCode, 403);
  assert.equal(noCsrf.json().error, 'INVALID_CSRF');

  // A slug field that disagrees with the URL is rejected.
  const mismatch = await browserReplace(app, owner, 'owned-report', {
    html: '<!doctype html><h1>Version two</h1>',
    slugField: 'some-other-slug',
  });
  assert.equal(mismatch.statusCode, 400);
  assert.equal(mismatch.json().error, 'SLUG_MISMATCH');

  // Owner replaces: same link, new content, password protection kept.
  const replaced = await browserReplace(app, owner, 'owned-report', {
    html: '<!doctype html><h1>Version two</h1>',
    slugField: 'owned-report',
  });
  assert.equal(replaced.statusCode, 200);
  assert.equal(replaced.json().protected, true);
  assert.equal(replaced.json().url, `${ORIGIN}/reports/owned-report/`);
  const gate = await app.inject({ method: 'GET', url: '/reports/owned-report/' });
  assert.match(gate.body, /type="password"/);
  const unlock = await app.inject({
    method: 'POST',
    url: '/reports/owned-report/unlock',
    headers: { origin: ORIGIN },
    payload: { password: 'viewer password' },
  });
  assert.equal(unlock.statusCode, 200);
  const view = await app.inject({
    method: 'GET',
    url: '/reports/owned-report/',
    headers: { cookie: cookieFrom(unlock) },
  });
  assert.match(view.body, /Version two/);
  assert.doesNotMatch(view.body, /Version one/);

  // Owner removes protection by sending an empty password.
  const unprotected = await browserReplace(app, owner, 'owned-report', {
    html: '<!doctype html><h1>Version three</h1>',
    password: '',
  });
  assert.equal(unprotected.statusCode, 200);
  assert.equal(unprotected.json().protected, false);
  const open = await app.inject({ method: 'GET', url: '/reports/owned-report/' });
  assert.match(open.body, /Version three/);

  // Owner deletes; slug is free again for anyone.
  const deleted = await app.inject({
    method: 'DELETE',
    url: '/upload/reports/owned-report',
    headers: { origin: ORIGIN, cookie: owner.cookie, 'x-csrf-token': owner.csrf },
  });
  assert.equal(deleted.statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/reports/owned-report/' })).statusCode, 404);
  const reuse = await browserUpload(app, stranger, {
    slug: 'owned-report',
    html: '<!doctype html><h1>Reused slug</h1>',
  });
  assert.equal(reuse.statusCode, 201);

  // Admin timeline records who replaced / deleted.
  const admin = await loginAdmin(app);
  const dashboard = await app.inject({ method: 'GET', url: '/upload/admin', headers: { cookie: admin.cookie } });
  assert.match(dashboard.body, /Replaced owned-report/);
  assert.match(dashboard.body, /Deleted owned-report \(uploader\)/);
});

test('API uploads bind to X-Owner-Key and can be replaced or deleted with it', async (t) => {
  const app = await createFixture(t);
  const ownerKey = 'agent-owner-key-0123456789';
  const first = multipartPayload({ slug: 'agent-report', html: '<!doctype html><h1>Agent v1</h1>' });
  const upload = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': ownerKey,
      'content-type': `multipart/form-data; boundary=${first.boundary}`,
    },
    payload: first.payload,
  });
  assert.equal(upload.statusCode, 201);
  assert.equal(upload.json().ownerKey, undefined, 'a caller-supplied key is not echoed');

  const badKey = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': 'short',
      'content-type': `multipart/form-data; boundary=${first.boundary}`,
    },
    payload: first.payload,
  });
  assert.equal(badKey.statusCode, 400);
  assert.equal(badKey.json().error, 'INVALID_OWNER_KEY');

  const second = multipartPayload({ html: '<!doctype html><h1>Agent v2</h1>' });
  const replaceHeaders = (extra) => ({
    'content-type': `multipart/form-data; boundary=${second.boundary}`,
    ...extra,
  });

  const noKey = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/agent-report/replace',
    headers: replaceHeaders({ authorization: `Bearer ${UPLOAD_PASSWORD}` }),
    payload: second.payload,
  });
  assert.equal(noKey.statusCode, 401);
  assert.equal(noKey.json().error, 'OWNER_KEY_REQUIRED');

  const wrongKey = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/agent-report/replace',
    headers: replaceHeaders({
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': 'not-the-right-key-at-all',
    }),
    payload: second.payload,
  });
  assert.equal(wrongKey.statusCode, 403);
  assert.equal(wrongKey.json().error, 'NOT_OWNER');
  assert.match((await app.inject({ method: 'GET', url: '/reports/agent-report/' })).body, /Agent v1/);

  const wrongPassword = await app.inject({
    method: 'DELETE',
    url: '/upload/api/reports/agent-report',
    headers: { authorization: 'Bearer nope nope nope', 'x-owner-key': ownerKey },
  });
  assert.equal(wrongPassword.statusCode, 401);

  const replaced = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/agent-report/replace',
    headers: replaceHeaders({
      'x-upload-password': UPLOAD_PASSWORD,
      'x-owner-key': ownerKey,
    }),
    payload: second.payload,
  });
  assert.equal(replaced.statusCode, 200);
  assert.equal(replaced.json().slug, 'agent-report');
  assert.match(replaced.json().versionId, /^[0-9a-f-]{36}$/);
  assert.match((await app.inject({ method: 'GET', url: '/reports/agent-report/' })).body, /Agent v2/);

  const missing = await app.inject({
    method: 'DELETE',
    url: '/upload/api/reports/never-published',
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': ownerKey },
  });
  assert.equal(missing.statusCode, 404);

  const deleted = await app.inject({
    method: 'DELETE',
    url: '/upload/api/reports/agent-report',
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': ownerKey },
  });
  assert.equal(deleted.statusCode, 200);
  assert.deepEqual(deleted.json(), { ok: true, slug: 'agent-report' });
  assert.equal((await app.inject({ method: 'GET', url: '/reports/agent-report/' })).statusCode, 404);
});

test('a server-minted owner key from POST /upload/api authorizes later changes', async (t) => {
  const app = await createFixture(t);
  const first = multipartPayload({ slug: 'minted-report', html: '<!doctype html><h1>Minted</h1>' });
  const upload = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'content-type': `multipart/form-data; boundary=${first.boundary}`,
    },
    payload: first.payload,
  });
  assert.equal(upload.statusCode, 201);
  const { ownerKey } = upload.json();
  assert.ok(ownerKey);

  const deleted = await app.inject({
    method: 'DELETE',
    url: '/upload/api/reports/minted-report',
    headers: { authorization: `Bearer ${UPLOAD_PASSWORD}`, 'x-owner-key': ownerKey },
  });
  assert.equal(deleted.statusCode, 200);
});

test('the admin password overrides ownership on the management API', async (t) => {
  const app = await createFixture(t);
  const owner = await loginUploader(app);
  const upload = await browserUpload(app, owner, {
    slug: 'stale-report',
    html: '<!doctype html><h1>Stale</h1>',
  });
  assert.equal(upload.statusCode, 201);

  const fresh = multipartPayload({ html: '<!doctype html><h1>Fresh</h1>' });
  const replaced = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/stale-report/replace',
    headers: {
      authorization: `Bearer ${ADMIN_PASSWORD}`,
      'content-type': `multipart/form-data; boundary=${fresh.boundary}`,
    },
    payload: fresh.payload,
  });
  assert.equal(replaced.statusCode, 200);
  assert.match((await app.inject({ method: 'GET', url: '/reports/stale-report/' })).body, /Fresh/);

  // The browser owner still owns it after an admin replace.
  const ownerReplace = await browserReplace(app, owner, 'stale-report', {
    html: '<!doctype html><h1>Owner again</h1>',
  });
  assert.equal(ownerReplace.statusCode, 200);

  const viaHeader = await app.inject({
    method: 'DELETE',
    url: '/upload/api/reports/stale-report',
    headers: { 'x-admin-password': ADMIN_PASSWORD },
  });
  assert.equal(viaHeader.statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/reports/stale-report/' })).statusCode, 404);

  const wrongAdmin = await app.inject({
    method: 'DELETE',
    url: '/upload/api/reports/stale-report',
    headers: { 'x-admin-password': 'wrong admin password' },
  });
  assert.equal(wrongAdmin.statusCode, 401);
});

test('X-Team-Replace lets an uploader replace a teammate\'s report on purpose, files only', async (t) => {
  const { app, storageDir } = await createStorageFixture(t);
  const ownerKey = 'first-teammate-key-0123456789';
  const editorKey = 'second-teammate-key-0123456789';
  const first = multipartPayload({
    slug: 'shared-mockup',
    password: 'viewer password',
    html: '<!doctype html><h1>Owner v1</h1>',
  });
  const upload = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': ownerKey,
      'content-type': `multipart/form-data; boundary=${first.boundary}`,
    },
    payload: first.payload,
  });
  assert.equal(upload.statusCode, 201);

  const replace = (body, headers) => app.inject({
    method: 'POST',
    url: '/upload/api/reports/shared-mockup/replace',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'content-type': `multipart/form-data; boundary=${body.boundary}`,
      ...headers,
    },
    payload: body.payload,
  });
  const metadata = async () => JSON.parse(await readFile(
    join(storageDir, 'reports', 'shared-mockup', 'metadata.json'),
    'utf8',
  ));
  const before = await metadata();
  const edit = multipartPayload({ html: '<!doctype html><h1>Teammate v2</h1>' });

  // Without the header a wrong key is still refused, and the refusal names the way through.
  const refused = await replace(edit, { 'x-owner-key': editorKey });
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.json().error, 'NOT_OWNER');
  assert.match(refused.json().message, /X-Team-Replace/);

  // The header is not a way past the uploader password or the owner key.
  const noKey = await replace(edit, { 'x-team-replace': '1' });
  assert.equal(noKey.statusCode, 401);
  assert.equal(noKey.json().error, 'OWNER_KEY_REQUIRED');

  // A team replace cannot touch the viewer password or move the page.
  for (const body of [
    multipartPayload({ password: '', html: '<!doctype html><h1>Unlocked</h1>' }),
    multipartPayload({ password: 'another password', html: '<!doctype html><h1>Relocked</h1>' }),
    multipartPayload({ kind: 'guide', html: '<!doctype html><h1>Moved</h1>' }),
  ]) {
    const blocked = await replace(body, { 'x-owner-key': editorKey, 'x-team-replace': '1' });
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().error, 'TEAM_REPLACE_FILES_ONLY');
  }
  assert.equal((await metadata()).versionId, before.versionId, 'refused replaces change nothing');

  // Sending the page's current kind is not a change (the publish script always sends it).
  const sameKind = multipartPayload({ kind: 'report', html: '<!doctype html><h1>Teammate v2</h1>' });
  const replaced = await replace(sameKind, { 'x-owner-key': editorKey, 'x-team-replace': '1' });
  assert.equal(replaced.statusCode, 200);
  assert.equal(replaced.json().teamReplace, true);

  const after = await metadata();
  assert.notEqual(after.versionId, before.versionId);
  assert.equal(after.ownerKeyHash, before.ownerKeyHash, 'the report stays with its publisher');
  assert.equal(after.passwordHash, before.passwordHash, 'the viewer password is kept');
  assert.equal(after.protected, true);

  const audit = (await readFile(join(storageDir, 'audit.jsonl'), 'utf8'))
    .trim().split('\n').map((line) => JSON.parse(line));
  const event = audit.at(-1);
  assert.equal(event.action, 'replace');
  assert.equal(event.actor, 'uploader');
  assert.equal(event.teamReplace, true);
  assert.match(event.editorKeyHash, /^[0-9a-f]{64}$/);
  assert.notEqual(event.editorKeyHash, before.ownerKeyHash);

  // The teammate did not become the owner: delete and password stay refused, with or without the header.
  const teammateDelete = await app.inject({
    method: 'DELETE',
    url: '/upload/api/reports/shared-mockup',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': editorKey,
      'x-team-replace': '1',
    },
  });
  assert.equal(teammateDelete.statusCode, 403);
  assert.equal(teammateDelete.json().error, 'NOT_OWNER');
  const teammatePassword = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/shared-mockup/password',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': editorKey,
      'x-team-replace': '1',
    },
    payload: { password: '' },
  });
  assert.equal(teammatePassword.statusCode, 403);

  // The owner replaces as before, and that is not recorded as a team replace.
  const ownerEdit = multipartPayload({ html: '<!doctype html><h1>Owner v3</h1>' });
  const ownerReplace = await replace(ownerEdit, { 'x-owner-key': ownerKey, 'x-team-replace': '1' });
  assert.equal(ownerReplace.statusCode, 200);
  assert.equal(ownerReplace.json().teamReplace, undefined);
});

test('uploader cookies issued before owner keys existed are treated as expired', async (t) => {
  const app = await createFixture(t);
  // A token shaped like the pre-ownership session: kind + csrf, no ownerKey.
  const legacyToken = issueToken(
    { kind: 'uploader', csrf: 'legacy-csrf' },
    's'.repeat(32),
    { ttlMs: 60_000 },
  );
  const cookie = `html_host_uploader=${legacyToken}`;

  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /type="password"/, 'shows the login page again');
  assert.doesNotMatch(page.body, /Upload HTML report/);

  const multipart = multipartPayload({ slug: 'legacy-session-report', html: '<!doctype html><h1>x</h1>' });
  const upload = await app.inject({
    method: 'POST',
    url: '/upload',
    headers: {
      origin: ORIGIN,
      cookie,
      'x-csrf-token': 'legacy-csrf',
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
  assert.equal(upload.statusCode, 401);
  assert.equal(upload.json().error, 'INVALID_SESSION');
  assert.equal((await app.inject({ method: 'GET', url: '/reports/legacy-session-report/' })).statusCode, 404);
});

// ── Viewer password reveal (encrypted at rest) ───────────────────────────

async function createStorageFixture(t) {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-app-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword(ADMIN_PASSWORD),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    secureCookies: false,
    logger: false,
  });
  t.after(() => app.close());
  return { app, storageDir };
}

async function publishReport(app, slug, password) {
  const { boundary, payload } = multipartPayload({
    slug,
    password,
    html: '<!doctype html><title>r</title><p>hi</p>',
  });
  const upload = await app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  });
  assert.equal(upload.statusCode, 201);
  return upload.json();
}

test('uploaders can reveal a stored viewer password; it is never embedded in the page', async (t) => {
  const { app, storageDir } = await createStorageFixture(t);
  await publishReport(app, 'reveal-me', 'viewer secret 123');
  await publishReport(app, 'open-report');

  const anonymous = await app.inject({ method: 'GET', url: '/upload/reports/reveal-me/password' });
  assert.equal(anonymous.statusCode, 401);

  const { cookie } = await loginUploader(app);
  const revealed = await app.inject({
    method: 'GET',
    url: '/upload/reports/reveal-me/password',
    headers: { cookie },
  });
  assert.equal(revealed.statusCode, 200);
  assert.deepEqual(revealed.json(), { slug: 'reveal-me', password: 'viewer secret 123' });
  assert.equal(revealed.headers['cache-control'], 'no-store');

  const unprotected = await app.inject({
    method: 'GET',
    url: '/upload/reports/open-report/password',
    headers: { cookie },
  });
  assert.equal(unprotected.statusCode, 404);
  assert.equal(unprotected.json().error, 'REPORT_NOT_PROTECTED');

  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.match(page.body, /data-secret-slug="reveal-me" data-secret-stored="true"/);
  assert.match(page.body, /Copy viewer password for reveal-me/);
  assert.match(page.body, /class="recent-lock" aria-label="Show viewer password for reveal-me" title="Show viewer password" aria-expanded="false"/);
  assert.doesNotMatch(page.body, /viewer secret 123/);
  assert.doesNotMatch(page.body, /aes256gcm/);

  const metadata = JSON.parse(
    await readFile(join(storageDir, 'reports', 'reveal-me', 'metadata.json'), 'utf8'),
  );
  assert.match(metadata.encryptedPassword, /^aes256gcm\$/);
  assert.equal(JSON.stringify(metadata).includes('viewer secret 123'), false);
});

test('legacy protected reports report their viewer password as not stored', async (t) => {
  const { app, storageDir } = await createStorageFixture(t);
  await publishReport(app, 'legacy-report', 'viewer secret 123');
  const metadataPath = join(storageDir, 'reports', 'legacy-report', 'metadata.json');
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
  delete metadata.encryptedPassword;
  await writeFile(metadataPath, JSON.stringify(metadata));

  const { cookie } = await loginUploader(app);
  const revealed = await app.inject({
    method: 'GET',
    url: '/upload/reports/legacy-report/password',
    headers: { cookie },
  });
  assert.equal(revealed.statusCode, 404);
  assert.equal(revealed.json().error, 'PASSWORD_NOT_STORED');

  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.match(page.body, /data-secret-slug="legacy-report" data-secret-stored="false"/);
  assert.doesNotMatch(page.body, /Copy viewer password for legacy-report/);

  // The unlock flow still works from the scrypt hash alone.
  const unlock = await app.inject({
    method: 'POST',
    url: '/reports/legacy-report/unlock',
    headers: { origin: ORIGIN },
    payload: { password: 'viewer secret 123' },
  });
  assert.equal(unlock.statusCode, 200);
});

test('replacing a report keeps, updates, or clears the stored viewer password with the hash', async (t) => {
  const { app } = await createStorageFixture(t);
  const session = await loginUploader(app);
  const html = '<!doctype html><title>r</title><p>v</p>';
  const reveal = () => app.inject({
    method: 'GET',
    url: '/upload/reports/living/password',
    headers: { cookie: session.cookie },
  });
  const ok = (response, label) => assert.ok(
    response.statusCode >= 200 && response.statusCode < 300,
    `${label}: ${response.statusCode} ${response.body}`,
  );

  ok(await browserUpload(app, session, { slug: 'living', html, password: 'first secret' }), 'publish');
  assert.equal((await reveal()).json().password, 'first secret');

  // No password field → protection and the stored password are both kept.
  ok(await browserReplace(app, session, 'living', { html }), 'replace (keep)');
  assert.equal((await reveal()).json().password, 'first secret');

  // A new password → the stored password follows it.
  ok(await browserReplace(app, session, 'living', { html, password: 'second secret' }), 'replace (set)');
  assert.equal((await reveal()).json().password, 'second secret');

  // An empty password → protection removed, nothing left to reveal.
  ok(await browserReplace(app, session, 'living', { html, password: '' }), 'replace (clear)');
  const cleared = await reveal();
  assert.equal(cleared.statusCode, 404);
  assert.equal(cleared.json().error, 'REPORT_NOT_PROTECTED');
});

test('owners can set, change, and remove a viewer password without re-uploading', async (t) => {
  const { app, storageDir } = await createStorageFixture(t);
  const session = await loginUploader(app);
  const html = '<!doctype html><title>r</title><p>v</p>';
  const post = (slug, password, headers = {}) => app.inject({
    method: 'POST',
    url: `/upload/reports/${slug}/password`,
    headers: { origin: ORIGIN, cookie: session.cookie, 'x-csrf-token': session.csrf, ...headers },
    payload: { password },
  });
  const reveal = (slug) => app.inject({
    method: 'GET',
    url: `/upload/reports/${slug}/password`,
    headers: { cookie: session.cookie },
  });
  const uploadPage = (cookie) => app.inject({ method: 'GET', url: '/upload', headers: { cookie } });

  assert.equal((await browserUpload(app, session, { slug: 'living', html })).statusCode, 201);
  const publicPage = await uploadPage(session.cookie);
  assert.match(publicPage.body, /data-secret-slug="living" data-secret-stored="false" data-secret-protected="false" data-secret-owned="true"/);
  assert.match(publicPage.body, /Add a viewer password to living/);

  const short = await post('living', 'short');
  assert.equal(short.statusCode, 400);
  assert.equal(short.json().error, 'PASSWORD_TOO_SHORT');

  const added = await post('living', 'first secret');
  assert.equal(added.statusCode, 200);
  assert.deepEqual(added.json(), { ok: true, slug: 'living', protected: true });
  assert.equal((await reveal('living')).json().password, 'first secret');
  const metadata = JSON.parse(await readFile(join(storageDir, 'reports', 'living', 'metadata.json'), 'utf8'));
  assert.equal(metadata.protected, true);
  assert.match(metadata.encryptedPassword, /^aes256gcm\$/);
  assert.ok(metadata.previousVersionId, 'setting a password issues a new version');

  const unlock = await app.inject({
    method: 'POST',
    url: '/reports/living/unlock',
    headers: { origin: ORIGIN },
    payload: { password: 'first secret' },
  });
  assert.equal(unlock.statusCode, 200);
  const viewerCookie = cookieFrom(unlock);
  const viewed = await app.inject({ method: 'GET', url: '/reports/living/', headers: { cookie: viewerCookie } });
  assert.equal(viewed.statusCode, 200);
  assert.match(viewed.body, /<p>v<\/p>/);

  assert.equal((await post('living', 'second secret')).statusCode, 200);
  assert.equal((await reveal('living')).json().password, 'second secret');
  const staleViewer = await app.inject({ method: 'GET', url: '/reports/living/', headers: { cookie: viewerCookie } });
  assert.match(staleViewer.body, /type="password"/, 'a viewer session from before the change is gated again');
  const protectedPage = await uploadPage(session.cookie);
  assert.match(protectedPage.body, /Change viewer password for living/);
  // Removal is API-only now; the row editor has no Remove control.
  assert.doesNotMatch(protectedPage.body, /Remove viewer password/);

  assert.equal((await post('living', '')).statusCode, 200);
  assert.equal((await reveal('living')).statusCode, 404);
  const open = await app.inject({ method: 'GET', url: '/reports/living/' });
  assert.equal(open.statusCode, 200);
  assert.match(open.body, /<p>v<\/p>/);

  const other = await loginUploader(app);
  const refused = await app.inject({
    method: 'POST',
    url: '/upload/reports/living/password',
    headers: { origin: ORIGIN, cookie: other.cookie, 'x-csrf-token': other.csrf },
    payload: { password: 'hijack-attempt' },
  });
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.json().error, 'NOT_OWNER');
  assert.doesNotMatch((await uploadPage(other.cookie)).body, /data-secret-slug="living"/, 'no editor for a report you do not own');

  const anonymous = await app.inject({
    method: 'POST',
    url: '/upload/reports/living/password',
    headers: { origin: ORIGIN },
    payload: { password: 'anything-long' },
  });
  assert.equal(anonymous.statusCode, 401);

  const admin = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/living/password',
    headers: { 'x-admin-password': ADMIN_PASSWORD },
    payload: { password: 'admin set this' },
  });
  assert.equal(admin.statusCode, 200);
  assert.equal((await reveal('living')).json().password, 'admin set this');

  // The admin timeline labels password changes as such, never as publishes.
  const adminSession = await loginAdmin(app);
  const dashboard = await app.inject({ method: 'GET', url: '/upload/admin', headers: { cookie: adminSession.cookie } });
  assert.match(dashboard.body, /Added a viewer password to living \(uploader\)/);
  assert.match(dashboard.body, /Changed the viewer password for living \(uploader\)/);
  assert.match(dashboard.body, /Removed the viewer password from living \(uploader\)/);
  assert.match(dashboard.body, /Added a viewer password to living \(admin\)/);
  assert.doesNotMatch(dashboard.body, /0 files · 0 B/);
});

test('a standalone PDF or CSV can be published and gated like an HTML report', async (t) => {
  const { app } = await createStorageFixture(t);
  const { cookie } = await loginUploader(app);
  const publish = (slug, filename, body, password) => {
    const { boundary, payload } = multipartPayload({ slug, password, html: body, filename });
    return app.inject({
      method: 'POST',
      url: '/upload/api',
      headers: {
        authorization: `Bearer ${UPLOAD_PASSWORD}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
  };
  const pdfBytes = '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
  const csvBytes = 'client,visits\nacme,1200\n';

  const pdf = await publish('deck', 'deck.pdf', pdfBytes);
  assert.equal(pdf.statusCode, 201, pdf.body);
  const pdfRoot = await app.inject({ method: 'GET', url: '/reports/deck/' });
  assert.equal(pdfRoot.statusCode, 302);
  assert.equal(pdfRoot.headers.location, '/reports/deck/deck.pdf');
  const pdfFile = await app.inject({ method: 'GET', url: '/reports/deck/deck.pdf' });
  assert.equal(pdfFile.statusCode, 200);
  assert.equal(pdfFile.headers['content-type'], 'application/pdf');
  assert.equal(pdfFile.headers['content-disposition'], undefined, 'PDFs open inline');
  assert.equal(pdfFile.body, pdfBytes);

  const csv = await publish('numbers', 'numbers.csv', csvBytes);
  assert.equal(csv.statusCode, 201, csv.body);
  const csvFile = await app.inject({ method: 'GET', url: '/reports/numbers/numbers.csv' });
  assert.equal(csvFile.statusCode, 200);
  assert.match(csvFile.headers['content-type'], /^text\/csv/);
  assert.equal(csvFile.body, csvBytes);

  // A protected PDF shows the unlock page at its own URL, then serves the file.
  const locked = await publish('locked-deck', 'deck.pdf', pdfBytes, 'viewer secret 123');
  assert.equal(locked.statusCode, 201, locked.body);
  const gate = await app.inject({ method: 'GET', url: '/reports/locked-deck/deck.pdf' });
  assert.equal(gate.statusCode, 200);
  assert.match(gate.headers['content-type'], /^text\/html/);
  assert.match(gate.body, /type="password"/);
  const unlock = await app.inject({
    method: 'POST',
    url: '/reports/locked-deck/unlock',
    headers: { origin: ORIGIN },
    payload: { password: 'viewer secret 123' },
  });
  assert.equal(unlock.statusCode, 200);
  const opened = await app.inject({
    method: 'GET',
    url: '/reports/locked-deck/deck.pdf',
    headers: { cookie: cookieFrom(unlock) },
  });
  assert.equal(opened.headers['content-type'], 'application/pdf');
  assert.equal(opened.body, pdfBytes);

  // No HTML/PDF/CSV entry is still refused, and .txt is still not an allowed type.
  const noEntry = await publish('just-css', 'styles.css', 'h1{}');
  assert.equal(noEntry.statusCode, 400);
  assert.equal(noEntry.json().error, 'ENTRY_REQUIRED');
  const txt = await publish('notes', 'notes.txt', 'hello');
  assert.equal(txt.statusCode, 400);
  assert.equal(txt.json().error, 'INVALID_FILE_TYPE');

  // The upload page's client-side rule treats a PDF/CSV as a valid package entry.
  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.ok(page.body.includes(String.raw`\.(html?|pdf|csv)$/i.test(entry.path)`));
});

async function apiPublish(app, { slug, kind, password, html = '<!doctype html><h1>Guide body</h1>' }) {
  const multipart = multipartPayload({ slug, kind, password, html });
  return app.inject({
    method: 'POST',
    url: '/upload/api',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': 'guide-owner-key-0123456789',
      'content-type': `multipart/form-data; boundary=${multipart.boundary}`,
    },
    payload: multipart.payload,
  });
}

test('kind=guide publishes under /guides/ and /reports/ redirects to it', async (t) => {
  const app = await createFixture(t);
  const upload = await apiPublish(app, { slug: 'setup-guide', kind: 'guide', html: '<!doctype html><h1>Guide body</h1><script>window.guide=1</script>' });
  assert.equal(upload.statusCode, 201);
  assert.deepEqual(upload.json(), {
    slug: 'setup-guide',
    kind: 'guide',
    protected: false,
    url: `${ORIGIN}/guides/setup-guide/`,
  });

  const guide = await app.inject({ method: 'GET', url: '/guides/setup-guide/' });
  assert.equal(guide.statusCode, 200);
  assert.match(guide.body, /window\.guide=1/);
  assert.match(guide.body, /host-report-actions/);
  assert.match(guide.headers['x-robots-tag'], /noindex/);

  const bare = await app.inject({ method: 'GET', url: '/guides/setup-guide' });
  assert.equal(bare.statusCode, 308);
  assert.equal(bare.headers.location, '/guides/setup-guide/');

  const viaReports = await app.inject({ method: 'GET', url: '/reports/setup-guide/' });
  assert.equal(viaReports.statusCode, 308);
  assert.equal(viaReports.headers.location, '/guides/setup-guide/');

  const asset = await app.inject({ method: 'GET', url: '/reports/setup-guide/index.html' });
  assert.equal(asset.statusCode, 308);
  assert.equal(asset.headers.location, '/guides/setup-guide/');

  // A report never answers under /guides/.
  const report = await apiPublish(app, { slug: 'plain-report', html: '<!doctype html><h1>Report</h1>' });
  assert.equal(report.statusCode, 201);
  assert.equal(report.json().kind, 'report');
  const wrongBase = await app.inject({ method: 'GET', url: '/guides/plain-report/' });
  assert.equal(wrongBase.statusCode, 308);
  assert.equal(wrongBase.headers.location, '/reports/plain-report/');
});

test('a protected guide gates and unlocks under /guides/', async (t) => {
  const app = await createFixture(t);
  const upload = await apiPublish(app, { slug: 'private-guide', kind: 'guide', password: 'guide password', html: '<!doctype html><h1>Secret guide content</h1>' });
  assert.equal(upload.statusCode, 201);
  assert.equal(upload.json().protected, true);

  const gate = await app.inject({ method: 'GET', url: '/guides/private-guide/' });
  assert.equal(gate.statusCode, 200);
  assert.match(gate.body, /Protected guide/);
  assert.match(gate.body, /name="report-base" content="guides"/);
  assert.doesNotMatch(gate.body, /Secret guide content/);

  const unlock = await app.inject({
    method: 'POST',
    url: '/guides/private-guide/unlock',
    headers: { origin: ORIGIN },
    payload: { password: 'guide password' },
  });
  assert.equal(unlock.statusCode, 200);
  assert.match(unlock.headers['set-cookie'], /Path=\/guides\/private-guide\//);

  const opened = await app.inject({
    method: 'GET',
    url: '/guides/private-guide/',
    headers: { cookie: cookieFrom(unlock) },
  });
  assert.equal(opened.statusCode, 200);
  assert.match(opened.body, /Secret guide content/);
});

test('kind is validated, defaults to report, and moves with replace', async (t) => {
  const app = await createFixture(t);
  const bogus = await apiPublish(app, { slug: 'bogus-kind', kind: 'newsletter' });
  assert.equal(bogus.statusCode, 400);
  assert.equal(bogus.json().error, 'INVALID_KIND');

  const report = await apiPublish(app, { slug: 'moving-page' });
  assert.equal(report.statusCode, 201);
  assert.equal(report.json().url, `${ORIGIN}/reports/moving-page/`);

  const moved = multipartPayload({ kind: 'guide', html: '<!doctype html><h1>Now a guide</h1>' });
  const replace = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/moving-page/replace',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': 'guide-owner-key-0123456789',
      'content-type': `multipart/form-data; boundary=${moved.boundary}`,
    },
    payload: moved.payload,
  });
  assert.equal(replace.statusCode, 200);
  assert.equal(replace.json().kind, 'guide');
  assert.equal(replace.json().url, `${ORIGIN}/guides/moving-page/`);

  const old = await app.inject({ method: 'GET', url: '/reports/moving-page/' });
  assert.equal(old.statusCode, 308);
  assert.equal(old.headers.location, '/guides/moving-page/');
  const now = await app.inject({ method: 'GET', url: '/guides/moving-page/' });
  assert.equal(now.statusCode, 200);
  assert.match(now.body, /Now a guide/);

  // Replace without a kind keeps the guide where it is.
  const same = multipartPayload({ html: '<!doctype html><h1>Still a guide</h1>' });
  const keep = await app.inject({
    method: 'POST',
    url: '/upload/api/reports/moving-page/replace',
    headers: {
      authorization: `Bearer ${UPLOAD_PASSWORD}`,
      'x-owner-key': 'guide-owner-key-0123456789',
      'content-type': `multipart/form-data; boundary=${same.boundary}`,
    },
    payload: same.payload,
  });
  assert.equal(keep.statusCode, 200);
  assert.equal(keep.json().kind, 'guide');

  // Upload page lists the guide with its base and the Report / Guide switch.
  const { cookie } = await loginUploader(app);
  const page = await app.inject({ method: 'GET', url: '/upload', headers: { cookie } });
  assert.match(page.body, /href="\/guides\/moving-page\/"/);
  assert.match(page.body, /name="kind" value="guide"/);
});

test('packages stored before kind existed are reports', async (t) => {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-app-'));
  t.after(() => rm(storageDir, { recursive: true, force: true }));
  const app = await buildApp({
    storageDir,
    uploadPasswordHash: await hashPassword(UPLOAD_PASSWORD),
    adminPasswordHash: await hashPassword(ADMIN_PASSWORD),
    sessionSecret: 's'.repeat(32),
    publicOrigin: ORIGIN,
    secureCookies: false,
    logger: false,
  });
  t.after(() => app.close());
  const upload = await apiPublish(app, { slug: 'old-style' });
  assert.equal(upload.statusCode, 201);

  // Strip the field the way an older metadata.json looks.
  const metadataPath = join(storageDir, 'reports', 'old-style', 'metadata.json');
  const raw = JSON.parse(await readFile(metadataPath, 'utf8'));
  delete raw.kind;
  await writeFile(metadataPath, `${JSON.stringify(raw, null, 2)}\n`);

  const served = await app.inject({ method: 'GET', url: '/reports/old-style/' });
  assert.equal(served.statusCode, 200);
  const viaGuides = await app.inject({ method: 'GET', url: '/guides/old-style/' });
  assert.equal(viaGuides.statusCode, 308);
  assert.equal(viaGuides.headers.location, '/reports/old-style/');
});
