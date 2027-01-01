import type { AudioClip, DrumPattern, DrumTimeSignature, Track } from '../types';
import {
  DRUM_SAMPLE_RATE,
  renderDrumPattern,
  sanitizeTempo,
  setDrumPatternTimeSig,
} from '../audio/drums';
import { drumPatternDuration, sanitizeDrumTimeSig } from './drumTiming';
import { clamp, makeId, roundTo } from './presets';

/** Two clips closer than this are treated as joined when an edit runs. */
const JOIN_EPSILON = 0.002;

/** True when another clip ends where this clip begins. */
export function isJoinedEnd(left: AudioClip, right: AudioClip): boolean {
  return (
    left.id !== right.id &&
    left.start < right.start &&
    Math.abs(left.start + left.duration - right.start) <= JOIN_EPSILON
  );
}

/** The drum clip that touched this clip's start before an edit, if any. */
function joinedPredecessor(clips: AudioClip[], clip: AudioClip): AudioClip | null {
  if (!clip.drum) return null;
  let best: AudioClip | null = null;
  let bestGap = JOIN_EPSILON;
  for (const other of clips) {
    if (!other.drum || other.id === clip.id || other.start >= clip.start) continue;
    const gap = Math.abs(other.start + other.duration - clip.start);
    if (gap <= bestGap) {
      best = other;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * Keep drum joins exact after an edit. Rounding scaled start times can open a
 * gap of a millisecond or two at a join. Move each follower back to the end of
 * the clip that touched it.
 */
export function keepDrumJoins(before: AudioClip[], after: AudioClip[]): AudioClip[] {
  if (after.length !== before.length) return after;
  const beforeById = new Map(before.map((clip) => [clip.id, clip]));
  const afterById = new Map(after.map((clip) => [clip.id, clip]));
  const order = after
    .map((clip) => ({ clip, old: beforeById.get(clip.id) }))
    .filter((entry): entry is { clip: AudioClip; old: AudioClip } => Boolean(entry.old))
    .sort((a, b) => a.old.start - b.old.start);
  const fixed = new Map<string, AudioClip>();
  for (const { clip, old } of order) {
    let next = clip;
    if (clip.drum && old.drum) {
      const predecessor = joinedPredecessor(before, old);
      const predNew = predecessor
        ? fixed.get(predecessor.id) ?? afterById.get(predecessor.id)
        : null;
      if (predNew && predNew.drum) {
        const start = Math.max(0, roundTo(predNew.start + predNew.duration, 3));
        if (Math.abs(start - next.start) > 0.0005) next = { ...next, start };
      }
    }
    fixed.set(old.id, next);
  }
  return after.map((clip) => fixed.get(clip.id) ?? clip);
}

/**
 * Move the drum clips that touch a clip's end when its end moves (right trim).
 * The clips stay joined to the trimmed beat, so no gap opens.
 */
export function shiftJoinedDrumFollowers(
  clips: AudioClip[],
  clipId: string,
  oldEnd: number,
  newEnd: number,
): AudioClip[] {
  const shift = roundTo(newEnd - oldEnd, 3);
  if (Math.abs(shift) < 0.0005) return clips;
  const moved = new Set<string>([clipId]);
  let edge = roundTo(oldEnd, 3);
  let guard = clips.length;
  while (guard > 0) {
    guard -= 1;
    const next = clips.find(
      (clip) =>
        Boolean(clip.drum) &&
        !moved.has(clip.id) &&
        Math.abs(clip.start - edge) <= JOIN_EPSILON,
    );
    if (!next) break;
    moved.add(next.id);
    edge = roundTo(edge + next.duration, 3);
  }
  if (moved.size === 1) return clips;
  return clips.map((clip) =>
    clip.id !== clipId && moved.has(clip.id)
      ? { ...clip, start: Math.max(0, roundTo(clip.start + shift, 3)) }
      : clip,
  );
}

/** Re-render a drum clip with a new pattern and scale its cut edges with it. */
function rerenderDrumClip(clip: AudioClip, pattern: DrumPattern, nextStart: number): AudioClip {
  const oldDuration = clip.drum ? drumPatternDuration(clip.drum) : clip.duration;
  const rendered = renderDrumPattern(pattern, DRUM_SAMPLE_RATE);
  const scale = oldDuration > 0 ? rendered.duration / oldDuration : 1;
  const offset = roundTo(Math.max(0, Math.min(rendered.duration, clip.offset * scale)), 3);
  const duration = roundTo(
    clamp(clip.duration * scale, 0.001, Math.max(0.001, rendered.duration - offset)),
    3,
  );
  return {
    ...clip,
    audioId: makeId(),
    start: nextStart,
    offset,
    duration,
    sampleRate: DRUM_SAMPLE_RATE,
    drum: pattern,
    data: rendered.data,
    peaks: rendered.peaks,
  };
}

/**
 * Make every drum clip follow a song tempo. Each clip is rendered again at the
 * new tempo, its start time and trim edges scale so it stays on the same
 * musical beat, and joined beats stay joined.
 */
export function retimeDrumTracks(
  tracks: Track[],
  nextTempo: number,
): { tracks: Track[]; changed: boolean } {
  const target = sanitizeTempo(nextTempo);
  let changed = false;
  const next = tracks.map((track) => {
    let trackChanged = false;
    const oldClips = track.clips;
    const clips = oldClips.map((clip) => {
      if (!clip.drum) return clip;
      const clipTempo = sanitizeTempo(clip.drum.bpm);
      if (clipTempo === target) return clip;
      const pattern: DrumPattern = { ...clip.drum, bpm: target };
      trackChanged = true;
      changed = true;
      return rerenderDrumClip(clip, pattern, roundTo(clip.start * (clipTempo / target), 3));
    });
    return trackChanged ? { ...track, clips: keepDrumJoins(oldClips, clips) } : track;
  });
  return { tracks: changed ? next : tracks, changed };
}

/**
 * Make every drum clip follow the song time signature. Clip starts and trim
 * edges scale with the pattern length, so joined beats stay joined.
 */
export function changeDrumTimeSignature(
  tracks: Track[],
  nextTimeSignature: DrumTimeSignature,
): { tracks: Track[]; changed: boolean } {
  const target = sanitizeDrumTimeSig(nextTimeSignature);
  let changed = false;
  const next = tracks.map((track) => {
    let trackChanged = false;
    const oldClips = track.clips;
    const clips = oldClips.map((clip) => {
      if (!clip.drum) return clip;
      const oldPattern = clip.drum;
      const pattern = setDrumPatternTimeSig(oldPattern, target);
      if (pattern === oldPattern) return clip;
      const oldDuration = drumPatternDuration(oldPattern);
      const newDuration = drumPatternDuration(pattern);
      const scale = oldDuration > 0 ? newDuration / oldDuration : 1;
      trackChanged = true;
      changed = true;
      return rerenderDrumClip(clip, pattern, roundTo(clip.start * scale, 3));
    });
    return trackChanged ? { ...track, clips: keepDrumJoins(oldClips, clips) } : track;
  });
  return { tracks: changed ? next : tracks, changed };
}
