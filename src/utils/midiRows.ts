import { PRODUCTION_END_BAR, MAX_PRODUCTION_BARS } from '../tempo/productionBounds';
import { sourceKey } from '../suite/detector';
import type { DawProjectSnapshot, PianoRollNote, PlaylistClip, PlaylistTrack } from '../types/daw';
import { validJDInstrument, type JDInstrumentInstance } from '../instruments/types';
import { readMidi } from './midiImport';
import { stemName } from './studioZip';

type Sample = {id:string; name:string};
export type MidiOverlay = {name:string; mixerInsert?:number; stackSource?:string; sample?:Sample&{root:number}; drums?:Record<number,Sample>; instrument?:JDInstrumentInstance; muted?:boolean; startMs?:number;
  notes:[pitch:number,channel:number,velocity:number,timeMs:number,durationMs:number,muted?:1][]};
type Arrangement = Pick<DawProjectSnapshot,'bpm'|'playlistTracks'|'playlistClips'|'pianoRollNotes'> & Partial<Pick<DawProjectSnapshot,'mixerChannels'>>;

export function buildMidiRows(overlays: MidiOverlay[], s: Arrangement) {
 const tracks: PlaylistTrack[] = [], clips: PlaylistClip[] = [], notes: PianoRollNote[] = [];
 let nextId = Math.max(0,...s.playlistTracks.map(t=>t.id))+1;
 const factor = s.bpm/15000;
 for(const {name,sample,drums,instrument,notes:parsed,muted,startMs,stackSource,mixerInsert} of overlays) {
  if(s.playlistClips.some(c=>c.midi&&c.name===name)||clips.some(c=>c.name===name)||(!parsed.length&&!instrument)) continue;
  const lengthBars=parsed.length ? Math.max(1/16, Math.ceil(Math.max(...parsed.map(n=>(n[3]+n[4])*factor)))/16) : 4;
  const startBar = 1 + (startMs ?? 0)*factor/16;
  if(startBar + lengthBars > PRODUCTION_END_BAR + 1e-8) throw Error(`MIDI exceeds the ${MAX_PRODUCTION_BARS} bar playlist.`);
  const source=s.playlistTracks.find(t=>t.name.toLowerCase()===name.toLowerCase());
  const linked=stackSource?s.mixerChannels?.find(ch=>ch.id>0 && sourceKey(ch)===stackSource):undefined;
  const id=crypto.randomUUID(), trackId=nextId++, color=source?.color??'#6ee7d8';
  tracks.push({id:trackId,numberLabel:trackId,name:name+' MIDI',color,category:source?.category??'synth',
   mixerInsert:mixerInsert??linked?.id??source?.mixerInsert??9,muted:muted ?? false,solo:false,icon:'music'});
  clips.push({id,name,trackId,startBar,lengthBars,color,type:'pattern',midi:{
   ...(sample?{sampleId:'spliced:'+sample.id,sampleName:sample.name,root:sample.root}:{}),
   ...(drums?{drums:Object.fromEntries(Object.entries(drums).map(([key,v])=>[key,{...v,id:'spliced:'+v.id}]))}:{}),
   ...(instrument?{jdInstrument:instrument}:{})
  }});
  notes.push(...parsed.map(([pitch,channel,velocity,when,duration,noteMuted])=>({id:crypto.randomUUID(),startStep:when*factor,durationSteps:duration*factor,
   midiClipId:id,midiChannel:channel,muted:!!noteMuted,pitch,velocity:velocity/127,pan:0,release:.5,pitchFine:0,cutoff:.5,resonance:0,color})));
 }
 return {tracks,clips,notes};
}

export async function readMidiOverlays(files: File[]) {
 if(files.length>32) throw Error('Choose at most 32 MIDI files.');
 const overlays: MidiOverlay[]=[];
 for(const file of files) {
  if(file.size>4_000_000) throw Error('MIDI file is too large.');
  const name=stemName(file.name).replace(/^.*\(([^()]*)\)$/,'$1').slice(0,100);
  const notes: MidiOverlay['notes']=readMidi(await file.arrayBuffer()).map(n=>
    [n.pitch,n.channel,Math.round(n.velocity*127),Math.round(n.seconds*1000),Math.max(1,Math.round(n.duration*1000))]);
  if(notes.length) overlays.push({name,notes});
 }
 return overlays;
}

