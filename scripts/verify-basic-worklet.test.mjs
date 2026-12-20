import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { preview } from 'vite';
import { device } from '../src/suite/spec.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('built shared worklet renders sixteen stereo inserts in Chromium', { timeout: 45000 }, async () => {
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
    const eq = device('jd-eq'), comp = device('jd-compressor');
    eq.params.midGain = 6;
    Object.assign(comp.params, { attack: 1, threshold: -20, ratio: 4, knee: 0 });
    const gate = device('jd-gate'), sat = device('jd-saturator');
    Object.assign(gate.params, { threshold: -6, minimum: 20 });
    Object.assign(sat.params, { drive: 20 * Math.log10(3), out: 0, mix: 100 });
    const transient = device('jd-transient'), dynamic = device('jd-dynamic-eq');
    Object.assign(transient.params, { windowMs: 5, sustain: -6 });
    Object.assign(dynamic.params, { frequency: 1000, attack: 1, threshold: -40, rangeDb: -6 });
    const multi = device('jd-multiband'), strip = device('jd-channel-strip');
    Object.assign(multi.params, { lowThreshold: -20, lowRatio: 2, attack: 1 });
    Object.assign(strip.params, { ratio: 1, input: -3, out: -3 });
    const rider = device('jd-vocal-rider'), doubler = device('jd-doubler');
    Object.assign(rider.params, { attack: 5, maxCut: 6 });
    Object.assign(doubler.params, { delayMs: 10, spreadMs: 5, driftMs: 0, mix: 100 });
    const formant = device('jd-formant'), transformer = device('jd-vocal-transformer');
    Object.assign(transformer.params, { transpose: 12, strength: 0, mix: 100 });
    devices.push(eq, comp, gate, sat, transient, dynamic, multi, strip, rider, doubler, formant, transformer);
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
        if (d.id === 'jd-formant' || d.id === 'jd-vocal-transformer') {
          const left = src.buffer.getChannelData(0), right = src.buffer.getChannelData(1);
          for (let i = 0; i < left.length; i++) {
            left[i] = 0.25 * Math.cos(2 * Math.PI * 500 * i / 48000);
            right[i] = -left[i];
          }
        }
        if (d.id === 'jd-doubler') {
          src.buffer.getChannelData(0).fill(0)[5520] = 0.75;
          src.buffer.getChannelData(1).fill(0)[5280] = -0.25;
        }
        if (d.id === 'jd-gate') {
          src.buffer.getChannelData(0).fill(0.25);
          src.buffer.getChannelData(1).fill(-0.125);
        }
        if (d.id === 'jd-eq' || d.id === 'jd-dynamic-eq') {
          const left = src.buffer.getChannelData(0), right = src.buffer.getChannelData(1);
          for (let i = 0; i < left.length; i++) {
            left[i] = 0.25 * Math.cos(2 * Math.PI * i / 48);
            right[i] = -left[i];
          }
        }
        src.connect(fx).connect(ctx.destination);
        src.start();
        const rendered = await ctx.startRendering();
        const left = rendered.getChannelData(0), right = rendered.getChannelData(1);
        if (!left.every(Number.isFinite) || !right.every(Number.isFinite)) throw Error(d.id);
        const i = d.id === 'jd-autopan' ? 12000 : 6000;
        if (d.id === 'jd-formant' || d.id === 'jd-vocal-transformer') {
          const hz = d.id === 'jd-formant' ? 500 : 1000;
          let a = 0, b = 0;
          for (let j = 6000; j < 10800; j++) {
            a += left[j] * Math.cos(2 * Math.PI * hz * j / 48000);
            b += left[j] * Math.sin(2 * Math.PI * hz * j / 48000);
            if (Math.abs(left[j] + right[j]) > 1e-5) throw Error(d.id);
          }
          const level = Math.hypot(a, b) / 2400;
          if (d.id === 'jd-formant' ? !(level > 0.04 && level < 0.249) : Math.abs(level - 0.25) > 0.001)
            throw Error(d.id + ' tone amplitude ' + level);
        } else result.push([left[i], right[i]]);
      }
      return result;
    }, { bundle, devices });
    const expected = [[10 ** (-1 / 20), -0.5], [0.25, 0.25], [0.5, -0.25], [0, -Math.SQRT1_2]];
    const boost = 0.25 * 10 ** (6 / 20), compressed = 10 ** (-15 / 20);
    expected.push([boost, -boost], [compressed, -0.5 * compressed]);
    expected.push([0.025, -0.0125], [1, -Math.tanh(1) / Math.tanh(2)]);
    const cut = 10 ** (-6 / 20);
    expected.push([cut, -0.5 * cut], [0.25 * cut, -0.25 * cut]);
    const bass = 10 ** (-10 / 20);
    expected.push([bass, -0.5 * bass], [cut, -0.5 * cut]);
    expected.push([cut, -0.5 * cut], [0.75, -0.25]);
    samples.forEach((pair, i) => pair.forEach((v, ch) =>
      assert.ok(Math.abs(v - expected[i][ch]) < 1e-5, devices[i].id + ' channel ' + ch + ': ' + v)));
  } finally {
    await browser?.close();
    await new Promise(resolve => server.httpServer.close(resolve));
  }
});
