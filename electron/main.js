// Lumen – Electron-hovedprosess: kontrollvindu + fullskjerm prosjektorutgang.
import { app, BrowserWindow, ipcMain, screen, powerSaveBlocker, session, Menu, dialog, shell, net } from 'electron';
import fs from 'node:fs';
import updaterPkg from 'electron-updater';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCore, APP_INFO } from '../server/core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.setName('Lumen');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) app.quit();

let core, control = null, output = null, blocker = null, forceQuit = false;
const base = () => `http://127.0.0.1:${core.port}`;

function displayList() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id, label: d.label || `Skjerm ${i + 1}`, width: d.size.width, height: d.size.height,
    scaleFactor: d.scaleFactor, primary: d.id === primary, bounds: d.bounds,
  }));
}

function createControl() {
  control = new BrowserWindow({
    width: 1600, height: 980, minWidth: 1180, minHeight: 720,
    backgroundColor: '#0b0c0e', title: appTitle(), show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: false },
  });
  control.once('ready-to-show', () => control.show());
  control.on('page-title-updated', (e) => { e.preventDefault(); control.setTitle(appTitle()); });
  // Lenker og e-post åpnes i nettleser/e-postprogram, aldri inne i Lumen
  control.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  control.loadURL(base() + '/control');
  control.webContents.on('render-process-gone', () => setTimeout(() => control && !control.isDestroyed() && control.reload(), 500));
  control.on('close', (e) => {
    if (!forceQuit && output && !output.isDestroyed()) {
      const r = dialog.showMessageBoxSync(control, { type: 'question', buttons: ['Avslutt', 'Avbryt'], defaultId: 1, cancelId: 1, message: 'Avslutte Lumen?', detail: 'Prosjektorutgangen lukkes også.' });
      if (r === 1) { e.preventDefault(); return; }
    }
  });
  control.on('closed', () => { control = null; output?.destroy(); app.quit(); });
}

function appTitle() { return `Lumen ${APP_INFO.version}${APP_INFO.channel ? ' ' + APP_INFO.channel : ''}`; }
function openExternal(url) { if (/^(https:|mailto:)/i.test(String(url))) shell.openExternal(url); }

// ---------- Automatisk oppdatering ----------
// Ny versjon lastes ned i bakgrunnen og installeres når Lumen avsluttes – aldri midt i en forestilling.
const update = { state: 'idle', version: null, progress: 0, error: null };
let updater = null;
function sendUpdate() { control?.webContents.send('update', update); }
// Mac: automatisk installasjon krever en app signert med Apple-utviklerkonto. Uten det sjekker vi bare
// GitHub etter nyere versjon og lenker til nedlastingen.
const isMacOS = process.platform === 'darwin';
const cmpVer = (a, b) => { const x = a.split(/[.-]/).map(Number), y = b.split(/[.-]/).map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
async function checkManual() {
  try {
    // «build»-delen av package.json tas ikke med i den ferdige appen, så GitHub-adressen ligger under «lumen».
    const pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'));
    const repo = pkg.lumen?.updateRepo || 'andresentrygve-lgtm/lumen';
    Object.assign(update, { state: 'checking', error: null }); sendUpdate();
    const r = await net.fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { 'User-Agent': 'Lumen', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rel = await r.json();
    const v = String(rel.tag_name || '').replace(/^v/, '');
    if (v && cmpVer(v, app.getVersion()) > 0) Object.assign(update, { state: 'manual', version: v, url: rel.html_url });
    else update.state = 'current';
  } catch (e) { Object.assign(update, { state: 'error', error: String(e?.message || e) }); }
  sendUpdate();
}
function setupUpdater() {
  if (!app.isPackaged) { update.state = 'dev'; return; }
  if (isMacOS) {
    setTimeout(checkManual, 15000);
    setInterval(checkManual, 4 * 3600 * 1000);
    return;
  }
  updater = updaterPkg.autoUpdater;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => { Object.assign(update, { state: 'checking', error: null }); sendUpdate(); });
  updater.on('update-not-available', () => { Object.assign(update, { state: 'current' }); sendUpdate(); });
  updater.on('update-available', (i) => { Object.assign(update, { state: 'downloading', version: i.version, progress: 0 }); sendUpdate(); });
  updater.on('download-progress', (p) => { update.progress = p.percent / 100; sendUpdate(); });
  updater.on('update-downloaded', (i) => { Object.assign(update, { state: 'ready', version: i.version }); sendUpdate(); });
  updater.on('error', (e) => { Object.assign(update, { state: 'error', error: String(e?.message || e).split('\n')[0] }); sendUpdate(); });
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, 15000);
  setInterval(check, 4 * 3600 * 1000);
}

