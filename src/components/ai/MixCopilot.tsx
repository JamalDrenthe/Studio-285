import {defaultMixGoal,openStudioChat} from './copilotEvents';
import {encodeMixExcerpt} from '../../utils/aiMixExcerpt';
import { useEffect,useRef,useState } from 'react';
import { X,SlidersHorizontal } from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { studioMixToken } from '../../firebase/studioCloud';
import { useDawStore } from '../../store/useDawStore';
import { applyMixPlan,describeMixChanges,localMixPlan,mixPlan,type MixPlan } from '../../utils/aiMixPlan';
import type { MixerChannel } from '../../types/daw';

type Entry={text:string;user?:boolean};
type Review={plan:MixPlan;source:'local'|'gemini';before:MixerChannel[];after:MixerChannel[];project:string|null;clips:unknown;tracks:unknown};
const same=(r:Review)=>{const s=useDawStore.getState();return s.activeProjectId===r.project&&s.mixerChannels===r.before&&s.playlistClips===r.clips&&s.playlistTracks===r.tracks;};
export function MixCopilot() {
  const open=useDawStore(s=>s.activeModal==='copilot');
  const playing=useDawStore(s=>s.isPlaying);
  const currentMix=useDawStore(s=>s.mixerChannels);
  const title=useRef<HTMLHeadingElement>(null);
  const dialog=useRef<HTMLElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  const [entries,setEntries]=useState<Entry[]>([]);
  const [text,setText]=useState('');
  const [busyMode,setBusyMode]=useState<null|'local'|'gemini'>(null);
  const busy=busyMode!==null;
  const [listen,setListen]=useState(false);
  const [measure,setMeasure]=useState('1');
  const [review,setReview]=useState<Review>();
  const [accepted,setAccepted]=useState<Review>();
  const [preview,setPreview]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef<AbortController|null>(null);
  const say=(text:string,user=false)=>setEntries(x=>[...x.slice(-19),{text,user}]);
  useEffect(()=>{
    if(!open)return;
    opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    title.current?.focus();
    setMeasure(String(Math.max(1,Math.floor(useDawStore.getState().currentBar))));
    return ()=>{
      pending.current?.abort();pending.current=null;
      dawAudioEngine.auditionMixer();
      setBusyMode(null);setReview(undefined);setPreview(false);setError('');setListen(false);setText('');setEntries([]);
      opener.current?.focus();
    };
  },[open]);
  const prepareRef=useRef<(goal:string,allowExcerpt?:boolean,local?:boolean)=>Promise<void>>(async()=>{});
  useEffect(()=>{
    const request=(event:Event)=>{const d=(event as CustomEvent<{goal?:string;local?:boolean}>).detail;void prepareRef.current(d?.goal??defaultMixGoal,false,d?.local===true);};
    window.addEventListener('jd-studio:prepare-mix',request);
    return ()=>window.removeEventListener('jd-studio:prepare-mix',request);
  },[]);
  function close(){useDawStore.getState().setActiveModal(null);}
  async function prepare(goal:string,allowExcerpt=listen,local=false) {
    if(pending.current)return;
    const controller=new AbortController();pending.current=controller;
    setError('');setBusyMode(local?'local':'gemini');setReview(undefined);setPreview(false);dawAudioEngine.auditionMixer();
    const s=useDawStore.getState();
    try {
      await dawAudioEngine.init().resume();
      await dawAudioEngine.prepareMixSources(s,controller.signal);
      if(controller.signal.aborted)return;
      const channels=dawAudioEngine.measureMix(s);
      if(!channels.length)throw Error('Geen meetbare audiosporen. Open een project met geladen audioclips en probeer opnieuw.');
      if(local){
        const plan=localMixPlan(channels);
        const draft:Review={plan,source:'local',before:s.mixerChannels,after:applyMixPlan(s.mixerChannels,plan),project:s.activeProjectId,clips:s.playlistClips,tracks:s.playlistTracks};
        if(!same(draft))throw Error('Het project is gewijzigd. Maak een nieuw voorstel.');
        setReview(draft);say(plan.summary);return;
      }
      const token=await studioMixToken();
      const audioWav=allowExcerpt?await encodeMixExcerpt(await dawAudioEngine.renderMixExcerpt(s,Number(measure))):undefined;
      if(controller.signal.aborted)return;
      const response=await fetch('/api/studio/mix',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({goal:goal.slice(0,240),channels,...(audioWav?{audioWav}:{})}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(24000)])});
      if(!response.headers.get('Content-Type')?.includes('application/json'))throw Error('De Gemini route is nog niet bereikbaar.');
      const data=await response.json();
      if(controller.signal.aborted)return;
      if(!response.ok)throw Error(data.error||'Het mixvoorstel is niet beschikbaar.');
      const plan=mixPlan(data,channels.map(c=>c.id));
      if(!plan)throw Error('Ongeldig mixvoorstel. Er is niets gewijzigd.');
      const draft:Review={plan,source:'gemini',before:s.mixerChannels,after:applyMixPlan(s.mixerChannels,plan),project:s.activeProjectId,clips:s.playlistClips,tracks:s.playlistTracks};
      if(!same(draft))throw Error('Het project is gewijzigd. Maak een nieuw voorstel.');
      setReview(draft);say(plan.summary);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'AI Mix kon niet starten.');}
    finally{if(pending.current===controller){pending.current=null;setBusyMode(null);}}
  }
  prepareRef.current=prepare;
  function navigate(view:'playlist'|'mixer'|'channelRack'|'pianoRoll') {
    useDawStore.getState().setActiveView(view);close();
  }
  function requestMix(value:string){
    if(!value.trim())return;
    if(/\b(?:AQ\.[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35})/.test(value)){setText('');setError('Gebruik Gemini instellingen om een sleutel op te slaan.');return;}
    setText('');void prepare(value);
  }
  function toggle() {
    if(!review||!same(review)){setPreview(false);setReview(undefined);dawAudioEngine.auditionMixer();setError('Het project is gewijzigd. Maak een nieuw voorstel.');return;}
    dawAudioEngine.auditionMixer(preview?undefined:review.after);setPreview(!preview);
  }
  function accept() {
    if(!review||!same(review)){setError('Het project is gewijzigd. Maak opnieuw een voorstel.');return;}
    dawAudioEngine.auditionMixer();useDawStore.setState({mixerChannels:review.after});
    setAccepted(review);setReview(undefined);setPreview(false);
    say('Mix als één bewerking toegepast. Je sporen zijn behouden. Gebruik Ctrl+Z (of Ongedaan maken) om de hele vorige mix te herstellen en Ctrl+Y om terug te zetten.');
  }
  function undo() {
    const s=useDawStore.getState();
    if(!accepted||s.activeProjectId!==accepted.project||s.mixerChannels!==accepted.after) {
      setError('Er is geen recente AI Mix om veilig terug te zetten, of de mixer is daarna aangepast.');return;
    }
    dawAudioEngine.auditionMixer();useDawStore.setState({mixerChannels:accepted.before});
    setAccepted(undefined);setPreview(false);setReview(undefined);say('De vorige mixerinstellingen zijn teruggezet.');
  }
  if(!open)return null;
  const changeRows=review?describeMixChanges(review.before,review.after,review.plan):[];
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3" onKeyDown={e=>{
    if(e.key==='Escape'){e.stopPropagation();close();}
    if(e.key==='Tab'){
      const els=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled])')??[]);
      const first=els[0],last=els.at(-1);
      if(e.shiftKey&&(document.activeElement===first||document.activeElement===title.current)){e.preventDefault();last?.focus();}
      if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
    }
  }}>
    <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="mix-copilot-title" className="daw-panel relative w-full max-w-xl max-h-[85dvh] overflow-auto rounded-xl border border-cyan-400/40 p-4 text-slate-100">
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 id="mix-copilot-title" ref={title} tabIndex={-1} className="flex items-center gap-2 font-semibold"><SlidersHorizontal size={17}/> AI Mix</h2>
        <button type="button" aria-label="Sluit AI Mix" onClick={close}><X size={20}/></button>
      </header>
      <p className="mb-3 text-xs text-slate-300">Maak een mixvoorstel en beluister het voordat je het toepast. Standaard ontvangt Gemini alleen meetwaarden; zonder sleutel blijft Auto Mix lokaal werken.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" disabled={busy} onClick={()=>void prepare('Maak een gebalanceerde mix die de bestaande productie respecteert.')}>Maak mixvoorstel</button>
        <button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" disabled={busy} onClick={()=>void prepare('Lokale niveaubalans',false,true)}>Auto Mix lokaal</button>
        <button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" onClick={()=>navigate('mixer')}>Open Mixer</button>
        {accepted&&<button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" disabled={currentMix!==accepted.after} onClick={undo}>Ongedaan maken</button>}
      </div>
      <button type="button" className="mb-1 mt-2 text-sm text-cyan-200" onClick={()=>{close();openStudioChat(true);}}>Gemini instellen</button>
      <fieldset className="my-3 rounded border border-white/15 p-2 text-sm">
        <legend className="px-1 text-slate-200">Gemini laten meeluisteren</legend>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={listen} disabled={busy} onChange={e=>setListen(e.target.checked)}/>
          <span>Stuur één stereofragment van maximaal 8 seconden naar Google voor dit voorstel. Geen microfoontoegang.</span>
        </label>
        {listen&&<label className="mt-2 flex items-center gap-2">Vanaf maat <input aria-label="Vanaf maat" type="number" min={1} max={256} step={1} className="w-20 rounded border border-white/15 bg-slate-950 px-2 py-1" value={measure} disabled={busy} onChange={e=>setMeasure(e.target.value)}/></label>}
      </fieldset>
      <div role="log" className="my-3 max-h-40 space-y-2 overflow-auto text-sm">
        {entries.map((m,i)=><p key={i} className={m.user?'text-cyan-200':'text-slate-200'}><strong>{m.user?'Jij':'Co-Pilot'}:</strong> {m.text}</p>)}
      </div>
      {busy&&<p role="status" className="my-2 text-xs text-cyan-200">{busyMode==='local'?'Lokale browseranalyse berekent Auto Mix…':'Gemini Neon maakt een mixvoorstel…'}</p>}
      {error&&<p role="alert" className="my-2 text-sm text-rose-200">{error}</p>}
      {review&&<div className="mb-3 rounded border border-cyan-400/40 p-3 text-sm">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <p>{review.plan.edits.length} mixerkanalen in het voorstel. Speel je project af om te vergelijken.</p>
          <span className="rounded-full border border-cyan-400/40 bg-cyan-950/70 px-2 py-0.5 text-[11px] font-medium text-cyan-200">
            {review.source==='local'?'Lokaal voorstel (browser)':'Gemini Neon (eigen sleutel)'}
          </span>
        </div>
        <ul className="my-2 max-h-32 space-y-1 overflow-auto text-xs text-slate-300">
          {changeRows.map(row=><li key={row.id}>
            <strong className="text-slate-100">{row.name}:</strong> {row.changes.join(' · ')}
          </li>)}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="daw-bevel-btn rounded px-2 py-1" onClick={()=>dawAudioEngine.togglePlay()}>{playing?'Pauzeer':'Speel af'}</button>
          <button type="button" aria-pressed={preview} className="daw-bevel-btn rounded px-2 py-1" onClick={toggle}>{preview?'A · Origineel':'B · Beluister voorstel'}</button>
          <button type="button" className="rounded bg-cyan-300 px-2 py-1 text-slate-950" onClick={accept}>Accepteren</button>
          <button type="button" onClick={()=>{dawAudioEngine.auditionMixer();setPreview(false);setReview(undefined);}}>Verwerpen</button>
        </div>
      </div>}
      <form className="flex gap-2" onSubmit={e=>{e.preventDefault();requestMix(text);}}>
        <input aria-label="Beschrijf je mixdoel" className="min-w-0 flex-1 rounded border border-white/20 bg-slate-950 px-2 py-2 text-sm" value={text} maxLength={240} placeholder="Bijvoorbeeld: zet de vocal vooraan" onChange={e=>setText(e.target.value)}/>
        <button type="submit" className="daw-bevel-btn rounded px-2 py-1" disabled={busy||!text.trim()}>Maak voorstel</button>
      </form>
    </section>
  </div>;
}
