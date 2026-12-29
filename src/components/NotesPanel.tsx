import { useEffect, useRef } from 'react';
import { StickyNote, X } from 'lucide-react';
import { useDraggableModal } from '../lib/useDraggableModal';

type Props = {
  songTitle: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  onClose: () => void;
};

/** Notes and lyrics for the open song. Changes are kept in the draft until you save. */
export function NotesPanel({ songTitle, value, maxLength, onChange, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragProps = useDraggableModal(dialogRef);
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    dialogRef.current?.focus();
    fieldRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const lines = value ? value.split('\n').length : 0;

  return (
    <div
      className="modal-backdrop notes-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="export-modal notes-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notes-title"
        aria-describedby="notes-copy"
        tabIndex={-1}
        ref={dialogRef}
        {...dragProps}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close notes">
          <X size={18} />
        </button>

        <div className="export-heading" data-modal-drag-handle>
          <div className="export-badge version-badge notes-badge" aria-hidden="true">
            <StickyNote size={24} strokeWidth={1.8} />
          </div>
          <div>
            <span className="eyebrow">Notes &amp; lyrics</span>
            <h2 id="notes-title">{songTitle}</h2>
          </div>
        </div>

        <p className="export-copy" id="notes-copy">
          Write lyrics, chord ideas, or session notes. They stay with this song and save with it.
        </p>

        <label className="notes-field">
          <span className="sr-only">Notes and lyrics</span>
          <textarea
            ref={fieldRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            maxLength={maxLength}
            rows={12}
            placeholder="Type lyrics or notes here…"
            spellCheck={false}
          />
        </label>

        <div className="export-footer">
          <span className="version-note">
            {lines === 0
              ? 'No notes yet.'
              : `${lines} ${lines === 1 ? 'line' : 'lines'} · ${value.length} characters`}
          </span>
          <div className="export-buttons">
            <button type="button" className="export-submit" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
