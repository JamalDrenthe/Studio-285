import { useMemo } from 'react';
import { Visual3DHost } from '../components/visual3d/Visual3DHost';
import { DelayViewSelector, delayViews, useDelayVisualStyle } from '../components/visual3d/DelayViewSelector';
import type {
  Delay3DProps,
  DelayTap3D,
  Denoise3DProps,
  Limiter3DProps,
  Reverb3DProps,
  TimeGrid3DProps,
} from '../components/visual3d/types';
import { custom } from './edit';
import { delayMs, fields, patterns, valueAt, type Device } from './spec';
import type {
  CleanTelemetryFrame,
  EchoTelemetryFrame,
  GridTelemetryFrame,
  SpaceTelemetryFrame,
} from './telemetry';

const dbFromLin = (x: number) => 20 * Math.log10(Math.max(1e-6, x));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const fmtDb = (v: number) => (!Number.isFinite(v) || v < -60 ? '−∞' : v.toFixed(1));
const SIGNAL_FLOOR = 1e-4;

export function SpaceVisualizer({
  d,
  activeAudio,
  telemetry,
}: {
  d: Device;
  activeAudio: boolean;
  telemetry?: SpaceTelemetryFrame;
}) {
  const q = d.params;
  const bypassed = !d.enabled;
  const roomName = fields['jd-space'].mode[5]?.[q.mode] ?? 'Room';
  const preRatio = clamp(q.pre / 250, 0, 0.22);
  const decayNorm = clamp(q.decay / 12, 0.08, 1);
  const brightNorm = clamp((100 - q.damping) / 100, 0.15, 1);
  const widthNorm = clamp(q.width / 150, 0, 1);
  const earlyNorm = clamp(q.early / 100, 0, 1);
  const tailNorm = clamp(q.tail / 100, 0.08, 1);

  const wetPeak = telemetry ? Math.max(telemetry.wetPeakL, telemetry.wetPeakR) : 0;
  const dryPeak = telemetry?.dryPeak ?? 0;
  const hasRealSignal = !bypassed && !!telemetry && (wetPeak > SIGNAL_FLOOR || dryPeak > SIGNAL_FLOOR);
  const wetDb = hasRealSignal && wetPeak > SIGNAL_FLOOR ? dbFromLin(wetPeak) : -Infinity;

  const startX = 24 + preRatio * 180;
  const spanW = 540 * (0.28 + 0.72 * decayNorm);
  const steps = 36;
  const upperPoints: string[] = [];
  const lowerPoints: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = startX + t * spanW;
    const env = Math.exp(-3.4 * t) * tailNorm * (0.35 + 0.65 * (q.mix / 100));
    const spread = 44 * env * (0.45 + 0.55 * widthNorm);
    upperPoints.push(`${x.toFixed(1)},${(60 - spread).toFixed(1)}`);
    lowerPoints.unshift(`${x.toFixed(1)},${(60 + spread).toFixed(1)}`);
  }
  const tailPolygon = `${startX.toFixed(1)},60 ${upperPoints.join(' ')} ${lowerPoints.join(' ')}`;

  const earlyBars = [0.06, 0.14, 0.23, 0.34, 0.47].map((pos, idx) => {
    const x = startX + pos * 76;
    const h = (14 + (5 - idx) * 6) * earlyNorm;
    return { x, h };
  });

  const statusLabel = bypassed
    ? 'BYPASS'
    : hasRealSignal
      ? `NATTE STAART ${fmtDb(wetDb)} dBFS`
      : activeAudio
        ? 'STILTE · GEEN SIGNAAL'
        : 'GEEN SIGNAAL · STANDBY';

  const sceneProps = useMemo<Reverb3DProps>(
    () => ({
      kind: 'reverb',
      bypassed,
      hasSignal: hasRealSignal,
      decay: q.decay,
      preMs: q.pre,
      size: q.size,
      width: q.width,
      damping: q.damping,
      early: q.early,
      tail: q.tail,
      mix: q.mix,
      wetRmsL: telemetry?.wetRmsL ?? 0,
      wetRmsR: telemetry?.wetRmsR ?? 0,
      wetPeakL: telemetry?.wetPeakL ?? 0,
      wetPeakR: telemetry?.wetPeakR ?? 0,
      dryPeak,
      correlation: telemetry?.correlation ?? 0,
    }),
    [bypassed, hasRealSignal, q.decay, q.pre, q.size, q.width, q.damping, q.early, q.tail, q.mix, telemetry, dryPeak],
  );

  const fallback2D = (
    <svg
      className="js-vis-svg"
      style={{ height: '100%' }}
      viewBox="0 0 800 120"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Reverb staart ${q.decay.toFixed(1)} seconden, predelay ${q.pre} milliseconden${hasRealSignal ? `, natte staart ${fmtDb(wetDb)} dBFS` : ', geen signaal'}`}
    >
      <defs>
        <linearGradient id="js-space-tail" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={`rgba(94, 234, 212, ${(0.28 + 0.38 * brightNorm).toFixed(2)})`} />
          <stop offset="55%" stopColor="rgba(56, 189, 248, 0.24)" />
          <stop offset="100%" stopColor="rgba(56, 189, 248, 0.02)" />
        </linearGradient>
      </defs>
      <line x1="0" y1="60" x2="800" y2="60" stroke="rgba(148,163,184,0.18)" strokeDasharray="3 4" />
      <rect x="24" y="16" width={Math.max(2, startX - 24)} height="88" fill="rgba(245, 158, 11, 0.1)" />
      <line x1="24" y1="18" x2="24" y2="102" stroke="#f8fafc" strokeWidth="2.5" />
      {earlyBars.map((bar, i) => (
        <line
          key={i}
          x1={bar.x}
          y1={60 - bar.h}
          x2={bar.x}
          y2={60 + bar.h}
          stroke="#fbbf24"
          strokeWidth="2"
          opacity={bypassed ? 0.25 : 0.78}
        />
      ))}
      <polygon
        points={tailPolygon}
        fill="url(#js-space-tail)"
        stroke="#5eead4"
        strokeWidth="1.4"
        opacity={bypassed ? 0.25 : 1}
      />
      <text x="28" y="16" fill="#94a3b8" fontSize="10" fontFamily="ui-monospace, monospace">
        0 ms
      </text>
      <text x={startX + 4} y="16" fill="#fbbf24" fontSize="10" fontFamily="ui-monospace, monospace">
        +{q.pre} ms
      </text>
      <text x="790" y="16" textAnchor="end" fill="#94a3b8" fontSize="10" fontFamily="ui-monospace, monospace">
        HP {q.low} Hz · LP {q.high} Hz · Damp {q.damping}%
      </text>
    </svg>
  );

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}`}
      aria-label="Reverb 3D ruimtelijke weergave"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">RUIMTELIJKE KAMER &amp; NATTE STAART · 3D</span>
          <strong>
            {q.decay.toFixed(1)} <small>s</small> · {roomName}
          </strong>
        </div>
        <div className="js-vis-badges">
          <span className={`js-badge ${bypassed ? 'is-warn' : hasRealSignal ? 'is-live' : ''}`}>
            {statusLabel}
          </span>
          <span className="js-badge">Predelay {q.pre} ms</span>
          <span className="js-badge">Breedte {q.width}%</span>
          <span className="js-badge">Mix {q.mix}%</span>
        </div>
      </div>

      <Visual3DHost
        sceneProps={sceneProps}
        ariaLabel={`JD Space 3D kamer: ${roomName}, verval ${q.decay.toFixed(1)} s, ${statusLabel}`}
        height={176}
        signalBadge={{
          text: bypassed
            ? 'BYPASS'
            : hasRealSignal
              ? `Wet L ${fmtDb(dbFromLin(telemetry!.wetPeakL))} · R ${fmtDb(dbFromLin(telemetry!.wetPeakR))} dBFS · Corr ${telemetry!.correlation.toFixed(2)}`
              : 'Geen signaal · start afspelen of B · Preview voor live natte staart',
          tone: bypassed ? 'warn' : hasRealSignal ? 'live' : 'idle',
        }}
        fallback2D={fallback2D}
      />
    </section>
  );
}

