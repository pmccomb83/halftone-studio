import { useEffect, useRef } from 'react';
import { clamp } from '../lib/presets';

type MeterProps = {
  getLevel: () => number;
  ariaLabel: string;
};

/**
 * Segmented level meter. It reads an analyser each frame and writes straight
 * to the DOM, so metering never triggers a React re-render.
 */
export function Meter({ getLevel, ariaLabel }: MeterProps) {
  const fillRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let smoothed = 0;
    let lastText = '';

    const tick = () => {
      const linear = Math.max(0, getLevel());
      const db = linear > 0 ? 20 * Math.log10(linear) : -60;
      const normalized = clamp((db + 54) / 54, 0, 1);
      smoothed += (normalized - smoothed) * (normalized > smoothed ? 0.55 : 0.1);

      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${Math.max(0.015, smoothed).toFixed(4)})`;
      }
      if (valueRef.current) {
        const text = linear > 0.0002 ? `${db <= -54 ? '−54.0' : db.toFixed(1).replace('-', '−')} dB` : '−∞ dB';
        if (text !== lastText) {
          valueRef.current.textContent = text;
          lastText = text;
        }
      }
      frame = window.requestAnimationFrame(tick);
    };

    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [getLevel]);

  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-2.5"
      role="meter"
      aria-label={ariaLabel}
      aria-valuemin={-54}
      aria-valuemax={0}
    >
      <div
        className="relative h-[9px] min-w-[50px] flex-1 overflow-hidden rounded-full bg-muted"
        style={{
          maskImage: 'repeating-linear-gradient(90deg, #000 0 6px, transparent 6px 9px)',
          WebkitMaskImage: 'repeating-linear-gradient(90deg, #000 0 6px, transparent 6px 9px)',
        }}
        aria-hidden="true"
      >
        <div
          className="absolute inset-0 rounded-full bg-[linear-gradient(90deg,#407e67_0%,#6d9d6f_46%,#d9a441_74%,#f25c33_90%,#ff8f68_100%)] [transform-origin:left_center] will-change-transform"
          style={{ transform: 'scaleX(0.015)' }}
          ref={fillRef}
        />
      </div>
      <span
        className="flex-[0_0_57px] text-right font-mono text-[9.5px] tracking-[0.01em] whitespace-nowrap text-muted-foreground tabular-nums"
        ref={valueRef}
      >
        −∞ dB
      </span>
    </div>
  );
}
