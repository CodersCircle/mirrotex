'use strict';
const fs = require('fs');
const path = require('path');
const { ensureDir, stamp } = require('./util');

const MAX_HISTORY = 80;

class Store {
  constructor(dir) {
    this.dir = ensureDir(dir);
    this.capDir = ensureDir(path.join(dir, 'captures'));
    this.histFile = path.join(dir, 'history.json');
    this.setFile = path.join(dir, 'settings.json');
    this.history = this.read(this.histFile, []);
    this.settings = this.read(this.setFile, {});
    this.history = this.history.filter((h) => h.files.every((f) => fs.existsSync(f)) || h.kind === 'text');
  }
  read(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return d; } }
  write(f, v) { try { fs.writeFileSync(f, JSON.stringify(v)); } catch (_) {} }
  getSettings() { return this.settings; }
  setSettings(s) { this.settings = Object.assign({}, this.settings, s); this.write(this.setFile, this.settings); return this.settings; }
  resetSettings() { this.settings = {}; this.write(this.setFile, {}); return {}; }

  /** Save binary into captures dir. name e.g. "shot.png". */
  saveFile(name, bytes) {
    const file = path.join(this.capDir, `mirrotex-${stamp()}-${Math.random().toString(36).slice(2, 5)}-${name}`);
    fs.writeFileSync(file, Buffer.from(bytes));
    return file;
  }
  addHistory(item) {
    item.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    item.time = Date.now();
    this.history.unshift(item);
    while (this.history.length > MAX_HISTORY) {
      const old = this.history.pop();
      if (old.kind !== 'text' && old.dirOwned) fs.rm(old.dirOwned, { recursive: true, force: true }, () => {});
      else if (old.kind !== 'text') for (const f of old.files) fs.unlink(f, () => {});
    }
    this.persist();
    return item;
  }
  persist() { this.write(this.histFile, this.history); }
  get(id) { return this.history.find((h) => h.id === id); }
  remove(id) {
    const h = this.get(id); if (!h) return;
    this.history = this.history.filter((x) => x.id !== id);
    if (h.kind !== 'text') { if (h.dirOwned) fs.rm(h.dirOwned, { recursive: true, force: true }, () => {}); else for (const f of h.files) fs.unlink(f, () => {}); }
    this.persist();
  }
  clear() { for (const h of [...this.history]) this.remove(h.id); }
}

module.exports = { Store };
