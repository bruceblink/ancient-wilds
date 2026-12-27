import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { thrustLength } = require('../src/render.js');

test('the blade follows the two active attack ranges', () => {
  for (const age of [9, 10, 11]) assert.equal(thrustLength(age), 110);
  for (const age of [12, 13, 14]) assert.equal(thrustLength(age), 170);
  assert.equal(thrustLength(6), 0);
  assert.equal(thrustLength(22), 0);
  assert.ok(thrustLength(18) < 170);
});
