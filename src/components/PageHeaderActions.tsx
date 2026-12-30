import type { MouseEvent } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { routePath } from '../lib/router';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
    <div className="ml-auto flex flex-none items-center gap-2 max-[430px]:w-full max-[430px]:flex-wrap max-[430px]:justify-between max-[430px]:gap-y-2">
      {canInstall ? (
        <Button
          type="button"
          variant="ghost"
          className="h-8 flex-none gap-1.5 rounded-md border border-border bg-[#1d2025] px-[11px] text-[11.5px] font-semibold text-[var(--ink-soft)] hover:border-[var(--line-strong)] hover:bg-[#262a31] hover:text-foreground max-[430px]:justify-center"
          onClick={onInstall}
          aria-label="Install app"
          title="Install app"
        >
          <Smartphone size={16} strokeWidth={1.8} aria-hidden="true" />
          <span>Install app</span>
        </Button>
      ) : null}
      {showDownload ? (
        <a
          className={cn(
            buttonVariants({ variant: 'ghost' }),
            'h-[30px] flex-none gap-1.5 rounded-md border border-border bg-[#1d2025] px-3 text-[11.5px] font-semibold text-[var(--ink-soft)] no-underline hover:border-[var(--line-strong)] hover:bg-[#262a31] hover:text-foreground',
          )}
          href={routePath({ name: 'download' })}
          onClick={(event) => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            onOpenDownload();
          }}
          title="Download the desktop app"
        >
          <Download size={15} strokeWidth={1.9} className="text-orange-bright" aria-hidden="true" />
          <span>Download desktop app</span>
        </a>
      ) : null}
    </div>
  );
}
