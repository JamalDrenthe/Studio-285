import {GeminiKeySettings} from './GeminiKeySettings';
import {geminiAccount} from './personalGemini';
import {encodeMixExcerpt} from '../../utils/aiMixExcerpt';
import { useEffect,useRef,useState } from 'react';
import { X,SlidersHorizontal } from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { studioMixToken } from '../../firebase/studioCloud';
import { useDawStore } from '../../store/useDawStore';
import { applyMixPlan,localMixPlan,mixPlan,type MixPlan } from '../../utils/aiMixPlan';
import type { MixerChannel } from '../../types/daw';

type Entry={text:string;user?:boolean};
type Review={plan:MixPlan;before:MixerChannel[];after:MixerChannel[];project:string|null;clips:unknown;tracks:unknown};
const same=(r:Review)=>{const s=useDawStore.getState();return s.activeProjectId===r.project&&s.mixerChannels===r.before&&s.playlistClips===r.clips&&s.playlistTracks===r.tracks;};
export function startAiMix(){
  useDawStore.getState().setActiveModal('copilot');
  window.dispatchEvent(new Event('jd-studio:prepare-mix'));
}
const isMicProblem=/microfoon|microphone|input|opnem|record/i;
export function MixCopilot({vocal}:{vocal:()=>void}) {
  const open=useDawStore(s=>s.activeModal==='copilot');
  const playing=useDawStore(s=>s.isPlaying);
  const currentMix=useDawStore(s=>s.mixerChannels);
  const title=useRef<HTMLHeadingElement>(null);
  const dialog=useRef<HTMLElement>(null);
  const opener=useRef<HTMLElement|null>(null);
  const [entries,setEntries]=useState<Entry[]>([]);
  const [configured,setConfigured]=useState<boolean|null>(null);
  const [chatBusy,setChatBusy]=useState(false);
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  const [listen,setListen]=useState(false);
  const [measure,setMeasure]=useState('1');
  const [review,setReview]=useState<Review>();
  const [accepted,setAccepted]=useState<Review>();
  const [preview,setPreview]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef<AbortController|null>(null);
  const cloudTurns=useRef<{question:string;answer:string}[]>([]);
  const say=(text:string,user=false)=>setEntries(x=>[...x.slice(-19),{text,user}]);
  useEffect(()=>{
    if(!open)return;
    opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    title.current?.focus();
    const statusRequest=new AbortController();
    setConfigured(null);
    void geminiAccount('GET',undefined,statusRequest.signal).then(result=>{if(!statusRequest.signal.aborted)setConfigured(result.configured===true);}).catch(()=>{});
    setMeasure(String(Math.max(1,Math.floor(useDawStore.getState().currentBar))));
    return ()=>{
      statusRequest.abort();setChatBusy(false);cloudTurns.current=[];
      pending.current?.abort();pending.current=null;
      dawAudioEngine.auditionMixer();
      setBusy(false);setReview(undefined);setPreview(false);setError('');setListen(false);setText('');setEntries([]);
      opener.current?.focus();
    };
  },[open]);
  const prepareRef=useRef<(goal:string,allowExcerpt?:boolean)=>Promise<void>>(async()=>{});
  useEffect(()=>{
    const request=()=>void prepareRef.current('Maak een gebalanceerde mix die de bestaande productie respecteert.',false);
    window.addEventListener('jd-studio:prepare-mix',request);
    return ()=>window.removeEventListener('jd-studio:prepare-mix',request);
  },[]);
  function close(){useDawStore.getState().setActiveModal(null);}
  async function prepare(goal:string,allowExcerpt=listen,local=false) {
    if(pending.current)return;
    const controller=new AbortController();pending.current=controller;
    setError('');setBusy(true);setReview(undefined);setPreview(false);dawAudioEngine.auditionMixer();
    const s=useDawStore.getState();
    try {
      await dawAudioEngine.init().resume();
      await dawAudioEngine.prepareMixSources(s,controller.signal);
      if(controller.signal.aborted)return;
      const channels=dawAudioEngine.measureMix(s);
      if(!channels.length)throw Error('Geen meetbare audiosporen. Open een project met geladen audioclips en probeer opnieuw.');
      if(local){
        const plan=localMixPlan(channels);
        const draft={plan,before:s.mixerChannels,after:applyMixPlan(s.mixerChannels,plan),project:s.activeProjectId,clips:s.playlistClips,tracks:s.playlistTracks};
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
      const draft={plan,before:s.mixerChannels,after:applyMixPlan(s.mixerChannels,plan),project:s.activeProjectId,clips:s.playlistClips,tracks:s.playlistTracks};
      if(!same(draft))throw Error('Het project is gewijzigd. Maak een nieuw voorstel.');
      setReview(draft);say(plan.summary);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'AI Mix kon niet starten.');}
    finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
  }
  prepareRef.current=prepare;
  function navigate(view:'playlist'|'mixer'|'channelRack'|'pianoRoll') {
    useDawStore.getState().setActiveView(view);close();
  }
  async function askGemini(value:string) {
    if(pending.current)return;
    const controller=new AbortController();pending.current=controller;setChatBusy(true);
    try{const recent=cloudTurns.current;const r=await geminiAccount('POST',{message:value,...(recent.length?{recent}:{})},controller.signal);
      if(!controller.signal.aborted&&r.text){say(r.text);cloudTurns.current=[...recent.slice(-2),{question:value,answer:r.text.slice(0,1200)}];}}
    catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Gemini is niet beschikbaar.');}
    finally{if(pending.current===controller){pending.current=null;setChatBusy(false);}}
  }
  function ask(value:string) {
    if(!value.trim())return;
    if(/\b(?:AQ\.[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35})/.test(value)){setText('');setError('Gebruik het beveiligde sleutelveld. Een sleutel hoort niet in de chat.');return;}
    say(value,true);setText('');setError('');
    if(/ongedaan|undo/i.test(value)){undo();return;}
    if(/waar|hoe vind|what|where|how.*find/i.test(value)&&/mix/i.test(value)){
      say('Open Mixer en kies AI Mix Co Pilot. Hier kun je ook direct op Maak mixvoorstel drukken.');return;
    }
    if(/open|toon|ga naar/i.test(value)&&/mixer/i.test(value)){navigate('mixer');return;}
    if(/open|toon|ga naar/i.test(value)&&/playlist|tijdlijn/i.test(value)){navigate('playlist');return;}
    if(/open|toon|ga naar/i.test(value)&&/rack/i.test(value)){navigate('channelRack');return;}
    if(/open|toon|ga naar/i.test(value)&&/piano/i.test(value)){navigate('pianoRoll');return;}
    if(/open|toon|ga naar/i.test(value)&&/vocal/i.test(value)){close();vocal();return;}
    if(isMicProblem.test(value)){say('Open Vocal Studio via het studiomenu. Kies daar je microfoon en opname-instellingen.');return;}
    if(/\b(niet|geen|don't|do not)\b/i.test(value)){say('Ik heb niets gewijzigd.');return;}
    if(/\b(auto mix|lokale mix|mix lokaal)\b/i.test(value)){void prepare(value,false,true);return;}
    if(/\b(mix|mixen|mixvoorstel|balanceer|zet|maak|geef|breng|druk|temper|verbeter|kleiner|groter|harder|zachter)\b/i.test(value)&&/mix|vocal|drum|bas|punch|balance|eq|compress|reverb|delay/i.test(value)){
      void prepare(value);return;
    }
    if(configured===true){void askGemini(value);return;}
    say('Voor Gemini chat heb je een eigen sleutel nodig. Mixer, Playlist en Auto Mix lokaal zijn ook zonder sleutel beschikbaar.');
  }
  function toggle() {
    if(!review||!same(review)){setPreview(false);setReview(undefined);dawAudioEngine.auditionMixer();setError('Het project is gewijzigd. Maak een nieuw voorstel.');return;}
    dawAudioEngine.auditionMixer(preview?undefined:review.after);setPreview(!preview);
  }
  function accept() {
    if(!review||!same(review)){setError('Het project is gewijzigd. Maak opnieuw een voorstel.');return;}
    dawAudioEngine.auditionMixer();useDawStore.setState({mixerChannels:review.after});
    setAccepted(review);setReview(undefined);setPreview(false);
    say('Mix toegepast. Je sporen zijn behouden. Met Ongedaan maken zet je de hele mix terug.');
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
        <h2 id="mix-copilot-title" ref={title} tabIndex={-1} className="flex items-center gap-2 font-semibold"><SlidersHorizontal size={17}/> Audio Engineering Co-Pilot</h2>
        <button type="button" aria-label="Sluit Co-Pilot" onClick={close}><X size={20}/></button>
      </header>
      <p className="mb-3 text-xs text-slate-300">Maak een mixvoorstel of open een paneel. Standaard ontvangt Gemini alleen meetwaarden.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" disabled={busy} onClick={()=>void prepare('Maak een gebalanceerde mix die de bestaande productie respecteert.')}>Maak mixvoorstel</button>
        <button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" disabled={busy} onClick={()=>void prepare('Lokale niveaubalans',false,true)}>Auto Mix lokaal</button>
        <button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" onClick={()=>navigate('mixer')}>Open Mixer</button>
        {accepted&&<button type="button" className="daw-bevel-btn rounded px-3 py-2 text-sm" disabled={currentMix!==accepted.after} onClick={undo}>Ongedaan maken</button>}
      </div>
      <GeminiKeySettings configured={configured} onChange={setConfigured}/>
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
      {chatBusy&&<p role="status" className="my-2 text-xs text-cyan-200">Gemini denkt na…</p>}
      {busy&&<p role="status" className="my-2 text-xs text-cyan-200">Gemini maakt een mixvoorstel…</p>}
      {error&&<p role="alert" className="my-2 text-sm text-rose-200">{error}</p>}
      {review&&<div className="mb-3 rounded border border-cyan-400/40 p-3 text-sm">
        <p>{review.plan.edits.length} mixerkanalen in het voorstel. Speel je project af om te vergelijken.</p>
        <ul className="my-2 max-h-24 overflow-auto text-xs text-slate-300">
          {review.plan.edits.map(edit=><li key={edit.id}>
            {review.before.find(c=>c.id===edit.id)?.name}: {edit.level.toFixed(1)} dB fader
            {edit.low||edit.mid||edit.high?` · EQ ${edit.low}/${edit.mid}/${edit.high} dB`:''}
            {edit.ratio>1?` · compressor ${edit.ratio}:1 op ${edit.threshold} dB`:''}
            {edit.reverb>0?' · reverb':''}{edit.delay>0?' · delay':''}
          </li>)}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="daw-bevel-btn rounded px-2 py-1" onClick={()=>dawAudioEngine.togglePlay()}>{playing?'Pauzeer':'Speel af'}</button>
          <button type="button" aria-pressed={preview} className="daw-bevel-btn rounded px-2 py-1" onClick={toggle}>{preview?'A · Origineel':'B · Beluister voorstel'}</button>
          <button type="button" className="rounded bg-cyan-300 px-2 py-1 text-slate-950" onClick={accept}>Accepteren</button>
          <button type="button" onClick={()=>{dawAudioEngine.auditionMixer();setPreview(false);setReview(undefined);}}>Verwerpen</button>
        </div>
      </div>}
      <form className="flex gap-2" onSubmit={e=>{e.preventDefault();ask(text);}}>
        <input aria-label="Vraag de Studio Co-Pilot" className="min-w-0 flex-1 rounded border border-white/20 bg-slate-950 px-2 py-2 text-sm" value={text} maxLength={480} placeholder="Waar vind ik AI Mix? / Zet de vocal vooraan" onChange={e=>setText(e.target.value)}/>
        <button type="submit" className="daw-bevel-btn rounded px-2 py-1" disabled={chatBusy||busy||!text.trim()}>Stuur</button>
      </form>
    </section>
  </div>;
}
