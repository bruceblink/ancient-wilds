import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { aimHint } = require('../src/hud.js');

function state(aim, player = {}) {
  return { status: 'fight', player: { x: 800, y: 850, facing: 1, ...player },
    aim: { reach: 170, depth: 48, ...aim } };
}

test('only the selected target receives an attack prompt', () => {
  assert.deepEqual(aimHint(state({ kind: 'weak', x: 900, y: 850 })),
    { mode: 'ready', text: 'J · 弱点' });
  assert.deepEqual(aimHint(state({ kind: 'body', x: 900, y: 850 })),
    { mode: 'ready', text: 'J · 躯干' });
  assert.equal(aimHint({ status: 'explore' }), null);
});

test('a nearby missed target gives a direction without promising a hit', () => {
  assert.equal(aimHint(state({ kind: null, x: 750, y: 850 })).mode, 'turn');
  assert.equal(aimHint(state({ kind: null, x: 925, y: 780 })).mode, 'depth');
  assert.equal(aimHint(state({ kind: null, x: 925, y: 915 })).mode, 'depth');
  assert.equal(aimHint(state({ kind: null, x: 1000, y: 850 })).mode, 'closer');
  assert.equal(aimHint(state({ kind: null, x: 1400, y: 850 })), null);
});
