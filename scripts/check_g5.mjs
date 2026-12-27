import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('../.tools/browser/node_modules/playwright-core');
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seconds: { type: 'string', default: '90' },
    output: { type: 'string', default: 'evidence/g5-performance.json' },
    smoke: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
});
const url = new URL(positionals[0] || 'http://127.0.0.1:4173/src/');
const seconds = Number(values.seconds);
assert.ok(['http:', 'https:'].includes(url.protocol), '需要 HTTP 或 HTTPS 地址');
assert.ok(Number.isFinite(seconds) && seconds > 0, '测试时长必须大于零');

async function digestDirectory(directory) {
  const files = [];
  async function visit(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const child = resolve(path, entry.name);
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile()) files.push(child);
    }
  }
  await visit(directory);
  files.sort();
  const hash = createHash('sha256');
  for (const file of files) {
    const name = relative(root, file).split(sep).join('/');
    const digest = createHash('sha256').update(await readFile(file)).digest('hex');
    hash.update(name + '\0' + digest + '\n');
  }
  return { sha256: hash.digest('hex'), files: files.length };
}

function frameStats(frames) {
  const intervals = frames.map(frame => frame.dt).sort((a, b) => a - b);
  if (!intervals.length) return { frames: 0, fps: null, p95Ms: null, slowFrames: 0, maxMs: null };
  const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
  const round = value => Math.round(value * 100) / 100;
  return {
    frames: intervals.length,
    fps: round(1000 / mean),
    p95Ms: round(intervals[Math.ceil(intervals.length * .95) - 1]),
    slowFrames: intervals.filter(value => value > 1000 / 30).length,
    maxMs: round(intervals[intervals.length - 1]),
  };
}

// Observe the game's native animation callbacks without changing their timing.
function installFrameRecorder() {
  const nativeRequest = window.requestAnimationFrame.bind(window);
  let active = false;
  let previous = null;
  let frames = [];
  window.requestAnimationFrame = callback => nativeRequest(timestamp => {
    if (active) {
      if (previous !== null) frames.push({ at: timestamp, dt: timestamp - previous });
      previous = timestamp;
    }
    callback(timestamp);
  });
  window.__g5Recorder = {
    start() { frames = []; previous = null; active = true; },
    stop() { active = false; return frames; },
  };
}

function safeError(value) {
  return String(value).replace(/https?:\/\/[^\s)]+/g, match => {
    try { return new URL(match).pathname; } catch { return '[地址]'; }
  }).replace(/\/(?:Users|home|private|tmp)\/[^\s)]+/g, '[本地路径]').slice(0, 300);
}

function watchResources(page) {
  const errors = [];
  const resources = { responses: 0, failed: 0 };
  page.on('response', response => {
    resources.responses += 1;
    if (response.status() >= 400) {
      resources.failed += 1;
      errors.push('HTTP ' + response.status() + ' ' + safeError(response.url()));
    }
  });
  page.on('requestfailed', request => {
    resources.failed += 1;
    errors.push('请求失败 ' + safeError(request.url()));
  });
  page.on('pageerror', error => errors.push('脚本错误 ' + safeError(error.message)));
  page.on('console', message => {
    if (message.type() === 'error') errors.push('控制台错误 ' + safeError(message.text()));
  });
  page.on('crash', () => errors.push('浏览器页面崩溃'));
  return { errors, resources };
}

async function readState(page) {
  return page.evaluate(() => ({ state: window.AWGame.snapshot(), now: performance.now() }));
}