export function EchoVisualizer({
  d,
  bpm,
  activeAudio,
  telemetry,
}: {
  d: Device;
  bpm: number;
  activeAudio: boolean;
  telemetry?: EchoTelemetryFrame;
}) {
  const q = d.params;
  const bypassed = !d.enabled;
  const modeName = fields['jd-echo'].mode[5]?.[q.mode] ?? 'Echo';
  const [style,setStyle] = useDelayVisualStyle('vocal');
  const paramLeftMs = delayMs(q, bpm);
  const paramRightMs = q.link ? paramLeftMs : q.right;
  const leftMs = telemetry && telemetry.leftMs > 0 ? telemetry.leftMs : paramLeftMs;
  const rightMs = telemetry && telemetry.rightMs > 0 ? telemetry.rightMs : paramRightMs;
  const fb = clamp((q.feedback + q.cross * 0.5) / 100, 0, 0.96);
  const mixScale = clamp(q.mix / 100, 0.12, 1);

  const wetPeak = telemetry ? Math.max(telemetry.wetPeakL, telemetry.wetPeakR) : 0;
  const dryPeak = telemetry?.dryPeak ?? 0;
  const hasRealSignal = !bypassed && !!telemetry && (wetPeak > SIGNAL_FLOOR || dryPeak > SIGNAL_FLOOR);

  const taps = useMemo(() => {
    const list: { x: number; amp: number; side: 'L' | 'R' | 'C'; ms: number }[] = [];
    const maxTaps = 8;
    const maxTime = Math.max(leftMs, rightMs, 120) * (maxTaps + 0.5);
    for (let i = 1; i <= maxTaps; i++) {
      const amp = Math.pow(Math.max(0.08, fb), i - 1) * mixScale;
      if (amp < 0.03) break;
      const isPingPong = q.mode === 2;
      const isMono = q.mode === 0;
      const msL = leftMs * i;
      const msR = rightMs * i;
      if (isPingPong) {
        list.push({ x: 36 + (msL / maxTime) * 736, amp, side: i % 2 === 1 ? 'L' : 'R', ms: msL });
      } else if (isMono) {
        list.push({ x: 36 + (msL / maxTime) * 736, amp, side: 'C', ms: msL });
      } else {
        list.push({ x: 36 + (msL / maxTime) * 736, amp, side: 'L', ms: msL });
        if (!q.link || q.mode === 5) {
          const offsetMs = q.mode === 5 ? msL * 0.75 : msR;
          list.push({ x: 36 + (offsetMs / maxTime) * 736, amp: amp * 0.85, side: 'R', ms: offsetMs });
        }
      }
    }
    return list;
  }, [leftMs, rightMs, fb, mixScale, q.mode, q.link]);

  const taps3D = useMemo<DelayTap3D[]>(
    () => taps.map(({ ms, amp, side }) => ({ ms, amp, side })),
    [taps],
  );

  const sceneProps = useMemo<Delay3DProps>(
    () => ({
      kind: 'delay',
      style,
      bypassed,
      hasSignal: hasRealSignal,
      mode: q.mode,
      leftMs,
      rightMs,
      feedback: q.feedback,
      cross: q.cross,
      spread: q.spread,
      mod: q.mod,
      mix: q.mix,
      dryPeak,
      wetPeakL: telemetry?.wetPeakL ?? 0,
      wetPeakR: telemetry?.wetPeakR ?? 0,
      taps: taps3D,
    }),
    [style, bypassed, hasRealSignal, q.mode, leftMs, rightMs, q.feedback, q.cross, q.spread, q.mod, q.mix, dryPeak, telemetry, taps3D],
  );

  const statusLabel = bypassed
    ? 'BYPASS'
    : hasRealSignal
      ? `ECHO WET ${fmtDb(dbFromLin(wetPeak))} dBFS`
      : activeAudio
        ? 'STILTE · GEEN SIGNAAL'
        : 'GEEN SIGNAAL · STANDBY';

  const fallback2D = (
    <svg
      className="js-vis-svg"
      style={{ height: '100%' }}
      viewBox="0 0 800 120"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Delay ${leftMs.toFixed(1)} ms, feedback ${q.feedback} procent`}
    >
      <line x1="0" y1="60" x2="800" y2="60" stroke="rgba(148,163,184,0.2)" />
      <rect x="24" y="18" width="6" height="84" rx="3" fill="#f8fafc" />
      {taps.map((tap, idx) => {
        const h = clamp(tap.amp * 46, 5, 46);
        const y1 = tap.side === 'L' ? 60 - h : tap.side === 'R' ? 60 : 60 - h;
        const height = tap.side === 'C' ? h * 2 : h;
        const color = tap.side === 'R' ? '#fbbf24' : tap.side === 'L' ? '#38bdf8' : '#5eead4';
        return (
          <g key={idx} opacity={bypassed ? 0.25 : 0.92}>
            <rect x={tap.x} y={y1} width="8" height={height} rx="3" fill={color} />
            {idx < 3 && (
              <text
                x={tap.x + 4}
                y={tap.side === 'R' ? 114 : 14}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="9.5"
                fontFamily="ui-monospace, monospace"
              >
                {Math.round(tap.ms)}ms
              </text>
            )}
          </g>
        );
      })}
      <text x="790" y="112" textAnchor="end" fill="#94a3b8" fontSize="10" fontFamily="ui-monospace, monospace">
        L (blauw) · R (amber) · Filter {q.low}–{q.high} Hz
      </text>
    </svg>
  );

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}`}
      aria-label="Delay 3D ruimtelijke herhalingen"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">RUIMTELIJKE ECHOHERHALINGEN · 3D · {modeName.toUpperCase()}</span>
          <strong>
            {leftMs.toFixed(1)} <small>ms</small>
            {!q.link ? ` / R ${rightMs.toFixed(1)} ms` : ''}
          </strong>
        </div>
        <div className="js-vis-badges">
          <span className={`js-badge ${bypassed ? 'is-warn' : hasRealSignal ? 'is-live' : ''}`}>
            {statusLabel}
          </span>
          <span className="js-badge">{bpm} BPM</span>
          <span className="js-badge">Feedback {q.feedback}%</span>
          <span className="js-badge">{d.range ? 'Echo Throw' : 'Doorlopend'}</span>
        </div>
      </div>

      <DelayViewSelector value={style} onChange={setStyle} />
      <Visual3DHost
        sceneProps={sceneProps}
        ariaLabel={`JD Echo 3D ${delayViews[style]}: ${modeName}, ${leftMs.toFixed(1)} ms, ${taps.length} taps`}
        height={176}
        signalBadge={{
          text: bypassed
            ? 'BYPASS'
            : hasRealSignal
              ? `Taps L ${leftMs.toFixed(0)} ms · R ${rightMs.toFixed(0)} ms · Wet L ${fmtDb(dbFromLin(telemetry!.wetPeakL))} / R ${fmtDb(dbFromLin(telemetry!.wetPeakR))} dBFS`
              : `Geen signaal · ${taps.length} geconfigureerde taps (${modeName})`,
          tone: bypassed ? 'warn' : hasRealSignal ? 'live' : 'idle',
        }}
        fallback2D={fallback2D}
      />
    </section>
  );
}

