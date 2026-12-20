import { isDevice } from './spec';
import type { Track } from '../vocal/model';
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
export function vocalKeys(tracks: Track[], target: string) {
  return possibleKeys(
    tracks.map((t) => ({ source: t.id, keys: (t.plugins ?? []).filter(isDevice).map((d) => d.sidechain) })),
    target,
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
