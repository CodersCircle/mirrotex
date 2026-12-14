'use strict';
// Clipboard helpers that work with both the classic (sync) and the new async ClipboardItem API (Electron 45+).
const fs = require('fs');
const { clipboard, nativeImage, ClipboardItem } = require('electron');
const legacy = typeof clipboard.readImage === 'function';

async function writeImageFile(file) {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) throw new Error('bad image');
  if (legacy) { clipboard.write({ image: img }); return; }
  const png = img.toPNG();
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
}
async function writeImageBuffer(buf) {
  if (legacy) { clipboard.write({ image: nativeImage.createFromBuffer(buf) }); return; }
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([buf], { type: 'image/png' }) })]);
}
async function writeText(t) { await clipboard.writeText(String(t == null ? '' : t)); }
async function readText() { return String((await clipboard.readText()) || ''); }

module.exports = { writeImageFile, writeImageBuffer, writeText, readText };
