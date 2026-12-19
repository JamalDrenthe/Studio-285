export type JDInstrumentId =
  | 'jd-electrik-piano'
  | 'jd-chiptune'
  | 'jd-echo-aria'
  | 'jd-opposing-forces'
  | 'jd-pad-sampler'
  | 'jd-shepard-piano';

export type ArpMode = 'off' | 'up' | 'down' | 'updown' | 'random';
export type ArpDivision = '1/4' | '1/8' | '1/16' | '1/8T';
export type ChipWave = 'square' | 'pulse25' | 'triangle' | 'sawtooth' | 'noise';
export type ChipVisualMode = 'waveform-art' | 'retro-display';

export type PadSlotConfig = {
  index: number;
  label: string;
  midiNote: number; // default 48..55 (C3..G3)
  pitch: number; // semitones -12..12
  gain: number; // 0..1.5
  pan: number; // -1..1
  trimStart: number; // 0..0.95
  trimEnd: number; // 0.05..1
  synthPreset: 'kick' | 'snare' | 'hat' | 'rim' | 'chord' | 'sub' | 'bell' | 'sweep';
  sampleAssetId?: string;
  sampleName?: string;
};

export type GroovePartId = 'lead' | 'chord' | 'bass' | 'perc';

export type GroovePatternSlot = {
  name: string;
  steps: Record<GroovePartId, number[]>; // 16 steps: 0 = off, >0 = MIDI pitch or velocity gate
};

export type JDInstrumentInstance = {
  id: JDInstrumentId;
  uid: string;
  name: string;
  preset: string;
  params: Record<string, number>;
  // ChiptuneSynth extras
  arpMode?: ArpMode;
  arpDivision?: ArpDivision;
  arpHold?: boolean;
  arpOctaves?: number; // 1..3
  chipWave?: ChipWave;
  chipVisual?: ChipVisualMode;
  grooveEnabled?: boolean;
  grooveSlot?: number; // 0..3
  groovePatterns?: GroovePatternSlot[];
  // Pad Sampler extras
  pads?: PadSlotConfig[];
};

export type ParamSpec = {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
};

export type InstrumentSpec = {
  id: JDInstrumentId;
  name: string;
  shortName: string;
  category: 'Keys' | 'Synth' | 'Sampler' | 'Chiptune';
  color: string;
  description: string;
  params: ParamSpec[];
  presets: Record<string, Partial<JDInstrumentInstance> & { params: Record<string, number> }>;
};

export const JD_INSTRUMENT_IDS: readonly JDInstrumentId[] = [
  'jd-electrik-piano',
  'jd-chiptune',
  'jd-echo-aria',
  'jd-opposing-forces',
  'jd-pad-sampler',
  'jd-shepard-piano',
];

export function isJDInstrumentId(value: unknown): value is JDInstrumentId {
  return typeof value === 'string' && (JD_INSTRUMENT_IDS as readonly string[]).includes(value);
}

export function validJDInstrument(input: unknown): input is JDInstrumentInstance {
  if (!input || typeof input !== 'object') return false;
  const x = input as JDInstrumentInstance;
  if (!isJDInstrumentId(x.id)) return false;
  if (typeof x.uid !== 'string' || !x.uid.length || x.uid.length > 96) return false;
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.length > 100) return false;
  if (typeof x.preset !== 'string' || x.preset.length > 100) return false;
  if (!x.params || typeof x.params !== 'object' || Array.isArray(x.params)) return false;
  for (const v of Object.values(x.params)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  }
  if (x.pads !== undefined) {
    if (!Array.isArray(x.pads) || x.pads.length > 16) return false;
    for (const p of x.pads) {
      if (
        !p ||
        typeof p !== 'object' ||
        !Number.isFinite(p.midiNote) ||
        !Number.isFinite(p.pitch) ||
        !Number.isFinite(p.gain) ||
        !Number.isFinite(p.trimStart) ||
        !Number.isFinite(p.trimEnd)
      ) {
        return false;
      }
    }
  }
  if (x.groovePatterns !== undefined) {
    if (!Array.isArray(x.groovePatterns) || x.groovePatterns.length > 8) return false;
  }
  return true;
}
