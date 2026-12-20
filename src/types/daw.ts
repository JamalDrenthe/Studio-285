import type { TempoAutomation, TempoSegment, TimeSignature } from '../tempo/tempoMap';
import type { StretchMode } from '../tempo/projectTempo';
export type WorkspaceView = 'playlist' | 'mixer' | 'channelRack' | 'pianoRoll';

export type TransportMode = 'song' | 'pat';
export type LowLightSource = 'editable' | 'original' | 'both';

export type TrackCategory = 'drums' | 'perc' | 'bass' | 'synth' | 'lead' | 'vocal' | 'guitar' | 'fx' | 'auto' | 'ai';

export interface AutomationPoint {
  bar: number;
  value: number; // 0 to 1
  tension?: number;
}

export interface PlaylistClip {
  vocalFx?:import('../vocal/pitch/fx').FX;
  pitch?: import('../vocal/pitch/model').Pitch;
  id: string;
  trackId: number;
  name: string;
  startBar: number; // 1 based
  lengthBars: number;
  color: string;
  type: 'pattern' | 'audio' | 'automation';
  patternId?: string;
  pianoRoll?: boolean;
  midi?: {
    sampleId?: string;
    sampleName?: string;
    root?: number;
    drums?: Record<number, { id: string; name: string }>;
    jdInstrument?: import('../instruments/types').JDInstrumentInstance;
  };
  lowLightOriginal?: boolean;
  patternOffsetSteps?: number;
  audioOffsetBars?: number;
  audioTrimDb?: number;
  audioFadeInSeconds?: number;
  audioFadeOutSeconds?: number;
  audioAssetId?: string;
  stretchMode?: StretchMode;
  stretchReset?: {lengthBars:number;mode:StretchMode;sourceBpm?:number};
  sourceBpm?: number;
  sourceDurationSeconds?: number;
  sourceOffsetSeconds?: number;
  waveformPeaks?: number[];
  waveformSourceSeconds?: number;
  muted?: boolean;
  points?: AutomationPoint[];
}

export interface PlaylistTrack {
  id: number;
  numberLabel: number;
  name: string;
  color: string;
  category: TrackCategory;
  mixerInsert: number;
  vocalTrackId?: string;
  muted: boolean;
  solo: boolean;
  icon: string;
  isAutomation?: boolean;
  automationTarget?: 'cutoff' | 'reverb' | 'pan3d';
  automationPoints?: AutomationPoint[];
}

export interface SectionMarker {
  bar: number;
  label: string;
  highlight?: boolean;
}

export interface StepSequencerRow {
  id: string;
  name: string;
  shortName: string;
  color: string;
  category: 'drums' | 'synths' | 'audio';
  mixerInsert: number;
  muted: boolean;
  solo?: boolean;
  volume: number; // 0..1
  pan: number; // -1..1
  icon: string;
  synthType:
    | 'kick'
    | 'subKick'
    | 'snare'
    | 'clap'
    | 'hatClosed'
    | 'hatOpen'
    | 'percGlitch'
    | 'shaker'
    | 'subBass'
    | 'leadChop'
    | 'vocalSlice'
    | 'fxImpact';
  steps: boolean[]; // length 32
  velocities: number[]; // length 32, 0..1
  pitches: number[]; // length 32, semitone offset -12..12
  audioAssetId?: string;
}

export interface StepPattern {
  id: string;
  name: string;
  rows: StepSequencerRow[];
}

export interface PianoRollNote {
  id: string;
  pitch: number; // MIDI note number (60 = C4, 72 = C5, 84 = C6, 96 = C7)
  startStep: number; // in 16th steps (0 = bar 25 beat 1 in pattern view, or relative to loop)
  durationSteps: number;
  velocity: number; // 0..1
  pan: number; // -1..1
  release: number; // 0..1
  pitchFine: number; // -1..1
  cutoff: number; // 0..1
  resonance: number; // 0..1
  color: string;
  slideTo?: number; // MIDI pitch for glide connector
  muted?: boolean;
  chordLabel?: string;
  voice?: 'keys' | 'sub';
  midiClipId?: string;
  midiChannel?: number;
}

