'use strict';
// Mirrotex floating notes: an always-on-top bubble (hover → menu) that opens a handwriting / annotation editor
// and takes full-screen or area screenshots into notes. Notes live in <dataDir>/notes.
const { app, BrowserWindow, ipcMain, screen, desktopCapturer, globalShortcut, dialog, Notification, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const clip = require('./clipboard');

const BW = 64, EW = 190, ITEM = 46, MENU = 5 * ITEM + 10;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = function setupFloat({ dataDir, icon, getMain }) {
  const notesDir = path.join(dataDir, 'notes'); fs.mkdirSync(notesDir, { recursive: true });
  const cfgFile = path.join(dataDir, 'float.json');
  let cfg = { enabled: true, x: null, y: null };
  try { Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile, 'utf8'))); } catch (_) {}
  const saveCfg = () => { try { fs.writeFileSync(cfgFile, JSON.stringify(cfg)); } catch (_) {} };
  const webPreferences = { preload: path.join(__dirname, 'float', 'preload.js'), contextIsolation: true, sandbox: true };
  const page = (n) => path.join(__dirname, 'float', n);

  let bubble = null, editor = null, anchor = { x: 0, y: 0 }, expanded = false, up = false, left = false, drag = null, busy = false, pendingOpen = null;

  /* ------------------------------------------------------------ bubble */
  function startPos() {
    const ok = cfg.x != null && cfg.y != null && screen.getAllDisplays().some((d) => {
      const b = d.workArea; return cfg.x >= b.x - 10 && cfg.x <= b.x + b.width - 20 && cfg.y >= b.y - 10 && cfg.y <= b.y + b.height - 20;
    });
    if (ok) return { x: cfg.x, y: cfg.y };
    const wa = screen.getPrimaryDisplay().workArea;
    return { x: wa.x + wa.width - BW - 14, y: wa.y + Math.round(wa.height * 0.42) };
  }
  const bounds = (on) => ({
    x: on && left ? anchor.x - (EW - BW) : anchor.x, y: on && up ? anchor.y - MENU : anchor.y,
    width: on ? EW : BW, height: on ? BW + MENU : BW,
  });
  function layout(on) {
    if (!bubble || bubble.isDestroyed()) return;
    if (on) {
      const wa = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).workArea;
      up = anchor.y + BW + MENU > wa.y + wa.height;
      left = anchor.x + EW > wa.x + wa.width;
    }
    expanded = on;
    bubble.setBounds(bounds(on));
    bubble.webContents.send('fl:layout', { on, up, left });
  }
  function createBubble() {
    if (bubble && !bubble.isDestroyed()) return;
    anchor = startPos(); expanded = false;
    bubble = new BrowserWindow({
      ...bounds(false), frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false, maximizable: false,
      minimizable: false, fullscreenable: false, hasShadow: false, show: false, title: 'Mirrotex Notes bubble', webPreferences,
    });
    bubble.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform === 'darwin') bubble.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    bubble.loadFile(page('bubble.html'));
    bubble.once('ready-to-show', () => { if (cfg.enabled && !hiddenNow) bubble.showInactive(); });
    bubble.on('closed', () => { bubble = null; });
  }
  let hiddenNow = false; // 'Hide' from the bubble menu: hidden for this session only, it is back at the next launch
  function hideNow() {
    hiddenNow = true; if (bubble && !bubble.isDestroyed()) { layout(false); bubble.hide(); }
    if (api.onChange) { try { api.onChange(); } catch (_) {} }
    try { const n = new Notification({ title: 'Mirrotex bubble hidden', body: 'Bring it back with Ctrl+Alt+B, the tray icon menu, or click here.' }); n.on('click', () => setEnabled(true)); n.show(); } catch (_) {}
  }
  function setEnabled(on) {
    hiddenNow = false; cfg.enabled = !!on; saveCfg(); if (api.onChange) { try { api.onChange(); } catch (_) {} }
    if (on) { createBubble(); if (bubble) bubble.showInactive(); } else if (bubble && !bubble.isDestroyed()) { layout(false); bubble.hide(); }
    return cfg.enabled;
  }

  ipcMain.on('fl:hover', (e, on) => { if (bubble && e.sender === bubble.webContents && !drag && !busy) layout(!!on); });
  ipcMain.on('fl:drag-start', (e, p) => { drag = { sx: p.sx, sy: p.sy, ax: anchor.x, ay: anchor.y }; if (expanded) layout(false); });
  ipcMain.on('fl:drag-move', (e, p) => {
    if (!drag || !bubble || bubble.isDestroyed()) return;
    anchor = { x: Math.round(drag.ax + p.sx - drag.sx), y: Math.round(drag.ay + p.sy - drag.sy) };
    bubble.setBounds(bounds(false));
  });
  ipcMain.on('fl:drag-end', () => { if (drag) { drag = null; cfg.x = anchor.x; cfg.y = anchor.y; saveCfg(); } });
  ipcMain.on('fl:act', (e, a) => {
    if (a === 'hide') return hideNow();
    if (a === 'note') return openEditor({});
    if (a === 'list') return openEditor({ list: true });
    if (a === 'area' || a === 'full') return capture(a, {});
  });

  /* ------------------------------------------------------------ screenshots */
  async function grab(display) {
    const size = { width: Math.round(display.bounds.width * display.scaleFactor), height: Math.round(display.bounds.height * display.scaleFactor) };
    const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const idx = screen.getAllDisplays().findIndex((d) => d.id === display.id);
    const s = srcs.find((x) => String(x.display_id) === String(display.id)) || srcs[Math.max(0, idx)] || srcs[0];
    if (!s || s.thumbnail.isEmpty()) throw new Error('Screen capture failed (allow screen recording for Mirrotex)');
    return s.thumbnail;
  }
  function pickArea(display, img) {
    return new Promise((resolve) => {
      let finished = false;
      const w = new BrowserWindow({
        x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height, frame: false, alwaysOnTop: true,
        skipTaskbar: true, resizable: false, movable: false, fullscreenable: false, show: false, hasShadow: false, backgroundColor: '#000000', webPreferences,
      });
      w.setAlwaysOnTop(true, 'screen-saver');
      const done = (r) => {
        if (finished) return; finished = true;
        ipcMain.removeListener('fl:snip-done', h);
        try { w.destroy(); } catch (_) {}
        resolve(r);
      };
      const h = (e, r) => { if (e.sender === w.webContents) done(r); };
      ipcMain.on('fl:snip-done', h);
      w.on('closed', () => done(null));
      w.loadFile(page('snip.html'));
      w.webContents.once('did-finish-load', () => { w.webContents.send('fl:snip-init', { url: img.toDataURL() }); w.show(); w.focus(); });
    });
  }
  /** Saves a PNG under Pictures/Mirrotex Notes/<sub> and copies it to the clipboard; tells the user where it went. */
  async function deliverPng(buf, sub, prefix) {
    let file = null, copied = false;
    try {
      const dir = path.join(app.getPath('pictures'), 'Mirrotex Notes', sub); fs.mkdirSync(dir, { recursive: true });
      file = path.join(dir, prefix + '-' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + '.png'); fs.writeFileSync(file, buf);
    } catch (e) { console.error('save screenshot', e && e.message); file = null; }
    try { copied = await clip.writeImageBuffer(buf); } catch (e) { console.error('copy screenshot', e && e.message); }
    try {
      const body = (copied ? 'Copied to the clipboard' : 'Could not copy to the clipboard') + (file ? ' · saved in Pictures\\Mirrotex Notes' : ' · could not be saved');
      const n = new Notification({ title: 'Screenshot', body }); if (file) n.on('click', () => shell.showItemInFolder(file)); n.show();
    } catch (_) {}
    return { file, copied };
  }
  /** mode: 'area' | 'full'. to: 'new' (open a new note) or 'editor' (add into the open note). */
  async function capture(mode, { to = 'new' } = {}) {
    if (busy) return; busy = true;
    const hidden = [];
    for (const w of [bubble, editor]) if (w && !w.isDestroyed() && w.isVisible()) { hidden.push(w); w.hide(); }
    const restore = () => { for (const w of hidden) if (!w.isDestroyed()) { if (w === bubble) w.showInactive(); else w.show(); } };
    try {
      await sleep(260);
      const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      let img = await grab(d);
      if (mode === 'area') {
        const r = await pickArea(d, img);
        if (process.env.MX_DEBUG) console.log('snip rect', JSON.stringify(r), JSON.stringify(d.bounds), d.scaleFactor, JSON.stringify(img.getSize()));
        if (!r || r.w < 4 || r.h < 4) return restore();
        const k = img.getSize().width / d.bounds.width;
        const s = img.getSize();
        const x = Math.max(0, Math.round(r.x * k)), y = Math.max(0, Math.round(r.y * k));
        img = img.crop({ x, y, width: Math.max(1, Math.min(s.width - x, Math.round(r.w * k))), height: Math.max(1, Math.min(s.height - y, Math.round(r.h * k))) });
      }
      const png = img.toPNG();
      const out = await deliverPng(png, 'Screenshots', 'screenshot');
      const url = 'data:image/png;base64,' + png.toString('base64');
      restore();
      if (editor && !editor.isDestroyed()) { // a note is open: the screenshot goes on top of that note, never into a new one
        editor.show(); editor.focus(); editor.webContents.send('fl:add-image', { url, copied: out.copied, saved: !!out.file }); }
      else openEditor({ image: url, copied: out.copied, saved: !!out.file });
    } catch (e) {
      restore();
      dialog.showErrorBox('Mirrotex screenshot', String((e && e.message) || e));
    } finally { busy = false; }
  }
  ipcMain.handle('fl:snip', (e, a) => capture(a && a.mode === 'full' ? 'full' : 'area', { to: 'editor' }));

  /* ------------------------------------------------------------ editor window */
  function openEditor(payload) {
    if (editor && !editor.isDestroyed()) {
      if (editor.isMinimized()) editor.restore();
      editor.show(); editor.focus(); editor.webContents.send('fl:open', payload || {});
      return;
    }
    pendingOpen = payload || {};
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    editor = new BrowserWindow({
      width: Math.min(1200, wa.width), height: Math.min(960, wa.height), x: wa.x + Math.round((wa.width - Math.min(1200, wa.width)) / 2), y: wa.y + Math.round((wa.height - Math.min(960, wa.height)) / 2), minWidth: 700, minHeight: 440, title: 'Mirrotex Notes', backgroundColor: '#0f0f16', autoHideMenuBar: true, icon, webPreferences,
    });
    editor.setMenuBarVisibility(false);
    editor.loadFile(page('note.html'));
    editor.on('closed', () => { editor = null; });
  }
  ipcMain.handle('fl:init', () => { const p = pendingOpen || {}; pendingOpen = null; return p; });

  /* ------------------------------------------------------------ notes storage */
  const safe = (id) => String(id || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
  const fileOf = (id, ext) => path.join(notesDir, safe(id) + ext);
  ipcMain.handle('fl:notes-list', () => {
    const out = [];
    for (const f of fs.readdirSync(notesDir)) {
      if (!f.endsWith('.meta.json')) continue;
      try {
        const m = JSON.parse(fs.readFileSync(path.join(notesDir, f), 'utf8'));
        const png = fileOf(m.id, '.png');
        out.push({ id: m.id, title: m.title || '', updated: m.updated || 0, thumb: fs.existsSync(png) ? pathToFileURL(png).href + '?t=' + m.updated : '' });
      } catch (_) {}
    }
    return out.sort((a, b) => b.updated - a.updated);
  });
  ipcMain.handle('fl:note-load', (e, { id }) => { try { return fs.readFileSync(fileOf(id, '.note.json'), 'utf8'); } catch (_) { return null; } });
  ipcMain.handle('fl:note-save', (e, { id, title, json, png }) => {
    if (!safe(id)) return false;
    fs.writeFileSync(fileOf(id, '.note.json'), json);
    if (png) fs.writeFileSync(fileOf(id, '.png'), Buffer.from(String(png).replace(/^data:image\/png;base64,/, ''), 'base64'));
    fs.writeFileSync(fileOf(id, '.meta.json'), JSON.stringify({ id: safe(id), title: String(title || '').slice(0, 120), updated: Date.now() }));
    return true;
  });
  ipcMain.handle('fl:note-del', (e, { id }) => { for (const x of ['.note.json', '.png', '.meta.json']) { try { fs.unlinkSync(fileOf(id, x)); } catch (_) {} } return true; });
  ipcMain.handle('fl:copy-png', async (e, { png }) => { await clip.writeImageBuffer(Buffer.from(String(png).replace(/^data:image\/png;base64,/, ''), 'base64')); return true; });
  ipcMain.handle('fl:save-as', async (e, { png, name }) => {
    const r = await dialog.showSaveDialog(editor || undefined, { defaultPath: path.join(app.getPath('pictures'), (name || 'note') + '.png'), filters: [{ name: 'PNG image', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return '';
    fs.writeFileSync(r.filePath, Buffer.from(String(png).replace(/^data:image\/png;base64,/, ''), 'base64'));
    return r.filePath;
  });
  ipcMain.handle('fl:share', async (e, { png, title }) => {
    const m = getMain && getMain(); if (!m || m.isDestroyed()) return 'error';
    const name = (String(title || 'note').replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'note') + '.png';
    const b64 = String(png).replace(/^data:image\/png;base64,/, '');
    try { return await m.webContents.executeJavaScript('window.__mxShare ? window.__mxShare(' + JSON.stringify(name) + ',' + JSON.stringify(b64) + ') : "error"'); } catch (_) { return 'error'; }
  });
  ipcMain.handle('fl:note-shot', async (e, { png, title }) => {
    const base = String(title || 'note').replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'note';
    const r = await deliverPng(Buffer.from(String(png).replace(/^data:image\/png;base64,/, ''), 'base64'), '', base);
    return { path: r.file, copied: r.copied };
  });
  ipcMain.handle('fl:pin', (e, { on }) => { if (editor && !editor.isDestroyed()) editor.setAlwaysOnTop(!!on, 'floating'); return !!on; });

  /* ------------------------------------------------------------ lifecycle */
  function start() {
    createBubble();
    try {
      globalShortcut.register('CommandOrControl+Alt+N', () => openEditor({}));
      globalShortcut.register('CommandOrControl+Alt+A', () => capture('area', {}));
      globalShortcut.register('CommandOrControl+Alt+B', () => { if (cfg.enabled && !hiddenNow) hideNow(); else setEnabled(true); });
    } catch (_) {}
  }
  function stop() { try { globalShortcut.unregisterAll(); } catch (_) {} }

  const api = {
    start, stop,
    enabled: () => cfg.enabled,
    visible: () => cfg.enabled && !hiddenNow,
    api: {
      toggle: ({ on } = {}) => { const want = on == null ? !(cfg.enabled && !hiddenNow) : on; if (want) setEnabled(true); else hideNow(); return want; },
      state: () => ({ enabled: cfg.enabled && !hiddenNow }),
      notes: () => { openEditor({}); return true; },
      area: () => { capture('area', {}); return true; },
      full: () => { capture('full', {}); return true; },
    },
    openEditor, capture, setEnabled, showBubble: () => setEnabled(true), onChange: null,
  };
  return api;
};
