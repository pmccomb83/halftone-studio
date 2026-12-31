import type { AutomationPoint, PluginInstance } from '../types';
import { clamp, dbToGain, formatSigned, makeId } from './presets';

export type EffectParamOption = {
  value: number;
  label: string;
};

export type EffectParamSpec = {
  key: string;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  format: (value: number) => string;
  /** Discrete choices rendered as a select instead of a knob. */
  options?: EffectParamOption[];
  /** False when the parameter cannot be drawn over time. */
  automatable?: boolean;
};

export type EffectDefinition = {
  /** Stable id stored in the track's insert list. */
  id: string;
  processor: string;
  name: string;
  description: string;
  params: EffectParamSpec[];
  /** Time the effect can keep sounding after the input stops, in seconds. */
  tail: (params: Record<string, number>, tempo?: number) => number;
};

const dbFormat = (value: number) => formatSigned(value, Math.abs(value) < 10 ? 1 : 0, ' dB');
const percentFormat = (value: number) => `${Math.round(value)}%`;
const secondsFormat = (value: number) =>
  value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(2)} s`;
const ratioFormat = (value: number) => `${value.toFixed(1)}:1`;
const hzFormat = (value: number) =>
  value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${Math.round(value)} Hz`;
const qFormat = (value: number) => value.toFixed(1);

const DELAY_SYNC_OPTIONS: EffectParamOption[] = [
  { value: 0, label: 'Free' },
  { value: 0.25, label: '1/16' },
  { value: 0.5, label: '1/8' },
  { value: 0.75, label: '1/8 dot' },
  { value: 1, label: '1/4' },
  { value: 1.5, label: '1/4 dot' },
  { value: 2, label: '1/2' },
  { value: 4, label: '1 bar' },
];

const delaySyncFormat = (value: number) =>
  DELAY_SYNC_OPTIONS.find((option) => Math.abs(option.value - value) < 0.001)?.label ?? 'Free';

function delaySeconds(params: Record<string, number>, tempo: number): number {
  const sync = clamp(readParamValue(params, 'sync', 0), 0, 4);
  if (sync > 0) {
    return clamp((60 / clamp(tempo || 120, 20, 400)) * sync, 0.02, 4);
  }
  return clamp(readParamValue(params, 'time', 0.3), 0.02, 4);
}

