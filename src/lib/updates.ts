export type UpdateCheckResult = {
  status: 'available' | 'up-to-date';
  currentVersion: string;
  version: string;
  downloadUrl: string | null;
  fileName: string | null;
  releaseUrl: string;
};

export type UpdateProgress = {
  received: number;
  total: number | null;
};

export type DesktopBridge = {
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadUpdate: (url: string) => Promise<{ ok: true; fileName: string }>;
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void;
};

declare global {
  interface Window {
    halftoneDesktop?: DesktopBridge;
  }
}

/** The bridge that the Electron preload script exposes to the page. */
export function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return window.halftoneDesktop ?? null;
}
