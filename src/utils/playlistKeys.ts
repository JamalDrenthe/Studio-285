import { PRODUCTION_END_BAR } from '../tempo/productionBounds';
import { initClipTempo, offsetSeconds, sourceSeconds } from '../tempo/projectTempo';
import type { PianoRollNote, PlaylistClip, PlaylistTrack, StepPattern } from '../types/daw';

export const playlistEnd = PRODUCTION_END_BAR;
export type PlaylistClipboard = { clips: PlaylistClip[]; notes: PianoRollNote[]; patterns: StepPattern[] };
export function capturePlaylist(clips:PlaylistClip[],notes:PianoRollNote[],patterns:StepPattern[],ids:Set<string>):PlaylistClipboard {
  const selected=clips.filter(c=>ids.has(c.id));
  const links=new Set(selected.flatMap(c=>c.patternId?[c.patternId]:[]));
  return structuredClone({clips:selected,notes:notes.filter(n=>!!n.midiClipId&&ids.has(n.midiClipId)),patterns:patterns.filter(p=>links.has(p.id))});
}
export function pastePlaylist(data:PlaylistClipboard,start:number,length:(clip:PlaylistClip)=>number,clonePatterns=false,uuid:()=>string=()=>crypto.randomUUID()){
  if(!data.clips.length)return null;
  const first=Math.min(...data.clips.map(c=>c.startBar));
  const pairs=data.clips.map(c=>[c,{...c,id:uuid(),startBar:c.startBar-first+start}] as const);
  if(pairs.some(([,c])=>c.startBar<1||c.startBar+length(c)>playlistEnd+1e-8))return null;
  const clipIds=new Map(pairs.map(([previous,next])=>[previous.id,next.id]));
  const patterns=clonePatterns?data.patterns.map(p=>({...structuredClone(p),id:uuid(),name:p.name+' copy'})):[];
  const patternIds=new Map(patterns.map((p,i)=>[data.patterns[i].id,p.id]));
  return {
    clips:pairs.map(([,c])=>c.patternId&&patternIds.has(c.patternId)?{...c,patternId:patternIds.get(c.patternId)}:c),
    notes:data.notes.map(n=>({...n,id:uuid(),midiClipId:clipIds.get(n.midiClipId!)})),
    patterns,
  };
}
export function movePlaylistSelection(clips:PlaylistClip[],tracks:PlaylistTrack[],ids:Set<string>,delta:number) {
  const chosen=clips.filter(c=>ids.has(c.id));
  const destinations=new Map<string,number>();
  if(!chosen.length)return null;
  for(const c of chosen){
    const from=tracks.findIndex(t=>t.id===c.trackId);
    const target=from>=0?tracks[from+delta]:undefined;
    if(!target||Boolean(target.isAutomation)!==(c.type==='automation'))return null;
    destinations.set(c.id,target.id);
  }
  return clips.map(c=>destinations.has(c.id)?{...c,trackId:destinations.get(c.id)!}:c);
}
export function slidePlaylistAudio(clip:PlaylistClip,bpm:number,deltaBars:number){
  const source=clip.waveformSourceSeconds;
  if(clip.type!=='audio'||!source||!Number.isFinite(deltaBars)||!deltaBars)return clip;
  const current=offsetSeconds(clip,bpm), duration=sourceSeconds(clip,bpm);
  const next=Math.max(0,Math.min(source-duration,current+deltaBars*240/bpm));
  return Math.abs(next-current)<1e-8?clip:{...initClipTempo(clip,bpm),sourceOffsetSeconds:next};
}
