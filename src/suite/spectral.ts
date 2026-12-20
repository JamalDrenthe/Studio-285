import type { Device, Noise } from './spec';
const N = 1024,
  H = 256,
  B = 513;
const windowing = Float64Array.from({ length: N }, (_, i) => Math.sin((Math.PI * i) / N));
const cos = windowing.map((_, i) => Math.cos((2 * Math.PI * i) / N)),
  sin = windowing.map((_, i) => Math.sin((2 * Math.PI * i) / N));
export { N as frameSize, H as hopSize, windowing as sineWindow };
export function transform(r: Float64Array, m: Float64Array, inv = false) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = r[i],
        b = m[i];
      r[i] = r[j];
      m[i] = m[j];
      r[j] = a;
      m[j] = b;
    }
  }
  for (let step = 2; step <= N; step *= 2) {
    const half = step / 2;
    for (let j = 0; j < half; j++) {
      const k = (j * N) / step,
        c = cos[k],
        s = inv ? sin[k] : -sin[k];
      for (let i = j; i < N; i += step) {
        const a = i + half,
          u = c * r[a] - s * m[a],
          v = c * m[a] + s * r[a];
        r[a] = r[i] - u;
        m[a] = m[i] - v;
        r[i] += u;
        m[i] += v;
      }
    }
  }
}
export function learn(x: Float32Array, rate: number, source: string) {
  if (x.length < 0.5 * rate || x.length > 3 * rate) throw Error('Select 0.5 to 3 seconds of room tone.');
  const r = new Float64Array(N),
    m = r.slice(),
    power = Array(B).fill(0) as number[];
  let count = 0,
    max = 0,
    min = Infinity,
    sum = 0;
  for (let i = 0; i + N <= x.length; i += H) {
    let e = 0;
    for (let j = 0; j < N; j++) {
      const v = x[i + j];
      r[j] = v * windowing[j];
      e += v * v;
    }
    max = Math.max(e, max);
    min = Math.min(e, min);
    sum += e;
    count++;
    m.fill(0);
    transform(r, m);
    for (let j = 0; j < B; j++) power[j] += r[j] ** 2 + m[j] ** 2;
  }
  const floor = 10 * Math.log10(sum / (count * N));
  if (!Number.isFinite(floor) || floor < -106) throw Error('Digital silence. Select audible room tone.');
  for (let j = 0; j < B; j++) power[j] /= count;
  const profile: Noise = { source, rate, power, floor };
  const tonal = Math.max(...power.slice(Math.ceil((130 * N) / rate))) / power.reduce((a, b) => a + b, 0);
  return {
    profile,
    warning:
      max > min * 6 || tonal > 0.12 ? 'Possible speech or music. Check Noise Only or select fresh room tone.' : '',
  };
}
// sqrt Hann at both ends, four overlaps. The dry path uses the same 1024 sample delay.
export class Spectral {
  private block = new Float64Array(N);
  private ola = this.block.slice();
  private r = this.block.slice();
  private m = this.block.slice();
  private power = new Float64Array(B);
  private env = new Float64Array(B).fill(1);
  private target = this.env.slice();
  private pos = 0;
  private frames = 0;
  dry = 0;
  constructor(
    public d: Device,
    public rate: number,
  ) {
    if (d.params.mode === 1) {
      if (!d.profile) throw Error('Select room tone and click Learn Noise first.');
      const h = d.profile;
      for (let i = 0; i < B; i++) this.power[i] = h.power[Math.round((i * rate) / h.rate)] ?? 0;
    }
  }
  process(v: number) {
    const i = this.pos;
    this.dry = this.block[i];
    this.block[i] = v;
    const out = this.ola[i];
    this.ola[i] = 0;
    this.pos = (i + 1) & 1023;
    if (this.pos % H === 0) this.frame();
    return out;
  }
  frame() {
    const { r, m, pos, power, env, target } = this,
      p = this.d.params;
    for (let i = 0; i < N; i++) r[i] = this.block[(i + pos) & 1023] * windowing[i];
    m.fill(0);
    transform(r, m);
    const strength = 10 ** (p.floor / 10) * 2.6,
      minimum = 10 ** (-p.minimum / 20),
      smooth = p.smooth / 100;
    for (let i = 0; i < B; i++) {
      const e = r[i] * r[i] + m[i] * m[i];
      if (!p.mode) {
        // Slow upward tracking. Exclude prominent tones from the running background.
        const frameNoise = Math.min(e, 1.5);
        power[i] += (frameNoise - power[i]) * (frameNoise < power[i] ? 0.15 : this.frames < 12 ? 0.16 : 0.0015);
      }
      target[i] = Math.max(minimum, 1 - (strength * power[i]) / (e + 1e-20));
    }
    this.frames++;
    for (let i = 0; i < B; i++) {
      const g = target[i],
        blend = g + (Math.max(g, (target[i - 1] ?? g) + (target[i + 1] ?? g) - 1) - g) * 0.22;
      env[i] += (blend - env[i]) * (blend > env[i] ? 0.85 : 1 - smooth);
      const amp = 1 + ((env[i] - 1) * p.reduction) / 100;
      r[i] *= amp;
      m[i] *= amp;
      if (i && i < 512) {
        r[N - i] = r[i];
        m[N - i] = -m[i];
      }
    }
    transform(r, m, true);
    for (let i = 0; i < N; i++) this.ola[(i + pos) & 1023] += (r[i] * windowing[i]) / (2 * N);
  }
}
export function impulse(p: Record<string, number>, rate: number) {
  const size = Math.round(rate * p.decay);
  let seed = p.seed + 821 * p.mode;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;
  return [0, 1].map((ch) => {
    const a = new Float32Array(size);
    let last = 0;
    const distance = 0.002 + 0.00022 * p.size,
      alpha = 1 - 0.009 * p.damping;
    for (let i = 0; i < size; i++) {
      const t = i / rate;
      const noise = rand();
      last += alpha * (noise - last);
      const envelope = Math.exp((-6.909 * i) / size) * (p.mode === 4 ? Math.min(1, t / 0.09) : 1);
      a[i] = rand() < p.diffuse * 0.02 - 1 ? last * envelope * p.tail * 0.01 * Math.sqrt(44 / size) : 0;
    }
    for (let i = 0; i < 7; i++) {
      const j = Math.round(rate * distance * i * (1 + 0.07 * ch + 0.04 * p.mode));
      if (j < size) a[j] += (p.early * 0.01 * (i ? rand() : 1)) / (1 + i * 0.36);
    }
    return a;
  });
}
