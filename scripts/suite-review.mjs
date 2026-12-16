import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { session, track } from '../src/vocal/model.ts';
import { device, blank } from '../src/suite/spec.ts';
import { learn } from '../src/suite/spectral.ts';
import { encodeStereoWav } from '../src/audio/wavExport.ts';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = process.argv[2] || 'suite-review';
mkdirSync(dir, { recursive: true });
const rate = 48000,
  frames = 8 * rate;
const song = session();
song.bpm = 120;
song.name = 'Night Window 285';
song.master.level = 0;
song.tracks = [track('Lead', 0, 'Flat'), { ...track('Beat 1', 1, 'Flat'), bus: 'Music' }];
song.clips = song.tracks.map((t, i) => ({
  name: t.name + '.wav',
  id: crypto.randomUUID(),
  track: t.id,
  asset: crypto.randomUUID(),
  start: 0,
  offset: 0,
  length: 8,
  trim: 0,
  fadeIn: 0,
  fadeOut: 0.01,
  muted: false,
}));
const beat = new Float32Array(frames),
  lead = beat.slice(),
  clean = beat.slice(),
  other = beat.slice(),
  pi = Math.PI;
let seed = 285;
const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741824 - 1;
let ph = 0;
for (let i = 0; i < frames; i++) {
  const t = i / rate,
    k = t % 0.5,
    z = t % 0.125;
  const ch = [
    [130.81, 164.81, 196],
    [130.81, 174.61, 220],
    [123.47, 146.83, 196],
    [130.81, 164.81, 196],
  ][Math.floor(t / 2)];
  const tone =
    ch.reduce((v, f) => v + 0.088 * Math.sin(2 * pi * f * t), 0) *
    (0.7 + 0.3 * Math.exp(-k * 8)) *
    Math.min(1, (t % 2) * 30, (2 - (t % 2)) * 30);
  const kick = 0.54 * Math.sin(pi * 2 * (54 * k + 1.6 * (1 - Math.exp(-45 * k)))) * Math.exp(-k * 17);
  const drums =
    kick + 0.12 * noise() * Math.exp(-z * 100) + (t % 1 > 0.5 ? 0.14 * noise() * Math.exp(-k * 38) : 0);
  beat[i] = drums + tone;
  other[i] = drums + tone * 0.82;
  const a = t % 1,
    hz = [0, 196, 220, 261.63, 0, 293.66, 246.94, 261.63][Math.floor(t)];
  ph += (pi * 2 * hz * (1 + 0.004 * Math.sin(34 * t))) / rate;
  if (hz)
    clean[i] =
      0.38 *
        Math.max(0, Math.min(1, a * 16, (0.72 - a) * 7)) *
        (Math.sin(ph) + 0.32 * Math.sin(ph * 2) + 0.18 * Math.sin(ph * 4)) +
      0.012 * noise() * Math.exp(-a * 30);
  lead[i] = clean[i] + 0.031 * noise() + 0.009 * Math.sin(2 * pi * 100 * t);
}
function pack(p, path) {
  const json = Buffer.from(
    JSON.stringify({ p, files: p.clips.map((x, i) => ({ asset: x.asset, rate, frames, channels: i ? 2 : 1 })) }),
  );
  const header = Buffer.alloc(8);
  header.write('S285');
  header.writeUInt32LE(json.length, 4);
  writeFileSync(
    dir + '/' + path,
    Buffer.concat([header, json, ...[lead, beat, other].map((x) => Buffer.from(x.buffer))]),
  );
}
const raw = async (name, l, r = l) =>
  writeFileSync(
    dir + '/' + name + '.wav',
    new Uint8Array(
      await encodeStereoWav({
        length: l.length,
        sampleRate: rate,
        getChannelData: (i) => (i ? r : l),
      }).arrayBuffer(),
    ),
  );
await raw('Lead', lead);
await raw('Beat', beat, other);
await raw('CleanReference', clean);
pack(song, 'Start.s285');
const p = structuredClone(song),
  profile = learn(lead.slice(0, rate), rate, p.clips[0].asset).profile;
