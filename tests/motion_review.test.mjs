import test from 'node:test';
import assert from 'node:assert/strict';
import playback from '../experiments/motion/playback.js';
import { exactMovieSamples, moviePlan, movieSamples, reviewData } from '../scripts/build_motion_review.mjs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { frameAt, clampFrame, phaseAt, fitView, actorKey, segmentAtTick } = playback;

const frames = [
  { durationMs: 100, phase: '预备' },
  { durationMs: 200, phase: '动作' },
  { durationMs: 100, phase: '恢复' },
];

test('frame selection respects durations and exact boundaries', () => {
  assert.equal(frameAt(frames, 0), 0);
  assert.equal(frameAt(frames, 99), 0);
  assert.equal(frameAt(frames, 100), 1);
  assert.equal(frameAt(frames, 299), 1);
  assert.equal(frameAt(frames, 300), 2);
  assert.equal(frameAt(frames, 400), 2);
});

test('simulation tick boundaries select the next pose exactly', () => {
  const timeline = [[0, 4], [1, 5], [2, 6], [3, 12]];
  assert.equal(segmentAtTick(timeline, 3), 0);
  assert.equal(segmentAtTick(timeline, 4), 1);
  assert.equal(segmentAtTick(timeline, 9), 2);
  assert.equal(segmentAtTick(timeline, 15), 3);
  assert.equal(segmentAtTick(timeline, 26), 3);
});

test('manual stepping clamps to valid frames', () => {
  assert.equal(clampFrame(-1, 3), 0);
  assert.equal(clampFrame(3, 3), 2);
  assert.equal(clampFrame(1, 3), 1);
});

test('Boss part selection resolves distinct action sets', () => {
  assert.equal(actorKey('cen', 'left'), 'cen');
  assert.equal(actorKey('mingfan', 'intact'), 'mingfan');
  assert.equal(actorKey('mingfan', 'left'), 'mingfan-left-broken');
  assert.equal(actorKey('mingfan', 'right'), 'mingfan-right-broken');
});

test('phase changes occur at exact simulation ticks', () => {
  const phases = [[0, '前摇'], [9, '命中'], [15, '恢复']];
  assert.equal(phaseAt(phases, 0), '前摇');
  assert.equal(phaseAt(phases, 149), '前摇');
  assert.equal(phaseAt(phases, 150), '命中');
  assert.equal(phaseAt(phases, 250), '恢复');
});

test('one camera keeps every visible pose clear of the review banners', () => {
  const frames = [
    { width: 1100, height: 820, anchorX: 250, anchorY: 800,
      bounds: { x: 10, y: 15, width: 1070, height: 790 } },
    { width: 1500, height: 920, anchorX: 320, anchorY: 870,
      bounds: { x: 20, y: 2, width: 1450, height: 890 } },
  ];
  const view = fitView(frames, 'mingfan', true);
  for (const f of frames) {
    const b = f.bounds;
    const left = (view.x + b.x - f.anchorX - view.cameraX) * view.zoom;
    const right = left + b.width * view.zoom;
    const top = (view.y + b.y - f.anchorY - view.cameraY) * view.zoom;
    const bottom = top + b.height * view.zoom;
    assert.ok(left >= 48 - 1e-6 && right <= 1872 + 1e-6);
    assert.ok(top >= 112 - 1e-6 && bottom <= 1000 + 1e-6);
  }
});

test('movie passes show every pose at both playback speeds', () => {
  const timeline = [[0, 2], [1, 5], [2, 3]];
  assert.deepEqual(movieSamples(timeline, 1), [0, 2, 2 + 5 / 3, 2 + 10 / 3, 7]);
  assert.deepEqual(movieSamples(timeline, .5), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('v2 movie preserves every 60 Hz tick and doubles its duration at half speed', () => {
  const timeline = [[0, 1], [1, 5], [2, 3]];
  assert.deepEqual(exactMovieSamples(timeline, 1), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(exactMovieSamples(timeline, .5),
    [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8]);
  assert.equal(exactMovieSamples(timeline, 1).length / 60, 9 / 60);
  assert.equal(exactMovieSamples(timeline, .5).length / 60, 9 / 30);
});

test('second movie compares running speeds and covers each broken side', () => {
  const plan = moviePlan(2);
  assert.deepEqual(plan[0], { actor: 'cen', action: 'run', passes: [[1, 4], [.5, 2]] });
  assert.deepEqual(plan.slice(1, 3).map(p => p.action), ['attack', 'dodge']);
  assert.deepEqual(plan.filter(p => p.actor === 'mingfan-left-broken').map(p => p.action),
    ['break', 'idle', 'slam', 'gust', 'struggle']);
  assert.deepEqual(plan.filter(p => p.actor === 'mingfan-right-broken').map(p => p.action),
    ['break', 'idle', 'sweep', 'gust', 'struggle']);
  assert.ok(moviePlan(1).every(p => ['cen', 'mingfan'].includes(p.actor)));
});

test('review data uses relative frame paths and rejects missing frames', async () => {
  const root = await mkdtemp(join(tmpdir(), 'motion-review-'));
  try {
    const actions = {
      cen: ['idle', 'run', 'attack', 'dodge', 'hurt', 'defeat'],
      mingfan: ['idle', 'sweep', 'slam', 'gust', 'struggle', 'release'],
      'mingfan-left-broken': ['idle', 'slam', 'gust', 'struggle', 'break'],
      'mingfan-right-broken': ['idle', 'sweep', 'gust', 'struggle', 'break'],
    };
    for (const [actor, names] of Object.entries(actions)) {
      for (const name of names) {
        const folder = join(root, 'assets/runtime/motion', actor, name);
        await mkdir(folder, { recursive: true });
        await writeFile(join(folder, 'clip.json'), JSON.stringify({
          frames: [{ file: '0.webp', width: 10, height: 20, anchorX: 5, anchorY: 20 }],
          timeline: [[0, 6]], phases: [[0, '待机']], loop: true,
        }));
      }
    }
    const data = await reviewData(root);
    assert.equal(data.actors.cen.actions.idle.frames[0].path,
      '../../assets/runtime/motion/cen/idle/0.webp');
    assert.deepEqual(Object.keys(data.actors['mingfan-left-broken'].actions),
      ['idle', 'slam', 'gust', 'struggle', 'break']);
    assert.deepEqual(Object.keys(data.actors['mingfan-right-broken'].actions),
      ['idle', 'sweep', 'gust', 'struggle', 'break']);
    await writeFile(join(root, 'assets/runtime/motion/cen/idle/clip.json'), JSON.stringify({
      frames: [], timeline: [[1, 6]], phases: [[0, '待机']], loop: true,
    }));
    await assert.rejects(reviewData(root), /missing frame 1/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
