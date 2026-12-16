declare module 'signalsmith-stretch' {
  export default function stretch(
    ctx: BaseAudioContext,
    options: AudioWorkletNodeOptions,
  ): Promise<
    AudioWorkletNode & {
      latency(): Promise<number>;
      addBuffers(channels: Float32Array[]): Promise<number>;
      schedule(event: Record<string, number | boolean>): Promise<void>;
    }
  >;
}
