import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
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

  const showStop = isPlaying || isRecording;
  const recordDisabled = (transportBusy && !countingIn) || disabled;
  const loopActive = loopEnabled && Boolean(loopRange);
  const loopDisabled = !loopRange || isRecording || transportBusy || disabled;

  return (
    <div
      className={`transport-bar console-transport header-transport${isRecording ? ' is-recording' : ''}`}
      role="group"
      aria-label="Transport and recording controls"
    >
      <div className="transport-group transport" role="group" aria-label="Transport">
        <button
          type="button"
          className="transport-btn"
          onClick={onResetPlayhead}
          disabled={isRecording || transportBusy || disabled || (!isPlaying && engine.getPosition() <= 0.001)}
          aria-label="Rewind to the beginning"
          title="Rewind to start (Home)"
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
        {showStop ? (
          <button
            type="button"
            className="transport-btn"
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
          </button>
        ) : null}
        <button
          type="button"
          className={`transport-btn record-btn${isRecording ? ' is-recording' : ''}`}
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
          <span className="record-glyph" aria-hidden="true">
            {transportBusy && !isRecording ? (
              <LoaderCircle size={17} className="spin" />
            ) : isRecording ? (
              <span className="stop-glyph" />
            ) : (
              <span className="record-dot" />
            )}
          </span>
        </button>
        <button
          type="button"
          className={`transport-btn${loopActive ? ' is-active' : ''}`}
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
        </button>
      </div>

      <div className="header-time">
        <Timecode engine={engine} />
      </div>

      <label
        className="header-key"
        title="Song key. Changing between keys transposes audio clips."
      >
        <select
          value={songKey}
          onChange={(event) => onSongKeyChange(event.target.value as SongKey)}
          disabled={songKeyDisabled}
          aria-label="Song key"
          title="Song key. Changing between keys transposes audio clips."
        >
          <option value="">Key</option>
          {SONG_KEY_GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.keys.map((key) => (
                <option key={key} value={key}>
                  {shortSongKey(key)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <div className="transport-group transport-tools" role="group" aria-label="Timing and metronome">
        <span className="timing-group">
          <label className="tempo-control" title="Song tempo in beats per minute. Drum clips follow it.">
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
          <label
            className="time-sig-control"
            title="Time signature. Drum patterns use it for their bars."
          >
            <select
              value={timeSignature}
              onChange={(event) => onTimeSignatureChange(event.target.value as DrumTimeSignature)}
              disabled={tempoDisabled}
              aria-label="Time signature"
            >
              {TIME_SIGNATURE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </span>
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
      </div>
    </div>
  );
}
