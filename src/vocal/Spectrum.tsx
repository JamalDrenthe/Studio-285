import { useMemo, useRef, useEffect, useState } from 'react';
import { clamp, type Live, type Preset } from './model';
import { equalizer } from './equalizer';

const hz = (x: number) => 20 * 10 ** (x / 100);
const pos = (f: number) => 100 * Math.log10(f / 20);
const bins = Float32Array.from({ length: 301 }, (_, i) => hz(i));
const y = (db: number) => clamp(50 - db * 2.5, 0, 100);
const names = { low: 'Body', mid: 'Presence', high: 'Air' };

function Analysis({ meter }: { meter?: AnalyserNode }) {
  const ref = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (!meter) return;
    let frame = 0;
    const spectrum = new Float32Array(meter.frequencyBinCount);
    const step = meter.context.sampleRate / meter.fftSize;
    function draw() {
      meter!.getFloatFrequencyData(spectrum);
      let path = 'M0 100';
      for (let x = 0; x <= 300; x += 2) {
        const first = Math.round(bins[x] / step);
        const limit = Math.max(first + 1, Math.round(bins[Math.min(300, x + 2)] / step));
        let level = -96;
        for (let i = first; i < limit; i++) level = Math.max(level, spectrum[i]);
        path += ' L' + x + ' ' + Math.round(clamp((-level * 100) / 96, 0, 100));
      }
      ref.current?.setAttribute('d', path + ' L300 100Z');
      frame = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(frame);
  }, [meter]);
  return meter ? <path ref={ref} fill="#b9c9ff" opacity="0.35" /> : null;
}

export function Spectrum({
  mix,
  apply,
  meter,
}: {
  mix: Preset;
  apply: (patch: Partial<Preset>) => void;
  meter?: AnalyserNode;
}) {
  const [analyzer] = useState(() => {
    try {
      return equalizer(new OfflineAudioContext(1, 128, 48000));
    } catch {
      return undefined;
    }
  });
  const drag = useRef({ x: 0, y: 0, gain: 0, freq: 0 });
  const response = useMemo(() => {
    if (!analyzer || !mix.eq || mix.bypass) return new Float32Array(301);
    analyzer.sync(mix);
    return analyzer.response(bins);
  }, [mix, analyzer]);
  const path = Array.from(response, (db, i) => (i ? 'L' : 'M') + i + ' ' + y(db).toFixed(2)).join(' ');
  const { live } = mix;
  return (
    <div
      className="v-curve"
      title="Drag Body and Air vertically. Drag Presence in both directions. Spectrum after the fader."
    >
      <svg viewBox="0 0 300 100" aria-label="Equalizer response and channel spectrum">
        <defs>
          <linearGradient id="eq" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--ink)" stopOpacity=".32" />
            <stop offset="1" stopColor="var(--ink)" stopOpacity=".01" />
          </linearGradient>
        </defs>
        <Analysis meter={meter} />
        <path d="M0 50H300" stroke="#607280" strokeDasharray="3 4" />
        {analyzer && <path d={path + ' V100 H0 Z'} fill="url(#eq)" />}
        {analyzer && <path d={path} fill="none" stroke="var(--ink)" strokeWidth="2" />}
        {(['low', 'mid', 'high'] as const).map((band, i) => {
          const freq = [180, live.freq, 8500][i],
            x = pos(freq);
          return (
            <g
              key={band}
              data-band={band}
              transform={'translate(' + x + ' ' + clamp(y(response[Math.round(x)]), 7, 93) + ')'}
              onPointerDown={(e) => {
                if (e.button !== 0 || !e.isPrimary || mix.bypass) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { x: e.clientX, y: e.clientY, gain: live[band], freq };
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId) || mix.bypass) return;
                const origin = drag.current;
                const scale = 300 / e.currentTarget.ownerSVGElement!.getBoundingClientRect().width;
                const next: Live = { ...live };
                next[band] = clamp(
                  Math.round((origin.gain + ((origin.y - e.clientY) * scale) / 2.5) * 2) / 2,
                  -15,
                  15,
                );
                if (band === 'mid')
                  next.freq = clamp(
                    Math.round(hz(pos(origin.freq) + (e.clientX - origin.x) * scale) / 20) * 20,
                    120,
                    8000,
                  );
                apply({ live: next, eq: true });
              }}
            >
              <title>
                {names[band]} · {freq} Hz · {live[band]} dB
              </title>
              <circle r="11" fill="transparent" />
              <circle r="4.5" fill={mix.eq && !mix.bypass ? 'var(--ink)' : '#969eba'} stroke="#101320" />
            </g>
          );
        })}
      </svg>
      <div>
        {[20, 100, 1000, 10000, 20000].map((f) => (
          <span key={f} style={{ left: pos(f) / 3 + '%' }}>
            {f >= 1000 ? f / 1000 + 'k' : f}
          </span>
        ))}
      </div>
    </div>
  );
}
