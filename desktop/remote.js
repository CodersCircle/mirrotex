'use strict';
// Electron side of Mirrotex Remote: owns the RemoteHost (signalling), the input injector and screen-source lookup.
const { app, screen, desktopCapturer, clipboard, Notification, shell, powerSaveBlocker } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const QRCode = require('qrcode');
const { RemoteHost } = require('../remote/host');
const clip = require('./clipboard');
const { Injector } = require('../remote/input');
const { RemoteClient } = require('../remote/client');

module.exports = function setupRemote({ dataDir, send }) {
  const host = new RemoteHost({ dataDir: dataDir || path.join(os.homedir(), '.mirrotex'), name: os.hostname() });
  const displays = () => screen.getAllDisplays();
  const injector = new Injector({
    copyText: (t) => clip.writeText(t),
    pointFor(idx, nx, ny) {
      const ds = displays(); const d = ds[idx] || screen.getPrimaryDisplay(); const b = d.bounds;
      const dip = { x: b.x + Math.min(0.9999, Math.max(0, nx)) * b.width, y: b.y + Math.min(0.9999, Math.max(0, ny)) * b.height };
      return process.platform === 'win32' ? screen.dipToScreenPoint(dip) : dip;
    },
  });

  // keep the PC (and screen) awake so the phone can always connect
  // (display-sleep blocker also blocks system sleep; app-suspension is a second guard so Wi-Fi/mobile-data
  // links aren't dropped by idle power saving)
  let blockers = [];
  const applyAwake = () => {
    const want = !!host.cfg.keepAwake;
    if (want && !blockers.length) blockers = [powerSaveBlocker.start('prevent-display-sleep'), powerSaveBlocker.start('prevent-app-suspension')];
    if (!want && blockers.length) { blockers.forEach((b) => { try { powerSaveBlocker.stop(b); } catch (_) {} }); blockers = []; }
  };
  // after a sleep/resume or a network change, reconnect the relay at once
  try {
    const { powerMonitor } = require('electron');
    const rejoin = () => { if (host.cfg.enabled) setTimeout(() => { try { host.stop(); host.start(); } catch (_) {} }, 3000); };
    powerMonitor.on('resume', rejoin);
    powerMonitor.on('unlock-screen', () => {});
  } catch (_) {}
  // this PC as a viewer of another PC
  const client = new RemoteClient({ dataDir: dataDir || path.join(os.homedir(), '.mirrotex') });
  client.on('signal', (p) => send('client:signal', p));
  client.on('end', (p) => send('client:end', p));

  host.on('status', () => { applyAwake(); send('remote:status', host.status()); });
  applyAwake();
  host.on('signal', (p) => send('remote:signal', p));
  host.on('end', (p) => { injector.handle({ t: 'releaseAll' }); send('remote:end', p); });
  host.on('paired', (d) => { try { new Notification({ title: 'Mirrotex Remote', body: 'Phone paired' }).show(); } catch (_) {} });

  async function sources() {
    const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    const ds = displays();
    return ds.map((d, i) => {
      const s = srcs.find((x) => String(x.display_id) === String(d.id)) || srcs[i];
      return { i, id: s && s.id, w: Math.round(d.bounds.width * d.scaleFactor), h: Math.round(d.bounds.height * d.scaleFactor), primary: d.id === screen.getPrimaryDisplay().id, label: d.label || `Screen ${i + 1}` };
    });
  }

  const api = {
    status: () => host.status(),
    pair: () => host.startPairing(QRCode),
    cancel: () => { host.cancelPairing(); return true; },
    remove: ({ id }) => { host.removeDevice(id); return true; },
    control: ({ id, on }) => { host.setControl(id, on); return true; },
    enable: ({ on }) => { host.setEnabled(on); return true; },
    awake: ({ on, sid }) => { if (sid && !host.canControl(sid)) return false; host.setKeepAwake(on); return true; },
    turn: ({ v }) => { host.setTurn(v); return true; },
    relay: ({ url }) => { host.setRelay(url); return true; },
    signal: ({ sid, msg }) => host.send(sid, msg),
    sources,
    input: ({ sid, ev }) => { if (!host.canControl(sid)) return false; if (!injector.available) return false; injector.handle(ev); return true; },
    clip: async ({ sid }) => (host.canControl(sid) ? (await clip.readText()).slice(0, 200000) : ''),
    // a file pushed from the phone: saved to Downloads/Mirrotex
    saveFile: ({ sid, name, bytes }) => {
      if (!host.canControl(sid)) throw new Error('This phone is view-only');
      const dir = path.join(app.getPath('downloads'), 'Mirrotex'); fs.mkdirSync(dir, { recursive: true });
      const base = path.basename(String(name || 'file')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'file';
      const ext = path.extname(base), stem = path.basename(base, ext); let p = path.join(dir, base), n = 1;
      while (fs.existsSync(p)) p = path.join(dir, `${stem} (${n++})${ext}`);
      fs.writeFileSync(p, Buffer.from(bytes));
      try { const nt = new Notification({ title: 'File from phone', body: path.basename(p) }); nt.on('click', () => shell.showItemInFolder(p)); nt.show(); } catch (_) {}
      return p;
    },
    cList: () => client.list(),
    cAdd: ({ code }) => client.add(code),
    cRemove: ({ id }) => client.remove(id),
    cConnect: ({ id }) => client.connect(id),
    cEnd: ({ sid }) => { client.end(sid); return true; },
    cSignal: ({ sid, msg }) => client.send(sid, msg),
    cProbe: ({ id }) => client.probe(id),
    cWake: ({ id }) => client.wake(id),
    cMacs: ({ id, macs }) => { client.setMacs(id, macs); return true; },
    cSave: ({ name, bytes }) => api.saveFileTo(name, bytes),
    saveFileTo: (name, bytes) => {
      const dir = path.join(app.getPath('downloads'), 'Mirrotex'); fs.mkdirSync(dir, { recursive: true });
      const base = path.basename(String(name || 'file')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'file';
      const ext = path.extname(base), stem = path.basename(base, ext); let p = path.join(dir, base), n = 1;
      while (fs.existsSync(p)) p = path.join(dir, `${stem} (${n++})${ext}`);
      fs.writeFileSync(p, Buffer.from(bytes));
      try { const nt = new Notification({ title: 'File received', body: path.basename(p) }); nt.on('click', () => shell.showItemInFolder(p)); nt.show(); } catch (_) {}
      return p;
    },
    injectorInfo: () => ({ ok: injector.available, error: injector.error }),
  };
  return { host, api, start: () => host.start(), stop: () => { client.stop(); host.stop(); }, hasDevices: () => host.cfg.enabled && host.cfg.devices.some((d) => !d.pending) };
};
