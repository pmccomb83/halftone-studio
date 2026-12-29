import { useEffect, useRef, useState } from 'react';
import { Download, LoaderCircle, X } from 'lucide-react';
import type { ExportOptions, MasterMetrics, TargetLufs } from '../types';
import { formatDuration, formatLufs, formatPeak } from '../lib/presets';
import { useDraggableModal } from '../lib/useDraggableModal';

type ExportModalProps = {
  title: string;
  filename: string;
  clipCount: number;
  duration: number;
  target: TargetLufs;
  metrics: MasterMetrics;
  bypassed: boolean;
  exporting: boolean;
  onClose: () => void;
  onExport: (options: ExportOptions) => void;
};

export function ExportModal({
  title,
  filename,
  clipCount,
  duration,
  target,
  metrics,
  bypassed,
  exporting,
  onClose,
  onExport,
}: ExportModalProps) {
  const [bitDepth, setBitDepth] = useState<16 | 24>(24);
  const [sampleRate, setSampleRate] = useState<44100 | 48000>(48000);
  const [matchTarget, setMatchTarget] = useState(!bypassed);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragProps = useDraggableModal(dialogRef);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !exporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exporting, onClose]);

  const effectiveMatch = matchTarget && !bypassed;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !exporting) onClose();
      }}
    >
      <div
        className="export-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
        tabIndex={-1}
        ref={dialogRef}
        {...dragProps}
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          disabled={exporting}
          aria-label="Close export dialog"
        >
          <X size={18} />
        </button>

        <div className="export-heading" data-modal-drag-handle>
          <div className="export-badge" aria-hidden="true">
            <span className="export-badge-ring" />
            <span className="export-badge-core" />
            <span className="export-badge-bars">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <div>
            <span className="eyebrow">Final render</span>
            <h2 id="export-title">Export your master</h2>
          </div>
        </div>

        <p className="export-copy">
          A stereo WAV of <strong>{title}</strong>. Every track, clip and the master chain are rendered
          together in your browser.
        </p>

        <div className="export-summary">
          <div>
            <span>Clips</span>
            <strong>{clipCount}</strong>
          </div>
          <div>
            <span>Length</span>
            <strong>{formatDuration(duration)}</strong>
          </div>
          <div>
            <span>Loudness</span>
            <strong>{formatLufs(metrics.lufs)} LUFS</strong>
          </div>
          <div>
            <span>Peak</span>
            <strong>{metrics.peak === null ? '—' : `${formatPeak(metrics.peak)} dB`}</strong>
          </div>
        </div>

        <div className="export-options">
          <fieldset className="option-block">
            <legend>Bit depth</legend>
            <div className="segmented">
              <button
                type="button"
                className={bitDepth === 24 ? 'is-active' : ''}
                onClick={() => setBitDepth(24)}
                aria-pressed={bitDepth === 24}
                disabled={exporting}
              >
                <strong>24-bit</strong>
                <span>Studio master</span>
              </button>
              <button
                type="button"
                className={bitDepth === 16 ? 'is-active' : ''}
                onClick={() => setBitDepth(16)}
                aria-pressed={bitDepth === 16}
                disabled={exporting}
              >
                <strong>16-bit</strong>
                <span>Smaller file</span>
              </button>
            </div>
          </fieldset>

          <fieldset className="option-block">
            <legend>Sample rate</legend>
            <div className="segmented">
              <button
                type="button"
                className={sampleRate === 48000 ? 'is-active' : ''}
                onClick={() => setSampleRate(48000)}
                aria-pressed={sampleRate === 48000}
                disabled={exporting}
              >
                <strong>48 kHz</strong>
                <span>Video &amp; streaming</span>
              </button>
              <button
                type="button"
                className={sampleRate === 44100 ? 'is-active' : ''}
                onClick={() => setSampleRate(44100)}
                aria-pressed={sampleRate === 44100}
                disabled={exporting}
              >
                <strong>44.1 kHz</strong>
                <span>CD &amp; music</span>
              </button>
            </div>
          </fieldset>

          <div className={`match-row${bypassed ? ' is-disabled' : ''}`}>
            <div>
              <strong>Auto-match loudness before export</strong>
              <span>
                {bypassed
                  ? 'The master chain is bypassed, so the export stays unmastered.'
                  : `Trims output gain to reach −${Math.abs(target)} LUFS and holds peaks under your ceiling.`}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={effectiveMatch}
              aria-label="Auto-match loudness before export"
              className={`switch${effectiveMatch ? ' is-on' : ''}`}
              onClick={() => setMatchTarget((value) => !value)}
              disabled={bypassed || exporting}
            >
              <span />
            </button>
          </div>
        </div>

        <div className="export-footer">
          <span className="export-filename" title={filename}>
            {filename}
          </span>
          <div className="export-buttons">
            <button type="button" className="ghost-btn" onClick={onClose} disabled={exporting}>
              Cancel
            </button>
            <button
              type="button"
              className="export-submit"
              onClick={() => onExport({ bitDepth, sampleRate, matchTarget: effectiveMatch })}
              disabled={exporting}
            >
              {exporting ? (
                <>
                  <LoaderCircle size={17} className="spin" />
                  <span>Rendering…</span>
                </>
              ) : (
                <>
                  <Download size={17} />
                  <span>{effectiveMatch ? 'Master & export WAV' : 'Export WAV'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
