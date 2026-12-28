/** True on phones and tablets, so mobile-only controls do not show on desktop. */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (typeof uaData?.mobile === 'boolean') return uaData.mobile;
  const agent = (navigator.userAgent ?? '').toLowerCase();
  if (/android|iphone|ipad|ipod|mobile|iemobile|opera mini|webos|blackberry/.test(agent)) {
    return true;
  }
  // iPadOS 13 and later send a desktop Safari user agent, but have a touch screen.
  return /macintosh/.test(agent) && navigator.maxTouchPoints > 1;
}

/** True when the app runs as the native Electron desktop app. */
export function isNativeDesktopApp(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (window.location?.protocol === 'app:') return true;
  return /electron/i.test(navigator.userAgent ?? '');
}

/** True when the app runs as an installed PWA in its own window. */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  // iOS Safari uses a non-standard flag before it supports matchMedia display-mode.
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Show the Install app button only in a browser when the PWA is not installed. */
export function canShowInstallButton(): boolean {
  return !isNativeDesktopApp() && !isStandalonePwa();
}
