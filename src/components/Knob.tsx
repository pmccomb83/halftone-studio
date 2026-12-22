import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { clamp, roundTo } from '../lib/presets';

type KnobProps = {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue?: number;
  formatValue: (value: number) => string;
  onChange: (value: number) => void;
  ariaLabel?: string;
};

const SIZE = 80;
const CENTER = SIZE / 2;
const RADIUS = 30;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const VISIBLE_ARC = CIRCUMFERENCE * 0.75;

export function Knob({
  label,
  hint,
  value,
  min,
  max,
  step,
  defaultValue,
  formatValue,
  onChange,
  ariaLabel,
}: KnobProps) {
  const dragRef = useRef<{ pointerId: number; startY: number; startValue: number } | null>(null);
  const range = max - min;
  const fraction = clamp((value - min) / range, 0, 1);
  const angle = -135 + fraction * 270;

  const commit = (next: number) => {
    const stepped = min + Math.round((next - min) / step) * step;
    onChange(roundTo(clamp(stepped, min, max), 4));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startValue: value };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const travel = 180;
    const fine = event.shiftKey ? 0.25 : 1;
    const delta = ((drag.startY - event.clientY) / travel) * range * fine;
    commit(drag.startValue + delta);
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    const big = step * 4;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = value + step;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = value - step;
        break;
      case 'PageUp':
        next = value + big;
        break;
      case 'PageDown':
        next = value - big;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      default:
        break;
    }
    if (next === null) return;
    event.preventDefault();
    commit(next);
  };

  const handleDoubleClick = () => {
    if (defaultValue === undefined) return;
    commit(defaultValue);
  };

  return (
    <div className="knob">
      <div
        className="knob-dial"
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel ?? label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formatValue(value)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleKeyDown}
        onDoubleClick={handleDoubleClick}
        title={`${label} — drag up or down, use arrow keys, double-click to reset`}
      >
        <svg className="knob-gauge" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          <circle
            className="knob-gauge-track"
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            strokeDasharray={`${VISIBLE_ARC} ${CIRCUMFERENCE}`}
            transform={`rotate(135 ${CENTER} ${CENTER})`}
          />
          <circle
            className="knob-gauge-value"
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            strokeDasharray={`${Math.max(0.001, fraction * VISIBLE_ARC)} ${CIRCUMFERENCE}`}
            strokeLinecap={fraction > 0.005 ? 'round' : 'butt'}
            transform={`rotate(135 ${CENTER} ${CENTER})`}
          />
        </svg>
        <div className="knob-cap" aria-hidden="true" />
        <div
          className="knob-pointer"
          aria-hidden="true"
          style={{ transform: `rotate(${angle}deg) translateY(-26px)` }}
        />
      </div>
      <div className="knob-label">{label}</div>
      <div className="knob-readout">
        <span>{formatValue(value)}</span>
        {hint ? <span className="knob-hint">{hint}</span> : null}
      </div>
    </div>
  );
}
