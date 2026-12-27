import { access, readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const page = resolve(root, 'experiments/motion/index.html');
const labels = {
  cen: { name: '岑', actions: { idle: '待机', run: '奔跑', attack: '普通攻击', dodge: '闪避', hurt: '受击', defeat: '倒下' } },
  mingfan: { name: '鸣帆', stateLabel: '完整', actions: { idle: '待机', sweep: '左箍横扫', slam: '右箍冲击', gust: '翅风', struggle: '挣扎', release: '离开' } },
  'mingfan-left-broken': { name: '鸣帆', stateLabel: '画面左箍已破', actions: { idle: '待机', slam: '右箍冲击', gust: '翅风', struggle: '挣扎', break: '左箍破坏' } },
  'mingfan-right-broken': { name: '鸣帆', stateLabel: '画面右箍已破', actions: { idle: '待机', sweep: '左箍横扫', gust: '翅风', struggle: '挣扎', break: '右箍破坏' } },
};

// The browser reads runtime frames by relative URL, so the page works with file://.
export async function reviewData(directory = root) {
  const actors = {};
  for (const [actor, info] of Object.entries(labels)) {
    const actions = {};
    for (const [action, label] of Object.entries(info.actions)) {
      const folder = resolve(directory, 'assets/runtime/motion', actor, action);
      const clip = JSON.parse(await readFile(resolve(folder, 'clip.json'), 'utf8'));
      const frames = clip.frames.map(frame => frame ? {
        ...frame, path: relative(resolve(directory, 'experiments/motion'), resolve(folder, frame.file)).split(sep).join('/'),
      } : null);
      for (const [index] of clip.timeline) {
        if (!frames[index]) throw new Error(actor + '/' + action + ': missing frame ' + index);
      }
      actions[action] = { label, frames, timeline: clip.timeline, phases: clip.phases, loop: clip.loop };
    }
    actors[actor] = { label: info.name, stateLabel: info.stateLabel, actions };
  }
  return { background: '../../assets/source/g3/garden.png', actors };
}

// At 30 FPS a slow pass exposes every 60 Hz tick. Keep at least one output
// frame for each pose in the original-speed pass as well.
export function movieSamples(timeline, speed) {
  let start = 0;
  const samples = [];
  for (const [, duration] of timeline) {
    const interval = 2 * speed;
    const count = Math.max(1, Math.round((start + duration) / interval) - Math.round(start / interval));
    for (let i = 0; i < count; i++) samples.push(start + duration * i / count);
    start += duration;
  }
  return samples;
}

// One video frame per simulation tick at 60 FPS. Half speed repeats each tick.
export function exactMovieSamples(timeline, speed) {
  if (speed !== 1 && speed !== .5) throw new Error('Unsupported playback speed');
  const samples = [];
  let tick = 0;
  for (const [, duration] of timeline) {
    if (!Number.isInteger(duration) || duration < 1) throw new Error('Invalid tick duration');
    for (let i = 0; i < duration; i++, tick++) {
      for (let repeat = 0; repeat < 1 / speed; repeat++) samples.push(tick);
    }
  }
  return samples;
}

export function moviePlan(version = 1) {
  if (version === 2) {
    return [
      { actor: 'cen', action: 'run', passes: [[1, 4], [.5, 2]] },
      { actor: 'cen', action: 'attack', passes: [[1, 2], [.5, 1]] },
      { actor: 'cen', action: 'dodge', passes: [[1, 2], [.5, 1]] },
      ...['sweep', 'slam'].map(action => ({ actor: 'mingfan', action })),
      ...['break', 'idle', 'slam', 'gust', 'struggle'].map(action => ({ actor: 'mingfan-left-broken', action })),
      ...['break', 'idle', 'sweep', 'gust', 'struggle'].map(action => ({ actor: 'mingfan-right-broken', action })),
    ];
  }
  return Object.entries(labels).filter(([actor]) => actor === 'cen' || actor === 'mingfan')
    .flatMap(([actor, info]) => Object.keys(info.actions).map(action => ({ actor, action })));
}

async function buildPage() {
  const data = await reviewData();
  const html = await readFile(page, 'utf8');
  const marker = /(<script id="motion-data" type="application\/json">)[\s\S]*?(<\/script>)/;
  if (!marker.test(html)) throw new Error('Missing motion data marker');
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  await writeFile(page, html.replace(marker, (_, a, b) => a + json + b));
  return data;
}

async function exportMovie(data, output, version) {
  try {
    await access(output);
    throw new Error('Output already exists: ' + output);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const require = createRequire(import.meta.url);
  const { chromium } = require('../.tools/browser/node_modules/playwright-core');
  const browser = await chromium.launch({
    channel: 'chrome', headless: true, args: ['--allow-file-access-from-files'],
  });
  const ffmpeg = spawn(resolve(root, '.venv/bin/ffmpeg'), [
    '-v', 'error', '-n', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-r', version === 2 ? '60' : '30', '-i', 'pipe:0',
    '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', output,
  ], { stdio: ['pipe', 'ignore', 'inherit'] });
  const finished = once(ffmpeg, 'exit');
  try {
    const tab = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await tab.goto(pathToFileURL(page).href);
    await tab.waitForFunction(() => !!window.MotionReview);
    for (const item of moviePlan(version)) {
        const { actor, action } = item;
        const info = data.actors[actor];
        const clip = info.actions[action];
        const ticks = clip.timeline.reduce((sum, [, duration]) => sum + duration, 0);
        const defaults = ticks < 120 ? [[1, 1], [.5, 1]] : [[1, 1]];
        const passes = item.passes || defaults;
        let previousKey = '', previousFrame;
        async function writeSample(tick, label) {
          const key = tick + ':' + label;
          if (key !== previousKey) {
            const jpeg = await tab.evaluate(([a, b, c, s]) =>
              window.MotionReview.exportFrame(a, b, c, s), [actor, action, tick, label]);
            previousFrame = Buffer.from(jpeg, 'base64');
            previousKey = key;
          }
          if (!ffmpeg.stdin.write(previousFrame)) await once(ffmpeg.stdin, 'drain');
        }
        for (let i = 0; i < (version === 2 ? 20 : 10); i++) await writeSample(0, '准备');
        for (const [speed, repeats] of passes) {
          for (let repeat = 0; repeat < repeats; repeat++) {
            const label = speed === 1 ? '原速' : '半速';
            const samples = version === 2 ? exactMovieSamples : movieSamples;
            for (const tick of samples(clip.timeline, speed)) await writeSample(tick, label);
          }
        }
        console.log(info.label + (info.stateLabel ? ' · ' + info.stateLabel : '') + ' · ' + clip.label);
    }
    ffmpeg.stdin.end();
    const [code] = await finished;
    if (code !== 0) throw new Error('FFmpeg exited with ' + code);
  } finally {
    await browser.close();
    if (ffmpeg.exitCode === null) ffmpeg.kill();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || !['--video', '--video-v2'].includes(args[0]))) {
    console.error('Usage: node scripts/build_motion_review.mjs [--video|--video-v2 OUTPUT.mp4]');
    process.exitCode = 1;
  } else {
    const data = await buildPage();
    if (args.length) await exportMovie(data, resolve(args[1]), args[0] === '--video-v2' ? 2 : 1);
  }
}
