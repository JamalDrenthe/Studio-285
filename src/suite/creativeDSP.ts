import type { DeviceId } from './spec';
import type { DelayLine } from './vocalRepair';
export const creativeIds = new Set<DeviceId>([
  'jd-chorus',
  'jd-flanger',
  'jd-phaser',
  'jd-vibrato',
  'jd-distortion',
  'jd-crusher',
  'jd-filter',
  'jd-ring',
  'jd-shift',
  'jd-granular',
  'jd-shimmer',
  'jd-resonator',
  'jd-lofi',
]);
export const bufferSeconds = (id: DeviceId) =>
  id === 'jd-shimmer' || id === 'jd-granular'
    ? 0.17
    : ['jd-flanger', 'jd-vibrato', 'jd-chorus', 'jd-resonator'].includes(id)
      ? 0.03
      : id === 'jd-shift'
        ? 0.008
        : 0;
const tau = Math.PI * 2;
const hilbert = Float64Array.from({ length: 32 }, (_, i) => {
  const k = i * 2 - 31;
  return (2 * (0.54 + 0.46 * Math.cos((Math.PI * k) / 31))) / (Math.PI * k);
});
type Params = Record<string, number>;
function allpass(s: Float64Array, x: number, a: number) {
  for (let i = 0; i < 4; i++) {
    const y = s[i] - a * x;
    s[i] = x + a * y;
    x = y;
  }
  return ySafe(x);
}
function ySafe(x: number) {
  return Math.max(-16, Math.min(16, x));
}
export class Creative {
  l = 0;
  r = 0;
  dryL = 0;
  dryR = 0;
  private phase = 0;
  private step = 0;
  private split = 0;
  private count = 0;
  private steps = 1;
  private left = new Float64Array(4);
  private right = new Float64Array(4);
  private a = 0;
  private b = 0;
  private h = 0;
  private j = 0;
  constructor(
    private id: DeviceId,
    private rate: number,
    private line: DelayLine,
  ) {}
  configure(p: Params) {
    this.split = 1 - Math.exp((-tau * (p.frequency ?? 800)) / this.rate);
    this.steps = 2 ** (Math.round(p.bits ?? 8) - 1);
    this.step = (p.rate ?? p.shiftHz ?? p.frequency ?? 0) / this.rate;
    if (this.id === 'jd-shimmer' || this.id === 'jd-granular')
      this.step = (1 - 2 ** ((p.pitch ?? 12) / 12)) / ((this.rate * (p.grainMs ?? 60)) / 1000);
  }
  process(l: number, r: number, p: Params, inside: boolean) {
    const b = this.line,
      s = this.rate / 1000,
      phase = this.phase;
    this.phase += this.step;
    this.phase -= Math.floor(this.phase);
    this.dryL = l;
    this.dryR = r;
    let x = l,
      y = r;
    const wave = Math.sin(tau * phase);
    switch (this.id) {
      case 'jd-distortion': {
        const dc = Math.atan(p.bias * p.drive);
        x = ((Math.atan((l + p.bias) * p.drive) - dc) * 2) / Math.PI;
        y = ((Math.atan((r + p.bias) * p.drive) - dc) * 2) / Math.PI;
        break;
      }
      case 'jd-ring':
        x *= wave;
        y *= wave;
        break;
      case 'jd-phaser': {
        const a = 0.55 + (0.38 * wave * p.depth) / 100;
        x = (l + allpass(this.left, l, a)) / 2;
        y = (r + allpass(this.right, r, a)) / 2;
        break;
      }
      case 'jd-crusher':
      case 'jd-lofi':
        if (this.count-- <= 0) {
          this.count = Math.round(p.hold) - 1;
          this.h = Math.round(l * this.steps) / this.steps;
          this.j = Math.round(r * this.steps) / this.steps;
        }
        x = this.h;
        y = this.j;
        if (this.id === 'jd-crusher') break;
      // fall through
      case 'jd-filter':
        this.a += this.split * (x - this.a);
        this.b += this.split * (y - this.b);
        x = p.highPass ? x - this.a : this.a;
        y = p.highPass ? y - this.b : this.b;
        break;
      case 'jd-shift': {
        b.put(l, r);
        this.dryL = b.read(b.l, 31);
        this.dryR = b.read(b.r, 31);
        let u = 0,
          v = 0;
        for (let i = 0; i < 32; i++) {
          u += hilbert[i] * b.read(b.l, i * 2);
          v += hilbert[i] * b.read(b.r, i * 2);
        }
        const cosine = Math.cos(tau * phase);
        x = this.dryL * cosine - wave * u;
        y = this.dryR * cosine - wave * v;
        break;
      }
      case 'jd-resonator': {
        const delay = this.rate / p.frequency - 1,
          g = p.decay / 100;
        x = l * (1 - g) + g * b.read(b.l, Math.max(0, delay));
        y = r * (1 - g) + g * b.read(b.r, Math.max(0, delay));
        b.put(inside ? x : 0, inside ? y : 0);
        break;
      }
      case 'jd-granular':
      case 'jd-shimmer': {
        const shine = this.id === 'jd-shimmer',
          base = shine ? 90 * s : 0;
        const n = (p.grainMs ?? 60) * s,
          d1 = base + phase * n,
          d2 = base + ((phase + 0.5) % 1) * n,
          w = 0.5 - 0.5 * Math.cos(tau * phase);
        b.put(inside ? l + this.a : 0, inside ? r + this.b : 0);
        x = w * b.read(b.l, d1) + (1 - w) * b.read(b.l, d2);
        y = w * b.read(b.r, d1) + (1 - w) * b.read(b.r, d2);
        if (shine) {
          this.a += 0.4 * ((x * p.decay) / 100 - this.a);
          this.b += 0.4 * ((y * p.decay) / 100 - this.b);
          x = l + (x * p.amount) / 100;
          y = r + (y * p.amount) / 100;
        }
        break;
      }
      default: {
        const chorus = this.id === 'jd-chorus',
          vibrato = this.id === 'jd-vibrato';
        const ms = chorus ? 18 : vibrato ? 4 : 3,
          depth = ((chorus ? 8 : 2.5) * p.depth) / 100;
        b.put(inside ? l + this.a : 0, inside ? r + this.b : 0);
        x = b.read(b.l, s * (ms + wave * depth));
        y = b.read(b.r, s * (ms + (chorus ? Math.cos(tau * phase) : wave) * depth));
        if (!chorus && !vibrato) {
          this.a = x * 0.4;
          this.b = y * 0.4;
        }
        if (!vibrato) {
          x = (l + x) / 2;
          y = (r + y) / 2;
        }
      }
    }
    const m = inside ? p.mix / 100 : 0;
    this.l = this.dryL + m * (x - this.dryL);
    this.r = this.dryR + m * (y - this.dryR);
  }
}
