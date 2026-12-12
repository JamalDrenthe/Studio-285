import type {
  MixerChannel,
  PianoRollNote,
  PlaylistClip,
  PlaylistTrack,
  SectionMarker,
  StepSequencerRow,
} from '../types/daw';
import { generateDeterministicPeaks } from '../utils/musicTheory';

export const SECTION_MARKERS: SectionMarker[] = [
  { bar: 1, label: 'INTRO' },
  { bar: 9, label: 'NEURAL VERSE 1' },
  { bar: 25, label: 'PRE CHORUS' },
  { bar: 33, label: 'HYPER BUILD' },
  { bar: 41, label: 'QUANTUM DROP (BAR 41)', highlight: true },
  { bar: 61, label: 'CHORUS MATRIX' },
  { bar: 73, label: 'VERSE 2' },
  { bar: 81, label: 'OUTRO' },
];

export const PICKER_ITEMS = [
  { id: 'pat1', category: 'Patterns', name: 'Pattern 1 • Quantum Beat', color: '#ff6b2b', lengthBars: 8, type: 'pattern' as const },
  { id: 'pat2', category: 'Patterns', name: 'Pattern 2 • Photonic Bass', color: '#18d8f0', lengthBars: 8, type: 'pattern' as const },
  { id: 'pat3', category: 'Patterns', name: 'Pattern 3 • Hyper Lead', color: '#f038a8', lengthBars: 8, type: 'pattern' as const },
  { id: 'pat4', category: 'Patterns', name: 'Pattern 4 • Chord Prism', color: '#2b7cff', lengthBars: 8, type: 'pattern' as const },
  { id: 'aud1', category: 'Audio', name: 'Neural_Vocal_Stem_v50', color: '#9b51ff', lengthBars: 16, type: 'audio' as const },
  { id: 'sp1', category: 'Spatial 3D', name: 'Spatial_FX_Sweep_3D', color: '#52ff5a', lengthBars: 8, type: 'audio' as const },
  { id: 'aut1', category: 'Automation', name: 'Filter Cutoff Auto (Neural)', color: '#52ff5a', lengthBars: 16, type: 'automation' as const },
  { id: 'aut2', category: 'Automation', name: 'Dimensional Reverb Curve', color: '#18d8f0', lengthBars: 16, type: 'automation' as const },
  { id: 'ai1', category: 'AI Generative Stems', name: 'Lyria_Quantum_Arp_138', color: '#18d8f0', lengthBars: 8, type: 'audio' as const },
  { id: 'ai2', category: 'AI Generative Stems', name: 'Suno_Cyber_Vocal_Hook', color: '#9b51ff', lengthBars: 8, type: 'audio' as const },
];

export const INITIAL_PLAYLIST_TRACKS: PlaylistTrack[] = [
  { id: 1, numberLabel: 1, name: 'QUANTUM KICK & SUB', color: '#ff6b2b', category: 'drums', mixerInsert: 2, muted: false, solo: false, icon: 'drum' },
  { id: 2, numberLabel: 2, name: 'PHOTONIC PERCUSSION', color: '#f5b027', category: 'perc', mixerInsert: 3, muted: false, solo: false, icon: 'perc' },
  { id: 3, numberLabel: 3, name: 'QUANTUM SUB BASS', color: '#2b7cff', category: 'bass', mixerInsert: 5, muted: false, solo: false, icon: 'wave' },
  { id: 4, numberLabel: 4, name: 'NEURAL REESE BASS', color: '#18d8f0', category: 'bass', mixerInsert: 6, muted: false, solo: false, icon: 'music' },
  { id: 5, numberLabel: 5, name: 'CHORD MATRIX SYNTH', color: '#18d8f0', category: 'synth', mixerInsert: 7, muted: false, solo: false, icon: 'keys' },
  { id: 6, numberLabel: 6, name: 'HOLO ARP MELODY', color: '#38bdf8', category: 'synth', mixerInsert: 8, muted: false, solo: false, icon: 'arp' },
  { id: 7, numberLabel: 7, name: 'PHOTONIC LEAD SYNTH', color: '#f038a8', category: 'lead', mixerInsert: 9, muted: false, solo: false, icon: 'lead' },
  { id: 8, numberLabel: 8, name: 'NEURAL VOCAL MAIN', color: '#9b51ff', category: 'vocal', mixerInsert: 10, muted: false, solo: false, icon: 'mic' },
  { id: 9, numberLabel: 9, name: 'VOCAL CHOPS [AI GEN]', color: '#a855f7', category: 'vocal', mixerInsert: 11, muted: false, solo: false, icon: 'chops' },
  { id: 10, numberLabel: 10, name: 'CYBER GUITAR LEAD', color: '#ff4f5e', category: 'guitar', mixerInsert: 12, muted: false, solo: false, icon: 'guitar' },
  { id: 11, numberLabel: 11, name: 'SPATIAL RISERS / FX', color: '#52ff5a', category: 'fx', mixerInsert: 13, muted: false, solo: false, icon: 'riser' },
  { id: 12, numberLabel: 12, name: 'QUANTUM DROP IMPACTS', color: '#84cc16', category: 'fx', mixerInsert: 14, muted: false, solo: false, icon: 'impact' },
  {
    id: 13,
    numberLabel: 13,
    name: 'NEURAL CUTOFF AUTO',
    color: '#52ff5a',
    category: 'auto',
    mixerInsert: 15,
    muted: false,
    solo: false,
    icon: 'auto',
    isAutomation: true,
    automationTarget: 'cutoff',
    automationPoints: [
      { bar: 1, value: 0.25 },
      { bar: 17, value: 0.85 },
      { bar: 25, value: 0.82 },
      { bar: 33, value: 0.42 },
      { bar: 40, value: 0.96 },
      { bar: 41, value: 0.28 },
      { bar: 61, value: 0.3 },
      { bar: 69, value: 0.86 },
      { bar: 81, value: 0.28 },
      { bar: 89, value: 0.22 },
    ],
  },
  {
    id: 14,
    numberLabel: 14,
    name: 'MULTI DIM REVERB AUTO',
    color: '#18d8f0',
    category: 'auto',
    mixerInsert: 16,
    muted: false,
    solo: false,
    icon: 'auto',
    isAutomation: true,
    automationTarget: 'reverb',
    automationPoints: [
      { bar: 1, value: 0.2 },
      { bar: 17, value: 0.52 },
      { bar: 33, value: 0.45 },
      { bar: 40, value: 0.88 },
      { bar: 42, value: 0.78 },
      { bar: 60, value: 0.78 },
      { bar: 61, value: 0.25 },
      { bar: 71, value: 0.72 },
      { bar: 81, value: 0.35 },
      { bar: 89, value: 0.4 },
    ],
  },
  {
    id: 15,
    numberLabel: 15,
    name: 'SPATIAL 3D PAN AUTO',
    color: '#9b51ff',
    category: 'auto',
    mixerInsert: 19,
    muted: false,
    solo: false,
    icon: 'auto',
    isAutomation: true,
    automationTarget: 'pan3d',
    automationPoints: [
      { bar: 1, value: 0.5 },
      { bar: 25, value: 0.5 },
      { bar: 27, value: 0.88 },
      { bar: 33, value: 0.85 },
      { bar: 38, value: 0.48 },
      { bar: 61, value: 0.5 },
      { bar: 69, value: 0.5 },
      { bar: 71, value: 0.86 },
      { bar: 79, value: 0.86 },
      { bar: 83, value: 0.45 },
    ],
  },
  { id: 16, numberLabel: 16, name: 'SUB DROP & SUB BASS', color: '#6366f1', category: 'bass', mixerInsert: 5, muted: false, solo: false, icon: 'sub' },
  { id: 17, numberLabel: 17, name: 'AI GENERATIVE OUTRO', color: '#f97316', category: 'ai', mixerInsert: 20, muted: false, solo: false, icon: 'ai' },
  { id: 18, numberLabel: 18, name: 'AI BUSS • USER STEMS', color: '#18d8f0', category: 'ai', mixerInsert: 18, muted: false, solo: false, icon: 'ai' },
];

