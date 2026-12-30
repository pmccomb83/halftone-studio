import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import {
  ArrowRight,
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
  onOpenDownload: () => void;
  onOpenAbout: () => void;
  canInstall: boolean;
  onInstall: () => void;
  showDownload: boolean;
};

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
  onOpenDownload,
  onOpenAbout,
  canInstall,
  onInstall,
  showDownload,
}: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [playlistConfirmId, setPlaylistConfirmId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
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
      <header className="topbar shell">
        <PageMenu
          current="library"
          onOpenLibrary={() => undefined}
          onOpenAbout={onOpenAbout}
        />
        <div className="brand">
          <img src="/icon.svg" alt="" width={42} height={42} className="brand-mark" />
          <span className="brand-text">
            <span className="brand-name">halftone</span>
            <span className="brand-tag">studio</span>
          </span>
        </div>
        <span className="library-crumb">
          <LibraryBig size={14} strokeWidth={1.9} aria-hidden="true" />
          Library
        </span>
        <PageHeaderActions
          canInstall={canInstall}
          onInstall={onInstall}
          showDownload={showDownload}
          onOpenDownload={onOpenDownload}
        />
      </header>

      <main className="shell library-page">
        <section className="library-hero" aria-labelledby="library-title">
          <div className="library-hero-copy">
            <span className="eyebrow">Song library</span>
            <h2 className="library-title" id="library-title">
              Your songs.
            </h2>
            <p className="library-copy">
              Open any song in the Studio to record, edit, and master it. Play a song here, or
              build a playlist to hear your songs in a row. Every song stays on this device.
            </p>
          </div>
          <div className="library-actions">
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
            <button
              type="button"
              className="library-new library-new-ghost"
              onClick={() => importInputRef.current?.click()}
              disabled={newSongDisabled}
              title="Import a song ZIP exported from Halftone Studio"
            >
              {importing ? (
                <LoaderCircle size={17} className="spin" aria-hidden="true" />
              ) : (
                <Upload size={17} strokeWidth={2.2} aria-hidden="true" />
              )}
              <span>{importing ? 'Importing…' : 'Import song'}</span>
            </button>
            <a
              className="library-new"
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
              <Plus size={17} strokeWidth={2.2} aria-hidden="true" />
              <span>New song</span>
            </a>
          </div>
        </section>

        {loading ? (
          <div className="library-state" role="status">
            <LoaderCircle size={19} className="spin" aria-hidden="true" />
            <span>Loading your songs…</span>
          </div>
        ) : songs.length === 0 && playlists.length === 0 ? (
          <section className="library-empty">
            <span className="library-empty-icon" aria-hidden="true">
              <Waves size={26} strokeWidth={1.7} />
            </span>
            <h3>No songs yet.</h3>
            <p>
              Start a new song, then record a take or import audio. Each song you make shows up
              here, ready for the Studio.
            </p>
            <a
              className="library-new library-new-solid"
              href={routePath({ name: 'new' })}
              onClick={(event) => {
                if (!isPlainClick(event)) return;
                event.preventDefault();
                if (busy) return;
                onNewSong();
              }}
              aria-disabled={busy || undefined}
            >
              <Plus size={17} strokeWidth={2.2} aria-hidden="true" />
              <span>Create your first song</span>
            </a>
          </section>
        ) : (
          <>
            <section className="playlist-section" aria-labelledby="playlists-title">
              <div className="playlist-head">
                <div>
                  <span className="eyebrow">Music player</span>
                  <h3 id="playlists-title">Playlists</h3>
                </div>
                <button
                  type="button"
                  className="playlist-new"
                  onClick={onNewPlaylist}
                  disabled={newSongDisabled}
                >
                  <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
                  <span>New playlist</span>
                </button>
              </div>

              {playlists.length === 0 ? (
                <p className="playlist-empty">
                  Make a playlist to play a set of songs in a row. Use the play button on any
                  song to hear it by itself.
                </p>
              ) : (
                <ul className="playlist-list" aria-label="Playlists">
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
                        className={`playlist-card${isCurrent ? ' is-current' : ''}`}
                      >
                        <span className="playlist-art" aria-hidden="true">
                          <ListMusic size={18} strokeWidth={1.8} />
                        </span>
                        <div className="playlist-info">
                          <h4 className="playlist-name">{playlist.name}</h4>
                          <span className="playlist-meta">
                            {count} {count === 1 ? 'song' : 'songs'}
                          </span>
                        </div>
                        <div className="song-actions playlist-actions">
                          {confirming ? (
                            <div
                              className="song-confirm"
                              role="group"
                              aria-label={`Delete ${playlist.name}`}
                            >
                              <span>Delete this playlist?</span>
                              <button
                                type="button"
                                className="song-btn song-btn-danger"
                                onClick={() => {
                                  setPlaylistConfirmId(null);
                                  onDeletePlaylist(playlist.id);
                                }}
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                className="song-btn song-btn-ghost"
                                onClick={() => setPlaylistConfirmId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="song-delete"
                                onClick={() => setPlaylistConfirmId(playlist.id)}
                                disabled={busy}
                                aria-label={`Delete playlist ${playlist.name}`}
                                title="Delete playlist"
                              >
                                <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="song-delete"
                                onClick={() => onEditPlaylist(playlist)}
                                disabled={busy}
                                aria-label={`Edit playlist ${playlist.name}`}
                                title="Edit playlist"
                              >
                                <Pencil size={15} strokeWidth={1.9} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="playlist-play"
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
                                  <LoaderCircle size={15} className="spin" aria-hidden="true" />
                                ) : isPlaying ? (
                                  <Pause size={15} aria-hidden="true" />
                                ) : (
                                  <Play size={15} aria-hidden="true" />
                                )}
                                <span>{isPlaying ? 'Pause' : 'Play'}</span>
                              </button>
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
              <ul className="song-list" aria-label="Saved songs">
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
                      className={`song-card${opening ? ' is-opening' : ''}${isCurrent ? ' is-playing' : ''}`}
                    >
                      <span
                        className="song-art"
                        aria-hidden="true"
                        style={{ '--song-color': song.colors[0] ?? 'var(--orange)' } as CSSProperties}
                      >
                        <Waves size={20} strokeWidth={1.8} />
                      </span>

                      <div className="song-info">
                        <h3 className="song-title">
                          <a
                            className="song-title-link"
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
                          className="song-meta"
                          aria-label={`${formatDuration(song.duration)} long${keyMeta}, ${formatRelativeTime(song.updatedAt)}`}
                        >
                          <span className="song-length">{formatDuration(song.duration)}</span>
                          {song.hasNotes ? (
                            <>
                              <span className="dot-sep" aria-hidden="true" />
                              <span className="song-notes-tag" title="Has notes or lyrics">
                                <StickyNote size={11} strokeWidth={1.9} aria-hidden="true" />
                                Notes
                              </span>
                            </>
                          ) : null}
                          {song.key ? (
                            <>
                              <span className="dot-sep" aria-hidden="true" />
                              <span>{song.key}</span>
                            </>
                          ) : null}
                          <span className="dot-sep" aria-hidden="true" />
                          <span className="song-edited">{formatRelativeTime(song.updatedAt)}</span>
                        </div>
                        {song.colors.length > 0 ? (
                          <div className="song-swatches" aria-hidden="true">
                            {song.colors.slice(0, 8).map((color, index) => (
                              <span key={`${color}-${index}`} style={{ background: color }} />
                            ))}
                          </div>
                        ) : null}
                      </div>

                      <div className="song-actions">
                        {confirming ? (
                          <div className="song-confirm" role="group" aria-label={`Delete ${song.title}`}>
                            <span>Delete this song?</span>
                            <button
                              type="button"
                              className="song-btn song-btn-danger"
                              onClick={() => {
                                setConfirmId(null);
                                onDeleteSong(song.id);
                              }}
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              className="song-btn song-btn-ghost"
                              onClick={() => setConfirmId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={`song-delete song-play${isCurrent ? ' is-current' : ''}`}
                              onClick={() => onPlaySong(song)}
                              disabled={busy}
                              aria-label={
                                isPlaying ? `Pause ${song.title}` : `Play ${song.title}`
                              }
                              title={isPlaying ? 'Pause song' : 'Play song'}
                            >
                              {isLoading ? (
                                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                              ) : isPlaying ? (
                                <Pause size={15} strokeWidth={2} aria-hidden="true" />
                              ) : (
                                <Play size={15} strokeWidth={2} aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              className="song-delete"
                              onClick={() => setConfirmId(song.id)}
                              disabled={busy}
                              aria-label={`Delete ${song.title}`}
                              title="Delete song"
                            >
                              <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                            </button>
                            <a
                              className="song-studio"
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
                                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                              ) : (
                                <SlidersHorizontal size={15} strokeWidth={1.9} aria-hidden="true" />
                              )}
                              <span>Studio</span>
                              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                            </a>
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
