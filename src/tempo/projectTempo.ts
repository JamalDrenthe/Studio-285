import { clampBpm, DEFAULT_TIME_SIGNATURE, PPQN, TempoMap, TICKS_PER_STEP, validateTempoAutomation, validateTempoSegments, validateTimeSignature } from './tempoMap';
import type { TempoAutomation, TempoSegment, TimeSignature } from './tempoMap';
import { DEFAULT_PLAYLIST_BARS, DEFAULT_SONG_CYCLE_STEPS, MAX_PRODUCTION_BARS, PRODUCTION_END_BAR } from './productionBounds';
import type { PlaylistClip } from '../types/daw';

export type StretchMode='none'|'resample'|'stretch'|'slice';
export type TempoProject={bpm:number;tempoAutomation?:TempoAutomation;tempoMap?:TempoSegment[];timeSignature?:TimeSignature;metronomeEnabled?:boolean};
export const GRID_BAR_TICKS=PPQN*4;
export const barTick=(bar:number)=>Math.max(0,(bar-1)*GRID_BAR_TICKS);
export const gridBar=(tick:number)=>1+tick/GRID_BAR_TICKS;
export const tickFromStep=(step:number)=>Math.max(0,step*TICKS_PER_STEP);
export const lengthFromTick=(ticks:number)=>ticks/GRID_BAR_TICKS;
export const beatsPerNotatedBar=(sig:TimeSignature)=>sig.numerator;
export const metronomeBeatTicks=(sig:TimeSignature)=> PPQN*4/sig.denominator;
export function getTempoMap(p:TempoProject, pattern=false) {
  const bpm=clampBpm(p.bpm)??120;
  if(pattern) return new TempoMap(bpm);
  if(p.tempoAutomation) return TempoMap.fromAutomation(bpm,p.tempoAutomation);
  return new TempoMap(bpm,p.tempoMap??[]);
}
export function normalizeProjectTempo(p:TempoProject) {
  return {bpm:clampBpm(p.bpm)??120,tempoAutomation:validateTempoAutomation(p.tempoAutomation),
    tempoMap:validateTempoSegments(p.tempoMap),timeSignature:validateTimeSignature(p.timeSignature)??{...DEFAULT_TIME_SIGNATURE},
    metronomeEnabled:p.metronomeEnabled===true};
}
export function audioMode(c:PlaylistClip,globalStretch=false):StretchMode {
  return globalStretch?'stretch':c.stretchMode??'none';
}
export const clipRefBpm=(c:PlaylistClip,fallback:number)=>clampBpm(c.sourceBpm)??clampBpm(fallback)??120;
export const sourceSeconds=(c:PlaylistClip,fallback:number)=>c.sourceDurationSeconds??c.lengthBars*240/clipRefBpm(c,fallback);
// The source BPM is metadata; a manually stretched clip plays its entire
// source window across its target musical length, even under a tempo ramp.
export const clipPlaybackBpm=(c:PlaylistClip,fallback:number)=>{
 const duration=sourceSeconds(c,fallback);
 return duration>0&&c.lengthBars>0?c.lengthBars*240/duration:clipRefBpm(c,fallback);
};
export function stretchClipBars(origin:number, pixels:number, barWidth:number, startBar:number, unsnapped=false){
 if(!Number.isFinite(pixels)||!Number.isFinite(barWidth)||barWidth<=0)return origin;
 const unit=unsnapped?1/64:1/4;
 const next=origin+Math.round(pixels/barWidth/unit)*unit;
 return Math.max(Math.min(unit,PRODUCTION_END_BAR-startBar),Math.min(PRODUCTION_END_BAR-startBar,next));
}
export function stretchAudio(c:PlaylistClip,bpm:number,lengthBars:number):PlaylistClip{
 if(c.type!=='audio'||!Number.isFinite(lengthBars)||lengthBars<=0)return c;
 const initialized=initClipTempo(c,bpm);
 const mode=c.stretchMode??'none';
 if(mode!=='none'&&c.lengthBars===lengthBars)return c;
 return {...initialized,lengthBars,stretchMode:mode==='none'?'stretch':mode,
   stretchReset:c.stretchReset??{lengthBars:c.lengthBars,mode,sourceBpm:c.sourceBpm}};
}
export function resetAudioStretch(c:PlaylistClip):PlaylistClip{
 if(!c.stretchReset)return c;
 return {...c,lengthBars:c.stretchReset.lengthBars,stretchMode:c.stretchReset.mode,sourceBpm:c.stretchReset.sourceBpm,stretchReset:undefined};
}
export const offsetSeconds=(c:PlaylistClip,fallback:number)=>c.sourceOffsetSeconds??(c.audioOffsetBars??0)*240/clipRefBpm(c,fallback);
export function initClipTempo(c:PlaylistClip,bpm:number):PlaylistClip {
  if(c.type!=='audio')return c;
  const loop=/(?:^|[_ .-])loop(?:$|[_ .-])/i.test(c.name);
  const tagged=loop?/([0-9]{2,3})[ _.-]*bpm/i.exec(c.name):null;
  const sourceBpm=c.sourceBpm===undefined&&tagged? (clampBpm(tagged[1])??bpm) : clipRefBpm(c,bpm);
  return {...c,sourceBpm,
    sourceDurationSeconds:sourceSeconds(c,bpm),sourceOffsetSeconds:offsetSeconds(c,bpm),
    stretchMode:c.stretchMode??(loop?'stretch':'none')};
}
export function visualAudioLength(c:PlaylistClip,map:TempoMap,globalStretch=false):number {
  if(c.type!=='audio'||audioMode(c,globalStretch)!=='none') return c.lengthBars;
  const start=barTick(c.startBar);
  if(c.sourceDurationSeconds===undefined) return c.lengthBars;
  return lengthFromTick(map.secondsToTicks(map.ticksToSeconds(start)+sourceSeconds(c,map.baseBpm))-start);
}
// End is expressed in sixteenth-note steps. Include physical, unstretched
// audio length under the active tempo map rather than only saved nominal bars.
export function arrangementEndSteps(clips: readonly PlaylistClip[], map: TempoMap, globalStretch=false) {
  return Math.max(0, ...clips.map(c => Math.ceil((c.startBar - 1 + visualAudioLength(c,map,globalStretch))*16 - 1e-8)));
}
export function songCycleSteps(clips: readonly PlaylistClip[], map: TempoMap, globalStretch=false) {
  return Math.max(DEFAULT_SONG_CYCLE_STEPS, arrangementEndSteps(clips,map,globalStretch));
}
export function playlistVisibleBars(clips: readonly PlaylistClip[], map: TempoMap, globalStretch=false, otherEndBar=1) {
  const required = Math.max(arrangementEndSteps(clips,map,globalStretch)/16, otherEndBar-1);
  return required <= DEFAULT_PLAYLIST_BARS ? DEFAULT_PLAYLIST_BARS : Math.min(MAX_PRODUCTION_BARS, Math.ceil((required+8)/16)*16);
}
export function fitAudio(c:PlaylistClip,map:TempoMap,bpm:number,knownSourceBpm?:number):PlaylistClip {
  const sourceDuration=sourceSeconds(c,map.baseBpm);
  const detected=knownSourceBpm??c.sourceBpm;
  const inferredBars=sourceDuration*(detected??bpm)/240;
  const musicalLength=detected!==undefined?inferredBars:Math.max(.25,Math.round(inferredBars*4)/4);
  return {...initClipTempo(c,map.baseBpm),stretchMode:c.stretchMode==='none'||!c.stretchMode?'stretch':c.stretchMode,
    sourceBpm:detected??Math.max(10,Math.min(522,musicalLength*240/sourceDuration)),lengthBars:musicalLength,stretchReset:c.stretchReset??{lengthBars:c.lengthBars,mode:c.stretchMode??'none',sourceBpm:c.sourceBpm}};
}
