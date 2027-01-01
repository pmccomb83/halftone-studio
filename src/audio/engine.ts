import type {
  AudioClip,
  AutomationLane,
  LoopRange,
  MasterSettings,
  PluginInstance,
  RecordedTake,
  Track,
} from '../types';
import {
  bufferChannels,
  integratedLoudnessOfBuffer,
  peakDbOfBuffer,
} from './loudness';
import {
  clamp,
  clipAudibleDuration,
  dbToGain,
  mixAudibleDuration,
  mixDuration,
  roundTo,
} from '../lib/presets';
import { drumPatternDuration } from './drums';
import {
  createBuiltEffect,
  effectChainSignature,
  effectTailSeconds,
  scheduleAutomationParam,
  type BuiltEffect,
} from '../lib/effects';

type SinkAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

export type MetronomeSound = 'default' | 'bright' | 'soft';

type MetronomeSoundSpec = {
  accentFrequency: number;
  accentLevel: number;
  beatFrequency: number;
  beatLevel: number;
};

const METRONOME_SOUNDS: Record<MetronomeSound, MetronomeSoundSpec> = {
  default: { accentFrequency: 1760, accentLevel: 0.5, beatFrequency: 1175, beatLevel: 0.36 },
  bright: { accentFrequency: 2217, accentLevel: 0.48, beatFrequency: 1568, beatLevel: 0.36 },
  soft: { accentFrequency: 1175, accentLevel: 0.42, beatFrequency: 880, beatLevel: 0.3 },
};

type MasterChain = {
  input: GainNode;
  lowCut: BiquadFilterNode;
  lowShelf: BiquadFilterNode;
  lowMidPeak: BiquadFilterNode;
  midPeak: BiquadFilterNode;
  highMidPeak: BiquadFilterNode;
  highShelf: BiquadFilterNode;
  highCut: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  dry: GainNode;
  wet: GainNode;
  shaper: WaveShaperNode;
  makeup: GainNode;
  level: GainNode;
  limiter: DynamicsCompressorNode;
  warmth: number;
};

type EffectChain = {
  source: AudioNode;
  entry: GainNode;
  exit: GainNode;
  effects: BuiltEffect[];
  /** Level taps after each effect, keyed by effect instance id. */
  meters: Map<string, { analyser: AnalyserNode; buf: Float32Array<ArrayBuffer> }>;
  signature: string;
  /** Longest effect tail, in seconds, so an old chain can ring out. */
  tail: number;
  disposeTimer: number | null;
};

type LiveTrackNode = {
  sources: AudioBufferSourceNode[];
  input: GainNode;
  chain: EffectChain;
  staleChains: EffectChain[];
  gain: GainNode;
  panner: StereoPannerNode;
  analyser: AnalyserNode;
  meterBuf: Float32Array<ArrayBuffer>;
};

type EngineCallbacks = {
  onPlaybackEnd?: () => void;
  onInputEnded?: () => void;
  /** Effective input gain in dB, after the auto gain adjustment. */
  onInputGainAdjusted?: (gainDb: number) => void;
};

/** Lowest and highest input gain the user can set with the slider, in dB. */
export const INPUT_GAIN_MIN_DB = -36;
export const INPUT_GAIN_MAX_DB = 12;
/** Peak level the auto gain aims for (-12 dBFS). The headroom covers fast transients,
 * gain smoothing and effects that add gain, so the input does not clip. */
const AUTO_GAIN_TARGET_PEAK = 0.25;
/** How often auto gain checks the input peak, in milliseconds. Shorter than the analyser window. */
const AUTO_GAIN_POLL_MS = 20;
/** Time auto gain holds a lower gain before easing back up, in milliseconds. */
const AUTO_GAIN_HOLD_MS = 500;
/** How fast auto gain eases up toward the target peak, in dB per second. */
const AUTO_GAIN_RISE_DB_PER_S = 4;
/** Plain gain below the knee, then rounded peaks that never pass the curve ceiling. */
function softClipCurve(knee: number, head: number, points: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i += 1) {
    const x = (i * 2) / (points - 1) - 1;
    const magnitude = Math.abs(x);
    const shaped =
      magnitude <= knee ? magnitude : knee + head * Math.tanh((magnitude - knee) / head);
    curve[i] = Math.sign(x) * shaped;
  }
  return curve;
}
/** Input safety curve: plain gain below 0.75, rounded peaks with a 0.92 ceiling. */
const INPUT_SAFETY_KNEE = 0.75;
const INPUT_SAFETY_HEAD = 0.2;
const SAFETY_CLIP_CURVE = softClipCurve(INPUT_SAFETY_KNEE, INPUT_SAFETY_HEAD, 8193);
/** Raw post-gain input level that reaches the input safety curve ceiling. */
const INPUT_CEILING =
  INPUT_SAFETY_KNEE + INPUT_SAFETY_HEAD * Math.tanh((1 - INPUT_SAFETY_KNEE) / INPUT_SAFETY_HEAD);
/** Time the input clip warning stays on after the last peak at the ceiling, in milliseconds. */
const INPUT_CLIP_HOLD_MS = 2500;
/** Final output safety curve: plain gain below 0.96, rounded peaks with a 0.986 ceiling. */
const OUTPUT_SAFETY_CURVE = softClipCurve(0.96, 0.03, 4097);

const DEFAULT_MASTER: MasterSettings = {
  bypass: false,
  preset: 'streaming',
  lowCut: 20,
  lowFreq: 100,
  low: 0,
  lowMidFreq: 300,
  lowMid: 0,
  lowMidQ: 1,
  midFreq: 1000,
  mid: 0,
  midQ: 0.8,
  highMidFreq: 3200,
  highMid: 0,
  highMidQ: 1,
  highFreq: 9000,
  high: 0.5,
  highCut: 20000,
  warmth: 16,
  glue: 24,
  level: 0.5,
  ceiling: -1,
};

function saturationCurve(warmth: number): Float32Array<ArrayBuffer> {
  const points = 4097;
  const curve = new Float32Array(points);
  const drive = 1 + (warmth / 100) * 7;
  for (let i = 0; i < points; i += 1) {
    const x = (i * 2) / (points - 1) - 1;
    // tanh(drive * x) / drive keeps small signals at unity while rounding peaks.
    curve[i] = Math.tanh(drive * x) / drive;
  }
  return curve;
}

function setParam(param: AudioParam, value: number, ctx: BaseAudioContext, smooth: boolean): void {
  if (smooth) {
    param.setTargetAtTime(value, ctx.currentTime, 0.02);
  } else {
    param.value = value;
  }
}

function applyMasterChain(chain: MasterChain, settings: MasterSettings, ctx: BaseAudioContext, smooth: boolean): void {
  const bypassed = settings.bypass;

  setParam(chain.lowCut.frequency, bypassed ? 20 : clamp(settings.lowCut, 20, 500), ctx, smooth);
  setParam(chain.lowShelf.frequency, bypassed ? 100 : clamp(settings.lowFreq, 40, 400), ctx, smooth);
  setParam(chain.lowShelf.gain, bypassed ? 0 : clamp(settings.low, -6, 6), ctx, smooth);
  setParam(
    chain.lowMidPeak.frequency,
    bypassed ? 300 : clamp(settings.lowMidFreq, 150, 900),
    ctx,
    smooth,
  );
  setParam(chain.lowMidPeak.gain, bypassed ? 0 : clamp(settings.lowMid, -6, 6), ctx, smooth);
  setParam(chain.lowMidPeak.Q, bypassed ? 1 : clamp(settings.lowMidQ, 0.3, 4), ctx, smooth);
  setParam(
    chain.midPeak.frequency,
    bypassed ? 1000 : clamp(settings.midFreq, 400, 3000),
    ctx,
    smooth,
  );
  setParam(chain.midPeak.gain, bypassed ? 0 : clamp(settings.mid, -6, 6), ctx, smooth);
  setParam(chain.midPeak.Q, bypassed ? 0.8 : clamp(settings.midQ, 0.3, 4), ctx, smooth);
  setParam(
    chain.highMidPeak.frequency,
    bypassed ? 3200 : clamp(settings.highMidFreq, 1500, 8000),
    ctx,
    smooth,
  );
  setParam(chain.highMidPeak.gain, bypassed ? 0 : clamp(settings.highMid, -6, 6), ctx, smooth);
  setParam(chain.highMidPeak.Q, bypassed ? 1 : clamp(settings.highMidQ, 0.3, 4), ctx, smooth);
  setParam(
    chain.highShelf.frequency,
    bypassed ? 9000 : clamp(settings.highFreq, 3000, 14000),
    ctx,
    smooth,
  );
  setParam(chain.highShelf.gain, bypassed ? 0 : clamp(settings.high, -6, 6), ctx, smooth);
  setParam(
    chain.highCut.frequency,
    bypassed ? 20000 : clamp(settings.highCut, 2000, 20000),
    ctx,
    smooth,
  );

  const glue = clamp(settings.glue, 0, 100);
  if (bypassed || glue <= 0.01) {
    setParam(chain.compressor.threshold, 0, ctx, smooth);
    setParam(chain.compressor.ratio, 1, ctx, smooth);
    setParam(chain.compressor.knee, 0, ctx, smooth);
    setParam(chain.compressor.attack, 0.003, ctx, smooth);
    setParam(chain.compressor.release, 0.25, ctx, smooth);
    setParam(chain.makeup.gain, 1, ctx, smooth);
  } else {
    setParam(chain.compressor.threshold, -6 - glue * 0.3, ctx, smooth);
    setParam(chain.compressor.ratio, 1 + glue * 0.075, ctx, smooth);
    setParam(chain.compressor.knee, 8, ctx, smooth);
    setParam(chain.compressor.attack, 0.008, ctx, smooth);
    setParam(chain.compressor.release, 0.17, ctx, smooth);
    setParam(chain.makeup.gain, dbToGain(glue * 0.09), ctx, smooth);
  }

  const warmth = bypassed ? 0 : clamp(settings.warmth, 0, 100);
  if (Math.abs(chain.warmth - warmth) > 0.001) {
    chain.shaper.curve = saturationCurve(warmth);
    chain.warmth = warmth;
  }
  const wetAmount = 0.72 * Math.pow(warmth / 100, 1.1);
  setParam(chain.wet.gain, wetAmount, ctx, smooth);
  setParam(chain.dry.gain, 1 - wetAmount, ctx, smooth);

  setParam(chain.level.gain, bypassed ? 1 : dbToGain(settings.level), ctx, smooth);

  const ceiling = clamp(settings.ceiling, -3, -0.1);
  if (bypassed) {
    setParam(chain.limiter.threshold, 0, ctx, smooth);
    setParam(chain.limiter.ratio, 1, ctx, smooth);
    setParam(chain.limiter.knee, 0, ctx, smooth);
    setParam(chain.limiter.attack, 0.003, ctx, smooth);
    setParam(chain.limiter.release, 0.25, ctx, smooth);
  } else {
    setParam(chain.limiter.threshold, ceiling, ctx, smooth);
    setParam(chain.limiter.ratio, 20, ctx, smooth);
    setParam(chain.limiter.knee, 0, ctx, smooth);
    setParam(chain.limiter.attack, 0.002, ctx, smooth);
    setParam(chain.limiter.release, 0.08, ctx, smooth);
  }
}

