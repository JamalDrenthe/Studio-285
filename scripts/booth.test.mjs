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
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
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
      const live = new OfflineAudioContext(2, 48000, 48000);
      const tone = live.createOscillator(),
        pair = live.createChannelMerger(2),
        left = live.createGain(),
        right = live.createGain();
      tone.frequency.value = 440;
      left.gain.value = 0.5;
      right.gain.value = -0.5;
      tone.connect(left).connect(pair, 0, 0);
      tone.connect(right).connect(pair, 0, 1);
      const muted = live.createGain();
      muted.gain.value = 0;
      pair.connect(muted).connect(live.destination);
      const scope = tap(pair);
      tone.start();
      // Inspect fully rendered windows at exact audio times even on contended CI runners.
      right.gain.setValueAtTime(0.5, 0.25);
      tone.stop(0.5);
      const points = [0.2, 0.45, 0.7].map(at => live.suspend(at));
      const rendering = live.startRendering();
      const advance = async () => {
        await points.shift();
        const value = scope.sampleLive(0.03, 0);
        await live.resume();
        return value;
      };
      const inverse = await advance();
      if (
        inverse.stereoCoherence > -0.99 ||
        Math.abs(inverse.dbFS + 9.03) > 0.25 ||
        Math.abs(inverse.peaks[0].frequencyHz - 440) > 2 ||
        inverse.peaks[0].noteName !== 'A4'
      )
        errors.push('inverted stereo ' + JSON.stringify(inverse));
      if ((await advance()).stereoCoherence < 0.99) errors.push('in phase');
      if ((await advance()).dbFS !== -96) errors.push('silence');
      scope.close();
      await rendering;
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
