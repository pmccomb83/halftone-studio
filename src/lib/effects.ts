import type { PluginInstance } from '../types';
import { clamp, dbToGain, formatSigned, makeId } from './presets';

export type EffectParamSpec = {
  key: string;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  format: (value: number) => string;
};

export type EffectDefinition = {
  /** Stable id stored in the track's insert list. */
  id: string;
  processor: string;
  name: string;
  description: string;
  params: EffectParamSpec[];
  /** Time the effect can keep sounding after the input stops, in seconds. */
  tail: (params: Record<string, number>) => number;
};

const dbFormat = (value: number) => formatSigned(value, Math.abs(value) < 10 ? 1 : 0, ' dB');
const percentFormat = (value: number) => `${Math.round(value)}%`;
const secondsFormat = (value: number) =>
  value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(2)} s`;
const ratioFormat = (value: number) => `${value.toFixed(1)}:1`;
const hzFormat = (value: number) =>
  value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${Math.round(value)} Hz`;

export const BUILTIN_EFFECTS: EffectDefinition[] = [
  {
    id: 'builtin.eq',
    processor: 'eq',
    name: 'EQ',
    description: 'Three-band tone control with low shelf, mid peak, and high shelf.',
    params: [
      { key: 'low', label: 'Low', hint: '120 Hz', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'mid', label: 'Mid', hint: '1 kHz', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
      { key: 'high', label: 'High', hint: '8 kHz', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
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
    ],
    tail: () => 0.02,
  },
  {
    id: 'builtin.distortion',
    processor: 'distortion',
    name: 'Distortion',
    description: 'Add grit and harmonics with a soft-clipping drive.',
    params: [
      { key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, defaultValue: 35, format: percentFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 100, format: percentFormat },
      { key: 'level', label: 'Level', hint: 'dB', min: -12, max: 12, step: 0.5, defaultValue: 0, format: dbFormat },
    ],
    tail: () => 0.02,
  },
  {
    id: 'builtin.delay',
    processor: 'delay',
    name: 'Delay',
    description: 'An echo with feedback and a dry/wet mix.',
    params: [
      { key: 'time', label: 'Time', min: 0.02, max: 1.2, step: 0.01, defaultValue: 0.3, format: secondsFormat },
      { key: 'feedback', label: 'Feedback', min: 0, max: 85, step: 1, defaultValue: 35, format: percentFormat },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, defaultValue: 30, format: percentFormat },
    ],
    tail: (params) => {
      const time = clamp(readParamValue(params, 'time', 0.3), 0.02, 1.2);
      const feedback = clamp(readParamValue(params, 'feedback', 35), 0, 85) / 100;
      return time * (1 + feedback * 8);
    },
  },
  {
    id: 'builtin.reverb',
    processor: 'reverb',
    name: 'Reverb',
    description: 'Room and hall ambience from a generated stereo impulse.',
    params: [
      { key: 'decay', label: 'Decay', min: 0.2, max: 6, step: 0.1, defaultValue: 1.8, format: secondsFormat },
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

/** Longest tail of the active effects, capped so renders stay short. */
export function effectTailSeconds(inserts: PluginInstance[] | undefined): number {
  let tail = 0;
  for (const item of inserts ?? []) {
    if (item.bypassed) continue;
    const def = getEffectDefinition(item.pluginId, item.processor);
    if (!def) continue;
    tail = Math.max(tail, def.tail(item.params ?? {}));
  }
  return Math.min(6, tail);
}

export type BuiltEffect = {
  instanceId: string;
  input: AudioNode;
  output: AudioNode;
  update: (params: Record<string, number>, smooth: boolean) => void;
  dispose: () => void;
};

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
): BuiltEffect | null {
  const def = getEffectDefinition(instance.pluginId, instance.processor);
  if (!def) return null;

  if (def.processor === 'eq') {
    const input = ctx.createGain();
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 120;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1000;
    mid.Q.value = 0.9;
    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 8000;
    const output = ctx.createGain();
    input.connect(low).connect(mid).connect(high).connect(output);
    const update = (params: Record<string, number>, smooth: boolean) => {
      setNodeParam(low.gain, readParam(def, params, 'low'), ctx, smooth);
      setNodeParam(mid.gain, readParam(def, params, 'mid'), ctx, smooth);
      setNodeParam(high.gain, readParam(def, params, 'high'), ctx, smooth);
    };
    update(instance.params, false);
    return {
      instanceId: instance.id,
      input,
      output,
      update,
      dispose: () => disconnectNodes([input, low, mid, high, output]),
    };
  }

  if (def.processor === 'compressor') {
    const input = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.knee.value = 6;
    const makeup = ctx.createGain();
    const output = ctx.createGain();
    input.connect(comp).connect(makeup).connect(output);
    const update = (params: Record<string, number>, smooth: boolean) => {
      setNodeParam(comp.threshold, readParam(def, params, 'threshold'), ctx, smooth);
      setNodeParam(comp.ratio, readParam(def, params, 'ratio'), ctx, smooth);
      setNodeParam(comp.attack, readParam(def, params, 'attack'), ctx, smooth);
      setNodeParam(comp.release, readParam(def, params, 'release'), ctx, smooth);
      setNodeParam(makeup.gain, dbToGain(readParam(def, params, 'makeup')), ctx, smooth);
    };
    update(instance.params, false);
    return {
      instanceId: instance.id,
      input,
      output,
      update,
      dispose: () => disconnectNodes([input, comp, makeup, output]),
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
    let lastDrive = Number.NaN;
    const update = (params: Record<string, number>, smooth: boolean) => {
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
    return {
      instanceId: instance.id,
      input,
      output: level,
      update,
      dispose: () => disconnectNodes([input, dry, wet, shaper, level]),
    };
  }

  if (def.processor === 'delay') {
    const input = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const delay = ctx.createDelay(1.5);
    const feedback = ctx.createGain();
    const output = ctx.createGain();
    input.connect(dry).connect(output);
    input.connect(delay).connect(wet).connect(output);
    delay.connect(feedback).connect(delay);
    const update = (params: Record<string, number>, smooth: boolean) => {
      setNodeParam(delay.delayTime, readParam(def, params, 'time'), ctx, smooth);
      setNodeParam(feedback.gain, readParam(def, params, 'feedback') / 100, ctx, smooth);
      const mix = readParam(def, params, 'mix') / 100;
      setNodeParam(wet.gain, mix, ctx, smooth);
      setNodeParam(dry.gain, 1 - mix, ctx, smooth);
    };
    update(instance.params, false);
    return {
      instanceId: instance.id,
      input,
      output,
      update,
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
    let lastDecay = Number.NaN;
    const update = (params: Record<string, number>, smooth: boolean) => {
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
    return {
      instanceId: instance.id,
      input,
      output,
      update,
      dispose: () => disconnectNodes([input, dry, wet, convolver, tone, output]),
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
  input.connect(pre).connect(shaper).connect(tone).connect(highpass).connect(level);
  const update = (params: Record<string, number>, smooth: boolean) => {
    const drive = readParam(def, params, 'drive') / 100;
    setNodeParam(pre.gain, dbToGain(drive * 24), ctx, smooth);
    const toneAmount = readParam(def, params, 'tone') / 100;
    setNodeParam(tone.frequency, 700 * Math.pow(18, toneAmount), ctx, smooth);
    setNodeParam(level.gain, dbToGain(readParam(def, params, 'level')), ctx, smooth);
  };
  update(instance.params, false);
  return {
    instanceId: instance.id,
    input,
    output: level,
    update,
    dispose: () => disconnectNodes([input, pre, shaper, tone, highpass, level]),
  };
}
