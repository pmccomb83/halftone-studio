import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { Drum, Play, Plus, RotateCcw, Sparkles, Square, Trash2, X } from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
import {
  DEFAULT_DRUM_BPM,
  DRUM_BARS_OPTIONS,
  DRUM_BPM_MAX,
  DRUM_BPM_MIN,
  DRUM_KITS,
  DRUM_MAX_PATTERNS,
  DRUM_SAMPLE_RATE,
  DRUM_TIME_SIGNATURES,
  DRUM_VOICES,
  activeDrumVoices,
  addDrumPattern,
  addVoiceToPattern,
  defaultDrumPattern,
  defaultDrumSection,
  emptyDrumSection,
  getDrumKit,
  humanizeDrumPattern,
  kitVoices,
  patternIds,
  patternSteps,
  removeDrumPattern,
  removeVoiceFromPattern,
  renderDrumHit,
  renderDrumPattern,
  sanitizeDrumPattern,
  setActiveDrumVoices,
  setDrumBars,
  setDrumTimeSignature,
  stepsPerBar,
  stepsPerBeat,
  syncVoicesForKit,
  voiceLabel,
} from '../audio/drums';
import { clamp } from '../lib/presets';
import { useDraggableModal } from '../lib/useDraggableModal';
import type {
  DrumBars,
  DrumKitId,
  DrumPattern,
  DrumTimeSignature,
  DrumVoiceGrid,
  DrumVoiceId,
} from '../types';

type DrumEditorProps = {
  engine: StudioEngine;
  trackName: string;
  initialPattern: DrumPattern;
  mode: 'create' | 'edit';
  onClose: () => void;
  onApply: (pattern: DrumPattern) => void;
};

function clonePattern(pattern: DrumPattern): DrumPattern {
  const safe = sanitizeDrumPattern(pattern);
  if (safe) return safe;
  const fallback = defaultDrumPattern(DEFAULT_DRUM_BPM);
  return fallback;
}

function cellKey(voice: DrumVoiceId, step: number): string {
  return `${voice}:${step}`;
}

/** Phone layout: use rows of 8 steps so a full bar fits without sideways scrolling. */
const MOBILE_STEP_GROUP = 8;

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);

  return matches;
}

const VOICE_COLORS: Record<DrumVoiceId, string> = {
  kick: '#f26b45',
  snare: '#de6d93',
  clap: '#8b7bd8',
  closedHat: '#3fa08a',
  openHat: '#5b96c9',
  rimshot: '#d99b4c',
  highTom: '#e0a93b',
  midTom: '#c98a3a',
  floorTom: '#b5733a',
  crash: '#f08d5c',
  ride: '#d6b25e',
  rideBell: '#e7c76f',
  splash: '#6fbfb0',
  china: '#b08bd8',
  cowbell: '#a3b85c',
};

type DragState = {
  startKey: string;
  voice: DrumVoiceId;
  step: number;
  targetOn: boolean;
  painting: boolean;
  visited: Set<string>;
};

/** Two clicks or taps on the same step within this time add or remove a hit. */
const DOUBLE_TAP_MS = 350;

