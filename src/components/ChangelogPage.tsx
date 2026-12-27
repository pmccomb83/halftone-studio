import type { MouseEvent } from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { CHANGELOG } from '../lib/changelog';
import { RELEASES_URL } from '../lib/downloads';
import { routePath } from '../lib/router';

type Props = {
  onBackToLibrary: () => void;
};

function isPlainClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function ChangelogPage({ onBackToLibrary }: Props) {
  const latest = CHANGELOG[0];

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
        <a
          className="library-link"
          href={routePath({ name: 'library' })}
          onClick={(event) => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            onBackToLibrary();
          }}
          aria-label="Back to song library"
          title="Back to song library"
        >
          <ArrowLeft size={15} strokeWidth={2.1} aria-hidden="true" />
          <span>Library</span>
        </a>
        <span className="library-crumb">
          <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />
          Changelog
        </span>
      </header>

      <main className="shell download-page changelog-page">
        <section className="download-hero" aria-labelledby="changelog-title">
          <div className="download-hero-copy">
            <span className="eyebrow">Release notes</span>
            <h2 className="download-title" id="changelog-title">
              What&apos;s new in Halftone Studio.
            </h2>
            <p className="download-copy">
              Every version and the changes that shipped in it. The newest release is at the top.
            </p>
          </div>
          {latest ? (
            <div className="download-pick">
              <span className="download-pick-label">Latest version</span>
              <div className="download-pick-actions">
                <a
                  className="download-cta is-primary"
                  href={RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  title="Open GitHub Releases"
                >
                  <Sparkles size={16} strokeWidth={2.1} aria-hidden="true" />
                  <span>v{latest.version} on GitHub</span>
                </a>
              </div>
              <span className="download-pick-hint">{formatDate(latest.date)}</span>
            </div>
          ) : null}
        </section>

        <ol className="changelog-list" aria-label="Release notes by version">
          {CHANGELOG.map((entry, index) => (
            <li key={entry.version}>
              <article
                className={`changelog-entry${index === 0 ? ' is-latest' : ''}`}
                aria-labelledby={`release-${entry.version}`}
              >
                <div className="changelog-entry-head">
                  <span className="changelog-version">v{entry.version}</span>
                  <time className="changelog-date" dateTime={entry.date}>
                    {formatDate(entry.date)}
                  </time>
                  {index === 0 ? (
                    <span className="download-tag changelog-latest-tag">Latest</span>
                  ) : null}
                </div>
                <h3 className="changelog-entry-title" id={`release-${entry.version}`}>
                  {entry.title}
                </h3>
                <p className="changelog-entry-summary">{entry.summary}</p>
                {entry.groups.map((group) => (
                  <section key={group.title} className="changelog-group" aria-label={group.title}>
                    <h4>{group.title}</h4>
                    <ul className="changelog-items">
                      {group.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ))}
              </article>
            </li>
          ))}
        </ol>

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
