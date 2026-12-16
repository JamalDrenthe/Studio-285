import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
const dir = process.argv[2] || 'suite-review';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
page.setDefaultTimeout(18000);
const b = (name) => page.getByRole('button', { name, exact: true });
const panel = page.locator('.js-editor');
const errors = [];
const load = async (path) => {
  await page.locator('.v-project').click();
  await page.locator('input[accept=".s285"]').setInputFiles(dir + '/' + path);
  await page.locator('.v-files').waitFor({ state: 'hidden' });
  await page.locator('.v-clip').nth(1).waitFor();
};
function doc(b) {
  return JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString()).p;
}
page.on('pageerror', (err) => {
  errors.push(err.message);
  console.log(String(err));
});
const requests = new Set();
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url.startsWith(origin) || url.startsWith('blob:')) return r.continue();
  requests.add(r.request().method() + ' ' + new URL(url).hostname);
  return r.abort();
});
await page.addInitScript(() => {
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext(),
      out = ctx.createMediaStreamDestination(),
      s = ctx.createBufferSource();
    await ctx.resume();
    const audio = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    for (let i = 0; i < audio.length; i++) {
      const t = i / ctx.sampleRate;
      audio.getChannelData(0)[i] = 0.8 * Math.sin(2 * Math.PI * 180 * t) * Math.exp(-((t + 0.25) % 0.5) * 120);
    }
    s.buffer = audio;
    s.loop = true;
    s.connect(out);
    s.start();
    window.track = out.stream.getAudioTracks()[0];
    return out.stream;
  };
});
try {
  await page.goto(origin);
  await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
  await load('NightWindow.s285');
  await b('Production').click();
  await b('Vocal Studio').waitFor();
  await page.screenshot({ path: dir + '/Production.png' });
  const link = page.getByRole('button', { name: 'Export WAV', exact: true });
  if (await link.isVisible()) {
    const [wav] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), link.click()]);
    await wav.saveAs(dir + '/Production.wav');
    const wave = readFileSync(dir + '/Production.wav');
    let max = 0;
    for (let i = 44; i < wave.length; i += 2) max = Math.max(max, Math.abs(wave.readInt16LE(i)) / 32768);
    console.log('Production 44.1 kHz export', wave.readUInt32LE(24), 20 * Math.log10(max));
    assert.ok(max > 0.01 && max <= 10 ** (-1 / 20));
  }
  await b('Vocal Studio').click();
  await page.locator('.v-clip').nth(1).waitFor();
  await page.locator('.v-project').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), b('Download session').click()]);
  await dl.saveAs(dir + '/Returned.s285');
  const a = doc(readFileSync(dir + '/NightWindow.s285')),
    r = doc(readFileSync(dir + '/Returned.s285'));
  const normalized = (x) =>
    x.map((z) => ({ ...z, profile: z.profile ? { ...z.profile, source: 'local' } : undefined }));
  assert.deepEqual(normalized(r.tracks[0].plugins), normalized(a.tracks[0].plugins));
  assert.deepEqual(r.suite, a.suite);
  assert.equal(r.tracks[0].plugins[0].profile.source, r.clips[0].asset);
  console.log('Production round trip, 6 insert IDs and master intact');
  await page.keyboard.press('Escape');
  await b('JD Suite').click();
  await b('Live').click();
  await panel.getByText('Stable', { exact: false }).first().waitFor({ timeout: 34000 });
  console.log('controlled stream', await panel.locator('.js-stat').innerText());
  const bpm = await panel.getByLabel('BPM', { exact: true }).inputValue();
  assert.ok(Math.abs(+bpm - 120) < 1);
  await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
  await b('Close suite').click();
  await load('Start.s285');
  await b('JD Suite').click();
  await panel.locator('.jd-device-choice').filter({ hasText: 'JD TimeGrid' }).click();
  await b('Record pads').click();
  await b('Keep performance').waitFor();
  await b('Keep performance').focus();
  await page.keyboard.press('3');
  await page.waitForTimeout(650);
  await page.keyboard.press('1');
  await b('Keep performance').click();
  await panel.getByText('Pattern changes recorded', { exact: false }).first().waitFor();
  await b('Apply · Lead').click();
  await page.locator('.v-project').click();
  const [take] = await Promise.all([page.waitForEvent('download'), b('Download session').click()]);
  await take.saveAs(dir + '/Performed.s285');
  const seq = doc(readFileSync(dir + '/Performed.s285')).tracks[0].plugins[0].automation.pattern.points;
  console.log('pattern lane', seq);
  assert.ok(seq.some(([x, y]) => y === 2 && x % 960 === 0) && seq.at(-1)[1] === 0);
  await page.keyboard.press('Escape');
  await b('Studio menu').click();
  await b('Session tools').click();
  await page
    .getByLabel('Local command')
    .fill('Geef het laatste woord van deze selectie een gepunte achtste pingpong echo');
  await page.getByLabel('Mark start (s)').fill('6');
  await page.getByLabel('Mark end (s)').fill('6.5');
  await b('Preview action').click();
  await panel
    .locator('footer')
    .getByText(/B · Selection/)
    .waitFor({ timeout: 30000 });
  assert.equal(await panel.getByLabel('Start tick').inputValue(), '11520');
  assert.equal(await panel.getByLabel('End tick').inputValue(), '12480');
  await panel.getByLabel('Include tail').uncheck();
  const [region] = await Promise.all([page.waitForEvent('download'), b('Selection WAV').click()]);
  await region.saveAs(dir + '/Selection.wav');
  assert.equal(readFileSync(dir + '/Selection.wav').length, 44 + 48000 * 0.5 * 4);
  await b('Close suite').click();
  console.log('Echo Throw 11520 to 12480, 24000 stereo frames');
  console.log('external requests blocked', Array.from(requests));
  assert.ok(![...requests].some((v) => v.startsWith('POST')));
  console.log('errors', errors);
  assert.deepEqual(errors, []);
  console.log('PASS');
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-900));
  if (await panel.count()) console.log((await panel.innerText()).slice(-900));
  await page.screenshot({ path: dir + '/Issue.png' });
  throw e;
} finally {
  await browser.close();
  server.httpServer.close();
}
