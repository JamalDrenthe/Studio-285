import { preview } from 'vite';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = process.argv[2] || '.';
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage({ viewport: { width: 1440, height: 910 } });
page.setDefaultTimeout(16000);
try {
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(err.message);
    console.log(String(err));
  });
  await page.route('**/*', (r) =>
    r.request().url().startsWith(origin) || r.request().url().startsWith('blob:') ? r.continue() : r.abort(),
  );
  await page.addInitScript(() => {
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext && this.buffer) window.lastMix = this.buffer;
      return original.apply(this, args);
    };
  });
  const b = (name) => page.getByRole('button', { name, exact: true });
  async function download(name, file) {
    const [d] = await Promise.all([page.waitForEvent('download'), b(name).click()]);
    await d.saveAs(dir + '/' + file);
    return readFileSync(dir + '/' + file);
  }
  async function wav(file) {
    await b('Studio menu').click();
    return download('Export WAV', file);
  }
  async function open() {
    await page.locator('.v-project').click();
    await page.locator('input[accept=".s285"]').setInputFiles(dir + '/DrieNoten.s285');
    await page.locator('.v-clip').nth(1).waitFor();
  }
  await page.goto(origin);
  await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
  await open();
  await b('Tune to Beat').click();
  await b('Auto Correct').waitFor();
  const pitch = page.locator('.jd-pitch');
  console.log(await pitch.innerText());
  assert.equal(await pitch.locator('svg [role=button]').count(), 3);
  assert.equal(await page.getByLabel('Root', { exact: true }).inputValue(), '0');
  assert.equal(await page.getByLabel('Scale', { exact: true }).inputValue(), 'major');
  await b('Measure output').click();
  await page.locator('[aria-label="Measured output"]').waitFor();
  await page.screenshot({ path: dir + '/JDPitch.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: dir + '/Mobiel.png' });
  await page.setViewportSize({ width: 1440, height: 910 });
  await b('B · Preview').click();
  await pitch.locator('button[aria-pressed=true]').filter({ hasText: 'B · Preview' }).waitFor();
  const pcm = await page.evaluate(() => {
    const b = window.lastMix,
      pcm = new Int16Array(b.length * 2);
    for (let k = 0; k < 2; k++) {
      const x = b.getChannelData(k);
      for (let i = 0; i < b.length; i++) {
        const f = Math.min(1, Math.max(-1, x[i]));
        pcm[2 * i + k] = Math.round(f * (f < 0 ? 32768 : 32767));
      }
    }
    let str = '';
    const bytes = new Uint8Array(pcm.buffer);
    for (let j = 0; j < bytes.length; j += 8192) str += String.fromCharCode(...bytes.slice(j, j + 8192));
    return btoa(str);
  });
  await b('Apply to clip').click();
  await page.locator('button[title^="Undo"]').first().click();
  const dry = await wav('MixUndo.wav');
  function compare(a, b, name) {
    assert.equal(a.length, b.length);
    let max = 0,
      count = 0;
    for (let i = 0; i < a.length; i += 2) {
      const delta = Math.abs(a.readInt16LE(i) - b.readInt16LE(i));
      max = Math.max(max, delta);
      if (delta) count++;
    }
    console.log(name, { max, count, total: a.length / 2 });
    assert.ok(max <= 1, name + ' exceeds one PCM step');
  }
  compare(dry.subarray(44), readFileSync(dir + '/MixVoor.wav').subarray(44), 'Undo');
  await page.locator('button[title^="Redo"]').first().click();
  await page.locator('button[title^="Save session"]').click();
  await page.waitForTimeout(900);
  await page.reload();
  await page.locator('.v-clip').nth(1).waitFor();
  const mix = await wav('MixNa.wav');
  assert.ok(!mix.equals(dry));
  compare(mix.subarray(44), Buffer.from(pcm, 'base64'), 'Preview vs export');
  await page.locator('.v-project').click();
  await download('Download session', 'NaturalLead.s285');
  console.log(browser.version(), { pcm: mix.length - 44, undo: true, reopen: true });
  assert.deepEqual(errors, []);
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-900));
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
