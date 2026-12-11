'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DeviceWatcher } = require('./devices');
const android = require('./android');
const ios = require('./ios');
const web = require('./web');
const clip = require('./clip');
const { Store } = require('./store');
const screen = require('./screen');
const { ensureDir, defaultDataDir, stamp, which } = require('./util');
const { findAdb } = require('./adb');

/**
 * Host-agnostic engine. A host (Electron main / VS Code extension) supplies:
 *   emit(event, payload)   – push events to the UI
 *   host.copyImage(file)   – put an image on the system clipboard (default: native tools)
 *   host.copyText(text)
 *   host.attach(item)      – try to attach item.files to an AI-agent chat; return a short status string or null
 */
class Mirrotex {
  constructor({ dataDir, emit, host = {} }) {
    this.store = new Store(dataDir || defaultDataDir());
    this.emitRaw = emit;
    this.host = host;
    this.watcher = new DeviceWatcher((e, p) => this.emit(e, p));
    this.stream = null; this.iosStop = null; this.logStop = null; this.streamId = null;
  }
  emit(e, p) { try { this.emitRaw(e, p); } catch (_) {} }
  start() { this.watcher.start(); }
  dispose() { this.watcher.stop(); this.stopStream(); this.stopLog(); web.stopProxies(); }
  device(id) { return this.watcher.list.find((d) => d.id === id); }
  isIos(id) { const d = this.device(id); return !!d && d.platform === 'ios'; }

  stopStream() {
    if (this.stream) { this.stream.stop(); this.stream = null; }
    if (this.iosStop) { this.iosStop(); this.iosStop = null; }
    this.streamId = null;
  }
  stopLog() { if (this.logStop) { this.logStop(); this.logStop = null; } }

  async copyImage(file) { return this.host.copyImage ? this.host.copyImage(file) : clip.copyImageFile(file); }

  /** Common tail of every capture: save → history → clipboard (default) → agent chat attach. */
  async finishCapture({ kind, files, thumb, title, dirOwned, clipFile }) {
    const item = this.store.addHistory({ kind, files, thumb, title, dirOwned });
    let note = '';
    try { await this.copyImage(clipFile || files[0]); note = 'Copied to clipboard'; } catch (e) { note = 'Saved (clipboard failed: ' + (e.message || e) + ')'; }
    if (this.host.attach) { try { const r = await this.host.attach(item); if (r) note = r; } catch (_) {} }
    this.emit('history', this.store.history);
    return { item, note };
  }

