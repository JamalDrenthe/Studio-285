import { integrated } from './loudness';
import { transform, sineWindow } from './spectral';

export type Capture = { left: Float32Array; right: Float32Array; rate: number };
const db = (n: number) => 20 * Math.log10(Math.max(1e-8, n));
export function inspect({ left, right, rate }: Capture) {
  const length = Math.min(left.length, right.length, rate * 8);
  if (!length || rate < 8000) throw Error('Empty capture');
  let ll = 0,
    rr = 0,
    lr = 0,
    peak = 0,
    focus = 0,
    energy = 0,
    top = 0;
  const line: number[] = [],
    xy: number[][] = [];
  for (let i = 0; i < length; i++) {
    const l = left[i],
      r = right[i];
    ll += l * l;
    rr += r * r;
    lr += l * r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    energy += l * l + r * r;
    if (i % 1024 === 1023) {
      if (energy > top) {
        top = energy;
        focus = i - 1023;
      }
      energy = 0;
    }
  }
  const x = ll >= rr ? left : right;
  for (let i = 0; i < Math.min(512, length - focus); i++) {
    line.push(x[focus + i]);
    xy.push([left[focus + i], right[focus + i]]);
  }
  const power = new Float64Array(513),
    image: number[][] = [];
  const a = new Float64Array(1024),
    b = a.slice();
  let bass = 0,
    air = 0,
    total = 0;
  for (let j = 0; j < 96; j++) {
    const start = Math.floor((j * Math.max(0, length - 1024)) / 95);
    b.fill(0);
    for (let i = 0; i < 1024; i++) a[i] = (x[start + i] ?? 0) * sineWindow[i];
    transform(a, b);
    const col = Array<number>(64).fill(-100);
    for (let i = 1; i <= 512; i++) {
      const p = (a[i] ** 2 + b[i] ** 2) / 1024 ** 2,
        f = (i * rate) / 1024;
      power[i] += p / 96;
      total += p;
      if (f < 300) bass += p;
      if (f > 4000) air += p;
      const band = Math.floor((i - 1) / 8);
      col[band] = Math.max(col[band], db(Math.sqrt(p)));
    }
    image.push(col);
  }
  const spectrum = Array.from(power, (p) => db(Math.sqrt(p)));
  const start = Math.min(focus, Math.max(0, length - 8192)),
    n = Math.min(length - start, 8192);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[start + i];
  mean /= n;
  let pitch = 0,
    best = 0,
    prev = 0,
    prior = 0;
  const first = Math.max(2, Math.floor(rate / 1500) - 1);
  const last = Math.min(Math.floor(n / 2), Math.ceil(rate / 55) + 1);
  for (let lag = first; lag <= last; lag++) {
    let cross = 0,
      u = 0,
      v = 0;
    for (let i = 0; i < n - lag; i += 2) {
      const l = x[start + i] - mean,
        r = x[start + i + lag] - mean;
      cross += l * r;
      u += l * l;
      v += r * r;
    }
    const c = cross / Math.max(1e-12, Math.sqrt(u * v));
    if (lag >= first + 2 && prev > 0.7 && prev > prior && prev >= c && prev > best + 0.02) {
      // Vertex of the parabola through three adjacent correlation samples.
      const offset = (c - prior) / (2 * (2 * prev - prior - c));
      pitch = rate / (lag - 1 + offset);
      best = prev;
    }
    prior = prev;
    prev = c;
  }
  return {
    lufs: integrated(left, right, rate, length),
    rate,
    length,
    spectrum,
    image,
    line,
    xy,
    peak: db(peak),
    rms: db(Math.sqrt((ll + rr) / (2 * length))),
    phase: lr / Math.max(1e-15, Math.sqrt(ll * rr)),
    pitch,
    bass: bass / (total || 1),
    air: air / (total || 1),
  };
}
export type Reading = ReturnType<typeof inspect>;
export function similarity(a: Reading, b: Reading) {
  let xy = 0,
    xx = 0,
    yy = 0;
  for (let hz = 50; hz < Math.min(a.rate, b.rate) / 2; hz += 50) {
    const x = 10 ** (a.spectrum[Math.round((hz * 1024) / a.rate)] / 20),
      y = 10 ** (b.spectrum[Math.round((hz * 1024) / b.rate)] / 20);
    xy += x * y;
    xx += x * x;
    yy += y * y;
  }
  return a.peak <= -150 || b.peak <= -150 ? 0 : Math.min(1, xy / Math.sqrt(xx * yy));
}
