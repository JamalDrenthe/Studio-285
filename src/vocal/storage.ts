import {validSharedMixer,validInsert} from '../audio/sharedMixerState';
import { validCycle, cycleFrames } from './cycle';
import { renderComp, type Recipe } from './takes';
import {validFx} from './pitch/fx';
import { validPitch, validKey } from './pitch/model';
import { validTuneX } from './pitch/tuneX';
import {validSuite} from '../suite/spec'
import { clampBpm, validateTempoAutomation, validateTempoSegments, validateTimeSignature } from '../tempo/tempoMap';
import { validateMidiOverlays } from '../utils/midiRows';
import { buffer, channelData, type Library } from './audio';
import { validPreset, validTrackPlugins, id, type Session, type Preset } from './model';

const open = new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open('Studio285-vocal', 1);
  r.onupgradeneeded = () => {
    for (const key of ['sessions', 'audio', 'presets'])
      if (!r.result.objectStoreNames.contains(key)) r.result.createObjectStore(key);
  };
  r.onerror = () => reject(r.error);
  r.onsuccess = () => {
    r.result.onversionchange = () => r.result.close();
    resolve(r.result);
  };
});
async function request<T>(store: string, fn: (s: IDBObjectStore) => IDBRequest, write = false): Promise<T> {
  const db = await open;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, write ? 'readwrite' : 'readonly');
    const result = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = () => reject(tx.error || Error('Local storage full'));
  });
}
export const sessions = () => request<Session[]>('sessions', (s) => s.getAll());
export const readVocalSession = (key: string) => request<Session | undefined>('sessions', (s) => s.get(key));
export const presets = () => request<{ name: string; mix: Preset }[]>('presets', (s) => s.getAll());
export const savePreset = (name: string, mix: Preset) =>
  request('presets', (s) => s.put({ name, mix }, name), true);
export async function save(p: Session, makeCurrent=true) {
  await request('sessions', (s) => s.put(p, p.id), true);
  if(makeCurrent)localStorage.setItem('vocal.last', p.id);
}
// Only call for a newly recalled session that has never been opened.
export const discardUnopenedSession = (key:string) => request('sessions',s=>s.delete(key),true);

// IndexedDB has a per-value size limit in Chromium (~127 MiB). Long
// stereo recordings can exceed it even with plenty of device storage. Keep
// each planar slice bounded; never serialize a view of the full backing buffer.
const LOCAL_AUDIO_FRAMES = 1_800_000;
const INLINE_AUDIO_BYTES = 32 * 1024 * 1024;
type LocalAudioManifest = { format: 2; channels: number; frames: number; rate: number; chunkFrames: number };
type LocalAudioRecord = LocalAudioManifest | { channels: Float32Array[]; rate: number } | { recipe: Recipe };
const audioChunkRange = (asset: string) => IDBKeyRange.bound([asset], [asset, []]);
function putLocalAudio(tx: IDBTransaction, asset: string, b: AudioBuffer) {
  // Array keys are reserved for chunks; existing session assets use string keys.
  // Retain the v1 database schema and legacy small records so open tabs and
  // rollback can continue to read existing sessions.
  const chunks = tx.objectStore('audio');
  chunks.delete(audioChunkRange(asset));
  if (b.length * b.numberOfChannels * 4 <= INLINE_AUDIO_BYTES) {
    chunks.put({channels: channelData(b), rate: b.sampleRate}, asset);
    return;
  }
  const manifest: LocalAudioManifest = { format: 2, channels: b.numberOfChannels, frames: b.length,
    rate: b.sampleRate, chunkFrames: LOCAL_AUDIO_FRAMES };
  for (let channel = 0; channel < b.numberOfChannels; channel++) {
    const source = b.getChannelData(channel);
    for (let offset = 0, index = 0; offset < b.length; offset += LOCAL_AUDIO_FRAMES, index++)
      chunks.put(source.slice(offset, Math.min(b.length, offset + LOCAL_AUDIO_FRAMES)), [asset, channel, index]);
  }
  tx.objectStore('audio').put(manifest, asset);
}
async function writeLocalAudio(stores: string[], write: (tx: IDBTransaction) => void) {
  const db = await open;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error?.name === 'QuotaExceededError'
      ? Error('Local storage full · free space before importing or saving audio.')
      : tx.error ?? Error('Local storage write aborted'));
    try { write(tx); } catch (error) { tx.abort(); reject(error); }
  });
}
export const storeAudio = (asset: string, b: AudioBuffer) =>
  writeLocalAudio(['audio'], tx => putLocalAudio(tx, asset, b));
