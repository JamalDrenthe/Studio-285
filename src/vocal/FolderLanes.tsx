import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronRight,
  ChevronDown,
  Maximize2,
  Minimize2,
  Play,
  Square,
  Star,
  Repeat2,
  Undo2,
  Redo2,
  X,
} from 'lucide-react';
import { Wave } from './Controls';
import { type Clip, type Take, type TakeFolder, type Session, type Crossfade, id, clamp } from './model';
import {
  activeComp,
  frames,
  fullTake,
  moveCut,
  setSegments,
  swipe,
  switchComp,
  removeTake,
  compLength,
  replaceFolder,
} from './takes';
import { activate, source, printComp, projectComp, sendTake, type PrintMode } from './compAudio';
import { VocalAudio } from './audio';
import { floatWav } from './storage';

const two = (n: number) => String(n).padStart(2, '0');
const ms = (frames: number, rate: number) => +((frames * 1000) / rate).toFixed(3);
const colors = ['#68edd1', '#ab9dff', '#ffad75', '#f397bb', '#7cc4ff', '#d9e779'];
const hue = (take: Take) => colors[(take.number - 1) % colors.length];
type Span = { start: number; end: number };
type Drag = { frame: number; take?: Take; cut?: number };
const area = (s: Span, n: number) => ({
  left: (s.start / n) * 100 + '%',
  width: ((s.end - s.start) / n) * 100 + '%',
});

export function FolderBadge({
  f,
  toggle,
  disabled,
}: {
  f: TakeFolder;
  toggle: () => void;
  disabled: boolean;
}) {
  return (
    <>
      <button
        className="tf-badge"
        disabled={disabled}
        aria-expanded={f.expanded}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (e.detail < 2) toggle();
        }}
      >
        {f.expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {f.name} · {f.takes.length} takes · {activeComp(f).name} {f.takes.some((t) => t.favorite) ? '★' : ''}
        {f.takes.length === 1 && f.takes[0].partial ? 'PARTIAL' : ''}
      </button>
      {activeComp(f)
        .segments.slice(1)
        .map((s) => (
          <i className="tf-divider" key={s.start} style={{ left: (s.start / compLength(f)) * 100 + '%' }} />
        ))}
    </>
  );
}

