import './style.css';
import { icon } from './icons.js';
import { H264Player } from './h264.js';
import { findShift, fixedBottom } from './stitch.js';
import { createRemote } from './remote.js';

const MX = window.MX;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toU8 = (x) => (x instanceof Uint8Array ? x : x && x.type === 'Buffer' ? new Uint8Array(x.data) : x instanceof ArrayBuffer ? new Uint8Array(x) : x && x.buffer ? new Uint8Array(x.buffer) : x);

const DEFAULTS = { quality: 1280, bitrate: 8, fps: 30, cursor: 'hand', touchInput: true, showTaps: false, persistent: false, keyMap: false, skin: false, bg: 0, skinColor: '#333343', lastDevice: null, webRecent: [], clipOpen: true, preset: 0 };
const QUALITY = [['Low', 720], ['Medium', 960], ['Default', 1280], ['High', 1920]];
const BG = [['Midnight', '#15151d', '#0b0b10'], ['Violet', '#3a2380', '#0f0a24'], ['Ocean', '#0f4c75', '#070f1c'], ['Sunset', '#7a2f4d', '#1a0b14'], ['Forest', '#1d5a46', '#08130f'], ['Slate', '#2a2d36', '#111216']];
const SKINS = ['#333343', '#1b1b1f', '#7B45F6', '#e9e6f0', '#2b6cff', '#d6336c', '#2f9e44'];
const PRESETS = [['iPhone 15', 393, 852, true], ['Pixel 8', 412, 915, true], ['iPad mini', 744, 1133, true], ['Laptop', 1280, 800, false]];
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const S = {
  devices: [], warnings: [], dev: null, logical: null, viewOnly: false, history: [], cfg: { ...DEFAULTS }, ctl: {}, adb: true,
  web: null, mode: 'operate', rec: null, ripples: [], sheet: null, setOpen: null, busy: false, fileDir: '/sdcard', platform: 'win32', crop: null,
};
const CAPS = MX.caps || {};
let remote = null; // phone → PC remote (desktop app only), created once the sheet helpers exist

/* ------------------------------------------------------------------ skeleton */
const SKIN_SVG = `<svg class="skin" viewBox="466 394 1068 2152" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M1515.373,736h-2.023V523.86c0-70.339-57.021-127.36-127.359-127.36H614.009c-70.339,0-127.36,57.021-127.36,127.36V736h-2.022c-9.183,0-16.627,7.444-16.627,16.627v146.745c0,9.183,7.444,16.627,16.627,16.627h2.022v35h-2.022c-9.183,0-16.627,7.444-16.627,16.627v146.745c0,9.183,7.444,16.627,16.627,16.627h2.022v1285.141c0,70.338,57.021,127.359,127.36,127.359h771.981c70.339,0,127.359-57.021,127.359-127.359V1006h2.023c9.183,0,16.627-7.444,16.627-16.627V752.627C1532,743.444,1524.556,736,1515.373,736z M1372.846,2512H627.154c-57.131,0-103.444-46.313-103.444-103.444V531.444C523.71,474.314,570.023,428,627.154,428h745.691c57.13,0,103.443,46.313,103.443,103.444v1877.111C1476.289,2465.687,1429.976,2512,1372.846,2512z"/></svg>`;

document.body.innerHTML = `
<div id="app">
  <header class="top">
    <button class="tbtn" id="bShot" title="Screenshot (full screen)">${icon('camera', 20)}<span>Screen</span></button>
    <button class="tbtn" id="bCrop" title="Crop screenshot">${icon('crop', 20)}<span>Crop</span></button>
    <button class="tbtn" id="bLong" title="Long scrolling screenshot">${icon('scroll', 20)}<span>Long</span></button>
    <button class="tbtn rec" id="bRec" title="Record screen">${icon('video', 20)}<span>Record</span></button>
    <button class="tbtn" id="bClip" title="Clipboard history">${icon('clipboard', 20)}<span>Clips</span><i class="badge" id="clipCount" hidden></i></button>
    <button class="tbtn" id="bNotes" title="Floating notes + screenshots (Ctrl+Alt+N)" hidden>${icon('palette', 20)}<span>Notes</span></button>
    <div class="devtag" id="devTag"><span id="subtitle">No device</span><button id="bCopyId" title="Copy device ID" hidden>${icon('copy', 14)}</button></div>
  </header>
  <main id="stage">
    <div id="dev">${SKIN_SVG}<div id="screen"><canvas id="cv"></canvas><div class="webwrap" id="webwrap" hidden></div><canvas id="fx"></canvas></div></div>
    <div id="empty"></div>
    <div id="overlay"></div>
    <div id="spinner"><div id="spinText">Working…</div></div>
  </main>
  <section id="clips"><div class="row" id="clipRow"></div></section>
  <footer class="bar">
    <button class="pill-dev" id="bDev" title="Devices"><i class="led" id="led"></i><b id="devName">Devices</b>${icon('down', 14)}</button>
    <button class="ib" id="nBack" title="Back">${icon('back', 20)}</button>
    <button class="ib" id="nHome" title="Home">${icon('home', 20)}</button>
    <button class="ib" id="nRecents" title="Recents">${icon('recents', 19)}</button>
    <button class="ib red" id="nRec" title="Record">${icon('recents', 19)}</button>
    <button class="ib" id="nShot" title="Screenshot">${icon('camera', 19)}</button>
    <button class="ib" id="nMore" title="More">${icon('more', 20)}</button>
    <button class="ib" id="nSet" title="Settings">${icon('settings', 20)}</button>
  </footer>
  <div id="scrim"></div>
  <div class="sheet" id="sheet"></div>
  <div id="toast"></div>
</div>`;

if (MX.host === 'vscode') document.body.classList.add('plugin'); // IDE plugin: no brand block
const cv = $('#cv'), fx = $('#fx'), cctx = cv.getContext('2d'), fctx = fx.getContext('2d'), dev = $('#dev'), screenEl = $('#screen'), stage = $('#stage');
cv.width = 540; cv.height = 1200;

/* ------------------------------------------------------------------ helpers */
let toastT;
function toast(msg, err) {
  const t = $('#toast'); t.className = err ? 'err show' : 'show';
  t.innerHTML = `${icon(err ? 'close' : 'tick', 16)}<span>${esc(msg)}</span>`;
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), err ? 4500 : 2600);
}
const busy = (msg) => { S.busy = !!msg; $('#spinner').classList.toggle('show', !!msg); if (msg) $('#spinText').textContent = msg; };
async function call(m, a) { try { return await MX.invoke(m, a); } catch (e) { toast(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); throw e; } }
function save(patch) { Object.assign(S.cfg, patch); MX.invoke('setSettings', patch).catch(() => {}); applyCfg(); }
const curDevice = () => S.devices.find((d) => d.id === S.dev);
const isAndroid = () => !S.web && !!curDevice() && curDevice().platform === 'android';

/* ------------------------------------------------------------------ layout */
function aspect() {
  if (S.cfg.skin) return 1068 / 2152;
  if (S.web) return S.web.w / S.web.h;
  return (S.logical ? S.logical.w / S.logical.h : cv.width / cv.height) || 0.46;
}
function layout() {
  const pad = 14, aw = stage.clientWidth - pad * 2, ah = stage.clientHeight - pad * 2;
  if (aw <= 0 || ah <= 0) return;
  const a = aspect(); let w = aw, h = aw / a; if (h > ah) { h = ah; w = ah * a; }
  dev.style.width = w + 'px'; dev.style.height = h + 'px';
  dev.classList.toggle('skinned', S.cfg.skin);
  if (S.web) { const sw = screenEl.clientWidth || w; $('#webwrap').style.transform = `scale(${sw / S.web.w})`; }
  const fxW = S.web ? 800 : cv.width, fxH = S.web ? Math.round(800 * S.web.h / S.web.w) : cv.height;
  if (fx.width !== fxW || fx.height !== fxH) { fx.width = fxW; fx.height = fxH; }
}
new ResizeObserver(layout).observe(stage);

