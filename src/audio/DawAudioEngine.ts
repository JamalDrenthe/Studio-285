import { STARTER_ASSET_ID, STARTER_AUDIO_URL } from '../data/starterBeat';
import { useDawStore } from '../store/useDawStore';
import type { LowLightSource, MixerChannel, PlaylistClip } from '../types/daw';
import { canUsePrivateMidiSample, fetchPrivateMidiSample } from '../firebase/studioCloud';
import type { PianoRollNote, StepSequencerRow } from '../types/daw';
import { MAX_RACK_SAMPLE_BYTES, MAX_RACK_SAMPLE_SECONDS, readRackSample, writeRackSample } from './localRackSamples';

const PLAYLIST_SAMPLE_PREFIX = 'playlist:';
const MAX_PLAYLIST_SAMPLE_BYTES = 64 * 1024 * 1024;
const MAX_PLAYLIST_SAMPLE_SECONDS = 230;
import { encodeStereoWav } from './wavExport';
import { getPatternHits } from '../utils/stepPatterns';
import { dbToGain, evaluateAutomationCurve, stepTimeWithSwing } from '../utils/musicTheory';
import {
  createImpulseResponse,
  createNoiseBuffer,
  triggerDrumVoice,
  triggerSynthVoice,
} from './synthVoices';

type DawState = ReturnType<typeof useDawStore.getState>;

export function lowLightClipInSource(clip: PlaylistClip, source?: LowLightSource) {
  if (clip.lowLightOriginal) return source === 'original' || source === 'both';
  if (source === 'original' && clip.type === 'pattern') return false;
  return true;
}

// Leave room for coherent peaks when the two versions play in parallel.
function playbackMasterGain(state: DawState) {
  const overlapTrimDb = state.lowLightSource === 'both' && state.transportMode === 'song' ? 6 : 0;
  return state.masterMuted ? 0 : dbToGain(state.masterVolumeDb - overlapTrimDb);
}

interface ChannelNodes {
  input: GainNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  panner3d: PannerNode;
  stereoPan: StereoPannerNode;
  fader: GainNode;
  reverbSend: GainNode;
  delaySend: GainNode;
  analyser: AnalyserNode;
  dataArray: Float32Array<ArrayBuffer>;
}

class DawAudioEngine {
  private ctx: BaseAudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private masterAnalyserL: AnalyserNode | null = null;
  private masterAnalyserR: AnalyserNode | null = null;
  private masterFftAnalyser: AnalyserNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;

  private reverbConvolver: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayReturn: GainNode | null = null;

  private channels = new Map<number, ChannelNodes>();
  private decodedAssets = new Map<string, AudioBuffer>();
  private rackDecoded = new Map<string, AudioBuffer>();
  private playbackSession = 0;
  private activeBufferSources = new Set<AudioBufferSourceNode>();
  private playlistGates = new Map<AudioBufferSourceNode, {
    clipId: string; trackId: number; gate: GainNode; audible: boolean;
  }>();

  private midiGates = new Map<string,{trackId:number;node:GainNode;audible:boolean}>();
  private schedulerTimer: number | null = null;
  private nextStepTime = 0;
  private currentSixteenth = 0;
  private resumeActiveClips = false;
  private lastPlayedClipTriggers = new Set<string>();
  private noiseBuffer: AudioBuffer | null = null;

  public channelLevels = new Float32Array(21);
  private peakTap: AudioWorkletNode | null = null;
  private readingAt = -Infinity;
  private readonly timeL = new Float32Array(256);
  private readonly timeR = new Float32Array(256);
  private readonly fftData = new Uint8Array(128);
  public meterMode: 'AudioWorklet' | 'Analyser' = 'Analyser';
  public masterClipping = false;
  public masterLevelL = 0;
  public masterLevelR = 0;
  public masterWaveform = new Float32Array(128);
  public masterWaveformR = new Float32Array(128);
  public masterSpectrum = new Uint8Array(64);
  public channelGainReduction = new Float32Array(21);