export async function makeMidiRows(files: File[], s: Arrangement) {
 return buildMidiRows(await readMidiOverlays(files),s);
}

export function captureMidiOverlays(s:Arrangement): MidiOverlay[] {
 const factor=15000/s.bpm;
 return s.playlistClips.flatMap(c=>{
  if(!c.midi)return [];
  const midi=c.midi;
  const sample=midi.sampleId?.startsWith('spliced:')?
   {id:midi.sampleId.slice(8),name:midi.sampleName??'Spliced',root:midi.root??60}:undefined;
  const drums=Object.fromEntries(Object.entries(midi.drums??{}).filter(([,v])=>v.id.startsWith('spliced:')).map(([p,v])=>[p,{...v,id:v.id.slice(8)}]));
  const notes:MidiOverlay['notes']=s.pianoRollNotes.filter(n=>n.midiClipId===c.id).flatMap(n=>{
    const offset=c.patternOffsetSteps??0;
    const start=n.startStep-offset;
    if(start<0 || start>=c.lengthBars*16) return [];
    const note:MidiOverlay['notes'][number]=[n.pitch,n.midiChannel??0,Math.round(n.velocity*127),
      Math.round(start*factor),Math.max(1,Math.round(Math.min(n.durationSteps,c.lengthBars*16-start)*factor))];
    if(n.muted) note.push(1);
    return [note];
  });
  const track=s.playlistTracks.find(t=>t.id===c.trackId);
  const channel=s.mixerChannels?.find(ch=>ch.id===track?.mixerInsert);
  const key=channel && sourceKey(channel);
  const linked=key && s.mixerChannels?.[0]?.jdSuite?.stacks?.some(stack=>stack.members.includes(key));
  return notes.length || midi.jdInstrument ? [{name:c.name,mixerInsert:track?.mixerInsert,...(linked?{stackSource:key}:{}),muted:!!c.muted||!!track?.muted,startMs:Math.round((c.startBar-1)*16*factor),...(sample?{sample}:{}),...(Object.keys(drums).length?{drums}:{}),...(midi.jdInstrument?{instrument:midi.jdInstrument}:{}),notes}] : [];
 });
}
export type MidiCatalogItem = {id:string; path:string; bytes:number};
const tonalRoots:Record<string,number>={C:0,'C#':1,DB:1,D:2,'D#':3,EB:3,E:4,F:5,'F#':6,GB:6,G:7,'G#':8,AB:8,A:9,'A#':10,BB:10,B:11};

