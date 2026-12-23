import type {
  DrumBars,
  DrumKitId,
  DrumPattern,
  DrumPatternSection,
  DrumVoiceGrid,
  DrumVoiceId,
} from '../types';
import { clamp, isFiniteNumber, roundTo } from '../lib/presets';
import { computePeaks } from './peaks';

export const DRUM_STEPS_PER_BAR = 16;
export const DRUM_STEPS = DRUM_STEPS_PER_BAR;
export const DRUM_BARS_OPTIONS: DrumBars[] = [1, 2, 4];
export const DRUM_MAX_PATTERNS = 26;
export const DRUM_BPM_MIN = 60;
export const DRUM_BPM_MAX = 200;
export const DEFAULT_DRUM_BPM = 100;
export const DEFAULT_DRUM_VOLUME = 0.85;
export const DRUM_SAMPLE_RATE = 48000;
export const DEFAULT_DRUM_KIT: DrumKitId = 'electric';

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
  /** Short room ambience amount, 0 to 1. */
  room: number;
  kick: KickSpec;
  snare: SnareSpec;
  clap: ClapSpec;
  closedHat: HatSpec;
  openHat: HatSpec;
};

/** hp is a one-pole high-pass amount (higher is brighter). lp is a one-pole low-pass amount (1 keeps the signal, lower is darker). */
const KITS: DrumKitSpec[] = [
  {
    id: 'electric',
    name: 'Electric',
    blurb: 'Clean, punchy electronic kit.',
    seed: 0,
    drive: 1.1,
    output: 0.86,
    room: 0,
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
    room: 0,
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
    room: 0,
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
    room: 0,
    kick: { seconds: 0.38, baseFreq: 48, sweep: 105, pitchDecay: 30, bodyDecay: 11, click: 0.1, bodyMix: 0.95 },
    snare: { seconds: 0.24, toneFreq: 165, toneDecay: 26, toneMix: 0.5, hp: 0.32, lp: 0.26, noiseDecay: 13, noiseMix: 0.62 },
    clap: { seconds: 0.3, hp: 0.3, lp: 0.24, bursts: 3, gap: 0.014, burstDecay: 105, tailStart: 0.042, tailDecay: 20, tailMix: 0.55, mix: 0.7 },
    closedHat: { seconds: 0.09, hp: 0.45, lp: 0.2, decay: 55, mix: 0.4 },
    openHat: { seconds: 0.34, hp: 0.45, lp: 0.2, decay: 9, mix: 0.36 },
  },
  {
    id: 'acoustic',
    name: 'Acoustic',
    blurb: 'Real kit feel: warm bodies, snare wires, metallic cymbals and room.',
    seed: 51,
    drive: 1.08,
    output: 0.82,
    room: 0.46,
    kick: { seconds: 0.58, baseFreq: 54, sweep: 92, pitchDecay: 21, bodyDecay: 7.2, click: 0.42, bodyMix: 0.9 },
    snare: { seconds: 0.42, toneFreq: 176, toneDecay: 15, toneMix: 0.32, hp: 0.42, lp: 0.72, noiseDecay: 9.5, noiseMix: 0.86 },
    clap: { seconds: 0.36, hp: 0.4, lp: 0.58, bursts: 3, gap: 0.014, burstDecay: 92, tailStart: 0.042, tailDecay: 14, tailMix: 0.52, mix: 0.58 },
    closedHat: { seconds: 0.17, hp: 0.52, lp: 0.62, decay: 30, mix: 0.4 },
    openHat: { seconds: 0.56, hp: 0.52, lp: 0.62, decay: 7, mix: 0.34 },
  },
];

const KIT_BY_ID = new Map<DrumKitId, DrumKitSpec>(KITS.map((kit) => [kit.id, kit]));

/** Preset drum kits in display order. */
export const DRUM_KITS: { id: DrumKitId; name: string; blurb: string }[] = KITS.map((kit) => ({
  id: kit.id,
  name: kit.name,
  blurb: kit.blurb,
}));

/** Read a kit id from saved data. Unknown values fall back to the Electric kit. */
export function sanitizeDrumKit(input: unknown): DrumKitId {
  if (input === 'studio') return 'electric';
  return typeof input === 'string' && KIT_BY_ID.has(input as DrumKitId)
    ? (input as DrumKitId)
    : DEFAULT_DRUM_KIT;
}

export function getDrumKit(id: DrumKitId): DrumKitSpec {
  return KIT_BY_ID.get(id) ?? KITS[0];
}

