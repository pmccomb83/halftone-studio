import type {
  DrumBars,
  DrumKitId,
  DrumPattern,
  DrumPatternSection,
  DrumTimeSignature,
  DrumVoiceGrid,
  DrumVoiceId,
} from '../types';
import { clamp, isFiniteNumber, roundTo } from '../lib/presets';
import { computePeaks } from './peaks';
import {
  DRUM_SAMPLE_BANK_PATH,
  DRUM_SAMPLE_MANIFEST,
} from './drumSampleBank';

export const DRUM_STEPS_PER_BAR = 16;
export const DRUM_STEPS = DRUM_STEPS_PER_BAR;
export const DRUM_BARS_OPTIONS: DrumBars[] = [1, 2, 4];
export const DEFAULT_DRUM_TIME_SIG: DrumTimeSignature = '4/4';

export type DrumTimeSigDef = {
  id: DrumTimeSignature;
  beats: number;
  /** Note value of one beat: 4 is a quarter note, 8 is an eighth note. */
  note: 4 | 8;
};

export const DRUM_TIME_SIGNATURES: DrumTimeSigDef[] = [
  { id: '4/4', beats: 4, note: 4 },
  { id: '3/4', beats: 3, note: 4 },
  { id: '2/4', beats: 2, note: 4 },
  { id: '5/4', beats: 5, note: 4 },
  { id: '6/8', beats: 6, note: 8 },
  { id: '7/8', beats: 7, note: 8 },
];

const TIME_SIG_BY_ID = new Map<DrumTimeSignature, DrumTimeSigDef>(
  DRUM_TIME_SIGNATURES.map((sig) => [sig.id, sig]),
);
export const DRUM_MAX_PATTERNS = 26;
export const DRUM_BPM_MIN = 60;
export const DRUM_BPM_MAX = 200;
export const DEFAULT_DRUM_BPM = 100;
export const DEFAULT_DRUM_VOLUME = 0.85;
export const DRUM_SAMPLE_RATE = 48000;
export const DEFAULT_DRUM_KIT: DrumKitId = 'acoustic';

export type DrumVoiceDef = { id: DrumVoiceId; label: string };

/** Every voice the drum machine can show. Each kit offers a subset of these. */
export const DRUM_VOICES: DrumVoiceDef[] = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'clap', label: 'Clap' },
  { id: 'closedHat', label: 'Closed hat' },
  { id: 'openHat', label: 'Open hat' },
  { id: 'rimshot', label: 'Rimshot' },
  { id: 'highTom', label: 'High tom' },
  { id: 'midTom', label: 'Mid tom' },
  { id: 'floorTom', label: 'Floor tom' },
  { id: 'crash', label: 'Crash' },
  { id: 'ride', label: 'Ride' },
  { id: 'rideBell', label: 'Ride bell' },
  { id: 'splash', label: 'Splash' },
  { id: 'china', label: 'China' },
  { id: 'cowbell', label: 'Cowbell' },
];

const VOICE_BY_ID = new Map<DrumVoiceId, DrumVoiceDef>(
  DRUM_VOICES.map((voice) => [voice.id, voice]),
);

/** Level trim for each voice after the source sample is peak-normalised. */
const VOICE_GAIN: Record<DrumVoiceId, number> = {
  kick: 1,
  snare: 0.92,
  clap: 0.78,
  closedHat: 0.42,
  openHat: 0.42,
  rimshot: 0.62,
  highTom: 0.78,
  midTom: 0.78,
  floorTom: 0.8,
  crash: 0.58,
  ride: 0.5,
  rideBell: 0.5,
  splash: 0.52,
  china: 0.52,
  cowbell: 0.46,
};


export type DrumKitSpec = {
  id: DrumKitId;
  name: string;
  blurb: string;
  /** Output trim after the sample mix. */
  output: number;
  /** Voices this kit has recorded samples for. */
  availableVoices: DrumVoiceId[];
};

