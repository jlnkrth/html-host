import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  issueToken,
  verifyPassword,
  verifyToken,
} from '../src/auth.mjs';
import { hashOwnerKey, ownsReport, ReportStore } from '../src/storage.mjs';
import { normalizeSlug } from '../src/validation.mjs';

test('normalizeSlug accepts lowercase kebab-case slugs only', () => {
  assert.equal(normalizeSlug('weekly-report'), 'weekly-report');

  for (const invalid of [
    'Weekly-Report',
    'two words',
    '../escape',
    'ab',
    `a${'b'.repeat(80)}`,
    'ends-',
    '-starts',
    'under_score',
  ]) {
    assert.throws(() => normalizeSlug(invalid), { code: 'INVALID_SLUG' });
  }
});

test('password hashes verify without storing plaintext', async () => {
  const encoded = await hashPassword('correct horse battery staple');

  assert.match(encoded, /^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(encoded.includes('correct horse'), false);
  assert.equal(await verifyPassword('correct horse battery staple', encoded), true);
  assert.equal(await verifyPassword('wrong password', encoded), false);
});

test('signed session tokens reject tampering and expiry', () => {
  const secret = 's'.repeat(32);
  const now = Date.parse('2026-07-20T12:00:00Z');
  const token = issueToken(
    { kind: 'report', slug: 'weekly-report' },
    secret,
    { now, ttlMs: 60_000 },
  );

  assert.deepEqual(verifyToken(token, secret, { now: now + 30_000 }), {
    kind: 'report',
    slug: 'weekly-report',
    exp: now + 60_000,
  });
  assert.equal(verifyToken(`${token}x`, secret, { now }), null);
  assert.equal(verifyToken(token, secret, { now: now + 60_001 }), null);
});

test('ReportStore publishes atomically and never overwrites a slug', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'html-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ReportStore(root);
  await store.init();

  const html = '<!doctype html><h1>Quarterly report</h1>';
  const published = await store.publish({
    slug: 'quarterly-report',
    files: [{ path: 'index.html', content: html }],
    passwordHash: 'scrypt$salt$digest',
  });

  assert.equal(published.slug, 'quarterly-report');
  assert.equal(published.protected, true);
  assert.match(published.sha256, /^[a-f0-9]{64}$/);
  assert.equal(
    await readFile(join(root, 'reports', 'quarterly-report', 'site', 'index.html'), 'utf8'),
    html,
  );
  const read = await store.read('quarterly-report');
  assert.equal(read.content.toString('utf8'), html);
  assert.equal(read.metadata.slug, published.slug);

  await assert.rejects(
    store.publish({
      slug: 'quarterly-report',
      files: [{ path: 'index.html', content: '<h1>Replacement</h1>' }],
      passwordHash: null,
    }),
    { code: 'SLUG_EXISTS', statusCode: 409 },
  );
  assert.equal(
    await readFile(join(root, 'reports', 'quarterly-report', 'site', 'index.html'), 'utf8'),
    html,
  );
  assert.deepEqual(await readdir(join(root, '.tmp')), []);
});

