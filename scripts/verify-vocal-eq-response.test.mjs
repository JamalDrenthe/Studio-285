import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const target = process.env.BROWSER || 'chromium';

test('Vocal EQ curve agrees with rendered audio in ' + target, { timeout: 60000 }, async () => {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false },
    logLevel: 'error',
  });
  let browser;
  try {
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await pw[target].launch(target === 'chromium' ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const page = await browser.newPage();
    await page.route('**/*', (r) => {
      const url = r.request().url();
      if (url === origin + '/eq-probe') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>EQ probe</title>' });
      return url.startsWith(origin + '/') ? r.continue() : r.abort();
    });
    await page.goto(origin + '/eq-probe');
    const measurements = await page.evaluate(async () => {
      const { equalizer } = await import('/src/vocal/equalizer.ts');
      const rate = 48000;
      const frequencies = [60, 120, 180, 400, 1000, 3200, 6400, 8500, 12000, 16000];
      const preset = { eq: true, bypass: false, live: { hp: 100, low: -4, freq: 3200, q: 1.4, mid: 7, high: 5 } };
      const analyzer = equalizer(new OfflineAudioContext(1, 128, rate));
      analyzer.sync(preset);
      const curve = analyzer.response(Float32Array.from(frequencies));
      const rows = [];
      for (const [i, hz] of frequencies.entries()) {
        async function render(bypass) {
          const ctx = new OfflineAudioContext(1, rate, rate);
          const eq = equalizer(ctx);
          eq.sync({ ...preset, bypass });
          const source = ctx.createBufferSource();
          const signal = ctx.createBuffer(1, rate, rate);
          const waveform = signal.getChannelData(0);
          for (let n = 0; n < rate; n++) waveform[n] = 0.1 * Math.sin(2 * Math.PI * hz * n / rate);
          function rms(data) {
            let sum = 0;
            for (let n = 12000; n < 36000; n++) sum += data[n] ** 2;
            return Math.sqrt(sum / 24000);
          }
          const ref = rms(waveform);
          source.buffer = signal;
          source.connect(eq.input);
          eq.output.connect(ctx.destination);
          source.start();
          const rendered = await ctx.startRendering();
          return rms(rendered.getChannelData(0)) / ref;
        }
        const amplitude = await render(false);
        const bypassAmplitude = await render(true);
        rows.push({ hz, curveDb: curve[i], measuredDb: 20 * Math.log10(amplitude), bypassDb: 20 * Math.log10(bypassAmplitude) });
      }
      return rows;
    });
    assert.equal(measurements.length, 10);
    for (const { hz, curveDb, measuredDb, bypassDb } of measurements) {
      assert.ok(Math.abs(curveDb - measuredDb) < 0.05, `${hz} Hz: curve ${curveDb}, measured ${measuredDb}`);
      assert.ok(Math.abs(bypassDb) < 0.02, `${hz} Hz: bypass ${bypassDb} dB`);
    }
    assert.ok(measurements.find((x) => x.hz === 60).measuredDb < -8, 'high-pass must audibly attenuate 60 Hz');
    assert.ok(measurements.find((x) => x.hz === 3200).measuredDb > 6, 'presence boost must affect the audio');
    console.log(JSON.stringify({ maxCurveErrorDb: Math.max(...measurements.map((x) => Math.abs(x.curveDb - x.measuredDb))), maxBypassErrorDb: Math.max(...measurements.map((x) => Math.abs(x.bypassDb))) }));
  } finally {
    await browser?.close();
    await server.close();
  }
});
