import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  LoaderCircle,
  Pause,
  Play,
  Repeat,
  SkipBack,
  Square,
  Volume2,
} from 'lucide-react';
import type { MetronomeSound, StudioEngine } from '../audio/engine';
import { DRUM_BPM_MAX, DRUM_BPM_MIN, sanitizeTempo } from '../audio/drums';
import { formatSigned, shortSongKey, SONG_KEY_GROUPS } from '../lib/presets';
import type { DrumTimeSignature, LoopRange, SongKey } from '../types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Timecode } from './Timecode';

type TransportBarProps = {
  engine: StudioEngine;
  isPlaying: boolean;
  isRecording: boolean;
  transportBusy: boolean;
  disabled: boolean;
  hasAudio: boolean;
  loopRange: LoopRange | null;
  loopEnabled: boolean;
  songKey: SongKey;
  songKeyDisabled: boolean;
  tempo: number;
  tempoDisabled: boolean;
  timeSignature: DrumTimeSignature;
  metronomeOn: boolean;
  metronomeVolume: number;
  metronomeSound: MetronomeSound;
  metronomePreviewing: boolean;
  metronomeMenuOpen: boolean;
  countInBars: 0 | 1 | 2;
  countingIn: boolean;
  onPlayPause: () => void;
  onResetPlayhead: () => void;
  onStop: () => void;
  onLoopToggle: () => void;
  onRecordToggle: () => void;
  onSongKeyChange: (key: SongKey) => void;
  onTempoChange: (bpm: number) => void;
  onTimeSignatureChange: (timeSignature: DrumTimeSignature) => void;
  onMetronomeToggle: () => void;
  onMetronomeMenuChange: (open: boolean) => void;
  onMetronomeVolumeChange: (volume: number) => void;
  onMetronomeSoundChange: (sound: MetronomeSound) => void;
  onMetronomePreviewToggle: () => void;
  onCountInChange: (bars: 0 | 1 | 2) => void;
};

const METRONOME_SOUND_OPTIONS: Array<{ value: MetronomeSound; label: string }> = [
  { value: 'default', label: 'Default' },
  { value: 'bright', label: 'Bright' },
  { value: 'soft', label: 'Soft' },
];

const COUNT_IN_OPTIONS: Array<{ value: 0 | 1 | 2; label: string }> = [
  { value: 0, label: 'Off' },
  { value: 1, label: '1 Bar' },
  { value: 2, label: '2 Bars' },
];

const TIME_SIGNATURE_OPTIONS: DrumTimeSignature[] = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8'];

const TRANSPORT_BUTTON =
  'size-7 rounded-[5px] border border-transparent p-0 text-[var(--ink-soft)] hover:border-border hover:bg-[#2a2f37] hover:text-foreground max-[760px]:size-10 max-[560px]:size-8 max-[359px]:size-7';
const TRANSPORT_BUTTON_ACTIVE =
  'border-[rgba(242,107,69,0.55)] bg-[rgba(242,107,69,0.2)] text-[#ffb193] hover:border-[rgba(242,107,69,0.55)] hover:bg-[rgba(242,107,69,0.2)] hover:text-[#ffb193]';
const DARK_SELECT =
  'h-[26px] gap-0.5 rounded-[5px] border-0 bg-[#14161a] px-1.5 font-mono text-[11.5px] font-semibold text-foreground shadow-none focus-visible:ring-2 focus-visible:ring-orange [&_svg]:size-3 [&_svg]:text-muted-foreground [&_svg]:opacity-70';
const DARK_SLIDER =
  '**:data-[slot=slider-track]:h-1 **:data-[slot=slider-track]:bg-[#2a2f37] **:data-[slot=slider-range]:bg-orange-bright **:data-[slot=slider-thumb]:size-3.5 **:data-[slot=slider-thumb]:border-orange-bright **:data-[slot=slider-thumb]:bg-orange-bright **:data-[slot=slider-thumb]:ring-orange-bright/40';
const NUMBER_INPUT =
  'h-full w-10 rounded-none border-0 bg-transparent p-0 text-right font-mono text-xs font-semibold text-foreground shadow-none focus-visible:ring-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none max-[760px]:text-base max-[560px]:w-7 max-[560px]:text-[14px]';
