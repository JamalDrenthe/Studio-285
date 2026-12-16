import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Processor, db } from '../src/suite/dsp';
import { device, validDevice, validRack, latency, patterns } from '../src/suite/spec';
import { learn, impulse } from '../src/suite/spectral';
import { identify, stable } from '../src/suite/analysis';
import { TempoMap } from '../src/tempo/tempoMap';
import { validTrackPlugins, session, validPreset } from '../src/vocal/model';
import { draft, changes } from '../src/suite/edit';
import { encodeStereoWav } from '../src/audio/wavExport';
import * as s from '@libraz/libsonare';
const rate = 48000;
const map = new TempoMap(120);
test('JD Key · actual WebAssembly, silent, tonic, 4 metronomes and repeated windows', async () => {
  await s.init({ wasmBinary: readFileSync(new URL(import.meta.resolve('@libraz/libsonare/wasm'))) });
  const x = new Float32Array(rate * 12);
  assert.equal(identify(x, rate, 'empty').bpm, undefined);
  for (const bpm of [80, 100, 120, 140]) {
    x.fill(0);
    for (let t = 0; t < x.length - 1000; t += (rate * 60) / bpm)
      for (let i = 0; i < 960; i++) x[Math.round(t) + i] = Math.sin(i * 0.27) * Math.exp(-i / 300);
    const r = identify(x, rate, 'metronome', false, true);
    console.log('BPM / WASM / refined / live', bpm, r.raw, r.bpm, r.streamBpm);
    assert.ok(Math.abs(r.bpm! - bpm) < 1);
    assert.equal(r.keys.length, 0);
  }
  for (let i = 0; i < x.length; i++)
    x[i] = [130.81, 261.63, 329.63, 392].reduce(
      (a, h) => a + 0.16 * Math.sin((i * 2 * Math.PI * h) / rate),
      x[i] * 0.32,
    );
  const r = identify(x, rate, 'tonic', true);
  console.log('tonic', r.keys[0], r.sections.length);
  assert.equal(r.keys[0].root, 0);
  assert.equal(r.keys[0].mode, 'major');
  assert.ok(stable([119.7, 120.2], 120));
});
test('Bedroom Vocal reserves the marked word for the echo, without learning noise from the voice', () => {
  const song = session();
  song.bpm = 120;
  const t = song.tracks[0];
  t.mix.live.deEss = 0;
  const clip = {
    id: 'lead',
    name: 'Lead',
    track: t.id,
    asset: 'test',
    offset: 0,
    start: 2,
    length: 8,
    trim: 0,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  };
  song.clips = [clip];
  const span = { start: 5, end: 5.75 };
  const chain = 'Bedroom Vocal';
  const preset = draft(song, t, { id: 'jd-clean', chain, span }, clip);
  assert.equal(preset.d.params.mode, 0);
  assert.equal(preset.d.profile, undefined);
  assert.equal(preset.d.range, undefined);
  assert.deepEqual(preset.extra[1].range, [13440, 14880]);
  const result = changes(song, t, preset, chain);
  assert.ok(validPreset(result.tracks[0].mix));
  assert.equal(result.tracks[0].mix.live.deEss, 4);
  assert.equal(t.mix.live.deEss, 0);
  assert.equal(result.tracks[0].plugins?.find((x) => x.id === 'vocal-de-esser')?.enabled, true);
  assert.equal(draft(song, t, { id: 'jd-clean', span }, clip).d.params.mode, 1);
});
test('Legacy slots, six unique identities, reorder and persisted automation', () => {
  const rows = [
    device('jd-echo'),
    device('jd-grid'),
    device('jd-clean'),
    device('jd-echo'),
    device('jd-guard'),
    device('jd-space'),
  ];
  rows[3].automation = {
    feedback: {
      points: [
        [0, 2],
        [8000, 55],
      ],
      shape: 'linear',
    },
  };
  assert.ok(validTrackPlugins(rows));
  assert.ok(validRack(rows));
  assert.ok(!validRack([...rows, rows[0]]));
  assert.ok(!validDevice({ ...rows[0], params: { ...rows[0].params, feedback: 123 } }));
  assert.ok(validTrackPlugins([{ id: 'room-and-delay', enabled: true }]));
  const a = JSON.parse(JSON.stringify(rows))
    .reverse()
    .find((x: any) => x.uid === rows[3].uid);
  assert.deepEqual(a, rows[3]);
});
for (const sr of [44100, 48000]) {
  test('Learn Noise · open gate and sustained partials ' + sr, () => {
    let seed = 285;
    const noise = () => 0.04 * ((seed = (seed * 16807) % 2147483647) / 1073741824 - 1);
    const x = Float32Array.from({ length: sr }, noise),
      d = device('jd-clean');
    assert.throws(() => learn(x.slice(0, 200), sr, 'short'));
    assert.throws(() => learn(new Float32Array(sr), sr, 'silent'));
    d.params.mode = 1;
    d.profile = learn(x, sr, 'room').profile;
    const fx = new Processor(d, sr, map);
    let a = 0,
      b = 0,
      c = 0,
      z = 0;
    for (let i = 0; i < sr * 3; i++) {
      const y = noise(),
        voice = 0.25 * Math.sin((i * 2 * Math.PI * 220) / sr) + 0.06 * Math.sin((i * 2 * Math.PI * 660) / sr);
      fx.run(y + (i >= sr ? voice : 0), i >= sr ? voice : 0, i / sr);
      if (i > 0.35 * sr && i < sr) {
        a += y * y;
        b += fx.l ** 2;
      }
      if (i > sr * 2) {
        c += voice ** 2;
        z += fx.r ** 2;
      }
    }
    console.log('reduction / voice change dB', 10 * Math.log10(a / b), 10 * Math.log10(z / c));
    assert.ok(10 * Math.log10(a / b) >= 6);
    assert.ok(Math.abs(10 * Math.log10(z / c)) <= 1);
  });
  test('Echo · wet onset, tempo and selected throw ' + sr, () => {
    for (const [bpm, division, feel, ms] of [
      [120, 3, 0, 500],
      [120, 4, 0, 250],
      [120, 4, 1, 375],
      [120, 4, 2, 1000 / 6],
      [90, 3, 0, 2000 / 3],
    ]) {
      const d = device('jd-echo');
      Object.assign(d.params, { division, feel, mix: 100, feedback: 0 });
      const fx = new Processor(d, sr, new TempoMap(bpm));
      let first = -1;
      for (let i = 0; i < sr; i++) {
        fx.run(+!i, +!i, i / sr);
        if (first < 0 && Math.abs(fx.l) > 0.01) first = i;
        assert.equal(fx.r, 0);
      }
      assert.ok(Math.abs((1000 * first) / sr - ms) <= 1);
    }
    const d = device('jd-echo');
    d.range = [480, 960];
    d.params.mix = 100;
    const fx = new Processor(d, sr, map);
    for (let i = 0; i < sr * 1.5; i++) {
      const v = +(i === 0 || i === sr / 4);
      fx.run(v, v, i / sr);
      if (i === sr / 2) assert.equal(fx.l, 0);
      if (i === sr * 0.75) assert.ok(fx.l > 0.1);
      if (i === sr * 1.25) assert.ok(fx.r > 0.05);
    }
  });
  test('PeakGuard · linked, impulse edges, float and independent PCM decode ' + sr, async () => {
    for (const ahead of [0, 5, 20]) {
      const d = device('jd-guard');
      Object.assign(d.params, { ahead, attack: 10 });
      const fx = new Processor(d, sr, map),
        left = new Float32Array(sr),
        right = left.slice(),
        n = latency(d, sr);
      let peak = 0;
      for (let i = 0; i < sr + n; i++) {
        const x = i >= sr ? 0 : i === 0 || i === sr - 1 ? 10 : 4 * Math.sin(i * 0.33);
        fx.run(x, x * -0.3, i / sr);
        if (i < n) continue;
        left[i - n] = fx.l;
        right[i - n] = fx.r;
        peak = Math.max(peak, Math.abs(fx.l), Math.abs(fx.r));
        assert.ok(Math.abs(fx.r + 0.3 * fx.l) < 0.00001);
      }
      assert.ok(peak <= db(-1) && peak > 0.8);
      assert.ok(left[0] && left[sr - 1]);
      const wav = new DataView(
        await encodeStereoWav({
          length: sr,
          sampleRate: sr,
          getChannelData: (i) => (i ? right : left),
        }).arrayBuffer(),
      );
      let max = 0;
      for (let i = 44; i < wav.byteLength; i += 2) max = Math.max(max, Math.abs(wav.getInt16(i, true)) / 32768);
      console.log('ceiling float / PCM', sr, ahead, 20 * Math.log10(peak), 20 * Math.log10(max));
      assert.ok(max <= db(-1));
    }
  });
  test('Grid · sixteenth, stop, strict return, 3/4 and tempo transition ' + sr, () => {
    const d = device('jd-grid', 'Stutter 1/16'),
      fx = new Processor(d, sr, map);
    for (let i = 0; i < sr; i++) {
      fx.run(+(i === 150), 0, i / sr);
      if (Math.abs(i - sr / 8 - 150) < 0.51) assert.ok(fx.l > 0.45);
    }
    const q = device('jd-grid', 'Tape Stop');
    q.range = [960, 1920];
    const stop = new Processor(q, sr, new TempoMap(120, [{ startTick: 1920, bpm: 90 }]), 960, 3);
    for (let i = 0; i < sr * 2; i++) {
      stop.run(1, -1, i / sr);
      if (i === sr - 1) assert.ok(stop.l < 0.002);
      if (i >= sr) assert.equal(stop.l, 1);
      assert.equal(stop.r, -stop.l);
    }
  });
}
test('Space · deterministic stereo IR and distinct rooms', () => {
  const d = device('jd-space');
  const x = impulse(d.params, rate);
  assert.deepEqual(x, impulse(d.params, rate));
  assert.notDeepEqual(x[0], x[1]);
  assert.notDeepEqual(x, impulse({ ...d.params, mode: 2 }, rate));
});
test('All twelve patterns · deterministic across restarts', () => {
  for (const preset of patterns) {
    const d = device('jd-grid', preset),
      x = new Processor(d, rate, map),
      y = new Processor(d, rate, map);
    let diff = 0;
    for (let i = 0; i < rate * 2; i++) {
      const v = Math.sin(i * 0.03);
      x.run(v, v, i / rate);
      y.run(v, v, i / rate);
      assert.equal(x.r, y.l);
      diff += Math.abs(x.l - v);
    }
    assert.equal(diff > 1, preset !== 'Normal');
  }
});
test('180 seconds stereo · automation and sample bounds', () => {
  const d = device('jd-guard');
  d.automation = {
    threshold: {
      shape: 'smooth',
      points: [
        [0, -3],
        [4800, -12],
      ],
    },
  };
  const fx = new Processor(d, rate, map),
    start = performance.now();
  let peak = 0;
  for (let i = 0; i < rate * 180; i++) {
    fx.run(i % 5000 ? 0 : 4, 0.03, i / rate);
    peak = Math.max(peak, Math.abs(fx.l));
  }
  assert.ok(peak <= db(-1) && peak > 0);
  console.log('180s limiter ms, rss MiB', performance.now() - start, process.memoryUsage().rss / 1048576);
});
