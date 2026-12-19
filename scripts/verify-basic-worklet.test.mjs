import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { preview } from 'vite';
import { device } from '../src/suite/spec.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('built shared worklet renders four stereo inserts in Chromium', { timeout: 45000 }, async () => {
  const assets = new URL('../dist/assets/', import.meta.url);
  let bundle;
  for (const file of await readdir(assets)) {
    if (!file.endsWith('.js') || !file.includes('suite')) continue;
    const source = await readFile(new URL(file, assets), 'utf8');
    if (source.includes('registerProcessor') && source.includes('jd-suite-v1')) {
      bundle = file;
      break;
    }
  }
  assert.ok(bundle, 'Build the suite worklet before testing');
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    await page.route(origin + '/audio-test', route => route.fulfill({ contentType: 'text/html', body: '<title>DSP</title>' }));
    await page.goto(origin + '/audio-test');
    const devices = [device('jd-clipper'), device('jd-stereo', 'Mono'), device('jd-tremolo'), device('jd-autopan', 'Full Sweep')];
    const samples = await page.evaluate(async ({ bundle, devices }) => {
      const result = [];
      for (const d of devices) {
        const ctx = new OfflineAudioContext(2, 16384, 48000);
        await ctx.audioWorklet.addModule('/assets/' + bundle);
        const fx = new AudioWorkletNode(ctx, 'jd-suite-v1', {
          outputChannelCount: [2],
          processorOptions: { d, bpm: 120, segments: [], origin: 0, beat: 960, beats: 4 },
        });
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(2, ctx.length, ctx.sampleRate);
        src.buffer.getChannelData(0).fill(1);
        src.buffer.getChannelData(1).fill(-0.5);
        src.connect(fx).connect(ctx.destination);
        src.start();
        const rendered = await ctx.startRendering();
        const left = rendered.getChannelData(0), right = rendered.getChannelData(1);
        if (!left.every(Number.isFinite) || !right.every(Number.isFinite)) throw Error(d.id);
        const i = d.id === 'jd-autopan' ? 12000 : 6000;
        result.push([left[i], right[i]]);
      }
      return result;
    }, { bundle, devices });
    const expected = [[10 ** (-1 / 20), -0.5], [0.25, 0.25], [0.5, -0.25], [0, -Math.SQRT1_2]];
    samples.forEach((pair, i) => pair.forEach((v, ch) =>
      assert.ok(Math.abs(v - expected[i][ch]) < 1e-5, devices[i].id + ' channel ' + ch + ': ' + v)));
  } finally {
    await browser?.close();
    await new Promise(resolve => server.httpServer.close(resolve));
  }
});