function buildMasterChain(
  ctx: BaseAudioContext,
  destination: AudioNode,
  settings: MasterSettings,
  smooth: boolean,
): MasterChain {
  const input = ctx.createGain();
  const lowCut = ctx.createBiquadFilter();
  lowCut.type = 'highpass';
  lowCut.Q.value = 0.7;

  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';

  const lowMidPeak = ctx.createBiquadFilter();
  lowMidPeak.type = 'peaking';

  const midPeak = ctx.createBiquadFilter();
  midPeak.type = 'peaking';

  const highMidPeak = ctx.createBiquadFilter();
  highMidPeak.type = 'peaking';

  const highShelf = ctx.createBiquadFilter();
  highShelf.type = 'highshelf';

  const highCut = ctx.createBiquadFilter();
  highCut.type = 'lowpass';
  highCut.Q.value = 0.7;

  const compressor = ctx.createDynamicsCompressor();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '4x';
  const makeup = ctx.createGain();
  const level = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();

  input
    .connect(lowCut)
    .connect(lowShelf)
    .connect(lowMidPeak)
    .connect(midPeak)
    .connect(highMidPeak)
    .connect(highShelf)
    .connect(highCut)
    .connect(compressor);
  compressor.connect(dry).connect(makeup);
  compressor.connect(shaper).connect(wet).connect(makeup);
  makeup.connect(level).connect(limiter).connect(destination);

  const chain: MasterChain = {
    input,
    lowCut,
    lowShelf,
    lowMidPeak,
    midPeak,
    highMidPeak,
    highShelf,
    highCut,
    compressor,
    dry,
    wet,
    shaper,
    makeup,
    level,
    limiter,
    warmth: -1,
  };
  applyMasterChain(chain, settings, ctx, smooth);
  return chain;
}

function clipBuffer(
  ctx: BaseAudioContext,
  clip: AudioClip,
  cache: Map<string, AudioBuffer>,
): AudioBuffer | null {
  const cached = cache.get(clip.audioId);
  if (cached) return cached;
  if (clip.data.length === 0) return null;
  const buffer = ctx.createBuffer(1, clip.data.length, clip.sampleRate);
  buffer.getChannelData(0).set(clip.data);
  cache.set(clip.audioId, buffer);
  return buffer;
}

function effectiveGain(track: Track, anySolo: boolean): number {
  if (track.muted || (anySolo && !track.soloed)) return 0;
  return clamp(track.volume, 0, 2);
}

function clipGain(clip: AudioClip): number {
  return dbToGain(clamp(clip.gainDb, -24, 24));
}

/**
 * True when a drum clip ends before its pattern ends and no joined clip picks
 * the audio up at that exact point. Its end needs a short fade to stop cleanly.
 */
function drumClipCutsShort(track: Track, clip: AudioClip): boolean {
  if (!clip.drum || clip.sampleRate <= 0) return false;
  const remaining = drumPatternDuration(clip.drum) - clip.offset;
  if (clip.duration >= remaining - 0.0005) return false;
  const end = roundTo(clip.start + clip.duration, 3);
  const nextOffset = roundTo(clip.offset + clip.duration, 3);
  return !track.clips.some(
    (other) =>
      other.id !== clip.id &&
      Boolean(other.drum) &&
      Math.abs(other.start - end) < 0.002 &&
      Math.abs(other.offset - nextOffset) < 0.002,
  );
}

/** Fade a drum clip's cut end on a context clock so it does not click. */
function fadeDrumCutEnd(gain: AudioParam, level: number, startAt: number, endAt: number): void {
  const fade = Math.min(0.004, Math.max(0.001, endAt - startAt) / 4);
  gain.setValueAtTime(level, startAt);
  gain.setValueAtTime(level, Math.max(startAt, endAt - fade));
  gain.linearRampToValueAtTime(0, endAt);
}

/** Changes that need the clip schedule to be rescheduled. Volume, pan, mute, solo and effect chains stay live. */
function arrangementSignature(tracks: Track[]): string {
  return tracks
    .map(
      (track) =>
        `${track.id}:${track.clips
          .map(
            (clip) =>
              `${clip.id}@${clip.audioId}:${clip.start}:${clip.offset}:${clip.duration}:${clip.gainDb}`,
          )
          .join(',')}`,
    )
    .join('|');
}

/** Timeline end for playback, including clip ring-out and effect tails. */
function mixPlaybackEnd(tracks: Track[], tempo = 120, extraTail = 0): number {
  let effectTail = 0;
  for (const track of tracks) {
    effectTail = Math.max(effectTail, effectTailSeconds(track.inserts, tempo));
  }
  return Math.max(mixDuration(tracks), mixAudibleDuration(tracks)) + Math.max(effectTail, extraTail);
}

/** Longest active effect tail on any track or the master bus, in seconds. */
function mixEffectTail(tracks: Track[], tempo = 120, extraTail = 0): number {
  let effectTail = 0;
  for (const track of tracks) {
    effectTail = Math.max(effectTail, effectTailSeconds(track.inserts, tempo));
  }
  return Math.max(effectTail, extraTail);
}

/** Find a non-empty automation lane by target. */
function automationLane(track: Track, target: string): AutomationLane | null {
  return (
    track.automation?.find((lane) => lane.target === target && lane.points.length > 0) ?? null
  );
}

/** Schedule the track volume lane, including the mute and solo factor. */
function scheduleVolumeAutomation(
  param: AudioParam,
  track: Track,
  anySolo: boolean,
  startFrom: number,
  when: number,
): boolean {
  const lane = automationLane(track, 'volume');
  if (!lane) return false;
  const muted = track.muted || (anySolo && !track.soloed);
  scheduleAutomationParam(param, lane.points, track.volume, startFrom, when, (value) =>
    muted ? 0 : clamp(value, 0, 1.5),
  );
  return true;
}

/** Schedule the track pan lane. */
function schedulePanAutomation(
  param: AudioParam,
  track: Track,
  startFrom: number,
  when: number,
): boolean {
  const lane = automationLane(track, 'pan');
  if (!lane) return false;
  scheduleAutomationParam(param, lane.points, track.pan, startFrom, when, (value) =>
    clamp(value, -1, 1),
  );
  return true;
}

/** Schedule every effect parameter lane on a track. */
function scheduleEffectAutomation(
  effects: BuiltEffect[],
  track: Track,
  startFrom: number,
  when: number,
  tempo: number,
): void {
  for (const lane of track.automation ?? []) {
    if (!lane.target.startsWith('fx:') || lane.points.length === 0) continue;
    const parts = lane.target.split(':');
    if (parts.length < 3) continue;
    const instanceId = parts[1];
    const key = parts.slice(2).join(':');
    const effect = effects.find((item) => item.instanceId === instanceId);
    effect?.automate?.(key, lane.points, startFrom, when, tempo);
  }
}

/** Crossfade time for a live effect chain swap, in seconds. */
const EFFECT_CHAIN_FADE = 0.02;
/** Extra time after the fade before an old chain is torn down, in seconds. */
const EFFECT_CHAIN_CLEANUP_MARGIN = 0.08;

/**
 * Build an effect chain from source to destination. Each chain has its own
 * entry and exit gain, so an old chain can fade out while a new one fades in.
 */
function buildEffectChain(
  ctx: BaseAudioContext,
  source: AudioNode,
  destination: AudioNode,
  inserts: Track['inserts'],
  initialGain: number,
  tempo = 120,
): EffectChain {
  const entry = ctx.createGain();
  entry.gain.value = initialGain;
  const exit = ctx.createGain();
  const effects: BuiltEffect[] = [];
  const meters = new Map<string, { analyser: AnalyserNode; buf: Float32Array<ArrayBuffer> }>();
  let last: AudioNode = entry;
  for (const instance of inserts ?? []) {
    if (instance.bypassed) continue;
    const effect = createBuiltEffect(ctx, instance, tempo);
    if (!effect) continue;
    last.connect(effect.input);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.5;
    effect.output.connect(analyser);
    meters.set(instance.id, { analyser, buf: new Float32Array(analyser.fftSize) });
    last = analyser;
    effects.push(effect);
  }
  last.connect(exit);
  source.connect(entry);
  exit.connect(destination);
  return {
    source,
    entry,
    exit,
    effects,
    meters,
    signature: effectChainSignature(inserts),
    tail: effectTailSeconds(inserts, tempo),
    disposeTimer: null,
  };
}

/** Fade a chain in or out from its current level, so a swap does not click. */
function fadeEffectChain(ctx: BaseAudioContext, chain: EffectChain, target: number): void {
  const now = ctx.currentTime;
  chain.entry.gain.cancelScheduledValues(now);
  chain.entry.gain.setTargetAtTime(target, now, EFFECT_CHAIN_FADE / 3);
}

function disposeEffectChain(chain: EffectChain): void {
  if (chain.disposeTimer !== null) {
    window.clearTimeout(chain.disposeTimer);
    chain.disposeTimer = null;
  }
  for (const effect of chain.effects) effect.dispose();
  chain.effects = [];
  for (const meter of chain.meters.values()) {
    try {
      meter.analyser.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  chain.meters.clear();
  try {
    chain.source.disconnect(chain.entry);
  } catch {
    // Already disconnected.
  }
  try {
    chain.entry.disconnect();
  } catch {
    // Already disconnected.
  }
  try {
    chain.exit.disconnect();
  } catch {
    // Already disconnected.
  }
}

/** Fade an old chain out, let its effect tails ring, then tear it down. */
function retireEffectChain(ctx: BaseAudioContext, chain: EffectChain, stale: EffectChain[]): void {
  fadeEffectChain(ctx, chain, 0);
  const delay = Math.max(0.05, EFFECT_CHAIN_FADE + chain.tail + EFFECT_CHAIN_CLEANUP_MARGIN) * 1000;
  chain.disposeTimer = window.setTimeout(() => {
    chain.disposeTimer = null;
    const index = stale.indexOf(chain);
    if (index >= 0) stale.splice(index, 1);
    disposeEffectChain(chain);
  }, delay);
  stale.push(chain);
}

function edgeFades(data: Float32Array, sampleRate: number): void {
  const fadeIn = Math.min(Math.floor(sampleRate * 0.002), Math.floor(data.length / 4));
  const fadeOut = Math.min(Math.floor(sampleRate * 0.01), Math.floor(data.length / 4));
  for (let i = 0; i < fadeIn; i += 1) data[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i += 1) data[data.length - 1 - i] *= i / fadeOut;
}

function fadeOutBuffer(buffer: AudioBuffer, seconds = 0.006): void {
  const frames = Math.min(Math.floor(buffer.sampleRate * seconds), buffer.length);
  if (frames <= 1) return;
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < frames; i += 1) {
      data[data.length - 1 - i] *= i / frames;
    }
  }
}

export type RenderOptions = {
  flat?: boolean;
  applyCeiling?: boolean;
  /** Render only this track, ignoring mute and solo, for individual track export. */
  stemTrackId?: string;
  /** Built-in effects on the master bus. */
  masterInserts?: PluginInstance[];
  /** Song tempo for tempo-synced effects and automation. */
  tempo?: number;
};

/**
 * Offline render of the arrangement. Used for metering, auto-mastering and
 * final WAV export so all three hear exactly the same mix.
 */
