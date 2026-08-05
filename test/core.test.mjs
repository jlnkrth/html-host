import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  AttemptLimiter,
  hashPassword,
  issueToken,
  parseCookies,
  serializeCookie,
  verifyPassword,
  verifyToken,
} from '../src/auth.mjs';
import { injectPageToolbar } from '../src/page-tools.mjs';
import { sanitizePageCss, sanitizePageHtml } from '../src/sanitize.mjs';
import { PageStore } from '../src/store.mjs';
import {
  normalizeOrigin,
  normalizePackagePath,
  normalizeSlug,
  resolvePackageReference,
} from '../src/validation.mjs';

test('slug and origin validation enforce the public contract', () => {
  assert.equal(normalizeSlug('launch-notes-2026'), 'launch-notes-2026');
  for (const value of ['ab', 'Uppercase', '../escape', 'two words', '-leading', 'trailing-', 'under_score']) {
    assert.throws(() => normalizeSlug(value), { code: 'INVALID_SLUG' });
  }
  assert.equal(normalizeOrigin('https://admin.example.test', 'origin').origin, 'https://admin.example.test');
  for (const value of ['admin.example.test', 'ftp://example.test', 'https://user@example.test', 'https://example.test/path']) {
    assert.throws(() => normalizeOrigin(value, 'origin'));
  }
});

test('package paths reject traversal and resolve safe relative assets', () => {
  assert.equal(normalizePackagePath('assets/images/chart.png'), 'assets/images/chart.png');
  assert.equal(
    resolvePackageReference('pages/about.html', '../assets/site.css'),
    '../assets/site.css',
  );
  assert.equal(resolvePackageReference('index.html', '../../secret'), null);
  assert.equal(resolvePackageReference('index.html', 'https://evil.example/a.js'), null);

  for (const invalid of [
    '../escape.html',
    '/absolute.html',
    'folder\\file.html',
    'folder//file.html',
    'metadata.json',
    'folder/%2e%2e/file.html',
  ]) {
    assert.throws(() => normalizePackagePath(invalid));
  }
});

