// SoundBoard – main process: window, saved board, file picking and global hotkeys.
const { app, BrowserWindow, ipcMain, dialog, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

// SOUNDBOARD_DATA lets you keep a board somewhere else (e.g. a USB stick)
if (process.env.SOUNDBOARD_DATA) app.setPath('userData', process.env.SOUNDBOARD_DATA);
const dataDir = () => app.getPath('userData');
const boardFile = () => path.join(dataDir(), 'board.json');
const soundsDir = () => path.join(dataDir(), 'sounds');

// Ubuntu runs Wayland by default, where Electron cannot register global hotkeys.
// Running through XWayland lets it register them (they fire at least while any X11 window,
// including SoundBoard, has focus; in-app hotkeys always work). Set SOUNDBOARD_WAYLAND=1 to opt out.
// The platform is chosen before this file runs, so restart once with the X11 flag when it is missing.
if (process.platform === 'linux' && !process.env.SOUNDBOARD_WAYLAND && !process.argv.some((a) => a.startsWith('--ozone-platform'))) {
  app.relaunch({ args: [...process.argv.slice(1), '--ozone-platform=x11'] });
  app.exit(0);
}

let win;
const failed = new Set(); // hotkeys the OS refused
let board = { sounds: [] }; // [{ id, name, file, hotkey }], settings
const DEFAULTS = { overlap: true, fadeIn: false, fadeOut: false, background: true };
const settings = () => ({ ...DEFAULTS, ...(board.settings || {}) });

function loadBoard() {
  try { board = JSON.parse(fs.readFileSync(boardFile(), 'utf8')); } catch { board = { sounds: [] }; }
  if (!Array.isArray(board.sounds)) board.sounds = [];
}
function saveBoard() {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = boardFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(board, null, 2));
  fs.renameSync(tmp, boardFile()); // atomic: a crash never leaves a half-written board
}

// what the window needs: each sound with a playable URL and whether its file still exists
function view() {
  return board.sounds.map((s) => ({
    ...s,
    url: s.file && fs.existsSync(s.file) ? pathToFileURL(s.file).href : null,
    hotkeyOk: !s.hotkey || !failed.has(s.hotkey),
  }));
}

// global hotkeys work even when SoundBoard is minimised or in the background
function registerHotkeys() {
  globalShortcut.unregisterAll();
  failed.clear();
  if (!settings().background) return; // hotkeys only while SoundBoard is focused (handled in the window)
  for (const s of board.sounds) {
    if (!s.hotkey) continue;
    let ok = false;
    try { ok = globalShortcut.register(s.hotkey, () => win?.webContents.send('play', s.id)); } catch { ok = false; }
    if (!ok) failed.add(s.hotkey); // still works while SoundBoard is focused (see renderer)
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 980, height: 680, minWidth: 560, minHeight: 420,
    backgroundColor: '#111214', title: 'SoundBoard', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'index.html'));
}

const find = (id) => board.sounds.find((s) => s.id === id);

ipcMain.handle('board:get', () => view());
ipcMain.handle('settings:get', () => settings());
ipcMain.handle('settings:set', (_e, patch) => {
  board.settings = settings();
  for (const k of ['overlap', 'fadeIn', 'fadeOut', 'background']) if (typeof patch?.[k] === 'boolean') board.settings[k] = patch[k];
  saveBoard();
  if ('background' in (patch || {})) registerHotkeys();
  return board.settings;
});

ipcMain.handle('sound:add', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose sounds', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] }],
  });
  if (r.canceled) return view();
  fs.mkdirSync(soundsDir(), { recursive: true });
  for (const src of r.filePaths) {
    const id = crypto.randomUUID();
    // keep a private copy so the button still works if the original file is moved or deleted
    const dest = path.join(soundsDir(), id + path.extname(src).toLowerCase());
    fs.copyFileSync(src, dest);
    board.sounds.push({ id, name: path.basename(src, path.extname(src)), file: dest, hotkey: '' });
  }
  saveBoard();
  return view();
});

ipcMain.handle('sound:replace', async (_e, id) => {
  const s = find(id);
  if (!s) return view();
  const r = await dialog.showOpenDialog(win, { title: 'Replace sound', properties: ['openFile'], filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] }] });
  if (r.canceled) return view();
  const src = r.filePaths[0];
  const dest = path.join(soundsDir(), crypto.randomUUID() + path.extname(src).toLowerCase());
  fs.mkdirSync(soundsDir(), { recursive: true });
  fs.copyFileSync(src, dest);
  if (s.file) fs.rmSync(s.file, { force: true });
  s.file = dest;
  saveBoard();
  return view();
});

ipcMain.handle('sound:rename', (_e, id, name) => {
  const s = find(id);
  if (s && typeof name === 'string' && name.trim()) { s.name = name.trim().slice(0, 60); saveBoard(); }
  return view();
});

ipcMain.handle('sound:hotkey', (_e, id, accel) => {
  const s = find(id);
  if (!s) return { ok: false, board: view() };
  accel = typeof accel === 'string' ? accel : '';
  if (accel && board.sounds.some((o) => o.id !== id && o.hotkey === accel)) {
    return { ok: false, error: `${accel} is already used by "${board.sounds.find((o) => o.hotkey === accel).name}".`, board: view() };
  }
  const before = s.hotkey;
  s.hotkey = accel;
  registerHotkeys();
  saveBoard();
  // the OS may refuse a global hotkey (taken by another program); it still works inside SoundBoard
  if (accel && failed.has(accel)) return { ok: true, warn: `${accel} only works while SoundBoard is in front. Another program may own it as a global shortcut.`, board: view() };
  return { ok: true, board: view() };
});

ipcMain.handle('sound:remove', (_e, id) => {
  const s = find(id);
  if (s) {
    if (s.file) fs.rmSync(s.file, { force: true });
    board.sounds = board.sounds.filter((o) => o.id !== id);
    saveBoard();
    registerHotkeys();
  }
  return view();
});

ipcMain.handle('sound:move', (_e, id, toIndex) => {
  const i = board.sounds.findIndex((s) => s.id === id);
  if (i < 0 || !Number.isInteger(toIndex)) return view();
  const [s] = board.sounds.splice(i, 1);
  board.sounds.splice(Math.max(0, Math.min(toIndex, board.sounds.length)), 0, s);
  saveBoard();
  return view();
});

// while the user is recording a new hotkey, the old ones must not fire
ipcMain.handle('hotkeys:pause', () => { globalShortcut.unregisterAll(); });
ipcMain.handle('hotkeys:resume', () => { registerHotkeys(); return view(); });

app.whenReady().then(() => {
  loadBoard();
  createWindow();
  registerHotkeys();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
