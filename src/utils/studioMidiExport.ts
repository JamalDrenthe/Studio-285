import type { DawProjectSnapshot, StepSequencerRow } from '../types/daw';
import { getTempoMap } from '../tempo/projectTempo';
import { PPQN, TICKS_PER_STEP } from '../tempo/tempoMap';

export type MidiExportProject=Pick<DawProjectSnapshot,'bpm'|'tempoMap'|'tempoAutomation'|'timeSignature'|'playlistTracks'|'playlistClips'|'pianoRollNotes'|'stepRows'|'stepPatterns'|'legacyRackInSong'|'lowLightSource'>;
type Event={tick:number;bytes:number[];order:number};
const BE=(n:number,s:number)=>Array.from({length:s},(_,i)=>(n>>>(8*(s-1-i)))&255);
function vlq(n:number){
 if(!Number.isSafeInteger(n)||n<0||n>0x0fffffff)throw Error('MIDI event outside export range.');
 const bytes=[n&127];while(n>127){n>>>=7;bytes.unshift((n&127)|128);}return bytes;
}
function chunk(kind:string,body:number[]){return [...kind].map(c=>c.charCodeAt(0)).concat(BE(body.length,4),body);}
function track(name:string,events:Event[]){
 const text=[...new TextEncoder().encode(name.slice(0,100))];
 const data=[0,255,3,...vlq(text.length),...text];let end=0;
 for(const ev of events.sort((a,b)=>a.tick-b.tick||a.order-b.order)){
  data.push(...vlq(ev.tick-end),...ev.bytes);end=ev.tick;
 }
 data.push(0,255,47,0);return chunk('MTrk',data);
}
const GM:Partial<Record<StepSequencerRow['synthType'],number>>={kick:36,subKick:35,snare:38,clap:39,hatClosed:42,hatOpen:46,percGlitch:37,shaker:70};

export function buildStudioMidi(project:MidiExportProject, pattern=false):Uint8Array<ArrayBuffer> {
 const map=getTempoMap(project,pattern);
 const events:Event[]=[];
 const tracks:number[][]=[];
 const solo=project.playlistTracks.some(t=>t.solo&&!t.isAutomation);
 const active=project.playlistClips.filter(c=>{
   const t=project.playlistTracks.find(t=>t.id===c.trackId);
   return !c.muted&&(c.lowLightOriginal?project.lowLightSource==='both'||project.lowLightSource==='original':project.lowLightSource!=='original')&&c.type==='pattern'&&!!t&&!t.muted&&(!solo||t.solo);
 });
 const note=(list:Event[],start:number,length:number,pitch:number,velocity:number,channel:number)=>{
  if(![start,length,pitch,velocity,channel].every(Number.isFinite)||start<0||length<=0||velocity<=0)return;
  const tick=Math.round(start*TICKS_PER_STEP), end=Math.max(tick+1,Math.round((start+length)*TICKS_PER_STEP));
  const ch=Math.max(0,Math.min(15,Math.round(channel))), p=Math.max(0,Math.min(127,Math.round(pitch)));
  list.push({tick,order:1,bytes:[144|ch,p,Math.max(1,Math.min(127,Math.round(velocity*127)))]},
   {tick:end,order:0,bytes:[128|ch,p,0]});
 };
 const rows=(list:readonly StepSequencerRow[],start:number,len:number,offset=0)=>{
  for(const row of list){
   if(row.muted||!row.steps.length)continue;
   const content:Event[]=[];
   for(let i=0;i<Math.min(4096,len);i++){
    const step=(i+offset)%row.steps.length;
    if(row.steps[step])note(content,start+i,Math.min(1,len-i),row.category==='drums'?(GM[row.synthType]??36):60+(row.pitches[step]??0),row.velocities[step]??.8,row.category==='drums'?9:0);
   }
   if(content.length)tracks.push(track(row.name,content));
  }
 };
 if(pattern||project.legacyRackInSong&&project.lowLightSource!=='original')rows(project.stepRows,0,pattern?32:64);
 const piano=project.pianoRollNotes.filter(n=>!n.muted&&!n.midiClipId);
 const byStep=new Map<number,typeof piano>();
 for(const n of piano){const step=Math.round(n.startStep),group=byStep.get(step)??[];group.push(n);byStep.set(step,group);}
 const byClip=new Map<string,typeof piano>();
 for(const n of project.pianoRollNotes)if(!n.muted&&n.midiClipId){const group=byClip.get(n.midiClipId)??[];group.push(n);byClip.set(n.midiClipId,group);}
 if(pattern||(!project.playlistClips.some(c=>c.pianoRoll&&!c.midi)&&!piano.some(n=>n.voice)&&!project.playlistTracks.find(track=>track.id===7)?.muted)){
  const content:Event[]=[];for(const n of piano)note(content,n.startStep,n.durationSteps,n.pitch,n.velocity,n.voice==='sub'?1:0);
  if(content.length)tracks.push(track('Piano Roll',content));
 }
 if(!pattern)for(const c of active){
  const start=(c.startBar-1)*16,len=c.lengthBars*16,offset=Math.max(0,Math.round(c.patternOffsetSteps??0));
  const rack=(project.stepPatterns??[]).find(p=>p.id===c.patternId);
  if(rack&&project.lowLightSource!=='original')rows(rack.rows,start,len,offset);
  const content:Event[]=[];
  if(c.midi)for(const n of byClip.get(c.id)??[]){
   const relative=n.startStep-offset;
   if(n.muted||n.midiClipId!==c.id||relative<0||relative>=len)continue;
   note(content,start+relative,Math.min(n.durationSteps,len-relative),n.pitch,n.velocity,n.midiChannel??0);
  }
  if(c.pianoRoll&&!c.midi&&project.lowLightSource!=='original')for(let i=0;i<Math.min(4096,len);i++){
   for(const n of (byStep.get((i+offset)%64)??[]))note(content,start+i,Math.min(n.durationSteps,len-i),n.pitch,n.velocity,n.voice==='sub'?1:0);
  }
  if(content.length)tracks.push(track(c.name,content));
 }
 if(!tracks.length)throw Error('No unmuted MIDI notes to export.');
 const sig=project.timeSignature??{numerator:4,denominator:4};
 events.push({tick:0,order:0,bytes:[255,88,4,sig.numerator,Math.log2(sig.denominator),24,8]});
 const positions=new Set([0,...map.segments.map(s=>Math.round(s.startTick))]);
 for(let i=0;i<map.segments.length-1;i++){
  const seg=map.segments[i],next=map.segments[i+1];
  if(seg.curve==='linear')for(let t=Math.round(seg.startTick)+TICKS_PER_STEP;t<next.startTick&&positions.size<16384;t+=TICKS_PER_STEP)positions.add(t);
 }
 for(const tick of positions)events.push({tick,order:1,bytes:[255,81,3,...BE(Math.round(60000000/map.bpmAtTick(tick)),3)]});
 const parts=[chunk('MThd',[0,1,...BE(tracks.length+1,2),...BE(PPQN,2)]),track('Studio 285 Tempo',events),...tracks];
 const file=new Uint8Array(parts.reduce((n,a)=>n+a.length,0));let cursor=0;
 for(const part of parts){file.set(part,cursor);cursor+=part.length;}
 return file;
}
