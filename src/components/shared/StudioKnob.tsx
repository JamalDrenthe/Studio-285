import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import './studioKnob.css';

export type StudioKnobProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  step?: number;
  unit?: string;
  size?: 'lg' | 'md' | 'sm';
  bipolar?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  accent?: 'blue' | 'mint' | 'amber';
  automated?: boolean;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  onCommitEnd?: () => void;
  onAutomate?: () => void;
};

export function StudioKnob({
  label,
  value,
  min,
  max,
  defaultValue,
  step = 1,
  unit = '',
  size = 'md',
  bipolar = false,
  disabled = false,
  disabledReason,
  accent = 'blue',
  automated = false,
  format,
  onChange,
  onCommitEnd,
  onAutomate,
}: StudioKnobProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const dragRef = useRef<{ y: number; startVal: number } | null>(null);
  const labelId = useId();

  const clampVal = (v: number) => {
    const snapped = Math.round(v / step) * step;
    const fixed = Number(snapped.toFixed(4));
    return Math.max(min, Math.min(max, fixed));
  };

  const span = Math.max(1e-6, max - min);
  const norm = Math.max(0, Math.min(1, (value - min) / span));
  const startAngle = -135;
  const sweep = 270;
  const angle = startAngle + norm * sweep;

  const px = size === 'lg' ? 74 : size === 'md' ? 52 : 40;
  const cx = px / 2;
  const cy = px / 2;
  const r = px * 0.39;

  const polar = (deg: number, rad = r) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)] as const;
  };

  const arcPath = (a0: number, a1: number) => {
    if (Math.abs(a1 - a0) < 0.5) return '';
    const lo = Math.min(a0, a1);
    const hi = Math.max(a0, a1);
    const [x0, y0] = polar(lo);
    const [x1, y1] = polar(hi);
    const large = hi - lo > 180 ? 1 : 0;
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };

  const zeroAngle = startAngle + Math.max(0, Math.min(1, (0 - min) / span)) * sweep;
  const activeArc = bipolar ? arcPath(zeroAngle, angle) : arcPath(startAngle, angle);
  const palette =
    bipolar && value < 0
      ? '#f59e0b'
      : accent === 'mint'
        ? '#5eead4'
        : accent === 'amber'
          ? '#f59e0b'
          : '#38bdf8';

  const [px1, py1] = polar(angle, r * 0.28);
  const [px2, py2] = polar(angle, r * 0.78);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    dragRef.current = { y: e.clientY, startVal: value };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || disabled) return;
    const dy = dragRef.current.y - e.clientY;
    const fine = e.shiftKey ? 0.15 : 1;
    const next = dragRef.current.startVal + (dy / 140) * span * fine;
    onChange(clampVal(next));
  };

  const onPointerUp = () => {
    if (dragRef.current) {
      dragRef.current = null;
      onCommitEnd?.();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const mult = e.shiftKey ? 0.25 : e.key.startsWith('Page') ? 10 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'PageUp') {
      e.preventDefault();
      onChange(clampVal(value + step * mult));
      onCommitEnd?.();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'PageDown') {
      e.preventDefault();
      onChange(clampVal(value - step * mult));
      onCommitEnd?.();
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
      onCommitEnd?.();
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
      onCommitEnd?.();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      setDraft(String(Number(value.toFixed(3))));
      setEditing(true);
    }
  };

  const decimals = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const formattedNum = decimals === 0 ? String(Math.round(value)) : value.toFixed(decimals);
  const display = format ? format(value) : `${formattedNum}${unit ? ' ' + unit : ''}`;

  const commitDraft = () => {
    const cleaned = draft.trim().replace(',', '.').replace(/[^\d.+-]/g, '');
    const parsed = Number(cleaned);
    if (cleaned !== '' && Number.isFinite(parsed)) {
      onChange(clampVal(parsed));
      onCommitEnd?.();
    }
    setEditing(false);
  };

  return (
    <div
      className={`jd-knob jd-knob-${size}${disabled ? ' is-disabled' : ''}${automated ? ' is-automated' : ''}`}
      title={disabled && disabledReason ? disabledReason : `${label}: ${display} (Shift = fijn, dubbelklik = standaard)`}
      onContextMenu={(e) => {
        if (onAutomate && !disabled) {
          e.preventDefault();
          onAutomate();
        }
      }}
    >
      <div className="jd-knob-head">
        <span id={labelId} className="jd-knob-label">
          {label}
        </span>
        {onAutomate && (
          <button
            type="button"
            className="jd-knob-auto"
            aria-label={`Automate ${label}`}
            aria-pressed={automated}
            disabled={disabled}
            onClick={onAutomate}
            title={`Automatisering voor ${label}`}
          >
            ∿
          </button>
        )}
      </div>

      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={labelId}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display}
        aria-disabled={disabled}
        className="jd-knob-dial"
        style={{ width: px, height: px }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => {
          if (!disabled) {
            onChange(defaultValue);
            onCommitEnd?.();
          }
        }}
        onKeyDown={onKeyDown}
      >
        <svg width={px} height={px} viewBox={`0 0 ${px} ${px}`} aria-hidden="true">
          <defs>
            <radialGradient id={`${labelId}-cap`} cx="35%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="55%" stopColor="#1c2432" />
              <stop offset="100%" stopColor="#111620" />
            </radialGradient>
          </defs>
          <path
            d={arcPath(startAngle, startAngle + sweep)}
            fill="none"
            stroke="rgba(148, 163, 184, 0.22)"
            strokeWidth={size === 'lg' ? 3.8 : 2.8}
            strokeLinecap="round"
          />
          {activeArc && (
            <path
              d={activeArc}
              fill="none"
              stroke={disabled ? '#4b5563' : palette}
              strokeWidth={size === 'lg' ? 3.8 : 2.8}
              strokeLinecap="round"
            />
          )}
          <circle
            cx={cx}
            cy={cy}
            r={r * 0.78}
            fill={`url(#${labelId}-cap)`}
            stroke="rgba(226, 232, 240, 0.16)"
            strokeWidth="1.2"
          />
          <line
            x1={px1}
            y1={py1}
            x2={px2}
            y2={py2}
            stroke={disabled ? '#64748b' : '#f8fafc'}
            strokeWidth={size === 'lg' ? 2.4 : 1.9}
            strokeLinecap="round"
          />
        </svg>
      </div>

      {editing && !disabled ? (
        <input
          className="jd-knob-input"
          type="text"
          inputMode="decimal"
          aria-label={`${label} waarde`}
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitDraft();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          className="jd-knob-val"
          disabled={disabled}
          aria-label={`Bewerk ${label} (${display})`}
          onClick={() => {
            setDraft(String(Number(value.toFixed(3))));
            setEditing(true);
          }}
        >
          {display}
        </button>
      )}
    </div>
  );
}
