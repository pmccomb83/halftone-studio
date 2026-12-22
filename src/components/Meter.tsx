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
    <div className="meter" role="meter" aria-label={ariaLabel} aria-valuemin={-54} aria-valuemax={0}>
      <div className="meter-track" aria-hidden="true">
        <div className="meter-fill" ref={fillRef} />
      </div>
      <span className="meter-value" ref={valueRef}>
        −∞ dB
      </span>
    </div>
  );
}