const den = { ...device('jd-clean'), profile };
den.params.mode = 1;
const echo = {
  ...device('jd-echo', 'Last Word'),
  range: [13440, 14880],
  automation: {
    feedback: {
      shape: 'smooth',
      points: [
        [0, 12],
        [13440, 39],
      ],
    },
  },
};
const roll = { ...device('jd-grid', 'Tape Stop'), range: [6720, 7680] };
const guard = device('jd-guard');
guard.params.input = 12;
p.tracks[0].plugins = [
  den,
  device('jd-space', 'R&B Plate'),
  echo,
  device('jd-echo', 'Old School Slap'),
  device('jd-grid'),
  device('jd-guard', 'Vocal Control'),
];
p.tracks[1].plugins = [roll];
p.suite = { ...blank(), master: [guard], returns: [device('jd-space')] };
p.tracks.forEach((row) => (row.aux = { [p.suite.returns[0].uid]: 8 }));
pack(p, 'NightWindow.s285');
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
page.setDefaultTimeout(14000);
const origin = 'http://127.0.0.1:5285';
const errors = [];
page.setDefaultTimeout(45000);
page.on('pageerror', (err) => {
  errors.push(err.message);
  console.log(String(err));
});
page.on('console', (e) => {
  if (e.type() === 'error') console.log('browser', e.text().slice(0, 150));
});
const b = (name) => page.getByRole('button', { name, exact: true });
const ui = page.locator('.js-editor'),
  status = ui.locator('footer [role=status]');
