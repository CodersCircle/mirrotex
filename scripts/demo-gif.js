// Dev-only: `npx electron scripts/demo-gif.js out.gif` – drives the real app against a connected phone and records the window to a GIF.
const { app, BrowserWindow, ipcMain, clipboard, nativeImage } = require('electron');
const path = require('path'); const fs = require('fs');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');
const { Mirrotex } = require('../core');
const out = process.argv[2] || 'demo.gif';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 430, height: 920, show: true, webPreferences: { preload: path.join(__dirname, '../desktop/preload.js'), contextIsolation: true, sandbox: true } });
  const core = new Mirrotex({ dataDir: path.join(require('os').tmpdir(), 'mx-demo'), emit: (e, p) => { if (!win.isDestroyed()) win.webContents.send('mx-event', e, p); }, host: { copyImage: async (f) => clipboard.write({ image: nativeImage.createFromPath(f) }) } });
  ipcMain.handle('mx', (_e, m, a) => core.invoke(m, a || {}));
  core.start(); await win.loadFile(path.join(__dirname, '../ui/dist/index.html'));
  const js = (c) => win.webContents.executeJavaScript(c); const click = (s) => js(`document.querySelector(${JSON.stringify(s)}).click()`);
  await wait(5000); // let the device connect before recording
  const enc = GIFEncoder(); const W = 300; let stop = false, n = 0;
  const cap = (async () => { while (!stop) { const t = Date.now(); const img = (await win.webContents.capturePage()).resize({ width: W, quality: 'best' }); const { width, height } = img.getSize(); const bgra = img.toBitmap(); const rgba = new Uint8Array(bgra.length); for (let i = 0; i < bgra.length; i += 4) { rgba[i] = bgra[i + 2]; rgba[i + 1] = bgra[i + 1]; rgba[i + 2] = bgra[i]; rgba[i + 3] = 255; } const p = quantize(rgba, 128); enc.writeFrame(applyPalette(rgba, p), width, height, { palette: p, delay: 140 }); n++; await wait(Math.max(0, 140 - (Date.now() - t))); } })();
  await wait(2500);                                  // live mirror
  await click('#bShot'); await wait(2200);           // full screenshot → clipboard strip
  await click('#nSet'); await wait(1200); await js('document.querySelector("[data-k=skin]").click()'); await wait(900); await click('#scrim'); await wait(1500); // device skin
  await js('document.querySelector("#nSet").click()'); await wait(500); await js('document.querySelector("[data-k=skin]").click()'); await wait(400); await click('#scrim'); await wait(900);
  await click('#nMore'); await wait(1800); await click('#scrim'); await wait(1000);
  stop = true; await cap; enc.finish(); fs.writeFileSync(out, Buffer.from(enc.bytes())); console.log('frames', n, 'bytes', fs.statSync(out).size);
  core.dispose(); app.quit();
});
