import type {Session} from '../../vocal/model';
import type {DawProjectSnapshot} from '../../types/daw';
import {sourceSeconds,offsetSeconds} from '../../tempo/projectTempo';
import {noteHistogram,addNote} from './estimate';
import type {Key} from '../../vocal/pitch/model';
export type Evidence={sources:{id:string;offset:number;length:number;gain:number}[];midi:number[]};
type Production=Pick<DawProjectSnapshot,'bpm'|'playlistTracks'|'playlistClips'|'pianoRollNotes'|'stepPatterns'|'stepRows'|'legacyRackInSong'|'lowLightSource'>;
const percussion=(name:string)=>/\b(drums?|kick|snare|hi.?hats?|claps?|percussion|cymbal|shaker|rimshot|tom|impacts?)\b/i.test(name);
const db=(n:number)=>10**(n/20);
function source(id:string,offset:number,length:number,gain=1){return {id,offset:Math.max(0,offset),length:Math.max(0,length),gain};}
function rackEvidence(rows:Production['stepRows'],midi:number[],sources:Evidence['sources']){
 const solo=rows.some(r=>r.solo);
 for(const r of rows){
   if(r.muted||(solo&&!r.solo)||!r.steps.some(Boolean)||r.category==='drums'||percussion(r.name))continue;
   if(r.audioAssetId){sources.push(source(r.audioAssetId,0,2,r.volume));continue;}
   const base=r.synthType==='subBass'?36:r.synthType==='leadChop'?60:r.synthType==='vocalSlice'?67:undefined;
   if(base!==undefined)r.steps.forEach((on,i)=>{if(on)addNote(midi,base+(r.pitches[i]??0),(r.velocities[i]??.8)*r.volume);});
 }
}
export function productionEvidence(p:Production,nativeOnly=false):Evidence{
 const midi=noteHistogram(),sources:Evidence['sources']=[];
 const tracks=new Map(p.playlistTracks.map(t=>[t.id,t]));
 const solo=p.playlistTracks.some(t=>t.solo&&!t.isAutomation);
 const active=p.playlistClips.filter(c=>{const t=tracks.get(c.trackId);return !c.muted&&(!c.lowLightOriginal||p.lowLightSource==='original'||p.lowLightSource==='both')&&!(p.lowLightSource==='original'&&c.type==='pattern')&&!!t&&!t.muted&&(!solo||t.solo);});
 for(const c of active){
   const t=tracks.get(c.trackId)!;
   if(!nativeOnly&&c.type==='audio'&&c.audioAssetId&&!percussion(t.name)&&t.category!=='drums'&&t.category!=='perc'){
     sources.push(source(c.audioAssetId,offsetSeconds(c,p.bpm),sourceSeconds(c,p.bpm),db(c.audioTrimDb??0)));
   }
   if(c.midi&&!nativeOnly&&!percussion(t.name)&&t.category!=='drums'&&t.category!=='perc'){
     for(const n of p.pianoRollNotes)if(n.midiClipId===c.id&&!n.muted&&n.midiChannel!==9){
       const left=Math.max(n.startStep,c.patternOffsetSteps??0),right=Math.min(n.startStep+n.durationSteps,(c.patternOffsetSteps??0)+c.lengthBars*16);
       if(right>left)addNote(midi,n.pitch,(right-left)*n.velocity);
     }
   }
   if(c.patternId)rackEvidence(p.stepPatterns?.find(x=>x.id===c.patternId)?.rows??[],midi,sources);
 }
 // The editable native Piano Roll is retained in the Production project
 // even in Vocal Studio (which cannot render all native pattern types).
 if(p.lowLightSource!=='original'){
   if(p.legacyRackInSong)rackEvidence(p.stepRows,midi,sources);
   for(const n of p.pianoRollNotes)if(!n.midiClipId&&!n.muted)addNote(midi,n.pitch,n.durationSteps*n.velocity);
 }
 return {midi,sources};
}
export function vocalEvidence(p:Session,native?:Production):Evidence{
 const tracks=new Map(p.tracks.map(t=>[t.id,t])),solo=p.tracks.some(t=>t.solo);
 const e=native?productionEvidence(native,true):{midi:noteHistogram(),sources:[]};
 for(const c of p.clips){
  const t=tracks.get(c.track);
  if(!t||c.muted||t.mute||(solo&&!t.solo)||percussion(t.name))continue;
  e.sources.push(source(c.asset,c.offset,c.length*(c.vocalFx?.tempo??1),db(c.trim)));
 }
 if(!solo)for(const o of p.midiOverlays??[])if(!o.muted&&!percussion(o.name))
  for(const [pitch,channel,velocity,,duration,muted] of o.notes)if(channel!==9&&!muted)addNote(e.midi,pitch,duration*(p.midiGridBpm??p.bpm)/15000*velocity/127);
 return e;
}
// Normalize the Vocal/Production storage namespace so the same physical
// source is sampled once, including repeated identical clips.
const physical=(id:string)=>id.startsWith('playlist:vocal:')?id.slice(15):id.startsWith('rack:')?id.slice(5):id;
export function fingerprint(e:Evidence){
 const content=JSON.stringify([e.sources.map(s=>[physical(s.id),Math.round(s.offset*1000),Math.round(s.length*1000),Math.round(s.gain*100)]).sort(),e.midi.map(v=>Math.round(v*100))]);
 let h=2166136261;for(let i=0;i<content.length;i++)h=Math.imul(h^content.charCodeAt(i),16777619);
 return 'key-v1-'+(h>>>0).toString(16);
}
export const automatic=(key:Key|undefined)=>!key||(key.source==='Project analysis'&&!key.locked);
export async function analyzeProject(e:Evidence,resolve:(id:string)=>Promise<AudioBuffer|undefined>,signal:AbortSignal):Promise<Key>{
 const windows:{samples:Float32Array;rate:number}[]=[];
 const unique=Array.from(new Map(e.sources.map(s=>[JSON.stringify([physical(s.id),s.offset,s.length]),s])).values());
 // Bound decoded sample copies and CPU; cover all selected sources before
 // adding more windows. Long clips sampled across their duration, not just intro.
 const selected=unique.length<=16?unique:Array.from({length:16},(_,i)=>unique[Math.floor(i*unique.length/16)]);
 const per=Math.max(1,Math.min(4,Math.floor(32/Math.max(1,selected.length))));
 let missing=unique.length-selected.length;
 for(const s of selected){
  if(signal.aborted)throw Error('Cancelled');
  let b:AudioBuffer|undefined;try{b=await resolve(s.id);}catch{}
  if(!b){missing++;continue;}
  const duration=Math.min(b.duration-s.offset,s.length);
  if(duration<.25)continue;
  for(let i=0;i<per;i++){
   const length=Math.min(duration,2),start=s.offset+(duration-length)*(per===1?.5:i/(per-1));
   const a=Math.round(start*b.sampleRate),n=Math.min(b.length-a,Math.round(length*b.sampleRate));
   const samples=new Float32Array(n),l=b.getChannelData(0),r=b.numberOfChannels>1?b.getChannelData(1):undefined;
   // Avoid stereo cancellation (choose louder channel of each window).
   let l2=0,r2=0;for(let j=0;j<n;j++){l2+=l[a+j]**2;if(r)r2+=r[a+j]**2;}
   const channel=r&&r2>l2?r:l;
   for(let j=0;j<n;j++)samples[j]=channel[a+j]*s.gain;
   windows.push({samples,rate:b.sampleRate});
  }
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
  const close=()=>{worker.terminate();signal.removeEventListener('abort',cancel);};
  const cancel=()=>{close();reject(Error('Cancelled'));};
  if(signal.aborted){cancel();return;}
  signal.addEventListener('abort',cancel);
  worker.onmessage=({data})=>{close();if(data.error)reject(Error(data.error));else resolve(data.key);};
  worker.onerror=()=>{close();reject(Error('Key analyzer unavailable'));};
  worker.postMessage({windows,midi:e.midi,fingerprint:fingerprint(e),missing},windows.map(w=>w.samples.buffer));
 });
}