export function sanitizeDrumBars(input: unknown): DrumBars {
  if (input === 1 || input === 2 || input === 4) return input;
  if (isFiniteNumber(input)) {
    if (input >= 48) return 4;
    if (input >= 24) return 2;
  }
  return 1;
}

export function patternSteps(bars: DrumBars): number {
  return bars * DRUM_STEPS_PER_BAR;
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
  velocity = 1,
): void {
  const frames = Math.max(1, Math.round(kit[voice].seconds * sampleRate));
  const noise = makeNoise(seed ^ VOICE_SEEDS[voice] ^ kit.seed);
  const acoustic = kit.id === 'acoustic';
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
      if (acoustic) {
        // A real kick has a beater click and a short low thump on top of the shell tone.
        const overtone = Math.sin(phase * 1.52) * Math.exp(-t * spec.bodyDecay * 2.1) * 0.22;
        const beater = filteredNoise(0.45, 0.4) * Math.exp(-t * 150) * spec.click;
        value = body + overtone + beater;
      } else {
        const click = t < 0.004 ? (1 - t / 0.004) * spec.click : 0;
        value = body + click;
      }
    } else if (voice === 'snare') {
      const spec = kit.snare;
      phase += (2 * Math.PI * spec.toneFreq) / sampleRate;
      if (acoustic) {
        // Two shell modes plus a second bounce give a woody snare body.
        const shell =
          Math.sin(phase) * Math.exp(-t * spec.toneDecay) +
          Math.sin(phase * 1.74) * Math.exp(-t * spec.toneDecay * 1.7) * 0.55;
        const wireNoise = filteredNoise(spec.hp, spec.lp);
        const wires =
          wireNoise * (Math.exp(-t * spec.noiseDecay) + Math.exp(-t * spec.noiseDecay * 0.35) * 0.28);
        value = shell * spec.toneMix + wires * spec.noiseMix;
      } else {
        const tone = Math.sin(phase) * Math.exp(-t * spec.toneDecay) * spec.toneMix;
        const noiseHit =
          filteredNoise(spec.hp, spec.lp) * Math.exp(-t * spec.noiseDecay) * spec.noiseMix;
        value = tone + noiseHit;
      }
    } else if (voice === 'clap') {
      const spec = kit.clap;
      const noiseHit = filteredNoise(spec.hp, spec.lp);
      let env = 0;
      if (acoustic) {
        // A few hands in a room: spaced slaps and a softer, longer tail.
        for (let slap = 0; slap < spec.bursts + 1; slap += 1) {
          const dt = t - slap * spec.gap * 1.25;
          if (dt >= 0) env = Math.max(env, Math.exp(-dt * spec.burstDecay * 0.7) * (1 - slap * 0.12));
        }
      } else {
        for (let burst = 0; burst < spec.bursts; burst += 1) {
          const dt = t - burst * spec.gap;
          if (dt >= 0) env = Math.max(env, Math.exp(-dt * spec.burstDecay));
        }
      }
      if (t > spec.tailStart) {
        env = Math.max(env, Math.exp(-(t - spec.tailStart) * spec.tailDecay) * spec.tailMix);
      }
      value = noiseHit * env * spec.mix;
    } else {
      const spec = voice === 'closedHat' ? kit.closedHat : kit.openHat;
      if (acoustic) {
        // Cymbals ring on a set of inharmonic metal partials, not just noise.
        const ratios = [1, 1.47, 1.83, 2.29, 2.71, 3.17];
        let metal = 0;
        for (let p = 0; p < ratios.length; p += 1) {
          metal += Math.sin(2 * Math.PI * 412 * ratios[p] * t + p * 1.7) * (1 - p * 0.11);
        }
        metal /= ratios.length;
        const noiseHit = filteredNoise(spec.hp, spec.lp);
        value = (noiseHit * 0.72 + metal * 0.42) * Math.exp(-t * spec.decay) * spec.mix;
      } else {
        value = filteredNoise(spec.hp, spec.lp) * Math.exp(-t * spec.decay) * spec.mix;
      }
    }

    mix[index] += value * velocity;
  }
}

