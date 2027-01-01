import type {
  ActivePresetId,
  AudioClip,
  LibrarySong,
  MasterSettings,
  PresetId,
  SongKey,
  TargetLufs,
  Track,
} from '../types';
import { drumPatternDuration } from './drumTiming';

export const TARGETS: { value: TargetLufs; label: string; hint: string }[] = [
  { value: -14, label: 'Stream', hint: 'Streaming' },
  { value: -11, label: 'Loud', hint: 'Loud & full' },
  { value: -9, label: 'Club', hint: 'Club & live' },
];

export type MasterValues = Pick<
  MasterSettings,
  | 'lowCut'
  | 'lowFreq'
  | 'low'
  | 'lowMidFreq'
  | 'lowMid'
  | 'lowMidQ'
  | 'midFreq'
  | 'mid'
  | 'midQ'
  | 'highMidFreq'
  | 'highMid'
  | 'highMidQ'
  | 'highFreq'
  | 'high'
  | 'highCut'
  | 'warmth'
  | 'glue'
  | 'level'
  | 'ceiling'
>;

export type PresetDefinition = {
  id: PresetId;
  label: string;
  description: string;
  target: TargetLufs;
  values: MasterValues;
};

/** Flat, open master EQ: cut filters at the edges and all bands at 0 dB. */
const FLAT_EQ = {
  lowCut: 20,
  lowFreq: 100,
  lowMidFreq: 300,
  lowMid: 0,
  lowMidQ: 1,
  midFreq: 1000,
  midQ: 0.8,
  highMidFreq: 3200,
  highMid: 0,
  highMidQ: 1,
  highFreq: 9000,
  highCut: 20000,
} as const;

export const PRESETS: PresetDefinition[] = [
  {
    id: 'streaming',
    label: 'Streaming',
    description: 'Balanced tone for playlists and streaming.',
    target: -14,
    values: { ...FLAT_EQ, low: 0, mid: 0, high: 0.5, warmth: 16, glue: 24, level: 0.5, ceiling: -1 },
  },
  {
    id: 'tape',
    label: 'Warm tape',
    description: 'Soft top end and a rounder low-mid body.',
    target: -11,
    values: { ...FLAT_EQ, low: 1.5, mid: -0.5, high: -0.5, warmth: 62, glue: 38, level: 1.5, ceiling: -1 },
  },
  {
    id: 'club',
    label: 'Club',
    description: 'Solid low end and a louder, tighter master.',
    target: -9,
    values: { ...FLAT_EQ, low: 2.5, mid: -1, high: 1.5, warmth: 28, glue: 55, level: 2, ceiling: -0.6 },
  },
  {
    id: 'vinyl',
    label: 'Vinyl cut',
    description: 'Rounded highs with rich saturation and glue.',
    target: -11,
    values: { ...FLAT_EQ, low: 2, mid: 0.5, high: -2, warmth: 68, glue: 42, level: 1.5, ceiling: -1 },
  },
  {
    id: 'clean',
    label: 'Clean',
    description: 'No colour. Just level and a safety ceiling.',
    target: -14,
    values: { ...FLAT_EQ, low: 0, mid: 0, high: 0, warmth: 0, glue: 0, level: 0, ceiling: -0.5 },
  },
];

export const PRESET_MAP: Record<PresetId, PresetDefinition> = PRESETS.reduce(
  (map, preset) => {
    map[preset.id] = preset;
    return map;
  },
  {} as Record<PresetId, PresetDefinition>,
);

export const SONG_KEY_GROUPS: { label: string; keys: Exclude<SongKey, ''>[] }[] = [
  {
    label: 'Major',
    keys: [
      'C major',
      'Db major',
      'D major',
      'Eb major',
      'E major',
      'F major',
      'F# major',
      'G major',
      'Ab major',
      'A major',
      'Bb major',
      'B major',
    ],
  },
  {
    label: 'Minor',
    keys: [
      'C minor',
      'C# minor',
      'D minor',
      'Eb minor',
      'E minor',
      'F minor',
      'F# minor',
      'G minor',
      'G# minor',
      'A minor',
      'Bb minor',
      'B minor',
    ],
  },
];

