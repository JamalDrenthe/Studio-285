import { useEffect, useRef, useState } from 'react';
import { Activity, Maximize2, Minimize2, Play, Square, X, Undo2, Redo2 } from 'lucide-react';
import { VocalAudio } from '../audio';
import { clamp, type Clip, type Session } from '../model';
import type { Region } from '../regions';
import { tint } from '../Controls';
import { detect, measureVoice, pitchSource } from './client';
import {
  label,
  degrees,
  defaultKey,
  nearest,
  settings,
  profiles,
  names,
  target,
  within,
  validPitch,
  type Segment,
  type Key,
  type Pitch,
  type Params,
  type Preset,
} from './model';
import { Melody } from './Melody';
import { Grid } from './Grid';
import './pitch.css';
type Props = {
  p: Session;
  c: Clip;
  source: AudioBuffer;
  audio: VocalAudio;
  span?: Region;
  tune: boolean;
  close: () => void;
  apply: (s: Session) => void;
};
export function Panel({ p, c, source, audio, span, tune, close, apply }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [doc, set] = useState<Pitch>();
  const [measured, setMeasured] = useState<Pitch>();
  const measurement = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  function invalidateMeasurement() {
    measurement.current?.abort();
    measurement.current = null;
    setChecking(false);
    setMeasured(undefined);
  }
  async function checkOutput(d: Pitch) {
    invalidateMeasurement();
    const ctl = new AbortController();
    measurement.current = ctl;
    setChecking(true);
    try {
      const processed = await pitchSource(source, d, ctl.signal);
      const result = await measureVoice(processed, ctl.signal, () => {});
      if (!ctl.signal.aborted) setMeasured(result);
    } catch (e) {
      if (!ctl.signal.aborted) fail(String(e));
    } finally {
      if (!ctl.signal.aborted) setChecking(false);
    }
  }
  const rev = useRef(0);
  const [full, expand] = useState(false),
    [loop, repeat] = useState(!!span),
    [solo, isolate] = useState(false),
    [zoom, scale] = useState(1);
  const [status, say] = useState(''),
    [error, fail] = useState(''),
    [selected, select] = useState<number[]>([]);
  const [keys, options] = useState<Key[]>([]),
    [local, override] = useState(!!c.pitch?.localKey);
  const [ref, reference] = useState(
    p.clips.find(
      (x) => x.track !== c.track && !x.muted && p.tracks.some((t) => t.id === x.track && t.bus === 'Music'),
    )?.id ?? c.id,
  );
  const [scope, setScope] = useState(span ? 'Selection' : 'Clip');
  const [playing, listen] = useState(''),
    [position, seek] = useState(-1);
  const [tool, choose] = useState<'JD Pitch' | 'JD Melody' | 'JD Tune X'>('JD Pitch');
  const [snap, quantize] = useState(true),
    [showGraph, show] = useState(true);
  const [advanced, more] = useState(false);
  const history = useRef<Pitch[]>([]),
    future = useRef<Pitch[]>([]),
    group = useRef('');
  const abort = useRef<AbortController | null>(null),
    preview = useRef<AudioBufferSourceNode | null>(null),
    job = useRef<VocalAudio | null>(null),
    frame = useRef(0);
  const track = p.tracks.find((t) => t.id === c.track)!;
  const rate = doc?.rate ?? source.sampleRate;
  const speed = c.vocalFx?.tempo ?? 1;
  const start = Math.round(speed * (c.offset + (span && scope === 'Selection' ? span.start : 0)) * rate),
    end = Math.min(
      doc?.length ?? source.length,
      Math.round(speed * (c.offset + (span && scope === 'Selection' ? span.end : c.length)) * rate),
    );
  function stop() {
    cancelAnimationFrame(frame.current);
    preview.current?.stop();
    preview.current?.disconnect();
    preview.current = null;
    job.current?.cancel?.();
    job.current = null;
    listen('');
    seek(-1);
  }
  function change(d: Pitch, key = '') {
    stop();
    invalidateMeasurement();
    rev.current++;
    if (doc && (!key || key !== group.current)) history.current = [...history.current.slice(-49), doc];
    future.current = [];
    group.current = key;
    set(d);
    fail('');
  }
  function undo(redo = false) {
    const from = redo ? future : history,
      to = redo ? history : future;
    const next = from.current.pop();
    if (next && doc) {
      stop();
      invalidateMeasurement();
      rev.current++;
      to.current.push(doc);
      set(next);
      group.current = '';
    }
  }
  function auto(d: Pitch, a = start, b = end): Pitch {
    return {
      ...d,
      bypass: false,
      range: [a, b],
      notes: d.notes.map((n) =>
        !n.locked && n.manual === undefined && within(n, a, b) ? { ...n, auto: true } : n,
      ),
    };
  }
  async function load(keyOnly = false) {
    const version = rev.current;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    fail('');
    say('Analyzing…');
    try {
      const beat = p.clips.find((b) => b.id === ref),
        wave = beat && audio.assets.get(beat.asset);
      const d =
        doc ??
        c.pitch ??
        (await measureVoice(source, ctl.signal, (v) => {
          if (!ctl.signal.aborted) say('pYIN · ' + v + '%');
        }));
      if (ctl.signal.aborted) return;
      let next = { ...d, key: doc?.key ?? (local ? c.pitch?.key : p.pitchKey) ?? c.pitch?.key ?? defaultKey };
      if (beat && wave && (keyOnly || tune || !next.key.source || (!p.pitchKey && !c.pitch))) {
        say('Detecting key…');
        const list = await detect(
          wave,
          {
            ...beat,
            offset: beat.offset * (beat.vocalFx?.tempo ?? 1),
            length: beat.length * (beat.vocalFx?.tempo ?? 1),
          },
          ctl.signal,
        );
        if (ctl.signal.aborted || rev.current !== version) return;
        options(list);
        if (!next.key.locked && list[0] && (keyOnly || (!p.pitchKey && !c.pitch))) next.key = list[0];
        if (!list.length) fail('No clear key. Select a root and scale manually.');
      }
      if (rev.current !== version) return;
      if (tune && !keyOnly) next = auto({ ...next, params: settings() }, start, end);
      if (keyOnly) change(next);
      else {
        set(next);
        const mid = (start + end) / 2;
        const indices = next.notes.flatMap((n, i) => (within(n, start, end) ? [i] : []));
        select(
          indices.length
            ? [
                indices.sort(
                  (i, j) =>
                    Math.abs((next.notes[i].a + next.notes[i].b) / 2 - mid) -
                    Math.abs((next.notes[j].a + next.notes[j].b) / 2 - mid),
                )[0],
              ]
            : [],
        );
      }
    } catch (e) {
      if (!ctl.signal.aborted) fail(String(e) + ' · Retry or use the original take.');
    } finally {
      if (!ctl.signal.aborted) say('');
    }
  }
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    void load();
    return () => {
      abort.current?.abort();
      measurement.current?.abort();
      stop();
      el.close();
    };
  }, []);
  function sessionFor(d: Pitch, dry = false): Session {
    return {
      ...p,
      pitchKey: local ? p.pitchKey : d.key,
      clips: p.clips.map((x) => {
        if (x.id === c.id) return { ...x, pitch: dry ? undefined : { ...d, localKey: local } };
        if (!local && x.pitch && !x.pitch.localKey) return { ...x, pitch: { ...x.pitch, key: d.key } };
        return x;
      }),
    };
  }
  async function play(d: Pitch, dry: boolean) {
    stop();
    const player = new VocalAudio();
    job.current = player;
    player.assets = audio.assets;
    listen('Rendering…');
    fail('');
    try {
      await audio.init();
      if (job.current !== player) return;
      const ctx = audio.ctx!,
        s = sessionFor(d, dry);
      s.clips = s.clips
        .filter((x) => !solo || x.id === c.id)
        .map((x) => (x.id === c.id ? { ...x, muted: false } : x));
      if (solo) {
        s.midiOverlays = [];
        s.tracks = s.tracks.map((t) => ({ ...t, mute: false, solo: false }));
      }
      const output = await player.renderMix(s);
      if (job.current !== player) return;
      const node = ctx.createBufferSource(),
        from = c.start + start / rate / speed - c.offset,
        duration = (end - start) / rate / speed;
      node.buffer = output;
      node.connect(ctx.destination);
      node.loop = loop;
      node.loopStart = from;
      node.loopEnd = from + duration;
      preview.current = node;
      node.onended = () => {
        if (preview.current === node) stop();
      };
      const time = ctx.currentTime;
      node.start(time, Math.max(0, from), loop ? undefined : duration);
      listen(dry ? 'A · Original' : 'B · Preview');
      const tick = () => {
        seek(start + ((ctx.currentTime - time) % duration) * rate * speed);
        frame.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      if (job.current === player) {
        stop();
        fail(String(e));
      }
    }
  }
  const d = doc,
    n = d?.notes[selected[0]];
  const meterNote = position >= 0 ? d?.notes.find((v) => v.a <= position && v.b > position) : n;
  function note(patch: Partial<Segment>, force = false, key = '') {
    if (d)
      change(
        {
          ...d,
          notes: d.notes.map((v, i) => (selected.includes(i) && (force || !v.locked) ? { ...v, ...patch } : v)),
        },
        key,
      );
  }
  function keyPatch(patch: Partial<Key>) {
    if (d) change({ ...d, key: { ...d.key, ...patch } });
  }
  function param(k: Exclude<keyof Params, 'name'>, title: string, max: number, min = 0, unit = '%', step = 1) {
    return (
      d && (
        <label>
          {title}
          <b>
            {d.params[k]}
            {unit}
          </b>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={d.params[k]}
            aria-label={title}
            onPointerDown={() => (group.current = '')}
            onChange={(e) => change({ ...d, params: { ...d.params, [k]: +e.target.value } }, k)}
          />
        </label>
      )
    );
  }
  function finish(next: Session) {
    if (next.clips.some((x) => x.pitch && !validPitch(x.pitch))) {
      fail('Invalid adjustment. Undo the last change.');
      return;
    }
    stop();
    apply(next);
  }
  return (
    <dialog
      ref={modal}
      aria-label="JD Vocal tools"
      className={'jd-pitch' + (full ? ' full' : '')}
      style={tint(track.color)}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          undo(e.shiftKey);
        }
        if (
          d &&
          e.code === 'Space' &&
          !(e.target instanceof HTMLInputElement) &&
          !(e.target instanceof HTMLButtonElement)
        ) {
          e.preventDefault();
          if (playing) stop();
          else void play(d, false);
        }
      }}
    >
      <div className="jd-title">
        <strong>
          <Activity size={18} /> {tool}
        </strong>
        <button onClick={() => choose('JD Pitch')} aria-pressed={tool === 'JD Pitch'}>
          JD Pitch
        </button>
        <button onClick={() => choose('JD Melody')} aria-pressed={tool === 'JD Melody'}>
          JD Melody
        </button>
        <button onClick={() => choose('JD Tune X')} aria-pressed={tool === 'JD Tune X'}>
          JD Tune X
        </button>
        <span>
          {track.name} / {c.name}
        </span>
        <i />
        {d && (
          <>
            <select aria-label="Scope" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option>Clip</option>
              {span && <option>Selection</option>}
            </select>
            <select
              aria-label="Pitch preset"
              value={d.params.name}
              onChange={(e) => change(auto({ ...d, params: settings(e.target.value as Preset) }))}
            >
              {Object.keys(profiles).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <button aria-pressed={d.bypass} onClick={() => change({ ...d, bypass: !d.bypass })}>
              Bypass
            </button>
            <button title="Undo pitch" disabled={!history.current.length} onClick={() => undo()}>
              <Undo2 size={15} />
            </button>
            <button title="Redo pitch" disabled={!future.current.length} onClick={() => undo(true)}>
              <Redo2 size={15} />
            </button>
            <button
              onClick={() =>
                change({
                  ...d,
                  params: settings(),
                  mode: 'pitch',
                  points: [],
                  notes: d.notes.map(({ a, b, center, level }) => ({ a, b, center, level })),
                })
              }
            >
              Reset
            </button>
          </>
        )}
        <button aria-label="Full screen" onClick={() => expand(!full)}>
          {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button aria-label="Close pitch" onClick={close}>
          <X size={17} />
        </button>
      </div>
      {status && (
        <div className="jd-row" role="status">
          {status}
          <button
            onClick={() => {
              abort.current?.abort();
              say('');
              fail('Analysis cancelled');
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {error && (
        <div className="jd-error" role="alert">
          {error} <button onClick={() => void load(!!d)}>Retry</button>
        </div>
      )}
      {d && (
        <>
          <div className="jd-row">
            <small>REFERENCE</small>
            <select aria-label="Key source" value={ref} onChange={(e) => reference(e.target.value)}>
              {p.clips
                .filter((b) => audio.assets.has(b.asset))
                .map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
            <button onClick={() => void load(true)} disabled={!!status}>
              Detect key
            </button>
            <select
              value={d.key.root}
              disabled={d.key.locked}
              aria-label="Root"
              onChange={(e) => keyPatch({ root: +e.target.value, source: 'Manual' })}
            >
              {names.map((q, i) => (
                <option value={i} key={q}>
                  {q}
                </option>
              ))}
            </select>
            <select
              disabled={d.key.locked}
              aria-label="Scale"
              value={d.key.mode}
              onChange={(e) => keyPatch({ mode: e.target.value as Key['mode'], source: 'Manual' })}
            >
              {['major', 'minor', 'chromatic', 'custom'].map((q) => (
                <option key={q}>{q}</option>
              ))}
            </select>
            <button aria-pressed={d.key.locked} onClick={() => keyPatch({ locked: !d.key.locked })}>
              {d.key.locked ? 'Locked' : 'Lock key'}
            </button>
            <button
              aria-pressed={local}
              onClick={() => {
                if (local && p.pitchKey) keyPatch(p.pitchKey);
                else if (!local) keyPatch({ locked: false });
                override(!local);
              }}
            >
              {local ? 'Clip key' : 'Project key'}
            </button>
            <small>{d.key.source}</small>
            <i />
            {keys.map((k) => (
              <button
                key={k.root + k.mode}
                disabled={d.key.locked}
                onClick={() => {
                  const next = auto({ ...d, key: k });
                  change(next);
                  void play(next, false);
                }}
              >
                ▷ {names[k.root]} {k.mode}
              </button>
            ))}
          </div>
          {(d.key.mode === 'custom' || (tool === 'JD Tune X' && d.mode === 'auto')) && (
            <div className="jd-row">
              {names.map((_, i) => (
                <button
                  className="jd-key"
                  disabled={d.key.locked}
                  key={i}
                  aria-pressed={degrees(d.key).includes(i)}
                  onClick={() => {
                    const scale = degrees(d.key);
                    const allowed = scale.includes(i) ? scale.filter((j) => j !== i) : [...scale, i];
                    if (allowed.length) keyPatch({ allowed, mode: 'custom', source: 'Manual' });
                  }}
                >
                  {names[(i + d.key.root) % 12]}
                </button>
              ))}
            </div>
          )}
          {tool === 'JD Tune X' && (
            <div className="jd-row">
              <button aria-pressed={d.mode === 'auto'} onClick={() => change(auto({ ...d, mode: 'auto' }))}>
                AUTO
              </button>
              <button aria-pressed={d.mode === 'midi'} onClick={() => change({ ...d, mode: 'midi' })}>
                MIDI
              </button>
              <button
                aria-pressed={d.mode === 'graph'}
                onClick={() => {
                  show(true);
                  change({ ...d, mode: 'graph', range: [start, end] });
                }}
              >
                GRAPH
              </button>
              {meterNote && (
                <>
                  <i />
                  <b className="jd-meter">
                    {label(meterNote.center)}　→　{label(target(meterNote, d))}
                  </b>
                  <meter min={-100} max={100} value={(target(meterNote, d) - meterNote.center) * 100} />
                  <b>{Math.round((target(meterNote, d) - meterNote.center) * 100)} ct to target</b>
                  <i />
                </>
              )}
              <button aria-pressed={showGraph} onClick={() => show(!showGraph)}>
                Show grid
              </button>
              <small>Monitor · Existing Live FX during recording. Tune after capture.</small>
            </div>
          )}
          {tool === 'JD Tune X' && d.mode === 'graph' && (
            <div className="jd-row">
              <button aria-pressed={snap} onClick={() => quantize(!snap)}>
                Snap
              </button>
              <button aria-pressed={d.smooth} onClick={() => change({ ...d, smooth: !d.smooth })}>
                {d.smooth ? 'Smooth' : 'Linear'}
              </button>
              <button
                disabled={!n}
                onClick={() =>
                  n &&
                  change({
                    ...d,
                    points: [
                      [Math.max(n.a, start), Math.round(n.center)],
                      [Math.min(n.b, end), Math.round(n.center)],
                    ],
                  })
                }
              >
                Flatten note
              </button>
              <button onClick={() => change({ ...d, points: [] })}>Reset curve</button>
              <small>Tap to set or delete anchors. Drag for a curve. Locked notes keep their targets.</small>
            </div>
          )}
          {(tool === 'JD Melody' || (tool === 'JD Tune X' && d.mode === 'midi')) && (
            <Melody {...{ p, c, d: { ...d, localKey: local }, a: start, b: end, change, finish, play, fail }} />
          )}
          <div className="jd-params">
            {param('amount', tool === 'JD Tune X' ? 'Amount' : 'Center', 100)}
            {param('variation', 'Variation', 100)}
            {param('transition', 'Transition', 200, 0, ' ms')}
            {param('speed', 'Retune Speed', 250, 0, ' ms')}
            {param('transpose', 'Transpose', 24, -24, ' st', 0.01)}
            {tool === 'JD Tune X' && (
              <>
                {param('humanize', 'Humanize', 100)}
                {param('flex', 'Flex', 100)}
                {param('low', 'Register low', 180, 55, ' Hz')}
                {param('high', 'Register high', 1200, 300, ' Hz')}
              </>
            )}
            {advanced && (
              <>
                {param('max', 'Max correction', 1200, 0, ' ct')}
                {param('min', 'Min note', 300, 0, ' ms')}
                {param('a4', 'A4', 460, 420, ' Hz')}
                {param('tolerance', 'Tolerance', 100, 0, ' ct')}
              </>
            )}
          </div>
          <div className="jd-row">
            <button className="primary" onClick={() => change(auto(d))}>
              Auto Correct
            </button>
            <button onClick={() => more(!advanced)} aria-pressed={advanced}>
              Fine controls
            </button>
            <small>
              {d.notes.filter((n) => within(n, start, end)).length} notes · Single voice only. Chords and stacked
              vocals can mislead detection.
            </small>
            <i />
            <small>━ Sung　┄ Target</small>
            <button
              title="Measure the isolated voice after pitch processing and before clip FX"
              onClick={() => (checking || measured ? invalidateMeasurement() : void checkOutput(d))}
              aria-pressed={!!measured}
            >
              {checking ? 'Cancel measurement' : measured ? '··· Measured pitch' : 'Measure output'}
            </button>
            <button onClick={() => scale(Math.max(1, zoom / 2))}>−</button>
            <button onClick={() => scale(Math.min(32, zoom * 2))}>＋</button>
          </div>
          {(tool !== 'JD Tune X' || showGraph) && (
            <Grid
              d={d}
              source={source}
              measured={measured}
              a={start}
              b={end}
              selected={selected}
              select={select}
              change={change}
              zoom={zoom}
              position={position}
              melody={tool === 'JD Melody'}
              graph={tool === 'JD Tune X' && d.mode === 'graph'}
              snap={snap}
            />
          )}
          {n && (
            <div className="jd-note">
              <b>
                {label(n.center)} → {label(target(n, d))} · {Math.round(100 * (target(n, d) - n.center))} ct
              </b>
              <button
                onClick={() => note({ locked: !n.locked, manual: n.locked ? n.manual : target(n, d) }, true)}
                aria-pressed={!!n.locked}
              >
                Lock note
              </button>
              <button disabled={n.locked} onClick={() => note({ manual: nearest(n.center, d.key) })}>
                Center note
              </button>
              <label>
                Fine{' '}
                <input
                  type="number"
                  step={1}
                  value={Math.round(100 * (target(n, d) - Math.round(n.center)))}
                  disabled={n.locked}
                  onChange={(e) =>
                    note(
                      { manual: clamp(Math.round(n.center) + Number(e.target.value) / 100, 0, 127) },
                      false,
                      'fine',
                    )
                  }
                />{' '}
                ct
              </label>
              <button
                disabled={n.locked || n.b - n.a < rate * 0.06}
                onClick={() => {
                  const mid = Math.round((n.a + n.b) / 2);
                  change({
                    ...d,
                    notes: d.notes.flatMap((v) =>
                      v === n
                        ? [
                            { ...n, b: mid },
                            { ...n, a: mid },
                          ]
                        : [v],
                    ),
                  });
                }}
              >
                Split
              </button>
              <button
                disabled={n.locked || !d.notes[selected[0] + 1] || d.notes[selected[0] + 1]?.locked}
                onClick={() => {
                  const i = selected[0],
                    notes = d.notes.slice();
                  notes.splice(i, 2, { ...n, b: notes[i + 1].b });
                  change({ ...d, notes });
                  select([i]);
                }}
              >
                Merge next
              </button>
              {tool === 'JD Melody' && (
                <>
                  {(
                    [
                      ['gain', 'Gain dB', -36, 18],
                      ['drift', 'Drift %', -100, 100],
                      ['mod', 'Modulation %', -100, 100],
                      ['delay', 'Timing ms', -250, 250],
                    ] as const
                  ).map(([field, title, min, max]) => (
                    <label key={field}>
                      {title}{' '}
                      <input
                        type="number"
                        disabled={n.locked}
                        min={min}
                        max={max}
                        value={n[field] ?? 0}
                        onChange={(e) => note({ [field]: clamp(+e.target.value, min, max) }, false, field)}
                      />
                    </label>
                  ))}
                  <label>
                    Start ms{' '}
                    <input
                      type="number"
                      disabled={n.locked || selected.length !== 1}
                      value={Math.round((n.a * 1000) / rate)}
                      onChange={(e) =>
                        note(
                          {
                            a: clamp(
                              Math.round((+e.target.value * rate) / 1000),
                              d.notes[selected[0] - 1]?.b ?? 0,
                              n.b - 1,
                            ),
                          },
                          false,
                          'a',
                        )
                      }
                    />
                  </label>
                  <label>
                    End ms{' '}
                    <input
                      type="number"
                      disabled={n.locked || selected.length !== 1}
                      value={Math.round((n.b * 1000) / rate)}
                      onChange={(e) =>
                        note(
                          {
                            b: clamp(
                              Math.round((+e.target.value * rate) / 1000),
                              n.a + 1,
                              d.notes[selected[0] + 1]?.a ?? d.length,
                            ),
                          },
                          false,
                          'b',
                        )
                      }
                    />
                  </label>
                </>
              )}
              <button
                disabled={n.locked}
                onClick={() =>
                  note({ manual: undefined, midi: undefined, gain: 0, mod: 0, drift: 0, auto: false, delay: 0 })
                }
              >
                Reset note
              </button>
              <i />
              <small>Shift · Multi select　 Alt · Fine drag</small>
            </div>
          )}
          {!n && (
            <div className="jd-error">Select a detected note. For silence or chords, try an isolated voice.</div>
          )}
          <div className="jd-status">
            <button aria-pressed={playing.startsWith('A')} onClick={() => void play(d, true)}>
              A · Original
            </button>
            <button aria-pressed={playing.startsWith('B')} onClick={() => void play(d, false)}>
              <Play size={14} /> B · Preview
            </button>
            <button onClick={stop} disabled={!playing} aria-label="Stop pitch">
              <Square size={13} />
            </button>
            <button aria-pressed={solo} onClick={() => isolate(!solo)}>
              Solo
            </button>
            <button aria-pressed={!solo} onClick={() => isolate(false)}>
              In Mix
            </button>
            <button aria-pressed={loop} onClick={() => repeat(!loop)}>
              Loop Selection
            </button>
            <span>
              {playing ||
                ((end - start) / rate / speed).toFixed(2) +
                  ' s · ' +
                  d.f0.filter((x) => !x).length +
                  ' unvoiced frames'}
            </span>
            <i />
            <button className="primary" disabled={!!status} onClick={() => finish(sessionFor(d))}>
              Apply to clip
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
