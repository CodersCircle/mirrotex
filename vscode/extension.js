'use strict';
const vscode = require('vscode');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { Mirrotex } = require('../core');
const ideRemote = require('./ide-remote');

let core, out, ide, ideBar;
const views = new Set(); // live webviews
const ready = new Set(); // webviews whose UI has booted (can take phone-session signalling)
let queued = [], revealing = false;

const u8 = (b) => (b && b.buffer ? new Uint8Array(b) : b);
function norm(v) { // make Buffers structured-clone friendly
  if (Buffer.isBuffer(v)) return new Uint8Array(v);
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object' && !(v instanceof Uint8Array)) { const o = {}; for (const k of Object.keys(v)) o[k] = norm(v[k]); return o; }
  return v;
}
function broadcast(e, p) { const m = { t: 'ev', e, p: norm(p) }; for (const w of views) w.postMessage(m); }

async function attach(item) {
  const cfg = vscode.workspace.getConfiguration('mirrotex');
  if (!cfg.get('autoAttach', true)) return null;
  const file = item && item.files && item.files[0];
  if (!file) return null;
  const uri = vscode.Uri.file(file);
  const all = await vscode.commands.getCommands(true);
  const has = (c) => all.includes(c);
  const target = cfg.get('chatTarget', 'auto');
  const want = (t) => target === 'auto' || target === t;
  const done = [];
  const run = async (name, fn) => { try { await fn(); done.push(name); out.appendLine('attach ok: ' + name + ' ' + file); } catch (e) { out.appendLine('attach failed (' + name + '): ' + e.message); } };
  const custom = cfg.get('chatFocusCommand', '');
  if (custom && has(custom)) {
    await run(custom, async () => { await vscode.commands.executeCommand(custom); await new Promise((r) => setTimeout(r, 350)); await vscode.commands.executeCommand('editor.action.clipboardPasteAction'); });
  } else {
    if (want('antigravity') && has('antigravity.addContext')) await run('Antigravity', async () => { await vscode.commands.executeCommand('antigravity.openAgent').then(undefined, () => {}); await vscode.commands.executeCommand('antigravity.addContext', uri); });
    else if (want('copilot') && has('workbench.action.chat.open')) await run('VS Code Chat', () => vscode.commands.executeCommand('workbench.action.chat.open', { query: '', isPartialQuery: true, attachFiles: [uri] }));
    if (want('claude') && has('claude-vscode.addToChat')) await run('Claude Code', async () => { await vscode.commands.executeCommand('claude-vscode.sidebar.open').then(undefined, () => {}); await new Promise((r) => setTimeout(r, 400)); await vscode.commands.executeCommand('claude-vscode.addToChat', uri, [uri]); });
  }
  return done.length ? 'Copied & attached to ' + done.join(' + ') : 'Copied to clipboard — paste into your chat (Ctrl/Cmd+V)';
}

const dataRoot = () => vscode.workspace.getConfiguration('mirrotex').get('dataDir') || path.join(os.homedir(), '.mirrotex');

// ---- mirror this IDE to the phone app (view-only). The phone's WebRTC peer lives in a Mirrotex webview, so when a phone
// connects and no webview is running yet, the Mirrotex sidebar is opened once (then focus goes back to the Explorer).
function ideEmit(e, p) {
  if (e === 'remote:signal') {
    if (!ready.size) { queued.push({ e, p, at: Date.now() }); revealForPhone(); return; }
  }
  broadcast(e, p);
}
async function revealForPhone() {
  if (revealing) return; revealing = true;
  try { await vscode.commands.executeCommand('workbench.view.extension.mirrotex'); } catch (_) {}
  setTimeout(() => { revealing = false; }, 8000);
}
function flushQueued() {
  const now = Date.now(); const q = queued; queued = [];
  for (const x of q) if (now - x.at < 25000) broadcast(x.e, x.p);
  if (revealing) { revealing = false; setTimeout(() => vscode.commands.executeCommand('workbench.view.explorer').then(undefined, () => {}), 600); }
}
function getIde() {
  if (ide) return ide;
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  ide = ideRemote({
    dataDir: path.join(dataRoot(), 'ide'), name: os.hostname() + ' · ' + vscode.env.appName, appName: vscode.env.appName,
    workspaceName: () => vscode.workspace.name || (folder && folder.name) || '', emit: ideEmit, log: (m) => out && out.appendLine(m),
  });
  ide.host.on('status', updateBar);
  ide.start(); updateBar();
  return ide;
}
function updateBar() {
  if (!ide) return;
  if (!ideBar) { ideBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50); ideBar.command = 'mirrotex.mirrorPhone'; }
  const st = ide.host.status();
  if (!st.enabled || !st.devices.length) { ideBar.hide(); return; }
  const live = st.devices.filter((d) => d.via).length;
  ideBar.text = live ? '$(device-mobile) Phone watching' : '$(device-mobile) Phone ready';
  ideBar.tooltip = live ? 'A phone is watching this IDE (view-only). Click to manage.' : 'Paired phone can watch this IDE. Click to manage.';
  ideBar.show();
}
function hasPairedPhone() {
  try { const j = JSON.parse(fs.readFileSync(path.join(dataRoot(), 'ide', 'remote.json'), 'utf8')); return !!(j.enabled !== false && (j.devices || []).some((d) => !d.pending)); } catch (_) { return false; }
}

