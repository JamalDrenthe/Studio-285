import { clamp, id, punch, type Clip, type Session, type Track } from './model.ts';

export type RegionAction = 'comp' | 'gain' | 'silence' | 'crop' | 'split';
export type Region = { start: number; end: number };

// Region coordinates are relative to the visible clip, not to the underlying recording.
export function fragment(c: Clip, { start, end }: Region): Clip {
  if (!(start >= 0 && end <= c.length && end - start >= 0.001)) throw Error('Invalid selection');
  const length = end - start;
  return {
    ...c,
    id: id(),
    offset: c.offset + start,
    start: c.start + start,
    length,
    fadeIn: Math.min(start === 0 ? c.fadeIn : 0.002, length / 2),
    fadeOut: Math.min(end === c.length ? c.fadeOut : 0.002, length / 2),
  };
}

export function editRegion(p: Session, c: Clip, span: Region, action: RegionAction | 'compWithFades', delta = 0) {
  const part = fragment(c, span);
  if (action === 'comp' || action === 'compWithFades') {
    // All competing takes stay recoverable. Only replacement audio is enabled in the selected span.
    part.muted = false;
    const clips = punch(p.clips, part);
    // Preserve sample-exact replacement in the Wave Editor. Only take lanes request overlaps.
    if (action === 'comp') return { clips: [...clips, part], part };
    // Extend neighbouring source windows into the new word, never beyond their original recordings.
    const stop = part.start + part.length;
    for (const piece of clips) {
      if (
        piece.track !== part.track ||
        piece.muted ||
        p.clips.includes(piece) ||
        (piece.productionTiming && piece.productionTiming.mode !== 'none')
      )
        continue;
      const old = p.clips.find(
        (x) =>
          !x.muted &&
          x.track === piece.track &&
          x.asset === piece.asset &&
          Math.abs(x.offset - x.start - (piece.offset - piece.start)) < 1e-6 &&
          x.start <= piece.start &&
          x.start + x.length >= piece.start + piece.length - 1e-6,
      );
      if (!old) continue;
      if (Math.abs(piece.start + piece.length - part.start) < 1e-6) {
        const dt = Math.min(0.004, part.length / 2, old.start + old.length - part.start, piece.length / 2);
        if (dt > 0) {
          piece.length += dt;
          piece.fadeOut = part.fadeIn = dt;
        }
      } else if (Math.abs(piece.start - stop) < 1e-6) {
        const dt = Math.min(0.004, part.length / 2, stop - old.start, piece.length / 2, piece.offset);
        if (dt > 0) {
          piece.offset -= dt;
          piece.start -= dt;
          piece.length += dt;
          piece.fadeIn = part.fadeOut = dt;
        }
      }
    }
    return { clips: [...clips, part], part };
  }
  if (action === 'silence') part.muted = true;
  if (action === 'gain') part.trim = clamp(c.trim + delta, -36, 18);
  const fragments: Clip[] = [part];
  if (action !== 'crop') {
    if (span.start >= 0.001) fragments.unshift(fragment(c, { start: 0, end: span.start }));
    if (c.length - span.end >= 0.001) fragments.push(fragment(c, { start: span.end, end: c.length }));
  }
  return { clips: p.clips.flatMap((clip) => (clip.id === c.id ? fragments : [clip])), part };
}

export function auditionSession(p: Session, t: Track, c: Clip, span: Region, dry: boolean): Session {
  const clip = fragment(c, span);
  // Solo the selection even when auditioning an archived, muted take.
  return {
    ...p,
    clips: [{ ...clip, start: 0, muted: false }],
    tracks: [
      {
        ...t,
        solo: false,
        mute: false,
        automation: [],
        mix: { ...t.mix, bypass: dry },
      },
    ],
  };
}
