import type {
  GroovePatternSlot,
  InstrumentSpec,
  JDInstrumentId,
  JDInstrumentInstance,
  PadSlotConfig,
} from './types';

export function defaultPadSlots(): PadSlotConfig[] {
  return [
    { index: 0, label: 'Kick 285', midiNote: 48, pitch: 0, gain: 1.0, pan: 0, trimStart: 0, trimEnd: 1, synthPreset: 'kick' },
    { index: 1, label: 'Snare Snap', midiNote: 49, pitch: 0, gain: 0.95, pan: -0.05, trimStart: 0, trimEnd: 1, synthPreset: 'snare' },
    { index: 2, label: 'Crisp Hat', midiNote: 50, pitch: 0, gain: 0.8, pan: 0.15, trimStart: 0, trimEnd: 1, synthPreset: 'hat' },
    { index: 3, label: 'Wood Rim', midiNote: 51, pitch: 0, gain: 0.85, pan: -0.18, trimStart: 0, trimEnd: 1, synthPreset: 'rim' },
    { index: 4, label: 'Chord Stab', midiNote: 52, pitch: 0, gain: 0.85, pan: 0, trimStart: 0, trimEnd: 1, synthPreset: 'chord' },
    { index: 5, label: 'Sub Drop', midiNote: 53, pitch: 0, gain: 0.95, pan: 0, trimStart: 0, trimEnd: 1, synthPreset: 'sub' },
    { index: 6, label: 'Glass Bell', midiNote: 54, pitch: 0, gain: 0.85, pan: 0.2, trimStart: 0, trimEnd: 1, synthPreset: 'bell' },
    { index: 7, label: 'Air Sweep', midiNote: 55, pitch: 0, gain: 0.8, pan: -0.12, trimStart: 0, trimEnd: 1, synthPreset: 'sweep' },
  ];
}

export function defaultGroovePatterns(): GroovePatternSlot[] {
  return [
    {
      name: 'Pattern A · Neon Pulse',
      steps: {
        lead: [72, 0, 75, 0, 79, 0, 75, 74, 72, 0, 75, 0, 82, 0, 79, 0],
        chord: [60, 0, 0, 0, 63, 0, 0, 0, 65, 0, 0, 0, 67, 0, 0, 0],
        bass: [36, 0, 36, 0, 39, 0, 36, 0, 41, 0, 41, 0, 43, 0, 39, 0],
        perc: [1, 0, 2, 0, 3, 0, 2, 0, 1, 0, 2, 1, 3, 0, 2, 2],
      },
    },
    {
      name: 'Pattern B · Arcade Bounce',
      steps: {
        lead: [76, 79, 0, 83, 0, 79, 76, 0, 74, 76, 0, 79, 0, 74, 71, 0],
        chord: [64, 0, 0, 0, 60, 0, 0, 0, 62, 0, 0, 0, 59, 0, 0, 0],
        bass: [40, 0, 0, 40, 36, 0, 0, 36, 38, 0, 0, 38, 35, 0, 38, 0],
        perc: [1, 2, 0, 2, 3, 2, 1, 0, 1, 2, 0, 2, 3, 2, 2, 2],
      },
    },
    {
      name: 'Pattern C · Midnight Arp',
      steps: {
        lead: [69, 72, 76, 81, 76, 72, 69, 72, 67, 71, 74, 79, 74, 71, 67, 71],
        chord: [57, 0, 0, 0, 0, 0, 0, 0, 55, 0, 0, 0, 0, 0, 0, 0],
        bass: [33, 0, 0, 0, 33, 0, 36, 0, 31, 0, 0, 0, 31, 0, 35, 0],
        perc: [1, 0, 0, 2, 3, 0, 0, 2, 1, 0, 1, 2, 3, 0, 2, 0],
      },
    },
    {
      name: 'Pattern D · Blank',
      steps: {
        lead: Array(16).fill(0),
        chord: Array(16).fill(0),
        bass: Array(16).fill(0),
        perc: Array(16).fill(0),
      },
    },
  ];
}

