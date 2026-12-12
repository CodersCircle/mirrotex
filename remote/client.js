'use strict';
/**
 * Mirrotex Remote — "PC to PC": this PC acts as the *viewer* of another PC that runs Mirrotex (the same role the phone app plays).
 * Signalling happens here (main process): LAN WebSocket first, then the internet relay, every message HMAC-signed with the
 * pairing secret. The renderer owns the WebRTC peer connection (video + control channels) and just forwards offer/answer/ICE.
 */
const crypto = require('crypto');
const os = require('os');
const fs = require('fs');
const net = require('net');
const dgram = require('dgram');
const path = require('path');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const { PollSocket } = require('./poll');
const { roomOf, hmac } = require('./host');

const DEFAULT_RELAY = 'https://mirrotex.coderscircle.in/relay';
const rand = (n = 9) => crypto.randomBytes(n).toString('base64url');
const signed = (m) => `${m.t}\n${m.sid || ''}\n${m.data == null ? '' : m.data}`;
const macEq = (secret, s, mac) => { try { const a = Buffer.from(hmac(secret, s)), b = Buffer.from(String(mac || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch (_) { return false; } };

function parsePairing(code) {
  const u = new URL(String(code || '').trim());
  if (u.protocol !== 'mirrotex:' || u.hostname !== 'pair') throw new Error('Not a Mirrotex pairing link');
  const j = JSON.parse(Buffer.from(u.searchParams.get('d') || '', 'base64url').toString('utf8'));
  if (!j.h || !j.s) throw new Error('Pairing link is incomplete');
  let relay = j.r || DEFAULT_RELAY; if (/relay\.mirrotex\.coderscircle\.in/.test(relay)) relay = DEFAULT_RELAY;
  return { id: String(j.h), name: String(j.n || 'PC').slice(0, 60), secret: String(j.s), lan: Array.isArray(j.l) ? j.l : [], relay, turn: j.t || '', macs: Array.isArray(j.m) ? j.m : [] };
}

class RemoteClient extends EventEmitter {
  constructor({ dataDir }) {
    super();
    this.file = path.join(dataDir, 'peers.json');
    const d = this._read(); this.did = d.did || rand(9); this.peers = d.peers || [];
    this.sessions = new Map(); this._save();
  }
  _read() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { return {}; } }
  _save() { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify({ did: this.did, peers: this.peers }, null, 2), { mode: 0o600 }); } catch (_) {} }
  _peer(id) { return this.peers.find((p) => p.id === id); }

  list() { return this.peers.map((p) => ({ id: p.id, name: p.name, last: p.last || 0, canWake: !!(p.macs && p.macs.length) })); }
  add(code) {
    const p = parsePairing(code);
    const i = this.peers.findIndex((x) => x.id === p.id);
    if (i >= 0) this.peers[i] = Object.assign(this.peers[i], p); else this.peers.push(p);
    this._save(); return this.list();
  }
  remove(id) { for (const s of [...this.sessions.values()]) if (s.peer.id === id) this.end(s.sid); this.peers = this.peers.filter((p) => p.id !== id); this._save(); return this.list(); }
  setMacs(id, macs) { const p = this._peer(id); if (p && Array.isArray(macs) && macs.length) { p.macs = macs; this._save(); } }

  /* ------------------------------------------------------------------ connect */
  async connect(id) {
    const peer = this._peer(id); if (!peer) throw new Error('Unknown PC');
    for (const s of [...this.sessions.values()]) if (s.peer.id === id) this.end(s.sid);
    const sid = rand(8);
    let ws = null, via = '', lastErr = 'PC not reachable';
    if (peer.lan && peer.lan.length) { try { ws = await this._openLan(peer.lan); via = 'Wi-Fi'; } catch (e) { lastErr = e.message; } }
    if (!ws && peer.relay) { try { ws = await this._openRelay(peer); via = 'Internet'; } catch (e) { lastErr = e.message; } }
    if (!ws) throw new Error(lastErr);
    const s = { sid, peer, ws, via, helloSent: false };
    this.sessions.set(sid, s);
    const sayHello = () => {
      if (s.helloSent) return; s.helloSent = true;
      const ts = Date.now();
      ws.send(JSON.stringify({ t: 'hello', sid, did: this.did, name: (os.hostname() + ' (PC)').slice(0, 40), plat: 'desktop', ts, room: peer.room || roomOf(peer.secret), mac: hmac(peer.secret, `hello\n${sid}\n${this.did}\n${ts}`) }));
    };
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch (_) { return; }
      if (m.t === 'peers') { if (m.host) sayHello(); return; }
      if (m.t === 'peer-left') return this._finish(sid);
      if (m.sid !== sid) return;
      if (m.t === 'bye') return this._finish(sid);
      if (!macEq(peer.secret, signed(m), m.mac)) return; // forged / wrong PC
      this.emit('signal', { sid, msg: { t: m.t, data: m.data } });
    });
    ws.on('close', () => this._finish(sid)); ws.on('error', () => {});
    if (via === 'Wi-Fi') sayHello();
    peer.last = Date.now(); this._save();
    return { sid, via, name: peer.name, turn: peer.turn || '', peerId: peer.id };
  }
  _openLan(urls) {
    return new Promise((resolve, reject) => {
      let done = false, failed = 0; const socks = [];
      for (const u of urls) {
        let w; try { w = new WebSocket(u, { handshakeTimeout: 2000 }); } catch (_) { if (++failed === urls.length) reject(new Error('PC not reachable on Wi-Fi')); continue; }
        socks.push(w);
        w.on('open', () => { if (done) return w.close(); done = true; for (const o of socks) if (o !== w) try { o.close(); } catch (_) {} resolve(w); });
        w.on('error', () => { if (++failed === urls.length && !done) reject(new Error('PC not reachable on Wi-Fi')); });
      }
    });
  }
  _openRelay(peer) {
    return new Promise((resolve, reject) => {
      const room = peer.room || roomOf(peer.secret);
      const ws = /^https?:/i.test(peer.relay) ? new PollSocket(peer.relay, room, 'phone') : new WebSocket(`${peer.relay}/ws?room=${room}&role=phone`, { handshakeTimeout: 8000 });
      let ok = false;
      const t = setTimeout(() => { if (!ok) { try { ws.close(); } catch (_) {} reject(new Error('PC is offline (open Mirrotex on it)')); } }, 9000);
      // PollSocket reports presence with a synthetic 'peers' message; wait until the host is there, then hand the socket over
      const onMsg = (raw) => { let m; try { m = JSON.parse(raw); } catch (_) { return; } if (m.t === 'peers' && m.host && !ok) { ok = true; clearTimeout(t); ws.off('message', onMsg); setImmediate(() => { resolve(ws); setTimeout(() => ws.emit('message', JSON.stringify({ t: 'peers', host: true })), 0); }); } };
      ws.on('message', onMsg);
      ws.on('error', (e) => { if (!ok) { clearTimeout(t); reject(new Error('Relay unreachable: ' + e.message)); } });
    });
  }

  send(sid, msg) {
    const s = this.sessions.get(sid); if (!s || s.ws.readyState !== 1) return false;
    const out = { t: msg.t, sid, data: msg.data == null ? '' : String(msg.data) };
    out.mac = hmac(s.peer.secret, signed(out)); s.ws.send(JSON.stringify(out)); return true;
  }
  end(sid) {
    const s = this.sessions.get(sid); if (!s) return;
    try { if (s.ws.readyState === 1) s.ws.send(JSON.stringify({ t: 'bye', sid })); } catch (_) {}
    this._finish(sid, true);
  }
  _finish(sid, silent) {
    const s = this.sessions.get(sid); if (!s) return; this.sessions.delete(sid);
    try { s.ws.close(); } catch (_) {}
    if (!silent) this.emit('end', { sid });
  }
  stop() { for (const s of [...this.sessions.values()]) this.end(s.sid); }

  /* ------------------------------------------------------------------ presence + wake */
  async probe(id) {
    const p = this._peer(id); if (!p) return 'offline';
    const lan = await Promise.all((p.lan || []).map((u) => new Promise((res) => {
      try { const x = new URL(u); const so = net.connect({ host: x.hostname, port: +x.port || 47800, timeout: 1500 }); so.on('connect', () => { so.destroy(); res(true); }); so.on('timeout', () => { so.destroy(); res(false); }); so.on('error', () => res(false)); } catch (_) { res(false); }
    })));
    if (lan.some(Boolean)) return 'lan';
    if (/^https?:/i.test(p.relay || '')) {
      try {
        const r = await fetch(`${p.relay.replace(/\/+$/, '')}/?room=${p.room || roomOf(p.secret)}&role=phone&act=status`, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
        const j = await r.json(); if (j.host) return 'internet';
      } catch (_) {}
    }
    return 'offline';
  }
  /** Wake-on-LAN magic packets (same LAN only; the target adapter must allow it). */
  wake(id) {
    const p = this._peer(id); if (!p || !p.macs || !p.macs.length) throw new Error('Connect to this PC once while it is on so Mirrotex can learn how to wake it');
    const targets = new Set(['255.255.255.255']);
    for (const u of p.lan || []) { try { const h = new URL(u).hostname.split('.'); if (h.length === 4) targets.add(`${h[0]}.${h[1]}.${h[2]}.255`); } catch (_) {} }
    const sock = dgram.createSocket('udp4');
    sock.bind(0, () => {
      sock.setBroadcast(true);
      for (const mac of p.macs) {
        const b = Buffer.from(mac.replace(/[:-]/g, ''), 'hex'); if (b.length !== 6) continue;
        const pkt = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(b)]);
        for (const t of targets) for (const port of [9, 7]) sock.send(pkt, port, t);
      }
      setTimeout(() => sock.close(), 400);
    });
    return true;
  }
}

module.exports = { RemoteClient, parsePairing };
