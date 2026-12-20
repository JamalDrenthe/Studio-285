import type { DeviceId } from './spec';
import { PeakBand } from './mixingDSP';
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
  'jd-legacy',
]);
const db = (n: number) => 10 ** (n / 20);
class Slope {
  private last = 0;
  private slope = 0;
  private extra = 0;
  run(x: number, limit: number) {
    if (Math.abs(x) < limit) {
      this.slope = x - this.last;
      this.extra = 0;
    } else {
      this.extra = Math.min(0.35, this.extra + Math.max(0, Math.sign(x) * this.slope) * 0.45);
      this.slope *= 0.65;
    }
    this.last = x;
    return x + Math.sign(x) * this.extra;
  }
}
export class Adaptive {
  l = 0;
  r = 0;
  private lowL = 0;
  private lowR = 0;
  private air = 0;
  private total = 0;
  private lowPower = 0;
  private slow = 0;
  private fast = 0;
  private gain = 1;
  private split = 0;
  private top = 0;
  private decay = 0;
  private ceiling = 1;
  private target = 0;
  private limit = 1;
  private left = new Slope();
  private right = new Slope();
  private bands: PeakBand[] = [];
  constructor(
    private id: DeviceId,
    private rate: number,
  ) {
    if (id === 'jd-legacy') this.bands = Array.from({ length: 6 }, () => new PeakBand());
  }
  configure(p: Params) {
    const f =
      this.id === 'jd-restore' ? 25 : this.id === 'jd-legacy' && p.mode === 3 ? 80 : (p.cutoff ?? 250);
    this.split = 1 - Math.exp((-2 * Math.PI * f) / this.rate);
    this.top = 1 - Math.exp((-2 * Math.PI * 8000) / this.rate);
    this.decay = Math.exp(-1000 / (this.rate * (p.holdMs ?? 200)));
    this.ceiling = db(p.ceiling ?? 0);
    this.target = db(p.threshold ?? p.targetDb ?? -18);
    this.limit = db(p.limitDb ?? 6);
    if (this.id === 'jd-legacy') {
      const spit = p.mode === 0;
      this.bands[0].configure(this.rate, 63, 2, spit ? 2 : 0);
      this.bands[1].configure(this.rate, 250, 2, spit ? -0.5 : 0);
      this.bands[2].configure(this.rate, 355, 2, spit ? -3 : 0);
      this.bands[3].configure(this.rate, 8000, 2, spit ? 2 : 0);
      this.bands[4].configure(this.rate, spit ? 11300 : 12000, spit ? 2 : 1.2, spit ? 1.5 : 6);
      this.bands[5].configure(this.rate, 16000, 2, spit ? 2 : 0);
    }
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
      case 'jd-legacy':
        if (p.mode === 3) {
          x -= this.lowL;
          y -= this.lowR;
        } else if (p.mode === 2) {
          const width = 2 * side - 0.75 * (this.lowL - this.lowR);
          x = mid + width;
          y = mid - width;
        } else
          for (let i = 0; i < this.bands.length; i++) {
            const band = this.bands[i];
            band.process(x, y);
            x = band.l;
            y = band.r;
          }
        break;
      case 'jd-restore': {
        const g = Math.min(1, rms / this.target);
        x = (l - this.lowL) * g;
        y = (r - this.lowR) * g;
        break;
      }
      case 'jd-dereverb':
        this.slow = Math.max(peak, this.slow * this.decay);
        this.fast = Math.max(peak, this.fast * (1 - 60 / this.rate));
        this.gain += k * 4 * (Math.min(1, this.fast / Math.max(1e-8, this.slow)) - this.gain);
        x *= this.gain;
        y *= this.gain;
        break;
      case 'jd-declip':
        x = this.left.run(l, p.clip);
        y = this.right.run(r, p.clip);
        break;
      case 'jd-balance': {
        this.lowPower += k * ((this.lowL ** 2 + this.lowR ** 2) / 2 - this.lowPower);
        const g = Math.max(-0.5, Math.min(0.5, p.bass / 100 - this.lowPower / Math.max(1e-9, this.total)));
        x += g * this.lowL;
        y += g * this.lowR;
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
        const g =
          this.id === 'jd-smart' ? this.gain : Math.min(this.gain, this.ceiling / Math.max(peak, 1e-12));
        x *= g;
        y *= g;
        break;
      }
    }
    const m = inside ? (p.mix * a) / 100 : 0;
    this.l = l + m * (x - l);
    this.r = r + m * (y - r);
  }
}
