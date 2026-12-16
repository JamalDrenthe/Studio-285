import { preview } from 'vite';
import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = process.argv[2] || '.';
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
page.setDefaultTimeout(16000);
const b = (name) => page.getByRole('button', { name, exact: true });
async function download(name, file) {
  const [d] = await Promise.all([page.waitForEvent('download'), b(name).click()]);
  await d.saveAs(dir + '/' + file);
  return readFileSync(dir + '/' + file);
}
try {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.route('**/*', (r) =>
    r.request().url().startsWith(origin) || r.request().url().startsWith('blob:') ? r.continue() : r.abort(),
  );
  await page.goto(origin);
  await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
  await page.locator('.v-project').click();
  await page.locator('input[accept=".s285"]').setInputFiles(dir + '/DrieNoten.s285');
  await page.locator('.v-clip').nth(1).waitFor();
  await b('Edit Pitch').click();
  await b('JD Melody').click();
  await b('Send to Piano Roll').click();
  await b('Production').click();
  await page.getByRole('tab', { name: /Piano Roll/ }).click();
  await page.getByLabel('MIDI pattern', { exact: true }).selectOption({ label: 'Vocal Guide 1' });
  const note = page.locator('[data-piano-note]').nth(1);
  await note.scrollIntoViewIfNeeded();
  const box = await note.boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.up('Control');
  await page.locator('[data-piano-selected]').first().waitFor();
  await page.getByLabel('Piano Roll editor', { exact: true }).focus();
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  await page.waitForTimeout(300);
  console.log('before', box, 'after', await note.boundingBox());
  await page.screenshot({ path: dir + '/PianoRoll.png' });
  await b('Use as Vocal Guide').click();
  await b('Vocal Studio').click();
  await page.locator('.v-clip').filter({ hasText: 'Stem.wav' }).first().click();
  await b('Edit Pitch').click();
  await b('JD Melody').click();
  await page.getByLabel('Guide track', { exact: true }).selectOption({ index: 1 });
  await b('Follow MIDI').click();
  await page.getByText(/3 matched/).waitFor();
  assert.equal(await page.locator('.jd-grid svg [role="button"]').filter({ hasText: 'MIDI' }).count(), 1);
  await page.getByLabel('Center', { exact: true }).fill('100');
  await page.getByLabel('Harmony', { exact: true }).selectOption('MIDI');
  await page.screenshot({ path: dir + '/FollowMIDI.png' });
  await b('Create Harmony').click();
  const audioClips = page.locator('.v-clip:not(.v-midi-clip)');
  await audioClips.nth(2).waitFor();
  await page.locator('button[title^="Save session"]').click();
  await page.waitForTimeout(1000);
  await page.reload();
  await audioClips.nth(2).waitFor();
  await page.locator('.v-project').click();
  await download('Download session', 'Harmonie.s285');
  await page.keyboard.press('Escape');
  await b('Studio menu').click();
  const wav = await download('Export WAV', 'Harmonie.wav');
  const dry = readFileSync(dir + '/MixVoor.wav');
  assert.equal(wav.length, dry.length);
  assert.ok(!wav.equals(dry));
  console.log(
    'Three notes sent to Production, middle changed, separate harmony, saved and reopened with three audio clips, exported ' +
      wav.length +
      ' bytes.',
  );
  assert.deepEqual(errors, []);
} catch (e) {
  await page.screenshot({ path: dir + '/error.png' });
  console.error((await page.locator('body').innerText()).slice(-920));
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
