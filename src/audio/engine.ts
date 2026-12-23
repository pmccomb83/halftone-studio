import type {
  AudioClip,
  LoopRange,
  MasterSettings,
  PluginDefinition,
  PluginInstance,
  PluginParamDef,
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
  lowShelf: BiquadFilterNode;
  midPeak: BiquadFilterNode;
  highShelf: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  dry: GainNode;
  wet: GainNode;
  shaper: WaveShaperNode;
  makeup: GainNode;
  level: GainNode;
  limiter: DynamicsCompressorNode;
  warmth: number;
};

type LiveInsert = {
  instanceId: string;
  node: AudioWorkletNode;
};

type LiveTrackNode = {
  sources: AudioBufferSourceNode[];
  input: GainNode;
  inserts: LiveInsert[];
  gain: GainNode;
  panner: StereoPannerNode;
  analyser: AnalyserNode;
  meterBuf: Float32Array<ArrayBuffer>;
};

type RegisteredPlugin = {
  def: PluginDefinition;
  prefix: string;
  url: string;
  loads: WeakMap<BaseAudioContext, Promise<void>>;
};

/** Imported plug-in modules, keyed by plug-in id. */
const pluginRegistry = new Map<string, RegisteredPlugin>();

/**
 * Keep the module registry in step with the imported plug-ins. Each module is
 * wrapped so its registerProcessor() names get a per-plug-in prefix, which
 * stops two plug-ins from overwriting each other's processor names.
 */
export function syncPluginDefinitions(definitions: PluginDefinition[]): void {
  const wanted = new Set(definitions.map((def) => def.id));
  for (const [id, registered] of pluginRegistry) {
    if (!wanted.has(id)) {
      URL.revokeObjectURL(registered.url);
      pluginRegistry.delete(id);
    }
  }
  for (const def of definitions) {
    const existing = pluginRegistry.get(def.id);
    if (existing) {
      existing.def = def;
      continue;
    }
    const prefix = `ht_${def.id.replace(/[^a-zA-Z0-9_]/g, '_')}__`;
    const wrapped = [
      'const __htRegisterProcessor = globalThis.registerProcessor.bind(globalThis);',
      `globalThis.registerProcessor = (name, ctor) => __htRegisterProcessor(${JSON.stringify(prefix)} + String(name), ctor);`,
      def.source,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([wrapped], { type: 'text/javascript' }));
    pluginRegistry.set(def.id, { def, prefix, url, loads: new WeakMap() });
  }
}

async function loadPluginModule(
  ctx: BaseAudioContext,
  pluginId: string,
): Promise<RegisteredPlugin | null> {
  const registered = pluginRegistry.get(pluginId);
  if (!registered) return null;
  const pending = registered.loads.get(ctx);
  if (pending) {
    await pending;
    return registered;
  }
  if (!ctx.audioWorklet) return null;
  const load = ctx.audioWorklet.addModule(registered.url);
  registered.loads.set(ctx, load);
  try {
    await load;
  } catch (error) {
    registered.loads.delete(ctx);
    throw error;
  }
  return registered;
}

function applyInsertParams(node: AudioWorkletNode, instance: PluginInstance): void {
  node.parameters.forEach((param, name) => {
    const value = instance.params?.[name];
    if (typeof value === 'number' && Number.isFinite(value)) param.value = value;
  });
}

async function createInsertNode(
  ctx: BaseAudioContext,
  instance: PluginInstance,
): Promise<AudioWorkletNode | null> {
  const registered = pluginRegistry.get(instance.pluginId);
  if (!registered || !registered.def.processors.includes(instance.processor)) return null;
  try {
    const loaded = await loadPluginModule(ctx, instance.pluginId);
    if (!loaded) return null;
    const node = new AudioWorkletNode(ctx, loaded.prefix + instance.processor, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });
    applyInsertParams(node, instance);
    return node;
  } catch (error) {
    console.warn('Could not load plug-in insert.', error);
    return null;
  }
}

function insertChainSignature(inserts: PluginInstance[] | undefined): string {
  return (inserts ?? [])
    .map((item) => `${item.id}:${item.pluginId}:${item.processor}:${item.bypassed ? '1' : '0'}`)
    .join(',');
}

