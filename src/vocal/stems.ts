import {suiteTail} from '../suite/graph'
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
  const { zipSync } = await import('fflate');
  const tracks = p.tracks.filter(
    (t) =>
      !t.mute && (!p.tracks.some((q) => q.solo) || t.solo) && p.clips.some((c) => c.track === t.id && !c.muted),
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
  const waves: Record<string, Uint8Array> = {};
  const render = new VocalAudio();
  render.assets = audio.assets;
  const all = await render.prepare(p, 0);
  const seconds = render.duration(p, all) - suiteTail(p) + tail;
  const frames = Math.ceil(seconds * 48000);
  if (frames * 4 * rows.length > 300_000_000) throw Error('Stem archive too large. Solo a smaller group.');
  for (const [i, row] of rows.entries()) {
    if (signal.aborted) throw Error('Cancelled');
    progress('Stem ' + (i + 1) + ' / ' + rows.length + ' · ' + row.name);
    const output = await render.renderMix(row.session, tail);
    const aligned = new AudioBuffer({ sampleRate: 48000, length: frames, numberOfChannels: 2 });
    for (let j = 0; j < 2; j++) aligned.getChannelData(j).set(output.getChannelData(j).subarray(0, frames));
    waves[i + 1 + ' ' + row.name.replace(/[^\w .]/g, '_') + '.wav'] = new Uint8Array(
      await encodeStereoWav(aligned).arrayBuffer(),
    );
  }
  return new Blob([Uint8Array.from(zipSync(waves, { level: 0 }))], { type: 'application/zip' });
}
