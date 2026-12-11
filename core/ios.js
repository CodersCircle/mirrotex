'use strict';
// iPhone / iPad support. Uses libimobiledevice (idevice_id / idevicescreenshot) and,
// for iOS 17+, pymobiledevice3 when present. View-only: iOS has no public input-injection API.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run, which, sleep, IS_WIN } = require('./util');

let toolCache;
function tools() {
  if (toolCache) return toolCache;
  const t = { idevice_id: which('idevice_id'), shot: which('idevicescreenshot'), info: which('ideviceinfo'), pmd3: which('pymobiledevice3') };
  return (toolCache = t);
}
setInterval(() => { toolCache = undefined; }, 30000).unref();

async function list() {
  const t = tools();
  if (!t.idevice_id) return { devices: [], warning: 'ios-tools-missing' };
  let ids = [];
  try { ids = (await run(t.idevice_id, ['-l'], { timeout: 5000 })).split(/\r?\n/).map((s) => s.trim()).filter(Boolean); } catch (_) { return { devices: [] }; }
  const devices = [];
  for (const id of ids) {
    let name = 'iPhone', model = '';
    if (t.info) {
      try {
        name = (await run(t.info, ['-u', id, '-k', 'DeviceName'], { timeout: 4000 })).trim() || name;
        model = (await run(t.info, ['-u', id, '-k', 'ProductType'], { timeout: 4000 })).trim();
      } catch (_) {}
    }
    devices.push({ id, platform: 'ios', state: 'device', name, model, wireless: false, viewOnly: true });
  }
  return { devices };
}

async function screenshot(id) {
  const t = tools();
  const tmp = path.join(os.tmpdir(), `mx-ios-${process.pid}-${Date.now()}.png`);
  try {
    if (t.shot) {
      await run(t.shot, ['-u', id, tmp], { timeout: 15000 });
    } else if (t.pmd3) {
      await run(t.pmd3, ['developer', 'dvt', 'screenshot', tmp, '--udid', id], { timeout: 20000 });
    } else throw new Error('Install libimobiledevice (idevicescreenshot) or pymobiledevice3 to mirror iPhone.');
    return fs.readFileSync(tmp);
  } finally { fs.unlink(tmp, () => {}); }
}

/** Polling "stream": emits PNG frames ~1-2 fps. */
function startStream(id, onFrame, onError) {
  let stopped = false;
  (async () => {
    let fails = 0;
    while (!stopped) {
      const t0 = Date.now();
      try { const png = await screenshot(id); if (!stopped) onFrame(png); fails = 0; }
      catch (e) { if (++fails >= 3) { onError(e); return; } }
      await sleep(Math.max(80, 600 - (Date.now() - t0)));
    }
  })();
  return () => { stopped = true; };
}

module.exports = { list, screenshot, startStream, tools };
