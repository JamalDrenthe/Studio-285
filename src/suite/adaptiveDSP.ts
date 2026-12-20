import type { DeviceId } from './spec';
type Params = Record<string, number>;
export const adaptiveIds = new Set<DeviceId>([
  'jd-auto-master',
  'jd-center-split',
  'jd-restore',
  'jd-dereverb',
  'jd-declip',
  'jd-balance',
  'jd-isolate',
  'jd-smart',
]);
const db = (n: number) => 10 ** (n / 20);
// Delay the wet and dry paths equally. Repair only a bounded, flat run
// bracketed by clean samples with slopes pointing into the missing peak.
class Plateau {
  private ring = new Float64Array(128);
  private raw = new Float64Array(128);
  private pos = 0;
  private length = 0;
  dry = 0;
  run(input: number, limit: number) {
    const b = this.ring,
      i = this.pos;
    this.pos = (i + 1) & 127;
    b[i] = input;
    this.raw[i] = input;
    this.dry = this.raw[(i - 64) & 127];
    if (Math.abs(this.raw[(i - 1) & 127]) >= limit) this.length++;
    else {
      const n = this.length;
      this.length = 0;
      if (n >= 2 && n <= 62) {
        const start = i - n - 2,
          sign = Math.sign(b[(i - 2) & 127]);
        const from = sign * b[start & 127],
          to = sign * b[(i - 1) & 127];
        const up = from - sign * b[(start - 1) & 127];
        const down = to - sign * input;
        const height = sign * b[(i - 2) & 127];
        if (from > 0 && to > 0 && up > 0 && down > 0) {
          let flat = true;
          for (let j = 1; j <= n; j++)
            if (Math.abs(sign * b[(start + j) & 127] - height) > 0.0001) flat = false;
          if (flat) {
            for (let j = 1; j <= n; j++) {
              const t = j / (n + 1);
              const arc = from + (to - from) * t + ((1 - t) * up + t * down) * (n + 1) * t * (1 - t);
              b[(start + j) & 127] = sign * Math.max(height, Math.min(height * 1.5, arc));
            }
          }
        }
      }
    }
    return b[(i - 64) & 127];
  }
}
class Tail {
  private slow = 0;
  private fast = 0;
  private gain = 1;
  run(peak: number, decay: number, k: number) {
    this.slow = Math.max(peak, this.slow * decay);
    this.fast = Math.max(peak, this.fast * (1 - 6 * k));
    const ratio = this.fast / Math.max(1e-10, this.slow);
    const target = this.slow < 1e-7 ? 1 : Math.max(0.12, Math.min(1, ratio * ratio * 1.3));
    this.gain += (target - this.gain) * k * (target > this.gain ? 100 : 6);
    return this.gain;
  }
}
export class Adaptive {
  l = 0;
  r = 0;
  dryL = 0;
  dryR = 0;
  private cap = 1;
  private highL = 0;
  private highR = 0;
  private lowTail = new Tail();
  private highTail = new Tail();
  private highPower = 0;
  private lowL = 0;
  private lowR = 0;
  private air = 0;
  private total = 0;
  private lowPower = 0;

  private gain = 1;
  private split = 0;
  private top = 0;
  private decay = 0;
  private ceiling = 1;
  private target = 0;
  private limit = 1;
  private left = new Plateau();
  private right = new Plateau();
  constructor(
    private id: DeviceId,
    private rate: number,
  ) {}
  configure(p: Params) {
    const f = this.id === 'jd-restore' ? 25 : (p.cutoff ?? 250);
    this.split = 1 - Math.exp((-2 * Math.PI * f) / this.rate);
    this.top = 1 - Math.exp((-2 * Math.PI * (this.id === 'jd-balance' ? 3500 : 8000)) / this.rate);
    this.decay = Math.exp(-1000 / (this.rate * (p.holdMs ?? 200)));
    this.ceiling = db(p.ceiling ?? 0);
    this.target = db(p.threshold ?? p.targetDb ?? -18);
    this.limit = db(p.limitDb ?? 6);
  }
  process(l: number, r: number, p: Params, inside: boolean) {
    let x = l,
      y = r;
    const mid = (l + r) / 2,
      side = (l - r) / 2,
      peak = Math.max(Math.abs(l), Math.abs(r)),
      a = (p.amount ?? 100) / 100;
    this.lowL += this.split * (l - this.lowL);
    this.lowR += this.split * (r - this.lowR);
    const k = 10 / this.rate;
    this.total += k * ((l * l + r * r) / 2 - this.total);
    const rms = Math.sqrt(Math.max(0, this.total));
    switch (this.id) {
      case 'jd-center-split':
        x = p.component ? side : mid;
        y = p.component ? -side : mid;
        break;
      case 'jd-restore': {
        const g = Math.min(1, rms / this.target);
        x = (l - this.lowL) * g;
        y = (r - this.lowR) * g;
        break;
      }
      case 'jd-dereverb': {
        const low = this.lowTail.run(Math.max(Math.abs(this.lowL), Math.abs(this.lowR)), this.decay, k);
        const hi = this.highTail.run(
          Math.max(Math.abs(l - this.lowL), Math.abs(r - this.lowR)),
          this.decay,
          k,
        );
        x = this.lowL * low + (l - this.lowL) * hi;
        y = this.lowR * low + (r - this.lowR) * hi;
        break;
      }
      case 'jd-declip':
        x = this.left.run(l, p.clip);
        y = this.right.run(r, p.clip);
        l = this.left.dry;
        r = this.right.dry;
        break;
      case 'jd-balance': {
        this.highL += this.top * (l - this.highL);
        this.highR += this.top * (r - this.highR);
        this.highPower += k * (((l - this.highL) ** 2 + (r - this.highR) ** 2) / 2 - this.highPower);
        this.lowPower += k * ((this.lowL ** 2 + this.lowR ** 2) / 2 - this.lowPower);
        const energy = Math.max(1e-8, this.total);
        const bass = Math.max(-0.45, Math.min(0.45, p.bass / 100 - this.lowPower / energy));
        const air = Math.max(-0.35, Math.min(0.18, 0.1 - this.highPower / energy));
        x += bass * this.lowL + air * (l - this.highL);
        y += bass * this.lowR + air * (r - this.highR);
        break;
      }
      case 'jd-isolate':
        this.air += this.top * (mid - (this.lowL + this.lowR) / 2 - this.air);
        x = y = this.air;
        break;
      case 'jd-smart':
      case 'jd-auto-master': {
        const wanted = rms < 0.001 ? 1 : Math.min(this.limit, Math.max(1 / this.limit, this.target / rms));
        this.gain += (wanted - this.gain) * k * (wanted < this.gain ? 4 : 0.5);
        let g = this.gain;
        if (this.id === 'jd-auto-master') {
          const safe = this.ceiling / Math.max(peak * g, 1e-12);
          this.cap = Math.min(safe, this.cap + k * (1 - this.cap));
          g *= this.cap;
        }
        x *= g;
        y *= g;
        break;
      }
    }
    this.dryL = l;
    this.dryR = r;
    const m = inside ? (p.mix * a) / 100 : 0;
    this.l = l + m * (x - l);
    this.r = r + m * (y - r);
  }
}
