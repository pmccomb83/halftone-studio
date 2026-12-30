import type { MouseEvent } from 'react';
import { Info } from 'lucide-react';
import { REPO_URL } from '../lib/downloads';
import type { UpdateCheckResult } from '../lib/updates';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { PageHeaderActions } from './PageHeaderActions';
import { PageMenu } from './PageMenu';

const FREEBUFF_URL = 'https://freebuff.com/';
const ISSUES_URL = `${REPO_URL}/issues`;

const HEADER_CLASS =
  'sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md';
const HEADER_INNER_CLASS =
  'mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-3.5 px-4 pt-3 pb-2.5 min-[641px]:px-5 min-[761px]:px-7 min-[981px]:flex-nowrap';
const SHELL_CLASS =
  'mx-auto w-full max-w-[1400px] px-4 pb-2 min-[641px]:px-5 min-[761px]:px-7';
const BRAND_CLASS = 'flex flex-none items-center gap-2';
const CRUMB_CLASS =
  'ml-1 inline-flex items-center gap-1.5 self-center border-l border-border pl-[18px] font-mono text-[9.5px] font-medium uppercase tracking-[0.16em] text-muted-foreground max-[430px]:ml-0 max-[430px]:pl-3';
const EYEBROW_CLASS =
  'inline-flex items-center gap-2 font-mono text-[9.5px] font-medium uppercase leading-tight tracking-[0.14em] text-muted-foreground';
const TITLE_CLASS =
  'mt-2 font-sans text-[clamp(28px,3.4vw,40px)] font-bold leading-[1.04] tracking-[-0.03em] text-foreground';
const COPY_CLASS = 'mt-2.5 max-w-[470px] text-[13px] leading-[1.55] text-muted-foreground';
const PICK_CLASS = 'flex min-w-0 flex-col items-start gap-2.5';
const PICK_LABEL_CLASS =
  'inline-flex items-center gap-1.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground';
