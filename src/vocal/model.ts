import {isDevice,validDevice,type Device,type Suite} from '../suite/spec'
import type { TempoProject, StretchMode } from '../tempo/projectTempo';
import type { MidiOverlay } from '../utils/midiRows';
export const id = (): string => crypto.randomUUID();
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
export const gain = (db: number) => 10 ** (db / 20);
export const db = (level: number) => 20 * Math.log10(Math.max(1e-5, level));
export type Param = [string, number, number, number, number?];
export const stages: { name: string; params: Param[] }[] = [
  { name: 'Center Wave', params: [['DC target %', 0, -5, 5, 0.1]] },
  {
    name: 'VocalComp 8:1',
    params: [
      ['Attack ms', 1, 0.1, 80, 0.1],
      ['Release ms', 50, 5, 500],
      ['Input dB', 0, -12, 12, 0.5],
      ['Output dB', 0, -12, 12, 0.5],
      ['Knee output dB', -16, -36, -8, 0.1],
      ['Peak output dB', -13, -24, 0, 0.1],
    ],
  },
  {
    name: 'Tight and Close',
    params: [
      ['Length ms', 700, 100, 3000],
      ['Attack ms', 10, 1, 100],
      ['Perception', 0, 0, 120],
      ['Dry %', 100, 0, 100],
      ['Wet %', 35, 0, 100],
      ['HF absorb ms', 1812, 10, 3000],
    ],
  },
  {
    name: 'Heavy & Wide',
    params: [
      ['Low %', 50, 0, 200],
      ['High %', 200, 0, 200],
    ],
  },
  {
    name: 'SpitClear ≈',
    params: [
      '31',
      '44',
      '63',
      '88',
      '125',
      '180',
      '250',
      '355',
      '500',
      '710',
      '1k',
      '1.4k',
      '2k',
      '2.8k',
      '4k',
      '5.6k',
      '8k',
      '11.3k',
      '16k',
      '22k',
    ].map((h, i) => [
      h + ' Hz',
      [0, 0, 2, 0, 0, 0, -0.5, -3, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1.5, 2, 0][i],
      -18,
      18,
      0.5,
    ]),
  },
  {
    name: 'Mackie High Boost',
    params: [
      ['Frequency Hz', 12000, 1000, 19000, 50],
      ['Gain dB', 6, -15, 15, 0.5],
      ['Width', 1.2, 0.1, 6, 0.1],
    ],
  },
  { name: 'Kill the Mic Rumble', params: [['Cutoff shift', 0, -400, 600]] },
  {
    name: 'High Hiss Reduction',
    params: [
      ['Reduce dB', 40, 0, 60],
      ['Floor dB', 8, -20, 20],
      ['Decay %', 75, 0, 100],
    ],
  },
  { name: 'Normalize', params: [['Peak %', 70, 1, 100]] },
  {
    name: 'Hard Limiting',
    params: [
      ['Ceiling dB', -6.5, -20, 0, 0.1],
      ['Boost dB', 6, -12, 18, 0.5],
      ['Lookahead ms', 7, 1, 50],
      ['Release ms', 100, 2, 1000],
      ['Stereo link', 1, 0, 1],
    ],
  },
];
export type Slot = { index: number; on: boolean; values: number[] };
export const chain = (): Slot[] =>
  stages.map((s, index) => ({ index, on: true, values: s.params.map((p) => p[1]) }));
