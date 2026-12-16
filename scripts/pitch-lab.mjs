import { init, pitchShift, autoTune, pitchPyin, pitchCorrectTimevarying } from '@libraz/libsonare';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { song, writeWav } from './vocal-fixture.mjs';
import { processPitch } from '../src/vocal/pitch/process.ts';
import { settings, profiles } from '../src/vocal/pitch/model.ts';
import { analyze } from '../src/vocal/pitch/analyze.ts';
import { latencyOf } from '@audio/tune-curve';
import { harmony } from '../src/vocal/pitch/melody.ts';
import { session } from '../src/vocal/model.ts';
const out = process.argv[2] || 'lab';
mkdirSync(out, { recursive: true });
const rate = 48000,
  log = [];
await init({ wasmBinary: readFileSync(new URL(import.meta.resolve('@libraz/libsonare/wasm'))) });
const { voice, left, right } = song(rate);
const doc = analyze(voice, rate);
doc.notes.forEach((n) => (n.auto = true));
const save = async (name, x, r = x) => writeWav(out + '/' + name + '.wav', rate, x, r);
const stats = (x) => {
  let peak = 0,
    power = 0,
    jump = 0;
  for (let i = 0; i < x.length; i++) {
    peak = Math.max(peak, Math.abs(x[i]));
    power += x[i] ** 2;
    if (i) jump = Math.max(jump, Math.abs(x[i] - x[i - 1]));
  }
  return { peak, rms: Math.sqrt(power / x.length), jump };
};
const measure = (x) => {
  const d = analyze(x, rate);
  return {
    ...stats(x),
    excluded: d.f0.filter((v) => !v).length,
    frames: d.f0.length,
    cent: d.notes.map((n) => Math.round((n.center - Math.round(n.center)) * 100)),
    notes: d.notes.length,
  };
};
log.push({ name: 'dry', ...measure(voice) });
for (const preset of Object.keys(profiles)) {
  const [y] = processPitch([voice], { ...doc, mode: 'auto', params: settings(preset) }, rate);
  log.push({ name: preset, ...measure(y) });
  await save(preset.replace(/[^A-Za-z]/g, ''), y);
}
for (const mode of ['midi', 'graph']) {
  const middle = doc.notes[1],
    d = {
      ...doc,
      mode,
      params: settings('Hard Tune'),
      notes: doc.notes.map((v, i) => ({ ...v, auto: false, midi: i === 1 && mode === 'midi' ? 62 : undefined })),
      points:
        mode === 'graph'
          ? [
              [middle.a, 60],
              [middle.a + rate * 0.4, 62],
              [middle.b, 60],
            ]
          : [],
    };
  const [y] = processPitch([voice], d, rate);
  await save(mode === 'midi' ? 'FollowMIDI' : 'Graph', y);
  log.push({
    name: mode,
    ...measure(y),
    outsideUnchanged: y.every((v, i) => (i >= middle.a && i < middle.b) || voice[i] === v),
  });
}
const s = session(),
  c = { start: 0, length: 4, offset: 0, track: s.tracks[0].id, name: 'Lead' };
const h = harmony(s, c, doc, 0, doc.length, 'Wide Doubles');
const [a, b] = h.clips.map((c) => processPitch([voice], c.pitch, rate)[0]);
const mono = a.map((v, i) => (v + b[i]) / 2);
log.push({ name: 'Wide Doubles', left: stats(a), right: stats(b), mono: stats(mono) });
await save('WideDoubles', a, b);
await save('WideMono', mono);
const f = pitchPyin(voice, rate);
for (const [name, fn] of Object.entries({
  pitchShift: () => pitchShift(voice, rate, { pitchSemitones: 2 }),
  autoTune: () => autoTune(voice, rate, { retuneAmount: 0.55 }).samples,
  pitchCorrectTimevarying: () =>
    pitchCorrectTimevarying(voice.slice(9600, 33600), rate, {
      f0Hz: new Float32Array(47).fill(224),
      targetMode: 'scale',
    }),
})) {
  try {
    const y = fn();
    log.push({ name, frames: y.length, ...stats(y) });
  } catch (e) {
    log.push({ name, error: String(e) });
  }
}
for (const sr of [44100, 48000])
  log.push({ sr, latencySamples: latencyOf({ fs: sr }), latencyMs: (latencyOf({ fs: sr }) / sr) * 1000 });
for (const [name, data] of Object.entries({
  soft: voice.map((v) => v * 0.025),
  low: voice.map((v, i) => voice[i >> 1]),
  rapid: voice.map((v, i) => voice[(i * 4) % voice.length]),
  chord: left,
  quiet: new Float32Array(rate),
})) {
  log.push({ name, ...measure(data) });
}
writeFileSync(out + '/metingen.json', JSON.stringify(log, null, 2));
const long = song(rate, 180).voice;
const t = performance.now(),
  d = analyze(long, rate),
  middle = performance.now();
d.notes.forEach((n) => (n.auto = true));
const [l, r] = processPitch([long, long.slice()], d, rate);
log.push({
  name: '180s',
  analysisMs: middle - t,
  renderMs: performance.now() - middle,
  length: l.length,
  excluded: d.f0.filter((v) => !v).length,
  frames: d.f0.length,
  notes: d.notes.length,
  maxRSSKiB: process.resourceUsage().maxRSS,
  stereo: l.every((v, i) => v === r[i]),
  ...stats(l),
});
writeFileSync(out + '/metingen.json', JSON.stringify(log, null, 2));
