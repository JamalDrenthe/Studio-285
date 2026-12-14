import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Low Light loads as the factory starter, plays after a seek, and exports without private audio access', {timeout: 60000}, async () => {
  const app = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await app.listen();
    const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const privateAudio = [];
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/studio/samples' || url.pathname === '/api/studio/audio') {
        privateAudio.push(url.pathname);
        return route.abort();
      }
      return url.origin === origin ? route.continue() : route.abort();
    });
    await page.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start;
      window.liveOffsets = [];
      AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
        if (this.context instanceof AudioContext && this.buffer?.duration > 40)
          window.liveOffsets.push(offset);
        return Reflect.apply(start, this, arguments);
      };
    });
    await page.goto(origin + '/?production');
    await page.getByText('Low Light 92', {exact:true}).first().waitFor();
    assert.ok(await page.evaluate(async () => {
      const { useDawStore } = await import('/src/store/useDawStore.ts');
      const s = useDawStore.getState();
      if (s.bpm !== 92 || s.currentBar !== 1 || s.loopEndBar !== 17 || s.legacyRackInSong
        || s.playlistClips.length !== 1 || s.pianoRollNotes.length) return false;
      s.setCurrentBar(5);
      return true;
    }));
    await page.getByRole('button',{name:'Play arrangement',exact:true}).click();
    await page.waitForFunction(() => window.liveOffsets.length > 0);
    const offset = await page.evaluate(() => window.liveOffsets[0]);
    assert.ok(Math.abs(offset - 4 * 240/92) < .02, 'bar 5 starts inside the beat');
    await page.getByRole('button',{name:'Stop playback',exact:true}).click();
    const rendered = await page.evaluate(async () => {
      const { dawAudioEngine } = await import('/src/audio/DawAudioEngine.ts');
      const wav = new Uint8Array(await (await dawAudioEngine.exportArrangementWav()).arrayBuffer());
      const pcm = new Int16Array(wav.buffer, 44);
      let peak = 0, energy = 0;
      for (let i=0;i<pcm.length;i++) {
        const sample = pcm[i]/32768;
        peak = Math.max(peak,Math.abs(sample));
        energy += sample*sample;
      }
      return { header: String.fromCharCode(...wav.slice(0,4)), peak, rms: Math.sqrt(energy/pcm.length), seconds:pcm.length/88200 };
    });
    assert.equal(rendered.header,'RIFF');
    assert.ok(rendered.seconds >= 41.7 && rendered.seconds < 49);
    assert.ok(rendered.peak > .1 && rendered.peak < .98 && rendered.rms > .015, JSON.stringify(rendered));
    assert.deepEqual(privateAudio, []);
  } finally {
    await browser?.close();
    await app.close();
  }
});
