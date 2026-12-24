import {StackRouter} from '../suite/stacks';
import {dawRouting,suiteGraph,plan,prepareSuite,trimLatency} from '../suite/graph'
import { clipSource } from '../vocal/pitch/client';
import { TempoMap, TICKS_PER_STEP } from '../tempo/tempoMap';
import { audioMode, barTick, clipPlaybackBpm, getTempoMap, gridBar, metronomeBeatTicks, songCycleSteps, arrangementEndSteps, offsetSeconds, sourceSeconds, tickFromStep } from '../tempo/projectTempo';
import { MAX_PRODUCTION_BARS } from '../tempo/productionBounds';
import { Transport } from '../tempo/transport';
import { createClipTimeStretch, prepareClipTimeStretch } from './clipTimeStretch';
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
import { scheduleInstrumentNote } from '../instruments/engine';

type DawState = ReturnType<typeof useDawStore.getState>;
type MixerState = Pick<DawState,'mixerChannels'|'masterVolumeDb'|'masterMuted'|'masterSolo'|'lowLightSource'|'transportMode'> & import('../tempo/projectTempo').TempoProject;

export function lowLightClipInSource(clip: PlaylistClip, source?: LowLightSource) {
  if (clip.lowLightOriginal) return source === 'original' || source === 'both';
  if (source === 'original' && clip.type === 'pattern') return false;
  return true;
}

// Leave room for coherent peaks when the two versions play in parallel.
function playbackMasterGain(state: MixerState) {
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
  preSend: GainNode;
  fader: GainNode;
  reverbSend: GainNode;
  delaySend: GainNode;
  analyser: AnalyserNode;
  masterRoute: GainNode;
  dataArray: Float32Array<ArrayBuffer>;
}

export class DawAudioEngine {
  private ctx: BaseAudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private masterAnalyserL: AnalyserNode | null = null;
  private masterAnalyserR: AnalyserNode | null = null;
  private masterFftAnalyser: AnalyserNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;

  private reverbConvolver: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private reverbTapAnalyser: AnalyserNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayReturn: GainNode | null = null;
  private delayTapAnalyser: AnalyserNode | null = null;

  private channels = new Map<number, ChannelNodes>();
  insertOutput(uid:string){return this.suite?.controls.get(uid)}
  compressorMeter(uid:string) {return this.suite?.reductions.get(uid)}
  visualSource(id?:number) {return id==null?this.masterFftAnalyser:this.channels.get(id)?.analyser}
  private decodedAssets = new Map<string, AudioBuffer>();
  private rackDecoded = new Map<string, AudioBuffer>();
  private playbackSession = 0;
  private activeBufferSources = new Set<AudioBufferSourceNode>();
  private playlistGates = new Map<AudioBufferSourceNode|GainNode, {
    clipId: string; trackId: number; gate: GainNode; audible: boolean; finish:number; stopAt:(at:number)=>void;
  }>();

  private midiGates = new Map<string,{trackId:number;node:GainNode;audible:boolean}>();
  private schedulerTimer: number | null = null;
  private transport=new Transport();
  private mapFloor=0;
  private stretchChange=0;
  private editedSources=new Map<string,AudioBuffer>();
  private async prepareEdits(clips:PlaylistClip[],generation=this.playbackSession){
    const rendered=new Map<string,AudioBuffer>();
    for(const c of clips)if((c.pitch||c.vocalFx)&&!c.muted&&c.audioAssetId){
      const b=this.decodedAssets.get(c.audioAssetId)??this.rackDecoded.get(c.audioAssetId);
      if(!b)throw Error('Missing source for '+c.name);
      if(c.vocalFx&&c.vocalFx.tempo!==1&&audioMode(c,useDawStore.getState().globalStretch)!=='none')throw Error('Reset Production stretch or JD tempo first.')
      rendered.set(c.id,await clipSource(b,c));
      if(generation!==this.playbackSession)return;
    }
    this.editedSources=rendered;
  }
  private queuedNotes=new Set<{at:number;until:number;node:GainNode}>();
  private tempoVoices=new Set<{at:number;key:string;set:(ratio:number,at:number)=>void;cancel:(at:number)=>void;
    stop:(at?:number)=>void;sourceBpm:number}>();
  private queuedAudio=new Set<{at:number;key:string;stop:()=>void}>();
  private currentSixteenth = 0;
  private resumeActiveClips = false;
  private lastPlayedClipTriggers = new Set<string>();
  private noiseBuffer: AudioBuffer | null = null;

  public channelLevels = new Float32Array(21);
  private peakTap: AudioWorkletNode | null = null;
  private readingAt = -Infinity;
  private readonly timeL = new Float32Array(256);
  private readonly timeR = new Float32Array(256);
  private readonly fxTapBuf = new Float32Array(256);
  private readonly fftData = new Uint8Array(128);
  public meterMode: 'AudioWorklet' | 'Analyser' = 'Analyser';
  public masterClipping = false;
  public masterLevelL = 0;
  public masterLevelR = 0;
  public masterGainReduction = 0;
  public reverbWetPeak = 0;
  public reverbWetRms = 0;
  public delayWetPeak = 0;
  public delayWetRms = 0;
  public masterWaveform = new Float32Array(128);
  public masterWaveformR = new Float32Array(128);
  public masterSpectrum = new Uint8Array(64);
  public channelGainReduction = new Float32Array(21);

  // The same insert/master implementation used by Production playback,
  // audition and export, driven by Vocal Studio's own recording transport.
  static connectedMixer(ctx:BaseAudioContext,state:MixerState,at:number,from:number,previewTelemetry=false){
    const engine=new DawAudioEngine();
    engine.buildGraph(ctx,state,false);
    engine.mountSuite(ctx,state,at,from,true,previewTelemetry);
    const suite=engine.suite!;
    const direct=ctx.createGain();
    suite.align(direct).connect(engine.masterFilter!);
    return {
      engine,
      input:(id:number)=>engine.channels.get(id)?.input,
      direct,
      suite,
      meter:engine.masterFftAnalyser!,
      stereo:[engine.masterAnalyserL!,engine.masterAnalyserR!] as const,
      sync:(next:MixerState)=>{engine.syncMixerState(next);suite.syncParameters(dawRouting(next.mixerChannels,next));},
      levels:()=>{engine.sampleMeters();return {channels:[...engine.channelLevels],left:engine.masterLevelL,right:engine.masterLevelR};},
      close:()=>{
        direct.disconnect();
        suite.close();
        engine.stacks.close();
        engine.channels.forEach(c=>{c.input.disconnect();c.fader.disconnect();c.analyser.disconnect();c.masterRoute.disconnect();c.preSend.disconnect()});
        engine.reverbReturn?.disconnect();engine.delayFeedback?.disconnect();engine.delayReturn?.disconnect();
        engine.masterEdge?.disconnect();engine.masterFftAnalyser?.disconnect();
        engine.channels.clear();
      },
    };
  }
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

