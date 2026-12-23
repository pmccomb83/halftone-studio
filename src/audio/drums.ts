import type { DrumPattern, DrumVoiceId } from '../types';
import { clamp, roundTo } from '../lib/presets';
import { computePeaks } from './peaks';

export const DRUM_STEPS = 16;
export const DRUM_BPM_MIN = 60;
export const DRUM_BPM_MAX = 200;
export const DEFAULT_DRUM_BPM = 100;
export const DRUM_SAMPLE_RATE = 48000;

export const DRUM_VOICES: { id: DrumVoiceId; label: string }[] = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'clap', label: 'Clap' },
  { id: 'closedHat', label: 'Closed hat' },
  { id: 'openHat', label: 'Open hat' },
];

type VoiceShape = {
  seconds: number;
  seed: number;
};

const VOICE_SHAPES: Record<DrumVoiceId, VoiceShape> = {
  kick: { seconds: 0.44, seed: 101 },
  snare: { seconds: 0.26, seed: 211 },
  clap: { seconds: 0.32, seed: 307 },
  closedHat: { seconds: 0.1, seed: 401 },
  openHat: { seconds: 0.36, seed: 503 },
};

function makeNoise(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function addHit(
  mix: Float32Array,
  sampleRate: number,
  startFrame: number,
  voice: DrumVoiceId,
  seed: number,
): void {
  const shape = VOICE_SHAPES[voice];
  const frames = Math.max(1, Math.round(shape.seconds * sampleRate));
  const noise = makeNoise(seed ^ shape.seed);
  let phase = 0;
  let hpPrevIn = 0;
  let hpPrevOut = 0;

  for (let i = 0; i < frames; i += 1) {
    const index = startFrame + i;
    if (index >= mix.length) break;
    const t = i / sampleRate;
    let value = 0;

    if (voice === 'kick') {
      const freq = 46 + 120 * Math.exp(-t * 34);
      phase += (2 * Math.PI * freq) / sampleRate;
      const body = Math.sin(phase) * Math.exp(-t * 8.5);
      const click = t < 0.004 ? (1 - t / 0.004) * 0.3 : 0;
      value = body * 0.95 + click;
    } else if (voice === 'snare') {
      phase += (2 * Math.PI * 188) / sampleRate;
      const tone = Math.sin(phase) * Math.exp(-t * 24) * 0.45;
      const raw = noise();
      const hp = 0.72 * (hpPrevOut + raw - hpPrevIn);
      hpPrevIn = raw;
      hpPrevOut = hp;
      value = tone + hp * Math.exp(-t * 16) * 0.72;
    } else if (voice === 'clap') {
      const raw = noise();
      const hp = 0.62 * (hpPrevOut + raw - hpPrevIn);
      hpPrevIn = raw;
      hpPrevOut = hp;
      let env = 0;
      for (let burst = 0; burst < 3; burst += 1) {
        const dt = t - burst * 0.011;
        if (dt >= 0) env = Math.max(env, Math.exp(-dt * 130));
      }
      if (t > 0.033) env = Math.max(env, Math.exp(-(t - 0.033) * 24) * 0.6);
      value = hp * env * 0.8;
    } else if (voice === 'closedHat') {
      const raw = noise();
      const hp = 0.92 * (hpPrevOut + raw - hpPrevIn);
      hpPrevIn = raw;
      hpPrevOut = hp;
      value = hp * Math.exp(-t * 68) * 0.42;
    } else {
      const raw = noise();
      const hp = 0.92 * (hpPrevOut + raw - hpPrevIn);
      hpPrevIn = raw;
      hpPrevOut = hp;
      value = hp * Math.exp(-t * 11) * 0.36;
    }

    mix[index] += value;
  }
}

function finishMix(mix: Float32Array, sampleRate: number): void {
  for (let i = 0; i < mix.length; i += 1) {
    mix[i] = Math.tanh(mix[i] * 1.1) * 0.86;
  }
  const fadeFrames = Math.min(Math.floor(sampleRate * 0.006), Math.floor(mix.length / 4));
  for (let i = 0; i < fadeFrames; i += 1) {
    mix[mix.length - 1 - i] *= i / fadeFrames;
  }
}

/** Read a tempo in BPM. Bad values fall back to the given default. */
export function sanitizeTempo(input: unknown, fallback = DEFAULT_DRUM_BPM): number {
  return typeof input === 'number' && Number.isFinite(input)
    ? clamp(Math.round(input), DRUM_BPM_MIN, DRUM_BPM_MAX)
    : fallback;
}

export function emptyDrumPattern(bpm = DEFAULT_DRUM_BPM): DrumPattern {
  const voices = {} as Record<DrumVoiceId, boolean[]>;
  for (const voice of DRUM_VOICES) {
    voices[voice.id] = new Array<boolean>(DRUM_STEPS).fill(false);
  }
  return {
    bpm: sanitizeTempo(bpm),
    steps: DRUM_STEPS,
    voices,
  };
}

/** A simple four-beat pattern to start from. */
export function defaultDrumPattern(bpm = DEFAULT_DRUM_BPM): DrumPattern {
  const pattern = emptyDrumPattern(bpm);
  for (const step of [0, 6, 8, 10]) pattern.voices.kick[step] = true;
  for (const step of [4, 12]) pattern.voices.snare[step] = true;
  for (const step of [0, 2, 4, 6, 8, 10, 12]) pattern.voices.closedHat[step] = true;
  pattern.voices.openHat[14] = true;
  return pattern;
}

/** Read a saved pattern and fill in missing voices. Returns undefined for bad input. */
export function sanitizeDrumPattern(input: unknown): DrumPattern | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Record<string, unknown>;
  const bpm = sanitizeTempo(raw.bpm);
  const pattern = emptyDrumPattern(bpm);
  const rawVoices =
    raw.voices && typeof raw.voices === 'object'
      ? (raw.voices as Record<string, unknown>)
      : {};
  for (const voice of DRUM_VOICES) {
    const list = rawVoices[voice.id];
    if (!Array.isArray(list)) continue;
    for (let step = 0; step < DRUM_STEPS; step += 1) {
      if (list[step]) pattern.voices[voice.id][step] = true;
    }
  }
  return pattern;
}

