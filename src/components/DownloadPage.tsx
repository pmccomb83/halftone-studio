import { useMemo, type MouseEvent } from 'react';
import { ArrowLeft, Apple, Download, Monitor, Terminal, TriangleAlert } from 'lucide-react';
import {
  DESKTOP_INSTALLERS,
  detectDesktopOs,
  installerUrl,
  RELEASES_URL,
  type DesktopInstaller,
  type DesktopOs,
} from '../lib/downloads';
import { routePath } from '../lib/router';

type Props = {
  onBackToLibrary: () => void;
};

const OS_LABEL: Record<DesktopOs, string> = {
  mac: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
  unknown: '',
};

const PLATFORM_IDS: Array<DesktopInstaller['os']> = ['mac', 'windows', 'linux'];

const PLATFORM_TITLES: Record<DesktopInstaller['os'], string> = {
  mac: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
};

function isPlainClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

function PlatformIcon({ os }: { os: DesktopInstaller['os'] }) {
  if (os === 'mac') return <Apple size={21} strokeWidth={1.7} aria-hidden="true" />;
  if (os === 'windows') return <Monitor size={21} strokeWidth={1.7} aria-hidden="true" />;
  return <Terminal size={21} strokeWidth={1.7} aria-hidden="true" />;
}

function primaryLabel(installer: DesktopInstaller): string {
  if (installer.os === 'mac') return `Download for ${installer.name}`;
  return `Download for ${PLATFORM_TITLES[installer.os]}`;
}

export function DownloadPage({ onBackToLibrary }: Props) {
  const detectedOs = useMemo(() => detectDesktopOs(), []);
  const recommended = useMemo(
    () => DESKTOP_INSTALLERS.filter((installer) => installer.os === detectedOs),
    [detectedOs],
  );
  const osName = OS_LABEL[detectedOs];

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
          <Download size={14} strokeWidth={1.9} aria-hidden="true" />
          Download
        </span>
      </header>

      <main className="shell download-page">
        <section className="download-hero" aria-labelledby="download-title">
          <div className="download-hero-copy">
            <span className="eyebrow">Desktop app</span>
            <h2 className="download-title" id="download-title">
              Halftone Studio, on your desktop.
            </h2>
            <p className="download-copy">
              Run the full studio in its own window. It works offline, and every song stays on
              this device.
            </p>
          </div>

          <div className="download-pick">
            {detectedOs === 'unknown' ? (
              <span className="download-pick-label">Choose your platform below</span>
            ) : (
              <>
                <span className="download-pick-label">We detected {osName}</span>
                <div className="download-pick-actions">
                  {recommended.map((installer, index) => (
                    <a
                      key={installer.id}
                      className={`download-cta${index === 0 ? ' is-primary' : ''}`}
                      href={installerUrl(installer)}
                      title={`Download ${installer.fileName}`}
                    >
                      <Download size={16} strokeWidth={2.1} aria-hidden="true" />
                      <span>{primaryLabel(installer)}</span>
                    </a>
                  ))}
                </div>
                <span className="download-pick-hint">
                  Not your system? Pick another installer below.
                </span>
              </>
            )}
          </div>
        </section>

        <section className="download-platforms" aria-labelledby="download-platforms-title">
          <div className="download-section-head">
            <h3 id="download-platforms-title">All desktop installers</h3>
            <p>
              Each link downloads from GitHub Releases.{' '}
              <a
                className="download-releases-link"
                href={RELEASES_URL}
                target="_blank"
                rel="noreferrer"
              >
                View all releases
              </a>
            </p>
          </div>

          <div className="download-grid">
            {PLATFORM_IDS.map((platformOs) => {
              const installers = DESKTOP_INSTALLERS.filter(
                (installer) => installer.os === platformOs,
              );
              const current = platformOs === detectedOs;
              return (
                <article
                  key={platformOs}
                  className={`download-card${current ? ' is-current' : ''}`}
                >
                  <div className="download-card-head">
                    <span className="download-card-icon">
                      <PlatformIcon os={platformOs} />
                    </span>
                    <h4>{PLATFORM_TITLES[platformOs]}</h4>
                    {current ? <span className="download-tag">Your system</span> : null}
                  </div>
                  <ul className="download-list">
                    {installers.map((installer) => (
                      <li key={installer.id}>
                        <a
                          className="download-row"
                          href={installerUrl(installer)}
                          title={`Download ${installer.fileName}`}
                        >
                          <span className="download-row-copy">
                            <span className="download-row-name">{installer.name}</span>
                            <span className="download-row-detail">{installer.detail}</span>
                          </span>
                          <Download size={15} strokeWidth={1.9} aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        </section>

        <section className="download-note" aria-label="Installer notes">
          <TriangleAlert size={16} strokeWidth={1.9} aria-hidden="true" />
          <p>
            These builds are not verified by Apple or Microsoft, so your system may show a
            warning the first time you open the app. On macOS, open System Settings, go to
            Privacy & Security, and click Open Anyway. On Windows, click More info, then Run
            anyway. The app asks for microphone permission when you record a take.
          </p>
        </section>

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
