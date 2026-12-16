import { limiterLine, latency } from '@audio/dynamics-limiter';
// Keep the reconstruction headroom separate from the requested ceiling. No post gain.
export const margin = 0.35;
export const delay = (sr: number, ahead: number) => latency({ sampleRate: sr, lookahead: ahead, truePeak: true });
export class Reconstructed {
  private l: ReturnType<typeof limiterLine>;
  private r: ReturnType<typeof limiterLine>;
  private a = new Float64Array(2048);
  private b = this.a.slice();
  private set: Float64Array;
  private link: number;
  constructor(sr: number, p: Record<string, number>) {
    const options = { truePeak: true, sampleRate: sr, lookahead: p.ahead };
    this.set = Float64Array.of(10 ** ((p.ceiling - margin) / 20), Math.exp(-1000 / (p.release * sr)));
    this.l = limiterLine(options, this.set);
    this.r = limiterLine(options, this.set);
    this.link = p.link / 100;
  }
  run(l: Float32Array, r: Float32Array) {
    this.l.level(l, this.a);
    this.r.level(r, this.b);
    let highest = 0;
    for (let i = 0; i < l.length; i++) {
      const a = this.a[i],
        b = this.b[i],
        peak = Math.max(a, b);
      highest = Math.max(highest, peak);
      this.a[i] += this.link * (peak - a);
      this.b[i] += this.link * (peak - b);
    }
    this.l.apply(l, this.a, l);
    this.r.apply(r, this.b, r);
    return Math.min(1, this.set[0] / Math.max(highest, 1e-10));
  }
}