export const liveParams = {
  gate: ['Gate dB · 0 off', 0, -70, 0],
  deEss: ['De-ess dB', 4, 0, 15, 0.5],
  hp: ['Low cut Hz', 85, 10, 320],
  low: ['Body dB', 0, -15, 15, 0.5],
  mid: ['Presence dB', 2, -15, 15, 0.5],
  freq: ['Mid Hz', 3200, 120, 8000, 20],
  q: ['Q', 1, 0.1, 10, 0.1],
  high: ['Air dB', 2, -15, 15, 0.5],
  threshold: ['Threshold dB', -20, -60, 0],
  ratio: ['Ratio', 3, 1, 20, 0.5],
  attack: ['Attack ms', 8, 0, 100],
  release: ['Release ms', 110, 10, 900],
  room: ['Room %', 12, 0, 100],
  echo: ['Delay %', 6, 0, 100],
  duck: ['Duck dB', 0, 0, 20],
  depth: ['LFO pan %', 0, 0, 100],
  rate: ['LFO Hz', 0.3, 0.1, 10, 0.1],
} satisfies Record<string, Param>;
export type Live = Record<keyof typeof liveParams, number>;
export const styles: Record<string, Partial<Live>> = {
  'Clean Lead': {},
  'Rap Focus': { hp: 95, low: 1, mid: 3, high: 1, threshold: -24, ratio: 5, attack: 3, room: 5, echo: 3 },
  'Silk R&B': { hp: 72, low: 2, mid: 1, high: 3, ratio: 2.5, room: 23, echo: 13 },
  'Wide Doubles': { hp: 150, low: -3, mid: -1, room: 22, echo: 10, depth: 20 },
  'Airy Ad-libs': { hp: 180, low: -4, high: 4, room: 32, echo: 24, depth: 48 },
  'JD Legacy Vocal': { deEss: 0, hp: 10, mid: 0, high: 0, ratio: 1, room: 0, echo: 0 },
  Flat: { deEss: 0, hp: 10, mid: 0, high: 0, ratio: 1, room: 0, echo: 0 },
};
export function preset(style: string) {
  const live = Object.fromEntries(Object.entries(liveParams).map(([k, p]) => [k, p[1]])) as Live;
  return {
    version: 2,
    style,
    legacy: style === 'JD Legacy Vocal',
    slots: chain(),
    live: { ...live, ...styles[style] },
    eq: style !== 'Flat' && style !== 'JD Legacy Vocal',
    comp: true,
    sends: true,
    pre: false,
    bypass: false,
  };
}
export type Preset = ReturnType<typeof preset>;
export const colors = ['#5fefce', '#a79aff', '#fbab68', '#ef83ba', '#70b8ff', '#ddeb83'];
export function track(name: string, index: number, style = 'Clean Lead') {
  return {
    id: id(),
    name,
    color: colors[index % colors.length],
    mix: preset(style),
    mute: false,
    solo: false,
    volume: index === 0 ? 0 : -6,
    pan: 0,
    bus: 'Vocals',
    automation: [] as { time: number; db: number }[],
    auto: style !== 'Flat',
  };
}
export type GlueLimiterParams = { level: number; threshold: number; ratio: number; ceiling: number };
export const trackGlueDefaults: GlueLimiterParams = { level: 0, threshold: -18, ratio: 1, ceiling: -1 };
export type ClassicSlot =
  | { id: 'vocal-de-esser' | 'room-and-delay' | 'jd-tune-x'; enabled: boolean }
  | { id: 'glue-limiter'; enabled: boolean; params: GlueLimiterParams };
export type TrackPluginSlot = ClassicSlot | Device;
export type TrackPluginId = ClassicSlot['id'];
export type Track = ReturnType<typeof track> & {
  // Multiple playlist rows can feed the same pre-insert Production detector.
  sharedSource?: string;
  plugins?: TrackPluginSlot[];
  preAux?: string[];
  aux?: Record<string, number>;
  tuneX?: import('./pitch/tuneX').TuneXState;
};

export function validTrackPlugins(slots: unknown): slots is TrackPluginSlot[] {
  const num = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  if (!Array.isArray(slots) || slots.length > 16) return false;
  const ids = new Set<string>();
  for (const slot of slots) {
    if(slot && isDevice(slot)){
      if(!validDevice(slot)||ids.has('uid:'+slot.uid))return false
      ids.add('uid:'+slot.uid)
      continue
    }
    if (!slot || typeof slot !== 'object' || typeof slot.enabled !== 'boolean' ||
        !['vocal-de-esser','room-and-delay','glue-limiter','jd-tune-x'].includes(slot.id) || ids.has(slot.id)) return false;
    ids.add(slot.id);
    if (slot.id === 'glue-limiter') {
      const p = slot.params;
      if (!p || !num(p.level,-60,10) || !num(p.threshold,-60,0) || !num(p.ratio,1,20) || !num(p.ceiling,-20,0)) return false;
    }
  }
  return true;
}