function controls(state, first) {
  const { player: p, boss: b, targets } = state;
  const other = first === 'left' ? 'right' : 'left';
  const side = b[first] ? first : b[other] ? other : 'weak';
  const target = targets[side].x - 85;
  const x = Math.abs(target - p.x) > 25 ? Math.sign(target - p.x) : 1;
  const z = b.zone;
  const danger = z && p.x + 18 >= z.x && p.x - 18 <= z.x + z.w;
  let y = danger ? (z.y < 800 ? (p.y < 875 ? 1 : 0) : (p.y > 820 ? -1 : 0)) : 0;
  if (!danger && Math.abs(p.y - 850) > 35) y = Math.sign(850 - p.y);
  const attack = Math.abs(target - p.x) <= 25 && !y;
  return [
    x > 0 ? 'KeyD' : 'KeyA',
    ...(y > 0 ? ['KeyS'] : y < 0 ? ['KeyW'] : []),
    ...(attack ? ['KeyJ'] : []),
  ];
}

async function setKeys(page, held, next) {
  for (const key of held) if (!next.includes(key)) await page.keyboard.up(key);
  for (const key of next) if (!held.includes(key)) await page.keyboard.down(key);
  return next;
}

// Drive only real keyboard events. Snapshots are read solely to select inputs.
async function play(page) {
  const rounds = [];
  let held = [];
  let current = await readState(page);
  const start = current.now;
  let roundStart = start;
  let first = 'left';
  let breaks = [];
  let restarted = 0;
  while (current.now - start < seconds * 1000) {
    const s = current.state;
    if (s.paused || !s.ready) throw new Error('游戏未运行或已暂停');
    if (s.boss.left === 0 && !breaks.includes('left')) breaks.push('left');
    if (s.boss.right === 0 && !breaks.includes('right')) breaks.push('right');
    if (s.status === 'won' || s.status === 'lost') {
      rounds.push({
        result: s.status, seconds: Math.round((current.now - roundStart) / 10) / 100,
        requestedFirst: first, breakOrder: breaks, playerHp: s.player.hp,
      });
      held = await setKeys(page, held, ['KeyR']);
      await page.waitForTimeout(120);
      held = await setKeys(page, held, []);
      current = await readState(page);
      assert.equal(current.state.status, 'explore', '重开未返回探索状态');
      assert.equal(current.state.player.hp, 100, '重开未恢复生命');
      restarted += 1;
      first = first === 'left' ? 'right' : 'left';
      breaks = [];
      roundStart = current.now;
      continue;
    }
    held = await setKeys(page, held, controls(s, first));
    await page.waitForTimeout(50);
    current = await readState(page);
  }
  await setKeys(page, held, []);
  return { rounds, restarted, unfinished: current.state.status, elapsedSeconds: (current.now - start) / 1000 };
}

async function main() {
  const source = await digestDirectory(resolve(root, 'src'));
  const assets = await digestDirectory(resolve(root, 'assets/runtime'));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const diagnostics = watchResources(page);
    await page.addInitScript(installFrameRecorder);
    await page.goto(url.href, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.AWGame?.snapshot().ready, null,
      { polling: 100, timeout: 120000 });
    await page.evaluate(() => window.__g5Recorder.start());
    const result = await play(page);
    const frames = await page.evaluate(() => window.__g5Recorder.stop());
    const report = {
      recordedAt: new Date().toISOString(),
      mode: 'headless Chrome, native requestAnimationFrame, keyboard input',
      browserVersion: browser.version(),
      viewport: { width: 1440, height: 900 },
      requestedSeconds: seconds,
      ...result,
      frameMetrics: frameStats(frames),
      slowFrameThresholdMs: 1000 / 30,
      resources: diagnostics.resources,
      errors: diagnostics.errors,
      content: { src: source, runtimeAssets: assets },
    };
    report.checks = {
      completedWin: result.rounds.some(round => round.result === 'won'),
      restarted: result.restarted > 0,
      noErrors: diagnostics.errors.length === 0,
      collectedFrames: frames.length > 0,
    };
    if (!values['dry-run']) {
      const output = resolve(root, values.output);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    }
    console.log(JSON.stringify(report, null, 2));
    assert.ok(report.checks.noErrors && report.checks.collectedFrames, '资源或帧采样检查失败');
    if (!values.smoke) {
      assert.ok(report.checks.completedWin && report.checks.restarted, '未完成通关及重开');
    }
  } finally {
    await browser.close();
  }
}

await main();
