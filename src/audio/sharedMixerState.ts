import { INITIAL_MIXER_CHANNELS } from '../data/demoProject';
import type { MixerChannel, DawProjectSnapshot } from '../types/daw';
import type { Session } from '../vocal/model';
import { isDevice, validRack, validSuite } from '../suite/spec';
import { sourceKey } from '../suite/detector';

export type SharedMixerState = {
  channels: MixerChannel[];
  masterVolumeDb: number;
  masterMuted: boolean;
  masterSolo: boolean;
};
export const mixerFromSnapshot = (p: Pick<DawProjectSnapshot,'mixerChannels'|'masterVolumeDb'|'masterMuted'|'masterSolo'>): SharedMixerState => ({
  channels: p.mixerChannels, masterVolumeDb: p.masterVolumeDb, masterMuted: p.masterMuted, masterSolo: p.masterSolo,
});
export const mixerFields = (m: SharedMixerState) => ({
  mixerChannels: m.channels, masterVolumeDb: m.masterVolumeDb, masterMuted: m.masterMuted, masterSolo: m.masterSolo,
});
export function validSharedMixer(m: SharedMixerState) {
  const num = (x: unknown, min:number,max:number) => typeof x==='number' && Number.isFinite(x) && x>=min && x<=max;
  const valid=!!m && num(m.masterVolumeDb,-60,10) && typeof m.masterMuted==='boolean' && typeof m.masterSolo==='boolean' &&
    Array.isArray(m.channels) && m.channels.length===20 && new Set(m.channels.map(c=>c?.id)).size===20 &&
    m.channels.every(c => !!c && Number.isInteger(c.id) && c.id>=1 && c.id<=20 && typeof c.name==='string' && typeof c.color==='string' &&
      num(c.volumeDb,-60,10) && num(c.pan,-1,1) && typeof c.muted==='boolean' && typeof c.solo==='boolean' &&
      typeof c.routedToMaster==='boolean' && !!c.spatial && ['x','y','z'].every(k=>num(c.spatial[k as 'x'], -1, 1)) &&
      Array.isArray(c.eqBands) && c.eqBands.length===3 && c.eqBands.every(b=>num(b.freq,10,24000)&&num(b.gain,-40,40)&&num(b.q,.01,100)) &&
      !!c.compressor && num(c.compressor.threshold,-100,0)&&num(c.compressor.ratio,1,20)&&num(c.compressor.attack,0,1)&&num(c.compressor.release,0,1) &&
      num(c.reverbWet,0,1)&&num(c.delayWet,0,1)&&Array.isArray(c.fxSlots)&&c.fxSlots.length>=7&&c.fxSlots.every(s=>!!s&&typeof s.enabled==='boolean')&&
      (c.jdBypass===undefined||typeof c.jdBypass==='boolean')&&
      (c.jdSourceId===undefined||typeof c.jdSourceId==='string'&&c.jdSourceId.length<=128)&&
      (c.jdAux===undefined||!!c.jdAux&&Object.values(c.jdAux).every(v=>num(v,0,100)))&&
      (c.jdPreAux===undefined||Array.isArray(c.jdPreAux)&&c.jdPreAux.every(v=>typeof v==='string'&&v.length<=128)) &&
      (c.jdRack===undefined||validRack(c.jdRack))&&(c.jdSuite===undefined||validSuite(c.jdSuite))&&
      (c.jdClassicSlots===undefined||Number.isInteger(c.jdClassicSlots)&&c.jdClassicSlots>=0&&c.jdClassicSlots+(c.jdRack?.length??0)<=16));
  if(!valid)return false;
  const ids=m.channels.flatMap(c=>[...c.jdRack??[],...c.jdSuite?.master??[],...c.jdSuite?.returns??[]].map(d=>d.uid));
  return new Set(ids).size===ids.length;
}
export function neutralMixerChannels():MixerChannel[] {
  return INITIAL_MIXER_CHANNELS.map(c=>({
    ...structuredClone(c), name:c.id===0?'Master':'Insert '+c.id, volumeDb:0, pan:0, muted:false, solo:false,
    activeBadges:[], routedToMaster:true, reverbWet:0, delayWet:0, spatial:{x:0,y:0,z:0},
    eqBands:c.eqBands.map(b=>({...b,gain:0})), compressor:{...c.compressor,threshold:0,ratio:1},
    fxSlots:c.fxSlots.map(slot=>({...slot,enabled:false})),
  }));
}
const route = (n: unknown) => Number.isInteger(n) && Number(n)>=1 && Number(n)<=20;
export const validInsert = (n: unknown) => route(n);
export function initSharedMixer(p:Session):Session {
  if(p.sharedMixer)return ensureMixerRoutes(p);
  const channels=neutralMixerChannels();
  const tracks=p.tracks.map((t,i)=>{
    const insert=i<20 ? i+1 : 20;
    // Transfer existing insert DSP exactly once. Keep Vocal-specific input FX
    // and automation attached to the source rather than duplicating a bus rack.
    if(i>=20 && t.plugins?.some(isDevice))
      throw Error('More than twenty Vocal tracks with individual JD effects. Assign or reduce those racks before converting.');
    const c=channels.find(c=>c.id===insert)!;
    if(i<20){
      Object.assign(c,{name:t.name,color:t.color,jdSourceId:t.id,jdRack:t.plugins?.filter(isDevice),jdClassicSlots:t.plugins?.filter(x=>!isDevice(x)).length??0,jdBypass:t.mix.bypass,
        jdAux:t.aux,jdPreAux:t.preAux,volumeDb:t.volume,pan:t.pan/100});
    }
    return {...t,mixerInsert:insert,volume:i>=20?t.volume:0,pan:i>=20?t.pan:0};
  });
  channels[0].jdSuite=p.suite;
  const midiOverlays=p.midiOverlays?.map((row,i)=>{
    const linked=channels.find(c=>sourceKey(c)===row.stackSource);
    return {...row,mixerInsert:linked?.id??Math.min(20,tracks.length+i+1)};
  });
  return projectSharedMixer({...p,tracks,midiOverlays,sharedMixer:{channels,masterVolumeDb:p.master.level,masterMuted:false,masterSolo:false}});
}
export function ensureMixerRoutes(p:Session):Session {
  if(!p.sharedMixer)return p;
  const used=new Set([...p.tracks,...p.midiOverlays??[]].filter(t=>route(t.mixerInsert)).map(t=>t.mixerInsert!));
  const channels=p.sharedMixer.channels;
  let changed=false;
  const tracks=p.tracks.map(t=>{
    if(route(t.mixerInsert))return t;
    const insert=channels.find(c=>c.id>0&&!used.has(c.id))?.id??20;
    used.add(insert);changed=true;return {...t,mixerInsert:insert};
  });
  const midiOverlays=p.midiOverlays?.map(o=>{
    if(route(o.mixerInsert))return o;
    const linked=channels.find(c=>sourceKey(c)===o.stackSource);
    const insert=linked?.id??channels.find(c=>c.id>0&&!used.has(c.id))?.id??20;
    used.add(insert);changed=true;return {...o,mixerInsert:insert};
  });
  return changed?{...p,tracks,midiOverlays}:p;
}

