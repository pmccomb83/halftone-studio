import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  LibraryBig,
  LoaderCircle,
  Plus,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  Waves,
} from 'lucide-react';
import { formatDuration, formatRelativeTime } from '../lib/presets';
import type { LibrarySong } from '../types';

type Props = {
  songs: LibrarySong[];
  loading: boolean;
  openingId: string | null;
  onOpenSong: (id: string) => void;
  onNewSong: () => void;
  onDeleteSong: (id: string) => void;
};

function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

export function Library({ songs, loading, openingId, onOpenSong, onNewSong, onDeleteSong }: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const busy = openingId !== null;

  // Drop a pending delete prompt when its song leaves the list.
  useEffect(() => {
    if (confirmId && !songs.some((song) => song.id === confirmId)) setConfirmId(null);
  }, [songs, confirmId]);

  return (
    <>
      <header className="topbar shell">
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
      </header>

      <main className="shell library-page">
        <section className="library-hero" aria-labelledby="library-title">
          <div className="library-hero-copy">
            <span className="eyebrow">Song library</span>
            <h2 className="library-title" id="library-title">
              Your songs.
            </h2>
            <p className="library-copy">
              Open any song in the Studio to record, edit, and master it. Every song stays on this
              device.
            </p>
          </div>
          <button
            type="button"
            className="library-new"
            onClick={onNewSong}
            disabled={busy || loading}
            title="Start a new song in the Studio"
          >
            <Plus size={17} strokeWidth={2.2} aria-hidden="true" />
            <span>New song</span>
          </button>
        </section>

        {loading ? (
          <div className="library-state" role="status">
            <LoaderCircle size={19} className="spin" aria-hidden="true" />
            <span>Loading your songs…</span>
          </div>
        ) : songs.length === 0 ? (
          <section className="library-empty">
            <span className="library-empty-icon" aria-hidden="true">
              <Waves size={26} strokeWidth={1.7} />
            </span>
            <h3>No songs yet.</h3>
            <p>
              Start a new song, then record a take or import audio. Each song you make shows up
              here, ready for the Studio.
            </p>
            <button
              type="button"
              className="library-new library-new-solid"
              onClick={onNewSong}
              disabled={busy}
            >
              <Plus size={17} strokeWidth={2.2} aria-hidden="true" />
              <span>Create your first song</span>
            </button>
          </section>
        ) : (
          <ul className="song-list" aria-label="Saved songs">
            {songs.map((song) => {
              const confirming = confirmId === song.id;
              const opening = openingId === song.id;
              const keyMeta = song.key ? `, ${song.key}` : '';
              return (
                <li key={song.id} className={`song-card${opening ? ' is-opening' : ''}`}>
                  <span
                    className="song-art"
                    aria-hidden="true"
                    style={{ '--song-color': song.colors[0] ?? 'var(--orange)' } as CSSProperties}
                  >
                    <Waves size={20} strokeWidth={1.8} />
                  </span>

                  <div className="song-info">
                    <h3 className="song-title">{song.title}</h3>
                    <div
                      className="song-meta"
                      aria-label={`${plural(song.trackCount, 'track')}, ${plural(song.clipCount, 'clip')}, ${formatDuration(song.duration)} long${keyMeta}, ${formatRelativeTime(song.updatedAt)}`}
                    >
                      <span>{plural(song.trackCount, 'track')}</span>
                      <span className="dot-sep" aria-hidden="true" />
                      <span>{plural(song.clipCount, 'clip')}</span>
                      <span className="dot-sep" aria-hidden="true" />
                      <span>{formatDuration(song.duration)}</span>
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
                          className="song-delete"
                          onClick={() => setConfirmId(song.id)}
                          disabled={busy}
                          aria-label={`Delete ${song.title}`}
                          title="Delete song"
                        >
                          <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="song-studio"
                          onClick={() => onOpenSong(song.id)}
                          disabled={busy}
                          aria-label={`Open ${song.title} in the Studio`}
                        >
                          {opening ? (
                            <LoaderCircle size={15} className="spin" aria-hidden="true" />
                          ) : (
                            <SlidersHorizontal size={15} strokeWidth={1.9} aria-hidden="true" />
                          )}
                          <span>Studio</span>
                          <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <footer className="app-foot">
          <span>Private by design — songs stay on this device.</span>
          <span className="app-foot-note">Halftone Studio · built for headphones and honest takes</span>
        </footer>
      </main>
    </>
  );
}