function applyCfg() {
  const c = S.cfg, b = BG[c.bg] || BG[0];
  document.documentElement.style.setProperty('--stage-a', b[1]); document.documentElement.style.setProperty('--stage-b', b[2]);
  document.documentElement.style.setProperty('--skin', c.skinColor);
  cv.className = (S.viewOnly || !c.touchInput ? 'viewonly' : 'operate') + ' cur-' + (c.cursor === 'crosshair' ? 'cross' : c.cursor);
  layout();
}

/* ------------------------------------------------------------------ device handling */
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#bCopyId')) return;
  const id = S.dev; if (!id) return;
  try { await navigator.clipboard.writeText(id); } catch { const t = document.createElement('textarea'); t.value = id; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
  toast('Device ID copied');
});
function renderTopState() {
  const d = curDevice();
  $('#bCopyId').hidden = !(d && !S.web);
  $('#subtitle').textContent = S.web ? S.web.host : d ? `${d.name}${d.platform === 'ios' ? ' · iOS' : ''}` : 'No device';
  $('#devName').textContent = S.web ? S.web.host : d ? d.name : S.devices.length ? 'Select device' : 'No device';
  $('#led').classList.toggle('on', !!(S.web || d));
  const has = !!(S.web || d);
  for (const id of ['bShot', 'bCrop', 'bLong', 'bRec', 'nRec', 'nShot']) $('#' + id).disabled = !has;
  for (const id of ['nBack', 'nHome', 'nRecents']) $('#' + id).disabled = !(S.web || isAndroid());
  $('#empty').classList.toggle('show', !has);
  dev.style.visibility = has ? 'visible' : 'hidden';
  if (!has) renderEmpty();
}

function renderEmpty() {
  const w = S.warnings;
  const adbMissing = w.includes('adb-missing');
  const iosHint = w.includes('ios-tools-missing');
  $('#empty').innerHTML = `
    <div class="ring">${icon('phone', 40, 1.4)}</div>
    <h2>Connect your phone</h2>
    <ol>
      <li>${icon('android', 14)} <b>Android</b> — enable <b>USB debugging</b>, plug in, accept the prompt</li>
      <li>${icon('apple', 14)} <b>iPhone</b> — plug in and tap <b>Trust</b> (needs libimobiledevice)</li>
      <li>${icon('globe', 14)} <b>Web / Flutter</b> — launch any localhost or live URL</li>
    </ol>
    ${adbMissing ? `<div class="warn"><b>adb not found.</b> Install Android platform-tools and add it to PATH, then reconnect.</div>` : ''}
    ${S.devices.some((d) => d.state === 'unauthorized') ? `<div class="warn">Device found but <b>unauthorized</b> — unlock the phone and allow USB debugging.</div>` : ''}
    ${iosHint && !adbMissing ? `<div class="warn" style="opacity:.8">iPhone support: install libimobiledevice to enable iOS mirroring.</div>` : ''}
    <button class="cta" data-act="web">${icon('globe', 17)} Open web app</button>`;
}

async function onDevices({ devices, warnings }) {
  S.devices = devices; S.warnings = warnings;
  if (!S.web) {
    const cur = devices.find((d) => d.id === S.dev && d.state === 'device');
    if (!cur) {
      const next = devices.find((d) => d.id === S.cfg.lastDevice && d.state === 'device') || devices.find((d) => d.state === 'device');
      if (next) await selectDevice(next.id); else if (S.dev) { stopMirror(); S.dev = null; }
    }
  }
  renderTopState();
  if (S.sheet === 'devices') renderSheet();
}

const player = new H264Player(cv, () => layout());
function stopMirror() { MX.invoke('stopStream').catch(() => {}); player.reset(); }

async function selectDevice(id) {
  if (S.web) closeWeb(true);
  S.dev = id; S.logical = null;
  save({ lastDevice: id });
  const d = curDevice();
  S.viewOnly = !!(d && d.viewOnly);
  player.reset(); cctx.clearRect(0, 0, cv.width, cv.height);
  try { await MX.invoke('startStream', { id, maxSize: S.cfg.quality, bitrate: S.cfg.bitrate * 1e6 }); } catch (e) { toast(String(e.message || e), true); }
  applyCfg(); renderTopState();
}

MX.on('devices', onDevices);
MX.on('streamInfo', (p) => { if (p.id !== S.dev) return; S.logical = { w: p.logicalW, h: p.logicalH }; if (cv.width !== p.w || cv.height !== p.h) { cv.width = p.w; cv.height = p.h; } layout(); });
MX.on('frame', async (p) => {
  if (p.id !== S.dev || S.web) return;
  const data = toU8(p.data);
  if (p.kind === 'h264') { if (H264Player.supported()) player.push(data); }
  else if (p.kind === 'png') {
    const bmp = await createImageBitmap(new Blob([data], { type: 'image/png' }));
    if (cv.width !== bmp.width || cv.height !== bmp.height) { cv.width = bmp.width; cv.height = bmp.height; S.logical = { w: bmp.width, h: bmp.height }; layout(); }
    cctx.drawImage(bmp, 0, 0); bmp.close();
  }
});
MX.on('streamError', (p) => {
  if (p.id !== S.dev) return;
  toast(p.message, true);
  if (S.cfg.persistent) setTimeout(() => S.dev && selectDevice(S.dev), 2500);
});
MX.on('history', (h) => { S.history = h; renderClips(); });
MX.on('toast', (m) => toast(m.message || m, m.error));
MX.on('cmd', (name) => ({ shot: shotFull, crop: startCrop, long: shotLong, record: toggleRecord, web: () => openSheet('web'), remote: () => openSheet('remote'), clips: () => $('#bClip').click() }[name] || (() => {}))());

/* ------------------------------------------------------------------ input (mouse → device) */
function devPoint(e, el) {
  const r = el.getBoundingClientRect();
  return { nx: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), ny: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
}
function toDevice(nx, ny) { const L = S.logical || { w: cv.width, h: cv.height }; return { x: nx * L.w, y: ny * L.h }; }
let drag = null;
cv.addEventListener('pointerdown', (e) => {
  if (S.mode !== 'operate' || !S.cfg.touchInput || S.viewOnly || !isAndroid()) return;
  cv.setPointerCapture(e.pointerId);
  drag = { ...devPoint(e, cv), t: performance.now(), moved: false, cx: e.clientX, cy: e.clientY };
  if (S.cfg.showTaps) ripple(drag.nx, drag.ny);
});
cv.addEventListener('pointermove', (e) => { if (drag && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) > 8) drag.moved = true; });
cv.addEventListener('pointerup', (e) => {
  if (!drag) return; const d = drag; drag = null;
  const end = devPoint(e, cv), dur = performance.now() - d.t;
  const a = toDevice(d.nx, d.ny), b = toDevice(end.nx, end.ny), id = S.dev;
  if (!d.moved) {
    if (dur > 550) { logEvent('long-press', a); MX.invoke('input', { id, type: 'longpress', x: a.x, y: a.y }).catch(() => {}); }
    else { logEvent('tap', a); MX.invoke('input', { id, type: 'tap', x: a.x, y: a.y }).catch(() => {}); }
  } else {
    logEvent('swipe', a, b);
    if (S.cfg.showTaps) ripple(end.nx, end.ny);
    MX.invoke('input', { id, type: 'swipe', x1: a.x, y1: a.y, x2: b.x, y2: b.y, duration: dur }).catch(() => {});
  }
});
cv.addEventListener('pointercancel', () => { drag = null; });
let wheelAcc = 0, wheelT;
cv.addEventListener('wheel', (e) => {
  if (!S.cfg.touchInput || S.viewOnly || !isAndroid() || S.mode !== 'operate') return;
  e.preventDefault(); wheelAcc += e.deltaY; const p = devPoint(e, cv);
  clearTimeout(wheelT);
  wheelT = setTimeout(() => {
    const L = S.logical || { w: cv.width, h: cv.height }, dy = Math.max(-0.5, Math.min(0.5, -wheelAcc / 700)) * L.h; wheelAcc = 0;
    const a = toDevice(p.nx, p.ny), y2 = Math.max(10, Math.min(L.h - 10, a.y + dy));
    logEvent('scroll', a, { x: a.x, y: y2 });
    MX.invoke('input', { id: S.dev, type: 'swipe', x1: a.x, y1: a.y, x2: a.x, y2, duration: 220 }).catch(() => {});
  }, 90);
}, { passive: false });

