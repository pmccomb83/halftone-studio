import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import {
  ArrowRight,
  FileArchive,
  FolderOpen,
  LibraryBig,
  ListMusic,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  Upload,
  Waves,
} from 'lucide-react';
import { formatDuration, formatRelativeTime } from '../lib/presets';
import { routePath } from '../lib/router';
import { PageHeaderActions } from './PageHeaderActions';
import { PageMenu } from './PageMenu';
import type { LibrarySong, Playlist } from '../types';
import type { PlayerContext } from '../lib/useMusicPlayer';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

type Props = {
  songs: LibrarySong[];
  playlists: Playlist[];
  loading: boolean;
  openingId: string | null;
  currentSongId: string | null;
  playerPlaying: boolean;
  playerLoading: boolean;
  playerContext: PlayerContext | null;
  onPlaySong: (song: LibrarySong) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onNewPlaylist: () => void;
  onEditPlaylist: (playlist: Playlist) => void;
  onDeletePlaylist: (id: string) => void;
  onOpenSong: (id: string) => void;
  onNewSong: () => void;
  onDeleteSong: (id: string) => void;
  onImportSong: (file: File) => void;
  onImportFolder: (files: File[]) => void;
  onOpenDownload: () => void;
  onOpenAbout: () => void;
  canInstall: boolean;
  onInstall: () => void;
  showDownload: boolean;
};

const EYEBROW =
  'inline-flex items-center gap-2 font-mono text-[9.5px] font-medium leading-tight tracking-[0.14em] uppercase text-muted-foreground';
const CTA =
  'h-auto rounded-md border border-transparent bg-gradient-to-b from-[#ff7a4d] to-[#ef5a32] text-[#1d0e08] shadow-none hover:from-[#ff8b60] hover:to-[#f26b45] hover:text-[#1d0e08] disabled:opacity-45';
const CONFIRM_BOX =
  'flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--ink-soft)]';
const DELETE_BTN =
  'h-8 rounded-full bg-destructive px-3 text-xs font-semibold text-[#fff7f0] hover:bg-[#b93f2b] hover:text-[#fff7f0]';
const CANCEL_BTN =
  'h-8 rounded-full border border-border bg-[#22262c] px-3 text-xs font-semibold text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#2b3038] hover:text-foreground';
const ICON_ROUND =
  'size-[38px] rounded-full border border-border bg-[#22262c] text-muted-foreground hover:border-[var(--line-strong)] hover:bg-[#2b3038] hover:text-foreground';
const MENU_ITEM_COLOR =
  'gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--ink-soft)] focus:bg-white/10 focus:text-foreground [&_svg]:size-3.5';

function isPlainClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

