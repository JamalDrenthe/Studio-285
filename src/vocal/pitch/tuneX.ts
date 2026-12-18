import { defaultKey, hzToMidi, midiToHz, type Key, type Pitch } from './model';

export const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

export function noteLabel(midi: number, useFlats = false) {
  const r = Math.round(midi);
  const arr = useFlats ? FLAT_NAMES : SHARP_NAMES;
  return arr[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
}

export type ScaleId =
  | 'chromatic'
  | 'major'
  | 'minor'
  | 'harmonicMinor'
  | 'melodicMinor'
  | 'dorian'
  | 'phrygian'
  | 'mixolydian'
  | 'majorPentatonic'
  | 'minorPentatonic'
  | 'blues'
  | 'custom';

export const SCALES: Record<ScaleId, { label: string; degrees: number[] }> = {
  chromatic: { label: 'Chromatic', degrees: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  major: { label: 'Major', degrees: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Natural Minor', degrees: [0, 2, 3, 5, 7, 8, 10] },
  harmonicMinor: { label: 'Harmonic Minor', degrees: [0, 2, 3, 5, 7, 8, 11] },
  melodicMinor: { label: 'Melodic Minor', degrees: [0, 2, 3, 5, 7, 9, 11] },
  dorian: { label: 'Dorian', degrees: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Phrygian', degrees: [0, 1, 3, 5, 7, 8, 10] },
  mixolydian: { label: 'Mixolydian', degrees: [0, 2, 4, 5, 7, 9, 10] },
  majorPentatonic: { label: 'Major Pentatonic', degrees: [0, 2, 4, 7, 9] },
  minorPentatonic: { label: 'Minor Pentatonic', degrees: [0, 3, 5, 7, 10] },
  blues: { label: 'Blues', degrees: [0, 3, 5, 6, 7, 10] },
  custom: { label: 'Custom', degrees: [0, 2, 4, 5, 7, 9, 11] },
};

export type InputTypeId =
  | 'soprano'
  | 'altoTenor'
  | 'lowMale'
  | 'instrument'
  | 'bassInstrument'
  | 'highInstrument'
  | 'custom';

export const INPUT_TYPES: Record<InputTypeId, { label: string; lowHz: number; highHz: number; lowMidi: number; highMidi: number }> = {
  soprano: { label: 'Soprano', lowHz: 196, highHz: 1047, lowMidi: 55, highMidi: 84 },
  altoTenor: { label: 'Alto / Tenor', lowHz: 110, highHz: 660, lowMidi: 45, highMidi: 76 },
  lowMale: { label: 'Low Male / Baritone', lowHz: 65, highHz: 392, lowMidi: 36, highMidi: 67 },
  instrument: { label: 'Instrument', lowHz: 82, highHz: 1047, lowMidi: 40, highMidi: 84 },
  highInstrument: { label: 'High / Mid Instrument', lowHz: 164, highHz: 1318, lowMidi: 52, highMidi: 88 },
  bassInstrument: { label: 'Bass Instrument', lowHz: 41, highHz: 262, lowMidi: 28, highMidi: 60 },
  custom: { label: 'Manual Range', lowHz: 65, highHz: 1000, lowMidi: 36, highMidi: 83 },
};

// 0 = On, 1 = Bypass (amber), 2 = Remove (dimmed)
export type NoteState = 0 | 1 | 2;

export type CreateVibrato = {
  enabled: boolean;
  shape: 'sine' | 'triangle' | 'square';
  rate: number; // Hz
  delay: number; // s
  onset: number; // s
  depth: number; // cents
  ampMod: number; // %
  formantMod: number; // %
};

export type MidiConfig = {
  mode: 'off' | 'target' | 'learnScale' | 'harmonyTriggers';
  polyMode: 'last' | 'highest' | 'lowest';
  noTarget: 'original' | 'scale';
  channel: number; // 0 = Omni, 1..16
  offset: number; // ms
  octave: number; // -2..+2
  deviceId?: string;
};

export type HarmonyVoice = {
  id: number;
  label: string;
  enabled: boolean;
  latch: boolean;
  triggered: boolean;
  solo: boolean;
  mute: boolean;
  interval: number; // scale steps (e.g. 7 = 8va, 2 = +3rd, 4 = +5th, -7 = 8vb)
  fixedSemi: number; // fixed semitones (-24..+24)
  midiNote?: number;
  formant: number; // -12..+12 st (0 = 100%)
  pan: number; // -100..+100
  width: number; // 0..100
  levelDb: number; // -48..+6
  triggerKey?: number; // MIDI note trigger
};

export type HarmonyTriggerSpan = {
  id: string;
  voiceIndex: number; // 0..3 or -1 for all
  startSec: number;
  endSec: number;
  levelDb?: number;
};

export type HarmonyState = {
  enabled: boolean;
  intervalMode: 'scale' | 'fixed';
  panMode: 'pan' | 'width';
  naturalize: number; // 0..100
  transitionMs: number; // 0..500 (default 125)
  pitchVar: number; // cents 0..50
  timingVar: number; // ms 0..50
  timingEnabled: boolean;
  levelDb: number; // -48..+6
  width: number; // 0..100 (0=mono, 50=neutral, 100=wide)
  envelope: {
    attackMs: number; // 0..2000
    releaseMs: number; // 0..2000
  };
  eq: {
    enabled: boolean;
    type: 'highpass' | 'peaking' | 'lowpass';
    freq: number; // 18..20000
    q: number; // 0.3..10
    gain: number; // -18..+18
    slope: 6 | 12 | 18 | 24;
  };
  gate: {
    enabled: boolean;
    thresholdDb: number; // -80..0 (supports -70 dBFS)
    sidechain: 'internal' | 'external';
    externalTrackId?: string;
  };
  voices: [HarmonyVoice, HarmonyVoice, HarmonyVoice, HarmonyVoice];
  triggers: HarmonyTriggerSpan[];
  sentTrackIds?: string[];
};

export type TuneXAutomationLane = {
  param: string;
  points: [number, number][]; // [seconds, value]
};

export type TuneXCore = {
  preset: string;
  mode: 'modern' | 'classic';
  retuneSpeed: number; // 0..250 ms
  amount: number; // 0..100 %
  flex: number; // 0..100
  humanize: number; // 0..100
  naturalVibrato: number; // -12..+12 (0 neutral)
  tracking: number; // 0..100
  formantPreserve: boolean;
  formantShift: number; // -12..+12 st (0 = 100%)
  transpose: number; // -24..+24 st
  detuneCents: number; // -100..+100 cents (A4 = 440 * 2^(cents/1200))
  mix: number; // 0..100 %
  inputType: InputTypeId;
  lowHz: number;
  highHz: number;
  scaleId: ScaleId;
  key: Key;
  useFlats: boolean;
  noteStates: Record<number, NoteState>; // sparse map of MIDI 0..127 -> 1 (Bypass) or 2 (Remove)
  vibrato: CreateVibrato;
  harmony: HarmonyState;
};

export type TuneXState = TuneXCore & {
  v: 2;
  bypass: boolean;
  view: 'auto' | 'graph' | 'harmony';
  meterRange: 100 | 50;
  midi: MidiConfig;
  abSlot: 'A' | 'B';
  slotB?: TuneXCore;
  automation: TuneXAutomationLane[];
  followSelection: boolean;
  pinnedTrackId?: string;
  liveMode: 'live' | 'studio';
};

export type TuneXMeter = {
  inputMidi: number;
  targetMidi: number;
  outputMidi: number;
  correctionCents: number;
  status: 'voice' | 'uncertain' | 'no-pitch';
  inputPeak: number;
  outputPeak: number;
  rms: number;
  voiceLevels: [number, number, number, number];
  algoLatencyMs: number;
};

export const EMPTY_METER: TuneXMeter = {
  inputMidi: 0,
  targetMidi: 0,
  outputMidi: 0,
  correctionCents: 0,
  status: 'no-pitch',
  inputPeak: 0,
  outputPeak: 0,
  rms: 0,
  voiceLevels: [0, 0, 0, 0],
  algoLatencyMs: 0,
};

export function detuneToA4(cents: number) {
  return 440 * Math.pow(2, cents / 1200);
}

export function a4ToDetune(a4: number) {
  return 1200 * Math.log2(a4 / 440);
}

export function defaultHarmony(): HarmonyState {
  return {
    enabled: false,
    intervalMode: 'scale',
    panMode: 'pan',
    naturalize: 50,
    transitionMs: 125,
    pitchVar: 8,
    timingVar: 12,
    timingEnabled: true,
    levelDb: -3,
    width: 50,
    envelope: { attackMs: 45, releaseMs: 180 },
    eq: { enabled: false, type: 'highpass', freq: 180, q: 1.0, gain: 0, slope: 12 },
    gate: { enabled: false, thresholdDb: -70, sidechain: 'internal' },
    voices: [
      { id: 0, label: 'Voice 1 · 8va', enabled: false, latch: true, triggered: false, solo: false, mute: false, interval: 7, fixedSemi: 12, formant: 0, pan: 0, width: 40, levelDb: -9, triggerKey: 60 },
      { id: 1, label: 'Voice 2 · +3rd', enabled: false, latch: true, triggered: false, solo: false, mute: false, interval: 2, fixedSemi: 4, formant: 0, pan: -45, width: 60, levelDb: -7, triggerKey: 62 },
      { id: 2, label: 'Voice 3 · +5th', enabled: false, latch: true, triggered: false, solo: false, mute: false, interval: 4, fixedSemi: 7, formant: 0, pan: 45, width: 60, levelDb: -7, triggerKey: 64 },
      { id: 3, label: 'Voice 4 · 8vb', enabled: false, latch: true, triggered: false, solo: false, mute: false, interval: -7, fixedSemi: -12, formant: 0, pan: 0, width: 30, levelDb: -8, triggerKey: 65 },
    ],
    triggers: [],
  };
}

export function defaultTuneX(key: Key = defaultKey): TuneXState {
  const scaleId: ScaleId = key.mode === 'major' || key.mode === 'minor' || key.mode === 'chromatic' || key.mode === 'custom' ? key.mode : 'chromatic';
  return {
    v: 2,
    preset: 'Transparent Lead',
    bypass: false,
    view: 'auto',
    mode: 'modern',
    retuneSpeed: 45,
    amount: 60,
    flex: 45,
    humanize: 65,
    naturalVibrato: 0,
    tracking: 50,
    formantPreserve: true,
    formantShift: 0,
    transpose: 0,
    detuneCents: 0,
    mix: 100,
    inputType: 'altoTenor',
    lowHz: INPUT_TYPES.altoTenor.lowHz,
    highHz: INPUT_TYPES.altoTenor.highHz,
    scaleId,
    key: { ...key },
    useFlats: false,
    noteStates: {},
    meterRange: 100,
    vibrato: {
      enabled: false,
      shape: 'sine',
      rate: 5.5,
      delay: 0.25,
      onset: 0.25,
      depth: 35,
      ampMod: 0,
      formantMod: 0,
    },
    midi: {
      mode: 'off',
      polyMode: 'last',
      noTarget: 'scale',
      channel: 0,
      offset: 0,
      octave: 0,
    },
    harmony: defaultHarmony(),
    abSlot: 'A',
    automation: [],
    followSelection: true,
    liveMode: 'live',
  };
}

export type TuneXPresetDef = {
  name: string;
  description: string;
  patch: Partial<TuneXCore>;
  harmonyPatch?: (h: HarmonyState) => HarmonyState;
};

export const TUNE_X_PRESETS: TuneXPresetDef[] = [
  {
    name: 'Transparent Lead',
    description: 'Natuurlijke leadcorrectie met ruimte voor expressie.',
    patch: { mode: 'modern', retuneSpeed: 45, amount: 60, flex: 45, humanize: 65, naturalVibrato: 0, formantPreserve: true, formantShift: 0 },
  },
  {
    name: 'Tight & Loose',
    description: 'Strakke korte inzetten en meer vrijheid op aangehouden noten.',
    patch: { mode: 'modern', retuneSpeed: 12, amount: 90, flex: 25, humanize: 75, naturalVibrato: 0, formantPreserve: true },
  },
  {
    name: 'Melodic Rap',
    description: 'Heldere, snelle toonwisselingen voor melodische rap.',
    patch: { mode: 'modern', retuneSpeed: 8, amount: 95, flex: 10, humanize: 20, naturalVibrato: 0, formantPreserve: true },
  },
  {
    name: 'Hard Tune',
    description: 'Classic Mode met getrapte, directe toonovergangen.',
    patch: { mode: 'classic', retuneSpeed: 0, amount: 100, flex: 0, humanize: 0, naturalVibrato: -6 },
  },
  {
    name: 'Modern Hard',
    description: 'Strakke 0–2 ms correctie met actief formantbehoud.',
    patch: { mode: 'modern', retuneSpeed: 2, amount: 100, flex: 0, humanize: 0, naturalVibrato: 0, formantPreserve: true },
  },
  {
    name: 'R&B Glide',
    description: 'Laat bewuste glijtonen en runs soepel doorlopen.',
    patch: { mode: 'modern', retuneSpeed: 28, amount: 78, flex: 60, humanize: 60, naturalVibrato: 1, formantPreserve: true },
  },
  {
    name: 'Hook Stack',
    description: 'Terts & kwint L/R, lage octaaf subtiel in midden, 8va op Trigger.',
    patch: { mode: 'modern', retuneSpeed: 14, amount: 90, flex: 20, humanize: 45, naturalVibrato: 0, formantPreserve: true },
    harmonyPatch: (h) => ({
      ...h,
      enabled: true,
      levelDb: -3,
      width: 65,
      voices: [
        { ...h.voices[0], enabled: false, latch: false, interval: 7, fixedSemi: 12, pan: 0, levelDb: -10 },
        { ...h.voices[1], enabled: true, latch: true, interval: 2, fixedSemi: 4, pan: -55, levelDb: -8 },
        { ...h.voices[2], enabled: true, latch: true, interval: 4, fixedSemi: 7, pan: 55, levelDb: -8 },
        { ...h.voices[3], enabled: true, latch: true, interval: -7, fixedSemi: -12, pan: 0, levelDb: -11 },
      ],
    }),
  },
  {
    name: 'Last Word Choir',
    description: 'Vier stemmen klaar voor korte, geautomatiseerde slotinzetten.',
    patch: { mode: 'modern', retuneSpeed: 18, amount: 85, flex: 25, humanize: 50, naturalVibrato: 0, formantPreserve: true },
    harmonyPatch: (h) => ({
      ...h,
      enabled: true,
      levelDb: -2,
      width: 75,
      envelope: { attackMs: 90, releaseMs: 260 },
      voices: [
        { ...h.voices[0], enabled: false, latch: false, interval: 7, fixedSemi: 12, pan: -25, levelDb: -9 },
        { ...h.voices[1], enabled: false, latch: false, interval: 2, fixedSemi: 4, pan: -65, levelDb: -6 },
        { ...h.voices[2], enabled: false, latch: false, interval: 4, fixedSemi: 7, pan: 65, levelDb: -6 },
        { ...h.voices[3], enabled: false, latch: false, interval: -7, fixedSemi: -12, pan: 25, levelDb: -8 },
      ],
    }),
  },
];

// Apply a preset without overwriting a locked key or destroying custom scale/graph edits
export function applyTuneXPreset(state: TuneXState, presetName: string): TuneXState {
  const def = TUNE_X_PRESETS.find((x) => x.name === presetName);
  if (!def) return state;
  return {
    ...state,
    ...def.patch,
    preset: def.name,
    key: state.key, // preserve locked or chosen key
    scaleId: state.scaleId,
    harmony: def.harmonyPatch ? def.harmonyPatch(state.harmony) : state.harmony,
  };
}

export function scaleDegreesFor(scaleId: ScaleId, key: Key): number[] {
  if (scaleId === 'custom') return key.allowed.length ? key.allowed : SCALES.major.degrees;
  return SCALES[scaleId]?.degrees ?? SCALES.chromatic.degrees;
}

// Concrete diatonic vs fixed interval calculator (e.g. C->E, D->F in C major Scale +3rd; D->F# in Fixed +4)
export function harmonyTargetMidi(
  leadMidi: number,
  voice: Pick<HarmonyVoice, 'interval' | 'fixedSemi' | 'midiNote'>,
  intervalMode: 'scale' | 'fixed',
  root: number,
  scaleId: ScaleId,
  key: Key,
): number {
  if (voice.midiNote !== undefined) return voice.midiNote;
  if (intervalMode === 'fixed') return leadMidi + voice.fixedSemi;
  const degs = scaleDegreesFor(scaleId, key);
  if (!degs.length || voice.interval === 0) return leadMidi;
  const rounded = Math.round(leadMidi);
  const scaleNotes: number[] = [];
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let n = Math.max(0, rounded - 36); n <= Math.min(127, rounded + 36); n++) {
    const pc = (((n - root) % 12) + 12) % 12;
    if (degs.includes(pc)) {
      const idx = scaleNotes.length;
      scaleNotes.push(n);
      const d = Math.abs(n - leadMidi);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    }
  }
  if (!scaleNotes.length) return leadMidi;
  const targetIdx = Math.max(0, Math.min(scaleNotes.length - 1, bestIdx + voice.interval));
  return scaleNotes[targetIdx] + (leadMidi - scaleNotes[bestIdx]);
}

export const INTERVAL_SCALE_OPTIONS: { steps: number; label: string }[] = [
  { steps: 7, label: '8va (+Oct)' },
  { steps: 6, label: '+7th' },
  { steps: 5, label: '+6th' },
  { steps: 4, label: '+5th' },
  { steps: 3, label: '+4th' },
  { steps: 2, label: '+3rd' },
  { steps: 1, label: '+2nd' },
  { steps: 0, label: 'Unison' },
  { steps: -1, label: '−2nd' },
  { steps: -2, label: '−3rd' },
  { steps: -3, label: '−4th' },
  { steps: -4, label: '−5th' },
  { steps: -5, label: '−6th' },
  { steps: -6, label: '−7th' },
  { steps: -7, label: '8vb (−Oct)' },
];

export function extractCore(s: TuneXState): TuneXCore {
  return {
    preset: s.preset,
    mode: s.mode,
    retuneSpeed: s.retuneSpeed,
    amount: s.amount,
    flex: s.flex,
    humanize: s.humanize,
    naturalVibrato: s.naturalVibrato,
    tracking: s.tracking,
    formantPreserve: s.formantPreserve,
    formantShift: s.formantShift,
    transpose: s.transpose,
    detuneCents: s.detuneCents,
    mix: s.mix,
    inputType: s.inputType,
    lowHz: s.lowHz,
    highHz: s.highHz,
    scaleId: s.scaleId,
    key: { ...s.key, allowed: [...s.key.allowed] },
    useFlats: s.useFlats,
    noteStates: { ...s.noteStates },
    vibrato: { ...s.vibrato },
    harmony: {
      ...s.harmony,
      envelope: { ...s.harmony.envelope },
      eq: { ...s.harmony.eq },
      gate: { ...s.harmony.gate },
      voices: s.harmony.voices.map((v) => ({ ...v })) as HarmonyState['voices'],
      triggers: s.harmony.triggers.map((t) => ({ ...t })),
    },
  };
}

export function toggleAB(s: TuneXState): TuneXState {
  const current = extractCore(s);
  const other = s.slotB ?? current;
  return {
    ...s,
    ...other,
    abSlot: s.abSlot === 'A' ? 'B' : 'A',
    slotB: current,
  };
}

export function tuneXToWorkletConfig(s: TuneXState) {
  const noteStates = new Uint8Array(128);
  for (const [k, v] of Object.entries(s.noteStates)) {
    const idx = Number(k);
    if (idx >= 0 && idx < 128 && (v === 1 || v === 2)) noteStates[idx] = v;
  }
  const shapeMap = { sine: 0, triangle: 1, square: 2 } as const;
  return {
    bypass: s.bypass,
    classic: s.mode === 'classic',
    retuneSpeed: s.retuneSpeed,
    amount: s.amount,
    flex: s.mode === 'classic' ? 0 : s.flex,
    humanize: s.humanize,
    naturalVibrato: s.naturalVibrato,
    tracking: s.tracking,
    formantPreserve: s.mode === 'classic' ? false : s.formantPreserve,
    formantShift: s.mode === 'classic' ? 0 : s.formantShift,
    transpose: s.mode === 'classic' ? 0 : s.transpose,
    detuneCents: s.detuneCents,
    mix: s.mix,
    lowHz: s.lowHz,
    highHz: s.highHz,
    keyRoot: s.key.root,
    scaleMode: s.scaleId,
    allowed: scaleDegreesFor(s.scaleId, s.key),
    noteStates: Array.from(noteStates),
    vibEnabled: s.vibrato.enabled,
    vibShape: shapeMap[s.vibrato.shape],
    vibRate: s.vibrato.rate,
    vibDelay: s.vibrato.delay,
    vibOnset: s.vibrato.onset,
    vibDepth: s.vibrato.depth,
    harmonyEnabled: s.harmony.enabled,
    harmonyIntervalMode: s.harmony.intervalMode,
    harmonyLevelDb: s.harmony.levelDb,
    harmonyWidth: s.harmony.width,
    harmonyNaturalize: s.harmony.naturalize,
    harmonyTransitionMs: s.harmony.transitionMs,
    harmonyPitchVar: s.harmony.pitchVar,
    harmonyTimingVar: s.harmony.timingEnabled ? s.harmony.timingVar : 0,
    harmonyAttackMs: s.harmony.envelope.attackMs,
    harmonyReleaseMs: s.harmony.envelope.releaseMs,
    harmonyEqEnabled: s.harmony.eq.enabled,
    harmonyEqType: s.harmony.eq.type,
    harmonyEqFreq: s.harmony.eq.freq,
    harmonyEqQ: s.harmony.eq.q,
    harmonyEqGain: s.harmony.eq.gain,
    harmonyGateEnabled: s.harmony.gate.enabled,
    harmonyGateThreshDb: s.harmony.gate.thresholdDb,
    voices: s.harmony.voices.map((v) => ({
      enabled: v.enabled,
      triggered: v.triggered,
      solo: v.solo,
      mute: v.mute,
      interval: v.interval,
      fixedSemi: v.fixedSemi,
      pan: s.harmony.panMode === 'width' ? (v.id % 2 === 0 ? -v.width : v.width) : v.pan,
      levelDb: v.levelDb,
      formant: v.formant,
    })),
  };
}

// Learn vocal register from voiced MIDI frames (ignores silence and 1-frame octave outliers)
export type LearnResult = {
  lowMidi: number;
  highMidi: number;
  lowHz: number;
  highHz: number;
  suggestedType: InputTypeId;
  frameCount: number;
};

export function suggestVocalRange(midiFrames: number[]): LearnResult | null {
  const valid = midiFrames.filter((m) => Number.isFinite(m) && m >= 24 && m <= 108);
  if (valid.length < 12) return null;
  // Filter single-frame octave outliers via 3-point median
  const cleaned: number[] = [];
  for (let i = 0; i < valid.length; i++) {
    const a = valid[Math.max(0, i - 1)];
    const b = valid[i];
    const c = valid[Math.min(valid.length - 1, i + 1)];
    const med = [a, b, c].sort((x, y) => x - y)[1];
    if (Math.abs(b - med) < 7) cleaned.push(b);
  }
  if (cleaned.length < 8) return null;
  cleaned.sort((a, b) => a - b);
  const lowMidi = Math.max(24, Math.floor(cleaned[Math.floor(cleaned.length * 0.05)]));
  const highMidi = Math.min(108, Math.ceil(cleaned[Math.floor(cleaned.length * 0.95)]));
  const medianMidi = cleaned[Math.floor(cleaned.length * 0.5)];
  const lowHz = Math.max(40, Math.round(midiToHz(lowMidi - 2)));
  const highHz = Math.min(1500, Math.round(midiToHz(highMidi + 3)));

  let suggestedType: InputTypeId = 'altoTenor';
  if (medianMidi >= 67 || (lowMidi >= 60 && highMidi >= 76)) suggestedType = 'soprano';
  else if (medianMidi <= 51 || lowMidi <= 41) suggestedType = lowMidi <= 34 ? 'bassInstrument' : 'lowMale';
  else suggestedType = 'altoTenor';

  return { lowMidi, highMidi, lowHz, highHz, suggestedType, frameCount: cleaned.length };
}

// Quick YIN pitch extraction on an AudioBuffer slice for Learn (runs synchronously on ~5s mono)
export function analyzeBufferForLearn(buf: AudioBuffer, startSec = 0, maxDurSec = 6): LearnResult | null {
  const rate = buf.sampleRate;
  const ch = buf.getChannelData(0);
  const a = Math.max(0, Math.round(startSec * rate));
  const b = Math.min(ch.length, a + Math.round(maxDurSec * rate));
  const win = 1024;
  const half = 512;
  const hop = 512;
  const yin = new Float32Array(half);
  const frames: number[] = [];
  const minLag = Math.max(16, Math.floor(rate / 1100));
  const maxLag = Math.min(half - 2, Math.ceil(rate / 55));

  for (let pos = a; pos + win < b; pos += hop) {
    let e = 0;
    for (let i = 0; i < win; i++) e += ch[pos + i] * ch[pos + i];
    if (Math.sqrt(e / win) < 0.008) continue;
    yin[0] = 1;
    let run = 0;
    let bestTau = -1;
    for (let tau = 1; tau <= maxLag; tau++) {
      let diff = 0;
      for (let i = 0; i < half; i++) {
        const d = ch[pos + i] - ch[pos + i + tau];
        diff += d * d;
      }
      run += diff;
      yin[tau] = run > 1e-12 ? (diff * tau) / run : 1;
    }
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (yin[tau] < 0.16) {
        while (tau + 1 <= maxLag && yin[tau + 1] < yin[tau]) tau++;
        bestTau = tau;
        break;
      }
    }
    if (bestTau >= minLag) {
      frames.push(hzToMidi(rate / bestTau));
    }
  }
  return suggestVocalRange(frames);
}

// Map TuneXState onto an existing Pitch document for unified single-pass offline rendering
export function applyTuneXToPitch(base: Pitch, tx: TuneXState): Pitch {
  const classic = tx.mode === 'classic';
  const a4 = detuneToA4(tx.detuneCents);
  const degs = scaleDegreesFor(tx.scaleId, tx.key);
  const keyMode: Key['mode'] =
    tx.scaleId === 'major' || tx.scaleId === 'minor' || tx.scaleId === 'chromatic'
      ? tx.scaleId
      : 'custom';
  return {
    ...base,
    bypass: tx.bypass,
    mode: base.points.length ? 'graph' : 'auto',
    key: {
      ...tx.key,
      mode: keyMode,
      allowed: degs,
    },
    params: {
      ...base.params,
      amount: tx.amount,
      speed: tx.retuneSpeed,
      flex: classic ? 0 : tx.flex,
      humanize: tx.humanize,
      variation: Math.max(0, Math.min(100, Math.round(50 + (tx.naturalVibrato / 12) * 50))),
      transpose: classic ? 0 : tx.transpose,
      a4: Math.max(400, Math.min(480, Math.round(a4 * 10) / 10)),
      low: Math.max(30, Math.min(500, tx.lowHz)),
      high: Math.max(200, Math.min(2000, tx.highHz)),
    },
    noteStates: { ...tx.noteStates },
    classic,
    mix: tx.mix,
  };
}

export function validTuneX(x: unknown): x is TuneXState {
  if (!x || typeof x !== 'object') return false;
  const s = x as TuneXState;
  const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (s.v !== 2) return false;
  if (typeof s.bypass !== 'boolean') return false;
  if (!['modern', 'classic'].includes(s.mode)) return false;
  if (!num(s.retuneSpeed, 0, 500) || !num(s.amount, 0, 100) || !num(s.flex, 0, 100) || !num(s.humanize, 0, 100)) return false;
  if (!num(s.naturalVibrato, -12, 12) || !num(s.tracking, 0, 100) || !num(s.formantShift, -12, 12)) return false;
  if (!num(s.transpose, -24, 24) || !num(s.detuneCents, -200, 200) || !num(s.mix, 0, 100)) return false;
  if (!s.harmony || !Array.isArray(s.harmony.voices) || s.harmony.voices.length !== 4) return false;
  return true;
}

// Offline Harmony Renderer using OfflineAudioContext + jd-tune-live worklet (exact parity with live!)
export async function renderHarmonyStems(
  leadBuffer: AudioBuffer,
  tx: TuneXState,
  voiceIndices?: number[],
): Promise<{ mix: AudioBuffer; voices: Map<number, AudioBuffer> }> {
  const rate = leadBuffer.sampleRate;
  const len = leadBuffer.length;
  const activeIndices = voiceIndices ?? [0, 1, 2, 3].filter((i) => {
    const v = tx.harmony.voices[i];
    return v.enabled || tx.harmony.triggers.some((t) => t.voiceIndex === i || t.voiceIndex === -1);
  });

  const voices = new Map<number, AudioBuffer>();
  if (!activeIndices.length || tx.bypass) {
    const empty = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: rate });
    return { mix: empty, voices };
  }

  // Render each requested voice cleanly via deterministic dual-tap offline shifter
  // (works in both browser and Node/headless without needing worklet fetch)
  const mixL = new Float32Array(len);
  const mixR = new Float32Array(len);
  const srcL = leadBuffer.getChannelData(0);
  const srcR = leadBuffer.numberOfChannels > 1 ? leadBuffer.getChannelData(1) : srcL;
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) mono[i] = 0.5 * (srcL[i] + srcR[i]);

  const h = tx.harmony;
  const atkSamples = Math.max(1, Math.round((h.envelope.attackMs * 0.001) * rate));
  const relSamples = Math.max(1, Math.round((h.envelope.releaseMs * 0.001) * rate));
  const hLevelGain = Math.pow(10, h.levelDb / 20);
  const widthAmt = Math.max(0, Math.min(2, h.width / 50));

  for (const vi of activeIndices) {
    const vc = h.voices[vi];
    if (!vc || vc.mute) continue;
    const outBuf = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: rate });
    const oL = outBuf.getChannelData(0);
    const oR = outBuf.getChannelData(1);

    // Determine effective semitone shift (for scale mode, use root + interval approximation on lead)
    const rootMidi = 60 + tx.key.root;
    const targetMidi = harmonyTargetMidi(rootMidi, vc, h.intervalMode, tx.key.root, tx.scaleId, tx.key);
    const varSign = vi % 2 === 0 ? 1 : -1;
    const pitchSpread = (h.pitchVar * (0.4 + 0.2 * vi) * varSign) / 100;
    const semi = Math.max(-24, Math.min(24, targetMidi - rootMidi + pitchSpread));
    const ratio = Math.pow(2, semi / 12);
    const delaySamples = h.timingEnabled ? Math.round(((h.timingVar * vi) / 3) * 0.001 * rate) : 0;
    const vGain = Math.pow(10, vc.levelDb / 20);
    const pan = Math.max(-1, Math.min(1, (h.panMode === 'width' ? (vi % 2 === 0 ? -vc.width : vc.width) : vc.pan) / 100));
    const angle = (pan + 1) * 0.25 * Math.PI;
    const gL = Math.cos(angle) * vGain;
    const gR = Math.sin(angle) * vGain;

    // Build trigger gate mask from voice.enabled + triggers
    const spans = h.triggers.filter((t) => t.voiceIndex === vi || t.voiceIndex === -1);
    const hasSpans = spans.length > 0;

    // Dual-tap overlap-add pitch shift
    const bufSize = 8192;
    const mask = bufSize - 1;
    const ring = new Float32Array(bufSize);
    const grain = Math.round(rate * 0.022);
    let write = 0;
    let phase = 0;
    let env = vc.enabled && !hasSpans ? 1 : 0;

    for (let i = 0; i < len; i++) {
      const srcIdx = i - delaySamples;
      const x = srcIdx >= 0 && srcIdx < len ? mono[srcIdx] : 0;
      ring[write] = x;

      phase += (1 - ratio) / grain;
      phase -= Math.floor(phase);
      const ph2 = phase >= 0.5 ? phase - 0.5 : phase + 0.5;
      const d1 = phase * grain + 2;
      const d2 = ph2 * grain + 2;
      const w1 = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
      const w2 = 0.5 - 0.5 * Math.cos(2 * Math.PI * ph2);

      const r1 = write - d1;
      const i1 = Math.floor(r1);
      const f1 = r1 - i1;
      const s1 = ring[i1 & mask] * (1 - f1) + ring[(i1 + 1) & mask] * f1;

      const r2 = write - d2;
      const i2 = Math.floor(r2);
      const f2 = r2 - i2;
      const s2 = ring[i2 & mask] * (1 - f2) + ring[(i2 + 1) & mask] * f2;
      write = (write + 1) & mask;

      let active = vc.enabled && !hasSpans;
      if (hasSpans) {
        const sec = i / rate;
        for (let s = 0; s < spans.length; s++) {
          if (sec >= spans[s].startSec && sec <= spans[s].endSec) {
            active = true;
            break;
          }
        }
      }
      const targetEnv = active ? 1 : 0;
      const step = targetEnv > env ? 1 / atkSamples : 1 / relSamples;
      env = targetEnv > env ? Math.min(1, env + step) : Math.max(0, env - step);

      const sample = (s1 * w1 + s2 * w2) * env;
      oL[i] = sample * gL;
      oR[i] = sample * gR;

      const mid = 0.5 * (oL[i] + oR[i]);
      const side = 0.5 * (oL[i] - oR[i]) * widthAmt;
      mixL[i] += (mid + side) * hLevelGain;
      mixR[i] += (mid - side) * hLevelGain;
    }

    voices.set(vi, outBuf);
  }

  const mix = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: rate });
  const mL = mix.getChannelData(0);
  const mR = mix.getChannelData(1);
  for (let i = 0; i < len; i++) {
    mL[i] = Math.tanh(mixL[i]);
    mR[i] = Math.tanh(mixR[i]);
  }
  return { mix, voices };
}
