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
        let graph;
        const tone = ctx.createOscillator(),
          level = ctx.createGain(),
          mute = ctx.createGain();
        level.gain.value = 0.5;
        mute.gain.value = 0;
        tone.frequency.value = 440;
        tone.connect(level);
        // Monitor the actual output, before the silent test sink. Do not infer
        // physical device underruns from callback timing or frame rate.
        const url = URL.createObjectURL(
          new Blob(
            [
              `
          registerProcessor('continuity',class extends AudioWorkletProcessor {
            constructor(){
              super();
              this.next=0; this.blocks=0; this.missing=0; this.invalid=0;
              this.port.onmessage=()=>{this.blocks=0;this.next=0;this.missing=0;this.invalid=0};
            }
            process(inputs,outputs){
              const data=inputs[0][0], n=outputs[0][0].length;
              if(this.next && currentFrame!==this.next)this.missing++;
              this.next=currentFrame+n;
              let peak=0;
              if(data)for(let i=0;i<data.length;i++) peak=Math.max(peak,Math.abs(data[i]));
              if(!(peak>.01 && peak<1))this.invalid++;
              if(++this.blocks%32===0)this.port.postMessage({blocks:this.blocks,missing:this.missing,invalid:this.invalid});
              return true;
            }
          })`,
            ],
            { type: 'text/javascript' },
          ),
        );
        await ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        const probe = new AudioWorkletNode(ctx, 'continuity');
        level.connect(probe).connect(mute).connect(ctx.destination);
        probe.port.onmessage = (e) => (window.stats = e.data);
        window.enableEffects = () => {
          level.disconnect(probe);
          graph = suiteGraph(ctx, routing, ctx.currentTime, 0);
          graph.insert(level, 0).connect(probe);
        };
        window.resetProbe = () => {
          window.stats = undefined;
          probe.port.postMessage('reset');
        };
        window.hideCount = 0;
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) window.hideCount++;
        });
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
          graph?.close();
          probe.port.close();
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
        if (!raw) await page.evaluate(() => window.enableEffects());
        for (const mode of ['2d', '3d', '4d']) {
          await page.evaluate(([mode, raw]) => window.show(mode, raw), [mode, raw]);
          await wait(raw ? -9.03 : -15.03);
          await page.waitForFunction(
            (mode) => document.querySelector('[data-drawn="output"]')?.dataset.dimension === mode,
            mode,
          );
          await page.evaluate(() => {
            window.framesDrawn = [];
            window.resetProbe();
          });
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
                // Count a visible cyan stroke, including antialiased edges. Exclude the grid and labels.
                let tracePixels = 0;
                for (let i = 0; i < pixels.length; i += 4) {
                  const green = pixels[i + 1];
                  if (green > 130 && green > pixels[i + 2] && green - pixels[i] > 55) tracePixels++;
                }
                if (tracePixels < 20) throw Error('Missing trace in ' + mode + ' at ' + tracePixels + ' pixels');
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
          if (mode === '3d') {
            const other = await browser.newPage();
            await other.bringToFront();
            await other.waitForTimeout(300);
            await page.bringToFront();
            await other.close();
          }
          const stats = await page.evaluate(() => window.stats);
          assert.ok(stats?.blocks > 64, 'Output worklet advanced through open and folded views');
          assert.equal(stats.invalid, 0, 'No silent or invalid blocks during the steady test tone');
          assert.equal(stats.missing, 0, 'Contiguous audio frame indices');
          Object.assign(samples.at(-1), stats);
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
      t.diagnostic(
        JSON.stringify({
          browser: browser.version(),
          sampleRate: 48000,
          hiddenEvents: await page.evaluate(() => window.hideCount),
          intervalMs: samples,
        }),
      );
    } finally {
      await browser?.close();
      await server.close();
    }
  },
);
