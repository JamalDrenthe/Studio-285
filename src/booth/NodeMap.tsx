import { useLayoutEffect, useRef, useState } from 'react';
import { catalog, groups } from './catalog.js';

const polar = (i: number, n: number, r: number) => {
  const a = (i * 2 * Math.PI) / n;
  return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
};

export function NodeMap({
  idx,
  layout,
  focus,
  open,
}: {
  idx: number;
  layout: string;
  focus: (i: number) => void;
  open: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  useLayoutEffect(() => {
    const el = area.current!;
    function center() {
      const node = el.querySelector('[aria-pressed=true]')?.getBoundingClientRect();
      if (!node) return;
      const frame = el.getBoundingClientRect();
      el.scrollLeft += node.left + node.width / 2 - frame.left - el.clientWidth / 2;
      el.scrollTop += node.top + node.height / 2 - frame.top - el.clientHeight / 2;
    }
    center();
    const resize = new ResizeObserver(center);
    resize.observe(el);
    return () => resize.disconnect();
  }, [idx, zoom, layout]);
  return (
    <div className="jb-map">
      <div
        className="jb-map-frame"
        ref={area}
        onPointerDown={(e) => {
          if (
            e.pointerType !== 'mouse' ||
            e.button !== 0 ||
            zoom === 1 ||
            (e.target as Element).closest('[role=button]')
          )
            return;
          const el = e.currentTarget;
          drag.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
          el.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) {
            e.currentTarget.scrollLeft = d.l + d.x - e.clientX;
            e.currentTarget.scrollTop = d.t + d.y - e.clientY;
          }
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <svg
          viewBox="0 0 100 100"
          aria-label="Effect catalog"
          style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}
        >
          {catalog.map((s, i) => {
            const { x, y } = polar(i, catalog.length, layout === 'Mesh' ? 17 + (i % 4) * 9 : 44);
            const hub = polar(s.group, groups.length, layout === 'Mesh' ? 11 : 21);
            return (
              <g key={i} style={{ color: groups[s.group][1] }}>
                <path
                  d={`M50 50 L${hub.x} ${hub.y} L${x} ${y}`}
                  stroke="currentColor"
                  fill="none"
                  strokeWidth={idx === i ? 0.34 : 0.1}
                  opacity={idx === i ? 1 : 0.4}
                  pointerEvents="none"
                />
                <circle
                  cx={x}
                  cy={y}
                  r={idx === i ? 2.15 : 1.88}
                  stroke="currentColor"
                  strokeWidth=".2"
                  fill={idx === i ? '#488c92' : '#101e31'}
                  role="button"
                  aria-label={s.name}
                  aria-pressed={idx === i}
                  tabIndex={idx === i ? 0 : -1}
                  onClick={() => focus(i)}
                  onDoubleClick={open}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      focus(i);
                      open();
                      return;
                    }
                    const step = ['ArrowDown', 'ArrowRight'].includes(e.key)
                      ? 1
                      : ['ArrowUp', 'ArrowLeft'].includes(e.key)
                        ? -1
                        : 0;
                    if (!step && e.key !== ' ') return;
                    e.preventDefault();
                    const j = (i + step + catalog.length) % catalog.length;
                    focus(j);
                    area.current
                      ?.querySelectorAll<SVGCircleElement>('[role=button]')
                      [j]?.focus({ preventScroll: true });
                  }}
                >
                  <title>{s.name}</title>
                </circle>
                <text
                  x={x}
                  y={y + 0.62}
                  textAnchor="middle"
                  fill="currentColor"
                  fontSize="1.8"
                  pointerEvents="none"
                >
                  {i + 1}
                </text>
              </g>
            );
          })}
          {layout === 'Radial' &&
            groups.map(([name, color], i) => {
              const { x, y } = polar(i, groups.length, 21);
              return (
                <g key={name} pointerEvents="none">
                  <circle cx={x} cy={y} r="6.8" fill="#091427" stroke={color} strokeWidth=".2" />
                  <text x={x} y={y + 0.65} fill={color} textAnchor="middle" fontSize="1.55">
                    {name.split(' ')[0]}
                  </text>
                </g>
              );
            })}
          <circle cx="50" cy="50" r="8" fill="#081529" stroke="#75fddd" strokeWidth=".2" />
          <text x="50" y="51" fill="#75fddd" textAnchor="middle" fontSize="2.4">
            JD 285
          </text>
        </svg>
      </div>
      <div className="jb-row">
        <button aria-label="Zoom out graph" disabled={zoom === 1} onClick={() => setZoom(zoom - 1)}>
          −
        </button>
        <button onClick={() => setZoom(1)}>Fit · {zoom * 100}%</button>
        <button aria-label="Zoom in graph" disabled={zoom === 5} onClick={() => setZoom(zoom + 1)}>
          +
        </button>
        <small>Catalog relationships · Flow shows project routes</small>
      </div>
    </div>
  );
}
