// Self-update for the portable Counter.exe. The page updates by itself (it is the live site);
// this is only for the window around it (main.cjs, preload.cjs), which lives inside the .exe.
//
// On start and every 6 hours: read counter-desktop.json on the apps-latest release. If its shellId
// differs from this build's, download the new exe in the background, check its SHA-256, and when
// Counter closes, a small script copies it over this exe (retrying until the file is free).
// The next start is the new version. Nothing is shown and billing never waits for it.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const BASE =
  process.env.COUNTER_UPDATE_BASE ||
  'https://github.com/TushitSharma2007/counter/releases/download/apps-latest/';
const EVERY_MS = 6 * 60 * 60 * 1000;

function ownShellId() {
  try {
    return require('./package.json').shellId || '';
  } catch {
    return '';
  }
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

let ready = null; // { file, exe }: a checked new exe waiting for Counter to close
let checking = false;

async function check(log) {
  // Only the portable build knows where its own .exe is; `electron .` in development never updates.
  const exe = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!exe || checking || ready) return;
  checking = true;
  try {
    const res = await fetch(`${BASE}counter-desktop.json`, { cache: 'no-store' });
    if (!res.ok) return;
    const manifest = await res.json();
    const shellId = String(manifest.shellId || '');
    const hash = String(manifest.sha256 || '').toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(shellId) || !/^[0-9a-f]{64}$/.test(hash)) return;
    if (shellId === ownShellId()) return;

    const file = path.join(app.getPath('temp'), `Counter-update-${shellId.slice(0, 12)}.exe`);
    const have = fs.existsSync(file) ? sha256(fs.readFileSync(file)) === hash : false;
    if (!have) {
      const download = await fetch(`${BASE}Counter-portable.exe`, { cache: 'no-store' });
      if (!download.ok) return;
      const body = Buffer.from(await download.arrayBuffer());
      // The release is replaced on every push: a file from a different build is skipped until next time.
      if (sha256(body) !== hash) return;
      fs.writeFileSync(`${file}.part`, body);
      fs.renameSync(`${file}.part`, file);
    }
    ready = { file, exe };
    log(`update ready: ${shellId.slice(0, 12)}`);
  } catch (error) {
    log(`update check failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    checking = false;
  }
}

/** Copies the new exe over the old one once this Counter has fully closed (the file is locked until then). */
function applyOnQuit() {
  if (!ready) return;
  const { file, exe } = ready;
  if (/["%^&|<>]/.test(file + exe)) return; // never build a script from an odd path
  const script = path.join(app.getPath('temp'), 'counter-update.cmd');
  fs.writeFileSync(
    script,
    [
      '@echo off',
      'for /l %%i in (1,1,90) do (',
      `  copy /y "${file}" "${exe}" >nul 2>&1 && goto done`,
      '  ping -n 2 127.0.0.1 >nul',
      ')',
      'exit /b 1',
      ':done',
      `del "${file}" >nul 2>&1`,
      '',
    ].join('\r\n'),
  );
  spawn('cmd.exe', ['/d', '/c', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  ready = null;
}

function startUpdater() {
  const log = (line) => {
    if (process.env.COUNTER_UPDATE_LOG) console.log(`[updater] ${line}`);
  };
  setTimeout(() => void check(log), 20_000);
  setInterval(() => void check(log), EVERY_MS).unref();
  app.on('will-quit', applyOnQuit);
}

module.exports = { startUpdater };
