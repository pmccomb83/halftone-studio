'use strict';

const {
  app,
  BrowserWindow,
  Menu,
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
