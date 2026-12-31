import { useCallback, useEffect, useRef, useState } from 'react';
import { renderMasteredMix } from '../audio/engine';
import { isFiniteNumber, sanitizeMaster } from './presets';
import { restoreTracksFromSession, sanitizeInserts } from './session';
import { loadSong } from './storage';

/** One song queued in the music player. */
export type PlayerTrack = {
  songId: string;
  title: string;
};

/** What started the current queue: one song, or one playlist. */
export type PlayerContext = {
  kind: 'song' | 'playlist';
  id: string;
};

export type MusicPlayer = {
  queue: PlayerTrack[];
  index: number;
  context: PlayerContext | null;
  currentSongId: string | null;
  currentTitle: string;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  playSong: (track: PlayerTrack) => void;
  playPlaylist: (playlistId: string, tracks: PlayerTrack[]) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  stop: () => void;
};

type Options = {
  onError?: (message: string) => void;
};

/**
 * Music player for the song library. Renders the mastered mix of a saved song
 * with the same offline engine used for export, then plays it with Web Audio.
 */
export function useMusicPlayer({ onError }: Options = {}): MusicPlayer {
  const [queue, setQueue] = useState<PlayerTrack[]>([]);
  const [index, setIndex] = useState(0);
  const [context, setContext] = useState<PlayerContext | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const bufferRef = useRef<AudioBuffer | null>(null);
  const startedAtRef = useRef(0);
  const offsetRef = useRef(0);
  const queueRef = useRef<PlayerTrack[]>([]);
  const indexRef = useRef(0);
  const loadedIndexRef = useRef(-1);
  const tokenRef = useRef(0);
  const playingRef = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const currentDuration = useCallback(() => bufferRef.current?.duration ?? 0, []);

  const readPosition = useCallback(() => {
    const ctx = ctxRef.current;
    if (!playingRef.current || !ctx) return offsetRef.current;
    return Math.min(currentDuration(), Math.max(0, ctx.currentTime - startedAtRef.current));
  }, [currentDuration]);

  const detachSource = useCallback(() => {
    const source = sourceRef.current;
    sourceRef.current = null;
    if (!source) return;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // The source already stopped.
    }
    source.disconnect();
  }, []);

  const ensureContext = useCallback((): AudioContext => {
    if (!ctxRef.current) {
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      gain.gain.value = 1;
      gain.connect(ctx.destination);
      ctxRef.current = ctx;
      gainRef.current = gain;
    }
    return ctxRef.current;
  }, []);

  const advance = useCallback((step: number) => {
    const nextIndex = indexRef.current + step;
    const nextQueue = queueRef.current;
    if (nextIndex < 0 || nextIndex >= nextQueue.length) return false;
    indexRef.current = nextIndex;
    setIndex(nextIndex);
    return true;
  }, []);

  // Forward references between the load, play and end handlers.
  const loadRef = useRef<(targetIndex: number) => Promise<void>>(async () => undefined);
  const playFromRef = useRef<(offset: number) => void>(() => undefined);

  const playFrom = useCallback(
    (offset: number) => {
      const buffer = bufferRef.current;
      if (!buffer) return;
      const ctx = ensureContext();
      void ctx.resume().catch(() => undefined);
      detachSource();
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gainRef.current ?? ctx.destination);
      const safeOffset = Math.max(0, Math.min(buffer.duration, offset));
      startedAtRef.current = ctx.currentTime - safeOffset;
      offsetRef.current = safeOffset;
      source.onended = () => {
        if (sourceRef.current !== source) return;
        sourceRef.current = null;
        source.disconnect();
        offsetRef.current = buffer.duration;
        if (!playingRef.current) return;
        if (advance(1)) {
          void loadRef.current(indexRef.current);
        } else {
          playingRef.current = false;
          offsetRef.current = 0;
          setPlaying(false);
          setPosition(0);
        }
      };
      sourceRef.current = source;
      source.start(0, safeOffset);
      playingRef.current = true;
      setPlaying(true);
    },
    [advance, detachSource, ensureContext],
  );
  playFromRef.current = playFrom;

  const load = useCallback(
    async (targetIndex: number) => {
      const token = tokenRef.current + 1;
      tokenRef.current = token;
      const track = queueRef.current[targetIndex];
      detachSource();
      playingRef.current = false;
      bufferRef.current = null;
      offsetRef.current = 0;
      loadedIndexRef.current = -1;
      setPlaying(false);
      setPosition(0);
      setDuration(0);
      if (!track) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const loaded = await loadSong(track.songId);
        if (token !== tokenRef.current) return;
        if (!loaded.session || (loaded.session.version !== 3 && loaded.session.version !== 2)) {
          throw new Error('This song could not be found on this device.');
        }
        const tracks = restoreTracksFromSession(loaded.session, loaded.audio);
        if (tracks.every((item) => item.clips.length === 0)) {
          throw new Error('This song has no audio to play yet.');
        }
        const tempo = isFiniteNumber(loaded.session.tempo) ? loaded.session.tempo : 120;
        const buffer = await renderMasteredMix(
          tracks,
          sanitizeMaster(loaded.session.master),
          48000,
          sanitizeInserts(loaded.session.masterInserts),
          tempo,
        );
        if (token !== tokenRef.current) return;
        if (buffer.duration <= 0) throw new Error('This song has no audio to play yet.');
        bufferRef.current = buffer;
        loadedIndexRef.current = targetIndex;
        setDuration(buffer.duration);
        setLoading(false);
        playFromRef.current(0);
      } catch (error) {
        if (token !== tokenRef.current) return;
        setLoading(false);
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Could not play this song.';
        onErrorRef.current?.(message);
        // Skip to the next song in the queue, if there is one.
        if (advance(1)) {
          void loadRef.current(indexRef.current);
        }
      }
    },
    [advance, detachSource],
  );
  loadRef.current = load;

  const playQueue = useCallback(
    (tracks: PlayerTrack[], startIndex: number, nextContext: PlayerContext) => {
      if (tracks.length === 0) return;
      tokenRef.current += 1;
      queueRef.current = tracks;
      indexRef.current = startIndex;
      setQueue(tracks);
      setIndex(startIndex);
      setContext(nextContext);
      void loadRef.current(startIndex);
    },
    [],
  );

  const playSong = useCallback(
    (track: PlayerTrack) => {
      playQueue([track], 0, { kind: 'song', id: track.songId });
    },
    [playQueue],
  );

  const playPlaylist = useCallback(
    (playlistId: string, tracks: PlayerTrack[]) => {
      playQueue(tracks, 0, { kind: 'playlist', id: playlistId });
    },
    [playQueue],
  );

  const pause = useCallback(() => {
    offsetRef.current = readPosition();
    playingRef.current = false;
    detachSource();
    setPlaying(false);
    setPosition(offsetRef.current);
  }, [detachSource, readPosition]);

  const toggle = useCallback(() => {
    if (loading) return;
    const track = queueRef.current[indexRef.current];
    if (!track) return;
    if (playingRef.current) {
      pause();
      return;
    }
    if (bufferRef.current && loadedIndexRef.current === indexRef.current) {
      playFromRef.current(offsetRef.current);
      return;
    }
    void loadRef.current(indexRef.current);
  }, [loading, pause]);

  const next = useCallback(() => {
    if (advance(1)) void loadRef.current(indexRef.current);
  }, [advance]);

  const previous = useCallback(() => {
    if (readPosition() > 3) {
      if (playingRef.current && bufferRef.current) {
        playFromRef.current(0);
      } else {
        offsetRef.current = 0;
        setPosition(0);
      }
      return;
    }
    if (indexRef.current > 0) {
      indexRef.current -= 1;
      setIndex(indexRef.current);
      void loadRef.current(indexRef.current);
    } else if (bufferRef.current) {
      if (playingRef.current) playFromRef.current(0);
      else {
        offsetRef.current = 0;
        setPosition(0);
      }
    }
  }, [readPosition]);

  const seek = useCallback(
    (seconds: number) => {
      const buffer = bufferRef.current;
      if (!buffer) return;
      const target = Math.max(0, Math.min(buffer.duration, seconds));
      offsetRef.current = target;
      setPosition(target);
      if (playingRef.current) playFromRef.current(target);
    },
    [],
  );

  const stop = useCallback(() => {
    tokenRef.current += 1;
    detachSource();
    playingRef.current = false;
    bufferRef.current = null;
    offsetRef.current = 0;
    loadedIndexRef.current = -1;
    queueRef.current = [];
    indexRef.current = 0;
    setQueue([]);
    setIndex(0);
    setContext(null);
    setPlaying(false);
    setLoading(false);
    setPosition(0);
    setDuration(0);
  }, [detachSource]);

  // Update the playhead while music plays.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setPosition(readPosition());
    }, 200);
    return () => window.clearInterval(timer);
  }, [playing, readPosition]);

  // Release audio resources when the app unmounts.
  useEffect(
    () => () => {
      tokenRef.current += 1;
      detachSource();
      playingRef.current = false;
      void ctxRef.current?.close().catch(() => undefined);
      ctxRef.current = null;
    },
    [detachSource],
  );

  const currentTrack = queue[index] ?? null;

  return {
    queue,
    index,
    context,
    currentSongId: currentTrack?.songId ?? null,
    currentTitle: currentTrack?.title ?? '',
    playing,
    loading,
    position,
    duration,
    playSong,
    playPlaylist,
    toggle,
    next,
    previous,
    seek,
    stop,
  };
}