  async invoke(method, a = {}) {
    switch (method) {
      case 'boot': {
        return {
          devices: this.watcher.list, warnings: this.watcher.warnings, history: this.store.history, settings: this.store.getSettings(),
          adb: !!findAdb(), dataDir: this.store.dir, platform: process.platform,
        };
      }
      case 'listDevices': return this.watcher.list;
      case 'info': return this.isIos(a.id) ? { model: this.device(a.id).model, view: true } : android.info(a.id);
      case 'startStream': {
        this.stopStream();
        this.streamId = a.id;
        if (this.isIos(a.id)) {
          this.iosStop = ios.startStream(a.id,
            (png) => this.emit('frame', { id: a.id, kind: 'png', data: png }),
            (e) => this.emit('streamError', { id: a.id, message: String(e.message || e) }));
          return { viewOnly: true };
        }
        this.stream = new android.AndroidStream(a.id, { maxSize: a.maxSize, bitrate: a.bitrate }, (e, p) => this.emit(e, p));
        this.stream.start();
        return { viewOnly: false };
      }
      case 'stopStream': this.stopStream(); return true;
      case 'input': if (this.isIos(a.id)) throw new Error('iPhone is view-only'); return android.input(a.id, a);
      case 'controlState': return android.controlState(a.id);
      case 'control': return android.control(a.id, a.action, a.value);
      case 'rawShot': // full-resolution PNG bytes for the renderer (crop / long-shot stitching)
        return this.isIos(a.id) ? ios.screenshot(a.id) : android.screenshot(a.id);
      case 'screenLabel': return screen.label(a);
      case 'saveCapture': {
        const ext = a.mime === 'image/jpeg' ? 'jpg' : 'png';
        const kind = a.kind || 'shot';
        const pre = { shot: 'screenshot', crop: 'crop', long: 'long-screenshot' }[kind] || kind;
        const file = this.store.saveFile(`${pre}${a.slug ? '-of-' + a.slug : ''}.${ext}`, a.bytes);
        return this.finishCapture({ kind: a.kind || 'shot', files: [file], thumb: a.thumb, title: a.title });
      }
      case 'saveRecording': {
        const dir = ensureDir(path.join(this.store.capDir, `mirrotex-${stamp()}-recording${a.slug ? '-of-' + a.slug : ''}`));
        const files = [];
        if (a.video) fs.writeFileSync(path.join(dir, 'recording.webm'), Buffer.from(a.video));
        (a.sheets || []).forEach((b, i) => { const f = path.join(dir, `storyboard-${i + 1}.png`); fs.writeFileSync(f, Buffer.from(b)); files.push(f); });
        const tl = path.join(dir, 'timeline.md'); fs.writeFileSync(tl, a.timeline || '');
        files.push(tl);
        return this.finishCapture({ kind: 'recording', files, thumb: a.thumb, title: a.title, dirOwned: dir, clipFile: files[0] });
      }
      case 'installApk': {
        const tmp = ensureDir(path.join(os.tmpdir(), 'mx-apk-' + Date.now()));
        const paths = [];
        for (const f of a.files) { if (f.path) paths.push(f.path); else { const p = path.join(tmp, path.basename(f.name)); fs.writeFileSync(p, Buffer.from(f.bytes)); paths.push(p); } }
        try { return await android.installApks(a.id, paths); } finally { fs.rm(tmp, { recursive: true, force: true }, () => {}); }
      }
      case 'ls': return android.ls(a.id, a.dir || '/sdcard');
      case 'pull': return android.pull(a.id, a.remote, path.join(os.homedir(), 'Downloads', 'Mirrotex'));
      case 'logcatStart': this.stopLog(); this.logStop = android.logcat(a.id, (lines) => this.emit('logcat', lines)); return true;
      case 'logcatStop': this.stopLog(); return true;
      case 'shell': return android.shell(a.id, a.cmd);
      case 'history': return this.store.history;
      case 'historyCopy': { const h = this.store.get(a.id); if (!h) return false; if (h.kind === 'text') await (this.host.copyText ? this.host.copyText(h.title) : Promise.resolve()); else await this.copyImage(h.files.find((f) => /\.(png|jpe?g)$/i.test(f)) || h.files[0]); return true; }
      case 'historyAttach': { const h = this.store.get(a.id); if (!h) return null; const r = this.host.attach ? await this.host.attach(h) : null; return r || 'Copied — paste into your chat'; }
      case 'historyReveal': { const h = this.store.get(a.id); if (h && this.host.reveal) this.host.reveal(h.files[0]); return true; }
      case 'historyDelete': this.store.remove(a.id); this.emit('history', this.store.history); return true;
      case 'historyClear': this.store.clear(); this.emit('history', this.store.history); return true;
      case 'historyImage': { const h = this.store.get(a.id); if (!h) return null; const f = h.files.find((x) => /\.(png|jpe?g)$/i.test(x)); return f ? fs.readFileSync(f) : null; }
      case 'getSettings': return this.store.getSettings();
      case 'setSettings': return this.store.setSettings(a);
      case 'resetSettings': return this.store.resetSettings();
      case 'web.normalize': { const url = web.normalizeUrl(a.url); return { url, local: web.isLocal(url) }; }
      case 'web.proxy': return web.startProxy(web.normalizeUrl(a.url));
      case 'web.shot': return web.webShot(web.normalizeUrl(a.url), a);
      case 'web.scan': return web.scanPorts();
      case 'web.browserFound': return !!web.findBrowser();
      case 'openExternal': if (this.host.openExternal) this.host.openExternal(a.url); return true;
      default: throw new Error('Unknown method ' + method);
    }
  }
}

module.exports = { Mirrotex };
