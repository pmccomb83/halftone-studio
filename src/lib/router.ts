/** App pages that map to browser URLs. */
export type AppRoute =
  | { name: 'library' }
  | { name: 'new' }
  | { name: 'download' }
  | { name: 'changelog' }
  | { name: 'about' }
  | { name: 'song'; songId: string };

const SONG_PREFIX = '/songs/';
const NEW_PATH = '/new';
const DOWNLOAD_PATH = '/download';
const CHANGELOG_PATH = '/changelog';
const ABOUT_PATH = '/about';

/** Read an app route from a URL path. Returns null for paths the app does not own. */
export function parseRoute(pathname: string): AppRoute | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { name: 'library' };
  if (path === NEW_PATH) return { name: 'new' };
  if (path === DOWNLOAD_PATH) return { name: 'download' };
  if (path === CHANGELOG_PATH) return { name: 'changelog' };
  if (path === ABOUT_PATH) return { name: 'about' };
  if (!path.startsWith(SONG_PREFIX)) return null;
  const raw = path.slice(SONG_PREFIX.length);
  if (!raw || raw.includes('/')) return null;
  let songId: string;
  try {
    songId = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!songId) return null;
  return { name: 'song', songId };
}

/** URL path for a route. */
export function routePath(route: AppRoute): string {
  if (route.name === 'library') return '/';
  if (route.name === 'new') return NEW_PATH;
  if (route.name === 'download') return DOWNLOAD_PATH;
  if (route.name === 'changelog') return CHANGELOG_PATH;
  if (route.name === 'about') return ABOUT_PATH;
  return `${SONG_PREFIX}${encodeURIComponent(route.songId)}`;
}

/** Add a page to the browser history. */
export function pushRoute(route: AppRoute): void {
  const path = routePath(route);
  if (window.location.pathname === path) return;
  window.history.pushState(null, '', path);
}

/** Change the current URL without adding a history entry. */
export function replaceRoute(route: AppRoute): void {
  const path = routePath(route);
  if (window.location.pathname === path) return;
  window.history.replaceState(null, '', path);
}