  public init(): AudioContext {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void (this.ctx as AudioContext).resume();
      }
      return this.ctx as AudioContext;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    const state = useDawStore.getState();
    this.buildGraph(ctx, state, true);
    const latencyMs = ((ctx.baseLatency ?? 0.005) + (ctx.outputLatency ?? 0)) * 1000;
    state.setTelemetry({ audioLatencyMs: Number(Math.max(0.4, latencyMs).toFixed(2)) });
    return ctx;
  }

  private buildGraph(ctx: BaseAudioContext, state: DawState, realtime: boolean): void {
    this.ctx = ctx;
    this.noiseBuffer = createNoiseBuffer(ctx, 2.0);

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 18000;
    this.masterFilter.Q.value = 1.2;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = playbackMasterGain(state);

    this.masterLimiter = ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -2.0;
    this.masterLimiter.knee.value = 4;
    this.masterLimiter.ratio.value = 12;
    this.masterLimiter.attack.value = 0.002;
    this.masterLimiter.release.value = 0.08;

    const splitter = ctx.createChannelSplitter(2);
    this.masterAnalyserL = ctx.createAnalyser();
    this.masterAnalyserL.fftSize = 256;
    this.masterAnalyserR = ctx.createAnalyser();
    this.masterAnalyserR.fftSize = 256;

    this.masterFftAnalyser = ctx.createAnalyser();
    this.masterFftAnalyser.fftSize = 256;
    this.masterFftAnalyser.smoothingTimeConstant = 0.78;

    this.masterFilter.connect(this.masterGain);
    this.masterGain.connect(this.masterLimiter);
    this.masterLimiter.connect(this.masterFftAnalyser);
    this.masterLimiter.connect(splitter);
    splitter.connect(this.masterAnalyserL, 0);
    splitter.connect(this.masterAnalyserR, 1);
    this.masterFftAnalyser.connect(ctx.destination);
    if (realtime) void this.attachPeakTap(ctx as AudioContext, this.masterLimiter);

    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = createImpulseResponse(ctx, 2.4, 2.8);
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0.42;
    this.reverbConvolver.connect(this.reverbReturn);
    this.reverbReturn.connect(this.masterFilter);

    this.delayNode = ctx.createDelay(2.0);
    this.delayNode.delayTime.value = (60 / state.bpm) * 0.75;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.36;
    this.delayReturn = ctx.createGain();
    this.delayReturn.gain.value = 0.34;
    this.delayNode.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    this.delayNode.connect(this.delayReturn);
    this.delayReturn.connect(this.masterFilter);

    state.mixerChannels.forEach((ch) => {
      this.channels.set(ch.id, this.createChannelNodes(ctx, ch));
    });

    if (!realtime) this.syncMixerState(state, true);
  }

  private async attachPeakTap(ctx: AudioContext, master: AudioNode): Promise<void> {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return;
    try {
      await ctx.audioWorklet.addModule(import.meta.env.BASE_URL + 'worklets/studio-peak-meter.js');
      const tap = new AudioWorkletNode(ctx, 'studio-peak-meter', {
        channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [1],
      });
      this.peakTap = tap;
      tap.port.onmessage = ({ data: [left, right] }: MessageEvent<[number, number]>) => {
        if (ctx.state !== 'running') return;
        this.readingAt = performance.now();
        this.meterMode = 'AudioWorklet';
        this.masterLevelL = left;
        this.masterLevelR = right;
        this.masterClipping = left >= 1 || right >= 1;
      };
      tap.onprocessorerror = () => {
        master.disconnect(tap);
        tap.disconnect();
        tap.port.close();
        this.peakTap = null;
        this.meterMode = 'Analyser';
        this.readingAt = -Infinity;
      };
      master.connect(tap);
      tap.connect(ctx.destination);
    } catch {
      // The untouched audible graph and analyser fallback stay available.
    }
  }

  private createChannelNodes(ctx: BaseAudioContext, ch: MixerChannel): ChannelNodes {
    const input = ctx.createGain();
    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = ch.eqBands[0]?.freq ?? 110;
    eqLow.gain.value = ch.eqBands[0]?.gain ?? 0;

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = ch.eqBands[1]?.freq ?? 1400;
    eqMid.Q.value = ch.eqBands[1]?.q ?? 1.4;
    eqMid.gain.value = ch.eqBands[1]?.gain ?? 0;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = ch.eqBands[2]?.freq ?? 7200;
    eqHigh.gain.value = ch.eqBands[2]?.gain ?? 0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = ch.compressor.threshold;
    compressor.ratio.value = ch.compressor.ratio;
    compressor.attack.value = ch.compressor.attack;
    compressor.release.value = ch.compressor.release;

    const panner3d = ctx.createPanner();
    panner3d.panningModel = 'HRTF';
    panner3d.distanceModel = 'inverse';
    panner3d.refDistance = 1;
    panner3d.maxDistance = 20;
    panner3d.positionX.value = ch.spatial.x * 3;
    panner3d.positionY.value = ch.spatial.y * 3;
    panner3d.positionZ.value = ch.spatial.z * 3 - 1;

    const stereoPan = ctx.createStereoPanner();
    stereoPan.pan.value = ch.pan;

    const fader = ctx.createGain();
    fader.gain.value = ch.muted ? 0 : dbToGain(ch.volumeDb);

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = ch.reverbWet;

    const delaySend = ctx.createGain();
    delaySend.gain.value = ch.delayWet;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;

    input.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(compressor);
    compressor.connect(panner3d);
    panner3d.connect(stereoPan);
    stereoPan.connect(fader);
    fader.connect(analyser);
    analyser.connect(this.masterFilter!);

    fader.connect(reverbSend);
    reverbSend.connect(this.reverbConvolver!);

    fader.connect(delaySend);
    delaySend.connect(this.delayNode!);

    return {
      input,
      eqLow,
      eqMid,
      eqHigh,
      compressor,
      panner3d,
      stereoPan,
      fader,
      reverbSend,
      delaySend,
      analyser,
      dataArray: new Float32Array(analyser.fftSize),
    };
  }

  public syncMixerState(state = useDawStore.getState(), immediate = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const apply = (param: AudioParam, value: number, time: number, smoothing: number) => {
      if (immediate) param.setValueAtTime(value, time);
      else param.setTargetAtTime(value, time, smoothing);
    };

    if (this.masterGain) {
      apply(this.masterGain.gain, playbackMasterGain(state), now, 0.015);
    }
    if (this.delayNode) {
      apply(this.delayNode.delayTime, (60 / state.bpm) * 0.75, now, 0.03);
    }

    const anySolo = state.mixerChannels.some((c) => c.solo);

    state.mixerChannels.forEach((ch) => {
      const nodes = this.channels.get(ch.id);
      if (!nodes) return;

      const eqEnabled = ch.fxSlots[0]?.enabled ?? true;
      const compEnabled = ch.fxSlots[1]?.enabled ?? true;
      const spatialEnabled = ch.fxSlots[3]?.enabled ?? true;
      const reverbEnabled = ch.fxSlots[4]?.enabled ?? true;
      const delayEnabled = ch.fxSlots[6]?.enabled ?? true;

      apply(nodes.eqLow.frequency, ch.eqBands[0]?.freq ?? 110, now, 0.02);
      apply(nodes.eqLow.gain, eqEnabled ? (ch.eqBands[0]?.gain ?? 0) : 0, now, 0.02);

      apply(nodes.eqMid.frequency, ch.eqBands[1]?.freq ?? 1400, now, 0.02);
      apply(nodes.eqMid.gain, eqEnabled ? (ch.eqBands[1]?.gain ?? 0) : 0, now, 0.02);

      apply(nodes.eqHigh.frequency, ch.eqBands[2]?.freq ?? 7200, now, 0.02);
      apply(nodes.eqHigh.gain, eqEnabled ? (ch.eqBands[2]?.gain ?? 0) : 0, now, 0.02);

      apply(nodes.compressor.threshold, compEnabled ? ch.compressor.threshold : 0, now, 0.02);
      apply(nodes.compressor.ratio, compEnabled ? ch.compressor.ratio : 1, now, 0.02);
      apply(nodes.compressor.attack, ch.compressor.attack, now, 0.02);
      apply(nodes.compressor.release, ch.compressor.release, now, 0.02);

      apply(nodes.panner3d.positionX, spatialEnabled ? ch.spatial.x * 3.2 : 0, now, 0.025);
      apply(nodes.panner3d.positionY, spatialEnabled ? ch.spatial.y * 3.2 : 0, now, 0.025);
      apply(nodes.panner3d.positionZ, spatialEnabled ? ch.spatial.z * 3.2 - 1 : -1, now, 0.025);

      apply(nodes.stereoPan.pan, ch.pan, now, 0.02);

      const audible = !ch.muted && (!anySolo || ch.solo);
      apply(nodes.fader.gain, audible ? dbToGain(ch.volumeDb) : 0, now, 0.015);
      apply(nodes.reverbSend.gain, reverbEnabled ? ch.reverbWet : 0, now, 0.02);
      apply(nodes.delaySend.gain, delayEnabled ? ch.delayWet : 0, now, 0.02);
    });
  }

  private playlistClipAudible(state: DawState, clip: PlaylistClip): boolean {
    const track = state.playlistTracks.find(t => t.id === clip.trackId);
    return !!track && !clip.muted && !track.muted && lowLightClipInSource(clip, state.lowLightSource) &&
      (track.solo || !state.playlistTracks.some(t => t.solo && !t.isAutomation));
  }

  public syncPlaylistGates(state: DawState): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const entry of this.playlistGates.values()) {
      const clip = state.playlistClips.find(c => c.id === entry.clipId && c.trackId === entry.trackId);
      const audible = !!clip && this.playlistClipAudible(state, clip);
      if (audible === entry.audible) continue;
      entry.audible = audible;
      entry.gate.gain.setTargetAtTime(audible ? 1 : 0, now, 0.006);
    }
    for (const [id,entry] of this.midiGates) {
      const clip = state.playlistClips.find(c=>c.id===id&&c.trackId===entry.trackId);
      const audible=!!clip&&this.playlistClipAudible(state,clip);
      if(audible===entry.audible) continue;
      entry.audible=audible;
      entry.node.gain.setTargetAtTime(audible?1:0,now,.006);
    }
  }

  public start(): void {
    const ctx = this.init();
    this.syncMixerState();
    if (useDawStore.getState().isPlaying) return;

    const state = useDawStore.getState();
    const session = ++this.playbackSession;
    this.currentSixteenth = state.transportMode === 'pat' ? 0 : Math.max(0, Math.floor((state.currentBar - 1) * 16));
    this.lastPlayedClipTriggers.clear();
    this.resumeActiveClips = true;
    useDawStore.setState({ isPlaying: true, samplePlaybackWarning: null });
    const playingClips = state.playlistClips.filter(clip => lowLightClipInSource(clip,state.lowLightSource));
    const usedPatternIds = new Set(playingClips.map((clip) => clip.patternId));
    const rows = state.transportMode === 'pat' ? state.stepRows : [
      ...(state.legacyRackInSong ? state.stepRows : []),
      ...state.stepPatterns.filter((pattern) => usedPatternIds.has(pattern.id)).flatMap((pattern) => pattern.rows),
    ];
    const assets = [...new Set(rows.flatMap((row) => row.audioAssetId ? [row.audioAssetId] : []))];
    for (const id of this.midiAssetIds(playingClips).filter(id=>!id.startsWith('spliced:')||canUsePrivateMidiSample())) if (!assets.includes(id)) assets.push(id);
    if(state.transportMode==='song')for(const c of playingClips){
      if(c.audioAssetId&&!this.decodedAssets.has(c.audioAssetId)&&!assets.includes(c.audioAssetId))assets.push(c.audioAssetId)
    }
    void (async () => {
      // Keep session memory proportional to the active arrangement, not the library.
      const wanted = new Set(assets);
      for (const id of this.rackDecoded.keys()) if (!wanted.has(id)) this.rackDecoded.delete(id);
      let missing = 0;
      for (const id of assets) {
        if (session !== this.playbackSession) return;
        const ready = id === STARTER_ASSET_ID
          ? await this.loadAudioAsset(id, STARTER_AUDIO_URL)
          : await this.prepareRackSample(id);
        if (!ready) missing++;
      }
      if (session !== this.playbackSession || !useDawStore.getState().isPlaying) return;
      if (missing > 0) useDawStore.setState({
        samplePlaybackWarning: `${missing} audio file(s) could not be loaded. Those clips or channels will be silent.`,
      });
      this.nextStepTime = ctx.currentTime + 0.04;
      this.schedulerTimer = window.setInterval(() => this.schedulerTick(), 22);
    })();
  }

  public retainLinkedVocalAudio(buffers: ReadonlyMap<string,AudioBuffer>): void {
    this.releaseLinkedVocalAudio();
    for(const [id,wave] of buffers) {
      if(id.startsWith('playlist:vocal:') && wave.duration<=MAX_PLAYLIST_SAMPLE_SECONDS && wave.numberOfChannels<=2)
        this.rackDecoded.set(id,wave);
    }
  }

  public releaseLinkedVocalAudio(): void {
    for (const id of this.rackDecoded.keys()) {
      if (id.startsWith('playlist:vocal:')) this.rackDecoded.delete(id);
    }
  }

  public stop(): void {
    ++this.playbackSession;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.activeBufferSources.forEach((src) => {
      try {
        src.stop();
      } catch {
        // stopped
      }
    });
    this.activeBufferSources.clear();
    this.playlistGates.clear();
    for (const entry of this.midiGates.values()) entry.node.disconnect();
    this.midiGates.clear();
    useDawStore.getState().setIsPlaying(false);
  }

  public switchLowLightSource(source: LowLightSource): void {
    const s = useDawStore.getState();
    if (!s.lowLightSource || s.lowLightSource === source) return;
    this.stop();
    // Discard the old mix graph so synth sustain or the old reverb tail cannot leak into the other mix.
    const ctx = this.ctx as AudioContext | null;
    this.ctx = null;
    this.channels.clear();
    this.peakTap?.disconnect();
    this.peakTap = null;
    this.readingAt = -Infinity;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
    useDawStore.setState({ lowLightSource:source, transportMode:'song', samplePlaybackWarning:null });
    if (s.isPlaying) this.start();
  }

  public togglePlay(): void {
    if (useDawStore.getState().isPlaying) this.stop();
    else this.start();
  }

  public async loadAudioAsset(assetId: string, url: string): Promise<AudioBuffer | null> {
    if (this.decodedAssets.has(assetId)) return this.decodedAssets.get(assetId)!;
    try {
      const ctx = this.init();
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const arr = await resp.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.decodedAssets.set(assetId, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  public previewAsset(assetId: string, url: string, insertId = 18): void {
    void this.loadAudioAsset(assetId, url).then((buf) => {
      if (!buf || !this.ctx) return;
      const nodes = this.channels.get(insertId) ?? this.channels.get(18);
      if (!nodes) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(nodes.input);
      src.start();
      this.activeBufferSources.add(src);
      src.onended = () => this.activeBufferSources.delete(src);
    });
  }

  private schedulerTick(): void {
    if (!this.ctx) return;
    const state = useDawStore.getState();
    if (!state.isPlaying) return;

    const sixteenthSec = 60 / state.bpm / 4;
    while (this.nextStepTime < this.ctx.currentTime + 0.11) {
      this.scheduleStep(this.currentSixteenth, this.nextStepTime, sixteenthSec, state, true, this.resumeActiveClips);
      this.resumeActiveClips = false;
      this.nextStepTime += sixteenthSec;
      this.currentSixteenth++;

      if (state.transportMode === 'pat') {
        if (this.currentSixteenth % 32 === 0) this.currentSixteenth -= 32;
      } else if (state.loopEnabled) {
        const loopEndSixteenth = (state.loopEndBar - 1) * 16;
        const loopStartSixteenth = (state.loopStartBar - 1) * 16;
        if (this.currentSixteenth >= loopEndSixteenth) {
          this.currentSixteenth = loopStartSixteenth;
          this.resumeActiveClips = true;
          this.lastPlayedClipTriggers.clear();
        }
      } else if (this.currentSixteenth >= 89 * 16) {
        this.currentSixteenth = 0;
        this.lastPlayedClipTriggers.clear();
      }
    }
  }

  private scheduleStep(globalStep: number, rawTime: number, sixteenthSec: number, state: DawState, realtime: boolean, resumeActiveClips = false): void {
    if (!this.ctx) return;
    const stepIn32 = ((globalStep % 32) + 32) % 32;
    const stepIn64 = ((globalStep % 64) + 64) % 64;
    const barPos = 1 + globalStep / 16;

    const swingOffset = stepTimeWithSwing(stepIn32, sixteenthSec, state.swing) - stepIn32 * sixteenthSec;
    const t = rawTime + swingOffset;

    const delayMs = Math.max(0, (t - this.ctx.currentTime) * 1000);
    if (realtime) window.setTimeout(() => {
      if (useDawStore.getState().isPlaying) {
        useDawStore.getState().setCurrentStep(stepIn32);
        useDawStore.getState().setCurrentBar(barPos);
      }
    }, delayMs);

    this.applyAutomationAtBar(barPos, t, state);

    const kickTrackActive = !state.playlistTracks[0]?.muted;
    const percTrackActive = !state.playlistTracks[1]?.muted;
    if (state.transportMode === 'pat' || (state.legacyRackInSong && state.lowLightSource !== 'original')) state.stepRows.forEach((row) => {
      if (row.muted) return;
      if (state.transportMode === 'song' && row.category === 'drums' && !kickTrackActive && !percTrackActive) {
        return;
      }
      if (row.steps[stepIn32]) {
        const ch = this.channels.get(row.mixerInsert) ?? this.channels.get(1);
        if (ch && this.ctx) {
          this.playRackRow(row, ch.input, t, row.velocities[stepIn32] ?? 0.8, row.pitches[stepIn32] ?? 0);
        }
      }
    });

    if (state.transportMode === 'song' && state.lowLightSource !== 'original') {
      for (const { row, step } of getPatternHits(globalStep, state.playlistClips, state.playlistTracks, state.stepPatterns)) {
        const channel = this.channels.get(row.mixerInsert) ?? this.channels.get(1);
        if (channel) this.playRackRow(row, channel.input, t, row.velocities[step] ?? 0.8, row.pitches[step] ?? 0);
      }
    }

    const pianoClips = state.playlistClips.filter(clip => clip.pianoRoll && !clip.midi);
    const pianoSteps: number[] = [];
    if (!pianoClips.length && !state.pianoRollNotes.some(n => n.voice)) {
      if (!state.playlistTracks[6]?.muted) pianoSteps.push(stepIn64);
    } else if (state.transportMode === 'pat') {
      pianoSteps.push(stepIn64);
    } else {
      const hasSolo = state.playlistTracks.some(track => track.solo && !track.isAutomation);
      for (const clip of pianoClips) {
        const track = state.playlistTracks.find(t => t.id === clip.trackId);
        const relative = globalStep - Math.round((clip.startBar - 1) * 16);
        if (!clip.muted && track && !track.muted && (!hasSolo || track.solo) && relative >= 0 && relative < clip.lengthBars * 16)
          pianoSteps.push((relative + (clip.patternOffsetSteps ?? 0)) % 64);
      }
    }
    if (pianoSteps.length && (state.transportMode === 'pat' || state.lowLightSource !== 'original')) state.pianoRollNotes.forEach((note) => {
        if (note.midiClipId || note.muted || !pianoSteps.includes(Math.round(note.startStep))) return;
        const ch = this.channels.get(note.voice === 'sub' ? 5 : note.chordLabel || note.voice === 'keys' ? 7 : 9) ?? this.channels.get(9);
        if (!ch || !this.ctx) return;
        const strumDelay = note.chordLabel ? state.strumAmount * 0.03 * (note.pitch % 5) : 0;
        const durSec = Math.max(0.08, note.durationSteps * sixteenthSec * (0.6 + note.release * 0.5));
        triggerSynthVoice(this.ctx, ch.input, note.pitch, t + strumDelay, durSec, note.velocity * 0.65,
          note.voice ?? (note.chordLabel ? 'chord' : 'lead'), note.slideTo);
    });

    if (state.transportMode === 'song') this.scheduleMidi(globalStep, rawTime, sixteenthSec, state, realtime);

    if (state.transportMode === 'song') {
      state.playlistClips.forEach((clip) => {
        if (!clip.audioAssetId || !lowLightClipInSource(clip,state.lowLightSource)) return;
        const audible = this.playlistClipAudible(state, clip);
        if (!realtime && !audible) return;
        const exactStart = (clip.startBar - 1) * 16;
        const clipStartSixteenth = Math.floor(exactStart + 1e-8);
        const trigKey = `${clip.id}_${Math.floor(barPos)}`;
        const elapsed = globalStep - clipStartSixteenth;
        if ((elapsed === 0 || (resumeActiveClips && elapsed > 0 && elapsed < 16 * clip.lengthBars))
          && !this.lastPlayedClipTriggers.has(trigKey)) {
          this.lastPlayedClipTriggers.add(trigKey);
          const buf = this.decodedAssets.get(clip.audioAssetId)??this.rackDecoded.get(clip.audioAssetId);
          if (buf && this.ctx) {
            const track = state.playlistTracks.find((tr) => tr.id === clip.trackId);
            if (track) {
              const ch = this.channels.get(track.mixerInsert) ?? this.channels.get(18);
              if (ch) {
                const sinceStart = Math.max(0, globalStep - exactStart) * sixteenthSec;
                const when = t + Math.max(0, exactStart - globalStep) * sixteenthSec;
                const offset = (clip.audioOffsetBars ?? 0) * 16 * sixteenthSec + sinceStart;
                const clipSeconds = clip.lengthBars * 16 * sixteenthSec;
                const remaining = Math.min(buf.duration - offset, clipSeconds - sinceStart);
                if (remaining <= 0) return;
                const src = this.ctx.createBufferSource();
                src.buffer = buf;
                const gate = this.ctx.createGain();
                gate.gain.value = audible ? 1 : 0;
                gate.connect(ch.input);
                let envelope: GainNode | undefined;
                if (clip.audioTrimDb || clip.audioFadeInSeconds || clip.audioFadeOutSeconds) {
                  const gain = envelope = this.ctx.createGain();
                  const level = Math.pow(10, (clip.audioTrimDb ?? 0) / 20);
                  const fadeIn = Math.min(clip.audioFadeInSeconds ?? 0, clipSeconds / 2);
                  const fadeOut = Math.min(clip.audioFadeOutSeconds ?? 0, clipSeconds / 2);
                  const outStart = clipSeconds - fadeOut;
                  const initial = fadeIn > 0 && sinceStart < fadeIn ? sinceStart / fadeIn :
                    fadeOut > 0 && sinceStart > outStart ? (clipSeconds - sinceStart) / fadeOut : 1;
                  gain.gain.setValueAtTime(level * initial, when);
                  if (fadeIn > sinceStart) gain.gain.linearRampToValueAtTime(level, when + fadeIn - sinceStart);
                  if (fadeOut > 0) {
                    if (outStart > sinceStart) gain.gain.setValueAtTime(level, when + outStart - sinceStart);
                    gain.gain.linearRampToValueAtTime(0, when + clipSeconds - sinceStart);
                  }
                  src.connect(gain).connect(gate);
                } else {
                  src.connect(gate);
                }
                src.onended = () => {
                  this.playlistGates.delete(src);
                  this.activeBufferSources.delete(src);
                  src.disconnect();
                  envelope?.disconnect();
                  gate.disconnect();
                };
                src.start(when, offset, remaining);
                this.activeBufferSources.add(src);
                if (realtime) this.playlistGates.set(src, { clipId: clip.id, trackId: track.id, gate, audible });
              }
            }
          }
        }
      });
    }
  }

  private midiAssetIds(clips: PlaylistClip[]): string[] {
    return clips.flatMap(c=>c.midi ? [...(c.midi.sampleId ? [c.midi.sampleId] : []), ...Object.values(c.midi.drums??{}).map(v=>v.id)] : []);
  }

  private scheduleMidi(step: number, when: number, stepSeconds: number, s: DawState, realtime:boolean) {
    const solo = s.playlistTracks.some(t=>t.solo&&!t.isAutomation);
    for(const clip of s.playlistClips) {
      if(!clip.midi||clip.muted) continue;
      const track=s.playlistTracks.find(t=>t.id===clip.trackId);
      let output:AudioNode | undefined=track && this.channels.get(track.mixerInsert)?.input;
      if(!track||!output||track.muted||(solo&&!track.solo)) continue;
      if(realtime&&this.ctx){
        let entry=this.midiGates.get(clip.id);
        if(!entry||entry.trackId!==track.id){
          entry?.node.disconnect();
          const node=this.ctx.createGain();
          node.connect(output);
          entry={trackId:track.id,node,audible:true};
          this.midiGates.set(clip.id,entry);
        }
        output=entry.node;
      }
      const offset=clip.patternOffsetSteps??0, start=(clip.startBar-1)*16;
      for(const note of s.pianoRollNotes) {
        if(note.midiClipId!==clip.id||note.muted||note.startStep<offset) continue;
        const at=start+note.startStep-offset;
        if(Math.floor(at+1e-8)!==step||at>=start+clip.lengthBars*16) continue;
        this.playMidiNote(clip,note,output,when+Math.max(0,at-step)*stepSeconds,
          Math.min(note.durationSteps,start+clip.lengthBars*16-at)*stepSeconds);
      }
    }
  }

  private playMidiNote(clip: PlaylistClip, note: Pick<PianoRollNote,'pitch'|'velocity'|'midiChannel'>, output: AudioNode, at: number, duration: number) {
    const ctx=this.ctx, midi=clip.midi;
    if(!ctx||!midi) return;
    const percussion = note.midiChannel===9 || (!midi.sampleId && !!midi.drums && note.midiChannel===undefined);
    const id=percussion ? midi.drums?.[note.pitch]?.id : midi.sampleId;
    if(id?.startsWith('spliced:')&&!canUsePrivateMidiSample()) return;
    const buffer=id && this.rackDecoded.get(id);
    if(id && !buffer) return;
    if(!buffer) return;
    const source=ctx.createBufferSource(), gain=ctx.createGain();
    source.buffer=buffer;
    source.playbackRate.value=percussion?1:Math.pow(2,(note.pitch-(midi.root??60))/12);
    const stop=at+Math.min(buffer.duration/source.playbackRate.value,percussion?1:Math.max(.035,duration)+.035);
    gain.gain.setValueAtTime(Math.min(1,note.velocity)*.65, at);
    gain.gain.setValueAtTime(Math.min(1,note.velocity)*.65, Math.max(at,stop-.025));
    gain.gain.linearRampToValueAtTime(0,stop);
    source.connect(gain).connect(output);
    this.activeBufferSources.add(source);
    source.onended=()=>{this.activeBufferSources.delete(source);source.disconnect();gain.disconnect();};
    source.start(at);
    source.stop(stop);
  }

  public auditionMidi(clip: PlaylistClip, pitch: number, midiChannel?: number) {
    const ctx=this.init(), s=useDawStore.getState();
    const mixer=s.playlistTracks.find(t=>t.id===clip.trackId)?.mixerInsert;
    const output=mixer && this.channels.get(mixer)?.input;
    if(!output) return;
    const instrument=midiChannel===9 ? clip.midi?.drums?.[pitch]?.id : clip.midi?.sampleId;
    const play=()=>this.playMidiNote(clip,{pitch,velocity:.8,midiChannel},output,ctx.currentTime+.01,.4);
    if(instrument) void this.prepareRackSample(instrument).then(ok=>{if(ok)play();});
    else play();
  }

  private applyAutomationAtBar(bar: number, time: number, state: DawState): void {
    if (!this.ctx) return;
    if (state.lowLightSource === 'original' && state.transportMode === 'song') {
      this.masterFilter?.frequency.setTargetAtTime(19000,time,.02);
      this.reverbReturn?.gain.setTargetAtTime(.42,time,.02);
      return;
    }
    const tracks = state.playlistTracks;
    const cutoffTrack = tracks.find((tr) => tr.automationTarget === 'cutoff');
    if (cutoffTrack && !cutoffTrack.muted && cutoffTrack.automationPoints && this.masterFilter) {
      const val = evaluateAutomationCurve(cutoffTrack.automationPoints, bar);
      this.masterFilter.frequency.setTargetAtTime(320 * Math.pow(18500 / 320, val), time, 0.04);
    }
    const reverbTrack = tracks.find((tr) => tr.automationTarget === 'reverb');
    if (reverbTrack && !reverbTrack.muted && reverbTrack.automationPoints && this.reverbReturn) {
      const val = evaluateAutomationCurve(reverbTrack.automationPoints, bar);
      this.reverbReturn.gain.setTargetAtTime(0.12 + val * 0.55, time, 0.05);
    }
    const panTrack = tracks.find((tr) => tr.automationTarget === 'pan3d');
    if (panTrack && !panTrack.muted && panTrack.automationPoints) {
      const val = evaluateAutomationCurve(panTrack.automationPoints, bar);
      const spatialNodes = this.channels.get(19);
      if (spatialNodes) {
        const angle = (val - 0.5) * Math.PI * 1.4;
        spatialNodes.panner3d.positionX.setTargetAtTime(Math.sin(angle) * 3.0, time, 0.05);
        spatialNodes.panner3d.positionZ.setTargetAtTime(-Math.cos(angle) * 3.0, time, 0.05);
      }
    }
  }

  /** Render the current Playlist once, from bar 1, without touching live transport. */
  public async exportArrangementWav(): Promise<Blob> {
    const state: DawState = { ...useDawStore.getState(), transportMode: 'song', loopEnabled: false };
    const clips = state.playlistClips.filter((clip) =>
      !clip.muted && lowLightClipInSource(clip,state.lowLightSource) && state.playlistTracks.some((track) => track.id === clip.trackId && !track.muted));
    const stepsPerBar = 16;
    const stepSeconds = 60 / state.bpm / 4;
    if (!Number.isFinite(stepSeconds) || stepSeconds <= 0) throw new Error('Choose a valid tempo.');
    const steps = Math.max(stepsPerBar, state.legacyRackInSong ? 64 : 0,
      ...clips.map((clip) => Math.ceil((clip.startBar - 1 + clip.lengthBars) * stepsPerBar)));
    if (!Number.isSafeInteger(steps) || steps > 4096) throw new Error('This arrangement is too long to export.');
    const patternIds = new Set(clips.map((clip) => clip.patternId));
    const rows = [
      ...(state.legacyRackInSong ? state.stepRows : []),
      ...state.stepPatterns.filter((pattern) => patternIds.has(pattern.id)).flatMap((pattern) => pattern.rows),
    ];
    const rackIds = [...new Set([...rows.flatMap((row) => row.audioAssetId && !row.muted ? [row.audioAssetId] : []), ...this.midiAssetIds(clips)])];
    const sampleRate = 44100;
    const decoder = new OfflineAudioContext(2, 1, sampleRate);
    const offline = new DawAudioEngine();
    let end = steps * stepSeconds;
    for (const id of rackIds) {
      let buffer = this.rackDecoded.get(id);
      if (!buffer) {
        if(id.startsWith('spliced:')) buffer=await decoder.decodeAudioData(await fetchPrivateMidiSample(id.slice(8)));
        else {
        const sample = await readRackSample(id);
        if (!sample || !sample.size || sample.size > MAX_RACK_SAMPLE_BYTES) throw new Error('An arrangement sample is missing in this browser.');
        buffer = await decoder.decodeAudioData(await sample.arrayBuffer());
        }
      }
      if (buffer.duration > MAX_RACK_SAMPLE_SECONDS || buffer.numberOfChannels > 2) throw new Error('An arrangement sample is not supported.');
      offline.rackDecoded.set(id, buffer);
    }
    const rackTail = rows.reduce((longest, row) => {
      const buf = row.audioAssetId && offline.rackDecoded.get(row.audioAssetId);
      if (!buf || row.muted) return longest;
      const slowest = row.pitches.reduce((min, pitch) => Number.isFinite(pitch) ? Math.min(min, pitch) : min, 0);
      return Math.max(longest, buf.duration / Math.pow(2, slowest / 12));
    }, 0);
    end += rackTail;
    for (const clip of clips) {
      if (!clip.audioAssetId) continue;
      let buffer = this.decodedAssets.get(clip.audioAssetId)??this.rackDecoded.get(clip.audioAssetId);
      if (!buffer && clip.audioAssetId === STARTER_ASSET_ID) {
        const response = await fetch(STARTER_AUDIO_URL);
        if (!response.ok) throw new Error('The Studio starter beat could not be loaded.');
        buffer = await decoder.decodeAudioData(await response.arrayBuffer());
      }
      if (!buffer && clip.audioAssetId.startsWith('playlist:vocal:')) {
        const { readVocalAudio } = await import('../vocal/storage');
        buffer = (await readVocalAudio(clip.audioAssetId.slice('playlist:vocal:'.length))) ?? undefined;
      }
      if(!buffer){
        const local=await readRackSample(clip.audioAssetId);
        if(local)buffer=await decoder.decodeAudioData(await local.arrayBuffer());
      }
      if (!buffer) throw new Error('An audio clip is not loaded. Load or preview it before exporting.');
      if (buffer.duration > MAX_PLAYLIST_SAMPLE_SECONDS || buffer.numberOfChannels > 2) throw new Error('This playlist sample is too long or has more than two channels.');
      offline.decodedAssets.set(clip.audioAssetId, buffer);
      end = Math.max(end, (clip.startBar - 1) * stepsPerBar * stepSeconds + buffer.duration);
    }
    const duration = end + 4; // Includes compressor release and normal reverb/delay tails.
    if (!Number.isFinite(duration) || duration > 240) throw new Error('WAV export is limited to four minutes including effects.');
    const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
    offline.buildGraph(ctx, state, false);
    for (let i = 0; i < steps; i++) offline.scheduleStep(i, i * stepSeconds, stepSeconds, state, false);
    return encodeStereoWav(await ctx.startRendering());
  }

  public async importRackSample(file: File): Promise<string> {
    if (!file.size || file.size > MAX_RACK_SAMPLE_BYTES) throw new Error('Choose an audio file up to 16 MiB.');
    const ctx = this.init();
    const bytes = await file.arrayBuffer();
    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(bytes);
    } catch {
      throw new Error('This browser could not decode the audio file.');
    }
    if (decoded.duration > MAX_RACK_SAMPLE_SECONDS || decoded.numberOfChannels > 2) {
      throw new Error('Choose a mono or stereo sample up to 30 seconds.');
    }
    const assetId = crypto.randomUUID();
    await writeRackSample(assetId, file);
    this.rackDecoded.set(assetId, decoded);
    return assetId;
  }

  public async importPlaylistSample(file: File): Promise<{ id: string; seconds: number; peaks: number[] }> {
    if (!file.size || file.size > MAX_PLAYLIST_SAMPLE_BYTES) throw new Error('Kies een audiobestand tot 64 MiB.');
    const decoder = new OfflineAudioContext(1, 1, 44100);
    let wave: AudioBuffer;
    try {
      wave = await decoder.decodeAudioData(await file.arrayBuffer());
    } catch {
      throw new Error('Deze browser kan dit audiobestand niet openen.');
    }
    if (!wave.duration || wave.duration > MAX_PLAYLIST_SAMPLE_SECONDS || wave.numberOfChannels > 2)
      throw new Error('Kies mono of stereo tot 3:50.');
    const id = PLAYLIST_SAMPLE_PREFIX + crypto.randomUUID();
    await writeRackSample(id, file);
    return this.cachePlaylistSample(id, wave);
  }

  public async registerPrivateStarterSample(key: string, file: () => File, wave: AudioBuffer) {
    const id = PLAYLIST_SAMPLE_PREFIX + key;
    if (!await readRackSample(id)) await writeRackSample(id, file(), true);
    return this.cachePlaylistSample(id, wave);
  }

  private cachePlaylistSample(id: string, wave: AudioBuffer) {
    const channels = Array.from({ length: wave.numberOfChannels }, (_, i) => wave.getChannelData(i));
    const peaks = Array.from({ length: 48 }, (_, j) => {
      const start = Math.floor(j * wave.length / 48);
      const stop = Math.floor((j + 1) * wave.length / 48);
      const stride = Math.max(1, Math.floor((stop - start) / 2048));
      let peak = 0;
      for (let k = start; k < stop; k += stride)
        for (const data of channels) peak = Math.max(peak, Math.abs(data[k]));
      return Math.min(1, peak);
    });
    this.rackDecoded.set(id, wave);
    return { id, seconds: wave.duration, peaks };
  }

  private async prepareRackSample(id: string): Promise<boolean> {
    if(id.startsWith('spliced:')&&!canUsePrivateMidiSample()) return false;
    if (this.rackDecoded.has(id)) return true;
    try {
      if(id.startsWith('spliced:')) {
        if(!this.ctx) return false;
        const sample=await this.ctx.decodeAudioData(await fetchPrivateMidiSample(id.slice(8)));
        if(sample.duration>MAX_RACK_SAMPLE_SECONDS||sample.numberOfChannels>2) return false;
        this.rackDecoded.set(id,sample);
        return true;
      }
      if (id.startsWith('playlist:vocal:')) {
        const { readVocalAudio } = await import('../vocal/storage');
        const wave = await readVocalAudio(id.slice('playlist:vocal:'.length));
        if (!wave || wave.duration > MAX_PLAYLIST_SAMPLE_SECONDS || wave.numberOfChannels > 2) return false;
        this.rackDecoded.set(id, wave);
        return true;
      }
      const blob = await readRackSample(id);
      const playlist = id.startsWith(PLAYLIST_SAMPLE_PREFIX);
      if (!blob || !this.ctx || blob.size > (playlist ? MAX_PLAYLIST_SAMPLE_BYTES : MAX_RACK_SAMPLE_BYTES)) return false;
      const decoded = await this.ctx.decodeAudioData(await blob.arrayBuffer());
      if (decoded.duration > (playlist ? MAX_PLAYLIST_SAMPLE_SECONDS : MAX_RACK_SAMPLE_SECONDS) || decoded.numberOfChannels > 2) return false;
      this.rackDecoded.set(id, decoded);
      return true;
    } catch {
      return false;
    }
  }

  private playRackRow(row: StepSequencerRow, output: AudioNode, time: number, velocity: number, pitch: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!row.audioAssetId) {
      triggerDrumVoice(ctx, output, this.noiseBuffer, row, time, velocity, pitch);
      return;
    }
    const buffer = this.rackDecoded.get(row.audioAssetId);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    source.buffer = buffer;
    source.playbackRate.value = Math.pow(2, pitch / 12);
    gain.gain.value = Math.max(0, Math.min(1, velocity * row.volume));
    pan.pan.value = row.pan;
    source.connect(gain).connect(pan).connect(output);
    this.activeBufferSources.add(source);
    source.onended = () => {
      this.activeBufferSources.delete(source);
      source.disconnect();
      gain.disconnect();
      pan.disconnect();
    };
    source.start(time);
  }

  public triggerPad(rowId: string, velocity = 0.9): void {
    const ctx = this.init();
    this.syncMixerState();
    const row = useDawStore.getState().stepRows.find((r) => r.id === rowId);
    if (!row) return;
    const ch = this.channels.get(row.mixerInsert) ?? this.channels.get(1);
    if (!ch) return;
    if (row.audioAssetId) {
      void this.prepareRackSample(row.audioAssetId).then((ready) => {
        if (ready) this.playRackRow(row, ch.input, ctx.currentTime + 0.005, velocity, 0);
      });
    } else {
      this.playRackRow(row, ch.input, ctx.currentTime + 0.005, velocity, 0);
    }
  }

  public triggerPianoKey(midiPitch: number, velocity = 0.82, voice?: 'keys' | 'sub'): void {
    const ctx = this.init();
    this.syncMixerState();
    const isKeys = useDawStore.getState().pianoRollNotes.some(note => note.voice === 'keys');
    const ch = this.channels.get(voice === 'sub' ? 5 : isKeys || voice === 'keys' ? 7 : 9);
    if (ch) triggerSynthVoice(ctx, ch.input, midiPitch, ctx.currentTime + 0.005, 0.36, velocity, voice ?? (isKeys ? 'keys' : 'lead'));
  }

  public sampleMeters(): void {
    if (!this.ctx || this.ctx.state !== 'running') {
      this.masterLevelL = this.masterLevelR = 0;
      this.masterClipping = false;
      this.channelLevels.fill(0);
      this.channelGainReduction.fill(0);
      this.masterSpectrum.fill(0);
      this.masterWaveform.fill(0);
      this.masterWaveformR.fill(0);
      return;
    }

    this.masterAnalyserL!.getFloatTimeDomainData(this.timeL);
    this.masterAnalyserR!.getFloatTimeDomainData(this.timeR);
    this.masterWaveform.set(this.timeL.subarray(0, this.masterWaveform.length));
    this.masterWaveformR.set(this.timeR.subarray(0, this.masterWaveformR.length));
    if (!this.peakTap || performance.now() - this.readingAt > 250) {
      let left = 0, right = 0;
      for (let i = 0; i < this.timeL.length; i++) {
        left = Math.max(left, Math.abs(this.timeL[i]));
        right = Math.max(right, Math.abs(this.timeR[i]));
      }
      this.meterMode = 'Analyser';
      this.masterLevelL = left;
      this.masterLevelR = right;
      this.masterClipping = left >= 1 || right >= 1;
    }

    this.masterFftAnalyser!.getByteFrequencyData(this.fftData);
    this.masterSpectrum.set(this.fftData.subarray(0, this.masterSpectrum.length));

    this.channels.forEach((nodes, id) => {
      nodes.analyser.getFloatTimeDomainData(nodes.dataArray);
      let peak = 0;
      for (let i = 0; i < nodes.dataArray.length; i++) {
        const v = Math.abs(nodes.dataArray[i]);
        if (v > peak) peak = v;
      }
      this.channelLevels[id] = peak;
      this.channelGainReduction[id] = Math.abs(nodes.compressor.reduction ?? 0);
    });
  }
}

export const dawAudioEngine = new DawAudioEngine();

// Audio state must not depend on which panel happens to be mounted.
useDawStore.subscribe((state, previous) => {
  if (state.playlistTracks !== previous.playlistTracks ||
      state.playlistClips !== previous.playlistClips ||
      state.lowLightSource !== previous.lowLightSource) dawAudioEngine.syncPlaylistGates(state);
  if (state.mixerChannels !== previous.mixerChannels || state.masterMuted !== previous.masterMuted ||
      state.masterVolumeDb !== previous.masterVolumeDb || state.lowLightSource !== previous.lowLightSource ||
      state.bpm !== previous.bpm || state.transportMode !== previous.transportMode) dawAudioEngine.syncMixerState(state);
});
