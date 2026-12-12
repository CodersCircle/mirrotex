'use strict';
/**
 * Mirrotex Remote — PC side of "control your PC from your phone".
 *
 * Signalling only (the video + input travel over WebRTC, peer to peer, encrypted by DTLS):
 *   - LAN:      the phone connects straight to a WebSocket server on this PC (ws://<lan-ip>:47800).
 *   - Internet: both sides meet at a tiny relay (relay/server.js) in a room derived from the pairing secret.
 * The phone tries LAN first and falls back to the relay automatically.
 *
 * Every signalling message is authenticated with HMAC-SHA256 using the secret from the pairing QR, so a relay
 * (or anyone on the Wi-Fi) can neither read the pairing secret nor inject/replace session descriptions.
 */
const crypto = require('crypto');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const { PollSocket } = require('./poll');

const LAN_PORT = 47800;
const PAIR_TTL = 10 * 60 * 1000;
const DEFAULT_RELAY = 'https://mirrotex.coderscircle.in/relay'; // HTTP long-poll relay (plain PHP hosting)
const OLD_RELAY = 'wss://relay.mirrotex.coderscircle.in';

const rand = (n = 12) => crypto.randomBytes(n).toString('base64url');
const roomOf = (secret) => crypto.createHash('sha256').update('mirrotex-room:' + secret).digest('hex').slice(0, 32);
const hmac = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('base64url');
const macOk = (secret, s, mac) => { try { const a = Buffer.from(hmac(secret, s)), b = Buffer.from(String(mac || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch (_) { return false; } };
const signed = (m) => `${m.t}\n${m.sid || ''}\n${m.data == null ? '' : m.data}`;

function lanAddrs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}

function lanMacs() {
  const out = new Set();
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal && i.mac && i.mac !== '00:00:00:00:00:00') out.add(i.mac);
  return [...out];
}

class RemoteHost extends EventEmitter {
  constructor({ dataDir, name }) {
    super();
    this.file = path.join(dataDir, 'remote.json');
    this.name = name || os.hostname();
    this.cfg = Object.assign({ hostId: rand(8), relay: DEFAULT_RELAY, turn: '', enabled: true, keepAwake: false, devices: [] }, this._read());
    this.sessions = new Map();           // sid -> { sid, dev, kind, ws, name }
    this.relayConns = new Map();         // room -> { ws, state, timer, tries }
    this.lan = { port: 0, server: null, error: '' };
    this.started = false;
    if (this.cfg.relay === OLD_RELAY) this.cfg.relay = DEFAULT_RELAY;
    this._save();
  }

  _read() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) { return {}; } }
  _save() { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.cfg, null, 2), { mode: 0o600 }); } catch (_) {} }
  _dev(id) { return this.cfg.devices.find((d) => d.id === id); }
  _devByRoom(room) { return this.cfg.devices.find((d) => d.room === room && (!d.pending || d.expires > Date.now())); }
  _prune() { const n = this.cfg.devices.length; this.cfg.devices = this.cfg.devices.filter((d) => !d.pending || d.expires > Date.now()); if (n !== this.cfg.devices.length) this._save(); }

  /* ---------------------------------------------------------------- lifecycle */
  start() {
    if (this.started) return; this.started = true;
    if (!this.cfg.enabled) { this.emit('status'); return; }
    this._startLan();
    this._prune();
    for (const d of this.cfg.devices) this._relayJoin(d);
    this.emit('status');
  }
  stop() {
    this.started = false;
    for (const s of [...this.sessions.values()]) this._endSession(s.sid, true);
    for (const r of this.relayConns.values()) { clearTimeout(r.timer); try { r.ws && r.ws.close(); } catch (_) {} }
    this.relayConns.clear();
    try { this.lan.server && this.lan.server.close(); } catch (_) {}
    this.lan = { port: 0, server: null, error: '' };
    this.emit('status');
  }
  setEnabled(on) { this.cfg.enabled = !!on; this._save(); this.stop(); if (on) this.start(); }
  setKeepAwake(on) { this.cfg.keepAwake = !!on; this._save(); this.emit('status'); }
  setTurn(v) { this.cfg.turn = String(v || '').trim(); this._save(); this.emit('status'); }
  setRelay(url) { this.cfg.relay = String(url || '').trim().replace(/\/+$/, ''); this._save(); this.stop(); if (this.cfg.enabled) this.start(); }

  /* ---------------------------------------------------------------- LAN signalling server */
  _startLan(port = LAN_PORT, tries = 0) {
    const server = new WebSocket.Server({ port, host: '0.0.0.0', maxPayload: 256 * 1024 });
    server.on('listening', () => { this.lan = { port, server, error: '' }; this.emit('status'); });
    server.on('error', (e) => {
      if (e.code === 'EADDRINUSE' && tries < 20) { try { server.close(); } catch (_) {} return this._startLan(port + 1, tries + 1); }
      this.lan = { port: 0, server: null, error: e.message }; this.emit('status');
    });
    server.on('connection', (ws) => {
      const t = setTimeout(() => { try { ws.close(); } catch (_) {} }, 8000); // must say hello quickly
      ws.once('message', (raw) => { clearTimeout(t); this._onHello(ws, 'lan', raw); });
      ws.on('error', () => {});
    });
  }

  /* ---------------------------------------------------------------- relay (internet) */
  _relayJoin(d) {
    const url = this.cfg.relay; if (!url || !this.started || !this.cfg.enabled) return;
    let r = this.relayConns.get(d.room);
    if (r && r.ws && (r.ws.readyState === WebSocket.OPEN || r.ws.readyState === WebSocket.CONNECTING)) return;
    if (!r) { r = { ws: null, state: 'connecting', timer: null, tries: 0 }; this.relayConns.set(d.room, r); }
    let ws;
    try { ws = /^https?:/i.test(url) ? new PollSocket(url, d.room, 'host') : new WebSocket(`${url}/ws?room=${d.room}&role=host`, { handshakeTimeout: 8000, maxPayload: 256 * 1024 }); } catch (_) { return; }
    r.ws = ws; r.state = 'connecting';
    ws.on('open', () => { r.state = 'online'; r.tries = 0; this.emit('status'); });
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch (_) { return; }
      if (m.t === 'peer-left') { for (const s of [...this.sessions.values()]) if (s.kind === 'relay' && s.dev.room === d.room) this._endSession(s.sid); return; }
      if (m.t === 'hello') return this._onHello(ws, 'relay', raw, d.room);
      this._onMsg(m, ws);
    });
    const retry = () => {
      r.state = 'offline'; this.emit('status');
      if (!this.started || !this._dev(d.id)) return;
      clearTimeout(r.timer); r.tries++;
      r.timer = setTimeout(() => this._relayJoin(d), Math.min(30000, 1500 * 2 ** Math.min(r.tries, 5)));
    };
    ws.on('close', retry); ws.on('error', () => {});
  }

  /* ---------------------------------------------------------------- hello / session setup */
  _onHello(ws, kind, raw, relayRoom) {
    let m; try { m = JSON.parse(raw); } catch (_) { return ws.close(); }
    if (m.t !== 'hello' || !m.room || !m.did || !m.sid) return ws.close();
    this._prune();
    const dev = this._devByRoom(m.room);
    if (!dev || (relayRoom && relayRoom !== m.room)) return ws.close();
    const ts = Number(m.ts) || 0;
    if (!macOk(dev.secret, `hello\n${m.sid}\n${m.did}\n${ts}`, m.mac) || Math.abs(Date.now() - ts) > 30 * 60 * 1000) return ws.close();
    if (dev.pending) { dev.pending = false; delete dev.expires; this.emit('paired', dev); }
    dev.phoneId = m.did; dev.name = String(m.name || dev.name || 'Phone').slice(0, 40); dev.plat = String(m.plat || ''); dev.lastSeen = Date.now(); this._save();
    // one live session per phone: the newest connection (e.g. LAN → internet fall-back) replaces the old one
    for (const s of [...this.sessions.values()]) if (s.dev.id === dev.id) this._endSession(s.sid);
    const s = { sid: String(m.sid), dev, kind, ws, name: dev.name };
    this.sessions.set(s.sid, s);
    if (kind === 'lan') {
      ws.on('message', (r2) => { let x; try { x = JSON.parse(r2); } catch (_) { return; } this._onMsg(x, ws); });
      ws.on('close', () => this._endSession(s.sid));
    }
    this.emit('status');
    this.emit('signal', { sid: s.sid, msg: { t: 'hello' }, device: { id: dev.id, name: dev.name, kind, control: dev.control !== false } });
  }

  _onMsg(m, ws) {
    const s = this.sessions.get(String(m.sid || ''));
    if (!s || s.ws !== ws) return;
    if (m.t === 'bye') return this._endSession(s.sid);
    if (!macOk(s.dev.secret, signed(m), m.mac)) return;
    this.emit('signal', { sid: s.sid, msg: { t: m.t, data: m.data } });
  }

  /** renderer → phone */
  send(sid, msg) {
    const s = this.sessions.get(sid); if (!s || s.ws.readyState !== WebSocket.OPEN) return false;
    const out = { t: msg.t, sid, data: msg.data == null ? '' : String(msg.data) };
    out.mac = hmac(s.dev.secret, signed(out));
    s.ws.send(JSON.stringify(out)); return true;
  }

  _endSession(sid, silent) {
    const s = this.sessions.get(sid); if (!s) return;
    this.sessions.delete(sid);
    try { if (s.kind === 'lan') s.ws.close(); else if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ t: 'bye', sid })); } catch (_) {}
    if (!silent) { this.emit('status'); this.emit('end', { sid }); }
  }

  /* ---------------------------------------------------------------- devices & pairing */
  async startPairing(QRCode) {
    this._prune();
    for (const d of this.cfg.devices) if (d.pending) this.cfg.devices = this.cfg.devices.filter((x) => x !== d);
    const secret = rand(24);
    const dev = { id: 'd_' + rand(6), name: 'New phone', secret, room: roomOf(secret), pending: true, expires: Date.now() + PAIR_TTL, control: true, added: Date.now() };
    this.cfg.devices.push(dev); this._save();
    this._relayJoin(dev);
    const payload = { v: 1, n: this.name, h: this.cfg.hostId, s: secret, l: lanAddrs().map((ip) => `ws://${ip}:${this.lan.port || LAN_PORT}`), r: this.cfg.relay, t: this.cfg.turn || undefined, m: lanMacs() };
    const code = 'mirrotex://pair?d=' + Buffer.from(JSON.stringify(payload)).toString('base64url');
    const qr = QRCode ? await QRCode.toDataURL(code, { margin: 1, width: 320, color: { dark: '#0b0b10', light: '#ffffff' } }) : '';
    this.emit('status');
    return { qr, code, expires: dev.expires };
  }
  cancelPairing() { this.cfg.devices = this.cfg.devices.filter((d) => !d.pending); this._save(); this.emit('status'); }
  removeDevice(id) {
    for (const s of [...this.sessions.values()]) if (s.dev.id === id) this._endSession(s.sid);
    const d = this._dev(id); this.cfg.devices = this.cfg.devices.filter((x) => x.id !== id); this._save();
    if (d) { const r = this.relayConns.get(d.room); if (r) { clearTimeout(r.timer); try { r.ws.close(); } catch (_) {} this.relayConns.delete(d.room); } }
    this.emit('status');
  }
  setControl(id, on) { const d = this._dev(id); if (d) { d.control = !!on; this._save(); this.emit('status'); } }
  canControl(sid) { const s = this.sessions.get(sid); return !!(s && s.dev.control !== false && this.cfg.enabled); }

  status() {
    this._prune();
    const live = new Map([...this.sessions.values()].map((s) => [s.dev.id, s.kind]));
    const relayStates = [...this.relayConns.values()].map((r) => r.state);
    return {
      enabled: this.cfg.enabled, keepAwake: !!this.cfg.keepAwake, macs: lanMacs(), name: this.name, turn: this.cfg.turn || '',
      lan: { port: this.lan.port, ips: lanAddrs(), error: this.lan.error },
      relay: { url: this.cfg.relay, state: !this.cfg.relay ? 'off' : relayStates.includes('online') ? 'online' : relayStates.length ? 'offline' : 'idle' },
      pairing: (this.cfg.devices.find((d) => d.pending) || {}).expires || 0,
      devices: this.cfg.devices.filter((d) => !d.pending).map((d) => ({ id: d.id, name: d.name, plat: d.plat || '', control: d.control !== false, via: live.get(d.id) || null, lastSeen: d.lastSeen || 0 })),
    };
  }
}

module.exports = { RemoteHost, roomOf, hmac, LAN_PORT };
