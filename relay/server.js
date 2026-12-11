'use strict';
/**
 * Mirrotex relay — a tiny WebSocket meeting point so a phone can reach a PC over the internet.
 * It only forwards signalling text between the two ends of a room; it never sees video or input
 * (those go peer to peer over WebRTC) and every message is HMAC-signed by the PC/phone pair.
 *
 *   node relay/server.js            # PORT=8080 by default
 *   wss://<your-host>/ws?room=<id>&role=host|phone
 */
const http = require('http');
const WebSocket = require('ws');

const PORT = +process.env.PORT || 8080;
const MAX_ROOMS = +process.env.MAX_ROOMS || 5000;
const MAX_MSG = 256 * 1024;
const rooms = new Map(); // room -> { host: Set<ws>, phone: Set<ws> }

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ name: 'mirrotex-relay', ok: true, rooms: rooms.size }));
});
const wss = new WebSocket.Server({ noServer: true, maxPayload: MAX_MSG });

server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://x');
  const room = u.searchParams.get('room') || '', role = u.searchParams.get('role');
  if (u.pathname !== '/ws' || !/^[a-f0-9]{32}$/.test(room) || (role !== 'host' && role !== 'phone')) { socket.destroy(); return; }
  if (!rooms.has(room) && rooms.size >= MAX_ROOMS) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => join(ws, room, role));
});

function join(ws, room, role) {
  let r = rooms.get(room); if (!r) { r = { host: new Set(), phone: new Set() }; rooms.set(room, r); }
  const mine = r[role], other = r[role === 'host' ? 'phone' : 'host'];
  mine.add(ws);
  ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
  ws.send(JSON.stringify({ t: 'peers', host: r.host.size > 0, phone: r.phone.size > 0 }));
  for (const o of other) try { o.send(JSON.stringify({ t: 'peers', host: r.host.size > 0, phone: r.phone.size > 0 })); } catch (_) {}
  ws.on('message', (raw) => { for (const o of (role === 'host' ? r.phone : r.host)) if (o.readyState === WebSocket.OPEN) o.send(raw.toString()); });
  ws.on('close', () => {
    mine.delete(ws);
    for (const o of other) try { o.send(JSON.stringify({ t: 'peer-left' })); } catch (_) {}
    if (!r.host.size && !r.phone.size) rooms.delete(room);
  });
  ws.on('error', () => {});
}

setInterval(() => { for (const c of wss.clients) { if (!c.isAlive) { c.terminate(); continue; } c.isAlive = false; try { c.ping(); } catch (_) {} } }, 30000);
server.listen(PORT, () => console.log(`mirrotex relay on :${PORT}`));
