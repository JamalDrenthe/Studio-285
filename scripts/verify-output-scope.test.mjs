import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test(
  'Selected output measures actual worklet audio, suspends drawing on fold and survives mode changes',
  { timeout: 60000 },
  async (t) => {
    const server = await createServer({
      configFile: false,
      server: { host: '127.0.0.1', port: 0, hmr: false },
      plugins: [
        {
          name: 'output-fixture',
          resolveId(id) {
            if (id === '/output-fixture.js') return id;
          },
          load(id) {
            if (id === '/output-fixture.js')
              return "export {createElement} from 'react';export {createRoot} from 'react-dom/client';";
          },
        },
      ],
      optimizeDeps: {
        include: ['react', 'react-dom/client', 'react/jsx-runtime'],
        entries: ['src/booth/Stage.tsx', 'src/suite/graph.ts'],
      },
    });
    let browser;
    try {
      await server.listen();
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH,
        args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--enable-precise-memory-info'],
      });
      const page = await browser.newPage({ reducedMotion: 'no-preference' });
      await page.route('**/*', (r) =>
        r.request().url() === origin + '/test'
          ? r.fulfill({
              contentType: 'text/html',
              body: '<style>.jb-stage{position:relative;width:640px;height:340px}.jb-stage canvas{position:absolute;width:100%;height:100%}</style><main></main>',
            })
          : r
                .request()
                .url()
                .startsWith(origin + '/')
            ? r.continue()
            : r.abort(),
      );
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(origin + '/test');
      await page.evaluate(async () => {
        const { createElement, createRoot } = await import('/output-fixture.js');
        const { Stage } = await import('/src/booth/Stage.tsx');
        const { suiteGraph, prepareSuite } = await import('/src/suite/graph.ts');
        const { device } = await import('/src/suite/spec.ts');
        const ctx = new AudioContext({ sampleRate: 48000 });
        await ctx.resume();
        const compressor = device('jd-compressor');
        Object.assign(compressor.params, { ratio: 1, out: -6, mix: 100 });
        const eq = device('jd-eq'),
          routing = { tracks: [[eq, compressor]], aux: [{}], tempo: { bpm: 120 } };
        await prepareSuite(ctx, routing);
        const graph = suiteGraph(ctx, routing, 0, 0),
          tone = ctx.createOscillator(),
          level = ctx.createGain(),
          mute = ctx.createGain();
        level.gain.value = 0.5;
        mute.gain.value = 0;
        tone.frequency.value = 440;
        tone.connect(level);
        graph.insert(level, 0).connect(mute).connect(ctx.destination);
        tone.start();
        const root = createRoot(document.querySelector('main'));
        window.show = (mode, raw = false) =>
          root.render(
            createElement(Stage, {
              index: 2,
              mode,
              values: [0, 0, 0, 0, 0, 0],
              output: true,
              preview: false,
              muted: false,
              source: () => (raw ? level : graph.controls.get(compressor.uid)),
            }),
          );
        window.cleanup = async () => {
          root.unmount();
          tone.stop();
          graph.close();
          await ctx.close();
        };
        window.stopTone = () => tone.stop();
        window.framesDrawn = [];
        new MutationObserver((records) => {
          if (records.some((r) => r.attributeName === 'data-drawn'))
            window.framesDrawn.push(performance.now());
        }).observe(document.querySelector('main'), {
          subtree: true,
          attributes: true,
          attributeFilter: ['data-drawn'],
        });
        window.show('2d', true);
      });
      const wait = async (db) =>
        page.waitForFunction(
          (db) => {
            const text = document.querySelector('output')?.textContent || '';
            const measured = Number(text.match(/(-?[0-9.]+) dBFS/)?.[1]);
            return text.includes('LIVE DSP') && Math.abs(db - measured) < 0.25;
          },
          db,
          { timeout: 10000 },
        );
      await wait(-9.03);
      const samples = [];
      for (const raw of [true, false]) {
        for (const mode of ['2d', '3d', '4d']) {
          await page.evaluate(([mode, raw]) => window.show(mode, raw), [mode, raw]);
          await wait(raw ? -9.03 : -15.03);
          await page.waitForFunction(
            (mode) => document.querySelector('[data-drawn="output"]')?.dataset.dimension === mode,
            mode,
          );
          await page.evaluate(() => (window.framesDrawn = []));
          await page.waitForFunction(() => window.framesDrawn.length >= 30, null, { timeout: 8000 });
          samples.push(
            await page.evaluate(
              ([mode, raw]) => {
                const times = window.framesDrawn
                  .slice(1)
                  .map((v, i) => v - window.framesDrawn[i])
                  .sort((a, b) => a - b);
                const canvas = document.querySelector('[data-drawn="output"]');
                const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
                if (!pixels.some((v, i) => i % 4 === 1 && v > 220)) throw Error('Missing trace');
                return {
                  mode,
                  source: raw ? 'input' : 'insert',
                  median: Math.round(times[Math.floor(times.length / 2)]),
                  p95: Math.round(times[Math.ceil(times.length * 0.95) - 1]),
                  heap: performance.memory?.usedJSHeapSize,
                };
              },
              [mode, raw],
            ),
          );
          await page.getByText('Fold scene', { exact: true }).click();
          await page.waitForTimeout(100);
          const count = await page.evaluate(() => window.framesDrawn.length);
          await page.waitForTimeout(200);
          assert.equal(await page.evaluate(() => window.framesDrawn.length), count);
          await page.getByText('Expand scene', { exact: true }).click();
        }
      }
      await page.evaluate(() => window.stopTone());
      await page.waitForFunction(
        () => document.querySelector('output')?.textContent.includes('No signal'),
        null,
        { timeout: 8000 },
      );
      await page.evaluate(() => window.cleanup());
      assert.deepEqual(errors, []);
      t.diagnostic(JSON.stringify({ browser: browser.version(), sampleRate: 48000, intervalMs: samples }));
    } finally {
      await browser?.close();
      await server.close();
    }
  },
);
