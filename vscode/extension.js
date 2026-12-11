'use strict';
const vscode = require('vscode');
const path = require('path');
const os = require('os');
const { Mirrotex } = require('../core');

let core, out;
const views = new Set(); // live webviews

const u8 = (b) => (b && b.buffer ? new Uint8Array(b) : b);
function norm(v) { // make Buffers structured-clone friendly
  if (Buffer.isBuffer(v)) return new Uint8Array(v);
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object' && !(v instanceof Uint8Array)) { const o = {}; for (const k of Object.keys(v)) o[k] = norm(v[k]); return o; }
  return v;
}
function broadcast(e, p) { const m = { t: 'ev', e, p: norm(p) }; for (const w of views) w.postMessage(m); }

const CHAT_HINTS = [/^antigravity\.openAgent$/, /^antigravity\.toggleChatFocus$/, /^antigravity\.openChatView$/, /claude.*(focus|open|sidebar)/i, /antigravity.*(agent|chat).*(focus|open)/i, /(agent|chat).*(focus)$/i, /workbench\.panel\.chat\.view\.copilot\.focus/];

async function attach(item) {
  const cfg = vscode.workspace.getConfiguration('mirrotex');
  if (!cfg.get('autoAttach', true)) return null;
  const all = await vscode.commands.getCommands(true);
  // Claude Code: attach the screenshot file as an @-mention in its chat box
  if (all.includes('claude-vscode.addToChat') && item && item.files && item.files[0]) {
    try {
      await vscode.commands.executeCommand('claude-vscode.sidebar.open').then(undefined, () => {});
      await new Promise((r) => setTimeout(r, 400));
      const uri = vscode.Uri.file(item.files[0]);
      await vscode.commands.executeCommand('claude-vscode.addToChat', uri, [uri]);
      out.appendLine('attach: Claude Code @-mention ' + item.files[0]);
      return 'Copied & attached to Claude chat';
    } catch (e) { out.appendLine('claude attach failed: ' + e.message); }
  }
  if (all.includes('antigravity.addContext') && item && item.files && item.files[0]) {
    try { await vscode.commands.executeCommand('antigravity.addContext', vscode.Uri.file(item.files[0])); out.appendLine('attach: antigravity.addContext'); } catch (e) { out.appendLine('addContext failed: ' + e.message); }
  }
  let cmd = cfg.get('chatFocusCommand', '');
  if (!cmd) for (const re of CHAT_HINTS) { cmd = all.find((c) => re.test(c)) || ''; if (cmd) break; }
  if (!cmd || !all.includes(cmd)) return 'Copied to clipboard — paste into your chat (Ctrl/Cmd+V)';
  try {
    await vscode.commands.executeCommand(cmd);
    if (cfg.get('autoPaste', true)) { await new Promise((r) => setTimeout(r, 350)); await vscode.commands.executeCommand('editor.action.clipboardPasteAction'); }
    out.appendLine(`attach: ran ${cmd} (+paste) for ${item.files[0]}`);
    return 'Copied & sent to chat (if it did not attach, press Ctrl/Cmd+V)';
  } catch (e) { out.appendLine('attach failed: ' + e.message); return 'Copied to clipboard — paste into your chat (Ctrl/Cmd+V)'; }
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
window.MX = { host: 'vscode', caps: { webview: false }, assets: ${JSON.stringify(media)},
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
    try { webview.postMessage({ t: 'res', i: m.i, r: norm(await c.invoke(m.m, m.a || {})) }); }
    catch (e) { webview.postMessage({ t: 'res', i: m.i, err: String((e && e.message) || e) }); }
  });
}

function activate(ctx) {
  out = vscode.window.createOutputChannel('Mirrotex');
  let sidebar, panel;
  ctx.subscriptions.push(vscode.window.registerWebviewViewProvider('mirrotex.view', {
    resolveWebviewView(view) { sidebar = view; wire(view.webview, ctx); view.onDidDispose(() => { views.delete(view.webview); sidebar = null; }); },
  }, { webviewOptions: { retainContextWhenHidden: true } }));

  const openPanel = () => {
    if (panel) { panel.reveal(); return panel; }
    panel = vscode.window.createWebviewPanel('mirrotex.panel', 'Mirrotex', vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
    panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, 'media', 'icon.png');
    wire(panel.webview, ctx); panel.onDidDispose(() => { views.delete(panel.webview); panel = null; });
    return panel;
  };
  const send = async (name) => {
    if (!views.size) { await vscode.commands.executeCommand('workbench.view.extension.mirrotex'); await new Promise((r) => setTimeout(r, 900)); }
    for (const w of views) w.postMessage({ t: 'ev', e: 'cmd', p: name });
  };
  const reg = (id, fn) => ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('mirrotex.openPanel', openPanel);
  for (const [id, name] of [['screenshot', 'shot'], ['crop', 'crop'], ['long', 'long'], ['record', 'record'], ['openWeb', 'web']]) reg('mirrotex.' + id, () => send(name));
  ctx.subscriptions.push({ dispose: () => core && core.dispose() });
}
function deactivate() { if (core) core.dispose(); }
module.exports = { activate, deactivate };
