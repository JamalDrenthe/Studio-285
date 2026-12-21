import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
import { delayMs, probe } from '../src/vocal/loopback.ts';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Loopback rejects silence, excessive delay and unstable returns', () => {
  for (const rate of [44100, 48000]) {
    const pulse = probe(rate).map((x) => -0.15 * x);
    const input = new Float32Array(0.7 * rate);
    assert.throws(() => delayMs(input, rate));
    const set = (a, b) => {
      input.fill(0);
      input.set(pulse, Math.round(a * rate));
      input.set(pulse, Math.round((0.35 + b) * rate));
    };
    set(0.27, 0.27);
    assert.throws(() => delayMs(input, rate));
    set(0.06, 0.069);
    assert.throws(() => delayMs(input, rate));
    set(0.037, 0.037);
    assert.equal(delayMs(input, rate), 37);
  }
});
test(
  'Measure latency compensates a 37 ms synthetic cable on a real capture at grid zero',
  { timeout: 45000 },
  async () => {
    const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
    let browser;
    try {
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH,
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
      });
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(7500);
      await page.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
      await page.addInitScript(() => {
        let cable;
        window.streams = [];
        AudioContext.prototype.createMediaStreamSource = function (stream) {
          window.streams.push(stream);
          cable = this.createDelay();
          cable.delayTime.value = 0.037;
          cable.mediaStream = stream;
          return cable;
        };
        const connect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (node, ...args) {
          if (this instanceof AudioBufferSourceNode && node === this.context.destination && cable)
            return connect.call(this, cable);
          return connect.call(this, node, ...args);
        };
        const send = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (data, ...args) {
          if (cable && typeof data === 'number' && data > 0) {
            const ctx = cable.context;
            const signal = ctx.createBufferSource();
            signal.buffer = ctx.createBuffer(1, 128, ctx.sampleRate);
            signal.buffer.getChannelData(0)[0] = 0.5;
            signal.connect(cable);
            signal.start(data / ctx.sampleRate + 0.1);
          }
          return send.call(this, data, ...args);
        };
      });
      await page.goto(origin);
      await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
      const click = (name) => page.getByRole('button', { name, exact: true }).click();
      await click('Studio menu');
      await click('Settings');
      page.once('dialog', (d) => d.dismiss());
      await click('Measure latency');
      assert.equal(await page.evaluate(() => window.streams.length), 0);
      page.once('dialog', (d) => d.accept());
      await click('Measure latency');
      await page.locator('footer').getByText('Loopback · Rec shift 37 ms', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.streams[0].active), false);
      await click('Record');
      await page.waitForFunction(() => parseFloat(document.querySelector('.v-recording')?.style.width) > 12);
      await click('Stop take');
      await page.locator('.v-clip').first().waitFor();
      await page.waitForFunction(() => localStorage.getItem('vocal.last'));
      const result = await page.evaluate(async () => {
        const read = (req) =>
          new Promise((resolve, reject) => {
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
        const db = await read(indexedDB.open('Studio285-vocal'));
        const session = await read(
          db.transaction('sessions').objectStore('sessions').get(localStorage.getItem('vocal.last')),
        );
        const clip = session.clips[0];
        const { channels, rate } = await read(db.transaction('audio').objectStore('audio').get(clip.asset));
        db.close();
        return {
          start: clip.start,
          offset: clip.offset,
          time: clip.start + channels[0].findIndex((x) => x > 0.2) / rate - clip.offset,
          closed: window.streams.every((s) => !s.active),
        };
      });
      assert.equal(result.closed, true);
      assert.equal(result.start, 0);
      assert.equal(result.offset, 0.037);
      assert.ok(Math.abs(result.time - 0.1) <= 0.001, JSON.stringify(result));
    } finally {
      await browser?.close();
      server.httpServer.close();
    }
  },
);
