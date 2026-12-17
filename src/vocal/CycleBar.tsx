import { useRef, useState } from 'react';
import { Repeat2, Star, Mic, Headphones, Flag, ChevronDown, Drum as Metronome, Timer } from 'lucide-react';
import { clamp, type Clip, type CycleRange, type Session, type TakeFolder } from './model';
import { cycleGrid } from './cycle';
import { sectionSpan } from './sections';
import { time } from './Controls';
import type { Region } from './regions';

type Options = { p: Session; r: CycleRange; set: (r: CycleRange) => void; locked: boolean };
const fmt = (x: number) => String(+x.toFixed(3));
export function CycleSummary({ p, r }: { p: Session; r: Region }) {
  const { ticks, bar, beat } = cycleGrid(p),
    a = ticks(r.start),
    z = ticks(r.end);
  return (
    <output className="cy-summary">
      Bar {fmt(1 + a / bar)} → {fmt(1 + z / bar)}{' '}
      <em>
        {time(r.start)} → {time(r.end)}
      </em>
      <span>
        {fmt((z - a) / bar)} bars · {fmt((z - a) / beat)} beats · {fmt(r.end - r.start)} s
      </span>
    </output>
  );
}
export function CycleRail({ p, r, set, locked, zoom }: { zoom: number } & Options) {
  const drag = useRef<{ mode: string; at: number; initial: CycleRange } | null>(null);
  const [draft, draw] = useState<CycleRange>();
  const grid = cycleGrid(p),
    shown = draft ?? r;
  const pos = (e: React.PointerEvent<HTMLDivElement>) =>
    clamp((e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom, 0, 1200);
  function move(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const { initial, mode, at } = d;
    let start = initial.start,
      end = initial.end;
    const x = grid.snap(pos(e), initial.snap);
    if (mode === 'move') {
      const span = grid.ticks(end) - grid.ticks(start);
      start = Math.max(0, grid.snap(start + pos(e) - at, initial.snap));
      end = initial.musical ? grid.seconds(grid.ticks(start) + span) : start + end - initial.start;
      if (end > 1200) {
        start -= end - 1200;
        end = 1200;
      }
    } else if (mode === 'start') start = clamp(x, Math.max(0, end - 590), end - 0.01);
    else if (mode === 'end') end = clamp(x, start + 0.01, Math.min(start + 590, 1200));
    else {
      const a = grid.snap(at, initial.snap);
      start = Math.min(a, x);
      end = Math.max(a, x);
      if (end === start) end = grid.bars(start, 1).end;
    }
    return { ...initial, start, end, enabled: true, musical: initial.snap !== 'Free' };
  }
  return (
    <div className="cy-rail">
      <div className="cy-label">
        <Repeat2 size={14} />
        {r.enabled ? 'CYCLE' : 'DRAG TO CYCLE'}
      </div>
      <div
        className="cy-draw"
        aria-label="Cycle area"
        title="Drag to set cycle · drag edges to resize"
        onPointerDown={(e) => {
          if (locked || e.button !== 0 || !e.isPrimary) return;
          drag.current = {
            mode: (e.target as HTMLElement).closest<HTMLElement>('[data-edge]')?.dataset.edge ?? 'draw',
            at: pos(e),
            initial: r,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) draw(move(e));
        }}
        onPointerCancel={() => {
          drag.current = null;
          draw(undefined);
        }}
        onPointerUp={(e) => {
          const next = move(e);
          drag.current = null;
          draw(undefined);
          if (next) set(next);
        }}
      >
        {(p.cycle || draft) && (
          <div
            data-edge="move"
            className={'cy-block' + (shown.enabled ? ' enabled' : '')}
            style={{ left: shown.start * zoom, width: (shown.end - shown.start) * zoom }}
          >
            <i data-edge="start" title="Cycle start" />
            <span>↻</span>
            <i data-edge="end" title="Cycle end" />
          </div>
        )}
      </div>
      {draft && (
        <div className="cy-tip">
          <CycleSummary p={p} r={draft} />
        </div>
      )}
    </div>
  );
}

type Actions = Options & {
  cursor: number;
  clip?: Clip;
  region?: Region;
  toggle: () => void;
  click: () => void;
  count: (n: 0 | 1 | 2) => void;
};
export function CycleButtons({
  p,
  r,
  toggle,
  locked,
  click,
  count,
}: Pick<Actions, 'p' | 'r' | 'toggle' | 'locked' | 'click' | 'count'>) {
  return (
    <div className="cy-transport">
      <button
        className="cy-toggle"
        aria-label="Cycle"
        title="Cycle · C"
        disabled={locked}
        aria-pressed={r.enabled}
        onClick={toggle}
      >
        <Repeat2 size={19} />
      </button>
      <button
        disabled={locked}
        title="Metronome"
        aria-label="Metronome"
        aria-pressed={!!p.productionTempo?.metronomeEnabled}
        onClick={click}
      >
        <Metronome size={17} />
      </button>
      <button
        disabled={locked}
        title="Count in · 0, 1 or 2 bars"
        aria-label="Count in bars"
        aria-pressed={!!r.countIn}
        onClick={() => count(([1, 2, 0] as const)[r.countIn])}
      >
        <Timer size={15} />
        {r.countIn}
      </button>
    </div>
  );
}
export function CycleOptions({
  p,
  r,
  locked,
  set,
  cursor,
  clip,
  region,
  count,
}: Omit<Actions, 'click' | 'toggle'>) {
  const [details, expand] = useState(false);
  const { bars } = cycleGrid(p);
  const [custom, customize] = useState(false);
  const choose = (span: Region) =>
    set({ ...r, start: span.start, end: span.end, musical: false, enabled: true });
  return (
    <div className="cy-options">
      <div className="cy-top">
        <button
          className="cy-menu"
          aria-label="Cycle options"
          aria-expanded={details}
          onClick={() => expand(!details)}
        >
          Cycle <ChevronDown size={13} />
        </button>
        <fieldset disabled={locked}>
          {[1, 2, 4, 8, 16].map((n) => (
            <button
              key={n}
              title={'Cycle ' + n + ' bar' + (n > 1 ? 's' : '')}
              aria-label={'Cycle ' + n + ' Bar' + (n > 1 ? 's' : '')}
              onClick={() => set({ ...r, ...bars(cursor, n) })}
            >
              {n}
            </button>
          ))}
          <small>bars</small>
          <select
            aria-label="Cycle snap"
            value={r.snap}
            onChange={(e) => set({ ...r, snap: e.target.value as CycleRange['snap'] })}
          >
            {['Bar', 'Half bar', 'Beat', '1/8', '1/16', 'Free'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Recording passes"
            value={custom || ![0, 2, 3, 4, 8, 16].includes(r.passes) ? 'custom' : r.passes}
            onChange={(e) => {
              const v = e.target.value;
              customize(v === 'custom');
              set({ ...r, passes: v === 'custom' ? r.passes || 5 : +v });
            }}
          >
            <option value="0">Until Stop</option>
            {[2, 3, 4, 8, 16].map((n) => (
              <option key={n} value={n}>
                {n} takes
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
          {(custom || ![0, 2, 3, 4, 8, 16].includes(r.passes)) && (
            <input
              type="number"
              aria-label="Fixed passes"
              min="1"
              value={r.passes}
              onChange={(e) => set({ ...r, passes: Math.max(1, Math.floor(+e.target.value)) })}
            />
          )}
        </fieldset>
        <CycleSummary p={p} r={r} />
      </div>
      {details && (
        <fieldset disabled={locked} className="cy-more">
          <select
            aria-label="Count in"
            value={r.countIn}
            onChange={(e) => count(+e.target.value as 0 | 1 | 2)}
          >
            <option value="0">No count in</option>
            <option value="1">1 bar count in</option>
            <option value="2">2 bars count in</option>
          </select>
          <button
            aria-pressed={r.preRoll}
            onClick={() => set({ ...r, preRoll: !r.preRoll, countIn: r.countIn || 1 })}
          >
            Pre-roll
          </button>
          <button
            disabled={!clip}
            onClick={() => clip && choose({ start: clip.start, end: clip.start + clip.length })}
          >
            Cycle Selected Clip
          </button>
          <button disabled={!region} onClick={() => region && choose(region)}>
            Cycle Selected Region
          </button>
          <select
            value=""
            aria-label="Cycle Selected Section"
            onChange={(e) => {
              const m = p.sections?.find((x) => x.id === e.target.value);
              if (m) set({ ...r, ...bars(sectionSpan(p, m).start, m.bars) });
            }}
          >
            <option value="" disabled>
              Cycle Selected Section
            </option>
            {p.sections?.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name} · {s.bar}
              </option>
            ))}
          </select>
          <select
            value=""
            aria-label="Cycle Take Folder"
            onChange={(e) => {
              const f = p.takeFolders?.find((x) => x.id === e.target.value);
              if (f) choose(f);
            }}
          >
            <option value="" disabled>
              Cycle Take Folder
            </option>
            {p.takeFolders?.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} · {time(f.start)}
              </option>
            ))}
          </select>
          {(['start', 'end'] as const).map((k) => (
            <label key={k}>
              {k} s{' '}
              <input
                type="number"
                step=".001"
                min={0}
                key={r[k]}
                defaultValue={fmt(r[k])}
                onBlur={(e) => {
                  if (Math.abs(+e.target.value - r[k]) > 0.00051) choose({ ...r, [k]: +e.target.value });
                  e.target.value = fmt(r[k]);
                }}
              />
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

export type RecStatus = {
  completed: number;
  saved: number;
  number: number;
  marked: boolean;
  finish: boolean;
  error?: string;
};
export function CycleRecording({
  status,
  track,
  monitor,
  mic,
  progress,
  duration,
  finish,
  keep,
}: {
  status: RecStatus;
  track: string;
  monitor: boolean;
  mic: boolean;
  progress: number;
  duration: number;
  finish: () => void;
  keep: () => void;
}) {
  return (
    <div className="cy-rec">
      <strong>REC · {track}</strong>
      <b>TAKE {String(status.number).padStart(2, '0')}</b>
      <span>
        {status.completed} complete · {status.saved} saved
      </span>
      <b>{progress < 0 ? 'Count in' : Math.max(0, duration - progress).toFixed(1) + ' s left'}</b>
      <span>
        <Mic size={13} />
        {mic ? 'On' : 'Off'} <Headphones size={13} />
        {monitor ? 'On' : 'Off'}
      </span>
      <button
        aria-label="Keep This Take"
        disabled={!mic || progress < 0}
        onClick={keep}
        aria-pressed={status.marked}
      >
        <Star size={15} fill={status.marked ? 'currentColor' : 'none'} /> Keep
      </button>
      <button disabled={!mic} aria-pressed={status.finish} onClick={finish}>
        <Flag size={14} />
        {status.finish ? 'Cancel finish' : 'Finish This Take'}
      </button>
      {status.error && <strong role="alert">{status.error}</strong>}
      <i style={{ transform: 'scaleX(' + clamp(progress / duration, 0, 1) + ')' }} />
    </div>
  );
}
