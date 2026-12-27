import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('../.tools/browser/node_modules/playwright-core');
const browser = await chromium.launch({
  channel: 'chrome', headless: true, args: ['--allow-file-access-from-files'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => errors.push(request.url()));
  await page.goto(pathToFileURL(resolve(root, 'experiments/motion/index.html')).href);
  await page.waitForFunction(() => document.querySelector('#readout').textContent.includes('关键帧'));
  await page.click('#play');
  let checked = 0;
  for (const [actor, part, count] of [
    ['cen', null, 6], ['mingfan', 'intact', 6],
    ['mingfan', 'left', 5], ['mingfan', 'right', 5],
  ]) {
    await page.selectOption('#actor', actor);
    if (part) await page.selectOption('#part-state', part);
    assert.equal(await page.locator('#part-select').isVisible(), actor === 'mingfan');
    const actions = await page.locator('#action option').evaluateAll(options => options.map(o => o.value));
    assert.equal(actions.length, count);
    if (part === 'left') assert.ok(actions.includes('slam') && !actions.includes('sweep') && actions.includes('break'));
    if (part === 'right') assert.ok(actions.includes('sweep') && !actions.includes('slam') && actions.includes('break'));
    for (const action of actions) {
      await page.selectOption('#action', action);
      await page.waitForFunction(() => document.querySelector('#stage').dataset.ready === 'true');
      await page.click('#next');
      assert.match(await page.locator('#readout').textContent(), /关键帧/);
      await page.click('#previous');
      checked++;
    }
  }
  await page.selectOption('#speed', '0.5');
  await page.check('#loop');
  await page.click('#play');
  await page.waitForTimeout(200);
  await page.click('#play');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ status: 'pass', browser: browser.version(), actions: checked, errors }, null, 2));
} finally {
  await browser.close();
}
