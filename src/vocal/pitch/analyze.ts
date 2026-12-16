import * as s from '@libraz/libsonare';
import { defaultKey, hzToMidi, settings, type Pitch, type Key } from './model';
export function findKeys(samples: Float32Array, rate: number, source: string): Key[] {
  if (samples.length < rate * 0.25 || !samples.some((v) => Math.abs(v) > 0.001)) return [];
  const x = samples.subarray(0, rate * 60);
  const k = s.detectKey(x, rate);
  return [k, ...s.detectKeyCandidates(x, rate).map((c) => c.key)]
    .filter((k, i, all) => all.findIndex((q) => q.name === k.name) === i)
    .slice(0, 3)
    .map((k) => ({
      ...defaultKey,
      root: k.root,
      mode: k.mode === 'minor' ? 'minor' : 'major',
      source: source.slice(0, 512),
    }));
}
export function analyze(x: Float32Array, rate: number, progress = (n: number) => {}): Pitch {
  const hop = Math.round(rate / 100),
    f0: number[] = [];
  // Bounded pYIN trellises, with context on both sides of each 12 second core.
  for (let i = 0; i < x.length; i += 1200 * hop) {
    const a = Math.max(0, i - hop * 30),
      b = Math.min(x.length, i + 1230 * hop);
    const data = x.slice(a, b);
    if (data.length < 4096) {
      let y = new Float32Array(4096);
      y.set(data);
      const p = s.pitchPyin(y, rate, { hopLength: hop, f0MaxHz: 1200 });
      for (let j = 0; j < data.length; j += hop)
        f0.push(p.voicedFlag[j] ? Math.round(100 * hzToMidi(p.f0[j])) : 0);
    } else {
      const p = s.pitchPyin(data, rate, { hopLength: hop, f0MaxHz: 1200 });
      for (let j = i; j < Math.min(x.length, i + 1200 * hop); j += hop) {
        const k = (j - a) / hop;
        f0.push(p.voicedFlag[k] && p.f0[k] > 0 ? Math.round(100 * hzToMidi(p.f0[k])) : 0);
      }
    }
    progress(Math.min(1, (i + 1200 * hop) / x.length));
  }
  const raw = s.extractNotes(x, rate, {
    f0Hz: Float32Array.from(f0, (v) => (v ? 440 * 2 ** ((v / 100 - 69) / 12) : 0)),
    voiced: Uint8Array.from(f0, (v) => +!!v),
    frameRate: rate / hop,
    minNoteMs: 40,
  });
  const notes = raw
    .map((n) => {
      const a = n.onsetSample,
        b = Math.min(x.length, n.offsetSample);
      let power = 0;
      for (let j = a; j < b; j++) power += x[j] ** 2;
      return { a, b, center: hzToMidi(n.medianHz), level: Math.sqrt(power / Math.max(1, b - a)) };
    })
    .filter((n) => n.b > n.a && Number.isFinite(n.center));
  return {
    v: 1,
    engine: 'JD1',
    rate,
    length: x.length,
    hop,
    f0,
    notes,
    params: settings(),
    mode: 'pitch',
    key: defaultKey,
    bypass: false,
    range: [0, x.length],
    points: [],
    smooth: false,
  };
}
