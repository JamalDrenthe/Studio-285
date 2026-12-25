import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createStore} from 'zustand';
import {useDawStore} from '../../store/useDawStore';
import {DawAudioEngine} from '../../audio/DawAudioEngine';
import type {MixerChannel,PlaylistTrack,PlaylistClip} from '../../types/daw';
import {mixerFields,mixerFromSnapshot,validSharedMixer,projectSharedMixer} from '../../audio/sharedMixerState';
import {encodeStereoWav} from '../../audio/wavExport';
import type {Session} from '../../vocal/model';
import type {VocalAudio} from '../../vocal/audio';
import {MixerBindings,type MixerStore} from './MixerBindings';
import {MixerView} from './MixerView';
import {useRackLocation} from '../../booth/Routes';
import './sharedMixer.css';

type State=ReturnType<MixerStore['getState']>;
const projectTracks=(p:Session):PlaylistTrack[]=>[
  ...p.tracks.map((t,i)=>({id:i+1,vocalTrackId:t.id,numberLabel:i+1,name:t.name,color:t.color,category:'vocal' as const,mixerInsert:t.mixerInsert??1,muted:t.mute,solo:t.solo,icon:'mic'})),
  ...(p.midiOverlays??[]).map((o,i)=>({id:p.tracks.length+i+1,numberLabel:p.tracks.length+i+1,name:o.name,color:'#6ee7d8',category:'synth' as const,mixerInsert:o.mixerInsert??1,muted:!!o.muted,solo:false,icon:'keys'})),
];
const projectClips=(p:Session):PlaylistClip[]=>p.clips.map(c=>({id:c.id,name:c.name,type:'audio',trackId:p.tracks.findIndex(t=>t.id===c.track)+1,color:'#6ee7d8',startBar:1+c.start*p.bpm/240,lengthBars:c.length*p.bpm/240}));
function scopedStore(p:Session){
  return createStore<State>((set,get)=>{
    const edit=(id:number, fn:(c:MixerChannel)=>MixerChannel)=>set(s=>({mixerChannels:s.mixerChannels.map(c=>c.id===id?fn(c):c)}));
    return {
      ...useDawStore.getState(),...mixerFields(p.sharedMixer!),activeProjectId:p.id,playlistTracks:projectTracks(p),playlistClips:projectClips(p),
      stepRows:[],stepPatterns:[],activeModal:null,selectedMixerChannelId:0,mixerCompact:false,mixerShowInspector:true,
      setMasterVolumeDb:db=>set({masterVolumeDb:Math.max(-40,Math.min(10,db))}),
      toggleMasterMute:()=>set(s=>({masterMuted:!s.masterMuted})),toggleMasterSolo:()=>set(s=>({masterSolo:!s.masterSolo})),
      setMixerCompact:mixerCompact=>set({mixerCompact}), toggleMixerInspector:()=>set(s=>({mixerShowInspector:!s.mixerShowInspector})),
      selectMixerChannel:id=>set({selectedMixerChannelId:id}),setActiveModal:()=>{},
      setChannelVolumeDb:(id,db)=>edit(id,c=>({...c,volumeDb:Math.max(-40,Math.min(10,db))})),
      setChannelPan:(id,pan)=>edit(id,c=>({...c,pan:Math.max(-1,Math.min(1,pan))})),
      toggleChannelMute:id=>edit(id,c=>({...c,muted:!c.muted})),
      toggleChannelSolo:id=>edit(id,c=>({...c,solo:!c.solo})),
      setChannelSpatial:(id,spatial)=>edit(id,c=>({...c,spatial})),
      updateChannelEqBand:(id,band,patch)=>edit(id,c=>({...c,eqBands:c.eqBands.map(b=>b.id===band?{...b,...patch}:b)})),
      updateChannelCompressor:(id,patch)=>edit(id,c=>({...c,compressor:{...c.compressor,...patch}})),
      toggleChannelFxSlot:(id,index)=>edit(id,c=>({...c,fxSlots:c.fxSlots.map(slot=>slot.slotIndex===index?{...slot,enabled:!slot.enabled}:slot)})),
      setChannelReverbWet:(id,wet)=>edit(id,c=>({...c,reverbWet:Math.max(0,Math.min(1,wet))})),
      setChannelDelayWet:(id,wet)=>edit(id,c=>({...c,delayWet:Math.max(0,Math.min(1,wet))})),
    };
  });
}
export function VocalSharedMixer({p,audio,busy,focus,onChange,onClose}:{p:Session;audio:VocalAudio;busy:boolean;focus?:{insertId:number;uid?:string};onChange:(p:Session)=>void;onClose:()=>void}){
  const [store]=useState(()=>scopedStore(p));
  const [warning,warn]=useState('');
  const live=useRef({p,audio,busy,onChange});live.current={p,audio,busy,onChange};
  const loading=useRef(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const [engine]=useState(()=>{
    const idle=new DawAudioEngine();
    return new Proxy(idle,{
      get(target,key){
        if(key==='renderMixExcerpt')return async()=>{
          const {p,audio}=live.current;
          const player=new (audio.constructor as typeof VocalAudio)();
          player.assets=audio.assets;
          const b=await player.renderMix(p);
          const length=Math.min(b.length,b.sampleRate*8);
          return encodeStereoWav({length,sampleRate:b.sampleRate,getChannelData:(c:number)=>b.getChannelData(c).subarray(0,length)});
        };
        // Parameters are already committed through the scoped store and Vocal's
        // live sync; direct control updates are only for mounted DSP.
        const actual=live.current.audio.visualGraph?.sharedMixer?.engine??target;
        const value=Reflect.get(actual,key);
        return typeof value==='function'?value.bind(actual):value;
      }
    });
  });
  useEffect(()=>{
    dialog.current?.showModal();
    return ()=>{if(dialog.current?.open)dialog.current.close();};
  },[]);
  useEffect(()=>{if(!focus)return;store.setState({selectedMixerChannelId:focus.insertId,mixerShowInspector:true});if(focus.uid)useRackLocation.setState({current:{project:p.id,channel:focus.insertId,master:focus.insertId===0,uid:focus.uid}});},[focus,store,p.id]);
  useLayoutEffect(()=>{
    loading.current=true;
    store.setState({...mixerFields(p.sharedMixer!),bpm:p.bpm,activeProjectId:p.id,playlistTracks:projectTracks(p),playlistClips:projectClips(p),isPlaying:busy,isRecording:busy});
    loading.current=false;
  },[p,busy,store]);
  useLayoutEffect(()=>store.subscribe((next,previous)=>{
    if(loading.current)return;
    const project=live.current.p;
    const changed=next.mixerChannels!==previous.mixerChannels||next.masterVolumeDb!==previous.masterVolumeDb||
      next.masterMuted!==previous.masterMuted||next.masterSolo!==previous.masterSolo;
    const routes=next.playlistTracks!==previous.playlistTracks;
    if(!changed&&!routes)return;
    const mixer=mixerFromSnapshot(next);
    const updated={...project,sharedMixer:mixer,suite:mixer.channels[0].jdSuite,
      ...(routes?{tracks:project.tracks.map((t,i)=>({...t,mixerInsert:next.playlistTracks[i].mixerInsert})),
        midiOverlays:project.midiOverlays?.map((t,i)=>({...t,mixerInsert:next.playlistTracks[project.tracks.length+i].mixerInsert}))}:{}),
    };
    try{
      if(!validSharedMixer(mixer))throw Error('Invalid shared mixer settings');
      const projected=projectSharedMixer(updated);
      warn('');
      live.current.p=projected;
      live.current.onChange(projected);
    }catch(error){
      loading.current=true;store.setState(previous,true);loading.current=false;
      warn(error instanceof Error?error.message:String(error));
    }
  }),[store]);
  return <dialog aria-label="Shared mixer" className="jd-shared-mixer-dialog" ref={dialog} onCancel={onClose}>
    <div className="jd-shared-mixer-header"><strong>JD Studio · Shared mixer</strong><span>Same inserts in Production and Vocal Studio</span><button type="button" onClick={onClose} aria-label="Close shared mixer">Close ×</button></div>
    {warning&&<p role="alert" className="jd-shared-mixer-warning">{warning}</p>}
    <MixerBindings.Provider value={{store,engine,vocal:true}}><MixerView/></MixerBindings.Provider>
  </dialog>;
}
