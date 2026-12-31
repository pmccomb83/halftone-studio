import { useEffect, useRef } from 'react';
import { clamp } from '../lib/presets';

type MeterProps = {
  getLevel: () => number;
  ariaLabel: string;
  /** Optional latch check that shows a clip warning while true. */
  getClip?: () => boolean;
  /** Text shown in the clip warning badge. */
  clipLabel?: string;
  /** Tooltip shown on the clip warning badge. */
  clipHint?: string;
};

/**
 * Segmented level meter. It reads an analyser each frame and writes straight
 * to the DOM, so metering never triggers a React re-render.
 */
export function Meter({
  getLevel,
  ariaLabel,
  getClip,
  clipLabel = 'Clip',
  clipHint,
}: MeterProps) {
  const fillRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const clipRef = useRef<HTMLSpanElement>(null);
  const liveRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let smoothed = 0;
    let lastText = '';
    let lastClip: boolean | null = null;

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
      if (getClip) {
        const clipping = getClip();
        if (clipping !== lastClip) {
          lastClip = clipping;
          const badge = clipRef.current;
          if (badge) {
            badge.classList.toggle('opacity-100', clipping);
            badge.classList.toggle('opacity-0', !clipping);
            badge.classList.toggle('visible', clipping);
            badge.classList.toggle('invisible', !clipping);
            badge.classList.toggle('pointer-events-none', !clipping);
          }
          if (liveRef.current) {
            liveRef.current.textContent = clipping
              ? `${ariaLabel} is clipping.${clipHint ? ` ${clipHint}` : ''}`
              : '';
          }
        }
      }
      frame = window.requestAnimationFrame(tick);
    };

    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [ariaLabel, clipHint, getClip, getLevel]);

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
      {getClip ? (
        <>
          <span
            className="invisible pointer-events-none inline-flex h-[15px] shrink-0 items-center rounded-[4px] border border-[#f25c33]/70 bg-[#f25c33]/20 px-1.5 font-mono text-[8px] leading-none font-semibold tracking-[0.08em] text-[#ffc7b3] uppercase opacity-0 transition-opacity duration-150"
            title={clipHint}
            aria-hidden="true"
            ref={clipRef}
          >
            {clipLabel}
          </span>
          <span className="sr-only" role="status" aria-live="polite" ref={liveRef} />
        </>
      ) : null}
    </div>
  );
}
