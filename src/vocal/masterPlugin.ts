import { gain, type GlueLimiterParams } from './model';

export type StereoAnalysers = readonly [AnalyserNode, AnalyserNode];
export type MasterParams = GlueLimiterParams;

/** Reusable insert; its caller determines where the processor is routed. */
export function createGlueLimiter(ctx: BaseAudioContext) {
  const input = ctx.createGain();
  const glue = new AudioWorkletNode(ctx, 'studio-compressor', { outputChannelCount: [2] });
  const limiter = new AudioWorkletNode(ctx, 'vocal-limit', { outputChannelCount: [2] });
  glue.parameters.get('attack')!.value = 0.015;
  glue.parameters.get('release')!.value = 0.15;
  input.connect(glue).connect(limiter);
  return {
    input, output: limiter,
    sync({ level, threshold, ratio, ceiling }: GlueLimiterParams) {
      input.gain.value = gain(level);
      glue.parameters.get('threshold')!.value = threshold;
      glue.parameters.get('ratio')!.value = ratio;
      limiter.parameters.get('ceiling')!.value = gain(ceiling);
    },
    close() {
      input.disconnect();
      for (const effect of [glue, limiter]) {
        effect.port.postMessage('dispose');
        effect.disconnect();
      }
    },
  };
}

/** Built-in final stereo insert, shared by live playback and offline WAV export. */
export function createMasterPlugin(ctx: BaseAudioContext, suite?:ReturnType<typeof import('../suite/graph').suiteGraph>) {
  const processor = createGlueLimiter(ctx);
  const output = ctx.createAnalyser();
  const input=ctx.createGain()
  const edge=suite?suite.master(input):input
  if(suite?.config.guard)edge.connect(output)
  else {edge.connect(processor.input);processor.output.connect(output)}
  output.connect(ctx.destination);

  // The stereo meter is a side tap, not an inline effect.
  const splitter = typeof AudioContext !== 'undefined' && ctx instanceof AudioContext ? ctx.createChannelSplitter(2) : undefined;
  const stereo: StereoAnalysers | undefined = splitter ? [ctx.createAnalyser(), ctx.createAnalyser()] : undefined;
  if (splitter && stereo) {
    output.connect(splitter);
    splitter.connect(stereo[0], 0);
    splitter.connect(stereo[1], 1);
  }
  return {
    input, output, stereo, sync(m:MasterParams){if(suite?.config.guard)input.gain.value=gain(m.level);else processor.sync(m)},
    close() {
      input.disconnect();output.disconnect();
      splitter?.disconnect();
      processor.close();
    },
  };
}
