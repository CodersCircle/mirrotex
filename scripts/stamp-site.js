// Writes the current version numbers into the website (docs/index.html, docs/app/index.html) and docs/version.json.
//   desktop / iPhone app / plugin = root package.json + vscode/package.json,  phone app = release-apk/version.json
// Run after every release or APK build:  node scripts/stamp-site.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const j = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const desktop = j('package.json').version, plugin = j('vscode/package.json').version;
let apk = { version: desktop, build: 0, date: new Date().toISOString() };
try { apk = j('release-apk/version.json'); } catch (_) {}
let size = '';
try { size = (fs.statSync(path.join(root, 'release-apk', 'Mirrotex-Remote.apk')).size / 1048576).toFixed(0); } catch (_) {}
const d = new Date(apk.date || Date.now());
const fmt = (x) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const date = fmt(new Date()), apkdate = fmt(d);
const V = { desktop, plugin, phone: apk.version, build: String(apk.build), date, apkdate, size: size || '37' };
for (const f of ['docs/index.html', 'docs/app/index.html']) {
  const p = path.join(root, f); let t = fs.readFileSync(p, 'utf8');
  t = t.replace(/(<b data-v="(\w+)">)[^<]*(<\/b>)/g, (m, a, k, c) => (k in V ? a + V[k] + c : m));
  fs.writeFileSync(p, t);
}
fs.writeFileSync(path.join(root, 'docs', 'version.json'), JSON.stringify({ desktop, plugin, phone: { version: apk.version, build: apk.build }, apkMB: Number(V.size), date: apk.date }, null, 2));
console.log('site stamped:', JSON.stringify(V));