function nav(key) {
  if (S.web) {
    const wv = $('#webwrap').firstElementChild; if (!wv) return;
    if (key === 'back') { try { wv.goBack(); } catch (_) {} }
    else if (key === 'home') { wv.src = S.web.src || S.web.url; }
    else if (key === 'recents') { try { wv.reload(); } catch (_) { wv.src = wv.src; } }
    return;
  }
  logEvent('key', null, null, key);
  MX.invoke('input', { id: S.dev, type: 'key', key }).catch((e) => toast(e.message, true));
}
$('#nBack').onclick = () => nav('back'); $('#nHome').onclick = () => nav('home'); $('#nRecents').onclick = () => nav('recents');

let typed = '', typedT;
window.addEventListener('keydown', (e) => {
  if (S.mode === 'crop' && e.key === 'Escape') { endCrop(); return; }
  if (!S.cfg.keyMap || !isAndroid() || S.sheet || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const map = { Enter: 'enter', Backspace: 'delete', Escape: 'back', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Tab: 'tab' };
  if (map[e.key]) { e.preventDefault(); MX.invoke('input', { id: S.dev, type: 'key', key: map[e.key] }); logEvent('key', null, null, map[e.key]); }
  else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
    e.preventDefault(); typed += e.key; clearTimeout(typedT);
    typedT = setTimeout(() => { const t = typed; typed = ''; logEvent('type', null, null, t); MX.invoke('input', { id: S.dev, type: 'text', text: t }); }, 120);
  }
});

/* ------------------------------------------------------------------ fx overlay (tap ripples, crop selection) */
function ripple(nx, ny) { S.ripples.push({ nx, ny, t0: performance.now() }); if (S.ripples.length === 1) requestAnimationFrame(drawFx); }
function drawFx() {
  const now = performance.now();
  S.ripples = S.ripples.filter((r) => now - r.t0 < 650);
  paintFx();
  if (S.ripples.length || S.crop) requestAnimationFrame(drawFx);
}
function paintFx() {
  const W = fx.width, H = fx.height, now = performance.now();
  fctx.clearRect(0, 0, W, H);
  for (const r of S.ripples) {
    const k = (now - r.t0) / 650, x = r.nx * W, y = r.ny * H, base = W * 0.045;
    fctx.beginPath(); fctx.arc(x, y, base * (0.6 + k * 1.6), 0, Math.PI * 2);
    fctx.fillStyle = `rgba(123,69,246,${0.38 * (1 - k)})`; fctx.fill();
    fctx.lineWidth = Math.max(2, W * 0.006); fctx.strokeStyle = `rgba(255,255,255,${0.95 * (1 - k)})`; fctx.stroke();
    fctx.beginPath(); fctx.arc(x, y, base * 0.28, 0, Math.PI * 2); fctx.fillStyle = `rgba(255,255,255,${1 - k})`; fctx.fill();
  }
  if (S.crop && S.crop.r) {
    const { x1, y1, x2, y2 } = S.crop.r, x = Math.min(x1, x2) * W, y = Math.min(y1, y2) * H, w = Math.abs(x2 - x1) * W, h = Math.abs(y2 - y1) * H;
    fctx.fillStyle = 'rgba(8,8,14,.62)'; fctx.fillRect(0, 0, W, H); fctx.clearRect(x, y, w, h);
    fctx.setLineDash([W * 0.02, W * 0.012]); fctx.lineWidth = Math.max(2, W * 0.005); fctx.strokeStyle = '#fff'; fctx.strokeRect(x, y, w, h);
    fctx.setLineDash([]); fctx.fillStyle = '#7B45F6';
    for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) { fctx.beginPath(); fctx.arc(cx, cy, W * 0.014, 0, 7); fctx.fill(); }
  }
}

/* ------------------------------------------------------------------ capture primitives */
const blobOf = (u8, type = 'image/png') => new Blob([u8], { type });
async function toBitmap(u8) { return createImageBitmap(blobOf(toU8(u8))); }
function canvasBlob(c, type = 'image/png', q) { return new Promise((r) => c.toBlob(r, type, q)); }
async function thumbOf(src) {
  const w = 120, h = Math.round((120 * src.height) / src.width);
  const c = document.createElement('canvas'); c.width = w; c.height = Math.min(h, 260);
  c.getContext('2d').drawImage(src, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.7);
}
async function bmpCanvas(b) { const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); return c; }

/** Full-resolution screenshot bytes from whichever source is active. */
async function grab() {
  if (S.web) {
    const wv = $('#webwrap').firstElementChild;
    if (CAPS.webview) return toU8(await MX.invoke('web.capture', { wc: wv.getWebContentsId() }));
    return toU8(await MX.invoke('web.shot', { url: S.web.url, width: S.web.w, height: S.web.h, scale: 2, mobile: S.web.mobile }));
  }
  return toU8(await MX.invoke('rawShot', { id: S.dev }));
}

let labP = null;
function webInfo() { const wv = S.web && CAPS.webview ? $('#webwrap').firstElementChild : null; return S.web ? { url: S.web.url, title: wv && wv.getTitle ? wv.getTitle() : '' } : null; }
function screenLabel(quick) {
  const d = curDevice() || {};
  return MX.invoke('screenLabel', { id: S.dev, web: webInfo(), platform: d.platform, name: d.name, quick: !!quick }).catch(() => ({}));
}
/* Screen name: a quick check (app + activity, ~100 ms) runs alongside the capture; the slower on-screen
   title read (uiautomator, ~2 s) runs in the background and is cached per screen, so it never delays a capture. */
let labCache = null;
function beginLabel() {
  labP = screenLabel(true).then((q) => {
    const key = (q.app || '') + '/' + (q.activity || '') + '/' + (S.web ? S.web.url : '');
    if ((!labCache || labCache.key !== key || Date.now() - labCache.t > 30000) && S.dev && !S.web) {
      labCache = { key, t: Date.now(), lab: q, pending: true };
      screenLabel(false).then((f) => { if (labCache && labCache.key === key) labCache = { key, t: Date.now(), lab: f && f.slug ? f : q }; });
    }
    return Object.assign({}, q, { key });
  });
  return labP;
}
async function takeLabel(p) {
  const q = (await (p || labP || beginLabel())) || {};
  return (labCache && labCache.key === q.key && labCache.lab && labCache.lab.slug) ? labCache.lab : q;
}
async function persistShot(kind, src, title) {
  const lab = await takeLabel();
  const canvas = src.getContext ? src : await bmpCanvas(src);
  const blob = await canvasBlob(canvas);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const r = await call('saveCapture', { kind, bytes, mime: 'image/png', thumb: await thumbOf(canvas), title: lab.title ? `${title} · ${lab.title}` : title, slug: lab.slug });
  toast(r.note || 'Saved');
  return r;
}

async function shotFull() {
  beginLabel();
  if (S.busy) return;
  busy('Capturing…');
  try { const bmp = await toBitmap(await grab()); await persistShot('shot', bmp, 'Screenshot'); bmp.close(); }
  catch (e) { toast(String(e.message || e), true); }
  finally { busy(false); }
}