export function DenoiseVisualizer({
  d,
  learning,
  processingDelayMs,
  telemetry,
}: {
  d: Device;
  learning: boolean;
  processingDelayMs?: number;
  telemetry?: CleanTelemetryFrame;
}) {
  const q = d.params;
  const bypassed = !d.enabled;
  const isGate = q.mode === 2;
  const modeLabel = fields['jd-clean'].mode[5]?.[q.mode] ?? 'Clean';

  const dbToY = (dbVal: number) => clamp(10 + (-dbVal / 90) * 100, 10, 110);
  const measuredFloorDb = d.profile?.floor;
  const thresholdDb = isGate ? q.threshold : (measuredFloorDb ?? -60) + q.floor;
  const thresholdY = dbToY(thresholdDb);
  const reductionBandPx = clamp((q.minimum / 48) * 32 * (q.reduction / 100), 0, 36);

  const hasSignal = !bypassed && !!telemetry && (telemetry.dryPeak > SIGNAL_FLOOR || telemetry.outPeak > SIGNAL_FLOOR);

  const profileBins = useMemo(() => {
    if (!d.profile?.power?.length) return [];
    const src = d.profile.power;
    const count = 48;
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      const a = Math.floor((i * src.length) / count);
      const b = Math.max(a + 1, Math.floor(((i + 1) * src.length) / count));
      let sum = 0;
      for (let j = a; j < b; j++) sum += src[j];
      const avg = sum / (b - a);
      out.push(10 * Math.log10(avg + 1e-10));
    }
    return out;
  }, [d.profile]);

  const profilePath = useMemo(
    () =>
      d.profile
        ? d.profile.power
            .map((v, i) => {
              const x = (i / Math.max(1, d.profile!.power.length - 1)) * 800;
              const dbVal = 10 * Math.log10(v + 1e-10);
              return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${dbToY(dbVal).toFixed(1)}`;
            })
            .join(' ')
        : '',
    [d.profile],
  );

  const sceneProps = useMemo<Denoise3DProps>(
    () => ({
      kind: 'denoise',
      bypassed,
      learning,
      hasSignal,
      hasProfile: !!d.profile,
      isGate,
      thresholdDb,
      reductionPct: q.reduction,
      maxReductionDb: q.minimum,
      measuredReductionDb: telemetry?.reductionDb ?? 0,
      dryPeak: telemetry?.dryPeak ?? 0,
      outPeak: telemetry?.outPeak ?? 0,
      gateOpen: telemetry?.gateOpen ?? true,
      profileBins,
    }),
    [bypassed, learning, hasSignal, d.profile, isGate, thresholdDb, q.reduction, q.minimum, telemetry, profileBins],
  );

  const fallback2D = (
    <svg
      className="js-vis-svg"
      style={{ height: '100%' }}
      viewBox="0 0 800 120"
      preserveAspectRatio="none"
      role="img"
      aria-label="Noise Reduction ruisprofiel en ingestelde drempel"
    >
      {!bypassed && (
        <rect
          x="0"
          y={thresholdY}
          width="800"
          height={Math.min(120 - thresholdY, reductionBandPx)}
          fill="rgba(245, 158, 11, 0.14)"
        />
      )}
      {profilePath ? (
        <path d={profilePath} fill="none" stroke="#5eead4" strokeWidth="1.8" opacity={bypassed ? 0.3 : 0.95} />
      ) : (
        <text x="400" y="64" textAnchor="middle" fill="#94a3b8" fontSize="12">
          {learning
            ? 'Ruisprofiel wordt gemeten…'
            : 'Nog geen ruisvloer gemeten — gebruik Learn Noise of Capture room · 1 s'}
        </text>
      )}
      <line
        x1="0"
        y1={thresholdY}
        x2="800"
        y2={thresholdY}
        stroke="#f59e0b"
        strokeWidth="1.6"
        strokeDasharray="5 4"
      />
      <text x="10" y={Math.max(14, thresholdY - 5)} fill="#fbbf24" fontSize="10" fontFamily="ui-monospace, monospace">
        {isGate ? `Drempel ${q.threshold} dB` : `Drempel/vloer ${thresholdDb.toFixed(1)} dBFS`}
      </text>
    </svg>
  );

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}${learning ? ' is-learning' : ''}`}
      aria-label="Noise Reduction 3D spectrum en ruisvloer"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">SPECTRUM &amp; RUISVLOER · 3D · {modeLabel.toUpperCase()}</span>
          <strong>
            {d.profile ? `${d.profile.floor.toFixed(1)} dBFS` : isGate ? `Gate ${q.threshold} dB` : 'Geen profiel'}
          </strong>
        </div>
        <div className="js-vis-badges">
          {learning && <span className="js-badge is-live">LEERSTAND ACTIEF</span>}
          {bypassed && <span className="js-badge is-warn">BYPASS</span>}
          {hasSignal && (
            <span className="js-badge is-live">
              Gemeten reductie −{telemetry!.reductionDb.toFixed(1)} dB
            </span>
          )}
          <span className="js-badge">Max reductie {q.minimum} dB ({q.reduction}%)</span>
          {processingDelayMs !== undefined && (
            <span className="js-badge">{processingDelayMs.toFixed(1)} ms latency</span>
          )}
        </div>
      </div>

      <Visual3DHost
        sceneProps={sceneProps}
        ariaLabel="JD Denoise 3D spectrum en ruisvloer"
        height={166}
        signalBadge={{
          text: learning
            ? 'Ruisprofiel wordt gemeten…'
            : bypassed
              ? 'BYPASS'
              : hasSignal
                ? `In ${fmtDb(dbFromLin(telemetry!.dryPeak))} → Uit ${fmtDb(dbFromLin(telemetry!.outPeak))} dBFS · −${telemetry!.reductionDb.toFixed(1)} dB`
                : d.profile
                  ? `Gemeten ruisvloer ${d.profile.floor.toFixed(1)} dBFS · Geen actief signaal`
                  : 'Geen signaal · leer ruisprofiel of start B · Preview',
          tone: bypassed ? 'warn' : hasSignal || learning ? 'live' : 'idle',
        }}
        fallback2D={fallback2D}
      />

      <div className="js-vis-legend">
        <span>
          <i className="dot-mint" /> Gemeten ruisvloer:{' '}
          {d.profile ? `${d.profile.floor.toFixed(1)} dBFS (513 banden)` : 'niet gemeten'}
        </span>
        <span>
          <i className="dot-amber" /> Ingestelde drempel:{' '}
          {isGate ? `${q.threshold} dB` : `${q.floor >= 0 ? '+' : ''}${q.floor} dB`}
        </span>
        <span>
          <i className="dot-muted" /> Live breedband-reductie:{' '}
          {hasSignal ? `−${telemetry!.reductionDb.toFixed(1)} dB gemeten` : 'geen signaal'}
        </span>
      </div>
    </section>
  );
}