/** Short label for the key select: "A major" becomes "A", and "A minor" becomes "Am". */
export function shortSongKey(key: SongKey): string {
  if (!key) return '';
  const [root, mode] = key.split(' ');
  return mode === 'minor' ? `${root}m` : root;
}

const SONG_KEYS = new Set<string>(SONG_KEY_GROUPS.flatMap((group) => group.keys));

export function sanitizeSongKey(input: unknown): SongKey {
  return typeof input === 'string' && SONG_KEYS.has(input) ? (input as SongKey) : '';
}

const KEY_PITCH_CLASS: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

function keyPitchClass(key: SongKey): number | null {
  if (!key) return null;
  const root = key.split(' ')[0];
  return root in KEY_PITCH_CLASS ? KEY_PITCH_CLASS[root] : null;
}

/** Shortest semitone move from one key root to another. Returns 0 if either key is unset. */
export function songKeyTransposeSteps(from: SongKey, to: SongKey): number {
  const start = keyPitchClass(from);
  const end = keyPitchClass(to);
  if (start === null || end === null) return 0;
  const upward = ((end - start) % 12 + 12) % 12;
  return upward > 6 ? upward - 12 : upward;
}

export const TRACK_COLORS = ['#F26B45', '#3FA08A', '#E0A93B', '#8B7BD8', '#DE6D93', '#5B96C9'];

export function defaultMaster(): MasterSettings {
  return {
    bypass: true,
    preset: 'streaming',
    ...PRESET_MAP.streaming.values,
  };
}

export function presetHasValues(preset: ActivePresetId): preset is PresetId {
  return preset !== 'custom';
}

export function getPreset(id: PresetId): PresetDefinition {
  return PRESET_MAP[id];
}

export function nextTrackColor(index: number): string {
  return TRACK_COLORS[index % TRACK_COLORS.length];
}

export function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** Next free "Track 01" style name. */
export function nextTrackName(tracks: Track[]): string {
  let highest = 0;
  for (const track of tracks) {
    const match = /^Track\s+(\d+)/i.exec(track.name);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `Track ${String(highest + 1).padStart(2, '0')}`;
}

/** Next free "Drums 01" style name. */
export function nextDrumTrackName(tracks: Track[]): string {
  let highest = 0;
  for (const track of tracks) {
    const match = /^Drums?\s+(\d+)/i.exec(track.name);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `Drums ${String(highest + 1).padStart(2, '0')}`;
}

/** Next free "Beat 01" style name across all clips on all tracks. */
export function nextBeatName(tracks: Track[]): string {
  let highest = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      const match = /^Beat\s+(\d+)/i.exec(clip.name);
      if (match) highest = Math.max(highest, Number(match[1]));
    }
  }
  return `Beat ${String(highest + 1).padStart(2, '0')}`;
}

/** Next free "Take 01" style name across all clips on all tracks. */
export function nextTakeName(tracks: Track[]): string {
  let highest = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      const match = /^Take\s+(\d+)/i.exec(clip.name);
      if (match) highest = Math.max(highest, Number(match[1]));
    }
  }
  return `Take ${String(highest + 1).padStart(2, '0')}`;
}