export function Library({
  songs,
  playlists,
  loading,
  openingId,
  currentSongId,
  playerPlaying,
  playerLoading,
  playerContext,
  onPlaySong,
  onPlayPlaylist,
  onNewPlaylist,
  onEditPlaylist,
  onDeletePlaylist,
  onOpenSong,
  onNewSong,
  onDeleteSong,
  onImportSong,
  onImportFolder,
  onOpenDownload,
  onOpenAbout,
  canInstall,
  onInstall,
  showDownload,
}: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [playlistConfirmId, setPlaylistConfirmId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const importFolderInputRef = useRef<HTMLInputElement>(null);
  const busy = openingId !== null;
  const importing = openingId === 'import';
  const newSongDisabled = busy || loading;
  const songIds = new Set(songs.map((song) => song.id));

  // Drop a pending delete prompt when its song or playlist leaves the list.
  useEffect(() => {
    if (confirmId && !songs.some((song) => song.id === confirmId)) setConfirmId(null);
  }, [songs, confirmId]);

  useEffect(() => {
    if (playlistConfirmId && !playlists.some((playlist) => playlist.id === playlistConfirmId)) {
      setPlaylistConfirmId(null);
    }
  }, [playlists, playlistConfirmId]);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-x-4 gap-y-2.5 px-4 pt-[calc(14px+env(safe-area-inset-top))] pb-3 min-[641px]:px-5 min-[701px]:pt-[calc(20px+env(safe-area-inset-top))] min-[701px]:pb-3.5 min-[761px]:px-7 min-[981px]:flex-nowrap min-[981px]:gap-x-[22px]">
          <PageMenu
            current="library"
            onOpenLibrary={() => undefined}
            onOpenAbout={onOpenAbout}
          />
          <div className="flex flex-none items-center gap-[11px] max-[430px]:gap-2">
            <img
              src="/icon.svg"
              alt=""
              width={42}
              height={42}
              className="block size-[42px] rounded-xl shadow-[0_7px_16px_-8px_rgba(28,27,24,0.6)] max-[430px]:size-9 max-[430px]:rounded-[10px]"
            />
            <span className="flex flex-col leading-none">
              <span className="font-serif text-[26px] font-semibold tracking-[-0.035em] text-foreground max-[430px]:text-[23px]">
                halftone
              </span>
              <span className="mt-1 pl-0.5 font-mono text-[8.5px] tracking-[0.25em] uppercase text-muted-foreground">
                studio
              </span>
            </span>
          </div>
          <span className="ml-1 inline-flex items-center gap-[7px] self-center border-l border-border pl-[18px] font-mono text-[9.5px] font-medium tracking-[0.16em] whitespace-nowrap text-muted-foreground uppercase max-[430px]:ml-0 max-[430px]:pl-3">
            <LibraryBig size={14} strokeWidth={1.9} aria-hidden="true" />
            Library
          </span>
          <PageHeaderActions
            canInstall={canInstall}
            onInstall={onInstall}
            showDownload={showDownload}
            onOpenDownload={onOpenDownload}
          />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-4 pb-2 min-[641px]:px-5 min-[761px]:px-7">
        <section
          className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5 rounded-[10px] border border-border bg-gradient-to-b from-[#1f2227] to-[#191b1f] px-[22px] py-5 max-[761px]:px-5 max-[761px]:py-5 max-[430px]:px-4 max-[430px]:py-[18px]"
          aria-labelledby="library-title"
        >
          <div className="min-w-0 max-w-[580px]">
            <span className={EYEBROW}>Song library</span>
            <h2
              className="mt-2.5 font-sans text-[clamp(26px,3vw,34px)] leading-none font-bold tracking-[-0.025em] text-[#fbf2e6]"
              id="library-title"
            >
              Your songs.
            </h2>
            <p className="mt-2.5 max-w-[470px] text-[13px] leading-[1.55] text-[rgba(247,239,228,0.62)]">
              Open any song in the Studio to record, edit, and master it. Play a song here, or
              build a playlist to hear your songs in a row. Every song stays on this device.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 max-[430px]:w-full">
            <input
              ref={importInputRef}
              type="file"
              className="sr-only"
              tabIndex={-1}
              accept=".zip,application/zip,application/x-zip-compressed"
              aria-hidden="true"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) onImportSong(file);
              }}
            />
            <input
              ref={importFolderInputRef}
              type="file"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              onChange={(event) => {
                const files = event.target.files ? Array.from(event.target.files) : [];
                event.target.value = '';
                if (files.length > 0) onImportFolder(files);
              }}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto rounded-md border-[var(--line-strong)] bg-transparent px-[18px] py-3 text-[13px] font-semibold text-foreground shadow-none hover:bg-[rgba(232,230,225,0.09)] hover:text-foreground data-[state=open]:bg-[rgba(232,230,225,0.09)] disabled:opacity-45 max-[430px]:w-full"
                  disabled={newSongDisabled}
                  title="Import a song ZIP or a folder of audio files"
                >
                  {importing ? (
                    <LoaderCircle className="size-[17px] animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="size-[17px]" strokeWidth={2.2} aria-hidden="true" />
                  )}
                  <span>{importing ? 'Importing…' : 'Import song'}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                sideOffset={6}
                className="min-w-[210px] rounded-lg border border-[var(--line-strong)] bg-[#1b1e23] p-1.5 text-[var(--ink-soft)] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.85)]"
              >
                <DropdownMenuItem
                  className={MENU_ITEM_COLOR}
                  onSelect={() => importInputRef.current?.click()}
                >
                  <FileArchive aria-hidden="true" />
                  <span>Song</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className={MENU_ITEM_COLOR}
                  onSelect={() => importFolderInputRef.current?.click()}
                >
                  <FolderOpen aria-hidden="true" />
                  <span>Audio folder</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              asChild
              variant="ghost"
              className={cn(CTA, 'px-[18px] py-3 text-[13px] font-semibold max-[430px]:w-full')}
            >
              <a
                href={routePath({ name: 'new' })}
                onClick={(event) => {
                  if (!isPlainClick(event)) return;
                  event.preventDefault();
                  if (newSongDisabled) return;
                  onNewSong();
                }}
                aria-disabled={newSongDisabled || undefined}
                title="Start a new song in the Studio"
              >
                <Plus className="size-[17px]" strokeWidth={2.2} aria-hidden="true" />
                <span>New song</span>
              </a>
            </Button>
          </div>
        </section>

        {loading ? (
          <div
            className="mt-4 flex items-center justify-center gap-[9px] rounded-[10px] border border-dashed border-[var(--line-strong)] px-5 py-[46px] text-[13px] text-muted-foreground"
            role="status"
          >
            <LoaderCircle className="animate-spin" aria-hidden="true" />
            <span>Loading your songs…</span>
          </div>
        ) : songs.length === 0 && playlists.length === 0 ? (
          <section className="mt-4 flex flex-col items-center rounded-[10px] border border-dashed border-[var(--line-strong)] bg-[#181a1e] px-6 pt-[46px] pb-11 text-center">
            <span
              className="mb-3.5 grid size-[60px] place-items-center rounded-[18px] bg-[rgba(242,92,51,0.12)] text-orange"
              aria-hidden="true"
            >
              <Waves size={26} strokeWidth={1.7} />
            </span>
            <h3 className="font-sans text-[25px] font-bold tracking-[-0.02em] text-foreground">
              No songs yet.
            </h3>
            <p className="mt-2 mb-[18px] max-w-[410px] text-[13px] leading-[1.55] text-muted-foreground">
              Start a new song, then record a take or import audio. Each song you make shows up
              here, ready for the Studio.
            </p>
            <Button
              asChild
              variant="ghost"
              className={cn(CTA, 'px-[18px] py-3 text-[13px] font-semibold', busy && 'pointer-events-none opacity-45')}
            >
              <a
                href={routePath({ name: 'new' })}
                onClick={(event) => {
                  if (!isPlainClick(event)) return;
                  event.preventDefault();
                  if (busy) return;
                  onNewSong();
                }}
                aria-disabled={busy || undefined}
              >
                <Plus className="size-[17px]" strokeWidth={2.2} aria-hidden="true" />
                <span>Create your first song</span>
              </a>
            </Button>
          </section>
        ) : (
          <>
            <section className="mt-[18px]" aria-labelledby="playlists-title">
              <div className="flex flex-wrap items-end justify-between gap-x-3.5 gap-y-2.5">
                <div>
                  <span className={EYEBROW}>Music player</span>
                  <h3
                    className="mt-1 font-sans text-xl font-bold tracking-[-0.02em] text-foreground"
                    id="playlists-title"
                  >
                    Playlists
                  </h3>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-md border-[var(--line-strong)] bg-[#22262c] px-[13px] text-xs font-semibold text-[var(--ink-soft)] hover:border-[rgba(242,107,69,0.5)] hover:bg-[#2b3038] hover:text-foreground disabled:opacity-45"
                  onClick={onNewPlaylist}
                  disabled={newSongDisabled}
                >
                  <Plus className="text-orange" strokeWidth={2.2} aria-hidden="true" />
                  <span>New playlist</span>
                </Button>
              </div>

              {playlists.length === 0 ? (
                <p className="mt-2.5 rounded-[10px] border border-dashed border-[var(--line-strong)] px-4 py-3.5 text-xs leading-normal text-muted-foreground">
                  Make a playlist to play a set of songs in a row. Use the play button on any
                  song to hear it by itself.
                </p>
              ) : (
                <ul className="mt-2.5 flex list-none flex-col gap-2 p-0" aria-label="Playlists">
                  {playlists.map((playlist) => {
                    const members = playlist.songIds.filter((id) => songIds.has(id));
                    const count = members.length;
                    const isCurrent =
                      playerContext?.kind === 'playlist' && playerContext.id === playlist.id;
                    const isPlaying = isCurrent && playerPlaying;
                    const isLoading = isCurrent && playerLoading;
                    const confirming = playlistConfirmId === playlist.id;
                    return (
                      <li
                        key={playlist.id}
                        className={cn(
                          'flex items-center gap-3 rounded-[10px] border bg-[#1c1f24] px-3.5 py-[11px] transition-colors hover:border-[var(--line-strong)] hover:bg-[#20242a] max-[760px]:flex-wrap max-[760px]:gap-y-2.5',
                          isCurrent ? 'border-[rgba(242,107,69,0.45)]' : 'border-border',
                        )}
                      >
                        <span
                          className="grid size-10 shrink-0 place-items-center rounded-lg bg-[rgba(242,107,69,0.14)] text-orange-bright shadow-[inset_0_0_0_1px_rgba(242,107,69,0.22)]"
                          aria-hidden="true"
                        >
                          <ListMusic size={18} strokeWidth={1.8} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <h4 className="m-0 truncate font-sans text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                            {playlist.name}
                          </h4>
                          <span className="font-mono text-[10px] tracking-[0.035em] text-muted-foreground">
                            {count} {count === 1 ? 'song' : 'songs'}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 max-[760px]:w-full max-[760px]:justify-end">
                          {confirming ? (
                            <div
                              className={cn(CONFIRM_BOX, 'max-[760px]:flex-1 max-[760px]:justify-end')}
                              role="group"
                              aria-label={`Delete ${playlist.name}`}
                            >
                              <span>Delete this playlist?</span>
                              <Button
                                type="button"
                                variant="ghost"
                                className={DELETE_BTN}
                                onClick={() => {
                                  setPlaylistConfirmId(null);
                                  onDeletePlaylist(playlist.id);
                                }}
                              >
                                Delete
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                className={CANCEL_BTN}
                                onClick={() => setPlaylistConfirmId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className={ICON_ROUND}
                                onClick={() => setPlaylistConfirmId(playlist.id)}
                                disabled={busy}
                                aria-label={`Delete playlist ${playlist.name}`}
                                title="Delete playlist"
                              >
                                <Trash2 strokeWidth={1.9} aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className={ICON_ROUND}
                                onClick={() => onEditPlaylist(playlist)}
                                disabled={busy}
                                aria-label={`Edit playlist ${playlist.name}`}
                                title="Edit playlist"
                              >
                                <Pencil strokeWidth={1.9} aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                className={cn(
                                  CTA,
                                  'h-[38px] rounded-md px-[13px] pl-[11px] text-[13px] font-semibold max-[760px]:h-10 max-[760px]:flex-1 max-[760px]:justify-center',
                                )}
                                onClick={() => onPlayPlaylist(playlist)}
                                disabled={busy || count === 0}
                                aria-label={`Play playlist ${playlist.name}`}
                                title={
                                  count === 0
                                    ? 'Add songs to this playlist first'
                                    : isPlaying
                                      ? 'Pause playlist'
                                      : 'Play playlist'
                                }
                              >
                                {isLoading ? (
                                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                                ) : isPlaying ? (
                                  <Pause aria-hidden="true" />
                                ) : (
                                  <Play aria-hidden="true" />
                                )}
                                <span>{isPlaying ? 'Pause' : 'Play'}</span>
                              </Button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {songs.length > 0 ? (
              <ul className="mt-4 flex list-none flex-col gap-2.5 p-0" aria-label="Saved songs">
                {songs.map((song) => {
                  const confirming = confirmId === song.id;
                  const opening = openingId === song.id;
                  const keyMeta = song.key ? `, ${song.key}` : '';
                  const isCurrent = currentSongId === song.id;
                  const isPlaying = isCurrent && playerPlaying;
                  const isLoading = isCurrent && playerLoading;
                  return (
                    <li
                      key={song.id}
                      className={cn(
                        'flex items-center gap-3.5 rounded-[10px] border bg-[#1c1f24] px-4 py-3.5 transition-colors hover:border-[var(--line-strong)] hover:bg-[#20242a] max-[640px]:flex-wrap max-[640px]:items-start max-[640px]:gap-x-3 max-[640px]:gap-y-2.5 max-[640px]:px-[13px] max-[640px]:pt-[13px] max-[640px]:pb-3',
                        opening && 'border-[rgba(242,107,69,0.4)]',
                        isCurrent
                          ? 'border-[rgba(242,107,69,0.45)]'
                          : !opening && 'border-border',
                      )}
                    >
                      <span
                        className="grid size-12 shrink-0 place-items-center rounded-lg max-[430px]:size-[42px] max-[430px]:rounded-xl"
                        aria-hidden="true"
                        style={
                          {
                            '--song-color': song.colors[0] ?? 'var(--orange)',
                            background:
                              'color-mix(in srgb, var(--song-color, var(--orange)) 18%, #1c1f24)',
                            color: 'var(--song-color, var(--orange))',
                          } as CSSProperties
                        }
                      >
                        <Waves size={20} strokeWidth={1.8} />
                      </span>

                      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
                        <h3 className="m-0 truncate font-sans text-[17px] font-semibold tracking-[-0.015em] text-foreground max-[430px]:text-[18px]">
                          <a
                            className={cn(
                              'text-inherit hover:underline hover:underline-offset-[3px]',
                              busy && 'pointer-events-none',
                            )}
                            href={routePath({ name: 'song', songId: song.id })}
                            onClick={(event) => {
                              if (!isPlainClick(event)) return;
                              event.preventDefault();
                              if (busy) return;
                              onOpenSong(song.id);
                            }}
                            aria-disabled={busy || undefined}
                          >
                            {song.title}
                          </a>
                        </h3>
                        <div
                          className="flex flex-wrap items-center gap-x-2 gap-y-[3px] font-mono text-[10px] tracking-[0.035em] text-muted-foreground max-[761px]:[&>span:first-child]:hidden max-[761px]:[&>span:first-child+span]:hidden"
                          aria-label={`${formatDuration(song.duration)} long${keyMeta}, ${formatRelativeTime(song.updatedAt)}`}
                        >
                          <span>{formatDuration(song.duration)}</span>
                          {song.hasNotes ? (
                            <>
                              <span
                                className="size-[3px] rounded-full bg-[var(--muted-2)]"
                                aria-hidden="true"
                              />
                              <span
                                className="inline-flex items-center gap-1 text-gold"
                                title="Has notes or lyrics"
                              >
                                <StickyNote size={11} strokeWidth={1.9} aria-hidden="true" />
                                Notes
                              </span>
                            </>
                          ) : null}
                          {song.key ? (
                            <>
                              <span
                                className="size-[3px] rounded-full bg-[var(--muted-2)]"
                                aria-hidden="true"
                              />
                              <span>{song.key}</span>
                            </>
                          ) : null}
                          <span
                            className="size-[3px] rounded-full bg-[var(--muted-2)]"
                            aria-hidden="true"
                          />
                          <span>{formatRelativeTime(song.updatedAt)}</span>
                        </div>
                        {song.colors.length > 0 ? (
                          <div className="mt-1 flex gap-1" aria-hidden="true">
                            {song.colors.slice(0, 8).map((color, index) => (
                              <span
                                key={`${color}-${index}`}
                                className="h-1 w-[15px] rounded-full opacity-90"
                                style={{ background: color }}
                              />
                            ))}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 max-[640px]:w-full max-[640px]:justify-end">
                        {confirming ? (
                          <div
                            className={cn(CONFIRM_BOX, 'max-[640px]:flex-1 max-[640px]:justify-end')}
                            role="group"
                            aria-label={`Delete ${song.title}`}
                          >
                            <span>Delete this song?</span>
                            <Button
                              type="button"
                              variant="ghost"
                              className={DELETE_BTN}
                              onClick={() => {
                                setConfirmId(null);
                                onDeleteSong(song.id);
                              }}
                            >
                              Delete
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              className={CANCEL_BTN}
                              onClick={() => setConfirmId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className={cn(
                                ICON_ROUND,
                                'max-[640px]:size-10',
                                isCurrent &&
                                  'border-[rgba(242,107,69,0.5)] bg-[rgba(242,107,69,0.18)] text-[#ffb59f] hover:border-[rgba(242,107,69,0.5)] hover:bg-[rgba(242,107,69,0.18)] hover:text-[#ffb59f]',
                              )}
                              onClick={() => onPlaySong(song)}
                              disabled={busy}
                              aria-label={
                                isPlaying ? `Pause ${song.title}` : `Play ${song.title}`
                              }
                              title={isPlaying ? 'Pause song' : 'Play song'}
                            >
                              {isLoading ? (
                                <LoaderCircle className="animate-spin" aria-hidden="true" />
                              ) : isPlaying ? (
                                <Pause strokeWidth={2} aria-hidden="true" />
                              ) : (
                                <Play strokeWidth={2} aria-hidden="true" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="size-[38px] rounded-full border border-border bg-[#22262c] text-muted-foreground hover:border-[rgba(224,90,68,0.4)] hover:bg-[rgba(224,90,68,0.16)] hover:text-[#ff9c8a] max-[640px]:size-10"
                              onClick={() => setConfirmId(song.id)}
                              disabled={busy}
                              aria-label={`Delete ${song.title}`}
                              title="Delete song"
                            >
                              <Trash2 strokeWidth={1.9} aria-hidden="true" />
                            </Button>
                            <Button
                              asChild
                              variant="ghost"
                              className={cn(
                                CTA,
                                'h-[38px] rounded-md px-[13px] pl-3 text-[13px] font-semibold max-[640px]:h-10 max-[640px]:flex-1 max-[640px]:justify-center',
                                busy && 'pointer-events-none opacity-45',
                              )}
                            >
                              <a
                                href={routePath({ name: 'song', songId: song.id })}
                                onClick={(event) => {
                                  if (!isPlainClick(event)) return;
                                  event.preventDefault();
                                  if (busy) return;
                                  onOpenSong(song.id);
                                }}
                                aria-disabled={busy || undefined}
                                aria-label={`Open ${song.title} in the Studio`}
                              >
                                {opening ? (
                                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                                ) : (
                                  <SlidersHorizontal
                                    className="size-[15px]"
                                    strokeWidth={1.9}
                                    aria-hidden="true"
                                  />
                                )}
                                <span>Studio</span>
                                <ArrowRight
                                  className="size-[14px]"
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                              </a>
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </>
        )}
      </main>
    </>
  );
}
