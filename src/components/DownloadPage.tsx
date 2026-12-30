import { useMemo } from 'react';
import { Apple, Download, Monitor, Terminal, TriangleAlert } from 'lucide-react';
import {
  DESKTOP_INSTALLERS,
  detectDesktopOs,
  installerUrl,
  RELEASES_URL,
  type DesktopInstaller,
  type DesktopOs,
} from '../lib/downloads';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { PageHeaderActions } from './PageHeaderActions';
import { PageMenu } from './PageMenu';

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
const PRIMARY_CTA_CLASS =
  'min-h-[42px] rounded-lg bg-gradient-to-b from-[#ff7a4d] to-[#ef5a32] px-[18px] text-[13px] font-semibold text-[#1d0e08] no-underline hover:from-[#ff8b60] hover:to-[#f26b45] hover:text-[#1d0e08] max-[430px]:flex-1 max-[430px]:basis-full';
const SECONDARY_CTA_CLASS =
  'min-h-[42px] rounded-lg border border-[var(--line-strong)] bg-[#1d2025] px-[18px] text-[13px] font-semibold text-foreground no-underline hover:border-white/30 hover:bg-[#262a31] hover:text-foreground max-[430px]:flex-1 max-[430px]:basis-full';
const TAG_CLASS =
  'rounded-full border-orange/35 bg-transparent px-[7px] py-[3px] font-mono text-[8.5px] font-medium uppercase tracking-[0.09em] text-orange-bright';

