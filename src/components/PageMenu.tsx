import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Info, LibraryBig, Menu } from 'lucide-react';
import { REPO_URL } from '../lib/downloads';
import { routePath } from '../lib/router';

export type PageName = 'library' | 'download' | 'changelog' | 'about';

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

/** Drop-down menu for the pages that are not part of the Studio. */
export function PageMenu({
  current,
  onOpenLibrary,
  onOpenAbout,
}: Props) {
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<'left' | 'right'>('right');
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const updateAlign = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = panelRef.current?.offsetWidth ?? 218;
    const margin = 8;
    const spaceRight = window.innerWidth - rect.left;
    const spaceLeft = rect.right;
    if (spaceRight >= width + margin) setAlign('left');
    else if (spaceLeft >= width + margin) setAlign('right');
    else setAlign(spaceRight >= spaceLeft ? 'left' : 'right');
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateAlign();
    window.addEventListener('resize', updateAlign);
    return () => window.removeEventListener('resize', updateAlign);
  }, [open, updateAlign]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const itemProps = (page: PageName, openPage: () => void) => ({
    className: `studio-menu-item${current === page ? ' is-open' : ''}`,
    href: routePath({ name: page }),
    'aria-current': current === page ? ('page' as const) : undefined,
    onClick: (event: MouseEvent) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      setOpen(false);
      openPage();
    },
  });

  return (
    <div className="studio-menu page-menu" ref={menuRef}>
      <button
        type="button"
        className={`studio-menu-btn${open ? ' is-open' : ''}`}
        ref={buttonRef}
        onClick={() => setOpen((value) => !value)}
        aria-label="Page menu"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Page menu"
      >
        <Menu size={17} strokeWidth={2} aria-hidden="true" />
      </button>
      {open ? (
        <div
          className={`studio-menu-panel${align === 'left' ? ' is-align-left' : ''}`}
          ref={panelRef}
          role="menu"
          aria-label="Page menu"
        >
          <a role="menuitem" {...itemProps('about', onOpenAbout)}>
            <Info size={14} strokeWidth={1.9} aria-hidden="true" />
            <span className="studio-menu-label">About</span>
          </a>
          <a role="menuitem" {...itemProps('library', onOpenLibrary)}>
            <LibraryBig size={14} strokeWidth={1.9} aria-hidden="true" />
            <span className="studio-menu-label">Library</span>
          </a>
          <div className="studio-menu-divider" role="separator" />
          <a
            role="menuitem"
            className="studio-menu-item"
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            onClick={() => setOpen(false)}
          >
            <GitHubIcon />
            <span className="studio-menu-label">GitHub</span>
          </a>
        </div>
      ) : null}
    </div>
  );
}
