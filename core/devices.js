'use strict';
const { adb, findAdb } = require('./adb');
const ios = require('./ios');

const MAX_DEVICES = 10;

function parseAdbDevices(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/).slice(1)) {
    const m = line.trim().match(/^(\S+)\s+(device|unauthorized|offline|authorizing|no permissions)\b(.*)$/);
    if (!m) continue;
    const info = {};
    for (const kv of m[3].trim().split(/\s+/)) { const i = kv.indexOf(':'); if (i > 0) info[kv.slice(0, i)] = kv.slice(i + 1); }
    out.push({
      id: m[1], platform: 'android', state: m[2],
      name: (info.model || info.device || m[1]).replace(/_/g, ' '),
      wireless: /^\d+\.\d+\.\d+\.\d+:\d+$/.test(m[1]) || m[1].includes('_adb-tls'),
    });
  }
  return out;
}

class DeviceWatcher {
  constructor(emit) { this.emit = emit; this.list = []; this.timer = null; this.sig = ''; this.warnings = []; this.busy = false; }
  start() { this.stop(); this.tick(); this.timer = setInterval(() => this.tick(), 2000); }
  stop() { clearInterval(this.timer); this.timer = null; }
  async tick() {
    if (this.busy) return; this.busy = true;
    const warnings = [];
    let devices = [];
    try {
      if (findAdb()) devices = parseAdbDevices(await adb(null, ['devices', '-l'], { timeout: 6000 }));
      else warnings.push('adb-missing');
    } catch (e) { warnings.push('adb-error:' + (e.message || e)); }
    try {
      const r = await ios.list();
      devices = devices.concat(r.devices);
      if (r.warning) warnings.push(r.warning);
    } catch (_) {}
    devices = devices.slice(0, MAX_DEVICES);
    const sig = JSON.stringify([devices, warnings]);
    this.busy = false;
    if (sig !== this.sig) { this.sig = sig; this.list = devices; this.warnings = warnings; this.emit('devices', { devices, warnings }); }
  }
}

module.exports = { DeviceWatcher, parseAdbDevices, MAX_DEVICES };
