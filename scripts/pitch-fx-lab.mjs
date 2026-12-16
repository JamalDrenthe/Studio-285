import { createServer } from 'vite';
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { strict as assert } from 'node:assert';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const out = process.argv[2] || 'lab';
mkdirSync(out, { recursive: true });
const s = await createServer({
  cacheDir: 'node_modules/.lab',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
await s.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
const origin = 'http://127.0.0.1:' + s.httpServer.address().port;
await page.route('**/*', (r) =>
  r.request().url().startsWith(origin) || r.request().url().startsWith('blob:') ? r.continue() : r.abort(),
);
await page.goto(origin + '/favicon.svg');
await page.exposeFunction('save', (name, b64) =>
  writeFileSync(out + '/' + name + '.wav', Buffer.from(b64, 'base64')),
);
try {
  const results = await page.evaluate(async () => {
    const { renderFx, fxDefaults } = await import('/src/vocal/pitch/fx.ts');
    const { encodeStereoWav } = await import('/src/audio/wavExport.ts');
    const result = [];
    for (const rate of [44100, 48000])
      for (const channels of [1, 2])
        for (const engine of ['Signalsmith', 'SoundTouch', 'Tape'])
          for (const kind of ['octave', 'tempo', 'drums', 'low', 'high', 'beat']) {
            if (
              (engine === 'Tape' && kind !== 'tempo') ||
              ((kind === 'beat' || kind === 'drums') && channels === 1)
            )
              continue;
            const hz = kind === 'low' ? 110 : kind === 'high' ? 440 : 220;
            const tempo = kind === 'tempo' || kind === 'beat' || kind === 'drums' ? 1.2 : 1,
              semi = kind === 'octave' ? 12 : kind === 'low' ? 3 : kind === 'high' ? -3 : 0;
            const b = new AudioBuffer({
              sampleRate: rate,
              length: Math.round(rate * (kind === 'tempo' ? 9.6 : 2)),
              numberOfChannels: channels,
            });
            for (let c = 0; c < channels; c++) {
              const x = b.getChannelData(c);
              for (let i = 0; i < x.length; i++) {
                const t = i / rate,
                  phase = 2 * Math.PI * hz * t,
                  k = t % 0.5;
                const drum = 0.25 * Math.sin(2 * Math.PI * 64 * k) * Math.exp(-k * 24);
                x[i] =
                  kind === 'drums'
                    ? drum
                    : kind === 'beat'
                      ? drum + 0.13 * Math.cos(phase * (c ? 1.5 : 1))
                      : 0.22 * Math.sin(phase) +
                        (kind === 'low' || kind === 'high'
                          ? 0.1 * Math.cos(2 * phase) + 0.05 * Math.cos(3 * phase)
                          : 0);
              }
            }
            for (const formant of engine === 'Signalsmith' && ['low', 'high'].includes(kind) ? [0, 4] : [0]) {
              const t = performance.now(),
                { audio, peak, delay } = await renderFx(b, { ...fxDefaults, engine, tempo, semi, formant });
              const x = audio.getChannelData(0),
                ms = performance.now() - t;
              let cross = 0;
              for (let i = rate / 2; i < 1.5 * rate; i++) if (x[i] < 0 && x[i + 1] >= 0) cross++;
              const row = {
                rate,
                channels,
                engine,
                kind,
                formant,
                ms: Math.round(ms),
                delayMs: delay * 1000,
                frames: x.length,
                cross,
                peak,
                first: x.findIndex((v) => Math.abs(v) > 0.02),
                last: x.findLastIndex((v) => Math.abs(v) > 0.02),
              };
              result.push(row);
              if (rate === 48000 && channels === 2) {
                const bytes = new Uint8Array(await encodeStereoWav(audio).arrayBuffer());
                let str = '';
                for (let i = 0; i < bytes.length; i += 8192)
                  str += String.fromCharCode(...bytes.slice(i, i + 8192));
                await window.save(engine + '_' + kind + '_' + formant, btoa(str));
              }
            }
          }
    return result;
  });
  writeFileSync(out + '/FX.json', JSON.stringify({ browser: browser.version(), results }, null, 2));
  for (const row of results) {
    if (row.kind === 'tempo') {
      assert.equal(row.frames, row.rate * 8);
      assert.ok(Math.abs(row.cross - (row.engine === 'Tape' ? 264 : 220)) <= 2);
    }
    if (row.kind === 'octave') {
      assert.equal(row.frames, row.rate * 2);
      assert.ok(Math.abs(row.cross - 440) <= 2);
    }
    assert.ok(row.peak > 0 && row.peak < 1);
  }
  console.log(results.length, 'FX renders OK');
} finally {
  await browser.close();
  await s.close();
}