export const INITIAL_PLAYLIST_CLIPS: PlaylistClip[] = [
  // Track 1: Quantum Kick & Sub
  { id: 'c1_1', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 1, lengthBars: 8, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick1', 48) },
  { id: 'c1_2', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 9, lengthBars: 8, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick2', 48) },
  { id: 'c1_3', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 17, lengthBars: 8, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick3', 48) },
  { id: 'c1_4', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 25, lengthBars: 8, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick4', 48) },
  { id: 'c1_5', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 33, lengthBars: 8, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick5', 48) },
  { id: 'c1_6', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 61, lengthBars: 8, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick6', 48) },
  { id: 'c1_7', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 69, lengthBars: 8, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick7', 48) },
  { id: 'c1_8', trackId: 1, name: 'QUANTUM KICK & SUB', startBar: 77, lengthBars: 12, color: '#ff6b2b', type: 'audio', waveformPeaks: generateDeterministicPeaks('kick8', 48) },

  // Track 2: Photonic Percussion & Cyber Hi Hats
  { id: 'c2_1', trackId: 2, name: 'PHOTONIC PERCUSSION', startBar: 1, lengthBars: 8, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('perc1', 48) },
  { id: 'c2_2', trackId: 2, name: 'PHOTONIC PERCUSSION', startBar: 9, lengthBars: 8, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('perc2', 48) },
  { id: 'c2_3', trackId: 2, name: 'PHOTONIC PERCUSSION', startBar: 17, lengthBars: 8, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('perc3', 48) },
  { id: 'c2_4', trackId: 2, name: 'CYBER HI HATS & SHAKERS', startBar: 25, lengthBars: 8, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('hats1', 48) },
  { id: 'c2_5', trackId: 2, name: 'CYBER HI HATS & SHAKERS', startBar: 33, lengthBars: 8, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('hats2', 48) },
  { id: 'c2_6', trackId: 2, name: 'PHOTONIC PERCUSSION', startBar: 61, lengthBars: 8, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('perc6', 48) },
  { id: 'c2_7', trackId: 2, name: 'CYBER HI HATS & SHAKERS', startBar: 69, lengthBars: 8, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('hats3', 48) },
  { id: 'c2_8', trackId: 2, name: 'CYBER HI HATS & SHAKERS', startBar: 77, lengthBars: 12, color: '#f5b027', type: 'audio', waveformPeaks: generateDeterministicPeaks('hats4', 48) },

  // Track 3: Quantum Sub Bass
  { id: 'c3_1', trackId: 3, name: 'QUANTUM SUB BASS', startBar: 9, lengthBars: 16, color: '#2b7cff', type: 'pattern' },
  { id: 'c3_2', trackId: 3, name: 'QUANTUM SUB BASS', startBar: 25, lengthBars: 8, color: '#2b7cff', type: 'pattern' },
  { id: 'c3_3', trackId: 3, name: 'QUANTUM SUB BASS', startBar: 33, lengthBars: 8, color: '#2b7cff', type: 'pattern' },
  { id: 'c3_4', trackId: 3, name: 'QUANTUM SUB BASS', startBar: 61, lengthBars: 16, color: '#2b7cff', type: 'pattern' },

  // Track 4: Neural Reese Bass
  { id: 'c4_1', trackId: 4, name: 'NEURAL REESE BASS', startBar: 25, lengthBars: 16, color: '#18d8f0', type: 'pattern' },
  { id: 'c4_2', trackId: 4, name: 'NEURAL REESE BASS', startBar: 61, lengthBars: 16, color: '#18d8f0', type: 'pattern' },

  // Track 5: Chord Matrix Synth
  { id: 'c5_1', trackId: 5, name: 'CHORD MATRIX SYNTH', startBar: 9, lengthBars: 16, color: '#18d8f0', type: 'pattern' },
  { id: 'c5_2', trackId: 5, name: 'CHORD MATRIX SYNTH', startBar: 25, lengthBars: 16, color: '#18d8f0', type: 'pattern' },
  { id: 'c5_3', trackId: 5, name: 'CHORD MATRIX SYNTH', startBar: 61, lengthBars: 16, color: '#18d8f0', type: 'pattern' },
  { id: 'c5_4', trackId: 5, name: 'CHORD MATRIX SYNTH', startBar: 77, lengthBars: 12, color: '#18d8f0', type: 'pattern' },

  // Track 6: Holo Arp Melody
  { id: 'c6_1', trackId: 6, name: 'HOLO ARP MELODY', startBar: 9, lengthBars: 16, color: '#38bdf8', type: 'pattern' },
  { id: 'c6_2', trackId: 6, name: 'HOLO ARP MELODY', startBar: 25, lengthBars: 16, color: '#38bdf8', type: 'pattern' },
  { id: 'c6_3', trackId: 6, name: 'HOLO ARP MELODY', startBar: 61, lengthBars: 16, color: '#38bdf8', type: 'pattern' },

  // Track 7: Photonic Lead Synth
  { id: 'c7_1', trackId: 7, name: 'PHOTONIC LEAD SYNTH', startBar: 17, lengthBars: 24, color: '#f038a8', type: 'pattern' },
  { id: 'c7_2', trackId: 7, name: 'PHOTONIC LEAD SYNTH', startBar: 61, lengthBars: 16, color: '#f038a8', type: 'pattern' },

  // Track 8: Neural Vocal Main
  { id: 'c8_1', trackId: 8, name: 'NEURAL VOCAL MAIN', startBar: 17, lengthBars: 16, color: '#9b51ff', type: 'audio', waveformPeaks: generateDeterministicPeaks('voc1', 64) },
  { id: 'c8_2', trackId: 8, name: 'NEURAL VOCAL MAIN', startBar: 41, lengthBars: 20, color: '#9b51ff', type: 'audio', waveformPeaks: generateDeterministicPeaks('voc_drop', 64) },
  { id: 'c8_3', trackId: 8, name: 'NEURAL VOCAL MAIN', startBar: 69, lengthBars: 8, color: '#9b51ff', type: 'audio', waveformPeaks: generateDeterministicPeaks('voc3', 48) },

  // Track 9: Vocal Chops [AI GEN]
  { id: 'c9_1', trackId: 9, name: 'VOCAL CHOPS [AI GEN]', startBar: 18, lengthBars: 3, color: '#a855f7', type: 'audio', waveformPeaks: generateDeterministicPeaks('chop1', 24) },
  { id: 'c9_2', trackId: 9, name: 'VOCAL CHOPS [AI GEN]', startBar: 26, lengthBars: 4, color: '#a855f7', type: 'audio', waveformPeaks: generateDeterministicPeaks('chop2', 24) },
  { id: 'c9_3', trackId: 9, name: 'VOCAL CHOPS [AI GEN]', startBar: 41, lengthBars: 20, color: '#a855f7', type: 'audio', waveformPeaks: generateDeterministicPeaks('chop_drop', 64) },
  { id: 'c9_4', trackId: 9, name: 'VOCAL CHOPS [AI GEN]', startBar: 70, lengthBars: 6, color: '#a855f7', type: 'audio', waveformPeaks: generateDeterministicPeaks('chop3', 32) },

  // Track 10: Cyber Guitar Lead
  { id: 'c10_1', trackId: 10, name: 'CYBER GUITAR LEAD', startBar: 9, lengthBars: 16, color: '#ff4f5e', type: 'audio', waveformPeaks: generateDeterministicPeaks('gtr1', 64) },
  { id: 'c10_2', trackId: 10, name: 'CYBER GUITAR LEAD', startBar: 25, lengthBars: 16, color: '#ff4f5e', type: 'audio', waveformPeaks: generateDeterministicPeaks('gtr2', 64) },
  { id: 'c10_3', trackId: 10, name: 'CYBER GUITAR LEAD', startBar: 61, lengthBars: 16, color: '#ff4f5e', type: 'audio', waveformPeaks: generateDeterministicPeaks('gtr3', 64) },

  // Track 11: Spatial Risers / FX
  { id: 'c11_1', trackId: 11, name: 'SPATIAL RISERS / FX', startBar: 4, lengthBars: 7, color: '#52ff5a', type: 'audio', waveformPeaks: generateDeterministicPeaks('riser1', 36) },
  { id: 'c11_2', trackId: 11, name: 'SPATIAL RISERS / FX', startBar: 19, lengthBars: 7, color: '#52ff5a', type: 'audio', waveformPeaks: generateDeterministicPeaks('riser2', 36) },
  { id: 'c11_3', trackId: 11, name: 'SPATIAL RISERS / FX', startBar: 31, lengthBars: 10, color: '#52ff5a', type: 'audio', waveformPeaks: generateDeterministicPeaks('riser3', 44) },
  { id: 'c11_4', trackId: 11, name: 'SPATIAL RISERS / FX', startBar: 54, lengthBars: 7, color: '#52ff5a', type: 'audio', waveformPeaks: generateDeterministicPeaks('riser4', 36) },
  { id: 'c11_5', trackId: 11, name: 'SPATIAL RISERS / FX', startBar: 75, lengthBars: 10, color: '#52ff5a', type: 'audio', waveformPeaks: generateDeterministicPeaks('riser5', 44) },

  // Track 12: Quantum Drop Impacts
  { id: 'c12_1', trackId: 12, name: 'QUANTUM DROP IMPACTS', startBar: 4, lengthBars: 7, color: '#84cc16', type: 'audio', waveformPeaks: generateDeterministicPeaks('imp1', 32) },
  { id: 'c12_2', trackId: 12, name: 'QUANTUM DROP IMPACTS', startBar: 19, lengthBars: 7, color: '#84cc16', type: 'audio', waveformPeaks: generateDeterministicPeaks('imp2', 32) },
  { id: 'c12_3', trackId: 12, name: 'QUANTUM DROP IMPACTS', startBar: 31, lengthBars: 10, color: '#84cc16', type: 'audio', waveformPeaks: generateDeterministicPeaks('imp3', 32) },
  { id: 'c12_4', trackId: 12, name: 'QUANTUM DROP IMPACTS', startBar: 54, lengthBars: 7, color: '#84cc16', type: 'audio', waveformPeaks: generateDeterministicPeaks('imp4', 32) },
  { id: 'c12_5', trackId: 12, name: 'QUANTUM DROP IMPACTS', startBar: 75, lengthBars: 10, color: '#84cc16', type: 'audio', waveformPeaks: generateDeterministicPeaks('imp5', 32) },

  // Track 16: Sub Drop & Sub Bass (inside the Quantum Drop loop region)
  { id: 'c16_1', trackId: 16, name: 'SUB DROP & SUB BASS', startBar: 41, lengthBars: 20, color: '#6366f1', type: 'pattern' },

  // Track 17: AI Generative Outro
  { id: 'c17_1', trackId: 17, name: 'AI GENERATIVE OUTRO', startBar: 78, lengthBars: 11, color: '#f97316', type: 'audio', waveformPeaks: generateDeterministicPeaks('outro_ai', 48) },
];

const stepsFromIndices = (indices: number[]): boolean[] => {
  const arr = Array<boolean>(32).fill(false);
  indices.forEach((i) => {
    if (i >= 0 && i < 32) arr[i] = true;
  });
  return arr;
};

const velocitiesFromPattern = (steps: boolean[], accentIndices: number[] = []): number[] =>
  steps.map((active, i) => {
    if (!active) return 0.25;
    if (accentIndices.includes(i)) return 0.96;
    return i % 4 === 0 ? 0.88 : 0.68;
  });

export const INITIAL_STEP_ROWS: StepSequencerRow[] = [
  {
    id: 'row_kick',
    name: 'KICK • QUANTUM',
    shortName: 'KICK 01',
    color: '#ff6b2b',
    category: 'drums',
    mixerInsert: 2,
    muted: false,
    volume: 0.92,
    pan: 0,
    icon: 'kick',
    synthType: 'kick',
    steps: stepsFromIndices([0, 4, 8, 11, 16, 20, 24, 28]),
    velocities: velocitiesFromPattern(stepsFromIndices([0, 4, 8, 11, 16, 20, 24, 28]), [0, 8, 16, 24]),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_subkick',
    name: 'SUB KICK',
    shortName: 'SUB KICK',
    color: '#ea580c',
    category: 'drums',
    mixerInsert: 2,
    muted: false,
    volume: 0.84,
    pan: 0,
    icon: 'subkick',
    synthType: 'subKick',
    steps: stepsFromIndices([0, 8, 16, 24]),
    velocities: velocitiesFromPattern(stepsFromIndices([0, 8, 16, 24]), [0, 16]),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_snare',
    name: 'SNARE • PHOTONIC',
    shortName: 'SNARE 01',
    color: '#f5b027',
    category: 'drums',
    mixerInsert: 3,
    muted: false,
    volume: 0.86,
    pan: 0.04,
    icon: 'snare',
    synthType: 'snare',
    steps: stepsFromIndices([4, 12, 20, 28]),
    velocities: velocitiesFromPattern(stepsFromIndices([4, 12, 20, 28]), [12, 28]),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_clap',
    name: 'CLAP • BIO CRISP',
    shortName: 'CLAP',
    color: '#eab308',
    category: 'drums',
    mixerInsert: 3,
    muted: false,
    volume: 0.78,
    pan: -0.08,
    icon: 'clap',
    synthType: 'clap',
    steps: stepsFromIndices([4, 12, 20, 28]),
    velocities: velocitiesFromPattern(stepsFromIndices([4, 12, 20, 28]), [4, 20]),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_hat_cl',
    name: 'HI HAT CLOSED',
    shortName: 'HAT CL',
    color: '#18d8f0',
    category: 'drums',
    mixerInsert: 4,
    muted: false,
    volume: 0.72,
    pan: 0.16,
    icon: 'hat',
    synthType: 'hatClosed',
    steps: stepsFromIndices([2, 5, 6, 7, 10, 12, 13, 14, 18, 21, 22, 23, 26, 29, 30, 31]),
    velocities: velocitiesFromPattern(stepsFromIndices([2, 5, 6, 7, 10, 12, 13, 14, 18, 21, 22, 23, 26, 29, 30, 31]), [2, 10, 18, 26]),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_hat_op',
    name: 'HI HAT OPEN',
    shortName: 'HAT OP',
    color: '#06b6d4',
    category: 'drums',
    mixerInsert: 4,
    muted: false,
    volume: 0.65,
    pan: -0.18,
    icon: 'hatOpen',
    synthType: 'hatOpen',
    steps: stepsFromIndices([2, 10, 18, 26]),
    velocities: velocitiesFromPattern(stepsFromIndices([2, 10, 18, 26]), [10, 26]),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_perc1',
    name: 'PERC 01 • GLITCH',
    shortName: 'PERC 01',
    color: '#22d3ee',
    category: 'drums',
    mixerInsert: 3,
    muted: false,
    volume: 0.7,
    pan: 0.25,
    icon: 'perc',
    synthType: 'percGlitch',
    steps: stepsFromIndices([0, 7, 11, 16, 19, 23, 27]),
    velocities: velocitiesFromPattern(stepsFromIndices([0, 7, 11, 16, 19, 23, 27])),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_perc2',
    name: 'PERC 02 • SHAKER',
    shortName: 'PERC 02',
    color: '#38bdf8',
    category: 'drums',
    mixerInsert: 4,
    muted: false,
    volume: 0.62,
    pan: -0.25,
    icon: 'shaker',
    synthType: 'shaker',
    steps: stepsFromIndices([1, 4, 8, 12, 16, 20, 24, 28]),
    velocities: velocitiesFromPattern(stepsFromIndices([1, 4, 8, 12, 16, 20, 24, 28])),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_subbass',
    name: 'SUB BASS',
    shortName: 'SUB BASS',
    color: '#2b7cff',
    category: 'synths',
    mixerInsert: 5,
    muted: false,
    volume: 0.85,
    pan: 0,
    icon: 'bass',
    synthType: 'subBass',
    steps: stepsFromIndices([0, 3, 11, 15, 19, 23, 27, 31]),
    velocities: velocitiesFromPattern(stepsFromIndices([0, 3, 11, 15, 19, 23, 27, 31]), [0, 15]),
    pitches: [0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 7, 0, 0, 0, 3, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, -2],
  },
  {
    id: 'row_lead',
    name: 'LEAD SYNTH CHOP',
    shortName: 'LEAD CHOP',
    color: '#f038a8',
    category: 'synths',
    mixerInsert: 9,
    muted: false,
    volume: 0.78,
    pan: 0.12,
    icon: 'lead',
    synthType: 'leadChop',
    steps: stepsFromIndices([0, 4, 8, 12, 16, 20, 24, 28]),
    velocities: velocitiesFromPattern(stepsFromIndices([0, 4, 8, 12, 16, 20, 24, 28]), [0, 12, 24]),
    pitches: [0, 0, 0, 0, 3, 0, 0, 0, 7, 0, 0, 0, 10, 0, 0, 0, 7, 0, 0, 0, 5, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'row_vocal',
    name: 'VOCAL SLICE 01',
    shortName: 'VOCAL 01',
    color: '#9b51ff',
    category: 'audio',
    mixerInsert: 11,
    muted: false,
    volume: 0.74,
    pan: -0.14,
    icon: 'vocal',
    synthType: 'vocalSlice',
    steps: stepsFromIndices([6, 7, 13, 14, 15, 21, 22, 23, 29, 30, 31]),
    velocities: velocitiesFromPattern(stepsFromIndices([6, 7, 13, 14, 15, 21, 22, 23, 29, 30, 31]), [13, 21, 29]),
    pitches: Array(32).fill(0),
  },
  {
    id: 'row_fx',
    name: 'FX IMPACT',
    shortName: 'IMPACT',
    color: '#52ff5a',
    category: 'audio',
    mixerInsert: 14,
    muted: false,
    volume: 0.72,
    pan: 0,
    icon: 'fx',
    synthType: 'fxImpact',
    steps: stepsFromIndices([0, 12, 20, 28]),
    velocities: velocitiesFromPattern(stepsFromIndices([0, 12, 20, 28]), [0, 12]),
    pitches: Array(32).fill(0),
  },
];

export const INITIAL_PIANO_ROLL_NOTES: PianoRollNote[] = [
  // Polyphonic Chord Blocks matching Reference 4: C Minor 9, Ab Maj 7, Bb 13
  // Group 1 (Bar 25-27 -> steps 2..10)
  { id: 'ch_1_1', pitch: 60, startStep: 2, durationSteps: 8, velocity: 0.78, pan: -0.2, release: 0.7, pitchFine: 0, cutoff: 0.72, resonance: 0.35, color: '#18d8f0', chordLabel: 'C Minor 9' },
  { id: 'ch_1_2', pitch: 63, startStep: 2, durationSteps: 8, velocity: 0.72, pan: 0, release: 0.7, pitchFine: 0, cutoff: 0.72, resonance: 0.35, color: '#18d8f0', chordLabel: 'Ab Maj 7' },
  { id: 'ch_1_3', pitch: 65, startStep: 2, durationSteps: 8, velocity: 0.74, pan: 0.1, release: 0.7, pitchFine: 0, cutoff: 0.72, resonance: 0.35, color: '#f038a8', chordLabel: 'Ab Maj 7' },
  { id: 'ch_1_4', pitch: 68, startStep: 2, durationSteps: 8, velocity: 0.76, pan: 0.2, release: 0.7, pitchFine: 0, cutoff: 0.72, resonance: 0.35, color: '#9b51ff', chordLabel: 'Ab Maj 7' },

  // Group 2 (Bar 28-30 -> steps 14..22)
  { id: 'ch_2_1', pitch: 60, startStep: 14, durationSteps: 8, velocity: 0.82, pan: -0.2, release: 0.7, pitchFine: 0, cutoff: 0.78, resonance: 0.4, color: '#18d8f0', chordLabel: 'C Minor 9' },
  { id: 'ch_2_2', pitch: 63, startStep: 14, durationSteps: 8, velocity: 0.74, pan: -0.1, release: 0.7, pitchFine: 0, cutoff: 0.78, resonance: 0.4, color: '#18d8f0', chordLabel: 'Ab Maj 7' },
  { id: 'ch_2_3', pitch: 65, startStep: 14, durationSteps: 8, velocity: 0.76, pan: 0.1, release: 0.7, pitchFine: 0, cutoff: 0.78, resonance: 0.4, color: '#f5b027', chordLabel: 'Ab Maj 7' },
  { id: 'ch_2_4', pitch: 68, startStep: 14, durationSteps: 8, velocity: 0.8, pan: 0.15, release: 0.7, pitchFine: 0, cutoff: 0.78, resonance: 0.4, color: '#9b51ff', chordLabel: 'Ab Maj 7' },
  { id: 'ch_2_5', pitch: 70, startStep: 14, durationSteps: 8, velocity: 0.84, pan: 0.2, release: 0.7, pitchFine: 0, cutoff: 0.78, resonance: 0.4, color: '#a855f7', chordLabel: 'Bb 13' },

  // Accent mid chord (Bar 31 -> steps 26..30)
  { id: 'ch_3_1', pitch: 68, startStep: 26, durationSteps: 4, velocity: 0.7, pan: 0, release: 0.6, pitchFine: 0, cutoff: 0.65, resonance: 0.35, color: '#f5b027', chordLabel: 'Ab Maj 7' },

  // Group 3 (Bar 33-35 -> steps 34..42)
  { id: 'ch_4_1', pitch: 60, startStep: 34, durationSteps: 8, velocity: 0.85, pan: -0.2, release: 0.7, pitchFine: 0, cutoff: 0.82, resonance: 0.45, color: '#18d8f0', chordLabel: 'C Minor 9' },
  { id: 'ch_4_2', pitch: 63, startStep: 34, durationSteps: 8, velocity: 0.78, pan: 0, release: 0.7, pitchFine: 0, cutoff: 0.82, resonance: 0.45, color: '#18d8f0', chordLabel: 'Ab Maj 7' },
  { id: 'ch_4_3', pitch: 65, startStep: 34, durationSteps: 8, velocity: 0.8, pan: 0.1, release: 0.7, pitchFine: 0, cutoff: 0.82, resonance: 0.45, color: '#f5b027', chordLabel: 'Ab Maj 7' },
  { id: 'ch_4_4', pitch: 68, startStep: 34, durationSteps: 8, velocity: 0.84, pan: 0.15, release: 0.7, pitchFine: 0, cutoff: 0.82, resonance: 0.45, color: '#9b51ff', chordLabel: 'Ab Maj 7' },
  { id: 'ch_4_5', pitch: 70, startStep: 34, durationSteps: 8, velocity: 0.86, pan: 0.2, release: 0.7, pitchFine: 0, cutoff: 0.82, resonance: 0.45, color: '#a855f7', chordLabel: 'Bb 13' },

  // Group 4 (Bar 36-38 -> steps 46..54)
  { id: 'ch_5_1', pitch: 60, startStep: 46, durationSteps: 8, velocity: 0.8, pan: -0.2, release: 0.7, pitchFine: 0, cutoff: 0.75, resonance: 0.35, color: '#18d8f0', chordLabel: 'C Minor 9' },
  { id: 'ch_5_2', pitch: 63, startStep: 46, durationSteps: 8, velocity: 0.75, pan: 0, release: 0.7, pitchFine: 0, cutoff: 0.75, resonance: 0.35, color: '#18d8f0', chordLabel: 'Ab Maj 7' },
  { id: 'ch_5_3', pitch: 65, startStep: 46, durationSteps: 8, velocity: 0.76, pan: 0.1, release: 0.7, pitchFine: 0, cutoff: 0.75, resonance: 0.35, color: '#f038a8', chordLabel: 'Ab Maj 7' },
  { id: 'ch_5_4', pitch: 68, startStep: 46, durationSteps: 8, velocity: 0.78, pan: 0.2, release: 0.7, pitchFine: 0, cutoff: 0.75, resonance: 0.35, color: '#9b51ff', chordLabel: 'Ab Maj 7' },

  // Group 5 (Bar 39-41 -> steps 56..64)
  { id: 'ch_6_1', pitch: 60, startStep: 56, durationSteps: 8, velocity: 0.84, pan: -0.2, release: 0.7, pitchFine: 0, cutoff: 0.8, resonance: 0.42, color: '#18d8f0', chordLabel: 'C Minor 9' },
  { id: 'ch_6_2', pitch: 63, startStep: 56, durationSteps: 8, velocity: 0.78, pan: 0, release: 0.7, pitchFine: 0, cutoff: 0.8, resonance: 0.42, color: '#18d8f0', chordLabel: 'Ab Maj 7' },
  { id: 'ch_6_3', pitch: 65, startStep: 56, durationSteps: 8, velocity: 0.8, pan: 0.1, release: 0.7, pitchFine: 0, cutoff: 0.8, resonance: 0.42, color: '#f5b027', chordLabel: 'Ab Maj 7' },
  { id: 'ch_6_4', pitch: 68, startStep: 56, durationSteps: 8, velocity: 0.82, pan: 0.15, release: 0.7, pitchFine: 0, cutoff: 0.8, resonance: 0.42, color: '#9b51ff', chordLabel: 'Ab Maj 7' },
  { id: 'ch_6_5', pitch: 70, startStep: 56, durationSteps: 8, velocity: 0.86, pan: 0.2, release: 0.7, pitchFine: 0, cutoff: 0.8, resonance: 0.42, color: '#a855f7', chordLabel: 'Bb 13' },

  // Expressive Lead Melody Line (C5 to C7) with Glide Connectors
  { id: 'm_1', pitch: 89, startStep: 0, durationSteps: 2, velocity: 0.86, pan: -0.1, release: 0.5, pitchFine: 0, cutoff: 0.85, resonance: 0.4, color: '#18d8f0' },
  { id: 'm_2', pitch: 90, startStep: 2, durationSteps: 1, velocity: 0.8, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.85, resonance: 0.4, color: '#f038a8' },
  { id: 'm_3', pitch: 88, startStep: 3, durationSteps: 1, velocity: 0.78, pan: 0.05, release: 0.5, pitchFine: 0, cutoff: 0.82, resonance: 0.4, color: '#f038a8' },
  { id: 'm_4', pitch: 87, startStep: 4, durationSteps: 1, velocity: 0.74, pan: 0.1, release: 0.5, pitchFine: 0, cutoff: 0.8, resonance: 0.4, color: '#f038a8' },
  { id: 'm_5', pitch: 85, startStep: 5, durationSteps: 1, velocity: 0.72, pan: 0.05, release: 0.5, pitchFine: 0, cutoff: 0.78, resonance: 0.35, color: '#f038a8' },
  { id: 'm_6', pitch: 84, startStep: 6, durationSteps: 2, velocity: 0.82, pan: 0, release: 0.55, pitchFine: 0, cutoff: 0.8, resonance: 0.35, color: '#18d8f0' },
  { id: 'm_7', pitch: 82, startStep: 8, durationSteps: 2, velocity: 0.76, pan: -0.05, release: 0.5, pitchFine: 0, cutoff: 0.76, resonance: 0.35, color: '#f038a8' },
  { id: 'm_8', pitch: 80, startStep: 10, durationSteps: 2, velocity: 0.82, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.8, resonance: 0.4, color: '#18d8f0', slideTo: 82 },
  { id: 'm_9', pitch: 79, startStep: 10, durationSteps: 2, velocity: 0.78, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.75, resonance: 0.35, color: '#ff6b2b', slideTo: 82 },
  { id: 'm_10', pitch: 82, startStep: 14, durationSteps: 2, velocity: 0.84, pan: 0.1, release: 0.5, pitchFine: 0, cutoff: 0.82, resonance: 0.4, color: '#18d8f0' },
  { id: 'm_11', pitch: 84, startStep: 16, durationSteps: 2, velocity: 0.86, pan: 0.1, release: 0.5, pitchFine: 0, cutoff: 0.85, resonance: 0.42, color: '#18d8f0' },
  { id: 'm_12', pitch: 87, startStep: 18, durationSteps: 2, velocity: 0.88, pan: 0.15, release: 0.5, pitchFine: 0, cutoff: 0.88, resonance: 0.45, color: '#18d8f0' },
  { id: 'm_13', pitch: 89, startStep: 20, durationSteps: 1, velocity: 0.9, pan: 0.1, release: 0.5, pitchFine: 0, cutoff: 0.9, resonance: 0.45, color: '#9b51ff' },
  { id: 'm_14', pitch: 90, startStep: 21, durationSteps: 1, velocity: 0.92, pan: 0.05, release: 0.5, pitchFine: 0, cutoff: 0.92, resonance: 0.48, color: '#f038a8' },
  { id: 'm_15', pitch: 88, startStep: 22, durationSteps: 1, velocity: 0.82, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.84, resonance: 0.4, color: '#f038a8' },
  { id: 'm_16', pitch: 87, startStep: 23, durationSteps: 1, velocity: 0.8, pan: -0.05, release: 0.5, pitchFine: 0, cutoff: 0.82, resonance: 0.4, color: '#f038a8' },
  { id: 'm_17', pitch: 85, startStep: 24, durationSteps: 1, velocity: 0.78, pan: -0.05, release: 0.5, pitchFine: 0, cutoff: 0.8, resonance: 0.4, color: '#f038a8' },
  { id: 'm_18', pitch: 84, startStep: 25, durationSteps: 1, velocity: 0.76, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.78, resonance: 0.4, color: '#9b51ff' },
  { id: 'm_19', pitch: 82, startStep: 27, durationSteps: 1, velocity: 0.74, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.76, resonance: 0.35, color: '#f038a8' },
  { id: 'm_20', pitch: 80, startStep: 28, durationSteps: 2, velocity: 0.8, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.78, resonance: 0.38, color: '#18d8f0' },
  // Drop glide phrase (Bar 32 -> 34)
  { id: 'm_21', pitch: 74, startStep: 30, durationSteps: 2, velocity: 0.82, pan: 0, release: 0.6, pitchFine: 0, cutoff: 0.72, resonance: 0.45, color: '#ff6b2b', slideTo: 77 },
  { id: 'm_22', pitch: 77, startStep: 34, durationSteps: 2, velocity: 0.94, pan: 0, release: 0.6, pitchFine: 0, cutoff: 0.9, resonance: 0.55, color: '#9b51ff', slideTo: 82 },
  { id: 'm_23', pitch: 82, startStep: 34, durationSteps: 2, velocity: 0.96, pan: 0, release: 0.6, pitchFine: 0, cutoff: 0.94, resonance: 0.5, color: '#18d8f0' },
  { id: 'm_24', pitch: 84, startStep: 36, durationSteps: 2, velocity: 0.88, pan: 0.1, release: 0.5, pitchFine: 0, cutoff: 0.88, resonance: 0.45, color: '#18d8f0' },
  { id: 'm_25', pitch: 87, startStep: 40, durationSteps: 2, velocity: 0.88, pan: 0.12, release: 0.5, pitchFine: 0, cutoff: 0.88, resonance: 0.45, color: '#18d8f0' },
  { id: 'm_26', pitch: 89, startStep: 42, durationSteps: 2, velocity: 0.9, pan: 0.1, release: 0.5, pitchFine: 0, cutoff: 0.9, resonance: 0.45, color: '#18d8f0' },
  { id: 'm_27', pitch: 90, startStep: 45, durationSteps: 1, velocity: 0.86, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.86, resonance: 0.4, color: '#f038a8' },
  { id: 'm_28', pitch: 88, startStep: 46, durationSteps: 1, velocity: 0.82, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.84, resonance: 0.4, color: '#f038a8' },
  { id: 'm_29', pitch: 87, startStep: 47, durationSteps: 1, velocity: 0.8, pan: -0.05, release: 0.5, pitchFine: 0, cutoff: 0.82, resonance: 0.4, color: '#f038a8' },
  { id: 'm_30', pitch: 85, startStep: 48, durationSteps: 1, velocity: 0.78, pan: -0.05, release: 0.5, pitchFine: 0, cutoff: 0.8, resonance: 0.35, color: '#f038a8' },
  { id: 'm_31', pitch: 87, startStep: 50, durationSteps: 2, velocity: 0.84, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.84, resonance: 0.4, color: '#18d8f0' },
  { id: 'm_32', pitch: 84, startStep: 52, durationSteps: 2, velocity: 0.8, pan: 0.05, release: 0.5, pitchFine: 0, cutoff: 0.8, resonance: 0.4, color: '#f038a8' },
  { id: 'm_33', pitch: 80, startStep: 54, durationSteps: 2, velocity: 0.82, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.8, resonance: 0.4, color: '#18d8f0', slideTo: 82 },
  { id: 'm_34', pitch: 79, startStep: 54, durationSteps: 2, velocity: 0.78, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.76, resonance: 0.4, color: '#ff6b2b', slideTo: 82 },
  { id: 'm_35', pitch: 82, startStep: 58, durationSteps: 2, velocity: 0.86, pan: 0.08, release: 0.5, pitchFine: 0, cutoff: 0.86, resonance: 0.42, color: '#18d8f0' },
  { id: 'm_36', pitch: 84, startStep: 60, durationSteps: 2, velocity: 0.88, pan: 0.1, release: 0.5, pitchFine: 0, cutoff: 0.88, resonance: 0.44, color: '#18d8f0' },
  { id: 'm_37', pitch: 87, startStep: 62, durationSteps: 2, velocity: 0.9, pan: 0.12, release: 0.5, pitchFine: 0, cutoff: 0.9, resonance: 0.46, color: '#18d8f0' },
  // Muted Ghost notes for visual and compositional depth
  { id: 'g_1', pitch: 76, startStep: 20, durationSteps: 2, velocity: 0.4, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.6, resonance: 0.3, color: '#64748b', muted: true },
  { id: 'g_2', pitch: 79, startStep: 24, durationSteps: 2, velocity: 0.4, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.6, resonance: 0.3, color: '#64748b', muted: true },
  { id: 'g_3', pitch: 79, startStep: 38, durationSteps: 4, velocity: 0.4, pan: 0, release: 0.5, pitchFine: 0, cutoff: 0.6, resonance: 0.3, color: '#64748b', muted: true },
];

const DEFAULT_FX_SLOTS = [
  { id: 'fx1', slotIndex: 1, name: 'Fruity Neural EQ 50', enabled: true },
  { id: 'fx2', slotIndex: 2, name: 'Quantum Compressor', enabled: true },
  { id: 'fx3', slotIndex: 3, name: 'Neural Vocal Tuning v50', enabled: true },
  { id: 'fx4', slotIndex: 4, name: 'Spatial 3D Pan Matrix', enabled: true },
  { id: 'fx5', slotIndex: 5, name: 'Dimensional Reverb 50', enabled: true },
  { id: 'fx6', slotIndex: 6, name: 'Dynamic Multiband Saturation', enabled: true },
  { id: 'fx7', slotIndex: 7, name: 'Fruity Delay 50 • Quantum', enabled: true },
  { id: 'fx8', slotIndex: 8, name: 'Stereo Imager 3D', enabled: true },
  { id: 'fx9', slotIndex: 9, name: 'Spectral Limiter', enabled: false },
  { id: 'fx10', slotIndex: 10, name: '[Empty • Add Effect]', enabled: false, isEmpty: true },
];

const MIXER_SPECS: Array<{
  id: number;
  name: string;
  color: string;
  inputSource: 'Input' | 'Insert';
  volumeDb: number;
  pan: number;
  icon: string;
  badges: string[];
  spatial: { x: number; y: number; z: number };
}> = [
  { id: 1, name: 'DRUMS / BUS', color: '#ff6b2b', inputSource: 'Input', volumeDb: -2.0, pan: 0, icon: 'drum', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: 0, y: 0.1, z: -0.3 } },
  { id: 2, name: 'KICK & SUB', color: '#ff6b2b', inputSource: 'Input', volumeDb: 0.5, pan: 0, icon: 'kick', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate', 'Delay'], spatial: { x: 0, y: -0.1, z: -0.2 } },
  { id: 3, name: 'PHOTONIC PERC', color: '#f5b027', inputSource: 'Input', volumeDb: -3.2, pan: 0.12, icon: 'perc', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: 0.35, y: 0.2, z: -0.4 } },
  { id: 4, name: 'CYBER HI HATS', color: '#eab308', inputSource: 'Insert', volumeDb: -5.5, pan: -0.18, icon: 'hat', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: -0.45, y: 0.4, z: -0.3 } },
  { id: 5, name: 'SUB BASS', color: '#2b7cff', inputSource: 'Input', volumeDb: -1.5, pan: 0, icon: 'bass', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate', 'Delay'], spatial: { x: 0, y: -0.3, z: -0.15 } },
  { id: 6, name: 'NEURAL REESE', color: '#18d8f0', inputSource: 'Insert', volumeDb: -2.8, pan: 0.05, icon: 'wave', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate', 'Delay'], spatial: { x: 0.15, y: -0.1, z: -0.35 } },
  { id: 7, name: 'CHORD MATRIX', color: '#06b6d4', inputSource: 'Insert', volumeDb: -4.0, pan: -0.1, icon: 'keys', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate', 'Delay'], spatial: { x: -0.3, y: 0.25, z: -0.5 } },
  { id: 8, name: 'HOLO ARP', color: '#38bdf8', inputSource: 'Insert', volumeDb: -3.5, pan: 0.22, icon: 'arp', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: 0.5, y: 0.35, z: -0.4 } },
  { id: 9, name: 'LEAD SYNTH', color: '#f038a8', inputSource: 'Input', volumeDb: -1.0, pan: 0.08, icon: 'lead', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: 0.2, y: 0.3, z: -0.25 } },
  { id: 10, name: 'NEURAL VOCAL', color: '#9b51ff', inputSource: 'Insert', volumeDb: 0.0, pan: 0, icon: 'mic', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: 0.12, y: 0.28, z: -0.38 } },
  { id: 11, name: 'VOCAL CHOPS', color: '#a855f7', inputSource: 'Insert', volumeDb: -3.0, pan: -0.22, icon: 'chops', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: -0.45, y: 0.2, z: -0.35 } },
  { id: 12, name: 'CYBER GUITAR', color: '#ff4f5e', inputSource: 'Insert', volumeDb: -4.2, pan: 0.28, icon: 'guitar', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: 0.55, y: 0.1, z: -0.3 } },
  { id: 13, name: 'SPATIAL RISER', color: '#52ff5a', inputSource: 'Input', volumeDb: -2.4, pan: -0.15, icon: 'riser', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Delay'], spatial: { x: -0.4, y: 0.6, z: -0.6 } },
  { id: 14, name: 'QUANTUM IMPACT', color: '#84cc16', inputSource: 'Input', volumeDb: -1.8, pan: 0, icon: 'impact', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Delay'], spatial: { x: 0, y: 0.15, z: -0.5 } },
  { id: 15, name: 'CUTOFF AUTO', color: '#22c55e', inputSource: 'Insert', volumeDb: -3.0, pan: 0, icon: 'auto', badges: ['AI EQ', 'Q Comp', '3D Pan'], spatial: { x: 0, y: 0, z: -0.3 } },
  { id: 16, name: 'REVERB SEND', color: '#14b8a6', inputSource: 'Insert', volumeDb: -8.0, pan: 0, icon: 'cloud', badges: ['AI EQ', 'Q Comp'], spatial: { x: 0, y: 0.4, z: -0.7 } },
  { id: 17, name: 'DELAY SEND', color: '#8b5cf6', inputSource: 'Insert', volumeDb: -10.0, pan: 0.1, icon: 'delay', badges: ['AI EQ', 'Delay'], spatial: { x: 0.3, y: 0.2, z: -0.6 } },
  { id: 18, name: 'AI BUSS', color: '#6366f1', inputSource: 'Insert', volumeDb: -1.2, pan: 0, icon: 'ai', badges: ['AI EQ', 'Q Comp', '3D Pan'], spatial: { x: 0, y: 0.25, z: -0.35 } },
  { id: 19, name: 'SPATIAL 3D', color: '#7c3aed', inputSource: 'Insert', volumeDb: -2.0, pan: 0, icon: 'sphere', badges: ['AI EQ', 'Q Comp', '3D Pan'], spatial: { x: 0.25, y: 0.45, z: -0.45 } },
  { id: 20, name: 'OUTRO BUS', color: '#f97316', inputSource: 'Input', volumeDb: -2.5, pan: 0, icon: 'outro', badges: ['AI EQ', 'Q Comp', '3D Pan', 'Saturate'], spatial: { x: 0, y: 0.1, z: -0.4 } },
];

export const INITIAL_MIXER_CHANNELS: MixerChannel[] = MIXER_SPECS.map((spec) => ({
  id: spec.id,
  name: spec.name,
  color: spec.color,
  inputSource: spec.inputSource,
  volumeDb: spec.volumeDb,
  pan: spec.pan,
  muted: false,
  solo: false,
  icon: spec.icon,
  routedToMaster: true,
  activeBadges: spec.badges,
  spatial: spec.spatial,
  eqBands: [
    { id: 'low', freq: 110, gain: spec.id === 2 || spec.id === 5 ? 3.5 : -1.5, q: 1.0, type: 'lowshelf', color: '#ff6b2b' },
    { id: 'mid', freq: 1400, gain: spec.id === 10 ? 2.8 : 0.8, q: 1.4, type: 'peaking', color: '#18d8f0' },
    { id: 'high', freq: 7200, gain: spec.id === 4 || spec.id === 10 ? 3.2 : 1.4, q: 0.9, type: 'highshelf', color: '#52ff5a' },
  ],
  compressor: {
    threshold: -18,
    ratio: 4.2,
    attack: 0.008,
    release: 0.14,
  },
  reverbWet: spec.id === 10 || spec.id === 11 || spec.id === 13 ? 0.34 : 0.14,
  delayWet: spec.id === 9 || spec.id === 10 || spec.id === 12 ? 0.26 : 0.08,
  fxSlots: DEFAULT_FX_SLOTS.map((s) => ({ ...s })),
}));
