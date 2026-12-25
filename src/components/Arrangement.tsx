import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Copy,
  Download,
  Drum,
  EllipsisVertical,
  GripVertical,
  LoaderCircle,
  MousePointer2,
  Plus,
  Repeat,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
import { clipPeakBuckets } from '../audio/peaks';
import { MiniWave } from './MiniWave';
import type { AudioClip, LoopRange, Track } from '../types';
import {
  clamp,
  countClips,
  formatClock,
  formatDuration,
  formatPan,
  formatSigned,
  gainToDb,
  mixDuration,
  roundTo,
} from '../lib/presets';

export type SelectedClip = { trackId: string; clipId: string } | null;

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
  onLoopRangeChange: (range: LoopRange | null) => void;
  onLoopEnabledChange: (enabled: boolean) => void;
  onAddTrack: () => void;
  onAddDrumTrack: () => void;
  onOpenDrumEditor: (trackId: string, clipId: string | null) => void;
  onImportClick: () => void;
  onSeek: (seconds: number) => void;
  onSelectClip: (selection: SelectedClip) => void;
  onArmTrack: (trackId: string) => void;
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
  const panFill = `${((track.pan + 1) / 2) * 100}%`;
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
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('scroll', onDismiss, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('scroll', onDismiss, true);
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
        <button
          type="button"
          className={`arm-btn${armed ? ' is-active' : ''}`}
          onClick={() => onArm(track.id)}
          disabled={isRecording}
          aria-pressed={armed}
          aria-label={`Arm ${track.name} for recording`}
          title={armed ? 'Armed for recording' : 'Arm this track for recording'}
        >
          <span aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`ms-btn mute-btn${track.muted ? ' is-active' : ''}`}
          onClick={() => onUpdate(track.id, { muted: !track.muted })}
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
          aria-pressed={track.soloed}
          aria-label={`Solo ${track.name}`}
          title="Solo"
        >
          S
        </button>

        <label className="th-slider">
          <span>
            Vol <b>{Math.round(track.volume * 100)}%</b>
          </span>
          <input
            type="range"
            className="mini-range"
            min={0}
            max={1.5}
            step={0.01}
            value={track.volume}
            onChange={(event) => onUpdate(track.id, { volume: Number(event.target.value) })}
            style={{ '--fill': volumeFill } as CSSProperties}
            aria-label={`Volume for ${track.name}`}
          />
        </label>
        <label className="th-slider th-pan">
          <span>
            Pan <b>{formatPan(track.pan)}</b>
          </span>
          <input
            type="range"
            className="mini-range"
            min={-1}
            max={1}
            step={0.01}
            value={track.pan}
            onChange={(event) => onUpdate(track.id, { pan: Number(event.target.value) })}
            style={{ '--fill': panFill } as CSSProperties}
            aria-label={`Stereo pan for ${track.name}`}
          />
        </label>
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
}: ClipViewProps) {
  const clipRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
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
/* Clip inspector                                                             */
/* -------------------------------------------------------------------------- */

type ClipInspectorProps = {
  track: Track;
  clip: AudioClip;
  tracks: Track[];
  disabled: boolean;
  onUpdateClip: ArrangementProps['onUpdateClip'];
  onMoveClipToTrack: ArrangementProps['onMoveClipToTrack'];
  onDuplicateClip: ArrangementProps['onDuplicateClip'];
  onSplitClip: ArrangementProps['onSplitClip'];
  onDeleteClip: ArrangementProps['onDeleteClip'];
  onOpenDrum?: () => void;
};

function ClipInspector({
  track,
  clip,
  tracks,
  disabled,
  onUpdateClip,
  onMoveClipToTrack,
  onDuplicateClip,
  onSplitClip,
  onDeleteClip,
  onOpenDrum,
}: ClipInspectorProps) {
  const sourceSeconds = clip.sampleRate > 0 ? clip.data.length / clip.sampleRate : clip.duration;
  const maxLength = Math.max(MIN_CLIP, roundTo(sourceSeconds - clip.offset, 2));

  return (
    <div className="clip-inspector">
      <div className="ci-label-wrap">
        <span className="panel-label light">Selected clip</span>
        <span className="ci-meta">
          {sourceSeconds.toFixed(1)}s source · {clip.sampleRate.toLocaleString()} Hz
        </span>
      </div>

      <div className="ci-fields">
        <label className="ci-field ci-name">
          <span>Name</span>
          <input
            type="text"
            value={clip.name}
            maxLength={40}
            spellCheck={false}
            onChange={(event) => onUpdateClip(track.id, clip.id, { name: event.target.value })}
            onBlur={(event) => {
              if (!event.currentTarget.value.trim()) {
                onUpdateClip(track.id, clip.id, { name: 'Untitled clip' });
              }
            }}
            aria-label="Clip name"
          />
        </label>

        <label className="ci-field">
          <span>Track</span>
          <select
            value={track.id}
            onChange={(event) => onMoveClipToTrack(track.id, clip.id, event.target.value)}
            aria-label="Move clip to track"
          >
            {tracks
              .map((item, index) => ({ item, index }))
              .filter(({ item }) => !clip.drum || item.kind === 'drum')
              .map(({ item, index }) => (
                <option key={item.id} value={item.id}>
                  {String(index + 1).padStart(2, '0')} · {item.name.trim() || `Track ${index + 1}`}
                </option>
              ))}
          </select>
        </label>

        <label className="ci-field ci-number">
          <span>Start</span>
          <span className="ci-input-unit">
            <input
              type="number"
              min={0}
              step={0.1}
              value={roundTo(clip.start, 2)}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (Number.isFinite(value)) onUpdateClip(track.id, clip.id, { start: Math.max(0, value) });
              }}
              aria-label="Clip start in seconds"
            />
            <em>s</em>
          </span>
        </label>

        <label className="ci-field ci-number">
          <span>Length</span>
          <span className="ci-input-unit">
            <input
              type="number"
              min={MIN_CLIP}
              max={maxLength}
              step={0.1}
              value={roundTo(clip.duration, 2)}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (Number.isFinite(value)) onUpdateClip(track.id, clip.id, { duration: value });
              }}
              aria-label="Clip length in seconds"
            />
            <em>s</em>
          </span>
        </label>

        <label className="ci-field ci-gain">
          <span>
            Clip gain <b>{formatSigned(clip.gainDb, 1, ' dB')}</b>
          </span>
          <input
            type="range"
            className="mini-range"
            min={-12}
            max={12}
            step={0.5}
            value={clip.gainDb}
            onChange={(event) => onUpdateClip(track.id, clip.id, { gainDb: Number(event.target.value) })}
            style={{ '--fill': `${((clip.gainDb + 12) / 24) * 100}%` } as CSSProperties}
            aria-label="Clip gain"
          />
        </label>

        <div className="ci-actions">
          <button
            type="button"
            className="ci-btn"
            onClick={() => onSplitClip(track.id, clip.id)}
            disabled={disabled}
            title="Split this clip at the playhead"
          >
            <Scissors size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Split at playhead</span>
          </button>
          {clip.drum ? (
            <button
              type="button"
              className="ci-btn"
              onClick={onOpenDrum}
              disabled={disabled}
              title="Open this beat in the drum machine"
            >
              <Drum size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>Edit beat</span>
            </button>
          ) : null}
          <button
            type="button"
            className="ci-btn"
            onClick={() => onDuplicateClip(track.id, clip.id)}
            disabled={disabled}
          >
            <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            className="ci-btn ci-btn-danger"
            onClick={() => onDeleteClip(track.id, clip.id)}
            disabled={disabled}
          >
            <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>
      </div>
    </div>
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
      <div className="levels-head">
        <span className="eyebrow">
          <span className="accent-dot" aria-hidden="true" />
          Track levels
        </span>
        <span className="levels-note">Faders and output meters for each track</span>
      </div>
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
  onLoopRangeChange,
  onLoopEnabledChange,
  onAddTrack,
  onAddDrumTrack,
  onOpenDrumEditor,
  onImportClick,
  onSeek,
  onSelectClip,
  onArmTrack,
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
}: ArrangementProps) {
  const anySolo = useMemo(() => tracks.some((track) => track.soloed), [tracks]);
  const totalDuration = useMemo(() => mixDuration(tracks), [tracks]);
  const clipCount = useMemo(() => countClips(tracks), [tracks]);
  const tickStep = tickStepFor(visibleDuration);
  const ticks = useMemo(() => {
    const list: number[] = [];
    for (let t = 0; t < visibleDuration - 0.001; t += tickStep) list.push(t);
    return list;
  }, [visibleDuration, tickStep]);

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
  const selectedTrack = selectedClip ? tracks.find((track) => track.id === selectedClip.trackId) : null;
  const selected = selectedTrack
    ? selectedTrack.clips.find((clip) => clip.id === selectedClip?.clipId) ?? null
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
      <header className="arr-head">
        <div className="arr-toolbar">
          <span className="eyebrow">
            <span className="accent-dot" aria-hidden="true" />
            Arrangement
          </span>
          <span className="arr-summary">
            {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {clipCount}{' '}
            {clipCount === 1 ? 'clip' : 'clips'} · {formatDuration(totalDuration)}
          </span>
          <div className="loop-tools" role="group" aria-label="Loop range">
            {loopRange ? (
              <button
                type="button"
                className={`loop-toggle${loopEnabled ? ' is-active' : ''}`}
                onClick={() => onLoopEnabledChange(!loopEnabled)}
                disabled={disabled || isRecording}
                aria-pressed={loopEnabled}
                title={loopEnabled ? 'Turn loop playback off' : 'Turn loop playback on'}
              >
                <Repeat size={13} strokeWidth={2} aria-hidden="true" />
                <span>Loop</span>
                <span className="loop-time">
                  {formatClock(loopRange.start, true)} – {formatClock(loopRange.end, true)}
                </span>
              </button>
            ) : (
              <span className="loop-empty">
                <Repeat size={12} strokeWidth={2} aria-hidden="true" />
                Drag on the ruler to set a loop range
              </span>
            )}
          </div>
        </div>
        <div className="arr-actions">
          <button
            type="button"
            className="arr-btn arr-btn-ghost"
            onClick={onImportClick}
            disabled={disabled || isRecording || importing}
            title="Import an audio file as a clip on the armed track"
          >
            {importing ? (
              <LoaderCircle size={15} className="spin" aria-hidden="true" />
            ) : (
              <Upload size={15} strokeWidth={1.9} aria-hidden="true" />
            )}
            <span>{importing ? 'Reading audio…' : 'Import audio'}</span>
          </button>
          <button
            type="button"
            className="arr-btn arr-btn-drum"
            onClick={onAddDrumTrack}
            disabled={disabled || isRecording}
            title="Add a drum track and open the drum machine"
          >
            <Drum size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>Add drum track</span>
          </button>
          <button
            type="button"
            className="arr-btn arr-btn-solid"
            onClick={onAddTrack}
            disabled={disabled || isRecording}
          >
            <Plus size={15} strokeWidth={2.1} aria-hidden="true" />
            <span>Add track</span>
          </button>
        </div>
      </header>

      <div className="daw-scroll">
        <div className="daw">
          <div className="daw-left" ref={headerListRef}>
            <div className="daw-corner">
              <span className="panel-label light">Tracks</span>
              <span className="count-badge" aria-label={`${tracks.length} tracks`}>
                {tracks.length}
              </span>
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
                onArm={onArmTrack}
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

          <div className="daw-right">
            <div
              ref={rulerRef}
              className="daw-ruler"
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              onPointerUp={(event) => finishRulerPointer(event, false)}
              onPointerCancel={(event) => finishRulerPointer(event, true)}
              role="slider"
              tabIndex={-1}
              aria-label="Timeline ruler. Click to move the playhead. Drag to select a loop range. Drag an existing loop to move it, or drag its ends to resize it."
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
                  key={tick}
                  className="ruler-tick"
                  style={{ left: `${(tick / visibleDuration) * 100}%` }}
                >
                  {formatClock(tick)}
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
                      />
                    ))}

                    {track.clips.length === 0 && !recordingHere ? (
                      <span className="lane-empty">
                        {track.kind === 'drum'
                          ? 'Drum track — click the drum button in the track header to create a beat.'
                          : track.id === armedTrackId
                            ? 'Armed — press Record, or import audio to add a clip.'
                            : 'Empty track — arm it to record, or import audio.'}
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

      <div className="clip-strip">
        {selected && selectedTrack && selectedClip ? (
          <ClipInspector
            track={selectedTrack}
            clip={selected}
            tracks={tracks}
            disabled={disabled || isRecording}
            onUpdateClip={onUpdateClip}
            onMoveClipToTrack={onMoveClipToTrack}
            onDuplicateClip={onDuplicateClip}
            onSplitClip={onSplitClip}
            onDeleteClip={onDeleteClip}
            onOpenDrum={selected.drum ? () => onOpenDrumEditor(selectedTrack.id, selected.id) : undefined}
          />
        ) : (
          <div className="clip-hint">
            <MousePointer2 size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>
              <strong>Select a clip</strong> to split, duplicate, or delete it. Drag a clip to move
              it, or drag it onto another track. Drag the edges of a selected clip to trim it. Drag
              the ruler to set a loop range.
            </span>
            <span className="clip-hint-keys" aria-hidden="true">
              <kbd>Space</kbd> play <kbd>Delete</kbd> remove clip
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
