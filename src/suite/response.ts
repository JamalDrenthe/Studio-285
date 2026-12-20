import { Processor } from './dsp';
import { latency, type Device } from './spec';
import { TempoMap } from '../tempo/tempoMap';
import { transform, frameSize as N, sineWindow } from './spectral';

const rate = 48000,
  count = 72000;
function summarize(l: Float32Array, r: Float32Array) {
  const shape: number[] = [],
    stereo: number[] = [],
    bands = Array<number>(N / 2 - 1).fill(0);
  let peak = 0,
    power = 0,
    local = 0;
  const a = new Float64Array(N),
    b = a.slice();
  for (let i = 0; i < count; i++) {
    peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
    power += (l[i] ** 2 + r[i] ** 2) / 2;
    local = Math.max(local, Math.abs(l[i]), Math.abs(r[i]));
    if (i % 300 === 299) {
      shape.push(local);
      local = 0;
    }
    if (i < 48000 && i % 23 === 0) stereo.push(l[i] - r[i], l[i] + r[i]);
  }
  for (const signal of [l, r])
    for (let start = 0; start + N <= count; start += N) {
      for (let i = 0; i < N; i++) a[i] = signal[start + i] * sineWindow[i];
      b.fill(0);
      transform(a, b);
      for (let i = 1; i < N / 2; i++) {
        const bin = i - 1;
        bands[bin] += (a[i] ** 2 + b[i] ** 2) / (N * N);
      }
    }
  return { shape, stereo, bands, peak, rms: Math.sqrt(power / count) };
}
// Isolated snapshot, no AudioContext, transport or project mutation.
export function response(d: Device) {
  const unit = {
    ...d,
    params: { ...d.params },
    range: undefined,
    automation: undefined,
    sidechain: undefined,
  };
  const fx = new Processor(unit, rate, new TempoMap(120)),
    delay = latency(unit, rate);
  const left = new Float32Array(count),
    right = left.slice(),
    outL = left.slice(),
    outR = left.slice();
  let seed = 73;
  for (let i = 0; i < count + delay; i++) {
    if (i < 48000) {
      const t = i / rate,
        env = Math.exp(-8 * (t % 0.25));
      const tone = (hz: number) => Math.sin(t * 2 * Math.PI * hz);
      const noise = ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.24;
      const x = env * (1.05 * tone(220) + 0.32 * tone(93) + 0.19 * tone(1420) + noise);
      left[i] = Math.max(-0.96, Math.min(0.96, x));
      right[i] = 0.62 * left[i] + 0.23 * env * tone(660);
      if (i === 9000) left[i] = 1;
    }
    fx.run(left[i] ?? 0, right[i] ?? 0, i / rate);
    if (i >= delay) {
      outL[i - delay] = fx.l;
      outR[i - delay] = fx.r;
    }
  }
  return { before: summarize(left, right), after: summarize(outL, outR), delay };
}
export type ResponseData = ReturnType<typeof response>;
