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
import { PageStore } from '../src/store.mjs';
import { normalizeOrigin, normalizeSlug } from '../src/validation.mjs';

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

test('filesystem publication preserves bytes and resolves concurrent collisions atomically', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'html-host-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new PageStore(root);
  await store.initialize();
  const html = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('<!doctype html><h1>Byte exact</h1>'),
  ]);

  const attempts = await Promise.allSettled([
    store.publish({ slug: 'byte-exact', html }),
    store.publish({ slug: 'byte-exact', html: Buffer.from('<h1>Second</h1>') }),
  ]);
  assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  const rejected = attempts.find((attempt) => attempt.status === 'rejected');
  assert.equal(rejected.reason.code, 'SLUG_EXISTS');

  const stored = await readFile(join(root, 'pages', 'byte-exact', 'index.html'));
  const page = await store.read('byte-exact');
  assert.deepEqual(stored, page.html);
  assert.match(page.metadata.sha256, /^[a-f0-9]{64}$/);
  assert.equal(page.metadata.size, stored.length);
  assert.deepEqual(await readdir(join(root, '.tmp')), []);
});
