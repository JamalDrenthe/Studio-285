import { splitSize } from './spec';
import { amplitude } from './basicDSP';

// RBJ peaking section, transposed direct form II with independent stereo state.
export class PeakBand {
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
  process(l: number, r: number, p: Record<string, number>, inside: boolean, keyL = l, keyR = r) {
    const x = Math.max(Math.abs(keyL), Math.abs(keyR));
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

// Even taps of a 31 tap Blackman halfband FIR, scaled for interpolation.
// The other phase is a single delay. Two filters give 15 input frames of delay.
const taps = new Float64Array(16);
let sum = 0;
for (let i = 0; i < 16; i++) {
  const x = Math.PI * (i - 7.5);
  const a = 2 * Math.PI * i / 15;
  taps[i] = Math.sin(x) / x * (0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a));
  sum += taps[i];
}
for (let i = 0; i < 16; i++) taps[i] /= sum;

function convolve(buf: Float64Array, pos: number) {
  let value = 0;
  for (let i = 0; i < 8; i++)
    value += taps[i] * (buf[(pos - i) & 15] + buf[(pos - 15 + i) & 15]);
  return value;
}

// Filter just the nonlinear residual so zero drive remains sample exact.
function residual(x: number, k: number, scale: number) {
  return k ? Math.tanh(x * k) * scale - x : 0;
}

class SaturationChannel {
  private input = new Float64Array(16);
  private delta = new Float64Array(16);
  process(x: number, pos: number, shapes: Float64Array, scales: Float64Array, mix: number, gain: number) {
    this.input[pos] = x;
    const mid = (pos - 7) & 15, end = (pos - 15) & 15;
    const dry = this.input[end];
    this.delta[pos] = residual(convolve(this.input, pos), shapes[mid], scales[mid]);
    const wet = dry + 0.5 * (convolve(this.delta, pos) + residual(dry, shapes[end], scales[end]));
    return dry + mix * (gain * wet - dry);
  }
}

export class Saturator {
  private left = new SaturationChannel();
  private right = new SaturationChannel();
  private shapes = new Float64Array(16);
  private scales = new Float64Array(16);
  private levels = new Float64Array(16);
  private mixes = new Float64Array(16);
  private pos = 0;
  private shape = 0;
  private scale = 1;
  private output = 1;
  l = 0;
  r = 0;
  configure(p: Record<string, number>) {
    this.shape = Math.expm1(p.drive * Math.LN10 / 20);
    this.scale = this.shape ? 1 / Math.tanh(this.shape) : 1;
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    const pos = this.pos, end = (pos - 15) & 15;
    this.shapes[pos] = this.shape;
    this.scales[pos] = this.scale;
    this.levels[pos] = this.output;
    this.mixes[pos] = inside ? p.mix / 100 : 0;
    this.l = this.left.process(l, pos, this.shapes, this.scales, this.mixes[end], this.levels[end]);
    this.r = this.right.process(r, pos, this.shapes, this.scales, this.mixes[end], this.levels[end]);
    this.pos = (pos + 1) & 15;
  }
}

const smoothing = (ms: number, rate: number) => -Math.expm1(-1000 / (ms * rate));

// A shared detector keeps attacks on either channel in the same stereo position.
export class Transient {
  private fast = 0;
  private slow = 0;
  private rise = 0;
  private fall = 0;
  private slowRise = 0;
  private slowFall = 0;
  private output = 1;
  l = 0;
  r = 0;
  constructor(private rate: number) {}
  configure(p: Record<string, number>) {
    this.rise = smoothing(0.5, this.rate);
    this.fall = smoothing(8, this.rate);
    this.slowRise = smoothing(p.windowMs, this.rate);
    this.slowFall = smoothing(p.release, this.rate);
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    const peak = Math.max(Math.abs(l), Math.abs(r));
    this.fast += (peak - this.fast) * (peak > this.fast ? this.rise : this.fall);
    this.slow += (peak - this.slow) * (peak > this.slow ? this.slowRise : this.slowFall);
    const onset = Math.max(0, this.fast - this.slow) / Math.max(1e-6, this.fast);
    const level = amplitude(p.sustain + (p.punch - p.sustain) * onset) * this.output;
    const gain = inside ? 1 + (level - 1) * p.mix / 100 : 1;
    this.l = l * gain;
    this.r = r * gain;
  }
}

// RBJ constant peak bandpass. Only the parallel gain changes with level,
// so fast dynamics never relocate filter poles.
export class DynamicEQ {
  private b = 0;
  private a1 = 0;
  private a2 = 0;
  private l1 = 0;
  private l2 = 0;
  private r1 = 0;
  private r2 = 0;
  private peak = 0;
  private up = 0;
  private down = 0;
  private threshold = 1;
  private slope = 0;
  private output = 1;
  l = 0;
  r = 0;
  constructor(private rate: number) {}
  configure(p: Record<string, number>) {
    const w = 2 * Math.PI * Math.min(0.49, p.frequency / this.rate);
    const alpha = Math.sin(w) / (2 * p.q);
    this.b = alpha / (1 + alpha);
    this.a1 = -2 * Math.cos(w) / (1 + alpha);
    this.a2 = (1 - alpha) / (1 + alpha);
    this.up = smoothing(p.attack, this.rate);
    this.down = smoothing(p.release, this.rate);
    this.threshold = amplitude(p.threshold);
    this.slope = 1 - 1 / p.ratio;
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    const left = this.b * l + this.l1, right = this.b * r + this.r1;
    this.l1 = this.l2 - this.a1 * left;
    this.l2 = -this.b * l - this.a2 * left;
    this.r1 = this.r2 - this.a1 * right;
    this.r2 = -this.b * r - this.a2 * right;
    const x = Math.max(Math.abs(left), Math.abs(right));
    this.peak += (x - this.peak) * (x > this.peak ? this.up : this.down);
    let delta = 0;
    if (this.peak > this.threshold && this.slope && p.rangeDb) {
      const over = 20 * Math.log10(this.peak / this.threshold);
      const change = Math.min(Math.abs(p.rangeDb), this.slope * over);
      delta = amplitude(Math.sign(p.rangeDb) * change) - 1;
    }
    const mix = inside ? p.mix / 100 : 0;
    this.l = l + mix * ((l + delta * left) * this.output - l);
    this.r = r + mix * ((r + delta * right) * this.output - r);
  }
}

// Four moving averages per split. Refresh each running sum once per lap
// from the incoming samples so rounding errors cannot build up indefinitely.
class Box {
  private buf: Float64Array;
  private sum = 0;
  private fresh = 0;
  private pos = 0;
  constructor(private size: number) { this.buf = new Float64Array(size); }
  next(x: number) {
    this.sum += x - this.buf[this.pos];
    this.fresh += x;
    this.buf[this.pos++] = x;
    if (this.pos === this.size) {
      this.sum = this.fresh;
      this.fresh = this.pos = 0;
    }
    return this.sum / this.size;
  }
}

class SplitChannel {
  private lower: Box[];
  private upper: Box[];
  private original: Float64Array;
  private align: Float64Array;
  private pos = 0;
  private index = 0;
  dry = 0;
  low = 0;
  mid = 0;
  high = 0;
  constructor(a: number, b: number) {
    this.lower = Array.from({ length: 4 }, () => new Box(a));
    this.upper = Array.from({ length: 4 }, () => new Box(b));
    this.original = new Float64Array(2 * (a - 1));
    this.align = new Float64Array(2 * (a - b));
  }
  process(x: number) {
    let lo = x, hi = x;
    for (let i = 0; i < 4; i++) {
      lo = this.lower[i].next(lo);
      hi = this.upper[i].next(hi);
    }
    this.dry = this.original[this.pos];
    this.original[this.pos++] = x;
    if (this.pos === this.original.length) this.pos = 0;
    if (this.align.length) {
      const delayed = this.align[this.index];
      this.align[this.index++] = hi;
      if (this.index === this.align.length) this.index = 0;
      hi = delayed;
    }
    this.low = lo;
    this.mid = hi - lo;
    this.high = this.dry - hi;
  }
}

class BandDynamics {
  private comp: StereoCompressor;
  private params = { threshold: 0, ratio: 1, out: 0, attack: 0, release: 0, knee: 0, mix: 100 };
  constructor(rate: number) { this.comp = new StereoCompressor(rate); }
  configure(threshold: number, ratio: number, gain: number, p: Record<string, number>) {
    const v = this.params;
    v.threshold = threshold;
    v.ratio = ratio;
    v.out = gain;
    v.attack = p.attack;
    v.release = p.release;
    this.comp.configure(v);
  }
  process(l: number, r: number) {
    this.comp.process(l, r, this.params, true);
    return this.comp;
  }
}

export class Multiband {
  private left: SplitChannel;
  private right: SplitChannel;
  private bass: BandDynamics;
  private body: BandDynamics;
  private top: BandDynamics;
  private output = 1;
  l = 0;
  r = 0;
  constructor(rate: number, p: Record<string, number>) {
    const a = splitSize(rate, p.splitLow), b = splitSize(rate, p.splitHigh);
    this.left = new SplitChannel(a, b);
    this.right = new SplitChannel(a, b);
    this.bass = new BandDynamics(rate);
    this.body = new BandDynamics(rate);
    this.top = new BandDynamics(rate);
  }
  configure(p: Record<string, number>) {
    this.bass.configure(p.lowThreshold, p.lowRatio, p.lowGain, p);
    this.body.configure(p.midThreshold, p.midRatio, p.midGain, p);
    this.top.configure(p.highThreshold, p.highRatio, p.highGain, p);
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    const a = this.left, b = this.right;
    a.process(l);
    b.process(r);
    const low = this.bass.process(a.low, b.low);
    const mid = this.body.process(a.mid, b.mid);
    const high = this.top.process(a.high, b.high);
    const mix = inside ? p.mix / 100 : 0;
    this.l = a.dry + mix * ((low.l + mid.l + high.l) * this.output - a.dry);
    this.r = b.dry + mix * ((low.r + mid.r + high.r) * this.output - b.dry);
  }
}

export class ChannelStrip {
  private eq: ParametricEQ;
  private comp: StereoCompressor;
  private stages = { lowHz: 150, lowQ: 1, highHz: 8000, highQ: 1, lowGain: 0, midGain: 0,
    highGain: 0, midHz: 1600, midQ: 1, threshold: 0, ratio: 1, knee: 0, attack: 0, release: 0, mix: 100, out: 0 };
  private input = 1;
  private output = 1;
  l = 0;
  r = 0;
  constructor(rate: number) {
    this.eq = new ParametricEQ(rate);
    this.comp = new StereoCompressor(rate);
  }
  configure(p: Record<string, number>) {
    const v = this.stages;
    v.lowGain = p.lowGain;
    v.midGain = p.midGain;
    v.highGain = p.highGain;
    v.midHz = p.midHz;
    v.midQ = p.midQ;
    v.threshold = p.threshold;
    v.ratio = p.ratio;
    v.knee = p.knee;
    v.attack = p.attack;
    v.release = p.release;
    this.eq.configure(v);
    this.comp.configure(v);
    this.input = amplitude(p.input);
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    this.eq.process(l * this.input, r * this.input, this.stages, true);
    this.comp.process(this.eq.l, this.eq.r, this.stages, true);
    const mix = inside ? p.mix / 100 : 0;
    this.l = l + mix * (this.comp.l * this.output - l);
    this.r = r + mix * (this.comp.r * this.output - r);
  }
}
