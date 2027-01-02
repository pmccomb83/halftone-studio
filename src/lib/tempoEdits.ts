import type { AudioClip, Track } from '../types';
import { computePeaks } from '../audio/peaks';
import { stretchAudio } from '../audio/transpose';
import { clamp, makeId, roundTo } from './presets';

/**
 * Make every recorded audio clip match a new song tempo. Each clip is
 * time-stretched so its pitch stays the same, and its start time and trim
 * edges scale so it stays on the same musical beat. Clips that share one audio
 * source are stretched once.
 */
export function retimeAudioTracks(
  tracks: Track[],
  previousTempo: number,
  nextTempo: number,
): { tracks: Track[]; changed: boolean; clipCount: number } {
  if (
    !Number.isFinite(previousTempo) ||
    !Number.isFinite(nextTempo) ||
    previousTempo <= 0 ||
    nextTempo <= 0 ||
    previousTempo === nextTempo
  ) {
    return { tracks, changed: false, clipCount: 0 };
  }
  const scale = previousTempo / nextTempo;
  const stretched = new Map<string, { audioId: string; data: Float32Array; peaks: number[] }>();
  let clipCount = 0;
  const next = tracks.map((track) => {
    let trackChanged = false;
    const clips = track.clips.map((clip) => {
      if (clip.drum || clip.data.length === 0) return clip;
      let source = stretched.get(clip.audioId);
      if (!source) {
        const data = stretchAudio(clip.data, scale);
        source = { audioId: makeId(), data, peaks: computePeaks(data) };
        stretched.set(clip.audioId, source);
      }
      trackChanged = true;
      clipCount += 1;
      const sourceSeconds =
        clip.sampleRate > 0 ? source.data.length / clip.sampleRate : clip.duration * scale;
      const start = Math.max(0, roundTo(clip.start * scale, 3));
      const offset = clamp(roundTo(clip.offset * scale, 3), 0, Math.max(0, sourceSeconds - 0.001));
      const duration = clamp(
        roundTo(clip.duration * scale, 3),
        0.001,
        Math.max(0.001, sourceSeconds - offset),
      );
      const updated: AudioClip = {
        ...clip,
        audioId: source.audioId,
        data: source.data,
        peaks: source.peaks,
        start,
        offset,
        duration,
      };
      return updated;
    });
    return trackChanged ? { ...track, clips } : track;
  });
  return { tracks: clipCount > 0 ? next : tracks, changed: clipCount > 0, clipCount };
}
