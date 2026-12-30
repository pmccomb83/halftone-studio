import { useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import type { ExportOptions, MasterMetrics, TargetLufs } from '../types';
import { formatDuration, formatLufs, formatPeak } from '../lib/presets';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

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

const EYEBROW =
  'font-mono text-[9.5px] font-medium leading-tight tracking-[0.14em] uppercase text-muted-foreground';
const DIALOG_CONTENT =
  'max-h-[calc(100svh-44px)] w-[min(600px,100%)] gap-0 overflow-y-auto rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] p-5 pb-[17px] text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[600px]';
const SEGMENT_ITEM =
  'flex h-auto flex-1 items-baseline justify-start gap-2 rounded-md border border-border bg-[#16181c] px-3 py-2.5 text-left text-foreground hover:border-[var(--line-strong)] hover:bg-[#20242a] data-[state=on]:border-[rgba(242,107,69,0.65)] data-[state=on]:bg-[rgba(242,107,69,0.18)] data-[state=on]:text-[#ffd0bf] data-[state=on]:hover:border-[rgba(242,107,69,0.65)] data-[state=on]:hover:bg-[rgba(242,107,69,0.18)]';
const SEGMENT_TITLE = 'text-[13px] font-bold tracking-[-0.005em] whitespace-nowrap';
const SEGMENT_HINT =
  'truncate text-[11px] text-muted-foreground [[data-state=on]_&]:text-[rgba(255,208,191,0.72)]';
const SUMMARY_CELL = 'flex min-w-0 flex-col gap-[3px] bg-[#16181c] px-[11px] py-[9px]';
const SUMMARY_LABEL = 'font-mono text-[8px] tracking-[0.1em] uppercase text-muted-foreground';
const SUMMARY_VALUE =
  'truncate font-mono text-[11.5px] font-medium text-foreground';

function ExportBadge() {
  return (
    <div
      className="relative flex size-[54px] flex-none items-center justify-center overflow-hidden rounded-lg border border-border bg-[#23262c]"
      aria-hidden="true"
    >
      <span className="absolute size-[38px] rounded-full border border-[rgba(247,239,228,0.22)]" />
      <span className="absolute size-7 rounded-full bg-orange" />
      <span className="relative flex items-center justify-center gap-[2.5px]">
        <i className="block h-[9px] w-[2.5px] rounded-full bg-[#17181b]" />
        <i className="block h-[15px] w-[2.5px] rounded-full bg-[#17181b]" />
        <i className="block h-[19px] w-[2.5px] rounded-full bg-[#17181b]" />
        <i className="block h-[13px] w-[2.5px] rounded-full bg-[#17181b]" />
        <i className="block h-2 w-[2.5px] rounded-full bg-[#17181b]" />
      </span>
    </div>
  );
}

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

  const effectiveMatch = matchTarget && !bypassed;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !exporting) onClose();
      }}
    >
      <DialogContent className={DIALOG_CONTENT}>
        <DialogHeader data-modal-drag-handle className="flex-row items-center gap-3.5 pr-8">
          <ExportBadge />
          <div className="min-w-0">
            <span className={EYEBROW}>Final render</span>
            <DialogTitle className="mt-1 font-sans text-2xl leading-none font-bold tracking-[-0.025em] text-foreground">
              Export your master
            </DialogTitle>
          </div>
        </DialogHeader>

        <DialogDescription className="mt-4 max-w-[500px] text-[13px] leading-[1.55] text-muted-foreground">
          A stereo WAV of <strong className="font-semibold text-foreground">{title}</strong>.
          Every track, clip and the master chain are rendered together in your browser.
        </DialogDescription>

        <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-4">
          <div className={SUMMARY_CELL}>
            <span className={SUMMARY_LABEL}>Clips</span>
            <strong className={SUMMARY_VALUE}>{clipCount}</strong>
          </div>
          <div className={SUMMARY_CELL}>
            <span className={SUMMARY_LABEL}>Length</span>
            <strong className={SUMMARY_VALUE}>{formatDuration(duration)}</strong>
          </div>
          <div className={SUMMARY_CELL}>
            <span className={SUMMARY_LABEL}>Loudness</span>
            <strong className={SUMMARY_VALUE}>{formatLufs(metrics.lufs)} LUFS</strong>
          </div>
          <div className={SUMMARY_CELL}>
            <span className={SUMMARY_LABEL}>Peak</span>
            <strong className={SUMMARY_VALUE}>
              {metrics.peak === null ? '—' : `${formatPeak(metrics.peak)} dB`}
            </strong>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          <div role="group" aria-labelledby="export-bit-depth-label">
            <span
              id="export-bit-depth-label"
              className="mb-1.5 block font-mono text-[8.5px] font-medium tracking-[0.12em] uppercase text-muted-foreground"
            >
              Bit depth
            </span>
            <ToggleGroup
              type="single"
              value={String(bitDepth)}
              onValueChange={(value) => {
                if (value) setBitDepth(Number(value) as 16 | 24);
              }}
              disabled={exporting}
              aria-label="Bit depth"
              className="grid grid-cols-2 gap-1.5"
            >
              <ToggleGroupItem value="24" className={SEGMENT_ITEM}>
                <strong className={SEGMENT_TITLE}>24-bit</strong>
                <span className={SEGMENT_HINT}>Studio master</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="16" className={SEGMENT_ITEM}>
                <strong className={SEGMENT_TITLE}>16-bit</strong>
                <span className={SEGMENT_HINT}>Smaller file</span>
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div role="group" aria-labelledby="export-sample-rate-label">
            <span
              id="export-sample-rate-label"
              className="mb-1.5 block font-mono text-[8.5px] font-medium tracking-[0.12em] uppercase text-muted-foreground"
            >
              Sample rate
            </span>
            <ToggleGroup
              type="single"
              value={String(sampleRate)}
              onValueChange={(value) => {
                if (value) setSampleRate(Number(value) as 44100 | 48000);
              }}
              disabled={exporting}
              aria-label="Sample rate"
              className="grid grid-cols-2 gap-1.5"
            >
              <ToggleGroupItem value="48000" className={SEGMENT_ITEM}>
                <strong className={SEGMENT_TITLE}>48 kHz</strong>
                <span className={SEGMENT_HINT}>Video &amp; streaming</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="44100" className={SEGMENT_ITEM}>
                <strong className={SEGMENT_TITLE}>44.1 kHz</strong>
                <span className={SEGMENT_HINT}>CD &amp; music</span>
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div
            className={cn(
              'flex items-center justify-between gap-4 rounded-md border px-3 py-2.5',
              bypassed
                ? 'border-border bg-[#16181c]'
                : 'border-[rgba(75,179,146,0.22)] bg-[rgba(75,179,146,0.08)]',
            )}
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <strong className="text-[12.5px] font-semibold text-foreground">
                Auto-match loudness before export
              </strong>
              <span className="text-[11.5px] leading-snug text-muted-foreground">
                {bypassed
                  ? 'The master chain is bypassed, so the export stays unmastered.'
                  : `Trims output gain to reach −${Math.abs(target)} LUFS and holds peaks under your ceiling.`}
              </span>
            </div>
            <Switch
              checked={effectiveMatch}
              onCheckedChange={setMatchTarget}
              disabled={bypassed || exporting}
              aria-label="Auto-match loudness before export"
              className="data-[state=checked]:bg-green"
            />
          </div>
        </div>

        <DialogFooter className="mt-4 flex-row flex-wrap items-center justify-between gap-3 sm:justify-between">
          <span
            className="max-w-[220px] truncate font-mono text-[9.5px] text-muted-foreground"
            title={filename}
          >
            {filename}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-auto rounded-md px-3.5 py-2.5 text-[13px] font-semibold text-muted-foreground hover:bg-white/10 hover:text-foreground"
              onClick={onClose}
              disabled={exporting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-auto rounded-md border border-transparent bg-gradient-to-b from-[#ff7447] to-[#ef5229] px-[18px] py-[11px] text-[13px] font-bold text-[#200e07] shadow-[0_12px_22px_-12px_rgba(242,92,51,0.8)] hover:bg-transparent hover:from-[#ff7447] hover:to-[#ef5229] hover:text-[#200e07] hover:brightness-105 disabled:opacity-70"
              onClick={() => onExport({ bitDepth, sampleRate, matchTarget: effectiveMatch })}
              disabled={exporting}
            >
              {exporting ? (
                <>
                  <LoaderCircle className="animate-spin" />
                  <span>Rendering…</span>
                </>
              ) : (
                <>
                  <Download />
                  <span>{effectiveMatch ? 'Master & export WAV' : 'Export WAV'}</span>
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
