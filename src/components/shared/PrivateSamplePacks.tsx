import { MAX_PRODUCTION_BARS } from '../../tempo/productionBounds';
import { uiEn } from '../../i18n/en';

import { AudioLines, ChevronLeft, ChevronRight, Disc3, GripVertical, LockKeyhole, Plus, Search, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import './spliced.css';
import { indexKey, previewRate, readIndex, sampleLabel, type SampleInfo, type Index } from './sampleInfo';

export type SplicedDropTarget = { trackId: number; bar: number };
type Panel = {
  locate: (x: number, y: number) => SplicedDropTarget | null;
  highlight: (target: SplicedDropTarget | null) => void;
};
const PAGE_SIZE = 60;
const filename = (row: Row) => row.path.split('/').at(-1) || row.path;
const packName = (row: Row) => row.pack || row.path.split('/')[0];
type Row = { id: string; sha256: string; path: string; pack: string; bytes: number; format: 'wav' | 'aiff' };
type Catalog = { version: 1; files: number; totalBytes: number; packs: number; entries: Row[] };
const endpoint = '/api/studio/samples';
const button =
  'rounded border border-white/15 px-2 py-1 text-slate-200 hover:bg-white/10 disabled:opacity-40';
const key = /^[0-9a-f]{64}$/;
async function request(account: string, path = '', init: RequestInit = {}) {
  const { studioAudioToken } = await import('../../firebase/studioCloud');
  const token = await studioAudioToken(account);
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bearer ' + token);
  return fetch(endpoint + path, { ...init, headers, cache: 'no-store', redirect: 'error' });
}
function readCatalog(data: unknown): Catalog {
  if (!data || typeof data !== 'object') throw Error('Ongeldige inventaris.');
  const d = data as Catalog;
  if (
    d.version !== 1 ||
    !Array.isArray(d.entries) ||
    d.files !== d.entries.length ||
    d.entries.length > 3000 ||
    d.entries.some(
      (r) =>
        !r ||
        typeof r.id !== 'string' ||
        !key.test(r.id) ||
        typeof r.path !== 'string' ||
        !Number.isSafeInteger(r.bytes) ||
        r.bytes < 44 ||
        r.bytes > 64 * 1024 * 1024,
    )
  )
    throw Error('Ongeldige inventaris.');
  return d;
}

export function PrivateSamplePacks({ onVocal, onMidi, panel, projectBpm }: { projectBpm?: number; onMidi?: (id: string, name: string) => void; onVocal?: (file: File) => Promise<void>; panel?: Panel } = {}) {
  const [annotations, setAnnotations] = useState<Index>({});
  const [sync, setSync] = useState(false);
  const productionBpm = useDawStore(s => s.bpm);
  const bpm = projectBpm ?? productionBpm;
  const player = useRef<HTMLAudioElement>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [draft, setDraft] = useState<Catalog | null>(null);
  const [available, setAvailable] = useState(false);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const [playing, setPlaying] = useState<{ id: string; url: string; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const files = useRef<Map<string, File>>(new Map());
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    import('../../firebase/studioCloud')
      .then(({ watchStudioAccount }) => {
        if (active)
          unsubscribe = watchStudioAccount((u) => {
            controller.current?.abort();
            previewRequest.current?.abort();
            const uid = u?.email === 'info@jamaldrenthe.com' && u.emailVerified ? u.uid : null;
            ownerNow.current = uid;
            setOwner(uid);
            setSync(false);
            try {
              setAnnotations(uid ? readIndex(localStorage.getItem(indexKey(uid)) ?? '{}') : {});
            } catch { setAnnotations({}); }
            setPicked(null);
            setPack('');
            setFilter('');
            setPage(0);
            setStatus('');
            setWaiting(false);
            setAvailable(false);
            setCatalog(null);
            setDraft(null);
            setPlaying(null);
            files.current.clear();
          });
      })
      .catch(() => setAvailable(false));
    return () => {
      active = false;
      unsubscribe();
      ownerNow.current = null;
      controller.current?.abort();
      previewRequest.current?.abort();
    };
  }, []);
  useEffect(
    () => () => {
      if (playing) URL.revokeObjectURL(playing.url);
    },
    [playing],
  );
  useEffect(() => {
    if (!owner) return;
    const ac = new AbortController();
    void request(owner, '', { signal: ac.signal })
      .then(async (res) => {
        if (ac.signal.aborted) return;
        if (res.status === 404) {
          const body = await res.json().catch(() => null);
          if (!ac.signal.aborted && body?.error === 'catalog-not-found') setAvailable(true);
          return;
        }
        if (res.ok) {
          const next = readCatalog(await res.json());
          if (!ac.signal.aborted) {
            setCatalog(next);
            setAvailable(true);
          }
        }
      })
      .catch(() => {});
    return () => ac.abort();
  }, [owner]);
  async function importPacks() {
    if (!owner || !draft || busy) return;
    const selected = files.current;
    if (draft.entries.some((row) => selected.get(row.path)?.size !== row.bytes)) {
      setStatus('Kies de volledige packmap die bij de inventaris hoort.');
      return;
    }
    const ac = new AbortController();
    controller.current = ac;
    setBusy(true);
    try {
      const prepared = await request(owner, '', {
        method: 'PUT',
        body: JSON.stringify(draft),
        headers: { 'Content-Type': 'application/json' },
        signal: ac.signal,
      });
      if (!prepared.ok) throw Error('De privéopslag accepteert deze inventaris nog niet.');
      let count = 0;
      let sent = 0;
      for (const row of draft.entries) {
        if (ac.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const path = '?id=' + row.id;
        const probe = await request(owner, path, { method: 'HEAD', signal: ac.signal });
        if (probe.status === 404) {
          const res = await request(owner, path, {
            method: 'PUT',
            body: selected.get(row.path),
            signal: ac.signal,
          });
          if (!res.ok)
            throw Error(
              'Een bestand kon niet worden gecontroleerd. De bevestigde bestanden blijven privé opgeslagen.',
            );
          if (res.status === 201) sent++;
        } else if (!probe.ok) throw Error('De status van een bestand kon niet worden bevestigd.');
        setStatus('Gecontroleerd: ' + ++count + ' / ' + draft.entries.length);
      }
      setCatalog(draft);
      setStatus('Klaar: ' + count + ' bevestigd, ' + sent + ' nieuw opgeslagen.');
    } catch (e) {
      setStatus(
        ac.signal.aborted
          ? 'Gestopt. Je kunt later verdergaan.'
          : e instanceof Error
            ? e.message
            : 'Import gestopt.',
      );
    } finally {
      if (controller.current === ac) {
        controller.current = null;
        setBusy(false);
      }
    }
  }

  const [picked, setPicked] = useState<Row | null>(null);
  const [pack, setPack] = useState('');
  const [waiting, setWaiting] = useState(false);
  const previewRequest = useRef<AbortController | null>(null);
  const ownerNow = useRef<string | null>(null);
  const gesture = useRef<{ id: number; row: Row; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const packs = useMemo(() => [...new Set((catalog?.entries ?? []).map(packName))].sort((a, b) => a.localeCompare(b)), [catalog]);
  const meta = picked ? annotations[picked.id] ?? {} : {};
  const rate = previewRate(meta, bpm);
  function annotate(fields: SampleInfo) {
    if (!picked || !owner || owner !== ownerNow.current) return;
    const next = { ...annotations, [picked.id]: { ...meta, ...fields } };
    setAnnotations(next);
    setPage(0);
    try { localStorage.setItem(indexKey(owner), JSON.stringify(next)); }
    catch { setStatus('Labels zijn alleen in deze sessie beschikbaar. Controleer je opslagruimte.'); }
  }
  function applyTempo() {
    if (!player.current) return;
    player.current.preservesPitch = true;
    player.current.playbackRate = sync && rate ? rate : 1;
  }
  useEffect(applyTempo, [rate, sync, playing]);
  const matches = useMemo(() => {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (catalog?.entries ?? []).filter((row) =>
      (!pack || packName(row) === pack) && words.every((word) => (row.path + ' ' + sampleLabel(annotations[row.id])).toLowerCase().includes(word)),
    );
  }, [catalog, filter, pack, annotations]);

  async function getFile(row: Row, uid: string, ac: AbortController): Promise<File> {
    if (playing?.id === row.id) return playing.file;
    const res = await request(uid, '?id=' + row.id, { signal: ac.signal });
    if (!res.ok) throw Error(res.status === 401 || res.status === 403
      ? 'Je toegang is verlopen. Meld je opnieuw aan.'
      : 'Dit sample kon niet worden geladen.');
    const blob = await res.blob();
    if (blob.size !== row.bytes) throw Error('Het sample is onvolledig ontvangen.');
    if (ac.signal.aborted || ownerNow.current !== uid) throw new DOMException('Aborted', 'AbortError');
    return new File([blob], filename(row), { type: blob.type || (row.format === 'aiff' ? 'audio/aiff' : 'audio/wav') });
  }

  function selectSample(row: Row) {
    if (picked?.id === row.id) return;
    previewRequest.current?.abort();
    setWaiting(false);
    setPlaying(null);
    setPicked(row);
  }

  async function listen(row: Row) {
    if (!owner || busy) return;
    selectSample(row);
    previewRequest.current?.abort();
    setWaiting(true);
    setStatus('');
    const ac = new AbortController();
    previewRequest.current = ac;
    try {
      const file = await getFile(row, owner, ac);
      if (!ac.signal.aborted && ownerNow.current === owner) {
        setPlaying({ id: row.id, url: URL.createObjectURL(file), file });
      }
    } catch (e) {
      if (!ac.signal.aborted) setStatus(e instanceof Error ? e.message : 'Afspelen mislukt.');
    } finally {
      if (previewRequest.current === ac) {
        previewRequest.current = null;
        setWaiting(false);
      }
    }
  }

  async function insert(row: Row, target: 'rack' | 'playlist' | 'vocal' | 'midi', at?: SplicedDropTarget) {
    if (!owner || busy || controller.current) return;
    const uid = owner;
    const ac = new AbortController();
    controller.current = ac;
    setBusy(true);
    setStatus('Sample laden…');
    try {
      if (target === 'midi' && onMidi) {
        onMidi('spliced:'+row.id,filename(row));
        dialog.current?.close();
        return;
      }
      const file = await getFile(row, uid, ac);
      if (target === 'vocal' && onVocal) {
        await onVocal(file);
      } else if (target === 'rack') {
        const asset = await dawAudioEngine.importRackSample(file);
        if (ac.signal.aborted || ownerNow.current !== uid) return;
        const s = useDawStore.getState();
        if (!s.addRackSample(asset, file.name)) throw Error('Channel Rack is vol.');
        s.setActiveView('channelRack');
      } else {
        const s = useDawStore.getState();
        const track = at
          ? s.playlistTracks.find((t) => t.id === at.trackId && !t.isAutomation)
          : s.playlistTracks.find((t) => !t.isAutomation && !t.muted && t.mixerInsert === 18)
            ?? s.playlistTracks.find((t) => !t.isAutomation && !t.muted);
        if (!track) throw Error('Kies een audiospoor in de Playlist.');
        const asset = await dawAudioEngine.importPlaylistSample(file);
        if (ac.signal.aborted || ownerNow.current !== uid) return;
        const current = useDawStore.getState();
        if (current.activeProjectId !== s.activeProjectId) throw Error('Je bent van project gewisseld. Sleep het sample opnieuw.');
        if (!current.playlistTracks.some((t) => t.id === track.id && !t.isAutomation)) throw Error('Dit spoor is niet meer beschikbaar.');
        const startBar = at?.bar ?? Math.max(1, Math.min(MAX_PRODUCTION_BARS, Math.floor(s.currentBar)));
        current.addPlaylistClip({
          id: crypto.randomUUID(), trackId: track.id, name: file.name,
          startBar, lengthBars: asset.seconds * current.bpm / 240, color: track.color,
          type: 'audio', audioAssetId: asset.id, waveformPeaks: asset.peaks,
        });
        setStatus(file.name + ' · spoor ' + track.numberLabel + ' · maat ' + startBar);
      }
      if (!panel) dialog.current?.close();
    } catch (e) {
      if (!ac.signal.aborted) setStatus(e instanceof Error ? e.message : 'Plaatsen mislukt.');
    } finally {
      if (controller.current === ac) {
        controller.current = null;
        setBusy(false);
      }
    }
  }

  function startDrag(e: ReactPointerEvent<HTMLButtonElement>, row: Row, handle: boolean) {
    if (!panel || busy || !e.isPrimary || e.button !== 0 || (!handle && e.pointerType === 'touch')) return;
    suppressClick.current = false;
    gesture.current = { id: e.pointerId, row, x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function moveDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!panel || !g || g.id !== e.pointerId) return;
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
    if (!g.moved) selectSample(g.row);
    g.moved = true;
    panel.highlight(panel.locate(e.clientX, e.clientY));
  }
  function endDrag(e: ReactPointerEvent<HTMLButtonElement>, commit: boolean) {
    const g = gesture.current;
    if (!panel || !g || g.id !== e.pointerId) return;
    gesture.current = null;
    panel.highlight(null);
    if (!g.moved) return;
    suppressClick.current = true;
    if (!commit) return;
    const at = panel.locate(e.clientX, e.clientY);
    if (at) void insert(g.row, 'playlist', at);
    else setStatus('Sleep naar een audiospoor in de Playlist.');
  }

  const drag = (row: Row, handle = false) => panel ? {
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => startDrag(e, row, handle),
    onPointerMove: moveDrag,
    onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => endDrag(e, true),
    onPointerCancel: (e: ReactPointerEvent<HTMLButtonElement>) => endDrag(e, false),
    onLostPointerCapture: (e: ReactPointerEvent<HTMLButtonElement>) => endDrag(e, false),
  } : {};
  const pickerView = (
    <section className={'spliced' + (panel ? ' spliced-panel' : '')} aria-label="Spliced bibliotheek">
      <div className="spliced-hero">
        <span className="spliced-emblem" aria-hidden><Disc3 size={19} /></span>
        <div><h2>Spliced</h2><p>{catalog ? catalog.files + (catalog.files === 1 ? ' sample · ' : ' samples · ') + catalog.packs + (catalog.packs === 1 ? ' pack' : ' packs') : 'Privé samplebibliotheek'}</p></div>
        <LockKeyhole className="spliced-lock" size={13} aria-label="Privé" />
      </div>
      {!owner || !available ? <p className="spliced-info">{owner ? 'De bibliotheek wordt geladen of is niet bereikbaar.' : 'Meld je aan via Account om je privé samples te openen.'}</p> : <>
        <div className="spliced-filters">
          <label className="spliced-search"><Search size={14} /><input type="search" aria-label="Zoek samples" placeholder="Zoek samples" value={filter}
            onChange={(e) => { setFilter(e.target.value); setPage(0); }} /></label>
          {packs.length > 1 && <select aria-label="Filter op pack" value={pack}
            onChange={(e) => { setPack(e.target.value); setPage(0); }}>
            <option value="">Alle packs</option>{packs.map((x) => <option key={x}>{x}</option>)}
          </select>}
        </div>
        <div className="spliced-guide"><span>{matches.length} resultaten</span>{panel && <span>Sleep naar Playlist</span>}</div>
        {matches.length ? <ul className="spliced-results" aria-label="Samples">
          {matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => (
            <li className={'spliced-sample' + (picked?.id === row.id ? ' spliced-selected' : '')} key={row.id}>
              <button type="button" className="spliced-row" aria-label={row.path} aria-pressed={picked?.id === row.id}
                title={row.path} {...drag(row)} onClick={() => {
                  if (suppressClick.current) { suppressClick.current = false; return; }
                  selectSample(row);
                }}>
                <AudioLines size={13} aria-hidden />
                <span><strong>{filename(row)}</strong><small>{[packName(row), sampleLabel(annotations[row.id])].filter(Boolean).join(' · ')}</small></span>
              </button>
              {panel && <button className="spliced-grip" type="button" title="Sleep dit sample naar de Playlist"
                aria-label={'Sleep ' + filename(row)} disabled={busy} {...drag(row, true)} onClick={() => {
                  if (suppressClick.current) { suppressClick.current = false; return; }
                  selectSample(row);
                }}><GripVertical size={16} aria-hidden /></button>}
            </li>
          ))}
        </ul> : <p className="spliced-info">{catalog ? 'Geen samples voor deze zoekopdracht.' : 'Nog geen catalogus beschikbaar.'}</p>}
        {matches.length > PAGE_SIZE && <nav className="spliced-page" aria-label="Samplepagina’s">
          <button type="button" aria-label="Vorige pagina" disabled={page === 0} onClick={() => setPage((v) => v - 1)}><ChevronLeft size={16} /></button>
          <small>{page + 1} / {Math.ceil(matches.length / PAGE_SIZE)}</small>
          <button type="button" aria-label="Volgende pagina" disabled={(page + 1) * PAGE_SIZE >= matches.length} onClick={() => setPage((v) => v + 1)}><ChevronRight size={16} /></button>
        </nav>}
        {picked && <div className="spliced-selection">
          <strong title={picked.path}>{filename(picked)}</strong>
          <details className="spliced-annotations">
            <summary>{sampleLabel(meta) || 'Labels, favoriet en tempo'}</summary>
            <div className="spliced-actions">
              <button type="button" aria-pressed={!!meta.star} onClick={() => annotate({ star: !meta.star })}>{meta.star ? '★' : '☆'} Favoriet</button>
              <select aria-label="Type sample" value={meta.kind ?? ''} onChange={e => annotate({ kind: e.target.value as SampleInfo['kind'] })}>
                <option value="">Type</option><option value="loop">Loop</option><option value="one shot">One shot</option>
              </select>
              <input aria-label="Bron BPM" type="number" placeholder="BPM" value={meta.bpm ?? ''} min={1} max={999}
                onChange={e => annotate({ bpm: e.target.value ? Math.min(999, Math.max(1, +e.target.value)) : undefined })} />
              <input aria-label="Toonsoort" placeholder="Toonsoort" maxLength={24} value={meta.key ?? ''} onChange={e => annotate({ key: e.target.value })} />
              <input aria-label="Tags" placeholder="Tags" maxLength={128} value={meta.tags ?? ''} onChange={e => annotate({ tags: e.target.value })} />
            </div>
            <small>Labels blijven in deze browser. Zoek op favoriet, type, toonsoort of tag.</small>
          </details>
          {rate && <label style={{ fontSize: 11 }}><input type="checkbox" checked={sync} onChange={e => setSync(e.target.checked)} /> Luister op {bpm} BPM</label>}
          {playing?.id === picked.id && <audio key={playing.url} ref={player} src={playing.url} controls autoPlay aria-label="Sample afspelen"
            onLoadedMetadata={e => {
              applyTempo();
              const seconds = e.currentTarget.duration;
              if (Number.isFinite(seconds)) annotate({ seconds });
            }} />}
          <div className="spliced-actions">
            <button type="button" disabled={busy || waiting} onClick={() => void listen(picked)}><Volume2 size={14} />{waiting ? 'Laden…' : 'Luister'}</button>
            <button type="button" className="spliced-place" aria-label={onMidi ? uiEn.useMidi : onVocal ? 'Vocal Playlist' : uiEn.place} disabled={busy}
              onClick={() => void insert(picked, onMidi ? 'midi' : onVocal ? 'vocal' : 'playlist')}><Plus size={14} />{onMidi ? 'MIDI instrument' : onVocal ? 'Vocal Playlist' : 'Plaats'}</button>
            {panel && <button type="button" disabled={busy} onClick={() => void insert(picked, 'rack')}>Channel Rack</button>}
            {playing?.id === picked.id && <a href={playing.url} download={filename(picked)}>Origineel</a>}
          </div>
        </div>}
      </>}
      <p className="spliced-status" role="status">{status}</p>
    </section>
  );
  const manage = owner && available ? <details className="spliced-manage"><summary>Import beheren</summary>        <div className="my-4 space-y-3">
          <label className="block">
            Inventaris kiezen{' '}
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  if (file.size > 3 * 1024 * 1024) throw Error('Inventaris is te groot.');
                  setDraft(readCatalog(JSON.parse(await file.text())));
                  setStatus('Kies nu de packmap.');
                } catch {
                  setDraft(null);
                  setStatus('Ongeldige inventaris.');
                }
              }}
            />
          </label>
          <input
            type="file"
            hidden
            multiple
            ref={(node) => {
              picker.current = node;
              node?.setAttribute('webkitdirectory', '');
            }}
            onChange={(e) => {
              files.current = new Map(
                Array.from(e.target.files ?? []).map((f) => [
                  f.webkitRelativePath.split('/').slice(1).join('/'),
                  f,
                ]),
              );
              setStatus(files.current.size + ' lokale bestanden gevonden.');
            }}
          />
          <button className={button} disabled={!draft || busy} onClick={() => picker.current?.click()}>
            Kies packmap
          </button>{' '}
          <button className={button} disabled={!draft || busy} onClick={() => void importPacks()}>
            Importeer of hervat privé
          </button>{' '}
          {busy && (
            <button className={button} onClick={() => controller.current?.abort()}>
              Stop
            </button>
          )}
        </div>
  </details> : null;
  if (panel) return <div className="spliced-wrap">{pickerView}{manage}</div>;
  if (!owner || !available) return null;
  return <>
    <button type="button" className={button} onClick={() => dialog.current?.showModal()}>Spliced</button>
    <dialog ref={dialog} onClose={() => { controller.current?.abort(); previewRequest.current?.abort(); setPlaying(null); }}
      aria-label="Spliced" className="spliced-dialog">
      <form method="dialog" className="spliced-close"><button type="submit" className={button}>{uiEn.close}</button></form>
      {pickerView}{manage}
    </dialog>
  </>;
}
