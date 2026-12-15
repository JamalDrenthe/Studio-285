export type ClipStretchMode = 'stretch' | 'slice';
export interface ClipTimeStretch {
  start(when: number, sourceOffsetSeconds: number, sourceDurationSeconds?: number): void;
  stop(when?: number): void;
  setRateAtTime(sourceSecondsPerOutputSecond: number, when: number): void;
  cancelRateAutomationFrom(when: number): void;
  onended?: () => void;
}

const processor = 'jd-clip-time-stretch-v1';
const contexts = new WeakMap<BaseAudioContext, Promise<boolean>>();
const ready = new WeakSet<BaseAudioContext>();
const slices = new WeakMap<AudioBuffer, Uint32Array<ArrayBuffer>>();
const maxBytes = 48 * 1024 * 1024;

/** The caller must explicitly use native resampling if this returns false. */
export function prepareClipTimeStretch(context: BaseAudioContext): Promise<boolean> {
  const prior = contexts.get(context);
  if (prior) return prior;
  if (typeof AudioWorkletNode === 'undefined' || !context.audioWorklet) return Promise.resolve(false);
  const loaded = context.audioWorklet.addModule(import.meta.env.BASE_URL + 'worklets/clip-time-stretch.js')
    .then(() => { ready.add(context); return true; }, () => false);
  contexts.set(context, loaded);
  return loaded;
}

/** Preserve stereo balance: detect attacks using both channels, then share boundaries. */
export function detectClipTransients(buffer: Pick<AudioBuffer,'sampleRate'|'numberOfChannels'|'length'|'getChannelData'>) {
  const step = Math.max(32, Math.round(buffer.sampleRate * .003));
  const guard = Math.round(buffer.sampleRate * .033);
  const boundaries: number[] = [0];
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  let floor = 0, prior = 0, last = -Infinity;
  for (let from = 0; from < buffer.length; from += step) {
    const end = Math.min(buffer.length, from + step);
    let sum = 0, count = 0;
    for (const data of channels) {
      for (let at=from; at<end; at+=4) { sum += data[at] * data[at]; count++; }
    }
    const rms = Math.sqrt(sum / Math.max(1,count));
    if (rms > .013 && rms > floor * 2.8 && rms > prior * 1.65 + .007 && from - last >= guard) {
      if (from > step) boundaries.push(Math.max(0, from - Math.round(step / 2)));
      last = from;
    }
    floor = Math.max(rms, floor * .92);
    prior = rms;
  }
  return Uint32Array.from(boundaries);
}

export function createClipTimeStretch(
  context: BaseAudioContext, buffer: AudioBuffer, mode: ClipStretchMode, destination: AudioNode,
): ClipTimeStretch | null {
  if (!ready.has(context) || buffer.numberOfChannels > 2 || !buffer.length ||
      buffer.length * buffer.numberOfChannels * 4 > maxBytes) return null;
  try {
    let boundaries: Uint32Array<ArrayBuffer> | undefined;
    if (mode === 'slice') {
      boundaries = slices.get(buffer);
      if (!boundaries) { boundaries = detectClipTransients(buffer); slices.set(buffer,boundaries); }
    }
    const node = new AudioWorkletNode(context, processor, {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [buffer.numberOfChannels],
      processorOptions: {
        channels: Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i)),
        sourceRate: buffer.sampleRate, mode, boundaries,
      },
    });
    const param = node.parameters.get('rate');
    if (!param) { node.port.close(); return null; }
    node.connect(destination);
    let started = false, ended = false;
    const voice: ClipTimeStretch = {
      start(when, sourceOffsetSeconds = 0, sourceDurationSeconds) {
        if (started || ended) return;
        started = true;
        const offset = Number.isFinite(sourceOffsetSeconds) ? Math.max(0, sourceOffsetSeconds) : 0;
        const duration = Number.isFinite(sourceDurationSeconds) ? Math.max(0, sourceDurationSeconds!) : buffer.duration - offset;
        node.port.postMessage({type:'start', frame:Math.round(Math.max(context.currentTime,when) * context.sampleRate),
          sourceOffset:offset * buffer.sampleRate, sourceEnd:Math.min(buffer.duration,offset + duration) * buffer.sampleRate});
      },
      stop(when = context.currentTime) {
        if (!ended) node.port.postMessage({type:'stop', frame:Math.round(Math.max(context.currentTime,when)*context.sampleRate)});
      },
      setRateAtTime(rate, when) {
        if (!ended && Number.isFinite(rate) && rate > 0) param.setValueAtTime(Math.max(.015,Math.min(64,rate)),when);
      },
      cancelRateAutomationFrom(when) {
        if (!ended) param.cancelScheduledValues(when);
      },
    };
    const cleanup = () => {
      if (ended) return;
      ended = true;
      node.disconnect();
      node.port.close();
      voice.onended?.();
    };
    node.port.onmessage = ({data}) => { if (data === 'ended') cleanup(); };
    node.onprocessorerror = cleanup;
    return voice;
  } catch {
    return null;
  }
}
