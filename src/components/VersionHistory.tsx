import { useEffect, useRef, useState } from 'react';
import { History, LoaderCircle, RotateCcw, X } from 'lucide-react';
import { formatDuration, summarizeSong } from '../lib/presets';
import { loadVersions, type StoredVersion } from '../lib/storage';
import { useDraggableModal } from '../lib/useDraggableModal';

type Props = {
  songId: string | null;
  currentRevision: number;
  hasUnsavedChanges: boolean;
  refreshKey: number;
  onClose: () => void;
  onRestore: (version: StoredVersion) => void;
};

function formatSavedAt(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Unknown time';
  const date = new Date(timestamp);
  return date.toLocaleString('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

/** Saved snapshots of the open song. Restoring only loads a version into the editor; it does not save. */
export function VersionHistory({
  songId,
  currentRevision,
  hasUnsavedChanges,
  refreshKey,
  onClose,
  onRestore,
}: Props) {
  const [versions, setVersions] = useState<StoredVersion[]>([]);
  const [loading, setLoading] = useState(Boolean(songId));
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragProps = useDraggableModal(dialogRef);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    if (!songId) {
      setVersions([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    loadVersions(songId)
      .then((list) => {
        if (cancelled) return;
        setVersions(list);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setVersions([]);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [songId, refreshKey]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="export-modal version-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
        tabIndex={-1}
        ref={dialogRef}
        {...dragProps}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close version history">
          <X size={18} />
        </button>

        <div className="export-heading" data-modal-drag-handle>
          <div className="export-badge version-badge" aria-hidden="true">
            <History size={24} strokeWidth={1.8} />
          </div>
          <div>
            <span className="eyebrow">Version history</span>
            <h2 id="history-title">Saved versions</h2>
          </div>
        </div>

        <p className="export-copy">
          Each save makes a new version. Add an optional comment when you save to describe the
          version. Restore a version to load it into the Studio. The song changes only when you
          press Save.
        </p>

        {!songId ? (
          <div className="version-state">
            <strong>No versions yet.</strong>
            <span>Save this song to start its version history.</span>
          </div>
        ) : loading ? (
          <div className="version-state" role="status">
            <LoaderCircle size={17} className="spin" aria-hidden="true" />
            <span>Loading versions…</span>
          </div>
        ) : versions.length === 0 ? (
          <div className="version-state">
            <strong>No versions saved yet.</strong>
            <span>Press Save to create version 1.</span>
          </div>
        ) : (
          <ul className="version-list" aria-label="Saved versions">
            {versions.map((version) => {
              const summary = summarizeSong(version.doc);
              const latest = version.revision === currentRevision;
              const matchesEditor = latest && !hasUnsavedChanges;
              return (
                <li key={version.id} className={`version-item${latest ? ' is-latest' : ''}`}>
                  <span className="version-number" aria-hidden="true">
                    v{version.revision}
                  </span>
                  <div className="version-info">
                    <div className="version-title-row">
                      <strong>{summary?.title ?? 'Untitled session'}</strong>
                      {latest ? <span className="version-tag">Latest saved</span> : null}
                    </div>
                    <span className="version-meta">
                      {formatSavedAt(version.savedAt)}
                      {summary
                        ? ` · ${plural(summary.trackCount, 'track')} · ${plural(summary.clipCount, 'clip')} · ${formatDuration(summary.duration)}`
                        : ''}
                    </span>
                    {version.comment ? (
                      <p className="version-comment">{version.comment}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="version-restore"
                    onClick={() => onRestore(version)}
                    disabled={matchesEditor}
                    title={
                      matchesEditor
                        ? 'This version is already in the Studio'
                        : `Load version ${version.revision} into the Studio`
                    }
                  >
                    <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
                    <span>Restore</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="export-footer">
          <span className="version-note">Version history stays on this device.</span>
          <div className="export-buttons">
            <button type="button" className="ghost-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
