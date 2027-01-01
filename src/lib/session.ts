import { sanitizeDrumPattern } from '../audio/drums';
import { computePeaks } from '../audio/peaks';
import type { AudioClip, AutomationLane, PluginInstance, Track } from '../types';
import { clamp, isFiniteNumber, makeId, nextTrackColor } from './presets';
import type { LoadedStoredSession, StoredAudio } from './storage';

type LegacyTrackShape = {
  id?: unknown;
  name?: unknown;
  offset?: unknown;
  volume?: unknown;
  pan?: unknown;
  muted?: unknown;
  soloed?: unknown;
  color?: unknown;
  sampleRate?: unknown;
};

/** Keep only well-formed insert records from saved data or imported files. */
export function sanitizeInserts(raw: unknown): PluginInstance[] {
  if (!Array.isArray(raw)) return [];
  const list: PluginInstance[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (
      typeof record.id !== 'string' ||
      !record.id ||
      typeof record.pluginId !== 'string' ||
      !record.pluginId ||
      typeof record.processor !== 'string' ||
      !record.processor
    ) {
      continue;
    }
    const params: Record<string, number> = {};
    if (record.params && typeof record.params === 'object') {
      for (const [key, value] of Object.entries(record.params as Record<string, unknown>)) {
        if (typeof value === 'number' && Number.isFinite(value)) params[key] = value;
      }
    }
    list.push({
      id: record.id,
      pluginId: record.pluginId,
      processor: record.processor,
      bypassed: Boolean(record.bypassed),
      params,
    });
  }
  return list;
}

/** Keep well-formed automation lanes with sorted points. */
export function sanitizeAutomation(raw: unknown): AutomationLane[] {
  if (!Array.isArray(raw)) return [];
  const lanes: AutomationLane[] = [];
  for (const entry of raw.slice(0, 40)) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.target !== 'string' || !record.target) continue;
    if (!Array.isArray(record.points)) continue;
    const points = record.points
      .filter((point): point is Record<string, unknown> => Boolean(point) && typeof point === 'object')
      .map((point) => ({
        time: Number(point.time),
        value: Number(point.value),
      }))
      .filter((point) => Number.isFinite(point.time) && point.time >= 0 && Number.isFinite(point.value))
      .map((point) => ({ time: Math.min(3600, point.time), value: clamp(point.value, -10000, 10000) }))
      .sort((a, b) => a.time - b.time)
      .slice(0, 300);
    if (points.length > 0) lanes.push({ target: record.target.slice(0, 120), points });
  }
  return lanes;
}

