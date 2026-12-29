import type { MouseEvent } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { routePath } from '../lib/router';

type Props = {
  canInstall: boolean;
  onInstall: () => void;
  showDownload: boolean;
  onOpenDownload: () => void;
};

function isPlainClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

/** Install and desktop download buttons for the non-studio page headers. */
export function PageHeaderActions({ canInstall, onInstall, showDownload, onOpenDownload }: Props) {
  if (!canInstall && !showDownload) return null;
  return (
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
    </div>
  );
}