// Only visible lanes hold a decoded buffer. Saved alternate takes live in IndexedDB.
function LaneWave({
  clip,
  audio,
  width,
  color,
  scale,
}: {
  clip: Clip;
  audio: VocalAudio;
  width: number;
  color: string;
  scale: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [data, set] = useState<AudioBuffer | null>(null);
  const b = audio.assets.get(clip.asset);
  useEffect(() => {
    set(null);
    if (b) return;
    let revision = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        const token = ++revision;
        if (!entry.isIntersecting) return set(null);
        void source(audio.assets, clip.asset)
          .then((x) => {
            if (token === revision) set(x);
          })
          .catch(() => {});
      },
      { rootMargin: '100px' },
    );
    io.observe(ref.current!);
    return () => {
      revision++;
      io.disconnect();
    };
  }, [clip.asset, audio, b]);
  return (
    <div ref={ref} className="tf-wave" style={{ width, transform: 'scaleY(' + scale + ')' }}>
      {(b || data) && <Wave b={(b || data)!} c={clip} w={width} color={color} />}
    </div>
  );
}
type Props = {
  p: Session;
  f: TakeFolder;
  audio: VocalAudio;
  zoom: number;
  zoomTo: (n: number) => void;
  playing: boolean;
  locked: boolean;
  full: boolean;
  fullscreen: (id: string) => void;
  record: () => void;
  cycle: () => void;
  transport: () => void;
  save: (s: Session) => void;
  undo: (redo?: boolean) => void;
  error: (e: unknown) => void;
  pitch: (t: Take, source: AudioBuffer) => void;
  download: (blob: Blob, name: string) => void;
};
const activePlayers = new WeakMap<VocalAudio, () => void>();
export const stopAudition = (audio: VocalAudio) => activePlayers.get(audio)?.();
export function FolderLanes({
  p,
  f,
  audio,
  zoom,
  zoomTo,
  playing,
  locked,
  full,
  fullscreen,
  record,
  cycle,
  transport,
  save,
  undo,
  error,
  pitch,
  download,
}: Props) {
  const n = frames(f);
  const proxy = p.clips.find((c) => c.id === f.clipId)!;
  const [span, select] = useState<Span>();
  const [draft, setDraft] = useState<TakeFolder>();
  const [zoomFactor, multiply] = useState(1);
  const [index, focusCut] = useState(0);
  const [inspector, inspect] = useState(false);
  const [printing, setPrint] = useState<PrintMode>('Dry Vocal');
  const [candidate, compare] = useState<Take>();
  const [loop, repeat] = useState(true);
  const [solo, isolate] = useState(false);
  const [audition, auditioning] = useState('');
  const [busy, wait] = useState(false);
  const [context, menu] = useState<Take>();
  const drag = useRef<Drag | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [viewWidth, resize] = useState(0);
  useEffect(() => {
    const el = viewport.current!;
    const update = () => resize(el.clientWidth);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => observer.disconnect();
  }, [full]);
  const w = full
    ? Math.max(120, viewWidth - (viewWidth < 650 ? 142 : 226)) * zoomFactor
    : (f.end - f.start) * zoom;
  const comp = activeComp(draft ?? f);
  const cut = comp.segments[index];
  const transition = (index && cut?.transition) || f.fade;
  const picks = f.takes.filter((t) => !f.favoritesOnly || t.favorite);
  const available = picks.filter((t) => !span || t.recording.frames >= span.end);
  const main = compLength(f);
  const owner = useRef(0);
  const player = useRef<AudioBufferSourceNode | null>(null);
  function stop() {
    owner.current++;
    if (player.current) {
      player.current.onended = null;
      player.current.stop();
      player.current.disconnect();
      player.current = null;
    }
    if (activePlayers.get(audio) === stopRef.current) activePlayers.delete(audio);
    auditioning('');
  }
  const stopRef = useRef(stop);
  useEffect(() => () => stopRef.current(), []);
  useEffect(() => {
    stopRef.current();
    compare(undefined);
    menu(undefined);
    focusCut(0);
  }, [f.activeComp, playing, locked]);
  async function listen(t?: Take, region?: Span, inMix = false, looping = false, version = f) {
    if (playing || locked) return;
    stopAudition(audio);
    const token = ++owner.current;
    activePlayers.set(audio, stopRef.current);
    auditioning(t?.name ?? activeComp(version).name);
    try {
      const ctx = await audio.init();
      let b: AudioBuffer;
      const a = region?.start ?? 0,
        end = region?.end ?? t?.recording.frames ?? compLength(version);
      const tempo = proxy.vocalFx?.tempo ?? 1;
      let start = a / f.rate,
        length = (end - a) / f.rate;
      if (inMix) {
        const offline = new VocalAudio();
        offline.assets = new Map(audio.assets);
        const replacement = t ? (region ? swipe(f, t, a, end) : setSegments(f, fullTake(t))) : version;
        const preview = await projectComp(p, replacement, offline.assets, false);
        b = await offline.renderMix(preview, 0);
        start = f.start + start / tempo;
        length /= tempo;
      } else b = await source(audio.assets, t?.asset ?? proxy.asset);
      if (token !== owner.current) return;
      const src = ctx.createBufferSource();
      player.current = src;
      src.buffer = b;
      src.connect(ctx.destination);
      src.loop = looping;
      src.loopStart = start;
      src.loopEnd = Math.min(start + length, b.duration);
      src.onended = () => {
        if (token === owner.current) stop();
      };
      if (looping) src.start(0, start);
      else src.start(0, start, length);
    } catch (e) {
      if (token === owner.current) {
        stop();
        error(e);
      }
    }
  }
  function cancel() {
    stop();
    compare(undefined);
  }
  function execute(make: () => Promise<Session>) {
    if (busy || locked) return;
    cancel();
    wait(true);
    void make()
      .then(save)
      .catch(error)
      .finally(() => wait(false));
  }
  function apply(next: TakeFolder, rebuild = false) {
    if (next === f || locked || busy) return;
    if (rebuild) execute(() => projectComp(p, next, audio.assets));
    else save(replaceFolder(p, next));
  }
  const patch = (part: Partial<TakeFolder>) => apply({ ...f, ...part });
  const updateTake = (t: Take, part: Partial<Take>) =>
    patch({ takes: f.takes.map((x) => (x === t ? { ...t, ...part } : x)) });
  function choose(t: Take) {
    compare(t);
    void listen(t, span, !solo, loop);
  }
  function step(delta: number) {
    if (!available.length) return;
    const i = available.findIndex((x) => x.id === candidate?.id);
    choose(available[(i + delta + available.length) % available.length]);
  }
  function accept() {
    if (span && candidate) apply(swipe(f, candidate, span.start, span.end), true);
    cancel();
  }
  useEffect(() => {
    if (!candidate && !full && !context) return;
    const keys = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'Escape') {
        if (context) menu(undefined);
        else if (candidate) cancel();
        else fullscreen('');
      } else if (candidate && e.key === 'Enter') accept();
      else if (candidate && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key))
        step(['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  });
  function position(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return clamp(Math.round(((e.clientX - rect.left) * n) / rect.width), 0, main);
  }
  function start(e: React.PointerEvent<HTMLDivElement>, take?: Take) {
    if (!e.isPrimary || e.button !== 0 || locked || busy) return;
    e.stopPropagation();
    cancel();
    menu(undefined);
    const cut = Number((e.target as HTMLElement).dataset.cut ?? 0);
    drag.current = { take, cut, frame: position(e) };
    focusCut(cut);
    if (cut) inspect(true);
    else select(undefined);
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent<HTMLDivElement>, commit = false) {
    const d = drag.current;
    if (!d) return;
    const now = position(e);
    let next = f;
    if (d.cut) next = moveCut(f, d.cut, now);
    else {
      const start = Math.min(d.frame, now),
        end = Math.min(Math.max(d.frame, now), d.take?.recording.frames ?? main);
      if (end > start) {
        select({ start, end });
        if (d.take) next = swipe(f, d.take, start, end);
      }
    }
    if (commit) {
      drag.current = null;
      setDraft(undefined);
      if (next !== f && JSON.stringify(activeComp(next).segments) !== JSON.stringify(activeComp(f).segments))
        apply(next, true);
    } else setDraft(next);
  }
  const handlers = (take?: Take) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => start(e, take),
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => move(e),
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => move(e, true),
    onPointerCancel: () => {
      drag.current = null;
      setDraft(undefined);
      select(undefined);
    },
  });
  function fade(part: Partial<Crossfade>) {
    const next = { ...transition, ...part };
    if (index && cut)
      apply(
        setSegments(
          f,
          comp.segments.map((x, i) => (i === index ? { ...x, transition: next } : x)),
        ),
        true,
      );
    else apply({ ...f, fade: next }, true);
  }
  function version(action: string) {
    const other = f.comps.find((c) => c.id === f.previousComp) ?? f.comps.find((c) => c.id !== f.activeComp);
    if (action === 'New Comp' || action === 'Duplicate Comp') {
      const key = id();
      const t =
        f.takes
          .slice()
          .reverse()
          .find((x) => !x.partial) ?? f.takes[0];
      let k = f.comps.length;
      const label = () => (k < 26 ? 'Comp ' + String.fromCharCode(65 + k) : 'Comp ' + (k + 1));
      while (f.comps.some((x) => x.name === label())) k++;
      const next = { id: key, name: label(), segments: action === 'New Comp' ? fullTake(t) : comp.segments };
      apply(switchComp({ ...f, comps: [...f.comps, next] }, key), true);
    }
    if (action === 'Rename Comp' || action === 'Rename Folder') {
      const folder = action === 'Rename Folder';
      const name = prompt(action, folder ? f.name : comp.name)
        ?.trim()
        .slice(0, 100);
      if (name)
        patch(folder ? { name } : { comps: f.comps.map((x) => (x.id === comp.id ? { ...x, name } : x)) });
    }
    if (action === 'Compare A/B' && other)
      void listen(undefined, undefined, true, false, switchComp(f, other.id));
    if (action === 'Restore Previous Comp' && other) apply(switchComp(f, other.id), true);
    if (action === 'Delete Comp' && other)
      apply(
        {
          ...f,
          activeComp: other.id,
          previousComp: undefined,
          comps: f.comps.filter((x) => x.id !== comp.id),
        },
        true,
      );
    if (action === 'Activate Comp') save(activate(p, f));
    if (action === 'Flatten' || action === 'Flatten and Merge')
      execute(() => printComp(p, f, audio.assets, action));
  }
  const actions = [
    'Rename',
    'Favorite',
    'Preview',
    'Solo Raw',
    'Listen in Mix',
    'Use Full Take',
    'Use Selected Region',
    'Edit Pitch',
    'Duplicate',
    'Copy to New Track',
    'Copy to Double',
    'Move to Harmony',
    'Export Take',
    'Delete Take',
  ];
  async function act(t: Take, action: string) {
    menu(undefined);
    try {
      switch (action) {
        case 'Rename': {
          const name = prompt('Rename take', t.name)?.trim().slice(0, 100);
          if (name) updateTake(t, { name });
          break;
        }
        case 'Favorite':
          updateTake(t, { favorite: !t.favorite });
          break;
        case 'Solo Raw':
        case 'Preview':
        case 'Listen in Mix':
          void listen(t, action === 'Preview' ? span : undefined, action === 'Listen in Mix');
          break;
        case 'Use Full Take':
          apply(t.partial ? swipe(f, t, 0, t.recording.frames) : setSegments(f, fullTake(t)), true);
          break;
        case 'Use Selected Region':
          if (span) apply(swipe(f, t, span.start, span.end), true);
          break;
        case 'Edit Pitch':
          cancel();
          fullscreen('');
          pitch(t, await source(audio.assets, t.asset));
          break;
        case 'Duplicate':
          patch({
            nextTake: f.nextTake + 1,
            takes: [
              ...f.takes,
              {
                ...t,
                id: id(),
                name: t.name + ' copy',
                number: f.nextTake,
                markers: t.markers.map((m) => ({ ...m, takeNumber: f.nextTake })),
              },
            ],
          });
          break;
        case 'Delete Take':
          apply(removeTake(f, t), true);
          break;
        case 'Export Take':
          download(floatWav(await source(audio.assets, t.asset)), t.name);
          break;
        default:
          execute(() => sendTake(p, f, t, audio.assets, action));
      }
    } catch (e) {
      error(e);
    }
  }
  function favorites() {
    const next = !f.favoritesOnly;
    if (candidate) {
      const first = f.takes.find((t) => (!next || t.favorite) && (!span || t.recording.frames >= span.end));
      if (first) choose(first);
      else cancel();
    }
    patch({ favoritesOnly: next });
  }
  function adjust(dir: number) {
    if (full) multiply(clamp(zoomFactor * dir, 1, 100));
    else zoomTo(clamp(zoom * dir, 0.1, 1200));
  }
  const disabled = locked || busy;
  const height = f.height ?? 54;
  const controls = (
    <fieldset disabled={disabled} className="tf-tools">
      <button
        title="Close folder"
        aria-label="Collapse Take Folder"
        onClick={() => {
          fullscreen('');
          patch({ expanded: false });
        }}
      >
        <ChevronDown size={16} />
        {f.name} · {f.takes.length}
      </button>
      <button
        title={full ? 'Exit fullscreen' : 'Fullscreen Comp Editor'}
        aria-label="Fullscreen Comp Editor"
        onClick={() => fullscreen(full ? '' : f.id)}
      >
        {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
      <button
        title="Play comp"
        onClick={() => {
          cancel();
          transport();
        }}
      >
        {playing ? <Square size={13} /> : <Play size={13} />}
      </button>
      <button title="Undo comp edit" onClick={() => undo()}>
        <Undo2 size={14} />
      </button>
      <button title="Redo comp edit" onClick={() => undo(true)}>
        <Redo2 size={14} />
      </button>
      <button
        className="tf-more"
        disabled={playing}
        onClick={() => {
          cancel();
          fullscreen('');
          record();
        }}
      >
        ● Record More
      </button>
      <button title="Cycle Take Folder" disabled={playing} onClick={cycle}>
        <Repeat2 size={16} />
      </button>
      <select
        aria-label="Active comp"
        value={f.activeComp}
        onChange={(e) => apply(switchComp(f, e.target.value), true)}
      >
        {f.comps.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
      <select value="" aria-label="Comp actions" onChange={(e) => version(e.target.value)}>
        <option value="" disabled>
          Comp actions
        </option>
        {[
          'New Comp',
          'Duplicate Comp',
          'Rename Comp',
          'Rename Folder',
          'Activate Comp',
          'Flatten',
          'Flatten and Merge',
          ...(f.comps.length > 1 ? ['Compare A/B', 'Restore Previous Comp', 'Delete Comp'] : []),
        ].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <button aria-pressed={!!f.favoritesOnly} onClick={favorites}>
        ★ {f.favoritesOnly ? 'All takes' : 'Favorites'}
      </button>
      <button onClick={() => inspect(!inspector)} aria-pressed={inspector}>
        Crossfades · {f.fade.ms} ms
      </button>
      <button title="Zoom out lanes" onClick={() => adjust(0.75)}>
        −
      </button>
      <button title="Zoom in lanes" onClick={() => adjust(1.4)}>
        +
      </button>
      <label>
        Height{' '}
        <input
          type="range"
          min="38"
          max="176"
          value={height}
          onChange={(e) => patch({ height: +e.target.value })}
        />
      </label>
      <label>
        Wave{' '}
        <input
          type="range"
          min=".25"
          max="6"
          step=".25"
          value={f.waveZoom ?? 1}
          onChange={(e) => patch({ waveZoom: +e.target.value })}
        />
      </label>
      <select
        aria-label="Bounce processing"
        value={printing}
        onChange={(e) => setPrint(e.target.value as PrintMode)}
      >
        {['Dry Vocal', 'Vocal with Clip Processing', 'Vocal with Effects'].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <button onClick={() => execute(() => printComp(p, f, audio.assets, printing))}>
        Bounce to New Track
      </button>
    </fieldset>
  );
  const selection = (
    <fieldset className="tf-tools tf-selection" disabled={disabled}>
      {audition && (
        <button onClick={cancel}>
          <Square size={12} />
          {audition}
        </button>
      )}
      {candidate ? (
        <>
          <button onClick={() => step(-1)}>Previous Take</button>
          <b>{candidate.name}</b>
          <button onClick={() => step(1)}>Next Take</button>
          <button
            aria-pressed={loop}
            onClick={() => {
              repeat(!loop);
              void listen(candidate, span, !solo, !loop);
            }}
          >
            Loop Phrase
          </button>
          <button
            aria-pressed={solo}
            onClick={() => {
              isolate(!solo);
              void listen(candidate, span, solo, loop);
            }}
          >
            {solo ? 'Listen in Mix' : 'Solo Phrase'}
          </button>
          <button aria-pressed={!!f.favoritesOnly} onClick={favorites}>
            Compare Favorites
          </button>
          <button onClick={accept}>Use This Phrase</button>
          <button onClick={cancel}>Cancel</button>
        </>
      ) : (
        <>
          <button disabled={!span || !available.length || playing} onClick={() => choose(available[0])}>
            Compare Phrase
          </button>
          {span ? (
            <>
              <span>
                {ms(span.start, f.rate)} → {ms(span.end, f.rate)} ms
              </span>
              <button disabled={playing} onClick={() => void listen(undefined, span, true, true)}>
                Loop Phrase
              </button>
              <button
                title="Clear phrase"
                onClick={() => {
                  cancel();
                  select(undefined);
                }}
              >
                <X size={14} />
              </button>
            </>
          ) : (
            <small>Drag on the comp to compare · Swipe a take to use it</small>
          )}
          {proxy.muted && <button onClick={() => save(activate(p, f))}>Activate Comp</button>}
        </>
      )}
    </fieldset>
  );
  const editor = inspector && (
    <fieldset className="tf-tools" disabled={disabled}>
      <select value={cut ? index : 0} aria-label="Transition" onChange={(e) => focusCut(+e.target.value)}>
        <option value={0}>All transitions</option>
        {comp.segments.slice(1).map((s, i) => (
          <option key={i} value={i + 1}>
            Cut {i + 1}
          </option>
        ))}
      </select>
      {!!index && cut && (
        <label>
          Position ms{' '}
          <input
            key={cut.start}
            aria-label="Transition position"
            type="number"
            step=".1"
            defaultValue={ms(cut.start, f.rate)}
            onBlur={(e) => {
              if (e.target.value !== '') apply(moveCut(f, index, (+e.target.value * f.rate) / 1000), true);
            }}
          />
        </label>
      )}
      <label>
        Fade ms{' '}
        <input
          key={transition.ms}
          type="number"
          step=".1"
          min="0"
          max="250"
          defaultValue={transition.ms}
          onBlur={(e) => {
            if (+e.target.value !== transition.ms) fade({ ms: clamp(+e.target.value, 0, 250) });
          }}
        />
      </label>
      <select
        aria-label="Crossfade curve"
        value={transition.curve}
        onChange={(e) => fade({ curve: e.target.value as Crossfade['curve'] })}
      >
        {['Equal power', 'Linear', 'Custom'].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      {transition.curve === 'Custom' && (
        <label>
          Shape{' '}
          <input
            type="number"
            step=".1"
            min=".1"
            max="10"
            key={transition.shape}
            defaultValue={transition.shape}
            onBlur={(e) => fade({ shape: clamp(+e.target.value, 0.1, 10) })}
          />
        </label>
      )}
      <button aria-pressed={transition.zero} onClick={() => fade({ zero: !transition.zero })}>
        Zero crossing
      </button>
      {cut?.transition && (
        <button
          onClick={() =>
            apply(
              setSegments(
                f,
                comp.segments.map((x, i) => (i === index ? { ...x, transition: undefined } : x)),
              ),
              true,
            )
          }
        >
          Use default
        </button>
      )}
    </fieldset>
  );

  function actionMenu(t: Take) {
    return (
      <select
        disabled={disabled}
        value=""
        aria-label={'Actions ' + t.name}
        onChange={(e) => void act(t, e.target.value)}
      >
        <option value="" disabled>
          •••
        </option>
        {actions.map((a) => (
          <option
            disabled={
              (a === 'Use Selected Region' && !span) ||
              (playing && ['Listen in Mix', 'Preview', 'Solo Raw', 'Edit Pitch'].includes(a))
            }
            key={a}
          >
            {a}
          </option>
        ))}
      </select>
    );
  }
  const laneStyle = { width: w, marginLeft: full ? 0 : f.start * zoom };
  const node = (
    <div ref={viewport} className={'tf-wrap' + (full ? ' tf-full' : '')} aria-label={'Take Folder ' + f.name}>
      <div className="tf-pin">
        {controls}
        {selection}
        {editor}
        {context && (
          <fieldset className="tf-tools" disabled={disabled}>
            <button onClick={() => menu(undefined)}>
              <X size={14} />
              {context.name}
            </button>
            {actions.map((a) => (
              <button key={a} onClick={() => void act(context, a)}>
                {a}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      <div className="tf-row tf-main" style={{ height: height + 6 }}>
        <div className="tf-header">
          <strong>{comp.name}</strong>
          <small>{busy ? 'Updating…' : comp.segments.length + ' regions'}</small>
        </div>
        <div className="tf-lane" aria-label="Comp waveform" style={laneStyle} {...handlers()}>
          <LaneWave
            clip={proxy}
            audio={audio}
            width={(main / n) * w}
            color="#b4ffe8"
            scale={f.waveZoom ?? 1}
          />
          {comp.segments.map((seg, i) => {
            const take = f.takes.find((t) => t.id === seg.takeId)!;
            return (
              <div key={i} style={{ ...area(seg, n), color: hue(take) }} className="tf-seg">
                <span>{two(take.number)}</span>
              </div>
            );
          })}
          {comp.segments.slice(1).map((seg, i) => (
            <i
              key={i}
              data-cut={i + 1}
              className="tf-cut"
              title={'Move cut ' + (i + 1)}
              style={{ left: (seg.start / n) * 100 + '%' }}
            >
              ×
            </i>
          ))}
          {span && <i className="tf-selection-area" style={area(span, n)} />}
        </div>
      </div>
      {picks.map((t) => (
        <div
          key={t.id}
          className={'tf-row' + (candidate?.id === t.id ? ' comparing' : '')}
          style={{ height }}
          onContextMenu={(e) => {
            e.preventDefault();
            menu(t);
          }}
        >
          <div className="tf-header">
            <button
              disabled={disabled}
              aria-label={'Favorite ' + t.name}
              aria-pressed={t.favorite}
              onClick={() => updateTake(t, { favorite: !t.favorite })}
            >
              <Star size={14} fill={t.favorite ? 'currentColor' : 'none'} />
            </button>
            <button
              className="tf-name"
              title={'Solo Raw · ' + t.name}
              disabled={disabled || playing}
              onClick={() => void listen(t)}
            >
              <span style={{ color: hue(t) }}>{t.name}</span>
              {t.partial && <small>PARTIAL</small>}
            </button>
            {actionMenu(t)}
          </div>
          <div className="tf-lane" aria-label={'Swipe ' + t.name} style={laneStyle} {...handlers(t)}>
            <LaneWave
              clip={t}
              audio={audio}
              width={(w * t.recording.frames) / n}
              color={hue(t)}
              scale={f.waveZoom ?? 1}
            />
            {comp.segments
              .filter((s) => s.takeId === t.id)
              .map((s) => (
                <i key={s.start} className="tf-picked" style={{ ...area(s, n), color: hue(t) }} />
              ))}
            {candidate?.id === t.id && span && <i className="tf-selection-area" style={area(span, n)} />}
            {t.markers.map((m, i) => (
              <button
                key={i}
                disabled={disabled || playing}
                title={'Play marker at ' + ms(m.frame, f.rate) + ' ms'}
                className="tf-marker"
                style={{ left: (m.frame / n) * 100 + '%' }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() =>
                  void listen(t, {
                    start: Math.max(0, m.frame - f.rate),
                    end: Math.min(t.recording.frames, m.frame + 2 * f.rate),
                  })
                }
              >
                ★
              </button>
            ))}
          </div>
        </div>
      ))}
      {!picks.length && (
        <button className="tf-empty" onClick={favorites}>
          No favorites · show all takes
        </button>
      )}
    </div>
  );
  return full ? createPortal(node, document.querySelector('.v-studio')!) : node;
}
