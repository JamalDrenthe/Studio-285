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
