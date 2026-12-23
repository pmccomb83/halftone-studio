import type { DrumKitId, DrumPattern, DrumVoiceId } from '../types';
import { clamp, roundTo } from '../lib/presets';
import { computePeaks } from './peaks';

export const DRUM_STEPS = 16;
export const DRUM_BPM_MIN = 60;
export const DRUM_BPM_MAX = 200;
export const DEFAULT_DRUM_BPM = 100;
export const DRUM_SAMPLE_RATE = 48000;
export const DEFAULT_DRUM_KIT: DrumKitId = 'studio';

export const DRUM_VOICES: { id: DrumVoiceId; label: string }[] = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'clap', label: 'Clap' },
  { id: 'closedHat', label: 'Closed hat' },
  { id: 'openHat', label: 'Open hat' },
];

const VOICE_SEEDS: Record<DrumVoiceId, number> = {
  kick: 101,
  snare: 211,
  clap: 307,
  closedHat: 401,
  openHat: 503,
};

type KickSpec = {
  seconds: number;
  /** Pitch the sweep falls to. */
  baseFreq: number;
  /** Pitch added at the start of the hit. */
  sweep: number;
  pitchDecay: number;
  bodyDecay: number;
  click: number;
  bodyMix: number;
};

type SnareSpec = {
  seconds: number;
  toneFreq: number;
  toneDecay: number;
  toneMix: number;
  hp: number;
  lp: number;
  noiseDecay: number;
  noiseMix: number;
};

type ClapSpec = {
  seconds: number;
  hp: number;
  lp: number;
  bursts: number;
  gap: number;
  burstDecay: number;
  tailStart: number;
  tailDecay: number;
  tailMix: number;
  mix: number;
};

type HatSpec = {
  seconds: number;
  hp: number;
  lp: number;
  decay: number;
  mix: number;
};

export type DrumKitSpec = {
  id: DrumKitId;
  name: string;
  blurb: string;
  seed: number;
  drive: number;
  output: number;
  kick: KickSpec;
  snare: SnareSpec;
  clap: ClapSpec;
  closedHat: HatSpec;
  openHat: HatSpec;
};