test('ReportStore.replace swaps versions atomically and keeps identity fields', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'html-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ReportStore(root);
  await store.init();

  const first = await store.publish({
    slug: 'living-report',
    files: [{ path: 'index.html', content: '<h1>v1</h1>' }, { path: 'a.css', content: 'h1{}' }],
    passwordHash: 'scrypt$salt$digest',
    ownerKeyHash: hashOwnerKey('owner-key-1234567890'),
  });
  await store.assignClient('living-report', 'acme-corp');

  // Authorizer runs under the lock and can refuse.
  await assert.rejects(
    store.replace({
      slug: 'living-report',
      files: [{ path: 'index.html', content: '<h1>nope</h1>' }],
      authorize: () => { throw new Error('refused'); },
    }),
    { message: 'refused' },
  );
  assert.equal((await store.read('living-report')).content.toString(), '<h1>v1</h1>');
  assert.deepEqual(await readdir(join(root, '.tmp')), []);

  const second = await store.replace({
    slug: 'living-report',
    files: [{ path: 'index.html', content: '<h1>v2</h1>' }],
    actor: 'uploader',
    authorize: (metadata) => assert.ok(ownsReport(metadata, 'owner-key-1234567890')),
  });
  assert.notEqual(second.versionId, first.versionId);
  assert.equal(second.previousVersionId, first.versionId);
  assert.equal(second.createdAt, first.createdAt);
  assert.ok(second.updatedAt >= first.createdAt);
  assert.equal(second.clientSlug, 'acme-corp');
  assert.equal(second.protected, true, 'password kept when passwordHash is undefined');
  assert.equal(second.passwordHash, 'scrypt$salt$digest');
  assert.equal(second.ownerKeyHash, first.ownerKeyHash);
  assert.equal(second.fileCount, 1);
  assert.equal((await store.read('living-report')).content.toString(), '<h1>v2</h1>');
  await assert.rejects(store.read('living-report', 'a.css'), { code: 'FILE_NOT_FOUND' });
  assert.deepEqual(await readdir(join(root, '.tmp')), []);

  const third = await store.replace({
    slug: 'living-report',
    files: [{ path: 'index.html', content: '<h1>v3</h1>' }],
    passwordHash: null,
  });
  assert.equal(third.protected, false);

  const listed = await store.list({ ownerKey: 'owner-key-1234567890' });
  assert.equal(listed[0].owned, true);
  assert.equal(listed[0].ownerKeyHash, undefined, 'owner hash never leaves the store');
  assert.equal(listed[0].passwordHash, undefined);
  assert.equal((await store.list({ ownerKey: 'someone-else' }))[0].owned, false);

  const audit = (await readFile(join(root, 'audit.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(audit.map((event) => event.action), ['publish', 'assign-client', 'replace', 'replace']);
  assert.equal(audit[2].actor, 'uploader');
  assert.equal(audit[2].previousVersionId, first.versionId);

  await assert.rejects(
    store.delete('living-report', { actor: 'uploader', authorize: () => { throw new Error('refused'); } }),
    { message: 'refused' },
  );
  await store.delete('living-report', { actor: 'uploader' });
  await assert.rejects(store.replace({
    slug: 'living-report',
    files: [{ path: 'index.html', content: '<h1>gone</h1>' }],
  }), { code: 'REPORT_NOT_FOUND' });
});

test('ownsReport rejects legacy reports and mismatched keys', () => {
  const hash = hashOwnerKey('the-real-owner-key');
  assert.equal(ownsReport({ ownerKeyHash: hash }, 'the-real-owner-key'), true);
  assert.equal(ownsReport({ ownerKeyHash: hash }, 'the-real-owner-kex'), false);
  assert.equal(ownsReport({ ownerKeyHash: hash }, ''), false);
  assert.equal(ownsReport({ ownerKeyHash: null }, 'the-real-owner-key'), false);
  assert.equal(ownsReport({}, 'the-real-owner-key'), false);
  assert.equal(hashOwnerKey(null), null);
});

test('a failed staging write leaves nothing behind in .tmp', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'html-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ReportStore(root);
  await store.init();

  // `a.css` is written as a file, then `a.css/index.html` needs it as a directory.
  const clashing = [
    { path: 'a.css', content: 'h1{}' },
    { path: 'a.css/index.html', content: '<h1>clash</h1>' },
  ];
  await assert.rejects(store.publish({ slug: 'clashing-report', files: clashing }));
  assert.deepEqual(await readdir(join(root, '.tmp')), []);
  assert.deepEqual(await readdir(join(root, 'reports')), []);

  await store.publish({
    slug: 'clashing-report',
    files: [{ path: 'index.html', content: '<h1>ok</h1>' }],
  });
  await assert.rejects(store.replace({ slug: 'clashing-report', files: clashing }));
  assert.deepEqual(await readdir(join(root, '.tmp')), []);
  assert.equal((await store.read('clashing-report')).content.toString(), '<h1>ok</h1>');
});

test('viewer passwords encrypt at rest and decrypt only with the session secret', () => {
  const secret = 's'.repeat(32);
  const encoded = encryptSecret('viewer password', secret);

  assert.match(encoded, /^aes256gcm\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(encoded.includes('viewer password'), false);
  assert.notEqual(encryptSecret('viewer password', secret), encoded); // fresh IV every time
  assert.equal(decryptSecret(encoded, secret), 'viewer password');
  assert.equal(decryptSecret(encoded, 'x'.repeat(32)), null);

  const [scheme, iv, data, tag] = encoded.split('$');
  assert.equal(decryptSecret(`${scheme}$${iv}$${data}$${tag.slice(0, -2)}AA`, secret), null);
  assert.equal(decryptSecret(`${encoded}$extra`, secret), null);
  assert.equal(decryptSecret('not-a-secret', secret), null);
});

test('ReportStore.setPassword rewrites protection in place, bumps the version, and audits', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'html-host-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ReportStore(root);
  await store.init();
  const first = await store.publish({ slug: 'protected-report', files: [{ path: 'index.html', content: '<h1>v1</h1>' }] });

  await assert.rejects(
    store.setPassword('protected-report', { passwordHash: 'scrypt$salt$digest', authorize: () => { throw new Error('refused'); } }),
    { message: 'refused' },
  );
  const set = await store.setPassword('protected-report', {
    passwordHash: 'scrypt$salt$digest',
    encryptedPassword: 'aes256gcm$a$b$c',
    actor: 'uploader',
  });
  assert.equal(set.protected, true);
  assert.equal(set.passwordStored, true);
  assert.notEqual(set.versionId, first.versionId);
  assert.equal(set.previousVersionId, first.versionId);
  assert.equal(set.passwordHash, undefined, 'secrets never leave the store');
  assert.equal(set.encryptedPassword, undefined);
  const onDisk = await store.readMetadata('protected-report');
  assert.equal(onDisk.passwordHash, 'scrypt$salt$digest');
  assert.equal(onDisk.encryptedPassword, 'aes256gcm$a$b$c');

  const cleared = await store.setPassword('protected-report', { passwordHash: null });
  assert.equal(cleared.protected, false);
  assert.equal((await store.readMetadata('protected-report')).encryptedPassword, null);

  const { events } = await store.timeline();
  assert.deepEqual(
    events.slice(0, 2).map((event) => [event.action, event.protected, event.previouslyProtected]),
    [['set-password', false, true], ['set-password', true, false]],
  );
  const leftovers = (await readdir(join(root, 'reports', 'protected-report'))).filter((name) => name.startsWith('.metadata'));
  assert.deepEqual(leftovers, []);
});

test('injectHostHeader adds the app shell once with Copy link in the nav', async () => {
  const { injectHostHeader, injectReportToolbar } = await import('../src/report-tools.mjs');
  const page = '<!doctype html><html><head><title>R</title></head><body><h1>Hi</h1></body></html>';
  // Reports: toolbar CSS/JS only; header owns the Copy link chip in the nav.
  const once = injectHostHeader(injectReportToolbar(page, { includeMarkup: false }));
  assert.match(once, /data-host-header/);
  assert.match(once, /data-host-header-style/);
  assert.match(once, /host-nav[\s\S]*data-host-report-toolbar/);
  assert.match(once, /data-host-label>Copy link</);
  // Floating offset rules are gone — actions sit in the nav chip row.
  assert.doesNotMatch(once, /host-report-actions\[data-host-report-toolbar\]\{inset-block-start:84px\}/);
  // Viewers without a session (clients) get only the logo and Copy link: no
  // app nav, no session chip, and the logo is not a link to the uploader.
  assert.doesNotMatch(once, /class="host-nav-group"/);
  assert.doesNotMatch(once, /class="host-nav-state"/);
  assert.doesNotMatch(once, /<a href="\/html\/components">|<span>Logged out<\/span>/);
  assert.match(once, /<span class="host-brand"/);
  // A client report's logo leads to the client's newest report.
  const clientView = injectHostHeader(page, { brandHref: '/reports/_clients/northwind/latest' });
  assert.match(clientView, /<a class="host-brand" href="\/reports\/_clients\/northwind\/latest"/);
  // Teammates see the same bar on a report: no app nav and no session chip there, only a logo that
  // leads back to the uploader. The nav lives on the uploader's own pages.
  const loggedIn = injectHostHeader(page, { loggedIn: true, brandHref: '/reports/_clients/northwind/latest' });
  assert.doesNotMatch(loggedIn, /class="host-nav-group"|class="host-nav-state"|<span>Logged in<\/span>/);
  assert.doesNotMatch(loggedIn, /<a href="\/html\/components">|<a href="\/upload\/admin">|<a href="\/upload\/health">|<a href="\/reports\/sops\/">/);
  assert.match(loggedIn, /<a class="host-brand" href="\/upload"/);
  assert.match(loggedIn, /host-nav[\s\S]*data-host-report-toolbar/);
  // Beside the logo there is a place for the report's own title (the client-title component docks there).
  assert.match(once, /<span class="host-brand"[\s\S]*?<\/span>\s*<div class="host-title" data-host-title><\/div>\s*<nav class="host-nav"/);
  assert.match(once, /\.host-title:empty\{display:none\}/);
  // The title scrolls away with the page, so it never lies over the report.
  // It scrolls away with the page unless the report pins its own background under the top bar.
  assert.match(once, /\.host-title\{\s*position:var\(--host-title-position,absolute\);top:24px;/);
  // Printed, the bar goes but a docked title stays, at the top of the page.
  assert.match(once, /@media print\{\s*\.host-brand,\.host-nav,\.host-spacer\{display:none!important\}\s*\.host-title\{position:static;/);
  // Idempotent: a second pass adds nothing.
  const twice = injectHostHeader(once);
  assert.equal(twice.match(/data-host-header(?=[\s=>])/g).length,
    once.match(/data-host-header(?=[\s=>])/g).length);
  // Bare fragments get a document shell first.
  const fragment = injectHostHeader('<h1>bare</h1>');
  assert.match(fragment, /^<!doctype html>/i);
  assert.match(fragment, /data-host-header/);
  // Guides still get the floating toolbar when markup is included.
  const guide = injectReportToolbar(page, { includeMarkup: true });
  assert.match(guide, /data-host-default-toolbar/);
  assert.match(guide, /position:fixed;inset-block-start:16px/);
  // Stale toolbar CSS baked into uploaded HTML is replaced with the current sheet.
  const stale = '<!doctype html><html><head><style data-host-report-tools-style>.host-report-actions{position:fixed;inset-block-start:16px;inset-inline-end:16px}</style></head><body><h1>Hi</h1></body></html>';
  const refreshed = injectReportToolbar(stale, { includeMarkup: false });
  assert.match(refreshed, /data-host-report-tools-style/);
  assert.match(refreshed, /\.host-nav \.host-report-actions/);
  assert.equal((refreshed.match(/data-host-report-tools-style/g) || []).length, 1);
  const withHeader = injectHostHeader(refreshed);
  assert.match(withHeader, /host-nav \.host-report-actions\{[\s\S]*position:relative/);
  // Icon sizes are pinned in CSS so a page-level `svg{width:100%}` cannot stretch them.
  assert.match(once, /\.host-report-btn svg\{[^}]*width:12px;height:12px/);
  assert.match(once, /\.host-report-menu-toggle svg\{[^}]*width:14px;height:14px/);
  assert.match(once, /\.host-report-menu-item>svg\{[^}]*width:20px;height:20px/);
  // The wordmark turns white on dark pages; report-tools.js sets the flag.
  const { REPORT_TOOLS_SCRIPT } = await import('../src/report-tools.mjs');
  assert.match(once, /\.host-header\[data-host-on-dark\] \.host-brand\{color:#fff\}/);
  assert.match(REPORT_TOOLS_SCRIPT, /toggleAttribute\('data-host-on-dark'/);
});
