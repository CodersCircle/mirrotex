'use strict';
const { app, BrowserWindow, ipcMain, clipboard, nativeImage, shell, webContents, Menu } = require('electron');
const path = require('path');
const { Mirrotex } = require('../core');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let win, core;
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
      copyImage: async (file) => { const img = nativeImage.createFromPath(file); if (img.isEmpty()) throw new Error('bad image'); clipboard.write({ image: img }); },
      copyText: async (t) => clipboard.writeText(String(t)),
      reveal: (f) => shell.showItemInFolder(f),
      openExternal: (u) => shell.openExternal(u),
      // Standalone app: the clipboard (already filled by core) is the "attachment" target.
    },
  });
  ipcMain.handle('mx', async (_e, method, args) => {
    if (method.startsWith('web.') && web[method.slice(4)]) return web[method.slice(4)](args || {});
    return core.invoke(method, args || {});
  });
  core.start();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { if (core) core.dispose(); app.quit(); });
