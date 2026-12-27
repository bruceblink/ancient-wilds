import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { HitStop, RunTransition } = require('../src/feedback.js');
const { guideFor, Guide } = require('../src/guide.js');
const { FixedClock } = require('../src/clock.js');
const { GameInput } = require('../src/input.js');

test('hit stop excludes elapsed time at high and low refresh rates', () => {
  for (const interval of [1000 / 144, 1000 / 30, 100]) {
    const stop = new HitStop();
    assert.equal(stop.begin([{ type: 'hit' }], 100), true);
    let last = 100, total = 0;
    while (last < 250) {
      const now = last + interval;
      const frame = stop.frame(now, last);
      total += frame.seconds;
      last = now;
    }
    assert.ok(Math.abs(total - (last - 100 - 45) / 1000) < 1e-8);
  }
});

test('break takes priority and unrelated events do not stop the clock', () => {
  const stop = new HitStop();
  assert.equal(stop.begin([{ type: 'attack' }], 10), false);
  assert.equal(stop.begin([{ type: 'cuff' }, { type: 'break' }], 10), true);
  assert.equal(stop.frame(84, 80).stopped, true);
  assert.equal(stop.frame(90, 84).seconds, .005);
  assert.equal(stop.frame(80, 90).seconds, 0);
});

test('run starts on a passing pose and stops without changing attack timing', () => {
  const transition = new RunTransition();
  assert.deepEqual(transition.select('run', 0, 1), { action: 'run', tick: 4 });
  assert.deepEqual(transition.select('attack', 0, 2), { action: 'attack', tick: 0 });
  assert.deepEqual(transition.select('idle', 0, 3), { action: 'idle', tick: 0 });
});

test('a dodge tap during hit stop is consumed once at high and low refresh rates', () => {
  for (const interval of [1000 / 144, 1000 / 30]) {
    const stop = new HitStop();
    const input = new GameInput();
    let now = 0, previous = 0, ticks = 0, dodges = 0, queued = false;
    const clock = new FixedClock(() => {
      ticks++;
      if (input.read().dodge) dodges++;
      if (ticks === 2) {
        stop.begin([{ type: 'hit' }], now);
        clock.pause();
      }
    });
    for (let frame = 0; frame < Math.round(500 / interval); frame++) {
      now += interval;
      const timing = stop.frame(now, previous);
      previous = now;
      if (timing.stopped && !queued) {
        input.press('KeyK');
        input.release('KeyK');
        queued = true;
      }
      if (timing.resumed) clock.resume();
      if (!timing.stopped) clock.advance(timing.seconds);
    }
    assert.equal(queued, true);
    assert.equal(dodges, 1);
    assert.ok(ticks >= 26 && ticks <= 28);
  }
});

test('guide follows encounter and gate state without blocking input', () => {
  const state = { ticks: 0, status: 'explore', boss: { left: 60, right: 60, phase: 1 }, gate: { open: 0 } };
  const guide = new Guide();
  assert.match(guideFor(state).objective, /D.*J/);
  assert.equal(guide.update(state).key, 'explore');
  state.status = 'fight'; state.ticks = 60;
  assert.match(guide.update(state).text, /J/);
  state.boss.left = 0; state.ticks = 100;
  assert.match(guide.update(state).text, /20/);
  state.gate.open = 240; state.ticks = 110;
  assert.match(guide.update(state).text, /剩余金色/);
  state.boss.right = 0;
  assert.match(guide.update(state).text, /弱点/);
  state.ticks = 600;
  assert.equal(guide.update(state), null);
});

test('the second phase explains gust avoidance even after one cuff breaks', () => {
  const state = { ticks: 120, status: 'fight', boss: { left: 0, right: 60, phase: 2 }, gate: { open: 0 } };
  const hint = new Guide().update(state);
  assert.match(hint.text, /翅风.*W 或 S/);
});
