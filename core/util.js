'use strict';
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: opts.binary ? 'buffer' : 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: opts.timeout || 30000, windowsHide: true, env: opts.env || process.env }, (err, stdout, stderr) => {
      if (err && !opts.allowFail) { err.stderr = stderr && stderr.toString(); return reject(err); }
      resolve(stdout);
    });
  });
}

function which(bin) {
  const exts = IS_WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const e of exts) {
      const p = path.join(dir, bin + (IS_WIN ? e.toLowerCase() : e));
      try { if (fs.statSync(p).isFile()) return p; } catch (_) {}
    }
  }
  return null;
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }
function defaultDataDir() { return path.join(os.homedir(), '.mirrotex'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { spawn, run, which, stamp, ensureDir, defaultDataDir, sleep, IS_WIN, IS_MAC };