export interface EqBand {
  id: string;
  freq: number; // Hz
  gain: number; // dB -15..+15
  q: number;
  type: 'lowshelf' | 'peaking' | 'highshelf';
  color: string;
}

export interface FxSlot {
  id: string;
  slotIndex: number;
  name: string;
  enabled: boolean;
  isEmpty?: boolean;
}

export interface SpatialCoords {
  x: number; // -1..1
  y: number; // -1..1
  z: number; // -1..1
}

export interface MixerChannel {
  jdClassicSlots?: number;
  jdSourceId?: string;
  jdBypass?:boolean;
  jdRack?:import('../suite/spec').Device[];
  jdPreAux?: string[];
  jdAux?:Record<string,number>;
  jdSuite?:import('../suite/spec').Suite;
  id: number; // 1..20
  name: string;
  color: string;
  inputSource: 'Input' | 'Insert';
  volumeDb: number; // -40 to +10
  pan: number; // -1 to +1
  muted: boolean;
  solo: boolean;
  icon: string;
  routedToMaster: boolean;
  sendLevel?: number;
  activeBadges: string[];
  spatial: SpatialCoords;
  eqBands: EqBand[];
  compressor: {
    threshold: number; // -40..0
    ratio: number; // 1..20
    attack: number;
    release: number;
  };
  reverbWet: number; // 0..1
  delayWet: number; // 0..1
  fxSlots: FxSlot[];
}

export interface AiAsset {
  id: string;
  name: string;
  engine: 'lyria' | 'suno';
  prompt: string;
  bpm: number;
  musicalKey: string;
  durationSec: number;
  mimeType: string;
  audioUrl: string;
  peaks: number[];
  createdAt: string;
  lyrics?: string;
  targetTrackId?: number;
}

export interface SunoToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpLogEntry {
  id: string;
  timestamp: string;
  direction: 'request' | 'response' | 'info' | 'error';
  summary: string;
  payload?: unknown;
}

export interface AiJob {
  id: string;
  engine: 'lyria' | 'suno' | 'hybrid';
  status: 'idle' | 'running' | 'completed' | 'error';
  prompt: string;
  progress: number;
  message: string;
  asset?: AiAsset;
  error?: string;
}

export type QuickActionModalType =
  | null
  | 'aiStem'
  | 'spatial3d'
  | 'quantumQuantize'
  | 'neuralSynth'
  | 'morph'
  | 'timeWarp'
  | 'copilot'
  | 'mcpInspector'
  | 'projects';

export interface DawProjectSnapshot {
  version: 1;
  bpm: number;
  tempoAutomation?: TempoAutomation;
  tempoMap?: TempoSegment[];
  timeSignature?: TimeSignature;
  metronomeEnabled?: boolean;
  swing: number;
  loopEnabled: boolean;
  loopStartBar: number;
  loopEndBar: number;
  transportMode: TransportMode;
  quantumQuantizeActive: boolean;
  timeWarpRatio: number;
  masterVolumeDb: number;
  masterMuted: boolean;
  masterSolo: boolean;
  masterLoudnessTarget: number;
  mixerChannels: MixerChannel[];
  playlistTracks: PlaylistTrack[];
  playlistClips: PlaylistClip[];
  stepRows: StepSequencerRow[];
  stepPatterns?: StepPattern[];
  legacyRackInSong?: boolean;
  lowLightSource?: LowLightSource;
  vocalSessionId?: string;
  pitchKey?: import('../vocal/pitch/model').Key;
  selectedStepRowId: string;
  pianoRollNotes: PianoRollNote[];
  pianoRollScaleLock: boolean;
  pianoRollSnap: string;
  harmonizer3rd: number;
  harmonizer5th: number;
  harmonizer7th: number;
  strumAmount: number;
  humanizeAmount: number;
  morphContour: number[];
}

export interface SavedProjectRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  bpm: number;
  clipCount: number;
  noteCount: number;
  snapshot: DawProjectSnapshot;
  sourceArchives?: {id:string; name:string; snapshot:DawProjectSnapshot}[];
}
