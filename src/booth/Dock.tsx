import {dockKey,useWorkspace} from './workspace';
import { useEffect, useRef, useState } from 'react';
import './dock.css';
const positions = ['Default', 'Left', 'Right', 'Float', 'Rail'] as const;
type Position = (typeof positions)[number];
type DockState = { position: Position; pin: boolean; x: number; y: number };
const initial: DockState = { position: 'Default', pin: false, x: 70, y: 20 };
function read(key: string): DockState {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      value &&
      positions.includes(value.position) &&
      typeof value.pin === 'boolean' &&
      Number.isFinite(value.x) &&
      Number.isFinite(value.y)
    )
      return value;
  } catch {}
  return initial;
}
export function Dock({ name }: { name: 'Browser' | 'Inspector' | 'Vocal racks' }) {
  const preset=useWorkspace(s=>name==='Vocal racks'?s.vocal:s.production);
  const key=dockKey(name,preset);
  return <Panel key={key} storageKey={key} name={name}/>;
}
function Panel({storageKey:key,name}:{storageKey:string;name:string}){
  const [dock, set] = useState(() => read(key));
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  function change(next: DockState) {
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {}
  }
  useEffect(() => {
    const panel = handle.current!.parentElement!;
    panel.dataset.jdDock = dock.position;
    panel.style.setProperty('--dock-x', dock.x + 'vw');
    panel.style.setProperty('--dock-y', dock.y + 'dvh');
  }, [dock]);
  useEffect(() => {
    const reset = () => change(initial);
    window.addEventListener('jd-reset-docks', reset);
    return () => window.removeEventListener('jd-reset-docks', reset);
  }, [key]);
  return (
    <div ref={handle} className="jd-dock">
      {dock.position === 'Rail' ? (
        <button aria-label={'Expand ' + name} onClick={() => change(initial)}>
          »
        </button>
      ) : (
        <>
          <button
            type="button"
            aria-label={'Move ' + name}
            title="Drag to either side or float in the middle"
            disabled={dock.pin}
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerCancel={() => (drag.current = null)}
            onPointerUp={(e) => {
              const origin = drag.current;
              drag.current = null;
              if (!origin || Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 8) return;
              change({
                ...dock,
                position:
                  e.clientX < innerWidth * 0.15 ? 'Left' : e.clientX > innerWidth * 0.85 ? 'Right' : 'Float',
                x: Math.max(0, (100 * (e.clientX - 22)) / innerWidth),
                y: Math.max(0, (100 * (e.clientY - 20)) / innerHeight),
              });
            }}
          >
            ⠿
          </button>
          <select
            aria-label={name + ' position'}
            value={dock.position}
            disabled={dock.pin}
            onChange={(e) => change({ ...dock, position: e.target.value as Position })}
          >
            {positions.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button
            aria-pressed={dock.pin}
            aria-label={'Pin ' + name}
            onClick={() => change({ ...dock, pin: !dock.pin })}
          >
            {dock.pin ? 'Unpin' : 'Pin'}
          </button>
        </>
      )}
    </div>
  );
}