/** Next free "Song 01" style name for a new song in the library. */
export function nextSongName(songs: LibrarySong[]): string {
  let highest = 0;
  for (const song of songs) {
    const match = /^Song\s+(\d+)/i.exec(song.title);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `Song ${String(highest + 1).padStart(2, '0')}`;
}

/** Build a library row from a loosely typed song document. Returns null without an id. */
export function summarizeSong(doc: {
  id?: unknown;
  title?: unknown;
  notes?: unknown;
  key?: unknown;
  tracks?: unknown;
  updatedAt?: unknown;
}): LibrarySong | null {
  if (!doc || typeof doc.id !== 'string' || !doc.id) return null;
  const rawTracks = Array.isArray(doc.tracks) ? (doc.tracks as Array<Record<string, unknown>>) : [];
  const colors: string[] = [];
  let clipCount = 0;
  let duration = 0;
  let trackCount = 0;
  for (const rawTrack of rawTracks) {
    if (!rawTrack || typeof rawTrack !== 'object') continue;
    trackCount += 1;
    if (typeof rawTrack.color === 'string' && rawTrack.color) colors.push(rawTrack.color);
    const rawClips = Array.isArray(rawTrack.clips) ? rawTrack.clips : [];
    for (const rawClip of rawClips) {
      if (!rawClip || typeof rawClip !== 'object') continue;
      clipCount += 1;
      const clip = rawClip as Record<string, unknown>;
      const start = isFiniteNumber(clip.start) ? Math.max(0, clip.start) : 0;
      const clipDuration = isFiniteNumber(clip.duration) ? Math.max(0, clip.duration) : 0;
      duration = Math.max(duration, start + clipDuration);
    }
  }
  return {
    id: doc.id,
    title:
      typeof doc.title === 'string' && doc.title.trim()
        ? doc.title.trim().slice(0, 56)
        : 'Untitled session',
    hasNotes: typeof doc.notes === 'string' && doc.notes.trim().length > 0,
    key: sanitizeSongKey(doc.key),
    trackCount,
    clipCount,
    duration,
    updatedAt: isFiniteNumber(doc.updatedAt) ? doc.updatedAt : 0,
    colors,
  };
}

/** Most recently edited song first. */
export function sortSongs(songs: LibrarySong[]): LibrarySong[] {
  return [...songs].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Short "edited" label for a saved song. */
export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Saved on this device';
  const diff = Math.max(0, now - timestamp);
  const minute = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;
  if (diff < minute) return 'Edited just now';
  if (diff < hour) return `Edited ${Math.floor(diff / minute)} min ago`;
  if (diff < day) return `Edited ${Math.floor(diff / hour)} h ago`;
  if (diff < 2 * day) return 'Edited yesterday';
  const date = new Date(timestamp);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  const text = date.toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `Edited ${text}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

export function gainToDb(gain: number): number {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

/** End of the last clip on any track, in seconds. */
export function mixDuration(tracks: Track[]): number {
  let max = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      max = Math.max(max, clip.start + clip.duration);
    }
  }
  return max;
}

/**
 * How long a clip can sound. A drum clip rings out past its pattern length, but
 * only when the clip still reaches the end of the pattern. A trimmed or split
 * edge stops the sound at the clip end.
 */
export function clipAudibleDuration(clip: AudioClip): number {
  if (!clip.drum || clip.sampleRate <= 0) return clip.duration;
  const sourceSeconds = clip.data.length / clip.sampleRate;
  const remainingSource = Math.max(0, sourceSeconds - clip.offset);
  const patternRemaining = Math.max(0, drumPatternDuration(clip.drum) - clip.offset);
  if (clip.duration < patternRemaining - 0.0005) {
    return Math.min(clip.duration, remainingSource);
  }
  const tail = Math.max(0, remainingSource - patternRemaining);
  return Math.min(remainingSource, clip.duration + tail);
}

/** End of the last audible sound, including drum ring-out tails, in seconds. */
export function mixAudibleDuration(tracks: Track[]): number {
  let max = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      max = Math.max(max, clip.start + clipAudibleDuration(clip));
    }
  }
  return max;
}

export function countClips(tracks: Track[]): number {
  return tracks.reduce((sum, track) => sum + track.clips.length, 0);
}

export function sourceDuration(sampleRate: number, frames: number): number {
  return sampleRate > 0 ? frames / sampleRate : 0;
}

export function formatClock(seconds: number, tenths = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const secs = whole % 60;
  const base = `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  if (!tenths) return base;
  const tenth = Math.floor((seconds - whole) * 10 + 0.0001);
  return `${base}.${tenth}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export function formatHz(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${Math.round(value)} Hz`;
}

export function formatSigned(value: number, digits = 1, unit = ''): string {
  const safe = Math.abs(value) < 0.05 ? 0 : value;
  const text = `${Math.abs(safe).toFixed(digits)}${unit}`;
  if (safe > 0) return `+${text}`;
  if (safe < 0) return `−${text}`;
  return `0${digits > 0 ? `.${'0'.repeat(digits)}` : ''}${unit}`;
}

export function formatLufs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return (Math.round(value * 10) / 10).toFixed(1).replace('-', '−');
}