export const BUILTIN_EFFECTS: EffectDefinition[] = [
  {
    id: 'builtin.eq',
    processor: 'eq',
    name: 'EQ',
    description: 'Multi-band EQ: low cut, low shelf, three sweepable mid bands with width, high shelf, and high cut.',
    params: [
      { key: 'lowCut', label: 'Low Cut', hint: 'High-pass', min: 20, max: 500, step: 5, defaultValue: 20, format: hzFormat },
      { key: 'lowFreq', label: 'Low Freq', hint: 'Low shelf', min: 40, max: 400, step: 5, defaultValue: 120, format: hzFormat },
      { key: 'low', label: 'Low', hint: 'dB', min: -15, max: 15, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'lowMidFreq', label: 'Low-Mid Freq', min: 150, max: 900, step: 10, defaultValue: 300, format: hzFormat },
      { key: 'lowMid', label: 'Low-Mid', hint: 'dB', min: -15, max: 15, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'lowMidQ', label: 'Low-Mid Q', hint: 'Width', min: 0.3, max: 4, step: 0.1, defaultValue: 1, format: qFormat },
      { key: 'midFreq', label: 'Mid Freq', min: 400, max: 3000, step: 20, defaultValue: 1000, format: hzFormat },
      { key: 'mid', label: 'Mid', hint: 'dB', min: -15, max: 15, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'midQ', label: 'Mid Q', hint: 'Width', min: 0.3, max: 4, step: 0.1, defaultValue: 1, format: qFormat },
      { key: 'highMidFreq', label: 'High-Mid Freq', min: 1500, max: 8000, step: 50, defaultValue: 3200, format: hzFormat },
      { key: 'highMid', label: 'High-Mid', hint: 'dB', min: -15, max: 15, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'highMidQ', label: 'High-Mid Q', hint: 'Width', min: 0.3, max: 4, step: 0.1, defaultValue: 1, format: qFormat },
      { key: 'highFreq', label: 'High Freq', hint: 'High shelf', min: 3000, max: 14000, step: 100, defaultValue: 8000, format: hzFormat },
      { key: 'high', label: 'High', hint: 'dB', min: -15, max: 15, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'highCut', label: 'High Cut', hint: 'Low-pass', min: 2000, max: 18000, step: 100, defaultValue: 18000, format: hzFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, format: percentFormat },
    ],
    tail: () => 0.02,
  },
  {
    id: 'builtin.compressor',
    processor: 'compressor',
    name: 'Compressor',
    description: 'Even out the level and add sustain with a dynamics compressor.',
    params: [
      { key: 'threshold', label: 'Threshold', hint: 'dB', min: -60, max: 0, step: 1, defaultValue: -18, format: dbFormat },
      { key: 'ratio', label: 'Ratio', min: 1, max: 20, step: 0.5, defaultValue: 4, format: ratioFormat },
      { key: 'attack', label: 'Attack', min: 0.001, max: 0.1, step: 0.001, defaultValue: 0.01, format: secondsFormat },
      { key: 'release', label: 'Release', min: 0.02, max: 1, step: 0.01, defaultValue: 0.2, format: secondsFormat },
      { key: 'makeup', label: 'Makeup', hint: 'dB', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, format: percentFormat },
    ],
    tail: () => 0.02,
  },
  {
    id: 'builtin.distortion',
    processor: 'distortion',
    name: 'Distortion',
    description: 'Add grit and harmonics with a soft-clipping drive.',
    params: [
      { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 35, format: percentFormat, automatable: false },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, format: percentFormat },
      { key: 'level', label: 'Level', hint: 'dB', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
    ],
    tail: () => 0.02,
  },
  {
    id: 'builtin.overdrive',
    processor: 'overdrive',
    name: 'Overdrive',
    description: 'Tube-style overdrive with a warm mid push and a soft, singing clip.',
    params: [
      { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 35, format: percentFormat },
      { key: 'tone', label: 'Tone', hint: 'Low-pass', min: 0, max: 100, step: 1, defaultValue: 55, format: percentFormat },
      { key: 'level', label: 'Level', hint: 'dB', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, format: percentFormat },
    ],
    tail: () => 0.02,
  },
  {
    id: 'builtin.fuzz',
    processor: 'fuzz',
    name: 'Fuzz',
    description: 'Aggressive, gated fuzz with hard clipping and long sustain.',
    params: [
      { key: 'fuzz', label: 'Fuzz', min: 0, max: 100, step: 1, defaultValue: 55, format: percentFormat },
      { key: 'tone', label: 'Tone', hint: 'Low-pass', min: 0, max: 100, step: 1, defaultValue: 50, format: percentFormat },
      { key: 'level', label: 'Level', hint: 'dB', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, format: percentFormat },
    ],
    tail: () => 0.02,
  },
  {
    id: 'builtin.delay',
    processor: 'delay',
    name: 'Delay',
    description: 'An echo with feedback and a dry/wet mix. Sync follows the song tempo.',
    params: [
      { key: 'sync', label: 'Sync', hint: 'Tempo', min: 0, max: 4, step: 1, defaultValue: 0, format: delaySyncFormat, options: DELAY_SYNC_OPTIONS, automatable: false },
      { key: 'time', label: 'Time', min: 0.02, max: 1.2, step: 0.01, defaultValue: 0.3, format: secondsFormat },
      { key: 'feedback', label: 'Feedback', min: 0, max: 85, step: 1, defaultValue: 35, format: percentFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 30, format: percentFormat },
    ],
    tail: (params, tempo = 120) => {
      const feedback = clamp(readParamValue(params, 'feedback', 35), 0, 85) / 100;
      return delaySeconds(params, tempo) * (1 + feedback * 12);
    },
  },
  {
    id: 'builtin.reverb',
    processor: 'reverb',
    name: 'Reverb',
    description: 'Room and hall ambience from a generated stereo impulse.',
    params: [
      { key: 'decay', label: 'Decay', min: 0.2, max: 6, step: 0.1, defaultValue: 1.8, format: secondsFormat, automatable: false },
      { key: 'tone', label: 'Tone', hint: 'Low-pass', min: 500, max: 12000, step: 100, defaultValue: 6000, format: hzFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 25, format: percentFormat },
    ],
    tail: (params) => clamp(readParamValue(params, 'decay', 1.8), 0.2, 6),
  },
  {
    id: 'builtin.amp',
    processor: 'amp',
    name: 'Amp',
    description: 'A driven amp and speaker cabinet sound with a tone control.',
    params: [
      { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 45, format: percentFormat },
      { key: 'tone', label: 'Tone', hint: 'Low-pass', min: 0, max: 100, step: 1, defaultValue: 55, format: percentFormat },
      { key: 'level', label: 'Level', hint: 'dB', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, format: percentFormat },
    ],
    tail: () => 0.02,
  },
];

