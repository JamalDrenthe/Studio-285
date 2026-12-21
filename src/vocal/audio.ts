import { measureLoopback } from './loopback';
import { detectorKey } from '../suite/detector';
import {StackRouter} from '../suite/stacks';
import {vocalRouting,plan,suiteGraph,prepareSuite,trimLatency,suiteTail,type Meter} from '../suite/graph'
import type { SuiteTelemetryMap } from '../suite/telemetry'
import { clipSource } from './pitch/client';
import { createClipTimeStretch, prepareClipTimeStretch, type ClipTimeStretch } from '../audio/clipTimeStretch';
import { GRID_BAR_TICKS } from '../tempo/projectTempo';
import { DEFAULT_TIME_SIGNATURE, PPQN } from '../tempo/tempoMap';
import { getTempoMap, metronomeBeatTicks } from '../tempo/projectTempo';
import { fetchMidiWaves, midiSessionEnd, prepareMidiPlayback } from './midiPlayback';
import { equalizer } from './equalizer';
import { createGlueLimiter, createMasterPlugin } from './masterPlugin';
import { gain, clamp, stages, type Clip, type Session, type Track } from './model';
import { encodeStereoWav } from '../audio/wavExport';

import { addClick, cycleFrames, cycleGrid, cycleLead, cycleWindow } from './cycle';
import type { CycleRange } from './model';
import {
  applyTuneXToPitch,
  renderHarmonyStems,
  tuneXToWorkletConfig,
  type TuneXMeter,
  type TuneXState,
} from './pitch/tuneX';
const moduleURL = '/worklets/vocal.js?v=4';
const tuneLiveURL = '/worklets/jd-tune-live.js?v=1';
export type CycleTransport = {
 range:CycleRange;
 shiftMs:number;
 take?:(b:AudioBuffer,partial:boolean)=>void;
 complete?:()=>void;
};
export type Library = Map<string, AudioBuffer>;
const timingOf=(p:Session)=>({map:getTempoMap({...p.productionTempo,bpm:p.bpm}),
  gridBpm:p.midiGridBpm??p.bpm,signature:p.productionTempo?.timeSignature??DEFAULT_TIME_SIGNATURE,
  click:!!p.productionTempo?.metronomeEnabled});
const midiEnd=(p:Session)=>{
 const timing=timingOf(p);
 return timing.map.ticksToSeconds(midiSessionEnd(p.midiOverlays)*timing.gridBpm*PPQN/60);
};
export const end = (p: Session) => Math.max(midiEnd(p), ...p.clips.map((c) => c.start + c.length));
export const channelData = (b: AudioBuffer) =>
  Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
export function buffer(channels: Float32Array[], sampleRate: number) {
  const b = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate });
  channels.forEach((v, i) => b.getChannelData(i).set(v));
  return b;
}
// Import does not play audio or need a gesture. A realtime AudioContext can
// remain suspended while a file picker closes, notably in Firefox.
export async function decodeVocalFile(file: File) {
  if (!globalThis.OfflineAudioContext)
    throw Error('Audio decoding is unavailable. Use a current browser via HTTPS or localhost.');
  return new OfflineAudioContext(1, 1, 48000).decodeAudioData(await file.arrayBuffer());
}
export function audioSlice(b: AudioBuffer, c: Clip) {
  const a = Math.round(c.offset * b.sampleRate);
  return channelData(b).map((x) => {
    const y = x.slice(a, a + Math.round(c.length * b.sampleRate));
    const volume = gain(c.trim);
    for (let i = 0; i < y.length; i++)
      y[i] *=
        volume *
        Math.min(
          1,
          c.fadeIn ? i / Math.max(1, c.fadeIn * b.sampleRate) : 1,
          c.fadeOut ? (y.length - 1 - i) / Math.max(1, c.fadeOut * b.sampleRate) : 1,
        );
    return y;
  });
}
const worklet = (ctx: BaseAudioContext, name: string, inputs = 1) =>
  new AudioWorkletNode(ctx, name, { numberOfInputs: inputs, outputChannelCount: [2] });
