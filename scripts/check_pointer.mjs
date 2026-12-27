import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('../.tools/browser/node_modules/playwright-core');
const url = process.argv[2] || pathToFileURL(resolve(root, 'src/index.html')).href;
const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function openGame(viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => errors.push(request.url()));
  await page.goto(url);
  await page.waitForFunction(() => window.AWGame?.snapshot().ready, null, { timeout: 120000 });
  const box = await page.locator('#scene').boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0);
  const point = (x, y) => ({ x: box.x + x * box.width / 1920, y: box.y + y * box.height / 1080 });
  const move = async (x, y) => {
    const p = point(x, y);
    await page.mouse.move(p.x, p.y);
  };
  const click = async (x, y, button = 'left') => {
    const p = point(x, y);
    await page.mouse.click(p.x, p.y, { button });
  };
  return { page, errors, move, click, box };
}

const snapshot = page => page.evaluate(() => window.AWGame.snapshot());
const wait = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout });

async function reset(page) {
  await page.keyboard.press('r');
  await wait(page, () => {
    const s = window.AWGame.snapshot();
    return s.status === 'explore' && s.player.x === 300 && !s.pointer.command;
  });
}

async function checkMovement(game) {
  const { page, move, click } = game;
  await click(480, 910);
  await wait(page, () => window.AWGame.snapshot().player.x > 375);
  const before = (await snapshot(page)).player.x;
  await page.keyboard.down('a');
  await wait(page, x => window.AWGame.snapshot().player.x < x - 15, before);
  await page.keyboard.up('a');
  assert.equal((await snapshot(page)).pointer.command, null);

  await move(500, 910);
  await page.mouse.down();
  const start = (await snapshot(page)).player.x;
  await wait(page, x => window.AWGame.snapshot().player.x > x + 35, start);
  const turn = (await snapshot(page)).player.x;
  await move(230, 910);
  await wait(page, x => window.AWGame.snapshot().player.x < x - 20, turn);
  await page.mouse.up();
  await reset(page);
}

async function checkActions(game) {
  const { page, move, click } = game;
  await page.keyboard.down('Shift');
  await move(460, 880);
  await page.mouse.down();
  await wait(page, () => window.AWGame.snapshot().player.action === 'attack');
  const start = await snapshot(page);
  await wait(page, t => window.AWGame.snapshot().ticks >= t + 14, start.ticks);
  assert.equal((await snapshot(page)).player.x, start.player.x);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await reset(page);

  await click(460, 790, 'right');
  await wait(page, () => window.AWGame.snapshot().player.action === 'dodge');
  await wait(page, () => {
    const p = window.AWGame.snapshot().player;
    return p.x > 300 && p.y < 850;
  });
  await reset(page);

  await click(630, 700);
  await wait(page, () => window.AWGame.snapshot().gate.open > 0);
  assert.ok((await snapshot(page)).player.x >= 625);
  await reset(page);
}

async function checkCancelDuringHit(game) {
  const { page, move, click } = game;
  await move(953, 650);
  await page.mouse.down();
  await wait(page, () => window.AWGame.snapshot().boss.left < 60);
  const hit = await snapshot(page);
  await page.mouse.up();
  await click(400, 910);
  await wait(page, x => window.AWGame.snapshot().player.x < x - 3, hit.player.x);
  const leaving = await snapshot(page);
  await wait(page, t => window.AWGame.snapshot().ticks >= t + 35, leaving.ticks);
  assert.equal((await snapshot(page)).boss.left, leaving.boss.left);
  await reset(page);
}

async function checkContinuousFight(game) {
  const { page, move } = game;
  await move(1400, 500);
  await page.mouse.down();
  await wait(page, () => {
    const s = window.AWGame.snapshot();
    return s.boss.left < 60 || s.boss.right < 60 || s.status === 'lost';
  }, null, 20000);
  await page.screenshot({ path: resolve(root, 'evidence/g5-pointer.png') });
  await wait(page, () => ['won', 'lost'].includes(window.AWGame.snapshot().status), null, 90000);
  const final = await snapshot(page);
  assert.equal(final.status, 'won');
  assert.equal(final.boss.left, 0);
  assert.equal(final.boss.right, 0);
  await page.mouse.up();
  await reset(page);
  return final;
}

try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
    const game = await openGame(viewport);
    await checkMovement(game);
    await checkActions(game);
    if (viewport.width === 1440) {
      await checkCancelDuringHit(game);
      const final = await checkContinuousFight(game);
      console.log('连续按住 Boss 通关', { ticks: final.ticks, hp: final.player.hp });
    }
    assert.deepEqual(game.errors, []);
    console.log('鼠标检查通过', viewport, '画布', game.box);
    await game.page.close();
  }
} finally {
  await browser.close();
}
