import {useRef,useState} from 'react';
import {geminiAccount} from './personalGemini';

export function GeminiKeySettings({configured,onChange}:{configured:boolean|null;onChange:(ready:boolean)=>void}){
  const field=useRef<HTMLInputElement>(null);
  const [paid,setPaid]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  async function save(){
    const key=field.current?.value.trim();
    if(!key||!paid||busy)return;
    if(field.current)field.current.value='';
    setBusy(true);setMessage('');
    try{const r=await geminiAccount('PUT',{key,paid:true});onChange(r.configured===true);setPaid(false);setMessage('Sleutel versleuteld opgeslagen. Google controleert hem bij je eerste aanvraag.');}
    catch(e){setMessage(e instanceof Error?e.message:'Opslaan is niet bevestigd.');}finally{setBusy(false);}
  }
  async function remove(){
    if(busy)return;
    if(field.current)field.current.value='';
    setBusy(true);setMessage('');
    try{await geminiAccount('DELETE');onChange(false);setPaid(false);setMessage('De sleutel is uit Studio 285 verwijderd. Bij Google blijft hij geldig totdat je hem daar intrekt.');}
    catch(e){setMessage(e instanceof Error?e.message:'Verwijderen is niet bevestigd.');}finally{setBusy(false);}
  }
  return <section className="my-3 rounded border border-white/15 p-3 text-xs">
    <h3 className="font-semibold">Eigen Gemini sleutel {configured===true&&<span className="ml-1 text-cyan-200">· Opgeslagen</span>}</h3>
    <p className="my-2 text-slate-300">Gebruik een sleutel uit Google AI Studio met actieve facturering. Chat en AI Mix gebruiken Gemini 4 Neon op jouw Google rekening. Sla hier je sleutel op, niet in de chat.</p>
    <form onSubmit={e=>{e.preventDefault();void save();}}>
      <label className="block" htmlFor="personal-gemini-key">{configured?'Sleutel vervangen':'Gemini API sleutel'}</label>
      <input id="personal-gemini-key" ref={field} type="password" autoComplete="new-password" spellCheck={false} autoCapitalize="none" maxLength={224}
        className="my-1 w-full rounded border border-white/20 bg-slate-950 px-2 py-2" required disabled={busy}/>
      <label className="my-2 flex items-center gap-2"><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)} disabled={busy}/>Facturering staat aan voor deze sleutel.</label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="daw-bevel-btn rounded px-2 py-1" disabled={busy||!paid}>Gemini sleutel opslaan</button>
        {configured!==false&&<button type="button" className="rounded px-2 py-1" disabled={busy} onClick={()=>void remove()}>Sleutel verwijderen</button>}
      </div>
    </form>
    {message&&<p role="status" className="mt-2">{message}</p>}
  </section>;
}
