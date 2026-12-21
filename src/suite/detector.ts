import { isDevice } from './spec';
import type { Track, Session } from '../vocal/model';
import type { MixerChannel } from '../types/daw';

// Check draft edges only. Existing projects still load with their original pre-insert taps.
export function possibleKeys(rows: { source: string; keys: (string | undefined)[] }[], target: string) {
  const blocked = new Set([target]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const { source, keys } of rows) {
      if (!blocked.has(source) && keys.some((k) => k !== undefined && blocked.has(k))) {
        blocked.add(source);
        changed = true;
      }
    }
  }
  return new Set(rows.map((r) => r.source).filter((key) => !blocked.has(key)));
}
export const detectorKey = (track: Track) => track.sharedSource ?? track.id;

export function vocalDetectors(p: Pick<Session, 'tracks' | 'midiOverlays'>) {
  const sources = new Map<string, string[]>();
  const solo = p.tracks.some(t=>t.solo);
  function add(key: string, name: string) {
    const names = sources.get(key);
    if (names) names.push(name);
    else sources.set(key, [name]);
  }
  for (const t of p.tracks) add(detectorKey(t), t.name + (t.mute || (solo && !t.solo) ? ' · Muted' : ''));
  for (const row of p.midiOverlays ?? [])
    if (row.stackSource) add(row.stackSource, row.name + (row.muted || solo ? ' · Muted' : ''));
  return new Map(Array.from(sources, ([key, names]) => [key, names.join(' + ')]));
}

export function vocalKeys(tracks: Track[], target: string, midi: Session['midiOverlays'] = []) {
  const current = tracks.find(t => t.id === target);
  return possibleKeys(
    [
      ...tracks.map(t => ({source: detectorKey(t), keys: (t.plugins ?? []).filter(isDevice).map(d => d.sidechain)})),
      ...midi.flatMap(row => row.stackSource ? [{source: row.stackSource, keys: []}] : []),
    ],
    current ? detectorKey(current) : target,
  );
}
export function sourceKey(ch: MixerChannel) {
  return ch.jdSourceId ?? 'insert:' + ch.id;
}
export function insertKeys(channels: MixerChannel[], channel: MixerChannel) {
  return possibleKeys(
    channels.map((ch) => ({ source: sourceKey(ch), keys: (ch.jdRack ?? []).map((d) => d.sidechain) })),
    sourceKey(channel),
  );
}
