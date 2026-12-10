// Counter for Windows: the live Counter app in its own window. Every push that deploys the site
// shows up here on the next start (the app's own update banner covers a running window), and
// billing works offline after the first launch, through the app's service worker.
const { app, BrowserWindow, screen, shell, Menu } = require('electron');
const path = require('node:path');

const APP_URL = process.env.COUNTER_URL || 'https://counter-pos.acceleron-ai-worker.workers.dev';
const APP_ORIGIN = new URL(APP_URL).origin;

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 360,
    minHeight: 560,
    title: 'Counter',
    backgroundColor: '#f6f1e8',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });

  // WhatsApp, phone links and anything outside Counter open in the normal browser.
  // The customer's screen is a second Counter window, filling the second display if there is one.
  win.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    if (target.origin === APP_ORIGIN && target.pathname === '/customer') {
      const here = screen.getDisplayMatching(win.getBounds()).id;
      const other = screen.getAllDisplays().find((d) => d.id !== here);
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: 'Counter: customer screen',
          backgroundColor: '#f6f1e8',
          autoHideMenuBar: true,
          ...(other ? { ...other.bounds, fullscreen: true } : { width: 1024, height: 700 }),
        },
      };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== APP_ORIGIN && !url.startsWith('file:')) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  // No internet on the very first launch: a friendly page with a retry, not a blank window.
  win.webContents.on('did-fail-load', (_event, code, _desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && !url.startsWith('file:')) {
      void win.loadFile(path.join(__dirname, 'offline.html'), { query: { url: APP_URL } });
    }
  });

  // Ctrl+R reloads, F11 full screen (for a counter PC), Ctrl+Shift+I for support.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.control && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      win.webContents.reloadIgnoringCache();
    } else if (input.key === 'F11') {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    } else if (input.control && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
    }
  });

  // Closing Counter closes the customer's screen with it.
  win.on('closed', () => app.quit());

  void win.loadURL(APP_URL);
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
