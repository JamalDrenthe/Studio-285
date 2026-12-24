import { MAX_PRODUCTION_BARS, PRODUCTION_END_BAR } from '../tempo/productionBounds';
import {followClip} from '../suite/effectBlock';
import { clampBpm, DEFAULT_TIME_SIGNATURE, validateTempoAutomation, validateTimeSignature, type TempoAutomation, type TempoSegment, type TimeSignature } from '../tempo/tempoMap';
import { barTick, fitAudio, getTempoMap, initClipTempo, normalizeProjectTempo, resetAudioStretch, sourceSeconds, stretchAudio, type StretchMode } from '../tempo/projectTempo';
import { create } from 'zustand';
import {nearest,validKey,type Key} from '../vocal/pitch/model';
import { DAW_BRAND } from '../config/brand';
import { STARTER_TITLE } from '../data/starterBeat';
import type {
  AiAsset,
  AiJob,
  AutomationPoint,
  DawProjectSnapshot,
  EqBand,
  McpLogEntry,
  MixerChannel,
  LowLightSource,
  PianoRollNote,
  PlaylistClip,
  PlaylistTrack,
  QuickActionModalType,
  SavedProjectRecord,
  SpatialCoords,
  StepSequencerRow,
  StepPattern,
  SunoToolInfo,
  TransportMode,
  WorkspaceView,
} from '../types/daw';
import {
  applyGrooveMutation,
  applyHarmonicVoices,
  buildChordNotes,
  HARMONIC_WHEEL_CHORDS,
  snapPitchToScale,
} from '../utils/musicTheory';
import {
  cloneSnapshot,
  createBlankArrangementSnapshot,
  createDemoArrangementSnapshot,
  deleteProjectFromLibrary,
  duplicateProjectInLibrary,
  loadProjectLibrary,
  persistProjectLibrary,
  renameProjectInLibrary,
  saveProjectToLibrary,
  setActiveProjectInLibrary,
} from '../utils/projectStorage';

import { copyStepRows, MAX_STEP_PATTERNS } from '../utils/stepPatterns';

export interface TelemetryState {
  qpuLoad: number;
  neuralLoad: number;
  audioLatencyMs: number;
  neuralSyncPct: number;
  apiLatencyMs: number | null;
}

export interface SunoStatusState {
  connected: boolean;
  endpoint: string;
  hasAuth: boolean;
  tools: SunoToolInfo[];
  lastError: string | null;
  logs: McpLogEntry[];
}

export interface LyriaStatusState {
  configured: boolean;
  model: string;
  activeWeights: Array<{ prompt: string; weight: number }>;
  streaming: boolean;
  lastError: string | null;
}

type TempoEdit = Pick<DawState,'bpm'|'tempoAutomation'|'tempoMap'|'timeSignature'|'playlistClips'>;
const tempoEdit=(s:DawState):TempoEdit=>({bpm:s.bpm,tempoAutomation:s.tempoAutomation,tempoMap:s.tempoMap,
  timeSignature:s.timeSignature,playlistClips:s.playlistClips});
const sameTempo=(a:TempoEdit,b:TempoEdit)=>a.bpm===b.bpm&&a.tempoAutomation===b.tempoAutomation&&a.tempoMap===b.tempoMap
  &&a.timeSignature===b.timeSignature&&a.playlistClips===b.playlistClips;
const historyPatch=(s:DawState,patch:Partial<TempoEdit>):Partial<DawState>=>{
 const next={...tempoEdit(s),...patch};
 if(sameTempo(tempoEdit(s),next))return {};
 if(s.tempoGesture)return patch;
 const past=[...s.tempoPast.slice(-49),tempoEdit(s)];
 return {...patch,tempoPast:past,tempoFuture:[],tempoUndoCount:past.length,tempoRedoCount:0};
};
// Tempo undo does not remove other clips, move clips, or undo a user's unrelated mute/edit.
const restoreTempo=(s:DawState,edit:TempoEdit):TempoEdit=>{
 const {playlistClips:then,...fields}=edit;
 const lookup=new Map(then.map(c=>[c.id,c]));
 const playlistClips=s.playlistClips.map(c=>{
   const old=lookup.get(c.id);
   if(!old||c.type!=='audio'||old.audioAssetId!==c.audioAssetId)return c;
   const sourceChanged=old.sourceBpm!==c.sourceBpm||old.stretchMode!==c.stretchMode||old.stretchReset!==c.stretchReset;
   return {...c,stretchMode:old.stretchMode,sourceBpm:old.sourceBpm,stretchReset:old.stretchReset,
     ...(sourceChanged?{lengthBars:old.lengthBars,sourceDurationSeconds:old.sourceDurationSeconds,
       sourceOffsetSeconds:old.sourceOffsetSeconds}:{})};
 });
 return {...fields,playlistClips};
};
const tempoState=(snapshot: DawProjectSnapshot)=>({...normalizeProjectTempo(snapshot),automatedBpm:undefined,elapsedSeconds:undefined,
  globalStretch:false,tempoPast:[],tempoFuture:[],tempoGesture:null,tempoUndoCount:0,tempoRedoCount:0});
interface DawState {
  historyEpoch: number;
  projectSaveAsRequested: boolean;
  activeView: WorkspaceView;
  activeModal: QuickActionModalType;
  isPlaying: boolean;
  isRecording: boolean;
  loopEnabled: boolean;
  transportMode: TransportMode;
  bpm: number;
  automatedBpm?: number;
  elapsedSeconds?:number;
  tempoAutomation?:TempoAutomation;
  tempoMap?:TempoSegment[];
  timeSignature:TimeSignature;
  metronomeEnabled:boolean;
  globalStretch:boolean;
  tempoPast:TempoEdit[];
  tempoFuture:TempoEdit[];
  tempoGesture:TempoEdit|null;
  tempoUndoCount:number;
  tempoRedoCount:number;
  swing: number;
  currentBar: number;
  currentStep: number;
  loopStartBar: number;
  loopEndBar: number;
  quantumQuantizeActive: boolean;
  timeWarpRatio: number;

  masterVolumeDb: number;
  masterMuted: boolean;
  masterSolo: boolean;
  masterLoudnessTarget: number;
  mixerCompact: boolean;
  mixerShowInspector: boolean;
  selectedMixerChannelId: number;
  mixerChannels: MixerChannel[];

  playlistTracks: PlaylistTrack[];
  playlistClips: PlaylistClip[];
  playlistRevealClipId: string | null;
  playlistTool: 'draw' | 'paint' | 'slice' | 'mute' | 'select' | 'zoom';
  playlistZoom: number;
  selectedPickerCategory: string;

  stepRows: StepSequencerRow[];
  stepPatterns: StepPattern[];
  samplePlaybackWarning: string | null;
  legacyRackInSong: boolean;
  lowLightSource?: LowLightSource;
  selectedStepRowId: string;
  selectedMidiClipId?: string;
  stepFilterCategory: 'all' | 'drums' | 'synths' | 'audio';
  aiGrooveAssistant: boolean;
  stepGraphOpen: boolean;
  mutationSeed: number;

