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
    <div className="flex w-full min-w-0 flex-col items-center gap-px">
      <div
        className="relative size-20 cursor-ns-resize touch-none rounded-full outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-bright"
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
        <svg
          className="pointer-events-none absolute inset-0 size-20 overflow-visible"
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          aria-hidden="true"
        >
          <circle
            className="fill-none stroke-[rgba(247,239,228,0.11)] [stroke-width:3.5]"
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            strokeDasharray={`${VISIBLE_ARC} ${CIRCUMFERENCE}`}
            transform={`rotate(135 ${CENTER} ${CENTER})`}
          />
          <circle
            className="fill-none stroke-orange-bright [stroke-width:3.5] [filter:drop-shadow(0_0_5px_rgba(242,92,51,0.35))]"
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            strokeDasharray={`${Math.max(0.001, fraction * VISIBLE_ARC)} ${CIRCUMFERENCE}`}
            strokeLinecap={fraction > 0.005 ? 'round' : 'butt'}
            transform={`rotate(135 ${CENTER} ${CENTER})`}
          />
        </svg>
        <div
          className="pointer-events-none absolute top-1/2 left-1/2 size-[50px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-[radial-gradient(circle_at_36%_28%,#3b3832_0%,#26241f_42%,#171613_100%)] shadow-[0_8px_14px_-8px_rgba(0,0,0,0.75),0_1px_0_rgba(255,255,255,0.16)_inset,0_-4px_8px_rgba(0,0,0,0.35)_inset]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute top-1/2 left-1/2 -ml-[1.5px] h-[17px] w-[3px] rounded-full bg-[linear-gradient(180deg,#fff8ee,#ffc4ad)] shadow-[0_0_6px_rgba(255,150,110,0.35)]"
          aria-hidden="true"
          style={{ transform: `rotate(${angle}deg) translateY(-26px)`, transformOrigin: '1.5px 0' }}
        />
      </div>
      <div className="font-mono text-[8.5px] leading-[1.3] font-medium tracking-[0.13em] text-[rgba(247,239,228,0.82)] uppercase">
        {label}
      </div>
      <div className="flex max-w-full flex-wrap items-baseline justify-center gap-x-[5px] font-mono text-[10px] leading-[1.3] font-medium whitespace-nowrap text-[#f7efe4] tabular-nums">
        <span>{formatValue(value)}</span>
        {hint ? (
          <span className="text-[8px] font-normal text-[rgba(247,239,228,0.38)]">{hint}</span>
        ) : null}
      </div>
    </div>
  );
}
