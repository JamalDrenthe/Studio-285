import type { PlaylistClip, PlaylistTrack, StepPattern, StepSequencerRow } from '../types/daw';

export const PATTERN_STEPS = 32;
export const STEPS_PER_BAR = 16;
export const MAX_STEP_PATTERNS = 32;

export function copyStepRows(rows: StepSequencerRow[]): StepSequencerRow[] {
  return rows.map((row) => ({
    ...row,
    steps: [...row.steps],
    velocities: [...row.velocities],
    pitches: [...row.pitches],
  }));
}

export function getPatternHits(
  globalStep: number,
  clips: PlaylistClip[],
  tracks: PlaylistTrack[],
  patterns: StepPattern[],
): Array<{ row: StepSequencerRow; step: number }> {
  if (patterns.length === 0) return [];
  const hits: Array<{ row: StepSequencerRow; step: number }> = [];
  const hasSolo = tracks.some((track) => track.solo && !track.isAutomation);
  for (const clip of clips) {
    if (clip.type !== 'pattern' || clip.muted || !clip.patternId) continue;
    const relative = globalStep - ((clip.startBar - 1) * STEPS_PER_BAR);
    if (relative < 0 || relative >= clip.lengthBars * STEPS_PER_BAR) continue;
    const track = tracks.find((track) => track.id === clip.trackId);
    if (!track || track.muted || (hasSolo && !track.solo)) continue;
    const pattern = patterns.find((pattern) => pattern.id === clip.patternId);
    if (!pattern) continue;
    const step = (relative + (clip.patternOffsetSteps ?? 0)) % PATTERN_STEPS;
    const hasRowSolo=pattern.rows.some(row=>row.solo);
    for (const row of pattern.rows) {
      if (!row.muted && (!hasRowSolo||row.solo) && row.steps[step]) hits.push({ row, step });
    }
  }
  return hits;
}
