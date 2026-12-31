import { useEffect, useState } from 'react';
import { History, LoaderCircle, RotateCcw } from 'lucide-react';
import { formatDuration, summarizeSong } from '../lib/presets';
import { loadVersions, type StoredVersion } from '../lib/storage';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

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
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100svh-44px)] w-[min(580px,100%)] gap-0 overflow-y-auto rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] p-5 pb-[17px] text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[580px]">
        <DialogHeader data-modal-drag-handle className="flex-row items-center gap-3.5 pr-8">
          <div
            className="grid size-[54px] flex-none place-items-center rounded-lg border border-border bg-[#23262c] text-[#ffb193]"
            aria-hidden="true"
          >
            <History size={24} strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <span className="font-mono text-[9.5px] font-medium leading-tight tracking-[0.14em] uppercase text-muted-foreground">
              Version history
            </span>
            <DialogTitle className="mt-1 font-sans text-2xl leading-none font-bold tracking-[-0.025em] text-foreground">
              Saved versions
            </DialogTitle>
          </div>
        </DialogHeader>

        <DialogDescription className="mt-4 max-w-[500px] text-[13px] leading-[1.55] text-muted-foreground">
          Each save makes a new version. Add an optional comment when you save to describe the
          version. Restore a version to load it into the Studio. The song changes only when you
          press Save.
        </DialogDescription>

        {!songId ? (
          <div className="mt-3.5 flex flex-col items-center justify-center gap-[5px] rounded-lg border border-dashed border-[var(--line-strong)] px-4 py-6 text-center text-xs text-muted-foreground">
            <strong className="text-[13px] font-semibold text-foreground">No versions yet.</strong>
            <span>Save this song to start its version history.</span>
          </div>
        ) : loading ? (
          <div
            className="mt-3.5 flex flex-col items-center justify-center gap-[5px] rounded-lg border border-dashed border-[var(--line-strong)] px-4 py-6 text-center text-xs text-muted-foreground"
            role="status"
          >
            <LoaderCircle className="size-[17px] animate-spin text-orange-bright" aria-hidden="true" />
            <span>Loading versions…</span>
          </div>
        ) : versions.length === 0 ? (
          <div className="mt-3.5 flex flex-col items-center justify-center gap-[5px] rounded-lg border border-dashed border-[var(--line-strong)] px-4 py-6 text-center text-xs text-muted-foreground">
            <strong className="text-[13px] font-semibold text-foreground">
              No versions saved yet.
            </strong>
            <span>Press Save to create version 1.</span>
          </div>
        ) : (
          <ul
            className="mt-3.5 flex max-h-[320px] list-none flex-col gap-[7px] overflow-y-auto p-0"
            aria-label="Saved versions"
          >
            {versions.map((version) => {
              const summary = summarizeSong(version.doc);
              const latest = version.revision === currentRevision;
              const matchesEditor = latest && !hasUnsavedChanges;
              return (
                <li
                  key={version.id}
                  className={cn(
                    'flex min-[521px]:flex-nowrap flex-wrap items-center gap-[11px] rounded-lg border px-[11px] py-2.5',
                    latest
                      ? 'border-[rgba(75,179,146,0.35)] bg-[rgba(75,179,146,0.07)]'
                      : 'border-border bg-[#16181c]',
                  )}
                >
                  <span
                    className="grid h-[30px] min-w-9 flex-none place-items-center rounded-md border border-border bg-[var(--surface-strong)] px-[7px] font-mono text-[11px] font-medium text-[var(--ink-soft)]"
                    aria-hidden="true"
                  >
                    v{version.revision}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex min-w-0 items-center gap-[7px]">
                      <strong className="truncate text-[13px] font-semibold text-foreground">
                        {summary?.title ?? 'Untitled session'}
                      </strong>
                      {latest ? (
                        <Badge
                          variant="secondary"
                          className="shrink-0 rounded-full bg-[rgba(75,179,146,0.16)] px-1.5 py-0.5 font-mono text-[8px] font-medium tracking-[0.06em] uppercase text-[#86cdb4]"
                        >
                          Latest saved
                        </Badge>
                      ) : null}
                    </div>
                    <span className="truncate font-mono text-[9px] tracking-[0.01em] text-muted-foreground">
                      {formatSavedAt(version.savedAt)}
                      {summary
                        ? ` · ${plural(summary.trackCount, 'track')} · ${plural(summary.clipCount, 'clip')} · ${formatDuration(summary.duration)}`
                        : ''}
                    </span>
                    {version.comment ? (
                      <p className="mt-[3px] text-xs leading-[1.45] whitespace-pre-wrap text-[var(--ink-soft)] [overflow-wrap:anywhere]">
                        {version.comment}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="ml-auto h-[30px] shrink-0 gap-[5px] rounded-md border border-border bg-[var(--surface-strong)] px-2.5 text-[11.5px] font-semibold text-[var(--ink-soft)] hover:border-[rgba(242,107,69,0.55)] hover:bg-[rgba(242,107,69,0.16)] hover:text-[#ffd0bf]"
                    onClick={() => onRestore(version)}
                    disabled={matchesEditor}
                    title={
                      matchesEditor
                        ? 'This version is already in the Studio'
                        : `Load version ${version.revision} into the Studio`
                    }
                  >
                    <RotateCcw className="size-[13px]" aria-hidden="true" />
                    <span>Restore</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <DialogFooter className="mt-4 flex-row flex-wrap items-center justify-between gap-3 sm:justify-between">
          <span className="text-[10.5px] text-[var(--muted-2)]">
            Version history stays on this device.
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-auto rounded-md px-3.5 py-2.5 text-[13px] font-semibold text-muted-foreground hover:bg-white/10 hover:text-foreground"
              onClick={onClose}
            >
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
