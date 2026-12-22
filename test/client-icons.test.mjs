import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import {
  createClientIconLoader,
  createGuardedLookup,
  isNonPublicAddress,
  publicFetch,
  publicUrl,
} from '../src/client-icons.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('icon')]);

function siteFetch(routes, calls = []) {
  return async (url) => {
    const key = String(url);
    calls.push(key);
    const route = routes[key];
    if (!route) return new Response('not found', { status: 404 });
    return new Response(route.body, { status: 200 });
  };
}

test('only addresses on the public internet count as public', () => {
  for (const address of [
    '127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'not-an-address', '',
  ]) {
    assert.equal(isNonPublicAddress(address), true, address);
  }
  for (const address of ['8.8.8.8', '1.1.1.1', '::ffff:8.8.8.8', '2606:4700:4700::1111']) {
    assert.equal(isNonPublicAddress(address), false, address);
  }
});

test('a public name that resolves to a private address is not connected to', async (t) => {
  let hits = 0;
  const server = createServer((_request, response) => {
    hits += 1;
    response.end(PNG);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  // The name passes the name check; its DNS answer is this machine.
  const url = publicUrl(`http://127.0.0.1.nip.example:${port}/favicon.ico`);
  assert.ok(url);
  const toLoopback = (_hostname, _options, callback) => callback(null, [{ address: '127.0.0.1', family: 4 }]);

  await assert.rejects(
    publicFetch(url, { lookup: createGuardedLookup({ lookup: toLoopback }) }),
    { code: 'ENONPUBLIC' },
  );
  assert.equal(hits, 0);

  // One private address among several is enough to refuse the name.
  const mixed = (_hostname, _options, callback) => callback(null, [
    { address: '8.8.8.8', family: 4 },
    { address: '10.0.0.5', family: 4 },
  ]);
  await assert.rejects(
    publicFetch(url, { lookup: createGuardedLookup({ lookup: mixed }) }),
    { code: 'ENONPUBLIC' },
  );
  assert.equal(hits, 0);

  // The same request with the address check off reaches the server: the guard is what stopped it.
  const response = await publicFetch(url, {
    lookup: createGuardedLookup({ lookup: toLoopback, isBlocked: () => false }),
  });
  assert.equal(response.status, 200);
  const chunks = [];
  for await (const chunk of response.body) chunks.push(chunk);
  assert.deepEqual(Buffer.concat(chunks), PNG);
  assert.equal(hits, 1);
});

test('the loader does not follow a refused lookup to an icon', async () => {
  const refuse = async () => {
    throw Object.assign(new Error('not a public address'), { code: 'ENONPUBLIC' });
  };
  const load = createClientIconLoader({ fetch: refuse });
  assert.equal(await load('https://rebind.example'), null);
});

test('/favicon.ico is still tried when the page links more icons than are followed', async () => {
  const calls = [];
  const links = [1, 2, 3, 4, 5].map((n) => `<link rel="icon" href="/missing-${n}.png">`).join('');
  const load = createClientIconLoader({
    fetch: siteFetch({
      'https://many.example/': { body: `<html><head>${links}</head></html>` },
      'https://many.example/favicon.ico': { body: PNG },
    }, calls),
  });
  const icon = await load('https://many.example');
  assert.equal(icon?.contentType, 'image/png');
  assert.deepEqual(calls, [
    'https://many.example/',
    'https://many.example/missing-1.png',
    'https://many.example/missing-2.png',
    'https://many.example/missing-3.png',
    'https://many.example/favicon.ico',
  ]);
});

test('a home page longer than the read limit still gives up the icon in its head', async () => {
  const calls = [];
  const page = `<html><head><link rel="icon" href="/brand/icon.png"></head><body>${'x'.repeat(700 * 1024)}</body></html>`;
  const load = createClientIconLoader({
    fetch: siteFetch({
      'https://long.example/': { body: page },
      'https://long.example/brand/icon.png': { body: PNG },
    }, calls),
  });
  const icon = await load('https://long.example');
  assert.equal(icon?.contentType, 'image/png');
  assert.deepEqual(calls, ['https://long.example/', 'https://long.example/brand/icon.png']);
});

test('an icon over the size limit is refused, not cut', async () => {
  const load = createClientIconLoader({
    fetch: siteFetch({
      'https://heavy.example/': { body: '<html><head><link rel="icon" href="/huge.png"></head></html>' },
      'https://heavy.example/huge.png': { body: Buffer.concat([PNG, Buffer.alloc(300 * 1024)]) },
    }),
  });
  assert.equal(await load('https://heavy.example'), null);
});
