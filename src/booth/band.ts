import { frameSize as N, hopSize as H, sineWindow as w, transform } from '../suite/spectral';
export function crossing(x: Float32Array, index: number, radius: number, min = 0, max = x.length) {
  for (let d = 0; d <= radius; d++)
    for (const i of [index - d, index + d]) {
      if (i < min || i > max || i <= 0 || i >= x.length) continue;
      if (x[i] === 0 || x[i] * x[i - 1] < 0) return i;
    }
  return index;
}
export function editBand(x: Float32Array, rate: number, low: number, high: number, db: number) {
  if (!(rate > 0 && low >= 0 && high > low && high <= rate / 2 && db >= -60 && db <= 12))
    throw Error('Check band and gain');
  const mask = Float64Array.from({ length: N }, (_, i) => {
    const f = (Math.min(i, N - i) * rate) / N;
    return f >= low && f <= high ? 10 ** (db / 20) - 1 : 0;
  });
  if (db !== 0 && !mask.some(Boolean)) throw Error('Band is narrower than one FFT bin. Widen it.');
  const r = new Float64Array(N),
    m = r.slice(),
    delta = new Float64Array(x.length);
  for (let start = H - N; start < x.length; start += H) {
    for (let i = 0; i < N; i++) r[i] = (x[start + i] ?? 0) * w[i];
    m.fill(0);
    transform(r, m);
    for (let i = 0; i < N; i++) {
      r[i] *= mask[i];
      m[i] *= mask[i];
    }
    transform(r, m, true);
    // Four overlapping squared sine windows sum to two. The inverse FFT is unscaled.
    for (let i = Math.max(0, -start); i < Math.min(N, x.length - start); i++)
      delta[start + i] += (r[i] * w[i]) / (2 * N);
  }
  const edge = Math.max(1, Math.min(rate * 0.005, (x.length - 1) / 2));
  return x.map((v, i) => v + delta[i] * Math.min(1, i / edge, (x.length - 1 - i) / edge));
}