// The old Vocal plug-in editors show a projection of the routed rack. Their
// controls edit that same canonical insert; the projection is never executed
// as an independent JD rack by the Vocal audio graph.
export function projectSharedMixer(p:Session):Session {
  if(!p.sharedMixer)return p;
  const mixer=p.sharedMixer;
  if(Array.isArray(mixer.channels)&&mixer.channels.some(c=>c&&(c.jdClassicSlots??0)+(c.jdRack?.length??0)>16))throw Error('Maximum 16 slots including classic Vocal effects.');
  if(!validSharedMixer(mixer))throw Error('Invalid shared mixer or duplicate effect instance IDs. Restore the original mix before editing.');
  const tracks=p.tracks.map(t=>{
    const c=mixer.channels.find(c=>c.id===t.mixerInsert);
    if(!c)return t;
    const rack=c.jdRack??[];
    let i=0;
    const plugins:NonNullable<typeof t.plugins>=[];
    for(const slot of t.plugins??[]){
      if(!isDevice(slot))plugins.push(slot);
      else if(i<rack.length)plugins.push(rack[i++]);
    }
    plugins.push(...rack.slice(i));
    if(plugins.length>16)throw Error('Remove an insert before linking. Maximum 16 slots including classic Vocal effects.');
    return {...t,plugins,mix:c.jdBypass===undefined?t.mix:{...t.mix,bypass:c.jdBypass},aux:c.jdAux,preAux:c.jdPreAux};
  });
  return {...p,suite:mixer.channels[0].jdSuite,master:{...p.master,level:mixer.masterVolumeDb},tracks};
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function reconcileSharedMixer(before:Session,next:Session):Session {
  const routed=ensureMixerRoutes(next);
  if(!routed.sharedMixer)return routed;
  if(before.id!==routed.id||before.sharedMixer!==routed.sharedMixer)return projectSharedMixer(routed);
  let channels=routed.sharedMixer.channels;
  if(!same(before.suite,routed.suite))channels=channels.map((c,i)=>i===0?{...c,jdSuite:routed.suite}:c);
  const masterVolumeDb=before.master.level!==routed.master.level?routed.master.level:routed.sharedMixer.masterVolumeDb;
  const edits=new Map<number,Partial<MixerChannel>>();
  for(const t of routed.tracks){
    const old=before.tracks.find(row=>row.id===t.id);
    if(!old||t.mixerInsert===undefined||t.mixerInsert!==old.mixerInsert)continue;
    const rack=t.plugins?.filter(isDevice)??[],oldRack=old.plugins?.filter(isDevice)??[];
    const patch:Partial<MixerChannel>={};
    if(!same(oldRack,rack))patch.jdRack=rack;
    if(old.mix.bypass!==t.mix.bypass)patch.jdBypass=t.mix.bypass;
    if(!same(old.aux,t.aux))patch.jdAux=t.aux;
    if(!same(old.preAux,t.preAux))patch.jdPreAux=t.preAux;
    const classic=t.plugins?.filter(d=>!isDevice(d)).length??0;
    const oldClassic=old.plugins?.filter(d=>!isDevice(d)).length??0;
    if(classic!==oldClassic)patch.jdClassicSlots=Math.max(classic,...routed.tracks.filter(row=>row.mixerInsert===t.mixerInsert).map(row=>row.plugins?.filter(d=>!isDevice(d)).length??0));
    if(!Object.keys(patch).length)continue;
    const existing=edits.get(t.mixerInsert);
    if(existing&&Object.keys(patch).some(k=>k in existing&&!same(existing[k as keyof MixerChannel],patch[k as keyof MixerChannel])))throw Error('Conflicting changes to a shared insert. Edit it directly in Mixer.');
    edits.set(t.mixerInsert,{...existing,...patch});
  }
  channels=channels.map(c=>edits.has(c.id)?{...c,...edits.get(c.id)}:c);
  const updated={...routed.sharedMixer,channels,masterVolumeDb};
  if(!validSharedMixer(updated))throw Error('The shared mixer contains invalid rack settings.');
  return projectSharedMixer({...routed,sharedMixer:updated});
}