export type Clip = {
  sampleBpm?:number;
  frozenFrom?:string;
  vocalFx?:import('./pitch/fx').FX;
  pitch?: import('./pitch/model').Pitch;
  id: string;
  asset: string;
  track: string;
  name: string;
  start: number;
  offset: number;
  length: number;
  fadeIn: number;
  fadeOut: number;
  trim: number;
  muted: boolean;
  productionTiming?:{mode:StretchMode; sourceBpm:number;lengthBars:number;reset?:{lengthBars:number;mode:StretchMode;sourceBpm?:number}};
};
export type CycleRange = {
  start:number; end:number; enabled:boolean; snap:'Bar'|'Half bar'|'Beat'|'1/8'|'1/16'|'Free';
  passes:number; countIn:0|1|2; preRoll:boolean; musical?:boolean
};
export type FavoriteMarker = { at:number; frame:number; takeNumber:number };
export type RecordingMetadata = { rate:number; frames:number; recordedAt:number; shiftMs:number; runId:string };
export type Take = Clip & {
  number:number; favorite:boolean; markers:FavoriteMarker[]; partial:boolean; recording:RecordingMetadata;
  tuneXSnapshot?: import('./pitch/tuneX').TuneXState;
};
export type Crossfade = { ms:number; curve:'Linear'|'Equal power'|'Custom'; shape:number; zero:boolean };
// Segment coordinates are half-open frame intervals relative to the folder.
export type CompSegment = { start:number; end:number; takeId:string; transition?:Crossfade };
export type Comp = { id:string; name:string; segments:CompSegment[] };
export type TakeFolder = {
  id:string; clipId:string; track:string; name:string; start:number; end:number; rate:number;
  nextTake:number; takes:Take[]; comps:Comp[]; activeComp:string; previousComp?:string;
  fade:Crossfade; expanded:boolean; height?:number; waveZoom?:number; favoritesOnly?:boolean;
  outputs?:string[];
};
export type Session = {
  cycle?:CycleRange;
  takeFolders?:TakeFolder[];
  suite?:Suite;
  sections?:import('./sections').Section[];
  pitchKey?: import('./pitch/model').Key;
  id:string; name:string; bpm:number; tracks:Track[]; clips:Clip[]; midiOverlays?:MidiOverlay[]; midiGridBpm?:number; productionTempo?:Omit<TempoProject,'bpm'>;
  master:{level:number; vocals:number; music:number; room:number; echo:number; threshold:number; ratio:number; ceiling:number};
};
export function session(): Session {
  return {
    id: id(),
    name: 'Midnight Session',
    bpm: 96,
    tracks: [
      track('Lead Vocal', 0),
      track('Double', 1, 'Wide Doubles'),
      track('Ad-libs', 2, 'Airy Ad-libs'),
      track('Harmony', 3, 'Silk R&B'),
      { ...track('Instrumental', 4, 'Flat'), bus: 'Music', volume: -9 },
    ],
    clips: [] as Clip[],
    master: { level: -2, vocals: 0, music: 0, room: -4, echo: -6, threshold: -9, ratio: 2, ceiling: -1 },
  };
}
export function measure(data: Float32Array) {
  let peak = 0,
    sum = 0,
    count = 0;
  for (let i = 0; i < data.length; i += 1024) {
    let energy = 0;
    for (let j = i; j < Math.min(i + 1024, data.length); j++) {
      peak = Math.max(peak, Math.abs(data[j]));
      energy += data[j] ** 2;
    }
    const n = Math.min(1024, data.length - i);
    if (energy / n > 1e-5) {
      sum += energy;
      count += n;
    }
  }
  const rms = db(Math.sqrt(sum / Math.max(count, 1)));
  return {
    peak: db(peak),
    rms,
    trim: count ? Math.round(clamp(Math.min(-18 - rms, -4 - db(peak)), -18, 18) * 10) / 10 : 0,
  };
}
export function validPreset(p: Preset) {
  const ok = (v: number, param: Param) => Number.isFinite(v) && v >= param[2] && v <= param[3];
  return (
    p?.version === 2 &&
    typeof p.style === 'string' &&
    ['legacy', 'eq', 'comp', 'sends', 'pre', 'bypass'].every(
      (key) => typeof p[key as keyof Preset] === 'boolean',
    ) &&
    Object.entries(liveParams).every(([k, param]) => ok(p.live?.[k as keyof Live], param)) &&
    Array.isArray(p.slots) &&
    p.slots.length === 10 &&
    new Set(p.slots.map((s) => s.index)).size === 10 &&
    p.slots.every(
      (s) =>
        Number.isInteger(s.index) &&
        typeof s.on === 'boolean' &&
        Array.isArray(s.values) &&
        stages[s.index]?.params.length === s.values.length &&
        stages[s.index].params.every((param, i) => ok(s.values[i], param)),
    )
  );
}

