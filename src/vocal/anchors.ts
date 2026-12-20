import { cycleGrid } from './cycle';
import type { Session } from './model';
import { isDevice } from '../suite/spec';
import { followClip } from '../suite/effectBlock';

export function followVocalClips(previous: Session, next: Session): Session {
  if (
    previous.id !== next.id ||
    (previous.clips === next.clips &&
      previous.bpm === next.bpm &&
      previous.productionTempo === next.productionTempo)
  )
    return next;
  if (!next.tracks.some((t) => t.plugins?.some((d) => isDevice(d) && d.automation?.mix?.anchor))) return next;
  const grid = cycleGrid(next);
  const clips = new Map(next.clips.map((c) => [c.id, c]));
  const tracks = next.tracks.map((t) => {
    let changed = false;
    const plugins = t.plugins?.map((d) => {
      if (!isDevice(d)) return d;
      const anchor = d.automation?.mix?.anchor;
      if (!anchor) return d;
      const clip = clips.get(anchor.clip);
      changed = true;
      return followClip(
        d,
        anchor.clip,
        clip?.track === t.id ? Math.round(grid.ticks(clip.start)) : undefined,
      );
    });
    return changed ? { ...t, plugins } : t;
  });
  return { ...next, tracks };
}
