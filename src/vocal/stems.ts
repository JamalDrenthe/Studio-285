import { stemZip } from '../audio/stemZip';
import { suiteTail } from '../suite/graph';
import { encodeStereoWav } from '../audio/wavExport';
import { VocalAudio } from './audio';
import { type Session } from './model';
export async function stemArchive(
  p: Session,
  audio: VocalAudio,
  tail: number,
  progress: (s: string) => void,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const tracks = p.tracks.filter(
    (t) =>
      !t.mute &&
      (!p.tracks.some((q) => q.solo) || t.solo) &&
      p.clips.some((c) => c.track === t.id && !c.muted),
  );
  const midi = p.midiOverlays?.filter((o) => !o.muted && !p.tracks.some((q) => q.solo)) ?? [];
  const rows = [
    ...tracks.map((t) => ({
      name: t.name,
      session: { ...p, tracks: p.tracks.map((q) => ({ ...q, solo: q === t })), midiOverlays: undefined },
    })),
    ...midi.map((o) => ({
      name: o.name,
      session: { ...p, tracks: p.tracks.map((t) => ({ ...t, mute: true, solo: false })), midiOverlays: [o] },
    })),
  ];
  if (!rows.length) throw Error('No audible stems');

  const render = new VocalAudio();
  render.assets = audio.assets;
  const stop = () => render.cancel?.();
  signal.addEventListener('abort', stop, { once: true });
  try {
    const all = await render.prepare(p, 0);
    signal.throwIfAborted();
    const seconds = render.duration(p, all) - suiteTail(p) + tail;
    const frames = Math.ceil(seconds * 48000);
    if (frames * 4 * rows.length > 300_000_000) throw Error('Stem archive too large. Solo a smaller group.');
    return await stemZip(
      rows.map((row) => ({
        name: row.name,
        render: async () => {
          const output = await render.renderMix(row.session, tail);
          signal.throwIfAborted();
          const aligned = new AudioBuffer({ sampleRate: 48000, length: frames, numberOfChannels: 2 });
          for (let j = 0; j < 2; j++)
            aligned.getChannelData(j).set(output.getChannelData(j).subarray(0, frames));
          return encodeStereoWav(aligned);
        },
      })),
      signal,
      progress,
    );
  } finally {
    signal.removeEventListener('abort', stop);
  }
}
