import test from 'node:test';
import assert from 'node:assert/strict';
import { alphaBounds, figurePlacement, coverPlacement } from '../scripts/review_g3.mjs';

test('alpha bounds include only visible pixels', () => {
  const rgba = new Uint8ClampedArray(4 * 4 * 3);
  rgba[(1 * 4 + 1) * 4 + 3] = 255;
  rgba[(2 * 4 + 2) * 4 + 3] = 1;
  assert.deepEqual(alphaBounds(rgba, 4, 3), { x: 1, y: 1, width: 2, height: 2 });
  assert.equal(alphaBounds(new Uint8ClampedArray(16), 2, 2), null);
});

test('figure measurement ignores alpha below the requested threshold', () => {
  const rgba = new Uint8ClampedArray(4 * 4 * 3);
  rgba[3] = 31;
  rgba[(1 * 4 + 1) * 4 + 3] = 32;
  rgba[(2 * 4 + 2) * 4 + 3] = 255;
  assert.deepEqual(alphaBounds(rgba, 4, 3), { x: 0, y: 0, width: 3, height: 3 });
  assert.deepEqual(alphaBounds(rgba, 4, 3, 32), { x: 1, y: 1, width: 2, height: 2 });
});

test('figure placement scales visible bounds to the requested height', () => {
  assert.deepEqual(figurePlacement({ x: 10, y: 20, width: 40, height: 80 }, 144, 400, 890), {
    sx: 10, sy: 20, sw: 40, sh: 80, dx: 364, dy: 746, dw: 72, dh: 144,
  });
});

test('scene cover crops centrally to the review canvas', () => {
  assert.deepEqual(coverPlacement(400, 200, 1920, 1080), { x: -120, y: 0, width: 2160, height: 1080 });
});
