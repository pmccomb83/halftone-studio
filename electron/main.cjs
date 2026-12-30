'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  net,
  protocol,
  session,
  shell,
  systemPreferences,
} = require('electron');
const { existsSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');

const APP_SCHEME = 'app';
const APP_HOST = 'halftone';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || '';
const DIST_DIR = path.join(app.getAppPath(), 'dist');
const REPO_URL = require('../package.json').repository;
const REPO_SLUG = new URL(REPO_URL).pathname.replace(/^\/+|\/+$/g, '');
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
const UPDATE_ASSET_NAME = /^Halftone-Studio-[^/]+\.(dmg|exe|AppImage)$/i;
let activeUpdateDownload = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

app.setName('Halftone Studio');

// A standard, secure scheme gives the app a real origin. Routing, IndexedDB,
// microphone access and audio worklets all behave like they do over HTTPS.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  let mainWindow = null;

  function originOf(rawUrl) {
    try {
      const url = new URL(rawUrl);
      if (url.protocol === `${APP_SCHEME}:`) return `${url.protocol}//${url.host}`;
      return url.origin;
    } catch {
      return '';
    }
  }

  function trustedOrigins() {
    const origins = [APP_ORIGIN];
    if (DEV_SERVER_URL) {
      const devOrigin = originOf(DEV_SERVER_URL);
      if (devOrigin) origins.push(devOrigin);
    }
    return origins;
  }

  function isTrustedUrl(rawUrl) {
    return trustedOrigins().some(
      (origin) => rawUrl === origin || rawUrl.startsWith(`${origin}/`),
    );
  }

  function openExternal(rawUrl) {
    if (/^(https?:|mailto:)/i.test(rawUrl)) {
      void shell.openExternal(rawUrl);
    }
  }

  function parseVersion(value) {
    return String(value)
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0);
  }

  function isNewerVersion(latest, current) {
    const next = parseVersion(latest);
    const now = parseVersion(current);
    for (let index = 0; index < 3; index += 1) {
      if (next[index] !== now[index]) return next[index] > now[index];
    }
    return false;
  }

  function updateAssetFor(assets, platform, arch) {
    const suffix =
      platform === 'darwin'
        ? arch === 'arm64'
          ? '-mac-arm64.dmg'
          : '-mac-x64.dmg'
        : platform === 'win32'
          ? '-win-x64.exe'
          : platform === 'linux'
            ? arch === 'arm64'
              ? '-linux-arm64.AppImage'
              : '-linux-x86_64.AppImage'
            : null;
    if (!suffix) return null;
    const asset = assets.find(
      (item) =>
        item &&
        typeof item.name === 'string' &&
        item.name.startsWith('Halftone-Studio-') &&
        item.name.endsWith(suffix),
    );
    if (!asset) return null;
    const url = typeof asset.browser_download_url === 'string' ? asset.browser_download_url : '';
    if (!url.startsWith(`${REPO_URL}/releases/download/`)) return null;
    return { name: asset.name, url };
  }

  async function checkForUpdates() {
    const currentVersion = app.getVersion();
    const response = await net.fetch(LATEST_RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Halftone-Studio/${currentVersion}`,
      },
    });
    if (!response.ok) {
      throw new Error(`GitHub Releases returned status ${response.status}.`);
    }
    const release = await response.json();
    const version =
      release && typeof release.tag_name === 'string'
        ? release.tag_name.replace(/^v/i, '').trim()
        : '';
    if (!version) throw new Error('The latest release has no version tag.');
    const asset = updateAssetFor(
      Array.isArray(release.assets) ? release.assets : [],
      process.platform,
      process.arch,
    );
    return {
      status: isNewerVersion(version, currentVersion) ? 'available' : 'up-to-date',
      currentVersion,
      version,
      downloadUrl: asset ? asset.url : null,
      fileName: asset ? asset.name : null,
      releaseUrl:
        typeof release.html_url === 'string' ? release.html_url : `${REPO_URL}/releases`,
    };
  }

  async function downloadUpdate(rawUrl, sender) {
    if (
      typeof rawUrl !== 'string' ||
      !rawUrl.startsWith(`${REPO_URL}/releases/download/`)
    ) {
      throw new Error('That update link is not from this project.');
    }
    if (activeUpdateDownload) return activeUpdateDownload;

    const run = async () => {
      const response = await net.fetch(rawUrl);
      if (!response.ok || !response.body) {
        throw new Error(`The update download failed with status ${response.status}.`);
      }
      const fileName = decodeURIComponent(
        new URL(rawUrl).pathname.split('/').pop() || '',
      );
      if (!UPDATE_ASSET_NAME.test(fileName)) {
        throw new Error('The update file has an unexpected name.');
      }
      const dir = path.join(app.getPath('temp'), 'halftone-studio-updates');
      await fs.mkdir(dir, { recursive: true });
      const dest = path.join(dir, path.basename(fileName));
      const total = Number(response.headers.get('content-length')) || null;

      const file = await fs.open(dest, 'w');
      let received = 0;
      try {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          await file.write(value);
          received += value.byteLength;
          if (!sender.isDestroyed()) {
            sender.send('updates:progress', { received, total });
          }
        }
      } catch (error) {
        await file.close().catch(() => {});
        await fs.rm(dest, { force: true }).catch(() => {});
        throw error;
      }
      await file.close();

      // Linux AppImage files must be executable before the desktop can open them.
      if (process.platform === 'linux' && /\.AppImage$/i.test(dest)) {
        await fs.chmod(dest, 0o755);
      }

      const openError = await shell.openPath(dest);
      if (openError) throw new Error(openError);
      return { ok: true, fileName: path.basename(fileName) };
    };

    activeUpdateDownload = run();
    try {
      return await activeUpdateDownload;
    } finally {
      activeUpdateDownload = null;
    }
  }

  // Serve the built web app from app://halftone with a fallback to index.html
  // for client-side routes such as /new and /songs/<id>.
  async function handleAppRequest(request) {
    const url = new URL(request.url);
    if (url.hostname !== APP_HOST) {
      return new Response('Not found', { status: 404 });
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return new Response('Bad request', { status: 400 });
    }

    const relative = pathname.replace(/^\/+/, '');
    let filePath = path.resolve(DIST_DIR, relative || 'index.html');
    if (filePath !== DIST_DIR && !filePath.startsWith(`${DIST_DIR}${path.sep}`)) {
      return new Response('Not found', { status: 404 });
    }

    try {
      let data;
      try {
        data = await fs.readFile(filePath);
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'EISDIR') throw error;
        if (path.extname(relative)) {
          return new Response('Not found', { status: 404 });
        }
        filePath = path.join(DIST_DIR, 'index.html');
        data = await fs.readFile(filePath);
      }
      const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      return new Response(data, {
        status: 200,
        headers: {
          'content-type': type,
          'cache-control': 'no-cache',
        },
      });
    } catch (error) {
      console.error(`Could not serve ${request.url}:`, error);
      return new Response('Not found', { status: 404 });
    }
  }

  function setUpPermissions() {
    const ses = session.defaultSession;

    // The studio only needs the microphone and output device selection.
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      if (!mainWindow || webContents !== mainWindow.webContents) {
        callback(false);
        return;
      }
      if (permission === 'media') {
        const types = details.mediaTypes || [];
        const audioOnly = types.length === 0 || (types.includes('audio') && !types.includes('video'));
        if (!audioOnly) {
          callback(false);
          return;
        }
        if (process.platform === 'darwin') {
          systemPreferences
            .askForMediaAccess('microphone')
            .then((granted) => callback(granted))
            .catch(() => callback(false));
          return;
        }
        callback(true);
        return;
      }
      if (permission === 'speaker-selection') {
        callback(true);
        return;
      }
      callback(false);
    });

    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
      if (mainWindow && webContents && webContents !== mainWindow.webContents) return false;
      if (!isTrustedUrl(requestingOrigin)) return false;
      return permission === 'media' || permission === 'speaker-selection';
    });
  }

  function setUpMenu() {
    const isMac = process.platform === 'darwin';

    // No undo or redo menu items: the studio handles those shortcuts itself.
    const template = [
      ...(isMac
        ? [
            {
              label: app.name,
              submenu: [
                { role: 'about' },
                { type: 'separator' },
                { role: 'services' },
                { type: 'separator' },
                { role: 'hide' },
                { role: 'hideOthers' },
                { role: 'unhide' },
                { type: 'separator' },
                { role: 'quit' },
              ],
            },
          ]
        : []),
      {
        label: 'File',
        submenu: [isMac ? { role: 'close' } : { role: 'quit' }],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      {
        label: 'Window',
        submenu: isMac
          ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
          : [{ role: 'minimize' }, { role: 'close' }],
      },
    ];

    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  function resolveIconPath() {
    const candidates = [
      path.join(DIST_DIR, 'pwa-512x512.png'),
      path.join(app.getAppPath(), 'public', 'pwa-512x512.png'),
    ];
    return candidates.find((candidate) => existsSync(candidate));
  }

  function createWindow() {
    const win = new BrowserWindow({
      width: 1440,
      height: 920,
      minWidth: 1024,
      minHeight: 680,
      show: false,
      title: 'Halftone Studio',
      backgroundColor: '#f1ece3',
      icon: resolveIconPath(),
      autoHideMenuBar: process.platform !== 'darwin',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(__dirname, 'preload.cjs'),
        // Keep playback and metronome timers running when the window is hidden.
        backgroundThrottling: false,
      },
    });

    win.once('ready-to-show', () => win.show());

    // The studio edits audio in the page, so it needs no page reloads.
    win.webContents.on('will-navigate', (event, url) => {
      const currentOrigin = originOf(win.webContents.getURL());
      if (currentOrigin && originOf(url) === currentOrigin) return;
      event.preventDefault();
      openExternal(url);
    });

    win.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: 'deny' };
    });

    const startUrl = DEV_SERVER_URL || `${APP_ORIGIN}/`;
    void win.loadURL(startUrl);
    return win;
  }

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    protocol.handle(APP_SCHEME, handleAppRequest);
    setUpPermissions();
    setUpMenu();
    ipcMain.handle('updates:check', () => checkForUpdates());
    ipcMain.handle('updates:download', (event, url) => downloadUpdate(url, event.sender));
    mainWindow = createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
