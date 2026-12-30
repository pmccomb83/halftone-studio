import {
  LoaderCircle,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Waves,
  X,
} from 'lucide-react';
import { formatDuration } from '../lib/presets';
import type { MusicPlayer } from '../lib/useMusicPlayer';

type Props = {
  player: MusicPlayer;
};

/** Fixed music player bar at the bottom of the library pages. */
export function PlayerBar({ player }: Props) {
  const { queue, index, currentTitle, playing, loading, position, duration } = player;
  if (queue.length === 0) return null;
  const hasPrevious = index > 0;
  const hasNext = index < queue.length - 1;
  const shownPosition = Math.min(position, duration || 0);

  return (
    <div className="player-bar" role="region" aria-label="Music player">
      <div className="player-track">
        <span className="player-art" aria-hidden="true">
          {loading ? (
            <LoaderCircle size={18} className="spin" />
          ) : (
            <Waves size={18} strokeWidth={1.8} />
          )}
        </span>
        <span className="player-text">
          <span className="player-title" title={currentTitle}>
            {loading ? 'Rendering song…' : currentTitle}
          </span>
          <span className="player-count">
            {queue.length > 1 ? `Song ${index + 1} of ${queue.length}` : 'Single song'}
          </span>
        </span>
      </div>

      <div className="player-controls">
        <button
          type="button"
          className="player-btn"
          onClick={player.previous}
          disabled={!hasPrevious && !duration}
          aria-label="Previous song"
          title="Previous song"
        >
          <SkipBack size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="player-btn player-btn-main"
          onClick={player.toggle}
          disabled={loading}
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause' : 'Play'}
        >
          {loading ? (
            <LoaderCircle size={18} className="spin" aria-hidden="true" />
          ) : playing ? (
            <Pause size={18} aria-hidden="true" />
          ) : (
            <Play size={18} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="player-btn"
          onClick={player.next}
          disabled={!hasNext}
          aria-label="Next song"
          title="Next song"
        >
          <SkipForward size={17} aria-hidden="true" />
        </button>
      </div>

      <div className="player-progress">
        <span className="player-time">{formatDuration(shownPosition)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.1}
          value={shownPosition}
          onChange={(event) => player.seek(Number(event.target.value))}
          disabled={!duration || loading}
          aria-label="Seek in song"
        />
        <span className="player-time">{formatDuration(duration)}</span>
      </div>

      <button
        type="button"
        className="player-btn player-close"
        onClick={player.stop}
        aria-label="Stop player and close"
        title="Close player"
      >
        <X size={17} aria-hidden="true" />
      </button>
    </div>
  );
}