async function removeLocalAudio(assets: string[]) {
  await writeLocalAudio(['audio'], tx => {
    for (const asset of assets) {
      tx.objectStore('audio').delete(asset);
      tx.objectStore('audio').delete(audioChunkRange(asset));
    }
  });
}

const padSampleIds = (p: Session) =>
  p.midiOverlays?.flatMap((o) =>
    o.instrument?.pads?.flatMap((pad) => (pad.sampleAssetId ? [pad.sampleAssetId] : [])) ?? [],
  ) ?? [];

export const assets = (p: Session) => Array.from(new Set([
  ...p.clips.map(c=>c.asset), ...p.takeFolders?.flatMap(f=>f.takes.map(t=>t.asset))??[], ...padSampleIds(p)
]));
export const storeRecipe=(key:string,recipe:Recipe)=>writeLocalAudio(['audio'],tx=>{
  tx.objectStore('audio').delete(audioChunkRange(key));
  tx.objectStore('audio').put({recipe},key);
});
// Commit audio and its session reference together so a reload can never see half a pass.
export async function savePass(p:Session,asset:string,b:AudioBuffer){
 await writeLocalAudio(['audio','sessions'],tx=>{
   putLocalAudio(tx,asset,b);
   tx.objectStore('sessions').put(p,p.id);
 });
 localStorage.setItem('vocal.last',p.id);
}
async function readLocalAudio(key: string): Promise<AudioBuffer | { recipe: Recipe } | null> {
  const db = await open;
  return new Promise((resolve, reject) => {
    // Read the manifest and all its chunks from one snapshot. Request the
    // next slice only after copying the current one into its destination.
    const tx = db.transaction(['audio'], 'readonly');
    let result: AudioBuffer | { recipe: Recipe } | null = null;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? Error('Could not read local audio'));
    const fail = (error: unknown) => { reject(error); tx.abort(); };
    const req = tx.objectStore('audio').get(key);
    req.onsuccess = () => {
      try {
        const source = req.result as LocalAudioRecord | undefined;
        if (!source) return;
        if ('recipe' in source) { result = source; return; }
        if (!('format' in source)) { result = buffer(source.channels, source.rate); return; }
        if (source.format !== 2 || !Number.isSafeInteger(source.frames) || source.frames < 1 ||
            !Number.isSafeInteger(source.channels) || source.channels < 1 || source.channels > 32 ||
            !Number.isSafeInteger(source.chunkFrames) || source.chunkFrames < 1 ||
            source.chunkFrames > LOCAL_AUDIO_FRAMES || !Number.isFinite(source.rate) || source.rate <= 0)
          throw Error('Invalid local audio manifest');
        const audio = new AudioBuffer({length: source.frames, numberOfChannels: source.channels, sampleRate: source.rate});
        const chunks = tx.objectStore('audio');
        let channel = 0, offset = 0, index = 0;
        const next = () => {
          if (channel === source.channels) { result = audio; return; }
          const part = chunks.get([key,channel,index]);
          part.onsuccess = () => {
            try {
              const samples = part.result;
              const length = Math.min(source.chunkFrames, source.frames-offset);
              if (!(samples instanceof Float32Array) || samples.length !== length)
                throw Error('Incomplete local audio chunks · restore the original session');
              audio.getChannelData(channel).set(samples,offset);
              offset += length; index++;
              if (offset === source.frames) { channel++; offset=0; index=0; }
              next();
            } catch (error) { fail(error); }
          };
        };
        next();
      } catch (error) { fail(error); }
    };
  });
}
export async function readVocalAudio(key: string) {
  if (key.startsWith('rack:playlist:')) {
    const { readRackSample } = await import('../audio/localRackSamples');
    const blob = await readRackSample(key.slice(5));
    return blob ? new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer()) : null;
  }
  const src = await readLocalAudio(key);
  if(src && 'recipe' in src)return renderComp(src.recipe,readVocalAudio);
  return src;
}
async function readSessionAudio(id: string, pads: Set<string>): Promise<AudioBuffer | null> {
  const local = await readVocalAudio(id);
  if (local || !pads.has(id) || id.startsWith('spliced:')) return local;
  const { readRackSample, MAX_RACK_SAMPLE_BYTES, MAX_RACK_SAMPLE_SECONDS } = await import('../audio/localRackSamples');
  const stored = await readRackSample(id);
  if (!stored?.size || stored.size > MAX_RACK_SAMPLE_BYTES) return null;
  const sample = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await stored.arrayBuffer());
  return sample.duration <= MAX_RACK_SAMPLE_SECONDS && sample.numberOfChannels <= 2 ? sample : null;
}

