import { useEffect, useRef, useState } from 'react';
import { LibraryBig } from 'lucide-react';

const maxBytes = 16 * 1024 * 1024;
const maxMs = 5 * 60 * 1000;
const button = 'rounded border border-white/15 px-2 py-1 text-slate-200 hover:bg-white/10 disabled:opacity-40';
type Backend = typeof import('../../firebase/studioRecordings');
type Auth = typeof import('../../firebase/studioCloud');
type Clip = {url:string; filename:string; blob:Blob; owner?:string};
const extension = (type:string) => type.includes('wav') ? 'wav' : type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';

export function StudioRecordings({ menuItem = false }: { menuItem?: boolean } = {}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const rec = useRef<MediaRecorder|null>(null);
  const mic = useRef<MediaStream|null>(null);
  const timer = useRef<number|null>(null);
  const generation = useRef(0);
  const [recording,setRecording] = useState(false);
  const [starting,setStarting] = useState(false);
  const [clip,setClip] = useState<Clip|null>(null);
  const [message,setMessage] = useState('');
  const [api,setApi] = useState<{storage:Backend;auth:Auth}|null>(null);
  const [user,setUser] = useState<string|null>(null);
  const currentUser = useRef<string|null>(null);
  const [rows,setRows] = useState<string[]>([]);
  const [next,setNext] = useState<string|undefined>();
  const [busy,setBusy] = useState(false);
  const [canSave,setCanSave] = useState(false);
  const [ownsAudio,setOwnsAudio] = useState(false);
  const trustedFile = useRef<HTMLInputElement>(null);
  useEffect(()=>setOwnsAudio(false),[clip,user]);

  useEffect(()=>()=>{ if (clip) URL.revokeObjectURL(clip.url); },[clip]);
  function release() {
    if(timer.current!==null) window.clearTimeout(timer.current);
    timer.current=null;
    mic.current?.getTracks().forEach(t=>t.stop());
    mic.current=null;
  }
  useEffect(()=>()=>{ generation.current++; release(); },[]);
  useEffect(()=>{
    if(!api) return;
    return api.auth.watchStudioUser(u=>{
      currentUser.current=u?.uid ?? null;
      setUser(currentUser.current); setRows([]); setNext(undefined); setCanSave(false); setMessage('');
      setClip(before=>before?.owner && before.owner!==u?.uid ? null : before);
      if(u) void api.storage.listRecordings(u.uid).then(result=>{
        if(currentUser.current===u.uid){setRows(result.ids);setNext(result.next);setCanSave(result.canUpload !== false);}
      }).catch(error=>{if(currentUser.current===u.uid) setMessage(error instanceof Error ? error.message : 'Could not load private cloud audio.');});
    });
  },[api]);

  function stop() {
    if(rec.current?.state==='recording') {
      rec.current.stop();
      release();
    }
  }
  function close() {
    if(rec.current?.state==='recording') stop();
    else if(starting) { generation.current++; release(); setStarting(false); }
  }
  async function start() {
    if(starting || rec.current || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==='undefined') {
      setMessage('Microphone recording is not available in this browser.');
      return;
    }
    const token = ++generation.current;
    const recordOwner=currentUser.current;
    setStarting(true); setMessage('');
    try {
      const type = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(x=>MediaRecorder.isTypeSupported(x));
      if(!type) throw new Error('Unsupported recording format.');
      const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
      if(token!==generation.current){stream.getTracks().forEach(t=>t.stop());return;}
      mic.current = stream;
      const recorder = new MediaRecorder(stream,{mimeType:type,audioBitsPerSecond:128000});
      rec.current=recorder;
      const data: Blob[] = [];
      let size=0, failed=false;
      recorder.ondataavailable=event=>{
        if(!event.data.size) return;
        size+=event.data.size;
        if(size<=maxBytes) data.push(event.data);
        else {failed=true;setMessage('This recording exceeded 16 MiB.');stop();}
      };
      recorder.onerror=()=>{failed=true;setMessage('Recording stopped because the microphone could not be read.');stop();};
      recorder.onstop=()=>{
        rec.current=null; release(); setRecording(false);
        if(failed || !size || token!==generation.current || (recordOwner && currentUser.current!==recordOwner)) return;
        const blob = new Blob(data,{type:recorder.mimeType || type});
        setClip({blob,url:URL.createObjectURL(blob),filename:`studio-recording.${extension(blob.type)}`,owner:recordOwner??undefined});
        setMessage('Recording is ready. It has not been uploaded.');
      };
      recorder.start(500);
      timer.current=window.setTimeout(stop,maxMs);
      setRecording(true);
    } catch {
      if(token===generation.current){rec.current=null;release();setMessage('Could not start recording. Check microphone permissions and your input device.');}
    } finally { if(token===generation.current) setStarting(false); }
  }
  async function open() {
    dialog.current?.showModal();
    if(!api) {
      try {const [storage,auth]=await Promise.all([import('../../firebase/studioRecordings'),import('../../firebase/studioCloud')]);setApi({storage,auth});}
      catch {setMessage('Cloud storage could not start. You can still download locally.');}
    }
  }
  async function cloudAction(action:(storage:Backend,account:string)=>Promise<void>) {
    if(!api || !user || busy) return;
    setBusy(true);setMessage('');
    try {await action(api.storage,user);}
    catch(error) {if(currentUser.current===user) setMessage(error instanceof Error ? error.message : 'Cloud action failed. Any local take is unchanged.');}
    finally {setBusy(false);}
  }
  async function refresh(storage:Backend,account:string,more?:string) {
    const result=await storage.listRecordings(account,more);
    if(currentUser.current===account){setRows(prev=>more?[...new Set([...prev,...result.ids])]:result.ids);setNext(result.next);setCanSave(result.canUpload !== false);}
  }

  return <>
    <button className={menuItem ? undefined : "daw-bevel-btn flex size-7 items-center justify-center rounded-md text-slate-300 focus-visible:outline-2 focus-visible:outline-cyan-300"} type="button" aria-label="Open private audio" title="Private audio" onClick={()=>void open()}>
      <LibraryBig className="size-3.5" aria-hidden="true" />{menuItem && "Private audio"}
    </button>
    <dialog ref={dialog} onClose={close} onCancel={close} aria-labelledby="recordings-title" onKeyDown={e=>e.stopPropagation()}
      className="m-auto max-h-[85dvh] w-[min(94vw,36rem)] rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <div className="flex items-center justify-between"><h2 id="recordings-title" className="text-lg font-semibold">Private audio</h2>
      <form method="dialog"><button className={button}>Close</button></form></div>
      <p className="my-3">Record up to 5 minutes or import your own audio file up to 16 MiB. Nothing uploads automatically. Splice sounds stay out of this library.</p>
      <button className={button} disabled={starting || busy} onClick={()=>{if(recording) stop(); else if(!clip || window.confirm('Replace this local take?')) void start();}}>
        {recording?'Stop recording':starting?'Waiting for microphone':'Start recording'}
      </button>
      <button className={button+' ml-2'} disabled={starting||busy||recording} onClick={()=>trustedFile.current?.click()}>Import own audio</button>
      <input ref={trustedFile} hidden type="file" accept=".wav,.webm,.ogg,.m4a,.mp4" onChange={event=>{
        const file=event.target.files?.[0];event.target.value='';
        if(!file || (clip && !window.confirm('Replace this local take?'))) return;
        const ext=file.name.split('.').at(-1)?.toLowerCase();
        const allowed:{[ext:string]:string}={wav:'audio/wav',webm:'audio/webm',ogg:'audio/ogg',m4a:'audio/mp4',mp4:'audio/mp4'};
        const type=ext?allowed[ext]:undefined;
        if(!type || !file.size || file.size>maxBytes){setMessage('Use WAV, WebM, Ogg or M4A, up to 16 MiB.');return;}
        const blob=new Blob([file],{type});
        setClip({blob,url:URL.createObjectURL(blob),filename:'studio-recording.'+extension(type),owner:currentUser.current??undefined});
        setMessage('Local preview loaded. No audio has been uploaded.');
      }}/>
      {clip && !recording && <div className="my-3 flex flex-wrap gap-2">
        <audio controls src={clip.url} className="w-full" aria-label="Recording preview"/>
        <a className={button} href={clip.url} download={clip.filename}>Download recording</a>
        {user && canSave && <><label className="flex items-center gap-2"><input type="checkbox" checked={ownsAudio} onChange={e=>setOwnsAudio(e.target.checked)}/>This is my recording or audio I may store privately. It is not a Splice sample.</label>
        <button className={button} disabled={busy||!ownsAudio} onClick={()=>void cloudAction(async(storage,account)=>{
          if(clip.owner && clip.owner!==account)return;
          await storage.uploadRecording(account,clip.blob);
          if(currentUser.current===account) setMessage('Recording saved privately.');
          await refresh(storage,account);
        })}>Save privately online</button></>}
      </div>}
      {api && !user && <button className={button+' mt-3'} onClick={()=>void api.auth.signInStudio().catch(()=>setMessage('Google sign-in did not finish.'))}>Sign in to save privately</button>}
      {api && user && <div className="my-3 space-y-2">
        <button className={button} disabled={busy} onClick={()=>void cloudAction((s,u)=>refresh(s,u))}>Refresh cloud recordings</button>
        <ul className="max-h-44 overflow-auto space-y-2">{rows.map(id=><li key={id} className="flex flex-wrap gap-2">
          <span>{new Date(9999999999999-Number(id.slice(0,13))).toLocaleString()}</span>
          <button className={button} disabled={busy} onClick={()=>void cloudAction(async(s,u)=>{
            if(clip && !window.confirm('Replace this local take?')) return;
            const blob=await s.retrieveRecording(u,id);
            if(currentUser.current===u) setClip({blob,url:URL.createObjectURL(blob),filename:`studio-recording.${id.split('.').at(-1)}`,owner:u});
          })}>Load</button>
          <button className={button} disabled={busy} onClick={()=>{if(window.confirm('Permanently delete this saved recording?')) void cloudAction(async(s,u)=>{await s.removeRecording(u,id);if(currentUser.current===u)setMessage('Cloud deletion confirmed.');await refresh(s,u);});}}>Delete</button>
        </li>)}</ul>
        {next && <button className={button} disabled={busy} onClick={()=>void cloudAction((s,u)=>refresh(s,u,next))}>More recordings</button>}
      </div>}
      <p role="status" className="my-2">{message}</p>
    </dialog>
  </>;
}
