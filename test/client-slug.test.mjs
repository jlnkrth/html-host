import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadClientsFile, normalizeClients } from '../src/app.mjs';
import { normalizeClientSlug, normalizeSlug } from '../src/validation.mjs';

test('client slugs allow 2 characters; report slugs still need 3', () => {
  assert.equal(normalizeClientSlug('re'), 're');
  assert.throws(() => normalizeClientSlug('r'), { code: 'INVALID_SLUG' });
  assert.throws(() => normalizeClientSlug('-re'), { code: 'INVALID_SLUG' });
  assert.throws(() => normalizeSlug('re'), { code: 'INVALID_SLUG' });
});

test('one malformed client does not break the client list', () => {
  const clients = normalizeClients([
    { slug: 'northwind', name: 'Northwind', website: 'northwind.example', aliases: ['nw', 'Bad Alias!'] },
    { slug: 're', status: 'active' },
    { slug: 'Bad Slug!', name: 'Broken' },
    { slug: 'old', name: 'Old', status: 'paused' },
  ]);
  assert.deepEqual(clients.map((c) => c.slug), ['northwind', 'old', 're']);
  // No status means active; the name falls back to the slug; bad aliases are dropped.
  assert.deepEqual(clients.map((c) => c.status), ['active', 'paused', 'active']);
  assert.equal(clients[2].name, 're');
  assert.deepEqual(clients[0].aliases, ['nw']);
  assert.throws(() => normalizeClients({ northwind: {} }), { code: 'CLIENT_LIST_UNAVAILABLE' });
});

test('the client list is read from a JSON file; no file means no clients', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'html-host-clients-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'clients.json');
  await writeFile(path, JSON.stringify([{ slug: 'northwind', name: 'Northwind' }]));
  assert.deepEqual((await loadClientsFile(path)).map((c) => c.slug), ['northwind']);
  assert.deepEqual(await loadClientsFile(null), []);
  await writeFile(path, '{ not json');
  await assert.rejects(loadClientsFile(path), { code: 'CLIENT_LIST_UNAVAILABLE' });
  await assert.rejects(loadClientsFile(join(dir, 'missing.json')), { code: 'CLIENT_LIST_UNAVAILABLE' });
});
