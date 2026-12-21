const workletURL = async () => (await import('./suite.worklet.ts?worker&url')).default;
import { getTempoMap, metronomeBeatTicks, type TempoProject } from '../tempo/projectTempo';
import {
  active,
  automatable,
  isDevice,
  validRack,
  validSuite,
  rackDelay,
  latency,
  tailTime,
  type Device,
  type Suite,
  type Noise,
} from './spec';
import { detectorKey } from './detector';
import type { Session } from '../vocal/model';
import type { MixerChannel } from '../types/daw';
export type Routing = {
  midiSources?: (string | undefined)[];
  preAux?:string[][]; sources?: string[]; tracks: Device[][]; aux: Record<string, number>[]; suite?: Suite; tempo: TempoProject };
export const vocalRouting = (p: Session): Routing => ({
  preAux:p.tracks.map(t=>t.preAux??[]),
  sources: p.tracks.map(detectorKey),
  midiSources: p.midiOverlays?.map(o=>o.stackSource),
  tracks: p.tracks.map((t) => (t.mix.bypass ? [] : (t.plugins?.filter(isDevice) ?? []))),
  aux: p.tracks.map((t) => (t.mix.bypass ? {} : (t.aux ?? {}))),
  suite: p.suite,
  tempo: { ...p.productionTempo, bpm: p.bpm },
});
export const dawRouting = (tracks: MixerChannel[], p: TempoProject): Routing => ({
  preAux:tracks.map(t=>t.jdPreAux??[]),
  sources: tracks.map(t=>t.jdSourceId ?? 'insert:'+t.id),
  tracks: tracks.map((t) => (t.jdBypass ? [] : (t.jdRack ?? []))),
  aux: tracks.map((t) => (t.jdBypass ? {} : (t.jdAux ?? {}))),
  suite: tracks.find((t) => t.jdSuite)?.jdSuite,
  tempo: p,
});
export function plan(r: Routing, sr: number) {
  if (!r.tracks.every(validRack) || (r.suite && !validSuite(r.suite)))
    throw Error('Unsupported JD settings. Restore the project in its original version before export.');
  const master = r.suite?.master ?? [],
    returns = r.suite?.returns ?? [];
  const guard = master.find((d) => d.id === 'jd-guard');
  const devices = [...r.tracks.flat(), ...master, ...returns].filter(active);
  const channel = Math.max(0, ...r.tracks.map((list) => rackDelay(list, sr)));
  const slow = Math.min(r.tempo.bpm, ...getTempoMap(r.tempo).segments.map((s) => s.bpm));
  const tail = Math.min(
    30,
    Math.max(0, ...r.tracks.map((list) => tailTime(list, slow, sr))) +
      tailTime(returns, slow, sr) +
      tailTime(master, slow, sr),
  );
  return {
    channel,
    devices,
    total: channel + rackDelay(master, sr),
    tail,
    guard,
    master: guard ? [...master.filter((d) => d !== guard), guard] : master,
    returns,
  };
}
export const suiteTail = (p: Session) => Math.max(2, 315 / p.bpm, plan(vocalRouting(p), 48000).tail);
export function trimLatency(b: AudioBuffer, samples: number) {
  if (!samples) return b;
  const out = new AudioBuffer({
    numberOfChannels: b.numberOfChannels,
    length: b.length - samples,
    sampleRate: b.sampleRate,
  });
  for (let i = 0; i < b.numberOfChannels; i++) out.getChannelData(i).set(b.getChannelData(i).subarray(samples));
  return out;
}
export function background(
  data: { x?: Float32Array; rate: number; source?: string; params?: Device['params'] },
  signal?: AbortSignal,
) {
  return new Promise<{ profile: Noise; warning: string; channels: Float32Array[] }>((ok, no) => {
    const w = new Worker(new URL('./background.worker.ts', import.meta.url), { type: 'module' });
    const close = () => {
      w.terminate();
      signal?.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      close();
      no(Error('Cancelled'));
    };
    if (signal?.aborted) return cancel();
    signal?.addEventListener('abort', cancel);
    w.onmessage = ({ data }) => {
      close();
      if (data.error) no(Error(data.error));
      else ok(data);
    };
    w.onerror = (e) => {
      close();
      no(Error(e.message || 'Audio worker unavailable. Reload the local studio.'));
    };
    w.postMessage(data);
  });
}
export async function localIR(id: string, blob?: Blob) {
  return new Promise<Blob>((ok, no) => {
    const req = indexedDB.open('jd-studio-local-ir', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('ir');
    req.onerror = () => no(req.error);
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction('ir', blob ? 'readwrite' : 'readonly'),
        store = tx.objectStore('ir');
      const result = blob ? store.put(blob, id) : store.get(id);
      tx.oncomplete = () => {
        db.close();
        if (blob || result.result) ok(blob || result.result);
        else no(Error('Missing local IR. Open JD Space and choose the file again.'));
      };
      tx.onabort = () => {
        db.close();
        no(Error('Local IR storage unavailable. Free space or use a generated room.'));
      };
    };
  });
}
const registered = new WeakMap<BaseAudioContext, Promise<void>>(),
  irs = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
