import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { buildApp, MAX_UPLOAD_BYTES } from '../src/app.mjs';
import { hashPassword } from '../src/auth.mjs';

const ADMIN_ORIGIN = 'https://admin.example.test';
const CONTENT_ORIGIN = 'https://pages.example.test';
const ADMIN_HOST = new URL(ADMIN_ORIGIN).host;
const CONTENT_HOST = new URL(CONTENT_ORIGIN).host;

async function fixture(t, options = {}) {
  const storageDir = await mkdtemp(join(tmpdir(), 'html-host-app-'));
  const app = await buildApp({
    storageDir,
    adminOrigin: ADMIN_ORIGIN,
    contentOrigin: CONTENT_ORIGIN,
    adminPasswordHash: await hashPassword('administrator password'),
    uploaderPasswordHash: options.uploaderPasswordHash,
    sessionSecret: 's'.repeat(32),
    secureCookies: true,
    logger: false,
  });
  t.after(async () => {
    await app.close();
    await rm(storageDir, { recursive: true, force: true });
  });
  return { app, storageDir };
}

function cookieFrom(response) {
  return response.headers['set-cookie'].split(';', 1)[0];
}

async function signIn(app, password = 'administrator password') {
  const response = await app.inject({
    method: 'POST',
    url: '/session',
    headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN },
    payload: { password },
  });
  assert.equal(response.statusCode, 200);
  const cookie = cookieFrom(response);
  const page = await app.inject({
    method: 'GET',
    url: '/',
    headers: { host: ADMIN_HOST, cookie },
  });
  const csrf = page.body.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  assert.ok(csrf);
  return { cookie, csrf, page };
}

async function signInAdmin(app) {
  const response = await app.inject({
    method: 'POST',
    url: '/admin/login',
    headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN },
    payload: { password: 'administrator password' },
  });
  assert.equal(response.statusCode, 200);
  const cookie = cookieFrom(response);
  const page = await app.inject({
    method: 'GET',
    url: '/admin',
    headers: { host: ADMIN_HOST, cookie },
  });
  const csrf = page.body.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  assert.ok(csrf);
  return { cookie, csrf, page };
}

function multipart({ fields = [], files = [] }) {
  const boundary = `----html-host-${Math.random().toString(16).slice(2)}`;
  const chunks = [];
  for (const [name, value] of fields) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  for (const file of files) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field ?? 'file'}"; filename="${file.filename ?? 'index.html'}"\r\nContent-Type: ${file.type ?? 'text/html'}\r\n\r\n`));
    chunks.push(Buffer.isBuffer(file.body) ? file.body : Buffer.from(file.body));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function upload(app, auth, options = {}) {
  const form = multipart({
    fields: [
      ['slug', options.slug ?? 'launch-notes'],
      ...(options.password === undefined ? [] : [['password', options.password]]),
      ...(options.extraFields ?? []),
    ],
    files: options.files ?? [{
      filename: options.filename ?? 'index.html',
      type: options.type ?? 'text/html',
      body: options.html ?? '<!doctype html><h1>Launch notes</h1>',
    }],
  });
  return app.inject({
    method: 'POST',
    url: '/pages',
    headers: {
      host: ADMIN_HOST,
      origin: options.origin ?? ADMIN_ORIGIN,
      cookie: auth?.cookie ?? '',
      'x-csrf-token': options.csrf ?? auth?.csrf ?? '',
      'content-type': form.contentType,
    },
    payload: form.body,
  });
}

test('configuration requires valid, distinct origins', async () => {
  const common = {
    storageDir: join(tmpdir(), 'unused-html-host-config'),
    adminPasswordHash: 'scrypt$salt$digest',
    sessionSecret: 's'.repeat(32),
    logger: false,
  };
  await assert.rejects(buildApp({ ...common, adminOrigin: 'not-an-origin', contentOrigin: CONTENT_ORIGIN }));
  await assert.rejects(buildApp({ ...common, adminOrigin: ADMIN_ORIGIN, contentOrigin: `${ADMIN_ORIGIN}:444` }), /different hosts/);
});

test('health is host-independent while application surfaces reject unknown or crossed hosts', async (t) => {
  const { app } = await fixture(t);
  assert.deepEqual((await app.inject('/healthz')).json(), { ok: true });
  assert.equal((await app.inject({ url: '/', headers: { host: 'unknown.example' } })).statusCode, 421);
  assert.equal((await app.inject({ url: '/', headers: { host: CONTENT_HOST } })).statusCode, 404);
  assert.equal((await app.inject({ url: '/some-page/', headers: { host: ADMIN_HOST } })).statusCode, 404);
});

