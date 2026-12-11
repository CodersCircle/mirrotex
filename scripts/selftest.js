// Dev-only: `npx electron scripts/selftest.js` – loads the real UI, exercises capture flows against a connected phone, writes screenshots.
const { app, BrowserWindow, ipcMain, clipboard, nativeImage, webContents } = require('electron');
const path = require('path'); const fs = require('fs');
const { Mirrotex } = require('../core');
const out = process.env.MX_OUT || path.join(require('os').tmpdir(), 'mx-selftest'); fs.mkdirSync(out, { recursive: true });
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 430, height: 920, show: true, webPreferences: { preload: path.join(__dirname, '../desktop/preload.js'), contextIsolation: true, sandbox: true, webviewTag: true } });
  win.webContents.on('console-message', (_e, lvl, msg) => console.log('[renderer]', lvl, msg));
  const core = new Mirrotex({ emit: (e, p) => { if (!win.isDestroyed()) win.webContents.send('mx-event', e, p); }, host: { copyImage: async (f) => clipboard.write({ image: nativeImage.createFromPath(f) }) } });
  const webH = {
    capture: async ({ wc }) => (await webContents.fromId(wc).capturePage()).toPNG(),
    emulate: async ({ wc, w, h, mobile }) => { const c = webContents.fromId(wc); if (mobile) c.enableDeviceEmulation({ screenPosition: process.env.MX_POS || 'mobile', screenSize: { width: w, height: h }, viewSize: { width: w, height: h }, deviceScaleFactor: 2, viewPosition: { x: 0, y: 0 }, scale: 1 }); else c.disableDeviceEmulation(); return true; },
  };
  ipcMain.handle('mx', (_e, m, a) => (m.startsWith('web.') && webH[m.slice(4)]) ? webH[m.slice(4)](a || {}) : core.invoke(m, a || {}));
  core.start();
  await win.loadFile(path.join(__dirname, '../ui/dist/index.html'));
  const shot = async (name) => fs.writeFileSync(path.join(out, name + '.png'), (await win.webContents.capturePage()).toPNG());
  const js = (c) => win.webContents.executeJavaScript(c);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(6000); await shot('01-home');
  console.log('frames drawn', await js('document.querySelector("#cv").width + "x" + document.querySelector("#cv").height'));
  for (const step of (process.env.MX_STEPS || '').split(',').filter(Boolean)) {
    console.log('step', step);
    if (step === 'more') await js('document.querySelector("#nMore").click()');
    if (step === 'settings') await js('document.querySelector("#nSet").click()');
    if (step === 'devices') await js('document.querySelector("#bDev").click()');
    if (step === 'close') await js('document.querySelector("#scrim").click()');
    if (step === 'shot') await js('document.querySelector("#bShot").click()');
    if (step === 'long') await js('document.querySelector("#bLong").click()');
    if (step === 'skin') await js('document.querySelector("#nSet").click()').then(() => wait(400)).then(() => js('document.querySelector(\'[data-k=skin]\').click()'));
    if (step === 'rec') await js('document.querySelector("#bRec").click()');
    if (step === 'tap') await js('(()=>{const c=document.querySelector("#cv").getBoundingClientRect();for(const t of ["pointerdown","pointerup"])document.querySelector("#cv").dispatchEvent(new PointerEvent(t,{clientX:c.left+c.width*0.5,clientY:c.top+c.height*0.5,pointerId:1,bubbles:true}))})()');
    if (step.startsWith('web=')) await js(`window.__mx.openWeb(${JSON.stringify(step.slice(4))})`);
    if (step === 'dbg') { const wv = await js('(()=>{const w=document.querySelector("webview");const r=w.getBoundingClientRect();return JSON.stringify([r.width,r.height,w.style.cssText, document.querySelector("#webwrap").style.cssText])})()'); console.log('WV', wv); console.log('INNER', await js('document.querySelector("webview").executeJavaScript("innerWidth+\\"x\\"+innerHeight")')); }
    if (step === 'tshot') { const t0 = Date.now(); const n0 = core.store.history.length; await js('document.querySelector("#bShot").click()'); while (core.store.history.length === n0 && Date.now() - t0 < 15000) await wait(50); console.log('SHOT_MS', Date.now() - t0); }
    if (step.startsWith('wait')) await wait(+step.slice(4));
    if (step.startsWith('snap')) await shot(step);
    await wait(900);
  }
  console.log('history', JSON.stringify(core.store.history.map((h) => [h.kind, h.files.length])));
  core.dispose(); app.quit();
});
