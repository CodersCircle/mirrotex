'use strict';
// Web / Flutter-web preview helpers: headless screenshots + a frame-friendly local proxy.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { run, IS_WIN, IS_MAC, which } = require('./util');

const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

function normalizeUrl(u) {
  u = String(u || '').trim();
  if (!u) throw new Error('Enter a URL');
  if (/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(u) || /^\d{1,3}(\.\d{1,3}){3}(:|\/|$)/.test(u)) return 'http://' + u.replace(/^0\.0\.0\.0/, 'localhost');
  if (/^:\d+/.test(u)) return 'http://localhost' + u;
  if (/^\d{2,5}$/.test(u)) return 'http://localhost:' + u;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) return 'https://' + u;
  return u;
}
const isLocal = (u) => { try { const h = new URL(u).hostname; return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost') || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(h); } catch (_) { return false; } };

function findBrowser() {
  const p = process.env;
  const list = IS_WIN ? [
    path.join(p['PROGRAMFILES(X86)'] || '', 'Microsoft/Edge/Application/msedge.exe'), path.join(p.PROGRAMFILES || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(p.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'), path.join(p['PROGRAMFILES(X86)'] || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(p.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
  ] : IS_MAC ? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ] : ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'].map((b) => which(b)).filter(Boolean);
  return list.find((f) => f && fs.existsSync(f)) || null;
}

/** Headless-Chromium screenshot of a URL at mobile size. height omitted → viewport only. */
async function webShot(url, { width = 390, height = 844, scale = 2, mobile = true } = {}) {
  const bin = findBrowser();
  if (!bin) throw new Error('Chrome / Edge not found for web screenshots');
  const out = path.join(os.tmpdir(), `mx-web-${Date.now()}.png`);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-prof-'));
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${prof}`, `--screenshot=${out}`, `--window-size=${width},${height}`, `--force-device-scale-factor=${scale}`, '--virtual-time-budget=6000', '--allow-insecure-localhost'];
  if (mobile) args.push(`--user-agent=${MOBILE_UA}`);
  args.push(url);
  try { await run(bin, args, { timeout: 45000, allowFail: true }); if (!fs.existsSync(out)) throw new Error('Screenshot failed'); return fs.readFileSync(out); }
  finally { fs.unlink(out, () => {}); fs.rm(prof, { recursive: true, force: true }, () => {}); }
}

/** Reverse proxy that removes frame-blocking headers so any site can be shown in a preview iframe. */
const proxies = new Map();
function startProxy(target) {
  const t = new URL(target);
  const key = t.origin;
  if (proxies.has(key)) return Promise.resolve(proxies.get(key).url + t.pathname + t.search);
  return new Promise((resolve, reject) => {
    let self;
    const server = http.createServer((req, res) => {
      const lib = t.protocol === 'https:' ? https : http;
      const headers = { ...req.headers, host: t.host, 'accept-encoding': 'identity' };
      if (headers.origin) headers.origin = t.origin;
      if (headers.referer) headers.referer = headers.referer.replace(self.url, t.origin);
      const up = lib.request({ protocol: t.protocol, hostname: t.hostname, port: t.port || (t.protocol === 'https:' ? 443 : 80), method: req.method, path: req.url, headers }, (ur) => {
        const h = { ...ur.headers };
        delete h['x-frame-options']; delete h['content-security-policy']; delete h['content-security-policy-report-only']; delete h['content-length'];
        if (h.location) h.location = String(h.location).split(t.origin).join(self.url);
        if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].map((c) => c.replace(/;\s*domain=[^;]+/i, '').replace(/;\s*secure/i, '').replace(/;\s*samesite=[^;]+/i, ''));
        const ct = String(h['content-type'] || '');
        if (/text\/html|javascript|json|css/.test(ct)) {
          const chunks = []; ur.on('data', (c) => chunks.push(c));
          ur.on('end', () => { const body = Buffer.concat(chunks).toString('utf8').split(t.origin).join(self.url); res.writeHead(ur.statusCode, h); res.end(body); });
        } else { res.writeHead(ur.statusCode, h); ur.pipe(res); }
      });
      up.on('error', (e) => { res.writeHead(502); res.end('Mirrotex proxy: ' + e.message); });
      req.pipe(up);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => { self = { server, url: `http://127.0.0.1:${server.address().port}` }; proxies.set(key, self); resolve(self.url + t.pathname + t.search); });
  });
}
function stopProxies() { for (const p of proxies.values()) p.server.close(); proxies.clear(); }

const net = require('net');
const COMMON_PORTS = [3000, 3001, 3333, 4200, 4173, 5000, 5173, 5174, 5500, 5555, 8000, 8001, 8080, 8081, 8082, 8100, 8888, 9000, 9090, 1313, 4000, 7000, 8787, 51000];
/** Quick TCP probe of common dev-server ports (React/Vite/Angular/Flutter web-server/...). */
function scanPorts() {
  const probe = (port) => new Promise((res) => {
    const s = net.connect({ port, host: '127.0.0.1' }); const done = (ok) => { s.destroy(); res(ok ? port : 0); };
    s.setTimeout(350); s.on('connect', () => done(true)); s.on('timeout', () => done(false)); s.on('error', () => done(false));
  });
  return Promise.all(COMMON_PORTS.map(probe)).then((r) => r.filter(Boolean));
}

module.exports = { scanPorts, normalizeUrl, isLocal, webShot, startProxy, stopProxies, findBrowser, MOBILE_UA };