/** hp is a one-pole high-pass amount (higher is brighter). lp is a one-pole low-pass amount (1 keeps the signal, lower is darker). */
const KITS: DrumKitSpec[] = [
  {
    id: 'studio',
    name: 'Studio',
    blurb: 'Clean, balanced electronic kit.',
    seed: 0,
    drive: 1.1,
    output: 0.86,
    kick: { seconds: 0.44, baseFreq: 46, sweep: 120, pitchDecay: 34, bodyDecay: 8.5, click: 0.3, bodyMix: 0.95 },
    snare: { seconds: 0.26, toneFreq: 188, toneDecay: 24, toneMix: 0.45, hp: 0.72, lp: 1, noiseDecay: 16, noiseMix: 0.72 },
    clap: { seconds: 0.32, hp: 0.62, lp: 1, bursts: 3, gap: 0.011, burstDecay: 130, tailStart: 0.033, tailDecay: 24, tailMix: 0.6, mix: 0.8 },
    closedHat: { seconds: 0.1, hp: 0.92, lp: 1, decay: 68, mix: 0.42 },
    openHat: { seconds: 0.36, hp: 0.92, lp: 1, decay: 11, mix: 0.36 },
  },
  {
    id: '808',
    name: '808',
    blurb: 'Deep sub kick, long hats, slow clap.',
    seed: 11,
    drive: 1.25,
    output: 0.84,
    kick: { seconds: 1, baseFreq: 43, sweep: 140, pitchDecay: 42, bodyDecay: 3.6, click: 0.14, bodyMix: 1 },
    snare: { seconds: 0.34, toneFreq: 172, toneDecay: 18, toneMix: 0.55, hp: 0.6, lp: 0.9, noiseDecay: 13, noiseMix: 0.62 },
    clap: { seconds: 0.42, hp: 0.55, lp: 0.95, bursts: 3, gap: 0.013, burstDecay: 95, tailStart: 0.039, tailDecay: 15, tailMix: 0.65, mix: 0.85 },
    closedHat: { seconds: 0.06, hp: 0.95, lp: 1, decay: 95, mix: 0.3 },
    openHat: { seconds: 0.55, hp: 0.95, lp: 1, decay: 6.5, mix: 0.34 },
  },
  {
    id: '909',
    name: '909',
    blurb: 'Punchy kick, bright snare, crisp hats.',
    seed: 23,
    drive: 1.35,
    output: 0.88,
    kick: { seconds: 0.32, baseFreq: 52, sweep: 190, pitchDecay: 55, bodyDecay: 12, click: 0.5, bodyMix: 0.9 },
    snare: { seconds: 0.22, toneFreq: 210, toneDecay: 30, toneMix: 0.4, hp: 0.82, lp: 1, noiseDecay: 20, noiseMix: 0.9 },
    clap: { seconds: 0.26, hp: 0.78, lp: 1, bursts: 4, gap: 0.009, burstDecay: 170, tailStart: 0.027, tailDecay: 34, tailMix: 0.5, mix: 0.95 },
    closedHat: { seconds: 0.07, hp: 0.95, lp: 1, decay: 105, mix: 0.46 },
    openHat: { seconds: 0.26, hp: 0.95, lp: 1, decay: 16, mix: 0.4 },
  },
  {
    id: 'lofi',
    name: 'Lo-fi',
    blurb: 'Dark, dusty noise and soft hits.',
    seed: 37,
    drive: 1,
    output: 0.8,
    kick: { seconds: 0.38, baseFreq: 48, sweep: 105, pitchDecay: 30, bodyDecay: 11, click: 0.1, bodyMix: 0.95 },
    snare: { seconds: 0.24, toneFreq: 165, toneDecay: 26, toneMix: 0.5, hp: 0.32, lp: 0.26, noiseDecay: 13, noiseMix: 0.62 },
    clap: { seconds: 0.3, hp: 0.3, lp: 0.24, bursts: 3, gap: 0.014, burstDecay: 105, tailStart: 0.042, tailDecay: 20, tailMix: 0.55, mix: 0.7 },
    closedHat: { seconds: 0.09, hp: 0.45, lp: 0.2, decay: 55, mix: 0.4 },
    openHat: { seconds: 0.34, hp: 0.45, lp: 0.2, decay: 9, mix: 0.36 },
  },
  {
    id: 'acoustic',
    name: 'Acoustic',
    blurb: 'Softer, roomy drums with natural tails.',
    seed: 51,
    drive: 1.05,
    output: 0.84,
    kick: { seconds: 0.4, baseFreq: 50, sweep: 110, pitchDecay: 26, bodyDecay: 12, click: 0.18, bodyMix: 0.9 },
    snare: { seconds: 0.3, toneFreq: 200, toneDecay: 20, toneMix: 0.35, hp: 0.55, lp: 0.55, noiseDecay: 11, noiseMix: 0.8 },
    clap: { seconds: 0.3, hp: 0.55, lp: 0.7, bursts: 3, gap: 0.012, burstDecay: 110, tailStart: 0.036, tailDecay: 18, tailMix: 0.55, mix: 0.65 },
    closedHat: { seconds: 0.11, hp: 0.68, lp: 0.5, decay: 48, mix: 0.38 },
    openHat: { seconds: 0.42, hp: 0.68, lp: 0.5, decay: 8, mix: 0.34 },
  },
];

const KIT_BY_ID = new Map<DrumKitId, DrumKitSpec>(KITS.map((kit) => [kit.id, kit]));

/** Preset drum kits in display order. */
export const DRUM_KITS: { id: DrumKitId; name: string; blurb: string }[] = KITS.map((kit) => ({
  id: kit.id,
  name: kit.name,
  blurb: kit.blurb,
}));

/** Read a kit id from saved data. Unknown values fall back to the Studio kit. */
export function sanitizeDrumKit(input: unknown): DrumKitId {
  return typeof input === 'string' && KIT_BY_ID.has(input as DrumKitId)
    ? (input as DrumKitId)
    : DEFAULT_DRUM_KIT;
}