/** Step sequencer for creating and editing drum clips. */
export function DrumEditor({
  engine,
  trackName,
  initialPattern,
  mode,
  onClose,
  onApply,
}: DrumEditorProps) {
  const [pattern, setPattern] = useState<DrumPattern>(() => clonePattern(initialPattern));
  const [bpmText, setBpmText] = useState(String(initialPattern.bpm));
  const [looping, setLooping] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [velocity, setVelocity] = useState(0.9);
  const isMobileLayout = useMediaQuery('(max-width: 760px)');
  const dragRef = useRef<DragState | null>(null);
  const lastTapRef = useRef<{ key: string; time: number } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragProps = useDraggableModal(dialogRef);

  const timeSig = pattern.timeSig;
  const beatSteps = stepsPerBeat(timeSig);
  const barSteps = stepsPerBar(timeSig);
  const steps = patternSteps(pattern.bars, timeSig);
  const voices = activeDrumVoices(pattern);
  const patternList = patternIds(pattern);
  const availableVoices = kitVoices(pattern.kit);
  const visibleVoices = pattern.voiceIds.filter((id) => availableVoices.includes(id));
  const addableVoices = availableVoices.filter((id) => !pattern.voiceIds.includes(id));
  const mobileGroups = Array.from({ length: Math.ceil(steps / MOBILE_STEP_GROUP) }, (_, index) => {
    const start = index * MOBILE_STEP_GROUP;
    return { start, length: Math.min(MOBILE_STEP_GROUP, steps - start) };
  });

  const hitSamples = useMemo(() => {
    const samples = {} as Record<DrumVoiceId, Float32Array>;
    for (const voice of DRUM_VOICES) {
      samples[voice.id] = renderDrumHit(voice.id, DRUM_SAMPLE_RATE, pattern.kit);
    }
    return samples;
  }, [pattern.kit]);

  const currentKit = getDrumKit(pattern.kit);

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
    engine.setPreviewVolume(pattern.volume);
  }, [engine, pattern.volume]);

  const auditionHit = (voice: DrumVoiceId) => {
    void engine.previewSample(hitSamples[voice], DRUM_SAMPLE_RATE).catch(() => undefined);
  };


  useEffect(() => {
    return () => {
      engine.stopPreviewLoop();
    };
  }, [engine]);

  // Re-render the loop when the pattern, bars, kit, active pattern or tempo
  // changes, so edits and pattern switches are heard straight away.
  useEffect(() => {
    if (!looping) return;
    const rendered = renderDrumPattern(pattern, DRUM_SAMPLE_RATE);
    engine.updatePreviewLoop(rendered.data, DRUM_SAMPLE_RATE, rendered.duration);
    // Volume changes are applied through setPreviewVolume, not by rebuilding the loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    looping,
    engine,
    pattern.bpm,
    pattern.bars,
    pattern.kit,
    pattern.active,
    pattern.patterns,
  ]);

  const toggleBeatLoop = () => {
    if (looping) {
      engine.stopPreviewLoop();
      setLooping(false);
      return;
    }
    const rendered = renderDrumPattern(pattern, DRUM_SAMPLE_RATE);
    setLooping(true);
    void engine.startPreviewLoop(rendered.data, DRUM_SAMPLE_RATE, rendered.duration).catch(() =>
      setLooping(false),
    );
  };

  const selectKit = (kit: DrumKitId) => {
    if (kit === pattern.kit) return;
    setPattern((previous) => syncVoicesForKit(previous, kit));
    setSelection(new Set());
    const preview = renderDrumHit('kick', DRUM_SAMPLE_RATE, kit);
    if (preview.length > 0) {
      void engine.previewSample(preview, DRUM_SAMPLE_RATE).catch(() => undefined);
    }
  };

  const addVoice = (voice: DrumVoiceId) => {
    setPattern((previous) => addVoiceToPattern(previous, voice));
    setSelection(new Set());
  };

  const removeVoice = (voice: DrumVoiceId) => {
    setPattern((previous) => removeVoiceFromPattern(previous, voice));
    setSelection(new Set());
  };

  const setCellVelocity = (voice: DrumVoiceId, step: number, value: number, audition: boolean) => {
    setPattern((previous) => {
      const current = activeDrumVoices(previous);
      const grid = current[voice];
      if (!grid || (grid[step] ?? 0) === value) return previous;
      const next: DrumVoiceGrid = {
        ...current,
        [voice]: grid.map((cell, index) => (index === step ? value : cell)),
      };
      return setActiveDrumVoices(previous, next);
    });
    if (audition) auditionHit(voice);
  };

  const selectCell = (voice: DrumVoiceId, step: number) => {
    const key = cellKey(voice, step);
    setSelection(new Set([key]));
    const cellVelocity = voices[voice]?.[step] ?? 0;
    if (cellVelocity > 0) setVelocity(clamp(cellVelocity, 0.02, 1));
  };

  const toggleCell = (voice: DrumVoiceId, step: number) => {
    const key = cellKey(voice, step);
    const isOn = (voices[voice]?.[step] ?? 0) > 0;
    setSelection(new Set([key]));
    setCellVelocity(voice, step, isOn ? 0 : velocity, !isOn);
  };

  const toggleCellByKey = (voice: DrumVoiceId, step: number) => {
    toggleCell(voice, step);
  };

  const startDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    voice: DrumVoiceId,
    step: number,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const isOn = (voices[voice]?.[step] ?? 0) > 0;
    dragRef.current = {
      startKey: cellKey(voice, step),
      voice,
      step,
      targetOn: !isOn,
      painting: false,
      visited: new Set(),
    };
  };

  const continueDrag = (voice: DrumVoiceId, step: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    const key = cellKey(voice, step);
    if (key === drag.startKey || drag.visited.has(key)) return;
    if (!drag.painting) {
      drag.painting = true;
      drag.visited.add(drag.startKey);
      setCellVelocity(drag.voice, drag.step, drag.targetOn ? velocity : 0, drag.targetOn);
      setSelection(new Set([drag.startKey]));
    }
    drag.visited.add(key);
    setSelection((previous) => {
      const next = new Set(previous);
      next.add(key);
      return next;
    });
    setCellVelocity(voice, step, drag.targetOn ? velocity : 0, drag.targetOn);
  };

  useEffect(() => {
    const endDrag = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      if (drag.painting) {
        lastTapRef.current = null;
        return;
      }
      const now = performance.now();
      const last = lastTapRef.current;
      const isDouble = last !== null && last.key === drag.startKey && now - last.time < DOUBLE_TAP_MS;
      lastTapRef.current = isDouble ? null : { key: drag.startKey, time: now };
      if (isDouble) {
        toggleCell(drag.voice, drag.step);
      } else {
        selectCell(drag.voice, drag.step);
      }
    };
    const cancelDrag = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', cancelDrag);
    return () => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', cancelDrag);
    };
  });

  const applyBpmText = (text: string) => {
    setBpmText(text);
    const value = Number(text);
    if (Number.isFinite(value) && value >= DRUM_BPM_MIN && value <= DRUM_BPM_MAX) {
      setPattern((previous) => ({ ...previous, bpm: Math.round(value) }));
    }
  };

  const commitBpm = () => {
    const value = Number(bpmText);
    const bpm =
      Number.isFinite(value) && bpmText.trim() !== ''
        ? clamp(Math.round(value), DRUM_BPM_MIN, DRUM_BPM_MAX)
        : pattern.bpm;
    setBpmText(String(bpm));
    setPattern((previous) => (previous.bpm === bpm ? previous : { ...previous, bpm }));
  };

  const changeVolume = (value: number) => {
    const volume = clamp(value, 0, 1);
    setPattern((previous) => ({ ...previous, volume }));
    engine.setPreviewVolume(volume);
  };

  const changeVelocity = (value: number) => {
    const nextVelocity = clamp(value, 0, 1);
    setVelocity(nextVelocity);
    if (selection.size === 0) return;
    setPattern((previous) => {
      const current = activeDrumVoices(previous);
      const next: DrumVoiceGrid = { ...current };
      let changed = false;
      for (const key of selection) {
        const [voiceId, stepText] = key.split(':');
        const voice = voiceId as DrumVoiceId;
        const step = Number(stepText);
        const grid = current[voice];
        if (!grid || step < 0 || step >= grid.length) continue;
        if (grid[step] <= 0 || grid[step] === nextVelocity) continue;
        if (next[voice] === current[voice]) next[voice] = current[voice].slice();
        next[voice][step] = nextVelocity;
        changed = true;
      }
      return changed ? setActiveDrumVoices(previous, next) : previous;
    });
  };

  const changeBars = (bars: DrumBars) => {
    setPattern((previous) => setDrumBars(previous, bars));
    setSelection(new Set());
  };

  const changeTimeSig = (nextTimeSig: DrumTimeSignature) => {
    setPattern((previous) => setDrumTimeSignature(previous, nextTimeSig));
    setSelection(new Set());
  };

  const selectPattern = (id: string) => {
    if (id === pattern.active) return;
    setPattern((previous) => ({ ...previous, active: id }));
    setSelection(new Set());
  };

  const addPattern = () => {
    setPattern((previous) => addDrumPattern(previous));
    setSelection(new Set());
  };

  const deletePattern = () => {
    setPattern((previous) => removeDrumPattern(previous, previous.active));
    setSelection(new Set());
  };

  const clearActivePattern = () => {
    setPattern((previous) =>
      setActiveDrumVoices(previous, emptyDrumSection(previous.bars, previous.timeSig).voices),
    );
    setSelection(new Set());
  };

  const resetActivePattern = () => {
    setPattern((previous) =>
      setActiveDrumVoices(
        previous,
        defaultDrumSection(previous.bars, previous.kit, previous.timeSig).voices,
      ),
    );
    setSelection(new Set());
  };

  const humanizeActivePattern = () => {
    setPattern((previous) => humanizeDrumPattern(previous));
    setSelection(new Set());
  };

  const renderVoiceCell = (voiceId: DrumVoiceId, label: string) => (
    <div className="drum-voice-cell">
      <button
        type="button"
        className="drum-voice"
        onClick={() => auditionHit(voiceId)}
        title={`Play ${label}`}
      >
        <span className="drum-voice-dot" aria-hidden="true" />
        <span className="drum-voice-name">{label}</span>
      </button>
      <button
        type="button"
        className="drum-voice-remove"
        onClick={() => removeVoice(voiceId)}
        disabled={visibleVoices.length <= 1}
        title={
          visibleVoices.length <= 1 ? 'Keep at least one voice' : `Remove ${label}`
        }
        aria-label={`Remove ${label} voice`}
      >
        <X size={12} strokeWidth={2.2} aria-hidden="true" />
      </button>
    </div>
  );

  const renderStepCell = (voiceId: DrumVoiceId, label: string, step: number) => {
    const cellVelocity = voices[voiceId]?.[step] ?? 0;
    const active = cellVelocity > 0;
    const key = cellKey(voiceId, step);
    const selected = selection.has(key);
    const inBar = step % barSteps;
    return (
      <button
        key={step}
        type="button"
        className={`drum-cell${active ? ' is-on' : ''}${
          inBar % beatSteps === 0 ? ' is-beat' : ''
        }${step > 0 && inBar === 0 ? ' is-bar' : ''}${
          selected ? ' is-selected' : ''
        }`}
        style={
          active
            ? ({ '--vel': clamp(cellVelocity, 0.02, 1).toFixed(2) } as CSSProperties)
            : undefined
        }
        aria-pressed={active}
        aria-label={`${label} bar ${Math.floor(step / barSteps) + 1}, beat ${
          Math.floor(inBar / beatSteps) + 1
        }${active ? `, velocity ${Math.round(cellVelocity * 100)} percent` : ''}`}
        onPointerDown={(event) => startDrag(event, voiceId, step)}
        onPointerEnter={() => continueDrag(voiceId, step)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            toggleCellByKey(voiceId, step);
          }
        }}
      >
        <span aria-hidden="true" />
      </button>
    );
  };

  return (
    <div
      className="modal-backdrop drum-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="drum-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drum-title"
        tabIndex={-1}
        ref={dialogRef}
        {...dragProps}
      >
        <div className="drum-head" data-modal-drag-handle>
          <div className="drum-heading">
            <span className="drum-badge" aria-hidden="true">
              <Drum size={20} strokeWidth={1.8} />
            </span>
            <div>
              <span className="eyebrow">Drum machine</span>
              <h2 id="drum-title">{mode === 'edit' ? 'Edit drum beat' : 'New drum beat'}</h2>
              <p className="drum-sub">{trackName}</p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Close drum machine"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drum-toolbar">
          <label className="drum-tempo">
            <span>Tempo</span>
            <input
              type="number"
              min={DRUM_BPM_MIN}
              max={DRUM_BPM_MAX}
              step={1}
              value={bpmText}
              onChange={(event) => applyBpmText(event.target.value)}
              onBlur={commitBpm}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
              aria-label="Tempo in beats per minute"
            />
            <em>BPM</em>
          </label>
          <div className="drum-bars drum-time-sig" role="group" aria-label="Time signature">
            <span className="drum-bars-label">Time</span>
            {DRUM_TIME_SIGNATURES.map((sig) => (
              <button
                key={sig.id}
                type="button"
                className={`drum-bars-btn${timeSig === sig.id ? ' is-active' : ''}`}
                aria-pressed={timeSig === sig.id}
                title={`${sig.beats} beats per bar in ${sig.id}`}
                onClick={() => changeTimeSig(sig.id)}
              >
                {sig.id}
              </button>
            ))}
          </div>
          <div className="drum-bars drum-bars-count" role="group" aria-label="Pattern length in bars">
            <span className="drum-bars-label">Bars</span>
            {DRUM_BARS_OPTIONS.map((bars) => (
              <button
                key={bars}
                type="button"
                className={`drum-bars-btn${pattern.bars === bars ? ' is-active' : ''}`}
                aria-pressed={pattern.bars === bars}
                onClick={() => changeBars(bars)}
              >
                {bars}
              </button>
            ))}
          </div>
          <span className="drum-length">
            {steps} steps · {pattern.bars} {pattern.bars === 1 ? 'bar' : 'bars'} · {timeSig} · 16th
            notes
          </span>
          <div className="drum-tools">
            <button
              type="button"
              className="drum-tool-btn"
              onClick={humanizeActivePattern}
              title="Vary the velocity of each beat to make the pattern sound more human"
            >
              <Sparkles size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Humanize</span>
            </button>
            <button
              type="button"
              className="drum-tool-btn"
              onClick={clearActivePattern}
              title="Clear all steps in this pattern"
            >
              <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Clear</span>
            </button>
            <button
              type="button"
              className="drum-tool-btn"
              onClick={resetActivePattern}
              title="Load the basic beat into this pattern"
            >
              <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Default</span>
            </button>
            <button
              type="button"
              className={`drum-play-btn${looping ? ' is-playing' : ''}`}
              aria-pressed={looping}
              onClick={toggleBeatLoop}
            >
              {looping ? (
                <Square size={13} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Play size={14} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{looping ? 'Stop beat' : 'Play beat'}</span>
            </button>
          </div>
        </div>

        <div className="drum-kits" role="group" aria-label="Drum kit presets">
          <span className="drum-kits-label">Kit</span>
          <div className="drum-kit-row">
            {DRUM_KITS.map((kit) => (
              <button
                key={kit.id}
                type="button"
                className={`drum-kit-chip${pattern.kit === kit.id ? ' is-active' : ''}`}
                aria-pressed={pattern.kit === kit.id}
                title={kit.blurb}
                onClick={() => selectKit(kit.id)}
              >
                {kit.name}
              </button>
            ))}
          </div>
          <span className="drum-kit-blurb">{currentKit.blurb}</span>
        </div>

        <div className="drum-patterns" role="group" aria-label="Pattern bank">
          <span className="drum-kits-label">Pattern</span>
          <div className="drum-pattern-tabs">
            {patternList.map((id) => (
              <button
                key={id}
                type="button"
                className={`drum-pattern-tab${pattern.active === id ? ' is-active' : ''}`}
                aria-pressed={pattern.active === id}
                onClick={() => selectPattern(id)}
              >
                {id}
              </button>
            ))}
            <button
              type="button"
              className="drum-pattern-add"
              onClick={addPattern}
              disabled={patternList.length >= DRUM_MAX_PATTERNS}
              title="Add a new pattern"
              aria-label="Add a new pattern"
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
            </button>
            {patternList.length > 1 ? (
              <button
                type="button"
                className="drum-pattern-remove"
                onClick={deletePattern}
                title={`Delete pattern ${pattern.active}`}
                aria-label={`Delete pattern ${pattern.active}`}
              >
                <X size={12} strokeWidth={2} aria-hidden="true" />
                <span>Delete {pattern.active}</span>
              </button>
            ) : null}
          </div>
          <span className="drum-kit-blurb">
            {looping
              ? `Playing pattern ${pattern.active}. Switch patterns to hear them straight away.`
              : `Pattern ${pattern.active} is the active pattern.`}
          </span>
        </div>

        <div className="drum-levels">
          <label className="drum-slider">
            <span>Preview volume</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(pattern.volume * 100)}
              style={{ '--fill': `${Math.round(pattern.volume * 100)}%` } as CSSProperties}
              onChange={(event) => changeVolume(Number(event.target.value) / 100)}
              aria-label="Preview volume"
            />
            <em>{Math.round(pattern.volume * 100)}%</em>
          </label>
          <label className="drum-slider">
            <span>Velocity</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(velocity * 100)}
              style={{ '--fill': `${Math.round(velocity * 100)}%` } as CSSProperties}
              onChange={(event) => changeVelocity(Number(event.target.value) / 100)}
              aria-label="Velocity for new and selected hits"
            />
            <em>{Math.round(velocity * 100)}%</em>
          </label>
        </div>

        <div className="drum-grid-scroll">
          {isMobileLayout ? (
            <div
              className="drum-grid drum-grid-mobile"
              role="group"
              aria-label={`Drum pattern ${pattern.active}, ${timeSig}, ${steps} steps`}
            >
              {mobileGroups.map(({ start, length }) => (
                <div className="drum-mobile-group" key={start}>
                  <div className="drum-mobile-row drum-mobile-row-head" aria-hidden="true">
                    <span className="drum-voice-label">
                      Steps {start + 1}–{start + length}
                    </span>
                    <div className="drum-mobile-cells">
                      {Array.from({ length: MOBILE_STEP_GROUP }, (_, offset) => {
                        if (offset >= length) {
                          return <span key={`empty-${offset}`} className="drum-cell-empty" />;
                        }
                        const step = start + offset;
                        const inBar = step % barSteps;
                        const isBeat = inBar % beatSteps === 0;
                        const beatNumber = Math.floor(inBar / beatSteps) + 1;
                        return (
                          <span
                            key={step}
                            className={`drum-step-num${isBeat ? ' is-beat' : ''}${
                              step > 0 && inBar === 0 ? ' is-bar' : ''
                            }`}
                          >
                            {isBeat ? beatNumber : ''}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  {visibleVoices.map((voiceId) => {
                    const label = voiceLabel(voiceId);
                    return (
                      <div
                        className="drum-mobile-row"
                        key={voiceId}
                        style={{ '--voice-color': VOICE_COLORS[voiceId] } as CSSProperties}
                      >
                        {renderVoiceCell(voiceId, label)}
                        <div className="drum-mobile-cells">
                          {Array.from({ length: MOBILE_STEP_GROUP }, (_, offset) => {
                            const step = start + offset;
                            if (step >= steps) {
                              return (
                                <span
                                  key={`empty-${offset}`}
                                  className="drum-cell-empty"
                                  aria-hidden="true"
                                />
                              );
                            }
                            return renderStepCell(voiceId, label, step);
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            <div
              className="drum-grid"
              role="group"
              aria-label={`Drum pattern ${pattern.active}, ${timeSig}, ${steps} steps`}
              style={{
                '--drum-steps': steps,
                minWidth: `${118 + steps * 38}px`,
              } as CSSProperties}
            >
              <div className="drum-row drum-row-head" aria-hidden="true">
                <span className="drum-voice-label">Voice</span>
                {Array.from({ length: steps }, (_, step) => {
                  const inBar = step % barSteps;
                  const isBeat = inBar % beatSteps === 0;
                  const beatNumber = Math.floor(inBar / beatSteps) + 1;
                  return (
                    <span
                      key={step}
                      className={`drum-step-num${isBeat ? ' is-beat' : ''}${
                        step > 0 && inBar === 0 ? ' is-bar' : ''
                      }`}
                    >
                      {isBeat ? beatNumber : ''}
                    </span>
                  );
                })}
              </div>
              {visibleVoices.map((voiceId) => {
                const label = voiceLabel(voiceId);
                return (
                  <div
                    className="drum-row"
                    key={voiceId}
                    style={{ '--voice-color': VOICE_COLORS[voiceId] } as CSSProperties}
                  >
                    {renderVoiceCell(voiceId, label)}
                    {Array.from({ length: steps }, (_, step) =>
                      renderStepCell(voiceId, label, step),
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {addableVoices.length > 0 ? (
          <div className="drum-voices" role="group" aria-label="Add drum voice">
            <span className="drum-kits-label">Add voice</span>
            <select
              value=""
              onChange={(event) => {
                const value = event.target.value as DrumVoiceId;
                if (value) addVoice(value);
              }}
              aria-label="Add a drum voice"
            >
              <option value="">Choose a voice…</option>
              {addableVoices.map((voiceId) => (
                <option key={voiceId} value={voiceId}>
                  {voiceLabel(voiceId)}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="drum-foot">
          <span className="drum-hint">
            Click or tap a step to select it, then change Velocity to set its level. Double-click
            or double-tap a step to add or remove a hit. Drag across steps to paint hits. Click a
            voice name to hear it.
          </span>
          <div className="drum-actions">
            <button type="button" className="ghost-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="export-submit" onClick={() => onApply(pattern)}>
              <Drum size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>{mode === 'edit' ? 'Update beat' : 'Add beat to track'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