const SECTION_TITLE = 'text-[13px] font-semibold tracking-[0.01em] text-foreground';
const SECTION_NOTE = 'text-[10.5px] leading-[1.4] text-[var(--muted-2)]';

/** A small pendulum metronome glyph for the transport button. */
function MetronomeIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.2 3.5h5.6l4.3 17H4.9l4.3-17Z" />
      <path d="M12 17 16.6 5.4" />
      <circle cx="15.3" cy="8.6" r="1.15" fill="currentColor" stroke="none" />
      <path d="M8.4 17.2h7.2" />
    </svg>
  );
}

/** Header transport controls: transport, time, tempo, time signature, and metronome. */
export function TransportBar({
  engine,
  isPlaying,
  isRecording,
  transportBusy,
  disabled,
  hasAudio,
  loopRange,
  loopEnabled,
  songKey,
  songKeyDisabled,
  tempo,
  tempoDisabled,
  timeSignature,
  metronomeOn,
  metronomeVolume,
  metronomeSound,
  metronomePreviewing,
  metronomeMenuOpen,
  countInBars,
  countingIn,
  onPlayPause,
  onResetPlayhead,
  onStop,
  onLoopToggle,
  onRecordToggle,
  onSongKeyChange,
  onTempoChange,
  onTimeSignatureChange,
  onMetronomeToggle,
  onMetronomeMenuChange,
  onMetronomeVolumeChange,
  onMetronomeSoundChange,
  onMetronomePreviewToggle,
  onCountInChange,
}: TransportBarProps) {
  const [tempoText, setTempoText] = useState(String(tempo));
  const [dragTempo, setDragTempo] = useState<number | null>(null);
  const metronomeControlRef = useRef<HTMLDivElement>(null);
  const tapTimesRef = useRef<number[]>([]);
  const [tapBpm, setTapBpm] = useState<number | null>(null);
  const [menuFixed, setMenuFixed] = useState<{
    position: 'fixed';
    top: number;
    right: number;
  } | null>(null);

  useEffect(() => {
    setTempoText(String(tempo));
    setDragTempo(null);
  }, [tempo]);

  useEffect(() => {
    if (metronomeMenuOpen || tempoDisabled) {
      tapTimesRef.current = [];
      setTapBpm(null);
    }
  }, [metronomeMenuOpen, tempoDisabled]);

  // On phones the transport row scrolls sideways, which would clip the menu.
  // Pin the menu to the window instead so it stays visible.
  useEffect(() => {
    if (!metronomeMenuOpen || !window.matchMedia('(max-width: 560px)').matches) {
      setMenuFixed(null);
      return;
    }
    const rect = metronomeControlRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuFixed({
      position: 'fixed',
      top: Math.round(rect.bottom + 10),
      right: Math.max(8, Math.round(window.innerWidth - rect.right)),
    });
  }, [metronomeMenuOpen]);

  useEffect(() => {
    if (!metronomeMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!metronomeControlRef.current?.contains(event.target as Node)) {
        onMetronomeMenuChange(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onMetronomeMenuChange(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [metronomeMenuOpen, onMetronomeMenuChange]);

  const tapTempo = () => {
    if (tempoDisabled) return;
    const now = performance.now();
    const times = tapTimesRef.current;
    if (times.length > 0 && now - times[times.length - 1] > 2000) times.length = 0;
    times.push(now);
    if (times.length > 6) times.shift();
    if (times.length < 2) return;
    let total = 0;
    for (let i = 1; i < times.length; i += 1) total += times[i] - times[i - 1];
    const bpm = Math.round(60000 / (total / (times.length - 1)));
    if (bpm < DRUM_BPM_MIN || bpm > DRUM_BPM_MAX) return;
    setTapBpm(bpm);
    if (bpm !== tempo) onTempoChange(bpm);
  };

  const volumeDb = metronomeVolume <= 0.001 ? null : 20 * Math.log10(metronomeVolume);
  const volumeLabel = volumeDb === null ? '−∞ dB' : formatSigned(volumeDb, 1, ' dB');

  const changeTempoText = (text: string) => {
    setTempoText(text);
    const value = Number(text);
    if (text.trim() === '' || !Number.isFinite(value)) return;
    if (value < DRUM_BPM_MIN || value > DRUM_BPM_MAX) return;
    const next = Math.round(value);
    if (next !== tempo) onTempoChange(next);
  };

  const commitTempo = () => {
    const value = Number(tempoText);
    const next =
      tempoText.trim() !== '' && Number.isFinite(value) ? sanitizeTempo(value) : tempo;
    setTempoText(String(next));
    if (next !== tempo) onTempoChange(next);
  };

  const showStop = isPlaying || isRecording;
  const recordDisabled = (transportBusy && !countingIn) || disabled;
  const loopActive = loopEnabled && Boolean(loopRange);
  const loopDisabled = !loopRange || isRecording || transportBusy || disabled;

  return (
    <div
      className="flex min-w-0 flex-auto flex-wrap items-center justify-center gap-1.5 text-foreground max-[560px]:flex-nowrap max-[560px]:justify-center-safe max-[560px]:gap-2 max-[560px]:overflow-x-auto max-[560px]:[scrollbar-width:none] max-[379px]:gap-1 max-[359px]:gap-0"
      role="group"
      aria-label="Transport and recording controls"
    >
      <div
        className="flex flex-none items-center gap-[3px] rounded-[7px] border border-border bg-secondary p-[3px] max-[560px]:gap-1 max-[560px]:p-0.5 max-[379px]:gap-0.5 max-[359px]:p-px"
        role="group"
        aria-label="Transport"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={TRANSPORT_BUTTON}
          onClick={onResetPlayhead}
          disabled={isRecording || transportBusy || disabled || (!isPlaying && engine.getPosition() <= 0.001)}
          aria-label="Rewind to the beginning"
          title="Rewind to start (Home)"
        >
          <SkipBack size={15} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(TRANSPORT_BUTTON, isPlaying && TRANSPORT_BUTTON_ACTIVE)}
          onClick={onPlayPause}
          disabled={!hasAudio || transportBusy || disabled}
          aria-label={isPlaying ? 'Pause playback' : 'Play arrangement'}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
        >
          {isPlaying ? (
            <Pause size={17} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Play size={17} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
          )}
        </Button>
        {showStop ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={TRANSPORT_BUTTON}
            onClick={onStop}
            disabled={
              (!isPlaying && !isRecording && engine.getPosition() <= 0.001) ||
              transportBusy ||
              disabled
            }
            aria-label="Stop and return to start"
            title="Stop and return to start"
          >
            <Square size={13} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            'size-6 flex-none justify-center gap-0 rounded-[5px] border border-white/20 bg-[linear-gradient(180deg,#ff7447,#ef5229)] p-0 text-[#200e07] shadow-[0_10px_24px_-10px_rgba(242,92,51,0.8),0_1px_0_rgba(255,255,255,0.35)_inset] hover:border-white/20 hover:bg-[linear-gradient(180deg,#ff814f,#f25a31)] hover:text-[#200e07] active:scale-[0.985] disabled:opacity-60 max-[760px]:size-7',
            isRecording &&
              'border-[#f8efe3] bg-[#f8efe3] text-[var(--ink)] shadow-[0_0_0_4px_rgba(242,92,51,0.24),0_12px_24px_-12px_rgba(0,0,0,0.6)] hover:border-[#f8efe3] hover:bg-[#f8efe3] hover:text-[var(--ink)]',
          )}
          onClick={onRecordToggle}
          disabled={recordDisabled}
          aria-pressed={isRecording}
          aria-label={
            countingIn
              ? 'Cancel count-in'
              : isRecording
                ? 'Stop recording and save clip'
                : 'Start recording on the selected track at the playhead'
          }
          title={
            countingIn
              ? 'Count-in is playing. Click to cancel.'
              : isRecording
                ? 'Stop recording and save the clip'
                : 'Record at the playhead on the selected track'
          }
        >
          <span className="grid size-4 place-items-center" aria-hidden="true">
            {transportBusy && !isRecording ? (
              <LoaderCircle size={17} className="animate-spin" />
            ) : isRecording ? (
              <span className="size-3 rounded-[3px] bg-[#200e07]" />
            ) : (
              <span className="size-2.5 rounded-full bg-[#ff5a3c] transition-colors group-hover/button:bg-[#ff775c]" />
            )}
          </span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(TRANSPORT_BUTTON, loopActive && TRANSPORT_BUTTON_ACTIVE)}
          onClick={onLoopToggle}
          disabled={loopDisabled}
          aria-pressed={loopActive}
          aria-label={loopActive ? 'Turn off the loop range' : 'Loop the selected range'}
          title={
            !loopRange
              ? 'Drag on the ruler to set a loop range first'
              : loopActive
                ? 'Loop is on for the selected range. Click to turn it off.'
                : 'Loop the selected range'
          }
        >
          <Repeat size={15} strokeWidth={1.9} aria-hidden="true" />
        </Button>
      </div>

      <div className="flex h-[34px] flex-none items-center rounded-[7px] border border-border bg-secondary px-2 max-[760px]:hidden">
        <Timecode engine={engine} />
      </div>

      <Select
        value={songKey || undefined}
        onValueChange={(next) => onSongKeyChange(next as SongKey)}
        disabled={songKeyDisabled}
      >
        <SelectTrigger
          aria-label="Song key"
          title="Song key. Changing between keys transposes audio clips."
          className={cn(
            DARK_SELECT,
            'h-[34px] min-w-[calc(3ch+26px)] max-[760px]:h-10! max-[760px]:min-w-[calc(3ch+30px)] max-[760px]:px-2 max-[760px]:text-[15px] max-[560px]:min-w-[calc(3ch+26px)] max-[560px]:flex-none max-[560px]:px-1.5 max-[560px]:text-[14px] max-[359px]:min-w-[calc(3ch+22px)] max-[359px]:px-1',
          )}
        >
          <SelectValue placeholder="Key" />
        </SelectTrigger>
        <SelectContent className="max-h-[320px] border-[var(--line-strong)] bg-secondary text-foreground">
          {SONG_KEY_GROUPS.map((group) => (
            <SelectGroup key={group.label}>
              <SelectLabel className="font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                {group.label}
              </SelectLabel>
              {group.keys.map((key) => (
                <SelectItem key={key} value={key} className="font-mono text-[11.5px]">
                  {shortSongKey(key)}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>

      <div
        className="flex flex-none items-center gap-[5px] max-[560px]:gap-1.5 max-[379px]:gap-1 max-[359px]:gap-[3px]"
        role="group"
        aria-label="Timing and metronome"
      >
        <span className="inline-flex h-[34px] items-center gap-1 max-[760px]:h-10 max-[760px]:gap-1.5 max-[560px]:gap-1">
          <label
            className="inline-flex h-9 items-center gap-[3px] rounded-[5px] bg-[#14161a] px-1.5 max-[760px]:h-10 max-[760px]:px-2 max-[560px]:gap-0 max-[560px]:px-1 max-[359px]:px-0.5"
            title="Song tempo in beats per minute. Recorded and drum clips follow it."
          >
            <Input
              type="number"
              min={DRUM_BPM_MIN}
              max={DRUM_BPM_MAX}
              step={1}
              value={tempoText}
              disabled={tempoDisabled}
              onChange={(event) => changeTempoText(event.target.value)}
              onBlur={commitTempo}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
              aria-label="Song tempo in beats per minute"
              className={NUMBER_INPUT}
            />
            <em className="font-mono text-[8px] font-normal tracking-[0.04em] text-muted-foreground not-italic max-[560px]:hidden">
              BPM
            </em>
          </label>
          <Select
            value={timeSignature}
            onValueChange={(next) => onTimeSignatureChange(next as DrumTimeSignature)}
            disabled={tempoDisabled}
          >
            <SelectTrigger
              aria-label="Time signature"
              title="Time signature. Drum patterns use it for their bars."
              className={cn(
                DARK_SELECT,
                'w-[52px] px-1.5 max-[760px]:h-10! max-[760px]:w-[54px] max-[760px]:text-[15px] max-[560px]:w-[46px] max-[560px]:px-1 max-[560px]:text-[13px] max-[359px]:w-[42px]',
              )}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="min-w-[72px] border-[var(--line-strong)] bg-secondary text-foreground">
              {TIME_SIGNATURE_OPTIONS.map((option) => (
                <SelectItem key={option} value={option} className="font-mono text-[11.5px]">
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </span>

        <div
          className="relative inline-flex h-[34px] flex-none items-stretch max-[760px]:h-10"
          ref={metronomeControlRef}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              'h-auto w-[30px] rounded-l-[6px] rounded-r-none border-0 p-0 text-[var(--ink-soft)] hover:bg-[#2a2f37] hover:text-foreground max-[760px]:w-10 max-[560px]:w-8 max-[359px]:w-7',
              metronomeOn &&
                'bg-[rgba(242,107,69,0.2)] text-[#ffb193] hover:bg-[rgba(242,107,69,0.2)] hover:text-[#ffb193]',
            )}
            onClick={onMetronomeToggle}
            aria-pressed={metronomeOn}
            aria-label={`Metronome ${metronomeOn ? 'on' : 'off'}`}
            title={
              metronomeOn
                ? 'Metronome is on during playback and recording. Click to turn it off.'
                : 'Metronome is off. Click to hear a click during playback and recording.'
            }
          >
            <MetronomeIcon size={15} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-auto w-5 rounded-r-[6px] rounded-l-none border-0 p-0 text-[var(--ink-soft)] hover:bg-[#2a2f37] hover:text-foreground max-[760px]:w-8 max-[560px]:w-6 max-[359px]:w-5"
            onClick={() => onMetronomeMenuChange(!metronomeMenuOpen)}
            aria-expanded={metronomeMenuOpen}
            aria-haspopup="dialog"
            aria-label="Metronome settings"
            title="Metronome settings"
          >
            <ChevronDown size={13} strokeWidth={2.1} aria-hidden="true" />
          </Button>

          {metronomeMenuOpen ? (
            <div
              className="absolute top-[calc(100%+12px)] right-0 z-[70] flex w-[272px] flex-col gap-[15px] rounded-xl border border-[var(--line-strong)] bg-secondary p-[15px] text-foreground shadow-[0_20px_44px_rgba(0,0,0,0.5)] max-sm:w-[min(272px,calc(100vw-24px))]"
              style={menuFixed ?? undefined}
              role="dialog"
              aria-label="Metronome settings"
            >
              <div className="flex flex-col gap-[7px]">
                <span className={SECTION_TITLE}>Tap Tempo</span>
                <div className="flex flex-col gap-2 rounded-[10px] bg-[#121418] p-2.5">
                  <Slider
                    min={DRUM_BPM_MIN}
                    max={DRUM_BPM_MAX}
                    step={1}
                    value={[dragTempo ?? tempo]}
                    onValueChange={([next]) => {
                      setDragTempo(next);
                      setTempoText(String(next));
                    }}
                    onValueCommit={([next]) => {
                      setDragTempo(null);
                      setTempoText(String(next));
                      if (next !== tempo) onTempoChange(next);
                    }}
                    disabled={tempoDisabled}
                    aria-label="Tempo"
                    title="Drag to set the tempo"
                    className={DARK_SLIDER}
                  />
                  <div className="flex items-center gap-2">
                    <label className="flex h-8 flex-auto items-center justify-center gap-[5px] rounded-lg border border-border bg-[#22262c] px-2 focus-within:border-orange focus-within:ring-2 focus-within:ring-[rgba(242,107,69,0.18)]">
                      <Input
                        type="number"
                        min={DRUM_BPM_MIN}
                        max={DRUM_BPM_MAX}
                        step={1}
                        value={tempoText}
                        disabled={tempoDisabled}
                        onChange={(event) => changeTempoText(event.target.value)}
                        onBlur={commitTempo}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') event.currentTarget.blur();
                        }}
                        onClick={(event) => event.currentTarget.select()}
                        aria-label="Tempo in beats per minute"
                        title="Click to edit the tempo"
                        className="h-auto w-12 rounded-none border-0 bg-transparent p-0 text-right font-mono text-[15px] font-semibold text-foreground shadow-none focus-visible:ring-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <span className="font-mono text-[9px] font-medium tracking-[0.08em] text-[var(--muted-2)]">
                        BPM
                      </span>
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 flex-none rounded-lg border border-[var(--line-strong)] bg-[#2b3038] px-4 text-xs font-semibold text-foreground hover:border-[rgba(242,107,69,0.5)] hover:bg-[rgba(242,107,69,0.16)] hover:text-[#ffc7b3]"
                      onClick={tapTempo}
                      disabled={tempoDisabled}
                      title="Tap in time to set the tempo"
                    >
                      Tap
                    </Button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-[7px]">
                <span className={SECTION_TITLE}>Metronome Sound</span>
                <div className="flex items-center gap-2">
                  <Select
                    value={metronomeSound}
                    onValueChange={(next) => onMetronomeSoundChange(next as MetronomeSound)}
                  >
                    <SelectTrigger
                      aria-label="Metronome sound"
                      className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-[#22262c] px-2 text-xs text-foreground shadow-none focus-visible:ring-orange"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="border-[var(--line-strong)] bg-secondary text-foreground">
                      {METRONOME_SOUND_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value} className="text-xs">
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className={cn(
                      'size-8 flex-none rounded-full border border-border bg-[#22262c] p-0 text-[var(--ink-soft)] hover:bg-[#2b3038] hover:text-foreground',
                      metronomePreviewing &&
                        'border-[rgba(242,107,69,0.55)] bg-[rgba(242,107,69,0.18)] text-[#ffc7b3] hover:bg-[rgba(242,107,69,0.18)] hover:text-[#ffc7b3]',
                    )}
                    onClick={onMetronomePreviewToggle}
                    aria-pressed={metronomePreviewing}
                    aria-label={metronomePreviewing ? 'Stop metronome preview' : 'Play metronome preview'}
                    title={
                      metronomePreviewing
                        ? 'Stop the metronome preview'
                        : 'Preview the metronome. It plays only while this menu is open.'
                    }
                  >
                    {metronomePreviewing ? (
                      <Square size={11} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
                    ) : (
                      <Play size={12} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
                    )}
                  </Button>
                </div>
                {tapBpm !== null ? (
                  <span className={SECTION_NOTE}>Tapped at {tapBpm} BPM</span>
                ) : null}
              </div>

              <div className="flex flex-col gap-[7px]">
                <span className={SECTION_TITLE}>Metronome Volume</span>
                <div className="flex items-center gap-[9px] text-[var(--ink-soft)]">
                  <Volume2 size={16} strokeWidth={1.9} aria-hidden="true" />
                  <Slider
                    min={0}
                    max={1}
                    step={0.01}
                    value={[metronomeVolume]}
                    onValueChange={([next]) => onMetronomeVolumeChange(next)}
                    aria-label="Metronome volume"
                    title="Metronome volume"
                    className={DARK_SLIDER}
                  />
                  <span className="min-w-[52px] flex-none text-right font-mono text-[10.5px]">
                    {volumeLabel}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-[7px]">
                <span className={SECTION_TITLE}>Count-in Duration</span>
                <ToggleGroup
                  type="single"
                  value={String(countInBars)}
                  onValueChange={(value) => {
                    if (value === '') return;
                    onCountInChange(Number(value) as 0 | 1 | 2);
                  }}
                  aria-label="Count-in duration"
                  className="flex w-full gap-[3px] rounded-full bg-[#121418] p-[3px]"
                >
                  {COUNT_IN_OPTIONS.map((option) => (
                    <ToggleGroupItem
                      key={option.value}
                      value={String(option.value)}
                      className="h-[30px] flex-1 rounded-full border border-transparent px-2 text-xs font-medium whitespace-nowrap text-muted-foreground hover:bg-transparent hover:text-[var(--ink-soft)] data-[state=on]:border-[var(--line-strong)] data-[state=on]:bg-[#3a4048] data-[state=on]:text-white"
                    >
                      {option.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <span className={SECTION_NOTE}>
                  When the metronome is on, it clicks a count-in before recording starts.
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
