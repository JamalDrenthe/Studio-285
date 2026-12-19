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
    if (target === 'chromium')
      await page.addInitScript(() => {
        const start = AudioBufferSourceNode.prototype.start;
        window.liveStarts = 0;
        AudioBufferSourceNode.prototype.start = function (...args) {
          if (this.context instanceof AudioContext) window.liveStarts++;
          return start.apply(this, args);
        };
      });
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 30000 });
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
    const exportWav = async () => {
      await btn('Studio menu').click();
      return download(btn('Export WAV'));
    };
    await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
    await page.evaluate(() => {
      if (!globalThis.AudioContext) return;
      const resume = AudioContext.prototype.resume;
      window.deferVocalResume = true;
      AudioContext.prototype.resume = function () {
        return window.deferVocalResume ? new Promise(() => {}) : resume.call(this);
      };
    });
    await page
      .locator('.v-tools input[type=file]')
      .setInputFiles({ name: 'Voice.wav', mimeType: 'audio/wav', buffer: tone() });
    await clips.first().waitFor();
    assert.equal(await clips.count(), 1);
    await page.evaluate(() => { window.deferVocalResume = false; });
    await clips.first().click({ position: { x: 45, y: 10 } });
    await page.locator('[title="Split at cursor · S"]').click();
    assert.equal(await clips.count(), 2);
    await btn('Undo').click();
    assert.equal(await clips.count(), 1);
    await btn('Redo').click();
    assert.equal(await clips.count(), 2);
    await btn('Undo').click();
    await btn('Return to start').click();
    if (target === 'chromium') {
      const curve = page.locator('.v-curve path[stroke="var(--ink)"]');
      const initial = await curve.getAttribute('d');
      const mid = page.locator('[data-band=mid]');
      await mid.scrollIntoViewIfNeeded();
      const bounds = await mid.boundingBox();
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await page.mouse.down();
      await page.mouse.move(bounds.x - 12, bounds.y - 6, { steps: 3 });
      await page.mouse.up();
      assert.ok(+(await page.getByLabel('Mid Hz', { exact: true }).inputValue()) < 3200);
      assert.ok(+(await page.getByLabel('Presence dB', { exact: true }).inputValue()) > 2);
      assert.notEqual(await curve.getAttribute('d'), initial);
      await page.locator('.v-play').click();
      await page.waitForFunction(
        () => {
          const d = document.querySelector('.v-curve path[opacity]')?.getAttribute('d');
          return d && /L[0-9]+ [0-9]{1,2} L/.test(d);
        },
        undefined,
        { timeout: 6000 },
      );
      await btn('Stop').click();
      await btn('Undo').click();
      assert.equal(await curve.getAttribute('d'), initial);
    }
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
    if (target === 'chromium') {
      // The short-layout breakpoint must not reset the transport or remount the timeline.
      await page.evaluate(() => { window.liveVocalLane = document.querySelector('.v-lanes'); });
      await page.setViewportSize({ width: 568, height: 320 });
      await page.locator('footer').getByText('Playback', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.liveVocalLane === document.querySelector('.v-lanes')), true);
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await btn('Stop').click();
    const wet = await exportWav();
    await btn('B · Mix').click();
    const dry = await exportWav();
    const peak = (b, start = 0) => {
      let peak = 0;
      for (let i = 44 + start * 4; i < b.length; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
      return peak;
    };
    console.log({ wet: peak(wet), dry: peak(dry), wetTail: peak(wet, 99000), dryTail: peak(dry, 99000) });
    assert.ok(peak(wet) > 500 && peak(dry) > 500 && peak(wet) !== peak(dry));
    assert.ok(peak(wet, 99000) > 0 && peak(dry, 99000) === 0);
    if (target === 'chromium') {
      const edit = page.locator('[title="Waveform editor"]');
      await edit.click();
      const area = await page.locator('.v-scope').boundingBox();
      await page.mouse.move(area.x + area.width / 4, area.y + 24);
      await page.mouse.down();
      await page.mouse.move(area.x + area.width * 0.75, area.y + 24);
      await page.mouse.up();
      await btn('Zoom selection').click();
      await btn('Audition dry').click();
      await page.locator('.v-editor [role=status]').filter({ hasText: 'A · Dry' }).waitFor();
      await btn('Audition mix').click();
      await page.locator('.v-editor [role=status]').filter({ hasText: 'B · Mix' }).waitFor();
      await btn('Stop preview').click();
      await btn('Silence').click();
      assert.equal(await clips.count(), 3);
      assert.equal(await page.locator('.v-clip.muted').count(), 1);
      const muted = await exportWav();
      const samples = (b, a, end) => b.subarray(44 + a * 4, 44 + end * 4);
      assert.equal(
        samples(muted, 30000, 64000).some((n) => n !== 0),
        false,
      );
      assert.deepEqual(samples(muted, 1500, 18000), samples(dry, 1500, 18000));
      assert.ok(samples(muted, 78000, 94000).some((n) => n !== 0));
      await edit.click();
      await btn('Use this take').click();
      assert.ok(samples(await exportWav(), 32000, 60000).some((n) => n !== 0));
      await btn('Undo').click();
      await btn('Undo').click();
      assert.deepEqual(await exportWav(), dry);
      await btn('Live FX').click();
    }
    await page.locator('.v-label').first().getByText('M', { exact: true }).click();
    assert.equal(peak(await exportWav()), 0);
    if (target === 'chromium') {
      await btn('Select Double').click();
      await btn('Studio menu').click();
      await btn('Instellingen').click();
      await btn('Mic check').click();
      await page
        .locator('footer')
        .getByText(/Mic check.*Peak/)
        .waitFor();
      await btn('End check').click();
      await btn('Studio menu').press('Escape');
      await btn('Return to start').click();
      await btn('Record').click();
      await btn('Stop take').waitFor();
      const starts = await page.evaluate(() => window.liveStarts);
      assert.ok(starts > 0);
      const bpm = page.getByRole('spinbutton',{name:'BPM',exact:true});
      await bpm.fill('137');
      await bpm.press('Enter');
      assert.equal(await bpm.inputValue(),'137');
      assert.ok(await btn('Stop take').isVisible());
      await page.getByLabel('Mix preset').selectOption('Rap Focus');
      await btn('B · Mix').click();
      await btn('A · Dry').click();
      await page.getByLabel('Mix preset').selectOption('Wide Doubles');
      assert.equal(await page.evaluate(() => window.liveStarts), starts);
      assert.ok(await btn('Stop take').isVisible());
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await btn('Stop take').isVisible());
      assert.equal(await page.evaluate(() => window.liveStarts), starts);
      await page.setViewportSize({ width: 1280, height: 720 });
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
      assert.ok(peak(await exportWav()) > 0);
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
      assert.ok(peak(await exportWav()) > 0);
    }
    await btn('Production').click();
    await page.getByRole('button', { name: 'Vocal Studio', exact: true }).click();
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
        name: 'Retry.wav',
        mimeType: 'audio/wav',
        buffer: tone(),
      });
      await page.locator('footer [role=alert]').filter({ hasText: 'Save failed' }).waitFor();
      await clips.nth(2).waitFor();
      await btn('Midnight Session').click();
      await page.locator('dialog [role=alert]').waitFor();
      await btn('New session').click();
      await btn('Download session').waitFor();
      const [copy] = await Promise.all([page.waitForEvent('download'), btn('Download session').click()]);
      assert.ok((await readFile(await copy.path())).length > contents.length + 350000);
      await page.evaluate(() => {
        window.allowAudioWrite = true;
      });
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
