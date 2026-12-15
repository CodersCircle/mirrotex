'use strict';
// Clipboard helpers that work with both the classic (sync) and the new async ClipboardItem API (Electron 45+).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { clipboard, nativeImage, ClipboardItem } = require('electron');
const legacy = typeof clipboard.readImage === 'function';

async function writeImageFile(file) {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) throw new Error('bad image');
  if (legacy) { clipboard.write({ image: img }); return; }
  const png = img.toPNG();
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
}
async function hasImage() {
  try { if (legacy) return !clipboard.readImage().isEmpty(); return JSON.stringify(await clipboard.read()).includes('image/'); } catch (_) { return false; }
}
// last resort when the Electron clipboard write did not take: let the OS do it
function osWrite(buf) {
  return new Promise((resolve) => {
    const p = path.join(os.tmpdir(), 'mirrotex-clip-' + Date.now() + '.png');
    try { fs.writeFileSync(p, buf); } catch (_) { return resolve(false); }
    const done = (ok) => { try { fs.unlinkSync(p); } catch (_) {} resolve(ok); };
    if (process.platform === 'win32') {
      const ps = "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $i=[System.Drawing.Image]::FromFile('" + p.replace(/'/g, "''") + "'); [System.Windows.Forms.Clipboard]::SetImage($i); $i.Dispose()";
      execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err) => done(!err));
    } else if (process.platform === 'darwin') {
      execFile('osascript', ['-e', 'set the clipboard to (read (POSIX file "' + p + '") as «class PNGf»)'], { timeout: 15000 }, (err) => done(!err));
    } else done(false);
  });
}
/** Puts a PNG on the clipboard. Returns true only when an image is really there afterwards. */
async function writeImageBuffer(buf) {
  try {
    if (legacy) clipboard.write({ image: nativeImage.createFromBuffer(buf) });
    else await clipboard.write([new ClipboardItem({ 'image/png': new Blob([buf], { type: 'image/png' }) })]);
    if (await hasImage()) return true;
  } catch (e) { console.error('clipboard write', e && e.message); }
  return osWrite(buf);
}
async function writeText(t) { await clipboard.writeText(String(t == null ? '' : t)); }
async function readText() { return String((await clipboard.readText()) || ''); }

module.exports = { writeImageFile, writeImageBuffer, writeText, readText };