const KIT_META: Omit<DrumKitSpec, 'availableVoices'>[] = [
  { id: 'electric', name: 'Electric', blurb: 'Classic CR-78 electric percussion.', output: 0.85 },
  { id: '808', name: '808', blurb: 'Real TR-808: deep sub kick, snappy snare, crisp hats.', output: 0.85 },
  { id: '909', name: '909', blurb: 'Real TR-909: punchy kick, bright snare, clap and toms.', output: 0.85 },
  { id: 'lofi', name: 'Lo-fi', blurb: 'Dusty LinnDrum machine with soft bite.', output: 0.85 },
  { id: 'acoustic', name: 'Acoustic', blurb: 'Natural club kit with full toms and cymbals.', output: 0.82 },
  { id: 'jazz', name: 'Jazz', blurb: 'Brushed jazz kit with splash and china.', output: 0.82 },
  { id: 'blues', name: 'Blues', blurb: 'Warm, clean studio kit for blues and roots.', output: 0.82 },
  { id: 'rock', name: 'Rock', blurb: 'Big, loose rock kit with deep toms.', output: 0.82 },
  { id: 'classicRock', name: 'Classic Rock', blurb: 'Dry 1970s rock kit with vintage cymbals.', output: 0.82 },
  { id: 'punk', name: 'Punk', blurb: 'Fast, loud punk and hard rock kit.', output: 0.82 },
  { id: 'indie', name: 'Indie', blurb: 'Snappy, snare-led indie kit with room.', output: 0.82 },
  { id: 'crocell', name: 'Crocell', blurb: 'Metal kit from DrumGizmo: punchy kick, cutting snare, deep toms and full cymbals.', output: 0.82 },
];

const SAMPLE_KEYS = new Set(DRUM_SAMPLE_MANIFEST.map((entry) => entry.key));

function availableVoicesFor(id: DrumKitId): DrumVoiceId[] {
  return DRUM_VOICES.filter((voice) => SAMPLE_KEYS.has(`${id}:${voice.id}`)).map(
    (voice) => voice.id,
  );
}

const KITS: DrumKitSpec[] = KIT_META.map((meta) => ({
  ...meta,
  availableVoices: availableVoicesFor(meta.id),
}));

const KIT_BY_ID = new Map<DrumKitId, DrumKitSpec>(KITS.map((kit) => [kit.id, kit]));

/** Preset drum kits in display order. */
export const DRUM_KITS: { id: DrumKitId; name: string; blurb: string }[] = KITS.map((kit) => ({
  id: kit.id,
  name: kit.name,
  blurb: kit.blurb,
}));

/** Read a kit id from saved data. Unknown values fall back to the default kit. */
export function sanitizeDrumKit(input: unknown): DrumKitId {
  if (input === 'studio') return 'electric';
  return typeof input === 'string' && KIT_BY_ID.has(input as DrumKitId)
    ? (input as DrumKitId)
    : DEFAULT_DRUM_KIT;
}

export function getDrumKit(id: DrumKitId): DrumKitSpec {
  return KIT_BY_ID.get(id) ?? KITS[0];
}

/** Voices this kit can play and show. */
export function kitVoices(id: DrumKitId): DrumVoiceId[] {
  return getDrumKit(sanitizeDrumKit(id)).availableVoices;
}

export function voiceLabel(id: DrumVoiceId): string {
  return VOICE_BY_ID.get(id)?.label ?? id;
}

export function sanitizeDrumBars(input: unknown): DrumBars {
  if (input === 1 || input === 2 || input === 4) return input;
  if (isFiniteNumber(input)) {
    if (input >= 48) return 4;
    if (input >= 24) return 2;
  }
  return 1;
}

export function sanitizeDrumTimeSig(input: unknown): DrumTimeSignature {
  return typeof input === 'string' && TIME_SIG_BY_ID.has(input as DrumTimeSignature)
    ? (input as DrumTimeSignature)
    : DEFAULT_DRUM_TIME_SIG;
}

export function getTimeSig(id: DrumTimeSignature): DrumTimeSigDef {
  return TIME_SIG_BY_ID.get(id) ?? DRUM_TIME_SIGNATURES[0];
}

/** Number of 16th-note steps in one beat of this time signature. */
export function stepsPerBeat(timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG): number {
  return getTimeSig(timeSig).note === 8 ? 2 : 4;
}

/** Number of 16th-note steps in one bar of this time signature. */
export function stepsPerBar(timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG): number {
  const sig = getTimeSig(timeSig);
  return sig.beats * (sig.note === 8 ? 2 : 4);
}

export function patternSteps(
  bars: DrumBars,
  timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG,
): number {
  return bars * stepsPerBar(timeSig);
}

// ---------------------------------------------------------------------------
// Sample bank loading
// ---------------------------------------------------------------------------

