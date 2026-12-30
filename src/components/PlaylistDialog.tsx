import { useEffect, useRef, useState } from 'react';
import { Check, ListMusic, X } from 'lucide-react';
import { formatDuration } from '../lib/presets';
import { MAX_PLAYLIST_NAME } from '../lib/playlists';
import type { LibrarySong, Playlist } from '../types';

type Props = {
  playlist: Playlist;
  songs: LibrarySong[];
  onSave: (playlist: Playlist) => void;
  onCancel: () => void;
};

/** Create or edit a playlist: name it and pick the songs in it. */
export function PlaylistDialog({ playlist, songs, onSave, onCancel }: Props) {
  const dialogRef = useRef<HTMLFormElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(playlist.name);
  const [songIds, setSongIds] = useState<string[]>(
    playlist.songIds.filter((id) => songs.some((song) => song.id === id)),
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    dialogRef.current?.focus();
    nameRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onCancel]);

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
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        className="export-modal playlist-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlist-dialog-title"
        tabIndex={-1}
        ref={dialogRef}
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
        <button type="button" className="modal-close" onClick={onCancel} aria-label="Close playlist">
          <X size={18} />
        </button>

        <div className="export-heading">
          <div className="export-badge version-badge" aria-hidden="true">
            <ListMusic size={24} strokeWidth={1.8} />
          </div>
          <div>
            <span className="eyebrow">{playlist.name ? 'Edit playlist' : 'New playlist'}</span>
            <h2 id="playlist-dialog-title">Playlist</h2>
          </div>
        </div>

        <p className="export-copy">
          Give the playlist a name and pick the songs in it. The player plays them in the order
          you add them.
        </p>

        <label className="save-comment-field">
          <span>Playlist name</span>
          <input
            ref={nameRef}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={MAX_PLAYLIST_NAME}
            placeholder="For example: Late night demos"
            spellCheck={false}
          />
        </label>

        <div className="playlist-picker">
          <div className="playlist-picker-head">
            <span>Songs</span>
            <span>
              {songIds.length} of {songs.length} selected
            </span>
          </div>
          {songs.length === 0 ? (
            <p className="playlist-picker-empty">No songs in the library yet.</p>
          ) : (
            <ul className="playlist-picker-list">
              {songs.map((song) => {
                const checked = songIds.includes(song.id);
                return (
                  <li key={song.id}>
                    <label className={`playlist-pick${checked ? ' is-checked' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSong(song.id)}
                      />
                      <span className="playlist-pick-box" aria-hidden="true">
                        {checked ? <Check size={13} strokeWidth={2.6} /> : null}
                      </span>
                      <span className="playlist-pick-title">{song.title}</span>
                      <span className="playlist-pick-meta">
                        {song.trackCount} {song.trackCount === 1 ? 'track' : 'tracks'} ·{' '}
                        {formatDuration(song.duration)}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="export-footer">
          <span className="version-note">
            {songIds.length === 0
              ? 'Pick at least one song to play the playlist.'
              : `${songIds.length} ${songIds.length === 1 ? 'song' : 'songs'} in this playlist.`}
          </span>
          <div className="export-buttons">
            <button type="button" className="ghost-btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="export-submit" disabled={!canSave}>
              <ListMusic size={15} aria-hidden="true" />
              <span>Save playlist</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
