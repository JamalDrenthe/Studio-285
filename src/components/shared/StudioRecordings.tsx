import { useEffect, useRef, useState } from 'react';
import { Radio } from 'lucide-react';

const maxBytes = 16 * 1024 * 1024;
const maxMs = 5 * 60 * 1000;
const button = 'rounded border border-white/15 px-2 py-1 text-slate-200 hover:bg-white/10 disabled:opacity-40';
const wantsCloud = import.meta.env.VITE_STUDIO_RECORDINGS_BUCKET === 'jd-studio-285.firebasestorage.app';
type Backend = typeof import('../../firebase/studioRecordings');
type Auth = typeof import('../../firebase/studioCloud');
type Clip = {url:string; filename:string; blob:Blob; owner?:string};
const extension = (type:string) => type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';

export function StudioRecordings() {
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
      setUser(currentUser.current); setRows([]); setNext(undefined);
      setClip(before=>before?.owner && before.owner!==u?.uid ? null : before);
      if(u) void api.storage.listRecordings().then(result=>{
        if(currentUser.current===u.uid){setRows(result.ids);setNext(result.next);}
      }).catch(()=>{if(currentUser.current===u.uid) setMessage('Could not load cloud recordings.');});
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
        if(failed || !size || token!==generation.current) return;
        const blob = new Blob(data,{type:recorder.mimeType || type});
        setClip({blob,url:URL.createObjectURL(blob),filename:`studio-recording.${extension(blob.type)}`});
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
    if(wantsCloud && !api) {
      try {const [storage,auth]=await Promise.all([import('../../firebase/studioRecordings'),import('../../firebase/studioCloud')]);setApi({storage,auth});}
      catch {setMessage('Cloud storage could not start. You can still download locally.');}
    }
  }
  async function cloudAction(action:(storage:Backend,account:string)=>Promise<void>) {
    if(!api || !user || busy) return;
    setBusy(true);setMessage('');
    try {await action(api.storage,user);}
    catch {if(currentUser.current===user) setMessage('Cloud action failed. Any local take is unchanged.');}
    finally {setBusy(false);}
  }
  async function refresh(storage:Backend,account:string,more?:string) {
    const result=await storage.listRecordings(more);
    if(currentUser.current===account){setRows(prev=>more?[...prev,...result.ids]:result.ids);setNext(result.next);}
  }

  return <>
    <button className="daw-bevel-btn w-7 h-7 rounded flex items-center justify-center cursor-pointer text-red-400" type="button" aria-label="Record microphone" onClick={()=>void open()}>
      <Radio className="w-3.5 h-3.5" />
    </button>
    <dialog ref={dialog} onClose={close} onCancel={close} aria-labelledby="recordings-title" onKeyDown={e=>e.stopPropagation()}
      className="m-auto max-h-[85dvh] w-[min(94vw,36rem)] rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <div className="flex items-center justify-between"><h2 id="recordings-title" className="text-lg font-semibold">Recordings</h2>
      <form method="dialog"><button className={button}>Close</button></form></div>
      <p className="my-3">Microphone only, up to 5 minutes per take. Download the take before leaving this page. Nothing uploads automatically.</p>
      <button className={button} disabled={starting || busy} onClick={()=>{if(recording) stop(); else if(!clip || window.confirm('Replace this local take?')) void start();}}>
        {recording?'Stop recording':starting?'Waiting for microphone':'Start recording'}
      </button>
      {clip && !recording && <div className="my-3 flex flex-wrap gap-2">
        <audio controls src={clip.url} className="w-full" aria-label="Recording preview"/>
        <a className={button} href={clip.url} download={clip.filename}>Download recording</a>
        {user && <button className={button} disabled={busy} onClick={()=>void cloudAction(async(storage,account)=>{
          await storage.uploadRecording(clip.blob);
          if(currentUser.current===account) setMessage('Recording saved privately.');
          await refresh(storage,account);
        })}>Save to Firebase</button>}
      </div>}
      {!wantsCloud && <p className="my-3 text-slate-400">Cloud recording storage is not enabled. Local recording and downloads are available.</p>}
      {api && !user && <button className={button+' mt-3'} onClick={()=>void api.auth.signInStudio().catch(()=>setMessage('Google sign-in did not finish.'))}>Sign in to save privately</button>}
      {api && user && <div className="my-3 space-y-2">
        <button className={button} disabled={busy} onClick={()=>void cloudAction((s,u)=>refresh(s,u))}>Refresh cloud recordings</button>
        <ul className="max-h-44 overflow-auto space-y-2">{rows.map(id=><li key={id} className="flex flex-wrap gap-2">
          <span>{new Date(9999999999999-Number(id.slice(0,13))).toLocaleString()}</span>
          <button className={button} disabled={busy} onClick={()=>void cloudAction(async(s,u)=>{
            if(clip && !window.confirm('Replace this local take?')) return;
            const blob=await s.retrieveRecording(id);
            if(currentUser.current===u) setClip({blob,url:URL.createObjectURL(blob),filename:`studio-recording.${id.split('.').at(-1)}`,owner:u});
          })}>Load</button>
          <button className={button} disabled={busy} onClick={()=>{if(window.confirm('Permanently delete this saved recording?')) void cloudAction(async(s,u)=>{await s.removeRecording(id);await refresh(s,u);});}}>Delete</button>
        </li>)}</ul>
        {next && <button className={button} disabled={busy} onClick={()=>void cloudAction((s,u)=>refresh(s,u,next))}>More recordings</button>}
      </div>}
      <p role="status" className="my-2">{message}</p>
    </dialog>
  </>;
}