let sampleBank: Map<string, Float32Array> | null = null;
let sampleLoad: Promise<void> | null = null;

export function drumSamplesReady(): boolean {
  return sampleBank !== null;
}

function trimDecodedSample(data: Float32Array): Float32Array {
  let start = 0;
  while (start < data.length && Math.abs(data[start]) < 0.004) start += 1;
  if (start >= data.length) return data;
  if (start > 24) start -= 24;
  else start = 0;
  return start > 0 ? data.subarray(start) : data;
}

/**
 * Fetch and decode the bundled drum sample bank. Call this once before
 * rendering beats. The bank is packed as one local file and works offline.
 */
export async function loadDrumSamples(): Promise<void> {
  if (sampleBank) return;
  if (!sampleLoad) {
    sampleLoad = (async () => {
      const base = import.meta.env.BASE_URL || '/';
      const url = new URL(`${base}${DRUM_SAMPLE_BANK_PATH}`, window.location.origin).href;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Could not load the bundled drum samples.');
      }
      const raw = await response.arrayBuffer();
      const ctx = new OfflineAudioContext(1, 1, DRUM_SAMPLE_RATE);
      const map = new Map<string, Float32Array>();
      for (const entry of DRUM_SAMPLE_MANIFEST) {
        const slice = raw.slice(entry.offset, entry.offset + entry.length);
        try {
          const decoded = await ctx.decodeAudioData(slice);
          const data = new Float32Array(decoded.length);
          data.set(decoded.getChannelData(0));
          map.set(entry.key, trimDecodedSample(data));
        } catch (error) {
          console.warn(`Could not decode drum sample “${entry.key}”.`, error);
        }
      }
      sampleBank = map;
    })();
  }
  try {
    await sampleLoad;
  } catch (error) {
    sampleLoad = null;
    throw error;
  }
}

function getSample(kit: DrumKitId, voice: DrumVoiceId): Float32Array | null {
  return sampleBank?.get(`${kit}:${voice}`) ?? null;
}

function addSample(
  mix: Float32Array,
  sample: Float32Array,
  startFrame: number,
  gain: number,
): void {
  if (startFrame >= mix.length || gain === 0) return;
  const offset = Math.max(0, -startFrame);
  const from = Math.max(0, startFrame);
  const count = Math.min(sample.length - offset, mix.length - from);
  for (let i = 0; i < count; i += 1) {
    mix[from + i] += sample[offset + i] * gain;
  }
}

function edgeFade(mix: Float32Array, sampleRate: number): void {
  const fadeFrames = Math.min(Math.floor(sampleRate * 0.006), Math.floor(mix.length / 4));
  for (let i = 0; i < fadeFrames; i += 1) {
    mix[mix.length - 1 - i] *= i / fadeFrames;
  }
}

// ---------------------------------------------------------------------------
// Voices and pattern helpers
// ---------------------------------------------------------------------------

/** Every voice the kit has samples for is shown and played by default. */
export function defaultVoiceIds(kit: DrumKitId): DrumVoiceId[] {
  const available = kitVoices(kit);
  return available.length > 0 ? available.slice() : DRUM_VOICES.slice(0, 1).map((v) => v.id);
}

function orderVoices(ids: Iterable<DrumVoiceId>): DrumVoiceId[] {
  const set = new Set(ids);
  return DRUM_VOICES.filter((voice) => set.has(voice.id)).map((voice) => voice.id);
}

function emptyVoices(steps: number): DrumVoiceGrid {
  const voices = {} as DrumVoiceGrid;
  for (const voice of DRUM_VOICES) {
    voices[voice.id] = new Array<number>(steps).fill(0);
  }
  return voices;
}