export const INSTRUMENT_CATALOG: Record<JDInstrumentId, InstrumentSpec> = {
  'jd-electrik-piano': {
    id: 'jd-electrik-piano',
    name: 'JD Electrik Keys',
    shortName: 'Electrik',
    category: 'Keys',
    color: '#38bdf8',
    description: 'Zachte tot heldere elektrische piano met aanslaggevoelige tines, uitklank en optische tremolo.',
    params: [
      { key: 'tine', label: 'Tine Bell', min: 0, max: 100, step: 1, defaultValue: 48, unit: '%' },
      { key: 'warmth', label: 'Warmth', min: 0, max: 100, step: 1, defaultValue: 64, unit: '%' },
      { key: 'release', label: 'Release', min: 0.08, max: 2.5, step: 0.02, defaultValue: 0.55, unit: 's' },
      { key: 'tremoloRate', label: 'Tremolo Hz', min: 0.5, max: 10, step: 0.1, defaultValue: 4.2, unit: 'Hz' },
      { key: 'tremoloDepth', label: 'Tremolo', min: 0, max: 100, step: 1, defaultValue: 26, unit: '%' },
      { key: 'drive', label: 'Bark', min: 0, max: 100, step: 1, defaultValue: 18, unit: '%' },
      { key: 'gain', label: 'Output', min: 0, max: 100, step: 1, defaultValue: 82, unit: '%' },
    ],
    presets: {
      'Velvet Suitcase': { params: { tine: 48, warmth: 64, release: 0.55, tremoloRate: 4.2, tremoloDepth: 26, drive: 18, gain: 82 } },
      'Crystal Tines': { params: { tine: 82, warmth: 42, release: 0.85, tremoloRate: 5.5, tremoloDepth: 18, drive: 10, gain: 80 } },
      'Neo-Soul Bark': { params: { tine: 58, warmth: 78, release: 0.42, tremoloRate: 3.4, tremoloDepth: 42, drive: 54, gain: 84 } },
      'Midnight Felt': { params: { tine: 18, warmth: 88, release: 1.15, tremoloRate: 2.2, tremoloDepth: 12, drive: 6, gain: 86 } },
    },
  },
  'jd-chiptune': {
    id: 'jd-chiptune',
    name: 'JD ChiptuneSynth',
    shortName: 'Chiptune',
    category: 'Chiptune',
    color: '#5eead4',
    description: '8-bit polyfone synthfamilie met Arpeggiator (BPM-sync), JD ChipGroove-sequencer, Waveform Art & Retro Display.',
    params: [
      { key: 'attack', label: 'Attack', min: 0.002, max: 0.3, step: 0.002, defaultValue: 0.006, unit: 's' },
      { key: 'decay', label: 'Decay', min: 0.04, max: 1.5, step: 0.01, defaultValue: 0.28, unit: 's' },
      { key: 'sustain', label: 'Sustain', min: 0, max: 100, step: 1, defaultValue: 55, unit: '%' },
      { key: 'release', label: 'Release', min: 0.02, max: 1.2, step: 0.01, defaultValue: 0.14, unit: 's' },
      { key: 'duty', label: 'Pulse Duty', min: 12, max: 50, step: 1, defaultValue: 25, unit: '%' },
      { key: 'vibrato', label: 'Vibrato', min: 0, max: 100, step: 1, defaultValue: 14, unit: '%' },
      { key: 'arpGate', label: 'Arp Gate', min: 20, max: 95, step: 1, defaultValue: 68, unit: '%' },
      { key: 'gain', label: 'Output', min: 0, max: 100, step: 1, defaultValue: 78, unit: '%' },
    ],
    presets: {
      '8-Bit Lead Keys': {
        chipWave: 'pulse25',
        arpMode: 'off',
        arpDivision: '1/16',
        arpHold: false,
        arpOctaves: 1,
        chipVisual: 'waveform-art',
        grooveEnabled: false,
        params: { attack: 0.006, decay: 0.28, sustain: 55, release: 0.14, duty: 25, vibrato: 14, arpGate: 68, gain: 78 },
      },
      'Sync Arp Up 1/16': {
        chipWave: 'square',
        arpMode: 'up',
        arpDivision: '1/16',
        arpHold: true,
        arpOctaves: 2,
        chipVisual: 'retro-display',
        grooveEnabled: false,
        params: { attack: 0.004, decay: 0.18, sustain: 40, release: 0.09, duty: 25, vibrato: 8, arpGate: 62, gain: 76 },
      },
      'ChipGroove Box': {
        chipWave: 'triangle',
        arpMode: 'off',
        arpDivision: '1/8',
        arpHold: false,
        arpOctaves: 1,
        chipVisual: 'retro-display',
        grooveEnabled: true,
        params: { attack: 0.005, decay: 0.24, sustain: 48, release: 0.12, duty: 50, vibrato: 6, arpGate: 70, gain: 80 },
      },
    },
  },
  'jd-echo-aria': {
    id: 'jd-echo-aria',
    name: 'JD Aria Pluck',
    shortName: 'Aria',
    category: 'Keys',
    color: '#a78bfa',
    description: 'Atmosferisch polyfoon toetseninstrument met zachte pluck, akkoord/arpeggio-laag en ruimtelijke staart.',
    params: [
      { key: 'pluck', label: 'Pluck Soft', min: 0, max: 100, step: 1, defaultValue: 62, unit: '%' },
      { key: 'brightness', label: 'Air', min: 0, max: 100, step: 1, defaultValue: 58, unit: '%' },
      { key: 'spaceTail', label: 'Space Tail', min: 0, max: 100, step: 1, defaultValue: 65, unit: '%' },
      { key: 'shimmer', label: 'Shimmer', min: 0, max: 100, step: 1, defaultValue: 35, unit: '%' },
      { key: 'chordSpread', label: 'Chord Mode', min: 0, max: 2, step: 1, defaultValue: 0 }, // 0=Poly, 1=Triad, 2=Lush Arp
      { key: 'release', label: 'Release', min: 0.15, max: 3.5, step: 0.05, defaultValue: 1.35, unit: 's' },
      { key: 'gain', label: 'Output', min: 0, max: 100, step: 1, defaultValue: 80, unit: '%' },
    ],
    presets: {
      'Celestial Pluck': { params: { pluck: 62, brightness: 58, spaceTail: 65, shimmer: 35, chordSpread: 0, release: 1.35, gain: 80 } },
      'Glass Harp Triad': { params: { pluck: 76, brightness: 70, spaceTail: 78, shimmer: 48, chordSpread: 1, release: 1.75, gain: 76 } },
      'Dream Echo Arp': { params: { pluck: 54, brightness: 66, spaceTail: 84, shimmer: 55, chordSpread: 2, release: 2.1, gain: 76 } },
    },
  },
  'jd-opposing-forces': {
    id: 'jd-opposing-forces',
    name: 'JD Dual Morph',
    shortName: 'DualMorph',
    category: 'Synth',
    color: '#fb923c',
    description: 'Twee contrasterende synthlagen (warm laag vs. helder hoog) met vloeiende XY morph, touch & toetsenbord.',
    params: [
      { key: 'morphX', label: 'Morph X', min: 0, max: 100, step: 1, defaultValue: 45, unit: '%' },
      { key: 'morphY', label: 'Morph Y', min: 0, max: 100, step: 1, defaultValue: 38, unit: '%' },
      { key: 'subLevel', label: 'Warm Low', min: 0, max: 100, step: 1, defaultValue: 74, unit: '%' },
      { key: 'highLevel', label: 'Bright High', min: 0, max: 100, step: 1, defaultValue: 68, unit: '%' },
      { key: 'detune', label: 'Spread', min: 0, max: 50, step: 1, defaultValue: 14, unit: 'ct' },
      { key: 'attack', label: 'Attack', min: 0.005, max: 1.2, step: 0.005, defaultValue: 0.03, unit: 's' },
      { key: 'release', label: 'Release', min: 0.08, max: 2.4, step: 0.02, defaultValue: 0.65, unit: 's' },
      { key: 'gain', label: 'Output', min: 0, max: 100, step: 1, defaultValue: 80, unit: '%' },
    ],
    presets: {
      'Warm vs Glass': { params: { morphX: 45, morphY: 38, subLevel: 74, highLevel: 68, detune: 14, attack: 0.03, release: 0.65, gain: 80 } },
      'Deep Analog Low': { params: { morphX: 12, morphY: 22, subLevel: 92, highLevel: 34, detune: 10, attack: 0.02, release: 0.48, gain: 84 } },
      'Prism High Tension': { params: { morphX: 88, morphY: 74, subLevel: 32, highLevel: 94, detune: 26, attack: 0.06, release: 1.15, gain: 76 } },
    },
  },
  'jd-pad-sampler': {
    id: 'jd-pad-sampler',
    name: 'JD Pad Sampler',
    shortName: 'Sampler',
    category: 'Sampler',
    color: '#f472b6',
    description: '8-pad JD sampler met velocity, pitch, trim, sample-mapping uit Studio-samples of eigen audio-uploads.',
    params: [
      { key: 'masterPitch', label: 'Master Pitch', min: -12, max: 12, step: 1, defaultValue: 0, unit: 'st' },
      { key: 'filterHz', label: 'Tone LP', min: 600, max: 18000, step: 100, defaultValue: 14000, unit: 'Hz' },
      { key: 'release', label: 'Release', min: 0.02, max: 1.5, step: 0.02, defaultValue: 0.22, unit: 's' },
      { key: 'gain', label: 'Output', min: 0, max: 100, step: 1, defaultValue: 85, unit: '%' },
    ],
    presets: {
      'Studio 285 Kit': { params: { masterPitch: 0, filterHz: 14000, release: 0.22, gain: 85 } },
      'Lo-Fi Dust Pads': { params: { masterPitch: -2, filterHz: 4200, release: 0.35, gain: 86 } },
    },
  },
  'jd-shepard-piano': {
    id: 'jd-shepard-piano',
    name: 'JD Shepard Keys',
    shortName: 'Shepard',
    category: 'Keys',
    color: '#fbbf24',
    description: 'Speelbaar Shepard-toetseninstrument met gecontroleerde octaaflagen en Gaussische spectrale envelop (zonder autoplay).',
    params: [
      { key: 'layers', label: 'Octave Layers', min: 3, max: 6, step: 1, defaultValue: 5 },
      { key: 'centerMidi', label: 'Bell Center', min: 48, max: 84, step: 1, defaultValue: 64 },
      { key: 'spread', label: 'Bell Width', min: 8, max: 24, step: 1, defaultValue: 14, unit: 'st' },
      { key: 'attack', label: 'Attack', min: 0.005, max: 0.6, step: 0.005, defaultValue: 0.025, unit: 's' },
      { key: 'release', label: 'Release', min: 0.1, max: 3.0, step: 0.05, defaultValue: 0.9, unit: 's' },
      { key: 'shimmer', label: 'Overtone', min: 0, max: 100, step: 1, defaultValue: 24, unit: '%' },
      { key: 'gain', label: 'Output', min: 0, max: 100, step: 1, defaultValue: 78, unit: '%' },
    ],
    presets: {
      'Endless Staircase': { params: { layers: 5, centerMidi: 64, spread: 14, attack: 0.025, release: 0.9, shimmer: 24, gain: 78 } },
      'Cathedral Illusion': { params: { layers: 6, centerMidi: 60, spread: 18, attack: 0.12, release: 1.85, shimmer: 42, gain: 74 } },
    },
  },
};