/* --- crop --- */
function startCrop() {
  beginLabel();
  if (S.mode === 'crop') return endCrop();
  S.mode = 'crop'; S.crop = { r: null }; fx.classList.add('active'); fx.style.cursor = 'crosshair';
  $('#bCrop').classList.add('on'); toast('Drag over the screen area to capture · Esc to cancel'); requestAnimationFrame(drawFx);
}
function endCrop() { S.mode = 'operate'; S.crop = null; fx.classList.remove('active'); $('#bCrop').classList.remove('on'); paintFx(); }
let cropDrag = null;
fx.addEventListener('pointerdown', (e) => { if (S.mode !== 'crop') return; fx.setPointerCapture(e.pointerId); const p = devPoint(e, fx); cropDrag = p; S.crop.r = { x1: p.nx, y1: p.ny, x2: p.nx, y2: p.ny }; });
fx.addEventListener('pointermove', (e) => { if (!cropDrag || !S.crop) return; const p = devPoint(e, fx); S.crop.r.x2 = p.nx; S.crop.r.y2 = p.ny; });
fx.addEventListener('pointerup', async () => {
  if (!cropDrag || !S.crop) return; cropDrag = null;
  const { x1, y1, x2, y2 } = S.crop.r; endCrop();
  if (Math.abs(x2 - x1) < 0.03 || Math.abs(y2 - y1) < 0.03) { toast('Selection too small'); return; }
  busy('Cropping…');
  try {
    const bmp = await toBitmap(await grab());
    const sx = Math.round(Math.min(x1, x2) * bmp.width), sy = Math.round(Math.min(y1, y2) * bmp.height);
    const sw = Math.round(Math.abs(x2 - x1) * bmp.width), sh = Math.round(Math.abs(y2 - y1) * bmp.height);
    const c = document.createElement('canvas'); c.width = sw; c.height = sh; c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
    bmp.close(); await persistShot('crop', c, 'Cropped screenshot');
  } catch (e) { toast(String(e.message || e), true); } finally { busy(false); }
});

/* --- long (scrolling) screenshot --- */
let longStop = false;
function imgData(bmp) {
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  return x.getImageData(0, 0, bmp.width, bmp.height);
}
async function scrollStep() {
  if (S.web) {
    const wv = $('#webwrap').firstElementChild, W = S.web.w, H = S.web.h;
    await MX.invoke('web.wheel', { wc: wv.getWebContentsId(), x: W / 2, y: H / 2, deltaY: -Math.round(H * 0.55) });
    await sleep(750); return 0.55;
  }
  const L = S.logical || { w: cv.width, h: cv.height };
  const x = L.w * 0.5, y1 = L.h * 0.74, y2 = L.h * 0.30;
  await MX.invoke('input', { id: S.dev, type: 'swipe', x1: x, y1, x2: x, y2, duration: 650 });
  await sleep(950); return (y1 - y2) / L.h;
}
async function shotLong() {
  beginLabel();
  if (S.busy) return;
  if (S.web && !CAPS.webview) return longWebHeadless();
  if (!S.web && !isAndroid()) return toast('Long screenshot needs an Android device or web preview (iPhone is view-only)', true);
  longStop = false;
  showOverlay(`<div class="pill"><span>Scrolling & stitching… <b id="longN">1</b></span><button id="longStop">Done</button></div>`);
  $('#longStop').onclick = () => { longStop = true; };
  try {
    const first = await toBitmap(await grab()); let prev = imgData(first);
    let footer = 0; const slices = []; let total = first.height, lastBmp = null, n = 1, why = '';
    for (; n < 40 && !longStop && total < 30000; n++) {
      const frac = await scrollStep();
      const bmp = await toBitmap(await grab()), nd = imgData(bmp);
      if (n === 1) footer = Math.max(fixedBottom(prev, nd), Math.round(nd.height * (S.web ? 0 : 0.055))); /* translucent Android nav bar */
      const r = findShift(prev, nd, { expected: frac * nd.height, footer });
      if (r.shift === 0 && r.ok) { why = 'end'; bmp.close(); break; }
      if (!r.ok) { why = 'noalign'; bmp.close(); break; }
      const c = document.createElement('canvas'); c.width = nd.width; c.height = r.shift;
      const sy = nd.height - footer - r.shift; c.getContext('2d').drawImage(bmp, 0, sy, nd.width, r.shift, 0, 0, nd.width, r.shift);
      slices.push(c); total += r.shift; if (lastBmp) lastBmp.close(); lastBmp = bmp; prev = nd;
      const ln = $('#longN'); if (ln) ln.textContent = n + 1;
    }
    let out;
    if (!slices.length) out = await bmpCanvas(first);
    else {
      out = document.createElement('canvas'); out.width = first.width; out.height = total; const g = out.getContext('2d');
      g.drawImage(first, 0, 0, first.width, first.height - footer, 0, 0, first.width, first.height - footer);
      let y = first.height - footer; for (const s of slices) { g.drawImage(s, 0, y); y += s.height; }
      if (footer && lastBmp) g.drawImage(lastBmp, 0, lastBmp.height - footer, lastBmp.width, footer, 0, y, lastBmp.width, footer);
    }
    first.close(); if (lastBmp) lastBmp.close();
    hideOverlay();
    if (why === 'noalign') toast('Stopped: could not align further (animated content?)');
    await persistShot('long', out, 'Long screenshot');
  } catch (e) { hideOverlay(); toast(String(e.message || e), true); }
}
async function longWebHeadless() {
  busy('Rendering full page…');
  try {
    const bytes = toU8(await MX.invoke('web.shot', { url: S.web.url, width: S.web.w, height: Math.min(16000, S.web.h * 8), scale: 2, mobile: S.web.mobile }));
    const bmp = await toBitmap(bytes), d = imgData(bmp), W = d.width; let h = d.height;
    const rowSame = (y) => { for (let x = 0; x < W; x += 6) { const i = (y * W + x) * 4, j = ((d.height - 1) * W + x) * 4; if (Math.abs(d.data[i] - d.data[j]) + Math.abs(d.data[i + 1] - d.data[j + 1]) + Math.abs(d.data[i + 2] - d.data[j + 2]) > 6) return false; } return true; };
    while (h > S.web.h * 2 && rowSame(h - 2)) h -= 2;
    const c = document.createElement('canvas'); c.width = W; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
    await persistShot('long', c, 'Long screenshot');
  } catch (e) { toast(String(e.message || e), true); } finally { busy(false); }
}
function showOverlay(html) { $('#overlay').innerHTML = html; }
function hideOverlay() { $('#overlay').innerHTML = ''; }

