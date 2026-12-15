import type { AutomationPoint, PianoRollNote, StepSequencerRow } from '../types/daw';

export const C_MINOR_PENTATONIC_SEMITONES = [0, 3, 5, 7, 10] as const;
export const C_MINOR_NATURAL_SEMITONES = [0, 2, 3, 5, 7, 8, 10] as const;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToNoteName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  return `${note}${octave}`;
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function dbToGain(db: number): number {
  if (db <= -40) return 0;
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  if (gain <= 0.0001) return -40;
  return Math.max(-40, Math.min(10, 20 * Math.log10(gain)));
}

export function isPitchInScale(midi: number, scale: readonly number[] = C_MINOR_PENTATONIC_SEMITONES): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return scale.includes(pc);
}

export function snapPitchToScale(midi: number, scale: readonly number[] = C_MINOR_PENTATONIC_SEMITONES): number {
  if (isPitchInScale(midi, scale)) return midi;
  for (let offset = 1; offset <= 6; offset++) {
    if (isPitchInScale(midi + offset, scale)) return midi + offset;
    if (isPitchInScale(midi - offset, scale)) return midi - offset;
  }
  return midi;
}

export function formatDawTimecode(barFloat: number, bpm: number, elapsed?: number, signature:{numerator:number;denominator:number}={numerator:4,denominator:4}): { timecode: string; barLabel: string } {
  const safeBar = Math.max(1, barFloat);
  const position=(safeBar-1)*signature.denominator;
  const fullMeasures=position/signature.numerator;
  const wholeBar=Math.floor(fullMeasures)+1;
  const beatFloat=position%signature.numerator;
  const beat = Math.floor(beatFloat) + 1;
  const ticks = Math.floor((beatFloat - Math.floor(beatFloat)) * 1000);

  const totalBeats = (safeBar - 1) * 4;
  const totalSeconds = elapsed ?? (totalBeats * 60) / Math.max(10, bpm);
  // Offset base display to match 01:42:16:08 around Bar 41.01 when playing from start or drop
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  const frames = Math.floor((totalSeconds - Math.floor(totalSeconds)) * 30);

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');

  return {
    timecode: `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}:${pad2(frames)}`,
    barLabel: `Bar ${wholeBar}.${pad2(beat)}.${pad3(ticks)}`,
  };
}

export function stepTimeWithSwing(stepIndex: number, sixteenthDurationSec: number, swingPercent: number): number {
  const baseTime = stepIndex * sixteenthDurationSec;
  // Swing delays odd 16th steps (1, 3, 5...) proportionally
  if (stepIndex % 2 === 1) {
    const normalized = Math.max(0, Math.min(100, swingPercent) - 50) / 50; // 50% = straight, 100% = full triplet
    return baseTime + normalized * (sixteenthDurationSec * 0.33);
  }
  return baseTime;
}

export function evaluateAutomationCurve(points: AutomationPoint[], bar: number): number {
  if (!points || points.length === 0) return 0.5;
  const sorted = [...points].sort((a, b) => a.bar - b.bar);
  if (bar <= sorted[0].bar) return sorted[0].value;
  if (bar >= sorted[sorted.length - 1].bar) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    if (bar >= p0.bar && bar <= p1.bar) {
      const span = Math.max(0.0001, p1.bar - p0.bar);
      const t = (bar - p0.bar) / span;
      // Smoothstep curve for musical Bezier feel
      const smooth = t * t * (3 - 2 * t);
      return p0.value + (p1.value - p0.value) * smooth;
    }
  }
  return 0.5;
}

export interface ChordDefinition {
  name: string;
  rootMidi: number;
  intervals: number[];
  color: string;
}

export const HARMONIC_WHEEL_CHORDS: ChordDefinition[] = [
  { name: 'C Minor 9', rootMidi: 60, intervals: [0, 3, 7, 10, 14], color: '#18d8f0' },
  { name: 'Ab Maj 7', rootMidi: 56, intervals: [0, 4, 7, 11], color: '#9b51ff' },
  { name: 'Bb 13', rootMidi: 58, intervals: [0, 4, 7, 10, 14, 21], color: '#f038a8' },
  { name: 'F Minor 9', rootMidi: 65, intervals: [0, 3, 7, 10, 14], color: '#2b7cff' },
  { name: 'G Minor 7', rootMidi: 67, intervals: [0, 3, 7, 10], color: '#ff6b2b' },
  { name: 'Eb Maj 9', rootMidi: 63, intervals: [0, 4, 7, 11, 14], color: '#52ff5a' },
];

