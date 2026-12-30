import type { Playlist } from '../types';
import { isFiniteNumber, makeId } from './presets';

export const MAX_PLAYLIST_NAME = 60;

/** Keep only well-formed playlists from stored data. */
export function sanitizePlaylists(raw: unknown): Playlist[] {
  if (!Array.isArray(raw)) return [];
  const list: Playlist[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.id !== 'string' || !record.id) continue;
    const name =
      typeof record.name === 'string' && record.name.trim()
        ? record.name.trim().slice(0, MAX_PLAYLIST_NAME)
        : 'Untitled playlist';
    const songIds = Array.isArray(record.songIds)
      ? [...new Set(record.songIds.filter((id): id is string => typeof id === 'string' && id !== ''))]
      : [];
    const createdAt = isFiniteNumber(record.createdAt) ? record.createdAt : Date.now();
    const updatedAt = isFiniteNumber(record.updatedAt) ? record.updatedAt : createdAt;
    list.push({ id: record.id, name, songIds, createdAt, updatedAt });
  }
  return list;
}

/** Order playlists by the time they were last changed, newest first. */
export function sortPlaylists(playlists: Playlist[]): Playlist[] {
  return [...playlists].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Build a new empty playlist with a fresh ID. */
export function blankPlaylist(): Playlist {
  const now = Date.now();
  return { id: makeId(), name: '', songIds: [], createdAt: now, updatedAt: now };
}