function getCore() {
  if (core) return core;
  const dir = vscode.workspace.getConfiguration('mirrotex').get('dataDir') || path.join(os.homedir(), '.mirrotex');
  core = new Mirrotex({
    dataDir: dir, emit: broadcast,
    host: {
      attach,
      copyText: (t) => vscode.env.clipboard.writeText(String(t)),
      reveal: (f) => vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(f)),
      openExternal: (u) => vscode.env.openExternal(vscode.Uri.parse(u)),
    },
  });
  core.start();
  return core;
}

function html(webview, ctx) {
  const media = webview.asWebviewUri(vscode.Uri.joinPath(ctx.extensionUri, 'media')).toString() + '/';
  const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const csp = `default-src 'none'; img-src ${webview.cspSource} data: blob:; media-src blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' ${webview.cspSource}; connect-src ${webview.cspSource} blob:; frame-src http: https:; worker-src blob:;`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="${media}app.css"></head><body>
<script nonce="${nonce}">
const vs = acquireVsCodeApi(); let n = 0; const pend = new Map(), hs = {};
const fix = (v) => (v && v.type === 'Buffer' && Array.isArray(v.data) ? new Uint8Array(v.data) : v);
window.MX = { host: 'vscode', caps: { webview: false, remote: true }, assets: ${JSON.stringify(media)},
  invoke: (m, a) => new Promise((res, rej) => { const i = ++n; pend.set(i, { res, rej }); vs.postMessage({ t: 'invoke', i, m, a }); }),
  on: (e, f) => { (hs[e] = hs[e] || []).push(f); } };
window.addEventListener('message', (ev) => { const d = ev.data;
  if (d.t === 'res') { const p = pend.get(d.i); pend.delete(d.i); if (!p) return; d.err ? p.rej(new Error(d.err)) : p.res(fix(d.r)); }
  else if (d.t === 'ev') (hs[d.e] || []).forEach((f) => f(d.p)); });
</script><script nonce="${nonce}" src="${media}app.js"></script></body></html>`;
}

function wire(webview, ctx) {
  webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'media')] };
  webview.html = html(webview, ctx);
  const c = getCore();
  views.add(webview);
  webview.onDidReceiveMessage(async (m) => {
    if (m.t !== 'invoke') return;
    if (typeof m.m === 'string' && m.m.startsWith('remote.')) {
      try {
        const i = getIde(), fn = i.api[m.m.slice(7)]; if (!fn) throw new Error('Unknown method ' + m.m);
        const r = await fn(m.a || {});
        if (m.m === 'remote.status') { if (!ready.has(webview)) { ready.add(webview); flushQueued(); } }
        webview.postMessage({ t: 'res', i: m.i, r: norm(r) });
      } catch (e) { webview.postMessage({ t: 'res', i: m.i, err: String((e && e.message) || e) }); }
      return;
    }
    try { webview.postMessage({ t: 'res', i: m.i, r: norm(await c.invoke(m.m, m.a || {})) }); }
    catch (e) { webview.postMessage({ t: 'res', i: m.i, err: String((e && e.message) || e) }); }
  });
}

function activate(ctx) {
  out = vscode.window.createOutputChannel('Mirrotex');
  let sidebar, panel;
  ctx.subscriptions.push(vscode.window.registerWebviewViewProvider('mirrotex.view', {
    resolveWebviewView(view) { sidebar = view; wire(view.webview, ctx); view.onDidDispose(() => { views.delete(view.webview); ready.delete(view.webview); sidebar = null; }); },
  }, { webviewOptions: { retainContextWhenHidden: true } }));

  const openPanel = () => {
    if (panel) { panel.reveal(); return panel; }
    panel = vscode.window.createWebviewPanel('mirrotex.panel', 'Mirrotex', vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
    panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'media', 'icon.png');
    wire(panel.webview, ctx); panel.onDidDispose(() => { views.delete(panel.webview); ready.delete(panel.webview); panel = null; });
    return panel;
  };
  const send = async (name) => {
    if (!views.size) { await vscode.commands.executeCommand('workbench.view.extension.mirrotex'); await new Promise((r) => setTimeout(r, 900)); }
    for (const w of views) w.postMessage({ t: 'ev', e: 'cmd', p: name });
  };
  const reg = (id, fn) => ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('mirrotex.openPanel', openPanel);
  for (const [id, name] of [['screenshot', 'shot'], ['crop', 'crop'], ['long', 'long'], ['record', 'record'], ['openWeb', 'web']]) reg('mirrotex.' + id, () => send(name));
  reg('mirrotex.mirrorPhone', () => send('remote'));
  ctx.subscriptions.push({ dispose: () => { core && core.dispose(); ide && ide.stop(); ideBar && ideBar.dispose(); } });
  if (vscode.workspace.getConfiguration('mirrotex').get('phoneMirror', true) && hasPairedPhone()) getIde(); // reachable as soon as the IDE opens
}
function deactivate() { if (core) core.dispose(); if (ide) ide.stop(); }
module.exports = { activate, deactivate };
