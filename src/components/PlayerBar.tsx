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
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';

type Props = {
  player: MusicPlayer;
};

const secondaryButton =
  'size-[34px] rounded-md border border-border bg-card text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#2b3038] hover:text-foreground';

/** Fixed music player bar at the bottom of the library pages. */
export function PlayerBar({ player }: Props) {
  const { queue, index, currentTitle, playing, loading, position, duration } = player;
  if (queue.length === 0) return null;
  const hasPrevious = index > 0;
  const hasNext = index < queue.length - 1;
  const shownPosition = Math.min(position, duration || 0);

  return (
    <div
      className="fixed bottom-[calc(14px+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-[min(960px,calc(100%-28px))] -translate-x-1/2 flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-[var(--line-strong)] bg-[linear-gradient(180deg,#23272d,#1b1e23)] py-2.5 pr-3 pl-3.5 text-foreground shadow-[0_24px_50px_-20px_rgba(0,0,0,0.9)] animate-in fade-in slide-in-from-bottom-2 duration-200 max-[760px]:gap-x-3 max-[760px]:pl-3"
      role="region"
      aria-label="Music player"
    >
      <div className="flex min-w-0 flex-[1_1_200px] items-center gap-2.5 max-[760px]:order-1 max-[760px]:flex-[1_1_auto]">
        <span
          className="grid size-[38px] flex-none place-items-center rounded-lg bg-[rgba(242,107,69,0.14)] text-orange-bright shadow-[inset_0_0_0_1px_rgba(242,107,69,0.22)]"
          aria-hidden="true"
        >
          {loading ? (
            <LoaderCircle size={18} className="animate-spin" />
          ) : (
            <Waves size={18} strokeWidth={1.8} />
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13.5px] font-semibold text-foreground" title={currentTitle}>
            {loading ? 'Rendering song…' : currentTitle}
          </span>
          <span className="font-mono text-[9.5px] tracking-[0.04em] text-muted-foreground uppercase">
            {queue.length > 1 ? `Song ${index + 1} of ${queue.length}` : 'Single song'}
          </span>
        </span>
      </div>

      <div className="flex flex-none items-center gap-1.5 max-[760px]:order-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={secondaryButton}
          onClick={player.previous}
          disabled={!hasPrevious && !duration}
          aria-label="Previous song"
          title="Previous song"
        >
          <SkipBack size={17} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-10 rounded-md border border-transparent bg-[linear-gradient(180deg,#ff7a4d,#ef5a32)] text-[#1d0e08] hover:border-transparent hover:bg-[linear-gradient(180deg,#ff8b60,#f26b45)] hover:text-[#1d0e08]"
          onClick={player.toggle}
          disabled={loading}
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause' : 'Play'}
        >
          {loading ? (
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          ) : playing ? (
            <Pause size={18} aria-hidden="true" />
          ) : (
            <Play size={18} aria-hidden="true" />
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={secondaryButton}
          onClick={player.next}
          disabled={!hasNext}
          aria-label="Next song"
          title="Next song"
        >
          <SkipForward size={17} aria-hidden="true" />
        </Button>
      </div>

      <div className="flex min-w-0 flex-[2_1_240px] items-center gap-[9px] max-[760px]:order-4 max-[760px]:flex-[1_1_100%]">
        <span className="flex-none min-w-[34px] text-center font-mono text-[10px] text-muted-foreground">
          {formatDuration(shownPosition)}
        </span>
        <Slider
          min={0}
          max={Math.max(1, duration)}
          step={0.1}
          value={[shownPosition]}
          onValueChange={([next]) => player.seek(next)}
          disabled={!duration || loading}
          aria-label="Seek in song"
          className="flex-1 **:data-[slot=slider-track]:h-1 **:data-[slot=slider-track]:bg-[var(--line-strong)] **:data-[slot=slider-range]:bg-orange **:data-[slot=slider-thumb]:size-3 **:data-[slot=slider-thumb]:border-orange **:data-[slot=slider-thumb]:bg-orange"
        />
        <span className="flex-none min-w-[34px] text-center font-mono text-[10px] text-muted-foreground">
          {formatDuration(duration)}
        </span>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn(secondaryButton, 'flex-none max-[760px]:order-2')}
        onClick={player.stop}
        aria-label="Stop player and close"
        title="Close player"
      >
        <X size={17} aria-hidden="true" />
      </Button>
    </div>
  );
}
