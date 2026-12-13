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

export function editRegion(p: Session, c: Clip, span: Region, action: RegionAction, delta = 0) {
  const part = fragment(c, span);
  if (action === 'comp') {
    // All competing takes stay recoverable. Only replacement audio is enabled in the selected span.
    part.muted = false;
    return { clips: [...punch(p.clips, part), part], part };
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