export function emptyDrumSection(
  bars: DrumBars = 1,
  timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG,
): DrumPatternSection {
  return { voices: emptyVoices(patternSteps(bars, timeSig)) };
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

function sanitizeVoiceIds(input: unknown, kit: DrumKitId): DrumVoiceId[] {
  const available = kitVoices(kit);
  if (Array.isArray(input)) {
    const picked = orderVoices(
      input.filter(
        (item): item is DrumVoiceId =>
          typeof item === 'string' && available.includes(item as DrumVoiceId),
      ),
    );
    if (picked.length > 0) return picked;
  }
  return defaultVoiceIds(kit);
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
  bars: DrumBars = 1,
  timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG,
): DrumPattern {
  const safeKit = sanitizeDrumKit(kit);
  return {
    bpm: sanitizeTempo(bpm),
    bars,
    timeSig,
    kit: safeKit,
    volume: DEFAULT_DRUM_VOLUME,
    active: 'A',
    voiceIds: defaultVoiceIds(safeKit),
    patterns: { A: emptyDrumSection(bars, timeSig) },
  };
}

/** A simple beat to start from, built from the time signature. Extra bars stay empty. */
export function defaultDrumSection(
  bars: DrumBars = 1,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
  timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG,
): DrumPatternSection {
  const section = emptyDrumSection(bars, timeSig);
  const { voices } = section;
  const available = new Set(kitVoices(kit));
  const steps = patternSteps(bars, timeSig);
  const set = (voice: DrumVoiceId, step: number, velocity: number) => {
    if (step >= 0 && step < steps && available.has(voice)) voices[voice][step] = velocity;
  };
  if (timeSig === '4/4') {
    for (const step of [0, 6, 8, 10]) set('kick', step, 1);
    for (const step of [4, 12]) set('snare', step, 1);
    for (const step of [0, 2, 4, 6, 8, 10, 12]) set('closedHat', step, 0.85);
    set('openHat', 14, 0.85);
    return section;
  }
  const sig = getTimeSig(timeSig);
  const beatSteps = stepsPerBeat(timeSig);
  for (let beat = 0; beat < sig.beats; beat += 1) {
    const start = beat * beatSteps;
    if (beat % 2 === 0) set('kick', start, 1);
    else set('snare', start, 1);
    set('closedHat', start, 0.85);
    if (beatSteps === 4) set('closedHat', start + 2, 0.75);
  }
  return section;
}

/** A simple beat to start from. */
export function defaultDrumPattern(
  bpm = DEFAULT_DRUM_BPM,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
  bars: DrumBars = 1,
  timeSig: DrumTimeSignature = DEFAULT_DRUM_TIME_SIG,
): DrumPattern {
  const safeKit = sanitizeDrumKit(kit);
  return {
    bpm: sanitizeTempo(bpm),
    bars,
    timeSig,
    kit: safeKit,
    volume: DEFAULT_DRUM_VOLUME,
    active: 'A',
    voiceIds: defaultVoiceIds(safeKit),
    patterns: { A: defaultDrumSection(bars, safeKit, timeSig) },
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
    const bars = sanitizeDrumBars(raw.bars ?? raw.steps);
    const timeSig = sanitizeDrumTimeSig(raw.timeSig);
    const steps = patternSteps(bars, timeSig);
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
    if (ids.length === 0) patterns.A = emptyDrumSection(bars, timeSig);
    const firstId = Object.keys(patterns)[0];
    const active =
      typeof raw.active === 'string' && patterns[raw.active] ? raw.active : firstId;
    return {
      bpm,
      bars,
      timeSig,
      kit,
      volume,
      active,
      voiceIds: sanitizeVoiceIds(raw.voiceIds, kit),
      patterns,
    };
  }

  // Old shape: one grid with 16, 32 or 64 steps.
  const bars = sanitizeDrumBars(raw.steps);
  const timeSig = sanitizeDrumTimeSig(raw.timeSig);
  const voices = sanitizeVoices(raw.voices, patternSteps(bars, timeSig));
  return {
    bpm,
    bars,
    timeSig,
    kit,
    volume,
    active: 'A',
    voiceIds: defaultVoiceIds(kit),
    patterns: { A: { voices } },
  };
}

export function patternIds(pattern: DrumPattern): string[] {
  return Object.keys(pattern.patterns);
}

export function activeDrumSection(pattern: DrumPattern): DrumPatternSection {
  return (
    pattern.patterns[pattern.active] ??
    pattern.patterns[patternIds(pattern)[0]] ??
    emptyDrumSection(pattern.bars, sanitizeDrumTimeSig(pattern.timeSig))
  );
}

export function activeDrumVoices(pattern: DrumPattern): DrumVoiceGrid {
  return activeDrumSection(pattern).voices;
}

/** Change the time signature of every pattern in a bank. Steps keep their order; extra steps start empty. */
export function setDrumPatternTimeSig(pattern: DrumPattern, value: DrumTimeSignature): DrumPattern {
  const timeSig = sanitizeDrumTimeSig(value);
  const oldSig = sanitizeDrumTimeSig(pattern.timeSig);
  if (oldSig === timeSig) return pattern;
  const oldSteps = patternSteps(pattern.bars, oldSig);
  const nextSteps = patternSteps(pattern.bars, timeSig);
  const patterns: Record<string, DrumPatternSection> = {};
  for (const [id, section] of Object.entries(pattern.patterns)) {
    const voices = {} as DrumVoiceGrid;
    for (const voice of Object.keys(section.voices) as DrumVoiceId[]) {
      const old = section.voices[voice] ?? [];
      const steps = new Array<number>(nextSteps).fill(0);
      const keep = Math.min(oldSteps, nextSteps, old.length);
      for (let i = 0; i < keep; i += 1) steps[i] = old[i];
      voices[voice] = steps;
    }
    patterns[id] = { voices };
  }
  return { ...pattern, timeSig, patterns };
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
    patterns: {
      ...pattern.patterns,
      [id]: emptyDrumSection(pattern.bars, sanitizeDrumTimeSig(pattern.timeSig)),
    },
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

/**
 * Vary the velocity of every hit in the active pattern so it sounds less
 * mechanical. Beats get a small accent, off-beats a small cut, and each hit
 * gets a random level change of up to `amount`.
 */
export function humanizeDrumPattern(pattern: DrumPattern, amount = 0.16): DrumPattern {
  const timeSig = sanitizeDrumTimeSig(pattern.timeSig);
  const beatSteps = stepsPerBeat(timeSig);
  const barSteps = stepsPerBar(timeSig);
  const section = activeDrumSection(pattern);
  const voices = { ...section.voices } as DrumVoiceGrid;
  for (const voice of DRUM_VOICES) {
    const grid = section.voices[voice.id] ?? [];
    let next: number[] | null = null;
    for (let step = 0; step < grid.length; step += 1) {
      const velocity = grid[step] ?? 0;
      if (velocity <= 0) continue;
      if (!next) next = grid.slice();
      const inBar = step % barSteps;
      const onBeat = inBar % beatSteps === 0;
      const beat = Math.floor(inBar / beatSteps);
      const accent = onBeat ? (beat === 0 ? 0.05 : 0.02) : -0.04;
      const jitter = (Math.random() * 2 - 1) * amount;
      next[step] = roundTo(clamp(velocity * (1 + jitter) + accent, 0.2, 1), 2);
    }
    if (next) voices[voice.id] = next;
  }
  return setActiveDrumVoices(pattern, voices);
}

function resizePattern(
  pattern: DrumPattern,
  bars: DrumBars,
  timeSig: DrumTimeSignature,
): DrumPattern {
  const steps = patternSteps(bars, timeSig);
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
  return { ...pattern, bars, timeSig, patterns };
}

/** Resize every pattern in the bank and keep existing hits where they fit. */
export function setDrumBars(pattern: DrumPattern, bars: DrumBars): DrumPattern {
  const timeSig = sanitizeDrumTimeSig(pattern.timeSig);
  if (bars === pattern.bars) return pattern;
  return resizePattern(pattern, bars, timeSig);
}

/** Change the time signature of every pattern and keep existing hits where they fit. */
export function setDrumTimeSignature(
  pattern: DrumPattern,
  timeSig: DrumTimeSignature,
): DrumPattern {
  const safe = sanitizeDrumTimeSig(timeSig);
  if (safe === sanitizeDrumTimeSig(pattern.timeSig)) return pattern;
  return resizePattern(pattern, pattern.bars, safe);
}

/** Add a voice to the grid if the kit has a sample for it. */
export function addVoiceToPattern(pattern: DrumPattern, voice: DrumVoiceId): DrumPattern {
  if (!kitVoices(pattern.kit).includes(voice)) return pattern;
  if (pattern.voiceIds.includes(voice)) return pattern;
  return { ...pattern, voiceIds: orderVoices([...pattern.voiceIds, voice]) };
}

/** Remove a voice from the grid and clear its hits in every pattern. */
export function removeVoiceFromPattern(pattern: DrumPattern, voice: DrumVoiceId): DrumPattern {
  if (!pattern.voiceIds.includes(voice) || pattern.voiceIds.length <= 1) return pattern;
  const patterns: Record<string, DrumPatternSection> = {};
  for (const [id, section] of Object.entries(pattern.patterns)) {
    const voices = {
      ...section.voices,
      [voice]: new Array<number>(patternSteps(pattern.bars, sanitizeDrumTimeSig(pattern.timeSig))).fill(0),
    };
    patterns[id] = { voices };
  }
  return {
    ...pattern,
    voiceIds: pattern.voiceIds.filter((id) => id !== voice),
    patterns,
  };
}

/** After a kit change, show every voice the new kit has samples for. */
export function syncVoicesForKit(pattern: DrumPattern, kit: DrumKitId): DrumPattern {
  const safeKit = sanitizeDrumKit(kit);
  return { ...pattern, kit: safeKit, voiceIds: defaultVoiceIds(safeKit) };
}

/** Length of the active pattern in seconds. */
export function drumPatternDuration(pattern: DrumPattern): number {
  const timeSig = sanitizeDrumTimeSig(pattern.timeSig);
  const steps = patternSteps(pattern.bars, timeSig);
  return roundTo((steps * 60) / pattern.bpm / stepsPerBeat(timeSig), 3);
}

function resampleLinear(data: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return data;
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.round(data.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const source = i * ratio;
    const index = Math.floor(source);
    const frac = source - index;
    const a = data[index] ?? 0;
    const b = data[index + 1] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/** Return one recorded hit for auditioning, scaled by the voice level. */
export function renderDrumHit(
  voice: DrumVoiceId,
  sampleRate = DRUM_SAMPLE_RATE,
  kit: DrumKitId = DEFAULT_DRUM_KIT,
): Float32Array {
  const id = sanitizeDrumKit(kit);
  const spec = getDrumKit(id);
  const sample = getSample(id, voice);
  if (!sample) return new Float32Array(0);
  const source = resampleLinear(sample, DRUM_SAMPLE_RATE, sampleRate);
  const out = new Float32Array(source.length);
  const gain = VOICE_GAIN[voice] * spec.output;
  for (let i = 0; i < source.length; i += 1) out[i] = source[i] * gain;
  return out;
}

export type RenderedDrums = {
  data: Float32Array;
  peaks: number[];
  /** Musical pattern length in seconds. */
  duration: number;
  /** Full audio length in seconds, including any ring-out tail. */
  audioDuration: number;
};

/** Render the active pattern from the kit's recorded samples into mono audio. */
export function renderDrumPattern(
  pattern: DrumPattern,
  sampleRate = DRUM_SAMPLE_RATE,
): RenderedDrums {
  const timeSig = sanitizeDrumTimeSig(pattern.timeSig);
  const steps = patternSteps(pattern.bars, timeSig);
  const stepSeconds = 60 / pattern.bpm / stepsPerBeat(timeSig);
  const patternDuration = steps * stepSeconds;
  const patternFrames = Math.max(1, Math.round(patternDuration * sampleRate));
  const kitId = sanitizeDrumKit(pattern.kit);
  const spec = getDrumKit(kitId);
  const voices = activeDrumVoices(pattern);
  const available = new Set(spec.availableVoices);
  const visible = pattern.voiceIds.length > 0 ? pattern.voiceIds : defaultVoiceIds(kitId);

  // Let hits near the end of the pattern ring out in full instead of
  // truncating their samples at the pattern boundary.
  let frames = patternFrames;
  for (const voice of visible) {
    if (!available.has(voice)) continue;
    const sample = getSample(kitId, voice);
    if (!sample) continue;
    const grid = voices[voice];
    if (!grid) continue;
    for (let step = 0; step < steps; step += 1) {
      if ((grid[step] ?? 0) <= 0) continue;
      const startFrame = Math.round(step * stepSeconds * sampleRate);
      frames = Math.max(frames, startFrame + sample.length);
    }
  }

  const mix = new Float32Array(frames);
  for (const voice of visible) {
    if (!available.has(voice)) continue;
    const sample = getSample(kitId, voice);
    if (!sample) continue;
    const grid = voices[voice];
    if (!grid) continue;
    const gain = VOICE_GAIN[voice] * spec.output;
    for (let step = 0; step < steps; step += 1) {
      const velocity = grid[step] ?? 0;
      if (velocity <= 0) continue;
      const startFrame = Math.round(step * stepSeconds * sampleRate);
      addSample(mix, sample, startFrame, clamp(velocity, 0, 1) * gain);
    }
  }

  edgeFade(mix, sampleRate);
  return {
    data: mix,
    peaks: computePeaks(mix),
    duration: roundTo(patternDuration, 3),
    audioDuration: roundTo(frames / sampleRate, 3),
  };
}
