// Round-trip test of the HTTP long-poll relay: node scripts/relay-live-test.js https://host/relay
const { PollSocket } = require('../remote/poll');
const base = process.argv[2] || 'https://mirrotex.coderscircle.in/relay';
const room = require('crypto').randomBytes(16).toString('hex');
const h = new PollSocket(base, room, 'host'), p = new PollSocket(base, room, 'phone');
const t0 = Date.now(); let ok = { hello: 0, offer: 0 };
h.on('error', (e) => console.log('host err', e.message)); p.on('error', (e) => console.log('phone err', e.message));
h.on('message', (m) => { if (m.includes('"hello"')) { ok.hello = Date.now() - t0; h.send(JSON.stringify({ t: 'offer', sid: 'x' })); } });
p.on('message', (m) => { if (m.includes('"offer"')) ok.offer = Date.now() - t0; });
p.on('open', () => setTimeout(() => p.send(JSON.stringify({ t: 'hello' })), 800));
setTimeout(() => { console.log(ok.hello && ok.offer ? 'PASS' : 'FAIL', ok); p.close(); h.close(); process.exit(ok.hello && ok.offer ? 0 : 1); }, 8000);