type Props = {
  onOpenLibrary: () => void;
  onOpenAbout: () => void;
  onOpenDownload: () => void;
  canInstall: boolean;
  onInstall: () => void;
  showDownload: boolean;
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

function PlatformIcon({ os }: { os: DesktopInstaller['os'] }) {
  if (os === 'mac') return <Apple size={21} strokeWidth={1.7} aria-hidden="true" />;
  if (os === 'windows') return <Monitor size={21} strokeWidth={1.7} aria-hidden="true" />;
  return <Terminal size={21} strokeWidth={1.7} aria-hidden="true" />;
}

function primaryLabel(installer: DesktopInstaller): string {
  if (installer.os === 'mac') return `Download for ${installer.name}`;
  return `Download for ${PLATFORM_TITLES[installer.os]}`;
}

export function DownloadPage({
  onOpenLibrary,
  onOpenAbout,
  onOpenDownload,
  canInstall,
  onInstall,
  showDownload,
}: Props) {
  const detectedOs = useMemo(() => detectDesktopOs(), []);
  const recommended = useMemo(
    () => DESKTOP_INSTALLERS.filter((installer) => installer.os === detectedOs),
    [detectedOs],
  );
  const osName = OS_LABEL[detectedOs];

  return (
    <>
      <header className={HEADER_CLASS}>
        <div className={HEADER_INNER_CLASS}>
          <PageMenu current="download" onOpenLibrary={onOpenLibrary} onOpenAbout={onOpenAbout} />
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
            <Download size={14} strokeWidth={1.9} aria-hidden="true" />
            Download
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
          aria-labelledby="download-title"
        >
          <div className="min-w-0 max-w-[560px]">
            <span className={EYEBROW_CLASS}>Desktop app</span>
            <h2 className={TITLE_CLASS} id="download-title">
              Halftone Studio, on your desktop.
            </h2>
            <p className={COPY_CLASS}>
              Run the full studio in its own window. It works offline, and every song stays on this
              device.
            </p>
          </div>

          <div className={PICK_CLASS}>
            {detectedOs === 'unknown' ? (
              <span className={PICK_LABEL_CLASS}>Choose your platform below</span>
            ) : (
              <>
                <span className={PICK_LABEL_CLASS}>We detected {osName}</span>
                <div className="flex flex-wrap gap-2.5 max-[430px]:w-full">
                  {recommended.map((installer, index) => (
                    <Button
                      key={installer.id}
                      asChild
                      variant="ghost"
                      className={index === 0 ? PRIMARY_CTA_CLASS : SECONDARY_CTA_CLASS}
                    >
                      <a href={installerUrl(installer)} title={`Download ${installer.fileName}`}>
                        <Download
                          size={16}
                          strokeWidth={2.1}
                          aria-hidden="true"
                          className={index === 0 ? undefined : 'text-orange-bright'}
                        />
                        <span>{primaryLabel(installer)}</span>
                      </a>
                    </Button>
                  ))}
                </div>
                <span className={HINT_CLASS}>Not your system? Pick another installer below.</span>
              </>
            )}
          </div>
        </section>

        <section aria-labelledby="download-platforms-title">
          <div className="mx-1 mt-[26px] mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
            <h3 id="download-platforms-title" className="text-lg font-bold tracking-[-0.015em] text-foreground">
              All desktop installers
            </h3>
            <p className="text-xs text-muted-foreground">
              Each link downloads from GitHub Releases.{' '}
              <a
                className="font-semibold text-foreground underline-offset-2 hover:underline"
                href={RELEASES_URL}
                target="_blank"
                rel="noreferrer"
              >
                View all releases
              </a>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 min-[901px]:grid-cols-3">
            {PLATFORM_IDS.map((platformOs) => {
              const installers = DESKTOP_INSTALLERS.filter(
                (installer) => installer.os === platformOs,
              );
              const current = platformOs === detectedOs;
              return (
                <Card
                  key={platformOs}
                  className={cn(
                    'gap-3 rounded-[10px] border-border bg-[#1c1f24] p-4 shadow-none',
                    current && 'border-orange/55 shadow-[inset_0_0_0_1px_rgba(242,107,69,0.22)]',
                  )}
                >
                  <CardHeader className="flex min-h-[34px] flex-row items-center gap-[9px] px-0">
                    <span className="grid size-[34px] flex-none place-items-center rounded-lg bg-orange/15 text-orange-bright">
                      <PlatformIcon os={platformOs} />
                    </span>
                    <CardTitle className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-foreground">
                      {PLATFORM_TITLES[platformOs]}
                    </CardTitle>
                    {current ? (
                      <Badge variant="outline" className={cn('ml-auto', TAG_CLASS)}>
                        Your system
                      </Badge>
                    ) : null}
                  </CardHeader>
                  <CardContent className="px-0">
                    <ul className="m-0 flex list-none flex-col gap-[7px] p-0">
                      {installers.map((installer) => (
                        <li key={installer.id}>
                          <a
                            className="flex items-center justify-between gap-2.5 rounded-lg border border-border bg-[#14161a] px-[11px] py-[9px] text-foreground no-underline transition-colors hover:border-[var(--line-strong)] hover:bg-[#1a1d22]"
                            href={installerUrl(installer)}
                            title={`Download ${installer.fileName}`}
                          >
                            <span className="flex min-w-0 flex-col gap-px">
                              <span className="text-[12.5px] font-semibold">{installer.name}</span>
                              <span className="text-[11px] text-muted-foreground">
                                {installer.detail}
                              </span>
                            </span>
                            <Download
                              size={15}
                              strokeWidth={1.9}
                              className="flex-none text-orange-bright"
                              aria-hidden="true"
                            />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        <Alert
          className="mt-4 flex flex-row items-start gap-2.5 rounded-[10px] border-border bg-[#181a1e] px-[15px] py-[13px] text-xs leading-normal text-muted-foreground"
          aria-label="Installer notes"
        >
          <TriangleAlert size={16} strokeWidth={1.9} aria-hidden="true" className="mt-px flex-none text-gold" />
          <AlertDescription className="text-xs leading-normal text-muted-foreground">
            <p>
              These builds are not verified by Apple or Microsoft, so your system may show a
              warning the first time you open the app. On macOS, open System Settings, go to
              Privacy &amp; Security, and click Open Anyway. On Windows, click More info, then Run
              anyway. The app asks for microphone permission when you record a take.
            </p>
          </AlertDescription>
        </Alert>
      </main>
    </>
  );
}