/* ------------------------------------------------------------------ screen recording (+ AI storyboard) */
const fmtT = (ms) => { const s = ms / 1000; return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
const evLabel = (e) => ({ tap: 'tap', swipe: 'swipe', scroll: 'scroll', 'long-press': 'long-press', key: `key "${e.text}"`, type: `typed "${e.text}"` }[e.type] || e.type);
function logEvent(type, a, b, text) {
  const r = S.rec; if (!r) return;
  const t = performance.now() - r.t0, L = S.logical || { w: cv.width, h: cv.height };
  const ev = { t, type, text, x: a && a.x, y: a && a.y, x2: b && b.x, y2: b && b.y, nx: a ? a.x / L.w : null, ny: a ? a.y / L.h : null, nx2: b ? b.x / L.w : null, ny2: b ? b.y / L.h : null };
  r.events.push(ev); setTimeout(() => sampleFrame(ev), 450);
}
async function sampleFrame(ev) {
  const r = S.rec || S.recStopping; if (!r) return;
  if (r.frames.length >= 60) return;
  const c = r.canvas, s = Math.min(1, 960 / Math.max(c.width, c.height));
  const tmp = document.createElement('canvas'); tmp.width = Math.round(c.width * s); tmp.height = Math.round(c.height * s);
  tmp.getContext('2d').drawImage(c, 0, 0, tmp.width, tmp.height);
  r.frames.push({ t: performance.now() - r.t0, ev, blob: await canvasBlob(tmp, 'image/jpeg', 0.85), w: tmp.width, h: tmp.height });
}
async function toggleRecord() {
  if (S.rec) return stopRecord();
  if (S.web && !CAPS.webview) { toast('Recording web previews works in the desktop app. Use screenshots here.', true); return; }
  if (!(S.web || S.dev)) return;
  const canvas = document.createElement('canvas');
  const wcId = S.web && CAPS.webview ? $('#webwrap').firstElementChild.getWebContentsId() : null;
  if (S.web) { canvas.width = S.web.w * 2; canvas.height = S.web.h * 2; } else { canvas.width = cv.width; canvas.height = cv.height; }
  const g = canvas.getContext('2d'), fps = S.cfg.fps || 30;
  let alive = true;
  const draw = () => { if (!S.web) { g.drawImage(cv, 0, 0, canvas.width, canvas.height); if (S.cfg.showTaps) g.drawImage(fx, 0, 0, canvas.width, canvas.height); } };
  draw();
  const timer = setInterval(draw, 1000 / fps);
  if (wcId != null) (async () => { while (alive) { try { const b = await createImageBitmap(blobOf(toU8(await MX.invoke('web.capture', { wc: wcId })))); g.drawImage(b, 0, 0, canvas.width, canvas.height); b.close(); } catch (_) {} await sleep(180); } })();
  const stream = canvas.captureStream(fps);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5e6 });
  const chunks = []; mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  mr.start(1000);
  const rec = S.rec = { labP: beginLabel(), t0: performance.now(), canvas, events: [], frames: [], mr, chunks, timer, stopAlive: () => { alive = false; } };
  rec.periodic = setInterval(() => sampleFrame(null), 1800);
  sampleFrame(null);
  $('#bRec').classList.add('on'); $('#nRec').classList.add('on'); $('#bRec span').textContent = 'Stop';
  const tick = () => { if (S.rec !== rec) return; const el = $('#recT'); if (el) el.textContent = fmtT(performance.now() - rec.t0); setTimeout(tick, 200); };
  showOverlay(`<div class="pill"><i class="dot"></i><b id="recT">00:00.0</b><span style="color:var(--muted)">${S.cfg.showTaps ? 'taps visible' : 'cursor mode'}</span><button id="recStop">Stop</button></div>`);
  $('#recStop').onclick = stopRecord; tick();
}
async function stopRecord() {
  const r = S.rec; if (!r) return;
  S.recStopping = r; await sampleFrame(null); S.recStopping = null;
  S.rec = null; clearInterval(r.timer); clearInterval(r.periodic); r.stopAlive();
  $('#bRec').classList.remove('on'); $('#nRec').classList.remove('on'); $('#bRec span').textContent = 'Record'; hideOverlay();
  busy('Preparing video + AI storyboard…');
  try {
    const done = new Promise((res) => { r.mr.onstop = res; }); r.mr.stop(); await done;
    const video = new Uint8Array(await new Blob(r.chunks, { type: 'video/webm' }).arrayBuffer());
    const dur = performance.now() - r.t0;
    const { sheets, timeline, thumb } = await buildStoryboard(r, dur);
    const lab = (await takeLabel(r.labP)) || {};
    const res = await call('saveRecording', { video, sheets, timeline: lab.title ? timeline.replace('# Mirrotex screen recording', `# Mirrotex screen recording\n\n- Screen at start: ${lab.title}${lab.app ? ' (' + lab.app + ')' : ''}`) : timeline, thumb, slug: lab.slug, title: `Recording ${fmtT(dur)}${lab.title ? ' · ' + lab.title : ''}` });
    toast((res.note || 'Saved') + ' · storyboard + timeline for AI');
  } catch (e) { toast(String(e.message || e), true); } finally { busy(false); }
}
async function buildStoryboard(r, dur) {
  let frames = r.frames.slice().sort((a, b) => a.t - b.t);
  if (frames.length > 24) {
    const keep = frames.filter((f) => f.ev), rest = frames.filter((f) => !f.ev), need = Math.max(0, 24 - keep.length), step = rest.length / Math.max(1, need);
    frames = keep.concat(need ? Array.from({ length: need }, (_, i) => rest[Math.floor(i * step)]) : []).sort((a, b) => a.t - b.t).slice(0, 24);
  }
  const dedup = []; for (const f of frames) { const l = dedup[dedup.length - 1]; if (l && f.t - l.t < 250 && !f.ev) continue; dedup.push(f); } frames = dedup;
  const COLS = 3, ROWS = 2, CW = 380, PAD = 14, LAB = 30;
  const fw = frames[0] ? frames[0].w : 1, fh = frames[0] ? frames[0].h : 1, CH = Math.round(CW * fh / fw);
  const sheets = []; let thumb = null;
  for (let s = 0; s < frames.length; s += COLS * ROWS) {
    const part = frames.slice(s, s + COLS * ROWS), rows = Math.ceil(part.length / COLS);
    const c = document.createElement('canvas'); c.width = PAD + COLS * (CW + PAD); c.height = PAD + rows * (CH + LAB + PAD);
    const g = c.getContext('2d'); g.fillStyle = '#10101a'; g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < part.length; i++) {
      const f = part[i], col = i % COLS, row = Math.floor(i / COLS), x = PAD + col * (CW + PAD), y = PAD + row * (CH + LAB + PAD), n = s + i + 1;
      const bmp = await createImageBitmap(f.blob); g.drawImage(bmp, x, y + LAB, CW, CH);
      if (!thumb && i === 0) thumb = await thumbOf(bmp); bmp.close();
      g.fillStyle = '#7B45F6'; g.fillRect(x, y, CW, LAB); g.fillStyle = '#fff'; g.font = '600 15px sans-serif'; g.textBaseline = 'middle';
      g.fillText(`#${n}   ${fmtT(f.t)}${f.ev ? '   after ' + evLabel(f.ev) : ''}`, x + 10, y + LAB / 2);
      const ev = f.ev;
      if (ev && ev.nx != null) {
        const px = x + ev.nx * CW, py = y + LAB + ev.ny * CH; g.lineWidth = 4; g.strokeStyle = '#ff3b4e'; g.fillStyle = 'rgba(255,59,78,.25)';
        g.beginPath(); g.arc(px, py, 22, 0, 7); g.fill(); g.stroke();
        if (ev.nx2 != null) {
          const qx = x + ev.nx2 * CW, qy = y + LAB + ev.ny2 * CH; g.beginPath(); g.moveTo(px, py); g.lineTo(qx, qy); g.stroke();
          const a = Math.atan2(qy - py, qx - px); g.beginPath(); g.moveTo(qx, qy); g.lineTo(qx - 16 * Math.cos(a - 0.5), qy - 16 * Math.sin(a - 0.5)); g.lineTo(qx - 16 * Math.cos(a + 0.5), qy - 16 * Math.sin(a + 0.5)); g.closePath(); g.fillStyle = '#ff3b4e'; g.fill();
        }
      }
    }
    sheets.push(new Uint8Array(await (await canvasBlob(c)).arrayBuffer()));
  }
  const d = curDevice(), name = S.web ? S.web.url : d ? d.name : 'device';
  const L = S.logical || { w: cv.width, h: cv.height };
  const lines = ['# Mirrotex screen recording', '', `- Source: ${name}`, `- Screen: ${L.w}×${L.h}px`, `- Duration: ${fmtT(dur)}`, `- Storyboard frames: ${frames.length} (${sheets.length} sheet${sheets.length > 1 ? 's' : ''}: storyboard-1.png …)`, '- Full video: recording.webm', '',
    '## How to read', 'Each storyboard image tiles frames in reading order (left→right, top→bottom). The purple header shows frame number, time and the user action that happened just before it. A red circle marks where the user tapped; a red arrow marks a swipe.', '', '## User actions', '', '| time | action | position (px) |', '|---|---|---|'];
  for (const e of r.events) lines.push(`| ${fmtT(e.t)} | ${evLabel(e)} | ${e.x != null ? `(${Math.round(e.x)}, ${Math.round(e.y)})${e.x2 != null ? ` → (${Math.round(e.x2)}, ${Math.round(e.y2)})` : ''}` : ''} |`);
  if (!r.events.length) lines.push('| – | no interaction (watch-only) | |');
  lines.push('', '## Frames', '', ...frames.map((f, i) => `- #${i + 1} @ ${fmtT(f.t)}${f.ev ? ' — after ' + evLabel(f.ev) : ''}`));
  return { sheets, timeline: lines.join('\n'), thumb };
}

