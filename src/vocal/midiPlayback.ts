import { midiOverlayEnd, type MidiOverlay } from '../utils/midiRows';

type Work = {i:number; when:number; start:number; duration:number; rate:number; velocity:number; sample:string};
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
  targets: GainNode[], at: number, from: number, realtime: boolean) {
  if(!wav.size) return ()=>{};
  const notes:Work[]=[];
  overlays.forEach((o,i)=>{
    const start=(o.startMs??0)/1000;
    for(const [pitch,ch,velocity,time,duration,muted] of o.notes) {
      if(muted) continue;
      const percussion=ch===9;
      const selected=percussion?o.drums?.[pitch]:o.sample;
      if(!selected||!wav.has(selected.id)) continue;
      const when=start+time/1000;
      const rate=percussion?1:2**((pitch-(o.sample?.root??60))/12);
      const full=Math.min(wav.get(selected.id)!.duration/rate,percussion?1:duration/1000+.035);
      if(when+full<=from) continue;
      notes.push({i,when:at+Math.max(0,when-from),start:Math.max(0,from-when),duration:full,rate,
        velocity:velocity/127,sample:selected.id});
    }
  });
  notes.sort((a,b)=>a.when-b.when);
  const sources=new Set<AudioBufferSourceNode>();
  let i=0;
  let timer: ReturnType<typeof setInterval> | undefined;
  function tick(until:number) {
    while(i<notes.length&&notes[i].when<=until){
      const note=notes[i++];
      const when=Math.max(ctx.currentTime,note.when);
      const length=note.duration-note.start;
      if(length<=0) continue;
      const src=ctx.createBufferSource(), gain=ctx.createGain();
      src.buffer=wav.get(note.sample)!;
      src.playbackRate.value=note.rate;
      const level=note.velocity*.32;
      gain.gain.setValueAtTime(level,when);
      gain.gain.setValueAtTime(level,when+Math.max(0,length-.018));
      gain.gain.linearRampToValueAtTime(0,when+length);
      src.connect(gain).connect(targets[note.i]);
      src.start(when,note.start*note.rate);
      src.stop(when+length);
      sources.add(src);
      src.onended=()=>{sources.delete(src);src.disconnect();gain.disconnect();};
    }
    if(i===notes.length&&timer!==undefined){clearInterval(timer);timer=undefined;}
  }
  if(realtime){timer=setInterval(()=>tick(ctx.currentTime+.12),28);tick(ctx.currentTime+.12);}
  else tick(Infinity);
  return ()=>{
    if(timer!==undefined) clearInterval(timer);
    sources.forEach(src=>{try{src.stop();}catch{}});
    sources.clear();
  };
}

export function midiSessionEnd(overlays:MidiOverlay[]|undefined) {
  return overlays?.reduce((latest,o)=>Math.max(latest,midiOverlayEnd(o)),0)??0;
}
