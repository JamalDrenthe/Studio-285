import { Spectrum } from './Spectrum';
import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowUp, ArrowDown, Power, RotateCcw, ChevronDown } from 'lucide-react';
import {
  chain,
  clamp,
  db,
  liveParams,
  stages,
  type Clip,
  type Param,
  type Track,
  type Preset,
  type Live,
} from './model';

export const tint = (color: string) => ({ '--ink': color }) as CSSProperties;
export const time = (s: number) =>
  [Math.floor(s / 60), Math.floor(s % 60)].map((n) => String(n).padStart(2, '0')).join(':') +
  '.' +
  String(Math.floor((s % 1) * 1000)).padStart(3, '0');
export function Range({ param, value, set }: { param: Param; value: number; set: (n: number) => void }) {
  const [label, def, min, max, step = 1] = param;
  return (
    <label className="v-range" title={label + ' · double click to reset'}>
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onDoubleClick={() => set(clamp(def, min, max))}
        onChange={(e) => set(+e.target.value)}
      />
      <output>{+value.toFixed(2)}</output>
    </label>
  );
}
export function Meter({
  node,
  vertical = false,
}: {
  node: () => AnalyserNode | undefined;
  vertical?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null),
    source = useRef(node);
  source.current = node;
  useEffect(() => {
    let frame = 0,
      level = 0,
      arr = new Float32Array(2048);
    const draw = () => {
      const a = source.current();
      let peak = 0;
      if (a) {
        a.getFloatTimeDomainData(arr);
        for (const n of arr) peak = Math.max(peak, Math.abs(n));
      }
      level = Math.max(peak, level * 0.91);
      if (ref.current) {
        const percent = clamp(100 + (db(level) * 100) / 54, 0, 100);
        ref.current.style.clipPath = vertical
          ? 'inset(' + (100 - percent) + '% 0 0)'
          : 'inset(0 ' + (100 - percent) + '% 0 0)';
        ref.current.title = level < 0.002 ? '−∞' : db(level).toFixed(1) + ' dB';
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [vertical]);
  return (
    <div className={'v-meter ' + (vertical ? 'vertical' : '')}>
      <span ref={ref} />
    </div>
  );
}
export const Wave = memo(function Wave({
  b,
  c,
  w,
  color,
}: {
  b: AudioBuffer;
  c: Clip;
  w: number;
  color: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!,
      ctx = cv.getContext('2d')!;
    cv.width = clamp(Math.round(w * 1.5), 1, 10000);
    cv.height = 90;
    const x = b.getChannelData(0),
      start = c.offset * (c.vocalFx?.tempo??1) * b.sampleRate,
      step = (c.length * (c.vocalFx?.tempo??1) * b.sampleRate) / cv.width;
    ctx.fillStyle = color;
    for (let i = 0; i < cv.width; i++) {
      let max = 0;
      for (let j = Math.floor(start + step * i); j < Math.min(x.length, start + step * (i + 1)); j++)
        max = Math.max(max, Math.abs(x[j]));
      const size = Math.max(1, Math.min(44, max * 64 * 10 ** (c.trim / 20)));
      ctx.fillRect(i, 45 - size, 1, size * 2);
    }
  }, [b, c, w, color]);
  return <canvas ref={ref} />;
});
export function LivePanel({
  t,
  apply,
  lead,
  meter,
}: {
  meter?: AnalyserNode;
  t: Track;
  apply: (patch: Partial<Preset>) => void;
  lead: boolean;
}) {
  const m = t.mix,
    v = m.live;
  function sliders(keys: (keyof Live)[]) {
    return keys.map((k) => (
      <Range key={k} param={liveParams[k]} value={v[k]} set={(n) => apply({ live: { ...v, [k]: n } })} />
    ));
  }
  const power = (key: 'eq' | 'comp' | 'sends', name: string) => (
    <button className="v-power" aria-pressed={m[key]} onClick={() => apply({ [key]: !m[key] })}>
      <Power size={13} />
      {name}
    </button>
  );
  return (
    <>
      <section>
        {power('eq', 'Parametric EQ')}
        <Spectrum mix={m} apply={apply} meter={meter} />
        {sliders(['hp', 'low', 'mid', 'freq', 'q', 'high'])}
      </section>
      <section>
        <h4>Vocal cleanup</h4>
        {sliders(['gate', 'deEss'])}
      </section>
      <section>
        {power('comp', 'Compressor')}
        {sliders(['threshold', 'ratio', 'attack', 'release'])}
      </section>
      <section>
        <div className="v-row">
          {power('sends', 'FX sends')}
          <button onClick={() => apply({ pre: !m.pre })}>{m.pre ? 'Pre' : 'Post'} fader</button>
        </div>
        {sliders(['room', 'echo'])}
      </section>
      <section>
        <h4>Motion {lead ? '' : '· Sidechain from Lead'}</h4>
        {sliders(lead ? ['depth', 'rate'] : ['duck', 'depth', 'rate'])}
      </section>
    </>
  );
}
export function LegacyPanel({ mix, apply }: { mix: Preset; apply: (patch: Partial<Preset>) => void }) {
  const [edit, setEdit] = useState(-1);
  function move(a: number, b: number) {
    const next = mix.slots.slice();
    [next[a], next[b]] = [next[b], next[a]];
    apply({ slots: next });
  }
  return (
    <>
      <section>
        <div className="v-row">
          <button
            className="v-power"
            aria-pressed={mix.legacy}
            onClick={() => apply({ legacy: !mix.legacy })}
          >
            <Power size={14} />
            Legacy rack
          </button>
          <button onClick={() => apply({ slots: chain() })}>
            <RotateCcw size={12} /> Reset
          </button>
        </div>
        <p>Rendered before live FX. SpitClear band gains are estimated from the reference. Limiter boost, timing and stereo linking match the reference; the JD ceiling is separate.</p>
      </section>
      {mix.slots.map((slot, i) => {
        const s = stages[slot.index],
          active = edit === slot.index;
        const update = (patch: Partial<typeof slot>) =>
          apply({ slots: mix.slots.map((a) => (a === slot ? { ...slot, ...patch } : a)) });
        return (
          <section key={slot.index} className="v-slot">
            <div className="v-row">
              <button
                aria-label={'Enable ' + s.name}
                aria-pressed={slot.on}
                onClick={() => update({ on: !slot.on })}
              >
                <Power size={13} />
              </button>
              <button className="v-grow" onClick={() => setEdit(active ? -1 : slot.index)}>
                <small>{String(i + 1).padStart(2, '0')}</small> {s.name}
                <ChevronDown size={12} />
              </button>
              <button disabled={!i} aria-label="Move up" onClick={() => move(i, i - 1)}>
                <ArrowUp size={12} />
              </button>
              <button disabled={i === 9} aria-label="Move down" onClick={() => move(i, i + 1)}>
                <ArrowDown size={12} />
              </button>
            </div>
            {active && (
              <>
                {s.params.map((p, j) => (
                  <Range
                    key={j}
                    param={p}
                    value={slot.values[j]}
                    set={(n) => update({ values: slot.values.map((x, k) => (k === j ? n : x)) })}
                  />
                ))}
                <div className="v-row">
                  <button onClick={() => update(chain()[slot.index])}>Reset slot</button>
                  <button
                    onClick={() =>
                      apply({ legacy: true, slots: mix.slots.map((a) => ({ ...a, on: a === slot })) })
                    }
                  >
                    This slot only
                  </button>
                </div>
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
export function Macro({
  label,
  param,
  value,
  set,
}: {
  label: string;
  param: Param;
  value: number;
  set: (n: number) => void;
}) {
  const deg = (260 * (value - param[2])) / (param[3] - param[2]);
  return (
    <label className="v-knob" title={param[0] + ' · drag horizontally'}>
      <span style={{ '--arc': deg + 'deg' } as CSSProperties}>
        <i />
        <input
          type="range"
          aria-label={label}
          min={param[2]}
          max={param[3]}
          step={param[4] ?? 1}
          value={value}
          onChange={(e) => set(+e.target.value)}
        />
      </span>
      {label}
      <b>{value}</b>
    </label>
  );
}
export function Recording({ peaks, zoom }: { peaks: number[]; zoom: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!,
      ctx = cv.getContext('2d')!;
    cv.width = clamp(Math.round((peaks.length * zoom * 4096) / 48000), 1, 12000);
    cv.height = 70;
    ctx.fillStyle = '#ff7893';
    for (let i = 0; i < peaks.length; i++) {
      const height = clamp(peaks[i] * 45, 1, 35);
      ctx.fillRect(
        (i * cv.width) / peaks.length,
        35 - height,
        Math.max(1, cv.width / peaks.length),
        height * 2,
      );
    }
  }, [peaks.length, zoom]);
  return <canvas ref={ref} style={{ width: '100%', height: '100%' }} />;
}
