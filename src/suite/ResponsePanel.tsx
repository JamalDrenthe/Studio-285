import {targets} from "../booth/mapping";
import { useState, useRef, useEffect, useId, type CSSProperties } from 'react';
import { groupById, names, type Device } from './spec';
import type { ResponseData } from './response';
import './response.css';
const colors: Record<string, string> = {
  Vocal: '#ba9dff',
  Creative: '#ef9af2',
  Mastering: '#ffd598',
  'Local DSP': '#9cafff',
  Legacy: '#ffb78d',
  Repair: '#8cecc8',
};
const modes = ['Envelope', 'Spectrum', 'Stereo'] as const;
const level = (x: number) => (x > 1e-6 ? (20 * Math.log10(x)).toFixed(1) + ' dBFS' : 'Silence');
function plot(d: ResponseData['after'], mode: string) {
  const points: string[] = [];
  if (mode === 'Stereo') {
    for (let i = 0; i < d.stereo.length; i += 2) {
      const x = 240 + 80 * d.stereo[i],
        y = 80 - 30 * d.stereo[i + 1];
      points.push('M' + x.toFixed(1) + ' ' + y.toFixed(1) + 'h1');
    }
  } else {
    const values = mode === 'Spectrum' ? d.bands : d.shape;
    values.forEach((v, i) => {
      const unit = mode === 'Spectrum' ? 1 + (10 * Math.log10(Math.max(1e-9, v))) / 90 : Math.sqrt(v / 1.5);
      points.push(
        (i ? 'L' : 'M') +
          (mode === 'Spectrum' ? (480 * Math.log2(i + 1)) / 9 : (i * 480) / (values.length - 1)).toFixed(1) +
          ' ' +
          (151 - 142 * Math.max(0, Math.min(unit, 1))).toFixed(1),
      );
    });
  }
  return points.join('');
}
export function ResponsePanel({ d }: { d: Device }) {
  const ref = useRef<HTMLElement>(null),
    id = useId().replace(/:/g, '');
  const [visible, show] = useState(false),
    [mode, choose] = useState<(typeof modes)[number]>('Envelope');
  const [result, set] = useState<ResponseData>(),
    [error, fail] = useState(false);
  const key = JSON.stringify({
    id: d.id,
    params: d.params,
    enabled: d.enabled,
    uid: d.uid,
    preset: d.preset,
    v: d.v,
  });
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => show(entry.isIntersecting));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    set(undefined);
    fail(false);
    if (!visible) return;
    let worker: Worker | undefined;
    const timer = setTimeout(() => {
      try {
        worker = new Worker(new URL('./response.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => {
          set(data);
          worker?.terminate();
        };
        worker.onerror = () => {
          fail(true);
          worker?.terminate();
        };
        worker.postMessage(JSON.parse(key));
      } catch {
        fail(true);
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [key, visible]);
  const group = groupById[d.id],
    accent = colors[group] ?? '#78e7ff';
  return (
    <section
      ref={ref}
      className="jd-response"
      aria-label={names[d.id] + ' test response'}
      style={{ '--trace': accent } as CSSProperties}
    >
      <div className="jd-trace-top">
        {targets.includes(d.id)&&<button type="button" onClick={()=>window.dispatchEvent(new CustomEvent("jd-booth",{detail:{device:d}}))}>Studio Booth</button>}
        <strong>
          {group} · {d.enabled ? 'Test signal' : 'Bypassed'}
        </strong>
        <select
          aria-label="Response view"
          value={mode}
          onChange={(e) => choose(e.target.value as typeof mode)}
        >
          {modes.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </div>
      <svg
        role="img"
        aria-label={mode + ' · dotted input and colored output'}
        viewBox="0 0 480 160"
        preserveAspectRatio="none"
      >
        <defs>
          <pattern id={id + 'grid'} width="48" height="32" patternUnits="userSpaceOnUse">
            <path d="M48 0H0V32" fill="none" stroke="#29384c" />
          </pattern>
          <linearGradient id={id + 'fill'} x2="0" y2="1">
            <stop stopColor={accent} stopOpacity=".4" />
            <stop offset="1" stopColor={accent} stopOpacity=".01" />
          </linearGradient>
        </defs>
        <rect width="480" height="160" fill={'url(#' + id + 'grid)'} />
        {result && (
          <>
            {mode !== 'Stereo' && (
              <path d={plot(result.after, mode) + 'L480 160H0Z'} fill={'url(#' + id + 'fill)'} />
            )}
            <path
              d={plot(result.before, mode)}
              stroke="#b3c2d6"
              strokeDasharray={mode === 'Stereo' ? undefined : '4 4'}
              strokeWidth="1.5"
              fill="none"
            />
            <path
              d={plot(result.after, mode)}
              fill="none"
              stroke={accent}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
      </svg>
      <div>
        {mode === 'Spectrum'
          ? '47 Hz · log frequency · 24 kHz'
          : mode === 'Stereo'
            ? 'Side × mid · first second'
            : '0 s · peak envelope · 1.5 s'}
      </div>
      {result ? (
        <div className="jd-trace-stats">
          <span>In {level(result.before.peak)}</span>
          <strong className={result.after.peak > 1 ? 'jd-over' : undefined}>
            Out {level(result.after.peak)}
            {result.after.peak > 1 ? ' · over' : ''}
          </strong>
          <span>RMS {level(result.after.rms)}</span>
          <span>{result.delay} samples</span>
        </div>
      ) : (
        <div role="status">{error ? 'Preview unavailable' : 'Measuring…'}</div>
      )}
      <small>
        Gray input · color output · 48 kHz · 120 BPM · isolated settings, no automation or external key
      </small>
    </section>
  );
}