function openOutput(displayId) {
  const displays = screen.getAllDisplays();
  const d = displays.find((x) => x.id === displayId) || displays.find((x) => x.id !== screen.getPrimaryDisplay().id) || displays[0];
  const single = displays.length === 1;
  if (output && !output.isDestroyed()) output.destroy();
  output = new BrowserWindow({
    x: d.bounds.x + (single ? 80 : 0), y: d.bounds.y + (single ? 80 : 0),
    width: single ? 960 : d.bounds.width, height: single ? 540 : d.bounds.height,
    frame: false, fullscreen: !single && !isMacOS, backgroundColor: '#000000', show: false,
    autoHideMenuBar: true, skipTaskbar: !single, title: 'Lumen – Utgang', resizable: true,
    webPreferences: { backgroundThrottling: false, contextIsolation: true },
  });
  output.setMenu(null);
  if (!single) { output.setAlwaysOnTop(true, 'screen-saver'); output.setVisibleOnAllWorkspaces?.(true); }
  output.once('ready-to-show', () => { output.showInactive(); if (isMacOS && !single) output.setSimpleFullScreen(true); });
  output.loadURL(base() + '/output');
  // Gjenopprett automatisk hvis utgangen krasjer eller henger
  output.webContents.on('render-process-gone', () => setTimeout(() => output && !output.isDestroyed() && output.reload(), 300));
  output.on('unresponsive', () => output.reload());
  output.on('closed', () => { output = null; });
  core.settings.outputDisplayId = d.id; core.saveSettings();
  return { displayId: d.id };
}

app.whenReady().then(async () => {
  core = await startCore({ dataDir: path.join(app.getPath('userData'), 'data') });
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'audioCapture', 'fullscreen'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => ['media', 'audioCapture'].includes(perm));
  blocker = powerSaveBlocker.start('prevent-display-sleep');

  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'Rediger', submenu: [{ role: 'cut', label: 'Klipp ut' }, { role: 'copy', label: 'Kopier' }, { role: 'paste', label: 'Lim inn' }, { role: 'selectAll', label: 'Merk alt' }] },
    { label: 'Vis', submenu: [{ role: 'reload', label: 'Last inn på nytt' }, { role: 'toggleDevTools', label: 'Utviklerverktøy' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Fullskjerm' }] },
    { label: 'Utgang', submenu: [
      { label: 'Åpne utgang', accelerator: 'CmdOrCtrl+Shift+O', click: () => openOutput(core.settings.outputDisplayId) },
      { label: 'Lukk utgang', click: () => output?.destroy() },
    ] },
  ]));

  ipcMain.handle('displays', () => displayList());
  ipcMain.handle('app:info', () => ({ ...APP_INFO, electron: process.versions.electron, chrome: process.versions.chrome, os: `${process.platform} ${process.getSystemVersion?.() || ''}`.trim(), packaged: app.isPackaged }));
  ipcMain.handle('open-external', (e, url) => openExternal(url));
  ipcMain.handle('update:state', () => update);
  ipcMain.handle('update:check', () => { if (updater) updater.checkForUpdates().catch(() => {}); else if (isMacOS && app.isPackaged) checkManual(); return update; });
  ipcMain.handle('update:install', () => { if (update.state === 'ready') { forceQuit = true; setImmediate(() => updater.quitAndInstall(true, true)); } });
  ipcMain.handle('output:open', (e, id) => openOutput(id));
  ipcMain.handle('output:close', () => { output?.destroy(); output = null; });
  ipcMain.handle('output:fullscreen', () => {
    if (!output) return;
    if (isMacOS) output.setSimpleFullScreen(!output.isSimpleFullScreen());
    else output.setFullScreen(!output.isFullScreen());
  });
  ipcMain.handle('output:info', () => ({ open: !!output && !output.isDestroyed(), displayId: core.settings.outputDisplayId }));
  const notify = () => control?.webContents.send('displays-changed', displayList());
  screen.on('display-added', (e, d) => { notify(); if (d.id === core.settings.outputDisplayId && !output) openOutput(d.id); });
  screen.on('display-removed', notify);

  createControl();
  setupUpdater();
  // Åpne utgang automatisk hvis en ekstra skjerm er koblet til
  if (screen.getAllDisplays().length > 1) openOutput(core.settings.outputDisplayId);
});

app.on('second-instance', () => { if (control) { if (control.isMinimized()) control.restore(); control.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', async (e) => {
  if (core && !app.__flushed) { e.preventDefault(); app.__flushed = true; await core.close().catch(() => {}); if (blocker !== null) powerSaveBlocker.stop(blocker); app.quit(); }
});
