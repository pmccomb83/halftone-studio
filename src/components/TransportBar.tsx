import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  ChevronDown,
  Headphones,
  LoaderCircle,
  Pause,
  Play,
  SkipBack,
  SlidersHorizontal,
  Square,
  Timer,
} from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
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
  armedTrackName: string;
  totalDuration: number;
  tempo: number;
  tempoDisabled: boolean;
  metronomeOn: boolean;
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
  onRecordToggle: () => void;
  onTempoChange: (bpm: number) => void;
  onMetronomeToggle: () => void;
  onInputGainChange: (db: number) => void;
  onInputAutoGainToggle: () => void;
  onMonitorToggle: () => void;
};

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
  armedTrackName,
  totalDuration,
  tempo,
  tempoDisabled,
  metronomeOn,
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
  onRecordToggle,
  onTempoChange,
  onMetronomeToggle,
  onInputGainChange,
  onInputAutoGainToggle,
  onMonitorToggle,
}: TransportBarProps) {
  const [tempoText, setTempoText] = useState(String(tempo));

  useEffect(() => {
    setTempoText(String(tempo));
  }, [tempo]);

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

  const stateLabel = isRecording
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
          disabled={(!isPlaying && !isRecording && engine.getPosition() <= 0.001) || transportBusy || disabled}
          aria-label="Stop and return to start"
          title="Stop and return to start"
        >
          <Square size={13} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`record-btn${isRecording ? ' is-recording' : ''}`}
          onClick={onRecordToggle}
          disabled={recordDisabled}
          aria-pressed={isRecording}
          aria-label={
            isRecording
              ? 'Stop recording and save clip'
              : `Start recording${armedTrackName ? ` on ${armedTrackName}` : ''} at the playhead`
          }
          title={
            isRecording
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
            {transportBusy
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
          <Timer size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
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
