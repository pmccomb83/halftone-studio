import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  Activity,
  ClipboardPaste,
  Copy,
  Download,
  Drum,
  EllipsisVertical,
  GripVertical,
  LoaderCircle,
  Pencil,
  Plus,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
import { clipPeakBuckets } from '../audio/peaks';
import { MiniWave } from './MiniWave';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import type { AudioClip, DrumTimeSignature, LoopRange, Track } from '../types';
import {
  clamp,
  formatClock,
  formatPan,
  formatSigned,
  gainToDb,
  roundTo,
} from '../lib/presets';
import { drumPatternDuration, drumStepSeconds, snapDrumStart } from '../lib/drumTiming';

export type SelectedClip = { trackId: string; clipId: string } | null;

export type TimelineDisplayMode = 'time' | 'beats';

type ArrangementProps = {
  engine: StudioEngine;
  tracks: Track[];
  visibleDuration: number;
  armedTrackId: string | null;
  selectedClip: SelectedClip;
  isRecording: boolean;
  transportBusy: boolean;
  position: number;
  recordStartOffset: number;
  recordingElapsed: number;
  importing: boolean;
  disabled: boolean;
  loopRange: LoopRange | null;
  loopEnabled: boolean;
  hasClipboard: boolean;
  tempo: number;
  timeSignature: DrumTimeSignature;
  timelineMode: TimelineDisplayMode;
  onTimelineModeChange: (mode: TimelineDisplayMode) => void;
  onLoopRangeChange: (range: LoopRange | null) => void;
  onAddTrack: () => void;
  onAddDrumTrack: () => void;
  onOpenDrumEditor: (trackId: string, clipId: string | null) => void;
  onImportClick: () => void;
  onSeek: (seconds: number) => void;
  onSelectClip: (selection: SelectedClip) => void;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onDeleteTrack: (trackId: string) => void;
  onDuplicateTrack: (trackId: string) => void;
  onReorderTrack: (trackId: string, toIndex: number) => void;
  onExportTrack: (trackId: string) => void;
  onOpenEffects: (trackId: string) => void;
  onOpenAutomation: (trackId: string) => void;
  onMoveClip: (trackId: string, clipId: string, start: number) => void;
  onTrimClip: (
    trackId: string,
    clipId: string,
    patch: { start: number; offset: number; duration: number },
  ) => void;
  onUpdateClip: (
    trackId: string,
    clipId: string,
    patch: Partial<Pick<AudioClip, 'name' | 'start' | 'duration' | 'gainDb'>>,
  ) => void;
  onMoveClipToTrack: (
    fromTrackId: string,
    clipId: string,
    toTrackId: string,
    start?: number,
  ) => void;
  onDeleteClip: (trackId: string, clipId: string) => void;
  onDuplicateClip: (trackId: string, clipId: string) => void;
  onSplitClip: (trackId: string, clipId: string) => void;
  onCopyClip: (trackId: string, clipId: string) => void;
  onPasteClip: () => void;
};

const MOVE_SNAP = 0.25;
const TRIM_SNAP = 0.1;
const MIN_CLIP = 0.1;
const MIN_LOOP = 0.25;
const RANGE_DRAG_PX = 5;

type RangeDragMode = 'select' | 'move' | 'resize-start' | 'resize-end';

type RangeDrag = {
  mode: RangeDragMode;
  pointerId: number;
  startX: number;
  anchor: number;
  original: LoopRange | null;
  moved: boolean;
  captureEl: HTMLElement;
};

type DragMode = 'move' | 'trim-left' | 'trim-right';

type DragState = {
  mode: DragMode;
  pointerId: number;
  startX: number;
  startY: number;
  pxPerSec: number;
  origStart: number;
  origOffset: number;
  origDuration: number;
  lastStart: number;
  lastOffset: number;
  lastDuration: number;
  targetTrackId: string | null;
  targetLane: HTMLElement | null;
  originLane: HTMLElement;
  moved: boolean;
  el: HTMLDivElement;
};

/* Shared Tailwind class strings for the dark studio menus and small controls. */

const MENU_CONTENT =
  'z-[1000] rounded-[10px] border-[var(--line-strong)] bg-[#1b1e23] p-1.5 text-[var(--ink-soft)] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.85)]';
const MENU_ITEM =
  'gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--ink-soft)] focus:bg-white/[0.07] focus:text-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-40';
const MENU_SHORTCUT =
  'ml-auto pl-3 font-mono text-[8px] tracking-[0.02em] text-[var(--muted-2)]';
const MENU_DANGER =
  'text-[#ff9c8a] focus:bg-[#e05a44]/[0.16] focus:text-[#ffb5a6]';
const MENU_ICON = 'size-3.5 text-current';

const MS_BUTTON =
  'h-[21px] w-[21px] rounded-[5px] border border-border bg-[#22262c] p-0 font-mono text-[8.5px] leading-none font-bold text-muted-foreground shadow-none hover:border-[var(--line-strong)] hover:bg-[#22262c] hover:text-foreground disabled:opacity-30 max-[760px]:h-8 max-[760px]:w-8 max-[760px]:rounded-md max-[760px]:text-[10.5px]';
const MS_MUTE_ON =
  'border-[#f0ede7] bg-[#f0ede7] text-[#17181b] hover:border-[#f0ede7] hover:bg-[#f0ede7] hover:text-[#17181b]';
const MS_SOLO_ON =
  'border-[#d59631] bg-[#e2a13c] text-[#25190a] hover:border-[#d59631] hover:bg-[#e2a13c] hover:text-[#25190a]';

const HORIZONTAL_SLIDER =
  'flex-1 min-w-[36px] [&_[data-slot=slider-track]]:h-1 [&_[data-slot=slider-track]]:bg-white/15 [&_[data-slot=slider-range]]:bg-[var(--ink-soft)] [&_[data-slot=slider-thumb]]:size-2.5 [&_[data-slot=slider-thumb]]:border-[var(--ink-soft)] [&_[data-slot=slider-thumb]]:bg-[#16181c] max-[760px]:h-8 max-[760px]:[&_[data-slot=slider-thumb]]:size-3.5';

const VERTICAL_SLIDER =
  'mx-auto flex h-[108px]! min-h-0! w-[34px]! justify-center [&_[data-slot=slider-track]]:w-1 [&_[data-slot=slider-track]]:bg-white/15 [&_[data-slot=slider-range]]:bg-[var(--ink-soft)] [&_[data-slot=slider-thumb]]:h-3 [&_[data-slot=slider-thumb]]:w-5 [&_[data-slot=slider-thumb]]:rounded-[4px] [&_[data-slot=slider-thumb]]:border [&_[data-slot=slider-thumb]]:border-[var(--ink-soft)] [&_[data-slot=slider-thumb]]:bg-[linear-gradient(90deg,transparent_0_44%,#e8e6e1_44%_56%,transparent_56%),#2a2e35]';

const TRACK_NAME_INPUT =
  'h-6 min-w-0 flex-1 rounded-md border-transparent bg-transparent px-1 text-xs font-semibold tracking-[-0.005em] text-foreground shadow-none hover:border-border focus-visible:border-[var(--line-strong)] focus-visible:bg-[#14161a] focus-visible:ring-2 focus-visible:ring-orange/25 max-[760px]:h-8 max-[760px]:text-[13px]';
const TRACK_FIELD =
  'inline-flex h-6 flex-none items-center rounded-md border border-transparent bg-transparent px-1 text-xs font-semibold tracking-[-0.005em] text-foreground hover:border-border focus-within:border-[var(--line-strong)] focus-within:bg-[#14161a] focus-within:ring-2 focus-within:ring-orange/25 max-[760px]:h-8';
const NUMBER_INPUT =
  'h-6 rounded-none border-0 bg-transparent p-0 text-left text-xs font-semibold tracking-[-0.005em] text-foreground shadow-none focus-visible:border-transparent focus-visible:ring-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

type NumberFieldProps = {
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  disabled?: boolean;
  className?: string;
  styleForText?: (text: string) => CSSProperties;
  ariaLabel: string;
  title: string;
};

/**
 * Whole-number field that lets the text be cleared or half typed (like "-" or an
 * empty field) without snapping back to the old value. A valid number is applied
 * as it is typed; an empty or invalid text is dropped on blur and the field shows
 * the current value again.
 */
function NumberField({
  value,
  min,
  max,
  onCommit,
  disabled,
  className,
  styleForText,
  ariaLabel,
  title,
}: NumberFieldProps) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(value);
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={1}
      value={shown}
      disabled={disabled}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        const parsed = Number(raw);
        if (raw.trim() !== '' && Number.isFinite(parsed)) {
          onCommit(clamp(Math.round(parsed), min, max));
        }
      }}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          setText(null);
          event.currentTarget.blur();
        }
      }}
      onBlur={() => setText(null)}
      className={cn(NUMBER_INPUT, className)}
      style={styleForText ? styleForText(shown) : undefined}
      aria-label={ariaLabel}
      title={title}
    />
  );
}

