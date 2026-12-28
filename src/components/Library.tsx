import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import {
  ArrowRight,
  Download,
  LibraryBig,
  LoaderCircle,
  Plus,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  StickyNote,
  Trash2,
  Upload,
  Waves,
} from 'lucide-react';
import { REPO_URL } from '../lib/downloads';
import { formatDuration, formatRelativeTime } from '../lib/presets';
import { routePath } from '../lib/router';
import type { LibrarySong } from '../types';

type Props = {
  songs: LibrarySong[];
  loading: boolean;
  openingId: string | null;
  onOpenSong: (id: string) => void;
  onNewSong: () => void;
  onDeleteSong: (id: string) => void;
  onImportSong: (file: File) => void;
  onOpenDownload: () => void;
  onOpenChangelog: () => void;
  canInstall: boolean;
  onInstall: () => void;
  showDownload: boolean;
};

function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

function isPlainClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" width={17} height={17} fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function Library({
  songs,
  loading,
  openingId,
  onOpenSong,
  onNewSong,
  onDeleteSong,
  onImportSong,
  onOpenDownload,
  onOpenChangelog,
  canInstall,
  onInstall,
  showDownload,
}: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const busy = openingId !== null;
  const importing = openingId === 'import';
  const newSongDisabled = busy || loading;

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
        <div className="library-header-actions">
          {canInstall ? (
            <button
              type="button"
              className="install-btn"
              onClick={onInstall}
              aria-label="Install app"
              title="Install app"
            >
              <Smartphone size={16} strokeWidth={1.8} aria-hidden="true" />
              <span className="install-label">Install app</span>
            </button>
          ) : null}
          <div className="library-header-links">
            {showDownload ? (
              <a
                className="library-link library-download-link"
                href={routePath({ name: 'download' })}
                onClick={(event) => {
                  if (!isPlainClick(event)) return;
                  event.preventDefault();
                  onOpenDownload();
                }}
                title="Download the desktop app"
              >
                <Download size={15} strokeWidth={1.9} aria-hidden="true" />
                <span>Download desktop app</span>
              </a>
            ) : null}
            <a
              className="library-link library-changelog-link"
              href={routePath({ name: 'changelog' })}
              onClick={(event) => {
                if (!isPlainClick(event)) return;
                event.preventDefault();
                onOpenChangelog();
              }}
              title="See what is new in Halftone Studio"
            >
              <Sparkles size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>Changelog</span>
            </a>
          </div>
        </div>
        <a
          className="library-link library-github-link"
          href={REPO_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="View the Halftone Studio source code on GitHub"
          title="View the Halftone Studio source code on GitHub"
        >
          <GitHubIcon />
        </a>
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
        )}

        <footer className="app-foot">
          <span>Private by design — songs stay on this device.</span>
          <span className="app-foot-note">Halftone Studio · built for headphones and honest takes</span>
          <span className="app-foot-version" title={`Version ${__APP_VERSION__}`}>
            v{__APP_VERSION__}
          </span>
        </footer>
      </main>
    </>
  );
}
