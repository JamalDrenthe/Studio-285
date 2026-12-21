import {vocalKeys,vocalDetectors} from './detector';
import { ResponsePanel } from './ResponsePanel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Disc3, Hourglass, RadioTower, Shield, SlidersHorizontal, X } from 'lucide-react';
import { encodeStereoWav } from '../audio/wavExport';
import { type Session, type Track, type Clip } from '../vocal/model';
import type { VocalAudio } from '../vocal/audio';
import { checkSession } from '../vocal/storage';
import { samples, roomTone } from './analyzer';
import { background, localIR } from './graph';
import {
  device,
  names,
  presets,
  fields,
  patterns,
  delayMs,
  latency,
  automatable,
  deviceIds,
  groupById,
  type Device,
  type DeviceId,
} from './spec';
import { chains, draft, changes, position, range, type Request, type Draft, type Target } from './edit';
import { Inspector } from './Inspector';
import { AutoBalance } from './AutoBalance';
import { OfflineRepair } from './OfflineRepair';
import { AlignControl } from './AlignControl';
import { ControlLearn } from './ControlLearn';
import { Performance } from './Performance';
import { Curve, Grid } from './Curves';
import { KeyPanel, Wave } from './KeyPanel';
import {
  DenoiseVisualizer,
  EchoVisualizer,
  LimiterVisualizer,
  SpaceVisualizer,
  TimeGridVisualizer,
} from './PluginVisuals';
import {
  guardMeterAtTime,
  telemetryAtTime,
  type CleanTelemetryFrame,
  type EchoTelemetryFrame,
  type GridTelemetryFrame,
  type SpaceTelemetryFrame,
  type SuiteTelemetryFrame,
} from './telemetry';
import { StudioKnob } from '../components/shared/StudioKnob';
import { mix, noiseOnly } from './preview';
import './suite.css';
const icons: Record<DeviceId, typeof Activity> = {
  'jd-key': Activity, 'jd-clean': SlidersHorizontal, 'jd-space': RadioTower,
  'jd-echo': Disc3, 'jd-grid': Hourglass, 'jd-guard': Shield,
  'jd-breath': Activity,
  'jd-declick': Activity,
  'jd-deplosive': Activity,
  'jd-vocoder': Activity,
  'jd-vocal-align': Activity,
  'jd-vocal-exciter': Activity,
  'jd-chorus': Activity,
  'jd-flanger': Activity,
  'jd-phaser': Activity,
  'jd-vibrato': Activity,
  'jd-distortion': Activity,
  'jd-crusher': Activity,
  'jd-filter': Activity,
  'jd-ring': Activity,
  'jd-shift': Activity,
  'jd-granular': Activity,
  'jd-shimmer': Activity,
  'jd-resonator': Activity,
  'jd-lofi': Activity,
  'jd-master-eq': Activity,
  'jd-linear-eq': Activity,
  'jd-master-comp': Activity,
  'jd-maximizer': Activity,
  'jd-band-width': Activity,
  'jd-harmonics': Activity,
  'jd-dither': Activity,
  'jd-auto-master': Activity,
  'jd-center-split': Activity,
  'jd-restore': Activity,
  'jd-dereverb': Activity,
  'jd-declip': Activity,
  'jd-balance': Activity,
  'jd-isolate': Activity,
  'jd-smart': Activity,
  'jd-legacy': Activity,
  'jd-formant': SlidersHorizontal, 'jd-vocal-transformer': RadioTower,
  'jd-vocal-rider': Activity, 'jd-doubler': RadioTower,
  'jd-multiband': SlidersHorizontal, 'jd-channel-strip': SlidersHorizontal,
  'jd-transient': Activity, 'jd-dynamic-eq': SlidersHorizontal,
  'jd-gate': Shield, 'jd-saturator': RadioTower,
  'jd-eq': SlidersHorizontal, 'jd-compressor': Activity,
  'jd-clipper': Activity, 'jd-stereo': SlidersHorizontal,
  'jd-tremolo': RadioTower, 'jd-autopan': Disc3,
};
export function Catalog({ pick, active }: { pick: (req: Request) => void; active?: DeviceId }) {
  return (
    <div className="js-devices">
      {deviceIds.map((id) => {
        const Icon = icons[id];
        return (
          <button
            key={id}
            type="button"
            className="jd-device-choice"
            aria-pressed={id === active}
            onClick={() => pick({ id })}
          >
            <Icon size={17} />
            <span>
              <small>{groupById[id]}</small>
              {names[id]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
function visible(d: Device, k: string, target: Target) {
  const p = d.params;
  if (target === 'returns' && k === 'mix') return false;
  if (d.id === 'jd-clean')
    return (
      ['mode', 'mix', 'hum', 'minimum'].includes(k) ||
      (p.mode === 2
        ? ['threshold', 'attack', 'hold', 'release', 'hysteresis']
        : ['reduction', 'floor', 'smooth']
      ).includes(k)
    );
  if (
    d.id === 'jd-echo' &&
    ((k === 'ms' && p.division) || (k === 'feel' && !p.division) || (k === 'right' && p.link))
  )
    return false;
  if (
    d.id === 'jd-space' &&
    ['trim', 'end', 'normalize', 'decay', 'size', 'diffuse', 'damping', 'tail', 'early', 'seed'].includes(k)
  )
    return (p.mode === 5) === ['trim', 'end', 'normalize'].includes(k);
  return true;
}
type Props = {
  p: Session;
  t: Track;
  c?: Clip;
  audio: VocalAudio;
  request: Request;
  close: () => void;
  apply: (p: Session) => void;
  seek: (n: number) => void;
};
export function Editor(props: Props) {
  const { p, t, c, audio, request, close, apply, seek } = props;
  const [req, open] = useState(request),
    ref = useRef<HTMLDialogElement>(null);
  const [state, set] = useState(() => draft(p, t, req, c)),
    [message, status] = useState('Ready'),
    [lane, automation] = useState(''),
    [data, measure] = useState<number[][]>([]),
    [liveGuard, setLiveGuard] = useState<number[] | undefined>(undefined),
    [liveTelemetry, setLiveTelemetry] = useState<SuiteTelemetryFrame | undefined>(undefined),
    [tail, tails] = useState(true),
    [play, head] = useState(0),
    [previewing, setPreviewing] = useState(false),
    [busy, wait] = useState(false);
  const before = useRef<Draft[]>([]),
    after = useRef<Draft[]>([]),
    sliding = useRef(false),
    stopper = useRef<AbortController>(undefined),
    rafRef = useRef<number>(0),
    previewFramesRef = useRef<SuiteTelemetryFrame[]>([]),
    previewGuardRef = useRef<number[][]>([]),
    source = useRef<AudioBufferSourceNode>(undefined);
  const { d, target, send } = state,
    { id, params: q } = d,
    { span, chain } = req;
  const { map, start, end, bar, beat, drop } = position(p, c, span);
  const last = map.secondsToTicks(Math.max(map.ticksToSeconds(bar), ...p.clips.map((x) => x.start + x.length)));
  const b = c && audio.assets.get(c.asset);
  const wave = useMemo(() => (b && c ? samples(c, b, span) : undefined), [b, c, span]);
  const [roomStart, rs] = useState(span?.start ?? 0),
    [roomEnd, re] = useState(span?.end ?? Math.min(1, c?.length ?? 1));
  const stop = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    stopper.current?.abort();
    source.current?.stop();
    source.current?.disconnect();
    source.current = undefined;
    previewFramesRef.current = [];
    previewGuardRef.current = [];
    setPreviewing(false);
    setLiveTelemetry(undefined);
    setLiveGuard(undefined);
    wait(false);
    head(0);
  };
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      stop();
      el.close();
    };
  }, []);
  useEffect(() => {
    if (id === 'jd-key' || previewing) return;
    let frame = 0;
    let lastTick = 0;
    const poll = (now: number) => {
      if (document.hidden) {
        frame = 0;
        return;
      }
      if (now - lastTick >= 50) {
        lastTick = now;
        const running = !!audio.graph && audio.ctx?.state === 'running';
        if (id === 'jd-guard') {
          const frames = running ? audio.graph?.suite.meters[d.uid] : undefined;
          setLiveGuard(frames && frames.length ? frames[frames.length - 1] : undefined);
          setLiveTelemetry(undefined);
        } else {
          const frames = running ? audio.graph?.suite.telemetry[d.uid] : undefined;
          setLiveTelemetry(frames && frames.length ? frames[frames.length - 1] : undefined);
          setLiveGuard(undefined);
        }
      }
      frame = requestAnimationFrame(poll);
    };
    const onVis = () => {
      if (document.hidden) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      } else if (!frame) {
        frame = requestAnimationFrame(poll);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    if (!document.hidden) frame = requestAnimationFrame(poll);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [audio, d.uid, id, previewing]);
  const edit = (s: Draft, group = false) => {
    stop();
    measure([]);
    status('Draft · preview to listen');
    if (!group || !sliding.current) before.current = [...before.current.slice(-63), state];
    sliding.current = group;
    after.current = [];
    set(s);
  };
  const patch = (x: Partial<Device>, group = false) => edit({ ...state, d: { ...d, ...x } }, group);
  function change(k: string, v: number, group = false) {
    const f = fields[id][k];
    if (!Number.isFinite(v)) return;
    if (k === 'detector' && v && d.automation?.ceiling)
      return status('Use Reset before switching. True Peak requires a fixed ceiling.');
    patch({ params: { ...q, [k]: Math.min(f[3], Math.max(f[2], v)) } }, group);
  }
  function switchTo(next: Request) {
    stop();
    open(next);
    automation('');
    measure([]);
    set(draft(p, t, next, c));
    before.current = [];
    after.current = [];
    status('Ready');
  }
  function undo(redo = false) {
    stop();
    measure([]);
    const a = redo ? after : before,
      z = redo ? before : after,
      prev = a.current.pop();
    if (prev) {
      z.current.push(state);
      set(prev);
    }
  }
  const launch = (r: Request) => switchTo({ ...r, span });
  function commit(next: Session) {
    try {
      checkSession(next);
      stop();
      apply(next);
    } catch (e) {
      status(String(e));
    }
  }
  const allowedKeys=vocalKeys(p.tracks,t.id,p.midiOverlays);
  const detectors=vocalDetectors(p);
  function save(remove = false) {
    try {
      if (!remove && d.enabled && id === 'jd-clean' && q.mode === 1 && !d.profile)
        throw Error('Learn a profile first.');
      if (!remove && id === 'jd-space' && q.mode === 5 && !d.ir) throw Error('Load a local IR first.');
      if(!remove&&target==='insert'&&d.sidechain&&!allowedKeys.has(d.sidechain))
        throw Error('Choose an available detector outside this routing loop.');
      commit(changes(p, t, state, chain, remove));
    } catch (e) {
      status(String(e));
    }
  }
  async function learn(hear = false, microphone = false) {
    stop();
    if (!microphone && (!b || !c)) return status('Select an audio clip.');
    const token = (stopper.current = new AbortController());
    wait(true);
    status('Learning noise…');
    try {
      const { rate, x } = microphone
        ? await roomTone(token.signal)
        : samples(c!, b!, { start: roomStart, end: roomEnd });
      const r = await background(
        { rate, x, source: microphone ? 'Mic · ' + crypto.randomUUID() : c!.asset },
        token.signal,
      );
      if (!token.signal.aborted) {
        const next = { ...d, profile: r.profile, params: { ...q, mode: 1 } };
        patch(next);
        status(r.warning || 'Room profile ready · compare Noise Only');
        if (hear) void listen('noise', next);
      }
    } catch (e) {
      if (!token.signal.aborted) status(String(e));
    } finally {
      if (!token.signal.aborted) wait(false);
    }
  }
  async function listen(action: 'A' | 'B' | 'noise' | 'export', effect = d) {
    stop();
    wait(true);
    const token = (stopper.current = new AbortController());
    status('Rendering locally…');
    try {
      const ctx = await audio.init();
      const project = action === 'A' || action === 'noise' || id === 'jd-key' ? p : changes(p, t, state, chain);
      checkSession(project);
      const selection = c && span ? { start: c.start + span.start, end: c.start + span.end } : undefined;
      const out =
        action === 'noise' && b
          ? { b: await noiseOnly(effect, b), meters: {} as Record<string, number[][]>, telemetry: {} as Record<string, SuiteTelemetryFrame[]> }
          : await mix(project, audio, selection, tail, action === 'A' || action === 'B');
      if (token.signal.aborted) return;
      const meterFrames = out.meters[d.uid] ?? [];
      const telemetryFrames = out.telemetry?.[d.uid] ?? [];
      measure(meterFrames);
      previewGuardRef.current = meterFrames;
      previewFramesRef.current = telemetryFrames;
      if (action === 'export') {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(encodeStereoWav(out.b));
        a.download = selection ? 'Selection.wav' : 'StudioMix.wav';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        status('WAV · ' + out.b.length + ' samples');
        return;
      }
      const node = (source.current = ctx.createBufferSource());
      node.buffer = out.b;
      node.connect(ctx.destination);
      const at = ctx.currentTime,
        from = action === 'noise' && c ? c.offset * (c.vocalFx?.tempo ?? 1) : 0;
      node.start(at, from, action === 'noise' ? c!.length * (c!.vocalFx?.tempo ?? 1) : out.b.duration);
      setPreviewing(true);
      let lastTelemetryPush = 0;
      const playing = () => {
        if (token.signal.aborted || node !== source.current) {
          rafRef.current = 0;
          return;
        }
        if (!document.hidden) {
          const seconds = Math.max(0, ctx.currentTime - at) + (selection?.start ?? 0);
          head(
            ((map.secondsToTicks(seconds) - (d.range?.[0] ?? 0)) /
              (beat * [1, bar / beat / 2, bar / beat, (2 * bar) / beat, (4 * bar) / beat][q.length] || last) +
              10000) %
              1,
          );
          const now = performance.now();
          if (now - lastTelemetryPush >= 33) {
            lastTelemetryPush = now;
            if (previewGuardRef.current.length) {
              setLiveGuard(guardMeterAtTime(previewGuardRef.current, seconds));
            }
            if (previewFramesRef.current.length) {
              setLiveTelemetry(telemetryAtTime(previewFramesRef.current, seconds));
            }
          }
        }
        rafRef.current = requestAnimationFrame(playing);
      };
      node.onended = () => {
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
        node.disconnect();
        if (source.current === node) {
          source.current = undefined;
          previewFramesRef.current = [];
          previewGuardRef.current = [];
          setPreviewing(false);
          setLiveTelemetry(undefined);
          setLiveGuard(undefined);
          head(0);
        }
      };
      playing();
      status(
        (action === 'noise' ? 'Noise Only · monitor' : action + ' · ' + (selection ? 'Selection' : 'Mix')) +
          ' · ' +
          out.b.duration.toFixed(3) +
          ' s',
      );
    } catch (e) {
      if (!token.signal.aborted) status(String(e));
    } finally {
      if (!token.signal.aborted) wait(false);
    }
  }
  useEffect(() => {
    if (!req.auto || id === 'jd-key') return;
    const timer = setTimeout(() => {
      if (id === 'jd-clean') void learn(true);
      else void listen('B');
    }, 0);
    return () => clearTimeout(timer);
  }, [req]);
  const grid = id === 'jd-grid',
    clean = id === 'jd-clean',
    echo = id === 'jd-echo',
    space = id === 'jd-space',
    guard = id === 'jd-guard';
  const existing =
    req.existing ?? (target === 'master' ? p.suite?.master.find((x) => x.uid === d.uid) : undefined);
  const route = target === 'master' ? 'Master' : target === 'returns' ? 'Shared return' : t.name;
  const reset = (name?: string) => {
    const a = device(id, name);
    if (a.params.detector && d.automation?.ceiling)
      return status('Use Reset first. True Peak requires a fixed ceiling.');
    patch({
      ...a,
      uid: d.uid,
      profile: name ? d.profile : undefined,
      range: name ? d.range : undefined,
      automation: name ? d.automation : undefined,
      curves: name ? d.curves : undefined,
      ir: name ? d.ir : undefined,
    });
  };
  const nudge = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo(e.shiftKey);
    }
  };
  return (
    <dialog ref={ref} data-slot-uid={d.uid} className="js-editor" aria-label="JD Suite" onKeyDown={nudge} onCancel={close}>
      <header className="js-row">
        <strong>
          JD <b>285</b>
        </strong>
        <span>
          {' '}
          / {t.name} · {c?.name ?? 'Track'}
        </span>
        <span className="js-grow" />
        <button onClick={close} aria-label="Close suite">
          <X size={15} />
        </button>
      </header>
      <Catalog active={id} pick={launch} />
      <main>
        <AutoBalance key={p.id} project={p} assets={audio.assets} apply={commit}/>
        <OfflineRepair/>
      <Inspector key={c?.id??'mix'} label={b?'Analyze source':'Analyze mix'} capture={async()=>{
          if(b)return b;
          await audio.init();
          return (await mix(p,audio,{start:0,end:8},false,false)).b;
        }} processed={id==='jd-key'?undefined:async()=>{
          const project=changes(p,t,state,chain);
          checkSession(project);
          const start=(c?.start??0)+(span?.start??0);
          return (await mix(project,audio,{start,end:start+8},false,false)).b;
        }}/>
        <div className="js-row">
          <h2>{names[id]}</h2>
          <span className="js-grow" />
          <select
            aria-label="Chain preset"
            value={chain ?? ''}
            onChange={(e) => {
              const name = e.target.value;
              if (name)
                launch({
                  id: (['jd-clean', 'jd-space', 'jd-grid', 'jd-guard'] as DeviceId[])[chains.indexOf(name)],
                  chain: name,
                });
            }}
          >
            <option value="">Chain presets</option>
            {chains.map((v) => (
              <option disabled={v === 'Bedroom Vocal' && !span} key={v}>
                {v}
              </option>
            ))}
          </select>
          {[...(p.suite?.master ?? []), ...(p.suite?.returns ?? [])].map((v) => (
            <button
              key={v.uid}
              onClick={() =>
                launch({ id: v.id, existing: v, target: p.suite?.master.includes(v) ? 'master' : 'returns' })
              }
            >
              {p.suite?.master.includes(v) ? 'Master' : 'Send'} · {names[v.id]}
            </button>
          ))}
        </div>
        {id === 'jd-key' ? (
          <KeyPanel auto={req.auto} p={p} c={c} span={span} audio={audio} apply={commit} />
        ) : (
          <>
            <div className="js-row">
              <select
                aria-label="Destination"
                value={target}
                disabled={!!existing || !!chain || state.translate}
                onChange={(e) => edit({ ...state, target: e.target.value as Target })}
              >
                <option value="insert">Insert · {t.name}</option>
                <option value="master">Master</option>
                {(space || echo) && <option value="returns">Shared return</option>}
              </select>
              <select aria-label="Preset" value={d.preset} onChange={(e) => reset(e.target.value)}>
                {Object.keys(presets[id]).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button aria-pressed={!d.enabled} onClick={() => patch({ enabled: !d.enabled })}>
                {d.enabled ? 'Bypass' : 'Bypassed'}
              </button>
              <button disabled={!before.current.length} onClick={() => undo()}>
                Undo
              </button>
              <button disabled={!after.current.length} onClick={() => undo(true)}>
                Redo
              </button>
              <button onClick={() => reset()}>Reset</button>
              {existing && <button onClick={() => save(true)}>Remove</button>}
            </div>
            {t.mix.bypass && target === 'insert' && (
              <p>Track in Dry mode · choose B Mix in the mixer to hear inserts.</p>
            )}
            {chain && (
              <p>
                {route} ·{' '}
                {chain === 'Bedroom Vocal'
                  ? 'Denoise · De-esser · Close Vocal · selected Echo Throw'
                  : chain === 'R&B Hook'
                    ? 'Warm Plate · Vocal Bounce with independent ducking'
                    : chain === 'Drill Drop'
                      ? 'Stutter 1/16 · Tape Stop · return at bar ' + (1 + drop / bar)
                      : 'PeakGuard · final insert'}
              </p>
            )}
            {guard && (
              <>
                <p>
                  {q.detector
                    ? 'True Peak · 8× detection · 0.35 dB margin'
                    : 'Sample Peak'}{' '}
                  · {target === 'master' ? 'Vervangt Glue & Limiter op de master. ' : ''}
                  {!d.enabled ? 'Bescherming UIT · ' : ''}
                  {latency(d, 48000)} samples bij 48 kHz
                </p>
                <LimiterVisualizer
                  d={d}
                  data={data}
                  liveFrame={liveGuard}
                  seek={(n) => {
                    seek(n);
                    close();
                  }}
                />
              </>
            )}
            {echo && (
              <EchoVisualizer
                d={d}
                bpm={p.bpm}
                activeAudio={previewing}
                telemetry={liveTelemetry?.kind === 'jd-echo' ? (liveTelemetry as EchoTelemetryFrame) : undefined}
              />
            )}
            {space && q.mode === 5 && (
              <label>
                Custom IR · local browser only{' '}
                <input
                  type="file"
                  accept="audio/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      try {
                        const ir = crypto.randomUUID();
                        await localIR(ir, f);
                        patch({ ir });
                      } catch (err) {
                        status(String(err));
                      }
                  }}
                />
                {d.ir ? 'Linked · ' + d.ir.slice(0, 8) : 'Choose an IR'}
              </label>
            )}
            {space && (
              <SpaceVisualizer
                d={d}
                activeAudio={previewing}
                telemetry={liveTelemetry?.kind === 'jd-space' ? (liveTelemetry as SpaceTelemetryFrame) : undefined}
              />
            )}
            {target === 'returns' && (
              <div className="js-row">
                100% wet · changes affect every connected track{' '}
                <label>
                  {t.name} send %{' '}
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={send}
                    onChange={(e) => edit({ ...state, send: Math.max(0, Math.min(100, +e.target.value)) })}
                  />
                </label>
              </div>
            )}
            {clean && (
              <>
                <div className="js-row">
                  <label>
                    Room tone from s{' '}
                    <input
                      type="number"
                      min={0}
                      step=".01"
                      value={roomStart}
                      onChange={(e) => rs(Math.max(0, +e.target.value))}
                    />
                  </label>
                  <label>
                    to s{' '}
                    <input
                      type="number"
                      step=".01"
                      value={roomEnd}
                      onChange={(e) => re(Math.min(c?.length ?? 0, +e.target.value))}
                    />
                  </label>
                  <button disabled={!b || busy} onClick={() => learn()}>
                    {d.profile ? 'Relearn' : 'Learn Noise'}
                  </button>
                  <button disabled={busy} onClick={() => learn(false, true)}>
                    Capture room · 1 s
                  </button>
                  <button disabled={!b || busy} onClick={() => listen('noise')}>
                    Noise Only
                  </button>
                </div>
                <DenoiseVisualizer
                  d={d}
                  learning={busy && message.toLowerCase().includes('learning')}
                  processingDelayMs={
                    d.profile ? (latency(d, d.profile.rate) * 1000) / d.profile.rate : undefined
                  }
                  telemetry={liveTelemetry?.kind === 'jd-clean' ? (liveTelemetry as CleanTelemetryFrame) : undefined}
                />
              </>
            )}
            {!guard && !space && target !== 'returns' && (
              <div className="js-row">
                {!!c && (
                  <button onClick={() => patch({ range: range(start, end) })}>
                    {echo ? 'Echo Throw' : grid ? 'Pattern on selection' : 'Apply to Selection'}
                  </button>
                )}
                {grid && (
                  <button
                    onClick={() =>
                      patch({
                        preset: 'Tape Stop',
                        params: { ...q, pattern: 4, length: 0 },
                        range: [drop - beat, drop],
                      })
                    }
                  >
                    Stop Before Drop
                  </button>
                )}
                {d.range && (
                  <>
                    <label>
                      Start tick{' '}
                      <input
                        type="number"
                        value={+d.range[0].toFixed(2)}
                        onChange={(e) => patch({ range: range(+e.target.value, d.range![1]) ?? d.range })}
                      />
                    </label>
                    <label>
                      End tick{' '}
                      <input
                        type="number"
                        value={+d.range[1].toFixed(2)}
                        onChange={(e) => patch({ range: range(d.range![0], +e.target.value) ?? d.range })}
                      />
                    </label>
                    <button onClick={() => patch({ range: undefined })}>Whole track</button>
                  </>
                )}
              </div>
            )}
            {grid && (
              <>
                <TimeGridVisualizer
                  d={d}
                  wave={wave?.x}
                  play={play}
                  activeAudio={previewing}
                  telemetry={liveTelemetry?.kind === 'jd-grid' ? (liveTelemetry as GridTelemetryFrame) : undefined}
                />
                <Performance
                  d={d}
                  project={() => changes(p, t, state, chain)}
                  audio={audio}
                  edit={patch}
                  stop={stop}
                  report={status}
                />
                <Wave data={wave?.x} duration={wave ? wave.x.length / wave.rate : 1} bpm={p.bpm} />
                <Grid d={d} edit={patch} play={play} />
              </>
            )}
            {(id==='jd-compressor'||id==='jd-master-comp') && <label>Sidechain
              <select value={d.sidechain??''} onChange={e=>patch({sidechain:e.target.value||undefined})}>
                <option value="">Internal</option>
                {d.sidechain && !detectors.has(d.sidechain) && <option disabled value={d.sidechain}>Missing source · No signal</option>}
                {Array.from(detectors,([key,name])=>target!=='insert'||allowedKeys.has(key)
                  ? <option key={key} value={key}>{name}</option> : null)}
              </select>
            </label>}
            {d.id==='jd-vocal-align'&&<AlignControl source={b} apply={value=>change('offsetMs',value)}/>}
            {!(["jd-key","jd-space","jd-clean","jd-echo","jd-grid","jd-guard"].includes(id)) && <ResponsePanel d={d} />}
                <ControlLearn key={d.uid} d={d} change={change}/>
            <div className="js-controls">
              {Object.entries(fields[id])
                .filter(([k]) => visible(d, k, target))
                .map(([k, [label, init, min, max, step = 1, items]]) => {
                  const displayLabel = q.detector && k === 'ceiling' ? 'Ceiling dBTP' : label;
                  const canAuto = automatable(id, k) && !(q.detector && k === 'ceiling');
                  if (items) {
                    return (
                      <div key={id + k} className="js-field js-field-select">
                        <div className="js-row">
                          <label htmlFor={'jd-' + k}>{displayLabel}</label>
                          {canAuto && (
                            <button
                              type="button"
                              aria-label={'Automate ' + label}
                              aria-pressed={!!d.automation?.[k]}
                              onClick={() => automation(k === lane ? '' : k)}
                            >
                              ∿
                            </button>
                          )}
                        </div>
                        <select id={'jd-' + k} value={q[k]} onChange={(e) => change(k, +e.target.value)}>
                          {items.map((v, i) => (
                            <option value={i} key={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }
                  const unitMatch = displayLabel.match(/\s(dBTP|dBFS|dB|ms|Hz|%|s)$/);
                  const unit = unitMatch ? unitMatch[1] : '';
                  const shortLabel = unit ? displayLabel.slice(0, -unit.length).trim() : displayLabel;
                  return (
                    <div key={id + k} className="js-field js-field-knob">
                      <StudioKnob
                        label={shortLabel}
                        unit={unit}
                        value={q[k]}
                        min={min}
                        max={max}
                        step={step}
                        defaultValue={init}
                        bipolar={min < 0 && max > 0}
                        accent={guard ? 'amber' : 'mint'}
                        automated={!!d.automation?.[k]}
                        onChange={(v) => change(k, v, true)}
                        onCommitEnd={() => (sliding.current = false)}
                        onAutomate={canAuto ? () => automation(k === lane ? '' : k) : undefined}
                      />
                    </div>
                  );
                })}
            </div>
            {lane && fields[id][lane] && !(q.detector && lane === 'ceiling') && (
              <Curve
                label={fields[id][lane][0] + ' · project ticks'}
                lane={d.automation?.[lane] ?? { shape: lane === 'pattern' ? 'step' : 'linear', points: [] }}
                min={fields[id][lane][2]}
                max={fields[id][lane][3]}
                span={last}
                step={lane === 'pattern'}
                base={q[lane]}
                commit={(v) => patch({ automation: { ...d.automation, [lane]: v } })}
              />
            )}
            {(echo || space) && target === 'insert' && !existing && !chain && (
              <button
                onClick={() =>
                  edit({
                    ...state,
                    translate: true,
                    extra: [
                      space
                        ? {
                            ...device('jd-echo', 'Vocal Bounce'),
                            params: {
                              ...device('jd-echo', 'Vocal Bounce').params,
                              mix: t.mix.live.echo,
                              feedback: 29,
                              depth: 0,
                            },
                          }
                        : {
                            ...device('jd-space'),
                            params: { ...device('jd-space').params, mix: t.mix.live.room, decay: 1.6 },
                          },
                    ],
                    d: {
                      ...d,
                      params: {
                        ...q,
                        mix: space ? t.mix.live.room : t.mix.live.echo,
                        ...(echo ? { division: 4, feel: 1, feedback: 29 } : { decay: 1.6 }),
                      },
                    },
                  })
                }
              >
                {state.translate ? 'Room & Delay off in B' : 'Translate Room & Delay · replace both old sends'}
              </button>
            )}
          </>
        )}
      </main>
      <footer className="js-row">
        <span className="js-grow" role="status">
          {message}
        </span>
        <label>
          <input type="checkbox" checked={tail} onChange={(e) => tails(e.target.checked)} /> Include tail
        </label>
        {id !== 'jd-key' && (
          <>
            <button disabled={busy} onClick={() => listen('A')}>
              A · Original
            </button>
            <button disabled={busy} onClick={() => listen('B')}>
              B · Preview
            </button>
            <button
              onClick={() => {
                stop();
                status('Stopped');
              }}
            >
              Stop & Clear
            </button>
          </>
        )}
        <button disabled={busy} onClick={() => listen('export')}>
          {span ? 'Selection WAV' : 'Mix WAV'}
        </button>
        {id !== 'jd-key' && (
          <button className="primary" disabled={busy} onClick={() => save()}>
            Apply · {route}
          </button>
        )}
      </footer>
    </dialog>
  );
}
