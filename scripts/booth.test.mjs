import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
import { build } from 'esbuild';
test('63 visual designs draw at all three dimensions and a stereo tap leaves output unchanged', async () => {
  const code = (
    await build({
      stdin: {
        resolveDir: process.cwd(),
        contents: `
 import {catalog} from './src/booth/catalog.js';
 import {frame,build4DSlices} from './src/booth/scenes.js';
 import {createRenderer} from './src/booth/render.js';
 import {tap} from './src/booth/cymatics.js';
 Object.assign(window,{catalog,frame,build4DSlices,createRenderer,tap});`,
      },
      write: false,
      bundle: true,
    })
  ).outputFiles[0].text;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    await page.setContent('<canvas width="600" height="400"></canvas>');
    await page.addScriptTag({ content: code });
    const errors = await page.evaluate(async () => {
      const canvas = document.querySelector('canvas'),
        r = createRenderer(canvas),
        errors = [];
      r.resize();
      for (const s of catalog)
        for (const mode of ['2d', '3d', '4d']) {
          const values = s.controls.map((c) => c.value);
          try {
            const state = {
              values,
              mode,
              time: 0.25,
              yaw: 0.31,
              pitch: 0.375,
              zoom: 1,
              wAngle: 0.42,
              probe: null,
              hoverX: null,
              impulse: 0,
              impulseOrigin: { x: 0, z: 0 },
              wPlane: 'dual',
              wSlice: -1,
              focusIdx: -1,
              profile: 'Vocal',
            };
            delete canvas.dataset.drawn;
            r.draw(
              s,
              frame(s, values, 0.25, 'Vocal', false),
              state,
              mode === '4d' ? build4DSlices(s, values, 0.25, 'Vocal', false) : null,
            );
            if (!canvas.dataset.drawn?.startsWith(s.model + ':' + mode)) throw Error('Missing draw');
          } catch (e) {
            errors.push(s.model + ' ' + mode + ' ' + e.message);
          }
        }
      if (catalog.length !== 63) errors.push('catalog size');
      async function render(tapped) {
        const ctx = new OfflineAudioContext(2, 8192, 48000);
        const src = ctx.createOscillator();
        src.connect(ctx.destination);
        const meter = tapped ? tap(src) : null;
        src.start();
        const result = await ctx.startRendering();
        if (meter) {
          const m = meter.sampleLive(0.03, 0);
          if (!Number.isFinite(m.dbFS)) errors.push('invalid analyser');
          meter.close();
        }
        return result.getChannelData(0);
      }
      const a = await render(false),
        b = await render(true);
      if (!a.some((x) => x) || !a.every((v, i) => b[i] === v)) errors.push('signal changed');
      return errors;
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
