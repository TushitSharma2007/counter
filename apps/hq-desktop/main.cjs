// Counter HQ for this PC. Starts HQ (`pnpm hq`) from the project folder, shows it in its own
// window once it answers, and stops it when the window closes. It always runs the project's
// current code, and the secret key stays in apps/hq/.env.local (it is never packed in here).
const { app, BrowserWindow, Menu, shell } = require('electron');
const { spawn, execFile } = require('node:child_process');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');

const HQ_URL = 'http://127.0.0.1:5285';

function projectFolder() {
  if (process.env.COUNTER_REPO) return process.env.COUNTER_REPO;
  try {
    return JSON.parse(readFileSync(path.join(__dirname, 'repo-path.json'), 'utf8')).repo;
  } catch {
    return path.resolve(__dirname, '..', '..');
  }
}

if (!app.requestSingleInstanceLock()) app.quit();

let win;
let hq;
let log = '';

function show(state, detail) {
  void win.loadFile(path.join(__dirname, 'loading.html'), { query: { state, detail: detail || '' } });
}

async function answering() {
  try {
    const res = await fetch(`${HQ_URL}/api/info`, { headers: { 'x-counter-hq': '1' } });
    return res.ok;
  } catch {
    return false;
  }
}

async function startHq() {
  // Already running (e.g. started from a terminal): just show it.
  if (await answering()) {
    void win.loadURL(HQ_URL);
    return;
  }
  const repo = projectFolder();
  if (!existsSync(path.join(repo, 'apps', 'hq', 'package.json'))) {
    show('error', `Can't find the project folder at ${repo}. Set COUNTER_REPO to where it is.`);
    return;
  }
  hq = spawn('pnpm', ['hq'], { cwd: repo, shell: true, windowsHide: true });
  const keep = (chunk) => {
    // Never keep anything that looks like a key.
    log = (log + chunk.toString()).replace(/sb_secret_\S+/g, 'sb_secret_[hidden]').slice(-4000);
  };
  hq.stdout.on('data', keep);
  hq.stderr.on('data', keep);
  hq.on('exit', (code) => {
    hq = undefined;
    if (win && !win.isDestroyed() && code !== 0) {
      const reason = /missing\. Copy apps\/hq\/\.env\.example/.test(log)
        ? 'The secret key is missing. Put it in apps/hq/.env.local, then open Counter HQ again.'
        : log.split('\n').filter(Boolean).slice(-6).join('\n');
      show('error', reason);
    }
  });

  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (!hq) return;
    if (await answering()) {
      void win.loadURL(HQ_URL);
      return;
    }
  }
  show('error', 'Counter HQ took too long to start.\n' + log.split('\n').slice(-6).join('\n'));
}

function stopHq() {
  if (hq && hq.pid) {
    // pnpm starts vite as a child: end the whole tree.
    execFile('taskkill', ['/pid', String(hq.pid), '/T', '/F'], () => undefined);
  }
}

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    title: 'Counter HQ',
    backgroundColor: '#f6f1e8',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      win.webContents.reloadIgnoringCache();
    }
  });
  show('starting');
  void startHq();
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('before-quit', stopHq);
app.on('window-all-closed', () => {
  stopHq();
  app.quit();
});
