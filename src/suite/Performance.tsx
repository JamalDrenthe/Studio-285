import { useEffect, useRef, useState } from 'react';
import { VocalAudio } from '../vocal/audio';
import type { Session } from '../vocal/model';
import { position } from './edit';
import { patterns, valueAt, type Device, type Point } from './spec';
const keys = '1234567890[]';
export function Performance({
  d,
  project,
  audio,
  edit,
  stop,
  report,
}: {
  d: Device;
  project: () => Session;
  audio: VocalAudio;
  edit: (d: Device) => void;
  stop: () => void;
  report: (s: string) => void;
}) {
  const ref = useRef<VocalAudio>(undefined),
    events = useRef<Point[]>([]),
    rafRef = useRef<number>(0),
    midi = useRef<MIDIAccess>(undefined);
  const [live, set] = useState(false),
    [quant, align] = useState('Next beat'),
    [mode, choose] = useState('Toggle'),
    [key, show] = useState(0),
    [seconds, cursor] = useState(0);
  const [devices, names] = useState('');
  const release = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const player = ref.current;
    ref.current = undefined;
    if (player)
      void player.stop().finally(() => {
        if (player.ctx && player.ctx.state !== 'closed') void player.ctx.close();
      });
    if (midi.current) for (const input of midi.current.inputs.values()) input.onmidimessage = null;
  };
  useEffect(() => {
    set(false);
    return release;
  }, [d]);
  const finish = (save: boolean) => {
    release();
    set(false);
    if (save && events.current.length) {
      edit({ ...d, automation: { ...d.automation, pattern: { shape: 'step', points: events.current } } });
      report('Pattern changes recorded · preview B, then Apply');
    }
  };
  async function start() {
    stop();
    release();
    const player = (ref.current = new VocalAudio());
    player.assets = audio.assets;
    try {
      const p = project(),
        timing = position(p);
      events.current =
        d.automation?.pattern?.points.length && !d.automation.pattern.off
          ? [...d.automation.pattern.points]
          : [[0, d.params.pattern]];
      await player.play(p, 0);
      if (player !== ref.current) {
        await player.stop();
        return;
      }
      if (!player.graph?.suite.controls.get(d.uid))
        throw Error('Enable this TimeGrid and turn off track Dry first.');
      set(true);
      const step = () => {
        if (player !== ref.current) {
          rafRef.current = 0;
          return;
        }
        const now = Math.max(0, player.position()),
          tick = timing.map.secondsToTicks(now);
        if (!document.hidden) {
          cursor(now);
          show(valueAt({ shape: 'step', points: events.current }, tick, 0));
        }
        if (now >= player.until) finish(true);
        else rafRef.current = requestAnimationFrame(step);
      };
      step();
    } catch (e) {
      if (ref.current === player) {
        finish(false);
        report(String(e));
      }
    }
  }
  function trigger(pattern: number, up = false) {
    const player = ref.current;
    if (!player || (up && mode !== 'Hold')) return;
    const { map, bar, beat } = position(project());
    const tick = map.secondsToTicks(Math.max(0, player.position() + 0.012));
    const step = quant === 'Next bar' ? bar : quant === 'Next beat' ? beat : 0;
    const when = step ? Math.ceil(tick / step) * step : Math.ceil(tick);
    const previous = valueAt({ shape: 'step', points: events.current }, when, 0);
    const target = up || (mode === 'Toggle' && previous === pattern) ? 0 : pattern;
    const points = events.current.filter(([x]) => x < when);
    if (points.length >= 1022) {
      report('Pattern lane full. Stop and edit the points.');
      return;
    }
    points.push([when, target]);
    if (target && mode === 'One Shot')
      points.push([when + [beat, bar / 2, bar, bar * 2, bar * 4][d.params.length], 0]);
    events.current = points;
    player.graph?.suite.controls.get(d.uid)?.port.postMessage({ patterns: points });
  }
  const fire = useRef(trigger);
  fire.current = trigger;
  async function connect() {
    try {
      if (!navigator.requestMIDIAccess) throw Error('MIDI unavailable. Use keys 1 to 0 and brackets.');
      midi.current = await navigator.requestMIDIAccess();
      const list = [...midi.current.inputs.values()];
      names(list.map((input) => input.name).join(' · ') || 'No MIDI input · use keyboard');
      for (const input of list)
        input.onmidimessage = (e) => {
          if (!e.data) return;
          const [status, note, velocity] = e.data,
            type = status & 240;
          if ((type === 144 || type === 128) && note >= 48 && note < 60)
            fire.current(note - 48, type === 128 || !velocity);
        };
    } catch (e) {
      report(String(e));
    }
  }
  return (
    <div
      onKeyDown={(e) => {
        if (!live || e.repeat) return;
        const i = keys.indexOf(e.key);
        if (i >= 0) {
          e.preventDefault();
          trigger(i);
        }
      }}
      onKeyUp={(e) => {
        if (live && keys.includes(e.key)) trigger(keys.indexOf(e.key), true);
      }}
      className="js-row"
    >
      <button disabled={live || !!d.range || !d.enabled} onClick={start}>
        Record pads
      </button>
      <select aria-label="Pad sync" value={quant} onChange={(e) => align(e.target.value)}>
        {['Direct', 'Next beat', 'Next bar'].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      <select aria-label="Pad trigger" value={mode} onChange={(e) => choose(e.target.value)}>
        {['Hold', 'Toggle', 'One Shot'].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      {d.range && <small>Choose Whole track to record pattern changes.</small>}
      {live && (
        <>
          <button autoFocus onClick={() => finish(true)}>
            Keep performance
          </button>
          <button onClick={() => finish(false)}>Discard</button>
          <button onClick={connect}>MIDI 48 to 59</button>
          <span>{devices}</span>
          <b>
            {seconds.toFixed(2)} s · {patterns[key]}
          </b>
          <div className="js-pads">
            {patterns.map((name, i) => (
              <button
                key={i}
                style={{ touchAction: 'none' }}
                aria-pressed={key === i}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  trigger(i);
                }}
                onPointerUp={() => trigger(i, true)}
                onPointerCancel={() => trigger(i, true)}
              >
                {keys[i]} · {d.curves?.[i].name ?? name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
