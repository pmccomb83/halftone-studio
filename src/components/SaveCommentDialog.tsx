import { useEffect, useRef } from 'react';
import { Save, X } from 'lucide-react';
import { useDraggableModal } from '../lib/useDraggableModal';

type Props = {
  songTitle: string;
  nextRevision: number;
  comment: string;
  maxLength: number;
  onCommentChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

/** Ask for an optional comment for the new version before the song is saved. */
export function SaveCommentDialog({
  songTitle,
  nextRevision,
  comment,
  maxLength,
  onCommentChange,
  onSubmit,
  onCancel,
}: Props) {
  const dialogRef = useRef<HTMLFormElement>(null);
  const dragProps = useDraggableModal(dialogRef);
  const fieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    dialogRef.current?.focus();
    fieldRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onCancel]);

  const trimmed = comment.trim();

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        className="export-modal save-comment-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-comment-title"
        aria-describedby="save-comment-copy"
        tabIndex={-1}
        ref={dialogRef}
        {...dragProps}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <button type="button" className="modal-close" onClick={onCancel} aria-label="Cancel save">
          <X size={18} />
        </button>

        <div className="export-heading" data-modal-drag-handle>
          <div className="export-badge version-badge" aria-hidden="true">
            <Save size={24} strokeWidth={1.8} />
          </div>
          <div>
            <span className="eyebrow">Save version {nextRevision}</span>
            <h2 id="save-comment-title">{songTitle}</h2>
          </div>
        </div>

        <p className="export-copy" id="save-comment-copy">
          Add an optional comment to describe this version. It is saved with the version and shown
          in History.
        </p>

        <label className="save-comment-field">
          <span>Version comment (optional)</span>
          <input
            ref={fieldRef}
            type="text"
            value={comment}
            onChange={(event) => onCommentChange(event.target.value)}
            maxLength={maxLength}
            placeholder="For example: Added bass and a new drum fill"
            spellCheck={false}
          />
        </label>

        <div className="export-footer">
          <span className="version-note">
            {trimmed ? `${trimmed.length} / ${maxLength} characters` : 'No comment yet.'}
          </span>
          <div className="export-buttons">
            <button type="button" className="ghost-btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="export-submit">
              <Save size={15} aria-hidden="true" />
              <span>Save</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