const shot = (name) => page.screenshot({ path: dir + '/' + name + '.png' });
const select = async (name) => {
  await b('JD Suite').click();
  if (name !== 'Key')
    await ui
      .locator('.jd-device-choice')
      .filter({ hasText: 'JD ' + name })
      .click();
};
async function download(name, path) {
  const [d] = await Promise.all([page.waitForEvent('download'), b(name).click()]);
  await d.saveAs(dir + '/' + path);
  return readFileSync(dir + '/' + path);
}
async function wav(path) {
  await b('Studio menu').click();
  const w = await download('Export WAV', path);
  assert.equal(w.toString('ascii', 0, 4), 'RIFF');
  return w;
}
async function open(path) {
  await page.locator('.v-project').click();
  await page.locator('input[accept=".s285"]').setInputFiles(dir + '/' + path);
  await page.locator('.v-files').waitFor({ state: 'hidden' });
  await page.locator('.v-clip').nth(1).waitFor();
}
async function preview() {
  await b('B · Preview').click();
  await status.filter({ hasText: /B · (Mix|Selection)/ }).waitFor();
  console.log('Preview', await status.innerText());
}
async function pcm() {
  return Buffer.from(
    await page.evaluate(() => {
      const b = window.lastSound,
        pcm = new Int16Array(b.length * 2);
      for (let k = 0; k < 2; k++) {
        const x = b.getChannelData(k);
        for (let i = 0; i < b.length; i++) {
          const y = Math.min(1, Math.max(-1, x[i]));
          pcm[2 * i + k] = Math.round(y * (y < 0 ? 32768 : 32767));
        }
      }
      let str = '';
      const bytes = new Uint8Array(pcm.buffer);
      for (let i = 0; i < bytes.length; i += 8192) str += String.fromCharCode(...bytes.slice(i, i + 8192));
      return btoa(str);
    }),
    'base64',
  );
}
function compare(x, y, label) {
  let max = 0;
  assert.equal(x.length, y.length, label);
  for (let i = 0; i < x.length; i += 2) max = Math.max(max, Math.abs(x.readInt16LE(i) - y.readInt16LE(i)));
  console.log(label, x.length / 4, 'frames', max, 'PCM steps');
  assert.ok(max <= 1);
}
try {
  console.log(await browser.version());
  await page.route('**/*', (r) =>
    r.request().url().startsWith(origin) || r.request().url().startsWith('blob:') ? r.continue() : r.abort(),
  );
  await page.addInitScript(() => {
    const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext && this.buffer?.duration > 1) window.lastSound = this.buffer;
      return orig.apply(this, args);
    };
  });
  await page.goto(origin);
  await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
  await open('Start.s285');
  const dry = await wav('MixDry.wav');
  await select('Key');
  await ui.getByLabel('Source', { exact: true }).selectOption({ label: 'Beat 1.wav' });
  await b('Analyze').click();
  await ui.getByText('Analyzed', { exact: false }).first().waitFor({ timeout: 26000 });
  console.log('Analysis', await ui.locator('.js-stat').innerText());
  await shot('Key');
  await b('Half Tempo').click();
  await b('Beat + Click').click();
  await ui.getByRole('button', { name: 'Stop', exact: true }).click();
  await b('Close suite').click();
  await select('Denoise');
  await b('Learn Noise').click();
  await b('Relearn').waitFor();
  await b('Noise Only').click();
  await status.filter({ hasText: 'Noise Only' }).waitFor();
  const removed = await pcm(),
    file = readFileSync(dir + '/Lead.wav');
  assert.equal(file.length, removed.length + 44);
  writeFileSync(dir + '/NoiseOnly.wav', Buffer.concat([file.subarray(0, 44), removed]));
  await preview();
  await shot('Denoise');
  const denPreview = await pcm();
  compare(denPreview, (await download('Mix WAV', 'DenoiseMix.wav')).subarray(44), 'Denoise preview and WAV');
  await b('Apply · Lead').click();
  await page.locator('button[title^=Undo]').first().click();
  compare(dry.subarray(44), (await wav('Undo.wav')).subarray(44), 'undo');
  await page.locator('button[title^=Redo]').first().click();
  await wav('Denoise.wav');
  for (const [name, preset] of [
    ['Space', 'R&B Plate'],
    ['Echo', 'Vocal Bounce'],
    ['TimeGrid', 'Stutter 1/16'],
    ['PeakGuard', 'Clean Master'],
  ]) {
    await select(name);
    await ui.getByLabel('Preset', { exact: true }).selectOption({ label: preset });
    if (name === 'PeakGuard') {
      const gain = ui.getByLabel('Input dB', { exact: true });
      await gain.fill('12');
      await gain.press('Enter');
    }
    await preview();
    const bytes = await pcm();
    await shot(name);
    const w = await download('Mix WAV', name + '.wav');
    compare(bytes, w.subarray(44), name + ' preview and WAV');
    if (name === 'PeakGuard') {
      await ui.getByLabel('Preset', { exact: true }).selectOption({ label: 'True Peak Delivery' });
      const gain = ui.getByLabel('Input dB', { exact: true });
      await gain.fill('18');
      await gain.press('Enter');
      await preview();
      compare(await pcm(), (await download('Mix WAV', 'TruePeak.wav')).subarray(44), 'True Peak preview and WAV');
    }
    await b('Close suite').click();
  }
  await open('NightWindow.s285');
  const mixed = await wav('CompleteMix.wav');
  await page.locator('.v-project').click();
  const archive = await download('Download session', 'Saved.s285');
  const m = JSON.parse(archive.subarray(8, 8 + archive.readUInt32LE(4)).toString()).p;
  assert.equal(m.tracks[0].plugins[0].profile.source, m.clips[0].asset);
  p.tracks[0].plugins[0].profile.source = m.clips[0].asset;
  assert.deepEqual(m.tracks[0].plugins, p.tracks[0].plugins);
  assert.equal(new Set(m.tracks[0].plugins.map((s) => s.uid)).size, 6);
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('footer').getByText('Ready', { exact: true }).waitFor();
  await open('Saved.s285');
  compare(mixed.subarray(44), (await wav('Reopened.wav')).subarray(44), 'reopen');
  let peak = 0;
  for (let i = 44; i < mixed.length; i += 2) peak = Math.max(peak, Math.abs(mixed.readInt16LE(i)) / 32768);
  console.log('sample peak dBFS', 20 * Math.log10(peak));
  assert.ok(peak > 0.25 && peak <= 10 ** (-1 / 20));
  await select('PeakGuard');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('Phone');
  assert.ok(await ui.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  assert.deepEqual(errors, []);
  console.log('PASS');
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-900));
  if (await ui.count()) console.log((await ui.innerText()).slice(-900));
  await shot('Problem');
  throw e;
} finally {
  await browser.close();
  server.kill();
}