export function formatPeak(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value.toFixed(1).replace('-', '−');
}

export function formatPan(pan: number): string {
  if (Math.abs(pan) < 0.04) return 'C';
  const amount = Math.round(Math.abs(pan) * 100);
  return `${pan < 0 ? 'L' : 'R'}${amount}`;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function sanitizeMaster(input: unknown): MasterSettings {
  const fallback = defaultMaster();
  if (!input || typeof input !== 'object') return fallback;
  const raw = input as Partial<MasterSettings>;
  const preset: ActivePresetId = raw.preset === 'custom' || (raw.preset && raw.preset in PRESET_MAP)
    ? (raw.preset as ActivePresetId)
    : 'custom';
  return {
    bypass: typeof raw.bypass === 'boolean' ? raw.bypass : fallback.bypass,
    preset,
    lowCut: isFiniteNumber(raw.lowCut) ? clamp(raw.lowCut, 20, 500) : fallback.lowCut,
    lowFreq: isFiniteNumber(raw.lowFreq) ? clamp(raw.lowFreq, 40, 400) : fallback.lowFreq,
    low: isFiniteNumber(raw.low) ? clamp(raw.low, -6, 6) : fallback.low,
    lowMidFreq: isFiniteNumber(raw.lowMidFreq) ? clamp(raw.lowMidFreq, 150, 900) : fallback.lowMidFreq,
    lowMid: isFiniteNumber(raw.lowMid) ? clamp(raw.lowMid, -6, 6) : fallback.lowMid,
    lowMidQ: isFiniteNumber(raw.lowMidQ) ? clamp(raw.lowMidQ, 0.3, 4) : fallback.lowMidQ,
    midFreq: isFiniteNumber(raw.midFreq) ? clamp(raw.midFreq, 400, 3000) : fallback.midFreq,
    mid: isFiniteNumber(raw.mid) ? clamp(raw.mid, -6, 6) : fallback.mid,
    midQ: isFiniteNumber(raw.midQ) ? clamp(raw.midQ, 0.3, 4) : fallback.midQ,
    highMidFreq: isFiniteNumber(raw.highMidFreq)
      ? clamp(raw.highMidFreq, 1500, 8000)
      : fallback.highMidFreq,
    highMid: isFiniteNumber(raw.highMid) ? clamp(raw.highMid, -6, 6) : fallback.highMid,
    highMidQ: isFiniteNumber(raw.highMidQ) ? clamp(raw.highMidQ, 0.3, 4) : fallback.highMidQ,
    highFreq: isFiniteNumber(raw.highFreq) ? clamp(raw.highFreq, 3000, 14000) : fallback.highFreq,
    high: isFiniteNumber(raw.high) ? clamp(raw.high, -6, 6) : fallback.high,
    highCut: isFiniteNumber(raw.highCut) ? clamp(raw.highCut, 2000, 20000) : fallback.highCut,
    warmth: isFiniteNumber(raw.warmth) ? clamp(raw.warmth, 0, 100) : fallback.warmth,
    glue: isFiniteNumber(raw.glue) ? clamp(raw.glue, 0, 100) : fallback.glue,
    level: isFiniteNumber(raw.level) ? clamp(raw.level, -12, 12) : fallback.level,
    ceiling: isFiniteNumber(raw.ceiling) ? clamp(raw.ceiling, -3, -0.1) : fallback.ceiling,
  };
}

export function sanitizeTarget(input: unknown): TargetLufs {
  return input === -14 || input === -11 || input === -9 ? input : -14;
}