/* ------------------------------------------------------------------ web / Flutter preview */
async function openWeb(raw, presetIdx = S.cfg.preset) {
  const n = await call('web.normalize', { url: raw });
  const P = PRESETS[presetIdx] || PRESETS[0];
  let src = n.url;
  if (!CAPS.webview && !n.local) src = await call('web.proxy', { url: n.url });
  if (S.dev) stopMirror();
  closeWeb(true); S.web = { url: n.url, src, host: new URL(n.url).host, w: P[1], h: P[2], mobile: P[3] };
  const wrap = $('#webwrap'); wrap.hidden = false; wrap.style.width = P[1] + 'px'; wrap.style.height = P[2] + 'px'; cv.style.display = 'none';
  const el = document.createElement(CAPS.webview ? 'webview' : 'iframe');
  if (CAPS.webview) { el.setAttribute('partition', 'persist:mirrotex-web'); el.setAttribute('allowpopups', ''); if (P[3]) el.setAttribute('useragent', MOBILE_UA); }
  else el.setAttribute('allow', 'clipboard-read; clipboard-write');
  if (CAPS.webview) { el.style.cssText = `display:inline-flex;width:${P[1]}px;height:${P[2]}px`; }
  el.setAttribute('src', src);
  if (CAPS.webview) el.addEventListener('dom-ready', () => { try { MX.invoke('web.emulate', { wc: el.getWebContentsId(), w: P[1], h: P[2], mobile: P[3] }); } catch (_) {} }, { once: true });
  wrap.appendChild(el);
  save({ webRecent: [n.url, ...(S.cfg.webRecent || []).filter((u) => u !== n.url)].slice(0, 8), preset: presetIdx });
  closeSheet(); renderTopState(); layout();
}
window.__mx = { openWeb };
if (CAPS.remote) remote = createRemote({ MX, icon, esc, toast, refresh: () => { if (S.sheet === 'remote') renderSheet(); } });
function closeWeb(silent) {
  const wrap = $('#webwrap'); wrap.innerHTML = ''; wrap.hidden = true; cv.style.display = ''; S.web = null;
  if (!silent) { renderTopState(); const d = S.devices.find((x) => x.state === 'device'); if (d) selectDevice(d.id); layout(); }
}

/* ------------------------------------------------------------------ clipboard strip */
function renderClips() {
  const row = $('#clipRow'), H = S.history;
  $('#clipCount').hidden = !H.length; $('#clipCount').textContent = H.length;
  $('#clips').classList.toggle('open', !!S.cfg.clipOpen);
  $('#bClip').classList.toggle('on', !!S.cfg.clipOpen);
  if (!H.length) { row.innerHTML = '<div class="cliphead">Captures land here and on your clipboard automatically</div>'; return; }
  row.innerHTML = `<div class="cliphead" style="flex-direction:column;gap:6px;padding:0 4px"><span>${H.length}</span><button class="ib" data-act="clipclear" title="Clear all" style="width:28px;height:28px">${icon('trash', 15)}</button></div>` + H.map((h) => `
    <div class="clip${h.thumb ? '' : ' text'}" data-id="${h.id}" title="${esc(h.title || h.kind)} — click to copy">
      ${h.thumb ? `<img src="${h.thumb}" alt="">` : esc((h.title || '').slice(0, 60))}<span class="k">${h.kind === 'recording' ? 'video' : h.kind}</span>
      <div class="acts"><div><button data-act="clipcopy" title="Copy">${icon('copy', 13)}</button><button data-act="clipsend" title="Attach to chat">${icon('send', 13)}</button></div><div><button data-act="clipopen" title="Show file">${icon('folder', 13)}</button><button data-act="clipdel" title="Delete">${icon('trash', 13)}</button></div></div>
    </div>`).join('');
}
$('#clipRow').addEventListener('click', async (e) => {
  const clip = e.target.closest('.clip'), clr = e.target.closest('[data-act="clipclear"]');
  if (clr) { call('historyClear'); return; }
  if (!clip) return; const id = clip.dataset.id, b = e.target.closest('button');
  const act = b ? b.dataset.act : 'clipcopy';
  if (act === 'clipcopy') { await call('historyCopy', { id }); toast('Copied to clipboard'); }
  else if (act === 'clipsend') toast(await call('historyAttach', { id }));
  else if (act === 'clipopen') call('historyReveal', { id });
  else if (act === 'clipdel') call('historyDelete', { id });
});

