import { useRef, useState } from 'react';
import { ListMusic } from 'lucide-react';
import { formatDuration } from '../lib/presets';
import { MAX_PLAYLIST_NAME } from '../lib/playlists';
import type { LibrarySong, Playlist } from '../types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Props = {
  playlist: Playlist;
  songs: LibrarySong[];
  onSave: (playlist: Playlist) => void;
  onCancel: () => void;
};

/** Create or edit a playlist: name it and pick the songs in it. */
export function PlaylistDialog({ playlist, songs, onSave, onCancel }: Props) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(playlist.name);
  const [songIds, setSongIds] = useState<string[]>(
    playlist.songIds.filter((id) => songs.some((song) => song.id === id)),
  );

  const toggleSong = (songId: string) => {
    setSongIds((previous) =>
      previous.includes(songId)
        ? previous.filter((id) => id !== songId)
        : [...previous, songId],
    );
  };

  const trimmed = name.trim();
  const canSave = trimmed.length > 0;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent
        className="max-h-[calc(100svh-44px)] w-[min(600px,100%)] gap-0 overflow-y-auto rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] p-5 pb-[17px] text-foreground shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:max-w-[600px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nameRef.current?.focus();
        }}
      >
        <form
          className="grid gap-0"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSave) return;
            onSave({
              ...playlist,
              name: trimmed.slice(0, MAX_PLAYLIST_NAME),
              songIds,
              updatedAt: Date.now(),
            });
          }}
        >
          <DialogHeader className="flex-row items-center gap-3.5 pr-8">
            <div
              className="grid size-[54px] flex-none place-items-center rounded-lg border border-border bg-[#23262c] text-[#ffb193]"
              aria-hidden="true"
            >
              <ListMusic size={24} strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <span className="font-mono text-[9.5px] font-medium leading-tight tracking-[0.14em] uppercase text-muted-foreground">
                {playlist.name ? 'Edit playlist' : 'New playlist'}
              </span>
              <DialogTitle className="mt-1 font-sans text-2xl leading-none font-bold tracking-[-0.025em] text-foreground">
                Playlist
              </DialogTitle>
            </div>
          </DialogHeader>

          <DialogDescription className="mt-4 max-w-[500px] text-[13px] leading-[1.55] text-muted-foreground">
            Give the playlist a name and pick the songs in it. The player plays them in the order
            you add them.
          </DialogDescription>

          <Label
            htmlFor="playlist-name-field"
            className="mt-3.5 font-mono text-[9.5px] font-medium tracking-[0.06em] uppercase text-muted-foreground"
          >
            Playlist name
          </Label>
          <Input
            id="playlist-name-field"
            ref={nameRef}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={MAX_PLAYLIST_NAME}
            placeholder="For example: Late night demos"
            spellCheck={false}
            className="mt-1.5 h-[38px] w-full rounded-md border border-border bg-[#16181c] px-[11px] text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:border-[rgba(242,107,69,0.6)] focus-visible:ring-[3px] focus-visible:ring-[rgba(242,107,69,0.14)] focus-visible:ring-offset-0"
          />

          <div className="mt-3.5">
            <div className="flex items-center justify-between gap-2.5 font-mono text-[9.5px] tracking-[0.06em] uppercase text-muted-foreground">
              <span>Songs</span>
              <span>
                {songIds.length} of {songs.length} selected
              </span>
            </div>
            {songs.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-muted-foreground">
                No songs in the library yet.
              </p>
            ) : (
              <ul className="mt-2 flex max-h-[260px] list-none flex-col gap-1.5 overflow-y-auto p-0">
                {songs.map((song) => {
                  const checked = songIds.includes(song.id);
                  const boxId = `playlist-song-${song.id}`;
                  return (
                    <li key={song.id}>
                      <div
                        className={cn(
                          'flex items-center gap-2.5 rounded-md border px-2.5 py-2 transition-colors',
                          checked
                            ? 'border-[rgba(242,107,69,0.5)] bg-[rgba(242,107,69,0.1)]'
                            : 'border-border bg-[#16181c] hover:border-[var(--line-strong)]',
                        )}
                      >
                        <Checkbox
                          id={boxId}
                          checked={checked}
                          onCheckedChange={() => toggleSong(song.id)}
                          className="size-[18px] rounded border-[var(--line-strong)] bg-[#1b1e23] data-[state=checked]:border-transparent data-[state=checked]:bg-gradient-to-b data-[state=checked]:from-[#ff7a4d] data-[state=checked]:to-[#ef5a32] data-[state=checked]:text-[#1d0e08]"
                        />
                        <Label
                          htmlFor={boxId}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 font-normal"
                        >
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                            {song.title}
                          </span>
                          <span className="shrink-0 font-mono text-[9.5px] text-muted-foreground">
                            {song.trackCount} {song.trackCount === 1 ? 'track' : 'tracks'} ·{' '}
                            {formatDuration(song.duration)}
                          </span>
                        </Label>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <DialogFooter className="mt-4 flex-row flex-wrap items-center justify-between gap-3 sm:justify-between">
            <span className="flex-1 text-xs text-muted-foreground">
              {songIds.length === 0
                ? 'Pick at least one song to play the playlist.'
                : `${songIds.length} ${songIds.length === 1 ? 'song' : 'songs'} in this playlist.`}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                className="h-auto rounded-md px-3.5 py-2.5 text-[13px] font-semibold text-muted-foreground hover:bg-white/10 hover:text-foreground"
                onClick={onCancel}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="ghost"
                disabled={!canSave}
                className="h-auto rounded-md border border-transparent bg-gradient-to-b from-[#ff7447] to-[#ef5229] px-[18px] py-[11px] text-[13px] font-bold text-[#200e07] shadow-[0_12px_22px_-12px_rgba(242,92,51,0.8)] hover:bg-transparent hover:from-[#ff7447] hover:to-[#ef5229] hover:text-[#200e07] hover:brightness-105 disabled:opacity-70"
              >
                <ListMusic className="size-[15px]" aria-hidden="true" />
                <span>Save playlist</span>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