export async function renderMix(
  tracks: Track[],
  master: MasterSettings,
  sampleRate: number,
  options: RenderOptions = {},
): Promise<AudioBuffer> {
  const musicalDuration = mixDuration(tracks);
  if (tracks.length === 0 || musicalDuration <= 0) {
    throw new Error('Record or import audio before rendering.');
  }
  const duration = Math.max(musicalDuration, mixAudibleDuration(tracks));

  const flat = Boolean(options.flat);
  const tailSeconds = flat ? 0.02 : 0.22;
  const stemTrackId = options.stemTrackId;
  const tempo = options.tempo ?? 120;
  const masterInserts = options.masterInserts ?? [];
  const anySolo = tracks.some((track) => track.soloed);
  let effectTail = 0;
  for (const track of tracks) {
    if (stemTrackId !== undefined && track.id !== stemTrackId) continue;
    effectTail = Math.max(effectTail, effectTailSeconds(track.inserts, tempo));
  }
  if (!flat) {
    effectTail = Math.max(effectTail, effectTailSeconds(masterInserts, tempo));
  }
  const renderLength = Math.max(
    1,
    Math.ceil((duration + tailSeconds + effectTail) * sampleRate),
  );
  const ctx = new OfflineAudioContext(2, renderLength, sampleRate);

  let destination: AudioNode = ctx.destination;
  if (!flat) {
    const chain = buildMasterChain(ctx, ctx.destination, master, false);
    const masterInput = ctx.createGain();
    let last: AudioNode = masterInput;
    for (const instance of masterInserts) {
      if (instance.bypassed) continue;
      const effect = createBuiltEffect(ctx, instance, tempo);
      if (!effect) continue;
      last.connect(effect.input);
      last = effect.output;
    }
    last.connect(chain.input);
    destination = masterInput;
  }

  const bufferCache = new Map<string, AudioBuffer>();
  for (const track of tracks) {
    if (stemTrackId !== undefined && track.id !== stemTrackId) continue;
    const stem = stemTrackId !== undefined;
    const gainValue = stem ? clamp(track.volume, 0, 2) : effectiveGain(track, anySolo);
    if ((gainValue <= 0 && !automationLane(track, 'volume')) || track.clips.length === 0) continue;
    const trackInput = ctx.createGain();
    let last: AudioNode = trackInput;
    const effects: BuiltEffect[] = [];
    for (const instance of track.inserts ?? []) {
      if (instance.bypassed) continue;
      const effect = createBuiltEffect(ctx, instance, tempo);
      if (!effect) continue;
      last.connect(effect.input);
      last = effect.output;
      effects.push(effect);
    }
    const trackGain = ctx.createGain();
    trackGain.gain.value = gainValue;
    if (stem) {
      const volumeLane = automationLane(track, 'volume');
      if (volumeLane) {
        scheduleAutomationParam(trackGain.gain, volumeLane.points, track.volume, 0, 0, (value) => clamp(value, 0, 2));
      }
    } else {
      scheduleVolumeAutomation(trackGain.gain, track, anySolo, 0, 0);
    }
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(track.pan, -1, 1);
    schedulePanAutomation(panner.pan, track, 0, 0);
    scheduleEffectAutomation(effects, track, 0, 0, tempo);
    last.connect(trackGain);
    trackGain.connect(panner).connect(destination);

    for (const clip of track.clips) {
      if (clip.duration <= 0) continue;
      const buffer = clipBuffer(ctx, clip, bufferCache);
      if (!buffer) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      const level = clipGain(clip);
      gain.gain.value = level;
      source.connect(gain).connect(trackInput);
      const startAt = Math.max(0, clip.start);
      if (drumClipCutsShort(track, clip)) {
        fadeDrumCutEnd(gain.gain, level, startAt, startAt + clipAudibleDuration(clip));
      }
      source.start(
        startAt,
        Math.max(0, clip.offset),
        Math.max(0.001, clipAudibleDuration(clip)),
      );
    }
  }

  const rendered = await ctx.startRendering();
  const targetLength = Math.min(
    rendered.length,
    Math.ceil((duration + effectTail) * sampleRate),
  );
  const output = new AudioBuffer({
    length: targetLength,
    numberOfChannels: 2,
    sampleRate,
  });
  for (let c = 0; c < 2; c += 1) {
    output.getChannelData(c).set(rendered.getChannelData(c).subarray(0, targetLength));
  }
  fadeOutBuffer(output, 0.006);

  if (!flat && options.applyCeiling && !master.bypass) {
    const peak = peakDbOfBuffer(output);
    if (Number.isFinite(peak) && peak > master.ceiling) {
      const trim = dbToGain(master.ceiling - peak - 0.01);
      for (let c = 0; c < 2; c += 1) {
        const data = output.getChannelData(c);
        for (let i = 0; i < data.length; i += 1) data[i] *= trim;
      }
    }
  }

  return output;
}

export async function analyzeMix(
  tracks: Track[],
  master: MasterSettings,
  sampleRate = 48000,
  masterInserts: PluginInstance[] = [],
  tempo = 120,
): Promise<{ lufs: number; peak: number; before: number }> {
  const [flatBuffer, masteredBuffer] = await Promise.all([
    renderMix(tracks, master, sampleRate, { flat: true, tempo }),
    renderMix(tracks, master, sampleRate, { applyCeiling: true, masterInserts, tempo }),
  ]);
  return {
    lufs: integratedLoudnessOfBuffer(masteredBuffer),
    peak: peakDbOfBuffer(masteredBuffer),
    before: integratedLoudnessOfBuffer(flatBuffer),
  };
}

export type AutoMasterResult = {
  settings: MasterSettings;
  buffer: AudioBuffer;
  lufs: number;
  peak: number;
  before: number;
  onTarget: boolean;
};

/**
 * Iteratively trims the output gain until the K-weighted integrated loudness
 * lands on the requested target, while the ceiling guard keeps peaks in check.
 */
export async function autoMaster(
  tracks: Track[],
  settings: MasterSettings,
  target: number,
  sampleRate = 48000,
  masterInserts: PluginInstance[] = [],
  tempo = 120,
): Promise<AutoMasterResult> {
  const duration = mixDuration(tracks);
  if (tracks.length === 0 || duration <= 0) {
    throw new Error('Record or import audio first, then let the master do its work.');
  }

  const flatBuffer = await renderMix(tracks, settings, sampleRate, { flat: true, tempo });
  const before = integratedLoudnessOfBuffer(flatBuffer);
  const flatPeak = peakDbOfBuffer(flatBuffer);
  if (!Number.isFinite(before) || flatPeak < -70) {
    throw new Error('This mix is silent. Add audio with sound and try again.');
  }

  const base: MasterSettings = { ...settings, bypass: false };
  let level = roundTo(clamp(settings.level, -12, 12), 1);
  let buffer = await renderMix(tracks, { ...base, level }, sampleRate, {
    applyCeiling: true,
    masterInserts,
    tempo,
  });
  let lufs = integratedLoudnessOfBuffer(buffer);
  let peak = peakDbOfBuffer(buffer);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (!Number.isFinite(lufs)) break;
    const delta = target - lufs;
    if (Math.abs(delta) <= 0.08) break;
    const next = roundTo(clamp(level + delta, -12, 12), 1);
    if (Math.abs(next - level) < 0.05) break;
    level = next;
    buffer = await renderMix(tracks, { ...base, level }, sampleRate, {
      applyCeiling: true,
      masterInserts,
      tempo,
    });
    lufs = integratedLoudnessOfBuffer(buffer);
    peak = peakDbOfBuffer(buffer);
  }

  return {
    settings: { ...base, level },
    buffer,
    lufs,
    peak,
    before,
    onTarget: Number.isFinite(lufs) && Math.abs(lufs - target) <= 0.3,
  };
}

export async function renderMasteredMix(
  tracks: Track[],
  master: MasterSettings,
  sampleRate: number,
  masterInserts: PluginInstance[] = [],
  tempo = 120,
): Promise<AudioBuffer> {
  return renderMix(tracks, master, sampleRate, { applyCeiling: true, masterInserts, tempo });
}

/**
 * Render one track as a stereo WAV buffer with its clips, volume and
 * pan, but without mute, solo or the master chain. The buffer keeps the full
 * arrangement length so it lines up with the song.
 */
export async function renderTrackStem(
  tracks: Track[],
  trackId: string,
  master: MasterSettings,
  sampleRate: number,
  tempo = 120,
): Promise<AudioBuffer> {
  return renderMix(tracks, master, sampleRate, { flat: true, stemTrackId: trackId, tempo });
}

/** Render one track through its effect chain into a mono audio clip for bounce. */
export async function bounceTrackEffects(
  track: Track,
  tempo = 120,
  sampleRate = 48000,
): Promise<{ data: Float32Array; sampleRate: number } | null> {
  const musical = Math.max(mixDuration([track]), mixAudibleDuration([track]));
  if (musical <= 0 || track.clips.length === 0) return null;
  const tail = 0.06 + effectTailSeconds(track.inserts, tempo);
  const length = Math.max(1, Math.ceil((musical + tail) * sampleRate));
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  const trackInput = ctx.createGain();
  let last: AudioNode = trackInput;
  const effects: BuiltEffect[] = [];
  for (const instance of track.inserts ?? []) {
    if (instance.bypassed) continue;
    const effect = createBuiltEffect(ctx, instance, tempo);
    if (!effect) continue;
    last.connect(effect.input);
    last = effect.output;
    effects.push(effect);
  }
  last.connect(ctx.destination);
  scheduleEffectAutomation(effects, track, 0, 0, tempo);
  const bufferCache = new Map<string, AudioBuffer>();
  for (const clip of track.clips) {
    if (clip.duration <= 0) continue;
    const buffer = clipBuffer(ctx, clip, bufferCache);
    if (!buffer) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    const level = clipGain(clip);
    gain.gain.value = level;
    source.connect(gain).connect(trackInput);
    const startAt = Math.max(0, clip.start);
    if (drumClipCutsShort(track, clip)) {
      fadeDrumCutEnd(gain.gain, level, startAt, startAt + clipAudibleDuration(clip));
    }
    source.start(
      startAt,
      Math.max(0, clip.offset),
      Math.max(0.001, clipAudibleDuration(clip)),
    );
  }
  const rendered = await ctx.startRendering();
  const data = new Float32Array(rendered.length);
  const left = rendered.getChannelData(0);
  const right = rendered.getChannelData(1);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = (left[index] + right[index]) / 2;
  }
  const fade = Math.min(Math.floor(sampleRate * 0.01), Math.floor(data.length / 4));
  for (let index = 0; index < fade; index += 1) {
    data[data.length - 1 - index] *= index / fade;
  }
  return { data, sampleRate };
}

export function exportBufferChannels(buffer: AudioBuffer): Float32Array[] {
  return bufferChannels(buffer);
}

export class StudioEngine {
  private ctx: SinkAudioContext | null = null;
  private masterChain: MasterChain | null = null;
  private masterSettings: MasterSettings = { ...DEFAULT_MASTER };
  private masterBus: GainNode | null = null;
  private masterInserts: PluginInstance[] = [];
  private masterInsertsChain: EffectChain | null = null;
  private masterInsertsSignature = 'uninitialized';
  private masterStaleChains: EffectChain[] = [];

  private inputStream: MediaStream | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputMono: GainNode | null = null;
  private inputGain: GainNode | null = null;
  private inputShaper: WaveShaperNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private monitorGain: GainNode | null = null;
  private monitorShaper: WaveShaperNode | null = null;
  private inputSilencer: GainNode | null = null;
  private inputFxIn: GainNode | null = null;
  private inputFxOut: GainNode | null = null;
  private inputChain: EffectChain | null = null;
  private inputStaleChains: EffectChain[] = [];
  private inputEffectSignature = 'uninitialized';
  private liveInputTrack: Track | null = null;

  private outputAnalyser: AnalyserNode | null = null;
  private outputShaper: WaveShaperNode | null = null;
  private outputSilencer: GainNode | null = null;

  private captureNode: AudioWorkletNode | null = null;
  private captureSilencer: GainNode | null = null;
  private workletLoaded = false;
  private recording = false;
  private recordChunks: Float32Array[] = [];
  private livePeaks: number[] = [];
  private recordOffset = 0;
  private recordStartCtxTime = 0;
  private recordDoneResolvers: Array<() => void> = [];

  private inputGainDb = 0;
  private inputAutoGain = true;
  /** Gain set by auto gain, in dB. It replaces the manual slider value while auto gain is on. */
  private inputAutoGainDb = 0;
  private inputAutoHoldUntil = 0;
  private inputAutoReleaseDb = 0;
  private inputAutoLastTick = 0;
  private inputClipUntil = 0;
  private inputPreAnalyser: AnalyserNode | null = null;
  private inputPreMeterBuf: Float32Array<ArrayBuffer> | null = null;
  private inputMonitorTimer: number | null = null;
  private monitoring = false;
  private currentInputDeviceId = '';
  private inputSampleRate = 0;

  private trackNodes = new Map<string, LiveTrackNode>();
  private mixDuration = 0;
  private audibleDuration = 0;
  private playing = false;
  private currentPosition = 0;
  private startAtCtxTime = 0;
  private startFrom = 0;
  private playToken = 0;
  private endTimer: number | null = null;
  private loopTimer: number | null = null;
  private playingSignature = '';
  private playingTracks: Track[] = [];
  private loopRange: LoopRange | null = null;
  private loopNextBoundaryCtx = 0;

