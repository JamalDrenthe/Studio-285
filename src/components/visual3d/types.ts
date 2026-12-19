export type SceneKind =
  | 'tunex'
  | 'reverb'
  | 'delay'
  | 'limiter'
  | 'keybpm'
  | 'denoise'
  | 'timegrid'
  | 'spatial';

export type TuneX3DProps = {
  kind: 'tunex';
  hasSignal: boolean;
  isUncertain: boolean;
  correctionCents: number;
  inputOffsetCents: number;
  range: 50 | 100;
  inputPeak: number;
  held: boolean;
  bypassed: boolean;
};

export type Reverb3DProps = {
  kind: 'reverb';
  bypassed: boolean;
  hasSignal: boolean;
  decay: number;
  preMs: number;
  size: number;
  width: number;
  damping: number;
  early: number;
  tail: number;
  mix: number;
  wetRmsL: number;
  wetRmsR: number;
  wetPeakL: number;
  wetPeakR: number;
  dryPeak: number;
  correlation: number;
};

export type DelayTap3D = {
  ms: number;
  amp: number;
  side: 'L' | 'R' | 'C';
};

export type DelayVisualStyle = 'corridor' | 'waves' | 'fluid' | 'spin';

export type Delay3DProps = {
  kind: 'delay';
  style?: DelayVisualStyle;
  bypassed: boolean;
  hasSignal: boolean;
  mode: number;
  leftMs: number;
  rightMs: number;
  feedback: number;
  cross: number;
  spread: number;
  mod: number;
  mix: number;
  dryPeak: number;
  wetPeakL: number;
  wetPeakR: number;
  taps: DelayTap3D[];
};

export type Limiter3DProps = {
  kind: 'limiter';
  bypassed: boolean;
  hasSignal: boolean;
  thresholdDb: number;
  ceilingDb: number;
  peakInDb: number;
  peakOutDb: number;
  grDb: number;
  truePeak: boolean;
  grHistory: number[];
};

export type KeyBpm3DProps = {
  kind: 'keybpm';
  active: boolean;
  beat: number;
  beatsPerBar: number;
  phase: number;
  bpm: number;
  root: number;
  mode: string;
  hasDetection: boolean;
};

export type Denoise3DProps = {
  kind: 'denoise';
  bypassed: boolean;
  learning: boolean;
  hasSignal: boolean;
  hasProfile: boolean;
  isGate: boolean;
  thresholdDb: number;
  reductionPct: number;
  maxReductionDb: number;
  measuredReductionDb: number;
  dryPeak: number;
  outPeak: number;
  gateOpen: boolean;
  profileBins: number[];
};

export type TimeGrid3DProps = {
  kind: 'timegrid';
  bypassed: boolean;
  active: boolean;
  phase: number;
  delayMs: number;
  vol: number;
  pattern: number;
  patternColor: string;
  dryPeak: number;
  outPeak: number;
  waveBins: number[];
  timeCurveBins: number[];
  volCurveBins: number[];
};

export type Spatial3DProps = {
  kind: 'spatial';
  x: number;
  y: number;
  z: number;
  level: number;
  enabled: boolean;
};

export type SceneProps =
  | TuneX3DProps
  | Reverb3DProps
  | Delay3DProps
  | Limiter3DProps
  | KeyBpm3DProps
  | Denoise3DProps
  | TimeGrid3DProps
  | Spatial3DProps;

export type JD3DStats = {
  activeContexts: number;
  totalCreated: number;
  totalDisposed: number;
  contextLostCount: number;
  framesRendered: number;
  lastFpsByScene: Record<string, number>;
  avgFrameMsByScene: Record<string, number>;
};

declare global {
  interface Window {
    __JD3D_STATS__?: JD3DStats;
  }
}