/** Add a small room bloom to the acoustic kit so it sounds less dry than the electric kits. */
function addRoom(mix: Float32Array, sampleRate: number, kit: DrumKitSpec): void {
  if (kit.room <= 0) return;
  const taps: [number, number][] = [
    [0.0125, 0.5],
    [0.021, 0.42],
    [0.034, 0.34],
    [0.049, 0.27],
    [0.071, 0.2],
    [0.097, 0.14],
  ];
  const dry = mix.slice();
  for (const [seconds, gain] of taps) {
    const delay = Math.round(seconds * sampleRate);
    if (delay <= 0) continue;
    const level = kit.room * gain;
    for (let i = delay; i < mix.length; i += 1) {
      mix[i] += dry[i - delay] * level;
    }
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

function emptyVoices(steps: number): DrumVoiceGrid {
  const voices = {} as DrumVoiceGrid;
  for (const voice of DRUM_VOICES) {
    voices[voice.id] = new Array<number>(steps).fill(0);
  }
  return voices;
}

export function emptyDrumSection(bars: DrumBars = 1): DrumPatternSection {
  return { voices: emptyVoices(patternSteps(bars)) };
}

function sanitizeVoices(raw: unknown, steps: number): DrumVoiceGrid {
  const voices = emptyVoices(steps);
  if (!raw || typeof raw !== 'object') return voices;
  const record = raw as Record<string, unknown>;
  for (const voice of DRUM_VOICES) {
    const list = record[voice.id];
    if (!Array.isArray(list)) continue;
    for (let step = 0; step < steps; step += 1) {
      const value = list[step];
      if (typeof value === 'boolean') {
        if (value) voices[voice.id][step] = 1;
      } else if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        voices[voice.id][step] = clamp(value, 0.02, 1);
      }
    }
  }
  return voices;
}

export function emptyDrumPattern(
  bpm = DEFAULT_DRUM_BPM,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
  bars: DrumBars = 1,
): DrumPattern {
  return {
    bpm: sanitizeTempo(bpm),
    bars,
    kit: sanitizeDrumKit(kit),
    volume: DEFAULT_DRUM_VOLUME,
    active: 'A',
    patterns: { A: emptyDrumSection(bars) },
  };
}

/** A simple four-beat pattern to start from. Extra bars stay empty. */
export function defaultDrumSection(bars: DrumBars = 1): DrumPatternSection {
  const section = emptyDrumSection(bars);
  const { voices } = section;
  for (const step of [0, 6, 8, 10]) voices.kick[step] = 1;
  for (const step of [4, 12]) voices.snare[step] = 1;
  for (const step of [0, 2, 4, 6, 8, 10, 12]) voices.closedHat[step] = 0.85;
  voices.openHat[14] = 0.85;
  return section;
}

/** A simple four-beat pattern to start from. */
export function defaultDrumPattern(
  bpm = DEFAULT_DRUM_BPM,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
  bars: DrumBars = 1,
): DrumPattern {
  return {
    bpm: sanitizeTempo(bpm),
    bars,
    kit: sanitizeDrumKit(kit),
    volume: DEFAULT_DRUM_VOLUME,
    active: 'A',
    patterns: { A: defaultDrumSection(bars) },
  };
}

/** Read a saved pattern (old single-grid shape or new bank shape). Returns undefined for bad input. */
export function sanitizeDrumPattern(input: unknown): DrumPattern | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Record<string, unknown>;
  const bpm = sanitizeTempo(raw.bpm);
  const kit = sanitizeDrumKit(raw.kit);
  const volume = isFiniteNumber(raw.volume) ? clamp(raw.volume, 0, 1) : DEFAULT_DRUM_VOLUME;

  if (raw.patterns && typeof raw.patterns === 'object') {
    const bars = sanitizeDrumBars(raw.bars);
    const steps = patternSteps(bars);
    const patterns: Record<string, DrumPatternSection> = {};
    for (const [id, value] of Object.entries(raw.patterns as Record<string, unknown>)) {
      const key = id.trim().slice(0, 3).toUpperCase();
      if (!key || !/^[A-Z]+$/.test(key)) continue;
      const rawSection =
        value && typeof value === 'object' ? (value as Record<string, unknown>).voices : value;
      patterns[key] = { voices: sanitizeVoices(rawSection, steps) };
      if (Object.keys(patterns).length >= DRUM_MAX_PATTERNS) break;
    }
    const ids = Object.keys(patterns);
    if (ids.length === 0) patterns.A = emptyDrumSection(bars);
    const firstId = Object.keys(patterns)[0];
    const active =
      typeof raw.active === 'string' && patterns[raw.active] ? raw.active : firstId;
    return { bpm, bars, kit, volume, active, patterns };
  }

  // Old shape: one grid with 16, 32 or 64 steps.
  const bars = sanitizeDrumBars(raw.steps);
  const voices = sanitizeVoices(raw.voices, patternSteps(bars));
  return {
    bpm,
    bars,
    kit,
    volume,
    active: 'A',
    patterns: { A: { voices } },
  };
}

export function patternIds(pattern: DrumPattern): string[] {
  return Object.keys(pattern.patterns);
}

