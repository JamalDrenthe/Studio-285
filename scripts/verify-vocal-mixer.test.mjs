import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test(
  'offline inserts, modulation, sidechain, automation, sends, buses and master affect rendered samples',
  { timeout: 60000 },
  async () => {
    const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
    let browser;
    try {
      await server.listen();
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
      const page = await browser.newPage();
      await page.route('**/*', (r) =>
        r.request().url().startsWith(origin) || r.request().url().startsWith('blob:')
          ? r.continue()
          : r.abort(),
      );
      await page.goto(origin);
      const measurements = await page.evaluate(async () => {
        const { VocalAudio, buffer } = await import('/src/vocal/audio.ts');
        const { session, preset } = await import('/src/vocal/model.ts');
        const p = session(),
          audio = new VocalAudio();
        p.master.level = 0;
        p.master.ratio = 1;
        const [lead, back] = p.tracks;
        function add(t, key, hz, amplitude) {
          t.mix = preset('Flat');
          t.volume = 0;
          const x = Float32Array.from(
            { length: 48000 },
            (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / 48000),
          );
          audio.assets.set(key, buffer([x], 48000));
          p.clips.push({
            id: key,
            asset: key,
            track: t.id,
            start: 0,
            offset: 0,
            length: 1,
            trim: 0,
            fadeIn: 0,
            fadeOut: 0,
            muted: false,
          });
        }
        add(lead, 'a', 200, 0.28);
        add(back, 'b', 8500, 0.18);
        lead.pan = -100;
        back.pan = 100;
        const render = async () => {
          const bytes = await (await audio.export(p)).arrayBuffer();
          const samples = new Int16Array(bytes, 44);
          const rms = (ch, from, to) => {
            let energy = 0;
            for (let i = from; i < to; i++) energy += samples[i * 2 + ch] ** 2;
            return Math.sqrt(energy / (to - from));
          };
          return {
            l: rms(0, 20000, 42000),
            r: rms(1, 20000, 42000),
            tail: rms(0, 51000, 70000),
            peak: samples.reduce((n, x) => Math.max(n, Math.abs(x)), 0),
          };
        };
        const normal = await render();
        back.mix.live.duck = 12;
        const duck = await render();
        back.mix.live.duck = 0;
        back.mix.live.deEss = 12;
        const ess = await render();
        back.mix.live.deEss = 0;
        back.mix.live.gate = -5;
        const gate = await render();
        back.mix.live.gate = 0;
        back.mix.live.depth = 100;
        back.mix.live.rate = 2;
        const lfo = await render();
        back.mix.live.depth = 0;
        back.mute = true;
        lead.mix.eq = true;
        lead.mix.live.hp = 300;
        const hp = await render();
        const { equalizer } = await import('/src/vocal/equalizer.ts');
        const curve = equalizer(new OfflineAudioContext(1, 128, 48000));
        curve.sync(lead.mix);
        const hpDb = curve.response(new Float32Array([200]))[0];
        lead.mix.live.hp = 60;
        lead.mix.live.mid = 4;
        lead.mix.live.freq = 200;
        lead.mix.live.low = -2;
        lead.mix.live.high = 3;
        const bell = await render();
        curve.sync(lead.mix);
        const bellDb = curve.response(new Float32Array([200]))[0];
        lead.mix.eq = false;
        lead.mix.live.threshold = -30;
        lead.mix.live.ratio = 6;
        const comp = await render();
        lead.mix.comp = false;
        lead.automation = [{ time: 0, db: -12 }];
        const automation = await render();
        lead.automation = [];
        p.master.vocals = -12;
        const bus = await render();
        lead.bus = 'Master';
        const direct = await render();
        p.master.ceiling = -20;
        const limit = await render();
        p.master.ceiling = -1;
        lead.volume = -45;
        lead.mix.live.echo = 55;
        const post = await render();
        lead.mix.pre = true;
        const pre = await render();
        p.master.echo = -60;
        const returned = await render();
        return {
          normal,
          duck,
          ess,
          gate,
          lfo,
          hp,
          hpDb,
          bell,
          bellDb,
          comp,
          automation,
          bus,
          direct,
          limit,
          post,
          pre,
          returned,
        };
      });
      const { normal, duck, ess, gate, lfo, hp, comp, automation, bus, direct, limit, post, pre, returned } =
        measurements;
      console.log(measurements);
      const { hpDb, bell, bellDb } = measurements;
      assert.ok(Math.abs(20 * Math.log10(hp.l / normal.l) - hpDb) < 0.1);
      assert.ok(Math.abs(20 * Math.log10(bell.l / normal.l) - bellDb) < 0.1);
      assert.ok(normal.r > 1000 && normal.l > 1000);
      assert.ok(duck.r < normal.r * 0.45 && Math.abs(duck.l - normal.l) < 1);
      assert.ok(ess.r < normal.r * 0.94 && gate.r < normal.r * 0.5);
      assert.ok(lfo.l > normal.l && lfo.r < normal.r);
      assert.ok(hp.l < normal.l * 0.65 && comp.l < normal.l * 0.65);
      assert.ok(automation.l < normal.l * 0.3 && bus.l < normal.l * 0.3 && Math.abs(direct.l - normal.l) < 1);
      assert.ok(limit.peak >= 3275 && limit.peak <= 3278);
      assert.ok(pre.tail > post.tail * 20 && returned.tail < pre.tail * 0.01);
    } finally {
      await browser?.close();
      await server.close();
    }
  },
);
