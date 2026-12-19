import { midiOverlayEnd, type MidiOverlay } from '../utils/midiRows';
import { scheduleInstrumentNote, type SampleBufferResolver } from '../instruments/engine';
import type { JDInstrumentInstance } from '../instruments/types';
import { PPQN, TempoMap, type TimeSignature } from '../tempo/tempoMap';
import { metronomeBeatTicks } from '../tempo/projectTempo';
import { Transport } from '../tempo/transport';

type Work = {
  i: number;
  tick: number;
  length: number;
  percussion: boolean;
  rate: number;
  pitch: number;
  velocity: number;
  sample?: string;
  instrument?: JDInstrumentInstance;
};
type Timing={map:TempoMap;gridBpm:number;signature:TimeSignature;click:boolean};
type Pending={at:number;stop:()=>void};
export async function fetchMidiWaves(overlays: MidiOverlay[], context:BaseAudioContext, includeMuted:boolean) {
  const library=new Map<string,AudioBuffer>();
  if(!overlays.length) return library;
  const ids=new Set<string>();
  for(const o of overlays) {
    if(!includeMuted&&(o.muted ?? false)) continue;
    if(o.sample) ids.add(o.sample.id);
    for(const drum of Object.values(o.drums??{})) ids.add(drum.id);
  }
  if(!ids.size) return library;
  const api=await import('../firebase/studioCloud');
  if(!api.canUsePrivateMidiSample()) return library;
  const pending=[...ids];
  await Promise.all(Array.from({length:Math.min(4,pending.length)},async ()=>{
    while(pending.length){
      const id=pending.shift()!;
      try{
        const wave=await context.decodeAudioData(await api.fetchPrivateMidiSample(id));
        if(wave.duration<=30&&wave.numberOfChannels<=2) library.set(id,wave);
      }catch{/* WAV and remaining MIDI tracks are still available. */}
    }
  }));
  return library;
}

export function prepareMidiPlayback(ctx: BaseAudioContext, overlays: MidiOverlay[], wav: Map<string,AudioBuffer>,
  targets: GainNode[], anchor: number, from: number, realtime: boolean, initial:Timing,
  sampleResolver?: SampleBufferResolver) {
  let options=initial;
  const scale=PPQN*initial.gridBpm/60000;
  const notes:Work[]=[];
  overlays.forEach((o,i)=>{
    const start=o.startMs??0;
    for(const [pitch,ch,velocity,time,duration,muted] of o.notes) {
      if(muted)continue;
      if(o.instrument){
        notes.push({i,tick:(start+time)*scale,length:duration*scale,percussion:ch===9,rate:1,pitch,
          velocity:velocity/127,instrument:o.instrument});
        continue;
      }
      const percussion=ch===9;
      const selected=percussion?o.drums?.[pitch]:o.sample;
      if(!selected||!wav.has(selected.id))continue;
      const rate=percussion?1:2**((pitch-(o.sample?.root??60))/12);
      notes.push({i,tick:(start+time)*scale,length:duration*scale,percussion,rate,pitch,
        velocity:velocity/127,sample:selected.id});
    }
  });
  notes.sort((a,b)=>a.tick-b.tick);
  const transport=new Transport();
  const startTick=options.map.secondsToTicks(from);
  transport.start(options.map,anchor,startTick);
  const finalTick=notes.reduce((n,x)=>Math.max(n,x.tick+x.length),startTick);
  const sources=new Set<Pending>();
  let i=notes.findIndex(n=>n.tick>=startTick);
  if(i<0)i=notes.length;
  let clickIndex=Math.ceil((startTick-1e-6)/metronomeBeatTicks(options.signature));
  function tick(until:number) {
    while(i<notes.length&&transport.timeAtTick(notes[i].tick)<=until){
      const note=notes[i++];
      const when=Math.max(ctx.currentTime,transport.timeAtTick(note.tick));
      if(note.instrument){
        const length=Math.max(.04,transport.timeAtTick(note.tick+note.length)-transport.timeAtTick(note.tick));
        const bpm=options.map.bpmAtTick(note.tick);
        const voices=scheduleInstrumentNote(ctx,targets[note.i],note.instrument,note.pitch,when,length,note.velocity,bpm,
          sampleResolver ?? ((id)=>wav.get(id)),note.percussion?9:0);
        if(realtime)for(const voice of voices){
          const event={at:when,stop:voice.stopNow};
          sources.add(event);
          voice.onEnded(()=>sources.delete(event));
        }
        continue;
      }
      const buffer=note.sample ? wav.get(note.sample) : undefined;
      if(!buffer) continue;
      const length=Math.min(buffer.duration/note.rate,note.percussion?1:
        transport.timeAtTick(note.tick+note.length)-transport.timeAtTick(note.tick)+.035);
      if(length<=0)continue;
      const src=ctx.createBufferSource(), gain=ctx.createGain();
      src.buffer=buffer;src.playbackRate.value=note.rate;
      const level=note.velocity*.32;
      gain.gain.setValueAtTime(level,when);
      gain.gain.setValueAtTime(level,when+Math.max(0,length-.018));
      gain.gain.linearRampToValueAtTime(0,when+length);
      src.connect(gain).connect(targets[note.i]);
      src.start(when);src.stop(when+length);
      const event={at:when,stop:()=>{try{src.stop();}catch{} gain.disconnect();}};
      sources.add(event);
      src.onended=()=>{sources.delete(event);src.disconnect();gain.disconnect();};
    }
    if(!options.click||!realtime)return;
    const unit=metronomeBeatTicks(options.signature);
    while(transport.timeAtTick(clickIndex*unit)<=until){
      const when=Math.max(ctx.currentTime,transport.timeAtTick(clickIndex*unit));
      const accent=clickIndex%options.signature.numerator===0;
      clickIndex++;
      const osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.frequency.value=accent?1550:1040;
      gain.gain.setValueAtTime(accent?.1:.06,when);
      gain.gain.exponentialRampToValueAtTime(.0001,when+.035);
      osc.connect(gain).connect(ctx.destination);osc.start(when);osc.stop(when+.042);
      const event={at:when,stop:()=>{try{osc.stop();}catch{} gain.disconnect();}};
      sources.add(event);
      osc.onended=()=>{sources.delete(event);osc.disconnect();gain.disconnect();};
    }
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  if(realtime){timer=setInterval(()=>tick(ctx.currentTime+.12),28);tick(ctx.currentTime+.12);}
  else tick(Infinity);
  return {
    stop:()=>{
      if(timer!==undefined)clearInterval(timer);
      sources.forEach(src=>src.stop());sources.clear();
    },
    update:(next:Timing)=>{
      if(!realtime)return;
      const now=ctx.currentTime+.004;
      const position=transport.updateMap(next.map,now);
      for(const src of sources)if(src.at>now){src.stop();sources.delete(src);}
      options=next;
      i=notes.findIndex(n=>n.tick>=position-1e-6);if(i<0)i=notes.length;
      clickIndex=Math.ceil((position-1e-6)/metronomeBeatTicks(next.signature));
      tick(ctx.currentTime+.12);
    },
    endTime:()=>transport.timeAtTick(finalTick),
  };
}

export function midiSessionEnd(overlays:MidiOverlay[]|undefined) {
  return overlays?.reduce((latest,o)=>Math.max(latest,midiOverlayEnd(o)),0)??0;
}