// Preserve complete source takes for comping. Only the punch region is replaced.
export function punch(clips: Clip[], take: Clip) {
  const stop = take.start + take.length;
  return clips.flatMap((c) => {
    const end = c.start + c.length;
    if (c.muted || c.track !== take.track || c.start >= stop || end <= take.start) return [c];
    const parts: Clip[] = [{ ...c, muted: true }];
    if (take.start - c.start >= 0.001)
      parts.push({ ...c, id: id(), length: take.start - c.start, fadeOut: 0.004 });
    if (end - stop >= 0.001)
      parts.push({
        ...c,
        id: id(),
        start: stop,
        offset: c.offset + stop - c.start,
        length: end - stop,
        fadeIn: 0.004,
      });
    return parts;
  });
}

// Estimate active signal levels after trimming, ignoring silence. Reserve space for backing vocals.
export function balance(p: Session, get: (c: Clip) => Float32Array) {
  const levels = new Map<string, number[]>();
  const clips = p.clips.map((c) => {
    const t = p.tracks.find((a) => a.id === c.track)!;
    if (c.muted || t.mute) return c;
    const { rms, trim } = measure(get(c));
    if (rms <= -95) return c;
    const values = levels.get(t.id) ?? [];
    values.push(rms + trim);
    levels.set(t.id, values);
    return { ...c, trim };
  });
  const tracks = p.tracks.map((t, i) => {
    const values = levels.get(t.id);
    if (!values) return t;
    const avg = values.reduce((sum, n) => sum + n, 0) / values.length;
    const target = i === 0 ? -18 : t.bus === 'Music' ? -23 : -26;
    const volume = clamp(Math.round((target - avg) * 2) / 2, -30, 6);
    const live = { ...t.mix.live };
    if (!t.mix.bypass && !t.mix.legacy) {
      if (t.bus === 'Music' && levels.has(p.tracks[0].id)) live.duck = 3;
      else if (t.mix.comp && live.ratio > 1) live.threshold = clamp(Math.round(avg - 3), -32, -12);
    }
    return { ...t, volume, mix: { ...t.mix, live } };
  });
  return { ...p, clips, tracks };
}

// A folder follows its stable clip ID through timeline moves, track changes and Production round trips.
export function syncFolders(p:Session):Session{
 if(!p.takeFolders?.length)return p;
 const clips=new Map(p.clips.map(c=>[c.id,c]));
 const takeFolders=p.takeFolders.flatMap(f=>{
   const clip=clips.get(f.clipId);
   if(!clip)return [];
   if(f.track===clip.track&&f.start===clip.start)return [f];
   return [{...f,track:clip.track,start:clip.start,end:clip.start+(f.end-f.start),
     takes:f.takes.map(t=>({...t,track:clip.track,start:clip.start}))}];
 });
 return {...p,takeFolders};
}
