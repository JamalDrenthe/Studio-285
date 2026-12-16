// Deliberately outside the module graph. No GPL wrapper or binary shipped.
export interface LicensedRubberBand {
  prepare(rate: number, channels: number): Promise<void>;
  process(data: Float32Array[], timeRatio: number, pitchRatio: number): Promise<Float32Array[]>;
  reset(): void;
  dispose(): void;
}
export async function renderRubberBand(
  engine: LicensedRubberBand,
  rate: number,
  channels: Float32Array[],
  tempo: number,
  semitones: number,
) {
  try {
    await engine.prepare(rate, channels.length);
    engine.reset();
    return await engine.process(channels, 1 / tempo, 2 ** (semitones / 12));
  } finally {
    engine.dispose();
  }
}
