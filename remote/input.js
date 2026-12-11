'use strict';
/** Injects mouse / keyboard events on this PC (nut-js, lazy-loaded so the rest of the app never depends on it). */
let nut = null, loadErr = '';
function lib() {
  if (nut || loadErr) return nut;
  try {
    nut = require('@nut-tree-fork/nut-js');
    nut.mouse.config.autoDelayMs = 0; nut.mouse.config.mouseSpeed = 100000;
    nut.keyboard.config.autoDelayMs = 0;
  } catch (e) { loadErr = e.message; }
  return nut;
}

const NAMED = {
  Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Escape: 'Escape', Space: 'Space', Delete: 'Delete', Insert: 'Insert',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  CapsLock: 'CapsLock', Meta: 'LeftSuper', Win: 'LeftSuper', Cmd: 'LeftSuper',
  Ctrl: 'LeftControl', Control: 'LeftControl', Shift: 'LeftShift', Alt: 'LeftAlt',
  PrintScreen: 'Print', Menu: 'Menu',
};
function keyOf(k, Key) {
  if (NAMED[k] && Key[NAMED[k]] !== undefined) return Key[NAMED[k]];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(k)) return Key[k];
  if (/^[a-z]$/i.test(k)) return Key[k.toUpperCase()];
  if (/^[0-9]$/.test(k)) return Key['Num' + k];
  const sym = { '-': 'Minus', '=': 'Equal', '[': 'LeftBracket', ']': 'RightBracket', ';': 'Semicolon', "'": 'Quote', ',': 'Comma', '.': 'Period', '/': 'Slash', '\\': 'Backslash', '`': 'Grave' };
  return sym[k] ? Key[sym[k]] : undefined;
}
const BTN = (b, Button) => (b === 'right' ? Button.RIGHT : b === 'middle' ? Button.MIDDLE : Button.LEFT);

class Injector {
  /** @param {{pointFor:(screenIdx:number,nx:number,ny:number)=>{x:number,y:number}, copyText:(t:string)=>void}} env */
  constructor(env) { this.env = env; this.screen = 0; this.down = new Set(); this.last = { x: 0.5, y: 0.5 }; this.busy = Promise.resolve(); }
  get available() { return !!lib(); }
  get error() { lib(); return loadErr; }

  /** Events run one after the other so a fast stream of moves never reorders a click. */
  handle(ev) { this.busy = this.busy.then(() => this._do(ev)).catch(() => {}); return this.busy; }

  async _do(ev) {
    const n = lib(); if (!n) return;
    const { mouse, keyboard, Button, Key, Point } = n;
    const at = (nx, ny) => { this.last = { x: nx, y: ny }; const p = this.env.pointFor(this.screen, nx, ny); return new Point(Math.round(p.x), Math.round(p.y)); };
    switch (ev.t) {
      case 'screen': this.screen = Math.max(0, ev.i | 0); break;
      case 'move': await mouse.setPosition(at(+ev.x, +ev.y)); break;
      case 'down': { if (ev.x != null) await mouse.setPosition(at(+ev.x, +ev.y)); const b = BTN(ev.b, Button); await mouse.pressButton(b); this.down.add(b); break; }
      case 'up': { if (ev.x != null) await mouse.setPosition(at(+ev.x, +ev.y)); const b = BTN(ev.b, Button); await mouse.releaseButton(b); this.down.delete(b); break; }
      case 'click': {
        if (ev.x != null) await mouse.setPosition(at(+ev.x, +ev.y));
        const b = BTN(ev.b, Button);
        for (let i = 0; i < Math.min(3, ev.n || 1); i++) await mouse.click(b);
        break;
      }
      case 'scroll': { // dy > 0 scrolls the page down (content moves up), like a wheel
        const dy = Math.round(+ev.dy || 0), dx = Math.round(+ev.dx || 0);
        if (dy > 0) await mouse.scrollDown(dy); else if (dy < 0) await mouse.scrollUp(-dy);
        if (dx > 0) await mouse.scrollRight(dx); else if (dx < 0) await mouse.scrollLeft(-dx);
        break;
      }
      case 'key': { // {k:'c', mods:['ctrl']}
        const keys = []; const m = ev.mods || [];
        for (const mod of m) { const kk = keyOf(mod[0].toUpperCase() + mod.slice(1), Key) || keyOf(mod, Key); if (kk !== undefined) keys.push(kk); }
        const main = keyOf(ev.k, Key); if (main === undefined) break;
        keys.push(main);
        if (ev.a === 'down') await keyboard.pressKey(...keys); else if (ev.a === 'up') await keyboard.releaseKey(...keys);
        else { await keyboard.pressKey(...keys); await keyboard.releaseKey(...keys.reverse()); }
        break;
      }
      case 'text': { // paste through the clipboard so emoji / Hinglish / any layout work in every app
        const text = String(ev.s || '').slice(0, 4000); if (!text) break;
        if (/^[\x20-\x7e]+$/.test(text) && text.length <= 40) { await keyboard.type(text); break; }
        this.env.copyText(text);
        const ctrl = process.platform === 'darwin' ? Key.LeftSuper : Key.LeftControl;
        await keyboard.pressKey(ctrl, Key.V); await keyboard.releaseKey(ctrl, Key.V);
        break;
      }
      case 'releaseAll': for (const b of this.down) { try { await mouse.releaseButton(b); } catch (_) {} } this.down.clear(); break;
    }
  }
}

module.exports = { Injector };