const signature = (d: Device) => JSON.stringify([d.params, d.ir]);
async function buildIR(ctx: BaseAudioContext, d: Device) {
  const p = d.params,
    rate = ctx.sampleRate;
  let channels: Float32Array[];
  if (p.mode === 5) {
    if (!d.ir) throw Error('Choose a local impulse response first.');
    const audio = await ctx.decodeAudioData(await (await localIR(d.ir)).arrayBuffer());
    if (audio.numberOfChannels > 2) throw Error('Select a mono or stereo IR.');
    channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
      audio.getChannelData(i).slice(Math.round((rate * p.trim) / 1000), Math.round((rate * p.end) / 1000)),
    );
    if (!channels[0].length) throw Error('IR trim is outside this file.');
    if (p.normalize) {
      let energy = 0;
      for (const a of channels) for (const y of a) energy += y * y;
      const k = Math.sqrt(channels.length / Math.max(energy, 1e-10));
      for (const a of channels) for (let i = 0; i < a.length; i++) a[i] *= k;
    }
  } else channels = (await background({ params: p, rate })).channels;
  const b = ctx.createBuffer(channels.length, channels[0].length, rate);
  channels.forEach((v, i) => b.getChannelData(i).set(v));
  return b;
}
export async function prepareSuite(ctx: BaseAudioContext, r: Routing) {
  const { devices } = plan(r, ctx.sampleRate);
  if (!devices.length) return;
  if (!ctx.audioWorklet)
    throw Error('JD effects require AudioWorklet. Use localhost or HTTPS, or explicitly bypass the devices.');
  if (!registered.has(ctx))
    registered.set(
      ctx,
      ctx.audioWorklet.addModule(await workletURL()).catch((e) => {
        registered.delete(ctx);
        throw Error('JD worklet unavailable. Reload or bypass. ' + e);
      }),
    );
  await registered.get(ctx);
  const cache = irs.get(ctx) ?? new Map<string, AudioBuffer>();
  irs.set(ctx, cache);
  for (const d of devices) {
    if (d.id === 'jd-clean' && d.params.mode === 1 && !d.profile)
      throw Error('Missing noise profile. Select room tone and learn again.');
    if (d.id === 'jd-grid') {
      const sig = r.tempo.timeSignature ?? { numerator: 4, denominator: 4 };
      if (
        (240 / sig.denominator / Math.min(r.tempo.bpm, ...getTempoMap(r.tempo).segments.map((s) => s.bpm))) *
          [1, sig.numerator / 2, sig.numerator, sig.numerator * 2, sig.numerator * 4][d.params.length] >
        24
      )
        throw Error('TimeGrid has 24 seconds of stereo memory. Select a shorter pattern.');
    }
    if (d.id === 'jd-space' && !cache.has(signature(d))) cache.set(signature(d), await buildIR(ctx, d));
  }
  for (const k of cache.keys())
    if (!devices.some((d) => d.id === 'jd-space' && signature(d) === k)) cache.delete(k);
}
import type { SuiteTelemetryFrame, SuiteTelemetryMap } from './telemetry';
export type Meter = Record<string, number[][]>;
export function suiteGraph(ctx: BaseAudioContext, r: Routing, at: number, from: number, previewTelemetry = false) {
  const rate = ctx.sampleRate,
    config = plan(r, rate),
    sig = r.tempo.timeSignature ?? { numerator: 4, denominator: 4 },
    map = getTempoMap(r.tempo);
  const controls = new Map<string, AudioWorkletNode>();
  const offsets = new Map<AudioWorkletNode,number>();
  const lastParams = new Map<string, Record<string,number>>();
  function syncRack(list:Device[]){
    for (const d of list) {
      const node=controls.get(d.uid),prev=lastParams.get(d.uid);
      if(!node || !prev || !active(d))continue;
      for(const parameter of Object.keys(d.params)){
        const value=d.params[parameter];
        if(value===prev[parameter] || !automatable(d.id,parameter) || parameter==='pattern')continue;
        if(d.automation?.[parameter] && !d.automation[parameter].off)continue;
        node.port.postMessage({parameter,value});
        prev[parameter]=value;
      }
    }
  }
  const connections: { from: AudioNode; to: AudioNode }[] = [];
  const nodes: AudioNode[] = [],
    meters: Meter = Object.create(null),
    telemetry: SuiteTelemetryMap = Object.create(null);
  const isRealtime = typeof AudioContext !== 'undefined' && ctx instanceof AudioContext;
  const reductions=new Map<string,{reductionDb:number;t:number}>();
  const wantsTelemetry = isRealtime || previewTelemetry;
  // Pre-insert taps allow later channels to key earlier ones, without feedback.
  const detectorSources = [...r.sources ?? [], ...r.midiSources ?? []];
  const keys = new Map<string, GainNode>();
  const gates = new Map<number, GainNode>();
  function connectDetector(edge: AudioNode, i: number) {
    const key = keys.get(detectorSources[i] ?? '');
    if (!key) return;
    const gate = ctx.createGain();
    nodes.push(gate);
    gates.set(i,gate);
    edge.connect(gate).connect(key);
    connections.push({from:edge,to:gate});
  }
  for (const d of config.devices) {
    if (d.sidechain && detectorSources.includes(d.sidechain) && !keys.has(d.sidechain)) {
      const tap = ctx.createGain();
      nodes.push(tap);
      keys.set(d.sidechain, tap);
    }
  }
  function chain(input: AudioNode, list: Device[], offset = 0, send = false) {
    let edge = input;
    for (const d of list) {
      if (!active(d)) continue;
      const p = d.params,
        space = d.id === 'jd-space';
      const node = new AudioWorkletNode(ctx, 'jd-suite-v1', {
        numberOfInputs: space || d.sidechain ? 2 : 1,
        outputChannelCount: [2],
        processorOptions: {
          d: send
            ? {
                ...d,
                automation: { ...d.automation, mix: { off: true, points: [], shape: 'linear' } },
                params: { ...p, mix: 100, wetOnly: 1 },
              }
            : d,
          bpm: r.tempo.bpm,
          segments: map.toJSON(),
          beat: metronomeBeatTicks(sig),
          beats: sig.numerator,
          origin: from - at - offset / rate,
          telemetry: wantsTelemetry,
        },
      });
      nodes.push(node);
      controls.set(d.uid, node);
      offsets.set(node,offset);
      if(!send)lastParams.set(d.uid,{...p});
      if (d.id === 'jd-guard') {
        const data = (meters[d.uid] = [] as number[][]);
        node.port.onmessage = (e) => {
          if (isRealtime && data.length >= 240) data.shift();
          if (data.length < 40000) data.push(e.data);
        };
      } else if (wantsTelemetry && (d.id==='jd-compressor'||d.id==='jd-master-comp')) {
        node.port.onmessage=({data})=>{
          if(Number.isFinite(data?.reductionDb)&&Number.isFinite(data?.t))reductions.set(d.uid,data);
        };
      } else if (wantsTelemetry && (d.id === 'jd-space' || d.id === 'jd-echo' || d.id === 'jd-clean' || d.id === 'jd-grid')) {
        const frames = (telemetry[d.uid] = [] as SuiteTelemetryFrame[]);
        node.port.onmessage = (e) => {
          if (!e.data || typeof e.data !== 'object') return;
          if (isRealtime && frames.length >= 180) frames.shift();
          if (frames.length < 40000) frames.push(e.data as SuiteTelemetryFrame);
        };
      }
      if (d.sidechain) {
        const tap = keys.get(d.sidechain);
        if (tap) align(tap, offset).connect(node, 0, 1);
      }
      edge.connect(node);
      if (space) {
        const room = ctx.createConvolver(),
          delay = ctx.createDelay(1),
          hp = ctx.createBiquadFilter(),
          lp = ctx.createBiquadFilter();
        room.normalize = false;
        room.buffer = irs.get(ctx)!.get(signature(d))!;
        delay.delayTime.value = p.pre / 1000;
        hp.type = 'highpass';
        hp.frequency.value = p.low;
        lp.frequency.value = Math.min(rate * 0.49, p.high);
        edge.connect(delay).connect(room).connect(hp).connect(lp).connect(node, 0, 1);
        nodes.push(delay, room, hp, lp);
      }
      edge = node;
      offset += latency(d, rate);
    }
    return edge;
  }
  function align(edge: AudioNode, delay = config.channel): AudioNode {
    if (!delay) return edge;
    const n = ctx.createDelay(1 + delay / rate);
    n.delayTime.value = delay / rate;
    nodes.push(n);
    return edge.connect(n);
  }
  const returns = config.returns.filter(active).map((d) => {
    const bus = ctx.createGain();
    nodes.push(bus);
    return { bus, id: d.uid, out: chain(bus, [d], config.channel, true) };
  });
  return {
    config,
    meters,
    telemetry,
    reductions,
    align,
    chain,
    controls,
    reposition(atTime:number,fromTime:number,score?:typeof map){
      const tempo=score&&{bpm:score.baseBpm,segments:score.toJSON()};
      for(const [node,delay] of offsets){
        const frame=Math.round(atTime*rate)+delay;
        node.port.postMessage({position:{frame,origin:fromTime-frame/rate,tempo,ack:!isRealtime}});
      }
    },
    syncParameters(next:Routing){
      for(const track of next.tracks)syncRack(track);
      if(next.suite)syncRack(next.suite.master);
    },
    master(edge: AudioNode) {
      return chain(edge, config.master, config.channel);
    },
    returns(master: AudioNode) {
      for (const b of returns) b.out.connect(master);
    },
    send(post: AudioNode, i: number, pre=post) {
      for (const b of returns) {
        const edge = r.preAux?.[i]?.includes(b.id) ? pre : post;
        const level = r.aux[i]?.[b.id];
        if (level > 0 && level <= 100) {
          const n = ctx.createGain();
          n.gain.value = level / 100;
          nodes.push(n);
          edge.connect(n).connect(b.bus);
          connections.push({ from: edge, to: n });
        }
      }
    },
    connectDetector,
    setDetectorActive(i: number, active: boolean) {
      const gate = gates.get(i);
      if (gate) gate.gain.value = active ? 1 : 0;
    },
    insert(edge: AudioNode, i: number) {
      connectDetector(edge, i);
      return align(chain(edge, r.tracks[i]), config.channel - rackDelay(r.tracks[i], rate));
    },
    close() {
      for (const edge of connections) edge.from.disconnect(edge.to);
      for (const node of nodes) {
        if (node instanceof AudioWorkletNode) {
          node.port.postMessage('dispose');
          node.port.onmessage = null;
        }
        node.disconnect();
      }
      offsets.clear();
      controls.clear();
      lastParams.clear();
    },
  };
}
