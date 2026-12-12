import React, { useRef } from 'react';

interface RotaryKnobProps {
  value: number; // normalized 0..1
  onChange: (next: number) => void;
  size?: number;
  color?: string;
  label?: string;
  defaultValue?: number;
  ariaLabel: string;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  value,
  onChange,
  size = 34,
  color = '#18d8f0',
  label,
  defaultValue = 0.5,
  ariaLabel,
}) => {
  const dragStartRef = useRef<{ y: number; val: number } | null>(null);
  const clamped = Math.max(0, Math.min(1, value));
  const startAngle = -135;
  const endAngle = 135;
  const angle = startAngle + clamped * (endAngle - startAngle);

  const r = size * 0.39;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const arcSpan = circ * 0.75;
  const dashOffset = arcSpan * (1 - clamped);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { y: e.clientY, val: clamped };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragStartRef.current) return;
    const dy = dragStartRef.current.y - e.clientY;
    const next = Math.max(0, Math.min(1, dragStartRef.current.val + dy / 110));
    onChange(next);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    dragStartRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // already released
    }
  };

  return (
    <div className="inline-flex flex-col items-center gap-0.5 select-none shrink-0">
      <button
        type="button"
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped * 100)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(Math.min(1, clamped + 0.05));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(Math.max(0, clamped - 0.05));
          }
        }}
        className="relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400 cursor-ns-resize shrink-0"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="#192338"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth={1.6}
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth={2.6}
            strokeDasharray={`${arcSpan} ${circ}`}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={2.6}
            strokeDasharray={`${arcSpan} ${circ}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          <g transform={`rotate(${angle} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy - r * 0.15}
              x2={cx}
              y2={cy - r * 0.78}
              stroke="#f8fafc"
              strokeWidth={1.8}
              strokeLinecap="round"
            />
          </g>
        </svg>
      </button>
      {label && <span className="text-[9px] text-slate-400 leading-none">{label}</span>}
    </div>
  );
};
