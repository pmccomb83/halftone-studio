import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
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
  Trash2,
  Upload,
} from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
import { clipPeakBuckets } from '../audio/peaks';
import { MiniWave } from './MiniWave';
import { useDraggableModal } from '../lib/useDraggableModal';
import type { AudioClip, DrumTimeSignature, LoopRange, Track } from '../types';
import {
  clamp,
  formatClock,
  formatPan,
  formatSigned,
  gainToDb,
  roundTo,
} from '../lib/presets';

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
      className={`pan-dial${Math.abs(value) < 0.04 ? ' is-center' : ''}`}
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
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle className="pan-dial-track" cx="16" cy="16" r="12" />
        <circle
          className="pan-dial-value"
          cx="16"
          cy="16"
          r="12"
          strokeDasharray={`${Math.abs(value) * Math.PI * 12 * 0.75} ${2 * Math.PI * 12}`}
          strokeDashoffset={value < 0 ? -Math.PI * 12 * 0.375 : 0}
          transform="rotate(-45 16 16)"
        />
      </svg>
      <span
        className="pan-dial-pointer"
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
  onNewBeat,
  onReorderStart,
  onReorderKey,
}: TrackHeaderProps) {
  const audible = !track.muted && (!anySolo || track.soloed);
  const volumeFill = `${Math.min(100, (track.volume / 1.5) * 100)}%`;
  const panText = String(Math.round(track.pan * 100));
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || menuButtonRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    const onDismiss = () => setMenuOpen(false);
    const onScroll = (event: Event) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [menuOpen]);

  const toggleMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = menuButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuPos({ top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) });
    setMenuOpen(true);
  };

  return (
    <div
      className={`track-header${audible ? '' : ' is-silent'}${armed ? ' is-armed' : ''}${track.kind === 'drum' ? ' is-drum' : ''}${dragging ? ' is-dragging' : ''}${dropHint ? ` is-drop-${dropHint}` : ''}`}
      style={{ '--track-color': track.color } as CSSProperties}
      data-track-id={track.id}
      onClick={() => onArm(track.id)}
    >
      <div className="th-top">
        <button
          type="button"
          className="th-grip"
          onPointerDown={onReorderStart}
          onKeyDown={onReorderKey}
          disabled={!canReorder}
          aria-label={`Reorder ${track.name.trim() || `track ${index + 1}`}. Drag, or press Up or Down arrow.`}
          title="Drag to reorder track"
        >
          <GripVertical size={14} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <span className="th-index" aria-hidden="true">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="th-swatch" aria-hidden="true" />
        <input
          className="th-name"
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
        <div className="th-ms-group" role="group" aria-label={`Mute and solo for ${track.name}`}>
          <button
            type="button"
            className={`ms-btn mute-btn${track.muted ? ' is-active' : ''}`}
            onClick={() => onUpdate(track.id, { muted: !track.muted })}
            disabled={disabled}
            aria-pressed={track.muted}
            aria-label={`Mute ${track.name}`}
            title="Mute"
          >
            M
          </button>
          <button
            type="button"
            className={`ms-btn solo-btn${track.soloed ? ' is-active' : ''}`}
            onClick={() => onUpdate(track.id, { soloed: !track.soloed })}
            disabled={disabled}
            aria-pressed={track.soloed}
            aria-label={`Solo ${track.name}`}
            title="Solo"
          >
            S
          </button>
        </div>
        {track.kind === 'drum' ? (
          <button
            type="button"
            className="th-beat"
            onClick={() => onNewBeat(track.id)}
            disabled={disabled || isRecording}
            aria-label={`New beat on ${track.name}`}
            title="Open the drum machine and add a beat"
          >
            <Drum size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className={`th-more${menuOpen ? ' is-open' : ''}`}
          ref={menuButtonRef}
          onClick={toggleMenu}
          disabled={disabled || isRecording}
          aria-label={`Track options for ${track.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Track options"
        >
          <EllipsisVertical size={14} strokeWidth={1.9} aria-hidden="true" />
        </button>
        {menuOpen && menuPos
          ? createPortal(
              <div
                className="track-menu"
                role="menu"
                aria-label={`Options for ${track.name}`}
                ref={menuRef}
                style={{ top: menuPos.top, right: menuPos.right }}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="track-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onExport(track.id);
                  }}
                  disabled={track.clips.length === 0}
                  title={track.clips.length === 0 ? 'Add audio to this track first' : 'Export this track as a WAV'}
                >
                  <Download size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Export track</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="track-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onDuplicate(track.id);
                  }}
                >
                  <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="track-menu-item is-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(track.id);
                  }}
                >
                  <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>,
              document.body,
            )
          : null}
      </div>

      <div className="th-actions">
        <div className="th-control th-volume">
          <span className="th-control-label">Vol</span>
          <input
            type="range"
            className="mini-range"
            min={0}
            max={1.5}
            step={0.01}
            value={track.volume}
            onChange={(event) => onUpdate(track.id, { volume: Number(event.target.value) })}
            style={{ '--fill': volumeFill } as CSSProperties}
            disabled={disabled}
            aria-label={`Volume slider for ${track.name}`}
          />
          <label className="th-num">
            <input
              type="number"
              min={0}
              max={150}
              step={1}
              value={Math.round(track.volume * 100)}
              disabled={disabled}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (Number.isFinite(value)) onUpdate(track.id, { volume: clamp(value / 100, 0, 1.5) });
              }}
              aria-label={`Volume percent for ${track.name}`}
              title="Volume percent, from 0 to 150"
            />
            <span>%</span>
          </label>
        </div>
        <div className="th-control th-pan-control">
          <span className="th-control-label">Pan</span>
          <PanDial
            value={track.pan}
            disabled={disabled}
            label={`Pan dial for ${track.name}`}
            onChange={(pan) => onUpdate(track.id, { pan })}
          />
          <label className="th-num th-pan-num">
            <input
              type="number"
              min={-100}
              max={100}
              step={1}
              value={panText}
              style={{ width: `${Math.max(2, panText.length)}ch` }}
              disabled={disabled}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (Number.isFinite(value)) onUpdate(track.id, { pan: clamp(value / 100, -1, 1) });
              }}
              aria-label={`Pan for ${track.name}, minus 100 is full left and 100 is full right`}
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
    const lane = el?.closest<HTMLElement>('.daw-lane');
    if (!el || !lane) return;
    const rect = lane.getBoundingClientRect();
    if (rect.width <= 0) return;
    if (mode === 'move') lane.classList.add('is-clip-dragging');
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
        current.originLane.classList.remove('is-clip-dragging');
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
      const snapped = roundTo(Math.round((drag.origStart + dxSeconds) / MOVE_SNAP) * MOVE_SNAP, 3);
      drag.lastStart = clamp(snapped, 0, maxStart);
      drag.el.style.transform = `translate(${(drag.lastStart - drag.origStart) * drag.pxPerSec}px, ${dy}px)`;
      const hit = resolveDropTrack(event.clientY);
      const nextTrackId = hit && hit.trackId !== track.id ? hit.trackId : null;
      const nextLane = nextTrackId ? hit?.lane ?? null : null;
      if (nextLane !== drag.targetLane) {
        drag.targetLane?.classList.remove('is-clip-target');
        nextLane?.classList.add('is-clip-target');
        drag.targetLane = nextLane;
        drag.targetTrackId = nextTrackId;
      }
      return;
    }

    if (drag.mode === 'trim-left') {
      const minStart = Math.max(0, drag.origStart - drag.origOffset);
      const maxStart = drag.origStart + drag.origDuration - MIN_CLIP;
      const desiredStart = roundTo(
        Math.round((drag.origStart + dxSeconds) / TRIM_SNAP) * TRIM_SNAP,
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

    const minEnd = drag.origStart + MIN_CLIP;
    const maxEnd = Math.min(
      visibleDuration,
      drag.origStart + Math.max(MIN_CLIP, sourceSeconds - drag.origOffset),
    );
    const desiredEnd = roundTo(
      Math.round((drag.origStart + drag.origDuration + dxSeconds) / TRIM_SNAP) * TRIM_SNAP,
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
    drag.originLane.classList.remove('is-clip-dragging');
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
      drag.targetLane?.classList.remove('is-clip-target');
      drag.originLane.classList.remove('is-clip-dragging');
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
    drag.targetLane?.classList.remove('is-clip-target');
    drag.el.style.transform = '';
    drag.el.style.left = left;
    drag.el.style.width = width;
    drag.originLane.classList.remove('is-clip-dragging');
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

  return (
    <div
      ref={clipRef}
      className={`clip${selected ? ' is-selected' : ''}${disabled ? ' is-locked' : ''}${clip.drum ? ' clip-drum' : ''}`}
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
      <div className="clip-top">
        <span className="clip-name">
          {clip.drum ? <Drum size={10} strokeWidth={2} aria-hidden="true" /> : null}
          <span>{clip.name.trim() || 'Clip'}</span>
        </span>
        {gainLabel ? <span className="clip-gain">{gainLabel}</span> : null}
      </div>
      <div className="clip-wave">
        <MiniWave peaks={peaks} color={track.color} />
      </div>
      <span className="clip-handle clip-handle-left" aria-hidden="true" onPointerDown={(event) => beginDrag(event, 'trim-left')} />
      <span className="clip-handle clip-handle-right" aria-hidden="true" onPointerDown={(event) => beginDrag(event, 'trim-right')} />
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

  return <div className="timeline-playhead" ref={ref} aria-hidden="true" />;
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
    <div className="v-meter" role="meter" aria-label={ariaLabel} aria-valuemin={-54} aria-valuemax={0}>
      <div className="v-meter-fill" ref={fillRef} />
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
  const volumeFill = `${Math.min(100, (track.volume / 1.5) * 100)}%`;
  const dbLabel = track.volume <= 0.0005 ? '−∞ dB' : formatSigned(gainToDb(track.volume), 1, ' dB');
  const name = track.name.trim() || `Track ${String(index + 1).padStart(2, '0')}`;

  return (
    <div
      className={`level-strip${audible ? '' : ' is-silent'}${armed ? ' is-armed' : ''}`}
      style={{ '--track-color': track.color } as CSSProperties}
      data-track-id={track.id}
    >
      <div className="ls-head">
        {track.kind === 'drum' ? (
          <Drum size={11} strokeWidth={2} className="ls-kind" aria-hidden="true" />
        ) : (
          <span className="ls-swatch" aria-hidden="true" />
        )}
        <span className="ls-index" aria-hidden="true">
          {String(index + 1).padStart(2, '0')}
        </span>
        <span className="ls-name" title={name}>
          {name}
        </span>
      </div>
      <div className="ls-stage">
        <div className="ls-fader-slot">
          <input
            type="range"
            className="ls-fader"
            min={0}
            max={1.5}
            step={0.01}
            value={track.volume}
            onChange={(event) => onUpdate(track.id, { volume: Number(event.target.value) })}
            style={{ '--fill': volumeFill } as CSSProperties}
            disabled={disabled}
            aria-label={`Level for ${name}`}
            title={`${name} · ${dbLabel}`}
          />
        </div>
        <VerticalMeter getLevel={getLevel} ariaLabel={`${name} output level`} />
      </div>
      <span className="ls-readout">{dbLabel}</span>
      <div className="ls-actions">
        <button
          type="button"
          className={`ms-btn mute-btn${track.muted ? ' is-active' : ''}`}
          onClick={() => onUpdate(track.id, { muted: !track.muted })}
          aria-pressed={track.muted}
          aria-label={`Mute ${name}`}
          title="Mute"
        >
          M
        </button>
        <button
          type="button"
          className={`ms-btn solo-btn${track.soloed ? ' is-active' : ''}`}
          onClick={() => onUpdate(track.id, { soloed: !track.soloed })}
          aria-pressed={track.soloed}
          aria-label={`Solo ${name}`}
          title="Solo"
        >
          S
        </button>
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
    <div className="track-levels" aria-label="Track levels">
      {tracks.length === 0 ? (
        <span className="levels-empty">Add a track to see its level.</span>
      ) : (
        <div className="levels-strip">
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
  const loopStateClass = draftRange ? ' is-draft' : loopEnabled ? ' is-active' : ' is-off';
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState<{ top: number; left: number } | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [clipMenu, setClipMenu] = useState<{
    x: number;
    y: number;
    trackId: string;
    clipId: string;
  } | null>(null);
  const clipMenuRef = useRef<HTMLDivElement>(null);
  const [timelineMenu, setTimelineMenu] = useState<{ x: number; y: number } | null>(null);
  const timelineMenuRef = useRef<HTMLDivElement>(null);
  const [renameTarget, setRenameTarget] = useState<{
    trackId: string;
    clipId: string;
    value: string;
  } | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameDialogRef = useRef<HTMLDivElement>(null);
  const renameDragProps = useDraggableModal(renameDialogRef, Boolean(renameTarget));

  const closeMenus = useCallback(() => {
    setAddMenuOpen(false);
    setClipMenu(null);
    setTimelineMenu(null);
  }, []);

  useEffect(() => {
    if (!addMenuOpen && !clipMenu && !timelineMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        addMenuRef.current?.contains(target) ||
        addButtonRef.current?.contains(target) ||
        clipMenuRef.current?.contains(target) ||
        timelineMenuRef.current?.contains(target)
      ) {
        return;
      }
      closeMenus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', closeMenus);
    window.addEventListener('scroll', closeMenus, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', closeMenus);
      window.removeEventListener('scroll', closeMenus, true);
    };
  }, [addMenuOpen, clipMenu, timelineMenu, closeMenus]);

  useEffect(() => {
    if (!renameTarget) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRenameTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [renameTarget]);

  const toggleAddMenu = () => {
    if (addMenuOpen) {
      setAddMenuOpen(false);
      return;
    }
    const rect = addButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setClipMenu(null);
    setAddMenuPos({ top: rect.bottom + 4, left: Math.max(8, rect.left) });
    setAddMenuOpen(true);
  };

  const openTimelineMenu = (clientX: number, clientY: number) => {
    setAddMenuOpen(false);
    setClipMenu(null);
    setTimelineMenu({
      x: clamp(clientX, 8, Math.max(8, window.innerWidth - 216)),
      y: clamp(clientY, 8, Math.max(8, window.innerHeight - 100)),
    });
  };

  const openClipMenu = (trackId: string, clipId: string, clientX: number, clientY: number) => {
    setAddMenuOpen(false);
    setTimelineMenu(null);
    setClipMenu({
      x: clamp(clientX, 8, Math.max(8, window.innerWidth - 216)),
      y: clamp(clientY, 8, Math.max(8, window.innerHeight - 300)),
      trackId,
      clipId,
    });
  };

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
    const headers = headerListRef.current?.querySelectorAll<HTMLElement>('.track-header');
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
      const lanes = lanesRef.current?.querySelectorAll<HTMLElement>('.daw-lane');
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

  return (
    <section className="arrangement-panel" aria-label="Arrangement" data-armed-track={armedTrackId ?? ''}>
      <div className="daw-scroll">
        <div className="daw">
          <div className="daw-left" ref={headerListRef}>
            <div className="daw-corner add-track-corner">
              <button
                type="button"
                className={`add-track-btn${addMenuOpen ? ' is-open' : ''}`}
                ref={addButtonRef}
                onClick={toggleAddMenu}
                disabled={disabled || isRecording || importing}
                aria-haspopup="menu"
                aria-expanded={addMenuOpen}
                title="Add a track"
              >
                {importing ? (
                  <LoaderCircle size={13} className="spin" aria-hidden="true" />
                ) : (
                  <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
                )}
                <span>{importing ? 'Reading audio…' : 'Add track'}</span>
              </button>
              {addMenuOpen && addMenuPos
                ? createPortal(
                    <div
                      className="track-menu add-track-menu"
                      role="menu"
                      aria-label="Add track"
                      ref={addMenuRef}
                      style={{ top: addMenuPos.top, left: addMenuPos.left }}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="track-menu-item"
                        onClick={() => {
                          closeMenus();
                          onAddTrack();
                        }}
                      >
                        <Plus size={14} strokeWidth={2} aria-hidden="true" />
                        <span>Blank</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="track-menu-item"
                        onClick={() => {
                          closeMenus();
                          onImportClick();
                        }}
                        disabled={importing}
                      >
                        <Upload size={14} strokeWidth={1.8} aria-hidden="true" />
                        <span>Import</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="track-menu-item"
                        onClick={() => {
                          closeMenus();
                          onAddDrumTrack();
                        }}
                      >
                        <Drum size={14} strokeWidth={1.8} aria-hidden="true" />
                        <span>Drum track</span>
                      </button>
                    </div>,
                    document.body,
                  )
                : null}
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
                onNewBeat={(trackId) => onOpenDrumEditor(trackId, null)}
                onReorderStart={(event) => handleTrackReorderStart(event, track.id)}
                onReorderKey={(event) => handleTrackReorderKey(event, track.id)}
              />
            ))}
          </div>

          <div
            className="daw-right"
            onContextMenu={(event) => {
              if ((event.target as HTMLElement).closest('.clip')) return;
              event.preventDefault();
              openTimelineMenu(event.clientX, event.clientY);
            }}
          >
            <div
              ref={rulerRef}
              className="daw-ruler"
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
                  className={`loop-band${loopStateClass}`}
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
                    className="loop-handle loop-handle-start"
                    onPointerDown={(event) => handleLoopHandlePointerDown(event, 'start')}
                    onKeyDown={(event) => nudgeLoopEdge(event, 'start')}
                    aria-label={`Loop start ${formatClock(shownLoopRange.start, true)}. Drag or use arrow keys to adjust.`}
                    title="Drag to adjust loop start"
                  />
                  <button
                    type="button"
                    className="loop-handle loop-handle-end"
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
                  className="ruler-tick"
                  style={{ left: `${(tick.time / visibleDuration) * 100}%` }}
                >
                  {tick.label}
                </span>
              ))}
            </div>

            <div className="daw-lanes" ref={lanesRef}>
              {tracks.map((track, index) => {
                const audible = !track.muted && (!anySolo || track.soloed);
                const recordingHere = isRecording && track.id === armedTrackId;
                const dropHint = dropHintFor(index);
                return (
                  <div
                    key={track.id}
                    className={`daw-lane${audible ? '' : ' is-silent'}${track.id === draggingTrackId ? ' is-dragging' : ''}${dropHint ? ` is-drop-${dropHint}` : ''}`}
                    data-track-id={track.id}
                    style={{ backgroundSize: `${gridStep} 100%` }}
                    onPointerDown={handleLanePointerDown}
                  >
                    {track.clips.map((clip) => (
                      <ClipView
                        key={clip.id}
                        clip={clip}
                        track={track}
                        selected={selectedClip?.trackId === track.id && selectedClip.clipId === clip.id}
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
                        onOpenMenu={(x, y) => openClipMenu(track.id, clip.id, x, y)}
                      />
                    ))}

                    {track.clips.length === 0 && !recordingHere ? (
                      <span className="lane-empty">
                        {track.kind === 'drum'
                          ? 'Drum track — click the drum button in the track header to create a beat.'
                          : track.id === armedTrackId
                            ? 'Selected — press Record, or add audio to this track.'
                            : 'Empty track — select it to record or add audio.'}
                      </span>
                    ) : null}

                    {recordingHere ? (
                      <div
                        className="clip clip-recording"
                        style={{
                          left: `${clamp(recordStartOffset / visibleDuration, 0, 1) * 100}%`,
                          width: `${Math.max(0.6, clamp(recordingGhostWidth / visibleDuration, 0, 1) * 100)}%`,
                        }}
                        aria-hidden="true"
                      >
                        <span className="rec-pulse" />
                        <span className="rec-label">Recording…</span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {tracks.length === 0 ? <div className="lane-empty standalone">Add a track to get started.</div> : null}
              {shownLoopRange ? (
                <div
                  className={`loop-region${loopStateClass}`}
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

      {timelineMenu
        ? createPortal(
            <div
              className="track-menu timeline-menu"
              role="menu"
              aria-label="Timeline display"
              ref={timelineMenuRef}
              style={{ left: timelineMenu.x, top: timelineMenu.y }}
            >
              <button
                type="button"
                role="menuitemradio"
                aria-checked={timelineMode === 'time'}
                className={`track-menu-item${timelineMode === 'time' ? ' is-checked' : ''}`}
                onClick={() => {
                  onTimelineModeChange('time');
                  closeMenus();
                }}
              >
                <span>Time</span>
                {timelineMode === 'time' ? (
                  <Check size={14} strokeWidth={2} className="menu-check" aria-hidden="true" />
                ) : null}
              </button>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={timelineMode === 'beats'}
                className={`track-menu-item${timelineMode === 'beats' ? ' is-checked' : ''}`}
                onClick={() => {
                  onTimelineModeChange('beats');
                  closeMenus();
                }}
              >
                <span>Beats</span>
                {timelineMode === 'beats' ? (
                  <Check size={14} strokeWidth={2} className="menu-check" aria-hidden="true" />
                ) : null}
              </button>
            </div>,
            document.body,
          )
        : null}

      {clipMenu && menuClip
        ? createPortal(
            <div
              className="track-menu clip-menu"
              role="menu"
              aria-label={`Options for ${menuClip.name.trim() || 'clip'}`}
              ref={clipMenuRef}
              style={{ left: clipMenu.x, top: clipMenu.y }}
            >
              <button
                type="button"
                role="menuitem"
                className="track-menu-item"
                onClick={() => {
                  setRenameTarget({
                    trackId: clipMenu.trackId,
                    clipId: clipMenu.clipId,
                    value: menuClip.name,
                  });
                  setClipMenu(null);
                }}
              >
                <Pencil size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Rename</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="track-menu-item"
                onClick={() => {
                  onCopyClip(clipMenu.trackId, clipMenu.clipId);
                  setClipMenu(null);
                }}
              >
                <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Copy</span>
                <span className="menu-shortcut" aria-hidden="true">Ctrl+C</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="track-menu-item"
                onClick={() => {
                  onPasteClip();
                  setClipMenu(null);
                }}
                disabled={!hasClipboard || disabled || isRecording}
              >
                <ClipboardPaste size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Paste at playhead</span>
                <span className="menu-shortcut" aria-hidden="true">Ctrl+V</span>
              </button>
              <div className="track-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="track-menu-item"
                onClick={() => {
                  onSplitClip(clipMenu.trackId, clipMenu.clipId);
                  setClipMenu(null);
                }}
                disabled={disabled || isRecording}
              >
                <Scissors size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Split at playhead</span>
              </button>
              {menuClip.drum ? (
                <button
                  type="button"
                  role="menuitem"
                  className="track-menu-item"
                  onClick={() => {
                    onOpenDrumEditor(clipMenu.trackId, clipMenu.clipId);
                    setClipMenu(null);
                  }}
                  disabled={disabled}
                >
                  <Drum size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Edit beat</span>
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="track-menu-item"
                onClick={() => {
                  onDuplicateClip(clipMenu.trackId, clipMenu.clipId);
                  setClipMenu(null);
                }}
                disabled={disabled || isRecording}
              >
                <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="track-menu-item is-danger"
                onClick={() => {
                  onDeleteClip(clipMenu.trackId, clipMenu.clipId);
                  setClipMenu(null);
                }}
                disabled={disabled || isRecording}
              >
                <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>,
            document.body,
          )
        : null}

      {renameTarget
        ? createPortal(
            <div
              className="clip-rename-backdrop"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setRenameTarget(null);
              }}
            >
              <div
                className="clip-rename-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="clip-rename-title"
                ref={renameDialogRef}
                {...renameDragProps}
              >
                <h2 id="clip-rename-title" data-modal-drag-handle>
                  Rename clip
                </h2>
                <input
                  ref={renameInputRef}
                  type="text"
                  value={renameTarget.value}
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
                <div className="clip-rename-actions">
                  <button
                    type="button"
                    className="ci-btn"
                    onClick={() => setRenameTarget(null)}
                  >
                    Cancel
                  </button>
                  <button type="button" className="ci-btn clip-rename-save" onClick={commitRename}>
                    Rename
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
