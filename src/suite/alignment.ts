// Compare positive energy changes in millisecond bins. A single global
// shift cannot correct tempo drift, so reject ambiguous peaks.
export function estimateOffset(source: Float32Array, reference: Float32Array, rate: number) {
  const n = Math.min(8000, Math.floor((1000 * Math.min(source.length, reference.length)) / rate));
  if (n < 500) return null;
  function onset(x: Float32Array) {
    const env = new Float64Array(n);
    let smooth = 0;
    for (let j = 0; j < n; j++) {
      let energy = 0;
      for (let i = Math.floor((j * rate) / 1000); i < Math.floor(((j + 1) * rate) / 1000); i++)
        energy += x[i] * x[i];
      const v = Math.sqrt(energy);
      env[j] = Math.max(0, v - smooth);
      smooth += 0.18 * (v - smooth);
    }
    return env;
  }
  const a = onset(source),
    b = onset(reference);
  const scores = new Float64Array(301);
  let best = 0;
  for (let shift = -150; shift <= 150; shift++) {
    let xx = 0,
      yy = 0,
      xy = 0;
    for (let i = Math.max(0, -shift); i < Math.min(n, n - shift); i++) {
      xx += a[i] ** 2;
      yy += b[i + shift] ** 2;
      xy += a[i] * b[i + shift];
    }
    const index = shift + 150;
    scores[index] = xy / Math.max(1e-10, Math.sqrt(xx * yy));
    if (scores[index] > scores[best]) best = index;
  }
  if (scores[best] < 0.35 || scores.some((v, i) => Math.abs(i - best) > 8 && v > scores[best] * 0.96))
    return null;
  return best - 150;
}