/* ------------------------------------------------------------------ sheets */
const row2 = (act, ic, cls, t, sub) => `<button class="row2" data-act="${act}"><span class="ic ${cls}">${icon(ic, 20)}</span><span><b>${t}</b><small>${sub}</small></span><span class="go">${icon('chevright', 16)}</span></button>`;
const swi = (on) => `<i class="sw${on ? ' on' : ''}"></i>`;
function qtile(act, ic, label, state) { return `<button class="q${state === true ? ' on' : ''}" data-act="${act}" ${!isAndroid() ? 'disabled' : ''}>${icon(ic, 22)}<span>${label}</span>${state !== undefined ? `<em>${state === true ? 'On' : 'Off'}</em>` : '<em>&nbsp;</em>'}</button>`; }
function quick() {
  const c = S.ctl || {};
  return `<div class="grid4">${qtile('c-volup', 'volup', 'Vol Up')}${qtile('c-voldown', 'voldown', 'Vol Down')}${qtile('c-camera', 'camera', 'Camera')}${qtile('c-lock', 'lock', 'Lock')}
    ${qtile('c-screen', 'screen', 'Screen', c.screenOn ?? true)}${qtile('c-touches', 'touch', 'Touches', !!c.touches)}${qtile('c-awake', 'coffee', 'Awake', !!c.awake)}${qtile('c-light', c.light === false ? 'moon' : 'sun', c.light === false ? 'Dark' : 'Light', c.light !== false)}</div>`;
}
function settingsHtml() {
  const c = S.cfg, o = S.setOpen;
  const opts = (key, items, cur) => `<div class="opts">${items.map(([l, v]) => `<button class="opt${v === cur ? ' on' : ''}" data-act="set" data-k="${key}" data-v='${JSON.stringify(v)}'>${l}</button>`).join('')}</div>`;
  const rowv = (k, ic, label, val, body) => `<button class="set" data-act="open" data-k="${k}"><span class="l">${icon(ic, 20)}${label}</span><span class="v">${val}${icon(o === k ? 'up' : 'down', 14)}</span></button>${o === k ? body : ''}`;
  const tog = (k, ic, label) => `<button class="set" data-act="tog" data-k="${k}"><span class="l">${icon(ic, 20)}${label}</span>${swi(c[k])}</button>`;
  const qn = (QUALITY.find((q) => q[1] === c.quality) || ['Default'])[0];
  return `<header>Settings<button data-act="close">${icon('close', 18)}</button></header><div class="body">
    ${rowv('quality', 'screen', 'Quality (Max Size)', qn, opts('quality', QUALITY.map(([l, v]) => [l + ' · ' + v, v]), c.quality))}
    ${rowv('fps', 'refresh', 'Frame Rate', c.fps + ' FPS', opts('fps', [['24 FPS', 24], ['30 FPS', 30], ['60 FPS', 60]], c.fps))}
    ${rowv('bitrate', 'wifi', 'Bit Rate', c.bitrate + ' Mbps', opts('bitrate', [4, 8, 12, 16].map((v) => [v + ' Mbps', v]), c.bitrate))}
    ${rowv('cursor', 'cursor', 'Cursor Style', c.cursor[0].toUpperCase() + c.cursor.slice(1), opts('cursor', [['Hand', 'hand'], ['Dot', 'dot'], ['Ring', 'ring'], ['Arrow', 'arrow'], ['Crosshair', 'crosshair']], c.cursor))}
    ${tog('touchInput', 'touch', 'Touch Input')}
    ${tog('showTaps', 'touch', 'Show Taps (recordings)')}
    ${tog('persistent', 'sync', 'Persistent Mirroring')}
    ${tog('keyMap', 'keyboard', 'Key Mapping')}
    ${tog('skin', 'phone', 'Show Device Skin')}
    ${rowv('bg', 'palette', 'Change Background Gradient', (BG[c.bg] || BG[0])[0], `<div class="opts">${BG.map((b, i) => `<button class="swatch${i === c.bg ? ' on' : ''}" data-act="set" data-k="bg" data-v="${i}" style="background:linear-gradient(135deg,${b[1]},${b[2]})" title="${b[0]}"></button>`).join('')}</div>`)}
    ${rowv('skinColor', 'phone', 'Change Device Skin Color', `<i class="swatch" style="width:16px;height:16px;background:${c.skinColor}"></i>`, `<div class="opts">${SKINS.map((s) => `<button class="swatch${s === c.skinColor ? ' on' : ''}" data-act="set" data-k="skinColor" data-v='"${s}"' style="background:${s}"></button>`).join('')}</div>`)}
    <hr><div style="padding:6px 14px;color:var(--muted);font-size:12px">Mirrotex v${(window.MX && MX.version) || ''} · Ctrl+Alt+N new note · Ctrl+Alt+A area screenshot</div><button class="set danger" data-act="reset"><span class="l">${icon('reset', 20)}Reset All Settings</span></button></div>`;
}
const SHEETS = {
  more: () => `<header>More Options<button data-act="close">${icon('close', 18)}</button></header><div class="body">
    <div class="row2" style="padding:6px 0"><span class="ic">${icon('phone', 20)}</span><span><b>APK Installer</b><small>Drop or select APK files to install</small></span></div>
    <div class="drop" id="apkDrop"><div class="cloud">${icon('upload', 26)}</div><b>Drop APK files here</b>or click to browse (recommended)<br><small>Supports split APKs and multiple files</small></div>
    <input type="file" id="apkInput" accept=".apk,.apks" multiple hidden>
    <div class="sec">Additional Tools</div>
    ${row2('files', 'folder', 'g', 'File Manager', 'Browse device files')}
    ${row2('logcat', 'bug', 'b', 'ADB Logcat', 'Real-time Android device logs')}
    ${row2('shell', 'terminal', 'y', 'ADB Shell', 'Run commands, screenshots, and more')}
    ${row2('web', 'globe', '', 'Web / Flutter app', 'Open localhost or any live domain')}
    ${CAPS.remote ? row2('remote', 'sync', 'b', MX.host === 'vscode' ? 'Mirror IDE to phone' : 'Phone remote', MX.host === 'vscode' ? 'Watch this IDE live in the Mirrotex phone app' : 'See and control this PC from your phone') : ''}
    <div class="sec">Quick Controls</div>${quick()}</div>`,
  settings: () => settingsHtml(),
  remote: () => (remote ? remote.html() : ''),
  devices: () => `<header>Devices<button data-act="close">${icon('close', 18)}</button></header><div class="body">
    ${S.devices.length ? S.devices.map((d) => `<button class="dev-row${d.id === S.dev && !S.web ? ' sel' : ''}" data-act="pick" data-id="${esc(d.id)}" ${d.state !== 'device' ? 'disabled' : ''}>
        <span class="ic">${icon(d.platform === 'ios' ? 'apple' : 'phone', 20)}</span><span><b>${esc(d.name)}</b><small>${d.platform === 'ios' ? 'iPhone · view only' : d.wireless ? 'Android · wireless' : 'Android · USB'}</small></span>
        <span class="tag ${d.state === 'device' ? 'ok' : 'warn2'}">${d.state === 'device' ? (d.id === S.dev && !S.web ? 'mirroring' : 'ready') : esc(d.state)}</span></button>`).join('') : '<p style="color:var(--muted);padding:6px 10px">No devices yet. Plug in a phone — it appears here automatically (up to 10).</p>'}
    ${S.web ? `<button class="dev-row sel" data-act="web"><span class="ic">${icon('globe', 20)}</span><span><b>${esc(S.web.host)}</b><small>Web preview</small></span><span class="tag ok">open</span></button>` : ''}
    <hr><button class="row2" data-act="web"><span class="ic">${icon('globe', 20)}</span><span><b>Open web / Flutter app</b><small>localhost or real domain</small></span><span class="go">${icon('chevright', 16)}</span></button></div>`,
  web: () => `<header>Web / Flutter app<button data-act="close">${icon('close', 18)}</button></header><div class="body">
    <div class="field"><input id="urlIn" placeholder="localhost:8080 or https://your-app.com" value="${esc(S.web ? S.web.url : '')}" spellcheck="false"><button class="cta" data-act="weblaunch">${icon('play', 16)}</button></div>
    <div class="sec">Viewport</div><div class="chips">${PRESETS.map((p, i) => `<button class="opt${i === S.cfg.preset ? ' on' : ''}" data-act="preset" data-i="${i}">${p[0]}</button>`).join('')}</div>
    <div class="sec">Running locally</div><div class="chips" id="scan"><span style="color:var(--muted)">Scanning ports…</span></div>
    ${(S.cfg.webRecent || []).length ? `<div class="sec">Recent</div>${S.cfg.webRecent.map((u) => `<button class="frow" data-act="weburl" data-u="${esc(u)}">${icon('link', 16)}<span>${esc(u)}</span></button>`).join('')}` : ''}
    ${CAPS.webview ? '' : '<p style="color:var(--muted);font-size:11px">Remote sites are shown through a local frame-friendly proxy. Screenshots use headless Chrome/Edge.</p>'}</div>`,
  files: () => `<header>File Manager<button data-act="close">${icon('close', 18)}</button></header><div class="body"><div class="crumbs">${esc(S.fileDir)}</div><div id="fileList">Loading…</div></div>`,
  logcat: () => `<header>ADB Logcat<button data-act="close">${icon('close', 18)}</button></header><div class="body"><div class="field"><input id="logFilter" placeholder="Filter (text, tag, package)"></div><div class="log mono" id="logBox"></div></div>`,
  shell: () => `<header>ADB Shell<button data-act="close">${icon('close', 18)}</button></header><div class="body"><div class="log mono" id="shOut">$ </div><div class="field" style="margin-top:10px"><input id="shIn" class="mono" placeholder="getprop ro.product.model" spellcheck="false" autocomplete="off"></div></div>`,
};

function renderSheet() { const f = SHEETS[S.sheet]; if (f) { $('#sheet').innerHTML = f(); wireSheet(); } }
async function openSheet(name) {
  if (S.sheet === 'logcat' && name !== 'logcat') MX.invoke('logcatStop');
  S.sheet = name; renderSheet(); $('#sheet').classList.add('show'); $('#scrim').classList.add('show');
  if (name === 'more') refreshCtl();
  if (name === 'files') loadFiles(S.fileDir);
  if (name === 'remote' && remote) remote.onOpen();
  if (name === 'logcat') MX.invoke('logcatStart', { id: S.dev });
  if (name === 'web') {
    setTimeout(() => $('#urlIn') && $('#urlIn').focus(), 150);
    MX.invoke('web.scan').then((ps) => { const el = $('#scan'); if (el) el.innerHTML = ps.length ? ps.map((p) => `<button class="opt" data-act="weburl" data-u="localhost:${p}">localhost:${p}</button>`).join('') : '<span style="color:var(--muted)">No dev servers found (3000, 5173, 8080…)</span>'; }).catch(() => {});
  }
  if (name === 'shell') setTimeout(() => $('#shIn') && $('#shIn').focus(), 150);
}
function closeSheet() { if (S.sheet === 'logcat') MX.invoke('logcatStop'); S.sheet = null; $('#sheet').classList.remove('show'); $('#scrim').classList.remove('show'); }
async function refreshCtl() { if (!isAndroid()) return; try { S.ctl = await MX.invoke('controlState', { id: S.dev }); if (S.sheet === 'more') renderSheet(); } catch (_) {} }