test('administrator login enforces origin, password, rate limits, and secure host-only cookies', async (t) => {
  const { app } = await fixture(t);
  const loginPage = await app.inject({ url: '/', headers: { host: ADMIN_HOST } });
  assert.match(loginPage.body, /Administrator password/);

  const crossed = await app.inject({
    method: 'POST', url: '/session', headers: { host: ADMIN_HOST, origin: 'https://evil.example' }, payload: { password: 'administrator password' },
  });
  assert.equal(crossed.statusCode, 403);

  const wrong = await app.inject({
    method: 'POST', url: '/session', headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN }, payload: { password: 'wrong password' },
  });
  assert.equal(wrong.statusCode, 401);

  const login = await app.inject({
    method: 'POST', url: '/session', headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN }, payload: { password: 'administrator password' },
  });
  assert.match(login.headers['set-cookie'], /Secure/);
  assert.match(login.headers['set-cookie'], /HttpOnly/);
  assert.match(login.headers['set-cookie'], /SameSite=Strict/);
  assert.doesNotMatch(login.headers['set-cookie'], /Domain=/);

  const limitedFixture = await fixture(t);
  for (let index = 0; index < 5; index += 1) {
    const attempt = await limitedFixture.app.inject({
      method: 'POST', url: '/session', headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN }, payload: { password: 'wrong password' },
    });
    assert.equal(attempt.statusCode, 401);
  }
  const blocked = await limitedFixture.app.inject({
    method: 'POST', url: '/session', headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN }, payload: { password: 'administrator password' },
  });
  assert.equal(blocked.statusCode, 429);
});

