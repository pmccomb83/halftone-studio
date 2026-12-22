import { useEffect, useRef } from 'react';
import type { StudioEngine } from '../audio/engine';
import { formatClock } from '../lib/presets';

/** Live timecode. Updates via requestAnimationFrame without re-rendering App. */
export function Timecode({ engine }: { engine: StudioEngine }) {
  const currentRef = useRef<HTMLSpanElement>(null);
  const totalRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let lastCurrent = '';
    let lastTotal = '';

    const tick = () => {
      const state = engine.getTransportState();
      const current = formatClock(state.time, true);
      const total = formatClock(state.total, true);
      if (currentRef.current && current !== lastCurrent) {
        currentRef.current.textContent = current;
        lastCurrent = current;
      }
      if (totalRef.current && total !== lastTotal) {
        totalRef.current.textContent = total;
        lastTotal = total;
      }
      frame = window.requestAnimationFrame(tick);
    };

    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [engine]);

  return (
    <div className="timecode" aria-label="Session time">
      <span className="timecode-current" ref={currentRef}>
        00:00.0
      </span>
      <span className="timecode-total" ref={totalRef}>
        / 00:00.0
      </span>
    </div>
  );
}
