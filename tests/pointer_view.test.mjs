import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { canvasPoint } = require('../src/pointer-view.js');

test('canvas coordinates account for letterboxing, resizing and captured drags', () => {
  const rect = { left: 100, top: 60, width: 960, height: 540 };
  assert.deepEqual(canvasPoint(rect, 580, 330), { x: 960, y: 540 });
  assert.deepEqual(canvasPoint(rect, 100, 60), { x: 0, y: 0 });
  assert.deepEqual(canvasPoint(rect, 1200, 20), { x: 1920, y: 0 });
  assert.deepEqual(canvasPoint({ left: 0, top: 0, width: 1920, height: 1080 }, 700, 850),
    { x: 700, y: 850 });
});
