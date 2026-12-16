import { type Pitch, type Key, validPitch } from './model';
type Task =
  | { type: 'render'; channels: Float32Array[]; edit: Pitch; rate: number }
  | { type: 'key' | 'analyze'; samples: Float32Array; rate: number; source?: string };
function task<T>(data: Task, signal?: AbortSignal, progress?: (n: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pitch.worker.ts', import.meta.url), { type: 'module' });
    const close = () => {
      worker.terminate();
      signal?.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      close();
      reject(Error('Cancelled'));
    };
    if (signal?.aborted) return cancel();
    signal?.addEventListener('abort', cancel);
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) {
        progress?.(data.progress);
        return;
      }
      close();
      if (data.error) reject(Error(data.error + ' · Retry or use Dry'));
      else resolve(data.output);
    };
    worker.onerror = (e) => {
      close();
      reject(Error(e.message || 'Audio worker unavailable · use Dry or reload'));
    };
    const channels = data.type === 'render' ? data.channels : [data.samples];
    worker.postMessage(
      data,
      channels.map((x) => x.buffer as ArrayBuffer),
    );
  });
}
function mono(b: AudioBuffer, start = 0, length = b.duration) {
  const a = Math.round(start * b.sampleRate),
    x = b.getChannelData(0).slice(a, a + Math.round(length * b.sampleRate));
  if (b.numberOfChannels > 1) {
    const right = b.getChannelData(1);
    for (let i = 0; i < x.length; i++) x[i] = (x[i] + right[a + i]) * 0.5;
  }
  return x;
}
export const measureVoice = (b: AudioBuffer, s: AbortSignal, onProgress: (n: number) => void) =>
  task<Pitch>({ type: 'analyze', rate: b.sampleRate, samples: mono(b) }, s, onProgress);
export const detect = (b: AudioBuffer, c: { name: string; offset: number; length: number }, s: AbortSignal) =>
  task<Key[]>(
    { type: 'key', rate: b.sampleRate, samples: mono(b, c.offset, Math.min(c.length, 60)), source: c.name },
    s,
  );
export async function clipSource(
  b: AudioBuffer,
  c: { pitch?: Pitch; vocalFx?: import('./fx').FX },
  signal?: AbortSignal,
) {
  const pitch = await pitchSource(b, c.pitch, signal);
  if (!c.vocalFx) return pitch;
  const { renderFx } = await import('./fx');
  return (await renderFx(pitch, c.vocalFx)).audio;
}
export async function pitchSource(b: AudioBuffer, d?: Pitch, signal?: AbortSignal) {
  if (!d || d.bypass) return b;
  if (!validPitch(d)) throw Error('Invalid pitch edits');
  const channels = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i).slice());
  const output = await task<Float32Array[]>({ type: 'render', edit: d, channels, rate: b.sampleRate }, signal);
  const next = new AudioBuffer({
    sampleRate: b.sampleRate,
    length: b.length,
    numberOfChannels: b.numberOfChannels,
  });
  output.forEach((v, i) => next.getChannelData(i).set(v));
  return next;
}
