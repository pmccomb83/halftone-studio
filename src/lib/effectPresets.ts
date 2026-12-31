import type { PluginInstance } from '../types';
import { createEffectInstance, getEffectDefinition } from './effects';
import { clamp, makeId } from './presets';

export type ChainPresetEffect = {
  pluginId: string;
  processor: string;
  bypassed?: boolean;
  params?: Record<string, number>;
};

export type ChainPreset = {
  id: string;
  name: string;
  description: string;
  builtin?: boolean;
  effects: ChainPresetEffect[];
};

const USER_PRESETS_KEY = 'halftone:effect-chain-presets:v1';
const CLIPBOARD_KEY = 'halftone:effect-chain-clipboard:v1';

/** Ready-made chains for common jobs. */
export const BUILTIN_CHAIN_PRESETS: ChainPreset[] = [
  {
    id: 'vocal-clean',
    name: 'Vocal clean-up',
    description: 'Gentle EQ and compression for a clear voice.',
    builtin: true,
    effects: [
      { pluginId: 'builtin.eq', processor: 'eq', params: { low: -2, mid: 2, high: 2 } },
      { pluginId: 'builtin.compressor', processor: 'compressor', params: { threshold: -20, ratio: 3, makeup: 2 } },
    ],
  },
  {
    id: 'guitar-amp',
    name: 'Guitar amp',
    description: 'Driven amp with a short echo and room.',
    builtin: true,
    effects: [
      { pluginId: 'builtin.eq', processor: 'eq', params: { low: 1, mid: -2, high: 1 } },
      { pluginId: 'builtin.amp', processor: 'amp', params: { drive: 55, tone: 55, level: -2 } },
      { pluginId: 'builtin.delay', processor: 'delay', params: { time: 0.3, feedback: 25, mix: 20 } },
      { pluginId: 'builtin.reverb', processor: 'reverb', params: { decay: 1.4, mix: 18 } },
    ],
  },
  {
    id: 'drum-glue',
    name: 'Drum glue',
    description: 'Adds punch and holds a drum mix together.',
    builtin: true,
    effects: [
      { pluginId: 'builtin.eq', processor: 'eq', params: { low: 3, mid: 0, high: 2 } },
      { pluginId: 'builtin.compressor', processor: 'compressor', params: { threshold: -16, ratio: 4, attack: 0.02, release: 0.15, makeup: 2 } },
    ],
  },
  {
    id: 'slapback',
    name: 'Slapback echo',
    description: 'One short repeat for a rock or rockabilly voice.',
    builtin: true,
    effects: [
      { pluginId: 'builtin.delay', processor: 'delay', params: { time: 0.12, feedback: 15, mix: 25 } },
    ],
  },
  {
    id: 'space',
    name: 'Space',
    description: 'Long hall reverb with a quarter-note echo.',
    builtin: true,
    effects: [
      { pluginId: 'builtin.reverb', processor: 'reverb', params: { decay: 2.5, mix: 35 } },
      { pluginId: 'builtin.delay', processor: 'delay', params: { sync: 1, feedback: 35, mix: 25 } },
    ],
  },
  {
    id: 'distorted-lead',
    name: 'Distorted lead',
    description: 'Saturated lead sound with a timed echo.',
    builtin: true,
    effects: [
      { pluginId: 'builtin.distortion', processor: 'distortion', params: { drive: 60, mix: 100, level: -3 } },
      { pluginId: 'builtin.delay', processor: 'delay', params: { sync: 0.5, feedback: 30, mix: 20 } },
    ],
  },
  {
    id: 'bass-warmth',
    name: 'Bass warmth',
    description: 'Steady low end with light compression.',
    builtin: true,
    effects: [
      { pluginId: 'builtin.compressor', processor: 'compressor', params: { threshold: -18, ratio: 5, attack: 0.01, release: 0.18, makeup: 3 } },
      { pluginId: 'builtin.eq', processor: 'eq', params: { low: 2, mid: -1, high: -2 } },
    ],
  },
];

