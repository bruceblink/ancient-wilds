import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Bounds include pixels at or above the requested alpha threshold.
export function alphaBounds(rgba, width, height, minimumAlpha = 1) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < minimumAlpha) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

// Place the visible figure on the ground without stretching its source.
export function figurePlacement(bounds, height, centerX, groundY) {
  const scale = height / bounds.height;
  const width = bounds.width * scale;
  return {
    sx: bounds.x, sy: bounds.y, sw: bounds.width, sh: bounds.height,
    dx: centerX - width / 2, dy: groundY - height, dw: width, dh: height,
  };
}

export function coverPlacement(width, height, canvasWidth, canvasHeight) {
  const scale = Math.max(canvasWidth / width, canvasHeight / height);
  const scaledWidth = width * scale, scaledHeight = height * scale;
  return {
    x: (canvasWidth - scaledWidth) / 2, y: (canvasHeight - scaledHeight) / 2,
    width: scaledWidth, height: scaledHeight,
  };
}

async function render(output) {
  const require = createRequire(import.meta.url);
  const { chromium } = require('../.tools/browser/node_modules/playwright-core');
  const paths = ['garden', 'mingfan', 'cen'].map(name => resolve(root, 'assets/source/g3', name + '.png'));
  const images = await Promise.all(paths.map(async path => 'data:image/png;base64,' + (await readFile(path)).toString('base64')));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.addScriptTag({
      content: [alphaBounds, figurePlacement, coverPlacement]
        .map(fn => 'window.' + fn.name + ' = ' + fn.toString()).join(';\n'),
    });
    const result = await page.evaluate(async (urls) => {
      const images = await Promise.all(urls.map(async url => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image;
      }));
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      const background = coverPlacement(images[0].width, images[0].height, canvas.width, canvas.height);
      context.drawImage(images[0], background.x, background.y, background.width, background.height);
      const placements = [];
      for (const [index, height, centerX] of [[1, 720, 1380], [2, 144, 400]]) {
        const image = images[index];
        const measure = document.createElement('canvas');
        measure.width = image.width;
        measure.height = image.height;
        const measurement = measure.getContext('2d', { willReadFrequently: true });
        measurement.drawImage(image, 0, 0);
        const rgba = measurement.getImageData(0, 0, image.width, image.height).data;
        const bounds = alphaBounds(rgba, image.width, image.height, 32);
        if (!bounds) throw new Error('Figure has no visible pixels');
        const p = figurePlacement(bounds, height, centerX, 965);
        context.save();
        context.translate(centerX, 965);
        context.scale(Math.max(8, p.dw * 0.42), Math.max(3, height * 0.025));
        const shadow = context.createRadialGradient(0, 0, 0, 0, 0, 1);
        shadow.addColorStop(0, 'rgba(35, 22, 42, 0.38)');
        shadow.addColorStop(1, 'rgba(35, 22, 42, 0)');
        context.fillStyle = shadow;
        context.beginPath();
        context.arc(0, 0, 1, 0, Math.PI * 2);
        context.fill();
        context.restore();
        context.drawImage(image, p.sx, p.sy, p.sw, p.sh, p.dx, p.dy, p.dw, p.dh);
        placements.push({ bounds, ...p });
      }
      return { png: canvas.toDataURL('image/png').split(',')[1], placements };
    }, images);
    await writeFile(output, Buffer.from(result.png, 'base64'), { flag: 'wx' });
    return result.placements;
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = process.argv[2];
  if (!output || extname(output).toLowerCase() !== '.png' || process.argv.length !== 3) {
    console.error('Usage: node scripts/review_g3.mjs NEW_OUTPUT.png');
    process.exitCode = 1;
  } else {
    render(resolve(output)).then(placements => console.log(JSON.stringify({ output, placements }, null, 2)))
      .catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
