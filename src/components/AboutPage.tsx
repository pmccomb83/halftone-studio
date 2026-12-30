import type { MouseEvent } from 'react';
import { Info } from 'lucide-react';
import { REPO_URL } from '../lib/downloads';
import type { UpdateCheckResult } from '../lib/updates';
import { PageHeaderActions } from './PageHeaderActions';
import { PageMenu } from './PageMenu';

const FREEBUFF_URL = 'https://freebuff.com/';
const ISSUES_URL = `${REPO_URL}/issues`;

type Props = {
  canCheckUpdates: boolean;
  updateInfo: UpdateCheckResult | null;
  updatePhase: 'idle' | 'downloading' | 'opened' | 'error';
  updateProgressPercent: number | null;
  updateError: string;
  updateCheckState: 'idle' | 'checking' | 'up-to-date' | 'error';
  updateCheckError: string;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
  onOpenLibrary: () => void;
  onOpenChangelog: () => void;
  onOpenAbout: () => void;
  onOpenDownload: () => void;
  canInstall: boolean;
  onInstall: () => void;
  showDownload: boolean;
};

function isPlainClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

export function AboutPage({
  canCheckUpdates,
  updateInfo,
  updatePhase,
  updateProgressPercent,
  updateError,
  updateCheckState,
  updateCheckError,
  onCheckUpdates,
  onInstallUpdate,
  onOpenLibrary,
  onOpenChangelog,
  onOpenAbout,
  onOpenDownload,
  canInstall,
  onInstall,
  showDownload,
}: Props) {
  return (
    <>
      <header className="topbar shell">
        <PageMenu current="about" onOpenLibrary={onOpenLibrary} onOpenAbout={onOpenAbout} />
        <div className="brand">
          <img src="/icon.svg" alt="" width={42} height={42} className="brand-mark" />
          <span className="brand-text">
            <span className="brand-name">halftone</span>
            <span className="brand-tag">studio</span>
          </span>
        </div>
        <span className="library-crumb">
          <Info size={14} strokeWidth={1.9} aria-hidden="true" />
          About
        </span>
        <PageHeaderActions
          canInstall={canInstall}
          onInstall={onInstall}
          showDownload={showDownload}
          onOpenDownload={onOpenDownload}
        />
      </header>

      <main className="shell download-page about-page">
        <section className="download-hero" aria-labelledby="about-title">
          <div className="download-hero-copy">
            <span className="eyebrow">About</span>
            <h2 className="download-title" id="about-title">
              Halftone Studio.
            </h2>
            <p className="download-copy">
              A warm, focused studio for recording takes and finishing your music with a
              mastering chain.
            </p>
          </div>
          <div className="download-pick">
            <span className="download-pick-label">Version</span>
            {canCheckUpdates && updateInfo ? (
              <span className="about-update-version">New version v{updateInfo.version}</span>
            ) : null}
            <span className="about-version-row">
              <span className="about-version" title={`Version ${__APP_VERSION__}`}>
                v{__APP_VERSION__}
              </span>
              {canCheckUpdates ? (
                <>
                  {updateInfo ? (
                    <button
                      type="button"
                      className="about-update-btn"
                      disabled={updatePhase === 'downloading'}
                      onClick={onInstallUpdate}
                    >
                      {updatePhase === 'downloading'
                        ? updateProgressPercent !== null
                          ? `Downloading… ${updateProgressPercent}%`
                          : 'Downloading…'
                        : updateInfo.downloadUrl
                          ? 'Update'
                          : 'Open releases'}
                    </button>
                  ) : null}
                  {!updateInfo ? (
                    <button
                      type="button"
                      className="about-check"
                      disabled={updateCheckState === 'checking'}
                      onClick={onCheckUpdates}
                    >
                      {updateCheckState === 'checking' ? 'Checking…' : 'Check for updates'}
                    </button>
                  ) : null}
                </>
              ) : null}
            </span>
            {updatePhase === 'opened' ? (
              <span className="download-pick-hint about-update-status">
                Installer opened. Follow the steps, then restart the app to finish updating to v
                {updateInfo?.version}.
              </span>
            ) : updatePhase === 'error' ? (
              <span className="download-pick-hint about-update-status" role="alert">
                {updateError}{' '}
                {updateInfo ? (
                  <a
                    className="about-link"
                    href={updateInfo.releaseUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open releases
                  </a>
                ) : null}
              </span>
            ) : updateCheckState === 'up-to-date' ? (
              <span className="download-pick-hint about-update-status">
                You have the latest version.
              </span>
            ) : updateCheckState === 'error' ? (
              <span className="download-pick-hint about-update-status" role="alert">
                {updateCheckError}
              </span>
            ) : null}
            <a
              className="download-pick-hint about-link"
              href="/changelog"
              onClick={(event) => {
                if (!isPlainClick(event)) return;
                event.preventDefault();
                onOpenChangelog();
              }}
            >
              See what changed
            </a>
          </div>
        </section>

        <div className="about-grid">
          <section className="about-card" aria-labelledby="about-origin-title">
            <h3 id="about-origin-title">How it started</h3>
            <p>
              Halftone Studio was first created using{' '}
              <a href={FREEBUFF_URL} target="_blank" rel="noreferrer">
                FreeBuff
              </a>{' '}
              as an experiment. It is also a replacement for an app that was used for recording,
              after that app announced it would stop supporting recording on its free plan.
            </p>
          </section>

          <section className="about-card" aria-labelledby="about-open-title">
            <h3 id="about-open-title">Open source and free</h3>
            <p>
              This project is completely open source and free to use, fork, and change. Every song
              and take stays on your device.
            </p>
          </section>

          <section className="about-card" aria-labelledby="about-feedback-title">
            <h3 id="about-feedback-title">Feedback</h3>
            <p>
              Feedback is always welcome. Create an issue to request a feature, report a bug, or
              share an idea.
            </p>
            <p>
              <a href={ISSUES_URL} target="_blank" rel="noreferrer">
                Open an issue on GitHub
              </a>
            </p>
          </section>
        </div>
      </main>
    </>
  );
}
