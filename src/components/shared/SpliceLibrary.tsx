import { useEffect, useMemo, useRef, useState } from 'react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import { indexSpliceSamples, type SpliceSampleEntry } from '../../utils/spliceSamples';
import { clearLocalSpliceSamples, getLocalSpliceAudio, importLocalSpliceSamples, listLocalSpliceSamples } from '../../utils/spliceLocalLibrary';

const button = 'rounded border border-white/15 px-2 py-1 text-slate-200 hover:bg-white/10 disabled:opacity-50';
const PAGE = 80;

export function SpliceLibrary() {
  const dialog = useRef<HTMLDialogElement>(null);
  const previewVersion = useRef(0);
  const operation = useRef(false);
  const [files, setFiles] = useState<SpliceSampleEntry[]>([]);
  const [q, setQ] = useState('');
  const [pack, setPack] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<SpliceSampleEntry | null>(null);
  const [preview, setPreview] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const packs = useMemo(() => [...new Set(files.map(x => x.pack))], [files]);
  const filtered = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return files.filter(x => (!pack || x.pack === pack) && (!kind || x.kind === kind) &&
      terms.every(term => x.searchText.includes(term)));
  }, [files, pack, kind, q]);

  useEffect(() => {
    if (!preview) { setUrl(''); return; }
    const next = URL.createObjectURL(preview);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [preview]);

  function resetPreview() {
    previewVersion.current++;
    setPreview(null);
    setUrl('');
    setSelected(null);
  }

  async function runStorage(work: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    try { await work(); }
    catch { setNotice('Studio could not access browser storage. Check site storage settings or try another browser profile.'); }
    finally { operation.current = false; setBusy(false); }
  }

  async function open() {
    dialog.current?.showModal();
    setNotice('');
    await runStorage(async () => setFiles(await listLocalSpliceSamples()));
  }

  async function addFiles(list: File[]) {
    const entries = indexSpliceSamples(list);
    if (!entries.length) { setNotice('No supported audio files were found.'); return; }
    await runStorage(async () => {
      resetPreview();
      setConfirmClear(false);
      setNotice(`Importing 0 of ${entries.length} samples…`);
      const result = await importLocalSpliceSamples(entries, count => setNotice(`Importing ${count} of ${entries.length} samples…`));
      setFiles(await listLocalSpliceSamples());
      setPack(''); setQ(''); setKind(''); setPage(0);
      if (result.error) {
        const cause = result.error instanceof DOMException && result.error.name === 'QuotaExceededError'
          ? ' This browser has run out of allocated storage.' : '';
        setNotice(`${result.added} added, ${result.skipped} already saved. ${result.remaining} could not be saved.${cause}`);
      } else {
        setNotice(`${result.added} added, ${result.skipped} already saved.`);
      }
    });
  }

  async function audition(entry: SpliceSampleEntry) {
    resetPreview();
    setSelected(entry);
    setNotice('');
    const version = previewVersion.current;
    try {
      const file = await getLocalSpliceAudio(entry.path);
      if (version !== previewVersion.current) return;
      if (file) setPreview(file);
      else setNotice('This sample is no longer available. Reopen the library and import it again.');
    } catch {
      if (version === previewVersion.current) setNotice('Could not read the local sample.');
    }
  }

  async function addPreviewToRack() {
    if (!selected || !preview || operation.current) return;
    const project = useDawStore.getState();
    if (project.stepRows.filter(row => row.category === 'audio').length >= 16) {
      setNotice('The rack can hold up to 16 imported samples.');
      return;
    }
    const originalProjectId = project.activeProjectId;
    const version = previewVersion.current;
    operation.current = true;
    setBusy(true);
    try {
      const file = new File([preview], selected.name, { type: preview.type });
      const assetId = await dawAudioEngine.importRackSample(file);
      const current = useDawStore.getState();
      if (current.activeProjectId !== originalProjectId || version !== previewVersion.current) {
        setNotice('Project or sample changed. Select the sample again to add it.');
        return;
      }
      const name = selected.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Sample';
      if (!current.addRackSample(assetId, name)) {
        setNotice('The rack can hold up to 16 imported samples.');
        return;
      }
      current.setActiveView('channelRack');
      dialog.current?.close();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not add this sample to the rack.');
    } finally { operation.current = false; setBusy(false); }
  }

  async function clear() {
    await runStorage(async () => {
      await clearLocalSpliceSamples();
      resetPreview();
      setFiles([]); setQ(''); setPack(''); setKind(''); setPage(0);
      setConfirmClear(false);
      setNotice('Library removed from this browser. Original sample files were not changed.');
    });
  }

  return <>
    <button className="shrink-0 rounded px-2 py-0.5 text-cyan-300 hover:bg-cyan-300/10" onClick={() => void open()}>Splice library</button>
    <dialog ref={dialog} onClose={() => { resetPreview(); setConfirmClear(false); }} onKeyDown={e => e.stopPropagation()}
      aria-labelledby="splice-title"
      className="m-auto max-h-[85dvh] w-[min(94vw,42rem)] rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70">
      <div className="flex items-center justify-between gap-3"><h2 id="splice-title" className="text-lg font-semibold">My Splice samples</h2>
      <form method="dialog"><button className={button}>Close</button></form></div>
      <p className="my-2 text-slate-300">Import audio you already own. Copies stay in this browser profile on this site address, not in your Studio account. Nothing is uploaded or charged. Clearing site data removes these copies.</p>
      <div className="my-3 flex flex-wrap gap-3">
        <label className="block min-w-0">Select your Splice folder
          <input aria-label="Select your Splice folder" type="file" multiple ref={node => { node?.setAttribute('webkitdirectory', ''); }}
            disabled={busy} className="block max-w-full text-sm" onChange={e => {
              const list = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = '';
              if (list.length) void addFiles(list);
            }} />
        </label>
        <label className="block min-w-0">Select sample files
          <input aria-label="Select sample files" type="file" multiple accept="audio/*,.wav,.aif,.aiff,.flac,.opus"
            disabled={busy} className="block max-w-full text-sm" onChange={e => {
              const list = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = '';
              if (list.length) void addFiles(list);
            }} />
        </label>
      </div>
      <div className="my-3 flex flex-wrap gap-2">
        <input aria-label="Search samples" value={q} placeholder="Search name, pack, BPM or key" className="min-w-[13rem] rounded bg-slate-950 px-2 py-1"
          onChange={e => { setQ(e.target.value); setPage(0); }} />
        <select aria-label="Pack" value={pack} className={button} onChange={e => { setPack(e.target.value); setPage(0); }}>
          <option value="">All packs</option>{packs.map(p => <option key={p}>{p}</option>)}
        </select>
        <select aria-label="Sample type" value={kind} className={button} onChange={e => { setKind(e.target.value); setPage(0); }}>
          <option value="">All types</option><option>Loop</option><option>One shot</option><option>Unspecified</option>
        </select>
      </div>
      <p>{filtered.length} of {files.length} samples</p><p role="status">{notice}</p>
      {selected && url && <div className="my-2">
        <p className="break-all">{selected.name}</p>
        <audio key={url} controls preload="metadata" src={url} aria-label="Sample preview" className="w-full"
          onError={() => setNotice('This browser cannot play this file format as a preview.')} />
        <button type="button" className={button} disabled={busy} onClick={() => void addPreviewToRack()}>Add to Channel Rack</button>
      </div>}
      <ul className="max-h-[36dvh] divide-y divide-white/10 overflow-auto">
        {filtered.slice(page * PAGE, (page + 1) * PAGE).map(x => <li key={x.path}>
          <button type="button" className="block w-full py-2 text-left hover:bg-white/10" onClick={() => void audition(x)}>
            <span className="block break-all">{x.name}</span>
            <span className="text-xs text-slate-400">{[x.pack, x.kind, x.bpm && `${x.bpm} BPM`, x.key].filter(Boolean).join(' · ')}</span>
          </button>
        </li>)}
      </ul>
      {filtered.length > PAGE && <nav aria-label="Sample pages" className="mt-2 flex gap-2">
        <button className={button} disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        <button className={button} disabled={(page + 1) * PAGE >= filtered.length} onClick={() => setPage(page + 1)}>Next</button>
      </nav>}
      {files.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2">
        {confirmClear ? <>
          <span>Remove all local copies from this browser?</span>
          <button type="button" className={button} disabled={busy} onClick={() => void clear()}>Remove local copies</button>
          <button type="button" className={button} onClick={() => setConfirmClear(false)}>Cancel</button>
        </> : <button type="button" className={button} disabled={busy} onClick={() => setConfirmClear(true)}>Clear local library</button>}
      </div>}
    </dialog>
  </>;
}