function hexToRgba(hex: string, alpha: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return `rgba(242, 92, 51, ${alpha})`;
  const value = parseInt(match[1], 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function tickStepFor(visibleDuration: number): number {
  if (visibleDuration <= 24) return 2;
  if (visibleDuration <= 70) return 5;
  if (visibleDuration <= 180) return 10;
  if (visibleDuration <= 360) return 30;
  if (visibleDuration <= 900) return 60;
  return 120;
}

/* -------------------------------------------------------------------------- */
/* Track header                                                               */
/* -------------------------------------------------------------------------- */

type PanDialProps = {
  value: number;
  disabled: boolean;
  label: string;
  onChange: (value: number) => void;
};

/** Compact pan dial. Drag up or down, use arrow keys, or double-click to center. */
function PanDial({ value, disabled, label, onChange }: PanDialProps) {
  const dragRef = useRef<{ pointerId: number; startY: number; startValue: number } | null>(null);
  const angle = value * 135;
  const setPan = (next: number) => onChange(clamp(Math.round(next * 100) / 100, -1, 1));

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || (event.button !== 0 && event.pointerType === 'mouse')) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startValue: value };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const fine = event.shiftKey ? 0.25 : 1;
    setPan(drag.startValue + ((drag.startY - event.clientY) / 80) * 2 * fine);
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') next = value + 0.05;
    else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') next = value - 0.05;
    else if (event.key === 'PageUp') next = value + 0.25;
    else if (event.key === 'PageDown') next = value - 0.25;
    else if (event.key === 'Home') next = -1;
    else if (event.key === 'End') next = 1;
    if (next === null) return;
    event.preventDefault();
    setPan(next);
  };

  return (
    <div
      className="relative size-[26px] flex-none cursor-ns-resize touch-none rounded-full border border-border bg-[radial-gradient(circle_at_50%_35%,#2c3139,#17191d_72%)] outline-none hover:border-[var(--line-strong)] focus-visible:border-[var(--line-strong)] focus-visible:shadow-[0_0_0_2px_rgba(242,107,69,0.35)] aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={value}
      aria-valuetext={formatPan(value)}
      aria-disabled={disabled}
      title={`${label} — drag up or down, use arrow keys, double-click to center`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        if (!disabled) setPan(0);
      }}
    >
      <svg className="absolute inset-0 size-full" viewBox="0 0 32 32" aria-hidden="true">
        <circle
          className="fill-none stroke-white/[0.14] [stroke-width:2.4]"
          cx="16"
          cy="16"
          r="12"
        />
        <circle
          className="fill-none stroke-orange-bright [stroke-width:2.4] [stroke-linecap:round]"
          cx="16"
          cy="16"
          r="12"
          strokeDasharray={`${Math.abs(value) * Math.PI * 12 * 0.75} ${2 * Math.PI * 12}`}
          strokeDashoffset={value < 0 ? -Math.PI * 12 * 0.375 : 0}
          transform="rotate(-45 16 16)"
        />
      </svg>
      <span
        className="pointer-events-none absolute top-1/2 left-1/2 -mt-[3.5px] -ml-px h-[7px] w-0.5 origin-center rounded-sm bg-foreground"
        aria-hidden="true"
        style={{ transform: `rotate(${angle}deg) translateY(-8px)` }}
      />
    </div>
  );
}

type TrackHeaderProps = {
  track: Track;
  index: number;
  armed: boolean;
  anySolo: boolean;
  isRecording: boolean;
  disabled: boolean;
  dragging: boolean;
  dropHint: 'before' | 'after' | null;
  canReorder: boolean;
  onArm: (trackId: string) => void;
  onUpdate: (trackId: string, patch: Partial<Track>) => void;
  onDelete: (trackId: string) => void;
  onDuplicate: (trackId: string) => void;
  onExport: (trackId: string) => void;
  onOpenEffects: (trackId: string) => void;
  onOpenAutomation: (trackId: string) => void;
  onNewBeat: (trackId: string) => void;
  onReorderStart: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onReorderKey: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
};