const HINT_CLASS = 'text-[11.5px] text-[var(--muted-2)]';
const LINK_CLASS = 'text-orange-bright underline underline-offset-2';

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
      <header className={HEADER_CLASS}>
        <div className={HEADER_INNER_CLASS}>
          <PageMenu current="about" onOpenLibrary={onOpenLibrary} onOpenAbout={onOpenAbout} />
          <div className={BRAND_CLASS}>
            <img src="/icon.svg" alt="" width={34} height={34} className="block size-[34px] rounded-lg" />
            <span className="flex flex-col gap-0.5 leading-none">
              <span className="font-sans text-xl font-bold tracking-[-0.03em] text-foreground">
                halftone
              </span>
              <span className="mt-0.5 pl-0.5 font-mono text-[8px] uppercase tracking-[0.2em] text-muted-foreground">
                studio
              </span>
            </span>
          </div>
          <span className={CRUMB_CLASS}>
            <Info size={14} strokeWidth={1.9} aria-hidden="true" />
            About
          </span>
          <PageHeaderActions
            canInstall={canInstall}
            onInstall={onInstall}
            showDownload={showDownload}
            onOpenDownload={onOpenDownload}
          />
        </div>
      </header>

      <main className={SHELL_CLASS}>
        <section
          className="mt-2 flex flex-wrap items-end justify-between gap-x-7 gap-y-[18px] rounded-xl border border-border bg-[radial-gradient(120%_170%_at_92%_-34%,rgba(242,107,69,0.22),transparent_58%),linear-gradient(180deg,#1f2227,#191b1f)] p-5 shadow-[0_26px_52px_-36px_rgba(0,0,0,0.85)] min-[761px]:px-7 min-[761px]:py-[26px]"
          aria-labelledby="about-title"
        >
          <div className="min-w-0 max-w-[560px]">
            <span className={EYEBROW_CLASS}>About</span>
            <h2 className={TITLE_CLASS} id="about-title">
              Halftone Studio.
            </h2>
            <p className={COPY_CLASS}>
              A warm, focused studio for recording takes and finishing your music with a mastering
              chain.
            </p>
          </div>
          <div className={PICK_CLASS}>
            <span className={PICK_LABEL_CLASS}>Version</span>
            {canCheckUpdates && updateInfo ? (
              <Badge
                variant="outline"
                className="border-orange/40 bg-transparent font-mono text-[10px] uppercase tracking-[0.1em] text-orange-bright"
              >
                New version v{updateInfo.version}
              </Badge>
            ) : null}
            <span className="flex flex-wrap items-center gap-2.5">
              <span
                className="font-mono text-lg font-semibold tracking-[0.02em] text-foreground"
                title={`Version ${__APP_VERSION__}`}
              >
                v{__APP_VERSION__}
              </span>
              {canCheckUpdates ? (
                <>
                  {updateInfo ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto rounded-lg bg-gradient-to-b from-[#ff7a4d] to-[#ef5a32] px-3 py-[5px] text-xs font-bold text-[#1d0e08] hover:from-[#ff8b60] hover:to-[#f26b45] hover:text-[#1d0e08]"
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
                    </Button>
                  ) : null}
                  {!updateInfo ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto rounded-lg border border-border bg-transparent px-2.5 py-[5px] text-xs font-semibold text-foreground hover:border-orange-bright hover:bg-transparent hover:text-orange-bright"
                      disabled={updateCheckState === 'checking'}
                      onClick={onCheckUpdates}
                    >
                      {updateCheckState === 'checking' ? 'Checking…' : 'Check for updates'}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </span>
            {updatePhase === 'opened' ? (
              <span className={`block ${HINT_CLASS}`}>
                Installer opened. Follow the steps, then restart the app to finish updating to v
                {updateInfo?.version}.
              </span>
            ) : updatePhase === 'error' ? (
              <span className={`block ${HINT_CLASS}`} role="alert">
                {updateError}{' '}
                {updateInfo ? (
                  <a className={LINK_CLASS} href={updateInfo.releaseUrl} target="_blank" rel="noreferrer">
                    Open releases
                  </a>
                ) : null}
              </span>
            ) : updateCheckState === 'up-to-date' ? (
              <span className={`block ${HINT_CLASS}`}>You have the latest version.</span>
            ) : updateCheckState === 'error' ? (
              <span className={`block ${HINT_CLASS}`} role="alert">
                {updateCheckError}
              </span>
            ) : null}
            <a
              className={`${HINT_CLASS} ${LINK_CLASS}`}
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

        <div className="mt-[18px] grid grid-cols-1 gap-3 min-[761px]:grid-cols-3">
          <Card
            className="gap-0 rounded-[10px] border-border bg-[#1c1f24] px-5 py-[18px] shadow-none"
            aria-labelledby="about-origin-title"
          >
            <CardTitle
              className="mb-2 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-foreground"
              id="about-origin-title"
            >
              How it started
            </CardTitle>
            <p className="mb-2 text-[12.5px] leading-[1.6] text-muted-foreground last:mb-0">
              Halftone Studio was first created using{' '}
              <a className={LINK_CLASS} href={FREEBUFF_URL} target="_blank" rel="noreferrer">
                FreeBuff
              </a>{' '}
              as an experiment. It is also a replacement for an app that was used for recording,
              after that app announced it would stop supporting recording on its free plan.
            </p>
          </Card>

          <Card
            className="gap-0 rounded-[10px] border-border bg-[#1c1f24] px-5 py-[18px] shadow-none"
            aria-labelledby="about-open-title"
          >
            <CardTitle
              className="mb-2 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-foreground"
              id="about-open-title"
            >
              Open source and free
            </CardTitle>
            <p className="mb-2 text-[12.5px] leading-[1.6] text-muted-foreground last:mb-0">
              This project is completely open source and free to use, fork, and change. Every song
              and take stays on your device.
            </p>
          </Card>

          <Card
            className="gap-0 rounded-[10px] border-border bg-[#1c1f24] px-5 py-[18px] shadow-none"
            aria-labelledby="about-feedback-title"
          >
            <CardTitle
              className="mb-2 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-foreground"
              id="about-feedback-title"
            >
              Feedback
            </CardTitle>
            <p className="mb-2 text-[12.5px] leading-[1.6] text-muted-foreground last:mb-0">
              Feedback is always welcome. Create an issue to request a feature, report a bug, or
              share an idea.
            </p>
            <p className="mb-2 text-[12.5px] leading-[1.6] text-muted-foreground last:mb-0">
              <a className={LINK_CLASS} href={ISSUES_URL} target="_blank" rel="noreferrer">
                Open an issue on GitHub
              </a>
            </p>
          </Card>
        </div>
      </main>
    </>
  );
}
