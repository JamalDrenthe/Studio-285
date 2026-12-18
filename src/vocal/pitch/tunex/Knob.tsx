import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

type KnobProps = {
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
  format?: (v: number) => string;
  onChange: (v: number) => void;
  onAutomate?: () => void;
};

export function Knob({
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
  format,
  onChange,
  onAutomate,
}: KnobProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const dragRef = useRef<{ y: number; startVal: number } | null>(null);

  const clampVal = (v: number) => {
    const snapped = Math.round(v / step) * step;
    const fixed = Number(snapped.toFixed(4));
    return Math.max(min, Math.min(max, fixed));
  };

  const norm = (value - min) / Math.max(1e-6, max - min);
  const startAngle = -135;
  const sweep = 270;
  const angle = startAngle + norm * sweep;

  const px = size === 'lg' ? 74 : size === 'md' ? 50 : 38;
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

  const zeroAngle = startAngle + ((0 - min) / Math.max(1e-6, max - min)) * sweep;
  const activeArc = bipolar ? arcPath(zeroAngle, angle) : arcPath(startAngle, angle);
  const activeColor = bipolar && value < 0 ? '#f59e0b' : '#2e90fa';
  const [px1, py1] = polar(angle, r * 0.32);
  const [px2, py2] = polar(angle, r * 0.78);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { y: e.clientY, startVal: value };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || disabled) return;
    const dy = dragRef.current.y - e.clientY;
    const fine = e.shiftKey ? 0.15 : 1;
    const span = max - min;
    // Extra precision in 0..20ms when min===0 && max>=100
    const next = dragRef.current.startVal + (dy / 140) * span * fine;
    onChange(clampVal(next));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const mult = e.shiftKey ? 0.25 : e.key.startsWith('Page') ? 10 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'PageUp') {
      e.preventDefault();
      onChange(clampVal(value + step * mult));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'PageDown') {
      e.preventDefault();
      onChange(clampVal(value - step * mult));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  const display = format ? format(value) : `${Number.isInteger(step) ? Math.round(value) : value.toFixed(1)}${unit ? ' ' + unit : ''}`;

  const commitDraft = () => {
    const parsed = Number(draft.replace(',', '.'));
    if (Number.isFinite(parsed)) onChange(clampVal(parsed));
    setEditing(false);
  };

  return (
    <div
      className={`tx-knob tx-knob-${size}${disabled ? ' is-disabled' : ''}`}
      title={disabled && disabledReason ? disabledReason : `${label}: ${display} (Shift = fijn, dubbelklik = standaard)`}
      onContextMenu={(e) => {
        if (onAutomate && !disabled) {
          e.preventDefault();
          onAutomate();
        }
      }}
    >
      <span className="tx-knob-label">{label}</span>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display}
        aria-disabled={disabled}
        className="tx-knob-dial"
        style={{ width: px, height: px }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => !disabled && onChange(defaultValue)}
        onKeyDown={onKeyDown}
      >
        <svg width={px} height={px} viewBox={`0 0 ${px} ${px}`} aria-hidden="true">
          <path d={arcPath(startAngle, startAngle + sweep)} fill="none" stroke="#2c3340" strokeWidth={size === 'lg' ? 3.5 : 2.5} strokeLinecap="round" />
          {activeArc && (
            <path
              d={activeArc}
              fill="none"
              stroke={disabled ? '#4b5563' : activeColor}
              strokeWidth={size === 'lg' ? 3.5 : 2.5}
              strokeLinecap="round"
            />
          )}
          <circle cx={cx} cy={cy} r={r * 0.8} fill="#1f252f" stroke="#363f4f" strokeWidth="1.2" />
          <line
            x1={px1}
            y1={py1}
            x2={px2}
            y2={py2}
            stroke={disabled ? '#64748b' : '#f1f5f9'}
            strokeWidth={size === 'lg' ? 2.4 : 1.9}
            strokeLinecap="round"
          />
        </svg>
      </div>
      {editing && !disabled ? (
        <input
          className="tx-knob-input"
          type="text"
          inputMode="decimal"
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
          className="tx-knob-val"
          disabled={disabled}
          onClick={() => {
            setDraft(String(value));
            setEditing(true);
          }}
        >
          {display}
        </button>
      )}
    </div>
  );
}
