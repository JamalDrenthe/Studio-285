import { useEffect, useMemo, useRef, useState } from 'react';
import { indexSpliceSamples, type SpliceSample } from '../../utils/spliceSamples';

const button = 'rounded border border-white/15 px-2 py-1 text-slate-200 hover:bg-white/10';
const PAGE = 80;

export function SpliceLibrary() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [files, setFiles] = useState<SpliceSample[]>([]);
  const [q, setQ] = useState('');
  const [pack, setPack] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<SpliceSample | null>(null);
  const [url, setUrl] = useState('');
  const [notice, setNotice] = useState('');
  const packs = useMemo(() => [...new Set(files.map(x => x.pack))].sort((a,b)=>a.localeCompare(b)), [files]);
  const filtered = useMemo(() => files.filter(x => (!pack || x.pack === pack) && (!kind || x.kind === kind) &&
    q.trim().toLowerCase().split(/\s+/).every(term => x.searchText.includes(term))), [files, pack, kind, q]);
  useEffect(() => {
    if (!selected) { setUrl(''); return; }
    const next = URL.createObjectURL(selected.file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [selected]);

  return <>
    <button className="shrink-0 rounded px-2 py-0.5 text-cyan-300 hover:bg-cyan-300/10" onClick={()=>dialog.current?.showModal()}>Splice library</button>
    <dialog ref={dialog} onClose={()=>setSelected(null)} onKeyDown={e=>e.stopPropagation()} aria-labelledby="splice-title"
      className="m-auto max-h-[85dvh] w-[min(94vw,42rem)] rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <div className="flex items-center justify-between gap-3"><h2 id="splice-title" className="text-lg font-semibold">My Splice samples</h2>
      <form method="dialog"><button className={button}>Close</button></form></div>
      <p className="my-2 text-slate-300">Choose a folder synced by Splice Desktop. The library stays in this browser session. Nothing is uploaded or charged.</p>
      <label className="block my-3">Select your Splice folder
        <input aria-label="Select your Splice folder" type="file" multiple ref={node=>{node?.setAttribute('webkitdirectory','');}}
          className="block w-full text-sm" onChange={e=>{
            const entries = indexSpliceSamples(Array.from(e.target.files ?? []));
            setFiles(entries); setPack(''); setQ(''); setKind(''); setPage(0); setSelected(null);
            setNotice(entries.length ? '' : 'No supported audio files were found.');
            e.target.value='';
          }}/>
      </label>
      <div className="flex flex-wrap gap-2 my-3">
        <input aria-label="Search samples" value={q} placeholder="Search name, pack, BPM or key" className="min-w-[13rem] rounded bg-slate-950 px-2 py-1"
          onChange={e=>{setQ(e.target.value); setPage(0);}} />
        <select aria-label="Pack" value={pack} className={button} onChange={e=>{setPack(e.target.value);setPage(0);}}>
          <option value="">All packs</option>{packs.map(p=><option key={p}>{p}</option>)}
        </select>
        <select aria-label="Sample type" value={kind} className={button} onChange={e=>{setKind(e.target.value);setPage(0);}}>
          <option value="">All types</option><option>Loop</option><option>One shot</option><option>Unspecified</option>
        </select>
      </div>
      <p role="status">{notice || `${filtered.length} of ${files.length} samples`}</p>
      {selected && url && <div className="my-2">
        <p className="break-all">{selected.file.name}</p>
        <audio key={url} controls preload="metadata" src={url} aria-label="Sample preview" className="w-full"/>
      </div>}
      <ul className="max-h-[36dvh] overflow-auto divide-y divide-white/10">
        {filtered.slice(page*PAGE,(page+1)*PAGE).map(x=><li key={x.path}>
          <button type="button" className="block w-full py-2 text-left hover:bg-white/10" onClick={()=>setSelected(x)}>
            <span className="block break-all">{x.file.name}</span>
            <span className="text-xs text-slate-400">{[x.pack,x.kind,x.bpm && `${x.bpm} BPM`,x.key].filter(Boolean).join(' · ')}</span>
          </button>
        </li>)}
      </ul>
      {filtered.length>PAGE && <nav aria-label="Sample pages" className="mt-2 flex gap-2">
        <button className={button} disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        <button className={button} disabled={(page+1)*PAGE>=filtered.length} onClick={()=>setPage(page+1)}>Next</button>
      </nav>}
    </dialog>
  </>;
}