function TrackHeader({
  track,
  index,
  armed,
  anySolo,
  isRecording,
  disabled,
  dragging,
  dropHint,
  canReorder,
  onArm,
  onUpdate,
  onDelete,
  onDuplicate,
  onExport,
  onOpenEffects,
  onOpenAutomation,
  onNewBeat,
  onReorderStart,
  onReorderKey,
}: TrackHeaderProps) {
  const audible = !track.muted && (!anySolo || track.soloed);

  return (
    <div
      className={cn(
        'relative flex h-[var(--lane-h)] flex-col justify-between gap-1 border-b border-white/[0.07] px-2 pt-[7px] pb-1.5 transition-[background,opacity] select-none',
        armed && 'bg-gradient-to-r from-orange/15 to-white/[0.02] shadow-[inset_3px_0_0_var(--track-color)]',
        dragging && 'opacity-55',
      )}
      style={{ '--track-color': track.color } as CSSProperties}
      data-track-id={track.id}
      onClick={() => onArm(track.id)}
    >
      {dropHint ? (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 z-[4] h-[3px] rounded-full bg-orange shadow-[0_0_0_2px_rgba(242,92,51,0.25)]',
            dropHint === 'before' ? 'top-0' : 'bottom-0',
          )}
        />
      ) : null}
      <div className="flex h-6 min-w-0 items-center gap-1 max-[760px]:h-8">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="h-6 w-4 flex-none cursor-grab touch-none rounded-md p-0 text-muted-foreground select-none hover:bg-white/[0.08] hover:text-foreground active:cursor-grabbing disabled:cursor-default disabled:opacity-30 max-[760px]:h-8 max-[760px]:w-6"
          onPointerDown={onReorderStart}
          onKeyDown={onReorderKey}
          disabled={!canReorder}
          aria-label={`Reorder ${track.name.trim() || `track ${index + 1}`}. Drag, or press Up or Down arrow.`}
          title="Drag to reorder track"
        >
          <GripVertical size={14} strokeWidth={1.9} className="size-3.5" aria-hidden="true" />
        </Button>
        <span
          className="flex-none font-mono text-[8.5px] font-medium tracking-[0.02em] text-[var(--muted-2)]"
          aria-hidden="true"
        >
          {String(index + 1).padStart(2, '0')}
        </span>
        <span
          className="size-2 flex-none rounded-full bg-[var(--track-color)] shadow-[0_0_0_3px_rgba(255,255,255,0.06)]"
          aria-hidden="true"
        />
        <Input
          className={cn(TRACK_NAME_INPUT, !audible && 'opacity-55')}
          value={track.name}
          onChange={(event) => onUpdate(track.id, { name: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.blur();
            }
          }}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => {
            if (!event.currentTarget.value.trim()) {
              onUpdate(track.id, {
                name:
                  track.kind === 'drum'
                    ? `Drums ${String(index + 1).padStart(2, '0')}`
                    : `Track ${String(index + 1).padStart(2, '0')}`,
              });
            }
          }}
          maxLength={28}
          spellCheck={false}
          aria-label={`Track name for track ${index + 1}`}
        />
        <div
          className="inline-flex flex-none items-center gap-0.5"
          role="group"
          aria-label={`Mute and solo for ${track.name}`}
        >
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            className={cn(MS_BUTTON, track.muted && MS_MUTE_ON)}
            onClick={() => onUpdate(track.id, { muted: !track.muted })}
            disabled={disabled}
            aria-pressed={track.muted}
            aria-label={`Mute ${track.name}`}
            title="Mute"
          >
            M
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            className={cn(MS_BUTTON, track.soloed && MS_SOLO_ON)}
            onClick={() => onUpdate(track.id, { soloed: !track.soloed })}
            disabled={disabled}
            aria-pressed={track.soloed}
            aria-label={`Solo ${track.name}`}
            title="Solo"
          >
            S
          </Button>
        </div>
        {track.kind === 'drum' ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-6 flex-none rounded-[7px] bg-[color-mix(in_srgb,var(--track-color)_16%,transparent)] text-[var(--track-color)] hover:bg-[color-mix(in_srgb,var(--track-color)_30%,transparent)] hover:text-foreground disabled:opacity-30 max-[760px]:size-8"
            onClick={() => onNewBeat(track.id)}
            disabled={disabled || isRecording}
            aria-label={`New beat on ${track.name}`}
            title="Open the drum machine and add a beat"
          >
            <Drum size={13} strokeWidth={1.8} className="size-[13px]" aria-hidden="true" />
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-6 flex-none rounded-[7px] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground data-[state=open]:bg-white/[0.08] data-[state=open]:text-foreground disabled:opacity-30 max-[760px]:size-8"
              disabled={disabled}
              aria-label={`Track options for ${track.name}`}
              title="Track options"
            >
              <EllipsisVertical
                size={14}
                strokeWidth={1.9}
                className="size-3.5"
                aria-hidden="true"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={4}
            aria-label={`Options for ${track.name}`}
            className={cn(MENU_CONTENT, 'min-w-[168px]')}
          >
            <DropdownMenuItem
              className={MENU_ITEM}
              onSelect={() => onOpenEffects(track.id)}
              disabled={disabled}
            >
              <SlidersHorizontal size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
              <span>
                Effects{(track.inserts?.length ?? 0) > 0 ? ` (${track.inserts.length})` : ''}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className={MENU_ITEM}
              onSelect={() => onOpenAutomation(track.id)}
              disabled={disabled}
            >
              <Activity size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
              <span>
                Automation{(track.automation?.length ?? 0) > 0 ? ` (${track.automation?.length})` : ''}
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className={MENU_ITEM}
              onSelect={() => onExport(track.id)}
              disabled={track.clips.length === 0 || isRecording}
              title={
                track.clips.length === 0
                  ? 'Add audio to this track first'
                  : 'Export this track as a WAV'
              }
            >
              <Download size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
              <span>Export track</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className={MENU_ITEM}
              onSelect={() => onDuplicate(track.id)}
              disabled={isRecording}
            >
              <Copy size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
              <span>Duplicate</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className={cn(MENU_ITEM, MENU_DANGER)}
              onSelect={() => onDelete(track.id)}
              disabled={isRecording}
            >
              <Trash2 size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
              <span>Delete</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-0.5 flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <span className="flex-none font-mono text-[7.5px] font-medium tracking-[0.06em] text-muted-foreground uppercase">
            Vol
          </span>
          <Slider
            min={0}
            max={1.5}
            step={0.01}
            value={[track.volume]}
            onValueChange={(values) =>
              onUpdate(track.id, { volume: values[0] ?? track.volume })
            }
            disabled={disabled}
            aria-label={`Volume slider for ${track.name}`}
            className={HORIZONTAL_SLIDER}
          />
          <label className={TRACK_FIELD}>
            <NumberField
              value={Math.round(track.volume * 100)}
              min={0}
              max={150}
              onCommit={(next) => onUpdate(track.id, { volume: clamp(next / 100, 0, 1.5) })}
              disabled={disabled}
              className="w-[28px]"
              ariaLabel={`Volume percent for ${track.name}`}
              title="Volume percent, from 0 to 150"
            />
            <span className="text-[9px] font-medium text-muted-foreground">%</span>
          </label>
        </div>
        <div className="flex flex-none items-center gap-[3px]">
          <span className="flex-none font-mono text-[7.5px] font-medium tracking-[0.06em] text-muted-foreground uppercase">
            Pan
          </span>
          <PanDial
            value={track.pan}
            disabled={disabled}
            label={`Pan dial for ${track.name}`}
            onChange={(pan) => onUpdate(track.id, { pan })}
          />
          <label className={TRACK_FIELD}>
            <NumberField
              value={Math.round(track.pan * 100)}
              min={-100}
              max={100}
              onCommit={(next) => onUpdate(track.id, { pan: clamp(next / 100, -1, 1) })}
              disabled={disabled}
              styleForText={(text) => ({ width: `${Math.max(2, text.length)}ch` })}
              ariaLabel={`Pan for ${track.name}, minus 100 is full left and 100 is full right`}
              title={`Pan: ${formatPan(track.pan)}. Enter -100 for full left, 0 for center, 100 for full right.`}
            />
          </label>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Clip                                                                       */
/* -------------------------------------------------------------------------- */

type ClipViewProps = {
  clip: AudioClip;
  track: Track;
  selected: boolean;
  audible: boolean;
  visibleDuration: number;
  disabled: boolean;
  onSelect: () => void;
  onMove: (start: number) => void;
  onTrim: (patch: { start: number; offset: number; duration: number }) => void;
  resolveDropTrack: (clientY: number) => { trackId: string; lane: HTMLElement } | null;
  onDropOnTrack: (toTrackId: string, start: number) => void;
  onOpenDrum?: () => void;
  onOpenMenu: (clientX: number, clientY: number) => void;
};

function ClipView({
  clip,
  track,
  selected,
  audible,
  visibleDuration,
  disabled,
  onSelect,
  onMove,
  onTrim,
  resolveDropTrack,
  onDropOnTrack,
  onOpenDrum,
  onOpenMenu,
}: ClipViewProps) {
  const clipRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const longPressRef = useRef<number | null>(null);

  const clearLongPress = () => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  useEffect(() => clearLongPress, []);
  const sourceSeconds = clip.sampleRate > 0 ? clip.data.length / clip.sampleRate : 0;
  const joinedBefore = Boolean(
    clip.drum &&
      track.clips.some(
        (other) =>
          other.id !== clip.id &&
          other.drum &&
          Math.abs(other.start + other.duration - clip.start) <= 0.002,
      ),
  );
  // Beats trim on their step grid and stop at the end of the pattern. The
  // ring-out tail past the pattern is automatic.
  const trimSnap = clip.drum ? drumStepSeconds(clip.drum) : TRIM_SNAP;
  const minClip = clip.drum ? Math.min(MIN_CLIP, trimSnap) : MIN_CLIP;
  const maxSpan = clip.drum
    ? Math.max(minClip, drumPatternDuration(clip.drum) - clip.offset)
    : Math.max(minClip, sourceSeconds - clip.offset);
  const peaks = useMemo(
    () => clipPeakBuckets(clip.peaks, sourceSeconds, clip.offset, clip.duration, 46),
    [clip.peaks, sourceSeconds, clip.offset, clip.duration],
  );

  const left = `${clamp(clip.start / visibleDuration, 0, 1) * 100}%`;
  const width = `${Math.max(0.35, clamp(clip.duration / visibleDuration, 0, 1) * 100)}%`;

  const beginDrag = (event: ReactPointerEvent<HTMLElement>, mode: DragMode) => {
    event.stopPropagation();
    if (event.button !== 0 || disabled) {
      if (event.button === 0) onSelect();
      return;
    }
    onSelect();
    const el = clipRef.current;
    const lane = el?.closest<HTMLElement>('[data-lane]');
    if (!el || !lane) return;
    const rect = lane.getBoundingClientRect();
    if (rect.width <= 0) return;
    if (mode === 'move') lane.dataset.clipDragging = 'true';
    dragRef.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      pxPerSec: rect.width / visibleDuration,
      origStart: clip.start,
      origOffset: clip.offset,
      origDuration: clip.duration,
      lastStart: clip.start,
      lastOffset: clip.offset,
      lastDuration: clip.duration,
      targetTrackId: null,
      targetLane: null,
      originLane: lane,
      moved: false,
      el,
    };
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events may not have an active pointer to capture.
    }
    if (event.pointerType === 'touch') {
      const { clientX, clientY, pointerId } = event;
      longPressRef.current = window.setTimeout(() => {
        longPressRef.current = null;
        const current = dragRef.current;
        if (!current || current.moved || current.pointerId !== pointerId) return;
        dragRef.current = null;
        delete current.originLane.dataset.clipDragging;
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          // Pointer capture may already be released.
        }
        onOpenMenu(clientX, clientY);
      }, 520);
    }
    event.preventDefault();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    clearLongPress();
    const dxSeconds = dx / drag.pxPerSec;

    if (drag.mode === 'move') {
      const maxStart = Math.max(0, visibleDuration - drag.origDuration);
      const rawStart = drag.origStart + dxSeconds;
      const snapped = clip.drum
        ? snapDrumStart(clip.drum, rawStart)
        : roundTo(Math.round(rawStart / MOVE_SNAP) * MOVE_SNAP, 3);
      drag.lastStart = clamp(snapped, 0, maxStart);
      drag.el.style.transform = `translate(${(drag.lastStart - drag.origStart) * drag.pxPerSec}px, ${dy}px)`;
      const hit = resolveDropTrack(event.clientY);
      const nextTrackId = hit && hit.trackId !== track.id ? hit.trackId : null;
      const nextLane = nextTrackId ? hit?.lane ?? null : null;
      if (nextLane !== drag.targetLane) {
        if (drag.targetLane) delete drag.targetLane.dataset.clipTarget;
        if (nextLane) nextLane.dataset.clipTarget = 'true';
        drag.targetLane = nextLane;
        drag.targetTrackId = nextTrackId;
      }
      return;
    }

    if (drag.mode === 'trim-left') {
      const minStart = Math.max(0, drag.origStart - drag.origOffset);
      const maxStart = drag.origStart + drag.origDuration - minClip;
      const desiredStart = roundTo(
        Math.round((drag.origStart + dxSeconds) / trimSnap) * trimSnap,
        3,
      );
      const newStart = clamp(desiredStart, minStart, maxStart);
      const delta = newStart - drag.origStart;
      drag.lastStart = newStart;
      drag.lastOffset = roundTo(drag.origOffset + delta, 3);
      drag.lastDuration = roundTo(drag.origDuration - delta, 3);
      drag.el.style.left = `${clamp(drag.lastStart / visibleDuration, 0, 1) * 100}%`;
      drag.el.style.width = `${Math.max(0.35, clamp(drag.lastDuration / visibleDuration, 0, 1) * 100)}%`;
      return;
    }

    const minEnd = drag.origStart + minClip;
    const maxEnd = Math.min(visibleDuration, drag.origStart + maxSpan);
    const desiredEnd = roundTo(
      Math.round((drag.origStart + drag.origDuration + dxSeconds) / trimSnap) * trimSnap,
      3,
    );
    const newEnd = clamp(desiredEnd, minEnd, Math.max(minEnd, maxEnd));
    drag.lastDuration = roundTo(newEnd - drag.origStart, 3);
    drag.el.style.width = `${Math.max(0.35, clamp(drag.lastDuration / visibleDuration, 0, 1) * 100)}%`;
  };

  const resetDragStyles = (drag: DragState) => {
    drag.el.style.transform = '';
    drag.el.style.left = left;
    drag.el.style.width = width;
    delete drag.originLane.dataset.clipDragging;
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    clearLongPress();
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    dragRef.current = null;
    try {
      drag.el.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
    if (!drag.moved) {
      resetDragStyles(drag);
      return;
    }
    if (drag.mode === 'move') {
      if (drag.targetLane) delete drag.targetLane.dataset.clipTarget;
      delete drag.originLane.dataset.clipDragging;
      const targetTrackId = drag.targetTrackId;
      drag.targetTrackId = null;
      drag.targetLane = null;
      drag.el.style.transform = '';
      drag.el.style.left = `${clamp(drag.lastStart / visibleDuration, 0, 1) * 100}%`;
      if (targetTrackId) {
        onDropOnTrack(targetTrackId, drag.lastStart);
        return;
      }
      if (Math.abs(drag.lastStart - drag.origStart) > 0.001) onMove(drag.lastStart);
      return;
    }
    resetDragStyles(drag);
    if (drag.mode === 'trim-left') {
      if (Math.abs(drag.lastStart - drag.origStart) > 0.001) {
        onTrim({ start: drag.lastStart, offset: drag.lastOffset, duration: drag.lastDuration });
      }
    } else if (Math.abs(drag.lastDuration - drag.origDuration) > 0.001) {
      onTrim({ start: drag.origStart, offset: drag.origOffset, duration: drag.lastDuration });
    }
  };

  const cancelDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    clearLongPress();
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.targetLane) delete drag.targetLane.dataset.clipTarget;
    delete drag.originLane.dataset.clipDragging;
    drag.el.style.transform = '';
    drag.el.style.left = left;
    drag.el.style.width = width;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onSelect();
    }
  };

  const gainLabel = Math.abs(clip.gainDb) >= 0.05 ? formatSigned(clip.gainDb, 1, ' dB') : '';
  const handleBase =
    'absolute inset-y-0 z-[3] w-[7px] cursor-ew-resize opacity-0 pointer-events-none transition-opacity duration-150 after:absolute after:top-1/2 after:left-[40%] after:h-[18px] after:w-0.5 after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-white/55 after:content-[""]';

  return (
    <div
      ref={clipRef}
      className={cn(
        'group absolute inset-y-[9px] z-[2] flex min-w-[6px] cursor-grab touch-none flex-col overflow-hidden rounded-[10px] border border-solid shadow-[0_1px_0_rgba(255,255,255,0.12)_inset,0_7px_14px_-12px_rgba(0,0,0,0.85)] transition-[box-shadow,opacity] select-none [container-type:inline-size] [background-image:linear-gradient(180deg,rgba(255,255,255,0.08),rgba(0,0,0,0.16))] before:absolute before:inset-y-0 before:left-0 before:z-[1] before:w-[3px] before:bg-[var(--clip-color)] hover:z-[4] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orange',
        selected &&
          'z-[6] shadow-[0_12px_22px_-14px_rgba(0,0,0,0.7)] outline-2 outline-[#f1eee8] outline-offset-1',
        disabled && 'cursor-default',
        !audible && !selected && 'opacity-[0.48]',
      )}
      style={
        {
          left,
          width,
          backgroundColor: hexToRgba(track.color, 0.15),
          borderColor: hexToRgba(track.color, 0.48),
          '--clip-color': track.color,
        } as CSSProperties
      }
      data-clip-id={clip.id}
      data-track-id={track.id}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${clip.name || 'Clip'} on ${track.name}. Starts at ${formatClock(clip.start, true)}, ${clip.duration.toFixed(1)} seconds long.`}
      onPointerDown={(event) => beginDrag(event, 'move')}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={cancelDrag}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        clearLongPress();
        onSelect();
        onOpenMenu(event.clientX, event.clientY);
      }}
      onDoubleClick={(event) => {
        if (!clip.drum || disabled) return;
        event.stopPropagation();
        onOpenDrum?.();
      }}
      onKeyDown={onKeyDown}
    >
      <div
        className={cn(
          'pointer-events-none relative z-[1] flex min-h-[19px] flex-none items-center justify-between gap-1.5 bg-[rgba(10,11,14,0.4)] py-px text-[10px] leading-[1.2] font-semibold text-[#f3f0ea] @max-[46px]:hidden',
          selected ? 'px-[11px]' : 'pr-2 pl-[9px]',
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1 overflow-hidden">
          {clip.drum ? (
            <Drum
              size={10}
              strokeWidth={2}
              className="size-2.5 flex-none opacity-85"
              aria-hidden="true"
            />
          ) : null}
          <span className="truncate">{clip.name.trim() || 'Clip'}</span>
        </span>
        {gainLabel ? (
          <span className="flex-none font-mono text-[8px] font-medium text-white/70 @max-[78px]:hidden">
            {gainLabel}
          </span>
        ) : null}
      </div>
      <div className="pointer-events-none relative z-[1] min-h-0 flex-1 px-[5px] pt-px pb-1 text-[var(--clip-color)] brightness-[1.22] saturate-[1.05] @max-[46px]:px-1 @max-[46px]:py-[3px] [&>svg]:size-full [&>svg]:overflow-visible">
        <MiniWave peaks={peaks} color={track.color} />
      </div>
      {!joinedBefore ? (
        <span
          className={cn(
            handleBase,
            'left-0 z-[4]',
            selected && 'pointer-events-auto opacity-100',
            !selected && 'group-hover:opacity-100',
            disabled && 'hidden',
          )}
          aria-hidden="true"
          onPointerDown={(event) => beginDrag(event, 'trim-left')}
        />
      ) : null}
      <span
        className={cn(
          handleBase,
          'right-0 after:left-[60%]',
          selected && 'pointer-events-auto opacity-100',
          !selected && 'group-hover:opacity-100',
          disabled && 'hidden',
        )}
        aria-hidden="true"
        onPointerDown={(event) => beginDrag(event, 'trim-right')}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Playhead                                                                   */
/* -------------------------------------------------------------------------- */

function TimelinePlayhead({ engine, visibleDuration }: { engine: StudioEngine; visibleDuration: number }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const el = ref.current;
      if (el) {
        const pct = clamp(engine.getPosition() / Math.max(0.001, visibleDuration), 0, 1) * 100;
        el.style.left = `${pct}%`;
      }
      frame = window.requestAnimationFrame(tick);
    };
    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [engine, visibleDuration]);

  return (
    <div
      className="pointer-events-none absolute -top-[var(--ruler-h)] bottom-0 left-0 z-[7] -ml-[0.75px] w-[1.5px] bg-[#ff7a52] shadow-[0_0_0_1px_rgba(0,0,0,0.35)] will-change-[left] before:absolute before:top-0 before:left-1/2 before:mt-[5px] before:size-[9px] before:-translate-x-1/2 before:rotate-45 before:rounded-[2px] before:bg-[#ff7a52] before:shadow-[0_0_0_1.5px_rgba(0,0,0,0.45)] before:content-['']"
      ref={ref}
      aria-hidden="true"
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Track levels                                                               */
/* -------------------------------------------------------------------------- */

function VerticalMeter({ getLevel, ariaLabel }: { getLevel: () => number; ariaLabel: string }) {
  const fillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    let smoothed = 0;
    const tick = () => {
      const linear = Math.max(0, getLevel());
      const db = linear > 0 ? 20 * Math.log10(linear) : -60;
      const normalized = clamp((db + 54) / 54, 0, 1);
      smoothed += (normalized - smoothed) * (normalized > smoothed ? 0.55 : 0.08);
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleY(${Math.max(0.012, smoothed).toFixed(4)})`;
      }
      frame = window.requestAnimationFrame(tick);
    };
    tick();
    return () => window.cancelAnimationFrame(frame);
  }, [getLevel]);

  return (
    <div
      className="relative h-[108px] w-2 flex-none overflow-hidden rounded-full bg-white/10 [-webkit-mask-image:repeating-linear-gradient(0deg,#000_0_5px,transparent_5px_8px)] [mask-image:repeating-linear-gradient(0deg,#000_0_5px,transparent_5px_8px)]"
      role="meter"
      aria-label={ariaLabel}
      aria-valuemin={-54}
      aria-valuemax={0}
    >
      <div
        className="absolute inset-0 origin-bottom rounded-full bg-[linear-gradient(0deg,#407e67_0%,#6d9d6f_46%,#d9a441_74%,#f25c33_90%,#ff8f68_100%)] will-change-transform"
        ref={fillRef}
      />
    </div>
  );
}

