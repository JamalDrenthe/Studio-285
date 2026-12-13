import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { preview } from 'vite';
const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const target = process.env.BROWSER || 'chromium';
function tone() {
  const rate = 48000,
    b = Buffer.alloc(44 + rate * 4);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(b.length - 44, 40);
  for (let i = 0; i < 2 * rate; i++)
    b.writeInt16LE(5400 * Math.sin(i * 0.05) * (1 + 0.4 * Math.cos(i * 0.001)), 44 + i * 2);
  return b;
}
test('Vocal session · ' + target, { timeout: 90000 }, async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser, page;
  try {
    browser = await pw[target].launch(
      target === 'chromium'
        ? {
            executablePath: process.env.CHROMIUM_PATH,
            args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
          }
        : {},
    );
    page = await browser.newPage({ acceptDownloads: true });
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    page.setDefaultTimeout(9000);
    await page.route('**/*', (r) =>
      r.request().url().startsWith(origin) || r.request().url().startsWith('blob:')
        ? r.continue()
        : r.abort(),
    );
    await page.goto(origin);
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const status = () => page.locator('footer [role=status]').innerText();
    const clips = page.locator('.v-clip');
    const download = async (button) => {
      const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
      const b = await readFile(await file.path());
      assert.equal(b.toString('ascii', 0, 4), 'RIFF');
      assert.equal(b.readUInt32LE(24), 48000);
      return b;
    };
    await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
    await page
      .locator('.v-tools input[type=file]')
      .setInputFiles({ name: 'Voice.wav', mimeType: 'audio/wav', buffer: tone() });
    await clips.first().waitFor();
    assert.equal(await clips.count(), 1);
    await clips.first().click({ position: { x: 45, y: 10 } });
    await page.locator('[title="Split at cursor · S"]').click();
    assert.equal(await clips.count(), 2);
    await btn('Undo').click();
    assert.equal(await clips.count(), 1);
    await btn('Redo').click();
    assert.equal(await clips.count(), 2);
    await btn('Undo').click();
    await btn('Return to start').click();
    await page.getByLabel('Mix preset').selectOption('JD Legacy Vocal');
    assert.equal(await page.locator('.v-slot').count(), 10);
    await page.locator('.v-slot').last().locator('.v-grow').click();
    await page.getByLabel('Boost dB', { exact: true }).press('ArrowLeft');
    await page.locator('.v-slot').last().getByLabel('Move up').click();
    await btn('Save preset').click();
    await page.locator('.v-files').getByText('Save preset', { exact: true }).click();
    await page.getByLabel('Mix preset').selectOption('Flat');
    await page.getByLabel('Mix preset').selectOption('@0');
    await page
      .locator('.v-slot')
      .nth(8)
      .getByText(/Hard Limiting/)
      .click();
    assert.equal(await page.getByLabel('Boost dB', { exact: true }).inputValue(), '5.5');
    await page.locator('[title^="Save session"]').click();
    await page.locator('footer').getByText('Session saved', { exact: true }).waitFor();
    await page.reload();
    await clips.first().waitFor();
    assert.equal(await page.getByLabel('Mix preset').inputValue(), 'JD Legacy Vocal');
    await page.locator('.v-play').click();
    await page.locator('footer').getByText('Playback', { exact: true }).waitFor();
    await btn('Stop').click();
    const wet = await download(btn('Export WAV'));
    await btn('B · Mix').click();
    const dry = await download(btn('Export WAV'));
    const peak = (b, start = 0) => {
      let peak = 0;
      for (let i = 44 + start * 4; i < b.length; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
      return peak;
    };
    console.log({ wet: peak(wet), dry: peak(dry), wetTail: peak(wet, 99000), dryTail: peak(dry, 99000) });
    assert.ok(peak(wet) > 500 && peak(dry) > 500 && peak(wet) !== peak(dry));
    assert.ok(peak(wet, 99000) > 0 && peak(dry, 99000) === 0);
    await page.locator('.v-label').first().getByText('M', { exact: true }).click();
    assert.equal(peak(await download(btn('Export WAV'))), 0);
    if (target === 'chromium') {
      await page.locator('.v-label').nth(1).click();
      await btn('Mic check').click();
      await page
        .locator('footer')
        .getByText(/Mic check.*Peak/)
        .waitFor();
      await btn('End check').click();
      await btn('Record').click();
      await btn('Stop take').waitFor();
      await page.waitForFunction(() => document.querySelector('.v-time').innerText.startsWith('00:01'));
      await btn('Stop take').click();
      await clips.nth(1).waitFor();
      await btn('Clip').click();
      const recording = await download(btn('Dry WAV'));
      assert.equal(recording.readUInt16LE(20), 3);
      let max = 0;
      for (let i = 44; i < recording.length; i += 4) max = Math.max(max, Math.abs(recording.readFloatLE(i)));
      console.log({ recordedPeak: max, frames: (recording.length - 44) / 4 });
      assert.ok(max > 0.001 && recording.length > 4 * 32000);
      await btn('Routing').click();
      assert.ok(peak(await download(btn('Export solo stem'))) > 0);
      await page.reload();
      await clips.nth(1).waitFor();
      assert.ok(peak(await download(btn('Export WAV'))) > 0);
    }
    await btn('Midnight Session').click();
    const [backup] = await Promise.all([page.waitForEvent('download'), btn('Download session').click()]);
    const contents = await readFile(await backup.path());
    assert.equal(contents.toString('ascii', 0, 4), 'S285');
    await btn('New session').click();
    await btn('Midnight Session').click();
    await page
      .locator('input[accept=".s285"]')
      .setInputFiles({ name: 'Recovered.s285', mimeType: 'application/octet-stream', buffer: contents });
    await clips.first().waitFor();
    assert.equal(await clips.count(), target === 'chromium' ? 2 : 1);
    if (target === 'chromium') {
      await btn('Auto Mix').click();
      await page
        .locator('footer')
        .getByText(/Auto Mix/)
        .waitFor();
      await btn('Undo').click();
      assert.ok(peak(await download(btn('Export WAV'))) > 0);
    }
    await btn('Production').click();
    await page.getByText('← Vocal Studio', { exact: true }).click();
    await clips.first().waitFor();
    if (target === 'chromium') {
      // Simulate a full audio store while smaller metadata writes can still succeed.
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          if (this.name === 'audio' && !window.allowAudioWrite)
            throw new DOMException('Full', 'QuotaExceededError');
          return put.apply(this, args);
        };
      });
      await page.locator('.v-tools input[type=file]').setInputFiles({
        name: 'Retry.wav', mimeType: 'audio/wav', buffer: tone(),
      });
      await page.locator('footer [role=alert]').filter({ hasText: 'Save failed' }).waitFor();
      await clips.nth(2).waitFor();
      await btn('Midnight Session').click();
      await page.locator('dialog [role=alert]').waitFor();
      await btn('New session').click();
      await btn('Download session').waitFor();
      const [copy] = await Promise.all([page.waitForEvent('download'), btn('Download session').click()]);
      assert.ok((await readFile(await copy.path())).length > contents.length + 350000);
      await page.evaluate(() => { window.allowAudioWrite = true; });
      await page.locator('dialog').getByRole('button', { name: 'Save', exact: true }).click();
      await page.locator('dialog [role=alert]').waitFor({ state: 'hidden' });
      await page.reload();
      await clips.nth(2).waitFor();
      assert.equal(await status(), 'Ready');
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    if (page)
      console.log(
        await page
          .locator('footer')
          .innerText({ timeout: 1500 })
          .catch(() => ''),
      );
    throw e;
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
});
