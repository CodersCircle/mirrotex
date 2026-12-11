'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { adb, sh, findAdb, adbArgs } = require('./adb');
const { sleep } = require('./util');

/* ---------- device info ---------- */
async function physicalSize(id) {
  const out = await sh(id, 'wm size');
  const m = String(out).match(/(?:Override|Physical) size:\s*(\d+)x(\d+)/g);
  const last = m && m[m.length - 1].match(/(\d+)x(\d+)/);
  if (!last) throw new Error('Cannot read screen size');
  return { w: +last[1], h: +last[2] };
}
async function rotation(id) {
  try {
    const out = await sh(id, 'dumpsys input | grep -m1 SurfaceOrientation');
    const m = String(out).match(/SurfaceOrientation:\s*(\d)/);
    return m ? +m[1] : 0;
  } catch (_) { return 0; }
}
async function logicalSize(id) {
  const [p, r] = await Promise.all([physicalSize(id), rotation(id)]);
  return r % 2 ? { w: p.h, h: p.w, rotation: r } : { w: p.w, h: p.h, rotation: r };
}
async function info(id) {
  const g = async (k) => String(await sh(id, 'getprop ' + k).catch(() => '')).trim();
  const [model, brand, release, sdk] = await Promise.all([g('ro.product.model'), g('ro.product.manufacturer'), g('ro.build.version.release'), g('ro.build.version.sdk')]);
  return { model, brand, release, sdk: +sdk || 0 };
}

/* ---------- screenshot ---------- */
async function screenshot(id) {
  const buf = await adb(id, ['exec-out', 'screencap', '-p'], { binary: true, timeout: 20000 });
  if (!buf || buf.length < 100) throw new Error('Empty screenshot (screen may be protected)');
  return buf;
}

/* ---------- live H.264 stream (adb screenrecord, no scrcpy needed) ---------- */
function fitSize(w, h, maxSize) {
  const s = Math.min(1, maxSize / Math.max(w, h));
  const even = (n) => Math.max(16, Math.round((n * s) / 8) * 8);
  return { w: even(w), h: even(h) };
}

class AndroidStream {
  constructor(id, opts, emit) {
    this.id = id; this.opts = opts; this.emit = emit; this.stopped = false; this.proc = null; this.rotation = null;
  }
  async start() {
    this.stopped = false;
    this.loop();
    this.rotTimer = setInterval(async () => {
      if (this.stopped) return;
      const r = await rotation(this.id);
      if (this.rotation !== null && r !== this.rotation) this.restart();
    }, 1500);
  }
  restart() { if (this.proc) try { this.proc.kill(); } catch (_) {} }
  stop() { this.stopped = true; clearInterval(this.rotTimer); this.restart(); }
  async loop() {
    let quickFails = 0;
    while (!this.stopped) {
      let ls;
      try { ls = await logicalSize(this.id); } catch (e) { this.emit('streamError', { id: this.id, message: String(e.message || e) }); return; }
      this.rotation = ls.rotation;
      const fit = fitSize(ls.w, ls.h, this.opts.maxSize || 1280);
      this.emit('streamInfo', { id: this.id, logicalW: ls.w, logicalH: ls.h, w: fit.w, h: fit.h, rotation: ls.rotation });
      const args = adbArgs(this.id, ['exec-out', 'screenrecord', '--output-format=h264', '--size', `${fit.w}x${fit.h}`, '--bit-rate', String(this.opts.bitrate || 8000000), '--time-limit', '180', '-']);
      const t0 = Date.now();
      let errText = '';
      await new Promise((resolve) => {
        const p = (this.proc = spawn(findAdb(), args, { windowsHide: true }));
        p.stdout.on('data', (d) => { if (!this.stopped) this.emit('frame', { id: this.id, kind: 'h264', data: d }); });
        p.stderr.on('data', (d) => { errText += d; });
        p.on('close', resolve); p.on('error', resolve);
      });
      if (this.stopped) return;
      quickFails = Date.now() - t0 < 2500 ? quickFails + 1 : 0;
      if (quickFails >= 4) { this.emit('streamError', { id: this.id, message: errText.trim() || 'screenrecord keeps stopping (screen protected or device locked?)' }); return; }
      await sleep(150);
    }
  }
}

/* ---------- input ---------- */
const KEYS = { back: 4, home: 3, recents: 187, enter: 66, delete: 67, tab: 61, escape: 111, up: 19, down: 20, left: 21, right: 22, volup: 24, voldown: 25, power: 26, camera: 27, wakeup: 224, sleep: 223, menu: 82, search: 84, space: 62, pageup: 92, pagedown: 93 };

