// Pure DSP kernels for integration into the existing suite Processor.
// No AudioContext, allocation or external dependencies in the sample functions.
export const amplitude = (db: number) => 10 ** (db / 20);
export function clipSample(x: number, drive: number, ceiling: number, soft: boolean): number {
  const v = x * drive / ceiling;
  return ceiling * (soft ? Math.tanh(v) : Math.max(-1, Math.min(1, v)));
}
export function stereoMid(l: number, r: number): number { return (l + r) * 0.5; }
export function stereoSide(l: number, r: number): number { return (l - r) * 0.5; }
export function tremoloGain(phase: number, depth: number): number {
  return 1 - depth * (0.5 + 0.5 * Math.sin(phase));
}
export function panGain(pan: number, right: boolean): number {
  const angle = (Math.max(-1, Math.min(1, pan)) + 1) * Math.PI / 4;
  return Math.SQRT2 * (right ? Math.sin(angle) : Math.cos(angle));
}
export function advancePhase(phase: number, hz: number, sampleRate: number): number {
  return (phase + 2 * Math.PI * hz / sampleRate) % (2 * Math.PI);
}

export type BasicEffectId = 'jd-clipper' | 'jd-stereo' | 'jd-tremolo' | 'jd-autopan';
// Called by the shared Processor, not an independent audio engine.
export class BasicEffect {
  l = 0;
  r = 0;
  private phase = 0;
  constructor(readonly id: BasicEffectId, readonly rate: number) {}
  private drive = 1;
  private ceiling = 1;
  configure(p: Record<string, number>) {
    if (this.id === 'jd-clipper') {
      this.drive = amplitude(p.drive);
      this.ceiling = amplitude(p.ceiling);
    }
  }
  run(l: number, r: number, p: Record<string, number>, enabled = true) {
    this.configure(p);
    this.process(l, r, p, enabled);
  }
  process(l: number, r: number, p: Record<string, number>, enabled = true) {
    const mix = enabled ? Math.max(0, Math.min(1, p.mix / 100)) : 0;
    let a = l, b = r;
    switch (this.id) {
      case 'jd-clipper': {
        const { drive, ceiling } = this;
        a = clipSample(l, drive, ceiling, p.mode === 1);
        b = clipSample(r, drive, ceiling, p.mode === 1);
        break;
      }
      case 'jd-stereo': {
        const m = stereoMid(l,r), s = stereoSide(l,r) * p.width / 100;
        a = m+s; b = m-s;
        break;
      }
      case 'jd-tremolo': {
        const g = tremoloGain(this.phase, p.depth / 100);
        a *= g; b *= g;
        this.phase = advancePhase(this.phase,p.rate,this.rate);
        break;
      }
      case 'jd-autopan': {
        const pan = Math.sin(this.phase) * p.depth / 100;
        a *= panGain(pan,false); b *= panGain(pan,true);
        this.phase = advancePhase(this.phase,p.rate,this.rate);
        break;
      }
    }
    this.l = l + (a-l)*mix;
    this.r = r + (b-r)*mix;
  }
}