/** Connect input through every active insert to output. */
async function buildOfflineInsertChain(
  ctx: BaseAudioContext,
  inserts: PluginInstance[] | undefined,
  input: AudioNode,
  output: AudioNode,
): Promise<void> {
  let last: AudioNode = input;
  for (const instance of inserts ?? []) {
    if (instance.bypassed) continue;
    const node = await createInsertNode(ctx, instance);
    if (!node) continue;
    last.connect(node);
    last = node;
  }
  last.connect(output);
}

function paramLabel(name: string): string {
  return (
    name
      .replace(/[_-]+/g, ' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^./, (char) => char.toUpperCase()) || name
  );
}

type EngineCallbacks = {
  onPlaybackEnd?: () => void;
  onInputEnded?: () => void;
  /** Effective input gain in dB, after the auto gain adjustment. */
  onInputGainAdjusted?: (gainDb: number) => void;
};

/** Peak level the auto gain holds the input under (-1 dBFS). */
const AUTO_GAIN_TARGET_PEAK = 0.89;

const DEFAULT_MASTER: MasterSettings = {
  bypass: false,
  preset: 'streaming',
  low: 0,
  mid: 0,
  high: 0.5,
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

  setParam(chain.lowShelf.gain, bypassed ? 0 : settings.low, ctx, smooth);
  setParam(chain.midPeak.gain, bypassed ? 0 : settings.mid, ctx, smooth);
  setParam(chain.highShelf.gain, bypassed ? 0 : settings.high, ctx, smooth);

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
  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.value = 100;

  const midPeak = ctx.createBiquadFilter();
  midPeak.type = 'peaking';
  midPeak.frequency.value = 1000;
  midPeak.Q.value = 0.8;

  const highShelf = ctx.createBiquadFilter();
  highShelf.type = 'highshelf';
  highShelf.frequency.value = 9000;

  const compressor = ctx.createDynamicsCompressor();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '4x';
  const makeup = ctx.createGain();
  const level = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();

  input.connect(lowShelf).connect(midPeak).connect(highShelf).connect(compressor);
  compressor.connect(dry).connect(makeup);
  compressor.connect(shaper).connect(wet).connect(makeup);
  makeup.connect(level).connect(limiter).connect(destination);

  const chain: MasterChain = {
    input,
    lowShelf,
    midPeak,
    highShelf,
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

/** Changes that need playback to be rescheduled. Volume, pan, mute and solo stay live. */
function arrangementSignature(tracks: Track[], masterInserts: PluginInstance[] = []): string {
  return [
    `master:${insertChainSignature(masterInserts)}`,
    ...tracks.map(
      (track) =>
        `${track.id}(${insertChainSignature(track.inserts)}):${track.clips
          .map(
            (clip) =>
              `${clip.id}@${clip.audioId}:${clip.start}:${clip.offset}:${clip.duration}:${clip.gainDb}`,
          )
          .join(',')}`,
    ),
  ].join('|');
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
  masterInserts: PluginInstance[] = [],
): Promise<AudioBuffer> {
  const musicalDuration = mixDuration(tracks);
  if (tracks.length === 0 || musicalDuration <= 0) {
    throw new Error('Record or import audio before rendering.');
  }
  const duration = Math.max(musicalDuration, mixAudibleDuration(tracks));

  const flat = Boolean(options.flat);
  const tailSeconds = flat ? 0.02 : 0.22;
  const renderLength = Math.max(1, Math.ceil((duration + tailSeconds) * sampleRate));
  const ctx = new OfflineAudioContext(2, renderLength, sampleRate);

  let destination: AudioNode = ctx.destination;
  if (!flat) {
    const chain = buildMasterChain(ctx, ctx.destination, master, false);
    destination = chain.input;
    if (masterInserts.length > 0) {
      const masterBus = ctx.createGain();
      await buildOfflineInsertChain(ctx, masterInserts, masterBus, destination);
      destination = masterBus;
    }
  }

  const stemTrackId = options.stemTrackId;
  const anySolo = tracks.some((track) => track.soloed);
  const bufferCache = new Map<string, AudioBuffer>();
  for (const track of tracks) {
    if (stemTrackId !== undefined && track.id !== stemTrackId) continue;
    const gainValue = stemTrackId !== undefined ? clamp(track.volume, 0, 2) : effectiveGain(track, anySolo);
    if (gainValue <= 0 || track.clips.length === 0) continue;
    const trackGain = ctx.createGain();
    trackGain.gain.value = gainValue;
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(track.pan, -1, 1);
    trackGain.connect(panner).connect(destination);

    // Track inserts run before channel gain, the same as in live playback.
    const trackInput = ctx.createGain();
    await buildOfflineInsertChain(ctx, track.inserts, trackInput, trackGain);

    for (const clip of track.clips) {
      if (clip.duration <= 0) continue;
      const buffer = clipBuffer(ctx, clip, bufferCache);
      if (!buffer) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = clipGain(clip);
      source.connect(gain).connect(trackInput);
      source.start(
        Math.max(0, clip.start),
        Math.max(0, clip.offset),
        Math.max(0.001, clipAudibleDuration(clip)),
      );
    }
  }

  const rendered = await ctx.startRendering();
  const targetLength = Math.min(rendered.length, Math.ceil(duration * sampleRate));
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
): Promise<{ lufs: number; peak: number; before: number }> {
  const [flatBuffer, masteredBuffer] = await Promise.all([
    renderMix(tracks, master, sampleRate, { flat: true }, masterInserts),
    renderMix(tracks, master, sampleRate, { applyCeiling: true }, masterInserts),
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
): Promise<AutoMasterResult> {
  const duration = mixDuration(tracks);
  if (tracks.length === 0 || duration <= 0) {
    throw new Error('Record or import audio first, then let the master do its work.');
  }

  const flatBuffer = await renderMix(tracks, settings, sampleRate, { flat: true }, masterInserts);
  const before = integratedLoudnessOfBuffer(flatBuffer);
  const flatPeak = peakDbOfBuffer(flatBuffer);
  if (!Number.isFinite(before) || flatPeak < -70) {
    throw new Error('This mix is silent. Add audio with sound and try again.');
  }

  const base: MasterSettings = { ...settings, bypass: false };
  let level = roundTo(clamp(settings.level, -12, 12), 1);
  let buffer = await renderMix(tracks, { ...base, level }, sampleRate, { applyCeiling: true }, masterInserts);
  let lufs = integratedLoudnessOfBuffer(buffer);
  let peak = peakDbOfBuffer(buffer);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (!Number.isFinite(lufs)) break;
    const delta = target - lufs;
    if (Math.abs(delta) <= 0.08) break;
    const next = roundTo(clamp(level + delta, -12, 12), 1);
    if (Math.abs(next - level) < 0.05) break;
    level = next;
    buffer = await renderMix(tracks, { ...base, level }, sampleRate, { applyCeiling: true }, masterInserts);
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
): Promise<AudioBuffer> {
  return renderMix(tracks, master, sampleRate, { applyCeiling: true }, masterInserts);
}

/**
 * Render one track as a stereo WAV buffer with its clips, inserts, volume and
 * pan, but without mute, solo or the master chain. The buffer keeps the full
 * arrangement length so it lines up with the song.
 */
export async function renderTrackStem(
  tracks: Track[],
  trackId: string,
  master: MasterSettings,
  sampleRate: number,
): Promise<AudioBuffer> {
  return renderMix(tracks, master, sampleRate, { flat: true, stemTrackId: trackId });
}

export function exportBufferChannels(buffer: AudioBuffer): Float32Array[] {
  return bufferChannels(buffer);
}

export class StudioEngine {
  private ctx: SinkAudioContext | null = null;
  private masterChain: MasterChain | null = null;
  private masterSettings: MasterSettings = { ...DEFAULT_MASTER };
  private masterBus: GainNode | null = null;
  private masterInsertDefs: PluginInstance[] = [];
  private masterInsertNodes: LiveInsert[] = [];
  private masterInsertSignature = '';
  private masterBuildToken = 0;

  private inputStream: MediaStream | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputGain: GainNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private monitorGain: GainNode | null = null;
  private inputSilencer: GainNode | null = null;

  private outputAnalyser: AnalyserNode | null = null;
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
  private inputAutoTrimDb = 0;
  private inputPreAnalyser: AnalyserNode | null = null;
  private inputPreMeterBuf: Float32Array<ArrayBuffer> | null = null;
  private autoGainTimer: number | null = null;
  private monitoring = false;
  private currentInputDeviceId = '';
  private inputSampleRate = 0;

  private trackNodes = new Map<string, LiveTrackNode>();
  private mixDuration = 0;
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

  /**
   * Read processor names and parameter ranges from a candidate plug-in without
   * saving it. Uses a throwaway AudioContext so the live graph stays untouched.
   */
  async probePlugin(def: PluginDefinition): Promise<Record<string, PluginParamDef[]>> {
    const registered = pluginRegistry.get(def.id);
    if (!registered) throw new Error('The plug-in module is not registered.');
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) throw new Error('Web Audio is not supported in this browser.');
    const ctx = new Ctor();
    try {
      if (!ctx.audioWorklet) {
        throw new Error('This browser does not support AudioWorklet plug-ins.');
      }
      await ctx.audioWorklet.addModule(registered.url);
      const result: Record<string, PluginParamDef[]> = {};
      for (const processor of def.processors) {
        let params: PluginParamDef[] = [];
        try {
          const node = new AudioWorkletNode(ctx, registered.prefix + processor, { numberOfInputs: 1, numberOfOutputs: 1 });
          params = [];
          node.parameters.forEach((param, name) => {
            const defaultValue = param.defaultValue;
            const minValue = Number.isFinite(param.minValue) ? param.minValue : -100;
            const maxValue = Number.isFinite(param.maxValue) ? param.maxValue : 100;
            params.push({
              name,
              label: paramLabel(name),
              defaultValue: Number.isFinite(defaultValue) ? defaultValue : 0,
              minValue,
              maxValue: Math.max(maxValue, minValue + 0.001),
            });
          });
          node.port.onmessage = null;
        } catch (error) {
          console.warn(`Could not start processor “${processor}”.`, error);
          throw new Error(
            `The processor “${processor}” could not start. Check that its name is unique and its code is valid.`,
          );
        }
        result[processor] = params;
      }
      return result;
    } finally {
      void ctx.close().catch(() => undefined);
    }
  }

  /** Apply master-bus inserts. Param edits update in place; chain edits rebuild. */
  async setMasterInserts(inserts: PluginInstance[]): Promise<void> {
    this.masterInsertDefs = inserts;
    if (!this.ctx || !this.masterChain) return;
    if (insertChainSignature(inserts) !== this.masterInsertSignature) {
      await this.buildMasterInserts();
      if (this.playing && this.playingSignature !== arrangementSignature(this.playingTracks, this.masterInsertDefs)) {
        this.restartFromPosition(this.playingTracks);
      }
    } else {
      const now = this.ctx.currentTime;
      for (const item of this.masterInsertNodes) {
        const instance = inserts.find((entry) => entry.id === item.instanceId);
        if (!instance) continue;
        item.node.parameters.forEach((param, name) => {
          const value = instance.params?.[name];
          if (typeof value === 'number' && Number.isFinite(value)) param.setTargetAtTime(value, now, 0.015);
        });
      }
    }
  }

  private async buildMasterInserts(): Promise<void> {
    const ctx = this.ctx;
    const chain = this.masterChain;
    const bus = this.masterBus;
    if (!ctx || !chain || !bus) return;
    const token = ++this.masterBuildToken;
    const defs = this.masterInsertDefs;
    for (const item of this.masterInsertNodes) {
      try {
        bus.disconnect(item.node);
      } catch {
        // Already disconnected.
      }
      try {
        item.node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    try {
      bus.disconnect(chain.input);
    } catch {
      // Already disconnected.
    }
    this.masterInsertNodes = [];
    const nodes: LiveInsert[] = [];
    let last: AudioNode = bus;
    for (const instance of defs) {
      if (instance.bypassed) continue;
      const node = await createInsertNode(ctx, instance);
      if (token !== this.masterBuildToken) {
        if (node) {
          try {
            node.disconnect();
          } catch {
            // Never connected.
          }
        }
        return;
      }
      if (!node) continue;
      last.connect(node);
      last = node;
      nodes.push({ instanceId: instance.id, node });
    }
    if (token !== this.masterBuildToken) return;
    last.connect(chain.input);
    this.masterInsertNodes = nodes;
    this.masterInsertSignature = insertChainSignature(defs);
  }

  /** The gain the user set with the slider. Auto gain may lower it to avoid clipping. */
  setInputGain(db: number): void {
    this.inputGainDb = clamp(Number.isFinite(db) ? db : 0, -12, 12);
    this.applyInputGain();
  }

  getInputGainDb(): number {
    return this.inputGainDb;
  }

  /** Gain applied to the input now, including the auto gain adjustment. */
  getEffectiveInputGainDb(): number {
    return this.effectiveInputGainDb();
  }

  setInputAutoGain(on: boolean): void {
    this.inputAutoGain = on;
    if (on) {
      this.startAutoGainMonitor();
      return;
    }
    this.stopAutoGainMonitor();
    if (this.inputAutoTrimDb !== 0) {
      this.inputAutoTrimDb = 0;
      this.applyInputGain();
    } else {
      this.callbacks.onInputGainAdjusted?.(this.effectiveInputGainDb());
    }
  }

  getInputAutoGain(): boolean {
    return this.inputAutoGain;
  }

  private effectiveInputGainDb(): number {
    return clamp(this.inputGainDb + this.inputAutoTrimDb, -36, 12);
  }

  private applyInputGain(smooth = 0.015): void {
    const effective = this.effectiveInputGainDb();
    if (this.ctx && this.inputGain) {
      this.inputGain.gain.setTargetAtTime(dbToGain(effective), this.ctx.currentTime, smooth);
    }
    this.callbacks.onInputGainAdjusted?.(effective);
  }

  private startAutoGainMonitor(): void {
    if (this.autoGainTimer !== null || !this.inputAutoGain) return;
    if (!this.inputPreAnalyser || !this.inputPreMeterBuf) return;
    this.autoGainTimer = window.setInterval(() => this.tickAutoGain(), 60);
  }

  private stopAutoGainMonitor(): void {
    if (this.autoGainTimer !== null) {
      window.clearInterval(this.autoGainTimer);
      this.autoGainTimer = null;
    }
  }

  /**
   * Read the pre-gain peak. Lower the gain at once if the input would clip,
   * and ease it back toward the user setting when there is headroom again.
   */
  private tickAutoGain(): void {
    const analyser = this.inputPreAnalyser;
    const buf = this.inputPreMeterBuf;
    if (!this.inputAutoGain || !analyser || !buf || !this.ctx) return;
    analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i += 1) {
      const magnitude = Math.abs(buf[i]);
      if (magnitude > peak) peak = magnitude;
    }
    if (peak < 0.0005) return;
    const outputPeak = peak * dbToGain(this.effectiveInputGainDb());
    let nextTrim = this.inputAutoTrimDb;
    if (outputPeak > AUTO_GAIN_TARGET_PEAK) {
      const neededDb = 20 * Math.log10(AUTO_GAIN_TARGET_PEAK / peak);
      const trimmed = clamp(neededDb - this.inputGainDb, -60, 0);
      nextTrim = Math.min(this.inputAutoTrimDb, trimmed);
    } else if (this.inputAutoTrimDb < 0 && outputPeak < AUTO_GAIN_TARGET_PEAK * 0.5) {
      nextTrim = Math.min(0, this.inputAutoTrimDb + 0.5);
    }
    if (Math.abs(nextTrim - this.inputAutoTrimDb) < 0.05) return;
    const attack = nextTrim < this.inputAutoTrimDb;
    this.inputAutoTrimDb = nextTrim;
    this.applyInputGain(attack ? 0.02 : 0.08);
  }

  private async ensureContext(): Promise<SinkAudioContext> {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error('Web Audio is not supported in this browser.');
      const ctx = new Ctor({ latencyHint: 'interactive' }) as SinkAudioContext;
      this.ctx = ctx;
      this.masterChain = buildMasterChain(ctx, ctx.destination, this.masterSettings, false);
      this.masterBus = ctx.createGain();
      this.masterBus.connect(this.masterChain.input);
      this.masterInsertSignature = '';
      this.outputAnalyser = ctx.createAnalyser();
      this.outputAnalyser.fftSize = 2048;
      this.outputAnalyser.smoothingTimeConstant = 0.4;
      this.masterChain.limiter.connect(this.outputAnalyser);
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
    this.inputGain = ctx.createGain();
    this.inputGain.gain.value = dbToGain(this.effectiveInputGainDb());

    this.inputPreAnalyser = ctx.createAnalyser();
    this.inputPreAnalyser.fftSize = 1024;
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

    this.inputSource.connect(this.inputGain);
    this.inputSource.connect(this.inputPreAnalyser);
    this.inputPreAnalyser.connect(this.inputSilencer);
    this.inputGain.connect(this.inputAnalyser);
    this.inputGain.connect(this.monitorGain);
    this.monitorGain.connect(ctx.destination);

    this.startAutoGainMonitor();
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

  private releaseInput(): void {
    if (this.inputSource) {
      try {
        this.inputSource.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.stopAutoGainMonitor();
    this.inputGain?.disconnect();
    this.inputAnalyser?.disconnect();
    this.inputPreAnalyser?.disconnect();
    this.inputSilencer?.disconnect();
    this.monitorGain?.disconnect();
    if (this.inputStream) {
      for (const track of this.inputStream.getTracks()) {
        track.onended = null;
        track.stop();
      }
    }
    this.inputStream = null;
    this.inputSource = null;
    this.inputGain = null;
    this.inputAnalyser = null;
    this.inputPreAnalyser = null;
    this.inputSilencer = null;
    this.monitorGain = null;
    this.inputMeterBuf = null;
    this.inputPreMeterBuf = null;
    this.inputAutoTrimDb = 0;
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
    if (!this.inputStream || !this.inputSource || !this.inputGain) {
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
    this.inputGain.connect(node);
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
      this.inputGain?.disconnect(node);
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
    this.loopRange = next;
    if (!this.playing || !this.ctx) return;

    const position = this.getPosition();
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
    this.mixDuration = mixDuration(tracks);
    const signature = arrangementSignature(tracks, this.masterInsertDefs);

    // Clip and insert edits change the schedule. Restart from the same spot so
    // playback always matches what the timeline shows.
    if (this.playing && signature !== this.playingSignature) {
      this.restartFromPosition(tracks);
      return;
    }

    if (!this.ctx) return;
    const anySolo = tracks.some((track) => track.soloed);
    const now = this.ctx.currentTime;
    for (const [id, node] of this.trackNodes) {
      const track = tracks.find((item) => item.id === id);
      if (!track) continue;
      node.gain.gain.setTargetAtTime(effectiveGain(track, anySolo), now, 0.015);
      node.panner.pan.setTargetAtTime(clamp(track.pan, -1, 1), now, 0.015);
      for (const insert of node.inserts) {
        const instance = track.inserts?.find((item) => item.id === insert.instanceId);
        if (!instance) continue;
        insert.node.parameters.forEach((param, name) => {
          const value = instance.params?.[name];
          if (typeof value === 'number' && Number.isFinite(value)) {
            param.setTargetAtTime(value, now, 0.015);
          }
        });
      }
    }
  }

  /** Restart playback from the current transport position after a schedule change. */
  private restartFromPosition(tracks: Track[]): void {
    if (this.mixDuration <= 0) {
      this.stopPlayback();
      this.callbacks.onPlaybackEnd?.();
      return;
    }
    const position = this.getPosition();
    const loop = this.effectiveLoop(this.mixDuration);
    let restartAt = position;
    if (loop) {
      restartAt =
        position >= loop.start - 0.01 && position < loop.end - 0.01
          ? position
          : loop.start;
    } else if (position >= this.mixDuration - 0.02) {
      restartAt = Math.max(0, this.mixDuration - 0.05);
    }
    void this.play(tracks, restartAt).catch(() => {
      this.playing = false;
      this.callbacks.onPlaybackEnd?.();
    });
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
        clipLevel.gain.value = clipGain(clip);
        source.connect(clipLevel).connect(node.input);
        source.start(
          when + (playStart - startSec),
          Math.max(0, clip.offset + (playStart - clipStart)),
          Math.max(0.001, playEnd - playStart),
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
    const audibleTotal = Math.max(total, mixAudibleDuration(tracks));
    if (tracks.length === 0 || total <= 0) {
      throw new Error('Record or import audio before you press play.');
    }
    const ctx = await this.ensureContext();

    this.playingTracks = tracks;
    this.stopSources();
    // Load the worklet modules before building the graph, so the first pass
    // through a freshly imported insert does not drop audio.
    await this.buildMasterInserts();
    const loop = this.effectiveLoop(total);
    let startFrom = clamp(from, 0, Math.max(0, total - 0.01));
    if (loop && (startFrom < loop.start - 0.001 || startFrom >= loop.end - 0.001)) {
      startFrom = loop.start;
    }
    const anySolo = tracks.some((track) => track.soloed);
    const bufferCache = new Map<string, AudioBuffer>();
    const token = ++this.playToken;

    this.mixDuration = total;

    for (const track of tracks) {
      if (track.clips.length === 0) continue;
      // Keep a live node even for silent tracks, so mute and solo changes
      // during playback take effect without a restart.
      const input = ctx.createGain();
      const inserts: LiveInsert[] = [];
      for (const instance of track.inserts ?? []) {
        if (instance.bypassed) continue;
        const node = await createInsertNode(ctx, instance);
        if (node) inserts.push({ instanceId: instance.id, node });
      }
      const gain = ctx.createGain();
      gain.gain.value = effectiveGain(track, anySolo);
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(track.pan, -1, 1);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.4;
      let last: AudioNode = input;
      for (const insert of inserts) {
        last.connect(insert.node);
        last = insert.node;
      }
      last.connect(gain).connect(panner).connect(analyser).connect(this.masterBus ?? this.masterChain!.input);
      this.trackNodes.set(track.id, {
        sources: [],
        input,
        inserts,
        gain,
        panner,
        analyser,
        meterBuf: new Float32Array(analyser.fftSize),
      });
    }

    // Start after the worklet modules have loaded, so every track shares one clock.
    const when = ctx.currentTime + 0.045;
    this.playing = true;
    this.playingSignature = arrangementSignature(tracks, this.masterInsertDefs);
    this.startAtCtxTime = when;
    this.startFrom = startFrom;
    this.currentPosition = startFrom;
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
        this.loopNextBoundaryCtx = boundary + loopLength;
        const delay = Math.max(0, (this.loopNextBoundaryCtx - lead - ctx.currentTime) * 1000);
        this.loopTimer = window.setTimeout(scheduleNextCycle, delay);
      };
      const delay = Math.max(0, (this.loopNextBoundaryCtx - lead - ctx.currentTime) * 1000);
      this.loopTimer = window.setTimeout(scheduleNextCycle, delay);
    } else {
      this.scheduleSegment(ctx, tracks, startFrom, audibleTotal, when, token, bufferCache);
      const endDelay = Math.max(0.05, when + (audibleTotal - startFrom) - ctx.currentTime + 0.03);
      this.endTimer = window.setTimeout(() => {
        if (token !== this.playToken || !this.playing) return;
        this.finishPlayback(total);
      }, endDelay * 1000);
    }

    return startFrom;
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
    return clamp(this.startFrom + elapsed, 0, this.mixDuration);
  }

  /** Place the playhead while the transport is stopped. */
  setPosition(seconds: number): void {
    if (this.playing) return;
    this.currentPosition = Math.max(0, seconds);
  }

  /** Returns the current transport position and live session length. */
  getTransportState(): { time: number; total: number } {
    const recEnd = this.recording ? this.recordOffset + this.getRecordingElapsed() : 0;
    if (this.recording && !this.playing) {
      return { time: recEnd, total: Math.max(this.mixDuration, recEnd) };
    }
    const position = this.getPosition();
    return {
      time: position,
      total: Math.max(this.mixDuration, recEnd, this.playing ? 0 : position),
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
      node.input.disconnect();
      for (const insert of node.inserts) insert.node.disconnect();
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

  /** Turn the metronome on or off and set the tempo it follows. */
  setMetronome(enabled: boolean, tempo: number): void {
    const nextTempo = clamp(Math.round(Number.isFinite(tempo) ? tempo : 100), 30, 300);
    const changed = this.metronomeEnabled !== enabled || this.metronomeTempo !== nextTempo;
    this.metronomeEnabled = enabled;
    this.metronomeTempo = nextTempo;
    if (!changed) return;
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
      this.metronomeGain.connect(ctx.destination);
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
    for (const item of this.masterInsertNodes) {
      try {
        item.node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.masterInsertNodes = [];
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
    }
  }
}