type TrackLevelStripProps = {
  engine: StudioEngine;
  track: Track;
  index: number;
  armed: boolean;
  audible: boolean;
  disabled: boolean;
  onUpdate: (trackId: string, patch: Partial<Track>) => void;
};

function TrackLevelStrip({ engine, track, index, armed, audible, disabled, onUpdate }: TrackLevelStripProps) {
  const getLevel = useCallback(() => engine.getTrackLevel(track.id), [engine, track.id]);
  const dbLabel = track.volume <= 0.0005 ? '−∞ dB' : formatSigned(gainToDb(track.volume), 1, ' dB');
  const name = track.name.trim() || `Track ${String(index + 1).padStart(2, '0')}`;

  return (
    <div
      className={cn(
        'relative flex w-[116px] flex-none flex-col gap-[7px] rounded-md border border-border bg-[linear-gradient(180deg,#24282f,#1e2127)] px-2 pt-2.5 pb-2 shadow-[inset_0_3px_0_var(--track-color)] transition-[opacity,border-color]',
        armed && 'border-[var(--line-strong)] bg-[linear-gradient(180deg,#292d35,#22262c)]',
      )}
      style={{ '--track-color': track.color } as CSSProperties}
      data-track-id={track.id}
    >
      <div className="flex min-w-0 items-center gap-1">
        {track.kind === 'drum' ? (
          <Drum
            size={11}
            strokeWidth={2}
            className="size-[11px] flex-none text-[var(--track-color)]"
            aria-hidden="true"
          />
        ) : (
          <span
            className="size-1.5 flex-none rounded-full bg-[var(--track-color)]"
            aria-hidden="true"
          />
        )}
        <span
          className="flex-none font-mono text-[8px] font-medium tracking-[0.02em] text-muted-foreground"
          aria-hidden="true"
        >
          {String(index + 1).padStart(2, '0')}
        </span>
        <span
          className={cn(
            'min-w-0 truncate text-[10.5px] leading-[1.2] font-semibold text-foreground',
            !audible && 'opacity-50',
          )}
          title={name}
        >
          {name}
        </span>
      </div>
      <div className="flex items-center justify-center gap-2 py-0.5">
        <div className={cn('relative h-[108px] w-[34px] flex-none', !audible && 'opacity-50')}>
          <Slider
            orientation="vertical"
            min={0}
            max={1.5}
            step={0.01}
            value={[track.volume]}
            onValueChange={(values) =>
              onUpdate(track.id, { volume: values[0] ?? track.volume })
            }
            disabled={disabled}
            aria-label={`Level for ${name}`}
            title={`${name} · ${dbLabel}`}
            className={VERTICAL_SLIDER}
          />
        </div>
        <VerticalMeter getLevel={getLevel} ariaLabel={`${name} output level`} />
      </div>
      <span
        className={cn(
          'text-center font-mono text-[8.5px] whitespace-nowrap text-muted-foreground tabular-nums transition-opacity',
          !audible && 'opacity-50',
        )}
      >
        {dbLabel}
      </span>
      <div className="flex justify-center gap-[5px]">
        <Button
          type="button"
          variant="outline"
          size="icon-xs"
          className={cn(MS_BUTTON, 'size-6 rounded-[7px] text-[8.5px]', track.muted && MS_MUTE_ON)}
          onClick={() => onUpdate(track.id, { muted: !track.muted })}
          aria-pressed={track.muted}
          aria-label={`Mute ${name}`}
          title="Mute"
        >
          M
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-xs"
          className={cn(MS_BUTTON, 'size-6 rounded-[7px] text-[8.5px]', track.soloed && MS_SOLO_ON)}
          onClick={() => onUpdate(track.id, { soloed: !track.soloed })}
          aria-pressed={track.soloed}
          aria-label={`Solo ${name}`}
          title="Solo"
        >
          S
        </Button>
      </div>
    </div>
  );
}