export function getEffectDefinition(pluginId: string, processor: string): EffectDefinition | null {
  return (
    BUILTIN_EFFECTS.find((item) => item.id === pluginId && item.processor === processor) ?? null
  );
}

function readParamValue(params: Record<string, number>, key: string, fallback: number): number {
  const raw = params?.[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function readParam(def: EffectDefinition, params: Record<string, number>, key: string): number {
  const spec = def.params.find((item) => item.key === key);
  if (!spec) return readParamValue(params, key, 0);
  return clamp(readParamValue(params, key, spec.defaultValue), spec.min, spec.max);
}

/** Make a new insert for a built-in effect with its default settings. */
export function createEffectInstance(def: EffectDefinition): PluginInstance {
  const params: Record<string, number> = {};
  for (const spec of def.params) params[spec.key] = spec.defaultValue;
  return {
    id: makeId(),
    pluginId: def.id,
    processor: def.processor,
    bypassed: false,
    params,
  };
}

/** Changes that need the audio graph to be rebuilt. Parameter changes stay live. */
export function effectChainSignature(inserts: PluginInstance[] | undefined): string {
  return (inserts ?? [])
    .map((item) => `${item.id}:${item.pluginId}:${item.processor}:${item.bypassed ? '1' : '0'}`)
    .join(',');
}

/** Longest tail of the active effects, in seconds. */
export function effectTailSeconds(
  inserts: PluginInstance[] | undefined,
  tempo = 120,
): number {
  let tail = 0;
  for (const item of inserts ?? []) {
    if (item.bypassed) continue;
    const def = getEffectDefinition(item.pluginId, item.processor);
    if (!def) continue;
    tail = Math.max(tail, def.tail(item.params ?? {}, tempo));
  }
  return Math.min(30, tail);
}

export type BuiltEffect = {
  instanceId: string;
  input: AudioNode;
  output: AudioNode;
  /** Last params passed to update, so the engine can reapply them. */
  params: Record<string, number>;
  update: (params: Record<string, number>, smooth: boolean, tempo?: number) => void;
  /** Schedule a parameter lane. Returns false when the key cannot be automated. */
  automate?: (
    key: string,
    points: AutomationPoint[],
    startFrom: number,
    when: number,
    tempo: number,
  ) => boolean;
  dispose: () => void;
};

/** Value of a lane at a time, with linear movement between points. */
export function automationValueAt(
  points: AutomationPoint[],
  time: number,
  fallback: number,
): number {
  if (points.length === 0) return fallback;
  if (time <= points[0].time) return points[0].value;
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (time <= b.time) {
      if (b.time <= a.time) return b.value;
      const ratio = (time - a.time) / (b.time - a.time);
      return a.value + (b.value - a.value) * ratio;
    }
  }
  return points[points.length - 1].value;
}

/** Set a parameter at the start and move it linearly through the lane points. */
export function scheduleAutomationParam(
  param: AudioParam,
  points: AutomationPoint[],
  fallback: number,
  startFrom: number,
  when: number,
  map: (value: number) => number,
  cancelAt = when,
): void {
  const sorted = [...points].sort((a, b) => a.time - b.time);
  param.cancelScheduledValues(cancelAt);
  param.setValueAtTime(map(automationValueAt(sorted, startFrom, fallback)), when);
  for (const point of sorted) {
    if (point.time <= startFrom + 0.001) continue;
    param.linearRampToValueAtTime(map(point.value), when + (point.time - startFrom));
  }
}

function setNodeParam(
  param: AudioParam,
  value: number,
  ctx: BaseAudioContext,
  smooth: boolean,
): void {
  if (smooth) {
    param.setTargetAtTime(value, ctx.currentTime, 0.02);
  } else {
    param.value = value;
  }
}

function disconnectNodes(nodes: AudioNode[]): void {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
}

function distortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const drive = 1 + (clamp(amount, 0, 100) / 100) * 24;
  const points = 2049;
  const curve = new Float32Array(points);
  const norm = Math.tanh(drive);
  for (let i = 0; i < points; i += 1) {
    const x = (i * 2) / (points - 1) - 1;
    curve[i] = Math.tanh(drive * x) / norm;
  }
  return curve;
}

