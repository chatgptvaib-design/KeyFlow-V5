const { app, BrowserWindow, globalShortcut, clipboard, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

let win;
let online = false;
let checking = false;
let timer;
const { net } = require('electron');
async function checkOnline() {
  if (checking) return;
  checking = true;
  let connected = false;
  try {
    const response = await net.fetch('https://www.google.com/generate_204', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    connected = response.status === 204;
  } catch {}
  checking = false;
  if (connected !== online) {
    online = connected;
    if (!online) globalShortcut.unregisterAll();
    else registerBinds();
    if (win && !win.isDestroyed()) win.webContents.send('network:status', online);
  }
}

let binds = [];
const dataFile = () => path.join(app.getPath('userData'), 'binds.json');

function readBinds() {
  try { binds = JSON.parse(fs.readFileSync(dataFile(), 'utf8')); }
  catch { binds = []; }
  if (!Array.isArray(binds)) binds = [];
}
// Только клавиши, не нужные для обычного набора текста и ходьбы в игре.
const ALLOWED = /^(F([1-9]|1[01])|num[0-9])$/;

// PowerShell запускается один раз и ждёт команды, поэтому вставка без задержки.
const PASTE_SCRIPT = `
Add-Type -Namespace KeyFlow -Name Input -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);'
while ($null -ne [Console]::In.ReadLine()) {
  [KeyFlow.Input]::keybd_event(0x11,0x1D,0,[UIntPtr]::Zero)
  [KeyFlow.Input]::keybd_event(0x56,0x2F,0,[UIntPtr]::Zero)
  Start-Sleep -Milliseconds 40
  [KeyFlow.Input]::keybd_event(0x56,0x2F,2,[UIntPtr]::Zero)
  [KeyFlow.Input]::keybd_event(0x11,0x1D,2,[UIntPtr]::Zero)
}`;
let paster = null;
function startPaster() {
  if (paster || process.platform !== 'win32') return;
  const encoded = Buffer.from(PASTE_SCRIPT, 'utf16le').toString('base64');
  paster = spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  const current = paster;
  const drop = () => { if (paster === current) paster = null; };
  current.on('error', drop);
  current.on('exit', drop);
  current.stdin.on('error', drop);
}
// Ctrl+V в активное окно. Enter не нажимается.
function pasteText(text) {
  clipboard.writeText(String(text));
  startPaster();
  if (paster) paster.stdin.write('paste\n');
}
function registerBinds() {
  globalShortcut.unregisterAll();
  const failed = [];
  if (!online) return failed;
  for (const bind of binds) {
    if (!bind || typeof bind.key !== 'string' || typeof bind.message !== 'string') continue;
    let ok = false;
    if (ALLOWED.test(bind.key)) {
      try { ok = globalShortcut.register(bind.key.startsWith('num') ? 'num' + bind.key.slice(3) : bind.key, () => pasteText(bind.message)); }
      catch (e) { console.warn('Некорректная клавиша:', bind.key, e.message); }
    }
    if (!ok) failed.push(bind.key);
  }
  return failed;
}
function createWindow() {
  win = new BrowserWindow({
    width: 920, height: 760, minWidth: 360, minHeight: 560,
    backgroundColor: '#0b1020',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, webviewTag: true }
  });
  // Remote legal documents run in a separate, sandboxed guest without app privileges.
  win.webContents.on('will-attach-webview', (event, prefs, params) => {
    const allowed = new Set(['https://www.consultant.ru', 'https://base.garant.ru']);
    let url; try { url = new URL(params.src); } catch { event.preventDefault(); return; }
    if (!allowed.has(url.origin)) { event.preventDefault(); return; }
    delete prefs.preload; prefs.nodeIntegration = false; prefs.contextIsolation = true;
    prefs.sandbox = true; prefs.webSecurity = true;
    params.partition = 'persist:keyflow-laws';
  });
  win.loadFile('index.html');
}
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  ipcMain.handle('links:open', (_event, url) => {
    const allowed = [
      'https://www.consultant.ru/document/cons_doc_LAW_10699/',
      'https://www.consultant.ru/document/cons_doc_LAW_34661/',
      'https://www.consultant.ru/document/cons_doc_LAW_6300/',
      'https://base.garant.ru/3974912/'
    ];
    if (allowed.includes(url)) return require('electron').shell.openExternal(url);
  });
  ipcMain.handle('clipboard:copy', (_event, value) => { clipboard.writeText(String(value).slice(0, 1000000)); return true; });
  readBinds();
  ipcMain.handle('binds:load', () => ({ binds, failed: registerBinds() }));
  ipcMain.handle('binds:save', (_event, next) => {
    if (!Array.isArray(next)) return { ok: false };
    binds = next.filter(x => x && typeof x.key === 'string' && typeof x.message === 'string');
    fs.mkdirSync(path.dirname(dataFile()), { recursive: true });
    fs.writeFileSync(dataFile(), JSON.stringify(binds, null, 2), 'utf8');
    return { ok: true, failed: registerBinds() };
  });
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return;
    const allowed = new Set(['https://www.consultant.ru', 'https://base.garant.ru']);
    const guard = (event, url) => { try { if (!allowed.has(new URL(url).origin)) event.preventDefault(); } catch { event.preventDefault(); } };
    contents.on('will-navigate', guard);
    contents.on('will-redirect', guard);
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  ipcMain.handle('network:status', () => online);
  ipcMain.handle('network:retry', async () => { await checkOnline(); return online; });
  createWindow();
  checkOnline();
  timer = setInterval(checkOnline, 15000);
  startPaster();
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { win.restore(); win.focus(); } });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('will-quit', () => { clearInterval(timer); globalShortcut.unregisterAll(); if (paster) paster.kill(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });