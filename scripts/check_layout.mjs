import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('../.tools/browser/node_modules/playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:4173/src/';
const sizes = [[1280, 720], [1440, 900], [1024, 768], [960, 540], [1920, 1080]];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const failures = [];

// Use a controlled animation clock while retaining the real keyboard handlers.
async function openPage(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.addInitScript(() => {
    let callbacks = [];
    let timestamp = 0;
    window.requestAnimationFrame = callback => { callbacks.push(callback); return callbacks.length; };
    window.__advanceLayout = (count = 1, ticks = 4) => {
      for (let i = 0; i < count; i++) {
        timestamp += ticks * 1000 / 60;
        const frame = callbacks;
        callbacks = [];
        for (const callback of frame) callback(timestamp);
      }
      return window.AWGame.snapshot();
    };
  });
  await page.goto(url);
  await page.waitForFunction(() => window.AWGame?.snapshot().ready, null,
    { polling: 100, timeout: 30000 });
  await page.evaluate(() => window.__advanceLayout(1));
  return page;
}

async function layout(page, mode) {
  return page.evaluate(mode => {
    const rect = element => {
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const visible = element => {
      const r = rect(element);
      const style = getComputedStyle(element);
      return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' &&
        r.x >= -1 && r.y >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
    };
    const selectors = ['.game', '.topbar', '.stage', '#scene', '.bottombar', '#objective',
      '.keys', '#sound', '#pause', '#fullscreen', ...[...document.querySelectorAll('.keys span')]
        .map((_, i) => `.keys span:nth-child(${i + 1})`)];
    if (mode !== 'play') selectors.push('.dialog', '#dialog-title', '#dialog-text', '#primary');
    if (mode === 'pause') selectors.push('#secondary');
    const clipped = selectors.filter(selector => !visible(document.querySelector(selector)));
    const keys = document.querySelector('.keys').textContent;
    return {
      clipped,
      scroll: [document.documentElement.scrollWidth - innerWidth,
        document.documentElement.scrollHeight - innerHeight],
      missingKeys: ['W A S D', '↑ ← ↓ →', 'J', 'K', 'E', 'R', 'P'].filter(key => !keys.includes(key)),
      stage: rect(document.querySelector('.stage')),
      overlay: !document.querySelector('#overlay').hidden,
    };
  }, mode);
}

async function checkLayout(page, mode, size) {
  const result = await layout(page, mode);
  if (result.clipped.length || result.scroll.some(n => n > 1) || result.missingKeys.length ||
      result.overlay !== (mode !== 'play')) {
    failures.push(`${size} ${mode} ${JSON.stringify(result)}`);
  }
}

// Drive the encounter through the same keyboard events used by players.
async function terminal(page, win) {
  return page.evaluate(win => {
    const held = new Set();
    function keys(next) {
      for (const code of held) if (!next.includes(code)) {
        window.dispatchEvent(new KeyboardEvent('keyup', { code }));
        held.delete(code);
      }
      for (const code of next) if (!held.has(code)) {
        window.dispatchEvent(new KeyboardEvent('keydown', { code }));
        held.add(code);
      }
    }
    let s = window.AWGame.snapshot();
    for (let i = 0; i < 1200 && !['won', 'lost'].includes(s.status); i++) {
      if (!win) keys(s.player.x < 820 ? ['KeyD'] : []);
      else {
        const p = s.player, b = s.boss, z = b.zone;
        const target = (b.left ? s.targets.left.x : b.right ? s.targets.right.x : s.targets.weak.x) - 85;
        const x = Math.abs(target - p.x) > 25 ? Math.sign(target - p.x) : 1;
        const danger = z && p.x + 18 >= z.x && p.x - 18 <= z.x + z.w;
        let y = danger ? (z.y < 800 ? (p.y < 875 ? 1 : 0) : (p.y > 820 ? -1 : 0)) : 0;
        if (!danger && Math.abs(p.y - 850) > 35) y = Math.sign(850 - p.y);
        const attack = Math.abs(target - p.x) <= 25 && !y;
        keys([...(x > 0 ? ['KeyD'] : ['KeyA']), ...(y > 0 ? ['KeyS'] : y < 0 ? ['KeyW'] : []),
          ...(attack ? ['KeyJ'] : [])]);
      }
      s = window.__advanceLayout(1, 4);
    }
    keys([]);
    window.__advanceLayout(16, 15);
    return { status: s.status, player: s.player, paused: window.AWGame.snapshot().paused };
  }, win);
}

async function checkFocus(page) {
  return page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
    window.__advanceLayout(1);
    window.dispatchEvent(new Event('blur'));
    const x = window.AWGame.snapshot().player.x;
    window.__advanceLayout(2);
    const cleared = window.AWGame.snapshot().player.x === x;
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    const paused = window.AWGame.snapshot().paused;
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    return { cleared, paused, remainsPaused: window.AWGame.snapshot().paused };
  });
}

try {
  for (const [width, height] of sizes) {
    const size = `${width}×${height}`;
    const page = await openPage(width, height);
    try {
      await checkLayout(page, 'play', size);
      if (width === 1440) await page.screenshot({ path: resolve(root, 'evidence/g5-layout.png') });
      await page.locator('#pause').click();
      await checkLayout(page, 'pause', size);
      assert.equal(await page.evaluate(() => AWGame.snapshot().paused), true);
      await page.locator('#primary').click();
      const focus = await checkFocus(page);
      if (Object.values(focus).some(value => !value)) failures.push(`${size} focus ${JSON.stringify(focus)}`);
      await page.locator('#primary').click();
      await page.locator('#fullscreen').click();
      await page.waitForFunction(() => Boolean(document.fullscreenElement));
      await checkLayout(page, 'play', size + ' fullscreen');
      await page.locator('#fullscreen').click();
      await page.waitForFunction(() => !document.fullscreenElement);
      for (const win of [false, true]) {
        await page.evaluate(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
          window.__advanceLayout(3);
          window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR' }));
        });
        const result = await terminal(page, win);
        if (result.status !== (win ? 'won' : 'lost')) failures.push(`${size} terminal ${JSON.stringify(result)}`);
        await checkLayout(page, 'terminal', size);
      }
      console.log(`已检查 ${size}`);
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(failures, []);
  console.log('通过布局、暂停、胜负、失焦和全屏检查。');
} finally {
  await browser.close();
}
