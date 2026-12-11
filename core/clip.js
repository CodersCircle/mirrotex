'use strict';
// Native "copy image file to clipboard" for hosts without a clipboard image API (VS Code extension host).
const fs = require('fs');
const { run, which, IS_WIN, IS_MAC } = require('./util');

async function copyImageFile(file) {
  if (IS_WIN) {
    const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $i=[System.Drawing.Image]::FromFile($env:MX_FILE); [System.Windows.Forms.Clipboard]::SetImage($i); $i.Dispose()`;
    await run('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-Command', ps], { env: { ...process.env, MX_FILE: file }, timeout: 15000 });
  } else if (IS_MAC) {
    const cls = /\.jpe?g$/i.test(file) ? '«class JPEG»' : '«class PNGf»';
    await run('osascript', ['-e', `set the clipboard to (read (POSIX file "${file.replace(/"/g, '\\"')}") as ${cls})`], { timeout: 15000 });
  } else if (which('wl-copy')) {
    await new Promise((res, rej) => { const p = require('child_process').spawn('wl-copy', ['-t', 'image/png']); fs.createReadStream(file).pipe(p.stdin); p.on('close', res); p.on('error', rej); });
  } else if (which('xclip')) {
    await run('xclip', ['-selection', 'clipboard', '-t', 'image/png', '-i', file]);
  } else throw new Error('No clipboard tool (install xclip or wl-clipboard)');
}

module.exports = { copyImageFile };
