'use strict';
// Electron side of Mirrotex Remote: owns the RemoteHost (signalling), the input injector and screen-source lookup.
const { app, screen, desktopCapturer, clipboard, Notification, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const QRCode = require('qrcode');
const { RemoteHost } = require('../remote/host');
const { Injector } = require('../remote/input');

module.exports = function setupRemote({ dataDir, send }) {
  const host = new RemoteHost({ dataDir: dataDir || path.join(os.homedir(), '.mirrotex'), name: os.hostname() });
  const displays = () => screen.getAllDisplays();
  const injector = new Injector({
    copyText: (t) => clipboard.writeText(t),
    pointFor(idx, nx, ny) {
      const ds = displays(); const d = ds[idx] || screen.getPrimaryDisplay(); const b = d.bounds;
      const dip = { x: b.x + Math.min(0.9999, Math.max(0, nx)) * b.width, y: b.y + Math.min(0.9999, Math.max(0, ny)) * b.height };
      return process.platform === 'win32' ? screen.dipToScreenPoint(dip) : dip;
    },
  });

  host.on('status', () => send('remote:status', host.status()));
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
    turn: ({ v }) => { host.setTurn(v); return true; },
    relay: ({ url }) => { host.setRelay(url); return true; },
    signal: ({ sid, msg }) => host.send(sid, msg),
    sources,
    input: ({ sid, ev }) => { if (!host.canControl(sid)) return false; if (!injector.available) return false; injector.handle(ev); return true; },
    clip: ({ sid }) => (host.canControl(sid) ? clipboard.readText().slice(0, 200000) : ''),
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
    injectorInfo: () => ({ ok: injector.available, error: injector.error }),
  };
  return { host, api, start: () => host.start(), stop: () => host.stop(), hasDevices: () => host.cfg.enabled && host.cfg.devices.some((d) => !d.pending) };
};