export async function restore(p: Session) {
  const lib: Library = new Map();
  const pads = new Set(padSampleIds(p));
  for (const key of new Set([...p.clips.map(c=>c.asset), ...pads])) {
    const wave = await readSessionAudio(key, pads);
    if (wave) lib.set(key, wave);
  }
  return lib;
}

// Float PCM, chunked on frame boundaries for the private recording endpoint.
export function floatWav(b: AudioBuffer, start = 0, length = b.length) {
  const num = b.numberOfChannels,
    size = length * num * 4;
  const v = new DataView(new ArrayBuffer(44 + size));
  const tag = (offset: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  v.setUint32(4, size + 36, true);
  tag(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 3, true);
  v.setUint16(22, num, true);
  v.setUint32(24, b.sampleRate, true);
  v.setUint32(28, b.sampleRate * num * 4, true);
  v.setUint16(32, num * 4, true);
  v.setUint16(34, 32, true);
  tag(36, 'data');
  v.setUint32(40, size, true);
  channelData(b).forEach((x, c) => {
    for (let i = 0; i < length; i++) v.setFloat32(44 + (i * num + c) * 4, x[start + i], true);
  });
  return new Blob([v.buffer], { type: 'audio/wav' });
}
export async function backup(p: Session, lib: Library, user: string) {
  const { uploadRecording, removeRecording, listRecordings } = await import('../firebase/studioRecordings');
  const { saveVocalDocument } = await import('../firebase/studioCloud');
  const files: { asset: string; parts: string[] }[] = [];
  const ids=assets(p), pads=new Set(padSampleIds(p));
  // Preflight complete sizes and metadata without uploading partial sessions.
  const chunks:{asset:string;buffer:AudioBuffer;parts:number}[]=[];
  let estimated=0;
  checkSession(p);
  for(const asset of ids){
    const b=lib.get(asset)??await readSessionAudio(asset,pads);
    if(!b)throw Error('Relink audio first');
    const parts=Math.ceil(b.length/1800000);
    if(!parts||parts>32||b.numberOfChannels>2)throw Error('Session audio exceeds backup limits. Download a .s285 copy.');
    estimated+=b.length*b.numberOfChannels*4+44*parts;
    chunks.push({asset,buffer:b,parts});
  }
  if(JSON.stringify({p,files:chunks.map(c=>({asset:c.asset,parts:Array(c.parts).fill('0'.repeat(60))}))}).length>180000)
    throw Error('Session exceeds cloud metadata limit. Download the .s285 backup instead.');
  const quota=await listRecordings(user);
  if(quota.canUpload===false)throw Error('An active backup add-on is required.');
  if(typeof quota.usedBytes==='number'&&typeof quota.quotaBytes==='number'&&estimated>quota.quotaBytes-quota.usedBytes)
    throw Error('Not enough backup capacity. Local session is unchanged.');
  const uploaded:string[]=[];
  try{
    for(const c of chunks){
      const parts:string[]=[];
      for(let i=0;i<c.buffer.length;i+=1800000){
        const id=await uploadRecording(user,floatWav(c.buffer,i,Math.min(1800000,c.buffer.length-i)));
        parts.push(id);uploaded.push(id);
      }
      files.push({asset:c.asset,parts});
    }
  }catch(error){
    // No metadata write has happened. Clean up only newly uploaded objects.
    await Promise.allSettled(uploaded.map(id=>removeRecording(user,id)));
    throw error;
  }
  // An uncertain metadata write may already have succeeded. Never delete
  // uploaded audio on that basis; leave recoverable objects intact.
  await saveVocalDocument(user,p.name,'session',{p,files});
}
// Preserve the original cloud document and reuse its existing private audio objects.
export async function saveMidiBackup(p: Session, user: string) {
  checkSession(p);
  if (!p.midiOverlays?.length) throw Error('There is no MIDI to back up.');
  const { findPrivateStarter, saveVocalDocument } = await import('../firebase/studioCloud');
  for (const doc of await findPrivateStarter(user, p.name)) {
    let source:Parameters<typeof recall>[0];
    try {source=JSON.parse(doc.payload);} catch {continue;}
    const keys = assets(p);
    if (!source || !Array.isArray(source.files) || source.files.length !== keys.length ||
        keys.some(key => !source.files.some(v => v.asset === key && Array.isArray(v.parts) && v.parts.length))) continue;
    await saveVocalDocument(user, (p.name.slice(0,55) + ' · MIDI'), 'session', {p, files:source.files});
    return;
  }
  throw Error('No matching private WAV backup found; use Back up session for a new copy.');
}
export function checkSession(p: Session) {
  const num = (v: number, lo = -100, hi = 100) => Number.isFinite(v) && v >= lo && v <= hi;
  if (
    !p || (p.sharedMixer!==undefined&&!validSharedMixer(p.sharedMixer)) || (p.cycle!==undefined&&!validCycle(p.cycle)) || (p.suite!==undefined&&!validSuite(p.suite)) || (p.sections!==undefined&&(!Array.isArray(p.sections)||p.sections.length>256||p.sections.some(m=>!m||typeof m.id!=='string'||typeof m.name!=='string'||m.name.length>100||!Number.isInteger(m.bar)||!num(m.bar,1,1000)||!Number.isInteger(m.bars)||!num(m.bars,1,256)))) || (p.pitchKey!==undefined&&!validKey(p.pitchKey)) ||
    typeof p.name !== 'string' ||
    (p.midiOverlays!==undefined && !validateMidiOverlays(p.midiOverlays)) ||
    typeof p.bpm!=='number' || clampBpm(p.bpm)!==p.bpm ||
    (p.midiGridBpm!==undefined&&clampBpm(p.midiGridBpm)!==p.midiGridBpm) ||
    (p.productionTempo?.tempoAutomation!==undefined&&!validateTempoAutomation(p.productionTempo.tempoAutomation)) ||
    (p.productionTempo?.tempoMap!==undefined&&!validateTempoSegments(p.productionTempo.tempoMap)) ||
    (p.productionTempo?.timeSignature!==undefined&&!validateTimeSignature(p.productionTempo.timeSignature)) ||
    !Array.isArray(p.tracks) ||
    !p.tracks.length ||
    p.tracks.length > 48 ||
    p.tracks.some(
      (t) =>
        (t.mixerInsert!==undefined&&!validInsert(t.mixerInsert)) || !validPreset(t.mix) || (t.preAux!==undefined && (!Array.isArray(t.preAux)||t.preAux.some(k=>typeof k!=="string"))) || (t.aux!==undefined&&(!t.aux||typeof t.aux!=='object'||Object.values(t.aux).some(v=>!num(v,0,100)))) ||
        (t.plugins !== undefined && !validTrackPlugins(t.plugins)) ||
        (t.tuneX !== undefined && !validTuneX(t.tuneX)) ||
        !['Vocals', 'Music', 'Master'].includes(t.bus) ||
        typeof t.name !== 'string' ||
        !num(t.volume) ||
        !num(t.pan) ||
        !Array.isArray(t.automation) ||
        t.automation.some((a) => !num(a.time, 0, 1200) || !num(a.db, -60, 12)),
    ) ||
    new Set(p.tracks.map((t) => t.id)).size !== p.tracks.length ||
    p.tracks.some(
      (t) => typeof t.id !== 'string' || !/^#[0-9a-f]{6}$/i.test(t.color) || !num(t.volume, -60, 10),
    ) ||
    !Array.isArray(p.clips) ||
    new Set(p.clips.map((c) => c.id)).size !== p.clips.length ||
    p.clips.some(
      (c) =>
        (c.frozenFrom!==undefined&&typeof c.frozenFrom!=='string') ||
        (c.sampleBpm!==undefined&&!num(c.sampleBpm,10,522))|| (c.vocalFx!==undefined&&(!validFx(c.vocalFx)||(c.vocalFx.tempo!==1&&c.productionTiming&&c.productionTiming.mode!=='none'))) ||
        (c.pitch!==undefined&&!validPitch(c.pitch)) ||
        typeof c.id !== 'string' ||
        typeof c.asset !== 'string' ||
        typeof c.name !== 'string' ||
        !p.tracks.some((t) => t.id === c.track) ||
        !num(c.start, 0, 1200) ||
        !num(c.offset, 0, 600) ||
        !num(c.length, 1/48000, 600) ||
        !num(c.trim, -60, 24) ||
        !num(c.fadeIn, 0, 600) ||
        !num(c.fadeOut, 0, 600) ||
        (c.productionTiming!==undefined&&(!c.productionTiming||
          !['none','resample','stretch','slice'].includes(c.productionTiming.mode)||
          !num(c.productionTiming.sourceBpm,10,522)||!num(c.productionTiming.lengthBars,.0001,360)||
          (c.productionTiming.reset!==undefined&&(!c.productionTiming.reset||
            !['none','resample','stretch','slice'].includes(c.productionTiming.reset.mode)||
            !num(c.productionTiming.reset.lengthBars,.0001,360)||
            (c.productionTiming.reset.sourceBpm!==undefined&&!num(c.productionTiming.reset.sourceBpm,10,522)))))),
    ) ||
    !['level', 'vocals', 'music', 'room', 'echo', 'threshold', 'ratio', 'ceiling'].every((k) =>
      num(p.master?.[k as keyof Session['master']], -60, 20),
    ) ||
    !num(p.master.ratio, 1, 20) ||
    !num(p.master.level, -60, 10) ||
    !num(p.master.ceiling, -20, 0)
  )
    throw Error('Invalid vocal session');
  if (p.takeFolders!==undefined) {
    const validFade=(f:import('./model').Crossfade)=>f&&num(f.ms,0,250)&&['Linear','Equal power','Custom'].includes(f.curve)&&num(f.shape,.1,10)&&typeof f.zero==='boolean';
    const folders=p.takeFolders;
    if(!Array.isArray(folders)||new Set(folders.map(f=>f.id)).size!==folders.length||
       new Set(folders.map(f=>f.clipId)).size!==folders.length)throw Error('Invalid take folders');
    for(const f of folders){
      const clip=p.clips.find(c=>c.id===f.clipId);
      if(!clip||clip.track!==f.track||typeof f.id!=='string'||typeof f.name!=='string'||!num(f.start,0,1200)||
         !num(f.end,f.start+.001,1200.0001)||f.end-f.start>590.0001||![44100,48000].includes(f.rate)||!validFade(f.fade)||
         !Number.isSafeInteger(f.nextTake)||!Array.isArray(f.takes)||!f.takes.length||!Array.isArray(f.comps)||
         !f.comps.some(c=>c.id===f.activeComp)||new Set(f.comps.map(c=>c.id)).size!==f.comps.length||
         (f.outputs!==undefined&&(!Array.isArray(f.outputs)||f.outputs.some(x=>typeof x!=='string'))))
        throw Error('Invalid take folder');
      const takes=new Map(f.takes.map(t=>[t.id,t]));
      if(takes.size!==f.takes.length)throw Error('Duplicate take');
      for(const t of f.takes){
        const m=t.recording;
        if(!m||typeof t.id!=='string'||typeof t.asset!=='string'||typeof t.name!=='string'||t.track!==f.track||
          !Number.isSafeInteger(t.number)||t.number<1||t.number>=f.nextTake||!num(t.offset,0,600)||!Number.isSafeInteger(m.frames)||
          m.frames<1||m.frames>cycleFrames(f,f.rate)||(!t.partial&&m.frames!==cycleFrames(f,f.rate))||
          m.rate!==f.rate||!Number.isFinite(t.length)||Math.abs(t.length-m.frames/f.rate)>1e-7||
          !Array.isArray(t.markers)||t.markers.some(k=>!Number.isFinite(k.at)||!num(k.frame,0,m.frames))||
          (t.pitch!==undefined&&!validPitch(t.pitch)))throw Error('Invalid take metadata');
      }
      for(const comp of f.comps){
        if(typeof comp.id!=='string'||typeof comp.name!=='string'||!Array.isArray(comp.segments)||!comp.segments.length)throw Error('Invalid comp');
        let edge=0;
        for(const s of comp.segments){
          const take=takes.get(s.takeId);
          if(!take||s.start!==edge||!Number.isSafeInteger(s.end)||s.end<=edge||s.end>take.recording.frames||
             (s.transition!==undefined&&!validFade(s.transition)))throw Error('Invalid comp segment');
          edge=s.end;
        }
      }
    }
  }
}
// Decode the exact float WAV written by floatWav without OS codec or device dependencies.
async function decodeBackupChunk(blob: Blob, ctx: BaseAudioContext) {
  const bytes = await blob.arrayBuffer();
  const v = new DataView(bytes);
  if (v.byteLength < 44 || v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57415645 ||
      v.getUint32(12) !== 0x666d7420 || v.getUint32(16, true) !== 16 || v.getUint16(20, true) !== 3 ||
      v.getUint32(36) !== 0x64617461) return ctx.decodeAudioData(bytes);
  const channels = v.getUint16(22, true);
  const rate = v.getUint32(24, true);
  const payload = v.getUint32(40, true);
  const frames = payload / (4 * channels);
  // Preserve the actual backup sample rate instead of resampling through the
  // current device context. A Hub launch may happen before any audio gesture.
  if (![1, 2].includes(channels) || rate<8000 || rate>192000 || payload !== bytes.byteLength - 44 ||
      !Number.isInteger(frames) || frames < 1 || frames > 1800000 ||
      v.getUint16(34, true) !== 32) throw Error('Invalid Studio backup audio.');
  const result = ctx.createBuffer(channels, frames, rate);
  for (let c = 0; c < channels; c++) {
    const samples = result.getChannelData(c);
    for (let i = 0; i < frames; i++) {
      const sample = v.getFloat32(44 + 4 * (i * channels + c), true);
      if (!Number.isFinite(sample)) throw Error('Invalid Studio backup samples.');
      samples[i] = sample;
    }
  }
  return result;
}

export async function recall(
  data: { p: Session; files: { asset: string; parts: string[] }[] },
  user: string,
  ctx: BaseAudioContext,
  keys?: { asset: (asset: string) => string },
) {
  const { retrieveRecording } = await import('../firebase/studioRecordings');
  const { p, files } = data;
  checkSession(p);
  const restored = new Map<string, string>();
  for (const asset of assets(p)) {
    const entry = files.find((f) => f.asset === asset);
    if (!entry) throw Error('Incomplete backup');
    const key = keys?.asset(asset) ?? id();
    if (keys && await request('audio', (s) => s.get(key))) {
      restored.set(asset, key);
      continue;
    }
    if (!Array.isArray(entry.parts) || !entry.parts.length || entry.parts.length > 32) throw Error('Invalid backup audio references.');
    const parts: AudioBuffer[] = [];
    // Two requests at a time avoids serial network latency without unbounded memory on phones.
    for (let i = 0; i < entry.parts.length; i += 2) {
      parts.push(...await Promise.all(entry.parts.slice(i, i + 2).map(async (key) => {
        try {
          return await decodeBackupChunk(await retrieveRecording(user, key), ctx);
        } catch (e) {
          throw Error('Could not restore a private audio part: ' + (e instanceof Error ? e.message || e.name : String(e)));
        }
      })));
    }
    const first=parts[0];
    if(parts.some(part=>part.sampleRate!==first.sampleRate||part.numberOfChannels!==first.numberOfChannels))throw Error('Studio backup audio parts have incompatible formats.');
    const frames = parts.reduce((n, x) => n + x.length, 0);
    const b = ctx.createBuffer(first.numberOfChannels, frames, first.sampleRate);
    let a = 0;
    for (const part of parts) {
      channelData(part).forEach((x, c) => b.getChannelData(c).set(x, a));
      a += part.length;
    }
    await storeAudio(key, b);
    restored.set(asset, key);
  }
  return relinkRestoredSources(p,restored)
}
function relinkRestoredSources(p:Session,restored:Map<string,string>):Session{
  const next=structuredClone(p)
  for(const slot of [...next.tracks.flatMap(t=>t.plugins??[]),...next.suite?.master??[],...next.sharedMixer?.channels.flatMap(c=>[...c.jdRack??[],...c.jdSuite?.master??[],...c.jdSuite?.returns??[]])??[]]){
    if('profile' in slot&&slot.profile)slot.profile.source=restored.get(slot.profile.source)??slot.profile.source
  }
  for(const f of next.takeFolders??[])for(const t of f.takes)t.asset=restored.get(t.asset)!;
  for (const overlay of next.midiOverlays ?? []) for (const pad of overlay.instrument?.pads ?? []) {
    if (pad.sampleAssetId) pad.sampleAssetId = restored.get(pad.sampleAssetId) ?? pad.sampleAssetId;
  }
  return { ...next, id: id(), clips: next.clips.map((c) => ({ ...c, asset: restored.get(c.asset)! })) };
}

// Portable session: signature, manifest byte length, UTF-8 manifest and de-duplicated planar float audio.
export async function packSession(p:Session,lib:Library){
  const all=new Map(lib),pads=new Set(padSampleIds(p));
  for(const key of assets(p))if(!all.has(key)){
    const source=await readSessionAudio(key,pads);
    if(!source)throw Error('Missing take audio · restore before packing');
    all.set(key,source);
  }
  return pack(p,all);
}
export function pack(p: Session, lib: Library) {
  checkSession(p);
  const audio: Blob[] = [];
  const files = assets(p).map((asset) => {
    const b = lib.get(asset);
    if (!b) throw Error('Missing audio · relink before packing');
    audio.push(new Blob(channelData(b)));
    return { asset, channels: b.numberOfChannels, frames: b.length, rate: b.sampleRate };
  });
  const manifest = new Blob([JSON.stringify({ p, files })]);
  if (manifest.size > 4 * 1024 * 1024) throw Error('Session manifest is too large');
  const header = new DataView(new ArrayBuffer(8));
  header.setUint32(0, 0x53323835);
  header.setUint32(4, manifest.size, true);
  return new Blob([header.buffer, manifest, ...audio], { type: 'application/octet-stream' });
}
export async function unpack(file: File) {
  const header = new DataView(await file.slice(0, 8).arrayBuffer());
  const length = header.getUint32(4, true);
  if (header.getUint32(0) !== 0x53323835 || length > 4 * 1024 * 1024)
    throw Error('Invalid Studio 285 header');
  let pos = 8 + length;
  const { p, files } = JSON.parse(await file.slice(8, pos).text()) as {
    p: Session;
    files: { asset: string; channels: number; frames: number; rate: number }[];
  };
  checkSession(p);
  const keys = assets(p),
    restored = new Map<string, string>();
  if (!Array.isArray(files) || files.length !== keys.length) throw Error('Incomplete manifest');
  let expectedSize = pos;
  for (const [i, { asset, channels, frames, rate }] of files.entries()) {
    if (
      asset !== keys[i] ||
      ![1, 2].includes(channels) ||
      ![44100, 48000].includes(rate) ||
      !Number.isInteger(frames) ||
      frames < 1 ||
      frames > 600 * rate ||
      p.takeFolders?.some(f=>f.takes.some(t=>t.asset===asset&&(rate!==f.rate||Math.round(t.offset*rate)+t.recording.frames>frames))) ||
      p.clips.some((c) => c.asset === asset && (c.offset + c.length) * (c.vocalFx?.tempo??1) * rate > frames + 1)
    )
      throw Error('Invalid audio reference');
    expectedSize += frames * channels * 4;
  }
  if (expectedSize !== file.size) throw Error('Unexpected session size');
  // Avoid retaining every decoded buffer while importing a long multitrack
  // session. New keys are invisible to existing sessions until import succeeds.
  const staged: string[] = [];
  try {
    for (const {asset,channels,frames,rate} of files) {
      const key=id();
      staged.push(key);
      // For a large track, write each validated planar chunk directly from
      // the portable file. Do not retain a full decoded track just to persist
      // it. Its manifest becomes visible only after every chunk was written.
      const chunked = frames*channels*4>INLINE_AUDIO_BYTES;
      const audio = chunked ? null : new AudioBuffer({length: frames, numberOfChannels: channels, sampleRate: rate});
      for (let channel=0; channel<channels; channel++) {
        for (let offset=0,index=0; offset<frames; offset+=LOCAL_AUDIO_FRAMES,index++) {
          const count = Math.min(LOCAL_AUDIO_FRAMES,frames-offset);
          const x = new Float32Array(await file.slice(pos,pos+4*count).arrayBuffer());
          if (x.length!==count || x.some(v=>!Number.isFinite(v)||Math.abs(v)>32)) throw Error('Invalid audio data');
          if (audio) audio.getChannelData(channel).set(x,offset);
          else await request('audio',s=>s.put(x,[key,channel,index]),true);
          pos+=4*count;
        }
      }
      if (audio) await storeAudio(key,audio);
      else {
        const manifest:LocalAudioManifest={format:2,channels,frames,rate,chunkFrames:LOCAL_AUDIO_FRAMES};
        await request('audio',s=>s.put(manifest,key),true);
      }
      restored.set(asset,key);
    }
  } catch (error) {
    // Remove only this import's new keys; never alter a pre-existing session.
    if(staged.length) await removeLocalAudio(staged).catch(()=>{});
    throw error;
  }
  return relinkRestoredSources(p,restored)
}