test('password hashing and signed tokens keep secrets out of stored values', async () => {
  const encoded = await hashPassword('correct horse battery staple');
  assert.match(encoded, /^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(encoded.includes('correct horse'), false);
  assert.equal(await verifyPassword('correct horse battery staple', encoded), true);
  assert.equal(await verifyPassword('incorrect password', encoded), false);

  const now = Date.parse('2026-07-28T12:00:00Z');
  const secret = 's'.repeat(32);
  const token = issueToken({ kind: 'viewer', slug: 'launch-notes' }, secret, { now, ttlMs: 60_000 });
  assert.deepEqual(verifyToken(token, secret, { now: now + 30_000 }), {
    kind: 'viewer',
    slug: 'launch-notes',
    exp: now + 60_000,
  });
  assert.equal(verifyToken(`${token}tampered`, secret, { now }), null);
  assert.equal(verifyToken(token, secret, { now: now + 60_001 }), null);
});

test('cookies are host-only and malformed cookies are ignored', () => {
  const serialized = serializeCookie('session', 'signed value', {
    path: '/',
    maxAge: 60,
    secure: true,
  });
  assert.match(serialized, /Secure/);
  assert.match(serialized, /HttpOnly/);
  assert.match(serialized, /SameSite=Strict/);
  assert.doesNotMatch(serialized, /Domain=/);
  assert.deepEqual(parseCookies('session=signed%20value; broken=%E0%A4%A'), { session: 'signed value' });
});

test('attempt limits reset after their window and can be cleared', () => {
  const limiter = new AttemptLimiter({ limit: 2, windowMs: 100 });
  assert.equal(limiter.take('login:ip', 0), true);
  assert.equal(limiter.take('login:ip', 1), true);
  assert.equal(limiter.take('login:ip', 2), false);
  assert.equal(limiter.take('login:ip', 101), true);
  limiter.clear('login:ip');
  assert.equal(limiter.take('login:ip', 102), true);
});

test('page toolbar is injected once and respects custom replacements', () => {
  const decorated = injectPageToolbar(
    '<!doctype html><html><head><title>Page</title></head><body><main>Content</main></body></html>',
  );
  assert.equal((decorated.match(/data-host-page-toolbar/g) ?? []).length, 1);
  assert.match(decorated, /data-host-default-toolbar/);
  assert.match(decorated, /data-host-action="copy-link"/);
  assert.match(decorated, /data-host-action="download-html"/);
  assert.match(decorated, /data-host-action="print"/);
  assert.match(decorated, /host-page-menu-toggle/);
  assert.match(decorated, /src="\/page-tools\.js[^"]*"/);

  const custom = injectPageToolbar(
    '<html><head></head><body><header data-host-page-toolbar>Custom</header></body></html>',
  );
  assert.equal((custom.match(/data-host-page-toolbar/g) ?? []).length, 1);
  assert.doesNotMatch(custom, /data-host-default-toolbar/);
  assert.match(custom, /src="\/page-tools\.js[^"]*"/);

  const customActions = injectPageToolbar(
    '<html><head></head><body><div class="page-actions" id="page-actions"><button type="button">Copy</button></div><script data-host-custom-tools></script></body></html>',
  )
  assert.doesNotMatch(customActions, /data-host-default-toolbar/);
  assert.doesNotMatch(customActions, /src="\/page-tools\.js[^"]*"/);
});

test('sanitizePageHtml preserves static pages and removes active content', () => {
  const dirty = `<!doctype html>
    <html>
      <head>
        <title>Quarterly page</title>
        <meta http-equiv="refresh" content="0;url=https://evil.example">
        <script>alert(1)</script>
        <link rel="stylesheet" href="styles.css">
        <link rel="stylesheet" href="https://evil.example/x.css">
      </head>
      <body>
        <h1 onclick="alert(1)">Hello</h1>
        <a href="https://admin.example.test/secret">admin</a>
        <a href="https://ok.example/path">ok</a>
        <img src="chart.png">
        <img src="https://evil.example/x.png">
        <style>body{background:url("../assets/bg.png")} @import url("https://evil.example/x.css");</style>
      </body>
    </html>`;
  const clean = sanitizePageHtml(dirty, {
    blockedOrigin: 'https://admin.example.test',
    documentPath: 'index.html',
  });
  assert.match(clean, /<!doctype html>/i);
  assert.match(clean, /Quarterly page/);
  assert.match(clean, /href="styles\.css"/);
  assert.match(clean, /src="chart\.png"/);
  assert.match(clean, /https:\/\/ok\.example\/path/);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /onclick=/i);
  assert.doesNotMatch(clean, /http-equiv/i);
  assert.doesNotMatch(clean, /evil\.example/);
  assert.doesNotMatch(clean, /admin\.example\.test/);
  assert.doesNotMatch(clean, /@import/i);
});

test('sanitizePageCss keeps local assets and removes remote or active CSS', () => {
  const css = `
    @import url("https://evil.example/x.css");
    body { background: url("./bg.png"); behavior: url(evil.htc); }
    .x { -moz-binding: url("https://evil.example/x.xml#x"); }
  `;
  const clean = sanitizePageCss(css, { documentPath: 'assets/site.css' });
  assert.match(clean, /url\("\.\/bg\.png"\)/);
  assert.doesNotMatch(clean, /@import/i);
  assert.doesNotMatch(clean, /behavior/i);
  assert.doesNotMatch(clean, /-moz-binding/i);
  assert.doesNotMatch(clean, /evil\.example/);
});

test('filesystem publication stores packages and resolves concurrent collisions atomically', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'html-host-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new PageStore(root);
  await store.initialize();
  const files = [{
    path: 'index.html',
    content: Buffer.from('<!doctype html><h1>Byte exact</h1>'),
  }];

  const attempts = await Promise.allSettled([
    store.publish({ slug: 'byte-exact', files }),
    store.publish({
      slug: 'byte-exact',
      files: [{ path: 'index.html', content: Buffer.from('<h1>Second</h1>') }],
    }),
  ]);
  assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  const rejected = attempts.find((attempt) => attempt.status === 'rejected');
  assert.equal(rejected.reason.code, 'SLUG_EXISTS');

  const stored = await readFile(join(root, 'pages', 'byte-exact', 'site', 'index.html'));
  const page = await store.read('byte-exact');
  assert.deepEqual(stored, page.content);
  assert.match(page.metadata.sha256, /^[a-f0-9]{64}$/);
  assert.equal(page.metadata.size, stored.length);
  assert.deepEqual(await readdir(join(root, '.tmp')), []);

  await store.delete('byte-exact');
  await assert.rejects(() => store.read('byte-exact'), { code: 'PAGE_NOT_FOUND' });
});