test('upload page exposes preview UI and recent uploads after sign-in', async (t) => {
  const { app } = await fixture(t);
  const auth = await signIn(app);
  assert.match(auth.page.body, /Upload HTML|Upload · HTML Host|preview-stack|Recent uploads/i);
  assert.match(auth.page.body, /preview-active|preview-panel/);
  assert.match(auth.page.body, /pages\.example\.test\//);
  assert.doesNotMatch(auth.page.body, /masse|Masse|clientSlug|assign-client/i);
});

test('uploads require a valid session and CSRF token and sanitize HTML packages', async (t) => {
  const { app, storageDir } = await fixture(t);
  const auth = await signIn(app);
  assert.equal((await upload(app, null)).statusCode, 401);
  assert.equal((await upload(app, auth, { csrf: 'wrong' })).statusCode, 403);
  assert.equal((await upload(app, auth, { origin: 'https://evil.example' })).statusCode, 403);

  const html = '<!doctype html><html><body><h1>Exact bytes</h1><script>window.ready=true</script></body></html>';
  const created = await upload(app, auth, { slug: 'exact-bytes', html });
  assert.equal(created.statusCode, 201);
  assert.deepEqual(created.json(), {
    slug: 'exact-bytes',
    protected: false,
    url: `${CONTENT_ORIGIN}/exact-bytes/`,
  });

  const stored = await readFile(join(storageDir, 'pages', 'exact-bytes', 'site', 'index.html'), 'utf8');
  assert.match(stored, /Exact bytes/);
  assert.doesNotMatch(stored, /<script/i);
  assert.doesNotMatch(stored, /window\.ready/);

  const served = await app.inject({ url: '/exact-bytes/', headers: { host: CONTENT_HOST } });
  assert.equal(served.statusCode, 200);
  assert.match(served.body, /Exact bytes/);
  assert.match(served.body, /data-host-page-toolbar/);
  assert.ok(served.headers['content-security-policy']);
  assert.match(served.headers['x-robots-tag'], /noindex/);
  assert.equal((await upload(app, auth, { slug: 'exact-bytes' })).statusCode, 409);

  const preview = await app.inject({
    url: '/previews/exact-bytes/',
    headers: { host: ADMIN_HOST, cookie: auth.cookie },
  });
  assert.equal(preview.statusCode, 200);
  assert.match(preview.body, /Exact bytes/);
  assert.doesNotMatch(preview.body, /data-host-page-toolbar/);
});

test('folder packages publish relative assets and serve them on the content origin', async (t) => {
  const { app } = await fixture(t);
  const auth = await signIn(app);
  const created = await upload(app, auth, {
    slug: 'folder-pack',
    files: [
      { filename: 'index.html', body: '<!doctype html><link rel="stylesheet" href="assets/site.css"><h1>Pack</h1>' },
      { filename: 'assets/site.css', type: 'text/css', body: 'h1{color:#111}' },
    ],
  });
  assert.equal(created.statusCode, 201);
  const css = await app.inject({
    url: '/folder-pack/assets/site.css',
    headers: { host: CONTENT_HOST },
  });
  assert.equal(css.statusCode, 200);
  assert.match(css.body, /color:#111/);
});

test('upload validation rejects unsafe shapes and cleans temporary directories', async (t) => {
  const { app, storageDir } = await fixture(t);
  const auth = await signIn(app);
  const before = (await readdir(tmpdir())).filter((name) => name.startsWith('html-host-upload-')).sort();

  const cases = [
    [{ slug: '../escape' }, 400, 'INVALID_SLUG'],
    [{ slug: 'bad-encoding', html: Buffer.from([0xff, 0xfe]) }, 400, 'INVALID_ENCODING'],
    [{ slug: 'short-password', password: 'short' }, 400, 'PASSWORD_TOO_SHORT'],
    [{ slug: 'extra-field', extraFields: [['unexpected', 'value']] }, 400, 'UNEXPECTED_FIELD'],
  ];
  for (const [options, status, code] of cases) {
    const response = await upload(app, auth, options);
    assert.equal(response.statusCode, status, JSON.stringify(options));
    assert.equal(response.json().error, code, JSON.stringify(options));
  }

  const noFile = await upload(app, auth, { slug: 'missing-file', files: [] });
  assert.equal(noFile.json().error, 'FILE_REQUIRED');

  const noHtml = await upload(app, auth, {
    slug: 'css-only',
    files: [{ filename: 'site.css', type: 'text/css', body: 'body{}' }],
  });
  assert.equal(noHtml.json().error, 'HTML_REQUIRED');

  const oversized = await upload(app, auth, {
    slug: 'oversized-page',
    html: Buffer.alloc(MAX_UPLOAD_BYTES + 1, 97),
  });
  assert.equal(oversized.statusCode, 413);

  assert.deepEqual(await readdir(join(storageDir, '.tmp')), []);
  const after = (await readdir(tmpdir())).filter((name) => name.startsWith('html-host-upload-')).sort();
  assert.deepEqual(after, before);
});

test('protected pages issue slug-scoped sessions and never expose content before unlock', async (t) => {
  const { app } = await fixture(t);
  const auth = await signIn(app);
  const created = await upload(app, auth, {
    slug: 'private-page',
    password: 'viewer password',
    html: '<!doctype html><h1>Private content marker</h1>',
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().protected, true);

  const gate = await app.inject({ url: '/private-page/', headers: { host: CONTENT_HOST } });
  assert.match(gate.body, /password/i);
  assert.doesNotMatch(gate.body, /Private content marker/);

  const wrongOrigin = await app.inject({
    method: 'POST', url: '/private-page/unlock', headers: { host: CONTENT_HOST, origin: ADMIN_ORIGIN }, payload: { password: 'viewer password' },
  });
  assert.equal(wrongOrigin.statusCode, 403);

  const wrongPassword = await app.inject({
    method: 'POST', url: '/private-page/unlock', headers: { host: CONTENT_HOST, origin: CONTENT_ORIGIN }, payload: { password: 'wrong password' },
  });
  assert.equal(wrongPassword.statusCode, 401);

  const unlock = await app.inject({
    method: 'POST', url: '/private-page/unlock', headers: { host: CONTENT_HOST, origin: CONTENT_ORIGIN }, payload: { password: 'viewer password' },
  });
  assert.equal(unlock.statusCode, 200);
  assert.match(unlock.headers['set-cookie'], /Path=\/private-page\//);
  assert.doesNotMatch(unlock.headers['set-cookie'], /Domain=/);

  const page = await app.inject({
    url: '/private-page/', headers: { host: CONTENT_HOST, cookie: cookieFrom(unlock) },
  });
  assert.match(page.body, /Private content marker/);
  assert.equal((await app.inject({ url: '/private-page', headers: { host: CONTENT_HOST } })).statusCode, 308);
  assert.equal((await app.inject({ url: '/missing-page/', headers: { host: CONTENT_HOST } })).statusCode, 404);
});

test('admin can delete pages and page-tools are served on the content origin', async (t) => {
  const { app } = await fixture(t);
  const uploader = await signIn(app);
  assert.equal((await upload(app, uploader, { slug: 'to-delete' })).statusCode, 201);

  const admin = await signInAdmin(app);
  assert.match(admin.page.body, /to-delete/);
  assert.doesNotMatch(admin.page.body, /clientSlug|assign-client|Masse/i);

  const deleted = await app.inject({
    method: 'DELETE',
    url: '/admin/pages/to-delete',
    headers: {
      host: ADMIN_HOST,
      origin: ADMIN_ORIGIN,
      cookie: admin.cookie,
      'x-csrf-token': admin.csrf,
    },
  });
  assert.equal(deleted.statusCode, 200);
  assert.equal((await app.inject({ url: '/to-delete/', headers: { host: CONTENT_HOST } })).statusCode, 404);

  const tools = await app.inject({ url: '/page-tools.js', headers: { host: CONTENT_HOST } });
  assert.equal(tools.statusCode, 200);
  assert.match(tools.body, /data-host-page-toolbar/);
  assert.doesNotMatch(tools.body, /masse/i);
  assert.equal((await app.inject({ url: '/page-tools.js', headers: { host: ADMIN_HOST } })).statusCode, 404);
});

test('logout requires the uploader CSRF token and clears the session', async (t) => {
  const { app } = await fixture(t);
  const auth = await signIn(app);
  const rejected = await app.inject({
    method: 'POST', url: '/logout', headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN, cookie: auth.cookie, 'x-csrf-token': 'wrong' },
  });
  assert.equal(rejected.statusCode, 401);
  const logout = await app.inject({
    method: 'POST', url: '/logout', headers: { host: ADMIN_HOST, origin: ADMIN_ORIGIN, cookie: auth.cookie, 'x-csrf-token': auth.csrf },
  });
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers['set-cookie'], /Max-Age=0/);
});
