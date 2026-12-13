import { useEffect, useRef, useState } from 'react';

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

import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
export function PrivateSamplePacks({ onVocal }: { onVocal?: (file: File) => Promise<void> } = {}) {
  const [owner, setOwner] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [draft, setDraft] = useState<Catalog | null>(null);
  const [available, setAvailable] = useState(false);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const [playing, setPlaying] = useState<{ url: string; path: string } | null>(null);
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
            setOwner(u?.email === 'info@jamaldrenthe.com' && u.emailVerified ? u.uid : null);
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
      controller.current?.abort();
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
  async function insert(target: 'rack' | 'playlist' | 'vocal') {
    if (!playing || busy) return;
    setBusy(true);
    try {
      const blob = await (await fetch(playing.url)).blob();
      const file = new File([blob], playing.path.split('/').at(-1)!, { type: blob.type });
      if (target === 'vocal' && onVocal) await onVocal(file);
      else {
        const asset = await dawAudioEngine.importRackSample(file);
        const s = useDawStore.getState();
        if (target === 'rack') {
          if (!s.addRackSample(asset, file.name)) throw Error('Channel Rack is full');
          s.setActiveView('channelRack');
        } else {
          const track =
            s.playlistTracks.find((t) => !t.isAutomation && !t.muted && t.mixerInsert === 18) ??
            s.playlistTracks.find((t) => !t.isAutomation && !t.muted);
          if (!track) throw Error('Choose an active playlist track');
          const b = await dawAudioEngine.init().decodeAudioData(await file.arrayBuffer());
          s.addPlaylistClip({
            id: crypto.randomUUID(),
            trackId: track.id,
            name: file.name,
            startBar: Math.max(1, Math.floor(s.currentBar)),
            lengthBars: (b.duration * s.bpm) / 240,
            color: track.color,
            type: 'audio',
            audioAssetId: asset,
          });
          s.setActiveView('playlist');
        }
      }
      dialog.current?.close();
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function listen(row: Row) {
    if (!owner || busy) return;
    const current = owner;
    const ac = new AbortController();
    controller.current = ac;
    try {
      const res = await request(current, '?id=' + row.id, { signal: ac.signal });
      if (!res.ok) throw Error('Dit bestand staat nog niet online.');
      const blob = await res.blob();
      if (ac.signal.aborted) return;
      const value = URL.createObjectURL(blob);
      setPlaying({ url: value, path: row.path });
    } catch (e) {
      if (!ac.signal.aborted) setStatus(e instanceof Error ? e.message : 'Afspelen mislukt.');
    }
  }
  if (!owner || !available) return null;
  const matches = (catalog?.entries ?? []).filter((r) =>
    r.path.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <button type="button" className={button} onClick={() => dialog.current?.showModal()}>
        Samplepacks
      </button>
      <dialog
        ref={dialog}
        onClose={() => {
          controller.current?.abort();
          setPlaying(null);
        }}
        aria-label="Privé samplebibliotheek"
        className="m-auto max-h-[85dvh] w-[min(94vw,42rem)] rounded-2xl bg-slate-900 p-5 text-sm text-slate-100 backdrop:bg-black/70"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Privé samplebibliotheek</h2>
          <form method="dialog">
            <button className={button}>Sluiten</button>
          </form>
        </div>
        <div className="my-4 space-y-3">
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
          {status && <p role="status">{status}</p>}
        </div>
        {catalog && (
          <>
            <label className="block">
              Zoek in {catalog.packs} packs{' '}
              <input
                className="rounded border border-white/20 bg-slate-800 px-2"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              />
            </label>
            <p>
              {matches.length} resultaten{' '}
              {matches.length > 150 && (
                <>
                  <button className={button} disabled={page === 0} onClick={() => setPage((v) => v - 1)}>
                    Vorige
                  </button>{' '}
                  <button
                    className={button}
                    disabled={(page + 1) * 150 >= matches.length}
                    onClick={() => setPage((v) => v + 1)}
                  >
                    Volgende
                  </button>
                </>
              )}
            </p>
            <ul className="max-h-56 overflow-auto">
              {matches.slice(page * 150, (page + 1) * 150).map((row) => (
                <li key={row.id} className="my-1">
                  <button className={button} disabled={busy} onClick={() => void listen(row)}>
                    {row.path}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {playing && (
          <div className="my-3">
            <audio className="w-full" src={playing.url} controls aria-label="Sample afspelen" />
            <a className={button} href={playing.url} download={playing.path.split('/').at(-1)}>
              Download origineel
            </a>
            {onVocal ? (
              <button className={button} disabled={busy} onClick={() => void insert('vocal')}>
                Vocal Playlist
              </button>
            ) : (
              <>
                <button className={button} disabled={busy} onClick={() => void insert('rack')}>
                  Channel Rack
                </button>
                <button className={button} disabled={busy} onClick={() => void insert('playlist')}>
                  Playlist
                </button>
              </>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
