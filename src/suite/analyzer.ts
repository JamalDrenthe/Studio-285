import type { Findings } from './analysis';
import { stable } from './analysis';
import type { Clip } from '../vocal/model';
import type { Region } from '../vocal/regions';
import processorUrl from 'realtime-bpm-analyzer/processor?url';
import { createRealtimeBpmAnalyzer } from 'realtime-bpm-analyzer';
const cache = new Map<string, Findings>();
export function runAnalysis(
  x: Float32Array,
  rate: number,
  name: string,
  signal: AbortSignal,
  live = false,
  details = false,
  key = '',
) {
  if (key && cache.has(key)) return Promise.resolve(cache.get(key)!);
  return new Promise<Findings>((ok, no) => {
    const w = new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' });
    const close = () => {
      w.terminate();
      signal.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      close();
      no(Error('Cancelled'));
    };
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel);
    w.onerror = (e) => {
      close();
      no(Error(e.message || 'WASM unavailable. Use Tap Tempo or select a key manually.'));
    };
    w.onmessage = ({ data }) => {
      close();
      if (data.error) return no(Error(data.error));
      if (key) {
        if (cache.size >= 12) cache.delete(cache.keys().next().value!);
        cache.set(key, data.r);
      }
      ok(data.r);
    };
    w.postMessage({ x, rate, name, live, details }, [x.buffer as ArrayBuffer]);
  });
}
export function samples(c: Clip, b: AudioBuffer, span?: Region) {
  const speed = c.vocalFx?.tempo ?? 1,
    rate = b.sampleRate;
  const start = Math.round((c.offset + (span?.start ?? 0)) * speed * rate);
  const stop = Math.min(
    b.length,
    start + 180 * rate,
    Math.round((c.offset + (span?.end ?? c.length)) * speed * rate),
  );
  const x = b.getChannelData(0).slice(start, stop);
  if (b.numberOfChannels > 1) {
    const y = b.getChannelData(1);
    for (let i = 0; i < x.length; i++) x[i] = (x[i] + y[start + i]) * 0.5;
  }
  return { start, stop, x, rate };
}
export async function liveAnalysis(
  signal: AbortSignal,
  report: (r: Findings, state: string) => void,
  describe: (text: string) => void,
  external?: MediaStream,
) {
  const ctx = new AudioContext();
  let stream: MediaStream | undefined,
    reader: AudioWorkletNode | undefined,
    source: MediaStreamAudioSourceNode | undefined,
    analyzer: Awaited<ReturnType<typeof createRealtimeBpmAnalyzer>> | undefined;
  const end = () => {
    reader?.port.postMessage('stop');
    reader?.disconnect();
    source?.disconnect();
    analyzer?.stop();
    if (!external) stream?.getTracks().forEach((t) => t.stop());
    if (ctx.state !== 'closed') void ctx.close();
  };
  signal.addEventListener('abort', end, { once: true });
  try {
    await ctx.resume();
    stream =
      external ??
      (await navigator.mediaDevices.getUserMedia({
        audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
      }));
    if (signal.aborted) return end();
    const settings = stream.getAudioTracks()[0].getSettings();
    describe(
      ['noiseSuppression', 'echoCancellation', 'autoGainControl']
        .map((k) => k + ' ' + (settings[k as keyof MediaTrackSettings] ?? '?'))
        .join(' · '),
    );
    await ctx.audioWorklet.addModule('/worklets/jd-listen.js');
    analyzer = await createRealtimeBpmAnalyzer(ctx, { processorUrl });
    if (signal.aborted) return end();
    source = ctx.createMediaStreamSource(stream);
    source.connect(analyzer.input);
    let comparison = 0,
      busy = false;
    const history: number[] = [];
    analyzer.on('reading', (r) => {
      comparison = r.bpmExact;
    });
    reader = new AudioWorkletNode(ctx, 'jd-listen');
    reader.port.onmessage = async ({ data }) => {
      if (signal.aborted) return;
      const x: Float32Array = data.slice();
      reader!.port.postMessage(data, [data.buffer]);
      if (busy) return;
      busy = true;
      try {
        const r = await runAnalysis(x, ctx.sampleRate, 'Microphone', signal, true);
        if (signal.aborted) return;
        r.alternative = comparison || undefined;
        const bpm = r.bpm ?? r.streamBpm;
        if (!bpm) history.length = 0;
        report({ ...r, bpm }, !bpm ? 'Listening' : stable(history, bpm) ? 'Stable' : 'Provisional');
      } catch (e) {
        if (!signal.aborted) describe('Analysis failed · Stop and retry. ' + String(e));
      } finally {
        busy = false;
      }
    };
    source.connect(reader).connect(ctx.destination);
    stream.getAudioTracks()[0].addEventListener(
      'ended',
      () => {
        if (!signal.aborted) {
          describe('Input disconnected · select Live again.');
          end();
        }
      },
      { once: true },
    );
  } catch (e) {
    end();
    throw e;
  }
}
export async function roomTone(signal: AbortSignal) {
  const ctx = new AudioContext();
  let stream: MediaStream | undefined;
  const close = () => {
    stream?.getTracks().forEach((t) => t.stop());
    if (ctx.state !== 'closed') void ctx.close();
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    await ctx.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
    });
    if (signal.aborted) throw Error('Cancelled');
    await ctx.audioWorklet.addModule('/worklets/jd-listen.js');
    const reader = new AudioWorkletNode(ctx, 'jd-listen', { processorOptions: { seconds: 1 } });
    const mic = ctx.createMediaStreamSource(stream);
    try {
      const x = await new Promise<Float32Array>((ok, no) => {
        const timeout = setTimeout(
          () => no(Error('No microphone signal. Check the device or learn from a clip.')),
          6000,
        );
        const cancel = () => {
          clearTimeout(timeout);
          no(Error('Cancelled'));
        };
        signal.addEventListener('abort', cancel, { once: true });
        reader.port.onmessage = (e) => {
          clearTimeout(timeout);
          signal.removeEventListener('abort', cancel);
          ok(e.data);
        };
        mic.connect(reader).connect(ctx.destination);
      });
      return { rate: ctx.sampleRate, x };
    } finally {
      reader.port.postMessage('stop');
      reader.disconnect();
      mic.disconnect();
    }
  } catch (e) {
    if (signal.aborted) throw Error('Cancelled');
    throw Error('Microphone unavailable. Learn from a clip instead. ' + String(e));
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
}