/** Rebuild live tracks from a saved song or a single-session save from an older version. */
export function restoreTracksFromSession(
  session: LoadedStoredSession,
  audioRecords: Map<string, StoredAudio>,
): Track[] {
  const restoredTracks: Track[] = [];
  if ((session.version === 2 || session.version === 3) && Array.isArray(session.tracks)) {
    const rawTracks = session.tracks as Array<Record<string, unknown>>;
    rawTracks.forEach((rawTrack, index) => {
      if (!rawTrack || typeof rawTrack !== 'object') return;
      const rawClips = Array.isArray(rawTrack.clips)
        ? (rawTrack.clips as Array<Record<string, unknown>>)
        : [];
      const clips: AudioClip[] = [];
      for (const rawClip of rawClips) {
        if (!rawClip || typeof rawClip.id !== 'string' || typeof rawClip.audioId !== 'string') {
          continue;
        }
        const audio = audioRecords.get(rawClip.audioId);
        if (!audio || !(audio.data instanceof Float32Array) || audio.data.length === 0) continue;
        const sampleRate =
          isFiniteNumber(audio.sampleRate) && audio.sampleRate > 0
            ? audio.sampleRate
            : isFiniteNumber(rawClip.sampleRate) && rawClip.sampleRate > 0
              ? rawClip.sampleRate
              : 48000;
        const sourceSeconds = audio.data.length / sampleRate;
        const offset = isFiniteNumber(rawClip.offset)
          ? clamp(rawClip.offset, 0, Math.max(0, sourceSeconds - 0.05))
          : 0;
        const maxDuration = Math.max(0.05, sourceSeconds - offset);
        const duration = isFiniteNumber(rawClip.duration)
          ? clamp(rawClip.duration, 0.05, maxDuration)
          : maxDuration;
        clips.push({
          id: rawClip.id,
          audioId: rawClip.audioId,
          name:
            typeof rawClip.name === 'string' && rawClip.name.trim()
              ? rawClip.name.trim().slice(0, 40)
              : `Clip ${clips.length + 1}`,
          start: isFiniteNumber(rawClip.start) ? Math.max(0, rawClip.start) : 0,
          offset,
          duration,
          gainDb: isFiniteNumber(rawClip.gainDb) ? clamp(rawClip.gainDb, -12, 12) : 0,
          sampleRate,
          drum: sanitizeDrumPattern(rawClip.drum),
          data: audio.data,
          peaks: computePeaks(audio.data),
        });
      }
      restoredTracks.push({
        id: typeof rawTrack.id === 'string' && rawTrack.id ? rawTrack.id : makeId(),
        name:
          typeof rawTrack.name === 'string' && rawTrack.name.trim()
            ? rawTrack.name.slice(0, 28)
            : `Track ${String(index + 1).padStart(2, '0')}`,
        kind: rawTrack.kind === 'drum' ? 'drum' : 'audio',
        color:
          typeof rawTrack.color === 'string' && rawTrack.color
            ? rawTrack.color
            : nextTrackColor(index),
        volume: isFiniteNumber(rawTrack.volume) ? clamp(rawTrack.volume, 0, 1.5) : 1,
        pan: isFiniteNumber(rawTrack.pan) ? clamp(rawTrack.pan, -1, 1) : 0,
        muted: Boolean(rawTrack.muted),
        soloed: Boolean(rawTrack.soloed),
        clips,
        inserts: sanitizeInserts(rawTrack.inserts),
        automation: sanitizeAutomation(rawTrack.automation),
      });
    });
  } else if (session.version === 1 && Array.isArray(session.tracks)) {
    const legacyTracks = session.tracks as LegacyTrackShape[];
    restoredTracks.push(
      ...legacyTracks.flatMap<Track>((meta, index) => {
        const metaId = typeof meta.id === 'string' ? meta.id : '';
        const audio = metaId ? audioRecords.get(metaId) : undefined;
        if (!audio || !(audio.data instanceof Float32Array) || audio.data.length === 0) return [];
        const sampleRate =
          isFiniteNumber(audio.sampleRate) && audio.sampleRate > 0
            ? audio.sampleRate
            : isFiniteNumber(meta.sampleRate) && meta.sampleRate > 0
              ? meta.sampleRate
              : 48000;
        const data = audio.data;
        const name =
          typeof meta.name === 'string' && meta.name.trim()
            ? meta.name.trim().slice(0, 28)
            : `Take ${String(index + 1).padStart(2, '0')}`;
        const clip: AudioClip = {
          id: `${metaId}-clip`,
          audioId: metaId,
          name,
          start: isFiniteNumber(meta.offset) ? Math.max(0, meta.offset) : 0,
          offset: 0,
          duration: data.length / sampleRate,
          gainDb: 0,
          sampleRate,
          data,
          peaks: computePeaks(data),
        };
        return [
          {
            id: makeId(),
            name,
            kind: 'audio',
            color:
              typeof meta.color === 'string' && meta.color ? meta.color : nextTrackColor(index),
            volume: isFiniteNumber(meta.volume) ? clamp(meta.volume, 0, 1.5) : 1,
            pan: isFiniteNumber(meta.pan) ? clamp(meta.pan, -1, 1) : 0,
            muted: Boolean(meta.muted),
            soloed: Boolean(meta.soloed),
            clips: [clip],
            inserts: [],
          },
        ];
      }),
    );
  }
  return restoredTracks;
}