  private metronomeEnabled = false;
  private metronomeTempo = 100;
  private metronomeVolume = 0.8;
  private metronomeSound: MetronomeSound = 'default';
  private metronomeGain: GainNode | null = null;
  private metronomeTimer: number | null = null;
  private metronomeSources: AudioBufferSourceNode[] = [];
  private metronomeBufferCtx: BaseAudioContext | null = null;
  private metronomeBank = new Map<MetronomeSound, { accent: AudioBuffer; beat: AudioBuffer }>();
  private metronomeKeys = new Set<string>();
  private metronomeCycle = 0;
  private metronomeLastPos = 0;
  private metronomeAuditionTimer: number | null = null;
  private metronomeAuditionStartCtx = 0;
  private metronomeAuditionBeat = 0;
  private metronomeAuditionSources: AudioBufferSourceNode[] = [];
  private countInTimer: number | null = null;
  private countInResolve: (() => void) | null = null;

  private inputMeterBuf: Float32Array<ArrayBuffer> | null = null;
  private outputMeterBuf: Float32Array<ArrayBuffer> | null = null;

  callbacks: EngineCallbacks = {};

  isRecording(): boolean {
    return this.recording;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  isInputOpen(): boolean {
    return Boolean(this.inputStream);
  }

  isMonitoring(): boolean {
    return this.monitoring;
  }

  sinkSupported(): boolean {
    return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
  }

  getInputSampleRate(): number {
    return this.inputSampleRate;
  }

  setMasterSettings(settings: MasterSettings): void {
    this.masterSettings = settings;
    if (this.ctx && this.masterChain) {
      applyMasterChain(this.masterChain, settings, this.ctx, true);
    }
  }

  /** Replace the built-in effects on the master bus with a live crossfade. */
  setMasterInserts(inserts: PluginInstance[]): void {
    const next = inserts ?? [];
    const signature = effectChainSignature(next);
    this.masterInserts = next;
    if (!this.ctx || !this.masterBus || !this.masterChain) return;
    if (signature !== this.masterInsertsSignature || !this.masterInsertsChain) {
      this.rebuildMasterInserts();
    } else {
      for (const effect of this.masterInsertsChain.effects) {
        const instance = next.find((item) => item.id === effect.instanceId);
        if (instance) {
          effect.update(instance.params, true, this.metronomeTempo);
          effect.params = instance.params;
        }
      }
    }
    this.refreshEndForMasterTail();
  }

  /** Keep the end-of-playback timer in step with the master effect tail. */
  private refreshEndForMasterTail(): void {
    if (!this.playing) return;
    const tempo = this.metronomeTempo;
    const extraTail = effectTailSeconds(this.masterInserts, tempo);
    this.audibleDuration = mixPlaybackEnd(this.playingTracks, tempo, extraTail);
    if (this.ctx && this.endTimer !== null) {
      this.armEndTimer(this.ctx, this.playingTracks, this.playToken, this.startAtCtxTime, this.startFrom);
    }
  }

  private rebuildMasterInserts(): void {
    const ctx = this.ctx;
    const bus = this.masterBus;
    const destination = this.masterChain?.input;
    if (!ctx || !bus || !destination) return;
    const previous = this.masterInsertsChain;
    const next = buildEffectChain(
      ctx,
      bus,
      destination,
      this.masterInserts,
      previous ? 0 : 1,
      this.metronomeTempo,
    );
    if (previous) {
      fadeEffectChain(ctx, next, 1);
      retireEffectChain(ctx, previous, this.masterStaleChains);
    }
    this.masterInsertsChain = next;
    this.masterInsertsSignature = next.signature;
  }

  /** The gain the user set with the slider. It applies when auto gain is off. */
  setInputGain(db: number): void {
    this.inputGainDb = clamp(Number.isFinite(db) ? db : 0, INPUT_GAIN_MIN_DB, INPUT_GAIN_MAX_DB);
    this.applyInputGain();
  }

  getInputGainDb(): number {
    return this.inputGainDb;
  }

  /** Gain applied to the input now: the auto gain value when auto gain is on, else the slider value. */
  getEffectiveInputGainDb(): number {
    return this.effectiveInputGainDb();
  }

  setInputAutoGain(on: boolean): void {
    if (this.inputAutoGain === on) return;
    this.inputAutoGain = on;
    this.inputAutoLastTick = performance.now();
    this.inputAutoReleaseDb = 0;
    this.inputAutoHoldUntil = 0;
    // Auto gain starts from unity gain and adapts to the input level. The
    // manual slider value is kept for when auto gain is turned off again.
    if (on) this.inputAutoGainDb = 0;
    this.applyInputGain(0.04);
  }

  getInputAutoGain(): boolean {
    return this.inputAutoGain;
  }

  /** True for a short time after the input hit its ceiling. */
  isInputClipping(): boolean {
    return this.inputClipUntil > performance.now();
  }

  private effectiveInputGainDb(): number {
    const db = this.inputAutoGain ? this.inputAutoGainDb : this.inputGainDb;
    return clamp(db, INPUT_GAIN_MIN_DB, INPUT_GAIN_MAX_DB);
  }

  private applyInputGain(smooth = 0.015): void {
    const effective = this.effectiveInputGainDb();
    if (this.ctx && this.inputGain) {
      this.inputGain.gain.setTargetAtTime(dbToGain(effective), this.ctx.currentTime, smooth);
    }
    this.callbacks.onInputGainAdjusted?.(effective);
  }

  private startInputMonitor(): void {
    if (this.inputMonitorTimer !== null) return;
    if (!this.inputPreAnalyser || !this.inputPreMeterBuf) return;
    this.inputAutoLastTick = performance.now();
    this.inputMonitorTimer = window.setInterval(() => this.tickInputMonitor(), AUTO_GAIN_POLL_MS);
  }

  private stopInputMonitor(): void {
    if (this.inputMonitorTimer !== null) {
      window.clearInterval(this.inputMonitorTimer);
      this.inputMonitorTimer = null;
    }
  }

  /**
   * Read the pre-gain peak and the level after the input gain. The analyser
   * window is longer than the poll interval, so no peak slips between checks.
   * A peak at the input ceiling lights the clip warning. When auto gain is on,
   * it sets the gain on its own, ignoring the manual slider value: lower the
   * gain fast if the input is too loud, hold it while playing, and raise it
   * slowly when the input is quiet so the gain does not pump between notes.
   */
  private tickInputMonitor(): void {
    const analyser = this.inputPreAnalyser;
    const buf = this.inputPreMeterBuf;
    if (!analyser || !buf || !this.ctx) return;
    const nowMs = performance.now();
    analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i += 1) {
      const magnitude = Math.abs(buf[i]);
      if (magnitude > peak) peak = magnitude;
    }
    const outputPeak = peak * dbToGain(this.effectiveInputGainDb());
    if (outputPeak >= INPUT_CEILING) {
      this.inputClipUntil = nowMs + INPUT_CLIP_HOLD_MS;
    }
    if (!this.inputAutoGain) {
      this.inputAutoLastTick = nowMs;
      return;
    }
    const elapsed = Math.max(0, Math.min(0.2, (nowMs - this.inputAutoLastTick) / 1000));
    this.inputAutoLastTick = nowMs;
    let nextGain = this.inputAutoGainDb;
    if (peak >= 0.0005 && outputPeak > AUTO_GAIN_TARGET_PEAK) {
      const neededDb = 20 * Math.log10(AUTO_GAIN_TARGET_PEAK / peak);
      nextGain = Math.min(this.inputAutoGainDb, neededDb);
      this.inputAutoHoldUntil = nowMs + AUTO_GAIN_HOLD_MS;
      this.inputAutoReleaseDb = 0;
    } else if (
      peak >= 0.002 &&
      outputPeak < AUTO_GAIN_TARGET_PEAK * 0.6 &&
      nowMs >= this.inputAutoHoldUntil &&
      this.inputAutoGainDb < INPUT_GAIN_MAX_DB
    ) {
      this.inputAutoReleaseDb += AUTO_GAIN_RISE_DB_PER_S * elapsed;
      if (this.inputAutoReleaseDb >= 0.05) {
        nextGain = Math.min(INPUT_GAIN_MAX_DB, this.inputAutoGainDb + this.inputAutoReleaseDb);
        this.inputAutoReleaseDb = 0;
      }
    }
    nextGain = clamp(nextGain, INPUT_GAIN_MIN_DB, INPUT_GAIN_MAX_DB);
    if (Math.abs(nextGain - this.inputAutoGainDb) < 0.05) return;
    const attack = nextGain < this.inputAutoGainDb;
    this.inputAutoGainDb = nextGain;
    this.applyInputGain(attack ? 0.002 : 0.08);
  }

  private async ensureContext(): Promise<SinkAudioContext> {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error('Web Audio is not supported in this browser.');
      const ctx = new Ctor({ latencyHint: 'interactive' }) as SinkAudioContext;
      this.ctx = ctx;
      // A final safety curve keeps the live output under full scale even when
      // the master limiter shortens a peak, the master is bypassed, or a loud
      // monitored input and backing track play at the same time.
      this.outputShaper = ctx.createWaveShaper();
      this.outputShaper.curve = OUTPUT_SAFETY_CURVE;
      this.outputShaper.oversample = '2x';
      this.outputShaper.connect(ctx.destination);
      this.masterChain = buildMasterChain(ctx, this.outputShaper, this.masterSettings, false);
      this.masterBus = ctx.createGain();
      this.rebuildMasterInserts();
      this.outputAnalyser = ctx.createAnalyser();
      this.outputAnalyser.fftSize = 2048;
      this.outputAnalyser.smoothingTimeConstant = 0.4;
      this.outputShaper.connect(this.outputAnalyser);
      this.outputSilencer = ctx.createGain();
      this.outputSilencer.gain.value = 0;
      this.outputAnalyser.connect(this.outputSilencer).connect(ctx.destination);
      this.outputMeterBuf = new Float32Array(this.outputAnalyser.fftSize);
    }
    if (this.ctx.state === 'suspended') {
      // Do not await: some browsers keep the promise pending until the next
      // user gesture. Audio scheduled now starts as soon as the context runs.
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  /** Resume the audio context (safe to call from a click handler). */
  async resume(): Promise<void> {
    const ctx = await this.ensureContext();
    try {
      await ctx.resume();
    } catch {
      // The browser can keep the context suspended until a later gesture.
    }
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    const ctx = await this.ensureContext();
    if (!ctx.setSinkId) {
      throw new Error('This browser cannot switch outputs on its own. Use your system sound settings to pick a speaker or headphones.');
    }
    try {
      await ctx.setSinkId(deviceId === 'default' ? '' : deviceId);
    } catch (error) {
      throw new Error(this.describeOutputError(error));
    }
  }

  private describeOutputError(error: unknown): string {
    const name = (error as DOMException | undefined)?.name;
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      return 'That output is not available now. Refresh the device list and choose another one.';
    }
    if (name === 'NotAllowedError') {
      return 'The browser blocked this output. Allow audio output access or pick another device.';
    }
    return 'Could not switch the output device. Refresh the list and try again.';
  }

