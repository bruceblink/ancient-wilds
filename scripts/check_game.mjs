import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('../.tools/browser/node_modules/playwright-core');
const url = process.argv[2] || pathToFileURL(resolve(root, 'src/index.html')).href;
const evidence = resolve(root, 'evidence');
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
});

// Advance the browser's animation callbacks with a deterministic clock.
async function openGame(broken = false) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => errors.push(request.url()));
  await page.addInitScript(({ broken }) => {
    let callbacks = [];
    let timestamp = 0;
    window.requestAnimationFrame = callback => {
      callbacks.push(callback);
      return callbacks.length;
    };
    window.__advanceFrames = (count, ticks = 4) => {
      for (let i = 0; i < count; i += 1) {
        timestamp += ticks * 1000 / 60;
        const frame = callbacks;
        callbacks = [];
        for (const callback of frame) callback(timestamp);
      }
    };
    if (broken) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        ...descriptor,
        set(value) {
          descriptor.set.call(this, value.includes('background.webp') ? '../assets/runtime/garden/missing.webp' : value);
        },
      });
    }
  }, { broken });
  await page.goto(url, { waitUntil: 'load' });
  if (broken) {
    await page.waitForFunction(() => document.querySelector('#dialog-title').textContent === '场景无法启动',
      null, { polling: 100, timeout: 120000 });
  } else {
    await page.waitForFunction(() => window.AWGame?.snapshot().ready, null,
      { polling: 100, timeout: 120000 });
    await page.evaluate(() => window.__advanceFrames(1, 1));
  }
  return { page, errors };
}

async function advance(page, frames = 1, ticks = 4) {
  return page.evaluate(({ frames, ticks }) => {
    window.__advanceFrames(frames, ticks);
    return window.AWGame.snapshot();
  }, { frames, ticks });
}

async function screenshot(page, name) {
  await page.screenshot({ path: resolve(evidence, 'g4-' + name + '.png') });
}

function keysFor(x, y, attack = false) {
  return [
    ...(x > 0 ? ['KeyD'] : x < 0 ? ['KeyA'] : []),
    ...(y > 0 ? ['KeyS'] : y < 0 ? ['KeyW'] : []),
    ...(attack ? ['KeyJ'] : []),
  ];
}

async function setKeys(page, held, next) {
  for (const key of held) if (!next.includes(key)) await page.keyboard.up(key);
  for (const key of next) if (!held.includes(key)) await page.keyboard.down(key);
  return next;
}

// Use keyboard input to break both cuffs and finish the encounter.
async function winFight(page) {
  let held = [];
  let state = await advance(page);
  let fightShot = false;
  let phaseShot = false;
  for (let i = 0; i < 1200 && state.status !== 'won' && state.status !== 'lost'; i += 1) {
    if (!fightShot && state.status === 'fight' && state.boss.stage === 'warn') {
      await screenshot(page, 'fight');
      fightShot = true;
    }
    if (!phaseShot && state.boss.phase === 2) {
      await screenshot(page, 'phase');
      phaseShot = true;
    }
    const p = state.player;
    const b = state.boss;
    const target = (b.left ? state.targets.left.x : b.right ? state.targets.right.x : state.targets.weak.x) - 85;
    const x = Math.abs(target - p.x) > 25 ? Math.sign(target - p.x) : 1;
    const z = b.zone;
    const danger = z && p.x + 18 >= z.x && p.x - 18 <= z.x + z.w;
    let y = danger ? (z.y < 800 ? (p.y < 875 ? 1 : 0) : (p.y > 820 ? -1 : 0)) : 0;
    if (!danger && Math.abs(p.y - 850) > 35) y = Math.sign(850 - p.y);
    const attack = Math.abs(target - p.x) <= 25 && !y;
    held = await setKeys(page, held, keysFor(x, y, attack));
    state = await advance(page);
  }
  await setKeys(page, held, []);
  assert.equal(state.status, 'won', JSON.stringify(state));
  assert.equal(state.boss.left, 0);
  assert.equal(state.boss.right, 0);
  assert.ok(fightShot && phaseShot);
  return state;
}

try {
  await mkdir(evidence, { recursive: true });
  const { page, errors } = await openGame();
  await screenshot(page, 'entry');
  await page.keyboard.down('KeyA');
  await page.keyboard.down('KeyK');
  let state = await advance(page);
  assert.equal(state.player.action, 'dodge');
  await page.keyboard.up('KeyK');
  await page.keyboard.up('KeyA');
  state = await advance(page, 7);
  await page.keyboard.down('KeyD');
  for (let i = 0; i < 100 && state.player.x < 650; i += 1) state = await advance(page);
  await page.keyboard.up('KeyD');
  assert.ok(state.gate.near);
  await page.keyboard.down('KeyE');
  state = await advance(page);
  await page.keyboard.up('KeyE');
  assert.ok(state.gate.open > 0);
  await winFight(page);
  await advance(page, 8, 15);
  await screenshot(page, 'flight');
  await advance(page, 5, 15);
  await screenshot(page, 'won');
  assert.equal(await page.locator('#dialog-title').textContent(), '鸣帆脱困');
  await page.keyboard.down('KeyR');
  state = await advance(page);
  await page.keyboard.up('KeyR');
  assert.equal(state.status, 'explore');
  assert.equal(state.player.hp, 100);

  await page.keyboard.down('KeyD');
  for (let i = 0; i < 30 && state.player.x < 820; i += 1) state = await advance(page);
  await page.keyboard.up('KeyD');
  for (let i = 0; i < 300 && state.status !== 'lost'; i += 1) state = await advance(page, 1, 15);
  assert.equal(state.status, 'lost');
  await advance(page, 8, 15);
  await screenshot(page, 'lost');
  assert.equal(await page.locator('#dialog-title').textContent(), '巡庭人倒下');
  await page.keyboard.down('KeyR');
  state = await advance(page);
  await page.keyboard.up('KeyR');
  assert.equal(state.status, 'explore');
  assert.deepEqual(errors, []);
  await page.close();

  const failure = await openGame(true);
  assert.equal(await failure.page.locator('#dialog-title').textContent(), '场景无法启动');
  assert.equal(await failure.page.evaluate(() => window.AWGame.snapshot().ready), false);
  await failure.page.close();
  console.log('通过：键盘移动、闪避、闸门、双破、阶段、胜负、重开、资源错误提示。');
  console.log('截图：evidence/g4-{entry,fight,phase,flight,won,lost}.png');
} finally {
  await browser.close();
}