function wireSheet() {
  const drop = $('#apkDrop'), inp = $('#apkInput');
  if (drop) {
    drop.onclick = () => inp.click(); inp.onchange = () => installFiles([...inp.files]);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); installFiles([...e.dataTransfer.files]); };
  }
  const lf = $('#logFilter'); if (lf) lf.oninput = () => { S.logFilter = lf.value.toLowerCase(); redrawLog(); };
  const si = $('#shIn');
  if (si) si.onkeydown = async (e) => {
    if (e.key === 'ArrowUp' && S.shHist && S.shHist.length) si.value = S.shHist[S.shHist.length - 1];
    if (e.key !== 'Enter' || !si.value.trim()) return; const cmd = si.value; si.value = ''; (S.shHist = S.shHist || []).push(cmd);
    const out = $('#shOut'); out.textContent += cmd + '\n';
    try { out.textContent += (await MX.invoke('shell', { id: S.dev, cmd })) + '\n$ '; } catch (er) { out.textContent += String(er.message) + '\n$ '; }
    out.scrollTop = out.scrollHeight;
  };
  const ui = $('#urlIn'); if (ui) ui.onkeydown = (e) => { if (e.key === 'Enter') openWeb(ui.value); };
}
async function installFiles(files) {
  files = files.filter((f) => /\.(apk|apks)$/i.test(f.name)); if (!files.length) return toast('Choose .apk files', true);
  if (!isAndroid()) { if (remote && remote.canSend()) return remote.sendFiles(files); return toast('Select an Android device first', true); }
  busy(`Installing ${files.length} file${files.length > 1 ? 's' : ''}…`);
  try {
    const payload = [];
    for (const f of files) { const p = MX.pathFor && MX.pathFor(f); payload.push(p ? { name: f.name, path: p } : { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); }
    await MX.invoke('installApk', { id: S.dev, files: payload }); toast('Installed successfully');
  } catch (e) { toast(String(e.message || e).slice(0, 160), true); } finally { busy(false); }
}
async function loadFiles(dir) {
  S.fileDir = dir; const box = $('#fileList'); if (!box) return;
  try {
    const items = await MX.invoke('ls', { id: S.dev, dir });
    const up = dir !== '/' ? `<button class="frow" data-act="fdir" data-p="${esc(dir.replace(/\/[^/]+\/?$/, '') || '/')}">${icon('back', 16)}<span>..</span></button>` : '';
    box.innerHTML = up + (items.map((i) => `<button class="frow" data-act="${i.dir ? 'fdir' : 'fget'}" data-p="${esc((dir === '/' ? '' : dir) + '/' + i.name)}">${icon(i.dir ? 'folder2' : 'file', 17)}<span>${esc(i.name)}</span>${i.dir ? '' : `<span class="dl">${icon('download', 15)}</span>`}</button>`).join('') || '<p style="color:var(--muted)">Empty folder</p>');
    const c = $('.crumbs'); if (c) c.textContent = dir;
  } catch (e) { box.innerHTML = `<p class="danger">${esc(String(e.message).split('\n')[0])}</p>`; }
}
let logLines = [];
MX.on('logcat', (lines) => { logLines.push(...lines); if (logLines.length > 1500) logLines = logLines.slice(-1000); if (S.sheet === 'logcat') redrawLog(); });
function redrawLog() {
  const box = $('#logBox'); if (!box) return; const f = S.logFilter;
  const show = (f ? logLines.filter((l) => l.toLowerCase().includes(f)) : logLines).slice(-400);
  const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  box.innerHTML = show.map((l) => `<div class="${(l.match(/^([VDIWEF])\//) || [])[1] || ''}">${esc(l)}</div>`).join(''); if (stick) box.scrollTop = box.scrollHeight;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b || b.closest('#clipRow')) return;
  const act = b.dataset.act, d = b.dataset;
  switch (act) {
    case 'close': closeSheet(); break;
    case 'web': openSheet('web'); break;
    case 'remote': openSheet('remote'); break;
    case 'rvadd': case 'rvdel': case 'rvgo': case 'rvwake': case 'rmpick': case 'rmawake': case 'rmon': case 'rmpair': case 'rmcancel': case 'rmcopy': case 'rmdel': case 'rmctl': case 'rmrelay': case 'rmturn': remote && remote.act(act, d); break;
    case 'files': case 'logcat': case 'shell': if (!isAndroid()) return toast('Select an Android device first', true); if (act === 'logcat') logLines = []; openSheet(act); break;
    case 'pick': closeSheet(); selectDevice(d.id); break;
    case 'preset': save({ preset: +d.i }); if (S.web) openWeb(S.web.url, +d.i); else renderSheet(); break;
    case 'weburl': openWeb(d.u); break;
    case 'weblaunch': openWeb($('#urlIn').value); break;
    case 'fdir': loadFiles(d.p); break;
    case 'fget': busy('Downloading…'); try { toast('Saved to ' + await MX.invoke('pull', { id: S.dev, remote: d.p })); } catch (er) { toast(String(er.message).split('\n')[0], true); } finally { busy(false); } break;
    case 'open': S.setOpen = S.setOpen === d.k ? null : d.k; renderSheet(); break;
    case 'set': { const v = JSON.parse(d.v); save({ [d.k]: v }); if (['quality', 'bitrate'].includes(d.k) && S.dev && !S.web) selectDevice(S.dev); renderSheet(); break; }
    case 'tog': save({ [d.k]: !S.cfg[d.k] }); renderSheet(); break;
    case 'reset': await MX.invoke('resetSettings'); S.cfg = { ...DEFAULTS }; applyCfg(); renderClips(); renderSheet(); toast('Settings reset'); if (S.dev && !S.web) selectDevice(S.dev); break;
    default:
      if (act.startsWith('c-')) {
        const a = act.slice(2), st = S.ctl || {};
        const map = { screen: ['screen', !(st.screenOn ?? true)], touches: ['touches', !st.touches], awake: ['awake', !st.awake], light: ['light', st.light === false] };
        try { await MX.invoke('control', { id: S.dev, action: map[a] ? map[a][0] : a, value: map[a] ? map[a][1] : undefined }); } catch (er) { toast(er.message, true); }
        setTimeout(refreshCtl, 350);
      }
  }
});

/* ------------------------------------------------------------------ wiring */
$('#scrim').onclick = closeSheet;
$('#bShot').onclick = shotFull; $('#nShot').onclick = shotFull;
$('#bCrop').onclick = startCrop; $('#bLong').onclick = shotLong;
$('#bRec').onclick = toggleRecord; $('#nRec').onclick = toggleRecord;
$('#bClip').onclick = () => { save({ clipOpen: !S.cfg.clipOpen }); renderClips(); };
if (window.MX && MX.host === 'desktop') { $('#bNotes').hidden = false; $('#bNotes').onclick = () => call('float.notes', {}); }
$('#bDev').onclick = () => openSheet('devices');
$('#nMore').onclick = () => openSheet('more');
$('#nSet').onclick = () => openSheet('settings');
$('#clips').addEventListener('transitionend', layout);
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); const f = [...(e.dataTransfer.files || [])]; if (f.some((x) => /\.(apk|apks)$/i.test(x.name))) installFiles(f); });
window.addEventListener('beforeunload', () => { stopMirror(); });

(async function boot() {
  const b = await MX.invoke('boot');
  S.cfg = { ...DEFAULTS, ...b.settings }; S.history = b.history; S.platform = b.platform; S.adb = b.adb;
  applyCfg(); renderClips(); renderTopState();
  await onDevices({ devices: b.devices, warnings: b.warnings });
  layout();
})();
