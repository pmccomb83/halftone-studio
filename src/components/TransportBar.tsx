import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  ChevronDown,
  Headphones,
  LoaderCircle,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SlidersHorizontal,
  Square,
  Volume2,
} from 'lucide-react';
import type { MetronomeSound, StudioEngine } from '../audio/engine';
import { DRUM_BPM_MAX, DRUM_BPM_MIN, sanitizeTempo } from '../audio/drums';
import { formatDuration, formatSigned } from '../lib/presets';
import { Timecode } from './Timecode';

export type InputStatus = 'off' | 'live' | 'busy' | 'blocked' | 'unavailable';

type TransportBarProps = {
  engine: StudioEngine;
  isPlaying: boolean;
  isRecording: boolean;
  transportBusy: boolean;
  disabled: boolean;
  hasAudio: boolean;
  loopWholeSong: boolean;
  loopEnabled: boolean;
  armedTrackName: string;
  totalDuration: number;
  tempo: number;
  tempoDisabled: boolean;
  metronomeOn: boolean;
  metronomeVolume: number;
  metronomeSound: MetronomeSound;
  metronomePreviewing: boolean;
  metronomeMenuOpen: boolean;
  countInBars: 0 | 1 | 2;
  countingIn: boolean;
  inputGainDb: number;
  inputAutoGain: boolean;
  inputGainEffectiveDb: number;
  monitorOn: boolean;
  inputOpen: boolean;
  inputStatus: InputStatus;
  setupOpen: boolean;
  onToggleSetup: () => void;
  onPlayPause: () => void;
  onResetPlayhead: () => void;
  onStop: () => void;
  onLoopWholeSong: () => void;
  onRecordToggle: () => void;
  onTempoChange: (bpm: number) => void;
  onMetronomeToggle: () => void;
  onMetronomeMenuChange: (open: boolean) => void;
  onMetronomeVolumeChange: (volume: number) => void;
  onMetronomeSoundChange: (sound: MetronomeSound) => void;
  onMetronomePreviewToggle: () => void;
  onCountInChange: (bars: 0 | 1 | 2) => void;
  onInputGainChange: (db: number) => void;
  onInputAutoGainToggle: () => void;
  onMonitorToggle: () => void;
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

const INPUT_STATUS_TEXT: Record<InputStatus, string> = {
  off: 'Mic off',
  live: 'Mic live',
  busy: 'Connecting…',
  blocked: 'Mic blocked',
  unavailable: 'No mic',
};

/** Top console bar: transport, time, recording tools, and the routing drawer toggle. */
export function TransportBar({
  engine,
  isPlaying,
  isRecording,
  transportBusy,
  disabled,
  hasAudio,
  loopWholeSong,
  loopEnabled,
  armedTrackName,
  totalDuration,
  tempo,
  tempoDisabled,
  metronomeOn,
  metronomeVolume,
  metronomeSound,
  metronomePreviewing,
  metronomeMenuOpen,
  countInBars,
  countingIn,
  inputGainDb,
  inputAutoGain,
  inputGainEffectiveDb,
  monitorOn,
  inputOpen,
  inputStatus,
  setupOpen,
  onToggleSetup,
  onPlayPause,
  onResetPlayhead,
  onStop,
  onLoopWholeSong,
  onRecordToggle,
  onTempoChange,
  onMetronomeToggle,
  onMetronomeMenuChange,
  onMetronomeVolumeChange,
  onMetronomeSoundChange,
  onMetronomePreviewToggle,
  onCountInChange,
  onInputGainChange,
  onInputAutoGainToggle,
  onMonitorToggle,
}: TransportBarProps) {
  const [tempoText, setTempoText] = useState(String(tempo));
  const metronomeControlRef = useRef<HTMLDivElement>(null);
  const tapTimesRef = useRef<number[]>([]);
  const [tapBpm, setTapBpm] = useState<number | null>(null);

  useEffect(() => {
    setTempoText(String(tempo));
  }, [tempo]);

  useEffect(() => {
    if (metronomeMenuOpen || tempoDisabled) {
      tapTimesRef.current = [];
      setTapBpm(null);
    }
  }, [metronomeMenuOpen, tempoDisabled]);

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

  const stateLabel = countingIn
    ? 'Count-in'
    : isRecording
      ? 'Recording'
      : isPlaying
        ? 'Playing'
        : transportBusy
          ? 'Working…'
          : 'Stopped';
  const transportHint = isRecording
    ? `Recording on ${armedTrackName || 'new track'}`
    : isPlaying
      ? `Arrangement · ${formatDuration(totalDuration)}`
      : armedTrackName
        ? `Armed · ${armedTrackName}`
        : 'No track armed';
  const recordDisabled = transportBusy || disabled;
  const shownGainDb = inputAutoGain ? inputGainEffectiveDb : inputGainDb;
  const autoTrimming = inputAutoGain && inputGainEffectiveDb < inputGainDb - 0.05;

  return (
    <div
      className={`transport-bar console-transport${isRecording ? ' is-recording' : ''}`}
      role="group"
      aria-label="Transport and recording controls"
    >
      <div className="transport">
        <button
          type="button"
          className="transport-btn"
          onClick={onResetPlayhead}
          disabled={isRecording || transportBusy || disabled || (!isPlaying && engine.getPosition() <= 0.001)}
          aria-label="Reset playhead to the beginning"
          title="Go to start (Home)"
        >
          <SkipBack size={15} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`transport-btn${isPlaying ? ' is-active' : ''}`}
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
        </button>
        <button
          type="button"
          className="transport-btn"
          onClick={onStop}
          disabled={
            countingIn
              ? disabled
              : (!isPlaying && !isRecording && engine.getPosition() <= 0.001) ||
                transportBusy ||
                disabled
          }
          aria-label={countingIn ? 'Cancel count-in' : 'Stop and return to start'}
          title={countingIn ? 'Cancel count-in' : 'Stop and return to start'}
        >
          <Square size={13} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`transport-btn${loopWholeSong && loopEnabled ? ' is-active' : ''}`}
          onClick={onLoopWholeSong}
          disabled={isRecording || transportBusy || disabled || totalDuration <= 0.05}
          aria-pressed={loopWholeSong && loopEnabled}
          aria-label={loopWholeSong && loopEnabled ? 'Turn off whole song loop' : 'Loop the whole song'}
          title={
            loopWholeSong && loopEnabled
              ? 'Whole song loop is on. Click to turn it off.'
              : 'Loop the whole song from start to end'
          }
        >
          <Repeat size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`record-btn${isRecording ? ' is-recording' : ''}`}
          onClick={onRecordToggle}
          disabled={recordDisabled}
          aria-pressed={isRecording}
          aria-label={
            countingIn
              ? 'Counting in before recording'
              : isRecording
                ? 'Stop recording and save clip'
                : `Start recording${armedTrackName ? ` on ${armedTrackName}` : ''} at the playhead`
          }
          title={
            countingIn
              ? 'Count-in is playing. Press Stop to cancel.'
              : isRecording
                ? 'Stop recording and save the clip'
                : `Record at the playhead${armedTrackName ? ` into ${armedTrackName}` : ''}`
          }
        >
          <span className="record-glyph" aria-hidden="true">
            {transportBusy && !isRecording ? (
              <LoaderCircle size={17} className="spin" />
            ) : isRecording ? (
              <span className="stop-glyph" />
            ) : (
              <span className="record-dot" />
            )}
          </span>
          <span>
            {countingIn
              ? 'Count-in…'
              : transportBusy
                ? isRecording
                  ? 'Saving…'
                  : 'Starting…'
                : isRecording
                  ? 'Stop take'
                  : 'Record'}
          </span>
        </button>
      </div>

      <div className="transport-readout">
        <Timecode engine={engine} />
        <span className={`transport-state${isRecording ? ' is-recording' : ''}`}>
          <span className="pulse-dot" aria-hidden="true" />
          {stateLabel} · {transportHint}
        </span>
      </div>

      <div className="transport-tools">
        <label className="tempo-control" title="Song tempo. Drum clips follow it.">
          <span className="mini-label">Tempo</span>
          <span className="tempo-input-wrap">
            <input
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
            />
            <em>BPM</em>
          </span>
        </label>
        <div className="gain-control">
          <div className="gain-control-head">
            <span className="mini-label">
              Input gain <b>{formatSigned(shownGainDb, 1, ' dB')}</b>
            </span>
            <button
              type="button"
              className={`auto-gain-toggle${inputAutoGain ? ' is-on' : ''}`}
              onClick={onInputAutoGainToggle}
              aria-pressed={inputAutoGain}
              aria-label={`Auto gain ${inputAutoGain ? 'on' : 'off'}`}
              title={
                inputAutoGain
                  ? autoTrimming
                    ? 'Auto gain is lowering the input to avoid clipping. Click to turn it off.'
                    : 'Auto gain is on. It lowers the input when it would clip. Click to turn it off.'
                  : 'Auto gain is off. Click to lower the input automatically when it would clip.'
              }
            >
              Auto
            </button>
          </div>
          <input
            type="range"
            className="dark-range"
            min={-12}
            max={12}
            step={0.5}
            value={inputGainDb}
            disabled={inputAutoGain}
            onChange={(event) => onInputGainChange(Number(event.target.value))}
            aria-label="Input gain"
            title={
              inputAutoGain
                ? 'Auto gain is on. Turn it off to set the input gain.'
                : 'Input gain setting'
            }
            style={{ '--fill': `${((inputGainDb + 12) / 24) * 100}%` } as CSSProperties}
          />
        </div>
        <div
          className={`metronome-control${metronomeOn ? ' is-on' : ''}${metronomeMenuOpen ? ' is-open' : ''}`}
          ref={metronomeControlRef}
        >
          <button
            type="button"
            className={`metronome-toggle${metronomeOn ? ' is-on' : ''}`}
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
          </button>
          <button
            type="button"
            className="metronome-caret"
            onClick={() => onMetronomeMenuChange(!metronomeMenuOpen)}
            aria-expanded={metronomeMenuOpen}
            aria-haspopup="dialog"
            aria-label="Metronome settings"
            title="Metronome settings"
          >
            <ChevronDown size={13} strokeWidth={2.1} aria-hidden="true" />
          </button>

          {metronomeMenuOpen ? (
            <div className="metronome-menu" role="dialog" aria-label="Metronome settings">
              <div className="metro-section">
                <span className="metro-title">Tap Tempo</span>
                <div className="metro-tap">
                  <input
                    type="range"
                    className="dark-range metro-tap-range"
                    min={DRUM_BPM_MIN}
                    max={DRUM_BPM_MAX}
                    step={1}
                    value={tempo}
                    disabled={tempoDisabled}
                    onChange={(event) => onTempoChange(Number(event.target.value))}
                    aria-label="Tempo"
                    title="Drag to set the tempo"
                    style={
                      {
                        '--fill': `${((tempo - DRUM_BPM_MIN) / (DRUM_BPM_MAX - DRUM_BPM_MIN)) * 100}%`,
                      } as CSSProperties
                    }
                  />
                  <div className="metro-tap-row">
                    <label className="metro-tap-field">
                      <input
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
                      />
                      <span>BPM</span>
                    </label>
                    <button
                      type="button"
                      className="metro-tap-btn"
                      onClick={tapTempo}
                      disabled={tempoDisabled}
                      title="Tap in time to set the tempo"
                    >
                      Tap
                    </button>
                  </div>
                </div>
              </div>

              <div className="metro-section">
                <span className="metro-title">Metronome Sound</span>
                <div className="metro-sound-row">
                  <select
                    className="metro-select"
                    value={metronomeSound}
                    onChange={(event) => onMetronomeSoundChange(event.target.value as MetronomeSound)}
                    aria-label="Metronome sound"
                  >
                    {METRONOME_SOUND_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={`metro-play-btn${metronomePreviewing ? ' is-playing' : ''}`}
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
                  </button>
                </div>
                {tapBpm !== null ? (
                  <span className="metro-note">Tapped at {tapBpm} BPM</span>
                ) : null}
              </div>

              <div className="metro-section">
                <span className="metro-title">Metronome Volume</span>
                <div className="metro-volume-row">
                  <Volume2 size={16} strokeWidth={1.9} aria-hidden="true" />
                  <input
                    type="range"
                    className="dark-range metro-volume-range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={metronomeVolume}
                    onChange={(event) => onMetronomeVolumeChange(Number(event.target.value))}
                    aria-label="Metronome volume"
                    title="Metronome volume"
                    style={{ '--fill': `${metronomeVolume * 100}%` } as CSSProperties}
                  />
                  <span className="metro-volume-value">{volumeLabel}</span>
                </div>
              </div>

              <div className="metro-section">
                <span className="metro-title">Count-in Duration</span>
                <div className="metro-segmented" role="group" aria-label="Count-in duration">
                  {COUNT_IN_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`metro-segment${countInBars === option.value ? ' is-active' : ''}`}
                      onClick={() => onCountInChange(option.value)}
                      aria-pressed={countInBars === option.value}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <span className="metro-note">
                  When the metronome is on, it clicks a count-in before recording starts.
                </span>
              </div>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className={`monitor-toggle${monitorOn ? ' is-on' : ''}`}
          onClick={onMonitorToggle}
          aria-pressed={monitorOn}
          aria-label={`Monitor ${monitorOn ? 'on' : 'off'}`}
          title={inputOpen ? 'Hear your input through the selected output' : 'Enable input first'}
        >
          <Headphones size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        className={`setup-toggle${setupOpen ? ' is-open' : ''}`}
        onClick={onToggleSetup}
        aria-expanded={setupOpen}
        aria-controls="audio-setup"
        title={setupOpen ? 'Hide the audio setup' : 'Show the input, output, and master chain setup'}
      >
        <SlidersHorizontal size={15} strokeWidth={1.9} aria-hidden="true" />
        <span className="setup-toggle-label">Audio setup</span>
        <span className={`setup-state is-${inputStatus}`}>
          <span className="status-dot" aria-hidden="true" />
          {INPUT_STATUS_TEXT[inputStatus]}
        </span>
        <ChevronDown size={14} strokeWidth={2} className="setup-chevron" aria-hidden="true" />
      </button>
    </div>
  );
}
