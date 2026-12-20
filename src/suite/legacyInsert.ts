import {
  curveValue,
  designKernel,
  FILTER_FACTORY_PRESETS,
  gainAt,
  parseFilterPreset,
  warpX,
} from '../audio/vendor/legacy-cool-edit/domain/effects/fft-filter';
import { hostFft } from '../audio/vendor/legacy-cool-edit/domain/fft';
import { transform } from './spectral';
import type { DelayLine } from './vocalRepair';

const size = 1024,
  block = size / 2;
function kernel(mode: number, rate: number) {
  const name = mode === 2 ? 'Mastering - Heavy & Wide' : 'Kill The Mic Rumble';
  const p = parseFilterPreset(FILTER_FACTORY_PRESETS.find((row) => row.startsWith(name + ','))!).params;
  if (mode === 0) {
    const hz = [
      31, 44, 63, 88, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11300, 16000,
      22000,
    ];
    const gain = [0, 0, 2, 0, 0, 0, -0.5, -3, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1.5, 2, 0];
    return designKernel({
      ...p,
      mode: 'logarithmic',
      min: -18,
      max: 18,
      fftSize: 1600,
      points: hz.map((v, i) => ({
        x: i === 19 ? 4096 : Math.round(warpX((v * 8192) / rate)),
        y: 50 + (gain[i] * 100) / 36,
      })),
    });
  }
  // Inverse transform of the mirrored gain curve replaces the offline
  // quadratic cosine sum. Preserve the same DC and omitted Nyquist bins.
  const n = p.fftSize,
    half = n / 2,
    re = new Float64Array(n),
    im = re.slice();
  for (let i = 0; i < half; i++) {
    re[i] = gainAt(p, curveValue(p, i / half));
    if (i) re[n - i] = re[i];
  }
  hostFft(re, im, -1);
  const result = new Float32Array(n + 1);
  for (let i = 0; i < half; i++) {
    const x = (2 * Math.PI * i) / (n - 2);
    const window =
      mode === 2 ? 1 - ((2 * i + 1) / (n - 1)) ** 2 : 0.42 + 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
    result[half + i] = result[half - i] = (re[i] * window) / n;
  }
  return result;
}
const pair = () => ({ re: new Float64Array(size), im: new Float64Array(size) });
class Convolution {
  private response: ReturnType<typeof pair>[] = [];
  private history: ReturnType<typeof pair>[] = [];
  private sum = pair();
  private tail = pair();
  private index = 0;
  private pos = 0;
  l = 0;
  r = 0;
  constructor(coeffs: Float32Array) {
    for (let i = 0; i < coeffs.length - 1; i += block) {
      const h = pair();
      h.re.set(coeffs.subarray(i, i + block));
      transform(h.re, h.im);
      this.response.push(h);
      this.history.push(pair());
    }
  }
  process(l: number, r: number) {
    const p = this.pos,
      current = this.history[this.index],
      { re, im } = this.sum;
    // One complex FFT carries both real audio channels through a real FIR.
    current.re[p] = l;
    current.im[p] = r;
    this.l = re[p];
    this.r = im[p];
    if (++this.pos < block) return;
    this.pos = 0;
    current.re.fill(0, block);
    current.im.fill(0, block);
    transform(current.re, current.im);
    re.fill(0);
    im.fill(0);
    const n = this.history.length;
    for (let i = 0; i < n; i++) {
      const x = this.history[(this.index + n - i) % n],
        h = this.response[i];
      for (let j = 0; j < size; j++) {
        re[j] += x.re[j] * h.re[j] - x.im[j] * h.im[j];
        im[j] += x.re[j] * h.im[j] + x.im[j] * h.re[j];
      }
    }
    this.index = (this.index + 1) % n;
    transform(re, im, true);
    for (let i = 0; i < block; i++) {
      re[i] = re[i] / size + this.tail.re[i];
      im[i] = im[i] / size + this.tail.im[i];
      this.tail.re[i] = re[i + block] / size;
      this.tail.im[i] = im[i + block] / size;
    }
  }
}
class HighBoost {
  private a = 0;
  private b = 0;
  process(x: number, k: number, c: number) {
    const g = 10 ** 0.3,
      n = 1 + k;
    const u = x + (2 * c * this.a) / n - ((1 - k) * this.b) / n;
    const y = ((1 - k * g) * this.b - 2 * c * this.a + (1 + k * g) * u) / n;
    this.b = this.a;
    this.a = u;
    return y;
  }
}
export class LegacyInsert {
  l = 0;
  r = 0;
  dryL = 0;
  dryR = 0;
  private fir?: Convolution;
  private left = new HighBoost();
  private right = new HighBoost();
  private k = 0;
  private c = 0;
  constructor(
    mode: number,
    rate: number,
    private wait: number,
    private ring: DelayLine,
  ) {
    if (mode !== 1) this.fir = new Convolution(kernel(mode, rate));
    else if (rate >= 24000) {
      this.k = Math.tan((Math.PI * 10000) / rate) / 10 ** 0.15;
      this.c = Math.cos(2 * Math.PI * Math.min(12000 / rate, 0.4999));
    }
  }
  configure() {}
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    this.ring.put(l, r);
    this.dryL = this.ring.read(this.ring.l, this.wait);
    this.dryR = this.ring.read(this.ring.r, this.wait);
    if (this.fir) {
      this.fir.process(l, r);
      l = this.fir.l;
      r = this.fir.r;
    } else if (this.k) {
      l = this.left.process(l, this.k, this.c);
      r = this.right.process(r, this.k, this.c);
    }
    const mix = inside ? (p.amount * p.mix) / 10000 : 0;
    this.l = this.dryL + mix * (l - this.dryL);
    this.r = this.dryR + mix * (r - this.dryR);
  }
}
