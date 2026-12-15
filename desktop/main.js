'use strict';
const { app, BrowserWindow, ipcMain, clipboard, nativeImage, shell, webContents, Menu, Tray } = require('electron');
const path = require('path');
const { Mirrotex } = require('../core');
const clip = require('./clipboard');

// WebRTC: advertise real LAN IPs (not mDNS names) so phones on the same Wi-Fi can connect directly
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let win, core, remote, tray, floatNotes, quitting = false;
ipcMain.on('mx-version', (e) => { e.returnValue = app.getVersion(); });
const send = (e, p) => { if (win && !win.isDestroyed()) win.webContents.send('mx-event', e, p); };

function createWindow() {
  win = new BrowserWindow({
    width: 430, height: 920, minWidth: 330, minHeight: 560, backgroundColor: '#0b0b10', title: 'Mirrotex',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, webviewTag: true, backgroundThrottling: false },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'ui', 'dist', 'index.html'));
  win.webContents.on('will-attach-webview', (_e, wp) => { delete wp.preload; wp.nodeIntegration = false; wp.contextIsolation = true; });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

const web = {
  async capture({ wc }) { const w = webContents.fromId(wc); const img = await w.capturePage(); return img.toPNG(); },
  async wheel({ wc, x, y, deltaY }) { const w = webContents.fromId(wc); w.sendInputEvent({ type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: 0, deltaY, canScroll: true }); return true; },
  async emulate({ wc, w, h, mobile }) {
    const c = webContents.fromId(wc);
    if (mobile) c.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: { width: w, height: h }, viewSize: { width: w, height: h }, deviceScaleFactor: 2, viewPosition: { x: 0, y: 0 }, scale: 1 });
    else c.disableDeviceEmulation();
    return true;
  },
};

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  core = new Mirrotex({
    emit: send,
    host: {
      copyImage: (file) => clip.writeImageFile(file),
      copyText: (t) => clip.writeText(t),
      reveal: (f) => shell.showItemInFolder(f),
      openExternal: (u) => shell.openExternal(u),
      // Standalone app: the clipboard (already filled by core) is the "attachment" target.
    },
  });
  remote = require('./remote')({ dataDir: core.store.dir, send });
  ipcMain.handle('mx', async (_e, method, args) => {
    if (method.startsWith('remote.') && remote.api[method.slice(7)]) return remote.api[method.slice(7)](args || {});
    if (method.startsWith('float.') && floatNotes && floatNotes.api[method.slice(6)]) return floatNotes.api[method.slice(6)](args || {});
    if (method.startsWith('web.') && web[method.slice(4)]) return web[method.slice(4)](args || {});
    return core.invoke(method, args || {});
  });
  core.start();
  remote.start();
  createWindow();
  try { floatNotes = require('./float')({ getMain: () => win, dataDir: core.store.dir, icon: path.join(__dirname, '..', 'assets', 'icon.png') }); floatNotes.start(); } catch (e) { console.error('float notes', e); }
  // Keep serving paired phones when the window is closed: hide to the tray instead of quitting.
  win.on('close', (e) => { if (!quitting && (remote.hasDevices() || (floatNotes && floatNotes.enabled()))) { e.preventDefault(); win.hide(); } });
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png')).resize({ width: 18, height: 18 }));
    tray.setToolTip('Mirrotex v' + app.getVersion() + ' — phone remote is on');
    tray.on('click', () => { win.show(); win.focus(); });
    const mkMenu = () => Menu.buildFromTemplate([{ label: 'Open Mirrotex', click: () => { win.show(); win.focus(); } }, { type: 'separator' },
      { label: 'New note\tCtrl+Alt+N', click: () => floatNotes && floatNotes.openEditor({}) }, { label: 'Screenshot area\tCtrl+Alt+A', click: () => floatNotes && floatNotes.capture('area', {}) },
      { label: 'Show floating bubble\tCtrl+Alt+B', type: 'checkbox', checked: !!(floatNotes && floatNotes.visible()), click: (i) => { floatNotes && floatNotes.api.toggle({ on: i.checked }); } }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]);
    tray.setContextMenu(mkMenu()); if (floatNotes) floatNotes.onChange = () => tray.setContextMenu(mkMenu());
  } catch (_) {}
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('second-instance', () => { if (floatNotes) floatNotes.showBubble(); if (win) { if (!win.isVisible()) win.show(); if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => { quitting = true; if (floatNotes) floatNotes.stop(); });
app.on('window-all-closed', () => { if (remote) remote.stop(); if (core) core.dispose(); app.quit(); });
