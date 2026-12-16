import { useEffect, useRef, useState } from 'react';
import { AudioLines, Play, Square, X } from 'lucide-react';
import { getTempoMap } from '../../tempo/projectTempo';
import { PPQN } from '../../tempo/tempoMap';
import { clamp, type Clip, type Session } from '../model';
import { VocalAudio } from '../audio';
import { tint } from '../Controls';
import { pitchSource } from './client';
import { fxDefaults, renderFx, validFx, type FX } from './fx';

export function FxPanel({
  c,
  p,
  source,
  audio,
  close,
  apply,
}: {
  c: Clip;
  p: Session;
  source: AudioBuffer;
  audio: VocalAudio;
  close: () => void;
  apply: (s: Session) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [f, set] = useState(c.vocalFx ?? fxDefaults),
    [bars, count] = useState(4);
  const [dry, bypass] = useState(false),
    [track, all] = useState(false),
    [loop, repeat] = useState(false),
    [solo, isolate] = useState(true);
  const [msg, say] = useState(''),
    [busy, loading] = useState(false);
  const before = useRef<FX[]>([]),
    after = useRef<FX[]>([]),
    last = useRef('');
  const player = useRef<AudioBufferSourceNode | null>(null),
    generation = useRef(0);
  const original = c.length * (c.vocalFx?.tempo ?? 1);
  const map = getTempoMap({ ...p.productionTempo, bpm: p.bpm }),
    tick = map.secondsToTicks(c.start);
  const sig = p.productionTempo?.timeSignature ?? { numerator: 4, denominator: 4 };
  const active = dry ? undefined : f;
  function stop() {
    generation.current++;
    player.current?.stop();
    player.current?.disconnect();
    player.current = null;
    loading(false);
  }
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      stop();
      el.close();
    };
  }, []);
  function update(patch: Partial<FX>, key = '') {
    stop();
    if (!key || key !== last.current) before.current = [...before.current.slice(-49), f];
    last.current = key;
    after.current = [];
    set({ ...f, ...patch });
    say('');
    bypass(false);
  }
  function undo(redo = false) {
    const a = redo ? after : before,
      b = redo ? before : after,
      x = a.current.pop();
    if (x) {
      stop();
      b.current.push(f);
      set(x);
      last.current = '';
      say('');
    }
  }
  function draft(fx?: FX) {
    return {
      ...p,
      clips: p.clips.map((x) => {
        if (x !== c && !(track && x.track === c.track)) return x;
        const ratio = (x.vocalFx?.tempo ?? 1) / (fx?.tempo ?? 1);
        if (fx && (!validFx(fx) || (fx.tempo !== 1 && x.productionTiming && x.productionTiming.mode !== 'none')))
          throw Error('Use 50 to 200% tempo and reset playlist stretch first.');
        if (x.length * ratio > 600 || x.offset * ratio > 600 || x.length * ratio < 0.001)
          throw Error('Choose a shorter clip or a faster tempo.');
        return {
          ...x,
          vocalFx: fx,
          offset: x.offset * ratio,
          length: x.length * ratio,
          fadeIn: x.fadeIn * ratio,
          fadeOut: x.fadeOut * ratio,
        };
      }),
    };
  }
  async function play(fx?: FX) {
    stop();
    const g = generation.current;
    loading(true);
    say('Rendering…');
    try {
      const s = draft(fx),
        clip = s.clips.find((x) => x.id === c.id)!;
      await audio.init();
      const ctx = audio.ctx!,
        node = ctx.createBufferSource();
      let start = clip.offset,
        info = 'Original';
      if (solo) {
        const b = await pitchSource(source, c.pitch);
        if (fx) {
          const result = await renderFx(b, fx);
          node.buffer = result.audio;
          const db = (v: number) => (v ? Math.round(20 * Math.log10(v)) + ' dBFS' : 'Silent');
          info =
            fx.engine +
            ' · ' +
            (1000 * result.delay).toFixed(1) +
            ' ms · In ' +
            db(result.input) +
            ' / Out ' +
            db(result.peak) +
            (result.peak > 1 ? ' · Lower gain' : '');
        } else node.buffer = b;
      } else {
        const render = new VocalAudio();
        render.assets = audio.assets;
        node.buffer = await render.renderMix(s);
        start = clip.start;
        info = fx?.engine ?? 'Original';
      }
      if (g !== generation.current) return;
      node.connect(ctx.destination);
      node.loop = loop;
      node.loopStart = start;
      node.loopEnd = start + clip.length;
      node.start(0, start, loop ? undefined : clip.length);
      player.current = node;
      say(info);
    } catch (e) {
      if (g === generation.current) say(String(e));
    } finally {
      if (g === generation.current) loading(false);
    }
  }
  const range = (
    field: Exclude<keyof FX, 'preserve' | 'engine' | 'version'>,
    name: string,
    min: number,
    max: number,
    step: number,
    unit: string,
    factor = 1,
  ) => (
    <label>
      {name}
      <b>
        {+(f[field] * factor).toFixed(2)} {unit}
      </b>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={f[field] * factor}
        aria-label={name}
        onPointerDown={() => (last.current = '')}
        onChange={(e) => update({ [field]: +e.target.value / factor }, field)}
      />
    </label>
  );
  return (
    <dialog
      className="jd-pitch"
      ref={ref}
      style={tint(p.tracks.find((t) => t.id === c.track)!.color)}
      onCancel={close}
    >
      <div className="jd-title">
        <strong>
          <AudioLines />
          JD Real-TimeFX
        </strong>
        <span>{c.name}</span>
        <i />
        <select aria-label="FX preset" value="" onChange={(e) => update({ ...fxDefaults, semi: +e.target.value })}>
          <option disabled value="">
            Preset
          </option>
          <option value="0">Neutral</option>
          <option value="-12">Low octave</option>
          <option value="12">High octave</option>
        </select>
        <button onClick={() => all(!track)}>{track ? 'All clips on track' : 'Clip'}</button>
        <button
          aria-pressed={dry}
          onClick={() => {
            stop();
            bypass(!dry);
          }}
        >
          Bypass
        </button>
        <button disabled={!before.current.length} onClick={() => undo()}>
          Undo
        </button>
        <button disabled={!after.current.length} onClick={() => undo(true)}>
          Redo
        </button>
        <button onClick={() => update(fxDefaults)}>Reset</button>
        <button aria-label="Close FX" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="jd-row">
        {(['Signalsmith', 'SoundTouch', 'Tape'] as const).map((engine) => (
          <button key={engine} aria-pressed={f.engine === engine} onClick={() => update({ engine })}>
            {engine}
          </button>
        ))}
        <small>
          {f.engine === 'Tape'
            ? 'Tempo also shifts pitch by ' + (12 * Math.log2(f.tempo)).toFixed(2) + ' st'
            : 'Pitch and tempo are independent'}{' '}
          · Linked stereo · Clip preview and render · Mic uses existing Live FX
        </small>
      </div>
      <div className="jd-params">
        {f.engine !== 'Tape' && (
          <>
            {range('semi', 'Pitch', -12, 12, 1, 'st')}
            {range('fine', 'Fine Tune', -100, 100, 1, 'ct')}
          </>
        )}
        {range('tempo', 'Tempo', 50, 200, 0.01, '%', 100)}
        {f.engine === 'Signalsmith' && range('formant', 'Formant Shift', -12, 12, 0.1, 'st')}
        {range('wet', 'Dry/Wet', 0, 100, 1, '%')}
        {range('gain', 'Output Gain', -24, 12, 0.5, 'dB')}
      </div>
      <div className="jd-row">
        {f.engine === 'Signalsmith' && (
          <button aria-pressed={f.preserve} onClick={() => update({ preserve: !f.preserve })}>
            Formant Preserve
          </button>
        )}
        <label>
          Source BPM{' '}
          <input
            type="number"
            value={f.bpm}
            min={10}
            max={522}
            onChange={(e) => update({ bpm: +e.target.value })}
          />
        </label>
        <label>
          Target BPM{' '}
          <input
            type="number"
            value={+(f.bpm * f.tempo).toFixed(3)}
            onChange={(e) => update({ tempo: +e.target.value / f.bpm })}
          />
        </label>
        <button onClick={() => update({ tempo: map.bpmAtTick(tick) / f.bpm })}>Fit to Project</button>
        <input
          aria-label="Bars"
          type="number"
          min={1}
          max={90}
          value={bars}
          onChange={(e) => count(clamp(+e.target.value, 1, 90))}
        />
        <button
          onClick={() =>
            update({
              tempo:
                original /
                (map.ticksToSeconds(tick + (PPQN * bars * sig.numerator * 4) / sig.denominator) - c.start),
            })
          }
        >
          Fit to Bars
        </button>
        <strong>{(original / (active?.tempo ?? 1)).toFixed(3)} s</strong>
      </div>
      <div className="jd-status">
        <button onClick={() => void play()}>A · Original</button>
        <button onClick={() => void play(active)} disabled={busy}>
          <Play size={14} /> B · Preview
        </button>
        <button onClick={stop} aria-label="Stop FX">
          <Square size={14} />
        </button>
        <button aria-pressed={solo} onClick={() => isolate(true)}>
          Solo
        </button>
        <button aria-pressed={!solo} onClick={() => isolate(false)}>
          In Mix
        </button>
        <button aria-pressed={loop} onClick={() => repeat(!loop)}>
          Loop clip
        </button>
        <b role="status">{msg}</b>
        <i />
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            try {
              apply(draft(active));
            } catch (e) {
              say(String(e));
            }
          }}
        >
          {dry ? 'Remove FX' : 'Apply FX'}
        </button>
      </div>
    </dialog>
  );
}
