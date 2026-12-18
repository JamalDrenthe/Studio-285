import { delayMs, fields, type Device } from './spec';

const dbFromLin = (x: number) => 20 * Math.log10(Math.max(1e-6, x));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function SpaceVisualizer({
  d,
  activeAudio,
}: {
  d: Device;
  activeAudio: boolean;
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

  const statusLabel = bypassed ? 'BYPASS' : activeAudio ? 'EFFECT ACTIEF' : 'STILTE · STANDBY';

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}`}
      aria-label="Reverb ruimtelijke weergave"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">RUIMTELIJKE STAART · 2D</span>
          <strong>
            {q.decay.toFixed(1)} <small>s</small> · {roomName}
          </strong>
        </div>
        <div className="js-vis-badges">
          <span className={`js-badge ${bypassed ? 'is-warn' : activeAudio ? 'is-live' : ''}`}>
            {statusLabel}
          </span>
          <span className="js-badge">Predelay {q.pre} ms</span>
          <span className="js-badge">Breedte {q.width}%</span>
          <span className="js-badge">Mix {q.mix}%</span>
        </div>
      </div>

      <svg className="js-vis-svg" viewBox="0 0 800 120" preserveAspectRatio="none" role="img" aria-label={`Reverb staart ${q.decay.toFixed(1)} seconden, predelay ${q.pre} milliseconden`}>
        <defs>
          <linearGradient id="js-space-tail" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={`rgba(94, 234, 212, ${(0.28 + 0.38 * brightNorm).toFixed(2)})`} />
            <stop offset="55%" stopColor="rgba(56, 189, 248, 0.24)" />
            <stop offset="100%" stopColor="rgba(56, 189, 248, 0.02)" />
          </linearGradient>
        </defs>
        <line x1="0" y1="60" x2="800" y2="60" stroke="rgba(148,163,184,0.18)" strokeDasharray="3 4" />
        {/* Predelay zone */}
        <rect x="24" y="16" width={Math.max(2, startX - 24)} height="88" fill="rgba(245, 158, 11, 0.1)" />
        {/* Dry impulse */}
        <line x1="24" y1="18" x2="24" y2="102" stroke="#f8fafc" strokeWidth="2.5" />
        {/* Early reflections */}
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
        {/* Decay tail envelope */}
        <polygon points={tailPolygon} fill="url(#js-space-tail)" stroke="#5eead4" strokeWidth="1.4" opacity={bypassed ? 0.25 : 1} />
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
    </section>
  );
}

export function EchoVisualizer({
  d,
  bpm,
  activeAudio,
}: {
  d: Device;
  bpm: number;
  activeAudio: boolean;
}) {
  const q = d.params;
  const bypassed = !d.enabled;
  const modeName = fields['jd-echo'].mode[5]?.[q.mode] ?? 'Echo';
  const leftMs = delayMs(q, bpm);
  const rightMs = q.link ? leftMs : q.right;
  const fb = clamp((q.feedback + q.cross * 0.5) / 100, 0, 0.96);
  const mixScale = clamp(q.mix / 100, 0.12, 1);

  const taps: { x: number; amp: number; side: 'L' | 'R' | 'C'; ms: number }[] = [];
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
      taps.push({ x: 36 + (msL / maxTime) * 736, amp, side: i % 2 === 1 ? 'L' : 'R', ms: msL });
    } else if (isMono) {
      taps.push({ x: 36 + (msL / maxTime) * 736, amp, side: 'C', ms: msL });
    } else {
      taps.push({ x: 36 + (msL / maxTime) * 736, amp, side: 'L', ms: msL });
      if (!q.link || q.mode === 5) {
        const offsetMs = q.mode === 5 ? msL * 0.75 : msR;
        taps.push({ x: 36 + (offsetMs / maxTime) * 736, amp: amp * 0.85, side: 'R', ms: offsetMs });
      }
    }
  }

  const statusLabel = bypassed ? 'BYPASS' : activeAudio ? 'HERHALINGEN ACTIEF' : 'STILTE · STANDBY';

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}`}
      aria-label="Delay herhalingen weergave"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">DELAY HERHALINGEN · {modeName.toUpperCase()}</span>
          <strong>
            {leftMs.toFixed(1)} <small>ms</small>
            {!q.link ? ` / R ${rightMs.toFixed(1)} ms` : ''}
          </strong>
        </div>
        <div className="js-vis-badges">
          <span className={`js-badge ${bypassed ? 'is-warn' : activeAudio ? 'is-live' : ''}`}>
            {statusLabel}
          </span>
          <span className="js-badge">{bpm} BPM</span>
          <span className="js-badge">Feedback {q.feedback}%</span>
          <span className="js-badge">{d.range ? 'Echo Throw' : 'Doorlopend'}</span>
        </div>
      </div>

      <svg className="js-vis-svg" viewBox="0 0 800 120" preserveAspectRatio="none" role="img" aria-label={`Delay ${leftMs.toFixed(1)} ms, feedback ${q.feedback} procent`}>
        <line x1="0" y1="60" x2="800" y2="60" stroke="rgba(148,163,184,0.2)" />
        {/* Dry input pulse */}
        <rect x="24" y="18" width="6" height="84" rx="3" fill="#f8fafc" />
        {/* Delay taps */}
        {taps.map((tap, idx) => {
          const h = clamp(tap.amp * 46, 5, 46);
          const y1 = tap.side === 'L' ? 60 - h : tap.side === 'R' ? 60 : 60 - h;
          const height = tap.side === 'C' ? h * 2 : h;
          const color = tap.side === 'R' ? '#fbbf24' : '#38bdf8';
          return (
            <g key={idx} opacity={bypassed ? 0.25 : 0.92}>
              <rect x={tap.x} y={y1} width="8" height={height} rx="3" fill={color} />
              {idx < 3 && (
                <text x={tap.x + 4} y={tap.side === 'R' ? 114 : 14} textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="ui-monospace, monospace">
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
    </section>
  );
}

export function DenoiseVisualizer({
  d,
  learning,
  processingDelayMs,
}: {
  d: Device;
  learning: boolean;
  processingDelayMs?: number;
}) {
  const q = d.params;
  const bypassed = !d.enabled;
  const isGate = q.mode === 2;
  const modeLabel = fields['jd-clean'].mode[5]?.[q.mode] ?? 'Clean';

  // Threshold / floor visual line on a -90..0 dBFS scale (y=10..110)
  const dbToY = (dbVal: number) => clamp(10 + ((-dbVal) / 90) * 100, 10, 110);
  const measuredFloorDb = d.profile?.floor;
  const thresholdDb = isGate ? q.threshold : (measuredFloorDb ?? -60) + q.floor;
  const thresholdY = dbToY(thresholdDb);
  const reductionBandPx = clamp((q.minimum / 48) * 32 * (q.reduction / 100), 0, 36);

  const profilePath = d.profile
    ? d.profile.power
        .map((v, i) => {
          const x = (i / Math.max(1, d.profile!.power.length - 1)) * 800;
          const dbVal = 10 * Math.log10(v + 1e-10);
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${dbToY(dbVal).toFixed(1)}`;
        })
        .join(' ')
    : '';

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}${learning ? ' is-learning' : ''}`}
      aria-label="Noise Reduction spectrum en ruisvloer"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">SPECTRUM &amp; RUISVLOER · {modeLabel.toUpperCase()}</span>
          <strong>
            {d.profile ? `${d.profile.floor.toFixed(1)} dBFS` : isGate ? `Gate ${q.threshold} dB` : 'Geen profiel'}
          </strong>
        </div>
        <div className="js-vis-badges">
          {learning && <span className="js-badge is-live">LEERSTAND ACTIEF</span>}
          {bypassed && <span className="js-badge is-warn">BYPASS</span>}
          <span className="js-badge">Max reductie {q.minimum} dB ({q.reduction}%)</span>
          {processingDelayMs !== undefined && (
            <span className="js-badge">{processingDelayMs.toFixed(1)} ms latency</span>
          )}
        </div>
      </div>

      <svg className="js-vis-svg" viewBox="0 0 800 120" preserveAspectRatio="none" role="img" aria-label="Noise Reduction ruisprofiel en ingestelde drempel">
        {/* Reduction zone below threshold */}
        {!bypassed && (
          <rect
            x="0"
            y={thresholdY}
            width="800"
            height={Math.min(120 - thresholdY, reductionBandPx)}
            fill="rgba(245, 158, 11, 0.14)"
          />
        )}

        {/* Learned 513-band noise floor */}
        {profilePath ? (
          <path d={profilePath} fill="none" stroke="#5eead4" strokeWidth="1.8" opacity={bypassed ? 0.3 : 0.95} />
        ) : (
          <text x="400" y="64" textAnchor="middle" fill="#94a3b8" fontSize="12">
            {learning
              ? 'Ruisprofiel wordt gemeten…'
              : 'Nog geen ruisvloer gemeten — gebruik Learn Noise of Capture room · 1 s'}
          </text>
        )}

        {/* Configured threshold / noise floor offset line */}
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

      <div className="js-vis-legend">
        <span><i className="dot-mint" /> Gemeten ruisvloer: {d.profile ? `${d.profile.floor.toFixed(1)} dBFS (513 banden)` : 'niet gemeten'}</span>
        <span><i className="dot-amber" /> Ingestelde drempel: {isGate ? `${q.threshold} dB` : `${q.floor >= 0 ? '+' : ''}${q.floor} dB`}</span>
        <span><i className="dot-muted" /> Live per-band reductie: niet door DSP-worklet geleverd (instelling max {q.minimum} dB)</span>
      </div>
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

  // Consistent -36..0 dBFS scale for input, output, threshold, ceiling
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

  const fmtDb = (v: number) => (!Number.isFinite(v) || v < -60 ? '−∞' : v.toFixed(1));

  return (
    <section
      className={`js-vis-panel${bypassed ? ' is-bypassed' : ''}`}
      aria-label="Limiter niveaus en gain reduction"
    >
      <div className="js-vis-head">
        <div>
          <span className="js-vis-kicker">
            {q.detector ? 'TRUE PEAK LIMITER · 8×' : 'SAMPLE PEAK LIMITER'}
          </span>
          <strong>
            Ceiling {q.ceiling.toFixed(1)} <small>{unit}</small> · Threshold {q.threshold.toFixed(1)}{' '}
            <small>dBFS</small>
          </strong>
        </div>
        <div className="js-vis-badges">
          <span className={`js-badge ${bypassed ? 'is-warn' : liveFrame ? 'is-live' : ''}`}>
            {bypassed ? 'BYPASS · BESCHERMING UIT' : liveFrame ? 'LIVE DSP METING' : data.length ? 'PREVIEW METING' : 'GEEN ACTIEVE METING'}
          </span>
        </div>
      </div>

      {/* Consistent scale bars: Input, Output, Gain Reduction */}
      <div className="js-lim-bars">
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

      {data.length > 0 ? (
        <>
          <svg className="js-vis-svg" viewBox="0 0 800 100" preserveAspectRatio="none" role="img" aria-label="Limiter piek- en gain-reduction verloop">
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
          {worstFrame && (
            <div className="js-row">
              <span style={{ color: '#beabff' }}>Invoer piek {fmtDb(peakInDb)} dBFS</span>
              <b>Uitvoer piek {fmtDb(peakOutDb)} {unit}</b>
              <button type="button" onClick={() => seek(worstFrame[3])}>
                Max GR −{grDbFromLin(worstFrame[2]).toFixed(1)} dB · {worstFrame[3].toFixed(3)} s
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="js-vis-note">
          {liveFrame
            ? 'Echte gain reduction wordt live gemeten vanuit de JD PeakGuard DSP-worklet.'
            : 'Start afspelen of klik op B · Preview om echte invoer-, uitvoer- en gain-reduction metingen uit de DSP-engine te tonen.'}
        </p>
      )}
    </section>
  );
}
