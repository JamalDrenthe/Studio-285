import { uiEn } from '../../i18n/en';
import {MixerStems} from '../../booth/MixerStems';
import {Commands} from '../../booth/Commands';
import {useEffect,useRef,useState} from 'react';
import {dawAudioEngine} from '../../audio/DawAudioEngine';
import {createStudioEditHistory} from '../../store/studioEditHistory';
import {useDawStore} from '../../store/useDawStore';
import {canRouteStudioKey,editShortcut,readRecordCountIn,writeRecordCountIn} from '../../utils/studioShortcuts';
import type {WorkspaceView} from '../../types/daw';

type VocalCommand = 'record'|'input'|'count';
const nav:Partial<Record<string,WorkspaceView>>={F5:'playlist',F6:'channelRack',F7:'pianoRoll',F9:'mixer'};
type KeyboardDialog='song'|'midi'|null;
const textOf=(error:unknown)=>error instanceof Error?error.message:'Studio action failed.';

export function ProductionShortcuts({ vocal }: { vocal:(command?:VocalCommand)=>void }) {
  const actions=useRef<Record<string,()=>void>>({});
  const blocked=useDawStore(s=>s.isRecording?'Recording':undefined);
  const prior=useRef<WorkspaceView>('channelRack');
  const dialog=useRef<HTMLDialogElement>(null);
  const exporting=useRef(false);
  const [info,setInfo]=useState<KeyboardDialog>(null);
  const [stems,showStems]=useState(false);
  const [announcement,setAnnouncement]=useState('');
  const [midi,setMidi]=useState<MIDIAccess|null>(null);
  const [device,setDevice]=useState('');
  const [ports,setPorts]=useState<MIDIInput[]>([]);
  useEffect(()=>{
    if(!midi)return;
    const update=()=>setPorts([...midi.inputs.values()]);
    update();
    midi.addEventListener('statechange',update);
    return ()=>midi.removeEventListener('statechange',update);
  },[midi]);
  useEffect(()=>{
    const input=ports.find(port=>port.id===device);
    if(!input)return;
    const listen=(e:MIDIMessageEvent)=>{
      if(!e.data || e.data.length<3 || (e.data[0]&0xf0)!==0x90 || e.data[2]===0)return;
      const s=useDawStore.getState();
      if(s.activeModal||document.querySelector('dialog[open]'))return;
      const clip=s.playlistClips.find(c=>c.id===s.selectedMidiClipId);
      if(clip?.midi)dawAudioEngine.auditionMidi(clip,e.data[1],e.data[0]&15);
      else dawAudioEngine.triggerPianoKey(e.data[1],e.data[2]/127);
    };
    input.addEventListener('midimessage',listen);
    return ()=>input.removeEventListener('midimessage',listen);
  },[ports,device]);
  useEffect(()=>{
    if(info&&!dialog.current?.open)dialog.current?.showModal();
  },[info]);
  useEffect(()=>{
    const history=createStudioEditHistory();
    const updateLayout=(mode:'default'|'focus'|'picker')=>{
      const root=document.querySelector<HTMLElement>('[data-studio-production]');
      if(root){root.dataset.timelineLayout=mode;root.focus({preventScroll:true});}
    };
    const goto=(view:WorkspaceView)=>{
      const s=useDawStore.getState();
      if(s.activeView!==view)prior.current=s.activeView;
      s.setActiveView(view);
      document.querySelector<HTMLElement>('[data-studio-production]')?.focus({preventScroll:true});
      // Pane roots mount after the state update; focus lives on the workspace even if a pane has no keyboard target.
      requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-studio-production] main [data-studio-shortcuts][tabindex="0"]')?.focus({preventScroll:true}));
    };
    const say=(value:string)=>setAnnouncement(value);
    function writeAsNew(){
      const s=useDawStore.getState();
      const name=s.activeProjectName.slice(0,51)+' copy';
      const result=s.saveCurrentProject(name,true);
      say(result.ok?'New version saved locally.':result.error??'Could not save version.');
    }
    function write(){
      const s=useDawStore.getState();
      if(!s.activeProjectId){s.setActiveModal('projects');return;}
      void import('../../vocal/linkedProduction').then(async ({syncActiveProductionToVocal})=>{
        if(!await syncActiveProductionToVocal()){
          if(useDawStore.getState().activeProjectId!==s.activeProjectId)return;
          const result=useDawStore.getState().saveCurrentProject(s.activeProjectName);
          if(!result.ok)throw Error(result.error||'Could not save arrangement.');
        }
        say('Project saved.');
      }).catch(e=>say(textOf(e)));
    }
    function doExport(format:'wav'|'mp3'|'midi'){
      if(exporting.current)return;
      exporting.current=true;say('Export opening…');
      void import('../../utils/studioFileExport').then(file=>{
        return (format==='wav'?file.exportStudioWav:format==='mp3'?file.exportStudioMp3:file.exportStudioMidi)();
      }).then(()=>say(format.toUpperCase()+' export ready.')).catch(e=>say(textOf(e))).finally(()=>{exporting.current=false;});
    }
    function key(e:KeyboardEvent){
      if(!canRouteStudioKey(e))return;
      const s=useDawStore.getState();
      const primary=e.ctrlKey||e.metaKey;
      const code=e.code;
      if(document.querySelector('dialog[open]'))return;
      if(s.activeModal){
        if(e.key==='Escape'||e.key==='F12'){e.preventDefault();s.setActiveModal(null);}
        return;
      }
      const edit=editShortcut(e);
      if(edit){e.preventDefault();if(!e.repeat&&history.step(edit==='redo'))say(edit==='redo'?'Edit redone.':'Edit undone.');return;}
      if(e.repeat)return;
      let action:(()=>void)|undefined;
      if(primary&&!e.altKey){
        if(!e.shiftKey&&code==='KeyO')action=()=>useDawStore.setState({activeModal:'projects',projectSaveAsRequested:false});
        if(!e.shiftKey&&code==='KeyS')action=write;
        if(!e.shiftKey&&code==='KeyN')action=writeAsNew;
        if(e.shiftKey&&code==='KeyS')action=()=>{useDawStore.setState({activeModal:'projects',projectSaveAsRequested:true});requestAnimationFrame(()=>{
          const input=document.querySelector<HTMLInputElement>('#project-name-input');input?.focus();input?.select();
        });};
        if(code==='KeyR')action=()=>doExport(e.shiftKey?'mp3':'wav');
        if(e.shiftKey&&code==='KeyM')action=()=>doExport('midi');
        if(e.shiftKey&&code==='KeyH')action=()=>{goto('playlist');updateLayout('default');};
        if(!e.shiftKey&&code==='Space')action=()=>dawAudioEngine.togglePlay();
        if(!e.shiftKey&&code==='KeyM')action=()=>s.setMetronomeEnabled(!s.metronomeEnabled);
        if(!e.shiftKey&&code==='KeyP')action=()=>{const enabled=!readRecordCountIn();writeRecordCountIn(enabled);say(enabled?'Recording count-in on.':'Recording count-in off.');};
        if(!e.shiftKey&&code==='KeyI')action=()=>vocal('input');
        if(!e.shiftKey&&code==='KeyH')action=()=>{dawAudioEngine.panic();say('Audio stopped.');};
      } else if(!primary&&!e.altKey&&!e.shiftKey){
        if(nav[e.key])action=()=>{
          const view=nav[e.key]!;
          goto((view==='playlist'||view==='mixer')&&s.activeView===view?(prior.current===view?'channelRack':prior.current):view);
        };
        if(e.key==='F8')action=()=>{goto('playlist');updateLayout('picker');requestAnimationFrame(()=>{
          document.querySelector<HTMLElement>('aside[aria-label="Panel Picker"] button')?.focus({preventScroll:true});
        });};
        if(e.key==='F10')action=()=>setInfo('midi');
        if(e.key==='F11')action=()=>setInfo('song');
        if(e.key==='F12')action=()=>{goto('playlist');updateLayout('focus');};
        if(e.key==='Enter'&&s.activeView==='playlist')action=()=>{
          const root=document.querySelector<HTMLElement>('[data-studio-production]');
          updateLayout(root?.dataset.timelineLayout==='focus'?'default':'focus');
        };
        if(code==='Space')action=()=>s.isPlaying?dawAudioEngine.stop(true):dawAudioEngine.start();
        if(code==='KeyR')action=()=>vocal('record');
        if(code==='KeyL')action=()=>s.setTransportMode(s.transportMode==='song'?'pat':'song');
      }
      if(action){e.preventDefault();action();}
    }
    function toggle(view:WorkspaceView){
      const current=useDawStore.getState().activeView;
      goto(current===view?(prior.current===view?'playlist':prior.current):view);
    }
    actions.current={write,undo:()=>history.step(false),redo:()=>history.step(true),
      wav:()=>doExport('wav'),mp3:()=>doExport('mp3'),midi:()=>doExport('midi'),
      mixer:()=>toggle('mixer'),piano:()=>toggle('pianoRoll'),edit:()=>goto('playlist'),
      browser:()=>{goto('playlist');updateLayout(document.querySelector<HTMLElement>('[data-studio-production]')?.dataset.timelineLayout==='focus'?'picker':'focus')},
      inspector:()=>{const s=useDawStore.getState();if(s.activeView==='mixer')s.toggleMixerInspector();else {goto('mixer');useDawStore.setState({mixerShowInspector:true})}},
      automation:()=>window.dispatchEvent(new Event('jd-lane-toggle')),
      reset:()=>updateLayout('default'),focus:()=>updateLayout('focus')};
    const pointerDown=(e:PointerEvent)=>{
      if(e.target instanceof Element&&e.target.closest('[data-studio-production] input[type="range"]'))history.startPointer();
    };
    window.addEventListener('keydown',key);
    window.addEventListener('pointerdown',pointerDown,true);
    window.addEventListener('pointerup',history.endPointer);
    window.addEventListener('pointercancel',history.endPointer);
    window.addEventListener('blur',history.endPointer);
    return ()=>{
      history.stop();window.removeEventListener('keydown',key);
      window.removeEventListener('pointerdown',pointerDown,true);
      window.removeEventListener('pointerup',history.endPointer);
      window.removeEventListener('pointercancel',history.endPointer);
      window.removeEventListener('blur',history.endPointer);
    };
  },[vocal]);
  const name=useDawStore(s=>s.activeProjectName);
  const bpm=useDawStore(s=>s.bpm);
  const activeView=useDawStore(s=>s.activeView),selectedInsert=useDawStore(s=>s.selectedMixerChannelId),showInspector=useDawStore(s=>s.mixerShowInspector);
  const clips=useDawStore(s=>s.playlistClips.length);
  const notes=useDawStore(s=>s.pianoRollNotes.length);
  return <>
    {stems&&<MixerStems close={()=>showStems(false)}/>}
    <Commands mode="production" name={name} mixerControls={[
      {name:'Mixer',pressed:activeView==='mixer',run:()=>useDawStore.getState().setActiveView('mixer')},
      {name:'Master',pressed:activeView==='mixer'&&selectedInsert===0&&showInspector,run:()=>{const s=useDawStore.getState();s.setActiveView('mixer');s.selectMixerChannel(0);useDawStore.setState({mixerShowInspector:true});}},
    ]} layout={i=>{
      const s=useDawStore.getState();
      s.setActiveView((['playlist','channelRack','playlist','mixer','playlist','playlist'] as const)[i]);
      useDawStore.setState({mixerShowInspector:i!==5});
      actions.current[i>=4?'focus':'reset']();
    }} actions={[
      ['File','Open project',()=>useDawStore.getState().setActiveModal('projects'),'Mod O',blocked],
      ['File','Save project',()=>actions.current.write(),'Mod S',blocked],
      ['File','Export WAV',()=>actions.current.wav(),'Mod R',blocked],
      ['File','Export mixer stems',()=>showStems(true),undefined,blocked],
      ['File','Export MP3',()=>actions.current.mp3(),'Mod Shift R',blocked],
      ['File','Export MIDI',()=>actions.current.midi(),'Mod Shift M',blocked],
      ['Edit','Undo',()=>actions.current.undo(),'Mod Z',blocked],
      ['Edit','Redo',()=>actions.current.redo(),'Mod Shift Z',blocked],
      ['Track','Channel Rack',()=>useDawStore.getState().setActiveView('channelRack'),'F6'],
      ['Track','Vocal recorder',()=>vocal(),undefined,blocked],
      ['Clip','Piano Roll',()=>actions.current.piano(),'P'],
      ['Clip','Playlist editor',()=>actions.current.edit(),'E'],
      ['Mix','Mixer',()=>actions.current.mixer(),'X'],
      ['View','Browser',()=>actions.current.browser(),'B'],
      ['View','Inspector',()=>actions.current.inspector(),'I'],
      ['View','Toggle open automation lane',()=>actions.current.automation(),'A'],
      ['Window','MIDI settings',()=>setInfo('midi'),'F10'],
      ['Help','Song information',()=>setInfo('song'),'F11']
    ]}/>
    <p className="sr-only" aria-live="polite">{announcement}</p>
    {/fail|could not|unsupported|no midi|export opening|export ready/i.test(announcement)&&<p role="status" className="px-3 py-1 text-xs text-cyan-100">{announcement}</p>}
    <dialog ref={dialog} onClose={()=>setInfo(null)} aria-labelledby="studio-key-dialog" className="m-auto w-[min(90vw,28rem)] rounded-2xl border border-white/15 bg-slate-950 p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <h2 id="studio-key-dialog" className="mb-3 text-lg font-semibold">{info==='midi'?uiEn.midiSettings:uiEn.songInfo}</h2>
      {info==='midi'?<div className="mb-3 space-y-3">
        <p>Sluit een MIDI-klavier aan om de klank van het actieve instrument te beluisteren. Dit schrijft geen noten naar de Piano Roll.</p>
        <button type="button" className="rounded border border-white/20 px-3 py-2" onClick={()=>void (async()=>{
          try{if(!navigator.requestMIDIAccess)throw Error('MIDI-invoer wordt niet ondersteund in deze browser.');
            setMidi(await navigator.requestMIDIAccess({sysex:false}));setAnnouncement('');
          }catch(e){setAnnouncement(textOf(e));}
        })()}>MIDI-apparaten zoeken</button>
        {midi&&<label className="grid gap-1">MIDI-ingang<select className="rounded bg-slate-800 p-2" value={device} onChange={e=>setDevice(e.target.value)}><option value="">Geen</option>{ports.map(port=><option key={port.id} value={port.id}>{port.name??'MIDI-ingang'}</option>)}</select></label>}
        {announcement&&<p role="status">{announcement}</p>}
      </div>:info==='song'?<dl className="mb-4 grid grid-cols-2 gap-2"><dt>Project</dt><dd>{name}</dd><dt>Tempo</dt><dd>{bpm} BPM</dd><dt>Clips</dt><dd>{clips}</dd><dt>MIDI-noten</dt><dd>{notes}</dd></dl>:null}
      <form method="dialog"><button className="rounded border border-white/20 px-3 py-2">{uiEn.close}</button></form>
    </dialog>
  </>;
}