  private stacks=new StackRouter();
  private suite?:ReturnType<typeof suiteGraph>
  private masterEdge?:GainNode
  // The same insert/master AudioWorklet graph serves manual auditions,
  // transport and export. A stopped transport is not a dry-audio mode.
  private auditionSignature?: string;
  private auditionMount?: Promise<boolean>;
  private routingSignature(state:DawState){
    const r=dawRouting(state.mixerChannels,state);
    return JSON.stringify([r.tracks,r.aux,r.preAux,r.sources,r.suite,
      state.bpm,state.tempoMap,state.timeSignature]);
  }
  private async prepareAudition(ctx:AudioContext):Promise<boolean>{
    const state=useDawStore.getState();
    if(ctx!==this.ctx || state.isRecording)return false;
    // Do not audition into a graph while start() is preparing processors.
    if(state.isPlaying)return this.transport.running;
    const signature=this.routingSignature(state);
    if(signature===this.auditionSignature)return true;
    if(this.auditionMount){
      await this.auditionMount;
      if(ctx!==this.ctx)return false;
      return this.prepareAudition(ctx);
    }
    const session=this.playbackSession;
    const pending=(async()=>{
      try{
        await prepareSuite(ctx,dawRouting(state.mixerChannels,state));
        const latest=useDawStore.getState();
        if(ctx!==this.ctx || session!==this.playbackSession || latest.isPlaying || latest.isRecording ||
           this.routingSignature(latest)!==signature)return false;
        this.mountSuite(ctx,latest,ctx.currentTime,0);
        this.auditionSignature=signature;
        return true;
      }catch(error){
        useDawStore.setState({samplePlaybackWarning:String(error)});
        // Fail closed rather than pretending a dry audition is effected.
        return false;
      }
    })();
    this.auditionMount=pending;
    try{return await pending;}finally{if(this.auditionMount===pending)this.auditionMount=undefined;}
  }
  updateSuiteControl(uid:string, parameter:string, value:number) {
    this.suite?.controls.get(uid)?.port.postMessage({parameter,value});
  }
  private mountSuite(ctx:BaseAudioContext,state:MixerState,at:number,from:number,force=false,previewTelemetry=false){
    const routing=dawRouting(state.mixerChannels,state),config=plan(routing,ctx.sampleRate)
    if(!force&&!this.suite&&!config.devices.length&&!config.guard)return
    this.suite?.close()
    this.masterGain!.disconnect()
    this.masterGain!.connect(this.masterLimiter!)
    state.mixerChannels.forEach(ch=>{
      const strip=this.channels.get(ch.id)
      if(!strip)return
      strip.input.disconnect();strip.input.connect(strip.eqLow)
    })
    this.suite=undefined
    if(!force&&!config.devices.length&&!config.guard)return
    const rack=suiteGraph(ctx,routing,at,from,previewTelemetry)
    this.suite=rack
    state.mixerChannels.forEach((ch,i)=>{
      const strip=this.channels.get(ch.id)
      if(!strip)return
      strip.input.disconnect()
      rack.insert(strip.input,i).connect(strip.eqLow)
      rack.send(strip.fader,i,strip.preSend)
    })
    rack.returns(this.masterFilter!)
    this.masterGain!.disconnect()
    rack.master(this.masterGain!).connect(config.guard?this.masterEdge!:this.masterLimiter!)
  }
  private buildGraph(ctx: BaseAudioContext, state: MixerState, realtime: boolean): void {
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
    this.masterEdge=ctx.createGain()
    this.masterLimiter.connect(this.masterEdge)
    this.masterEdge.connect(this.masterFftAnalyser);
    this.masterEdge.connect(splitter);
    splitter.connect(this.masterAnalyserL, 0);
    splitter.connect(this.masterAnalyserR, 1);
    this.masterFftAnalyser.connect(ctx.destination);
    if (realtime) void this.attachPeakTap(ctx as AudioContext, this.masterEdge);

    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = createImpulseResponse(ctx, 2.4, 2.8);
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0.42;
    this.reverbConvolver.connect(this.reverbReturn);
    this.reverbReturn.connect(this.masterFilter);
    if (realtime) {
      this.reverbTapAnalyser = ctx.createAnalyser();
      this.reverbTapAnalyser.fftSize = 256;
      this.reverbReturn.connect(this.reverbTapAnalyser);
    } else {
      this.reverbTapAnalyser = null;
    }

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
    if (realtime) {
      this.delayTapAnalyser = ctx.createAnalyser();
      this.delayTapAnalyser.fftSize = 256;
      this.delayReturn.connect(this.delayTapAnalyser);
    } else {
      this.delayTapAnalyser = null;
    }

    state.mixerChannels.forEach((ch) => {
      this.channels.set(ch.id, this.createChannelNodes(ctx, ch));
    });

    this.syncMixerState(state, true);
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
    const preSend = ctx.createGain();
    preSend.gain.value = ch.muted ? 0 : 1;
    stereoPan.connect(preSend);
    stereoPan.connect(fader);
    fader.connect(analyser);
    const masterRoute=ctx.createGain();
    analyser.connect(masterRoute);
    masterRoute.gain.value=ch.routedToMaster?1:0;
    this.stacks.route(masterRoute,this.masterFilter!,ch.jdSourceId??"insert:"+ch.id);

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
      stereoPan,preSend,
      fader,
      reverbSend,
      delaySend,
      analyser, masterRoute,
      dataArray: new Float32Array(analyser.fftSize),
    };
  }

  private mixAudition?:{base:DawState['mixerChannels'];channels:DawState['mixerChannels']};
  public auditionMixer(channels?:DawState['mixerChannels']) {
    const state=useDawStore.getState();
    this.mixAudition=channels?{base:state.mixerChannels,channels}:undefined;
    this.syncMixerState(state);
  }
  public async prepareMixSources(state:DawState,signal:AbortSignal) {
    // Preload the same local/private sources playback uses, without starting transport.
    const audible=state.playlistClips.filter(c=>c.type==='audio'&&c.audioAssetId&&this.playlistClipAudible(state,c));
    const seen=new Set<string>();
    for(const clip of audible){
      const id=clip.audioAssetId!;
      if(signal.aborted||seen.size>=24)return;
      if(seen.has(id)||this.decodedAssets.has(id)||this.rackDecoded.has(id))continue;
      seen.add(id);
      if(id===STARTER_ASSET_ID)await this.loadAudioAsset(id,STARTER_AUDIO_URL);
      else await this.prepareRackSample(id);
    }
  }
  public measureMix(state:DawState) {
    const groups=new Map<number,{squares:number; count:number; peak:number; roles:Set<string>}>();
    const anySolo=state.mixerChannels.some(c=>c.solo);
    for(const clip of state.playlistClips) {
      if(clip.type!=='audio'||!clip.audioAssetId||!this.playlistClipAudible(state,clip))continue;
      const track=state.playlistTracks.find(t=>t.id===clip.trackId);
      const mix=state.mixerChannels.find(c=>c.id===track?.mixerInsert);
      if(!track||!mix||mix.muted||mix.jdBypass||!mix.routedToMaster||anySolo&&!mix.solo)continue;
      const buffer=clip.pitch||clip.vocalFx?this.editedSources.get(clip.id):
        this.decodedAssets.get(clip.audioAssetId)??this.rackDecoded.get(clip.audioAssetId);
      if(!buffer)continue;
      const from=Math.min(buffer.length,Math.max(0,Math.floor(offsetSeconds(clip,state.bpm)*buffer.sampleRate)));
      const to=Math.min(buffer.length,from+Math.ceil(sourceSeconds(clip,state.bpm)*buffer.sampleRate));
      if(to<=from)continue;
      const m=groups.get(mix.id)??{squares:0,count:0,peak:0,roles:new Set<string>()};
      const stride=Math.max(1,Math.floor((to-from)/12000)), gain=Math.pow(10,(clip.audioTrimDb??0)/20);
      for(let channel=0;channel<Math.min(buffer.numberOfChannels,2);channel++){
        const samples=buffer.getChannelData(channel);
        for(let i=from;i<to;i+=stride){
          const sample=Math.abs(samples[i])*gain;
          m.squares+=sample*sample;m.count++;m.peak=Math.max(m.peak,sample);
        }
      }
      m.roles.add(track.category==='auto'?'mixed':track.category);
      groups.set(mix.id,m);
    }
    const db=(x:number)=>Math.round(Math.max(-100,Math.min(24,20*Math.log10(x)))*10)/10;
    return Array.from(groups,([id,m])=>({
      id,role:m.roles.size===1?[...m.roles][0]:'mixed',rms:db(Math.sqrt(m.squares/m.count)),
      peak:db(m.peak),fader:state.mixerChannels.find(c=>c.id===id)!.volumeDb,
    })).filter(m=>m.peak>-85);
  }
  public syncMixerState(state: MixerState = useDawStore.getState(), immediate = false): void {
    if(this.mixAudition?.base!==state.mixerChannels)this.mixAudition=undefined;
    if(this.mixAudition)state={...state,mixerChannels:this.mixAudition.channels};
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

    const groups=state.mixerChannels[0]?.jdSuite?.stacks;
    if(this.masterFilter)for(const ch of state.mixerChannels){
      const route=this.channels.get(ch.id)?.masterRoute;
      if(route)this.stacks.route(route,this.masterFilter,ch.jdSourceId??'insert:'+ch.id,groups);
    }
    this.stacks.prune(groups);
    const anySolo = !state.masterSolo && state.mixerChannels.some((c) => c.solo);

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

      // A muted sum group must silence its member's dry signal AND new
      // pre/post-fader sends. Otherwise the shared mix leaks wet audio even
      // when the group meter and direct output are muted.
      const groupMuted=groups?.some(g=>g.kind==='sum'&&g.mute&&g.members.includes(ch.jdSourceId??'insert:'+ch.id));
      const audible = !ch.muted && !groupMuted && (!anySolo || ch.solo);
      apply(nodes.preSend.gain, audible ? 1 : 0, now, 0.015);
      apply(nodes.fader.gain, audible ? dbToGain(ch.volumeDb) : 0, now, 0.015);
      apply(nodes.masterRoute.gain,ch.routedToMaster?1:0,now,0.015);
      apply(nodes.reverbSend.gain, reverbEnabled ? ch.reverbWet : 0, now, 0.02);
      apply(nodes.delaySend.gain, delayEnabled ? ch.delayWet : 0, now, 0.02);
    });
  }

  private playlistClipAudible(state: DawState, clip: PlaylistClip): boolean {
    const track = state.playlistTracks.find(t => t.id === clip.trackId);
    return !!track && !clip.muted && !track.muted && lowLightClipInSource(clip, state.lowLightSource) &&
      (track.solo || !state.playlistTracks.some(t => t.solo && !t.isAutomation));
  }

  public async refreshAllClipStretch() {
    const state=useDawStore.getState();
    if(this.ctx&&!state.isPlaying&&state.playlistClips.some(c=>c.type==='audio'&&['stretch','slice'].includes(audioMode(c,state.globalStretch)))) {
      await prepareClipTimeStretch(this.ctx);
      return;
    }
    await this.refreshClipStretch(state,state,true);
  }

  public async refreshClipStretch(state:DawState,previous:DawState,force=false) {
    const ctx=this.ctx;
    if(!ctx||!state.isPlaying||state.transportMode!=='song'||!this.transport.running)return;
    const before=new Map(previous.playlistClips.filter(c=>c.type==='audio').map(c=>[c.id,c]));
    const targets=new Set(state.playlistClips.filter(c=>{
      const old=before.get(c.id);
      return c.type==='audio'&&(force?audioMode(c,state.globalStretch)!=='none':old&&(c.sourceOffsetSeconds!==old.sourceOffsetSeconds||audioMode(c,state.globalStretch)!==audioMode(old,previous.globalStretch)||
        (c.lengthBars!==old.lengthBars||c.sourceDurationSeconds!==old.sourceDurationSeconds||c.sourceBpm!==old.sourceBpm)&&audioMode(c,state.globalStretch)!=='none'));
    }).map(c=>c.id));
    if(!targets.size)return;
    const change=++this.stretchChange, playback=this.playbackSession;
    if(state.playlistClips.some(c=>targets.has(c.id)&&['stretch','slice'].includes(audioMode(c,state.globalStretch))))
      await prepareClipTimeStretch(ctx);
    if(change!==this.stretchChange||playback!==this.playbackSession||!this.transport.running)return;
    const atTime=ctx.currentTime+.016;
    const live=useDawStore.getState();
    const tick=this.transport.tickAt(atTime);
    for(const entry of this.queuedAudio)if(entry.at>ctx.currentTime&&targets.has(entry.key)){
      entry.stop();this.queuedAudio.delete(entry);
    }
    for(const [token,entry] of this.playlistGates)if(targets.has(entry.clipId)){
      entry.gate.gain.setTargetAtTime(0,atTime,.009);
      // Retired voices must not be re-opened by the next drag or mute update.
      this.playlistGates.delete(token);
      entry.stopAt(atTime+.044);
    }
    targets.forEach(id=>this.lastPlayedClipTriggers.delete(id));
    const map=this.transport.tempo(),step=Math.floor(tick/TICKS_PER_STEP);
    this.scheduleStep(step,this.transport.timeAtTick(tickFromStep(step)),0,live,true,true,map,
      position=>this.transport.timeAtTick(position),tick,targets);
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
    this.auditionSignature=undefined;
    this.mapFloor=barTick(state.currentBar);
    this.currentSixteenth=Math.floor(this.mapFloor/TICKS_PER_STEP);
    if(state.transportMode==='pat' && this.currentSixteenth>=32){this.mapFloor=0;this.currentSixteenth=0;}
    this.lastPlayedClipTriggers.clear();
    this.resumeActiveClips = true;
    useDawStore.setState({ isPlaying: true, samplePlaybackWarning: null });
    const playingClips = state.playlistClips.filter(clip => lowLightClipInSource(clip,state.lowLightSource));
    const usedPatternIds = new Set(playingClips.map((clip) => clip.patternId));
    const rows = state.transportMode === 'pat' ? state.stepRows : [
      ...(state.legacyRackInSong ? state.stepRows : []),
      ...state.stepPatterns.filter((pattern) => usedPatternIds.has(pattern.id)).flatMap((pattern) => pattern.rows),
    ];
    const padIds = new Set(this.instrumentPadIds(playingClips));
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
          : await this.prepareRackSample(id, padIds.has(id));
        if (!ready) missing++;
      }
      if (session !== this.playbackSession || !useDawStore.getState().isPlaying) return;
      if (missing > 0) useDawStore.setState({
        samplePlaybackWarning: `${missing} audio file(s) could not be loaded. Those clips or channels will be silent.`,
      });
      const live=useDawStore.getState();
      if(live.transportMode==='song')try {await this.prepareEdits(live.playlistClips,session)}catch(e){
        if(session===this.playbackSession){this.stop();useDawStore.setState({samplePlaybackWarning:String(e)})}return;
      }
      if(live.playlistClips.some(c=>c.type==='audio'&&['stretch','slice'].includes(audioMode(c,live.globalStretch)))) await prepareClipTimeStretch(ctx);
      if(session!==this.playbackSession||!useDawStore.getState().isPlaying)return;
      try{
        await prepareSuite(ctx,dawRouting(live.mixerChannels,live))
        if(session!==this.playbackSession||!useDawStore.getState().isPlaying)return
        const score=getTempoMap(live,live.transportMode==='pat'),at=ctx.currentTime+.045
        this.mountSuite(ctx,live,at,score.ticksToSeconds(this.mapFloor))
        this.transport.start(score,at,this.mapFloor)
      }catch(e){if(session===this.playbackSession){this.stop();useDawStore.setState({samplePlaybackWarning:String(e)})}return}
      this.schedulerTick();
      this.schedulerTimer = window.setInterval(() => this.schedulerTick(), 23);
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

  public stop(rewind=false): void {
    ++this.playbackSession;
    this.auditionSignature=undefined;
    if(this.suite){
      this.suite.close()
      this.suite=undefined
      for(const strip of this.channels.values()){strip.input.disconnect();strip.input.connect(strip.eqLow)}
      this.masterGain?.disconnect()
      if(this.masterLimiter)this.masterGain?.connect(this.masterLimiter)
    }
    this.transport.stop();
    this.queuedNotes.forEach(entry=>entry.node.disconnect());
    this.queuedNotes.clear();
    this.tempoVoices.forEach(entry=>entry.stop());
    this.tempoVoices.clear();
    this.queuedAudio.clear();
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
    const state=useDawStore.getState();
    useDawStore.setState({isPlaying:false,automatedBpm:undefined,
      ...(rewind?{currentBar:state.transportMode==='pat'?1:state.loopStartBar,currentStep:0}:{})});
  }

  public panic():void {
    this.stop(true);
    const ctx=this.ctx as AudioContext|null;
    this.ctx=null;
    this.stacks.close();
    this.channels.clear();
    this.peakTap?.disconnect();
    this.peakTap=null;
    this.readingAt=-Infinity;
    if(ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});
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
    void this.loadAudioAsset(assetId, url).then(async (buf) => {
      if (!buf || !this.ctx) return;
      const ctx=this.ctx as AudioContext;
      if(!await this.prepareAudition(ctx))return;
      const nodes = this.channels.get(insertId);
      if (!nodes) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(nodes.input);
      src.start();
      this.activeBufferSources.add(src);
      src.onended = () => this.activeBufferSources.delete(src);
    });
  }

  public seek(bar:number) {
    const s=useDawStore.getState();
    if(s.isPlaying)this.stop();
    useDawStore.setState({currentBar:bar,currentStep:Math.floor((bar-1)*16)%32});
    if(s.isPlaying)this.start();
  }

  public tempoChanged(state:DawState):void {
    const ctx=this.ctx;
    if(!ctx||!this.transport.running||!state.isPlaying)return;
    const now=ctx.currentTime;
    const score=getTempoMap(state,state.transportMode==='pat');
    const tick=this.transport.updateMap(score,now+.004);
    this.suite?.reposition(now+.004,score.ticksToSeconds(tick),score);
    this.mapFloor=tick;
    this.currentSixteenth=Math.floor(tick/TICKS_PER_STEP);
    this.resumeActiveClips=false;
    for(const entry of this.queuedNotes) if(entry.at>now+.004) {
      entry.node.disconnect();this.queuedNotes.delete(entry);
    }
    for(const entry of this.queuedAudio) if(entry.at>now+.004){
      entry.stop();this.queuedAudio.delete(entry);this.lastPlayedClipTriggers.delete(entry.key);
    }
    this.tempoVoices.forEach(entry=>{
      entry.cancel(now+.004);
      if(entry.at<=now+.004)entry.set(this.transport.tempo().bpmAtTick(tick)/entry.sourceBpm,now+.004);
    });
    this.schedulerTick();
  }

  private routeScheduled(output:AudioNode, at:number, duration:number, realtime:boolean):AudioNode {
    if(!realtime||!this.ctx)return output;
    const node=this.ctx.createGain();
    node.connect(output);
    this.queuedNotes.add({at,until:at+duration+.25,node});
    return node;
  }

  private schedulerTick(): void {
    if (!this.ctx||!this.transport.running) return;
    const state = useDawStore.getState();
    if (!state.isPlaying) return;
    const now=this.ctx.currentTime;
    const tickNow=this.transport.tickAt(now);
    if(this.transport.timeAtTick(tickFromStep(this.currentSixteenth)) < now-.045){
      this.currentSixteenth=Math.floor(tickNow/TICKS_PER_STEP);
      this.mapFloor=tickNow;this.resumeActiveClips=true;
    }
    const map=this.transport.tempo();
    useDawStore.setState({currentBar:gridBar(tickNow),currentStep:Math.floor(tickNow/TICKS_PER_STEP)%32,
      automatedBpm:Math.round(map.bpmAtTick(tickNow)*100)/100,elapsedSeconds:map.ticksToSeconds(tickNow)});
    for(const entry of this.queuedNotes)if(entry.until<=now){entry.node.disconnect();this.queuedNotes.delete(entry);}
    for(const entry of this.queuedAudio)if(entry.at<=now)this.queuedAudio.delete(entry);
    const cycleStart=state.transportMode==='pat'?0:state.loopEnabled?(state.loopStartBar-1)*16:0;
    const cycleEnd=state.transportMode==='pat'?32:state.loopEnabled?Math.max(cycleStart+1,(state.loopEndBar-1)*16):songCycleSteps(state.playlistClips,map,state.globalStretch);
    for(let i=0;i<64;i++){
      if(this.currentSixteenth>=cycleEnd){
        const wrapAt=this.transport.timeAtTick(tickFromStep(cycleEnd));
        if(wrapAt>=now+.17)break;
        this.currentSixteenth=cycleStart;this.mapFloor=tickFromStep(cycleStart);
        this.suite?.reposition(wrapAt,map.ticksToSeconds(this.mapFloor));
        this.transport.wrap(wrapAt,this.mapFloor);this.resumeActiveClips=true;this.lastPlayedClipTriggers.clear();
        // Keep normal clip tails, but stop overlapping sources at the loop boundary.
        for(const entry of this.playlistGates.values()){
          if(entry.finish>wrapAt)entry.stopAt(wrapAt);
        }
      }
      const current=tickFromStep(this.currentSixteenth);
      const time=this.transport.timeAtTick(current);
      if(time>=now+.17)break;
      const stepSec=map.ticksToSeconds(current+TICKS_PER_STEP)-map.ticksToSeconds(current);
      const floor=this.mapFloor;
      const at=(tick:number)=>time+map.ticksToSeconds(tick)-map.ticksToSeconds(current);
      this.scheduleStep(this.currentSixteenth,time,stepSec,state,true,this.resumeActiveClips,map,at,floor);
      this.resumeActiveClips=false;
      this.currentSixteenth++;
    }
  }

  private scheduleStep(globalStep: number, rawTime: number, sixteenthSec: number, state: DawState, realtime: boolean,
    resumeActiveClips = false, map=getTempoMap(state), at=(tick:number)=>map.ticksToSeconds(tick), floor=0, audioOnly?:Set<string>, dryOutput?:AudioNode): void {
    if (!this.ctx) return;
    const stepIn32 = ((globalStep % 32) + 32) % 32;
    const stepIn64 = ((globalStep % 64) + 64) % 64;
    const barPos = 1 + globalStep / 16;

    const swingOffset = stepTimeWithSwing(stepIn32, sixteenthSec, state.swing) - stepIn32 * sixteenthSec;
    const t = rawTime + swingOffset;

    const tick=tickFromStep(globalStep), hasWholeStep=tick>=floor-1e-6;
    if(!audioOnly){
    if(hasWholeStep) this.applyAutomationAtBar(barPos, t, state);
    if(state.metronomeEnabled && realtime) this.metronome(tick,state,at,floor);
    for(const voice of this.tempoVoices) if(voice.at<=rawTime&&hasWholeStep)
      voice.set(map.bpmAtTick(tick)/voice.sourceBpm,Math.max(this.ctx.currentTime,rawTime));

    const kickTrackActive = !state.playlistTracks.find(track=>track.id===1)?.muted;
    const percTrackActive = !state.playlistTracks.find(track=>track.id===2)?.muted;
    const rackSolo=state.stepRows.some(row=>row.solo);
    if (hasWholeStep && (state.transportMode === 'pat' || (state.legacyRackInSong && state.lowLightSource !== 'original'))) state.stepRows.forEach((row) => {
      if (row.muted || (rackSolo && !row.solo)) return;
      if (state.transportMode === 'song' && row.category === 'drums' && !kickTrackActive && !percTrackActive) {
        return;
      }
      if (row.steps[stepIn32]) {
        const ch = this.channels.get(row.mixerInsert);
        if (ch && this.ctx) {
          this.playRackRow(row, this.routeScheduled(ch.input,t,this.rackVoiceSeconds(row,row.pitches[stepIn32]??0),realtime), t, row.velocities[stepIn32] ?? 0.8, row.pitches[stepIn32] ?? 0);
        }
      }
    });

    if (hasWholeStep && state.transportMode === 'song' && state.lowLightSource !== 'original') {
      for (const { row, step } of getPatternHits(globalStep, state.playlistClips, state.playlistTracks, state.stepPatterns)) {
        const channel = this.channels.get(row.mixerInsert);
        if (channel) this.playRackRow(row, this.routeScheduled(channel.input,t,this.rackVoiceSeconds(row,row.pitches[step]??0),realtime), t, row.velocities[step] ?? 0.8, row.pitches[step] ?? 0);
      }
    }

    const pianoClips = state.playlistClips.filter(clip => clip.pianoRoll && !clip.midi);
    const pianoSteps: number[] = [];
    if (!pianoClips.length && !state.pianoRollNotes.some(n => n.voice)) {
      if (!state.playlistTracks.find(track=>track.id===7)?.muted) pianoSteps.push(stepIn64);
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
    if (hasWholeStep && pianoSteps.length && (state.transportMode === 'pat' || state.lowLightSource !== 'original')) state.pianoRollNotes.forEach((note) => {
        if (note.midiClipId || note.muted || !pianoSteps.includes(Math.round(note.startStep))) return;
        const ch = this.channels.get(note.voice === 'sub' ? 5 : note.chordLabel || note.voice === 'keys' ? 7 : 9) ?? this.channels.get(9);
        if (!ch || !this.ctx) return;
        const strumDelay = note.chordLabel ? state.strumAmount * 0.03 * (note.pitch % 5) : 0;
        const durSec = Math.max(0.08,(at(tick+note.durationSteps*TICKS_PER_STEP)-at(tick))*(0.6+note.release*0.5));
        triggerSynthVoice(this.ctx, this.routeScheduled(ch.input,t+strumDelay,durSec+.6,realtime), note.pitch, t + strumDelay, durSec, note.velocity * 0.65,
          note.voice ?? (note.chordLabel ? 'chord' : 'lead'), note.slideTo);
    });

    if (state.transportMode === 'song') this.scheduleMidi(globalStep, state, realtime, at, floor);
    }

    if (state.transportMode === 'song') {
      state.playlistClips.forEach((clip) => {
        if (audioOnly&&!audioOnly.has(clip.id))return;
        if (!clip.audioAssetId || !lowLightClipInSource(clip,state.lowLightSource)) return;
        const audible = this.playlistClipAudible(state, clip);
        if (!realtime && !audible) return;
        const start=barTick(clip.startBar), mode=audioMode(clip,state.globalStretch);
        const trigKey=clip.id;
        const position=resumeActiveClips?Math.max(floor,tick):tick;
        const nowSong=map.ticksToSeconds(position);
        const startSong=map.ticksToSeconds(start);
        const nominalEnd=start+clip.lengthBars*16*TICKS_PER_STEP;
        const duration=sourceSeconds(clip,state.bpm);
        const endSong=mode==='none'?startSong+duration:map.ticksToSeconds(nominalEnd);
        const startsWithin=start>=floor-1e-6&&start>=tick-1e-6&&start<tick+TICKS_PER_STEP-1e-6;
        if(!startsWithin&&!(resumeActiveClips&&start<position&&endSong>nowSong))return;
        if(this.lastPlayedClipTriggers.has(trigKey))return;
        const buf=clip.pitch||clip.vocalFx?this.editedSources.get(clip.id):this.decodedAssets.get(clip.audioAssetId)??this.rackDecoded.get(clip.audioAssetId);
        const track=state.playlistTracks.find(tr=>tr.id===clip.trackId);
        const out=track&&(this.channels.get(track.mixerInsert));
        const ctx=this.ctx;
        if(!buf||!track||(!dryOutput&&!out)||!ctx)return;
        const beginTick=Math.max(position,start), when=at(beginTick);
        const ref=clipPlaybackBpm(clip,state.bpm);
        const elapsedOutput=Math.max(0,map.ticksToSeconds(beginTick)-startSong);
        const elapsedSource=mode==='none'?elapsedOutput:(beginTick-start)*60/(960*ref);
        const offset=offsetSeconds(clip,state.bpm)+elapsedSource;
        const remaining=Math.min(buf.duration-offset,duration-elapsedSource);
        if(remaining<=0)return;
        this.lastPlayedClipTriggers.add(trigKey);
        const gate=ctx.createGain(), envelope=ctx.createGain();
        gate.gain.value=audioOnly&&!dryOutput?0:audible?1:0;
        if(audioOnly&&!dryOutput&&audible)gate.gain.setTargetAtTime(1,when,.009);
        envelope.connect(gate).connect(dryOutput??out!.input);
        const level=Math.pow(10,(clip.audioTrimDb??0)/20);
        const timing=Math.max(0,endSong-startSong);
        const fadeIn=Math.min(clip.audioFadeInSeconds??0,timing/2);
        const fadeOut=Math.min(clip.audioFadeOutSeconds??0,timing/2);
        const endOffset=timing-fadeOut;
        const initial=fadeIn>0&&elapsedOutput<fadeIn?elapsedOutput/fadeIn:
          fadeOut>0&&elapsedOutput>endOffset?Math.max(0,(timing-elapsedOutput)/fadeOut):1;
        envelope.gain.setValueAtTime(level*initial,when);
        if(fadeIn>elapsedOutput)envelope.gain.linearRampToValueAtTime(level,when+fadeIn-elapsedOutput);
        if(fadeOut>0){
          if(endOffset>elapsedOutput)envelope.gain.setValueAtTime(level,when+endOffset-elapsedOutput);
          envelope.gain.linearRampToValueAtTime(0,when+timing-elapsedOutput);
        }
        let source:AudioBufferSourceNode|undefined;
        const stretch=mode==='stretch'||mode==='slice'?createClipTimeStretch(ctx,buf,mode,envelope):null;
        if(!realtime&&!stretch&&(mode==='stretch'||mode==='slice')){
          envelope.disconnect();gate.disconnect();
          throw Error('This clip cannot be exported with pitch-preserving stretch. Choose Resample or split the source first.');
        }
        let token:AudioBufferSourceNode|GainNode=gate;
        const entry={at:when,key:trigKey,sourceBpm:ref,stop:(time?:number)=>{
          try{if(stretch)stretch.stop(time);else source?.stop(time);}catch{}
        },set:(ratio:number,time:number)=>{
          if(stretch)stretch.setRateAtTime(ratio,time);else source?.playbackRate.setValueAtTime(ratio,time);
        },cancel:(time:number)=>{
          if(stretch)stretch.cancelRateAutomationFrom(time);else source?.playbackRate.cancelScheduledValues(time);
        }};
        const clean=()=>{
          this.playlistGates.delete(token);
          this.tempoVoices.delete(entry);
          if(source){this.activeBufferSources.delete(source);source.disconnect();}
          envelope.disconnect();gate.disconnect();
        };
        if(stretch){
          stretch.onended=clean;entry.set(map.bpmAtTick(beginTick)/ref,when);stretch.start(when,offset,remaining);
        }else{
          source=ctx.createBufferSource();token=source;source.buffer=buf;
          if(mode!=='none')entry.set(map.bpmAtTick(beginTick)/ref,when);
          if((mode==='stretch'||mode==='slice')&&realtime&&useDawStore.getState().samplePlaybackWarning===null)
            useDawStore.setState({samplePlaybackWarning:'Pitch-preserving stretch is unavailable for one or more clips. Resample fallback is active.'});
          source.connect(envelope);source.onended=clean;source.start(when,offset,remaining);
          this.activeBufferSources.add(source);
        }
        if(mode!=='none')this.tempoVoices.add(entry);
        if(realtime){
          this.playlistGates.set(token,{clipId:clip.id,trackId:track.id,gate,audible,finish:when+timing-elapsedOutput,stopAt:entry.stop});
          const queued={at:when,key:trigKey,stop:()=>{entry.stop();clean();}};
          this.queuedAudio.add(queued);
        }
      });
    }
  }

  private instrumentPadIds(clips: PlaylistClip[]): string[] {
    return clips.flatMap((clip) => clip.midi?.jdInstrument?.pads?.flatMap((pad) =>
      pad.sampleAssetId ? [pad.sampleAssetId] : [],
    ) ?? []);
  }

  private midiAssetIds(clips: PlaylistClip[]): string[] {
    return clips.flatMap((c) =>
      c.midi
        ? [
            ...(c.midi.sampleId ? [c.midi.sampleId] : []),
            ...Object.values(c.midi.drums ?? {}).map((v) => v.id),
            ...(c.midi.jdInstrument?.pads?.flatMap((p) => (p.sampleAssetId ? [p.sampleAssetId] : [])) ?? []),
          ]
        : [],
    );
  }

  public async getChannelHost(mixerInsert:number):Promise<{ctx:AudioContext;dest:AudioNode}>{
    const ctx=this.init();
    this.syncMixerState();
    if(!await this.prepareAudition(ctx))throw Error('The mixer effects are not ready. Retry after playback loads.');
    const ch=this.channels.get(mixerInsert);
    if(!ch)throw Error('This instrument has no valid mixer insert.');
    return {ctx,dest:ch.input};
  }

  public async getInstrumentHost(mixerInsert: number, storedIds: string[], choices: string[]) {
    const host = await this.getChannelHost(mixerInsert);
    const ids = [...new Set([...storedIds, ...choices])];
    await Promise.all(ids.map((id) => this.prepareRackSample(id, storedIds.includes(id))));
    return host;
  }

  public getSampleBuffer(assetId: string): AudioBuffer | undefined {
    return this.rackDecoded.get(assetId) ?? this.decodedAssets.get(assetId);
  }

  private scheduleMidi(step:number,s:DawState,realtime:boolean,at:(tick:number)=>number,floor:number) {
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
        const position=start+note.startStep-offset;
        const midiTick=tickFromStep(position);
        if(Math.floor(position+1e-8)!==step||position>=start+clip.lengthBars*16||midiTick<floor-1e-6) continue;
        const when=at(midiTick),duration=at(tickFromStep(position+Math.min(note.durationSteps,start+clip.lengthBars*16-position)))-when;
        this.playMidiNote(clip,note,this.routeScheduled(output,when,duration+(clip.midi?.jdInstrument?5:1.6),realtime),when,duration,s.bpm);
      }
    }
  }

  private playMidiNote(clip: PlaylistClip, note: Pick<PianoRollNote,'pitch'|'velocity'|'midiChannel'>, output: AudioNode, at: number, duration: number, bpm = useDawStore.getState().bpm) {
    const ctx=this.ctx, midi=clip.midi;
    if(!ctx||!midi) return;
    if(midi.jdInstrument){
      scheduleInstrumentNote(
        ctx,
        output,
        midi.jdInstrument,
        note.pitch,
        at,
        Math.max(0.05, duration),
        Math.min(1, note.velocity),
        bpm,
        (id) => this.rackDecoded.get(id) ?? this.decodedAssets.get(id),
        note.midiChannel ?? 0,
      );
      return;
    }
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
    const ctx=this.init();
    void (async()=>{
      const instrument=midiChannel===9 ? clip.midi?.drums?.[pitch]?.id : clip.midi?.sampleId;
      if(!clip.midi?.jdInstrument&&instrument&&!await this.prepareRackSample(instrument))return;
      if(!await this.prepareAudition(ctx))return;
      const s=useDawStore.getState(),mixer=s.playlistTracks.find(t=>t.id===clip.trackId)?.mixerInsert;
      const output=mixer===undefined?undefined:this.channels.get(mixer)?.input;
      if(!output)return;
      this.playMidiNote(clip,{pitch,velocity:.8,midiChannel},output,ctx.currentTime+.01,.45,s.bpm);
    })().catch(error=>useDawStore.setState({samplePlaybackWarning:String(error)}));
  }

  private metronome(tick:number,state:DawState,at:(tick:number)=>number,floor:number) {
    const ctx=this.ctx;
    if(!ctx)return;
    const unit=metronomeBeatTicks(state.timeSignature),measure=unit*state.timeSignature.numerator;
    for(let beat=Math.ceil((Math.max(tick,floor)-1e-6)/unit)*unit;beat<tick+TICKS_PER_STEP-1e-6;beat+=unit){
      const when=at(beat),osc=ctx.createOscillator(),env=ctx.createGain();
      const accented=beat%measure===0;
      osc.frequency.value=accented?1550:1040;
      env.gain.setValueAtTime(accented?.115:.065,when);
      env.gain.exponentialRampToValueAtTime(.0001,when+.035);
      osc.connect(env).connect(this.routeScheduled(ctx.destination,when,.06,true));
      osc.start(when);osc.stop(when+.045);
      osc.onended=()=>{osc.disconnect();env.disconnect();};
    }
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

  /** Print selected audio before the insert, so the existing mixer is applied only once. */
  public async consolidatePlaylistAudio(ids:ReadonlySet<string>):Promise<PlaylistClip> {
    const original=useDawStore.getState();
    const clips=original.playlistClips.filter(c=>ids.has(c.id));
    if(!clips.length||clips.some(c=>c.type!=='audio'||!c.audioAssetId||c.muted||c.trackId!==clips[0].trackId||
      !lowLightClipInSource(c,original.lowLightSource)))throw Error('Select unmuted audio clips on one track to consolidate.');
    const track=original.playlistTracks.find(t=>t.id===clips[0].trackId);
    if(!track||track.muted||track.isAutomation)throw Error('The audio track must be active.');
    const state:DawState={...original,masterMuted:false,playlistClips:clips,playlistTracks:[{...track,solo:false}],transportMode:'song',loopEnabled:false};
    const map=getTempoMap(state);
    const startBar=Math.min(...clips.map(c=>c.startBar));
    const firstTick=barTick(startBar), start=map.ticksToSeconds(firstTick);
    const end=Math.max(...clips.map(c=>audioMode(c,state.globalStretch)==='none'?
      map.ticksToSeconds(barTick(c.startBar))+sourceSeconds(c,state.bpm):
      map.ticksToSeconds(barTick(c.startBar+c.lengthBars))));
    const length=end-start,rate=44100;
    if(!Number.isFinite(length)||length<=0||length>230)throw Error('Consolidation is limited to 3:50 of selected audio.');
    const ctx=new OfflineAudioContext(2,Math.ceil(length*rate),rate);
    const render=new DawAudioEngine();
    render.ctx=ctx;
    const needsStretch=clips.some(c=>['stretch','slice'].includes(audioMode(c,state.globalStretch)));
    if(needsStretch&&!await prepareClipTimeStretch(ctx))throw Error('This browser cannot print pitch-preserving stretch.');
    for(const clip of clips){
      const asset=clip.audioAssetId!;
      let wave=this.decodedAssets.get(asset)??this.rackDecoded.get(asset);
      if(!wave&&asset===STARTER_ASSET_ID){
        const fetchResult=await fetch(STARTER_AUDIO_URL);
        if(fetchResult.ok)wave=await ctx.decodeAudioData(await fetchResult.arrayBuffer());
      }
      if(!wave&&asset.startsWith('playlist:vocal:')){
        const {readVocalAudio}=await import('../vocal/storage');
        wave=(await readVocalAudio(asset.slice('playlist:vocal:'.length)))??undefined;
      }
      if(!wave){const file=await readRackSample(asset);if(file)wave=await ctx.decodeAudioData(await file.arrayBuffer());}
      if(!wave||wave.numberOfChannels>2)throw Error('One selected audio file is not available in this browser.');
      render.decodedAssets.set(asset,wave);
    }
    await render.prepareEdits(clips);
    const at=(tick:number)=>Math.max(0,map.ticksToSeconds(tick)-start);
    for(let i=Math.floor(firstTick/TICKS_PER_STEP);i<=Math.ceil(map.secondsToTicks(end)/TICKS_PER_STEP);i++){
      const tick=tickFromStep(i),time=at(tick);
      for(const voice of render.tempoVoices)if(voice.at<=time)voice.set(map.bpmAtTick(tick)/voice.sourceBpm,time);
      render.scheduleStep(i,time,at(tick+TICKS_PER_STEP)-time,state,false,false,map,at,firstTick,new Set(ids),ctx.destination);
    }
    const wave=await ctx.startRendering();
    const current=useDawStore.getState();
    if(current.historyEpoch!==original.historyEpoch||current.playlistClips!==original.playlistClips||
      current.tempoMap!==original.tempoMap||current.tempoAutomation!==original.tempoAutomation||current.bpm!==original.bpm)
      throw Error('The project changed while rendering. Nothing was replaced.');
    const asset=PLAYLIST_SAMPLE_PREFIX+crypto.randomUUID();
    await writeRackSample(asset,new File([encodeStereoWav(wave)],'Consolidated.wav',{type:'audio/wav'}));
    const result=this.cachePlaylistSample(asset,wave);
    return {id:crypto.randomUUID(),trackId:track.id,name:'Consolidated audio',type:'audio',startBar,
      lengthBars:gridBar(map.secondsToTicks(end))-startBar,color:clips[0].color,stretchMode:'none',
      sourceDurationSeconds:result.seconds,audioAssetId:result.id,waveformPeaks:result.peaks,waveformSourceSeconds:result.seconds};
  }

  /** Render the current Playlist once, from bar 1, without touching live transport. */
  public async exportArrangementWav(): Promise<Blob> {
    return this.renderArrangementWav(useDawStore.getState());
  }

  public async exportMixerStems(ids:number[],signal:AbortSignal,progress:(s:string)=>void){
    const state=useDawStore.getState();
    if(state.isRecording)throw Error('Stop recording before exporting.');
    const {stemZip}=await import('./stemZip');
    const solo=state.mixerChannels.some(ch=>ch.solo);
    const rows=state.mixerChannels.filter(ch=>ids.includes(ch.id)&&!ch.muted&&(!solo||ch.solo));
    if(rows.length!==new Set(ids).size)throw Error('A selected insert is muted or unavailable.');
    return stemZip(rows.map(row=>({
      name:row.name,
      render:()=>this.renderArrangementWav({...state,
        mixerChannels:state.mixerChannels.map(ch=>({...ch,solo:ch.id===row.id,muted:ch.id!==row.id}))
      },undefined,signal)
    })),signal,progress);
  }

  public async renderMixExcerpt(state:DawState,bar:number):Promise<Blob>{
    if(!Number.isSafeInteger(bar)||bar<1||bar>256)throw Error('Kies een maat van 1 tot 256.');
    return this.renderArrangementWav(state,{bar,seconds:8});
  }

  private async renderArrangementWav(input:DawState,excerpt?:{bar:number;seconds:number},signal?:AbortSignal):Promise<Blob> {
    const state: DawState = { ...input, transportMode: 'song', loopEnabled: false };
    const clips = state.playlistClips.filter((clip) =>
      !clip.muted && lowLightClipInSource(clip,state.lowLightSource) && state.playlistTracks.some((track) => track.id === clip.trackId && !track.muted));
    const stepsPerBar = 16;
    const tempo=getTempoMap(state);
    const stepSeconds = 60 / state.bpm / 4;
    if (!Number.isFinite(stepSeconds) || stepSeconds <= 0) throw new Error('Choose a valid tempo.');
    const steps = Math.max(stepsPerBar, state.legacyRackInSong ? 64 : 0,
      arrangementEndSteps(clips,tempo,state.globalStretch));
    if (!Number.isSafeInteger(steps) || steps > MAX_PRODUCTION_BARS*16) throw new Error('This arrangement is too long to export.');
    const rangeStart=excerpt?tempo.ticksToSeconds(barTick(excerpt.bar)):0;
    const floor=excerpt?tickFromStep(Math.floor(tempo.secondsToTicks(Math.max(0,rangeStart-2))/TICKS_PER_STEP)):0;
    const renderStart=tempo.ticksToSeconds(floor);
    if(excerpt&&rangeStart>=tempo.ticksToSeconds(tickFromStep(steps)))throw Error('Deze maat valt buiten het arrangement.');
    const rangeEnd=rangeStart+(excerpt?.seconds??0);
    const relevant=excerpt?clips.filter(c=>{
      const start=tempo.ticksToSeconds(barTick(c.startBar));
      const end=audioMode(c,state.globalStretch)==='none'&&c.type==='audio'?start+sourceSeconds(c,state.bpm):
        tempo.ticksToSeconds(barTick(c.startBar+c.lengthBars));
      return start<rangeEnd&&end>renderStart;
    }):clips;
    if(excerpt)state.playlistClips=relevant;
    const patternIds = new Set(relevant.map((clip) => clip.patternId));
    const rows = [
      ...(state.legacyRackInSong ? state.stepRows : []),
      ...state.stepPatterns.filter((pattern) => patternIds.has(pattern.id)).flatMap((pattern) => pattern.rows),
    ];
    const padIds = new Set(this.instrumentPadIds(relevant));
    const rackIds = [...new Set([...rows.flatMap((row) => row.audioAssetId && !row.muted ? [row.audioAssetId] : []), ...this.midiAssetIds(relevant)])];
    const sampleRate = excerpt?24000:44100;
    const decoder = new OfflineAudioContext(2, 1, sampleRate);
    const offline = new DawAudioEngine();
    let end = tempo.ticksToSeconds(tickFromStep(steps));
    for (const id of rackIds) {
      let buffer = this.getSampleBuffer(id);
      if (!buffer) {
        if(id.startsWith('spliced:')) buffer=await decoder.decodeAudioData(await fetchPrivateMidiSample(id.slice(8)));
        else {
          const sample = await readRackSample(id);
          if (sample?.size && sample.size <= MAX_RACK_SAMPLE_BYTES) buffer = await decoder.decodeAudioData(await sample.arrayBuffer());
          else if (padIds.has(id)) buffer = (await this.readVocalPad(id)) ?? undefined;
          if (!buffer) throw new Error('An arrangement sample is missing in this browser.');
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
    for (const clip of relevant) {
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
      end = Math.max(end, tempo.ticksToSeconds(barTick(clip.startBar)) + (audioMode(clip,state.globalStretch)==='none'?sourceSeconds(clip,state.bpm):0));
    }
    const routing=dawRouting(state.mixerChannels,state),config=plan(routing,sampleRate)
    const duration = excerpt?rangeEnd-renderStart:end + Math.max(4,config.tail); // Includes compressor release and normal reverb/delay tails.
    if (!Number.isFinite(duration) || duration > 240) throw new Error('WAV export is limited to four minutes including effects.');
    const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate)+config.total, sampleRate);
    await prepareSuite(ctx,routing)
    if(relevant.some(c=>c.type==='audio'&&['stretch','slice'].includes(audioMode(c,state.globalStretch)))) {
      if(!await prepareClipTimeStretch(ctx))throw Error('WAV export cannot preserve pitch on this browser. Choose Resample explicitly.');
    }
    await offline.prepareEdits(relevant);
    offline.buildGraph(ctx, state, false);
    offline.mountSuite(ctx,state,0,renderStart)
    const at=(tick:number)=>Math.max(0,tempo.ticksToSeconds(tick)-renderStart);
    const first=Math.floor(floor/TICKS_PER_STEP);
    const last=excerpt?Math.min(steps,Math.ceil(tempo.secondsToTicks(rangeEnd)/TICKS_PER_STEP)):steps;
    for (let i=first;i<last;i++){
      const now=at(tickFromStep(i));
      offline.scheduleStep(i,now,at(tickFromStep(i+1))-now,state,false,Boolean(excerpt)&&i===first,tempo,at,floor);
    }
    signal?.throwIfAborted();
    const result=trimLatency(await ctx.startRendering(),config.total);
    signal?.throwIfAborted();
    if(!excerpt)return encodeStereoWav(result);
    const from=Math.round((rangeStart-renderStart)*sampleRate);
    const length=Math.min(Math.round(excerpt.seconds*sampleRate),result.length-from);
    if(length<sampleRate/4)throw Error('Deze passage is te kort.');
    const left=result.getChannelData(0).subarray(from,from+length),right=result.getChannelData(1).subarray(from,from+length);
    if(!left.some((sample,i)=>Math.abs(sample)>.0005||Math.abs(right[i])>.0005))throw Error('Deze passage bevat geen hoorbare mix.');
    return encodeStereoWav({length,sampleRate,getChannelData:(channel)=>channel===0?left:right});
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

  private async readVocalPad(id: string): Promise<AudioBuffer | null> {
    const { readVocalAudio } = await import('../vocal/storage');
    const decoded = await readVocalAudio(id);
    return decoded && decoded.duration <= MAX_RACK_SAMPLE_SECONDS && decoded.numberOfChannels <= 2 ? decoded : null;
  }

  public async prepareRackSample(id: string, vocalPad = false): Promise<boolean> {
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
      const decoded = blob && this.ctx && blob.size <= (playlist ? MAX_PLAYLIST_SAMPLE_BYTES : MAX_RACK_SAMPLE_BYTES)
        ? await this.ctx.decodeAudioData(await blob.arrayBuffer()) : vocalPad ? await this.readVocalPad(id) : null;
      if (!decoded) return false;
      if (decoded.duration > (playlist ? MAX_PLAYLIST_SAMPLE_SECONDS : MAX_RACK_SAMPLE_SECONDS) || decoded.numberOfChannels > 2) return false;
      this.rackDecoded.set(id, decoded);
      return true;
    } catch {
      return false;
    }
  }

  private rackVoiceSeconds(row:StepSequencerRow,pitch:number):number{
    const audio=row.audioAssetId&&this.rackDecoded.get(row.audioAssetId);
    return audio?audio.duration/Math.pow(2,pitch/12):2.5;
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
    void (async()=>{
      if(row.audioAssetId&&!await this.prepareRackSample(row.audioAssetId))return;
      if(!await this.prepareAudition(ctx))return;
      const latest=useDawStore.getState().stepRows.find(r=>r.id===rowId);
      const ch=latest&&this.channels.get(latest.mixerInsert);
      if(latest&&ch)this.playRackRow(latest,ch.input,ctx.currentTime+.005,velocity,0);
    })().catch(error=>useDawStore.setState({samplePlaybackWarning:String(error)}));
  }

  public triggerPianoKey(midiPitch: number, velocity = 0.82, voice?: 'keys' | 'sub'): void {
    const ctx = this.init();
    this.syncMixerState();
    const isKeys = useDawStore.getState().pianoRollNotes.some(note => note.voice === 'keys');
    const ch = this.channels.get(voice === 'sub' ? 5 : isKeys || voice === 'keys' ? 7 : 9);
    if(ch)void this.prepareAudition(ctx).then(ready=>{if(ready)triggerSynthVoice(ctx,ch.input,midiPitch,ctx.currentTime+.005,.36,velocity,voice??(isKeys?'keys':'lead'));});
  }

  public sampleChannelSpectrum(channelId: number, target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.ctx || this.ctx.state !== 'running') {
      target.fill(0);
      return false;
    }
    if (channelId === 0) {
      if (!this.masterFftAnalyser) {
        target.fill(0);
        return false;
      }
      this.masterFftAnalyser.getByteFrequencyData(this.fftData);
      const len = Math.min(target.length, this.fftData.length);
      for (let i = 0; i < len; i++) target[i] = this.fftData[i];
      return true;
    }
    const nodes = this.channels.get(channelId);
    if (!nodes) {
      target.fill(0);
      return false;
    }
    nodes.analyser.getByteFrequencyData(target);
    return true;
  }

  public sampleMeters(): void {
    if (!this.ctx || this.ctx.state !== 'running') {
      this.masterLevelL = this.masterLevelR = 0;
      this.masterGainReduction = 0;
      this.reverbWetPeak = this.reverbWetRms = 0;
      this.delayWetPeak = this.delayWetRms = 0;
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
    this.masterGainReduction = Math.abs(this.masterLimiter?.reduction ?? 0);

    if (this.reverbTapAnalyser) {
      this.reverbTapAnalyser.getFloatTimeDomainData(this.fxTapBuf);
      let pk = 0, sq = 0;
      for (let i = 0; i < this.fxTapBuf.length; i++) {
        const v = this.fxTapBuf[i];
        const a = Math.abs(v);
        if (a > pk) pk = a;
        sq += v * v;
      }
      this.reverbWetPeak = pk;
      this.reverbWetRms = Math.sqrt(sq / this.fxTapBuf.length);
    }

    if (this.delayTapAnalyser) {
      this.delayTapAnalyser.getFloatTimeDomainData(this.fxTapBuf);
      let pk = 0, sq = 0;
      for (let i = 0; i < this.fxTapBuf.length; i++) {
        const v = this.fxTapBuf[i];
        const a = Math.abs(v);
        if (a > pk) pk = a;
        sq += v * v;
      }
      this.delayWetPeak = pk;
      this.delayWetRms = Math.sqrt(sq / this.fxTapBuf.length);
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
export const connectSharedMixer = DawAudioEngine.connectedMixer;

let pendingStretchBase:DawState|undefined;
let pendingStretchTimer:ReturnType<typeof setTimeout>|undefined;
// Audio state must not depend on which panel happens to be mounted.
useDawStore.subscribe((state, previous) => {
  if(state.bpm!==previous.bpm||state.tempoAutomation!==previous.tempoAutomation||
     state.tempoMap!==previous.tempoMap||state.timeSignature!==previous.timeSignature||
     state.metronomeEnabled!==previous.metronomeEnabled||state.transportMode!==previous.transportMode) dawAudioEngine.tempoChanged(state);

  if(state.isPlaying&&(state.globalStretch!==previous.globalStretch||state.playlistClips!==previous.playlistClips)){
    pendingStretchBase??=previous;
    pendingStretchTimer??=setTimeout(()=>{
      const previous=pendingStretchBase;
      pendingStretchBase=undefined;pendingStretchTimer=undefined;
      if(previous)void dawAudioEngine.refreshClipStretch(useDawStore.getState(),previous);
    },40);
  } else if(!state.isPlaying&&pendingStretchTimer!==undefined){
    clearTimeout(pendingStretchTimer);pendingStretchTimer=undefined;pendingStretchBase=undefined;
  }
  if (state.playlistTracks !== previous.playlistTracks ||
      state.playlistClips !== previous.playlistClips ||
      state.lowLightSource !== previous.lowLightSource) dawAudioEngine.syncPlaylistGates(state);
  if (state.mixerChannels !== previous.mixerChannels || state.masterMuted !== previous.masterMuted ||
      state.masterVolumeDb !== previous.masterVolumeDb || state.lowLightSource !== previous.lowLightSource ||
      state.bpm !== previous.bpm || state.transportMode !== previous.transportMode) dawAudioEngine.syncMixerState(state);
});
