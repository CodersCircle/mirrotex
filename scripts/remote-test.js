// Protocol test: pairs a fake phone with RemoteHost over the LAN socket and checks HMAC-signed signalling.
const os = require('os'), fs = require('fs'), path = require('path'), WebSocket = require('ws');
const { RemoteHost, roomOf, hmac } = require('../remote/host');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mxr-'));
  const h = new RemoteHost({ dataDir: dir, name: 'T' }); h.cfg.relay = ''; h.start();
  await new Promise((r) => setTimeout(r, 400));
  const p = await h.startPairing(null);
  const j = JSON.parse(Buffer.from(p.code.split('d=')[1], 'base64url')); const secret = j.s;
  const sig = []; h.on('signal', (x) => sig.push(x));
  const ws = new WebSocket('ws://127.0.0.1:' + h.lan.port); const got = [];
  ws.on('message', (m) => got.push(JSON.parse(m)));
  await new Promise((r) => ws.on('open', r));
  const sid = 's1', did = 'phone1', ts = Date.now();
  ws.send(JSON.stringify({ t: 'hello', sid, did, name: 'Test', ts, room: roomOf(secret), mac: hmac(secret, `hello\n${sid}\n${did}\n${ts}`) }));
  await new Promise((r) => setTimeout(r, 300));
  const ok1 = sig.some((x) => x.msg.t === 'hello');
  h.send(sid, { t: 'offer', data: 'SDP' }); await new Promise((r) => setTimeout(r, 200));
  const offer = got.find((m) => m.t === 'offer'); const ok2 = offer && offer.mac === hmac(secret, `offer\n${sid}\nSDP`);
  ws.send(JSON.stringify({ t: 'answer', sid, data: 'A', mac: 'bad' })); ws.send(JSON.stringify({ t: 'answer', sid, data: 'A', mac: hmac(secret, `answer\n${sid}\nA`) }));
  await new Promise((r) => setTimeout(r, 300));
  const answers = sig.filter((x) => x.msg.t === 'answer').length;
  // wrong secret must be rejected
  const w2 = new WebSocket('ws://127.0.0.1:' + h.lan.port); let closed = false; w2.on('close', () => (closed = true));
  await new Promise((r) => w2.on('open', r));
  w2.send(JSON.stringify({ t: 'hello', sid: 'x', did: 'e', ts, room: roomOf(secret), mac: 'nope' })); await new Promise((r) => setTimeout(r, 300));
  console.log({ hello: ok1, signedOffer: !!ok2, answersAccepted: answers, badMacRejected: closed, paired: h.status().devices.length });
  const pass = ok1 && ok2 && answers === 1 && closed && h.status().devices.length === 1;
  console.log(pass ? 'PASS' : 'FAIL'); h.stop(); process.exit(pass ? 0 : 1);
})();
