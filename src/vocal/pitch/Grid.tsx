import { useRef, useState, useMemo, type PointerEvent } from 'react';
import { label, names, target, within, type Pitch, type Point } from './model';
import { clamp } from '../model';
type Props = {
  d: Pitch;
  source: AudioBuffer;
  measured?: Pitch;
  a: number;
  b: number;
  selected: number[];
  select: (v: number[]) => void;
  change: (v: Pitch) => void;
  melody: boolean;
  graph: boolean;
  snap: boolean;
  zoom: number;
  position: number;
};
export function Grid({
  d,
  source,
  measured,
  a,
  b,
  selected,
  select,
  change,
  melody,
  graph,
  snap,
  zoom,
  position,
}: Props) {
  const visible = d.notes.flatMap((n, i) => (within(n, a, b) ? [i] : []));
  const pitches = visible.flatMap((i) => [d.notes[i].center, target(d.notes[i], d)]);
  if (measured)
    for (const n of measured.notes)
      if (within(n, (a * measured.rate) / d.rate, (b * measured.rate) / d.rate)) pitches.push(n.center);
  const lo = Math.max(0, Math.floor(Math.min(...pitches, pitches.length ? 128 : 55)) - 3);
  const hi = Math.min(127, Math.ceil(Math.max(...pitches, pitches.length ? 0 : 67)) + 3);
  const h = Math.max(11, hi - lo + 1) * 22,
    w = 950 * zoom;
  const x = (t: number) => (w * (t - a)) / (b - a),
    y = (v: number) => 22 * (hi - v + 0.5);
  const drag = useRef<{ start: number; id: number; ids: number[]; moved: number } | null>(null);
  const [delta, setDelta] = useState(0);
  const drawing = useRef<Point[] | null>(null);
  const [ink, setInk] = useState<Point[]>([]);
  function point(e: PointerEvent<SVGSVGElement>): Point {
    const box = e.currentTarget.getBoundingClientRect(),
      v = hi + 0.5 - ((e.clientY - box.top) * h) / box.height / 22;
    return [
      Math.round(a + clamp((e.clientX - box.left) / box.width, 0, 1) * (b - a)),
      clamp(snap ? Math.round(v) : v, 0, 127),
    ];
  }
  const wave = useMemo(() => {
    const data = source.getChannelData(0),
      scale = source.sampleRate / d.rate;
    const step = ((b - a) * scale) / w;
    let path = '';
    for (let i = 0; i < w; i++) {
      let max = 0;
      const pos = Math.floor(a * scale + step * i);
      for (let j = pos; j < pos + step; j += Math.max(1, Math.floor(step / 60)))
        max = Math.max(max, Math.abs(data[j] ?? 0));
      path += 'M' + i + ' ' + Math.round(h * (0.5 - max * 0.5)) + 'v' + Math.round(h * max);
    }
    return path;
  }, [source, a, b, w, h, d.rate]);
  let trace = '',
    line = false;
  for (let j = Math.ceil(a / d.hop); j * d.hop < b && j < d.f0.length; j++) {
    const m = d.f0[j];
    if (m) trace += (line ? 'L' : 'M') + x(j * d.hop).toFixed(1) + ' ' + y(m / 100).toFixed(1);
    line = !!m;
  }
  const measuredTrace = useMemo(() => {
    if (!measured) return '';
    let path = '',
      line = false;
    const dt = (measured.hop * d.rate) / measured.rate;
    for (let i = Math.ceil(a / dt); i * dt < b && i < measured.f0.length; i++) {
      const m = measured.f0[i];
      if (m) path += (line ? 'L' : 'M') + x(i * dt).toFixed(1) + ' ' + y(m / 100).toFixed(1);
      line = !!m;
    }
    return path;
  }, [measured, a, b, w, hi, d.rate]);
  const move = (ids: number[], delta: number) =>
    change({
      ...d,
      notes: d.notes.map((n, i) =>
        ids.includes(i) && !n.locked ? { ...n, manual: clamp(target(n, d) + delta, 0, 127) } : n,
      ),
    });
  const points = ink.length ? ink : d.points;
  return (
    <div className="jd-grid">
      <svg
        viewBox={'0 0 ' + w + ' ' + h}
        style={{ width: zoom * 100 + '%', height: h }}
        preserveAspectRatio="none"
        aria-label="Pitch and time"
        data-graph={graph}
        onPointerDown={(e) => {
          if (graph) {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = [point(e)];
            setInk(drawing.current);
          }
        }}
        onPointerMove={(e) => {
          if (drawing.current) {
            const p = point(e),
              last = drawing.current.at(-1)!;
            if (Math.abs(p[0] - last[0]) > d.hop * 0.5) {
              drawing.current.push(p);
              setInk([...drawing.current]);
            }
          }
          const g = drag.current;
          if (g) {
            const v = (g.start - e.clientY) / 22;
            g.moved = e.altKey ? Math.round(v * 100) / 100 : Math.round(v);
            setDelta(g.moved);
          }
        }}
        onPointerUp={() => {
          if (drag.current?.moved) move(drag.current.ids, drag.current.moved);
          drag.current = null;
          setDelta(0);
          const stroke = drawing.current;
          if (stroke) {
            const t = stroke.map((p) => p[0]),
              l = Math.min(...t),
              r = Math.max(...t);
            const all = new Map([...d.points.filter((p) => p[0] < l || p[0] > r), ...stroke]);
            change({ ...d, points: [...all].sort((a, b) => a[0] - b[0]).slice(0, 20000), mode: 'graph' });
            drawing.current = null;
            setInk([]);
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
          drawing.current = null;
          setDelta(0);
          setInk([]);
        }}
      >
        {Array.from({ length: h / 22 }, (_, i) => (
          <g key={i}>
            <rect
              y={22 * i}
              width={w}
              height={21}
              fill={names[(hi - i + 120) % 12].length === 2 ? '#101722' : '#17202e'}
            />
            <text x="5" y={22 * i + 15} fill="#a4b4c9" fontSize="11">
              {label(hi - i)}
            </text>
          </g>
        ))}
        {Array.from({ length: 8 * zoom }, (_, i) => (
          <g key={i}>
            <path d={'M' + (w * i) / 8 / zoom + ' 0v' + h} stroke="#344153" />
            <text x={(w * i) / 8 / zoom + 33} y="14" fontSize="11" fill="#8496af">
              {((a + (i * (b - a)) / 8 / zoom) / d.rate).toFixed(2)} s
            </text>
          </g>
        ))}
        <path d={wave} stroke="#8aa7cd" opacity=".17" strokeWidth="1.5" />
        {visible.map((i) => {
          const n = d.notes[i],
            chosen = selected.includes(i),
            goal = target(n, d) + (chosen && !n.locked ? delta : 0),
            cx = x(n.a),
            length = Math.max(5, x(n.b) - cx),
            cy = y(goal);
          const r = melody ? Math.min(18, 5 + n.level * 57) : 9;
          return (
            <g
              key={i}
              role="button"
              aria-label={'Note ' + (i + 1) + ' ' + label(goal)}
              tabIndex={0}
              aria-pressed={chosen}
              style={{ cursor: 'ns-resize', pointerEvents: graph ? 'none' : 'auto' }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') select([i]);
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  move([i], e.key === 'ArrowUp' ? 1 : -1);
                }
              }}
              onDoubleClick={() => {
                if (!n.locked) move([i], Math.round(n.center) - target(n, d));
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const ids = e.shiftKey
                  ? chosen
                    ? selected.filter((j) => j !== i)
                    : [...selected, i]
                  : chosen
                    ? selected
                    : [i];
                select(ids);
                drag.current = { start: e.clientY, id: i, ids, moved: 0 };
              }}
            >
              {melody ? (
                <path
                  d={
                    'M' +
                    cx +
                    ' ' +
                    cy +
                    'q0 ' +
                    -r +
                    ' ' +
                    length * 0.2 +
                    ' ' +
                    -r +
                    'q' +
                    length * 0.35 +
                    ' ' +
                    -r * 0.45 +
                    ' ' +
                    length * 0.65 +
                    ' ' +
                    r * 0.35 +
                    'Q' +
                    (cx + length) +
                    ' ' +
                    (cy - r * 0.8) +
                    ' ' +
                    (cx + length) +
                    ' ' +
                    cy +
                    'q0 ' +
                    r +
                    ' ' +
                    -length * 0.2 +
                    ' ' +
                    r +
                    'q' +
                    -length * 0.4 +
                    ' ' +
                    r * 0.5 +
                    ' ' +
                    -length * 0.67 +
                    ' ' +
                    -r * 0.25 +
                    'Q' +
                    cx +
                    ' ' +
                    (cy + r * 0.8) +
                    ' ' +
                    cx +
                    ' ' +
                    cy +
                    'Z'
                  }
                  fill={chosen ? 'var(--ink)' : '#526082'}
                  fillOpacity={0.65}
                  stroke={chosen ? '#eefaff' : '#8fa6c9'}
                  strokeWidth={chosen ? 1.8 : 1}
                />
              ) : (
                <rect
                  x={cx}
                  y={cy - r}
                  width={length}
                  height={r * 2}
                  rx={melody ? r : 4}
                  fill={chosen ? 'var(--ink)' : '#526082'}
                  fillOpacity={chosen ? 0.58 : 0.62}
                  stroke={chosen ? '#eefaff' : '#8fa6c9'}
                  strokeWidth={chosen ? 1.8 : 1}
                />
              )}
              {length > 42 && (
                <text x={cx + 6} y={cy - 2} fontSize="11" fill="white">
                  {label(goal)} {n.locked ? '▣' : n.midi !== undefined ? 'MIDI' : ''}
                </text>
              )}
              <path
                d={'M' + cx + ' ' + cy + 'h' + length}
                fill="none"
                stroke="#ffc179"
                strokeWidth="2"
                strokeDasharray="8 4"
              />
              {n.midi !== undefined && (
                <path d={'M' + cx + ' ' + y(n.midi) + 'h' + length} stroke="#b09aff" strokeWidth={4} />
              )}
            </g>
          );
        })}
        <path d={trace} stroke="#d2fff5" strokeWidth="1.6" fill="none" pointerEvents="none" />
        {measuredTrace && (
          <path
            aria-label="Measured output"
            d={measuredTrace}
            stroke="#bc99ff"
            strokeDasharray="2 3"
            strokeWidth="2.6"
            fill="none"
            pointerEvents="none"
          />
        )}
        <polyline
          points={points.map(([t, m]) => x(t) + ',' + y(m)).join(' ')}
          stroke="#f59ace"
          strokeWidth="2"
          fill="none"
          pointerEvents="none"
        />
        {graph &&
          points.map(([t, m], i) => (
            <circle
              key={i}
              cx={x(t)}
              cy={y(m)}
              r="5"
              fill="#ffb5d4"
              onPointerDown={(e) => {
                e.stopPropagation();
                change({ ...d, points: d.points.filter((p) => p[0] !== t) });
              }}
            />
          ))}
        {position >= a && <path d={'M' + x(position) + ' 0v' + h} stroke="#fff" strokeWidth={2} />}
      </svg>
      {drag.current && delta !== 0 && (
        <output>
          {label(d.notes[drag.current.id].center)} → {label(target(d.notes[drag.current.id], d) + delta)} ·{' '}
          {Math.round((target(d.notes[drag.current.id], d) + delta - d.notes[drag.current.id].center) * 100)} ct
        </output>
      )}
    </div>
  );
}
