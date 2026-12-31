import { useRef } from 'react';
import { StickyNote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type Props = {
  songTitle: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  onClose: () => void;
};

/** Notes and lyrics for the open song. Changes are kept in the draft until you save. */
export function NotesPanel({ songTitle, value, maxLength, onChange, onClose }: Props) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const lines = value ? value.split('\n').length : 0;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100svh-44px)] w-[min(620px,100%)] gap-0 overflow-y-auto rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] p-5 pb-[17px] text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[620px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          fieldRef.current?.focus();
        }}
      >
        <DialogHeader data-modal-drag-handle className="flex-row items-center gap-3.5 pr-8">
          <div
            className="grid size-[54px] flex-none place-items-center rounded-lg border border-border bg-[#23262c] text-[#ffd08a]"
            aria-hidden="true"
          >
            <StickyNote size={24} strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <span className="font-mono text-[9.5px] font-medium leading-tight tracking-[0.14em] uppercase text-muted-foreground">
              Notes &amp; lyrics
            </span>
            <DialogTitle className="mt-1 truncate font-sans text-2xl leading-none font-bold tracking-[-0.025em] text-foreground">
              {songTitle}
            </DialogTitle>
          </div>
        </DialogHeader>

        <DialogDescription className="mt-4 max-w-[500px] text-[13px] leading-[1.55] text-muted-foreground">
          Write lyrics, chord ideas, or session notes. They stay with this song and save with it.
        </DialogDescription>

        <Label htmlFor="song-notes" className="sr-only">
          Notes and lyrics
        </Label>
        <Textarea
          id="song-notes"
          ref={fieldRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={maxLength}
          rows={12}
          placeholder="Type lyrics or notes here…"
          spellCheck={false}
          className="mt-3.5 min-h-[240px] max-h-[52svh] resize-y rounded-lg border border-border bg-[#16181c] p-3 text-[13px] leading-[1.55] text-foreground placeholder:text-muted-foreground focus-visible:border-[rgba(242,107,69,0.6)] focus-visible:ring-[3px] focus-visible:ring-[rgba(242,107,69,0.14)] focus-visible:ring-offset-0"
        />

        <DialogFooter className="mt-4 flex-row flex-wrap items-center justify-between gap-3 sm:justify-between">
          <span className="text-[10.5px] text-[var(--muted-2)]">
            {lines === 0
              ? 'No notes yet.'
              : `${lines} ${lines === 1 ? 'line' : 'lines'} · ${value.length} characters`}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-auto rounded-md border border-transparent bg-gradient-to-b from-[#ff7447] to-[#ef5229] px-[18px] py-[11px] text-[13px] font-bold text-[#200e07] shadow-[0_12px_22px_-12px_rgba(242,92,51,0.8)] hover:bg-transparent hover:from-[#ff7447] hover:to-[#ef5229] hover:text-[#200e07] hover:brightness-105"
              onClick={onClose}
            >
              Done
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
