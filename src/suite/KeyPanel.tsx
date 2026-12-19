import { useEffect, useRef, useState, useMemo } from 'react';
import { defaultKey, names, type Key } from '../vocal/pitch/model';
import { fxDefaults } from '../vocal/pitch/fx';
import { getTempoMap } from '../tempo/projectTempo';
import { clampBpm, tapTempo } from '../tempo/tempoMap';
import { decodeVocalFile, type VocalAudio } from '../vocal/audio';
import type { Session, Clip } from '../vocal/model';
import type { Region } from '../vocal/regions';
import { Visual3DHost } from '../components/visual3d/Visual3DHost';
import type { KeyBpm3DProps } from '../components/visual3d/types';
import { blank } from './spec';
import { liveAnalysis, runAnalysis, samples } from './analyzer';
import type { Findings } from './analysis';
const keys = new WeakMap<AudioBuffer, string>();
const title = (k: Key) => names[k.root] + ' ' + k.mode;
export function Wave({
  data,
  duration,
  beats = [],
  offset = 0,
  bpm,
  first,
}: {
  data?: Float32Array;
  duration: number;
  beats?: number[];
  offset?: number;
  bpm?: number;
  first?: (n: number) => void;
}) {
  const path = useMemo(() => {
    if (!data) return '';
    let path = '';
    for (let i = 0; i < 800; i++) {
      let max = 0;
      for (
        let j = Math.floor((i * data.length) / 800);
        j < ((i + 1) * data.length) / 800;
        j += Math.max(1, Math.floor(data.length / 100000))
      )
        max = Math.max(max, Math.abs(data[j]));
      const h = Math.min(48, max * 85);
      path += 'M' + i + ' ' + (50 - h) + 'v' + 2 * h;
    }
    return path;
  }, [data]);
  const step = bpm ? 60 / bpm : 0;
  return (
    <svg
      className="js-wave"
      viewBox="0 0 800 100"
      preserveAspectRatio="none"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        first?.(((e.clientX - box.left) * duration) / box.width);
      }}
    >
      <path d={path} stroke="var(--mint)" opacity=".55" />
      {beats.map((s, i) => (
        <path key={i} d={'M' + (s * 800) / duration + ' 70v30'} stroke="#a49cff" strokeWidth="2" />
      ))}
      {!!step &&
        Array.from({ length: Math.min(1600, Math.ceil(duration / step) + 1) }, (_, i) => (
          <path
            key={i}
            d={'M' + ((offset + i * step) * 800) / duration + ' 0v' + (i % 4 ? 25 : 100)}
            stroke="#ffbf70"
            strokeWidth={i % 4 ? 1 : 2}
          />
        ))}
    </svg>
  );
}
export function KeyPanel({
  p,
  c,
  span,
  audio,
  apply,
  auto,
}: {
  auto?: boolean;
  p: Session;
  c?: Clip;
  span?: Region;
  audio: VocalAudio;
  apply: (p: Session) => void;
}) {
  const [id, choose] = useState(c?.id ?? p.clips[0]?.id),
    [file, load] = useState<{ b: AudioBuffer; name: string }>();
  const [state, status] = useState('Ready'),
    [settings, describe] = useState(''),
    [found, result] = useState<Findings>(),
    [bpm, tempo] = useState(p.bpm),
    [bpmSource, setBpmSource] = useState<'project' | 'detected' | 'manual'>('project'),
    [offset, place] = useState(0),
    [key, pick] = useState<Key>(p.pitchKey ?? { ...defaultKey, mode: 'major' }),
    [beatPulse, setBeatPulse] = useState<{ active: boolean; beat: number; phase: number; liveBpm: number }>({
      active: false,
      beat: 0,
      phase: 0,
      liveBpm: p.bpm,
    });
  const [details, expand] = useState(false),
    [section, limit] = useState(!!span);
  const abort = useRef<AbortController>(undefined),
    clickMix = useRef<GainNode>(undefined),
    sound = useRef<AudioBufferSourceNode[]>([]),
    taps = useRef<number[]>([]);
  const clip = p.clips.find((x) => x.id === id),
    b = file?.b ?? (clip && audio.assets.get(clip.asset)),
    name = file?.name ?? clip?.name ?? 'Local file';
  const region = section && clip === c ? span : undefined;
  const data = useMemo(
    () =>
      !b
        ? undefined
        : clip && !file
          ? samples(clip, b, region)
          : samples({ offset: 0, length: b.duration } as Clip, b),
    [b, clip, region, file],
  );
  const duration = data ? data.x.length / data.rate : 0;
  const suite = p.suite ?? blank(),
    locked = p.pitchKey?.locked;
  const stop = () => {
    abort.current?.abort();
    sound.current.forEach((s) => {
      s.stop();
      s.disconnect();
    });
    sound.current = [];
    clickMix.current?.disconnect();
    clickMix.current = undefined;
  };
  useEffect(() => {
    const timer = auto ? setTimeout(() => void analyze(), 0) : undefined;
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
  const set = (n: number, src: 'project' | 'detected' | 'manual' = 'manual') => {
    tempo(Number((clampBpm(n) ?? p.bpm).toFixed(2)));
    setBpmSource(src);
  };
  const reset = () => {
    stop();
    result(undefined);
    place(0);
    set(p.bpm, 'project');
    pick(p.pitchKey ?? { ...defaultKey, mode: 'major' });
    status('Ready');
    describe('');
    taps.current = [];
  };
  const show = (r: Findings, s: string) => {
    result(r);
    if (r.bpm) set(r.bpm, 'detected');
    if (r.keys[0] && !locked) pick(r.keys[0]);
    place(r.beats[0] ?? 0);
    status(s);
  };
  async function analyze(live = false) {
    stop();
    result(undefined);
    const task = (abort.current = new AbortController()),
      signal = task.signal;
    try {
      if (live) {
        status('Listening · microphone muted');
        await liveAnalysis(signal, show, describe);
        return;
      }
      if (!b || !data) throw Error('Choose a clip or file.');
      status('Analyzing…');
      if (!keys.has(b)) keys.set(b, crypto.randomUUID());
      const r = await runAnalysis(
        data.x.slice(),
        data.rate,
        name,
        signal,
        false,
        details,
        [keys.get(b), data.start, data.stop, data.rate, name, details, '2.0.0'].join(':'),
      );
      if (!signal.aborted) show(r, r.bpm ? 'Analyzed' : 'No stable tempo · tap a beat');
    } catch (e) {
      if (!signal.aborted) status(String(e));
    }
  }
  async function listen() {
    stop();
    if (!b || !data) return;
    const token = (abort.current = new AbortController());
    try {
      const ctx = await audio.init();
      if (token.signal.aborted) return;
      const start = ctx.currentTime + 0.04,
        len = Math.min(35, duration);
      // Reserve headroom for a full scale beat and the additional click.
      const monitor = ctx.createGain();
      clickMix.current = monitor;
      monitor.gain.value = 0.8;
      monitor.connect(ctx.destination);
      function play(buffer: AudioBuffer, time: number, pos: number, duration: number) {
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(monitor);
        node.start(time, pos, duration);
        sound.current.push(node);
      }
      play(b, start, data.start / data.rate, len);
      const pulse = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.03), ctx.sampleRate);
      for (let i = 0; i < pulse.length; i++)
        pulse.getChannelData(0)[i] =
          0.24 * Math.sin((i * 2 * Math.PI * 1140) / ctx.sampleRate) * Math.exp((-i * 180) / ctx.sampleRate);
      for (let t = offset; t < len; t += 60 / bpm) play(pulse, start + t, 0, pulse.duration);
      status('Beat + click · ' + bpm + ' BPM');
    } catch (e) {
      status(String(e));
    }
  }
  const map = useMemo(() => getTempoMap({ ...p.productionTempo, bpm: p.bpm }), [p.bpm, p.productionTempo]);
  const beatsPerBar = p.productionTempo?.timeSignature?.numerator ?? 4;
  const hasTempoAutomation = map.toJSON().length > 1;
  useEffect(() => {
    let frame = 0;
    let lastTick = 0;
    const step = (now: number) => {
      if (document.hidden) {
        frame = 0;
        return;
      }
      if (now - lastTick >= 40) {
        lastTick = now;
        const playing = !!audio.graph && audio.ctx?.state === 'running';
        if (playing) {
          const sec = Math.max(0, audio.position());
          const tick = map.secondsToTicks(sec);
          const ticksPerBeat = 480;
          const beatFloat = tick / ticksPerBeat;
          const beatIdx = ((Math.floor(beatFloat) % beatsPerBar) + beatsPerBar) % beatsPerBar;
          const phase = beatFloat - Math.floor(beatFloat);
          const liveBpm = Number(map.bpmAtTick(tick).toFixed(2));
          setBeatPulse({ active: true, beat: beatIdx, phase, liveBpm });
        } else {
          setBeatPulse((prev) => (prev.active ? { active: false, beat: 0, phase: 0, liveBpm: p.bpm } : prev));
        }
      }
      frame = requestAnimationFrame(step);
    };
    const onVis = () => {
      if (document.hidden) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      } else if (!frame) {
        frame = requestAnimationFrame(step);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    if (!document.hidden) frame = requestAnimationFrame(step);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [audio, beatsPerBar, map, p.bpm]);
  const edit = (fit: boolean) => {
    if (!clip || file) return;
    const f = clip.vocalFx ?? fxDefaults,
      tempo = p.bpm / bpm,
      scale = f.tempo / tempo;
    if (
      fit &&
      (tempo < 0.5 ||
        tempo > 2 ||
        (clip.productionTiming && clip.productionTiming.mode !== 'none') ||
        f.engine === 'Tape')
    )
      return status('Use 50 to 200% in JD Real-TimeFX. Reset Tape or Production stretch first.');
    const next = {
      ...clip,
      sampleBpm: bpm,
      productionTiming: clip.productionTiming && { ...clip.productionTiming, sourceBpm: bpm },
      ...(fit
        ? {
            offset: clip.offset * scale,
            length: clip.length * scale,
            fadeIn: clip.fadeIn * scale,
            fadeOut: clip.fadeOut * scale,
            vocalFx: { ...f, tempo, bpm },
          }
        : {}),
    };
    apply({ ...p, clips: p.clips.map((x) => (x === clip ? next : x)) });
  };
  return (
    <>
      <div className="js-row">
        <label>
          Source{' '}
          <select
            aria-label="Source"
            value={file ? 'file' : (id ?? '')}
            onChange={(e) => {
              reset();
              load(undefined);
              choose(e.target.value);
            }}
          >
            {file && <option value="file">{file.name}</option>}
            {p.clips.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label className="js-file">
          Open audio
          <input
            hidden
            type="file"
            accept="audio/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              reset();
              const token = (abort.current = new AbortController());
              try {
                const b = await decodeVocalFile(f);
                if (!token.signal.aborted) load({ b, name: f.name });
              } catch {
                status('Cannot decode audio. Try PCM WAV.');
              }
            }}
          />
        </label>
        <button className="primary" disabled={!data} onClick={() => analyze()}>
          Analyze
        </button>
        <button onClick={() => analyze(true)}>Live</button>
        <button
          onClick={() => {
            stop();
            status('Stopped');
          }}
        >
          Stop
        </button>
        <button onClick={reset}>Reset</button>
        {span && clip === c && !file && (
          <button
            aria-pressed={section}
            onClick={() => {
              reset();
              limit(!section);
            }}
          >
            Selection
          </button>
        )}
        <label>
          <input type="checkbox" checked={details} onChange={(e) => expand(e.target.checked)} /> Chords & sections
        </label>
      </div>
      <Visual3DHost
        sceneProps={
          {
            kind: 'keybpm',
            active: beatPulse.active,
            beat: beatPulse.beat,
            beatsPerBar,
            phase: beatPulse.phase,
            bpm: bpmSource === 'project' && beatPulse.active ? beatPulse.liveBpm : bpm,
            root: key.root,
            mode: key.mode,
            hasDetection: !!(found?.keys.length && key.source !== 'Manual'),
          } satisfies KeyBpm3DProps
        }
        ariaLabel={`JD Key & BPM 3D fasetuner: ${bpmSource === 'project' && beatPulse.active ? beatPulse.liveBpm : bpm} BPM, toonsoort ${title(key)}, ${beatPulse.active ? `tel ${beatPulse.beat + 1} van ${beatsPerBar}` : 'transport gestopt'}`}
        height={158}
        signalBadge={{
          text: beatPulse.active
            ? `LIVE TRANSPORT · Tel ${beatPulse.beat + 1}/${beatsPerBar} · Fase ${Math.round(beatPulse.phase * 100)}% · ${title(key)}`
            : `Transport gestopt · ${bpm} BPM · ${title(key)}`,
          tone: beatPulse.active ? 'live' : 'idle',
        }}
        fallback2D={
          <svg
            className="js-vis-svg"
            style={{ height: '100%' }}
            viewBox="0 0 800 140"
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`2D fasetuner: ${bpm} BPM, ${title(key)}`}
          >
            <circle cx="400" cy="70" r="52" fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="6" />
            {names.map((note, idx) => {
              const a = (idx / 12) * Math.PI * 2 - Math.PI / 2;
              const nx = 400 + Math.cos(a) * 52;
              const ny = 70 + Math.sin(a) * 52;
              const isRoot = idx === key.root;
              return (
                <g key={note}>
                  <circle cx={nx} cy={ny} r={isRoot ? 6 : 3.5} fill={isRoot ? '#5eead4' : '#475569'} />
                </g>
              );
            })}
            <circle cx="400" cy="70" r="28" fill="none" stroke="rgba(56,189,248,0.28)" strokeWidth="3" />
            {(() => {
              const bpb = Math.max(1, beatsPerBar);
              const totalPhase = ((beatPulse.beat % bpb) + beatPulse.phase) / bpb;
              const pa = totalPhase * Math.PI * 2 - Math.PI / 2;
              return (
                <circle
                  cx={400 + Math.cos(pa) * 28}
                  cy={70 + Math.sin(pa) * 28}
                  r="5.5"
                  fill={beatPulse.active ? (beatPulse.beat === 0 ? '#fbbf24' : '#5eead4') : '#64748b'}
                />
              );
            })()}
            <text x="400" y="75" textAnchor="middle" fill="#f8fafc" fontSize="14" fontWeight="700">
              {title(key)}
            </text>
          </svg>
        }
      />
      <div className="js-keybpm-grid">
        <section className="js-keybpm-card" aria-label="Tempo (BPM)">
          <div className="js-keybpm-card-head">
            <span className="js-vis-kicker">TEMPO</span>
            <span className={`js-badge ${bpmSource === 'detected' ? 'is-live' : ''}`}>
              {bpmSource === 'project'
                ? hasTempoAutomation
                  ? 'Projecttempo · geautomatiseerd'
                  : 'Projecttempo'
                : bpmSource === 'detected'
                  ? 'Analysedetectie'
                  : 'Handmatig / Tap'}
            </span>
          </div>
          <div className="js-keybpm-value">
            <strong>
              {bpmSource === 'project' && beatPulse.active ? beatPulse.liveBpm : bpm} <small>BPM</small>
            </strong>
            <div
              className="js-beat-leds"
              role="status"
              aria-label={
                beatPulse.active
                  ? `Transport puls tel ${beatPulse.beat + 1} van ${beatsPerBar}`
                  : 'Transport gestopt'
              }
            >
              {Array.from({ length: beatsPerBar }, (_, i) => (
                <span
                  key={i}
                  className={`js-beat-led${i === 0 ? ' is-downbeat' : ''}${beatPulse.active && beatPulse.beat === i ? ' is-lit' : ''}`}
                />
              ))}
            </div>
          </div>
          <small>
            {beatPulse.active
              ? `Gekoppeld aan transportklok & tempo map · tel ${beatPulse.beat + 1}/${beatsPerBar}`
              : `Project: ${p.bpm} BPM${hasTempoAutomation ? ' (tempo map actief)' : ''} · puls volgt transportklok`}
          </small>
        </section>

        <section className="js-keybpm-card" aria-label="Toonsoort">
          <div className="js-keybpm-card-head">
            <span className="js-vis-kicker">TOONSOORT</span>
            <span className={`js-badge ${found?.keys.length && key.source !== 'Manual' ? 'is-live' : ''}`}>
              {found?.keys.length && key.source !== 'Manual'
                ? 'Analysedetectie'
                : key.source === 'Manual'
                  ? 'Handmatig'
                  : 'Projecttoonsoort'}
            </span>
          </div>
          <div className="js-keybpm-value">
            <strong>
              {found && !found.keys.length && key.source === 'Manual' ? 'Manual · ' + title(key) : title(key)}
            </strong>
          </div>
          <small role="status">
            {state}
            {found && !found.keys.length ? ' · Onvoldoende harmonische informatie · handmatige toonsoort' : ''}{' '}
            {settings}
          </small>
        </section>
      </div>
      <Wave data={data?.x} duration={duration || 1} bpm={bpm} offset={offset} beats={found?.beats} first={place} />
      <p>
        {name} · {duration.toFixed(2)} s · Violet marks detections. Click to set the amber downbeat.{' '}
        {found?.alternative ? 'Independent tempo ' + found.alternative.toFixed(2) : ''}
      </p>
      <div className="js-row">
        <label>
          BPM <input type="number" value={bpm} min={10} max={522} onChange={(e) => set(+e.target.value)} />
        </label>
        {auto && (
          <>
            <button onClick={() => set(70)}>70 BPM</button>
            <button onClick={() => set(140)}>140 BPM</button>
          </>
        )}
        <button onClick={() => set(bpm / 2)}>Half Tempo</button>
        <button onClick={() => set(bpm * 2)}>Double Tempo</button>
        <button
          onClick={() => {
            taps.current.push(performance.now());
            set(tapTempo(taps.current) ?? bpm);
          }}
        >
          Tap Tempo
        </button>
        <label>
          First beat ms{' '}
          <input
            type="number"
            value={Math.round(offset * 1000)}
            onChange={(e) => place(Math.max(0, +e.target.value / 1000))}
          />
        </label>
        <button disabled={!data} onClick={listen}>
          Beat + Click
        </button>
      </div>
      <div className="js-row">
        <select
          disabled={locked}
          aria-label="Root"
          value={key.root}
          onChange={(e) => pick({ ...key, root: +e.target.value, source: 'Manual' })}
        >
          {names.map((n, i) => (
            <option value={i} key={i}>
              {n}
            </option>
          ))}
        </select>
        <select
          aria-label="Scale"
          disabled={locked}
          value={key.mode}
          onChange={(e) => pick({ ...key, mode: e.target.value as Key['mode'], source: 'Manual' })}
        >
          {['major', 'minor', 'chromatic', ...(key.mode === 'custom' ? ['custom'] : [])].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        {found?.keys.map((k) => (
          <button key={title(k)} disabled={locked} onClick={() => pick(k)}>
            {title(k)}
          </button>
        ))}
        <span>Source · {key.source}</span>
      </div>
      <p>
        MIDI and tempo synced effects follow the project. Fixed audio stays in seconds. Existing tempo automation
        keeps priority.
      </p>
      <div className="js-row">
        <button
          disabled={locked}
          className="primary"
          onClick={() =>
            apply({
              ...p,
              pitchKey: key,
              clips: p.clips.map((x) =>
                x.pitch && !x.pitch.localKey && !x.pitch.key.locked ? { ...x, pitch: { ...x.pitch, key } } : x,
              ),
            })
          }
        >
          Use as Project Key
        </button>
        <button
          aria-pressed={!!locked}
          onClick={() => apply({ ...p, pitchKey: { ...(p.pitchKey ?? key), locked: !locked } })}
        >
          {locked ? 'Unlock Key' : 'Lock Key'}
        </button>
        <button
          disabled={suite.lockedBpm}
          className="primary"
          onClick={() =>
            apply({ ...p, bpm, midiGridBpm: p.midiOverlays?.length ? (p.midiGridBpm ?? p.bpm) : undefined })
          }
        >
          Use as Project BPM
        </button>
        <button
          aria-pressed={!!suite.lockedBpm}
          onClick={() => apply({ ...p, suite: { ...suite, lockedBpm: !suite.lockedBpm } })}
        >
          {suite.lockedBpm ? 'Unlock BPM' : 'Lock BPM'}
        </button>
        {clip && !file && (
          <>
            <button onClick={() => edit(false)}>Set Sample BPM</button>
            <button onClick={() => edit(true)}>Fit Clip to Project</button>
          </>
        )}
      </div>
      {!!found?.sections.length && (
        <details>
          <summary>Review {found.sections.length} proposals</summary>
          {found.sections.map((x, i) => (
            <label key={i}>
              {x.time.toFixed(2)} s{' '}
              <input
                type="text"
                maxLength={70}
                value={x.label}
                onChange={(e) =>
                  result({
                    ...found,
                    sections: found.sections.map((v, j) => (j === i ? { ...v, label: e.target.value } : v)),
                  })
                }
              />
            </label>
          ))}
          <button
            onClick={() =>
              apply({
                ...p,
                suite: {
                  ...suite,
                  sections: found.sections.map((x) => ({
                    tick: map.secondsToTicks((clip?.start ?? 0) + (region?.start ?? 0) + x.time),
                    label: x.label,
                  })),
                },
              })
            }
          >
            Save proposals
          </button>
        </details>
      )}
      {suite.sections?.length ? (
        <details>
          <summary>Saved changes</summary>
          {suite.sections.map((s, i) => (
            <span key={i}>
              {' '}
              {map.ticksToSeconds(s.tick).toFixed(2)}s · {s.label}{' '}
            </span>
          ))}
        </details>
      ) : null}
    </>
  );
}