export function matchMidiOverlays(overlays: MidiOverlay[], catalog:MidiCatalogItem[]): MidiOverlay[] {
 const rows=catalog.filter(r=>/^[a-f0-9]{64}$/.test(r.id)&&r.bytes>=44&&r.bytes<=8*1024*1024&&/\.(wav|aiff?)$/i.test(r.path))
  .map(r=>({...r,name:r.path.split('/').at(-1)??r.path})).filter(r=>!/(loop|_bpm|construction.kit)/i.test(r.name));
 const pick=(family:RegExp,tonal=false,octave=4)=>{
  const choices=rows.flatMap(r=>{
   if(!family.test(r.name)||/(long|roll|fill)/i.test(r.name)) return [];
   const key=r.name.match(/(?:^|[_ -])([A-Ga-g][#b]?)([0-8])?(?=[_. -]|$)(?![_ -]?(?:major|minor|chord))/g)?.at(-1)?.trim().replace(/^[_ -]/,'');
   const m=key?.match(/^([A-Ga-g][#b]?)([0-8])?$/);
   const chord=/chord|(?:maj|min)(?:\d|[_ .]|$)/i.test(r.name);
   if(tonal&&chord) return [];
   const root=m?((m[2]?+m[2]:octave)+1)*12+tonalRoots[m[1].toUpperCase()]:60;
   const score=10*(/one.?shot|oneshot/.test(r.name.toLowerCase())?1:0) + (m?12:0) + (m?.[2]?4:0) - (r.bytes>1_500_000?3:0);
   return [{id:r.id,name:r.name,root:Math.min(127,root),score}];
  });
  choices.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
  const result=choices[0];
  return result?{id:result.id,name:result.name,root:result.root}:undefined;
 };
 const pitched: [RegExp,RegExp,number][] = [
  [/(^|\W)(bass|sub|808|log)(\W|$)/i,/bass|808/i,2],
  [/piano|keyboard|keys|epiano/i,/piano|keyboard|keys?[_ -]/i,4],
  [/brass|trumpet|horn|sax/i,/brass|trumpet|horn|sax/i,4],
  [/strings|violin|cello/i,/strings?|violin|cello/i,4],
  [/guitar/i,/guitar/i,4],
  [/vocal|voice|choir/i,/vocal|voice|choir|humming/i,4],
  [/synth|lead|pad|pluck/i,/synth|lead|pluck/i,4],
  [/^(fx|effects)$/i,/fx.*one.?shot|impact/i,4],
 ];
 const drumFamily=(p:number)=>p===35||p===36?/kick/i:p===37?/rim|stick/i:p===38||p===40?/snare/i:p===39?/clap/i:p===42||p===44?/closed.*hat|hihat.*closed|hihat/i:p===46?/open.*hat/i:
  p>=41&&p<=50?/tom|conga/i:p===54||p===70?/shaker|tambour/i:/perc|rim|conga|shaker/i;
 return overlays.map(o=>{
   const role=pitched.find(([match])=>match.test(o.name));
   const melodic=o.notes.some(n=>n[1]!==9);
   const sample=o.sample??(role&&melodic?pick(role[1],true,role[2]):undefined);
   const drums={...o.drums};
   for(const p of new Set(o.notes.filter(n=>n[1]===9).map(n=>n[0]))) if(!drums[p]) {
     const hit=pick(/^(fx|effects)$/i.test(o.name)? /fx.*one.?shot|impact/i:drumFamily(p));
     if(hit) drums[p]={id:hit.id,name:hit.name};
   }
   return {...o,...(sample?{sample}:{}),...(Object.keys(drums).length?{drums}:{})};
 });
}

export function validateMidiOverlays(input:unknown): input is MidiOverlay[] {
 const whole=(n:unknown,lo:number,hi:number)=>typeof n==='number'&&Number.isInteger(n)&&n>=lo&&n<=hi;
 const label=(n:unknown,max:number)=>typeof n==='string'&&n.trim().length>0&&n.length<=max&&!/[\u0000-\u001f]/.test(n);
 const isSample=(s:any)=>s&&typeof s==='object'&&typeof s.id==='string'&&/^[a-f0-9]{64}$/.test(s.id)&&label(s.name,240);
 let count=0;
 return Array.isArray(input)&&input.length<=32&&input.every(o=>
   o&&label(o.name,100)&&(o.stackSource===undefined||label(o.stackSource,128))&&(o.mixerInsert===undefined||whole(o.mixerInsert,1,20))&&(o.muted===undefined||typeof o.muted==='boolean')&&
   (o.startMs===undefined||whole(o.startMs,0,600000))&&
   (!o.sample||isSample(o.sample)&&whole(o.sample.root,0,127))&&
   (!o.instrument||validJDInstrument(o.instrument))&&
   (!o.drums||(typeof o.drums==='object'&&!Array.isArray(o.drums)&&
      Object.entries(o.drums).every(([key,v])=>/^\d{1,3}$/.test(key)&&whole(+key,0,127)&&isSample(v))))&&
   Array.isArray(o.notes)&&(count+=o.notes.length)<=8000&&o.notes.every((n:unknown)=>Array.isArray(n)&&
    (n.length===5||n.length===6)&&whole(n[0],0,127)&&whole(n[1],0,15)&&whole(n[2],0,127)&&
    whole(n[3],0,600000)&&whole(n[4],1,600000)&&(n.length===5||n[5]===1)));
}
export const midiOverlayEnd = (o: MidiOverlay) => ((o.startMs??0)+o.notes.reduce((end,n)=>Math.max(end,n[3]+n[4]),0))/1000;
