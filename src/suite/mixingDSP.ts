import { amplitude } from './basicDSP';

// RBJ peaking section, transposed direct form II with independent stereo state.
class PeakBand {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a2 = 0;
  private l1 = 0;
  private l2 = 0;
  private r1 = 0;
  private r2 = 0;
  private gain = NaN;
  private hz = NaN;
  private q = NaN;
  l = 0;
  r = 0;

  configure(rate: number, hz: number, q: number, gain: number) {
    if (this.gain === gain && this.hz === hz && this.q === q) return;
    this.gain = gain;
    this.hz = hz;
    this.q = q;
    const w = 2 * Math.PI * Math.min(hz / rate, 0.49);
    const a = 10 ** (gain / 40);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha / a;
    this.b0 = (1 + alpha * a) / a0;
    this.b1 = -2 * Math.cos(w) / a0;
    this.b2 = (1 - alpha * a) / a0;
    this.a2 = (1 - alpha / a) / a0;
  }

  process(l: number, r: number) {
    this.l = this.b0 * l + this.l1;
    this.r = this.b0 * r + this.r1;
    // The normalized a1 and b1 coefficients are equal.
    this.l1 = this.b1 * (l - this.l) + this.l2;
    this.r1 = this.b1 * (r - this.r) + this.r2;
    this.l2 = this.b2 * l - this.a2 * this.l;
    this.r2 = this.b2 * r - this.a2 * this.r;
  }
}

export class ParametricEQ {
  private low = new PeakBand();
  private mid = new PeakBand();
  private high = new PeakBand();
  private output = 1;
  l = 0;
  r = 0;
  constructor(private rate: number) {}
  configure(p: Record<string, number>) {
    this.low.configure(this.rate, p.lowHz, p.lowQ, p.lowGain);
    this.mid.configure(this.rate, p.midHz, p.midQ, p.midGain);
    this.high.configure(this.rate, p.highHz, p.highQ, p.highGain);
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    this.low.process(l, r);
    this.mid.process(this.low.l, this.low.r);
    this.high.process(this.mid.l, this.mid.r);
    const mix = inside ? p.mix / 100 : 0;
    this.l = l + mix * (this.output * this.high.l - l);
    this.r = r + mix * (this.output * this.high.r - r);
  }
}

// Same linked peak detector as public/worklets/vocal.js, with optional soft knee.
export class StereoCompressor {
  private peak = 0;
  private up = 0;
  private down = 0;
  private slope = 0;
  private output = 1;
  private floor = 0;
  reduction = 1;
  l = 0;
  r = 0;
  constructor(private rate: number) {}
  configure(p: Record<string, number>) {
    this.up = Math.exp(-1000 / (this.rate * p.attack));
    this.down = Math.exp(-1000 / (this.rate * p.release));
    this.slope = 1 / p.ratio - 1;
    this.output = amplitude(p.out);
    this.floor = amplitude(p.threshold - p.knee / 2);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    const x = Math.max(Math.abs(l), Math.abs(r));
    this.peak = x + (x > this.peak ? this.up : this.down) * (this.peak - x);
    this.reduction = 1;
    if (this.slope && this.peak > this.floor) {
      const over = 20 * Math.log10(this.peak) - p.threshold;
      const half = p.knee / 2;
      const distance = p.knee > 0 && over < half ? (over + half) ** 2 / (2 * p.knee) : over;
      this.reduction = amplitude(this.slope * distance);
    }
    const gain = inside ? 1 + (this.output * this.reduction - 1) * p.mix / 100 : 1;
    this.l = l * gain;
    this.r = r * gain;
  }
}
