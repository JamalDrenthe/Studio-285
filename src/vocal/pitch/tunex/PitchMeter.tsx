import { Snowflake } from 'lucide-react';
import { noteLabel, type TuneXMeter } from '../tuneX';

type PitchMeterProps = {
  meter: TuneXMeter;
  range: 100 | 50;
  useFlats: boolean;
  transpose: number;
  classic: boolean;
  held: boolean;
  compact?: boolean;
  measuredOutput?: boolean;
  onToggleRange: () => void;
  onHoldStart: () => void;
  onHoldEnd: () => void;
};

export function PitchMeter({
  meter,
  range,
  useFlats,
  transpose,
  classic,
  held,
  compact = false,
  measuredOutput = false,
  onToggleRange,
  onHoldStart,
  onHoldEnd,
}: PitchMeterProps) {
  const size = compact ? 168 : 244;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.41;

  // Ring runs from -range to +range with 0 at top (-135° to +135° relative to top)
  const maxDeg = 135;
  const cents = meter.inputMidi > 0 ? meter.correctionCents : 0;
  const clamped = Math.max(-range, Math.min(range, cents));
  const deg = (clamped / range) * maxDeg;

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
  const hasVoice = meter.inputMidi > 0 && meter.status !== 'no-pitch';
  // +cents (pulled up from flat) -> right in blue; -cents (pulled down from sharp) -> left in amber
  const arcColor = cents < -0.5 ? '#f59e0b' : '#2e90fa';
  const outNote = hasVoice ? noteLabel(meter.outputMidi || meter.targetMidi, useFlats) : '—';
  const inNote = hasVoice ? noteLabel(meter.inputMidi, useFlats) : '';
  const tgtNote = hasVoice ? noteLabel(meter.targetMidi, useFlats) : '';
  const signedCents = `${cents >= 0 ? '+' : ''}${Math.round(cents)} ct`;

  const statusText =
    meter.status === 'voice' ? 'Voice' : meter.status === 'uncertain' ? 'Uncertain' : 'No pitch';

  return (
    <div className={`tx-meter${compact ? ' is-compact' : ''}${held ? ' is-held' : ''}`}>
      <div className="tx-meter-ring" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Toonmeter ${outNote} ${signedCents}`}>
          {/* Background track */}
          <path d={arcPath(-maxDeg, maxDeg)} fill="none" stroke="#232934" strokeWidth={compact ? 8 : 11} strokeLinecap="round" />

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
                stroke={i === 20 ? '#94a3b8' : major ? '#475569' : '#2c3442'}
                strokeWidth={i === 20 ? 2 : 1}
              />
            );
          })}

          {/* Tick labels */}
          {!compact &&
            ticks.map((val) => {
              const d = (val / range) * maxDeg;
              const [lx, ly] = polar(d, r + 16);
              return (
                <text key={val} x={lx} y={ly + 3} textAnchor="middle" fill="#64748b" fontSize="9.5" fontFamily="monospace">
                  {val > 0 ? `+${val}` : val}
                </text>
              );
            })}

          {/* Active correction arc */}
          {hasVoice && Math.abs(deg) > 0.5 && (
            <path d={arcPath(0, deg)} fill="none" stroke={arcColor} strokeWidth={compact ? 8 : 11} strokeLinecap="round" />
          )}

          {/* Inner circle */}
          <circle cx={cx} cy={cy} r={r - 17} fill="#12161d" stroke="#252c38" strokeWidth="1.2" />

          {/* Outgoing note */}
          <text x={cx} y={cy + (compact ? 4 : 6)} textAnchor="middle" fill={hasVoice ? '#f8fafc' : '#475569'} fontSize={compact ? 30 : 44} fontWeight="600">
            {outNote}
          </text>

          {/* Applied correction in cents (shows full value even if > range) */}
          <text
            x={cx}
            y={cy + (compact ? 24 : 32)}
            textAnchor="middle"
            fill={hasVoice ? arcColor : '#475569'}
            fontSize={compact ? 11.5 : 13.5}
            fontFamily="monospace"
            fontWeight="600"
          >
            {hasVoice ? signedCents : '0 ct'}
          </text>

          {/* Input -> Target sublabel */}
          {!compact && (
            <text x={cx} y={cy + 50} textAnchor="middle" fill="#8b9bb4" fontSize="10.5">
              {hasVoice ? `${inNote} → ${tgtNote}` : statusText}
            </text>
          )}
        </svg>
      </div>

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

        <span className={`tx-status-pill tx-st-${meter.status}`} title="Detectorstatus">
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
