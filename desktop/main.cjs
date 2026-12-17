/**
 * Electron main process for the Redact desktop shell.
 *
 * The shell wraps exactly the same static build as the website (desktop/renderer, produced by
 * `npm run desktop:prepare`). There is no Node.js access in the page, navigation is locked to the bundled
 * files, and every external link opens in the system browser instead.
 */
const { app, BrowserWindow, session, shell } = require('electron');
const path = require('node:path');

const isMac = process.platform === 'darwin';
/** @type {BrowserWindow | null} */
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 380,
    minHeight: 560,
    backgroundColor: '#FAFAF7',
    title: 'Redact',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const openExternal = (url) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  };

  // Anything that tries to open a new window goes to the system browser; the app itself is single-window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });

  // Keep the window on its own bundled page; links inside lesson material must never navigate the app away.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) {
      event.preventDefault();
      openExternal(url);
    }
  });

  void mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Local-only app: camera is allowed for the in-app page scanner; mic, notifications, geolocation and the rest are denied.
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === 'media');
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => permission === 'media');

    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
}