export function buildChordNotes(
  chord: ChordDefinition,
  startStep: number,
  durationSteps = 8,
  velocity = 0.78
): PianoRollNote[] {
  return chord.intervals.map((interval, idx) => ({
    id: `chord_${chord.name.replace(/\s+/g, '')}_${startStep}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    pitch: chord.rootMidi + interval,
    startStep,
    durationSteps,
    velocity,
    pan: (idx - chord.intervals.length / 2) * 0.12,
    release: 0.65,
    pitchFine: 0,
    cutoff: 0.72,
    resonance: 0.35,
    color: chord.color,
    chordLabel: idx === 0 ? chord.name : undefined,
  }));
}

export function applyGrooveMutation(
  row: StepSequencerRow,
  mode: 'vary' | 'syncopate' | 'roll',
  seed = 1
): StepSequencerRow {
  const steps = [...row.steps];
  const velocities = [...row.velocities];
  const pitches = [...row.pitches];

  if (mode === 'vary') {
    for (let i = 0; i < 32; i++) {
      const hash = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453;
      const r = hash - Math.floor(hash);
      if (i % 4 !== 0 && r > 0.78) {
        steps[i] = !steps[i];
        velocities[i] = steps[i] ? 0.52 + r * 0.42 : 0.25;
      } else if (steps[i]) {
        velocities[i] = Math.max(0.35, Math.min(1, velocities[i] + (r - 0.5) * 0.24));
      }
    }
  } else if (mode === 'syncopate') {
    // Shift offbeat accents onto syncopated 16th slots (3, 6, 11, 14, 19, 22, 27, 30)
    const syncSlots = [3, 6, 11, 14, 19, 22, 27, 30];
    syncSlots.forEach((slot, idx) => {
      steps[slot] = idx % 2 === 0 || seed % 2 === 0;
      velocities[slot] = 0.68 + (idx % 3) * 0.1;
    });
  } else if (mode === 'roll') {
    // Rapid crescendo roll across final 8 steps (24..31)
    for (let i = 24; i < 32; i++) {
      steps[i] = true;
      velocities[i] = 0.45 + ((i - 24) / 7) * 0.55;
      pitches[i] = Math.min(7, Math.floor((i - 24) / 2));
    }
  }

  return { ...row, steps, velocities, pitches };
}

export function applyHarmonicVoices(
  notes: PianoRollNote[],
  thirdMix: number,
  fifthMix: number,
  seventhMix: number
): PianoRollNote[] {
  const baseNotes = notes.filter((n) => !n.id.startsWith('harm_'));
  const melodyNotes = baseNotes.filter((n) => n.pitch >= 72 && !n.muted);
  const generated: PianoRollNote[] = [];

  for (const n of melodyNotes) {
    if (thirdMix > 0.25) {
      generated.push({
        ...n,
        id: `harm_3rd_${n.id}`,
        pitch: snapPitchToScale(n.pitch - 3, C_MINOR_NATURAL_SEMITONES),
        velocity: Math.min(1, n.velocity * thirdMix),
        color: '#9b51ff',
      });
    }
    if (fifthMix > 0.25) {
      generated.push({
        ...n,
        id: `harm_5th_${n.id}`,
        pitch: snapPitchToScale(n.pitch - 5, C_MINOR_NATURAL_SEMITONES),
        velocity: Math.min(1, n.velocity * fifthMix),
        color: '#2b7cff',
      });
    }
    if (seventhMix > 0.25) {
      generated.push({
        ...n,
        id: `harm_7th_${n.id}`,
        pitch: snapPitchToScale(n.pitch + 3, C_MINOR_NATURAL_SEMITONES),
        velocity: Math.min(1, n.velocity * seventhMix),
        color: '#f038a8',
      });
    }
  }

  return [...baseNotes, ...generated];
}

export function generateDeterministicPeaks(seedString: string, count = 64): number[] {
  let h = 2166136261;
  for (let i = 0; i < seedString.length; i++) {
    h ^= seedString.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const peaks: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= i * 2654435761;
    h = Math.imul(h, 16777619);
    const val = ((h >>> 0) % 1000) / 1000;
    const env = Math.sin((i / count) * Math.PI);
    peaks.push(Math.max(0.12, Math.min(1, val * 0.72 + env * 0.35)));
  }
  return peaks;
}
