'use strict';
// Electron side of Mirrotex Remote: owns the RemoteHost (signalling), the input injector and screen-source lookup.
const { screen, desktopCapturer, clipboard, Notification } = require('electron');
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
    injectorInfo: () => ({ ok: injector.available, error: injector.error }),
  };
  return { host, api, start: () => host.start(), stop: () => host.stop(), hasDevices: () => host.cfg.enabled && host.cfg.devices.some((d) => !d.pending) };
};
