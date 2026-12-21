import { isDevice } from '../suite/spec';
import { id, type Track } from './model';

// VocalAudio.prepare already rendered clip pitch, harmony and the legacy chain.
// Mixer inserts still run live, each with a separate automation and meter identity.
export function frozenTrack(origin: Track, sourceId: string, frozenId: string): Track {
  const copy = structuredClone(origin);
  copy.id = id();
  delete copy.sharedSource;
  copy.name = 'Freeze · ' + origin.name;
  copy.mute = false;
  copy.mix.legacy = false;
  if (copy.tuneX) copy.tuneX.bypass = true;
  for (const slot of copy.plugins ?? []) {
    if (slot.id === 'jd-tune-x') slot.enabled = false;
    if (!isDevice(slot)) continue;
    slot.uid = id();
    const mix = slot.automation?.mix;
    if (mix?.anchor) {
      if (mix.anchor.clip === sourceId) mix.anchor.clip = frozenId;
      else delete mix.anchor;
    }
  }
  return copy;
}
