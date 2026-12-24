import {useEffect,useRef,useState} from 'react';
import {defaultKey,names,type Key} from '../../vocal/pitch/model';
import {analyzeProject,automatic,fingerprint,type Evidence} from '../../audio/projectKey/project';
import './projectKey.css';
type Props={keyValue?:Key;evidence:Evidence;resolve:(id:string)=>Promise<AudioBuffer|undefined>;busy:boolean;onChange:(key:Key,manual:boolean)=>void};
export function ProjectKeyControl({keyValue,evidence,resolve,busy,onChange}:Props){
 const fp=fingerprint(evidence),auto=automatic(keyValue);
 const [analyzing,setAnalyzing]=useState(false),[error,setError]=useState(''),[revision,rerun]=useState(0);
 const [root,setRoot]=useState(0),[scale,setScale]=useState<'major'|'minor'>('major');
 const dialog=useRef<HTMLDialogElement>(null),button=useRef<HTMLButtonElement>(null);
 const latest=useRef({keyValue,evidence,resolve,onChange});latest.current={keyValue,evidence,resolve,onChange};
 useEffect(()=>{
  if(!auto||busy){setAnalyzing(false);return;}
  if(latest.current.keyValue?.analysis?.fingerprint===fp)return;
  const current=latest.current;
  if(!current.keyValue&&!current.evidence.sources.length&&!current.evidence.midi.some(v=>v>0)&&revision===0)return;
  const controller=new AbortController();
  setError('');
  const timer=setTimeout(()=>{
   const {evidence,resolve}=latest.current;
   setAnalyzing(true);
   void analyzeProject(evidence,resolve,controller.signal).then(result=>{
    if(!controller.signal.aborted&&automatic(latest.current.keyValue)&&fingerprint(latest.current.evidence)===fp)
      latest.current.onChange(result,false);
   }).catch(e=>{if(!controller.signal.aborted)setError(String(e.message??e));}).finally(()=>{if(!controller.signal.aborted)setAnalyzing(false);});
  },850);
  return()=>{clearTimeout(timer);controller.abort();setAnalyzing(false);};
 },[fp,auto,busy,revision]);
 const display=keyValue&&keyValue.mode!=='chromatic'?(names[keyValue.root]+(keyValue.mode==='minor'?' min':keyValue.mode==='major'?' maj':' custom')):'—';
 const source=!auto?'Manual · locked':analyzing?'Analyzing local sources…':error?'Analysis unavailable':keyValue?.analysis?.confidence?('Estimate · '+keyValue.analysis.confidence+'% score'):keyValue?.analysis?'Unknown · insufficient tonal evidence':'Unknown';
 return <>
 <button className="jd-project-key" type="button" ref={button} aria-label="Project key" aria-haspopup="dialog" title={source} onClick={()=>{
  setRoot(keyValue?.root??0);setScale(keyValue?.mode==='minor'?'minor':'major');dialog.current?.showModal();
 }}>
   <small>KEY</small><strong>{analyzing?'…':display}</strong><span>{!auto?'Manual':keyValue?.analysis?.confidence?keyValue.analysis.confidence+'%':analyzing?'Scan':'Auto'}</span>
 </button>
 <dialog ref={dialog} className="jd-key-dialog" aria-label="Project key settings" onClose={()=>button.current?.focus()} onClick={e=>{if(e.target===dialog.current)dialog.current?.close();}}>
   <div className="jd-key-panel">
    <header><h2>Project key</h2><button type="button" onClick={()=>dialog.current?.close()} aria-label="Close project key settings">×</button></header>
    <p role="status">{source}{keyValue?.analysis?.missing?'; '+keyValue.analysis.missing+' source(s) not examined':''}</p>
    <p>Estimated from local audio and pitched MIDI, not a guaranteed musical key. Silent, percussion or ambiguous material stays unknown.</p>
    <div className="jd-key-selects"><label>Root<select aria-label="Key root" value={root} onChange={e=>setRoot(+e.target.value)}>{names.map((n,i)=><option value={i} key={i}>{n}</option>)}</select></label>
    <label>Scale<select aria-label="Key scale" value={scale} onChange={e=>setScale(e.target.value as 'major'|'minor')}><option value="major">Major</option><option value="minor">Minor</option></select></label></div>
    <button type="button" onClick={()=>{onChange({...defaultKey,root,mode:scale,source:'Manual',locked:true},true);dialog.current?.close();}}>Set manual key</button>
    <button type="button" disabled={busy} onClick={()=>{onChange({...defaultKey,source:'Project analysis'},false);rerun(v=>v+1);}}>Use automatic analysis</button>
    {busy&&<p>Analysis waits until recording/playback stops.</p>}
    {error&&<p role="alert">{error}</p>}
   </div>
 </dialog>
 </>;
}