export function TimeGridVisualizer({
  d,
  wave,
  play,
  activeAudio,
  telemetry,
}: {
  d: Device;
  wave?: Float32Array;
  play: number;
  activeAudio: boolean;
  telemetry?: GridTelemetryFrame;
}) {
  const bypassed = !d.enabled;
  const curves = d.curves ?? custom();
  const patIdx = telemetry ? clamp(Math.round(telemetry.pattern), 0, curves.length - 1) : d.params.pattern;
  const item = curves[patIdx] ?? curves[0];
  const phase = telemetry ? clamp(telemetry.phase, 0, 1) : clamp(play, 0, 1);
  const active = !bypassed && (activeAudio || (!!telemetry && telemetry.dryPeak > SIGNAL_FLOOR));

  const waveBins = useMemo(() => {
    const out: number[] = [];
    const n = 48;
    if (!wave || !wave.length) return Array.from({ length: n }, () => 0.16);
    for (let i = 0; i < n; i++) {
      const a = Math.floor((i * wave.length) / n);
      const b = Math.max(a + 1, Math.floor(((i + 1) * wave.length) / n));
      let pk = 0;
      const step = Math.max(1, Math.floor((b - a) / 64));
      for (let j = a; j < b; j += step) pk = Math.max(pk, Math.abs(wave[j]));
      out.push(clamp(pk, 0.04, 1));
    }
    return out;
  }, [wave]);

  const { timeCurveBins, volCurveBins } = useMemo(() => {
    const n = 48;
    const tBins: number[] = [];
    const vBins: number[] = [];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      tBins.push(clamp(valueAt(item.time, u, 0), 0, 1));
      vBins.push(clamp(valueAt(item.volume, u, 1), 0, 1));
    }
    return { timeCurveBins: tBins, volCurveBins: vBins };
  }, [item]);

  const sceneProps = useMemo<TimeGrid3DProps>(
    () => ({
      kind: 'timegrid',
      bypassed,
      active,
      phase,
      delayMs: telemetry?.delayMs ?? 0,
      vol: telemetry?.vol ?? 1,
      pattern: patIdx,
      patternColor: item.color,
      dryPeak: telemetry?.dryPeak ?? 0,
      outPeak: telemetry?.outPeak ?? 0,
      waveBins,
      timeCurveBins,
      volCurveBins,
    }),
    [bypassed, active, phase, telemetry, patIdx, item.color, waveBins, timeCurveBins, volCurveBins],
  );

  const warpAtHead = timeCurveBins[Math.min(timeCurveBins.length - 1, Math.floor(phase * timeCurveBins.length))] ?? 0;
  const readPhase = clamp(phase - warpAtHead, 0, 1);

  const fallback2D = (
    <svg
      className="js-vis-svg"
      style={{ height: '100%' }}
      viewBox="0 0 800 110"
      preserveAspectRatio="none"
      role="img"
      aria-label={`TimeGrid buffer: patroon ${patterns[patIdx] ?? item.name}, playhead ${Math.round(phase * 100)}%`}
    >
      {waveBins.map((amp, i) => {
        const x = (i / waveBins.length) * 800;
        const h = amp * 44 * (volCurveBins[i] ?? 1);
        return (
          <rect
            key={i}
            x={x + 2}
            y={55 - h}
            width={800 / waveBins.length - 4}
            height={Math.max(4, h * 2)}
            rx="2"
            fill={item.color}
            opacity={bypassed ? 0.2 : 0.7}
          />
        );
      })}
      <line x1={phase * 800} y1="6" x2={phase * 800} y2="104" stroke="#f8fafc" strokeWidth="2.4" />
      <line x1={readPhase * 800} y1="10" x2={readPhase * 800} y2="100" stroke="#fbbf24" strokeWidth="2" strokeDasharray="4 3" />
    </svg>
  );

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}`}
      aria-label="JD TimeGrid 3D bewegende buffer en playhead"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">BEWEGENDE BUFFER &amp; PLAYHEAD · 3D</span>
          <strong>
            {patIdx + 1} · {item.name}
          </strong>
        </div>
        <div className="js-vis-badges">
          <span className={`js-badge ${bypassed ? 'is-warn' : active ? 'is-live' : ''}`}>
            {bypassed ? 'BYPASS' : active ? `PLAYHEAD ${Math.round(phase * 100)}%` : 'GEEN SIGNAAL · STANDBY'}
          </span>
          {telemetry && active && <span className="js-badge">Read offset {telemetry.delayMs.toFixed(1)} ms</span>}
          <span className="js-badge">Mix {d.params.mix}%</span>
        </div>
      </div>

      <Visual3DHost
        sceneProps={sceneProps}
        ariaLabel={`TimeGrid 3D bewegende buffer: ${item.name}`}
        height={148}
        signalBadge={{
          text: bypassed
            ? 'BYPASS'
            : active
              ? `Write ${Math.round(phase * 100)}% · Read offset ${(telemetry?.delayMs ?? warpAtHead * 100).toFixed(1)} ms`
              : 'Geen signaal · start afspelen of B · Preview voor bewegende buffer',
          tone: bypassed ? 'warn' : active ? 'live' : 'idle',
        }}
        fallback2D={fallback2D}
      />
    </section>
  );
}

export function LimiterVisualizer({
  d,
  data,
  liveFrame,
  seek,
}: {
  d: Device;
  data: number[][];
  liveFrame?: number[];
  seek: (n: number) => void;
}) {
  const q = d.params;
  const bypassed = !d.enabled;
  const unit = q.detector ? 'dBTP' : 'dBFS';

  const dbToPct = (dbVal: number) => clamp(((dbVal + 36) / 36) * 100, 0, 100);
  const grDbFromLin = (lin: number) => Math.max(0, -dbFromLin(lin));

  const latest = liveFrame ?? (data.length ? data[data.length - 1] : undefined);
  const hasMeter = !!latest && !bypassed;

  const peakInDb = liveFrame
    ? dbFromLin(liveFrame[0])
    : data.length
      ? dbFromLin(data.reduce((a, b) => Math.max(a, b[0]), 0))
      : -Infinity;
  const peakOutDb = liveFrame
    ? dbFromLin(liveFrame[1])
    : data.length
      ? dbFromLin(data.reduce((a, b) => Math.max(a, b[1]), 0))
      : -Infinity;
  const currentGrDb = liveFrame
    ? grDbFromLin(liveFrame[2])
    : data.length
      ? grDbFromLin(data.reduce((a, b) => (a[2] < b[2] ? a : b))[2])
      : 0;
  const worstFrame = data.length ? data.reduce((a, b) => (a[2] < b[2] ? a : b)) : undefined;

  const grHistory = useMemo(
    () => (data.length ? data.slice(-72).map((v) => grDbFromLin(v[2])) : liveFrame ? [grDbFromLin(liveFrame[2])] : []),
    [data, liveFrame],
  );

  const sceneProps = useMemo<Limiter3DProps>(
    () => ({
      kind: 'limiter',
      bypassed,
      hasSignal: hasMeter,
      thresholdDb: q.threshold,
      ceilingDb: q.ceiling,
      peakInDb,
      peakOutDb,
      grDb: currentGrDb,
      truePeak: !!q.detector,
      grHistory,
    }),
    [bypassed, hasMeter, q.threshold, q.ceiling, peakInDb, peakOutDb, currentGrDb, q.detector, grHistory],
  );

  const fallback2D = (
    <div style={{ padding: '10px 12px', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8 }}>
      {data.length > 0 ? (
        <svg
          className="js-vis-svg"
          style={{ height: 112 }}
          viewBox="0 0 800 100"
          preserveAspectRatio="none"
          role="img"
          aria-label="Limiter piek- en gain-reduction verloop"
        >
          {[0, 1, 2].map((j) => (
            <polyline
              key={j}
              stroke={['#beabff', '#5eead4', '#ffb46f'][j]}
              fill="none"
              strokeWidth="1.7"
              points={data
                .map(
                  (v, i) =>
                    (i * 800) / data.length +
                    ',' +
                    (j === 2 ? clamp(grDbFromLin(v[j]) * 4, 0, 98) : 100 - dbToPct(dbFromLin(v[j]))),
                )
                .join(' ')}
            />
          ))}
          <path d={'M0 ' + (100 - dbToPct(q.threshold)) + 'h800'} stroke="#fbbf24" strokeDasharray="3 4" opacity="0.7" />
          <path d={'M0 ' + (100 - dbToPct(q.ceiling)) + 'h800'} stroke="#f8fafc" strokeDasharray="4 4" />
        </svg>
      ) : (
        <p className="js-vis-note" style={{ textAlign: 'center' }}>
          {liveFrame
            ? `2D Limiter · In ${fmtDb(peakInDb)} dBFS · Uit ${fmtDb(peakOutDb)} ${unit} · GR −${currentGrDb.toFixed(1)} dB`
            : 'Geen signaal · start afspelen of klik op B · Preview voor live DSP gain-reduction meting.'}
        </p>
      )}
    </div>
  );

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}`}
      aria-label="Limiter 3D niveaus en gain reduction"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">
            {q.detector ? 'TRUE PEAK LIMITER · 8× · 3D METER' : 'SAMPLE PEAK LIMITER · 3D METER'}
          </span>
          <strong>
            Ceiling {q.ceiling.toFixed(1)} <small>{unit}</small> · Threshold {q.threshold.toFixed(1)}{' '}
            <small>dBFS</small>
          </strong>
        </div>
        <div className="js-vis-badges">
          <span className={`js-badge ${bypassed ? 'is-warn' : liveFrame ? 'is-live' : ''}`}>
            {bypassed
              ? 'BYPASS · BESCHERMING UIT'
              : liveFrame
                ? 'LIVE DSP METING'
                : data.length
                  ? 'PREVIEW METING'
                  : 'GEEN SIGNAAL'}
          </span>
        </div>
      </div>

      <Visual3DHost
        sceneProps={sceneProps}
        ariaLabel={`JD PeakGuard 3D meter: invoer ${fmtDb(peakInDb)} dBFS, uitvoer ${fmtDb(peakOutDb)} ${unit}, gain reduction min ${currentGrDb.toFixed(1)} dB`}
        height={176}
        signalBadge={{
          text: bypassed
            ? 'BYPASS'
            : hasMeter
              ? `IN ${fmtDb(peakInDb)} · OUT ${fmtDb(peakOutDb)} ${unit} · GR −${currentGrDb.toFixed(1)} dB`
              : 'Geen signaal · kolommen tonen echte DSP gain reduction zodra audio loopt',
          tone: bypassed ? 'warn' : hasMeter ? 'live' : 'idle',
        }}
        fallback2D={fallback2D}
      />

      {/* Always-visible 2D numeric & bar meters alongside 3D for instant studio legibility */}
      <div className="js-lim-bars" aria-label="Numerieke limiter meters">
        <div className="js-lim-row">
          <span className="js-lim-label">Invoer</span>
          <div className="js-lim-track">
            <div className="js-lim-fill is-in" style={{ width: `${hasMeter ? dbToPct(peakInDb) : 0}%` }} />
            <span className="js-lim-marker is-thresh" style={{ left: `${dbToPct(q.threshold)}%` }} title={`Threshold ${q.threshold} dBFS`} />
            <span className="js-lim-marker is-ceil" style={{ left: `${dbToPct(q.ceiling)}%` }} title={`Ceiling ${q.ceiling} ${unit}`} />
          </div>
          <code className="js-lim-val">{hasMeter ? `${fmtDb(peakInDb)} dBFS` : '—'}</code>
        </div>

        <div className="js-lim-row">
          <span className="js-lim-label">Uitvoer</span>
          <div className="js-lim-track">
            <div className="js-lim-fill is-out" style={{ width: `${hasMeter ? dbToPct(peakOutDb) : 0}%` }} />
            <span className="js-lim-marker is-thresh" style={{ left: `${dbToPct(q.threshold)}%` }} />
            <span className="js-lim-marker is-ceil" style={{ left: `${dbToPct(q.ceiling)}%` }} />
          </div>
          <code className="js-lim-val">{hasMeter ? `${fmtDb(peakOutDb)} ${unit}` : '—'}</code>
        </div>

        <div className="js-lim-row">
          <span className="js-lim-label">Gain Red.</span>
          <div className="js-lim-track">
            <div
              className="js-lim-fill is-gr"
              style={{ width: `${hasMeter ? clamp((currentGrDb / 24) * 100, 0, 100) : 0}%` }}
            />
          </div>
          <code className="js-lim-val">{hasMeter ? `−${currentGrDb.toFixed(1)} dB` : '—'}</code>
        </div>
      </div>

      {worstFrame && (
        <div className="js-row">
          <span style={{ color: '#beabff' }}>Invoer piek {fmtDb(peakInDb)} dBFS</span>
          <b>
            Uitvoer piek {fmtDb(peakOutDb)} {unit}
          </b>
          <button type="button" onClick={() => seek(worstFrame[3])}>
            Max GR −{grDbFromLin(worstFrame[2]).toFixed(1)} dB · {worstFrame[3].toFixed(3)} s
          </button>
        </div>
      )}
    </section>
  );
}
