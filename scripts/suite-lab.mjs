import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'vite';
const dir = process.argv[2] || 'suite-review';
mkdirSync(dir + '/Pairs', { recursive: true });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const page = await browser.newPage();
const write = (name, bytes) => writeFileSync(dir + '/Pairs/' + name + '.wav', Buffer.from(bytes, 'base64'));
await page.exposeFunction('saveDemo', write);
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url === origin + '/lab') return r.fulfill({ contentType: 'text/html', body: 'JD Studio test suite' });
  if (url === origin + '/lead' || url === origin + '/beat')
    return r.fulfill({
      contentType: 'audio/wav',
      body: readFileSync(dir + (url.endsWith('lead') ? '/Lead.wav' : '/Beat.wav')),
    });
  return url.startsWith(origin) || url.startsWith('blob:') ? r.continue() : r.abort();
});
page.on('pageerror', (err) => console.log('Error', String(err)));
page.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(0, 200));
});
try {
  await page.goto(origin + '/lab');
  const report = await page.evaluate(async (long) => {
    const { prepareSuite, suiteGraph, plan, trimLatency } = await import('/src/suite/graph.ts');
    const { device, blank } = await import('/src/suite/spec.ts');
    const { learn } = await import('/src/suite/spectral.ts');
    const { encodeStereoWav } = await import('/src/audio/wavExport.ts');
    const metrics = [];
    async function save(n, b) {
      const array = new Uint8Array(await encodeStereoWav(b).arrayBuffer());
      let str = '';
      for (let i = 0; i < array.length; i += 8192) str += String.fromCharCode(...array.subarray(i, i + 8192));
      await window.saveDemo(n, btoa(str));
    }
    async function render(b, d, n, send) {
      const sr = b.sampleRate,
        rec = {
          tracks: send === undefined ? [Array.isArray(d) ? d : [d]] : [[], []],
          aux: send === undefined ? [{}] : [{ [d.uid]: send }, { [d.uid]: send }],
          suite: send === undefined ? undefined : { ...blank(), returns: [d] },
          tempo: { bpm: 120 },
        };
      const config = plan(rec, sr);
      const ctx = new OfflineAudioContext(2, b.length + config.total, sr);
      await prepareSuite(ctx, rec);
      const graph = suiteGraph(ctx, rec, 0, 0);
      const sum = ctx.createGain();
      sum.connect(ctx.destination);
      graph.returns(sum);
      for (let i = 0; i < rec.tracks.length; i++) {
        const node = ctx.createBufferSource();
        node.buffer = b;
        const edge = graph.insert(node, i);
        if (send === undefined) edge.connect(sum);
        else graph.send(edge, i);
        node.start();
      }
      const start = performance.now();
      const out = trimLatency(await ctx.startRendering(), config.total);
      const ms = performance.now() - start;
      const y = out.getChannelData(0);
      let peak = 0;
      for (const x of y) peak = Math.max(peak, Math.abs(x));
      metrics.push({
        n,
        sr,
        channels: b.numberOfChannels,
        delay: config.total,
        frames: out.length,
        ms,
        ms128: (ms * 128) / out.length,
        peak,
        first: y.findIndex((x) => Math.abs(x) > 0.0005),
      });
      graph.close();
      return out;
    }
    for (const rate of [44100, 48000]) {
      const decoder = new OfflineAudioContext(2, 1, rate);
      const read = async (n) => decoder.decodeAudioData(await (await fetch('/' + n)).arrayBuffer());
      const lead = await read('lead'),
        beat = await read('beat');
      const den = device('jd-clean');
      den.params.mode = 1;
      den.profile = learn(lead.getChannelData(0).slice(0, rate), rate, 'Lead').profile;
      const echo = device('jd-echo', 'Last Word');
      echo.range = [9600, 11000];
      const grid = device('jd-grid', 'Tape Stop');
      grid.range = [6720, 7680];
      const guard = device('jd-guard');
      guard.params.input = 16;
      const space = device('jd-space', 'R&B Plate');
      for (const [name, d, b] of [
        ['Denoise', den, lead],
        ['LiveClean', device('jd-clean'), lead],
        ['Space', space, lead],
        ['Echo', echo, lead],
        ['TimeGrid', grid, beat],
        ['PeakGuard', guard, beat],
        ['Stutter', device('jd-grid', 'Stutter 1/16'), beat],
      ]) {
        const out = await render(b, d, name);
        if (rate === 48000) {
          await save(name + 'Dry', b);
          await save(name + 'Wet', out);
          if (name === 'Denoise') {
            const y = out.getChannelData(0),
              x = b.getChannelData(0);
            let dry = 0,
              wet = 0;
            for (let i = rate * 0.25; i < rate * 0.9; i++) {
              dry += x[i] ** 2;
              wet += y[i] ** 2;
            }
            metrics.push({ n: 'reduction', db: 10 * Math.log10(dry / wet) });
          }
        }
      }
      const mono = new AudioBuffer({ numberOfChannels: 1, sampleRate: rate, length: rate * 2 });
      mono.getChannelData(0)[0] = 1;
      for (const name of ['Old School Slap', 'Vocal Bounce', 'Ping Pong Hook']) {
        const d = device('jd-echo', name);
        d.params.mix = 100;
        d.params.feedback = 0;
        await render(mono, d, name);
      }
      space.params.mix = 100;
      await render(mono, space, 'Room');
      await render(mono, space, 'Zero send', 0);
      await render(mono, space, 'Two returns', 100);
      const zero = device('jd-grid', 'Normal'),
        same = await render(beat, zero, 'normal');
      space.params.mix = 18;
      if (!same.getChannelData(0).every((x, i) => x === beat.getChannelData(0)[i]))
        throw Error('Normal changed audio');
      if (long && rate === 48000) {
        const session = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: rate * 180 });
        for (let ch = 0; ch < 2; ch++) {
          const samples = session.getChannelData(ch);
          const input = lead.getChannelData(ch % lead.numberOfChannels);
          for (let i = 0; i < samples.length; i++) samples[i] = input[i % input.length];
        }
        const out = await render(
          session,
          [den, space, echo, device('jd-echo', 'Old School Slap'), grid, guard],
          '180 s chain',
        );
        if (out.length !== session.length || out.numberOfChannels !== 2) throw Error('Long render length');
        for (let ch = 0; ch < 2; ch++) {
          const data = out.getChannelData(ch);
          if (!data.every(Number.isFinite) || !data.subarray(-rate).some((x) => Math.abs(x) > 0.0001))
            throw Error('Invalid long render');
        }
      }
    }
    return metrics;
  }, process.env.JD_LONG === '1');
  console.table(report);
  writeFileSync(dir + '/Metrics.json', JSON.stringify(report, null, 2));
  for (const m of report) {
    const want = {
      'Old School Slap': 95,
      'Vocal Bounce': 375,
      'Ping Pong Hook': 500,
      Room: 45,
      'Two returns': 45,
    }[m.n];
    if (want) assert.ok(Math.abs((m.first * 1000) / m.sr - want) < 1, m.n);
    if (m.n === 'reduction') assert.ok(m.db >= 6);
    else if (m.n === 'Zero send') assert.equal(m.peak, 0);
    else assert.ok(m.peak > 0);
  }
  console.log('PASS');
} finally {
  await browser.close();
  await server.close();
}
