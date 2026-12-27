import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const { samplePose, bossClip, stageTick } = require('../src/actors.js');

test('pose sampling follows held key durations and handles loop ends', () => {
  const clip = { loop: true, timeline: [[1, 2], [2, 3], [3, 1]] };
  assert.deepEqual([0, 1, 2, 4, 5, 6, 7].map(t => samplePose(clip, t)), [1, 1, 2, 2, 3, 1, 1]);
  assert.equal(samplePose({ ...clip, loop: false }, 90), 3);
});

test('boss clips retain destroyed cuffs across attacks and idle', () => {
  const boss = { left: 0, right: 60, action: 'slam' };
  assert.equal(bossClip(boss), 'mingfan-left-broken.slam');
  assert.equal(bossClip({ ...boss, left: 60, right: 0, action: 'sweep' }), 'mingfan-right-broken.sweep');
  assert.equal(bossClip({ ...boss, right: 0, action: 'gust' }), 'mingfan-both-broken.gust');
  assert.equal(bossClip({ ...boss, right: 0, action: 'idle' }), 'mingfan-both-broken.idle');
});

test('stage timing maps warning, hit and recovery to authored clip phases', () => {
  const clip = { timeline: [[0, 42], [1, 9], [2, 33]], phases: [[0, '前摇'], [42, '命中'], [51, '恢复']] };
  assert.equal(stageTick(clip, { stage: 'warn', age: 0, duration: 42 }), 0);
  assert.equal(stageTick(clip, { stage: 'hit', age: 0, duration: 7 }), 42);
  assert.equal(stageTick(clip, { stage: 'recover', age: 0, duration: 26 }), 51);
  assert.ok(stageTick(clip, { stage: 'recover', age: 25, duration: 26 }) < 84);
});

test('two-phase struggle advances into recovery instead of repeating its first pose', () => {
  const clip = { timeline: [[0, 4], [1, 20], [2, 24]], phases: [[0, '挣扎'], [24, '恢复']] };
  assert.equal(stageTick(clip, { stage: 'warn', age: 0, duration: 24 }), 0);
  assert.equal(stageTick(clip, { stage: 'recover', age: 0, duration: 24 }), 24);
  assert.equal(stageTick(clip, { stage: 'recover', age: 23, duration: 24 }), 47);
});

test('all playable boss variants and pose files are included in the browser manifest', () => {
  const context = {};
  runInNewContext(readFileSync(new URL('../assets/runtime/garden/manifest.js', import.meta.url), 'utf8'), context);
  const media = context.AWMedia;
  const combinations = [
    [60, 60, ['idle', 'sweep', 'slam', 'gust', 'struggle']],
    [0, 60, ['idle', 'slam', 'gust', 'struggle']],
    [60, 0, ['idle', 'sweep', 'gust', 'struggle']],
    [0, 0, ['idle', 'gust', 'struggle']],
  ];
  for (const [left, right, actions] of combinations) {
    for (const action of actions) assert.ok(media[bossClip({ left, right, action })]);
  }
  assert.ok(media['mingfan.release']);
  for (const clip of Object.values(media)) {
    for (const frame of clip.frames.filter(Boolean)) {
      assert.ok(existsSync(new URL('../src/' + frame.url, import.meta.url)), frame.url);
    }
  }
});
