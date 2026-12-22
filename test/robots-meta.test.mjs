import test from 'node:test';
import assert from 'node:assert/strict';

import { ensureRobotsMeta } from '../src/robots-meta.mjs';

test('ensureRobotsMeta injects into head when missing', () => {
  const input = '<!doctype html><html><head><title>x</title></head><body>hi</body></html>';
  const out = ensureRobotsMeta(input);
  assert.match(out, /name="robots"/);
  assert.match(out, /noindex,nofollow,noarchive/);
  assert.match(out, /<title>x<\/title>/);
});

test('ensureRobotsMeta leaves an existing robots meta alone', () => {
  const input = '<html><head><meta name="robots" content="noindex"></head><body></body></html>';
  assert.equal(ensureRobotsMeta(input), input);
});
