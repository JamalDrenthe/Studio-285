import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
import { preview } from 'vite';
test('Waveform spectral preview, new asset, undo and reload', { timeout: 45000 }, async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    await page.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
    await page.goto(origin);
    page.setDefaultTimeout(7500);
    const bytes = Buffer.alloc(44 + 96000);
    bytes.write('RIFF');
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(48000, 24);
    bytes.writeUInt32LE(96000, 28);
    bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write('data', 36);
    bytes.writeUInt32LE(96000, 40);
    for (let i = 0; i < 48000; i++)
      bytes.writeInt16LE(Math.round(10000 * Math.sin((i * Math.PI) / 24)), 44 + i * 2);
    await page
      .locator('.v-studio input[accept^="audio/"]')
      .first()
      .setInputFiles({ name: 'band.wav', mimeType: 'audio/wav', buffer: bytes });
    await page.locator('button[title="Waveform editor"]').click();
    const wave = page.getByRole('dialog', { name: 'Waveform editor' });
    for (const [field, value] of [
      ['In (s)', '0.25'],
      ['Out (s)', '0.75'],
    ]) {
      const input = wave.getByLabel(field, { exact: true });
      await input.fill(value);
      await input.blur();
    }
    await wave.locator('summary').filter({ hasText: 'Spectral edit' }).click();
    await wave.getByText('Preview band', { exact: true }).click();
    await wave.getByText('B · Mix', { exact: true }).waitFor();
    await wave.getByText('Stop preview', { exact: true }).click();
    await wave.getByText('Apply band', { exact: true }).click();
    await wave.waitFor({ state: 'detached' });
    const current = () =>
      page.evaluate(async () => {
        const get = (r) => new Promise((resolve) => (r.onsuccess = () => resolve(r.result)));
        const db = await get(indexedDB.open('Studio285-vocal'));
        try {
          const key = localStorage.getItem('vocal.last');
          const p = await get(db.transaction('sessions').objectStore('sessions').get(key));
          const clips = p.clips;
          const asset = clips.at(-1).asset;
          const audio = db.transaction('audio').objectStore('audio');
          const all = await get(audio.getAllKeys());
          const samples = await Promise.all(
            all.map(
              async (k) => (await get(db.transaction('audio').objectStore('audio').get(k))).channels[0],
            ),
          );
          if (samples.length !== 2) return { asset };
          const [x, y] = samples;
          let outside = 0;
          for (let i = 0; i < x.length; i++)
            if ((i < x.length / 4 || i >= (3 * x.length) / 4) && x[i] !== y[i]) outside++;
          const power = (v) => v.slice(v.length * 0.4, v.length * 0.6).reduce((a, b) => a + b * b, 0);
          return {
            asset,
            outside,
            ratio: power(samples[all.indexOf(asset)]) / power(samples[1 - all.indexOf(asset)]),
          };
        } finally {
          db.close();
        }
      });
    async function waitForEdit(edited) {
      for (let i = 0; i < 60; i++) {
        const result = await current();
        if (edited ? result.ratio < 0.07 : result.ratio > 14) return result;
        await page.waitForTimeout(100);
      }
      assert.fail(JSON.stringify(await current()));
    }
    const result = await waitForEdit(true);
    assert.equal(result.outside, 0);
    assert.ok(result.ratio > 0.06);
    await page.locator('button[title="Undo"]').click();
    const undo = await waitForEdit(false);
    assert.notEqual(undo.asset, result.asset);
    await page.reload();
    await page.locator('.v-studio').waitFor();
    assert.equal((await current()).asset, undo.asset);
  } finally {
    await browser?.close();
    await server.close();
  }
});
