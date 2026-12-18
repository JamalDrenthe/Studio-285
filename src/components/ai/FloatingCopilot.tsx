import {useEffect,useRef,useState} from 'react';
import {MessageCircle,Send,Settings2,X} from 'lucide-react';
import {watchStudioUser} from '../../firebase/studioCloud';
import {GeminiKeySettings} from './GeminiKeySettings';
import {geminiAccount} from './personalGemini';
import {useDawStore} from '../../store/useDawStore';
import {startAiMix} from './copilotEvents';
import './floatingCopilot.css';

type Message={role:'user'|'assistant';text:string};
type Turn={question:string;answer:string};
const isKey=/\b(?:AQ\.[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35})/;
export function FloatingCopilot({view}:{view:'Production'|'Vocal Studio'}){
  const [open,setOpen]=useState(false),[settings,setSettings]=useState(false);
  const [text,setText]=useState(''),[messages,setMessages]=useState<Message[]>([]);
  const [configured,setConfigured]=useState<boolean|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [uid,setUid]=useState<string|null|undefined>(undefined);
  const account=useRef<string|null|undefined>(undefined);
  const button=useRef<HTMLButtonElement>(null),input=useRef<HTMLTextAreaElement>(null),title=useRef<HTMLHeadingElement>(null);
  const dock=useRef<HTMLDivElement>(null);
  const log=useRef<HTMLDivElement>(null),pending=useRef<AbortController|null>(null);
  const recent=useRef<Turn[]>([]);
  const previousOverflow=useRef(false);
  useEffect(()=>watchStudioUser(user=>{
    const next=user?.uid??null;
    if(account.current===next)return;
    account.current=next;
    pending.current?.abort();pending.current=null;recent.current=[];
    setUid(next);setMessages([]);setText('');setError('');setBusy(false);setConfigured(null);
  }),[]);
  useEffect(()=>{
    const show=(event:Event)=>{
      setSettings((event as CustomEvent<{settings?:boolean}>).detail?.settings===true);
      setOpen(true);
    };
    window.addEventListener('jd-studio:open-chat',show);
    return ()=>{window.removeEventListener('jd-studio:open-chat',show);pending.current?.abort();};
  },[]);
  useEffect(()=>{
    if(!open)return;
    if(matchMedia('(pointer: fine)').matches)input.current?.focus();else title.current?.focus();
  },[open]);
  useEffect(()=>{
    const vv=window.visualViewport, el=dock.current;
    if(!open||!vv||!el)return;
    const update=()=>{
      if(vv.scale!==1){el.style.removeProperty('--chat-keyboard');el.style.removeProperty('--chat-viewport');return;}
      el.style.setProperty('--chat-keyboard',Math.max(0,window.innerHeight-vv.height-vv.offsetTop)+'px');
      el.style.setProperty('--chat-viewport',vv.height+'px');
    };
    update();
    vv.addEventListener('resize',update);vv.addEventListener('scroll',update);
    return ()=>{vv.removeEventListener('resize',update);vv.removeEventListener('scroll',update);
      el.style.removeProperty('--chat-keyboard');el.style.removeProperty('--chat-viewport');};
  },[open]);
  useEffect(()=>{
    if(!open||!uid)return;
    const controller=new AbortController();
    void geminiAccount('GET',undefined,controller.signal).then(result=>{
      if(!controller.signal.aborted)setConfigured(result.configured===true);
    }).catch(()=>{});
    return ()=>controller.abort();
  },[open,uid]);
  useEffect(()=>{
    if(open&&log.current&&(!previousOverflow.current||busy))log.current.scrollTop=log.current.scrollHeight;
  },[open,messages,busy,settings]);

  function close(){setOpen(false);button.current?.focus();}
  async function send(){
    const question=text.trim();
    if(!question||pending.current)return;
    if(isKey.test(question)){setText('');setSettings(true);setError('Voer een sleutel uitsluitend in via Gemini instellingen.');return;}
    const canonical=question.toLowerCase().replace(/[.!?]+$/, '').trim();
    const nav:Record<string,'mixer'|'playlist'|'channelRack'|'pianoRoll'>={'open mixer':'mixer','open playlist':'playlist','open channel rack':'channelRack','open piano roll':'pianoRoll'};
    const target=Object.hasOwn(nav,canonical)?nav[canonical]:undefined;
    if(target&&view==='Production'){
      useDawStore.getState().setActiveView(target);
      setText('');setError('');
      setMessages(old=>[...old.slice(-28),{role:'user',text:question},{role:'assistant',text:'Geopend.'}]);
      return;
    }
    const local=canonical==='auto mix lokaal'||canonical==='mix lokaal';
    const wantsMix=local||/^(?:ai mix|start ai mix|maak (?:een )?mixvoorstel|mix mijn)\b/.test(canonical);
    if(wantsMix){
      if(view==='Production'){
        setText('');setError('');setOpen(false);startAiMix(question,local);return;
      }
      setText('');setError('');
      setMessages(old=>[...old.slice(-28),{role:'user',text:question},{role:'assistant',text:'AI Mix (lokaal en met Gemini Neon) start je in Productie → Mixer via de knop "AI MIX CO PILOT". Open het menu rechtsboven om naar Productie te schakelen.'}]);
      return;
    }
    if(/waar (?:zit|vind ik) (?:de )?(?:ai mix|mixer|jd tune x|tune x)\b/.test(canonical)){
      const answer=canonical.includes('tune')
        ?'JD Tune X open je in Vocal Studio via de plug-incatalogus of het spoorrack van je vocalspoor.'
        :'In Productie open je de Mixer via de bovenbalk; daar staat de knop "AI MIX CO PILOT" voor zowel lokale Auto Mix als Gemini Neon voorstellen.';
      setText('');setError('');
      setMessages(old=>[...old.slice(-28),{role:'user',text:question},{role:'assistant',text:answer}]);
      return;
    }
    if(configured!==true){setSettings(true);setError(uid?'Verbind eerst je eigen Gemini sleutel.':'Log eerst in bij Studio 285 om Gemini te verbinden.');return;}
    const who=account.current;
    const controller=new AbortController();pending.current=controller;
    setText('');setBusy(true);setError('');previousOverflow.current=false;
    setMessages(old=>[...old.slice(-29),{role:'user',text:question}]);
    try{
      const history=recent.current;
      const r=await geminiAccount('POST',{message:question,...(history.length?{recent:history}:{})},controller.signal);
      if(controller.signal.aborted||account.current!==who||!r.text)return;
      const reply=r.text;
      recent.current=[...history.slice(-2),{question,answer:reply.slice(0,1200)}];
      setMessages(old=>[...old.slice(-29),{role:'assistant',text:reply}]);
    }catch(e){if(!controller.signal.aborted&&account.current===who){setError(e instanceof Error?e.message:'Geen antwoord ontvangen.');setText(current=>current||question);}}
    finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
  }

  return <div className="studio-chat-dock" ref={dock} onKeyDown={e=>e.stopPropagation()}>
    {open&&<section aria-label="Studio Co-Pilot chat" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close();}}}
      className="studio-chat-surface" id="studio-floating-chat">
      <header className="studio-chat-header">
        <div className="studio-chat-identity"><MessageCircle size={18} aria-hidden="true"/><div><h2 tabIndex={-1} ref={title}>Studio Co-Pilot</h2><p>{view}{configured?' · Gemini Neon':''}</p></div></div>
        <div className="studio-chat-controls">
          <button type="button" aria-label="Gemini instellingen" title="Gemini instellingen" aria-pressed={settings}
            onClick={()=>setSettings(v=>!v)}><Settings2 size={18} aria-hidden="true"/></button>
          <button type="button" aria-label="Sluit Co-Pilot chat" title="Sluiten" onClick={close}><X size={20} aria-hidden="true"/></button>
        </div>
      </header>
      {settings?
        <div className="studio-chat-scroll">
          {uid?<GeminiKeySettings configured={configured} onChange={setConfigured}/>:<p className="studio-chat-empty">Log in via het Studio menu om je eigen Gemini sleutel op te slaan.</p>}
        </div>:
        <div role="log" aria-label="Gesprek" className="studio-chat-scroll" ref={log}
          onScroll={e=>{const el=e.currentTarget;previousOverflow.current=el.scrollHeight-el.scrollTop-el.clientHeight>50;}}>
          {!messages.length&&<div className="studio-chat-empty"><h3>Waar werk je aan?</h3>
            <p>Vraag iets over opnemen, produceren of mixen. De chat verandert niets aan je project.</p>
            {configured!==true&&<button type="button" className="studio-chat-connect" onClick={()=>setSettings(true)}>Verbind Gemini</button>}
          </div>}
          {messages.map((m,i)=><div className={'studio-chat-message is-'+m.role} key={i}>
            <span className="studio-chat-author">{m.role==='user'?'Jij':'Co-Pilot'}</span><p>{m.text}</p>
          </div>)}
          {busy&&<p role="status" className="studio-chat-thinking">Co-Pilot denkt na…</p>}
        </div>
      }
      {error&&<p role="alert" className="studio-chat-error">{error}</p>}
      {!settings&&<form className="studio-chat-compose" onSubmit={e=>{e.preventDefault();void send();}}>
        <textarea value={text} ref={input} rows={2} maxLength={480} aria-label="Vraag de Studio Co-Pilot" placeholder="Stel je vraag…"
          onChange={e=>setText(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/>
        <button type="submit" title="Versturen" aria-label="Versturen" disabled={busy||!text.trim()}><Send size={18} aria-hidden="true"/></button>
      </form>}
    </section>}
    <button ref={button} type="button" className="studio-chat-launcher" aria-expanded={open} aria-controls={open?'studio-floating-chat':undefined}
      aria-label={open?'Minimaliseer Co-Pilot chat':'Open Co-Pilot chat'} onClick={()=>open?close():setOpen(true)}>
      {open?<X size={20} aria-hidden="true"/>:<MessageCircle size={21} aria-hidden="true"/>}<span>Co-Pilot</span>
    </button>
  </div>;
}
