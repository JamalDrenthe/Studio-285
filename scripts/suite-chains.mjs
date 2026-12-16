import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';
import { readFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const src = process.argv[2] || 'Voorbeelden/Suite';
const dir = process.argv[3] || 'Ketens';
mkdirSync(dir, { recursive: true });
const server = spawn(process.execPath, ['scripts/studio-local.mjs']);
await new Promise((ok, no) => {
  server.stdout.once('data', ok);
  server.once('exit', () => no(Error('Poort 5285 niet beschikbaar')));
});
const host = 'http://127.0.0.1:5285';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
const errors = [];
try {
  for (const [name, target, file, ids] of [
    ['R&B Hook', 0, 'RnBHook', ['jd-space', 'jd-echo']],
    ['Drill Drop', 1, 'DrillDrop', ['jd-grid', 'jd-grid']],
    ['Clean Master', 0, 'CleanMaster', ['jd-guard']],
    ['Bedroom Vocal', 0, 'BedroomVocal', ['jd-clean', 'jd-space', 'jd-echo']],
  ]) {
    const mobile = name === 'Clean Master';
    const p = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 940 },
      hasTouch: mobile,
      isMobile: mobile,
    });
    p.setDefaultTimeout(45000);
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(host + '/') || r.request().url().startsWith('blob:')
        ? r.continue()
        : r.abort(),
    );
    const b = (n) => p.getByRole('button', { name: n, exact: true });
    const press = async (n) => (mobile ? b(n).tap() : b(n).click());
    const ui = p.locator('.js-editor');
    const load = async (path) => {
      await p.locator('.v-project').click();
      await p.locator('input[accept=".s285"]').setInputFiles(path);
      await p.locator('.v-files').waitFor({ state: 'hidden' });
      await p.locator('.v-clip').nth(1).waitFor();
    };
    const download = async (n, path) => {
      const [f] = await Promise.all([p.waitForEvent('download'), press(n)]);
      await f.saveAs(dir + '/' + path);
      return readFileSync(dir + '/' + path);
    };
    await p.goto(host);
    await p.locator('footer').getByText('Ready', { exact: true }).waitFor();
    await load(src + '/Start.s285');
    if (name === 'Bedroom Vocal') {
      await press('Studio menu');
      await press('Session tools');
      await p
        .getByLabel('Local command')
        .fill('Geef het laatste woord van deze selectie een gepunte achtste pingpong echo');
      await p.getByLabel('Mark start (s)').fill('7');
      await p.getByLabel('Mark end (s)').fill('7.75');
      await press('Preview action');
      await ui
        .locator('footer')
        .getByText(/B · Selection/)
        .waitFor();
    } else {
      if (target) await p.locator('.v-clip').nth(target).click();
      await press('JD Suite');
    }
    await ui.getByLabel('Chain preset').selectOption({ label: name });
    await press('B · Preview');
    const status = ui.locator('footer [role=status]');
    await status
      .filter({ hasText: /B · (Mix|Selection)/ })
      .waitFor()
      .catch(async (err) => {
        throw Error(name + ' · ' + (await status.innerText()), { cause: err });
      });
    if (mobile) {
      await b('Apply · Master').scrollIntoViewIfNeeded();
      assert.ok(await ui.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    }
    await p.screenshot({ path: dir + '/' + file + '.png' });
    await press('Apply · ' + (mobile ? 'Master' : target ? 'Beat 1' : 'Lead'));
    await p.locator('.v-project').click();
    const bytes = await download('Download session', file + '.s285');
    const project = JSON.parse(bytes.subarray(8, 8 + bytes.readUInt32LE(4)).toString()).p;
    const saved = mobile
      ? project.suite.master
      : project.tracks[target].plugins.filter((x) => x.id.startsWith('jd-'));
    assert.deepEqual(
      saved.map((x) => x.id),
      ids,
    );
    if (name === 'Bedroom Vocal') assert.deepEqual(saved.at(-1).range, [13440, 14880]);
    await p.keyboard.press('Escape');
    await load(dir + '/' + file + '.s285');
    await press('Studio menu');
    const pcm = await download('Export WAV', file + '.wav');
    const dry = readFileSync(src + '/MixDry.wav');
    assert.ok(pcm.length >= 384000 * 4 + 44);
    assert.ok(!pcm.subarray(44, 384000 * 4).equals(dry.subarray(44, 384000 * 4)));
    console.log(name, 'reopened, processed frames', (pcm.length - 44) / 4, mobile ? 'touch 390 × 844' : 'desktop');
    await p.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS');
} finally {
  await browser.close();
  server.kill();
}