type TrackLevelsProps = {
  engine: StudioEngine;
  tracks: Track[];
  armedTrackId: string | null;
  anySolo: boolean;
  disabled: boolean;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
};

function TrackLevels({ engine, tracks, armedTrackId, anySolo, disabled, onUpdateTrack }: TrackLevelsProps) {
  return (
    <div
      className="mt-2 rounded-lg border border-border bg-[#1b1e23] p-2 max-[760px]:hidden"
      aria-label="Track levels"
    >
      {tracks.length === 0 ? (
        <span className="block px-0.5 py-1.5 text-[11px] text-[var(--muted-2)]">
          Add a track to see its level.
        </span>
      ) : (
        <div className="flex items-stretch gap-2 overflow-x-auto pb-[3px] [scrollbar-width:thin]">
          {tracks.map((track, index) => (
            <TrackLevelStrip
              key={track.id}
              engine={engine}
              track={track}
              index={index}
              armed={track.id === armedTrackId}
              audible={!track.muted && (!anySolo || track.soloed)}
              disabled={disabled}
              onUpdate={onUpdateTrack}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Arrangement                                                                */
/* -------------------------------------------------------------------------- */

export function Arrangement({
  engine,
  tracks,
  visibleDuration,
  armedTrackId,
  selectedClip,
  isRecording,
  transportBusy,
  position,
  recordStartOffset,
  recordingElapsed,
  importing,
  disabled,
  loopRange,
  loopEnabled,
  hasClipboard,
  tempo,
  timeSignature,
  timelineMode,
  onTimelineModeChange,
  onLoopRangeChange,
  onAddTrack,
  onAddDrumTrack,
  onOpenDrumEditor,
  onImportClick,
  onSeek,
  onSelectClip,
  onSelectTrack,
  onUpdateTrack,
  onDeleteTrack,
  onDuplicateTrack,
  onReorderTrack,
  onExportTrack,
  onOpenEffects,
  onOpenAutomation,
  onMoveClip,
  onTrimClip,
  onUpdateClip,
  onMoveClipToTrack,
  onDeleteClip,
  onDuplicateClip,
  onSplitClip,
  onCopyClip,
  onPasteClip,
}: ArrangementProps) {
  const anySolo = useMemo(() => tracks.some((track) => track.soloed), [tracks]);
  const tickStep = tickStepFor(visibleDuration);
  const ticks = useMemo(() => {
    const list: Array<{ time: number; label: string }> = [];
    if (timelineMode === 'time') {
      for (let t = 0; t < visibleDuration - 0.001; t += tickStep) {
        list.push({ time: t, label: formatClock(t) });
      }
      return list;
    }
    const [rawNum, rawDen] = timeSignature.split('/').map(Number);
    const numerator = rawNum > 0 ? rawNum : 4;
    const denominator = rawDen > 0 ? rawDen : 4;
    const beatSeconds = (60 / Math.max(20, tempo)) * (4 / denominator);
    const barSeconds = beatSeconds * numerator;
    const beatsVisible = visibleDuration / beatSeconds;
    const barsVisible = visibleDuration / barSeconds;
    if (beatsVisible <= 24) {
      for (let i = 0; i < 200; i += 1) {
        const time = i * beatSeconds;
        if (time >= visibleDuration - 0.001) break;
        const bar = Math.floor(i / numerator) + 1;
        const beat = (i % numerator) + 1;
        list.push({ time, label: `${bar}.${beat}` });
      }
      return list;
    }
    const barStep = Math.max(1, Math.ceil(barsVisible / 16));
    for (let i = 0; i < 200; i += 1) {
      const barIndex = i * barStep;
      const time = barIndex * barSeconds;
      if (time >= visibleDuration - 0.001) break;
      list.push({ time, label: String(barIndex + 1) });
    }
    return list;
  }, [visibleDuration, tickStep, timelineMode, tempo, timeSignature]);

  const gridStep = `${(tickStep / visibleDuration) * 100}%`;
  const [draftRange, setDraftRange] = useState<LoopRange | null>(null);
  const draftRangeRef = useRef<LoopRange | null>(null);
  const rangeDragRef = useRef<RangeDrag | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const headerListRef = useRef<HTMLDivElement | null>(null);
  const trackDragRef = useRef<{ pointerId: number; trackId: string } | null>(null);
  const [draggingTrackId, setDraggingTrackId] = useState<string | null>(null);
  const [trackDropIndex, setTrackDropIndex] = useState<number | null>(null);
  const canReorderTracks = !disabled && !isRecording && !transportBusy;
  const shownLoopRange = draftRange ?? loopRange;
  const loopDraft = Boolean(draftRange);
  const loopOff = !draftRange && !loopEnabled;
  const [clipMenu, setClipMenu] = useState<{
    x: number;
    y: number;
    trackId: string;
    clipId: string;
  } | null>(null);
  const [timelineMenu, setTimelineMenu] = useState<{ x: number; y: number } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{
    trackId: string;
    clipId: string;
    value: string;
  } | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!renameTarget) return;
    const focus = () => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    };
    focus();
    const frame = window.requestAnimationFrame(focus);
    return () => window.cancelAnimationFrame(frame);
  }, [renameTarget]);

  const commitRename = () => {
    if (!renameTarget) return;
    const name = renameTarget.value.trim() || 'Untitled clip';
    onUpdateClip(renameTarget.trackId, renameTarget.clipId, { name });
    onSelectClip({ trackId: renameTarget.trackId, clipId: renameTarget.clipId });
    setRenameTarget(null);
  };

  const menuClip = clipMenu
    ? tracks.find((track) => track.id === clipMenu.trackId)?.clips.find((clip) => clip.id === clipMenu.clipId) ?? null
    : null;

  const updateDraftRange = (range: LoopRange | null) => {
    draftRangeRef.current = range;
    setDraftRange(range);
  };

  const seekFromPointer = (event: ReactPointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = ((event.clientX - rect.left) / rect.width) * visibleDuration;
    onSeek(clamp(raw, 0, Math.max(0, visibleDuration - 0.02)));
  };

  const rulerTime = (element: HTMLElement | null, clientX: number): number => {
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return clamp(((clientX - rect.left) / rect.width) * visibleDuration, 0, visibleDuration);
  };

  const captureRangePointer = (element: HTMLElement, pointerId: number) => {
    try {
      element.setPointerCapture(pointerId);
    } catch {
      // Pointer capture can fail if the pointer is already gone.
    }
  };

  const handleRulerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isRecording || transportBusy || disabled) return;
    if (event.target !== event.currentTarget) return;
    onSelectClip(null);
    rangeDragRef.current = {
      mode: 'select',
      pointerId: event.pointerId,
      anchor: rulerTime(rulerRef.current, event.clientX),
      startX: event.clientX,
      original: null,
      moved: false,
      captureEl: event.currentTarget,
    };
    captureRangePointer(event.currentTarget, event.pointerId);
  };

  const handleLoopBandPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isRecording || transportBusy || disabled || !shownLoopRange) return;
    event.stopPropagation();
    onSelectClip(null);
    rangeDragRef.current = {
      mode: 'move',
      pointerId: event.pointerId,
      anchor: rulerTime(rulerRef.current, event.clientX),
      startX: event.clientX,
      original: { ...shownLoopRange },
      moved: false,
      captureEl: event.currentTarget,
    };
    captureRangePointer(event.currentTarget, event.pointerId);
  };

  const handleLoopHandlePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    edge: 'start' | 'end',
  ) => {
    event.stopPropagation();
    if (event.button !== 0 || isRecording || transportBusy || disabled || !shownLoopRange) return;
    onSelectClip(null);
    rangeDragRef.current = {
      mode: edge === 'start' ? 'resize-start' : 'resize-end',
      pointerId: event.pointerId,
      anchor: rulerTime(rulerRef.current, event.clientX),
      startX: event.clientX,
      original: { ...shownLoopRange },
      moved: false,
      captureEl: event.currentTarget,
    };
    captureRangePointer(event.currentTarget, event.pointerId);
  };

  const handleRulerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = rangeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.abs(event.clientX - drag.startX) < RANGE_DRAG_PX) return;
    drag.moved = true;
    const current = rulerTime(rulerRef.current, event.clientX);
    if (drag.mode === 'select') {
      updateDraftRange({
        start: roundTo(Math.min(drag.anchor, current), 2),
        end: roundTo(Math.max(drag.anchor, current), 2),
      });
      return;
    }
    if (!drag.original) return;
    if (drag.mode === 'move') {
      const rect = rulerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const length = drag.original.end - drag.original.start;
      const delta = ((event.clientX - drag.startX) / rect.width) * visibleDuration;
      const maxStart = Math.max(0, visibleDuration - length);
      const start = clamp(roundTo(drag.original.start + delta, 3), 0, maxStart);
      updateDraftRange({ start, end: roundTo(start + length, 3) });
      return;
    }
    if (drag.mode === 'resize-start') {
      updateDraftRange({
        start: clamp(roundTo(current, 2), 0, drag.original.end - MIN_LOOP),
        end: drag.original.end,
      });
      return;
    }
    updateDraftRange({
      start: drag.original.start,
      end: clamp(roundTo(current, 2), drag.original.start + MIN_LOOP, visibleDuration),
    });
  };

  const finishRulerPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = rangeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    rangeDragRef.current = null;
    try {
      if (drag.captureEl.hasPointerCapture(event.pointerId)) {
        drag.captureEl.releasePointerCapture(event.pointerId);
      }
    } catch {
      // The pointer capture may already be released.
    }
    const draft = draftRangeRef.current;
    updateDraftRange(null);
    if (cancelled) return;

    if (drag.mode === 'select') {
      const current = rulerTime(rulerRef.current, event.clientX);
      if (drag.moved && draft && draft.end - draft.start >= MIN_LOOP) {
        onLoopRangeChange(draft);
        return;
      }
      onSeek(clamp(current, 0, Math.max(0, visibleDuration - 0.02)));
      return;
    }
    if (drag.moved) {
      if (draft) onLoopRangeChange(draft);
      return;
    }
    if (drag.mode === 'move') {
      onSeek(clamp(drag.anchor, 0, Math.max(0, visibleDuration - 0.02)));
    }
  };

  const nudgeLoopEdge = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    edge: 'start' | 'end',
  ) => {
    if (disabled || isRecording || transportBusy || !shownLoopRange) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 0.1;
    const delta = event.key === 'ArrowLeft' ? -step : step;
    if (edge === 'start') {
      onLoopRangeChange({
        start: clamp(roundTo(shownLoopRange.start + delta, 2), 0, shownLoopRange.end - MIN_LOOP),
        end: shownLoopRange.end,
      });
      return;
    }
    onLoopRangeChange({
      start: shownLoopRange.start,
      end: clamp(
        roundTo(shownLoopRange.end + delta, 2),
        shownLoopRange.start + MIN_LOOP,
        visibleDuration,
      ),
    });
  };

  const trackDropIndexAt = useCallback((clientY: number): number => {
    const headers = headerListRef.current?.querySelectorAll<HTMLElement>('[data-track-id]');
    if (!headers || headers.length === 0) return 0;
    for (let i = 0; i < headers.length; i += 1) {
      const rect = headers[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return headers.length;
  }, []);

  const cancelTrackDrag = useCallback(() => {
    trackDragRef.current = null;
    setDraggingTrackId(null);
    setTrackDropIndex(null);
  }, []);

  useEffect(() => {
    if (!draggingTrackId) return;
    const onMove = (event: PointerEvent) => {
      const drag = trackDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      setTrackDropIndex(trackDropIndexAt(event.clientY));
    };
    const finish = (event: PointerEvent) => {
      const drag = trackDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      trackDragRef.current = null;
      setDraggingTrackId(null);
      setTrackDropIndex(null);
      if (event.type === 'pointercancel') return;
      const fromIndex = tracks.findIndex((track) => track.id === drag.trackId);
      if (fromIndex < 0) return;
      const slot = trackDropIndexAt(event.clientY);
      const toIndex = clamp(slot > fromIndex ? slot - 1 : slot, 0, tracks.length - 1);
      if (toIndex !== fromIndex) onReorderTrack(drag.trackId, toIndex);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancelTrackDrag();
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cancelTrackDrag, draggingTrackId, onReorderTrack, trackDropIndexAt, tracks]);

  const handleTrackReorderStart = (
    event: ReactPointerEvent<HTMLButtonElement>,
    trackId: string,
  ) => {
    if (event.button !== 0 || !canReorderTracks) return;
    event.preventDefault();
    event.stopPropagation();
    trackDragRef.current = { pointerId: event.pointerId, trackId };
    setDraggingTrackId(trackId);
    const index = tracks.findIndex((track) => track.id === trackId);
    setTrackDropIndex(index >= 0 ? index : null);
  };

  const handleTrackReorderKey = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    trackId: string,
  ) => {
    if (!canReorderTracks) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const fromIndex = tracks.findIndex((track) => track.id === trackId);
    if (fromIndex < 0) return;
    const toIndex = fromIndex + (event.key === 'ArrowUp' ? -1 : 1);
    if (toIndex < 0 || toIndex >= tracks.length) return;
    onReorderTrack(trackId, toIndex);
  };

  const resolveDropTrack = useCallback(
    (clientY: number, clip: AudioClip): { trackId: string; lane: HTMLElement } | null => {
      const lanes = lanesRef.current?.querySelectorAll<HTMLElement>('[data-lane]');
      if (!lanes) return null;
      for (const lane of lanes) {
        const rect = lane.getBoundingClientRect();
        if (clientY < rect.top || clientY > rect.bottom) continue;
        const trackId = lane.dataset.trackId;
        const target = tracks.find((item) => item.id === trackId);
        if (!target || !trackId) return null;
        if (clip.drum && target.kind !== 'drum') return null;
        return { trackId, lane };
      }
      return null;
    },
    [tracks],
  );

  const handleLanePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.button !== 0) return;
    if (isRecording || transportBusy) return;
    onSelectClip(null);
    seekFromPointer(event);
  };

  const recordingGhostWidth = Math.max(
    0,
    Math.min(recordingElapsed, visibleDuration - recordStartOffset),
  );

  const draggedTrackIndex = draggingTrackId
    ? tracks.findIndex((track) => track.id === draggingTrackId)
    : -1;
  const showTrackDrop =
    draggingTrackId !== null &&
    trackDropIndex !== null &&
    trackDropIndex !== draggedTrackIndex &&
    trackDropIndex !== draggedTrackIndex + 1;
  const dropHintFor = (index: number): 'before' | 'after' | null => {
    if (!showTrackDrop) return null;
    if (trackDropIndex === index) return 'before';
    if (trackDropIndex === tracks.length && index === tracks.length - 1) return 'after';
    return null;
  };

  const loopHandleClass =
    'absolute inset-y-0 z-[2] w-2 cursor-ew-resize touch-none border-0 bg-transparent p-0 outline-none after:absolute after:top-1/2 after:left-1/2 after:h-3.5 after:w-[3px] after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:shadow-[0_0_0_1px_rgba(22,24,28,0.8)] after:transition-transform after:content-[""] hover:after:scale-y-115 focus-visible:after:scale-y-115';

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col rounded-lg border border-border bg-[#14161a] p-2"
      aria-label="Arrangement"
      data-armed-track={armedTrackId ?? ''}
    >
      <div className="min-h-0 flex-1 overflow-auto pb-1 [scrollbar-width:thin]">
        <div className="flex min-w-[660px] overflow-hidden rounded-md border border-border bg-[#16181c] [--lane-h:96px] [--ruler-h:28px]">
          <div
            className="w-[332px] flex-none border-r border-border bg-[#1c1f24] max-[760px]:w-[288px] max-[560px]:w-[280px]"
            ref={headerListRef}
          >
            <div className="flex h-[var(--ruler-h)] items-center border-b border-border bg-[#1a1d22] px-1.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 justify-start gap-[5px] rounded-[5px] border-[rgba(242,107,69,0.38)] bg-orange/[0.14] px-[7px] text-[10.5px] font-semibold tracking-[0.01em] text-[#ffd0bf] shadow-none hover:border-[rgba(242,107,69,0.65)] hover:bg-orange/[0.24] hover:text-[#ffe4d9] disabled:opacity-50 max-[760px]:h-7"
                    disabled={disabled || isRecording || importing}
                    title="Add a track"
                  >
                    {importing ? (
                      <LoaderCircle size={13} className="size-[13px] animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus size={14} strokeWidth={2.2} className="size-3.5" aria-hidden="true" />
                    )}
                    <span>{importing ? 'Reading audio…' : 'Add track'}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  sideOffset={4}
                  aria-label="Add track"
                  className={cn(MENU_CONTENT, 'min-w-[168px]')}
                >
                  <DropdownMenuItem className={MENU_ITEM} onSelect={onAddTrack}>
                    <Plus size={14} strokeWidth={2} className={MENU_ICON} aria-hidden="true" />
                    <span>Blank</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className={MENU_ITEM}
                    onSelect={onImportClick}
                    disabled={importing}
                  >
                    <Upload size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                    <span>Import</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem className={MENU_ITEM} onSelect={onAddDrumTrack}>
                    <Drum size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                    <span>Drum track</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {tracks.map((track, index) => (
              <TrackHeader
                key={track.id}
                track={track}
                index={index}
                armed={track.id === armedTrackId}
                anySolo={anySolo}
                isRecording={isRecording}
                disabled={disabled}
                dragging={track.id === draggingTrackId}
                dropHint={dropHintFor(index)}
                canReorder={canReorderTracks}
                onArm={onSelectTrack}
                onUpdate={onUpdateTrack}
                onDelete={onDeleteTrack}
                onDuplicate={onDuplicateTrack}
                onExport={onExportTrack}
                onOpenEffects={onOpenEffects}
                onOpenAutomation={onOpenAutomation}
                onNewBeat={(trackId) => onOpenDrumEditor(trackId, null)}
                onReorderStart={(event) => handleTrackReorderStart(event, track.id)}
                onReorderKey={(event) => handleTrackReorderKey(event, track.id)}
              />
            ))}
          </div>

          <div
            className="relative min-w-0 flex-1 bg-[#16181c]"
            onContextMenu={(event) => {
              if ((event.target as HTMLElement).closest('[data-clip-id]')) return;
              event.preventDefault();
              setTimelineMenu({
                x: clamp(event.clientX, 8, Math.max(8, window.innerWidth - 216)),
                y: clamp(event.clientY, 8, Math.max(8, window.innerHeight - 100)),
              });
            }}
          >
            <div
              ref={rulerRef}
              className="relative h-[var(--ruler-h)] cursor-pointer touch-none overflow-hidden border-b border-border bg-[#1a1d22] select-none"
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={(event) => finishRulerPointer(event, false)}
              onPointerCancel={(event) => finishRulerPointer(event, true)}
              role="slider"
              tabIndex={-1}
              aria-label="Timeline ruler. Click to move the playhead. Drag to select a loop range. Drag an existing loop to move it, or drag its ends to resize it. Right-click to switch between time and beats."
              aria-valuemin={0}
              aria-valuemax={Math.round(visibleDuration)}
              aria-valuenow={Math.round(clamp(position, 0, visibleDuration))}
            >
              {shownLoopRange ? (
                <div
                  className={cn(
                    'absolute inset-y-0 z-[1] min-w-[2px] cursor-grab touch-none border-x-[1.5px] select-none transition-opacity',
                    loopDraft
                      ? 'cursor-grabbing border-dashed border-orange/65 bg-orange/[0.15]'
                      : loopEnabled
                        ? 'border-orange bg-orange/[0.26]'
                        : 'border-[var(--muted-2)] bg-white/[0.08] opacity-55',
                  )}
                  style={{
                    left: `${clamp(shownLoopRange.start / visibleDuration, 0, 1) * 100}%`,
                    width: `${Math.max(
                      0.6,
                      clamp((shownLoopRange.end - shownLoopRange.start) / visibleDuration, 0, 1) * 100,
                    )}%`,
                  }}
                  role="group"
                  aria-label={`Loop range ${formatClock(shownLoopRange.start, true)} to ${formatClock(shownLoopRange.end, true)}. Drag to move.`}
                  onPointerDown={handleLoopBandPointerDown}
                >
                  <button
                    type="button"
                    className={cn(
                      loopHandleClass,
                      'left-0',
                      loopOff
                        ? 'after:bg-[var(--muted-2)] after:shadow-none'
                        : 'after:bg-orange',
                    )}
                    onPointerDown={(event) => handleLoopHandlePointerDown(event, 'start')}
                    onKeyDown={(event) => nudgeLoopEdge(event, 'start')}
                    aria-label={`Loop start ${formatClock(shownLoopRange.start, true)}. Drag or use arrow keys to adjust.`}
                    title="Drag to adjust loop start"
                  />
                  <button
                    type="button"
                    className={cn(
                      loopHandleClass,
                      'right-0',
                      loopOff
                        ? 'after:bg-[var(--muted-2)] after:shadow-none'
                        : 'after:bg-orange',
                    )}
                    onPointerDown={(event) => handleLoopHandlePointerDown(event, 'end')}
                    onKeyDown={(event) => nudgeLoopEdge(event, 'end')}
                    aria-label={`Loop end ${formatClock(shownLoopRange.end, true)}. Drag or use arrow keys to adjust.`}
                    title="Drag to adjust loop end"
                  />
                </div>
              ) : null}
              {ticks.map((tick) => (
                <span
                  key={tick.time}
                  className="pointer-events-none absolute inset-y-0 z-[2] flex items-center border-l border-white/10 pl-1.5 font-mono text-[8.5px] tracking-[0.01em] whitespace-nowrap text-muted-foreground"
                  style={{ left: `${(tick.time / visibleDuration) * 100}%` }}
                >
                  {tick.label}
                </span>
              ))}
            </div>

            <div className="relative" ref={lanesRef}>
              {tracks.map((track, index) => {
                const audible = !track.muted && (!anySolo || track.soloed);
                const recordingHere = isRecording && track.id === armedTrackId;
                const dropHint = dropHintFor(index);
                return (
                  <div
                    key={track.id}
                    className={cn(
                      'relative h-[var(--lane-h)] cursor-crosshair overflow-hidden border-b border-white/[0.07] bg-[#17191d] [background-image:linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-repeat:repeat-x] even:bg-[#1b1e23] data-[clip-dragging=true]:z-30 data-[clip-dragging=true]:overflow-visible data-[clip-target=true]:bg-orange/[0.09] data-[clip-target=true]:shadow-[inset_0_0_0_2px_rgba(242,107,69,0.45)]',
                      track.id === draggingTrackId && 'opacity-55',
                    )}
                    data-track-id={track.id}
                    data-lane=""
                    style={{ backgroundSize: `${gridStep} 100%` }}
                    onPointerDown={handleLanePointerDown}
                  >
                    {dropHint ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'pointer-events-none absolute inset-x-0 z-[4] h-[3px] rounded-full bg-orange shadow-[0_0_0_2px_rgba(242,92,51,0.25)]',
                          dropHint === 'before' ? 'top-0' : 'bottom-0',
                        )}
                      />
                    ) : null}
                    {track.clips.map((clip) => (
                      <ClipView
                        key={clip.id}
                        clip={clip}
                        track={track}
                        selected={selectedClip?.trackId === track.id && selectedClip.clipId === clip.id}
                        audible={audible}
                        visibleDuration={visibleDuration}
                        disabled={disabled || isRecording}
                        onSelect={() => onSelectClip({ trackId: track.id, clipId: clip.id })}
                        onMove={(start) => onMoveClip(track.id, clip.id, start)}
                        onTrim={(patch) => onTrimClip(track.id, clip.id, patch)}
                        resolveDropTrack={(clientY) => resolveDropTrack(clientY, clip)}
                        onDropOnTrack={(toTrackId, start) =>
                          onMoveClipToTrack(track.id, clip.id, toTrackId, start)
                        }
                        onOpenDrum={
                          clip.drum ? () => onOpenDrumEditor(track.id, clip.id) : undefined
                        }
                        onOpenMenu={(x, y) => {
                          setTimelineMenu(null);
                          setClipMenu({
                            x: clamp(x, 8, Math.max(8, window.innerWidth - 216)),
                            y: clamp(y, 8, Math.max(8, window.innerHeight - 300)),
                            trackId: track.id,
                            clipId: clip.id,
                          });
                        }}
                      />
                    ))}

                    {track.clips.length === 0 && !recordingHere ? (
                      <span className="pointer-events-none absolute inset-0 flex items-center px-4 text-[11px] leading-[1.4] text-[var(--muted-2)]">
                        {track.kind === 'drum'
                          ? 'Drum track — click the drum button in the track header to create a beat.'
                          : track.id === armedTrackId
                            ? 'Selected — press Record, or add audio to this track.'
                            : 'Empty track — select it to record or add audio.'}
                      </span>
                    ) : null}

                    {recordingHere ? (
                      <div
                        className="absolute inset-y-[9px] z-[5] flex min-w-[6px] cursor-default flex-row items-center gap-1.5 overflow-hidden rounded-[10px] border-[1.5px] border-dashed border-[rgba(255,133,92,0.8)] bg-orange/[0.16] px-2 font-mono text-[8.5px] tracking-[0.04em] whitespace-nowrap text-[#ffb193]"
                        style={{
                          left: `${clamp(recordStartOffset / visibleDuration, 0, 1) * 100}%`,
                          width: `${Math.max(0.6, clamp(recordingGhostWidth / visibleDuration, 0, 1) * 100)}%`,
                        }}
                        aria-hidden="true"
                      >
                        <span className="size-[7px] flex-none rounded-full bg-orange shadow-[0_0_0_3px_rgba(242,92,51,0.18)]" />
                        <span className="@max-[78px]:hidden">Recording…</span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {tracks.length === 0 ? (
                <div className="relative flex h-[var(--lane-h)] items-center px-4 text-[11px] text-[var(--muted-2)]">
                  Add a track to get started.
                </div>
              ) : null}
              {shownLoopRange ? (
                <div
                  className={cn(
                    'pointer-events-none absolute inset-y-0 z-[1] border-x transition-opacity',
                    loopDraft
                      ? 'border-dashed border-orange/50 bg-orange/[0.05]'
                      : loopEnabled
                        ? 'border-orange/50 bg-orange/[0.07]'
                        : 'border-white/20 bg-white/[0.04] opacity-55',
                  )}
                  style={{
                    left: `${clamp(shownLoopRange.start / visibleDuration, 0, 1) * 100}%`,
                    width: `${Math.max(
                      0.6,
                      clamp((shownLoopRange.end - shownLoopRange.start) / visibleDuration, 0, 1) * 100,
                    )}%`,
                  }}
                  aria-hidden="true"
                />
              ) : null}
              <TimelinePlayhead engine={engine} visibleDuration={visibleDuration} />
            </div>
          </div>
        </div>
      </div>

      <TrackLevels
        engine={engine}
        tracks={tracks}
        armedTrackId={armedTrackId}
        anySolo={anySolo}
        disabled={disabled}
        onUpdateTrack={onUpdateTrack}
      />

      {/* Timeline right-click menu: time or beats. */}
      <DropdownMenu
        open={Boolean(timelineMenu)}
        onOpenChange={(open) => {
          if (!open) setTimelineMenu(null);
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            className="pointer-events-none fixed z-[-1] size-0 opacity-0"
            style={{ left: timelineMenu?.x ?? 0, top: timelineMenu?.y ?? 0 }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={0}
          aria-label="Timeline display"
          className={cn(MENU_CONTENT, 'min-w-[168px]')}
        >
          <DropdownMenuRadioGroup
            value={timelineMode}
            onValueChange={(value) => onTimelineModeChange(value as TimelineDisplayMode)}
          >
            <DropdownMenuRadioItem value="time" className={MENU_ITEM}>
              Time
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="beats" className={MENU_ITEM}>
              Beats
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Clip right-click menu. */}
      <DropdownMenu
        open={Boolean(clipMenu && menuClip)}
        onOpenChange={(open) => {
          if (!open) setClipMenu(null);
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            className="pointer-events-none fixed z-[-1] size-0 opacity-0"
            style={{ left: clipMenu?.x ?? 0, top: clipMenu?.y ?? 0 }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={0}
          aria-label={`Options for ${menuClip?.name.trim() || 'clip'}`}
          className={cn(MENU_CONTENT, 'min-w-[196px]')}
        >
          {clipMenu && menuClip ? (
            <>
              <DropdownMenuItem
                className={MENU_ITEM}
                onSelect={() => {
                  setRenameTarget({
                    trackId: clipMenu.trackId,
                    clipId: clipMenu.clipId,
                    value: menuClip.name,
                  });
                }}
              >
                <Pencil size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                <span>Rename</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className={MENU_ITEM}
                onSelect={() => onCopyClip(clipMenu.trackId, clipMenu.clipId)}
              >
                <Copy size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                <span>Copy</span>
                <span className={MENU_SHORTCUT} aria-hidden="true">
                  Ctrl+C
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className={MENU_ITEM}
                onSelect={onPasteClip}
                disabled={!hasClipboard || disabled || isRecording}
              >
                <ClipboardPaste
                  size={14}
                  strokeWidth={1.8}
                  className={MENU_ICON}
                  aria-hidden="true"
                />
                <span>Paste at playhead</span>
                <span className={MENU_SHORTCUT} aria-hidden="true">
                  Ctrl+V
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator className="mx-1.5 my-1 h-px bg-white/[0.08]" />
              <DropdownMenuItem
                className={MENU_ITEM}
                onSelect={() => onSplitClip(clipMenu.trackId, clipMenu.clipId)}
                disabled={disabled || isRecording}
              >
                <Scissors size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                <span>Split at playhead</span>
              </DropdownMenuItem>
              {menuClip.drum ? (
                <DropdownMenuItem
                  className={MENU_ITEM}
                  onSelect={() => onOpenDrumEditor(clipMenu.trackId, clipMenu.clipId)}
                  disabled={disabled}
                >
                  <Drum size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                  <span>Edit beat</span>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                className={MENU_ITEM}
                onSelect={() => onDuplicateClip(clipMenu.trackId, clipMenu.clipId)}
                disabled={disabled || isRecording}
              >
                <Copy size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                <span>Duplicate</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className={cn(MENU_ITEM, MENU_DANGER)}
                onSelect={() => onDeleteClip(clipMenu.trackId, clipMenu.clipId)}
                disabled={disabled || isRecording}
              >
                <Trash2 size={14} strokeWidth={1.8} className={MENU_ICON} aria-hidden="true" />
                <span>Delete</span>
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Rename clip dialog. */}
      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          className="gap-2.5 rounded-[10px] border-[var(--line-strong)] bg-[#1b1e23] p-4 text-foreground shadow-[0_24px_50px_-18px_rgba(0,0,0,0.9)] sm:max-w-[340px]"
        >
          <DialogHeader data-modal-drag-handle className="gap-0">
            <DialogTitle className="text-[15px] font-semibold">Rename clip</DialogTitle>
          </DialogHeader>
          <Input
            ref={renameInputRef}
            className="h-[34px] rounded-md border-[var(--line-strong)] bg-[#14161a] px-2.5 text-[13px] text-foreground shadow-none focus-visible:ring-2 focus-visible:ring-orange/30"
            type="text"
            value={renameTarget?.value ?? ''}
            maxLength={40}
            spellCheck={false}
            onChange={(event) =>
              setRenameTarget((current) =>
                current ? { ...current, value: event.target.value } : current,
              )
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitRename();
            }}
            aria-label="Clip name"
          />
          <DialogFooter className="gap-1.5 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="h-[30px] rounded-md border-border bg-[#22262c] px-3 text-xs font-semibold text-[var(--ink-soft)] shadow-none hover:border-[var(--line-strong)] hover:bg-[#2b3038] hover:text-[var(--ink-soft)]"
              onClick={() => setRenameTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="h-[30px] rounded-md border-transparent bg-[linear-gradient(180deg,#ff7a4d,#ef5a32)] px-3 text-xs font-semibold text-[#1d0e08] shadow-none hover:brightness-105"
              onClick={commitRename}
            >
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