/** Asymmetric soft-clip curve: pre-gain drives it, bias adds even harmonics, output is normalised. */
function tubeCurve(drive: number, bias: number): Float32Array<ArrayBuffer> {
  const points = 2049;
  const curve = new Float32Array(points);
  const offset = Math.tanh(drive * bias);
  let maxAbs = 0;
  for (let i = 0; i < points; i += 1) {
    const x = (i * 2) / (points - 1) - 1;
    const value = Math.tanh(drive * (x + bias)) - offset;
    curve[i] = value;
    maxAbs = Math.max(maxAbs, Math.abs(value));
  }
  const norm = maxAbs || 1;
  for (let i = 0; i < points; i += 1) curve[i] /= norm;
  return curve;
}

function ampCurve(): Float32Array<ArrayBuffer> {
  const points = 2049;
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i += 1) {
    const x = (i * 2) / (points - 1) - 1;
    curve[i] = Math.tanh(2.5 * x);
  }
  return curve;
}

function impulseResponse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * seconds));
  const buffer = ctx.createBuffer(2, length, rate);
  let seed = 0x2f6e2b1;
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = (seed / 0xffffffff) * 2 - 1;
      const t = i / length;
      data[i] = noise * Math.pow(1 - t, 2.5);
    }
  }
  return buffer;
}

/**
 * Build the Web Audio nodes for a built-in effect. Returns null when the
 * insert is not a known built-in effect, so old custom plug-ins are skipped.
 */