/** Length of one bar of the pattern in seconds. */
export function drumPatternDuration(pattern: DrumPattern): number {
  return roundTo((pattern.steps * 60) / pattern.bpm / 4, 3);
}

/** Render one hit of a drum voice for auditioning. */
export function renderDrumHit(voice: DrumVoiceId, sampleRate = DRUM_SAMPLE_RATE): Float32Array {
  const shape = VOICE_SHAPES[voice];
  const frames = Math.max(1, Math.round(shape.seconds * sampleRate));
  const data = new Float32Array(frames);
  addHit(data, sampleRate, 0, voice, 7);
  finishMix(data, sampleRate);
  return data;
}

export type RenderedDrums = {
  data: Float32Array;
  peaks: number[];
  duration: number;
};

/** Render one bar of the drum pattern into mono audio for a clip. */
export function renderDrumPattern(
  pattern: DrumPattern,
  sampleRate = DRUM_SAMPLE_RATE,
): RenderedDrums {
  const duration = (pattern.steps * 60) / pattern.bpm / 4;
  const frames = Math.max(1, Math.round(duration * sampleRate));
  const mix = new Float32Array(frames);
  const stepSeconds = 60 / pattern.bpm / 4;

  DRUM_VOICES.forEach((voice, voiceIndex) => {
    const steps = pattern.voices[voice.id];
    if (!steps) return;
    for (let step = 0; step < pattern.steps; step += 1) {
      if (!steps[step]) continue;
      const startFrame = Math.round(step * stepSeconds * sampleRate);
      const seed = (voiceIndex + 1) * 9301 + (step + 1) * 49297;
      addHit(mix, sampleRate, startFrame, voice.id, seed);
    }
  });

  finishMix(mix, sampleRate);
  return {
    data: mix,
    peaks: computePeaks(mix),
    duration: roundTo(duration, 3),
  };
}