export function activeDrumSection(pattern: DrumPattern): DrumPatternSection {
  return pattern.patterns[pattern.active] ?? pattern.patterns[patternIds(pattern)[0]] ?? emptyDrumSection(pattern.bars);
}

export function activeDrumVoices(pattern: DrumPattern): DrumVoiceGrid {
  return activeDrumSection(pattern).voices;
}

/** Next free pattern letter (A, B, C...). Returns null when the bank is full. */
export function nextPatternId(pattern: DrumPattern): string | null {
  const used = new Set(Object.keys(pattern.patterns));
  for (let code = 65; code <= 90; code += 1) {
    const id = String.fromCharCode(code);
    if (!used.has(id)) return id;
  }
  return null;
}

/** Add a new empty pattern to the bank and make it active. */
export function addDrumPattern(pattern: DrumPattern): DrumPattern {
  const id = nextPatternId(pattern);
  if (!id) return pattern;
  return {
    ...pattern,
    active: id,
    patterns: { ...pattern.patterns, [id]: emptyDrumSection(pattern.bars) },
  };
}

/** Remove a pattern from the bank. The last remaining pattern cannot be removed. */
export function removeDrumPattern(pattern: DrumPattern, id: string): DrumPattern {
  const ids = Object.keys(pattern.patterns);
  if (ids.length <= 1 || !pattern.patterns[id]) return pattern;
  const patterns: Record<string, DrumPatternSection> = {};
  for (const key of ids) {
    if (key !== id) patterns[key] = pattern.patterns[key];
  }
  const firstId = Object.keys(patterns)[0];
  return {
    ...pattern,
    active: pattern.active === id ? firstId : pattern.active,
    patterns,
  };
}

/** Replace the active pattern's grid. */
export function setActiveDrumVoices(pattern: DrumPattern, voices: DrumVoiceGrid): DrumPattern {
  return {
    ...pattern,
    patterns: {
      ...pattern.patterns,
      [pattern.active]: { voices },
    },
  };
}

/** Resize every pattern in the bank and keep existing hits where they fit. */
export function setDrumBars(pattern: DrumPattern, bars: DrumBars): DrumPattern {
  if (bars === pattern.bars) return pattern;
  const steps = patternSteps(bars);
  const patterns: Record<string, DrumPatternSection> = {};
  for (const [id, section] of Object.entries(pattern.patterns)) {
    const voices = emptyVoices(steps);
    for (const voice of DRUM_VOICES) {
      const source = section.voices[voice.id] ?? [];
      for (let step = 0; step < steps && step < source.length; step += 1) {
        voices[voice.id][step] = source[step] ?? 0;
      }
    }
    patterns[id] = { voices };
  }
  return { ...pattern, bars, patterns };
}

/** Length of the active pattern in seconds. */
export function drumPatternDuration(pattern: DrumPattern): number {
  const steps = patternSteps(pattern.bars);
  return roundTo((steps * 60) / pattern.bpm / 4, 3);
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
  addHit(data, sampleRate, 0, voice, 7, spec, 1);
  addRoom(data, sampleRate, spec);
  finishMix(data, sampleRate, spec);
  return data;
}

export type RenderedDrums = {
  data: Float32Array;
  peaks: number[];
  duration: number;
};

/** Render the active pattern into mono audio for a clip. */
export function renderDrumPattern(
  pattern: DrumPattern,
  sampleRate = DRUM_SAMPLE_RATE,
): RenderedDrums {
  const steps = patternSteps(pattern.bars);
  const duration = (steps * 60) / pattern.bpm / 4;
  const frames = Math.max(1, Math.round(duration * sampleRate));
  const mix = new Float32Array(frames);
  const stepSeconds = 60 / pattern.bpm / 4;
  const kit = getDrumKit(sanitizeDrumKit(pattern.kit));
  const voices = activeDrumVoices(pattern);

  DRUM_VOICES.forEach((voice, voiceIndex) => {
    const grid = voices[voice.id];
    if (!grid) return;
    for (let step = 0; step < steps; step += 1) {
      const velocity = grid[step] ?? 0;
      if (velocity <= 0) continue;
      const startFrame = Math.round(step * stepSeconds * sampleRate);
      const seed = (voiceIndex + 1) * 9301 + (step + 1) * 49297;
      addHit(mix, sampleRate, startFrame, voice.id, seed, kit, clamp(velocity, 0, 1));
    }
  });

  addRoom(mix, sampleRate, kit);
  finishMix(mix, sampleRate, kit);
  return {
    data: mix,
    peaks: computePeaks(mix),
    duration: roundTo(duration, 3),
  };
}
