import { useMemo, useState } from 'react';
import { Snowflake } from 'lucide-react';
import { Visual3DHost } from '../../../components/visual3d/Visual3DHost';
import type { TuneX3DProps } from '../../../components/visual3d/types';
import { noteLabel, type TuneXMeter } from '../tuneX';

type PitchMeterProps = {
  meter: TuneXMeter;
  range: 100 | 50;
  useFlats: boolean;
  transpose: number;
  classic: boolean;
  held: boolean;
  bypassed?: boolean;
  compact?: boolean;
  measuredOutput?: boolean;
  onToggleRange: () => void;
  onHoldStart: () => void;
  onHoldEnd: () => void;
};

const SILENCE_PEAK_THRESHOLD = 0.002;

export function PitchMeter({
  meter,
  range,
  useFlats,
  transpose,
  classic,
  held,
  bypassed = false,
  compact = false,
  measuredOutput = false,
  onToggleRange,
  onHoldStart,
  onHoldEnd,
}: PitchMeterProps) {
  const size = compact ? 176 : 254;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.4;

  // Ring runs from -range to +range with 0 at top (-135° to +135° relative to top)
  const maxDeg = 135;

  // Guard against silence or low-confidence detection: never show a floating fake note.
  const peakOk = typeof meter.inputPeak === 'number' ? meter.inputPeak >= SILENCE_PEAK_THRESHOLD : true;
  const hasConfidentVoice = !bypassed && meter.status === 'voice' && meter.inputMidi > 0 && peakOk;
  const isUncertain = !bypassed && (meter.status === 'uncertain' || (meter.status === 'voice' && !peakOk));

  const cents = hasConfidentVoice ? meter.correctionCents : 0;
  const clamped = Math.max(-range, Math.min(range, cents));
  const deg = (clamped / range) * maxDeg;

  // Measured deviation of input relative to target (in cents)
  const inputOffsetCents =
    hasConfidentVoice && meter.targetMidi > 0 ? (meter.inputMidi - meter.targetMidi) * 100 : 0;
  const clampedInput = Math.max(-range, Math.min(range, inputOffsetCents));
  const inputDeg = (clampedInput / range) * maxDeg;

  const polar = (d: number, rad = r) => {
    const a = ((d - 90) * Math.PI) / 180;
    return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)] as const;
  };

  const arcPath = (a0: number, a1: number, rad = r) => {
    if (Math.abs(a1 - a0) < 0.4) return '';
    const lo = Math.min(a0, a1);
    const hi = Math.max(a0, a1);
    const [x0, y0] = polar(lo, rad);
    const [x1, y1] = polar(hi, rad);
    const large = hi - lo > 180 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rad.toFixed(2)} ${rad.toFixed(2)} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };

  const ticks = range === 100 ? [-100, -75, -50, -25, 0, 25, 50, 75, 100] : [-50, -25, 0, 25, 50];
  // +cents (pulled up from flat) -> right in blue/cyan; -cents (pulled down from sharp) -> left in amber
  const arcColor = cents < -0.5 ? '#f59e0b' : '#38bdf8';

  const inNote = hasConfidentVoice ? noteLabel(meter.inputMidi, useFlats) : '—';
  const tgtNote = hasConfidentVoice && meter.targetMidi > 0 ? noteLabel(meter.targetMidi, useFlats) : '—';
  const outMidi = meter.outputMidi > 0 ? meter.outputMidi : meter.targetMidi;
  const outNote = hasConfidentVoice && outMidi > 0 ? noteLabel(outMidi, useFlats) : '—';
  const signedCents = hasConfidentVoice ? `${cents >= 0 ? '+' : ''}${Math.round(cents)} ct` : '— ct';

  const statusText = bypassed
    ? 'Bypass'
    : hasConfidentVoice
      ? 'Signaal'
      : isUncertain
        ? 'Onzeker'
        : 'Geen signaal';

  const [inX, inY] = polar(inputDeg, r);
  const [zeroX, zeroY] = polar(0, r - 12);

  const sceneProps = useMemo<TuneX3DProps>(
    () => ({
      kind: 'tunex',
      hasSignal: hasConfidentVoice,
      isUncertain,
      correctionCents: cents,
      inputOffsetCents,
      range,
      inputPeak: meter.inputPeak ?? 0,
      held,
      bypassed,
    }),
    [hasConfidentVoice, isUncertain, cents, inputOffsetCents, range, meter.inputPeak, held, bypassed],
  );

  const ariaDesc = hasConfidentVoice
    ? `Toonmeter: gemeten ${inNote}, doel ${tgtNote}, gecorrigeerd ${outNote} (${signedCents})`
    : `Toonmeter: ${statusText}`;

  const fallback2D = (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={ariaDesc}
    >
      <defs>
        <radialGradient id="tx-wheel-core" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#1e293b" />
          <stop offset="65%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#090d16" />
        </radialGradient>
      </defs>

      {/* Background track */}
      <path
        d={arcPath(-maxDeg, maxDeg)}
        fill="none"
        stroke="rgba(148, 163, 184, 0.16)"
        strokeWidth={compact ? 8 : 11}
        strokeLinecap="round"
      />

      {/* Fine tick marks */}
      {Array.from({ length: 41 }, (_, i) => {
        const d = -maxDeg + (i / 40) * maxDeg * 2;
        const major = i % 5 === 0;
        const [x1, y1] = polar(d, r - (major ? 10 : 6));
        const [x2, y2] = polar(d, r + (major ? 4 : 2));
        return (
          <line
            key={i}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={i === 20 ? '#5eead4' : major ? '#64748b' : '#2c3442'}
            strokeWidth={i === 20 ? 2.2 : 1}
          />
        );
      })}

      {/* Target 0-cent diamond marker */}
      <polygon
        points={`${zeroX},${zeroY - 4} ${zeroX + 4},${zeroY} ${zeroX},${zeroY + 4} ${zeroX - 4},${zeroY}`}
        fill="#5eead4"
      />

      {/* Tick labels */}
      {!compact &&
        ticks.map((val) => {
          const d = (val / range) * maxDeg;
          const [lx, ly] = polar(d, r + 17);
          return (
            <text
              key={val}
              x={lx}
              y={ly + 3}
              textAnchor="middle"
              fill="#7e91ab"
              fontSize="9.5"
              fontFamily="ui-monospace, monospace"
            >
              {val > 0 ? `+${val}` : val}
            </text>
          );
        })}

      {/* Active correction arc */}
      {hasConfidentVoice && Math.abs(deg) > 0.5 && (
        <path
          d={arcPath(0, deg)}
          fill="none"
          stroke={arcColor}
          strokeWidth={compact ? 8 : 11}
          strokeLinecap="round"
        />
      )}

      {/* Measured input note marker on ring */}
      {hasConfidentVoice && (
        <circle
          cx={inX}
          cy={inY}
          r={compact ? 4 : 5}
          fill="#f8fafc"
          stroke="#0f172a"
          strokeWidth="1.8"
        />
      )}

      {/* Inner glass dial */}
      <circle
        cx={cx}
        cy={cy}
        r={r - 18}
        fill="url(#tx-wheel-core)"
        stroke="rgba(148, 163, 184, 0.24)"
        strokeWidth="1.2"
      />

      {/* Outgoing / corrected note */}
      <text
        x={cx}
        y={cy + (compact ? 2 : 4)}
        textAnchor="middle"
        fill={hasConfidentVoice ? '#f8fafc' : '#64748b'}
        fontSize={compact ? 28 : 42}
        fontWeight="700"
      >
        {outNote}
      </text>

      {/* Applied correction in cents */}
      <text
        x={cx}
        y={cy + (compact ? 22 : 29)}
        textAnchor="middle"
        fill={hasConfidentVoice ? arcColor : '#64748b'}
        fontSize={compact ? 11.5 : 13.5}
        fontFamily="ui-monospace, monospace"
        fontWeight="600"
      >
        {signedCents}
      </text>

      {/* Status or Input -> Target readout */}
      {!compact && (
        <text x={cx} y={cy + 47} textAnchor="middle" fill="#94a3b8" fontSize="10.5">
          {hasConfidentVoice ? `In ${inNote} → Doel ${tgtNote}` : `${statusText} · geen noot`}
        </text>
      )}
    </svg>
  );

  const [wheelMode, setWheelMode] = useState<'3d' | '2d' | undefined>(undefined);
  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const activeWheelMode: '3d' | '2d' = wheelMode ?? (reducedMotion ? '2d' : '3d');

  return (
    <div className={`tx-meter${compact ? ' is-compact' : ''}${held ? ' is-held' : ''}`}>
      <div className="tx-meter-ring" style={{ width: size, height: size }}>
        <Visual3DHost
          sceneProps={sceneProps}
          ariaLabel={ariaDesc}
          height={size}
          round
          mode={activeWheelMode}
          allow3D={!compact}
          showToggle={false}
          fallback2D={fallback2D}
          overlay={
            <div className="jd3d-overlay-readout">
              <span
                className={`jd3d-overlay-note${hasConfidentVoice ? '' : ' is-idle'}`}
                style={{ fontSize: compact ? 26 : 38 }}
              >
                {outNote}
              </span>
              <span
                className="jd3d-overlay-cents"
                style={{ color: hasConfidentVoice ? arcColor : '#64748b' }}
              >
                {signedCents}
              </span>
              {!compact && (
                <span className="jd3d-overlay-sub">
                  {hasConfidentVoice ? `In ${inNote} → Doel ${tgtNote}` : statusText}
                </span>
              )}
            </div>
          }
        />
      </div>

      {/* Explicit 3-way pitch readout: Measured | Target | Corrected */}
      {!compact && (
        <div className="tx-pitch-trio" aria-label="Gemeten, doel en gecorrigeerde noot">
          <div className="tx-trio-cell">
            <span className="tx-trio-k">● Gemeten</span>
            <strong className="tx-trio-v">{inNote}</strong>
          </div>
          <div className="tx-trio-cell is-target">
            <span className="tx-trio-k">◆ Doel</span>
            <strong className="tx-trio-v">{tgtNote}</strong>
          </div>
          <div className="tx-trio-cell is-out">
            <span className="tx-trio-k">◉ Uit</span>
            <strong className="tx-trio-v">{outNote}</strong>
          </div>
        </div>
      )}

      <div className="tx-meter-foot">
        <button
          type="button"
          className={`tx-hold-btn${held ? ' is-active' : ''}`}
          aria-pressed={held}
          onPointerDown={onHoldStart}
          onPointerUp={onHoldEnd}
          onPointerLeave={onHoldEnd}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') onHoldStart();
          }}
          onKeyUp={(e) => {
            if (e.key === ' ' || e.key === 'Enter') onHoldEnd();
          }}
          title="Houd ingedrukt om alleen het meterbeeld en klavier te bevriezen (audio loopt door)"
        >
          <Snowflake size={13} /> HOLD
        </button>

        {!compact && (
          <button
            type="button"
            className="tx-chip-btn"
            onClick={onToggleRange}
            title="Wissel ringbereik tussen ±100 ct en ±50 ct"
          >
            ±{range} ct
          </button>
        )}

        {!compact && (
          <button
            type="button"
            className="tx-chip-btn jd3d-mode-btn"
            aria-pressed={activeWheelMode === '3d'}
            aria-label={activeWheelMode === '3d' ? 'Schakel naar toegankelijke 2D weergave' : 'Schakel naar 3D WebGL weergave'}
            onClick={() => setWheelMode(activeWheelMode === '3d' ? '2d' : '3d')}
            title="Wissel tussen 3D WebGL pitch wheel en 2D SVG"
          >
            {activeWheelMode === '3d' ? '3D' : '2D'}
          </button>
        )}

        <span className={`tx-status-pill tx-st-${hasConfidentVoice ? 'voice' : isUncertain ? 'uncertain' : 'no-pitch'}`} title="Detectorstatus">
          {statusText}
        </span>

        {!classic && transpose !== 0 && (
          <span className="tx-transpose-badge" title="Globale transpositie (apart van correctiering)">
            Tr {transpose > 0 ? `+${transpose}` : transpose} st
          </span>
        )}

        {measuredOutput && (
          <span className="tx-measured-badge" title="Onafhankelijk nagemeten uitgang (vóór harmonieën)">
            Nagemeten
          </span>
        )}
      </div>
    </div>
  );
}