  pianoRollNotes: PianoRollNote[];
  pianoRollTool: 'draw' | 'paint' | 'erase' | 'mute' | 'slice' | 'select';
  pianoRollColor: string;
  pianoRollScaleLock: boolean;
  pianoRollSnap: string;
  pianoRollExpressionTab: 'velocity' | 'pan' | 'release' | 'pitchFine' | 'cutoff' | 'resonance';
  harmonizer3rd: number;
  harmonizer5th: number;
  harmonizer7th: number;
  strumAmount: number;
  humanizeAmount: number;
  morphContour: number[];

  aiAssets: AiAsset[];
  aiJob: AiJob;
  sunoStatus: SunoStatusState;
  lyriaStatus: LyriaStatusState;
  telemetry: TelemetryState;

  pitchKey?: Key;
  setProjectKey: (key:Key)=>void;
  activeProjectId: string | null;
  activeProjectName: string;
  savedProjects: SavedProjectRecord[];
  lastSavedAt: string | null;
  projectStorageError: string | null;

  setActiveView: (view: WorkspaceView) => void;
  setActiveModal: (modal: QuickActionModalType) => void;
  setIsPlaying: (playing: boolean) => void;
  toggleRecording: () => void;
  toggleLoop: () => void;
  setTransportMode: (mode: TransportMode) => void;
  setBpm: (bpm: number) => void;
  beginTempoGesture:()=>void;
  endTempoGesture:()=>void;
  cancelTempoGesture:()=>void;
  stretchClip:(id:string,lengthBars:number)=>void;
  resetClipStretch:(id:string)=>void;
  undoTempo:()=>void;
  redoTempo:()=>void;
  createTempoAutomation:()=>void;
  setTempoAutomation:(automation:TempoAutomation|undefined)=>void;
  setMetronomeEnabled:(enabled:boolean)=>void;
  setTimeSignature:(signature:TimeSignature)=>void;
  setGlobalStretch:(enabled:boolean)=>void;
  setClipStretchMode:(id:string,mode:StretchMode)=>void;
  fitClipTempo:(id:string,sourceBpm?:number)=>void;
  setSwing: (swing: number) => void;
  setCurrentBar: (bar: number) => void;
  setCurrentStep: (step: number) => void;
  toggleQuantumQuantize: () => void;
  setTimeWarpRatio: (ratio: number) => void;

  setPlaylistTool: (tool: DawState['playlistTool']) => void;
  setPlaylistZoom: (zoom: number) => void;
  setSelectedPickerCategory: (cat: string) => void;
  toggleTrackMute: (trackId: number) => void;
  toggleTrackSolo: (trackId: number) => void;
  addPlaylistClip: (clip: PlaylistClip) => void;
  movePlaylistClip: (clipId: string, trackId: number, startBar: number) => void;
  resizePlaylistClip: (clipId: string, lengthBars: number) => void;
  toggleClipMute: (clipId: string) => void;
  deletePlaylistClip: (clipId: string) => void;
  updateAutomationPoint: (trackId: number, pointIndex: number, point: AutomationPoint) => void;

  setMasterVolumeDb: (db: number) => void;
  toggleMasterMute: () => void;
  toggleMasterSolo: () => void;
  setMasterLoudnessTarget: (val: number) => void;
  setMixerCompact: (compact: boolean) => void;
  toggleMixerInspector: () => void;
  selectMixerChannel: (id: number) => void;
  setChannelVolumeDb: (id: number, db: number) => void;
  setChannelPan: (id: number, pan: number) => void;
  toggleChannelMute: (id: number) => void;
  toggleChannelSolo: (id: number) => void;
  setChannelSpatial: (id: number, coords: SpatialCoords) => void;
  updateChannelEqBand: (id: number, bandId: string, patch: Partial<EqBand>) => void;
  updateChannelCompressor: (id: number, patch: Partial<MixerChannel['compressor']>) => void;
  toggleChannelFxSlot: (id: number, slotIndex: number) => void;
  setChannelReverbWet: (id: number, wet: number) => void;
  setChannelDelayWet: (id: number, wet: number) => void;

  addRackSample: (assetId: string, name: string) => boolean;
  saveStepPattern: (name: string) => string | null;
  loadStepPattern: (id: string) => boolean;
  sendRackToPlaylist: (name: string) => { error?: string; bar?: number };
  replaceStepPattern: (id: string) => boolean;
  selectStepRow: (rowId: string) => void;
  setStepRowMixerInsert: (rowId:string, insert:number) => boolean;
  toggleStep: (rowId: string, stepIndex: number) => void;
  setStepVelocity: (rowId: string, stepIndex: number, velocity: number) => void;
  toggleStepRowMute: (rowId: string) => void;
  setStepRowVolume: (rowId: string, volume: number) => void;
  setStepRowPan: (rowId: string, pan: number) => void;
  setStepFilterCategory: (cat: DawState['stepFilterCategory']) => void;
  toggleAiGrooveAssistant: () => void;
  toggleStepGraphOpen: () => void;
  mutateSelectedRowGroove: (mode: 'vary' | 'syncopate' | 'roll') => void;

  setPianoRollTool: (tool: DawState['pianoRollTool']) => void;
  setPianoRollColor: (color: string) => void;
  togglePianoRollScaleLock: () => void;
  setPianoRollSnap: (snap: string) => void;
  setPianoRollExpressionTab: (tab: DawState['pianoRollExpressionTab']) => void;
  togglePianoRollNote: (pitch: number, startStep: number, durationSteps?: number, voice?: PianoRollNote['voice'], midiClipId?: string) => void;
  updatePianoRollNoteExpression: (noteId: string, field: DawState['pianoRollExpressionTab'], value: number) => void;
  setHarmonizerKnobs: (third: number, fifth: number, seventh: number) => void;
  setStrumAndHumanize: (strum: number, humanize: number) => void;
  applyMelodyMorph: (contour: number[]) => void;
  insertChordFromWheel: (chordIndex: number) => void;

  setSunoStatus: (patch: Partial<SunoStatusState>) => void;
  setLyriaStatus: (patch: Partial<LyriaStatusState>) => void;
  setAiJob: (patch: Partial<AiJob>) => void;
  addAiAsset: (asset: AiAsset) => void;
  setAiAssets: (assets: AiAsset[]) => void;
  commitAssetToPlaylist: (asset: AiAsset, trackId?: number, startBar?: number) => void;
  setTelemetry: (patch: Partial<TelemetryState>) => void;

  hydrateSavedProjects: () => void;
  saveCurrentProject: (name: string, saveAsNew?: boolean) => { ok: boolean; error?: string; project?: SavedProjectRecord };
  loadSavedProject: (id: string) => boolean;
  renameSavedProject: (id: string, newName: string) => { ok: boolean; error?: string };
  duplicateSavedProject: (id: string) => { ok: boolean; error?: string };
  deleteSavedProject: (id: string) => { ok: boolean; error?: string };
  createNewBlankProject: (name: string) => { ok: boolean; error?: string };
  resetToDemoProject: () => void;
  clearProjectStorageError: () => void;
}

const starter = createDemoArrangementSnapshot();

