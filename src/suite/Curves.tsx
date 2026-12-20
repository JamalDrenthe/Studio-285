import { useRef, useState } from 'react';
import { valueAt, patterns, type Lane, type Point, type Device } from './spec';
import { custom } from './edit';
let clipboard: Lane | undefined;
export function Curve({
  label,
  lane,
  commit,
  base = 0,
  min = 0,
  max = 1,
  span = 1,
  step = false,
  play = 0,
}: {
  label: string;
  lane: Lane;
  commit: (lane: Lane) => void;
  base?: number;
  min?: number;
  max?: number;
  span?: number;
  step?: boolean;
  play?: number;
}) {
  const [snap, setSnap] = useState(true),
    [moving, drag] = useState<Point[]>();
  const hit = useRef(-1),
    selected = useRef<number[]>([]),
    [n, select] = useState(0);
  const points = moving ?? lane.points;
  const line = Array.from(
    { length: 321 },
    (_, i) =>
      i * 2.5 +
      ',' +
      ((max - valueAt({ ...lane, points, off: false }, (span * i) / 320, base)) / (max - min)) * 100,
  ).join(' ');
  function update(e: React.PointerEvent<SVGSVGElement>, down = false) {
    const el = e.currentTarget,
      box = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
      y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    const t = (snap ? Math.round(x * 16) / 16 : x) * span,
      v = step ? Math.round(max - (max - min) * y) : max - (max - min) * y;
    if (down) {
      const i = points.findIndex((p) => Math.abs(p[0] / span - x) < 12 / box.width || p[0] === t);
      el.setPointerCapture(e.pointerId);
      if (i < 0) {
        const a = [...points, [t, v] as Point].sort((a, b) => a[0] - b[0]);
        hit.current = a.findIndex((p) => p[0] === t);
        selected.current = [hit.current];
        select(hit.current);
        drag(a);
        return;
      }
      hit.current = i;
      selected.current = e.shiftKey ? [...new Set([...selected.current, i])] : [i];
      select(i);
      return;
    }
    const j = hit.current;
    if (j < 0 || !points[j]) return;
    const shift = v - points[j][1];
    drag(
      points.map((p, i) =>
        selected.current.includes(i)
          ? [
              i === j && t > (points[i - 1]?.[0] ?? -1) && t < (points[i + 1]?.[0] ?? Infinity) ? t : p[0],
              Math.min(max, Math.max(min, p[1] + shift)),
            ]
          : p,
      ),
    );
  }
  return (
    <div className="js-curve">
      <div className="js-row">
        <b>{label}</b>
        <select
          aria-label={label + ' shape'}
          disabled={step}
          value={lane.shape}
          onChange={(e) => commit({ ...lane, shape: e.target.value as Lane['shape'] })}
        >
          <option>linear</option>
          <option>smooth</option>
          <option>step</option>
        </select>
        <button aria-pressed={snap} onClick={() => setSnap(!snap)}>
          Snap
        </button>
        <button
          onClick={() => {
            clipboard = lane;
          }}
        >
          Copy
        </button>
        <button
          onClick={() => {
            if (clipboard)
              commit({
                ...lane,
                points: clipboard.points.filter((q) => q[0] <= span && q[1] >= min && q[1] <= max),
              });
          }}
        >
          Paste
        </button>
        <button
          onClick={() =>
            commit({ ...lane, points: points.map(([x, y]) => [span - x, y] as Point).reverse() })
          }
        >
          Mirror
        </button>
        <button
          onClick={() => commit({ ...lane, points: points.filter((_, i) => !selected.current.includes(i)) })}
        >
          Remove point
        </button>
        <button
          onClick={() => {
            select(0);
            selected.current = [];
            commit({ ...lane, points: [] });
          }}
        >
          Reset lane
        </button>
        <button aria-pressed={!!lane.off} onClick={() => commit({ ...lane, off: !lane.off })}>
          Bypass lane
        </button>
        {points[n] && (
          <small>
            {points[n][0].toFixed(3)} · {points[n][1].toFixed(2)}
          </small>
        )}
      </div>
      <div className="js-row">
        <button
          type="button"
          disabled={points.length >= 1024}
          onClick={() => {
            const edges = [0, ...points.map(([x]) => x), span];
            let index = 0;
            for (let i = 1; i < edges.length - 1; i++)
              if (edges[i + 1] - edges[i] > edges[index + 1] - edges[index]) index = i;
            const time = (edges[index] + edges[index + 1]) / 2;
            const value = valueAt({ ...lane, points, off: false }, time, base);
            const next = points.slice();
            next.splice(index, 0, [time, step ? Math.round(value) : value]);
            selected.current = [index];
            select(index);
            commit({ ...lane, points: next });
          }}
        >
          Add point
        </button>
        {points.length > 0 && (
          <select
            aria-label={label + ' point'}
            value={n}
            onChange={(e) => {
              const index = Number(e.target.value);
              select(index);
              selected.current = [index];
            }}
          >
            {points.map((_, i) => (
              <option key={i} value={i}>
                Point {i + 1}
              </option>
            ))}
          </select>
        )}
        {points[n] && (
          <label>
            Value
            <input
              aria-label={label + ' value'}
              type="range"
              min={min}
              max={max}
              step={step ? 1 : (max - min) / 1000}
              value={points[n][1]}
              onChange={(e) => {
                const next = points.slice();
                next[n] = [points[n][0], Number(e.target.value)];
                commit({ ...lane, points: next });
              }}
            />
          </label>
        )}
      </div>
      <svg
        className="js-wave"
        viewBox="0 0 800 100"
        preserveAspectRatio="none"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => update(e, true)}
        onPointerMove={(e) => {
          if (e.buttons) update(e);
        }}
        onPointerCancel={() => {
          drag(undefined);
          hit.current = -1;
        }}
        onPointerUp={() => {
          if (moving) commit({ ...lane, points: moving });
          drag(undefined);
          hit.current = -1;
        }}
      >
        <polyline points={line} fill="none" stroke="var(--mint)" strokeWidth="2" />
        {points.map(([x, y], i) => (
          <circle
            cx={(x / span) * 800}
            cy={((max - y) / (max - min)) * 100}
            r={6}
            fill={selected.current.includes(i) ? '#ffc16c' : '#ccd7ff'}
            key={i}
          />
        ))}
        <path d={'M' + play * 800 + ' 0v100'} stroke="#ffb766" strokeWidth="2" />
      </svg>
    </div>
  );
}
export function Grid({ d, edit, play }: { d: Device; edit: (d: Device) => void; play: number }) {
  const curves = d.curves ?? custom(),
    index = d.params.pattern,
    item = curves[index];
  const change = (patch: Partial<typeof item>) =>
    edit({ ...d, curves: curves.map((v, i) => (i === index ? { ...item, ...patch } : v)) });
  return (
    <>
      <div className="js-pads">
        {curves.map((v, i) => (
          <button
            key={i}
            style={{ borderLeft: '4px solid ' + v.color }}
            aria-pressed={i === index}
            onClick={() =>
              edit({
                ...d,
                preset: patterns[i],
                params: { ...d.params, pattern: i, length: [1, 2, 3, 6, 7, 10].includes(i) ? 2 : 0 },
              })
            }
          >
            {i + 1} · {v.name}
          </button>
        ))}
      </div>
      <div className="js-row">
        <input
          type="text"
          aria-label="Pattern name"
          maxLength={64}
          value={item.name}
          onChange={(e) => change({ name: e.target.value })}
        />
        <input
          aria-label="Pad color"
          type="color"
          value={item.color}
          onChange={(e) => change({ color: e.target.value })}
        />
        <button
          onClick={() =>
            edit({
              ...d,
              range: undefined,
              automation: undefined,
              curves: curves.map((q, i) => (i ? q : custom()[0])),
              params: { ...d.params, pattern: 0 },
              preset: 'Normal',
            })
          }
        >
          Return to Normal
        </button>
        <small>Draw to replace the preset lane. Shift selects multiple points.</small>
      </div>
      <Curve label="TIME · delay" lane={item.time} commit={(time) => change({ time })} play={play} />
      <Curve label="VOLUME" lane={item.volume} commit={(volume) => change({ volume })} base={1} play={play} />
    </>
  );
}
