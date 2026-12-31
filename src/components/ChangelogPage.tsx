import { Sparkles } from 'lucide-react';
import { CHANGELOG } from '../lib/changelog';
import { RELEASES_URL } from '../lib/downloads';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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

export function ChangelogPage({
  onOpenLibrary,
  onOpenAbout,
  onOpenDownload,
  canInstall,
  onInstall,
  showDownload,
}: Props) {
  const latest = CHANGELOG[0];

  return (
    <>
      <header className={HEADER_CLASS}>
        <div className={HEADER_INNER_CLASS}>
          <PageMenu current="changelog" onOpenLibrary={onOpenLibrary} onOpenAbout={onOpenAbout} />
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
            <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />
            Changelog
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
          aria-labelledby="changelog-title"
        >
          <div className="min-w-0 max-w-[560px]">
            <span className={EYEBROW_CLASS}>Release notes</span>
            <h2 className={TITLE_CLASS} id="changelog-title">
              What&apos;s new in Halftone Studio.
            </h2>
            <p className={COPY_CLASS}>
              Every version and the changes that shipped in it. The newest release is at the top.
            </p>
          </div>
          {latest ? (
            <div className={PICK_CLASS}>
              <span className={PICK_LABEL_CLASS}>Latest version</span>
              <div className="flex flex-wrap gap-2.5 max-[430px]:w-full">
                <Button asChild variant="ghost" className={PRIMARY_CTA_CLASS}>
                  <a
                    href={RELEASES_URL}
                    target="_blank"
                    rel="noreferrer"
                    title="Open GitHub Releases"
                  >
                    <Sparkles size={16} strokeWidth={2.1} aria-hidden="true" />
                    <span>v{latest.version} on GitHub</span>
                  </a>
                </Button>
              </div>
              <span className={HINT_CLASS}>{formatDate(latest.date)}</span>
            </div>
          ) : null}
        </section>

        <ol
          className="mt-[18px] flex list-none flex-col gap-3.5 p-0"
          aria-label="Release notes by version"
        >
          {CHANGELOG.map((entry, index) => (
            <li key={entry.version}>
              <Card
                className={cn(
                  'gap-0 rounded-[10px] border-border bg-[#1c1f24] px-[22px] py-5 shadow-none max-[430px]:p-4',
                  index === 0 && 'border-orange/45 shadow-[inset_0_0_0_1px_rgba(242,107,69,0.16)]',
                )}
                aria-labelledby={`release-${entry.version}`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Badge
                    variant="outline"
                    className="rounded-full border-[var(--line-strong)] bg-[#14161a] px-[9px] py-[3px] font-mono text-[10.5px] font-semibold tracking-[0.04em] text-foreground"
                  >
                    v{entry.version}
                  </Badge>
                  <time
                    className="ml-auto font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground"
                    dateTime={entry.date}
                  >
                    {formatDate(entry.date)}
                  </time>
                  {index === 0 ? (
                    <Badge variant="outline" className={TAG_CLASS}>
                      Latest
                    </Badge>
                  ) : null}
                </div>
                <h3
                  className="mt-2.5 text-[19px] font-bold tracking-[-0.02em] text-foreground"
                  id={`release-${entry.version}`}
                >
                  {entry.title}
                </h3>
                <p className="mt-[5px] text-[12.5px] leading-normal text-muted-foreground">
                  {entry.summary}
                </p>
                {entry.groups.map((group) => (
                  <section key={group.title} className="mt-4" aria-label={group.title}>
                    <h4 className="mb-2 font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      {group.title}
                    </h4>
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                      {group.items.map((item) => (
                        <li
                          key={item}
                          className="relative pl-4 text-[13px] leading-normal text-[var(--ink-soft)] before:absolute before:top-[0.58em] before:left-0 before:size-[5px] before:rounded-full before:bg-orange-bright before:content-['']"
                        >
                          {item}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </Card>
            </li>
          ))}
        </ol>
      </main>
    </>
  );
}
