/** Operating systems the desktop app supports. */
export type DesktopOs = 'mac' | 'windows' | 'linux' | 'unknown';

export type DesktopInstaller = {
  id: string;
  os: Exclude<DesktopOs, 'unknown'>;
  name: string;
  detail: string;
  fileName: string;
};

export const DESKTOP_VERSION = '1.6.0';
export const REPO_URL = 'https://github.com/pmccomb83/studio';
export const RELEASES_URL = `${REPO_URL}/releases`;
const DOWNLOAD_URL = `${RELEASES_URL}/latest/download`;

/** Installers attached to the latest GitHub release of the desktop app. */
export const DESKTOP_INSTALLERS: DesktopInstaller[] = [
  {
    id: 'mac-arm64',
    os: 'mac',
    name: 'Apple silicon',
    detail: 'DMG for M1, M2, M3, M4 and later',
    fileName: `Halftone-Studio-${DESKTOP_VERSION}-mac-arm64.dmg`,
  },
  {
    id: 'mac-x64',
    os: 'mac',
    name: 'Intel Mac',
    detail: 'DMG for Intel processors',
    fileName: `Halftone-Studio-${DESKTOP_VERSION}-mac-x64.dmg`,
  },
  {
    id: 'win-x64',
    os: 'windows',
    name: 'Windows installer',
    detail: 'EXE for Windows 10 or later, 64-bit',
    fileName: `Halftone-Studio-${DESKTOP_VERSION}-win-x64.exe`,
  },
  {
    id: 'linux-x64',
    os: 'linux',
    name: 'Linux AppImage',
    detail: 'AppImage for 64-bit Linux',
    fileName: `Halftone-Studio-${DESKTOP_VERSION}-linux-x86_64.AppImage`,
  },
];

/** URL of the installer on the latest GitHub release. */
export function installerUrl(installer: DesktopInstaller): string {
  return `${DOWNLOAD_URL}/${encodeURIComponent(installer.fileName)}`;
}

/** Find the user's operating system from browser hints. */
export function detectDesktopOs(): DesktopOs {
  if (typeof navigator === 'undefined') return 'unknown';
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData;
  const platform = `${uaData?.platform ?? ''} ${navigator.platform ?? ''}`.toLowerCase();
  const agent = (navigator.userAgent ?? '').toLowerCase();
  // Phones, tablets and ChromeOS do not use these desktop installers.
  if (/android|iphone|ipad|ipod|cros/.test(agent)) return 'unknown';
  if (platform.includes('mac') || /mac os x|macintosh/.test(agent)) return 'mac';
  if (platform.includes('win') || /windows/.test(agent)) return 'windows';
  if (
    platform.includes('linux') ||
    platform.includes('x11') ||
    /linux|x11/.test(agent)
  ) {
    return 'linux';
  }
  return 'unknown';
}