export function createBuiltEffect(
  ctx: BaseAudioContext,
  instance: PluginInstance,
  tempo = 120,
): BuiltEffect | null {
  const def = getEffectDefinition(instance.pluginId, instance.processor);
  if (!def) return null;
  let latest = instance.params ?? {};
  let currentTempo = tempo;

  if (def.processor === 'eq') {
    const input = ctx.createGain();
    const lowCut = ctx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.Q.value = 0.7;
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    const lowMid = ctx.createBiquadFilter();
    lowMid.type = 'peaking';
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    const highMid = ctx.createBiquadFilter();
    highMid.type = 'peaking';
    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    const highCut = ctx.createBiquadFilter();
    highCut.type = 'lowpass';
    highCut.Q.value = 0.7;
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const output = ctx.createGain();
    input
      .connect(lowCut)
      .connect(low)
      .connect(lowMid)
      .connect(mid)
      .connect(highMid)
      .connect(high)
      .connect(highCut)
      .connect(wet)
      .connect(output);
    input.connect(dry).connect(output);
    const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
      latest = params;
      if (nextTempo !== undefined) currentTempo = nextTempo;
      setNodeParam(lowCut.frequency, readParam(def, params, 'lowCut'), ctx, smooth);
      setNodeParam(low.frequency, readParam(def, params, 'lowFreq'), ctx, smooth);
      setNodeParam(low.gain, readParam(def, params, 'low'), ctx, smooth);
      setNodeParam(lowMid.frequency, readParam(def, params, 'lowMidFreq'), ctx, smooth);
      setNodeParam(lowMid.gain, readParam(def, params, 'lowMid'), ctx, smooth);
      setNodeParam(lowMid.Q, readParam(def, params, 'lowMidQ'), ctx, smooth);
      setNodeParam(mid.frequency, readParam(def, params, 'midFreq'), ctx, smooth);
      setNodeParam(mid.gain, readParam(def, params, 'mid'), ctx, smooth);
      setNodeParam(mid.Q, readParam(def, params, 'midQ'), ctx, smooth);
      setNodeParam(highMid.frequency, readParam(def, params, 'highMidFreq'), ctx, smooth);
      setNodeParam(highMid.gain, readParam(def, params, 'highMid'), ctx, smooth);
      setNodeParam(highMid.Q, readParam(def, params, 'highMidQ'), ctx, smooth);
      setNodeParam(high.frequency, readParam(def, params, 'highFreq'), ctx, smooth);
      setNodeParam(high.gain, readParam(def, params, 'high'), ctx, smooth);
      setNodeParam(highCut.frequency, readParam(def, params, 'highCut'), ctx, smooth);
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
    };
    update(instance.params, false);
    const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
      const fallback = readParam(def, latest, key);
      const identity = (value: number) => value;
      const map: Record<string, { param: AudioParam; map: (value: number) => number }> = {
        lowCut: { param: lowCut.frequency, map: identity },
        lowFreq: { param: low.frequency, map: identity },
        low: { param: low.gain, map: identity },
        lowMidFreq: { param: lowMid.frequency, map: identity },
        lowMid: { param: lowMid.gain, map: identity },
        lowMidQ: { param: lowMid.Q, map: identity },
        midFreq: { param: mid.frequency, map: identity },
        mid: { param: mid.gain, map: identity },
        midQ: { param: mid.Q, map: identity },
        highMidFreq: { param: highMid.frequency, map: identity },
        highMid: { param: highMid.gain, map: identity },
        highMidQ: { param: highMid.Q, map: identity },
        highFreq: { param: high.frequency, map: identity },
        high: { param: high.gain, map: identity },
        highCut: { param: highCut.frequency, map: identity },
      };
      if (key === 'mix') {
        scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
        scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
        return true;
      }
      const target = map[key];
      if (!target) return false;
      scheduleAutomationParam(target.param, points, fallback, startFrom, when, target.map);
      return true;
    };
    return {
      instanceId: instance.id,
      input,
      output,
      params: latest,
      update,
      automate,
      dispose: () =>
        disconnectNodes([input, lowCut, low, lowMid, mid, highMid, high, highCut, dry, wet, output]),
    };
  }

  if (def.processor === 'compressor') {
    const input = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.knee.value = 6;
    const makeup = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const output = ctx.createGain();
    input.connect(comp).connect(makeup).connect(wet).connect(output);
    input.connect(dry).connect(output);
    const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
      latest = params;
      if (nextTempo !== undefined) currentTempo = nextTempo;
      setNodeParam(comp.threshold, readParam(def, params, 'threshold'), ctx, smooth);
      setNodeParam(comp.ratio, readParam(def, params, 'ratio'), ctx, smooth);
      setNodeParam(comp.attack, readParam(def, params, 'attack'), ctx, smooth);
      setNodeParam(comp.release, readParam(def, params, 'release'), ctx, smooth);
      setNodeParam(makeup.gain, dbToGain(readParam(def, params, 'makeup')), ctx, smooth);
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
    };
    update(instance.params, false);
    const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
      const fallback = readParam(def, latest, key);
      if (key === 'mix') {
        scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
        scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
        return true;
      }
      const map: Record<string, { param: AudioParam; map: (value: number) => number }> = {
        threshold: { param: comp.threshold, map: (value) => value },
        ratio: { param: comp.ratio, map: (value) => value },
        attack: { param: comp.attack, map: (value) => value },
        release: { param: comp.release, map: (value) => value },
        makeup: { param: makeup.gain, map: (value) => dbToGain(value) },
      };
      const target = map[key];
      if (!target) return false;
      scheduleAutomationParam(target.param, points, fallback, startFrom, when, target.map);
      return true;
    };
    return {
      instanceId: instance.id,
      input,
      output,
      params: latest,
      update,
      automate,
      dispose: () => disconnectNodes([input, comp, makeup, dry, wet, output]),
    };
  }

  if (def.processor === 'distortion') {
    const input = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.oversample = '4x';
    const level = ctx.createGain();
    input.connect(dry).connect(level);
    input.connect(shaper).connect(wet).connect(level);
    let lastDrive = -Infinity;
    const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
      latest = params;
      if (nextTempo !== undefined) currentTempo = nextTempo;
      const drive = readParam(def, params, 'drive');
      if (Math.abs(drive - lastDrive) > 0.001) {
        shaper.curve = distortionCurve(drive);
        lastDrive = drive;
      }
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
      setNodeParam(level.gain, dbToGain(readParam(def, params, 'level')), ctx, smooth);
    };
    update(instance.params, false);
    const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
      const fallback = readParam(def, latest, key);
      if (key === 'mix') {
        scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
        scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
        return true;
      }
      if (key === 'level') {
        scheduleAutomationParam(level.gain, points, fallback, startFrom, when, (v) => dbToGain(v));
        return true;
      }
      return false;
    };
    return {
      instanceId: instance.id,
      input,
      output: level,
      params: latest,
      update,
      automate,
      dispose: () => disconnectNodes([input, dry, wet, shaper, level]),
    };
  }

  if (def.processor === 'delay') {
    const input = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const delay = ctx.createDelay(4);
    const feedback = ctx.createGain();
    const output = ctx.createGain();
    input.connect(dry).connect(output);
    input.connect(delay).connect(wet).connect(output);
    delay.connect(feedback).connect(delay);
    const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
      latest = params;
      if (nextTempo !== undefined) currentTempo = nextTempo;
      setNodeParam(delay.delayTime, delaySeconds(params, currentTempo), ctx, smooth);
      setNodeParam(feedback.gain, readParam(def, params, 'feedback') / 100, ctx, smooth);
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
    };
    update(instance.params, false, tempo);
    const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
      const fallback = readParam(def, latest, key);
      if (key === 'mix') {
        scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
        scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
        return true;
      }
      if (key === 'time') {
        scheduleAutomationParam(delay.delayTime, points, fallback, startFrom, when, (v) => clamp(v, 0.02, 4));
        return true;
      }
      if (key === 'feedback') {
        scheduleAutomationParam(feedback.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 85) / 100);
        return true;
      }
      return false;
    };
    return {
      instanceId: instance.id,
      input,
      output,
      params: latest,
      update,
      automate,
      dispose: () => disconnectNodes([input, dry, wet, delay, feedback, output]),
    };
  }

  if (def.processor === 'reverb') {
    const input = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const convolver = ctx.createConvolver();
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    const output = ctx.createGain();
    input.connect(dry).connect(output);
    input.connect(convolver).connect(tone).connect(wet).connect(output);
    let lastDecay = -Infinity;
    const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
      latest = params;
      if (nextTempo !== undefined) currentTempo = nextTempo;
      const decay = readParam(def, params, 'decay');
      if (Math.abs(decay - lastDecay) > 0.05) {
        convolver.buffer = impulseResponse(ctx, decay);
        lastDecay = decay;
      }
      setNodeParam(tone.frequency, readParam(def, params, 'tone'), ctx, smooth);
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
    };
    update(instance.params, false);
    const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
      const fallback = readParam(def, latest, key);
      if (key === 'mix') {
        scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
        scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
        return true;
      }
      if (key === 'tone') {
        scheduleAutomationParam(tone.frequency, points, fallback, startFrom, when, (v) => clamp(v, 500, 12000));
        return true;
      }
      return false;
    };
    return {
      instanceId: instance.id,
      input,
      output,
      params: latest,
      update,
      automate,
      dispose: () => disconnectNodes([input, dry, wet, convolver, tone, output]),
    };
  }

  if (def.processor === 'overdrive') {
    const input = ctx.createGain();
    const pre = ctx.createGain();
    const hump = ctx.createBiquadFilter();
    hump.type = 'peaking';
    hump.frequency.value = 720;
    hump.Q.value = 0.9;
    hump.gain.value = 4;
    const shaper = ctx.createWaveShaper();
    shaper.oversample = '4x';
    shaper.curve = tubeCurve(1.7, 0.07);
    const dc = ctx.createBiquadFilter();
    dc.type = 'highpass';
    dc.frequency.value = 30;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.7;
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const level = ctx.createGain();
    input.connect(pre).connect(hump).connect(shaper).connect(dc).connect(tone).connect(wet).connect(level);
    input.connect(dry).connect(level);
    const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
      latest = params;
      if (nextTempo !== undefined) currentTempo = nextTempo;
      setNodeParam(pre.gain, dbToGain((readParam(def, params, 'drive') / 100) * 32), ctx, smooth);
      setNodeParam(tone.frequency, 700 * Math.pow(16, readParam(def, params, 'tone') / 100), ctx, smooth);
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
      setNodeParam(level.gain, dbToGain(readParam(def, params, 'level')), ctx, smooth);
    };
    update(instance.params, false);
    const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
      const fallback = readParam(def, latest, key);
      if (key === 'mix') {
        scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
        scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
        return true;
      }
      const map: Record<string, { param: AudioParam; map: (value: number) => number }> = {
        drive: { param: pre.gain, map: (v) => dbToGain((clamp(v, 0, 100) / 100) * 32) },
        tone: { param: tone.frequency, map: (v) => 700 * Math.pow(16, clamp(v, 0, 100) / 100) },
        level: { param: level.gain, map: (v) => dbToGain(v) },
      };
      const target = map[key];
      if (!target) return false;
      scheduleAutomationParam(target.param, points, fallback, startFrom, when, target.map);
      return true;
    };
    return {
      instanceId: instance.id,
      input,
      output: level,
      params: latest,
      update,
      automate,
      dispose: () => disconnectNodes([input, pre, hump, shaper, dc, tone, dry, wet, level]),
    };
  }

  if (def.processor === 'fuzz') {
    const input = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 90;
    hp.Q.value = 0.7;
    const pre = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.oversample = '4x';
    shaper.curve = tubeCurve(6.5, 0.2);
    const dc = ctx.createBiquadFilter();
    dc.type = 'highpass';
    dc.frequency.value = 40;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.7;
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const level = ctx.createGain();
    input.connect(hp).connect(pre).connect(shaper).connect(dc).connect(tone).connect(wet).connect(level);
    input.connect(dry).connect(level);
    const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
      latest = params;
      if (nextTempo !== undefined) currentTempo = nextTempo;
      setNodeParam(pre.gain, dbToGain(12 + (readParam(def, params, 'fuzz') / 100) * 36), ctx, smooth);
      setNodeParam(tone.frequency, 1200 * Math.pow(7.5, readParam(def, params, 'tone') / 100), ctx, smooth);
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
      setNodeParam(level.gain, dbToGain(readParam(def, params, 'level')), ctx, smooth);
    };
    update(instance.params, false);
    const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
      const fallback = readParam(def, latest, key);
      if (key === 'mix') {
        scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
        scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
        return true;
      }
      const map: Record<string, { param: AudioParam; map: (value: number) => number }> = {
        fuzz: { param: pre.gain, map: (v) => dbToGain(12 + (clamp(v, 0, 100) / 100) * 36) },
        tone: { param: tone.frequency, map: (v) => 1200 * Math.pow(7.5, clamp(v, 0, 100) / 100) },
        level: { param: level.gain, map: (v) => dbToGain(v) },
      };
      const target = map[key];
      if (!target) return false;
      scheduleAutomationParam(target.param, points, fallback, startFrom, when, target.map);
      return true;
    };
    return {
      instanceId: instance.id,
      input,
      output: level,
      params: latest,
      update,
      automate,
      dispose: () => disconnectNodes([input, hp, pre, shaper, dc, tone, dry, wet, level]),
    };
  }

  // Amp
  const input = ctx.createGain();
  const pre = ctx.createGain();
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '4x';
  shaper.curve = ampCurve();
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.Q.value = 0.7;
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 80;
  const level = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const output = ctx.createGain();
  input.connect(pre).connect(shaper).connect(tone).connect(highpass).connect(level).connect(wet).connect(output);
  input.connect(dry).connect(output);
  const update = (params: Record<string, number>, smooth: boolean, nextTempo?: number) => {
    latest = params;
    if (nextTempo !== undefined) currentTempo = nextTempo;
    const drive = readParam(def, params, 'drive') / 100;
    setNodeParam(pre.gain, dbToGain(drive * 24), ctx, smooth);
    const toneAmount = readParam(def, params, 'tone') / 100;
    setNodeParam(tone.frequency, 700 * Math.pow(18, toneAmount), ctx, smooth);
    setNodeParam(level.gain, dbToGain(readParam(def, params, 'level')), ctx, smooth);
    const mix = readParam(def, params, 'mix') / 100;
    setNodeParam(wet.gain, mix, ctx, smooth);
    setNodeParam(dry.gain, 1 - mix, ctx, smooth);
  };
  update(instance.params, false);
  const automate: BuiltEffect['automate'] = (key, points, startFrom, when) => {
    const fallback = readParam(def, latest, key);
    if (key === 'mix') {
      scheduleAutomationParam(wet.gain, points, fallback, startFrom, when, (v) => clamp(v, 0, 100) / 100);
      scheduleAutomationParam(dry.gain, points, fallback, startFrom, when, (v) => 1 - clamp(v, 0, 100) / 100);
      return true;
    }
    if (key === 'drive') {
      scheduleAutomationParam(pre.gain, points, fallback, startFrom, when, (v) => dbToGain((clamp(v, 0, 100) / 100) * 24));
      return true;
    }
    if (key === 'tone') {
      scheduleAutomationParam(tone.frequency, points, fallback, startFrom, when, (v) => 700 * Math.pow(18, clamp(v, 0, 100) / 100));
      return true;
    }
    if (key === 'level') {
      scheduleAutomationParam(level.gain, points, fallback, startFrom, when, (v) => dbToGain(v));
      return true;
    }
    return false;
  };
  return {
    instanceId: instance.id,
    input,
    output,
    params: latest,
    update,
    automate,
    dispose: () => disconnectNodes([input, pre, shaper, tone, highpass, dry, wet, level, output]),
  };
}
