import * as s from '@libraz/libsonare';
import { findKeys } from '../vocal/pitch/analyze';
import type { Key } from '../vocal/pitch/model';
export type Findings = {
  bpm?: number;
  raw?: number;
  alternative?: number;
  beats: number[];
  keys: Key[];
  sections: { time: number; label: string }[];
  streamBpm?: number;
};
export function identify(
  samples: Float32Array,
  rate: number,
  name: string,
  details = false,
  stream = false,
): Findings {
  const x = samples.subarray(0, rate * 180);
  const output: Findings = { beats: [], keys: [], sections: [] };
  if (x.length < rate * 0.5) return output;
  let peak = 0;
  for (const y of x) peak = Math.max(peak, Math.abs(y));
  if (peak < 0.0001) return output;
  // Separate short impulses from sustained musical energy. Never infer a scale from clicks.
  const frame = Math.round(rate * 0.01),
    onsets: number[] = [];
  let last = 0,
    active = 0,
    periodic = 0,
    checks = 0;
  for (let i = 0; i + frame < x.length; i += frame) {
    let energy = 0;
    for (let j = i; j < i + frame; j++) energy += x[j] * x[j];
    const level = Math.sqrt(energy / frame);
    if (level > Math.max(0.00005, peak * 0.02)) {
      if (level > Math.max(last * 2.7, peak * 0.055) && i / rate - (onsets.at(-1) ?? -1) > 0.14)
        onsets.push(i / rate);
      active++;
      if (i + frame * 4 < x.length && Math.floor(i / frame) % 10 === 0) {
        let best = 0;
        for (let lag = Math.ceil(rate / 900); lag <= rate / 75; lag += 3) {
          let dot = 0,
            den = 0;
          for (let j = i; j < i + frame * 2; j += 4) {
            const a = x[j],
              b = x[j + lag];
            dot += 2 * a * b;
            den += a * a + b * b;
          }
          best = Math.max(best, dot / (den + 1e-14));
        }
        if (best > 0.47) periodic++;
        checks++;
      }
    }
    last = level;
  }
  if ((active * frame) / x.length > 0.28 && checks >= 3 && periodic / checks > 0.35) {
    output.keys = findKeys(x, rate, name);
    if (details) {
      const seg = s.analyzeSections(x, rate).sections;
      const chords = s.detectChords(x, rate).chords;
      output.sections = seg
        .slice(0, 40)
        .map((v) => {
          const block = x.subarray(Math.round(rate * v.startSec), Math.round(rate * v.endSec));
          const key = block.length >= rate ? s.detectKey(block, rate).name : '';
          return { time: v.startSec, label: (v.name + ' ' + key).trim() };
        })
        .concat(chords.slice(0, 180).map((c) => ({ time: c.startSec, label: c.name })))
        .sort((a, b) => a.time - b.time);
    }
  }
  if (x.length >= rate * 2) {
    output.raw = s.detectBpm(x, rate);
    output.beats = Array.from(s.detectBeats(x, rate)).filter((t) => t >= 0 && t < x.length / rate);
    if (output.beats.length >= 3 && output.raw) output.bpm = output.raw;
    // Fit the unquantized long interval when the onsets form an unambiguous click train.
    if (onsets.length >= 4) {
      const dt = (onsets.at(-1)! - onsets[0]) / (onsets.length - 1);
      if (dt > 0.19 && onsets.every((t, i) => Math.abs(t - onsets[0] - i * dt) < 0.018)) {
        output.beats = onsets;
        output.bpm = 60 / dt;
      }
    }
    if (stream) {
      const analyzer = new s.StreamAnalyzer({ sampleRate: rate });
      try {
        for (let j = 0; j < x.length; j += 2048) analyzer.process(x.subarray(j, j + 2048));
        output.streamBpm = analyzer.stats().estimate.bpm ?? undefined;
      } finally {
        analyzer.destroy();
      }
    }
  }
  return output;
}
export function stable(history: number[], bpm: number) {
  if (!bpm) return false;
  history.push(bpm);
  if (history.length > 3) history.shift();
  return history.length === 3 && Math.max(...history) - Math.min(...history) < 1.5;
}