function mixGraph(ctx: BaseAudioContext, p: Session, at: number, from: number, preMaster=false, previewTelemetry=false) {
  const suite=suiteGraph(ctx,vocalRouting(p),at,from,previewTelemetry)
  const masterPlugin = createMasterPlugin(ctx,suite);
  const master = preMaster ? ctx.createGain() : masterPlugin.input;
  if(preMaster)master.connect(ctx.destination);
  suite.returns(master)
  const stacks=new StackRouter();
  const buses = { Vocals: ctx.createGain(), Music: ctx.createGain(), Master: master };
  buses.Vocals.connect(master);
  buses.Music.connect(master);
  const room = ctx.createConvolver(),
    echo = ctx.createDelay(2),
    feedback = ctx.createGain(),
    verbOut = ctx.createGain(),
    echoOut = ctx.createGain();
  const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.6), ctx.sampleRate);
  let seed = 285;
  for (const x of channelData(ir))
    for (let i = 0; i < x.length; i++) {
      seed = (seed * 16807) % 2147483647;
      x[i] = (seed / 1073741824 - 1) * (1 - i / x.length) ** 3;
    }
  room.buffer = ir;
  room.connect(verbOut).connect(master);
  echo.connect(feedback).connect(echo);
  feedback.gain.value = 0.29;
  echo.connect(echoOut).connect(master);
  const key = ctx.createGain();
  const strips = p.tracks.map((t, i) => {
    const clean = worklet(ctx, 'vocal-clean'),
      input = ctx.createGain(),
      eq = equalizer(ctx);
    const comp = worklet(ctx, 'studio-compressor'),
      pan = ctx.createStereoPanner(),
      gate = ctx.createGain(),
      fader = ctx.createGain(),
      automation = ctx.createGain(),
      meter = ctx.createAnalyser();
    const duck = worklet(ctx, 'vocal-duck', 2),
      verb = ctx.createGain(),
      delay = ctx.createGain();
    const lfo = ctx.createOscillator(),
      depth = ctx.createGain();
    lfo.connect(depth).connect(pan.pan);
    lfo.start(at);
    suite.insert(input,i).connect(clean).connect(eq.input);
    suite.send(fader,i,automation)
    const dry = ctx.createGain();
    let trackGlue: ReturnType<typeof createGlueLimiter> | undefined;
    let wet: GainNode | undefined;
    let wasWet: boolean | undefined;
    eq.output.connect(comp).connect(dry).connect(pan).connect(gate);
    function glueSync(t: Track, on: boolean) {
      const slot = t.plugins?.find(p => p.id === 'glue-limiter');
      const enabled = !!(on && slot?.enabled);
      if (enabled && !trackGlue) {
        trackGlue = createGlueLimiter(ctx);
        wet = ctx.createGain();
        wet.gain.value = 0;
        comp.connect(trackGlue.input);
        trackGlue.output.connect(wet).connect(pan);
      }
      if (slot && trackGlue) trackGlue.sync(slot.params);
      if (wasWet !== enabled) {
        if (wasWet === undefined) {
          dry.gain.value = enabled ? 0 : 1;
          if (wet) wet.gain.value = enabled ? 1 : 0;
        } else {
          const now = ctx.currentTime;
          dry.gain.cancelScheduledValues(now);
          dry.gain.setTargetAtTime(enabled ? 0 : 1, now, .008);
          if (wet) {
            wet.gain.cancelScheduledValues(now);
            wet.gain.setTargetAtTime(enabled ? 1 : 0, now, .008);
          }
        }
        wasWet = enabled;
      }
    }
    function closeTrackGlue() {
      if (trackGlue) {
        comp.disconnect(trackGlue.input);
        trackGlue.close();
        wet?.disconnect();
      }
      dry.disconnect();
    }
    if (i === 0) gate.connect(key);
    else key.connect(duck, 0, 1);
    gate.connect(duck).connect(automation).connect(fader).connect(meter);
    verb.connect(room);
    delay.connect(echo);
    let send = '';
    function sync(t: Track, solo: boolean) {
      const m = t.mix,
        v = m.live,
        on = !m.bypass;
      clean.parameters.get('gate')!.value = on ? v.gate : 0;
      const pluginOn = (id: 'vocal-de-esser' | 'room-and-delay') => t.plugins?.find(slot => slot.id === id)?.enabled ?? true;
      clean.parameters.get('deEss')!.value = on && pluginOn('vocal-de-esser') ? v.deEss : 0;
      glueSync(t, on);
      eq.sync(m);
      comp.parameters.get('threshold')!.value = v.threshold;
      comp.parameters.get('ratio')!.value = on && m.comp ? v.ratio : 1;
      comp.parameters.get('attack')!.value = v.attack / 1000;
      comp.parameters.get('release')!.value = v.release / 1000;
      pan.pan.value = t.pan / 100;
      depth.gain.value = on ? v.depth / 100 : 0;
      lfo.frequency.value = v.rate;
      const audible = !t.mute && (!solo || t.solo);
      gate.gain.value = audible ? 1 : 0;
      suite.setDetectorActive(i,audible);
      fader.gain.value = gain(t.volume);
      duck.parameters.get('amount')!.value = on ? v.duck : 0;
      verb.gain.value = on && m.sends && pluginOn('room-and-delay') ? v.room / 100 : 0;
      delay.gain.value = on && m.sends && pluginOn('room-and-delay') ? v.echo / 100 : 0;
      const position = m.pre ? 'pre' : 'post';
      if (send !== position) {
        if (send) {
          const prev = send === 'pre' ? automation : fader;
          prev.disconnect(verb);
          prev.disconnect(delay);
        }
        const src = m.pre ? automation : fader;
        src.connect(verb);
        src.connect(delay);
        send = position;
      }
    }
    const points = [...t.automation].sort((a, b) => a.time - b.time);
    let last = { time: 0, db: 0 };
    for (const point of points) {
      if (point.time <= from) {
        last = point;
        continue;
      }
      const pos = clamp((from - last.time) / (point.time - last.time), 0, 1);
      automation.gain.setValueAtTime(
        gain(last.db) * (1 - pos) + gain(point.db) * pos,
        at + Math.max(0, last.time - from),
      );
      automation.gain.linearRampToValueAtTime(gain(point.db), at + point.time - from);
      last = point;
    }
    if (last.time <= from) automation.gain.setValueAtTime(gain(last.db), at);
    return { input, meter, sync, comp, lfo, clean, duck, closeTrackGlue };
  });
  const midiGains=(p.midiOverlays??[]).map(()=>ctx.createGain());
  const midiOutputs=midiGains.map((node,i)=>{
    suite.connectDetector(node,p.tracks.length+i);
    return suite.align(node);
  });
  function sync(p: Session) {
    suite.syncParameters(vocalRouting(p));
    const m = p.master;
    masterPlugin.sync(m);
    buses.Vocals.gain.value = gain(m.vocals);
    buses.Music.gain.value = gain(m.music);
    verbOut.gain.value = gain(m.room);
    echoOut.gain.value = gain(m.echo);
    echo.delayTime.value = 45 / p.bpm;
    const solo = p.tracks.some((t) => t.solo);
    strips.forEach((s,i)=>{
      const t=p.tracks[i];if(!t)return;
      s.sync(t,solo);
      stacks.route(s.meter,buses[t.bus as keyof typeof buses],detectorKey(t),p.suite?.stacks);
    });
    midiOutputs.forEach((output,i)=>{
      stacks.route(output,buses.Music,p.midiOverlays?.[i]?.stackSource ?? '',p.suite?.stacks);
    });
    stacks.prune(p.suite?.stacks);
    midiGains.forEach((g,i)=>g.gain.setTargetAtTime(solo||(p.midiOverlays?.[i]?.muted ?? false)?0:1,ctx.currentTime,.007));
  }
  sync(p);
  return {
    strips,
    midiGains,
    sync,
    buses,suite,meter: masterPlugin.output,
    stereo: masterPlugin.stereo,
    close() {
      stacks.close();suite.close();masterPlugin.close();
      midiGains.forEach(g=>g.disconnect());
      feedback.disconnect();
      for (const s of strips) { s.lfo.stop(); s.closeTrackGlue(); }
      for (const node of strips.flatMap((s) => [s.comp, s.clean, s.duck])) {
        node.port.postMessage('dispose');
        node.disconnect();
      }
    },
  };
}
export class VocalAudio {
  meters:Meter={}
  telemetry:SuiteTelemetryMap={}
  assets: Library = new Map();
  ctx?: AudioContext;
  ready?: Promise<void>;
  graph?: ReturnType<typeof mixGraph>;
  sources: AudioBufferSourceNode[] = [];
  private backingStretch=new Set<ClipTimeStretch>();
  public stretchFallback=false;
  midiTransport?:ReturnType<typeof prepareMidiPlayback>;
  private tempoState?:{bpm:number;meta:Session['productionTempo']};
  private minimumEnd=0;
  mic?: MediaStreamAudioSourceNode;
  input?: AnalyserNode;
  capture?: AudioWorkletNode;
  cancel?: () => void;
  cache = new Map<string, { key: string; b: AudioBuffer }>();
  private cycleSource?:AudioBufferSourceNode;
  private cycleGain?:GainNode;
  private cycleLength=0;
  private revision=0;
  private cues:OscillatorNode[]=[];
  private monitorDelay=0
  liveTuneAvailable = false;
  private liveTuneNodes = new Map<string, AudioWorkletNode>();
  public tuneMeterListeners = new Set<(trackId: string, meter: TuneXMeter) => void>();
  public latestTuneMeters = new Map<string, TuneXMeter>();
  at = 0;
  from = 0;
  until = 0;
  progress = (text: string) => {};
  onTuneMeter(fn: (trackId: string, meter: TuneXMeter) => void) {
    this.tuneMeterListeners.add(fn);
    return () => {
      this.tuneMeterListeners.delete(fn);
    };
  }
  sendTuneMidiNote(trackId: string, note: number) {
    this.liveTuneNodes.get(trackId)?.port.postMessage({ type: 'midiTarget', note });
  }
  getLiveLatencyInfo(trackId?: string) {
    const meter = trackId ? this.latestTuneMeters.get(trackId) : undefined;
    const baseMs = typeof this.ctx?.baseLatency === 'number' ? this.ctx.baseLatency * 1000 : null;
    const outMs =
      this.ctx && 'outputLatency' in this.ctx && typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
        ? ((this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) * 1000
        : null;
    return {
      algoLatencyMs: meter?.algoLatencyMs ?? (this.liveTuneAvailable ? 18.5 : null),
      browserBaseLatencyMs: baseMs,
      browserOutputLatencyMs: outMs,
      measuredRoundtripMs: null as number | null,
    };
  }
  private createLiveTuneNode(ctx: AudioContext, track: Track): AudioWorkletNode | undefined {
    if (!this.liveTuneAvailable || !track.tuneX) return undefined;
    const slot = track.plugins?.find((s) => s.id === 'jd-tune-x');
    if (slot && !slot.enabled) return undefined;
    const node = new AudioWorkletNode(ctx, 'jd-tune-live', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { config: tuneXToWorkletConfig(track.tuneX) },
    });
    node.port.onmessage = ({ data }) => {
      if (data?.type === 'meter') {
        const m: TuneXMeter = {
          inputMidi: data.inputMidi,
          targetMidi: data.targetMidi,
          outputMidi: data.outputMidi,
          correctionCents: data.correctionCents,
          status: data.status,
          inputPeak: data.inputPeak,
          outputPeak: data.outputPeak,
          rms: data.rms,
          voiceLevels: data.voiceLevels,
          algoLatencyMs: data.algoLatencyMs,
        };
        this.latestTuneMeters.set(track.id, m);
        this.tuneMeterListeners.forEach((fn) => fn(track.id, m));
      }
    };
    this.liveTuneNodes.set(track.id, node);
    return node;
  }
  private disposeLiveTune(trackId?: string) {
    if (trackId) {
      const node = this.liveTuneNodes.get(trackId);
      if (node) {
        node.port.postMessage('dispose');
        node.disconnect();
        this.liveTuneNodes.delete(trackId);
      }
      return;
    }
    this.liveTuneNodes.forEach((node) => {
      node.port.postMessage('dispose');
      node.disconnect();
    });
    this.liveTuneNodes.clear();
  }
  syncTuneX(trackId: string, tx?: TuneXState, slotEnabled = true) {
    const node = this.liveTuneNodes.get(trackId);
    if (!node || !tx) return;
    node.port.postMessage({
      type: 'config',
      config: tuneXToWorkletConfig(slotEnabled ? tx : { ...tx, bypass: true }),
    });
  }
  async init() {
    if (!this.ctx) {
      if (!globalThis.AudioContext || !globalThis.AudioWorkletNode)
        throw Error('Web Audio is unavailable. Use a current browser via HTTPS or localhost.');
      this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
      this.ready = Promise.all([
        this.ctx.audioWorklet.addModule(moduleURL),
        this.ctx.audioWorklet
          .addModule(tuneLiveURL)
          .then(() => {
            this.liveTuneAvailable = true;
          })
          .catch(() => {
            this.liveTuneAvailable = false;
          }),
      ]).then(() => {});
    }
    const ctx = this.ctx;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all([ctx.resume(), this.ready]),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(Error('Audio did not start. Check the browser audio output and press Play again.')),
            6500,
          );
        }),
      ]);
      if (ctx.state !== 'running')
        throw Error('Audio is suspended. Check the output and press Play again.');
      return ctx;
    } catch (error) {
      if (this.ctx === ctx) {
        this.ctx = undefined;
        this.ready = undefined;
        void ctx.close().catch(() => {});
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  async prepare(p: Session, from: number) {
    const buffers = new Map<string, AudioBuffer>();
    for (const id of this.cache.keys()) if (!p.clips.some((c) => c.id === id)) this.cache.delete(id);
    for (const c of p.clips) {
      if (c.muted || c.start + c.length + 3 < from) continue;
      const t = p.tracks.find((t) => t.id === c.track)!;
      const src = this.assets.get(c.asset);
      if (!src) throw Error('Missing audio · ' + c.name + ' — relink in Clip');
      const slots = t.mix.legacy && !t.mix.bypass ? t.mix.slots : null;
      const tuneSlot = t.plugins?.find((s) => s.id === 'jd-tune-x');
      const activeTuneX = t.tuneX && !t.tuneX.bypass && (tuneSlot ? tuneSlot.enabled : true) ? t.tuneX : undefined;
      const effectivePitch =
        c.pitch && activeTuneX
          ? applyTuneXToPitch(c.pitch, activeTuneX)
          : c.pitch;
      const key = JSON.stringify([c.asset, c.offset, c.length, c.trim, c.fadeIn, c.fadeOut, slots, effectivePitch, c.vocalFx, activeTuneX?.harmony, src.sampleRate, src.length]);
      let entry = this.cache.get(c.id);
      if (!entry || entry.key !== key) {
        const abort=new AbortController();
        if(effectivePitch||c.vocalFx) {this.progress((c.vocalFx?.engine??'JD Tune X')+' · '+c.name);this.cancel=()=>abort.abort();}
        let prepared:AudioBuffer;
        try {prepared=await clipSource(src,{...c, pitch: effectivePitch},abort.signal)} finally {this.cancel=undefined}
        if (activeTuneX?.harmony.enabled && activeTuneX.harmony.voices.some((v) => v.enabled || activeTuneX.harmony.triggers.length > 0)) {
          const { mix } = await renderHarmonyStems(prepared, activeTuneX);
          const stereo = new AudioBuffer({ numberOfChannels: 2, length: prepared.length, sampleRate: prepared.sampleRate });
          const pL = prepared.getChannelData(0);
          const pR = prepared.numberOfChannels > 1 ? prepared.getChannelData(1) : pL;
          const hL = mix.getChannelData(0);
          const hR = mix.getChannelData(1);
          const oL = stereo.getChannelData(0);
          const oR = stereo.getChannelData(1);
          for (let i = 0; i < prepared.length; i++) {
            oL[i] = pL[i] + hL[i];
            oR[i] = pR[i] + hR[i];
          }
          prepared = stereo;
        }
        const channels = audioSlice(prepared, c);
        const result = slots
          ? await new Promise<Float32Array[]>((resolve, reject) => {
              const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
              const close = () => {
                worker.terminate();
                this.cancel = undefined;
              };
              this.cancel = () => {
                close();
                reject(Error('Render cancelled'));
              };
              worker.onerror = (e) => {
                close();
                reject(Error(e.message));
              };
              worker.onmessage = ({ data }) => {
                if (data.index !== undefined) {
                  this.progress(c.name + ' · ' + stages[data.index].name);
                  return;
                }
                close();
                if (data.error) reject(Error(data.error));
                else resolve(data.result);
              };
              worker.postMessage(
                { channels, slots, rate: src.sampleRate },
                channels.map((x) => x.buffer),
              );
            })
          : channels;
        entry = { key, b: buffer(result, src.sampleRate) };
        if (!t.mix.bypass) this.cache.set(c.id, entry);
      }
      buffers.set(c.id, entry.b);
    }
    return buffers;
  }
  schedule(ctx: BaseAudioContext, p: Session, buffers: Library, at: number, from: number, preMaster=false, previewTelemetry=false) {
    const graph = mixGraph(ctx, p, at, from,preMaster,previewTelemetry);
    const sources: AudioBufferSourceNode[] = [];
    const score=timingOf(p).map;
    for (const c of p.clips) {
      const b = buffers.get(c.id);
      if (!b) continue;
      const out=graph.strips[p.tracks.findIndex(t=>t.id===c.track)]?.input;
      if(!out)continue;
      const set=c.productionTiming;
      if(set&&set.mode!=='none'){
        const first=score.secondsToTicks(c.start);
        const last=first+set.lengthBars*GRID_BAR_TICKS;
        const end=score.ticksToSeconds(last);
        if(end<=from)continue;
        const start=Math.max(c.start,from), actual=score.secondsToTicks(start);
        const ref=set.lengthBars*240/b.duration;
        const offset=(actual-first)*60/(ref*PPQN);
        const when=at+start-from;
        const stretch=set.mode==='stretch'||set.mode==='slice'?createClipTimeStretch(ctx,b,set.mode,out):null;
        let rate:(value:number,where:number)=>void;
        if(stretch){
          stretch.onended=()=>this.backingStretch.delete(stretch);
          this.backingStretch.add(stretch);
          rate=(value,where)=>stretch.setRateAtTime(value,where);
          rate(score.bpmAtTick(actual)/ref,when);
          stretch.start(when,offset,b.duration-offset);
        }else{
          if(set.mode==='stretch'||set.mode==='slice')this.stretchFallback=true;
          const source=ctx.createBufferSource();source.buffer=b;source.connect(out);
          rate=(value,where)=>source.playbackRate.setValueAtTime(value,where);
          rate(score.bpmAtTick(actual)/ref,when);
          source.start(when,offset);sources.push(source);
        }
        // Automation at score subdivisions; the start and clip anchor stay in ticks.
        for(let point=Math.floor(actual/240)*240+240;point<last;point+=240)
          rate(score.bpmAtTick(point)/ref,at+score.ticksToSeconds(point)-from);
        continue;
      }
      if(c.start+b.duration<=from)continue;
      const src=ctx.createBufferSource();src.buffer=b;src.connect(out);
      src.start(at+Math.max(0,c.start-from),Math.max(0,from-c.start));
      sources.push(src);
    }
    return { graph, sources };
  }
  duration(p: Session, b: Library) {
    const tail = suiteTail(p);
    const score=timingOf(p).map;
    return Math.max(midiEnd(p),...p.clips.map(c=>{
      if(!b.has(c.id))return 0;
      const set=c.productionTiming;
      return set&&set.mode!=='none'?score.ticksToSeconds(score.secondsToTicks(c.start)+set.lengthBars*GRID_BAR_TICKS):c.start+b.get(c.id)!.duration;
    }))+tail;
  }
  async renderMix(p: Session, tail?: number, preMaster=false, previewTelemetry=false) {
    const buffers = await this.prepare(p, 0);
    if (!buffers.size && !p.midiOverlays?.some(o=>!(o.muted ?? false))) throw Error('No active clips');
    const duration = this.duration(p, buffers) + (tail===undefined ? 0 : tail-suiteTail(p));
    if (duration > 1200) throw Error('Mix exceeds 20 minutes');
    const routing=vocalRouting(p),delay=plan(routing,48000).total
    const ctx = new OfflineAudioContext(2, Math.ceil(duration * 48000)+delay, 48000);
    await prepareSuite(ctx,routing)
    await ctx.audioWorklet.addModule(moduleURL);
    if(p.clips.some(c=>c.productionTiming?.mode==='stretch'||c.productionTiming?.mode==='slice')) await prepareClipTimeStretch(ctx);
    this.stretchFallback=false;
    const {graph}=this.schedule(ctx, p, buffers, 0, 0,preMaster,previewTelemetry);
    if(this.stretchFallback)throw Error('This export cannot preserve pitch for a clip. Choose Resample in Production or split the source.');
    const midi=await fetchMidiWaves(p.midiOverlays??[],ctx,false);
    prepareMidiPlayback(ctx,p.midiOverlays??[],midi,graph.midiGains,0,0,false,timingOf(p),(id)=>this.assets.get(id)??midi.get(id));
    this.progress('Mixdown · 48 kHz');
    this.meters=graph.suite.meters
    this.telemetry=graph.suite.telemetry
    try{return trimLatency(await ctx.startRendering(),delay)}
    finally{graph.close()}
  }
  async export(p:Session){
    const config=plan(vocalRouting(p),48000)
    if(config.devices.length||config.guard){
      const {mix}=await import('../suite/preview')
      return encodeStereoWav((await mix(p,this)).b)
    }
    return encodeStereoWav(await this.renderMix(p));
  }
  inputSettings?: MediaTrackSettings;
  private silentInput?: GainNode;
  private connectInput(source: MediaStreamAudioSourceNode) {
    // Keep metering active before capture and during a silent mic check.
    // The monitor has a separate, explicitly enabled audible path.
    const ctx = source.context;
    const analyser = ctx.createAnalyser();
    const sink = ctx.createGain();
    sink.gain.value = 0;
    this.disconnectMeter();
    this.input = analyser;
    this.silentInput = sink;
    source.connect(analyser).connect(sink).connect(ctx.destination);
  }
  private disconnectMeter() {
    this.input?.disconnect();
    this.silentInput?.disconnect();
    this.silentInput = undefined;
    this.input = undefined;
  }
  private async requestInput(device: string, ctx: AudioContext, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Use HTTPS or localhost to access a microphone');
    const pending = navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: device ? { exact: device } : undefined,
        channelCount: 1,
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
      },
    });
    // getUserMedia cannot be cancelled. Return the transport to idle immediately
    // and release a stream if the user answers the permission sheet afterwards.
    const stream = signal ? await new Promise<MediaStream>((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      signal.addEventListener('abort',cancel,{once:true});
      pending.then(value=>{
        signal.removeEventListener('abort',cancel);
        if (signal.aborted) value.getTracks().forEach(track=>track.stop());
        else resolve(value);
      },error=>{
        signal.removeEventListener('abort',cancel);
        reject(error);
      });
    }) : await pending;
    try {
      signal?.throwIfAborted();
      // A permission sheet or a hardware route change can interrupt iOS audio.
      if (ctx !== this.ctx || ctx.state === 'closed') throw Error('Audio session ended.');
      if (ctx.state !== 'running') await this.init();
      signal?.throwIfAborted();
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') throw Error('Microphone disconnected. Select an input and retry.');
      this.inputSettings = track.getSettings?.();
    } catch (error) {
      stream.getTracks().forEach(t => t.stop());
      throw error;
    }
    return stream;
  }
  private calibration?: AbortController;
  async measureLatency(device: string) {
    if (this.capture || this.mic || this.monitored || this.graph || this.calibration)
      throw Error('Stop playback, monitoring and recording before measuring.');
    const controller = this.calibration = new AbortController();
    let stream: MediaStream | undefined;
    try {
      const ctx = await this.init();
      controller.signal.throwIfAborted();
      stream = await this.requestInput(device, ctx, controller.signal);
      controller.signal.throwIfAborted();
      return await measureLoopback(ctx, ctx.createMediaStreamSource(stream), controller.signal);
    } finally {
      stream?.getTracks().forEach(track => track.stop());
      this.calibration = undefined;
    }
  }
  async openInput(device: string, signal?: AbortSignal) {
    const ctx = await this.init();
    const stream = await this.requestInput(device, ctx, signal);
    try {
      signal?.throwIfAborted();
      this.mic = ctx.createMediaStreamSource(stream);
      this.connectInput(this.mic);
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }

  }
  private monitorGeneration = 0;
  private monitored?: { source: MediaStreamAudioSourceNode; graph: ReturnType<typeof mixGraph>; trackId: string };
  private monitorSession(p: Session, trackId: string): Session | undefined {
    const track = p.tracks.find(track => track.id === trackId);
    if (!track) return;
    return { ...p, clips: [], midiOverlays: undefined, tracks: [{
      ...track, automation: [], mute: track.mute || (!track.solo && p.tracks.some(track => track.solo)),
    }] };
  }
  async startMonitoring(project: () => Session, trackId: string, device: string, onEnded: () => void) {
    this.stopMonitoring();
    const generation = this.monitorGeneration;
    const ctx = await this.init();
    if (generation !== this.monitorGeneration) return false;
    const stream = await this.requestInput(device, ctx);
    const session = this.monitorSession(project(), trackId);
    if (generation !== this.monitorGeneration || !session) {
      stream.getTracks().forEach(track => track.stop());
      return false;
    }
    let source: MediaStreamAudioSourceNode | undefined, graph: ReturnType<typeof mixGraph> | undefined;
    try {
      await prepareSuite(ctx,vocalRouting(session))
      if(generation!==this.monitorGeneration){stream.getTracks().forEach(t=>t.stop());return false}
      source = ctx.createMediaStreamSource(stream);
      graph = mixGraph(ctx, session, ctx.currentTime, 0);
      const trackObj = session.tracks[0];
      const liveTune = this.createLiveTuneNode(ctx, trackObj);
      if (liveTune) {
        source.connect(liveTune).connect(graph.strips[0].input);
      } else {
        source.connect(graph.strips[0].input);
      }
      this.connectInput(source);
      this.monitored = { source, graph, trackId };
      stream.getAudioTracks().forEach(track => track.addEventListener('ended', () => {
        if (generation !== this.monitorGeneration) return;
        this.stopMonitoring();
        onEnded();
      }, { once: true }));
      return true;
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      this.disposeLiveTune(trackId);
      source?.disconnect();
      graph?.close();
      throw error;
    }
  }
  stopMonitoring() {
    this.monitorGeneration++;
    const active = this.monitored;
    this.monitored = undefined;
    if (!active) return;
    this.disposeLiveTune(active.trackId);
    active.source.mediaStream.getTracks().forEach(track => track.stop());
    active.source.disconnect();
    this.disconnectMeter();
    active.graph.close();
  }
  private waitForSignal(signal:AbortSignal):Promise<void> {
    return new Promise((resolve,reject)=>{
      if(signal.aborted){reject(signal.reason);return;}
      const samples=new Float32Array(this.input!.fftSize);
      const began=performance.now();
      const finish=(reason?:unknown)=>{
        clearInterval(timer);signal.removeEventListener('abort',cancel);
        if(reason)reject(reason);else resolve();
      };
      const cancel=()=>finish(signal.reason);
      const timer=setInterval(()=>{
        if(performance.now()-began>20_000){finish(Error('No microphone signal detected in 20 seconds.'));return;}
        this.input?.getFloatTimeDomainData(samples);
        let energy=0;
        for(const v of samples)energy+=v*v;
        if(Math.sqrt(energy/samples.length)>.016)finish();
      },16);
      signal.addEventListener('abort',cancel,{once:true});
    });
  }
  private async makeCycle(p:Session,range:CycleRange,record:boolean){
    const rate=this.ctx!.sampleRate;
    const lead=cycleLead(p,range);
    const source=p.clips.some(c=>!c.muted)||p.midiOverlays?.some(o=>!o.muted)
      ?await this.renderMix(p,0):undefined;
    const backing=cycleWindow(source,range.start,cycleFrames(range,rate),rate);
    const grid=cycleGrid(p);
    if(p.productionTempo?.metronomeEnabled){
      for(let t=Math.ceil((grid.ticks(range.start)-1e-5)/grid.beat)*grid.beat;t<grid.ticks(range.end)-1e-5;t+=grid.beat){
        addClick(backing,grid.seconds(t)-range.start,t%grid.bar===0);
      }
    }
    const pre=record&&lead.duration>0?cycleWindow(range.preRoll?source:undefined,range.start-lead.duration,Math.round(lead.duration*rate),rate):undefined;
    if(pre)lead.clicks.forEach((s,i)=>addClick(pre,s,i%(p.productionTempo?.timeSignature?.numerator??4)===0));
    return {backing,pre};
  }
  finishPass(enabled:boolean){
    this.capture?.port.postMessage({type:'finish',enabled});
  }
  async refreshCycle(p:Session,range:CycleRange){
    const revision=++this.revision;
    const ctx=this.ctx,old=this.cycleSource,fade=this.cycleGain;
    if(!ctx||!old||!fade||this.capture)return;
    const {backing}=await this.makeCycle(p,range,false);
    if(revision!==this.revision||old!==this.cycleSource)return;
    const at=ctx.currentTime+.025,src=ctx.createBufferSource(),gain=ctx.createGain();
    src.buffer=backing;src.loop=true;src.connect(gain).connect(ctx.destination);
    src.start(at,((at-this.at)%backing.duration+backing.duration)%backing.duration);
    gain.gain.setValueAtTime(0,at).linearRampToValueAtTime(1,at+.005);
    fade.gain.setValueAtTime(1,at).linearRampToValueAtTime(0,at+.005);
    old.stop(at+.006);
    this.sources=this.sources.filter(s=>s!==old);
    this.sources.push(src);this.cycleSource=src;this.cycleGain=gain;
  }
  async play(
    p: Session,
    from: number,
    record?: { track: Track; monitor: boolean; device: string; leadIn: number; countBars?:number; awaitInput?:AbortSignal; signal?:AbortSignal },
    cycle?:CycleTransport,
  ) {
    const ctx = await this.init();
    this.stretchFallback=false;
    if(p.clips.some(c=>c.productionTiming?.mode==='stretch'||c.productionTiming?.mode==='slice'))await prepareClipTimeStretch(ctx);
    const playback = record
      ? { ...p, clips: p.clips.filter((c) => c.track !== record.track.id || c.start + c.length <= from) }
      : p;
    await prepareSuite(ctx,vocalRouting(p))
    const loopCue=cycle?await this.makeCycle(playback,cycle.range,!!record):undefined;
    const [buffers,midi] = cycle?[new Map<string,AudioBuffer>(),new Map<string,AudioBuffer>()]:
      await Promise.all([this.prepare(playback, from),fetchMidiWaves(p.midiOverlays??[],ctx,true)]);
    if (record) {
      if(record.awaitInput?.aborted)throw record.awaitInput.reason;
      await this.openInput(record.device,record.signal);
      record.signal?.throwIfAborted();
      if(record.awaitInput){
        this.progress('Waiting for microphone signal · R or Escape cancels');
        await this.waitForSignal(record.awaitInput);
      }
      this.capture = new AudioWorkletNode(ctx, 'vocal-capture', {
        ...(cycle ? {numberOfInputs:2,outputChannelCount:[2],channelCount:2} : {channelCount:1}),
        channelCountMode: 'explicit',
      });
      this.input!.connect(this.capture).connect(ctx.destination);
    }
    this.from = from;
    const lead=cycle&&record?cycleLead(p,cycle.range):null;
    const advance=cycle?Math.max(.15,-cycle.shiftMs/1000+.12):(record?.awaitInput ? .016 : .12);
    this.at = Math.ceil((ctx.currentTime+advance+(lead?.duration??record?.leadIn??0))*ctx.sampleRate)/ctx.sampleRate;
    this.until = this.duration(p, buffers);
    const { graph, sources } = this.schedule(ctx, p, buffers, this.at, from);
    if(loopCue){
      const cue=loopCue;
      const src=ctx.createBufferSource(), gain=ctx.createGain();
      this.cycleSource=src;this.cycleGain=gain;
      src.buffer=cue.backing;src.loop=true;
      this.cycleLength=cue.backing.duration;
      this.until=Infinity;
      src.connect(gain);
      if(this.capture)gain.connect(this.capture,0,1);
      else gain.connect(ctx.destination);
      src.start(this.at);sources.push(src);
      if(cue.pre){
        const intro=ctx.createBufferSource();
        intro.buffer=cue.pre;intro.connect(ctx.destination);intro.start(this.at-cue.pre.duration);
        sources.push(intro);
      }
    }
    this.sources = sources;
    this.graph = graph;
    this.meters=graph.suite.meters
    this.telemetry=graph.suite.telemetry
    this.monitorDelay=cycle?0:graph.suite.config.total/ctx.sampleRate
    const timing=timingOf(p);
    if(!cycle)this.midiTransport=prepareMidiPlayback(ctx,p.midiOverlays??[],midi,graph.midiGains,this.at,from,true,timing,(id)=>this.assets.get(id)??midi.get(id));
    this.tempoState={bpm:p.bpm,meta:p.productionTempo};
    this.minimumEnd=this.duration({...p,midiOverlays:undefined},buffers);
    if (record) {
      if (record.monitor) {
        const trackIdx = p.tracks.findIndex((t) => t.id === record.track.id);
        const stripInput = graph.strips[trackIdx]?.input;
        if (stripInput) {
          const liveTune = this.createLiveTuneNode(ctx, record.track);
          if (liveTune) this.mic!.connect(liveTune).connect(stripInput);
          else this.mic!.connect(stripInput);
        }
      }
      if (record.leadIn && !cycle) {
        const beats=timing.signature.numerator*(record.countBars||1);
        for (let i = 0; i < beats; i++) {
          const click = ctx.createOscillator(),
            env = ctx.createGain(),
            time = this.at - (record.leadIn * (beats - i)) / beats;
          click.frequency.value = i%timing.signature.numerator ? 880 : 1320;
          env.gain.setValueAtTime(0.12, time);
          env.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
          click.connect(env).connect(graph.meter);
          this.cues.push(click);
          click.start(time);
          click.stop(time + 0.05);
        }
      }
      this.wave = [];
      let chunks: Float32Array[] = [];
      const finishBuffer=()=>{
        if(!chunks.length)return null;
        const b=ctx.createBuffer(1,chunks.reduce((n,c)=>n+c.length,0),ctx.sampleRate);
        let at=0;
        for(const chunk of chunks){b.getChannelData(0).set(chunk,at);at+=chunk.length}
        chunks=[];
        return b;
      };
      this.partialCapture = false;
      const capture = this.capture!;
      // If the processor never flushes, recover exactly what had arrived at Stop.
      // Later silence from a detached input must not extend or overwrite a take.
      let delivered: Float32Array[] | undefined;
      this.snapshotCapture = () => { delivered = chunks.slice(); };
      this.recorded = new Promise((resolve,reject) => {
        const finish = (partial:boolean) => {
          capture.port.onmessage = null;
          this.finishCapture = undefined;
          this.snapshotCapture = undefined;
          this.partialCapture = partial;
          if (partial && delivered) chunks=delivered;
          try {
            const b=finishBuffer();
            if(cycle&&b)cycle.take?.(b,true);
            resolve(cycle?null:b);
          } catch (error) {
            reject(error);
          }
          if(cycle && this.capture===capture)cycle.complete?.();
        };
        this.finishCapture = finish;
        capture.port.onmessage = ({ data }) => {
          if (data === 'done') {
            finish(false);
          } else if(data.type==='pass'){
            // A complete pass is persisted separately, never recover it twice.
            if (delivered) delivered=[];
            const b=finishBuffer();
            if(cycle&&b)cycle.take?.(b,false);
            this.wave=[];
          } else {
            chunks.push(data);
            let peak = 0;
            for (const sample of data) peak = Math.max(peak, Math.abs(sample));
            this.wave.push(peak);
          }
        };
      });
      const cue=Math.round(this.at*ctx.sampleRate);
      this.capture!.port.postMessage(cycle?{cue,start:cue+Math.round(cycle.shiftMs*ctx.sampleRate/1000),
        frames:cycleFrames(cycle.range,ctx.sampleRate),passes:cycle.range.passes}
        :Math.round((this.at+this.monitorDelay) * ctx.sampleRate));
    }
  }
  get visualGraph() { return this.graph ?? this.monitored?.graph; }
  get masterStereo() { return this.graph?.stereo ?? this.monitored?.graph.stereo; }
  wave: number[] = [];
  recorded?: Promise<AudioBuffer | null>;
  partialCapture = false;
  private snapshotCapture?: ()=>void;
  private finishCapture?: (partial:boolean)=>void;
  position() {
    if(!this.ctx)return 0;
    const elapsed=this.ctx.currentTime-this.at-this.monitorDelay;
    return this.from+(this.cycleLength&&elapsed>0?elapsed%this.cycleLength:elapsed);
  }
  sync(p:Session){
    this.graph?.sync(p);
    for (const tr of p.tracks) {
      if (tr.tuneX && this.liveTuneNodes.has(tr.id)) {
        const slot = tr.plugins?.find((s) => s.id === 'jd-tune-x');
        this.syncTuneX(tr.id, tr.tuneX, slot ? slot.enabled : true);
      }
    }
    if (this.monitored) {
      const session = this.monitorSession(p, this.monitored.trackId);
      if (session) this.monitored.graph.sync(session);
    }
    if(this.midiTransport&&(this.tempoState?.bpm!==p.bpm||this.tempoState?.meta!==p.productionTempo)){
      this.tempoState={bpm:p.bpm,meta:p.productionTempo};
      this.midiTransport.update(timingOf(p));
      this.until=Math.max(this.minimumEnd,this.from+this.midiTransport.endTime()-this.at+2);
    }
  }
  async stop() {
    this.calibration?.abort();
    this.stopMonitoring();
    this.disposeLiveTune();
    this.revision++;
    this.cycleSource=undefined;
    this.cycleGain=undefined;
    this.cycleLength=0;
    this.cues.forEach(c=>c.stop());
    this.cues=[];
    this.midiTransport?.stop();
    this.midiTransport=undefined;
    this.backingStretch.forEach(voice=>voice.stop());
    this.backingStretch.clear();
    this.graph?.close();
    this.graph = undefined;
    this.sources.forEach((s) => s.stop());
    this.sources = [];
    const capture = this.capture;
    this.mic?.mediaStream.getTracks().forEach((t) => t.stop());
    this.mic?.disconnect();
    this.mic = undefined;
    this.disconnectMeter();
    if (capture) {
      this.capture = undefined;
      // On an OS interruption the worklet may never acknowledge stop. Ask it
      // to flush first. Only recover complete buffers already received if stalled.
      this.snapshotCapture?.();
      const finish = this.finishCapture;
      const timer = setTimeout(()=> {
        if (finish && this.finishCapture === finish) finish(true);
      }, 2000);
      try {
        capture.port.postMessage('stop');
        if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed')
          void this.ctx.resume().catch(()=>{});
        return await this.recorded;
      } finally {
        clearTimeout(timer);
        capture.disconnect();
        capture.port.close();
        this.recorded = undefined;
      }
    }
  }
}