function shellQuote(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }

async function input(id, a) {
  const r = Math.round;
  switch (a.type) {
    case 'tap': return sh(id, `input tap ${r(a.x)} ${r(a.y)}`);
    case 'swipe': return sh(id, `input swipe ${r(a.x1)} ${r(a.y1)} ${r(a.x2)} ${r(a.y2)} ${Math.max(40, Math.min(3000, r(a.duration || 250)))}`);
    case 'longpress': return sh(id, `input swipe ${r(a.x)} ${r(a.y)} ${r(a.x)} ${r(a.y)} 700`);
    case 'key': { const k = KEYS[a.key] || (/^\d+$/.test(String(a.key)) ? a.key : null); if (!k) throw new Error('Unknown key ' + a.key); return sh(id, `input keyevent ${k}`); }
    case 'text': {
      const t = String(a.text);
      // `input text` is ASCII only; %s = space. Fall back to clipboard-less skip for others.
      const safe = t.replace(/[^\x20-\x7e]/g, '').replace(/ /g, '%s').replace(/([\\"'`$&|;<>()*?!#~\[\]{}^])/g, '\\$1');
      return safe ? sh(id, `input text ${shellQuote(safe)}`) : null;
    }
    default: throw new Error('Unknown input ' + a.type);
  }
}

/* ---------- quick controls ---------- */
async function controlState(id) {
  const q = async (c) => String(await sh(id, c).catch(() => '')).trim();
  const [wake, touches, stay, night] = await Promise.all([
    q('dumpsys power | grep -m1 mWakefulness='), q('settings get system show_touches'),
    q('settings get global stay_on_while_plugged_in'), q('cmd uimode night'),
  ]);
  return { screenOn: /Awake/i.test(wake), touches: touches === '1', awake: stay !== '0' && stay !== 'null' && stay !== '', light: !/yes/i.test(night) };
}
async function control(id, action, value) {
  switch (action) {
    case 'volup': case 'voldown': case 'camera': case 'power': return input(id, { type: 'key', key: action });
    case 'screen': return input(id, { type: 'key', key: value ? 'wakeup' : 'sleep' });
    case 'touches': return sh(id, `settings put system show_touches ${value ? 1 : 0}`);
    case 'awake': return sh(id, `settings put global stay_on_while_plugged_in ${value ? 7 : 0}`);
    case 'light': return sh(id, `cmd uimode night ${value ? 'no' : 'yes'}`);
    default: throw new Error('Unknown control ' + action);
  }
}

/* ---------- apk install ---------- */
async function installApks(id, files) {
  if (!files.length) throw new Error('No APK files');
  const args = files.length > 1 ? ['install-multiple', '-r', ...files] : ['install', '-r', files[0]];
  const out = await adb(id, args, { timeout: 300000 });
  if (!/Success/i.test(out)) throw new Error(String(out).trim() || 'Install failed');
  return String(out).trim();
}

/* ---------- files ---------- */
async function ls(id, dir) {
  const out = await sh(id, `ls -1Ap ${shellQuote(dir)}`);
  const items = String(out).split(/\r?\n/).filter(Boolean).map((n) => (n.endsWith('/') ? { name: n.slice(0, -1), dir: true } : { name: n, dir: false }));
  items.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
  return items;
}
async function pull(id, remote, localDir) {
  fs.mkdirSync(localDir, { recursive: true });
  await adb(id, ['pull', remote, localDir], { timeout: 600000 });
  return path.join(localDir, path.posix.basename(remote));
}
async function push(id, local, remoteDir) {
  await adb(id, ['push', local, remoteDir.replace(/\/?$/, '/')], { timeout: 600000 });
}

/* ---------- logcat ---------- */
function logcat(id, onLines) {
  const p = spawn(findAdb(), adbArgs(id, ['logcat', '-v', 'brief', '-T', '200']), { windowsHide: true });
  let buf = '', pending = [], timer = setInterval(() => { if (pending.length) { onLines(pending); pending = []; } }, 200);
  p.stdout.on('data', (d) => { buf += d; const parts = buf.split(/\r?\n/); buf = parts.pop(); pending.push(...parts); });
  return () => { clearInterval(timer); try { p.kill(); } catch (_) {} };
}

async function shell(id, cmd) {
  return String(await adb(id, ['shell', cmd], { timeout: 30000, allowFail: true }));
}

module.exports = { info, logicalSize, physicalSize, rotation, screenshot, AndroidStream, input, KEYS, controlState, control, installApks, ls, pull, push, logcat, shell, fitSize };
