import { useEffect, useMemo, useRef, useState } from 'react';
import { Drum, Play, RotateCcw, Square, Trash2, X } from 'lucide-react';
import type { StudioEngine } from '../audio/engine';
import {
  DEFAULT_DRUM_BPM,
  DRUM_BPM_MAX,
  DRUM_BPM_MIN,
  DRUM_KITS,
  DRUM_SAMPLE_RATE,
  DRUM_STEPS,
  DRUM_VOICES,
  defaultDrumPattern,
  emptyDrumPattern,
  getDrumKit,
  renderDrumHit,
  renderDrumPattern,
  sanitizeDrumKit,
} from '../audio/drums';
import { clamp } from '../lib/presets';
import type { DrumKitId, DrumPattern, DrumVoiceId } from '../types';

type DrumEditorProps = {
  engine: StudioEngine;
  trackName: string;
  initialPattern: DrumPattern;
  mode: 'create' | 'edit';
  onClose: () => void;
  onApply: (pattern: DrumPattern) => void;
};

function clonePattern(pattern: DrumPattern): DrumPattern {
  const voices = {} as Record<DrumVoiceId, boolean[]>;
  for (const voice of DRUM_VOICES) {
    const steps = pattern.voices[voice.id] ?? [];
    voices[voice.id] = Array.from({ length: DRUM_STEPS }, (_, step) => Boolean(steps[step]));
  }
  return {
    bpm: clamp(
      Number.isFinite(pattern.bpm) ? Math.round(pattern.bpm) : DEFAULT_DRUM_BPM,
      DRUM_BPM_MIN,
      DRUM_BPM_MAX,
    ),
    steps: DRUM_STEPS,
    kit: sanitizeDrumKit(pattern.kit),
    voices,
  };
}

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
  const dialogRef = useRef<HTMLDivElement>(null);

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

  const auditionHit = (voice: DrumVoiceId) => {
    void engine.previewSample(hitSamples[voice], DRUM_SAMPLE_RATE).catch(() => undefined);
  };

  useEffect(() => {
    return () => {
      engine.stopPreviewLoop();
    };
  }, [engine]);

  // Re-render the loop when the pattern or tempo changes, so edits and tempo
  // changes are heard straight away.
  useEffect(() => {
    if (!looping) return;
    const rendered = renderDrumPattern(pattern, DRUM_SAMPLE_RATE);
    engine.updatePreviewLoop(rendered.data, DRUM_SAMPLE_RATE);
  }, [looping, pattern, engine]);

  const toggleBeatLoop = () => {
    if (looping) {
      engine.stopPreviewLoop();
      setLooping(false);
      return;
    }
    const rendered = renderDrumPattern(pattern, DRUM_SAMPLE_RATE);
    setLooping(true);
    void engine.startPreviewLoop(rendered.data, DRUM_SAMPLE_RATE).catch(() => setLooping(false));
  };

  const selectKit = (kit: DrumKitId) => {
    if (kit === pattern.kit) return;
    setPattern((previous) => ({ ...previous, kit }));
    const preview = renderDrumHit('kick', DRUM_SAMPLE_RATE, kit);
    void engine.previewSample(preview, DRUM_SAMPLE_RATE).catch(() => undefined);
  };

  const toggleStep = (voice: DrumVoiceId, step: number) => {
    const nextOn = !pattern.voices[voice][step];
    setPattern((previous) => ({
      ...previous,
      voices: {
        ...previous.voices,
        [voice]: previous.voices[voice].map((on, index) => (index === step ? nextOn : on)),
      },
    }));
    if (nextOn) auditionHit(voice);
  };

  const applyBpmText = (text: string) => {
    setBpmText(text);
    const value = Number(text);
    if (Number.isFinite(value) && value >= DRUM_BPM_MIN && value <= DRUM_BPM_MAX) {
      setPattern((previous) => ({ ...previous, bpm: Math.round(value) }));
    }
  };

  const commitBpm = () => {
    const value = Number(bpmText);
    const bpm = Number.isFinite(value) && bpmText.trim() !== ''
      ? clamp(Math.round(value), DRUM_BPM_MIN, DRUM_BPM_MAX)
      : pattern.bpm;
    setBpmText(String(bpm));
    setPattern((previous) => (previous.bpm === bpm ? previous : { ...previous, bpm }));
  };

  return (
    <div
      className="modal-backdrop"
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
      >
        <div className="drum-head">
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
          <span className="drum-length">{DRUM_STEPS} steps · 1 bar · 16th notes</span>
          <div className="drum-tools">
            <button
              type="button"
              className="drum-tool-btn"
              onClick={() => setPattern(emptyDrumPattern(pattern.bpm))}
              title="Clear all steps"
            >
              <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Clear</span>
            </button>
            <button
              type="button"
              className="drum-tool-btn"
              onClick={() => setPattern(defaultDrumPattern(pattern.bpm))}
              title="Load the basic beat"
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

        <div className="drum-grid-scroll">
          <div className="drum-grid" role="group" aria-label="Drum pattern, 16 steps">
            <div className="drum-row drum-row-head" aria-hidden="true">
              <span className="drum-voice-label">Voice</span>
              {Array.from({ length: DRUM_STEPS }, (_, step) => (
                <span
                  key={step}
                  className={`drum-step-num${step % 4 === 0 ? ' is-beat' : ''}`}
                >
                  {step + 1}
                </span>
              ))}
            </div>
            {DRUM_VOICES.map((voice) => (
              <div className="drum-row" key={voice.id}>
                <button
                  type="button"
                  className="drum-voice"
                  onClick={() => auditionHit(voice.id)}
                  title={`Play ${voice.label}`}
                >
                  <span className="drum-voice-dot" aria-hidden="true" />
                  <span>{voice.label}</span>
                </button>
                {pattern.voices[voice.id].map((active, step) => (
                  <button
                    key={step}
                    type="button"
                    className={`drum-cell${active ? ' is-on' : ''}${step % 4 === 0 ? ' is-beat' : ''}`}
                    aria-pressed={active}
                    aria-label={`${voice.label} step ${step + 1}`}
                    onClick={() => toggleStep(voice.id, step)}
                  >
                    <span aria-hidden="true" />
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="drum-foot">
          <span className="drum-hint">
            Click steps to turn hits on or off. Click a voice name to hear it.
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
