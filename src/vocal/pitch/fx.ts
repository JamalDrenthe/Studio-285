const processorUrl = async () => (await import('@soundtouchjs/audio-worklet/processor?url')).default;
export type FX = {
  version: 1;
  engine: 'Signalsmith' | 'SoundTouch' | 'Tape';
  semi: number;
  fine: number;
  tempo: number;
  preserve: boolean;
  formant: number;
  wet: number;
  gain: number;
  bpm: number;
};
export const fxDefaults: FX = {
  version: 1,
  engine: 'Signalsmith',
  semi: 0,
  fine: 0,
  tempo: 1,
  preserve: true,
  formant: 0,
  wet: 100,
  gain: 0,
  bpm: 100,
};
export function validFx(f: FX) {
  return (
    !!f &&
    f.version === 1 &&
    ['Signalsmith', 'SoundTouch', 'Tape'].includes(f.engine) &&
    typeof f.preserve === 'boolean' &&
    [f.semi, f.fine, f.tempo, f.formant, f.wet, f.gain, f.bpm].every(Number.isFinite) &&
    Math.abs(f.semi) <= 24 &&
    Math.abs(f.fine) <= 100 &&
    f.tempo >= 0.5 &&
    f.tempo <= 2 &&
    Math.abs(f.formant) <= 12 &&
    f.wet >= 0 &&
    f.wet <= 100 &&
    f.gain >= -60 &&
    f.gain <= 12 &&
    f.bpm >= 10 &&
    f.bpm <= 522
  );
}
// The processor buffers several WSOLA windows. Probe a separate onset with
// identical settings and silence before it so artistic silence stays intact.
async function soundDelay(rate: number, n: number, f: FX, semi: number, pad: number) {
  const ctx = new OfflineAudioContext(n, 3 * pad, rate);
  const { SoundTouchNode } = await import('@soundtouchjs/audio-worklet');
  await SoundTouchNode.register(ctx, await processorUrl());
  const node = new SoundTouchNode({ context: ctx, outputChannelCount: n === 1 ? 1 : 2 });
  node.playbackRate.value = f.tempo;
  node.pitch.value = 2 ** (semi / 12);
  const src = ctx.createBufferSource(),
    pulse = ctx.createBuffer(1, rate, rate);
  const x = pulse.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = 0.4 * Math.cos((2 * Math.PI * 247 * i) / rate);
  src.buffer = pulse;
  src.playbackRate.value = f.tempo;
  src.connect(node);
  node.connect(ctx.destination);
  src.start(pad / rate);
  const data = await ctx.startRendering();
  node.disconnect();
  node.port.close();
  const delay = data.getChannelData(0).findIndex((v) => Math.abs(v) > 0.02) - pad;
  if (delay < 0 || delay > pad) throw Error('SoundTouch onset not measurable. Select Signalsmith or bypass.');
  return delay;
}
async function renderWet(b: AudioBuffer, f: FX) {
  const rate = b.sampleRate,
    frames = Math.round(b.length / f.tempo),
    n = b.numberOfChannels;
  const pad = Math.ceil(rate * 0.25),
    ctx = new OfflineAudioContext(n, frames + pad * 2, rate);
  const semi = f.semi + f.fine / 100;
  let delay = 0,
    skip = pad,
    node: AudioWorkletNode | undefined;
  if (f.engine === 'Signalsmith') {
    const { default: stretch } = await import('signalsmith-stretch');
    const st = await stretch(ctx, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [n] });
    node = st;
    st.connect(ctx.destination);
    delay = await st.latency();
    await st.addBuffers(Array.from({ length: n }, (_, i) => b.getChannelData(i).slice()));
    await st.schedule({
      output: pad / rate,
      active: true,
      input: 0,
      rate: f.tempo,
      semitones: semi,
      formantCompensation: f.preserve,
      formantSemitones: f.formant,
    });
  } else {
    const source = ctx.createBufferSource();
    if (f.engine === 'SoundTouch') {
      const padded = ctx.createBuffer(n, b.length + rate, rate);
      for (let i = 0; i < n; i++) padded.getChannelData(i).set(b.getChannelData(i));
      source.buffer = padded;
    } else source.buffer = b;
    source.playbackRate.value = f.tempo;
    if (f.engine === 'SoundTouch') {
      const { SoundTouchNode } = await import('@soundtouchjs/audio-worklet');
      await SoundTouchNode.register(ctx, await processorUrl());
      const st = new SoundTouchNode({ context: ctx, outputChannelCount: n === 1 ? 1 : 2 });
      node = st;
      st.playbackRate.value = f.tempo;
      st.pitch.value = 2 ** (semi / 12);
      source.connect(st);
      st.connect(ctx.destination);
      const measured = await soundDelay(rate, n, f, semi, pad);
      skip += measured;
      delay = measured / rate;
    } else source.connect(ctx.destination);
    source.start(pad / rate);
  }
  const output = await ctx.startRendering();
  node?.disconnect();
  node?.port.close();
  const audio = new AudioBuffer({ sampleRate: rate, length: frames, numberOfChannels: n });
  for (let i = 0; i < n; i++) audio.getChannelData(i).set(output.getChannelData(i).subarray(skip, skip + frames));
  return { audio, delay };
}
export async function renderFx(b: AudioBuffer, f: FX) {
  if (!validFx(f)) throw Error('Invalid JD Real-TimeFX settings');
  let timer = 0;
  const { audio, delay } = await Promise.race([
    renderWet(b, f),
    new Promise<never>((_, reject) => {
      timer = window.setTimeout(
        () => reject(Error(f.engine + ' timed out. Use bypass or another engine.')),
        Math.max(15000, b.duration * 1000),
      );
    }),
  ]).finally(() => clearTimeout(timer));
  const dry = f.wet === 100 ? undefined : f.tempo === 1 ? b : (await renderWet(b, { ...f, engine: 'Tape' })).audio;
  const gain = 10 ** (f.gain / 20),
    wet = f.wet / 100;
  let peak = 0,
    input = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const x = b.getChannelData(c),
      y = audio.getChannelData(c),
      z = dry?.getChannelData(c);
    for (let i = 0; i < x.length; i++) input = Math.max(input, Math.abs(x[i]));
    for (let i = 0; i < y.length; i++) {
      y[i] = gain * (wet * y[i] + (1 - wet) * (z?.[i] ?? 0));
      peak = Math.max(peak, Math.abs(y[i]));
    }
  }
  if (!Number.isFinite(peak) || (!peak && input > 0.01))
    throw Error(f.engine + ' produced no usable output. Choose a different engine or bypass.');
  return { audio, delay, peak, input };
}