export function getDrumKit(id: DrumKitId): DrumKitSpec {
  return KIT_BY_ID.get(id) ?? KITS[0];
}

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
  kit: DrumKitSpec,
): void {
  const frames = Math.max(1, Math.round(kit[voice].seconds * sampleRate));
  const noise = makeNoise(seed ^ VOICE_SEEDS[voice] ^ kit.seed);
  let phase = 0;
  let hpPrevIn = 0;
  let hpPrevOut = 0;
  let lpState = 0;

  const filteredNoise = (hpCoeff: number, lpCoeff: number): number => {
    const raw = noise();
    const hp = hpCoeff * (hpPrevOut + raw - hpPrevIn);
    hpPrevIn = raw;
    hpPrevOut = hp;
    lpState += lpCoeff * (hp - lpState);
    return lpState;
  };

  for (let i = 0; i < frames; i += 1) {
    const index = startFrame + i;
    if (index >= mix.length) break;
    const t = i / sampleRate;
    let value = 0;

    if (voice === 'kick') {
      const spec = kit.kick;
      const freq = spec.baseFreq + spec.sweep * Math.exp(-t * spec.pitchDecay);
      phase += (2 * Math.PI * freq) / sampleRate;
      const body = Math.sin(phase) * Math.exp(-t * spec.bodyDecay) * spec.bodyMix;
      const click = t < 0.004 ? (1 - t / 0.004) * spec.click : 0;
      value = body + click;
    } else if (voice === 'snare') {
      const spec = kit.snare;
      phase += (2 * Math.PI * spec.toneFreq) / sampleRate;
      const tone = Math.sin(phase) * Math.exp(-t * spec.toneDecay) * spec.toneMix;
      const noiseHit =
        filteredNoise(spec.hp, spec.lp) * Math.exp(-t * spec.noiseDecay) * spec.noiseMix;
      value = tone + noiseHit;
    } else if (voice === 'clap') {
      const spec = kit.clap;
      const noiseHit = filteredNoise(spec.hp, spec.lp);
      let env = 0;
      for (let burst = 0; burst < spec.bursts; burst += 1) {
        const dt = t - burst * spec.gap;
        if (dt >= 0) env = Math.max(env, Math.exp(-dt * spec.burstDecay));
      }
      if (t > spec.tailStart) {
        env = Math.max(env, Math.exp(-(t - spec.tailStart) * spec.tailDecay) * spec.tailMix);
      }
      value = noiseHit * env * spec.mix;
    } else {
      const spec = voice === 'closedHat' ? kit.closedHat : kit.openHat;
      value = filteredNoise(spec.hp, spec.lp) * Math.exp(-t * spec.decay) * spec.mix;
    }

    mix[index] += value;
  }
}

function finishMix(mix: Float32Array, sampleRate: number, kit: DrumKitSpec): void {
  for (let i = 0; i < mix.length; i += 1) {
    mix[i] = Math.tanh(mix[i] * kit.drive) * kit.output;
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

export function emptyDrumPattern(
  bpm = DEFAULT_DRUM_BPM,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
): DrumPattern {
  const voices = {} as Record<DrumVoiceId, boolean[]>;
  for (const voice of DRUM_VOICES) {
    voices[voice.id] = new Array<boolean>(DRUM_STEPS).fill(false);
  }
  return {
    bpm: sanitizeTempo(bpm),
    steps: DRUM_STEPS,
    kit: sanitizeDrumKit(kit),
    voices,
  };
}

/** A simple four-beat pattern to start from. */
export function defaultDrumPattern(
  bpm = DEFAULT_DRUM_BPM,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
): DrumPattern {
  const pattern = emptyDrumPattern(bpm, kit);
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
  const pattern = emptyDrumPattern(bpm, sanitizeDrumKit(raw.kit));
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
export function renderDrumHit(
  voice: DrumVoiceId,
  sampleRate = DRUM_SAMPLE_RATE,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
): Float32Array {
  const spec = getDrumKit(sanitizeDrumKit(kit));
  const frames = Math.max(1, Math.round(spec[voice].seconds * sampleRate));
  const data = new Float32Array(frames);
  addHit(data, sampleRate, 0, voice, 7, spec);
  finishMix(data, sampleRate, spec);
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
  const kit = getDrumKit(sanitizeDrumKit(pattern.kit));

  DRUM_VOICES.forEach((voice, voiceIndex) => {
    const steps = pattern.voices[voice.id];
    if (!steps) return;
    for (let step = 0; step < pattern.steps; step += 1) {
      if (!steps[step]) continue;
      const startFrame = Math.round(step * stepSeconds * sampleRate);
      const seed = (voiceIndex + 1) * 9301 + (step + 1) * 49297;
      addHit(mix, sampleRate, startFrame, voice.id, seed, kit);
    }
  });

  finishMix(mix, sampleRate, kit);
  return {
    data: mix,
    peaks: computePeaks(mix),
    duration: roundTo(duration, 3),
  };
}