  async enableInput(deviceId: string): Promise<{ deviceId: string; sampleRate: number }> {
    if (this.recording) {
      throw new Error('Finish the current take before changing the input.');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not supported in this browser.');
    }
    const ctx = await this.ensureContext();

    this.releaseInput();
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 },
    };
    if (deviceId && deviceId !== 'default') audioConstraints.deviceId = { exact: deviceId };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
    } catch (error) {
      throw new Error(this.describeInputError(error));
    }

    const track = stream.getAudioTracks()[0];
    if (!track) {
      stream.getTracks().forEach((item) => item.stop());
      throw new Error('No microphone track was found.');
    }

    this.inputStream = stream;
    const settings = track.getSettings();
    this.currentInputDeviceId = settings.deviceId || deviceId || '';
    this.inputSampleRate = ctx.sampleRate;

    this.inputSource = ctx.createMediaStreamSource(stream);
    // A stereo input is mixed to mono once here (Web Audio averages left and
    // right with the speakers rule). Auto gain, clip detection, the meter,
    // monitoring and takes then all use the same signal, and the monitor
    // stays in the center of the stereo field.
    this.inputMono = ctx.createGain();
    this.inputMono.channelCount = 1;
    this.inputMono.channelCountMode = 'explicit';
    this.inputMono.channelInterpretation = 'speakers';
    this.inputSource.connect(this.inputMono);

    this.inputGain = ctx.createGain();
    this.inputGain.gain.value = dbToGain(this.effectiveInputGainDb());
    // Round off peaks above about -2.5 dBFS so transients cannot clip the
    // monitor or a recorded take, even when auto gain has not reacted yet.
    this.inputShaper = ctx.createWaveShaper();
    this.inputShaper.curve = SAFETY_CLIP_CURVE;
    this.inputShaper.oversample = '4x';

    // 2048 samples cover about 43 ms, longer than the auto gain poll interval.
    this.inputPreAnalyser = ctx.createAnalyser();
    this.inputPreAnalyser.fftSize = 2048;
    this.inputPreMeterBuf = new Float32Array(this.inputPreAnalyser.fftSize);

    this.inputAnalyser = ctx.createAnalyser();
    this.inputAnalyser.fftSize = 1024;
    this.inputAnalyser.smoothingTimeConstant = 0.4;
    this.inputMeterBuf = new Float32Array(this.inputAnalyser.fftSize);

    this.inputSilencer = ctx.createGain();
    this.inputSilencer.gain.value = 0;
    this.inputAnalyser.connect(this.inputSilencer).connect(ctx.destination);

    this.monitorGain = ctx.createGain();
    this.monitorGain.gain.value = this.monitoring ? 1 : 0;
    // Track effects can boost the monitored input, so round peaks once more
    // after the effect chain.
    this.monitorShaper = ctx.createWaveShaper();
    this.monitorShaper.curve = SAFETY_CLIP_CURVE;
    this.monitorShaper.oversample = '4x';
    this.inputFxIn = ctx.createGain();
    this.inputFxOut = ctx.createGain();

    this.inputMono.connect(this.inputGain);
    this.inputGain.connect(this.inputShaper);
    this.inputMono.connect(this.inputPreAnalyser);
    this.inputPreAnalyser.connect(this.inputSilencer);
    this.inputShaper.connect(this.inputAnalyser);
    this.inputShaper.connect(this.inputFxIn);
    this.inputFxOut.connect(this.monitorGain);
    // The monitor joins playback before the master limiter, so the sum of
    // monitored input and backing audio stays under the output ceiling.
    this.monitorGain.connect(this.monitorShaper);
    this.monitorShaper.connect(this.masterChain?.limiter ?? ctx.destination);
    // Monitoring chains the live input through the armed track's effects.
    this.rebuildInputEffects();

    this.startInputMonitor();
    this.callbacks.onInputGainAdjusted?.(this.effectiveInputGainDb());

    const openedStream = stream;
    track.onended = () => {
      if (this.inputStream === openedStream) {
        this.callbacks.onInputEnded?.();
      }
    };

    return { deviceId: this.currentInputDeviceId, sampleRate: ctx.sampleRate };
  }

  private describeInputError(error: unknown): string {
    const name = (error as DOMException | undefined)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return 'Microphone access was blocked. Allow it in your browser settings and try again.';
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      return 'That microphone is not available. Refresh devices and pick another one.';
    }
    if (name === 'NotReadableError' || name === 'AbortError') {
      return 'The microphone is busy in another app. Close it and try again.';
    }
    if (error instanceof Error && error.message) return error.message;
    return 'Could not open the microphone. Check your device and try again.';
  }

  /**
   * Choose the track whose effect chain processes the live input while
   * monitoring. Effects work before the track has any clips.
   */
  setInputEffects(track: Track | null): void {
    this.liveInputTrack = track;
    const signature = effectChainSignature(track?.inserts);
    if (!this.ctx || !this.inputFxIn || !this.inputFxOut) return;
    if (signature !== this.inputEffectSignature) {
      this.rebuildInputEffects();
      return;
    }
    const inserts = track?.inserts ?? [];
    for (const effect of this.inputChain?.effects ?? []) {
      const instance = inserts.find((item) => item.id === effect.instanceId);
      if (instance) effect.update(instance.params, true, this.metronomeTempo);
    }
  }

  /** Swap the live input monitor chain to the current effects with a crossfade. */
  private rebuildInputEffects(): void {
    const ctx = this.ctx;
    const fxIn = this.inputFxIn;
    const fxOut = this.inputFxOut;
    if (!ctx || !fxIn || !fxOut) return;
    const inserts = this.liveInputTrack?.inserts ?? [];
    const previous = this.inputChain;
    const next = buildEffectChain(ctx, fxIn, fxOut, inserts, previous ? 0 : 1, this.metronomeTempo);
    if (previous) {
      fadeEffectChain(ctx, next, 1);
      retireEffectChain(ctx, previous, this.inputStaleChains);
    }
    this.inputChain = next;
    this.inputEffectSignature = next.signature;
  }

  private releaseInput(): void {
    if (this.inputChain) disposeEffectChain(this.inputChain);
    this.inputChain = null;
    for (const chain of this.inputStaleChains) disposeEffectChain(chain);
    this.inputStaleChains = [];
    this.inputEffectSignature = 'uninitialized';
    this.inputFxIn?.disconnect();
    this.inputFxOut?.disconnect();
    this.inputFxIn = null;
    this.inputFxOut = null;
    if (this.inputSource) {
      try {
        this.inputSource.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.stopInputMonitor();
    this.inputMono?.disconnect();
    this.inputGain?.disconnect();
    this.inputShaper?.disconnect();
    this.inputAnalyser?.disconnect();
    this.inputPreAnalyser?.disconnect();
    this.inputSilencer?.disconnect();
    this.monitorGain?.disconnect();
    this.monitorShaper?.disconnect();
    if (this.inputStream) {
      for (const track of this.inputStream.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }
    this.inputStream = null;
    this.inputSource = null;
    this.inputMono = null;
    this.inputGain = null;
    this.inputShaper = null;
    this.inputAnalyser = null;
    this.inputPreAnalyser = null;
    this.inputSilencer = null;
    this.monitorGain = null;
    this.monitorShaper = null;
    this.inputMeterBuf = null;
    this.inputPreMeterBuf = null;
    this.inputAutoGainDb = 0;
    this.inputAutoHoldUntil = 0;
    this.inputAutoReleaseDb = 0;
    this.inputAutoLastTick = 0;
    this.inputClipUntil = 0;
    this.inputSampleRate = 0;
    this.monitoring = false;
  }

  closeInput(): void {
    if (!this.recording) this.releaseInput();
  }

  async setMonitor(on: boolean): Promise<void> {
    if (on) {
      if (!this.inputStream) throw new Error('Enable your input before turning monitoring on.');
      const ctx = await this.ensureContext();
      this.monitoring = true;
      this.monitorGain?.gain.setTargetAtTime(1, ctx.currentTime, 0.015);
    } else {
      this.monitoring = false;
      if (this.ctx && this.monitorGain) {
        this.monitorGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      }
    }
  }

  private async ensureWorklet(ctx: AudioContext): Promise<void> {
    if (this.workletLoaded) return;
    if (!ctx.audioWorklet) {
      throw new Error('This browser does not support high-quality recording. Try the latest Chrome, Edge, Firefox or Safari.');
    }
    const base = import.meta.env.BASE_URL || '/';
    const url = new URL(`${base}capture-processor.js`, window.location.origin).href;
    await ctx.audioWorklet.addModule(url);
    this.workletLoaded = true;
  }

  async startRecording(offsetOverride?: number): Promise<{ offset: number; sampleRate: number }> {
    if (this.recording) throw new Error('A take is already recording.');
    if (!this.inputStream || !this.inputSource || !this.inputGain || !this.inputShaper) {
      throw new Error('Enable an input before you record.');
    }
    const ctx = await this.ensureContext();
    await this.ensureWorklet(ctx);

    const node = new AudioWorkletNode(ctx, 'halftone-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });

    this.recordChunks = [];
    this.livePeaks = [];
    this.recordDoneResolvers = [];
    this.captureNode = node;

    node.port.onmessage = (event: MessageEvent) => {
      const message = event.data as { type?: string; data?: Float32Array };
      if (message?.type === 'samples' && message.data instanceof Float32Array) {
        const chunk = message.data;
        this.recordChunks.push(chunk);
        let peak = 0;
        for (let i = 0; i < chunk.length; i += 1) {
          const magnitude = Math.abs(chunk[i]);
          if (magnitude > peak) peak = magnitude;
        }
        this.livePeaks.push(peak);
        if (this.livePeaks.length > 220) this.livePeaks.shift();
      } else if (message?.type === 'done') {
        const resolvers = this.recordDoneResolvers;
        this.recordDoneResolvers = [];
        for (const resolve of resolvers) resolve();
      }
    };

    const silencer = ctx.createGain();
    silencer.gain.value = 0;
    this.captureSilencer = silencer;
    this.inputShaper.connect(node);
    node.connect(silencer).connect(ctx.destination);

    this.recordOffset =
      offsetOverride !== undefined
        ? Math.max(0, offsetOverride)
        : this.playing
          ? Math.max(0, this.getPosition())
          : Math.max(0, this.currentPosition);
    this.recordStartCtxTime = ctx.currentTime;
    this.recording = true;
    if (!this.playing) this.currentPosition = this.recordOffset;
    if (!this.playing) this.restartMetronome();
    node.port.postMessage({ type: 'start' });

    return { offset: this.recordOffset, sampleRate: ctx.sampleRate };
  }

  getRecordingElapsed(): number {
    if (!this.recording || !this.ctx) return 0;
    return Math.max(0, this.ctx.currentTime - this.recordStartCtxTime);
  }

  getLivePeaks(): number[] {
    return this.livePeaks;
  }

  async stopRecording(): Promise<RecordedTake> {
    const ctx = this.ctx;
    const node = this.captureNode;
    if (!this.recording || !node || !ctx) throw new Error('There is no take recording right now.');

    const done = new Promise<void>((resolve) => {
      this.recordDoneResolvers.push(resolve);
      node.port.postMessage({ type: 'stop' });
      window.setTimeout(resolve, 250);
    });
    await done;

    this.recording = false;
    if (!this.playing) this.stopMetronome();
    try {
      this.inputShaper?.disconnect(node);
      node.disconnect();
      this.captureSilencer?.disconnect();
    } catch {
      // The graph may already be partly torn down.
    }
    node.port.onmessage = null;
    this.captureNode = null;
    this.captureSilencer = null;
    this.recordDoneResolvers = [];

    const chunks = this.recordChunks;
    this.recordChunks = [];
    const totalFrames = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    this.livePeaks = [];

    if (totalFrames === 0) {
      throw new Error('This take was empty. Check that your microphone is on and try again.');
    }

    const data = new Float32Array(totalFrames);
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk, offset);
      offset += chunk.length;
    }
    edgeFades(data, ctx.sampleRate);

    return {
      data,
      sampleRate: ctx.sampleRate,
      duration: data.length / ctx.sampleRate,
      offset: this.recordOffset,
      rawPeaks: [],
    };
  }

  /** Set or clear the loop range. Playback restarts inside a new range. */
  setLoop(range: LoopRange | null): void {
    const next =
      range && range.end - range.start > 0.05
        ? { start: Math.max(0, range.start), end: range.end }
        : null;
    if (!next && !this.loopRange) return;
    if (
      next &&
      this.loopRange &&
      Math.abs(next.start - this.loopRange.start) < 0.001 &&
      Math.abs(next.end - this.loopRange.end) < 0.001
    ) {
      return;
    }
    if (!this.playing || !this.ctx) {
      this.loopRange = next;
      return;
    }

    // Read the position with the old loop still active, so turning the loop
    // off continues from the current playhead instead of the unwrapped time.
    const position = this.getPosition();
    this.loopRange = next;
    let restartAt = position;
    if (next && (position < next.start - 0.01 || position >= next.end - 0.01)) {
      restartAt = next.start;
    }
    void this.play(this.playingTracks, restartAt).catch(() => {
      this.playing = false;
      this.callbacks.onPlaybackEnd?.();
    });
  }

  private effectiveLoop(total = this.mixDuration): LoopRange | null {
    if (!this.loopRange) return null;
    const start = Math.max(0, this.loopRange.start);
    const end = Math.min(this.loopRange.end, total);
    if (end - start <= 0.05) return null;
    return { start, end };
  }

  syncMix(tracks: Track[]): void {
    const tempo = this.metronomeTempo;
    this.mixDuration = mixDuration(tracks);
    this.audibleDuration = mixPlaybackEnd(
      tracks,
      tempo,
      effectTailSeconds(this.masterInserts, tempo),
    );
    if (this.playing) this.playingTracks = tracks;
    const signature = arrangementSignature(tracks);

    // Clip edits change the schedule. Reschedule the audio while the transport
    // keeps running, so playback does not stop or jump back.
    if (this.playing && signature !== this.playingSignature) {
      this.rescheduleLive(tracks);
      return;
    }

    if (!this.ctx) return;
    const ctx = this.ctx;
    const anySolo = tracks.some((track) => track.soloed);
    const now = ctx.currentTime;
    const position = this.getPosition();
    for (const [id, node] of this.trackNodes) {
      const track = tracks.find((item) => item.id === id);
      if (!track) continue;
      if (!scheduleVolumeAutomation(node.gain.gain, track, anySolo, position, now)) {
        node.gain.gain.setTargetAtTime(effectiveGain(track, anySolo), now, 0.015);
      }
      if (!schedulePanAutomation(node.panner.pan, track, position, now)) {
        node.panner.pan.setTargetAtTime(clamp(track.pan, -1, 1), now, 0.015);
      }
      const inserts = track.inserts ?? [];
      if (effectChainSignature(inserts) !== node.chain.signature) {
        // Effect structure changed. Crossfade to a new chain so the backing
        // track keeps playing without a stop or a gap.
        const next = buildEffectChain(ctx, node.input, node.gain, inserts, 0, tempo);
        fadeEffectChain(ctx, next, 1);
        retireEffectChain(ctx, node.chain, node.staleChains);
        node.chain = next;
      } else {
        for (const effect of node.chain.effects) {
          const instance = inserts.find((item) => item.id === effect.instanceId);
          if (instance) {
            effect.update(instance.params, true, tempo);
            effect.params = instance.params;
          }
        }
      }
      scheduleEffectAutomation(node.chain.effects, track, position, now, tempo);
    }
    // Adding, removing or tuning effects during playback changes the tail.
    // Move the end time so delay and reverb tails ring out instead of being cut.
    if (this.playing && this.endTimer !== null) {
      this.armEndTimer(ctx, tracks, this.playToken, this.startAtCtxTime, this.startFrom);
    }
  }

  /** Build live track nodes with effect chains for the current track list. */
  private createTrackNodes(
    ctx: BaseAudioContext,
    tracks: Track[],
    anySolo: boolean,
  ): Map<string, LiveTrackNode> {
    const nodes = new Map<string, LiveTrackNode>();
    const tempo = this.metronomeTempo;
    for (const track of tracks) {
      if (track.clips.length === 0) continue;
      const input = ctx.createGain();
      const gain = ctx.createGain();
      gain.gain.value = effectiveGain(track, anySolo);
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(track.pan, -1, 1);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.4;
      const chain = buildEffectChain(ctx, input, gain, track.inserts, 1, tempo);
      gain.connect(panner).connect(analyser).connect(this.masterBus ?? this.masterChain!.input);
      nodes.set(track.id, {
        sources: [],
        input,
        chain,
        staleChains: [],
        gain,
        panner,
        analyser,
        meterBuf: new Float32Array(analyser.fftSize),
      });
    }
    return nodes;
  }

  /** Start every track's automation at the given timeline and audio times. */
  private applyNodeAutomation(
    tracks: Track[],
    anySolo: boolean,
    startFrom: number,
    when: number,
  ): void {
    for (const track of tracks) {
      const node = this.trackNodes.get(track.id);
      if (!node) continue;
      scheduleVolumeAutomation(node.gain.gain, track, anySolo, startFrom, when);
      schedulePanAutomation(node.panner.pan, track, startFrom, when);
      scheduleEffectAutomation(node.chain.effects, track, startFrom, when, this.metronomeTempo);
    }
  }

  /** Rebuild the schedule at the current spot without stopping the transport. */
  private rescheduleLive(tracks: Track[]): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    const tempo = this.metronomeTempo;
    const total = mixDuration(tracks);
    if (tracks.length === 0 || total <= 0) {
      this.stopPlayback();
      this.callbacks.onPlaybackEnd?.();
      return;
    }
    const masterTail = effectTailSeconds(this.masterInserts, tempo);
    const audibleTotal = mixPlaybackEnd(tracks, tempo, masterTail);
    const oldNodes = this.trackNodes;
    const now = ctx.currentTime;
    const when = now + 0.05;
    const loop = this.effectiveLoop(total);
    const currentPosition = this.getPosition();
    let posAtWhen = currentPosition + Math.max(0, when - now);
    if (loop) {
      if (posAtWhen >= loop.end) {
        const loopLength = loop.end - loop.start;
        if (loopLength > 0) posAtWhen = loop.start + ((posAtWhen - loop.end) % loopLength);
      }
    } else {
      posAtWhen = clamp(posAtWhen, 0, Math.max(0, total - 0.001));
    }

    if (this.endTimer !== null) {
      window.clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    if (this.loopTimer !== null) {
      window.clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
    const token = ++this.playToken;
    const anySolo = tracks.some((track) => track.soloed);
    const nodes = this.createTrackNodes(ctx, tracks, anySolo);
    this.trackNodes = nodes;
    this.mixDuration = total;
    this.audibleDuration = audibleTotal;
    this.startAtCtxTime = when;
    this.startFrom = posAtWhen;
    this.currentPosition = posAtWhen;
    this.playingSignature = arrangementSignature(tracks);
    this.playingTracks = tracks;
    const bufferCache = new Map<string, AudioBuffer>();
    this.applyNodeAutomation(tracks, anySolo, posAtWhen, when);

    if (loop) {
      this.scheduleSegment(ctx, tracks, posAtWhen, loop.end, when, token, bufferCache);
      const loopLength = loop.end - loop.start;
      const lead = Math.min(0.25, loopLength / 2);
      this.loopNextBoundaryCtx = when + Math.max(0.001, loop.end - posAtWhen);
      const scheduleNextCycle = () => {
        if (token !== this.playToken || !this.playing) return;
        const boundary = Math.max(this.loopNextBoundaryCtx, ctx.currentTime + 0.01);
        this.scheduleSegment(ctx, tracks, loop.start, loop.end, boundary, token, bufferCache);
        this.applyNodeAutomation(tracks, anySolo, loop.start, boundary);
        this.loopNextBoundaryCtx = boundary + loopLength;
        const delay = Math.max(0, (this.loopNextBoundaryCtx - lead - ctx.currentTime) * 1000);
        this.loopTimer = window.setTimeout(scheduleNextCycle, delay);
      };
      const delay = Math.max(0, (this.loopNextBoundaryCtx - lead - ctx.currentTime) * 1000);
      this.loopTimer = window.setTimeout(scheduleNextCycle, delay);
    } else {
      this.scheduleSegment(ctx, tracks, posAtWhen, audibleTotal, when, token, bufferCache);
      this.armEndTimer(ctx, tracks, token, when, posAtWhen);
    }
    this.restartMetronome();

    // Fade out the previous nodes across the handoff, then tear them down.
    for (const node of oldNodes.values()) {
      const level = Number.isFinite(node.gain.gain.value) ? node.gain.gain.value : 1;
      node.gain.gain.cancelScheduledValues(now);
      node.gain.gain.setValueAtTime(level, now);
      node.gain.gain.linearRampToValueAtTime(0, when);
      for (const source of node.sources) {
        try {
          source.onended = null;
          source.stop(when);
        } catch {
          // Source already stopped.
        }
      }
    }
    window.setTimeout(
      () => {
        for (const node of oldNodes.values()) {
          for (const source of node.sources) {
            try {
              source.disconnect();
            } catch {
              // Already disconnected.
            }
          }
          disposeEffectChain(node.chain);
          for (const chain of node.staleChains) disposeEffectChain(chain);
          node.staleChains = [];
          try {
            node.input.disconnect();
            node.gain.disconnect();
            node.panner.disconnect();
            node.analyser.disconnect();
          } catch {
            // Already disconnected.
          }
        }
      },
      Math.max(0, (when - ctx.currentTime + 0.05) * 1000),
    );
  }

  /** Schedule every clip that overlaps a timeline segment. */
  private scheduleSegment(
    ctx: BaseAudioContext,
    tracks: Track[],
    startSec: number,
    endSec: number,
    when: number,
    token: number,
    bufferCache: Map<string, AudioBuffer>,
  ): void {
    if (endSec <= startSec + 0.0001) return;
    for (const track of tracks) {
      const node = this.trackNodes.get(track.id);
      if (!node) continue;
      for (const clip of track.clips) {
        if (clip.duration <= 0) continue;
        const clipStart = clip.start;
        const clipEnd = clip.start + clip.duration;
        const playStart = Math.max(clipStart, startSec);
        if (playStart >= clipEnd - 0.001) continue;
        let playEnd = Math.min(clipEnd, endSec);
        // A drum clip that finishes inside this segment can ring out past it.
        const audibleEnd = clipStart + clipAudibleDuration(clip);
        if (audibleEnd > clipEnd && clipEnd <= endSec + 0.001) {
          playEnd = audibleEnd;
        }
        if (playEnd - playStart <= 0.001) continue;
        const buffer = clipBuffer(ctx, clip, bufferCache);
        if (!buffer) continue;

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const clipLevel = ctx.createGain();
        const startAt = when + (playStart - startSec);
        const playLength = Math.max(0.001, playEnd - playStart);
        const level = clipGain(clip);
        if (clip.drum) {
          // Beats already have a clean end and loop with their ring-out tail,
          // the same way the beat editor loops them. Keep the level flat so
          // adjacent beats join with no dip at the join. Only a trimmed or
          // split end that nothing continues gets a short fade.
          if (playEnd >= clipEnd - 0.001 && drumClipCutsShort(track, clip)) {
            fadeDrumCutEnd(clipLevel.gain, level, startAt, startAt + playLength);
          } else {
            clipLevel.gain.setValueAtTime(level, startAt);
          }
        } else {
          const fade = Math.min(0.004, playLength / 4);
          clipLevel.gain.setValueAtTime(0, startAt);
          clipLevel.gain.linearRampToValueAtTime(level, startAt + fade);
          clipLevel.gain.setValueAtTime(level, Math.max(startAt + fade, startAt + playLength - fade));
          clipLevel.gain.linearRampToValueAtTime(0, startAt + playLength);
        }
        source.connect(clipLevel).connect(node.input);
        source.start(
          startAt,
          Math.max(0, clip.offset + (playStart - clipStart)),
          playLength,
        );
        source.onended = () => {
          if (token !== this.playToken) return;
          const index = node.sources.indexOf(source);
          if (index >= 0) node.sources.splice(index, 1);
          try {
            source.disconnect();
            clipLevel.disconnect();
          } catch {
            // The graph may already be torn down.
          }
        };
        node.sources.push(source);
      }
    }
  }

  async play(tracks: Track[], from = 0): Promise<number> {
    const total = mixDuration(tracks);
    const audibleTotal = mixPlaybackEnd(
      tracks,
      this.metronomeTempo,
      effectTailSeconds(this.masterInserts, this.metronomeTempo),
    );
    if (tracks.length === 0 || total <= 0) {
      throw new Error('Record or import audio before you press play.');
    }
    const ctx = await this.ensureContext();

    this.playingTracks = tracks;
    this.stopSources();
    const loop = this.effectiveLoop(total);
    let startFrom = clamp(from, 0, Math.max(0, total - 0.01));
    if (loop && (startFrom < loop.start - 0.001 || startFrom >= loop.end - 0.001)) {
      startFrom = loop.start;
    }
    const anySolo = tracks.some((track) => track.soloed);
    const bufferCache = new Map<string, AudioBuffer>();
    const token = ++this.playToken;

    this.mixDuration = total;
    this.audibleDuration = audibleTotal;

    // Keep a live node even for silent tracks, so mute and solo changes
    // during playback take effect without a restart.
    this.trackNodes = this.createTrackNodes(ctx, tracks, anySolo);

    // Start after the worklet modules have loaded, so every track shares one clock.
    const when = ctx.currentTime + 0.045;
    this.playing = true;
    this.playingSignature = arrangementSignature(tracks);
    this.startAtCtxTime = when;
    this.startFrom = startFrom;
    this.currentPosition = startFrom;
    this.applyNodeAutomation(tracks, anySolo, startFrom, when);
    this.restartMetronome();

    if (loop) {
      this.scheduleSegment(ctx, tracks, startFrom, loop.end, when, token, bufferCache);
      const loopLength = loop.end - loop.start;
      const lead = Math.min(0.25, loopLength / 2);
      this.loopNextBoundaryCtx = when + (loop.end - startFrom);

      const scheduleNextCycle = () => {
        if (token !== this.playToken || !this.playing) return;
        const boundary = Math.max(this.loopNextBoundaryCtx, ctx.currentTime + 0.01);
        this.scheduleSegment(ctx, tracks, loop.start, loop.end, boundary, token, bufferCache);
        this.applyNodeAutomation(tracks, anySolo, loop.start, boundary);
        this.loopNextBoundaryCtx = boundary + loopLength;
        const delay = Math.max(0, (this.loopNextBoundaryCtx - lead - ctx.currentTime) * 1000);
        this.loopTimer = window.setTimeout(scheduleNextCycle, delay);
      };
      const delay = Math.max(0, (this.loopNextBoundaryCtx - lead - ctx.currentTime) * 1000);
      this.loopTimer = window.setTimeout(scheduleNextCycle, delay);
    } else {
      this.scheduleSegment(ctx, tracks, startFrom, audibleTotal, when, token, bufferCache);
      this.armEndTimer(ctx, tracks, token, when, startFrom);
    }

    return startFrom;
  }

  /** Set the end-of-playback timer to the current song end plus effect tails. */
  private armEndTimer(
    ctx: BaseAudioContext,
    tracks: Track[],
    token: number,
    when: number,
    startFrom: number,
  ): void {
    if (this.endTimer !== null) {
      window.clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    const tempo = this.metronomeTempo;
    const masterTail = effectTailSeconds(this.masterInserts, tempo);
    const audibleTotal = mixPlaybackEnd(tracks, tempo, masterTail);
    this.audibleDuration = audibleTotal;
    const tail = mixEffectTail(tracks, tempo, masterTail);
    const contentEnd = Math.max(mixDuration(tracks), mixAudibleDuration(tracks));
    const songEndCtx = when + Math.max(0, contentEnd - startFrom);
    const endCtx = Math.max(songEndCtx + tail, ctx.currentTime + tail);
    const endDelay = Math.max(0.05, endCtx - ctx.currentTime + 0.03);
    this.endTimer = window.setTimeout(() => {
      if (token !== this.playToken || !this.playing) return;
      this.finishPlayback(
        mixPlaybackEnd(tracks, this.metronomeTempo, effectTailSeconds(this.masterInserts, this.metronomeTempo)),
      );
    }, endDelay * 1000);
  }

  private finishPlayback(finalPosition?: number): void {
    const token = this.playToken + 1;
    this.playToken = token;
    this.playing = false;
    this.playingSignature = '';
    this.currentPosition = finalPosition ?? this.mixDuration;
    this.stopSources();
    this.callbacks.onPlaybackEnd?.();
    // A take can run past the end of the arrangement. Keep the click going.
    if (this.recording) this.restartMetronome();
  }

  getPosition(): number {
    if (!this.playing || !this.ctx) return this.currentPosition;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startAtCtxTime);
    const loop = this.effectiveLoop(this.mixDuration);
    if (loop) {
      const firstSpan = Math.max(0, loop.end - this.startFrom);
      if (elapsed < firstSpan) return clamp(this.startFrom + elapsed, 0, this.mixDuration);
      const loopLength = loop.end - loop.start;
      if (loopLength > 0) {
        return clamp(loop.start + ((elapsed - firstSpan) % loopLength), 0, this.mixDuration);
      }
    }
    return clamp(this.startFrom + elapsed, 0, Math.max(this.mixDuration, this.audibleDuration));
  }

  /** Place the playhead while the transport is stopped. */
  setPosition(seconds: number): void {
    if (this.playing) return;
    this.currentPosition = Math.max(0, seconds);
  }

  /** Returns the current transport position and live session length. */
  getTransportState(): { time: number; total: number } {
    const recEnd = this.recording ? this.recordOffset + this.getRecordingElapsed() : 0;
    const end = Math.max(this.mixDuration, this.audibleDuration, recEnd);
    if (this.recording && !this.playing) {
      return { time: recEnd, total: end };
    }
    const position = this.getPosition();
    return {
      time: position,
      total: Math.max(end, this.playing ? 0 : position),
    };
  }

  pause(): number {
    if (!this.playing) return this.currentPosition;
    const position = this.getPosition();
    this.playToken += 1;
    this.playing = false;
    this.playingSignature = '';
    this.currentPosition = position;
    this.stopSources();
    return position;
  }

  stopPlayback(): void {
    this.playToken += 1;
    this.playing = false;
    this.playingSignature = '';
    this.currentPosition = 0;
    this.stopSources();
  }

  private stopSources(): void {
    this.stopMetronome();
    if (this.endTimer !== null) {
      window.clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    if (this.loopTimer !== null) {
      window.clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
    for (const node of this.trackNodes.values()) {
      for (const source of node.sources) {
        try {
          source.onended = null;
          source.stop();
        } catch {
          // Source already stopped.
        }
        source.disconnect();
      }
      disposeEffectChain(node.chain);
      for (const chain of node.staleChains) disposeEffectChain(chain);
      node.staleChains = [];
      node.input.disconnect();
      node.gain.disconnect();
      node.panner.disconnect();
      node.analyser.disconnect();
    }
    this.trackNodes.clear();
  }

  private readLevel(analyser: AnalyserNode | null, buffer: Float32Array<ArrayBuffer> | null): number {
    if (!analyser || !buffer) return 0;
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
    return Math.sqrt(sum / buffer.length);
  }

  getInputLevel(): number {
    return this.readLevel(this.inputAnalyser, this.inputMeterBuf);
  }

  getOutputLevel(): number {
    return this.readLevel(this.outputAnalyser, this.outputMeterBuf);
  }

  /** Output level of one track while playback is running. */
  getTrackLevel(trackId: string): number {
    const node = this.trackNodes.get(trackId);
    if (!node) return 0;
    return this.readLevel(node.analyser, node.meterBuf);
  }

  /** Output level of one effect on a track, or on the master bus when trackId is null. */
  getEffectLevel(trackId: string | null, instanceId: string): number {
    const chain = trackId ? this.trackNodes.get(trackId)?.chain : this.masterInsertsChain;
    const meter = chain?.meters.get(instanceId);
    if (!meter) return 0;
    return this.readLevel(meter.analyser, meter.buf);
  }

  /** Turn the metronome on or off and set the tempo it follows. */
  setMetronome(enabled: boolean, tempo: number): void {
    const nextTempo = clamp(Math.round(Number.isFinite(tempo) ? tempo : 100), 30, 300);
    const changed = this.metronomeEnabled !== enabled || this.metronomeTempo !== nextTempo;
    this.metronomeEnabled = enabled;
    this.metronomeTempo = nextTempo;
    if (!changed) return;
    if (this.ctx) {
      const applyTempo = (chain: EffectChain | null) => {
        if (!chain) return;
        for (const effect of chain.effects) {
          effect.update(effect.params, true, this.metronomeTempo);
        }
      };
      for (const node of this.trackNodes.values()) applyTempo(node.chain);
      applyTempo(this.masterInsertsChain);
      applyTempo(this.inputChain);
      if (this.playing) this.syncMix(this.playingTracks);
    }
    if (!enabled) {
      this.stopMetronome();
    } else if (this.playing || this.recording) {
      this.restartMetronome();
    }
  }

  /** Set the metronome click level, from 0 (silent) to 1 (full). */
  setMetronomeVolume(volume: number): void {
    const next = clamp(Number.isFinite(volume) ? volume : 0.8, 0, 1);
    if (next === this.metronomeVolume) return;
    this.metronomeVolume = next;
    if (this.metronomeGain && this.ctx && this.metronomeGain.context === this.ctx) {
      this.metronomeGain.gain.setTargetAtTime(next, this.ctx.currentTime, 0.02);
    }
  }

  /** Choose the click sound of the metronome. */
  setMetronomeSound(sound: MetronomeSound): void {
    this.metronomeSound = sound;
  }

  /** True while the menu preview click is running. */
  isMetronomeAuditioning(): boolean {
    return this.metronomeAuditionTimer !== null;
  }

  /** Play the metronome click on its own, with no transport running. */
  async startMetronomeAudition(): Promise<void> {
    const ctx = await this.ensureContext();
    await this.resume();
    this.stopMetronomeAudition();
    this.metronomeAuditionStartCtx = ctx.currentTime + 0.05;
    this.metronomeAuditionBeat = 0;
    this.pumpMetronomeAudition();
    this.metronomeAuditionTimer = window.setInterval(() => this.pumpMetronomeAudition(), 40);
  }

  stopMetronomeAudition(): void {
    if (this.metronomeAuditionTimer !== null) {
      window.clearInterval(this.metronomeAuditionTimer);
      this.metronomeAuditionTimer = null;
    }
    this.stopClickSources(this.metronomeAuditionSources);
  }

  private pumpMetronomeAudition(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const beatSeconds = 60 / this.metronomeTempo;
    const horizon = ctx.currentTime + 0.18;
    while (this.metronomeAuditionStartCtx + this.metronomeAuditionBeat * beatSeconds < horizon) {
      const when = this.metronomeAuditionStartCtx + this.metronomeAuditionBeat * beatSeconds;
      if (when >= ctx.currentTime - 0.005) {
        this.scheduleClick(ctx, when, this.metronomeAuditionBeat, this.metronomeAuditionSources);
      }
      this.metronomeAuditionBeat += 1;
    }
  }

  /** Play a count-in of whole bars of metronome clicks. Resolves when it ends or is cancelled. */
  async playCountIn(bars: number, tempo: number): Promise<void> {
    const ctx = await this.ensureContext();
    await this.resume();
    this.cancelCountIn();
    const safeBars = clamp(Math.round(bars), 0, 8);
    if (safeBars <= 0) return;
    const nextTempo = clamp(Math.round(Number.isFinite(tempo) ? tempo : this.metronomeTempo), 30, 300);
    const beatSeconds = 60 / nextTempo;
    const beats = safeBars * 4;
    const startAt = ctx.currentTime + 0.08;
    for (let beat = 0; beat < beats; beat += 1) {
      this.scheduleClick(ctx, startAt + beat * beatSeconds, beat, this.metronomeSources);
    }
    const endAt = startAt + beats * beatSeconds;
    await new Promise<void>((resolve) => {
      this.countInResolve = resolve;
      this.countInTimer = window.setTimeout(
        () => {
          this.countInTimer = null;
          this.countInResolve = null;
          resolve();
        },
        Math.max(0, (endAt - ctx.currentTime) * 1000),
      );
    });
  }

  /** Stop a count-in that is still running and resolve its promise. */
  cancelCountIn(): void {
    if (this.countInTimer !== null) {
      window.clearTimeout(this.countInTimer);
      this.countInTimer = null;
    }
    const resolve = this.countInResolve;
    this.countInResolve = null;
    this.stopMetronome();
    resolve?.();
  }

  private stopMetronome(): void {
    if (this.metronomeTimer !== null) {
      window.clearInterval(this.metronomeTimer);
      this.metronomeTimer = null;
    }
    this.stopClickSources(this.metronomeSources);
    this.metronomeKeys.clear();
  }

  private stopClickSources(sources: AudioBufferSourceNode[]): void {
    for (const source of sources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // The click already ended or was never started.
      }
    }
    sources.length = 0;
  }

  private restartMetronome(): void {
    this.stopMetronome();
    if (!this.metronomeEnabled || !this.ctx) return;
    if (!this.playing && !this.recording) return;
    this.metronomeCycle = 0;
    this.metronomeLastPos = -1;
    this.tickMetronome();
    this.metronomeTimer = window.setInterval(() => this.tickMetronome(), 25);
  }

  private metronomeBuffer(ctx: BaseAudioContext, frequency: number, level: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const frames = Math.max(1, Math.round(sampleRate * 0.035));
    const buffer = ctx.createBuffer(1, frames, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      const t = i / sampleRate;
      const attack = Math.min(1, t / 0.0015);
      const envelope = Math.exp(-t * 135) * attack;
      const tone = Math.sin(2 * Math.PI * frequency * t);
      data[i] = tone * envelope * level;
    }
    return buffer;
  }

  private ensureMetronomeBuffers(ctx: BaseAudioContext): void {
    if (this.metronomeBufferCtx === ctx && this.metronomeBank.size > 0) return;
    this.metronomeBufferCtx = ctx;
    this.metronomeBank.clear();
    for (const [sound, spec] of Object.entries(METRONOME_SOUNDS) as Array<[MetronomeSound, MetronomeSoundSpec]>) {
      this.metronomeBank.set(sound, {
        accent: this.metronomeBuffer(ctx, spec.accentFrequency, spec.accentLevel),
        beat: this.metronomeBuffer(ctx, spec.beatFrequency, spec.beatLevel),
      });
    }
  }

  private ensureMetronomeGain(ctx: BaseAudioContext): GainNode {
    if (!this.metronomeGain || this.metronomeGain.context !== ctx) {
      this.metronomeGain = ctx.createGain();
      this.metronomeGain.gain.value = this.metronomeVolume;
      this.metronomeGain.connect(this.masterChain?.limiter ?? ctx.destination);
    }
    return this.metronomeGain;
  }

  private scheduleMetronomeClick(
    ctx: BaseAudioContext,
    when: number,
    beatIndex: number,
  ): void {
    this.scheduleClick(ctx, when, beatIndex, this.metronomeSources);
  }

  private scheduleClick(
    ctx: BaseAudioContext,
    when: number,
    beatIndex: number,
    bucket: AudioBufferSourceNode[],
  ): void {
    this.ensureMetronomeBuffers(ctx);
    const bank = this.metronomeBank.get(this.metronomeSound) ?? this.metronomeBank.get('default');
    const buffer = bank ? (beatIndex % 4 === 0 ? bank.accent : bank.beat) : undefined;
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ensureMetronomeGain(ctx));
    source.onended = () => {
      const index = bucket.indexOf(source);
      if (index >= 0) bucket.splice(index, 1);
      try {
        source.disconnect();
      } catch {
        // The graph may already be torn down.
      }
    };
    bucket.push(source);
    source.start(Math.max(when, ctx.currentTime));
  }

  /** Schedule clicks a short time ahead on the audio clock, including loop wraps. */
  private tickMetronome(): void {
    const ctx = this.ctx;
    if (!ctx || !this.metronomeEnabled || (!this.playing && !this.recording)) {
      this.stopMetronome();
      return;
    }

    const now = ctx.currentTime;
    const lookahead = 0.16;
    let baseCtx = now;
    let basePos: number;
    let livePos: number;
    if (this.playing) {
      livePos = this.getPosition();
      if (now < this.startAtCtxTime) {
        baseCtx = this.startAtCtxTime;
        basePos = this.startFrom;
      } else {
        basePos = livePos;
      }
    } else {
      basePos = this.recordOffset + Math.max(0, now - this.recordStartCtxTime);
      livePos = basePos;
    }

    const loop = this.playing ? this.effectiveLoop(this.mixDuration) : null;
    if (loop && livePos >= loop.start && livePos < loop.end) {
      if (this.metronomeLastPos >= 0 && livePos < this.metronomeLastPos - 0.05) {
        this.metronomeCycle += 1;
        for (const key of this.metronomeKeys) {
          const cycle = Number(key.split(':')[0]);
          if (cycle < this.metronomeCycle - 1) this.metronomeKeys.delete(key);
        }
      }
    }
    this.metronomeLastPos = livePos;

    const horizon = now + lookahead;
    if (horizon <= baseCtx) return;
    const beatSeconds = 60 / this.metronomeTempo;
    const segments: { start: number; end: number; ctxStart: number; cycle: number }[] = [];
    let end = basePos + (horizon - baseCtx);
    if (this.playing && !this.recording && !loop) {
      end = Math.min(end, this.mixDuration);
    }
    if (loop && basePos >= loop.start - 0.001 && basePos < loop.end - 0.001) {
      if (end > loop.end) {
        segments.push({ start: basePos, end: loop.end, ctxStart: baseCtx, cycle: this.metronomeCycle });
        const overflow = end - loop.end;
        segments.push({
          start: loop.start,
          end: Math.min(loop.end, loop.start + overflow),
          ctxStart: baseCtx + (loop.end - basePos),
          cycle: this.metronomeCycle + 1,
        });
      } else {
        segments.push({ start: basePos, end, ctxStart: baseCtx, cycle: this.metronomeCycle });
      }
    } else {
      segments.push({ start: basePos, end, ctxStart: baseCtx, cycle: this.metronomeCycle });
    }

    for (const segment of segments) {
      let beatIndex = Math.ceil((segment.start - 0.0001) / beatSeconds);
      let beatTime = beatIndex * beatSeconds;
      while (beatTime < segment.end - 0.0001) {
        const key = `${segment.cycle}:${beatIndex}`;
        if (!this.metronomeKeys.has(key)) {
          const when = segment.ctxStart + (beatTime - segment.start);
          if (when >= now - 0.005) {
            this.metronomeKeys.add(key);
            this.scheduleMetronomeClick(ctx, when, beatIndex);
          }
        }
        beatIndex += 1;
        beatTime = beatIndex * beatSeconds;
      }
    }
  }

  private previewLoopSources: AudioBufferSourceNode[] = [];
  private previewLoopTimer: number | null = null;
  private previewLoopGain: GainNode | null = null;
  private previewLoopDuration = 0;
  private previewLoopStartedAt = 0;
  private previewLoopOffset = 0;
  private previewLoopToken = 0;
  private previewVolume = 0.85;

  /** Set the level of drum previews (play beat and single hits), 0 to 1. */
  setPreviewVolume(volume: number): void {
    this.previewVolume = clamp(volume, 0, 1);
    if (this.ctx && this.previewLoopGain) {
      this.previewLoopGain.gain.setTargetAtTime(this.previewVolume * 0.9, this.ctx.currentTime, 0.02);
    }
  }

  private stopPreviewLoopNodes(): void {
    this.previewLoopToken += 1;
    if (this.previewLoopTimer !== null) {
      window.clearTimeout(this.previewLoopTimer);
      this.previewLoopTimer = null;
    }
    const sources = this.previewLoopSources;
    const gain = this.previewLoopGain;
    this.previewLoopSources = [];
    this.previewLoopGain = null;
    for (const source of sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      try {
        source.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }

  private startPreviewLoopAt(
    data: Float32Array,
    sampleRate: number,
    offsetSeconds: number,
    loopSeconds: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const dataDuration = data.length / sampleRate;
    const loopLength = loopSeconds > 0.001 ? Math.min(loopSeconds, dataDuration) : dataDuration;
    if (loopLength <= 0) return;
    const buffer = ctx.createBuffer(1, data.length, sampleRate);
    buffer.getChannelData(0).set(data);
    const gain = ctx.createGain();
    gain.gain.value = this.previewVolume * 0.9;
    gain.connect(this.masterBus ?? this.masterChain!.input);

    const token = this.previewLoopToken;
    const startTime = ctx.currentTime + 0.005;
    const offset = ((offsetSeconds % loopLength) + loopLength) % loopLength;
    const playCycle = (when: number, from: number) => {
      if (token !== this.previewLoopToken) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.onended = () => {
        const index = this.previewLoopSources.indexOf(source);
        if (index >= 0) this.previewLoopSources.splice(index, 1);
        try {
          source.disconnect();
        } catch {
          // Already disconnected.
        }
      };
      source.start(when, from);
      this.previewLoopSources.push(source);
    };

    playCycle(startTime, offset);
    let nextBoundary = startTime + (loopLength - offset);
    const lead = Math.min(0.25, loopLength / 2);
    const scheduleNext = () => {
      if (token !== this.previewLoopToken) return;
      const now = ctx.currentTime;
      if (nextBoundary < now) {
        nextBoundary += (Math.floor((now - nextBoundary) / loopLength) + 1) * loopLength;
      }
      playCycle(nextBoundary, 0);
      nextBoundary += loopLength;
      this.previewLoopTimer = window.setTimeout(
        scheduleNext,
        Math.max(0, (nextBoundary - lead - ctx.currentTime) * 1000),
      );
    };
    this.previewLoopTimer = window.setTimeout(
      scheduleNext,
      Math.max(0, (nextBoundary - lead - ctx.currentTime) * 1000),
    );

    this.previewLoopDuration = loopLength;
    this.previewLoopStartedAt = startTime;
    this.previewLoopOffset = offset;
    this.previewLoopGain = gain;
  }

  /** Start a looping preview of the given audio. The loop can be shorter than the audio tail. */
  async startPreviewLoop(data: Float32Array, sampleRate: number, loopSeconds = 0): Promise<void> {
    if (data.length === 0 || sampleRate <= 0) return;
    const token = ++this.previewLoopToken;
    await this.ensureContext();
    if (token !== this.previewLoopToken) return;
    this.stopPreviewLoopNodes();
    this.startPreviewLoopAt(data, sampleRate, 0, loopSeconds);
  }

  /** Swap the audio of a running preview loop and keep the same musical position. */
  updatePreviewLoop(data: Float32Array, sampleRate: number, loopSeconds = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.previewLoopGain || data.length === 0 || sampleRate <= 0) return;
    const oldDuration = this.previewLoopDuration;
    let fraction = 0;
    if (oldDuration > 0) {
      const elapsed = Math.max(0, ctx.currentTime - this.previewLoopStartedAt + this.previewLoopOffset) % oldDuration;
      fraction = elapsed / oldDuration;
    }
    const dataDuration = data.length / sampleRate;
    const loopLength = loopSeconds > 0.001 ? Math.min(loopSeconds, dataDuration) : dataDuration;
    this.stopPreviewLoopNodes();
    this.startPreviewLoopAt(data, sampleRate, fraction * loopLength, loopLength);
  }

  stopPreviewLoop(): void {
    this.previewLoopToken += 1;
    this.stopPreviewLoopNodes();
  }

  async previewSample(data: Float32Array, sampleRate: number): Promise<void> {
    if (data.length === 0 || sampleRate <= 0) return;
    const ctx = await this.ensureContext();
    const buffer = ctx.createBuffer(1, data.length, sampleRate);
    buffer.getChannelData(0).set(data);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = this.previewVolume * 0.9;
    source.connect(gain).connect(this.masterBus ?? this.masterChain!.input);
    source.onended = () => {
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        // The graph may already be torn down.
      }
    };
    source.start();
  }

  dispose(): void {
    this.stopPreviewLoop();
    this.stopPlayback();
    this.releaseInput();
    if (this.masterInsertsChain) {
      disposeEffectChain(this.masterInsertsChain);
      this.masterInsertsChain = null;
    }
    for (const chain of this.masterStaleChains) disposeEffectChain(chain);
    this.masterStaleChains = [];
    this.masterInsertsSignature = 'uninitialized';
    if (this.masterBus) {
      try {
        this.masterBus.disconnect();
      } catch {
        // Already disconnected.
      }
      this.masterBus = null;
    }
    this.stopMetronomeAudition();
    this.cancelCountIn();
    this.metronomeBufferCtx = null;
    this.metronomeBank.clear();
    this.metronomeGain = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.masterChain = null;
      this.outputShaper = null;
    }
  }
}
