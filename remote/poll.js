'use strict';
/** WebSocket-shaped client for the HTTP long-poll relay (docs/relay/index.php), so Mirrotex works on plain PHP hosting. */
const { EventEmitter } = require('events');

class PollSocket extends EventEmitter {
  constructor(base, room, role) {
    super();
    this.q = `${String(base).replace(/\/+$/, '')}/?room=${room}&role=${role}`;
    this.readyState = 0; this.after = 0; this.peer = null; this.fails = 0; this.opened = false;
    this.ctl = new AbortController();
    setImmediate(() => this._loop());
  }
  async _loop() {
    while (this.readyState !== 3) {
      try {
        const r = await fetch(`${this.q}&act=poll&after=${this.after}&wait=${this.opened ? PollSocket.WAIT : 0}`, { signal: this.ctl.signal, cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        this.fails = 0;
        if (!this.opened) { this.opened = true; this.readyState = 1; this.emit('open'); }
        if (this.peer !== j.peer) {
          if (this.peer === true && j.peer === false) this.emit('message', JSON.stringify({ t: 'peer-left' }));
          this.peer = j.peer; this.emit('message', JSON.stringify({ t: 'peers', host: true, phone: true }));
        }
        for (const m of j.msgs || []) { this.after = Math.max(this.after, m.id); this.emit('message', m.m); }
      } catch (e) {
        if (this.readyState === 3) return;
        if (++this.fails >= 3 || !this.opened) { this.emit('error', e); this.close(); return; }
        await new Promise((res) => setTimeout(res, 1500));
      }
    }
  }
  send(data) {
    fetch(`${this.q}&act=send`, { method: 'POST', body: String(data), headers: { 'content-type': 'text/plain' } }).catch(() => {});
  }
  close() {
    if (this.readyState === 3) return; this.readyState = 3;
    try { this.ctl.abort(); } catch (_) {}
    this.emit('close');
  }
}
PollSocket.WAIT = 20; // seconds the server may hold a poll open
module.exports = { PollSocket };
