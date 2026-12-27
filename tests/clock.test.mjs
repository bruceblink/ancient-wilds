import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FixedClock, STEP_SECONDS } = require('../src/clock.js');
const { createSimulation } = require('../src/simulation.js');

test('fixed steps are independent of frame intervals', () => {
  const steps = [];
  const clock = new FixedClock((dt) => steps.push(dt));
  clock.advance(STEP_SECONDS / 2);
  assert.equal(steps.length, 0);
  clock.advance(STEP_SECONDS * 1.5);
  assert.deepEqual(steps, [STEP_SECONDS, STEP_SECONDS]);
  assert.equal(clock.tick, 2);
});

test('pause discards partial time and resume does not catch up', () => {
  const clock = new FixedClock(() => {});
  clock.advance(STEP_SECONDS / 2);
  clock.pause();
  clock.advance(20);
  assert.equal(clock.tick, 0);
  clock.resume();
  clock.advance(STEP_SECONDS / 2);
  assert.equal(clock.tick, 0);
  clock.advance(STEP_SECONDS / 2);
  assert.equal(clock.tick, 1);
});

test('long frames are bounded and invalid durations are rejected', () => {
  const clock = new FixedClock(() => {});
  clock.advance(10);
  assert.equal(clock.tick, 15);
  assert.throws(() => clock.advance(-1), RangeError);
  assert.throws(() => clock.advance(NaN), RangeError);
});

test('simulation exposes state without depending on rendering', () => {
  const simulation = createSimulation();
  const clock = new FixedClock((dt) => simulation.step(dt));
  clock.advance(STEP_SECONDS * 3);
  assert.deepEqual(simulation.snapshot(), {
    location: '穿岩庭', status: 'initialized', ticks: 3,
    elapsedSeconds: 3 * STEP_SECONDS,
  });
});
