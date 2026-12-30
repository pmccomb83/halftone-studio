import { useRef } from 'react';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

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
  const fieldRef = useRef<HTMLInputElement>(null);
  const trimmed = comment.trim();

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent
        className="max-h-[calc(100svh-44px)] w-[min(480px,100%)] gap-0 overflow-y-auto rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] p-5 pb-[17px] text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[480px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          fieldRef.current?.focus();
        }}
      >
        <form
          className="grid gap-0"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader data-modal-drag-handle className="flex-row items-center gap-3.5 pr-8">
            <div
              className="grid size-[54px] flex-none place-items-center rounded-lg border border-border bg-[#23262c] text-[#ffb193]"
              aria-hidden="true"
            >
              <Save size={24} strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <span className="font-mono text-[9.5px] font-medium leading-tight tracking-[0.14em] uppercase text-muted-foreground">
                Save version {nextRevision}
              </span>
              <DialogTitle className="mt-1 truncate font-sans text-2xl leading-none font-bold tracking-[-0.025em] text-foreground">
                {songTitle}
              </DialogTitle>
            </div>
          </DialogHeader>

          <DialogDescription className="mt-4 max-w-[500px] text-[13px] leading-[1.55] text-muted-foreground">
            Add an optional comment to describe this version. It is saved with the version and shown
            in History.
          </DialogDescription>

          <Label
            htmlFor="save-comment-field"
            className="mt-3.5 font-mono text-[9.5px] font-medium tracking-[0.06em] uppercase text-muted-foreground"
          >
            Version comment (optional)
          </Label>
          <Input
            id="save-comment-field"
            ref={fieldRef}
            type="text"
            value={comment}
            onChange={(event) => onCommentChange(event.target.value)}
            maxLength={maxLength}
            placeholder="For example: Added bass and a new drum fill"
            spellCheck={false}
            className="mt-1.5 h-[38px] w-full rounded-md border border-border bg-[#16181c] px-[11px] text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:border-[rgba(242,107,69,0.6)] focus-visible:ring-[3px] focus-visible:ring-[rgba(242,107,69,0.14)] focus-visible:ring-offset-0"
          />

          <DialogFooter className="mt-4 flex-row flex-wrap items-center justify-between gap-3 sm:justify-between">
            <span className="flex-1 text-[10.5px] text-[var(--muted-2)]">
              {trimmed ? `${trimmed.length} / ${maxLength} characters` : 'No comment yet.'}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                className="h-auto rounded-md px-3.5 py-2.5 text-[13px] font-semibold text-muted-foreground hover:bg-white/10 hover:text-foreground"
                onClick={onCancel}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="ghost"
                className="h-auto rounded-md border border-transparent bg-gradient-to-b from-[#ff7447] to-[#ef5229] px-[18px] py-[11px] text-[13px] font-bold text-[#200e07] shadow-[0_12px_22px_-12px_rgba(242,92,51,0.8)] hover:bg-transparent hover:from-[#ff7447] hover:to-[#ef5229] hover:text-[#200e07] hover:brightness-105"
              >
                <Save className="size-3.5" aria-hidden="true" />
                <span>Save</span>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
