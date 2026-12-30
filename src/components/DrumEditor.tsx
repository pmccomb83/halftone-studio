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
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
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

const LABEL_CLASS =
  'font-mono text-[9px] font-medium uppercase tracking-[0.1em] text-muted-foreground';
const PANEL_CLASS = 'mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-[var(--line)] bg-[#14161a] px-[11px] py-2';
const TOOL_BUTTON_CLASS =
  'h-[30px] gap-1.5 rounded-md border border-[var(--line)] bg-[#1f2228] px-2.5 text-[11px] font-semibold text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#282c33] hover:text-ink';
const SEGMENT_CLASS =
  'h-7 min-w-7 rounded-md border border-[var(--line)] bg-[#1f2228] px-2 font-mono text-[11px] font-semibold text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#282c33] hover:text-ink data-[state=on]:border-[rgba(242,107,69,0.6)] data-[state=on]:bg-[rgba(242,107,69,0.18)] data-[state=on]:text-[#ffb193]';
const SLIDER_CLASS =
  'w-[120px] [&_[data-slot=slider-range]]:bg-orange-bright [&_[data-slot=slider-track]]:h-1 [&_[data-slot=slider-track]]:bg-[rgba(247,239,228,0.17)] [&_[data-slot=slider-thumb]]:size-[13px] [&_[data-slot=slider-thumb]]:border-2 [&_[data-slot=slider-thumb]]:border-[#1c1b18] [&_[data-slot=slider-thumb]]:bg-[#fbf2e6] max-sm:w-full';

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
    <div className={cn('flex min-w-0 items-center gap-[3px]', isMobileLayout && 'relative h-11 gap-0')}>
      <Button
        type="button"
        variant="ghost"
        onClick={() => auditionHit(voiceId)}
        title={`Play ${label}`}
        className={cn(
          'min-w-0 flex-1 justify-start gap-1.5 rounded-md border border-[var(--line)] bg-[#1f2228] px-1.5 pl-2 text-[11px] font-semibold whitespace-nowrap text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#282c33] hover:text-ink',
          isMobileLayout
            ? 'h-11 w-full rounded-lg pr-[22px] pl-[5px] text-[10px] leading-[1.1] whitespace-normal'
            : 'h-9',
        )}
      >
        <span
          className={cn(
            'size-[7px] shrink-0 rounded-full bg-[var(--voice-color,var(--orange))]',
            isMobileLayout && 'size-1.5',
          )}
          aria-hidden="true"
        />
        <span
          className={cn(
            'overflow-hidden text-ellipsis',
            isMobileLayout && 'line-clamp-2 whitespace-normal',
          )}
        >
          {label}
        </span>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => removeVoice(voiceId)}
        disabled={visibleVoices.length <= 1}
        title={visibleVoices.length <= 1 ? 'Keep at least one voice' : `Remove ${label}`}
        aria-label={`Remove ${label} voice`}
        className={cn(
          'w-6 rounded-md text-muted-foreground hover:border hover:border-[rgba(212,78,56,0.5)] hover:bg-[rgba(212,78,56,0.12)] hover:text-[#ff9c8a] disabled:opacity-30 disabled:hover:border-transparent disabled:hover:bg-transparent',
          isMobileLayout
            ? 'absolute top-0 right-0 h-11 w-[22px] rounded-lg'
            : 'h-9',
        )}
      >
        <X size={12} strokeWidth={2.2} aria-hidden="true" />
      </Button>
    </div>
  );

  const renderStepCell = (voiceId: DrumVoiceId, label: string, step: number) => {
    const cellVelocity = voices[voiceId]?.[step] ?? 0;
    const active = cellVelocity > 0;
    const vel = clamp(cellVelocity, 0.02, 1);
    const key = cellKey(voiceId, step);
    const selected = selection.has(key);
    const inBar = step % barSteps;
    const isBeat = inBar % beatSteps === 0;
    const isBar = step > 0 && inBar === 0;
    return (
      <button
        key={step}
        type="button"
        className={cn(
          'group relative grid touch-none place-items-center rounded-md border border-[var(--line)] bg-[#181a1f] p-0 transition-colors select-none hover:border-[var(--line-strong)] hover:bg-[#20232a]',
          isMobileLayout ? 'h-11 rounded-lg' : 'h-9',
          isBeat && 'border-l-white/26',
          isBar && 'border-l-[rgba(255,177,147,0.55)]',
          selected && 'shadow-[inset_0_0_0_2px_rgba(255,255,255,0.38)]',
          active &&
            'border-[color-mix(in_srgb,var(--voice-color,var(--orange))_65%,transparent)] bg-[color-mix(in_srgb,var(--voice-color,var(--orange))_22%,#181a1f)] hover:bg-[color-mix(in_srgb,var(--voice-color,var(--orange))_28%,#181a1f)]',
        )}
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
        <span
          aria-hidden="true"
          className={cn(
            'size-3.5 rounded-[3px] bg-white/9 transition-all group-hover:bg-white/20',
            isMobileLayout && 'size-4',
          )}
          style={
            active
              ? {
                  background: 'var(--voice-color, var(--orange))',
                  boxShadow:
                    '0 0 8px color-mix(in srgb, var(--voice-color, var(--orange)) 55%, transparent)',
                  opacity: 0.5 + vel * 0.5,
                  transform: `scale(${0.55 + vel * 0.65})`,
                }
              : undefined
          }
        />
      </button>
    );
  };

  const stepNumClass = (step: number, barStepsLocal = barSteps, beatStepsLocal = beatSteps) => {
    const inBar = step % barStepsLocal;
    return cn(
      'text-center font-mono text-[8px] text-[var(--muted-2)]',
      inBar % beatStepsLocal === 0 && 'font-medium text-[var(--ink-soft)]',
      step > 0 && inBar === 0 && 'text-[#ffb193]',
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100svh-44px)] w-[min(980px,100%)] max-w-[min(980px,calc(100%-2rem))] flex-col gap-0 overflow-y-auto rounded-[10px] border-[var(--line-strong)] bg-[#1b1e23] p-[18px_20px_16px] text-ink shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] outline-none sm:max-w-[min(980px,calc(100%-2rem))] max-sm:p-3"
      >
        <div data-modal-drag-handle className="flex items-start justify-between gap-3 pr-9">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="grid size-[42px] shrink-0 place-items-center rounded-lg border border-[rgba(242,107,69,0.35)] bg-[rgba(242,107,69,0.16)] text-orange-bright"
              aria-hidden="true"
            >
              <Drum size={20} strokeWidth={1.8} />
            </span>
            <div>
              <span className="font-mono text-[9.5px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                Drum machine
              </span>
              <DialogTitle
                id="drum-title"
                className="mt-1 text-[24px] leading-[1.1] font-bold tracking-[-0.025em] text-ink"
              >
                {mode === 'edit' ? 'Edit drum beat' : 'New drum beat'}
              </DialogTitle>
              <DialogDescription className="mt-[3px] font-mono text-[9px] tracking-[0.06em] text-muted-foreground uppercase max-sm:mt-0.5 max-sm:text-[8px]">
                {trackName}
              </DialogDescription>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="absolute top-4 right-4 rounded-md bg-white/8 text-ink hover:bg-white/16 max-sm:top-1.5 max-sm:right-1.5 max-sm:size-10"
            onClick={onClose}
            aria-label="Close drum machine"
          >
            <X size={18} />
          </Button>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-lg border border-[var(--line)] bg-[#14161a] px-[11px] py-[9px] max-sm:mt-2.5 max-sm:gap-x-2 max-sm:gap-y-1.5 max-sm:p-2">
          <div className="inline-flex items-center gap-[7px] font-mono text-[9px] font-medium tracking-[0.1em] text-muted-foreground uppercase max-sm:gap-[5px]">
            <span>Tempo</span>
            <Input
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
              className="h-[30px] w-16 rounded-md border-[var(--line-strong)] bg-[#1c1f24] px-2 font-mono text-[13px] font-medium text-ink focus-visible:border-orange focus-visible:ring-2 focus-visible:ring-[rgba(242,107,69,0.18)] max-sm:h-[38px] max-sm:w-[68px] max-sm:px-2 max-sm:text-base [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <em className="text-[var(--muted-2)] not-italic">BPM</em>
          </div>

          <ToggleGroup
            type="single"
            value={timeSig}
            onValueChange={(value) => {
              if (value) changeTimeSig(value as DrumTimeSignature);
            }}
            variant="outline"
            spacing={1}
            aria-label="Time signature"
            className="inline-flex items-center gap-1"
          >
            <span className={cn(LABEL_CLASS, 'mr-[3px] max-sm:mr-px')}>Time</span>
            {DRUM_TIME_SIGNATURES.map((sig) => (
              <ToggleGroupItem
                key={sig.id}
                value={sig.id}
                title={`${sig.beats} beats per bar in ${sig.id}`}
                className={cn(SEGMENT_CLASS, 'max-sm:h-9 max-sm:min-w-9 max-sm:px-1.5')}
              >
                {sig.id}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <ToggleGroup
            type="single"
            value={String(pattern.bars)}
            onValueChange={(value) => {
              if (value) changeBars(Number(value) as DrumBars);
            }}
            variant="outline"
            spacing={1}
            aria-label="Pattern length in bars"
            className="inline-flex items-center gap-1"
          >
            <span className={cn(LABEL_CLASS, 'mr-[3px] max-sm:mr-px')}>Bars</span>
            {DRUM_BARS_OPTIONS.map((bars) => (
              <ToggleGroupItem
                key={bars}
                value={String(bars)}
                className={cn(SEGMENT_CLASS, 'max-sm:h-9 max-sm:min-w-9 max-sm:px-1.5')}
              >
                {bars}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <span className="font-mono text-[9px] tracking-[0.03em] whitespace-nowrap text-[var(--muted-2)] max-sm:ml-auto max-sm:text-[8px]">
            {steps} steps · {pattern.bars} {pattern.bars === 1 ? 'bar' : 'bars'} · {timeSig} · 16th
            notes
          </span>

          <div className="ml-auto flex flex-wrap items-center gap-1.5 max-sm:ml-0 max-sm:flex-1 max-sm:basis-full">
            <Button
              type="button"
              variant="ghost"
              onClick={humanizeActivePattern}
              title="Vary the velocity of each beat to make the pattern sound more human"
              className={cn(TOOL_BUTTON_CLASS, 'max-sm:h-[38px] max-sm:flex-1 max-sm:gap-1 max-sm:px-[7px] max-sm:text-[10.5px]')}
            >
              <Sparkles size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Humanize</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={clearActivePattern}
              title="Clear all steps in this pattern"
              className={cn(TOOL_BUTTON_CLASS, 'max-sm:h-[38px] max-sm:flex-1 max-sm:gap-1 max-sm:px-[7px] max-sm:text-[10.5px]')}
            >
              <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Clear</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={resetActivePattern}
              title="Load the basic beat into this pattern"
              className={cn(TOOL_BUTTON_CLASS, 'max-sm:h-[38px] max-sm:flex-1 max-sm:gap-1 max-sm:px-[7px] max-sm:text-[10.5px]')}
            >
              <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Default</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-pressed={looping}
              onClick={toggleBeatLoop}
              className={cn(
                'h-[30px] gap-1.5 rounded-md border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors',
                looping
                  ? 'border-[rgba(242,107,69,0.75)] bg-[rgba(242,107,69,0.3)] text-[#fff0e8] hover:border-[rgba(242,107,69,0.75)] hover:bg-[rgba(242,107,69,0.36)] hover:text-[#fff0e8]'
                  : 'border-[rgba(242,107,69,0.45)] bg-[rgba(242,107,69,0.16)] text-[#ffb193] hover:border-[rgba(242,107,69,0.45)] hover:bg-[rgba(242,107,69,0.24)] hover:text-[#ffb193]',
                'max-sm:h-[38px] max-sm:flex-1 max-sm:gap-1 max-sm:px-[7px] max-sm:text-[10.5px]',
              )}
            >
              {looping ? (
                <Square size={13} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Play size={14} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{looping ? 'Stop beat' : 'Play beat'}</span>
            </Button>
          </div>
        </div>

        <div className={cn(PANEL_CLASS, 'max-sm:gap-1.5 max-sm:p-2')}>
          <span className={LABEL_CLASS}>Kit</span>
          <ToggleGroup
            type="single"
            value={pattern.kit}
            onValueChange={(value) => {
              if (value) selectKit(value as DrumKitId);
            }}
            variant="outline"
            spacing={1.5}
            aria-label="Drum kit presets"
            className="flex flex-wrap gap-1.5 max-sm:w-full"
          >
            {DRUM_KITS.map((kit) => (
              <ToggleGroupItem
                key={kit.id}
                value={kit.id}
                title={kit.blurb}
                className="h-7 rounded-full border border-[var(--line)] bg-[#1f2228] px-3 text-[11px] font-semibold whitespace-nowrap text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#282c33] hover:text-ink data-[state=on]:border-[rgba(242,107,69,0.6)] data-[state=on]:bg-[rgba(242,107,69,0.18)] data-[state=on]:text-[#ffb193] max-sm:h-[38px] max-sm:flex-none max-sm:px-3 max-sm:text-xs"
              >
                {kit.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="ml-auto text-[11px] leading-[1.4] text-[var(--muted-2)] max-sm:ml-0 max-sm:flex-1 max-sm:basis-full max-sm:truncate max-sm:text-[10px]">
            {currentKit.blurb}
          </span>
        </div>

        <div className={cn(PANEL_CLASS, 'max-sm:gap-1.5 max-sm:p-2')}>
          <span className={LABEL_CLASS}>Pattern</span>
          <ToggleGroup
            type="single"
            value={pattern.active}
            onValueChange={(value) => {
              if (value) selectPattern(value);
            }}
            variant="outline"
            spacing={1}
            aria-label="Pattern bank"
            className="flex flex-wrap items-center gap-[5px] max-sm:w-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-0.5"
          >
            {patternList.map((id) => (
              <ToggleGroupItem
                key={id}
                value={id}
                className="h-7 min-w-[30px] rounded-md border border-[var(--line)] bg-[#1f2228] px-2.5 font-mono text-[11px] font-semibold text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#282c33] hover:text-ink data-[state=on]:border-[rgba(242,107,69,0.6)] data-[state=on]:bg-[rgba(242,107,69,0.18)] data-[state=on]:text-[#ffb193] max-sm:h-[38px] max-sm:min-w-[38px] max-sm:flex-none max-sm:px-2.5 max-sm:text-xs"
              >
                {id}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={addPattern}
            disabled={patternList.length >= DRUM_MAX_PATTERNS}
            title="Add a new pattern"
            aria-label="Add a new pattern"
            className="h-7 min-w-[30px] rounded-md border border-[var(--line)] bg-[#1f2228] px-2.5 text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#282c33] hover:text-ink disabled:opacity-40 max-sm:h-[38px] max-sm:min-w-[38px] max-sm:flex-none"
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
          </Button>
          {patternList.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={deletePattern}
              title={`Delete pattern ${pattern.active}`}
              aria-label={`Delete pattern ${pattern.active}`}
              className="ml-1 h-7 gap-1 rounded-md border border-[var(--line)] px-2 text-[10px] font-semibold text-muted-foreground hover:border-[rgba(212,78,56,0.5)] hover:text-[#ff9c8a] max-sm:ml-0.5 max-sm:h-[38px] max-sm:flex-none max-sm:px-2.5 max-sm:text-xs"
            >
              <X size={12} strokeWidth={2} aria-hidden="true" />
              <span>Delete {pattern.active}</span>
            </Button>
          ) : null}
          <span className="ml-auto text-[11px] leading-[1.4] text-[var(--muted-2)] max-sm:ml-0 max-sm:flex-1 max-sm:basis-full max-sm:truncate max-sm:text-[10px]">
            {looping
              ? `Playing pattern ${pattern.active}. Switch patterns to hear them straight away.`
              : `Pattern ${pattern.active} is the active pattern.`}
          </span>
        </div>

        <div className={cn(PANEL_CLASS, 'gap-x-[22px] max-sm:gap-x-2.5 max-sm:gap-y-1 max-sm:p-2')}>
          <div className="inline-flex items-center gap-2 font-mono text-[9px] font-medium tracking-[0.08em] whitespace-nowrap text-muted-foreground uppercase max-sm:flex-1 max-sm:basis-full max-sm:gap-1.5">
            <span className="max-sm:flex-none max-sm:basis-[88px]">Preview volume</span>
            <Slider
              min={0}
              max={100}
              step={1}
              value={[Math.round(pattern.volume * 100)]}
              onValueChange={(next) => changeVolume((next[0] ?? 0) / 100)}
              aria-label="Preview volume"
              className={SLIDER_CLASS}
            />
            <em className="min-w-[34px] text-right text-[var(--ink-soft)] not-italic">
              {Math.round(pattern.volume * 100)}%
            </em>
          </div>
          <div className="inline-flex items-center gap-2 font-mono text-[9px] font-medium tracking-[0.08em] whitespace-nowrap text-muted-foreground uppercase max-sm:flex-1 max-sm:basis-full max-sm:gap-1.5">
            <span className="max-sm:flex-none max-sm:basis-[88px]">Velocity</span>
            <Slider
              min={0}
              max={100}
              step={1}
              value={[Math.round(velocity * 100)]}
              onValueChange={(next) => changeVelocity((next[0] ?? 0) / 100)}
              aria-label="Velocity for new and selected hits"
              className={SLIDER_CLASS}
            />
            <em className="min-w-[34px] text-right text-[var(--ink-soft)] not-italic">
              {Math.round(velocity * 100)}%
            </em>
          </div>
        </div>

        <div
          className={cn(
            'mt-3 overflow-x-auto pb-1',
            isMobileLayout ? 'mt-2.5 overflow-visible pb-0' : '',
          )}
        >
          {isMobileLayout ? (
            <div
              className="mx-auto flex w-full max-w-[500px] min-w-0 flex-col gap-2.5"
              role="group"
              aria-label={`Drum pattern ${pattern.active}, ${timeSig}, ${steps} steps`}
            >
              {mobileGroups.map(({ start, length }) => (
                <div className="flex min-w-0 flex-col gap-[3px]" key={start}>
                  <div
                    className="grid min-w-0 grid-cols-[80px_repeat(8,minmax(0,1fr))] items-center gap-0.5"
                    aria-hidden="true"
                  >
                    <span className="overflow-hidden font-mono text-[8px] tracking-[0.1em] text-ellipsis whitespace-nowrap text-[var(--muted-2)] uppercase">
                      Steps {start + 1}–{start + length}
                    </span>
                    <div className="contents">
                      {Array.from({ length: MOBILE_STEP_GROUP }, (_, offset) => {
                        if (offset >= length) {
                          return <span key={`empty-${offset}`} className="h-11 invisible" />;
                        }
                        const step = start + offset;
                        const inBar = step % barSteps;
                        const isBeat = inBar % beatSteps === 0;
                        const beatNumber = Math.floor(inBar / beatSteps) + 1;
                        return (
                          <span key={step} className={stepNumClass(step)}>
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
                        className="grid min-w-0 grid-cols-[80px_repeat(8,minmax(0,1fr))] items-center gap-0.5"
                        key={voiceId}
                        style={{ '--voice-color': VOICE_COLORS[voiceId] } as CSSProperties}
                      >
                        {renderVoiceCell(voiceId, label)}
                        <div className="contents">
                          {Array.from({ length: MOBILE_STEP_GROUP }, (_, offset) => {
                            const step = start + offset;
                            if (step >= steps) {
                              return (
                                <span
                                  key={`empty-${offset}`}
                                  className="h-11 invisible"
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
              className="flex min-w-[720px] flex-col gap-1.5"
              role="group"
              aria-label={`Drum pattern ${pattern.active}, ${timeSig}, ${steps} steps`}
              style={{ minWidth: `${118 + steps * 38}px` }}
            >
              <div
                className="grid items-center gap-1"
                aria-hidden="true"
                style={{ gridTemplateColumns: `118px repeat(${steps}, minmax(0, 1fr))` }}
              >
                <span className="pl-0.5 font-mono text-[8px] tracking-[0.1em] text-[var(--muted-2)] uppercase">
                  Voice
                </span>
                {Array.from({ length: steps }, (_, step) => {
                  const inBar = step % barSteps;
                  const isBeat = inBar % beatSteps === 0;
                  const beatNumber = Math.floor(inBar / beatSteps) + 1;
                  return (
                    <span key={step} className={stepNumClass(step)}>
                      {isBeat ? beatNumber : ''}
                    </span>
                  );
                })}
              </div>
              {visibleVoices.map((voiceId) => {
                const label = voiceLabel(voiceId);
                return (
                  <div
                    className="grid items-center gap-1"
                    key={voiceId}
                    style={{
                      gridTemplateColumns: `118px repeat(${steps}, minmax(0, 1fr))`,
                      '--voice-color': VOICE_COLORS[voiceId],
                    } as CSSProperties}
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
          <div
            className={cn(PANEL_CLASS, 'gap-x-2.5 max-sm:gap-1.5 max-sm:p-2')}
            role="group"
            aria-label="Add drum voice"
          >
            <span className={LABEL_CLASS}>Add voice</span>
            <Select
              value=""
              onValueChange={(value) => {
                if (value) addVoice(value as DrumVoiceId);
              }}
            >
              <SelectTrigger
                aria-label="Add a drum voice"
                className="h-7 min-w-[170px] max-w-[220px] rounded-md border-[var(--line-strong)] bg-[#1f2228] px-2 text-[11px] font-semibold text-[var(--ink-soft)] max-sm:h-10 max-sm:max-w-none max-sm:min-w-0 max-sm:flex-1 max-sm:text-base"
              >
                <SelectValue placeholder="Choose a voice…" />
              </SelectTrigger>
              <SelectContent>
                {addableVoices.map((voiceId) => (
                  <SelectItem key={voiceId} value={voiceId}>
                    {voiceLabel(voiceId)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 max-sm:mt-3 max-sm:flex-col max-sm:items-stretch">
          <span className="text-[11px] leading-[1.4] text-[var(--muted-2)] max-sm:text-[10px]">
            Click or tap a step to select it, then change Velocity to set its level. Double-click
            or double-tap a step to add or remove a hit. Drag across steps to paint hits. Click a
            voice name to hear it.
          </span>
          <div className="ml-auto flex items-center gap-2 max-sm:ml-0 max-sm:w-full">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              className="h-8 rounded-md px-3 text-xs font-semibold text-muted-foreground hover:bg-white/7 hover:text-ink max-sm:h-11 max-sm:flex-1"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => onApply(pattern)}
              className="h-8 gap-1.5 rounded-md border-transparent bg-gradient-to-b from-[#ff7a4d] to-[#ef5a32] px-3 text-xs font-semibold text-[#1d0e08] hover:from-[#ff8b60] hover:to-[#f26b45] max-sm:h-11 max-sm:flex-1"
            >
              <Drum size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>{mode === 'edit' ? 'Update beat' : 'Add beat to track'}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