function sanitizePresetEffect(raw: unknown): ChainPresetEffect | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.pluginId !== 'string' || typeof record.processor !== 'string') return null;
  if (!getEffectDefinition(record.pluginId, record.processor)) return null;
  const params: Record<string, number> = {};
  if (record.params && typeof record.params === 'object') {
    for (const [key, value] of Object.entries(record.params as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value)) params[key] = value;
    }
  }
  return {
    pluginId: record.pluginId,
    processor: record.processor,
    bypassed: Boolean(record.bypassed),
    params,
  };
}

function sanitizePresetEffectList(raw: unknown): ChainPresetEffect[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 12)
    .map(sanitizePresetEffect)
    .filter((item): item is ChainPresetEffect => item !== null);
}

export function loadUserPresets(): ChainPreset[] {
  try {
    const raw = window.localStorage.getItem(USER_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const presets: ChainPreset[] = [];
    for (const entry of parsed.slice(0, 40)) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      if (typeof record.id !== 'string' || typeof record.name !== 'string') continue;
      const effects = sanitizePresetEffectList(record.effects);
      if (effects.length === 0) continue;
      presets.push({
        id: record.id,
        name: record.name.slice(0, 40),
        description: typeof record.description === 'string' ? record.description.slice(0, 120) : 'Saved chain',
        effects,
      });
    }
    return presets;
  } catch {
    return [];
  }
}

function persistUserPresets(presets: ChainPreset[]): void {
  try {
    window.localStorage.setItem(
      USER_PRESETS_KEY,
      JSON.stringify(presets.map(({ id, name, description, effects }) => ({ id, name, description, effects }))),
    );
  } catch {
    // Storage can be full or blocked; keep the chain in the dialog only.
  }
}

/** Save the current inserts as a named chain preset. Returns the saved preset. */
export function saveUserPreset(name: string, inserts: PluginInstance[]): ChainPreset {
  const preset: ChainPreset = {
    id: `user:${makeId()}`,
    name: name.trim().slice(0, 40) || 'Saved chain',
    description: 'Saved chain',
    effects: inserts.map((item) => ({
      pluginId: item.pluginId,
      processor: item.processor,
      bypassed: item.bypassed,
      params: { ...item.params },
    })),
  };
  const next = [preset, ...loadUserPresets().filter((item) => item.name !== preset.name)];
  persistUserPresets(next.slice(0, 40));
  return preset;
}

export function deleteUserPreset(id: string): void {
  persistUserPresets(loadUserPresets().filter((item) => item.id !== id));
}

export function readChainClipboard(): ChainPresetEffect[] | null {
  try {
    const raw = window.localStorage.getItem(CLIPBOARD_KEY);
    if (!raw) return null;
    const effects = sanitizePresetEffectList(JSON.parse(raw));
    return effects.length > 0 ? effects : null;
  } catch {
    return null;
  }
}

export function writeChainClipboard(inserts: PluginInstance[]): void {
  try {
    window.localStorage.setItem(
      CLIPBOARD_KEY,
      JSON.stringify(
        inserts.map((item) => ({
          pluginId: item.pluginId,
          processor: item.processor,
          bypassed: item.bypassed,
          params: { ...item.params },
        })),
      ),
    );
  } catch {
    // Ignore storage errors.
  }
}

/** Build fresh inserts from saved preset effects, with optional new ids. */
export function instantiateChainEffects(
  effects: ChainPresetEffect[],
  freshIds = true,
): PluginInstance[] {
  const list: PluginInstance[] = [];
  for (const entry of effects) {
    const def = getEffectDefinition(entry.pluginId, entry.processor);
    if (!def) continue;
    const instance = createEffectInstance(def);
    for (const spec of def.params) {
      const raw = entry.params?.[spec.key];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        instance.params[spec.key] = clamp(raw, spec.min, spec.max);
      }
    }
    instance.bypassed = Boolean(entry.bypassed);
    if (!freshIds) instance.id = `${instance.id}`;
    list.push(instance);
  }
  return list;
}

export function cloneInserts(inserts: PluginInstance[], freshIds = true): PluginInstance[] {
  return inserts.map((item) => ({
    ...item,
    id: freshIds ? makeId() : item.id,
    params: { ...item.params },
  }));
}
