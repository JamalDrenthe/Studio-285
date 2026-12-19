import { VocalAudio } from '../vocal/audio';
import type { Session } from '../vocal/model';
import { fragment, type Region } from '../vocal/regions';
import { prepareSuite, suiteGraph, plan, trimLatency, type Routing } from './graph';
import type { Device } from './spec';
export async function noiseOnly(d: Device, src: AudioBuffer) {
  const rate = src.sampleRate;
  const routing: Routing = {
    tracks: [[{ ...d, enabled: true, range: undefined }]],
    aux: [{}],
    tempo: { bpm: 120 },
  };
  const delay = plan(routing, rate).total,
    ctx = new OfflineAudioContext(2, src.length + delay, rate);
  await prepareSuite(ctx, routing);
  const graph = suiteGraph(ctx, routing, 0, 0),
    node = ctx.createBufferSource();
  node.buffer = src;
  graph.insert(node, 0).connect(ctx.destination);
  node.start();
  try {
    const b = trimLatency(await ctx.startRendering(), delay);
    for (let j = 0; j < 2; j++) {
      const v = b.getChannelData(j),
        dry = src.getChannelData(Math.min(j, src.numberOfChannels - 1));
      for (let i = 0; i < v.length; i++) v[i] = dry[i] - v[i];
    }
    return b;
  } finally {
    graph.close();
  }
}
export async function mix(p: Session, audio: VocalAudio, span?: Region, tails = true, previewTelemetry = false) {
  const player = new VocalAudio();
  player.assets = audio.assets;
  const session =
    span && tails
      ? {
          ...p,
          clips: p.clips
            .filter((c) => c.start <= span.end - 0.001)
            .map((c) =>
              c.start + c.length > span.end && (!c.productionTiming || c.productionTiming.mode === 'none')
                ? fragment(c, { start: 0, end: span.end - c.start })
                : c,
            ),
        }
      : p;
  const src = await player.renderMix(session, tails ? undefined : 0, false, previewTelemetry);
  const sr = src.sampleRate,
    start = Math.round((span?.start ?? 0) * sr);
  let end = span && !tails ? Math.min(src.length, Math.round(span.end * sr)) : src.length;
  if (tails) {
    const floor = Math.round((span?.end ?? Math.max(0, ...p.clips.map((c) => c.start + c.length))) * sr);
    const l = src.getChannelData(0),
      r = src.getChannelData(1);
    while (end > floor && Math.max(Math.abs(l[end - 1]), Math.abs(r[end - 1])) < 1e-5) end--;
    end = Math.min(src.length, end + Math.round(0.08 * sr));
  }
  if (end <= start) throw Error('Select a region with audio.');
  const b = new AudioBuffer({ length: end - start, numberOfChannels: 2, sampleRate: sr });
  for (let i = 0; i < 2; i++) {
    const x = b.getChannelData(i);
    x.set(src.getChannelData(i).subarray(start, end));
    if (!tails) for (let j = 0; j < Math.min(240, b.length); j++) x[x.length - j - 1] *= j / 240;
  }
  return { b, meters: player.meters, telemetry: player.telemetry };
}