export const useDawStore = create<DawState>((set, get) => ({
  historyEpoch: 0,
  projectSaveAsRequested: false,
  activeView: 'playlist',
  activeModal: null,
  isPlaying: false,
  isRecording: false,
  loopEnabled: true,
  transportMode: 'song',
  bpm: starter.bpm,
  automatedBpm:undefined,elapsedSeconds:undefined,
  timeSignature:{...DEFAULT_TIME_SIGNATURE},
  metronomeEnabled:false,globalStretch:false,
  tempoPast:[],tempoFuture:[],tempoGesture:null,tempoUndoCount:0,tempoRedoCount:0,
  swing: 52,
  currentBar: starter.loopStartBar,
  currentStep: 0,
  loopStartBar: starter.loopStartBar,
  loopEndBar: starter.loopEndBar,
  quantumQuantizeActive: true,
  timeWarpRatio: 1.0,

  masterVolumeDb: 0.0,
  masterMuted: false,
  masterSolo: false,
  masterLoudnessTarget: 6.2,
  mixerCompact: false,
  mixerShowInspector: true,
  selectedMixerChannelId: 10,
  mixerChannels: starter.mixerChannels,

  playlistTracks: starter.playlistTracks,
  playlistClips: starter.playlistClips,
  playlistRevealClipId: null,
  playlistTool: 'draw',
  playlistZoom: 1,
  selectedPickerCategory: 'Patterns',

  stepRows: starter.stepRows,
  stepPatterns: [],
  samplePlaybackWarning: null,
  legacyRackInSong: false,
  lowLightSource: undefined,
  selectedStepRowId: 'row_kick',
  stepFilterCategory: 'all',
  aiGrooveAssistant: true,
  stepGraphOpen: true,
  mutationSeed: 1,

  pianoRollNotes: starter.pianoRollNotes,
  pianoRollTool: 'draw',
  pianoRollColor: '#18d8f0',
  pianoRollScaleLock: true,
  pianoRollSnap: '1/4 step',
  pianoRollExpressionTab: 'velocity',
  harmonizer3rd: 0.42,
  harmonizer5th: 0.35,
  harmonizer7th: 0.18,
  strumAmount: 0.25,
  humanizeAmount: 0.18,
  morphContour: [0.3, 0.45, 0.62, 0.78, 0.72, 0.55, 0.38],

  aiAssets: [],
  aiJob: {
    id: 'idle',
    engine: 'lyria',
    status: 'idle',
    prompt: '',
    progress: 0,
    message: 'Ready for Lyria 3 or Suno MCP generation.',
  },
  sunoStatus: {
    connected: false,
    endpoint: 'https://suno.com/mcp',
    hasAuth: false,
    tools: [],
    lastError: null,
    logs: [],
  },
  lyriaStatus: {
    configured: false,
    model: 'lyria-3-clip-preview',
    activeWeights: [
      { prompt: 'Quantum Reese Bass 138 BPM C Minor', weight: 0.8 },
      { prompt: 'Holo Arp Neon Pluck Synthesizer', weight: 0.55 },
      { prompt: 'Cyber Guitar Harmonic Distortion', weight: 0.35 },
      { prompt: 'Spatial Riser Atmospheric Tension', weight: 0.25 },
    ],
    streaming: false,
    lastError: null,
  },
  telemetry: {
    qpuLoad: 3.1,
    neuralLoad: 14,
    audioLatencyMs: 2.6,
    neuralSyncPct: 99.8,
    apiLatencyMs: null,
  },

  pitchKey:undefined,
  setProjectKey:key=>{
    if(!validKey(key))return;
    const s=get();
    const projects=s.savedProjects.map(p=>p.id===s.activeProjectId?{...p,snapshot:{...p.snapshot,pitchKey:key}}:p);
    if(s.activeProjectId){
      const persisted=persistProjectLibrary({activeProjectId:s.activeProjectId,projects});
      if(!persisted.ok){set({projectStorageError:persisted.error});return;}
    }
    set({pitchKey:key,savedProjects:projects});
  },
  activeProjectId: null,
  activeProjectName: STARTER_TITLE,
  savedProjects: [],
  lastSavedAt: null,
  projectStorageError: null,

  setActiveView: (view) => set({ activeView: view }),
  setActiveModal: (modal) => set({ activeModal: modal }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  toggleRecording: () => set((s) => ({ isRecording: !s.isRecording })),
  toggleLoop: () => set((s) => ({ loopEnabled: !s.loopEnabled })),
  setTransportMode: (transportMode) => set({ transportMode }),
  setBpm: (value) => {
    const bpm=clampBpm(value);if(bpm===undefined)return;
    set(s=>{
      if(s.bpm===bpm)return {};
      const clips=s.playlistClips.some(c=>c.type==='audio'&&c.sourceDurationSeconds===undefined)
        ?s.playlistClips.map(c=>c.sourceDurationSeconds===undefined?initClipTempo({...c,stretchMode:c.stretchMode??'none'},s.bpm):c):s.playlistClips;
      return historyPatch(s,{bpm,playlistClips:clips});
    });
  },
  beginTempoGesture:()=>set(s=>s.tempoGesture?{}:{tempoGesture:tempoEdit(s)}),
  endTempoGesture:()=>set(s=>{
    if(!s.tempoGesture)return {};
    if(sameTempo(s.tempoGesture,tempoEdit(s)))return {tempoGesture:null};
    const past=[...s.tempoPast.slice(-49),s.tempoGesture];
    return {tempoGesture:null,tempoPast:past,tempoFuture:[],tempoUndoCount:past.length,tempoRedoCount:0};
  }),
  undoTempo:()=>set(s=>{
    const edit=s.tempoPast.at(-1);if(!edit||s.tempoGesture)return {};
    const past=s.tempoPast.slice(0,-1),future=[...s.tempoFuture,tempoEdit(s)];
    return {...restoreTempo(s,edit),tempoPast:past,tempoFuture:future,tempoUndoCount:past.length,tempoRedoCount:future.length};
  }),
  redoTempo:()=>set(s=>{
    const edit=s.tempoFuture.at(-1);if(!edit||s.tempoGesture)return {};
    const future=s.tempoFuture.slice(0,-1),past=[...s.tempoPast,tempoEdit(s)];
    return {...restoreTempo(s,edit),tempoPast:past,tempoFuture:future,tempoUndoCount:past.length,tempoRedoCount:future.length};
  }),
  createTempoAutomation:()=>set(s=>{
    if(s.tempoAutomation)return {activeView:'playlist'};
    const min=Math.max(10,s.bpm-30),max=Math.min(522,s.bpm+30);
    const value=(s.bpm-min)/(max-min);
    return {...historyPatch(s,{tempoMap:undefined,tempoAutomation:{minBpm:min,maxBpm:max,
      points:[{tick:0,value},{tick:Math.round(barTick(5)),value}]}}),activeView:'playlist'};
  }),
  setTempoAutomation:(value)=>set(s=>{
    const a=validateTempoAutomation(value);
    if(value&&!a)return {};
    return historyPatch(s,{tempoAutomation:a,tempoMap:undefined,
      playlistClips:s.playlistClips.some(c=>c.type==='audio'&&c.sourceDurationSeconds===undefined)
        ?s.playlistClips.map(c=>c.sourceDurationSeconds===undefined?initClipTempo({...c,stretchMode:c.stretchMode??'none'},s.bpm):c):s.playlistClips});
  }),
  setMetronomeEnabled:(metronomeEnabled)=>set({metronomeEnabled}),
  setTimeSignature:(value)=>set(s=>{const timeSignature=validateTimeSignature(value);return timeSignature?historyPatch(s,{timeSignature}):{};}),
  setGlobalStretch:(globalStretch)=>set({globalStretch}),
  cancelTempoGesture:()=>set(s=>s.tempoGesture?{...restoreTempo(s,s.tempoGesture),tempoGesture:null}:{}),
  stretchClip:(id,lengthBars)=>set(s=>{
    const clip=s.playlistClips.find(c=>c.id===id);
    if(!clip)return {};
    const changed=stretchAudio(clip,s.bpm,lengthBars);
    return changed===clip?{}:historyPatch(s,{playlistClips:s.playlistClips.map(c=>c===clip?changed:c)});
  }),
  resetClipStretch:(id)=>set(s=>{
    if(!s.playlistClips.some(c=>c.id===id&&c.stretchReset))return {};
    return historyPatch(s,{playlistClips:s.playlistClips.map(c=>c.id===id?resetAudioStretch(c):c)});
  }),
  setClipStretchMode:(id,stretchMode)=>set(s=>historyPatch(s,{playlistClips:s.playlistClips.map(c=>
    c.type==='audio'&&c.id===id?{...initClipTempo(c,s.bpm),stretchMode}:c)})),
  fitClipTempo:(id,bpm)=>set(s=>historyPatch(s,{playlistClips:s.playlistClips.map(c=>
    c.type==='audio'&&c.id===id?fitAudio(c,getTempoMap(s),s.bpm,bpm):c)})),
  setSwing: (swing) => set({ swing: Math.max(0, Math.min(100, Math.round(swing))) }),
  setCurrentBar: (currentBar) => set({ currentBar: Math.max(1, Math.min(PRODUCTION_END_BAR, currentBar)) }),
  setCurrentStep: (currentStep) => set({ currentStep: ((currentStep % 32) + 32) % 32 }),
  toggleQuantumQuantize: () =>
    set((s) => {
      const next = !s.quantumQuantizeActive;
      const quantizedNotes = next
        ? s.pianoRollNotes.map((n) => ({ ...n, startStep: Math.round(n.startStep) }))
        : s.pianoRollNotes;
      return { quantumQuantizeActive: next, pianoRollNotes: quantizedNotes };
    }),
  setTimeWarpRatio: (ratio) => {
    if(!Number.isFinite(ratio)) return;
    const timeWarpRatio=Math.max(.5,Math.min(1.5,ratio));
    get().setBpm(Math.round(DAW_BRAND.defaultBpm*timeWarpRatio));
    set({timeWarpRatio});
  },

  setPlaylistTool: (playlistTool) => set({ playlistTool }),
  setPlaylistZoom: (playlistZoom) => set({ playlistZoom: Math.max(0.6, Math.min(2.4, playlistZoom)) }),
  setSelectedPickerCategory: (selectedPickerCategory) => set({ selectedPickerCategory }),
  toggleTrackMute: (trackId) =>
    set((s) => ({
      playlistTracks: s.playlistTracks.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)),
    })),
  toggleTrackSolo: (trackId) =>
    set((s) => ({
      playlistTracks: s.playlistTracks.map((t) => (t.id === trackId ? { ...t, solo: !t.solo } : t)),
    })),
  addPlaylistClip: (clip) => set((s) => ({ playlistClips: [...s.playlistClips, initClipTempo(clip,s.bpm)] })),
  movePlaylistClip: (clipId, trackId, startBar) =>
    set(s=>{
      const clip=s.playlistClips.find(c=>c.id===clipId),bar=Math.max(1,Math.round(startBar));
      if(!clip||clip.trackId===trackId&&clip.startBar===bar)return {};
      const source=s.playlistTracks.find(t=>t.id===clip.trackId)?.mixerInsert;
      const dest=s.playlistTracks.find(t=>t.id===trackId)?.mixerInsert;
      return {
        playlistClips:s.playlistClips.map(c=>c===clip?{...c,trackId,startBar:bar}:c),
        mixerChannels:s.mixerChannels.map(ch=>ch.id===source&&ch.jdRack?.some(d=>d.automation?.mix?.anchor?.clip===clipId)?
          {...ch,jdRack:ch.jdRack.map(d=>followClip(d,clipId,source===dest?barTick(bar):undefined))}:ch)
      };
    }),
  resizePlaylistClip: (clipId, lengthBars) =>
    set((s) => ({
      playlistClips: s.playlistClips.map((c) =>
        c.id === clipId ? { ...c, lengthBars: Math.max(1, Math.round(lengthBars)),
          ...(c.type==='audio'?{sourceDurationSeconds:sourceSeconds(c,s.bpm)*Math.max(1,Math.round(lengthBars))/c.lengthBars}:{}),
        } : c
      ),
    })),
  toggleClipMute: (clipId) =>
    set((s) => ({
      playlistClips: s.playlistClips.map((c) => (c.id === clipId ? { ...c, muted: !c.muted } : c)),
    })),
  deletePlaylistClip: (clipId) =>
    set(s=>({playlistClips:s.playlistClips.filter(c=>c.id!==clipId),
      mixerChannels:s.mixerChannels.map(ch=>ch.jdRack?.some(d=>d.automation?.mix?.anchor?.clip===clipId)?
        {...ch,jdRack:ch.jdRack.map(d=>followClip(d,clipId))}:ch)})),
  updateAutomationPoint: (trackId, pointIndex, point) =>
    set((s) => ({
      playlistTracks: s.playlistTracks.map((t) => {
        if (t.id !== trackId || !t.automationPoints) return t;
        const pts = [...t.automationPoints];
        pts[pointIndex] = {
          ...pts[pointIndex],
          bar: Math.max(1, Math.min(MAX_PRODUCTION_BARS, point.bar)),
          value: Math.max(0, Math.min(1, point.value)),
        };
        return { ...t, automationPoints: pts };
      }),
    })),

  setMasterVolumeDb: (db) => set({ masterVolumeDb: Math.max(-40, Math.min(10, db)) }),
  toggleMasterMute: () => set((s) => ({ masterMuted: !s.masterMuted })),
  toggleMasterSolo: () => set((s) => ({ masterSolo: !s.masterSolo })),
  setMasterLoudnessTarget: (val) => set({ masterLoudnessTarget: Math.max(0, Math.min(8, val)) }),
  setMixerCompact: (mixerCompact) => set({ mixerCompact }),
  toggleMixerInspector: () => set((s) => ({ mixerShowInspector: !s.mixerShowInspector })),
  selectMixerChannel: (id) => set({ selectedMixerChannelId: id }),
  setChannelVolumeDb: (id, db) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) =>
        ch.id === id ? { ...ch, volumeDb: Math.max(-40, Math.min(10, db)) } : ch
      ),
    })),
  setChannelPan: (id, pan) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) =>
        ch.id === id ? { ...ch, pan: Math.max(-1, Math.min(1, pan)) } : ch
      ),
    })),
  toggleChannelMute: (id) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) => (ch.id === id ? { ...ch, muted: !ch.muted } : ch)),
    })),
  toggleChannelSolo: (id) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) => (ch.id === id ? { ...ch, solo: !ch.solo } : ch)),
    })),
  setChannelSpatial: (id, coords) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) => (ch.id === id ? { ...ch, spatial: coords } : ch)),
    })),
  updateChannelEqBand: (id, bandId, patch) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) =>
        ch.id === id
          ? {
              ...ch,
              eqBands: ch.eqBands.map((b) => (b.id === bandId ? { ...b, ...patch } : b)),
            }
          : ch
      ),
    })),
  updateChannelCompressor: (id, patch) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) =>
        ch.id === id ? { ...ch, compressor: { ...ch.compressor, ...patch } } : ch
      ),
    })),
  toggleChannelFxSlot: (id, slotIndex) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) =>
        ch.id === id
          ? {
              ...ch,
              fxSlots: ch.fxSlots.map((slot) =>
                slot.slotIndex === slotIndex ? { ...slot, enabled: !slot.enabled } : slot
              ),
            }
          : ch
      ),
    })),
  setChannelReverbWet: (id, wet) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) =>
        ch.id === id ? { ...ch, reverbWet: Math.max(0, Math.min(1, wet)) } : ch
      ),
    })),
  setChannelDelayWet: (id, wet) =>
    set((s) => ({
      mixerChannels: s.mixerChannels.map((ch) =>
        ch.id === id ? { ...ch, delayWet: Math.max(0, Math.min(1, wet)) } : ch
      ),
    })),
  addRackSample: (assetId, name) => {
    const { stepRows } = get();
    if (stepRows.filter((row) => row.category === 'audio').length >= 16) return false;
    const id = `row_${assetId}`;
    const row: StepSequencerRow = {
      id,
      name,
      shortName: name.slice(0, 12),
      color: '#18d8f0',
      category: 'audio',
      mixerInsert: 18,
      muted: false, volume: 0.8, pan: 0,
      icon: 'audio', synthType: 'vocalSlice',
      steps: Array(32).fill(false), velocities: Array(32).fill(0.8), pitches: Array(32).fill(0),
      audioAssetId: assetId,
    };
    set({ stepRows: [...stepRows, row], selectedStepRowId: id, stepFilterCategory: 'all',selectedMixerChannelId:row.mixerInsert });
    return true;
  },
  saveStepPattern: (rawName) => {
    const { stepRows, stepPatterns } = get();
    const name = rawName.trim();
    if (!name || name.length > 40) return 'Enter a pattern name of 1 to 40 characters.';
    if (stepPatterns.length >= MAX_STEP_PATTERNS) return 'This project has reached its pattern limit.';
    if (!stepRows.some((row) => !row.muted && row.steps.some(Boolean))) return 'Turn on a step in an unmuted row first.';
    set({ stepPatterns: [...stepPatterns, { id: crypto.randomUUID(), name, rows: copyStepRows(stepRows) }] });
    return null;
  },
  loadStepPattern: (id) => {
    const pattern = get().stepPatterns.find((item) => item.id === id);
    if (!pattern) return false;
    const rows = copyStepRows(pattern.rows);
    set({ stepRows: rows, selectedStepRowId: rows[0]?.id ?? '', stepFilterCategory: 'all', ...(rows[0]?{selectedMixerChannelId:rows[0].mixerInsert}:{}) });
    return true;
  },
  replaceStepPattern: (id) => {
    const s = get();
    if (!s.stepPatterns.some(p => p.id === id)) return false;
    set({ stepPatterns: s.stepPatterns.map(p => p.id === id ? { ...p, rows: copyStepRows(s.stepRows) } : p) });
    return true;
  },
  sendRackToPlaylist: (rawName) => {
    const s = get();
    if (!s.stepRows.some(row => !row.muted && row.steps.some(Boolean)))
      return { error: 'Turn on a step in an unmuted row first.' };
    const track = s.playlistTracks.find(t => !t.isAutomation && t.category === 'drums' && !t.muted) ??
      s.playlistTracks.find(t => !t.isAutomation && !t.muted);
    if (!track) return { error: 'No unmuted Playlist track is available.' };
    let bar = s.transportMode === 'pat' ? Math.max(1, s.loopStartBar) : Math.max(1, Math.floor(s.currentBar));
    const lengthBars = 2;
    while (bar <= PRODUCTION_END_BAR-lengthBars && s.playlistClips.some(c => c.trackId === track.id &&
      c.startBar < bar + lengthBars && c.startBar + c.lengthBars > bar)) bar++;
    if (bar > PRODUCTION_END_BAR-lengthBars) return { error: 'No two-bar slot is available from the playhead on this track.' };
    const name = rawName.trim();
    if (name.length > 40) return { error: 'Use a pattern name of 40 characters or fewer.' };
    const existing = s.stepPatterns.find(p => (!name || p.name === name) &&
      JSON.stringify(p.rows) === JSON.stringify(s.stepRows));
    if (!existing && s.stepPatterns.length >= MAX_STEP_PATTERNS) return { error: 'This project has reached its pattern limit.' };
    const pattern = existing ?? { id: crypto.randomUUID(), name: name || 'Rack Pattern ' + (s.stepPatterns.length + 1), rows: copyStepRows(s.stepRows) };
    const clip: PlaylistClip = { id: crypto.randomUUID(), type: 'pattern', patternId: pattern.id,
      name: pattern.name, color: track.color, trackId: track.id, startBar: bar, lengthBars };
    set({
      stepPatterns: existing ? s.stepPatterns : [...s.stepPatterns, pattern],
      playlistClips: [...s.playlistClips, clip], playlistRevealClipId: clip.id,
      loopStartBar: Math.min(s.loopStartBar, bar), loopEndBar: Math.max(s.loopEndBar, bar + lengthBars),
      activeView: 'playlist', transportMode: 'song', currentBar: bar, currentStep: 0,
    });
    return { bar };
  },
  selectStepRow: (rowId) => set((s)=>{
    const row=s.stepRows.find(r=>r.id===rowId);
    return {selectedStepRowId:rowId,...(row&&s.mixerChannels.some(c=>c.id===row.mixerInsert)?{selectedMixerChannelId:row.mixerInsert}:{})};
  }),
  setStepRowMixerInsert:(rowId,insert)=>{
    const state=get();
    if(state.isPlaying||state.isRecording||!state.stepRows.some(r=>r.id===rowId)||!state.mixerChannels.some(c=>c.id===insert&&insert>0))return false;
    const reroute=(rows:StepSequencerRow[])=>rows.map(r=>r.id===rowId?{...r,mixerInsert:insert}:r);
    set({stepRows:reroute(state.stepRows),
      // Pattern copies reference a stable instrument row ID. Routing is an
      // instrument property, not a pattern property: change only that ID.
      stepPatterns:state.stepPatterns.map(p=>p.rows.some(r=>r.id===rowId)?{...p,rows:reroute(p.rows)}:p),
      selectedMixerChannelId:insert});
    return true;
  },
  toggleStep: (rowId, stepIndex) =>
    set((s) => ({
      stepRows: s.stepRows.map((row) => {
        if (row.id !== rowId) return row;
        const steps = [...row.steps];
        const velocities = [...row.velocities];
        steps[stepIndex] = !steps[stepIndex];
        if (steps[stepIndex] && velocities[stepIndex] < 0.35) {
          velocities[stepIndex] = 0.82;
        }
        return { ...row, steps, velocities };
      }),
    })),
  setStepVelocity: (rowId, stepIndex, velocity) =>
    set((s) => ({
      stepRows: s.stepRows.map((row) => {
        if (row.id !== rowId) return row;
        const velocities = [...row.velocities];
        const steps = [...row.steps];
        velocities[stepIndex] = Math.max(0.05, Math.min(1, velocity));
        if (velocity > 0.12) steps[stepIndex] = true;
        return { ...row, steps, velocities };
      }),
    })),
  toggleStepRowMute: (rowId) =>
    set((s) => ({
      stepRows: s.stepRows.map((r) => (r.id === rowId ? { ...r, muted: !r.muted } : r)),
    })),
  setStepRowVolume: (rowId, volume) =>
    set((s) => ({
      stepRows: s.stepRows.map((r) =>
        r.id === rowId ? { ...r, volume: Math.max(0, Math.min(1, volume)) } : r
      ),
    })),
  setStepRowPan: (rowId, pan) =>
    set((s) => ({
      stepRows: s.stepRows.map((r) =>
        r.id === rowId ? { ...r, pan: Math.max(-1, Math.min(1, pan)) } : r
      ),
    })),
  setStepFilterCategory: (stepFilterCategory) => set({ stepFilterCategory }),
  toggleAiGrooveAssistant: () => set((s) => ({ aiGrooveAssistant: !s.aiGrooveAssistant })),
  toggleStepGraphOpen: () => set((s) => ({ stepGraphOpen: !s.stepGraphOpen })),
  mutateSelectedRowGroove: (mode) =>
    set((s) => {
      const nextSeed = s.mutationSeed + 1;
      return {
        mutationSeed: nextSeed,
        stepRows: s.stepRows.map((r) =>
          r.id === s.selectedStepRowId ? applyGrooveMutation(r, mode, nextSeed) : r
        ),
      };
    }),

  setPianoRollTool: (pianoRollTool) => set({ pianoRollTool }),
  setPianoRollColor: (pianoRollColor) => set({ pianoRollColor }),
  togglePianoRollScaleLock: () => set((s) => ({ pianoRollScaleLock: !s.pianoRollScaleLock })),
  setPianoRollSnap: (pianoRollSnap) => set({ pianoRollSnap }),
  setPianoRollExpressionTab: (pianoRollExpressionTab) => set({ pianoRollExpressionTab }),
  togglePianoRollNote: (rawPitch, startStep, durationSteps = 2, voice, midiClipId) =>
    set((s) => {
      const key=s.pitchKey
      const pitch = s.pianoRollScaleLock && !midiClipId ? key&&validKey(key)?nearest(rawPitch,key):snapPitchToScale(rawPitch) : rawPitch;
      const existing = s.pianoRollNotes.find(
        (n) => n.midiClipId === midiClipId && n.pitch === pitch && startStep >= n.startStep && startStep < n.startStep + n.durationSteps
      );
      if (existing) {
        if (s.pianoRollTool === 'mute') {
          return {
            pianoRollNotes: s.pianoRollNotes.map((n) =>
              n.id === existing.id ? { ...n, muted: !n.muted } : n
            ),
          };
        }
        return {
          pianoRollNotes: s.pianoRollNotes.filter((n) => n.id !== existing.id),
        };
      }
      if (s.pianoRollTool === 'erase') return s;
      const newNote: PianoRollNote = {
        id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pitch,
        startStep,
        durationSteps,
        velocity: 0.84,
        pan: 0,
        release: 0.55,
        pitchFine: 0,
        cutoff: 0.82,
        resonance: 0.4,
        color: s.pianoRollColor,
        midiClipId,
        voice: voice ?? (s.playlistClips.some(clip => clip.pianoRoll) ? 'keys' : undefined),
      };
      return { pianoRollNotes: [...s.pianoRollNotes, newNote] };
    }),
  updatePianoRollNoteExpression: (noteId, field, value) =>
    set((s) => ({
      pianoRollNotes: s.pianoRollNotes.map((n) => (n.id === noteId ? { ...n, [field]: value } : n)),
    })),
  setHarmonizerKnobs: (third, fifth, seventh) =>
    set((s) => ({
      harmonizer3rd: third,
      harmonizer5th: fifth,
      harmonizer7th: seventh,
      pianoRollNotes: applyHarmonicVoices(s.pianoRollNotes, third, fifth, seventh),
    })),
  setStrumAndHumanize: (strum, humanize) =>
    set((s) => ({
      strumAmount: strum,
      humanizeAmount: humanize,
      pianoRollNotes: s.pianoRollNotes.map((n, i) => ({
        ...n,
        velocity: Math.max(0.35, Math.min(1, n.velocity + Math.sin(i * 2.1) * 0.08 * humanize)),
      })),
    })),
  applyMelodyMorph: (contour) =>
    set((s) => {
      const morphed = s.pianoRollNotes.map((n) => {
        if (n.pitch < 72 || n.muted) return n;
        const idx = Math.min(contour.length - 1, Math.floor((n.startStep / 64) * contour.length));
        const shift = Math.round((contour[idx] - 0.5) * 10);
        const target = Math.max(72, Math.min(94, n.pitch + shift));
        return {
          ...n,
          pitch: s.pianoRollScaleLock ? snapPitchToScale(target) : target,
        };
      });
      return { morphContour: contour, pianoRollNotes: morphed };
    }),
  insertChordFromWheel: (chordIndex) => {
    const chord = HARMONIC_WHEEL_CHORDS[chordIndex % HARMONIC_WHEEL_CHORDS.length];
    const state = get();
    const usedStarts = new Set(state.pianoRollNotes.filter((n) => n.chordLabel).map((n) => n.startStep));
    let targetStep = 26;
    for (const candidate of [26, 42, 50, 8, 18, 34]) {
      if (!usedStarts.has(candidate)) {
        targetStep = candidate;
        break;
      }
    }
    const newChordNotes = buildChordNotes(chord, targetStep, 6, 0.8);
    set((s) => ({ pianoRollNotes: [...s.pianoRollNotes, ...newChordNotes] }));
  },

  setSunoStatus: (patch) => set((s) => ({ sunoStatus: { ...s.sunoStatus, ...patch } })),
  setLyriaStatus: (patch) => set((s) => ({ lyriaStatus: { ...s.lyriaStatus, ...patch } })),
  setAiJob: (patch) => set((s) => ({ aiJob: { ...s.aiJob, ...patch } })),
  addAiAsset: (asset) => set((s) => ({ aiAssets: [asset, ...s.aiAssets.filter((a) => a.id !== asset.id)] })),
  setAiAssets: (aiAssets) => set({ aiAssets }),
  commitAssetToPlaylist: (asset, trackId = 18, startBar) =>
    set((s) => {
      const targetBar = startBar ?? Math.max(1, Math.floor(s.currentBar));
      const clip: PlaylistClip = {
        id: `ai_clip_${asset.id}_${Date.now()}`,
        trackId,
        name: asset.name,
        startBar: targetBar,
        lengthBars: Math.max(4, Math.min(16, Math.round((asset.durationSec * s.bpm) / 240))),
        color: asset.engine === 'suno' ? '#9b51ff' : '#18d8f0',
        type: 'audio',
        audioAssetId: asset.id,
        waveformPeaks: asset.peaks,
      };
      return { playlistClips: [...s.playlistClips, clip] };
    }),
  setTelemetry: (patch) => set((s) => ({ telemetry: { ...s.telemetry, ...patch } })),

  hydrateSavedProjects: () => {
    const library = loadProjectLibrary();
    const active = library.activeProjectId
      ? library.projects.find((p) => p.id === library.activeProjectId)
      : undefined;

    if (active) {
      const snap = cloneSnapshot(active.snapshot);
      set({
        savedProjects: library.projects,
        activeProjectId: active.id,
        activeProjectName: active.name,
        lastSavedAt: active.updatedAt,
        projectStorageError: null,
        isPlaying: false,
        currentBar: snap.loopStartBar,
        currentStep: 0,
        historyEpoch: get().historyEpoch + 1,
        ...tempoState(snap),
        pitchKey:snap.pitchKey,
        swing: snap.swing,
        loopEnabled: snap.loopEnabled,
        loopStartBar: snap.loopStartBar,
        loopEndBar: snap.loopEndBar,
        transportMode: snap.transportMode,
        quantumQuantizeActive: snap.quantumQuantizeActive,
        timeWarpRatio: snap.timeWarpRatio,
        masterVolumeDb: snap.masterVolumeDb,
        masterMuted: snap.masterMuted,
        masterSolo: snap.masterSolo,
        masterLoudnessTarget: snap.masterLoudnessTarget,
        mixerChannels: snap.mixerChannels,
        playlistTracks: snap.playlistTracks,
        playlistClips: snap.playlistClips,
        stepRows: snap.stepRows,
        stepPatterns: snap.stepPatterns ?? [],
        legacyRackInSong: snap.legacyRackInSong ?? true,
        lowLightSource: snap.lowLightSource,
        selectedStepRowId: snap.selectedStepRowId,
        pianoRollNotes: snap.pianoRollNotes,
        pianoRollScaleLock: snap.pianoRollScaleLock,
        pianoRollSnap: snap.pianoRollSnap,
        harmonizer3rd: snap.harmonizer3rd,
        harmonizer5th: snap.harmonizer5th,
        harmonizer7th: snap.harmonizer7th,
        strumAmount: snap.strumAmount,
        humanizeAmount: snap.humanizeAmount,
        morphContour: snap.morphContour,
      });
    } else {
      set({
        savedProjects: library.projects,
        activeProjectId: null,
        pitchKey:undefined,
        projectStorageError: null,
      });
    }
  },

  saveCurrentProject: (name, saveAsNew = false) => {
    const s = get();
    const snapshot: DawProjectSnapshot = {
      version: 1,
      bpm: s.bpm,
      tempoAutomation:s.tempoAutomation,
      tempoMap:getTempoMap(s).toJSON(),
      timeSignature:s.timeSignature,
      metronomeEnabled:s.metronomeEnabled,
      swing: s.swing,
      loopEnabled: s.loopEnabled,
      loopStartBar: s.loopStartBar,
      loopEndBar: s.loopEndBar,
      transportMode: s.transportMode,
      quantumQuantizeActive: s.quantumQuantizeActive,
      timeWarpRatio: s.timeWarpRatio,
      masterVolumeDb: s.masterVolumeDb,
      masterMuted: s.masterMuted,
      masterSolo: s.masterSolo,
      masterLoudnessTarget: s.masterLoudnessTarget,
      mixerChannels: s.mixerChannels,
      playlistTracks: s.playlistTracks,
      playlistClips: s.playlistClips,
      stepRows: s.stepRows,
      stepPatterns: s.stepPatterns,
      legacyRackInSong: s.legacyRackInSong,
      lowLightSource: s.lowLightSource,
      pitchKey:s.pitchKey,
      vocalSessionId: saveAsNew ? undefined : s.savedProjects.find(p => p.id === s.activeProjectId)?.snapshot.vocalSessionId,
      selectedStepRowId: s.selectedStepRowId,
      pianoRollNotes: s.pianoRollNotes,
      pianoRollScaleLock: s.pianoRollScaleLock,
      pianoRollSnap: s.pianoRollSnap,
      harmonizer3rd: s.harmonizer3rd,
      harmonizer5th: s.harmonizer5th,
      harmonizer7th: s.harmonizer7th,
      strumAmount: s.strumAmount,
      humanizeAmount: s.humanizeAmount,
      morphContour: s.morphContour,
    };

    const res = saveProjectToLibrary(
      { activeProjectId: s.activeProjectId, projects: s.savedProjects },
      {
        id: saveAsNew ? null : s.activeProjectId,
        name,
        snapshot,
        saveAsNew,
      }
    );

    if (!res.ok || !res.project) {
      set({ projectStorageError: res.error ?? 'Failed to save project.' });
      return { ok: false, error: res.error };
    }

    set({
      savedProjects: res.library.projects,
      activeProjectId: res.project.id,
      activeProjectName: res.project.name,
      lastSavedAt: res.project.updatedAt,
      projectStorageError: null,
    });
    return { ok: true, project: res.project };
  },

  loadSavedProject: (id) => {
    const s = get();
    const record = s.savedProjects.find((p) => p.id === id);
    if (!record) return false;

    const snap = cloneSnapshot(record.snapshot);
    const updatedLib = setActiveProjectInLibrary(
      { activeProjectId: s.activeProjectId, projects: s.savedProjects },
      record.id
    );

    set({
      savedProjects: updatedLib.projects,
      activeProjectId: record.id,
      activeProjectName: record.name,
      lastSavedAt: record.updatedAt,
      projectStorageError: null,
      isPlaying: false,
      currentBar: snap.loopStartBar,
      currentStep: 0,
      historyEpoch: s.historyEpoch + 1,
      ...tempoState(snap),
        pitchKey:snap.pitchKey,
      swing: snap.swing,
      loopEnabled: snap.loopEnabled,
      loopStartBar: snap.loopStartBar,
      loopEndBar: snap.loopEndBar,
      transportMode: snap.transportMode,
      quantumQuantizeActive: snap.quantumQuantizeActive,
      timeWarpRatio: snap.timeWarpRatio,
      masterVolumeDb: snap.masterVolumeDb,
      masterMuted: snap.masterMuted,
      masterSolo: snap.masterSolo,
      masterLoudnessTarget: snap.masterLoudnessTarget,
      mixerChannels: snap.mixerChannels,
      playlistTracks: snap.playlistTracks,
      playlistClips: snap.playlistClips,
      stepRows: snap.stepRows,
      stepPatterns: snap.stepPatterns ?? [],
      legacyRackInSong: snap.legacyRackInSong ?? true,
      lowLightSource: snap.lowLightSource,
      selectedStepRowId: snap.selectedStepRowId,
      pianoRollNotes: snap.pianoRollNotes,
      pianoRollScaleLock: snap.pianoRollScaleLock,
      pianoRollSnap: snap.pianoRollSnap,
      harmonizer3rd: snap.harmonizer3rd,
      harmonizer5th: snap.harmonizer5th,
      harmonizer7th: snap.harmonizer7th,
      strumAmount: snap.strumAmount,
      humanizeAmount: snap.humanizeAmount,
      morphContour: snap.morphContour,
    });
    return true;
  },

  renameSavedProject: (id, newName) => {
    const s = get();
    const res = renameProjectInLibrary(
      { activeProjectId: s.activeProjectId, projects: s.savedProjects },
      id,
      newName
    );
    if (!res.ok || !res.project) {
      set({ projectStorageError: res.error ?? 'Failed to rename project.' });
      return { ok: false, error: res.error };
    }
    set({
      savedProjects: res.library.projects,
      activeProjectName: s.activeProjectId === id ? res.project.name : s.activeProjectName,
      lastSavedAt: s.activeProjectId === id ? res.project.updatedAt : s.lastSavedAt,
      projectStorageError: null,
    });
    return { ok: true };
  },

  duplicateSavedProject: (id) => {
    const s = get();
    const res = duplicateProjectInLibrary(
      { activeProjectId: s.activeProjectId, projects: s.savedProjects },
      id
    );
    if (!res.ok || !res.project) {
      set({ projectStorageError: res.error ?? 'Failed to duplicate project.' });
      return { ok: false, error: res.error };
    }
    set({
      savedProjects: res.library.projects,
      projectStorageError: null,
    });
    return { ok: true };
  },

  deleteSavedProject: (id) => {
    const s = get();
    const res = deleteProjectFromLibrary(
      { activeProjectId: s.activeProjectId, projects: s.savedProjects },
      id
    );
    if (!res.ok) {
      set({ projectStorageError: res.error ?? 'Failed to delete project.' });
      return { ok: false, error: res.error };
    }
    set({
      savedProjects: res.library.projects,
      activeProjectId: res.library.activeProjectId,
      pitchKey:s.activeProjectId===id?undefined:s.pitchKey,
      lastSavedAt: s.activeProjectId === id ? null : s.lastSavedAt,
      projectStorageError: null,
    });
    return { ok: true };
  },

  createNewBlankProject: (name) => {
    const s = get();
    const blank = createBlankArrangementSnapshot();
    const res = saveProjectToLibrary(
      { activeProjectId: s.activeProjectId, projects: s.savedProjects },
      { name, snapshot: blank, saveAsNew: true }
    );
    if (!res.ok || !res.project) {
      set({ projectStorageError: res.error ?? 'Failed to create blank arrangement.' });
      return { ok: false, error: res.error };
    }
    set({
      savedProjects: res.library.projects,
      activeProjectId: res.project.id,
      activeProjectName: res.project.name,
      lastSavedAt: res.project.updatedAt,
      projectStorageError: null,
      isPlaying: false,
      currentBar: 1,
      currentStep: 0,
      historyEpoch: s.historyEpoch + 1,
      ...tempoState(blank),
      pitchKey:blank.pitchKey,
      swing: blank.swing,
      loopEnabled: blank.loopEnabled,
      loopStartBar: blank.loopStartBar,
      loopEndBar: blank.loopEndBar,
      transportMode: blank.transportMode,
      quantumQuantizeActive: blank.quantumQuantizeActive,
      timeWarpRatio: blank.timeWarpRatio,
      masterVolumeDb: blank.masterVolumeDb,
      masterMuted: blank.masterMuted,
      masterSolo: blank.masterSolo,
      masterLoudnessTarget: blank.masterLoudnessTarget,
      mixerChannels: blank.mixerChannels,
      playlistTracks: blank.playlistTracks,
      playlistClips: blank.playlistClips,
      stepRows: blank.stepRows,
      stepPatterns: blank.stepPatterns ?? [],
      legacyRackInSong: blank.legacyRackInSong ?? true,
      lowLightSource: blank.lowLightSource,
      selectedStepRowId: blank.selectedStepRowId,
      pianoRollNotes: blank.pianoRollNotes,
      pianoRollScaleLock: blank.pianoRollScaleLock,
      pianoRollSnap: blank.pianoRollSnap,
      harmonizer3rd: blank.harmonizer3rd,
      harmonizer5th: blank.harmonizer5th,
      harmonizer7th: blank.harmonizer7th,
      strumAmount: blank.strumAmount,
      humanizeAmount: blank.humanizeAmount,
      morphContour: blank.morphContour,
    });
    return { ok: true };
  },

  resetToDemoProject: () => {
    const s = get();
    const demo = createDemoArrangementSnapshot();
    setActiveProjectInLibrary({ activeProjectId: s.activeProjectId, projects: s.savedProjects }, null);
    set({
      activeProjectId: null,
      activeProjectName: STARTER_TITLE,
      lastSavedAt: null,
      projectStorageError: null,
      isPlaying: false,
      currentBar: demo.loopStartBar,
      currentStep: 0,
      historyEpoch: s.historyEpoch + 1,
      ...tempoState(demo),
      pitchKey:demo.pitchKey,
      swing: demo.swing,
      loopEnabled: demo.loopEnabled,
      loopStartBar: demo.loopStartBar,
      loopEndBar: demo.loopEndBar,
      transportMode: demo.transportMode,
      quantumQuantizeActive: demo.quantumQuantizeActive,
      timeWarpRatio: demo.timeWarpRatio,
      masterVolumeDb: demo.masterVolumeDb,
      masterMuted: demo.masterMuted,
      masterSolo: demo.masterSolo,
      masterLoudnessTarget: demo.masterLoudnessTarget,
      mixerChannels: demo.mixerChannels,
      playlistTracks: demo.playlistTracks,
      playlistClips: demo.playlistClips,
      stepRows: demo.stepRows,
      stepPatterns: demo.stepPatterns ?? [],
      legacyRackInSong: demo.legacyRackInSong ?? true,
      lowLightSource: demo.lowLightSource,
      selectedStepRowId: demo.selectedStepRowId,
      pianoRollNotes: demo.pianoRollNotes,
      pianoRollScaleLock: demo.pianoRollScaleLock,
      pianoRollSnap: demo.pianoRollSnap,
      harmonizer3rd: demo.harmonizer3rd,
      harmonizer5th: demo.harmonizer5th,
      harmonizer7th: demo.harmonizer7th,
      strumAmount: demo.strumAmount,
      humanizeAmount: demo.humanizeAmount,
      morphContour: demo.morphContour,
    });
  },

  clearProjectStorageError: () => set({ projectStorageError: null }),
}));
