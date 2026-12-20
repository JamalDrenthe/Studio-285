import type { DeviceId } from './spec';
export const repairIds = new Set<DeviceId>([
  'jd-breath',
  'jd-declick',
  'jd-deplosive',
  'jd-vocoder',
  'jd-vocal-align',
  'jd-vocal-exciter',
]);
export interface DelayLine {
  l: Float32Array;
  r: Float32Array;
  put(l: number, r: number): void;
  read(a: Float32Array, delay: number): number;
}
type Params = Record<string, number>;
const spike = (a: number, b: number, c: number, t: number) =>
  Math.abs(a - c) < t / 2 && Math.abs(b - (a + c) / 2) > t ? (a + c) / 2 : b;

class Band {
  low = 0;
  band = 0;
  run(x: number, f: number) {
    this.low += f * this.band;
    this.band += f * (x - this.low - 0.4 * this.band);
    return 0.4 * this.band;
  }
}
class VoiceBand {
  source = new Band();
  synth = new Band();
  env = 0;
  constructor(private f: number) {}
  run(x: number, c: number, k: number) {
    this.env += k * (Math.abs(this.source.run(x, this.f)) - this.env);
    return this.env * this.synth.run(c, this.f);
  }
}
export class VocalRepair {
  l = 0;
  r = 0;
  dryL = 0;
  dryR = 0;
  private lowL = 0;
  private lowR = 0;
  private level = 0;
  private bright = 0;
  private phase = 0;
  private gain = 1;
  private split = 0;
  private floor = 0;
  private limit = 0;
  private left: VoiceBand[] = [];
  private right: VoiceBand[] = [];
  constructor(
    private id: DeviceId,
    private rate: number,
    private line: DelayLine,
  ) {
    if (id === 'jd-vocoder')
      for (let i = 0; i < 8; i++) {
        const f = 2 * Math.sin(Math.PI * Math.min(0.18, (125 * 2 ** (i * 0.8)) / rate));
        this.left.push(new VoiceBand(f));
        this.right.push(new VoiceBand(f));
      }
  }
  configure(p: Params) {
    this.split = 1 - Math.exp((-2 * Math.PI * (p.cutoff ?? 2500)) / this.rate);
    this.floor = 10 ** (-(p.reduction ?? 0) / 20);
    this.limit = 10 ** ((p.threshold ?? 0) / 20);
  }
  process(l: number, r: number, p: Params, inside: boolean) {
    const b = this.line,
      k = 100 / this.rate;
    this.dryL = l;
    this.dryR = r;
    let x = l,
      y = r;
    switch (this.id) {
      case 'jd-declick':
        b.put(l, r);
        this.dryL = b.read(b.l, 1);
        this.dryR = b.read(b.r, 1);
        x = spike(b.read(b.l, 2), this.dryL, l, p.jump);
        y = spike(b.read(b.r, 2), this.dryR, r, p.jump);
        break;
      case 'jd-vocal-align':
        b.put(l,r);
        if (p.offsetMs < 0) {
          const wait=Math.round(-p.offsetMs*this.rate/1000);
          this.dryL=b.read(b.l,wait);
          this.dryR=b.read(b.r,wait);
        } else {
          x = b.read(b.l, (p.offsetMs * this.rate) / 1000);
          y = b.read(b.r, (p.offsetMs * this.rate) / 1000);
        }
        break;
      case 'jd-vocoder': {
        this.phase = (this.phase + p.carrierHz / this.rate) % 1;
        const c = 2 * this.phase - 1;
        x = y = 0;
        for (let i = 0; i < 8; i++) {
          x += 4 * this.left[i].run(l, c, k);
          y += 4 * this.right[i].run(r, c, k);
        }
        break;
      }
      default: {
        this.lowL += this.split * (l - this.lowL);
        this.lowR += this.split * (r - this.lowR);
        const a = l - this.lowL,
          z = r - this.lowR;
        if (this.id === 'jd-vocal-exciter') {
          x += p.amount * 0.01 * Math.tanh(a * p.drive);
          y += p.amount * 0.01 * Math.tanh(z * p.drive);
          break;
        }
        const breath = this.id === 'jd-breath';
        this.level += k * ((l * l + r * r) * 0.5 - this.level);
        this.bright += k * ((a * a + z * z) * 0.5 - this.bright);
        const cut = breath
          ? this.level < this.limit * this.limit && this.bright > (this.level * p.brightness) / 100
          : Math.max(Math.abs(this.lowL), Math.abs(this.lowR)) > this.limit;
        this.gain += (((cut ? this.floor : 1) - this.gain) * (cut ? 200 : 16.667)) / this.rate;
        x += (this.gain - 1) * (breath ? l : this.lowL);
        y += (this.gain - 1) * (breath ? r : this.lowR);
      }
    }
    const m = inside ? p.mix / 100 : 0;
    this.l = this.dryL + m * (x - this.dryL);
    this.r = this.dryR + m * (y - this.dryR);
  }
}
