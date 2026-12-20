import { amplitude } from './basicDSP';
import { frameSize as N, hopSize, sineWindow, transform } from './spectral';

const half = N >> 1;
const mask = N - 1;
interface Ring {
  l: Float32Array;
  r: Float32Array;
  put(l: number, r: number): void;
  read(channel: Float32Array, delay: number): number;
}

class Frame {
  samples = new Float64Array(N);
  overlap = new Float64Array(N);
  real = new Float64Array(N);
  imag = new Float64Array(N);

  analyze(pos: number) {
    for (let i = 0; i < N; i++) this.real[i] = this.samples[(pos + i) & mask] * sineWindow[i];
    this.imag.fill(0);
    transform(this.real, this.imag);
  }

  synthesize(pos: number, gains: Float64Array) {
    for (let i = 0; i <= half; i++) {
      this.real[i] *= gains[i];
      this.imag[i] *= gains[i];
      if (i && i !== half) {
        this.real[N - i] = this.real[i];
        this.imag[N - i] = -this.imag[i];
      }
    }
    transform(this.real, this.imag, true);
    for (let i = 0; i < N; i++) this.overlap[(pos + i) & mask] += this.real[i] * sineWindow[i] / (2 * N);
  }
}

// Two box passes give a triangular spectral smoother in linear power.
function smooth(src: Float64Array, dst: Float64Array, radius: number) {
  let total = 0;
  for (let i = 0; i < radius; i++) total += src[i];
  for (let i = 0; i <= half; i++) {
    if (i + radius <= half) total += src[i + radius];
    if (i > radius) total -= src[i - radius - 1];
    const count = Math.min(half, i + radius) - Math.max(0, i - radius) + 1;
    dst[i] = Math.max(0, total / count);
  }
}

export class VoiceShift {
  private left = new Frame();
  private right = new Frame();
  private power = new Float64Array(half + 1);
  private scratch = new Float64Array(half + 1);
  private gains = new Float64Array(half + 1);
  private pos = 0;
  private phase = 0;
  private span: number;
  private step = 0;
  private warp = 1;
  private depth = 1;
  private radius = 1;
  private output = 1;
  l = 0;
  r = 0;
  dryL = 0;
  dryR = 0;

  constructor(private rate: number, private delay: number, private ring: Ring) {
    this.span = 2 * (delay - N);
  }
  configure(p: Record<string, number>) {
    const pitch = 2 ** ((p.transpose ?? 0) / 12);
    this.step = this.span ? (1 - pitch) / this.span : 0;
    // The delay shifter moves the envelope with the pitch. Undo that
    // displacement before applying the requested absolute formant shift.
    this.warp = pitch / 2 ** (p.formant / 12);
    this.radius = Math.max(1, Math.min(half, Math.round(p.smoothingHz * N / (2 * this.rate))));
    this.depth = p.strength / 100;
    this.output = amplitude(p.out);
  }

  private frame() {
    const { left, right, power, scratch, gains, pos } = this;
    left.analyze(pos);
    right.analyze(pos);
    let peak = 0;
    for (let i = 0; i <= half; i++) {
      power[i] = left.real[i] ** 2 + left.imag[i] ** 2 + right.real[i] ** 2 + right.imag[i] ** 2;
      peak = Math.max(peak, power[i]);
    }
    smooth(power, scratch, this.radius);
    smooth(scratch, power, this.radius);
    const floor = 1e-14 + peak * 1e-6;
    for (let i = 0; i <= half; i++) {
      const x = Math.min(half, i * this.warp);
      const k = Math.floor(x);
      const target = power[k] + (x - k) * (power[Math.min(half, k + 1)] - power[k]);
      const ratio = Math.sqrt((target + floor) / (power[i] + floor));
      // Leave DC and upper sibilants alone. Link gains across stereo.
      const hz = i * this.rate / N;
      const weight = Math.max(0, Math.min(1, hz / 150, (10000 - hz) / 2500));
      gains[i] = 1 + this.depth * weight * (Math.max(0.25, Math.min(4, ratio)) - 1);
    }
    left.synthesize(pos, gains);
    right.synthesize(pos, gains);
  }

  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    const { ring, pos, left, right } = this;
    ring.put(l, r);
    this.dryL = ring.read(ring.l, this.delay);
    this.dryR = ring.read(ring.r, this.delay);
    if (this.step) {
      const a = this.phase * this.span;
      const b = (this.phase < 0.5 ? this.phase + 0.5 : this.phase - 0.5) * this.span;
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.phase);
      l = w * ring.read(ring.l, a) + (1 - w) * ring.read(ring.l, b);
      r = w * ring.read(ring.r, a) + (1 - w) * ring.read(ring.r, b);
      this.phase += this.step;
      this.phase -= Math.floor(this.phase);
    } else if (this.span) {
      l = ring.read(ring.l, this.span / 2);
      r = ring.read(ring.r, this.span / 2);
    }
    left.samples[pos] = l;
    right.samples[pos] = r;
    const mix = inside ? p.mix / 100 : 0;
    this.l = this.dryL + mix * (this.output * left.overlap[pos] - this.dryL);
    this.r = this.dryR + mix * (this.output * right.overlap[pos] - this.dryR);
    left.overlap[pos] = right.overlap[pos] = 0;
    this.pos = (pos + 1) & mask;
    if (this.pos % hopSize === 0) this.frame();
  }
}
