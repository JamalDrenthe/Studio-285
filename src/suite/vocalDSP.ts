import { amplitude } from './basicDSP';

// Use the louder channel RMS and one gain for both channels. Below the floor, glide back
// to unity instead of boosting pauses toward the vocal target.
export class VocalRider {
  private leftPower = 0;
  private rightPower = 0;
  private quiet = 0;
  private hold: number;
  private gain = 1;
  private detector: number;
  private down = 0;
  private up = 0;
  private floor = 0;
  private target = 0;
  private min = 1;
  private max = 1;
  private output = 1;
  l = 0;
  r = 0;
  constructor(private rate: number) {
    this.hold = Math.round(0.015 * rate);
    this.detector = -Math.expm1(-1 / (0.04 * rate));
  }
  configure(p: Record<string, number>) {
    this.down = -Math.expm1(-1000 / (p.attack * this.rate));
    this.up = -Math.expm1(-1000 / (p.release * this.rate));
    this.floor = amplitude(p.floorDb) ** 2;
    this.target = amplitude(p.targetDb);
    this.min = amplitude(-p.maxCut);
    this.max = amplitude(p.maxBoost);
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    this.leftPower += this.detector * (l * l - this.leftPower);
    this.rightPower += this.detector * (r * r - this.rightPower);
    const power = Math.max(this.leftPower, this.rightPower);
    this.quiet = Math.max(l * l, r * r) <= this.floor ? this.quiet + 1 : 0;
    const wanted = power <= this.floor || this.quiet >= this.hold ? 1 :
      Math.max(this.min, Math.min(this.max, this.target / Math.sqrt(power)));
    this.gain += (wanted - this.gain) * (wanted < this.gain ? this.down : this.up);
    const gain = inside ? 1 + (this.gain * this.output - 1) * p.mix / 100 : 1;
    this.l = l * gain;
    this.r = r * gain;
  }
}

interface DelayBuffer {
  l: Float32Array;
  r: Float32Array;
  put(l: number, r: number): void;
  read(channel: Float32Array, delay: number): number;
}

// The existing suite ring holds the two channels. Opposite delay sweeps
// create pitch movement without crossfeeding or replacing the dry take.
export class Doubler {
  private phase = 0;
  private step = 0;
  private left = 0;
  private right = 0;
  private drift = 0;
  private output = 1;
  l = 0;
  r = 0;
  constructor(private rate: number, private ring: DelayBuffer) {}
  configure(p: Record<string, number>) {
    this.step = 2 * Math.PI * p.rate / this.rate;
    this.left = p.delayMs * this.rate / 1000;
    this.right = (p.delayMs + p.spreadMs) * this.rate / 1000;
    this.drift = p.driftMs * this.rate / 1000;
    this.output = amplitude(p.out);
  }
  process(l: number, r: number, p: Record<string, number>, inside: boolean) {
    this.ring.put(inside ? l : 0, inside ? r : 0);
    const shift = this.drift * Math.sin(this.phase);
    this.phase += this.step;
    if (this.phase >= 2 * Math.PI) this.phase -= 2 * Math.PI;
    const a = this.ring.read(this.ring.l, this.left + shift);
    const b = this.ring.read(this.ring.r, this.right - shift);
    const mix = inside ? p.mix / 100 : 0;
    this.l = l + mix * (this.output * a - l);
    this.r = r + mix * (this.output * b - r);
  }
}
