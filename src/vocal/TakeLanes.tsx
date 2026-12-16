import { useMemo, useState, useRef } from 'react';
import { clamp, type Clip, type Session } from './model';
import { editRegion } from './regions';
import type { VocalAudio } from './audio';
export function TakeLanes({
  p,
  audio,
  choose,
  selected,
  listen,
  apply,
}: {
  p: Session;
  audio: VocalAudio;
  selected?: Clip;
  choose: (id: string) => void;
  listen: (b: AudioBuffer, start: number, length: number) => Promise<void>;
  apply: (p: Session) => void;
}) {
  const [a, start] = useState(0),
    [z, end] = useState(1),
    anchor = useRef(0);
  const rows = useMemo(() => {
    if (!selected) return [];
    const source = audio.assets.get(selected.asset);
    if (!source) return [];
    const group = new Map<string, Clip>();
    for (const x of p.clips) {
      if (x.track !== selected.track || x.asset !== selected.asset || !x.name.match(/· Take \d+$/)) continue;
      if ((group.get(x.name)?.length ?? 0) < x.length) group.set(x.name, x);
    }
    const data = source.getChannelData(0);
    return [...group.values()].map((x) => {
      const sr = source.sampleRate * (x.vocalFx?.tempo ?? 1);
      let path = '';
      for (let i = 0; i < 500; i++) {
        const lo = Math.floor(sr * (x.offset + (x.length * i) / 500)),
          hi = Math.floor(sr * (x.offset + (x.length * (i + 1)) / 500));
        let h = 0;
        for (let j = lo; j < hi; j += Math.max(1, Math.floor((hi - lo) / 180))) h = Math.max(h, Math.abs(data[j]));
        h = Math.min(h * 48, 20);
        path += 'M' + i + ' ' + (20 - h) + 'v' + 2 * h;
      }
      return { x, path, source };
    });
  }, [audio, p, selected?.asset, selected?.track]);
  if (rows.length < 2) return null;
  const active = rows.find((v) => v.x.id === selected?.id) ?? rows[0];
  const duration = Math.min(...rows.map((v) => v.x.length)),
    time = (e: React.PointerEvent<SVGSVGElement>, length: number) => {
      const rect = e.currentTarget.getBoundingClientRect();
      return clamp(((e.clientX - rect.left) * length) / rect.width, 0, duration);
    };
  const span = { start: a * duration, end: z * duration };
  return (
    <div style={{ padding: '8px 18px' }}>
      <b>Take lanes · drag across a word</b>
      {rows.map(({ x, path, source }) => (
        <div key={x.id} className="jd-row">
          <button aria-pressed={x === active.x} onClick={() => choose(x.id)}>
            {x.name.split('· ').at(-1)}
          </button>
          <svg
            role="img"
            aria-label={x.name}
            style={{
              flex: 1,
              minWidth: 100,
              background: '#101721',
              height: 42,
              touchAction: 'none',
              cursor: 'crosshair',
            }}
            viewBox="0 0 500 40"
            preserveAspectRatio="none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              choose(x.id);
              anchor.current = time(e, x.length) / duration;
              start(anchor.current);
              end(anchor.current);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                const v = time(e, x.length) / duration;
                start(Math.min(anchor.current, v));
                end(Math.max(anchor.current, v));
              }
            }}
          >
            <path d={path} stroke={x === active.x ? '#6de5c8' : '#8c9bbb'} />
            <rect
              x={(500 * span.start) / x.length}
              width={(500 * (span.end - span.start)) / x.length}
              height={40}
              fill="#b9a2ff"
              opacity=".22"
            />
          </svg>
          <button
            disabled={span.end - span.start < 0.001}
            onClick={() => {
              choose(x.id);
              const speed = x.vocalFx?.tempo ?? 1;
              void listen(source, (x.offset + span.start) * speed, (span.end - span.start) * speed);
            }}
          >
            Solo raw
          </button>
        </div>
      ))}
      <div className="jd-row">
        <span>
          {span.start.toFixed(3)} s to {span.end.toFixed(3)} s
        </span>
        <button
          onClick={() => {
            start(0);
            end(1);
          }}
        >
          All words
        </button>
        <button
          disabled={span.end - span.start < 0.01}
          onClick={() => apply({ ...p, clips: editRegion(p, active.x, span, 'compWithFades').clips })}
        >
          Comp word · {active.x.name.split('· ').at(-1)}
        </button>
      </div>
    </div>
  );
}
