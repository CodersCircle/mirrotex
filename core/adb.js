'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run, which, IS_WIN, IS_MAC, defaultDataDir } = require('./util');

let cached = null;

function candidates() {
  const exe = IS_WIN ? 'adb.exe' : 'adb';
  const list = [];
  const env = process.env;
  for (const k of ['ANDROID_HOME', 'ANDROID_SDK_ROOT']) if (env[k]) list.push(path.join(env[k], 'platform-tools', exe));
  list.push(path.join(defaultDataDir(), 'platform-tools', exe));
  if (IS_WIN && env.LOCALAPPDATA) list.push(path.join(env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', exe));
  if (IS_MAC) list.push(path.join(os.homedir(), 'Library/Android/sdk/platform-tools', exe));
  if (!IS_WIN && !IS_MAC) list.push(path.join(os.homedir(), 'Android/Sdk/platform-tools', exe));
  return list;
}

/** Locate adb: PATH first, then well-known SDK folders. Returns absolute path or null. */
function findAdb() {
  if (cached && fs.existsSync(cached)) return cached;
  const fromPath = which('adb');
  if (fromPath) return (cached = fromPath);
  for (const c of candidates()) if (fs.existsSync(c)) return (cached = c);
  return null;
}

function adbArgs(id, args) { return id ? ['-s', id, ...args] : args; }

async function adb(id, args, opts) {
  const bin = findAdb();
  if (!bin) throw new Error('adb not found. Install Android platform-tools and add it to PATH (or set ANDROID_HOME).');
  return run(bin, adbArgs(id, args), opts);
}
const sh = (id, cmd, opts) => adb(id, ['shell', cmd], opts);

module.exports = { findAdb, adb, sh, adbArgs };
