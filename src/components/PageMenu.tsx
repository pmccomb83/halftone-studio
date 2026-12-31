import type { MouseEvent } from 'react';
import { Info, LibraryBig, Menu } from 'lucide-react';
import { REPO_URL } from '../lib/downloads';
import { routePath } from '../lib/router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

type PageName = 'library' | 'download' | 'changelog' | 'about';

type Props = {
  current: PageName;
  onOpenLibrary: () => void;
  onOpenAbout: () => void;
};

function isPlainClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" width={15} height={15} fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const ITEM_CLASS =
  'gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--ink-soft)] no-underline focus:bg-white/10 focus:text-foreground aria-[current=page]:bg-white/10 aria-[current=page]:text-foreground [&_svg]:size-3.5';

/** Drop-down menu for the pages that are not part of the Studio. */
export function PageMenu({ current, onOpenLibrary, onOpenAbout }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="flex-none rounded-md border border-[var(--line-strong)] bg-surface text-foreground hover:bg-surface-strong hover:text-foreground data-[state=open]:bg-surface-strong"
          aria-label="Page menu"
          title="Page menu"
        >
          <Menu size={17} strokeWidth={2} aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={8}
        className="min-w-[218px] rounded-lg border border-[var(--line-strong)] bg-[#1b1e23] p-1.5 text-[var(--ink-soft)] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.85)]"
      >
        <DropdownMenuItem asChild className={ITEM_CLASS}>
          <a
            href={routePath({ name: 'about' })}
            aria-current={current === 'about' ? 'page' : undefined}
            onClick={(event) => {
              if (!isPlainClick(event)) return;
              event.preventDefault();
              onOpenAbout();
            }}
          >
            <Info size={14} strokeWidth={1.9} aria-hidden="true" />
            <span>About</span>
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={ITEM_CLASS}>
          <a
            href={routePath({ name: 'library' })}
            aria-current={current === 'library' ? 'page' : undefined}
            onClick={(event) => {
              if (!isPlainClick(event)) return;
              event.preventDefault();
              onOpenLibrary();
            }}
          >
            <LibraryBig size={14} strokeWidth={1.9} aria-hidden="true" />
            <span>Library</span>
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator className="mx-1.5 my-1 bg-white/10" />
        <DropdownMenuItem asChild className={ITEM_CLASS}>
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            <GitHubIcon />
            <span>GitHub</span>
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