export function createInstrumentInstance(id: JDInstrumentId, presetName?: string): JDInstrumentInstance {
  const spec = INSTRUMENT_CATALOG[id];
  const chosenPreset = presetName && spec.presets[presetName] ? presetName : Object.keys(spec.presets)[0];
  const presetObj = spec.presets[chosenPreset];
  const defaultParams = Object.fromEntries(spec.params.map((p) => [p.key, p.defaultValue]));
  const base: JDInstrumentInstance = {
    id,
    uid: crypto.randomUUID(),
    name: spec.name,
    preset: chosenPreset,
    params: { ...defaultParams, ...(presetObj?.params ?? {}) },
  };
  if (id === 'jd-chiptune') {
    base.arpMode = presetObj?.arpMode ?? 'off';
    base.arpDivision = presetObj?.arpDivision ?? '1/16';
    base.arpHold = presetObj?.arpHold ?? false;
    base.arpOctaves = presetObj?.arpOctaves ?? 1;
    base.chipWave = presetObj?.chipWave ?? 'pulse25';
    base.chipVisual = presetObj?.chipVisual ?? 'waveform-art';
    base.grooveEnabled = presetObj?.grooveEnabled ?? false;
    base.grooveSlot = 0;
    base.groovePatterns = defaultGroovePatterns();
  }
  if (id === 'jd-pad-sampler') {
    base.pads = defaultPadSlots();
  }
  return base;
}

export function applyInstrumentPreset(inst: JDInstrumentInstance, presetName: string): JDInstrumentInstance {
  const spec = INSTRUMENT_CATALOG[inst.id];
  const presetObj = spec.presets[presetName];
  if (!presetObj) return inst;
  return {
    ...inst,
    preset: presetName,
    params: { ...inst.params, ...presetObj.params },
    ...(presetObj.arpMode !== undefined ? { arpMode: presetObj.arpMode } : {}),
    ...(presetObj.arpDivision !== undefined ? { arpDivision: presetObj.arpDivision } : {}),
    ...(presetObj.arpHold !== undefined ? { arpHold: presetObj.arpHold } : {}),
    ...(presetObj.arpOctaves !== undefined ? { arpOctaves: presetObj.arpOctaves } : {}),
    ...(presetObj.chipWave !== undefined ? { chipWave: presetObj.chipWave } : {}),
    ...(presetObj.chipVisual !== undefined ? { chipVisual: presetObj.chipVisual } : {}),
    ...(presetObj.grooveEnabled !== undefined ? { grooveEnabled: presetObj.grooveEnabled } : {}),
  };
}
