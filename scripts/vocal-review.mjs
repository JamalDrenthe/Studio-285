import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { spawn } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = process.argv[2] || '.';
const server = spawn(process.execPath, ['scripts/studio-local.mjs']);
await new Promise((ok, no) => {
  server.stdout.once('data', ok);
  server.once('error', no);
  server.once('exit', () => no(Error('Local preview stopped before opening port 5285.')));
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
page.setDefaultTimeout(10000);
const origin = 'http://127.0.0.1:5285';
const errs = [];
page.on('pageerror', (err) => {
  errs.push(err.message);
  console.log(String(err));
});
const b = (name) => page.getByRole('button', { name, exact: true });
const shot = (name) => page.screenshot({ path: dir + '/' + name + '.png' });
async function download(name, path) {
  const [d] = await Promise.all([page.waitForEvent('download'), b(name).click()]);
  await d.saveAs(dir + '/' + path);
  return readFileSync(dir + '/' + path);
}
const tools = async () => {
  await b('Studio menu').click();
  await b('Session tools').click();
};
try {
  await page.route('**/*', (r) =>
    r.request().url().startsWith(origin) || r.request().url().startsWith('blob:') ? r.continue() : r.abort(),
  );
  await page.goto(origin);
  await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
  await page.locator('.v-project').click();
  await page.locator('input[accept=".s285"]').setInputFiles(dir + '/DrieNoten.s285');
  await page.locator('.v-clip').nth(1).waitFor();
  await b('JD Real-TimeFX').click();
  for (const name of ['Signalsmith', 'SoundTouch']) {
    await b(name).click();
    await page.getByLabel('Pitch', { exact: true }).fill('5');
    await b('B · Preview').click();
    await page
      .locator('.jd-status b')
      .filter({ hasText: name + ' ·' })
      .waitFor({ timeout: 20000 });
    console.log(await page.locator('.jd-status b').innerText());
    if (name === 'Signalsmith') await shot('RealTimeFX');
  }
  await b('Close FX').click();
  await b('Edit Pitch').click();
  await b('JD Melody').click();
  await b('Send to Piano Roll').waitFor();
  await shot('Melody');
  const midi = await download('Download .mid', 'VocalGuide.mid');
  assert.equal(midi.toString('ascii', 0, 4), 'MThd');
  await b('Send to Piano Roll').click();
  await b('Edit Pitch').click();
  await b('JD Tune X').click();
  await b('GRAPH').click();
  await b('Flatten note').click();
  await shot('TuneX');
  await b('Close pitch').click();
  await tools();
  await b('Save version').click();
  await page.getByText(/Saved under Vocal sessions/).waitFor();
  await b('Preview action').click();
  await b('Apply action').click();
  await tools();
  await shot('Sessies');
  const archive = unzipSync(await download('Export stems', 'Stems.zip'));
  assert.equal(Object.keys(archive).length, 2);
  assert.equal(new Set(Object.values(archive).map((file) => file.length)).size, 1);
  console.log(
    'Stems',
    Object.entries(archive).map(([k, b]) => [k, b.length]),
  );
  await b('Freeze clip').click();
  await page.locator('.v-clip:not(.v-midi-clip)').nth(2).waitFor();
  await tools();
  const frozen = page.getByLabel('Target clip');
  await frozen.selectOption({ index: 2 });
  await b('Unfreeze').click();
  await page.locator('.v-clip:not(.v-midi-clip)').nth(2).waitFor({ state: 'detached' });
  await tools();
  await page.getByLabel('Length in bars').fill('1');
  await b('Record Hook × 4').click();
  await b('Stop take').waitFor();
  await b('Record').waitFor({ timeout: 25000 });
  await tools();
  const choices = await page.getByLabel('Target clip').innerText();
  assert.equal(choices.match(/Take [1-4]/g)?.length, 4);
  console.log(choices);
  await shot('Takes');
  const firstTake = page.locator('svg[aria-label$="Take 1"]').first();
  await firstTake.scrollIntoViewIfNeeded();
  const bounds = await firstTake.boundingBox();
  await page.mouse.move(bounds.x + 0.3 * bounds.width, bounds.y + 15);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 0.65 * bounds.width, bounds.y + 15, { steps: 10 });
  await page.mouse.up();
  await shot('TakeLanes');
  await b('Comp word · Take 1').click();
  await page.locator('.v-project').click();
  const comp = await download('Download session', 'Comp.s285');
  const rows = JSON.parse(comp.subarray(8, 8 + comp.readUInt32LE(4)).toString()).p.clips;
  assert.ok(
    rows.some(
      (x) => x.name.endsWith('Take 1') && !x.muted && x.length < 1 && x.fadeOut === 0.004 && x.fadeIn === 0.004,
    ),
  );
  assert.equal(rows.filter((x) => x.muted && /Take [1-4]$/.test(x.name)).length, 4);
  console.log('Take lanes · all four originals retained with a crossfaded word from Take 1');
  assert.deepEqual(errs, []);
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-800));
  throw e;
} finally {
  await browser.close();
  server.kill();
}
