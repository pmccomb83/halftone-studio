import type { CSSProperties } from 'react';
import {
  ChevronDown,
  Headphones,
  LoaderCircle,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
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
  inputGainDb: number;
  monitorOn: boolean;
  inputOpen: boolean;
  inputStatus: InputStatus;
  setupOpen: boolean;
  onToggleSetup: () => void;
  onPlayPause: () => void;
  onStop: () => void;
  onRecordToggle: () => void;
  onInputGainChange: (db: number) => void;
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
  inputGainDb,
  monitorOn,
  inputOpen,
  inputStatus,
  setupOpen,
  onToggleSetup,
  onPlayPause,
  onStop,
  onRecordToggle,
  onInputGainChange,
  onMonitorToggle,
}: TransportBarProps) {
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

  return (
    <div
      className={`transport-bar console-transport${isRecording ? ' is-recording' : ''}`}
      role="group"
      aria-label="Transport and recording controls"
    >
      <div className="transport">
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
        <label className="gain-control">
          <span className="mini-label">
            Input gain <b>{formatSigned(inputGainDb, 1, ' dB')}</b>
          </span>
          <input
            type="range"
            className="dark-range"
            min={-12}
            max={12}
            step={0.5}
            value={inputGainDb}
            onChange={(event) => onInputGainChange(Number(event.target.value))}
            aria-label="Input gain"
            style={{ '--fill': `${((inputGainDb + 12) / 24) * 100}%` } as CSSProperties}
          />
        </label>
        <button
          type="button"
          className={`monitor-toggle${monitorOn ? ' is-on' : ''}`}
          onClick={onMonitorToggle}
          aria-pressed={monitorOn}
          title={inputOpen ? 'Hear your input through the selected output' : 'Enable input first'}
        >
          <Headphones size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>Monitor {monitorOn ? 'on' : 'off'}</span>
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
