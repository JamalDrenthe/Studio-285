import type { DeviceId } from './spec';
import type { DelayLine } from './vocalRepair';
export const masterIds = new Set<DeviceId>([
  'jd-linear-eq',
  'jd-maximizer',
  'jd-band-width',
  'jd-harmonics',
  'jd-dither',
]);
type Params = Record<string, number>;
export class Master {
  l = 0;
  r = 0;
  dryL = 0;
  dryR = 0;
  private kernel = new Float64Array(64);
  private freq = -1;
  private a = 0;
  private b = 0;
  private split = 0;
  private low = 1;
  private high = 1;
  private gain = 1;
  private release = 0;
  private seed = 1985285;
  constructor(
    private id: DeviceId,
    private rate: number,
    private line: DelayLine,
  ) {}
  private noise() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  configure(p: Params) {
    this.low = 10 ** ((p.lowGain ?? p.drive ?? 0) / 20);
    this.high = 10 ** ((p.highGain ?? p.ceiling ?? 0) / 20);
    this.release = 1 - Math.exp(-1000 / (this.rate * (p.release ?? 100)));
    if (!p.frequency || p.frequency === this.freq) return;
    this.freq = p.frequency;
    const w = 2 * Math.PI * Math.min(0.49, p.frequency / this.rate);
    this.split = 1 - Math.exp(-w);
    if (this.id !== 'jd-linear-eq') return;
    let sum = 0;
    for (let i = 0; i < 64; i++) {
      const v = i ? (Math.sin(w * i) / i) * (0.5 + 0.5 * Math.cos((Math.PI * i) / 63)) : w;
      this.kernel[i] = v;
      sum += i ? 2 * v : v;
    }
    for (let i = 0; i < 64; i++) this.kernel[i] /= sum;
  }
  process(l: number, r: number, p: Params, inside: boolean) {
    this.dryL = l;
    this.dryR = r;
    let x = l,
      y = r;
    switch (this.id) {
      case 'jd-linear-eq': {
        const b = this.line;
        b.put(l, r);
        this.dryL = b.read(b.l, 63);
        this.dryR = b.read(b.r, 63);
        let u = this.dryL * this.kernel[0],
          v = this.dryR * this.kernel[0];
        for (let i = 1; i < 64; i++) {
          u += this.kernel[i] * (b.read(b.l, 63 - i) + b.read(b.l, 63 + i));
          v += this.kernel[i] * (b.read(b.r, 63 - i) + b.read(b.r, 63 + i));
        }
        x = this.high * this.dryL + (this.low - this.high) * u;
        y = this.high * this.dryR + (this.low - this.high) * v;
        break;
      }
      case 'jd-maximizer': {
        const bound = this.high / Math.max(1e-12, Math.abs(l), Math.abs(r));
        this.gain = Math.min(bound, this.gain + this.release * (this.low - this.gain));
        x *= this.gain;
        y *= this.gain;
        break;
      }
      case 'jd-band-width': {
        const side = (l - r) / 2,
          mid = (l + r) / 2;
        this.a += this.split * (side - this.a);
        const width = (this.a * p.bass + (side - this.a) * p.treble) / 100;
        x = mid + width;
        y = mid - width;
        break;
      }
      case 'jd-harmonics': {
        this.a += this.split * (l - this.a);
        this.b += this.split * (r - this.b);
        const u = (l - this.a) * p.drive,
          v = (r - this.b) * p.drive;
        x += ((Math.tanh(u) - u) * p.amount) / 100 / p.drive;
        y += ((Math.tanh(v) - v) * p.amount) / 100 / p.drive;
        break;
      }
      case 'jd-dither': {
        const n = 2 ** (15 + 4 * p.bits);
        x = Math.round(l * n + this.noise() - this.noise()) / n;
        y = Math.round(r * n + this.noise() - this.noise()) / n;
        break;
      }
    }
    const m = inside ? p.mix / 100 : 0;
    this.l = this.dryL + m * (x - this.dryL);
    this.r = this.dryR + m * (y - this.dryR);
  }
}
