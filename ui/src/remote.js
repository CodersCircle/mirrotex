// Mirrotex Remote — desktop side in the renderer: captures the PC screen and streams it to paired phones over WebRTC,
// receives their touch / key events on a data channel and hands them to the main process for injection.
const STUN = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
// TURN is entered as  turn:host:3478,user,password  (optional; needed on strict mobile networks)
const iceFor = (turn) => { const [url, username, credential] = String(turn || '').split(',').map((x) => x.trim()); return url ? [STUN, { urls: [url], username, credential }] : [STUN]; };

import { createViewer } from './viewer.js';

export function createRemote({ MX, icon, esc, toast, refresh }) {
  const IDE = MX.host === 'vscode'; // IDE plugin: mirrors the IDE window to the phone (view-only) instead of the whole screen
  const viewer = createViewer({ MX, esc, toast, refresh });
  let xfer = null; // { name, pct } while an app is being sent to a phone
  let status = null, pairing = null, countdown = null, srcs = [], screenIdx = 0, stream = null, streamIdx = -1;
  const sess = new Map(); // sid -> { pc, ch, name }

  const reload = async () => { try { status = await MX.invoke('remote.status'); } catch (_) {} refresh(); };

  // IDE mode: the extension host grabs the IDE window as JPEG frames; draw them on a canvas and stream that to the phone
  let ideStream = null, ideBusy = false, idePending = null;
  async function ideCapture() {
    srcs = await MX.invoke('remote.sources');
    if (ideStream && ideStream.getVideoTracks()[0].readyState === 'live') return ideStream;
    const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720;
    const cx = cv.getContext('2d'); cx.fillStyle = '#111'; cx.fillRect(0, 0, cv.width, cv.height);
    const st = cv.captureStream(0), tr = st.getVideoTracks()[0];
    try { tr.contentHint = 'detail'; } catch (_) {}
    const draw = async (u8) => {
      if (ideBusy) { idePending = u8; return; }
      ideBusy = true;
      try {
        const bmp = await createImageBitmap(new Blob([u8], { type: 'image/jpeg' }));
        if (cv.width !== bmp.width || cv.height !== bmp.height) { cv.width = bmp.width; cv.height = bmp.height; }
        cx.drawImage(bmp, 0, 0); bmp.close(); if (tr.requestFrame) tr.requestFrame();
      } catch (_) {}
      ideBusy = false; if (idePending) { const n = idePending; idePending = null; draw(n); }
    };
    ideStream = st; ideDraw = draw; ideCv = cv; return st;
  }
  let ideDraw = null, ideCv = null;
  if (IDE) MX.on('ideframe', (p) => {
    if (!ideDraw || !p) return; let b = p.b;
    if (b && b.type === 'Buffer' && Array.isArray(b.data)) b = new Uint8Array(b.data); else if (b instanceof ArrayBuffer) b = new Uint8Array(b);
    if (b && b.length) ideDraw(b);
  });

  async function capture(idx) {
    if (IDE) return ideCapture();
    srcs = await MX.invoke('remote.sources');
    const s = srcs[idx] || srcs[0]; if (!s || !s.id) throw new Error('No screen to capture');
    if (stream && streamIdx === idx) return stream;
    const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: s.id, maxFrameRate: 30, maxWidth: 1920, maxHeight: 1920 } } });
    const vt = next.getVideoTracks()[0]; try { vt.contentHint = 'detail'; } catch (_) {}
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = next; streamIdx = idx; return stream;
  }

  const sig = (sid, t, data) => MX.invoke('remote.signal', { sid, msg: { t, data } });

  async function startSession(sid, device) {
    endSession(sid);
    const st = await capture(screenIdx);
    if (IDE) await MX.invoke('remote.frames', { on: true });
    const pc = new RTCPeerConnection({ iceServers: iceFor(status && status.turn), bundlePolicy: 'max-bundle' });
    const s = { pc, name: device.name, kind: device.kind, ch: null, mv: null };
    sess.set(sid, s);
    for (const t of st.getTracks()) pc.addTrack(t, st);
    s.ch = pc.createDataChannel('ctl', { ordered: true });
    s.fc = pc.createDataChannel('file', { ordered: true }); // files go straight PC <-> phone (nothing passes through the relay)
    s.fc.binaryType = 'arraybuffer';
    let rx = null;
    s.fc.onmessage = async (e) => {
      if (typeof e.data === 'string') {
        let j; try { j = JSON.parse(e.data); } catch (_) { return; }
        if (j.t === 'file') rx = { id: j.id, name: j.name, size: j.size, parts: [], got: 0 };
        else if (j.t === 'fileend' && rx && rx.id === j.id) {
          const r = rx; rx = null; let ok = r.got === r.size, err = ok ? '' : 'incomplete transfer';
          if (ok) { try { const all = new Uint8Array(r.got); let o = 0; for (const p of r.parts) { all.set(p, o); o += p.length; } const p = await MX.invoke('remote.saveFile', { sid, name: r.name, bytes: all }); toast('Received from phone: ' + r.name); } catch (er) { ok = false; err = String(er.message || er); } }
          send(s, { t: 'filedone', id: j.id, ok, err });
        }
      } else if (rx) { const u = new Uint8Array(e.data); rx.parts.push(u); rx.got += u.length; if (rx.got > 300 * 1024 * 1024) { rx = null; send(s, { t: 'filedone', ok: false, err: 'too large (max 300 MB from phone)' }); } }
    };
    s.mv = pc.createDataChannel('mv', { ordered: false, maxRetransmits: 0 });
    const onMsg = (e) => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } handle(sid, s, m); };
    s.ch.onmessage = onMsg; s.mv.onmessage = onMsg;
    s.ch.onopen = async () => {
      const inj = await MX.invoke('remote.injectorInfo').catch(() => ({ ok: false }));
      send(s, { t: 'info', host: status ? status.name : '', macs: status ? status.macs : undefined, screens: srcs.map((x) => ({ i: x.i, w: x.w, h: x.h, primary: x.primary })), cur: screenIdx, control: device.control, inj: inj.ok, awake: !!(status && status.keepAwake) });
      for (const sd of pc.getSenders()) tune(sd);
    };
    pc.onicecandidate = (e) => { if (e.candidate) sig(sid, 'ice', JSON.stringify(e.candidate)); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) endSession(sid); };
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    sig(sid, 'offer', offer.sdp);
  }
  function tune(sender, kbps) {
    try { const p = sender.getParameters(); if (!p.encodings || !p.encodings.length) p.encodings = [{}]; p.encodings[0].maxBitrate = (kbps || 6000) * 1000; p.degradationPreference = 'maintain-resolution'; sender.setParameters(p); } catch (_) {}
  }
  const send = (s, m) => { try { if (s.ch && s.ch.readyState === 'open') s.ch.send(JSON.stringify(m)); } catch (_) {} };

  async function handle(sid, s, m) {
    if (m.t === 'ping') return send(s, { t: 'pong', ts: m.ts });
    if (m.t === 'awake') { // phone toggles "keep this PC awake" (works over Wi-Fi, mobile data, anywhere the relay reaches)
      const ok = await MX.invoke('remote.awake', { sid, on: !!m.on }).catch(() => false);
      if (!ok) return send(s, { t: 'err', m: 'This phone is view-only' });
      for (const x of sess.values()) send(x, { t: 'info', awake: !!m.on }); return;
    }
    if (m.t === 'clipget') { const t = await MX.invoke('remote.clip', { sid }).catch(() => ''); return send(s, { t: 'clip', s: t }); }
    if (m.t === 'filedone') { xfer = null; refresh(); return toast(m.ok ? 'Sent — tap Install on your phone' : 'Phone: ' + (m.err || 'failed'), !m.ok); }
    if (m.t === 'quality') { for (const sd of s.pc.getSenders()) tune(sd, m.kbps); return; }
    if (IDE && m.t === 'screen') return;
    if (m.t === 'screen') {
      screenIdx = Math.max(0, m.i | 0);
      try {
        const st = await capture(screenIdx); const vt = st.getVideoTracks()[0];
        for (const x of sess.values()) { const sd = x.pc.getSenders().find((q) => q.track && q.track.kind === 'video'); if (sd) await sd.replaceTrack(vt); }
        await MX.invoke('remote.input', { sid, ev: { t: 'screen', i: screenIdx } });
        for (const x of sess.values()) send(x, { t: 'info', cur: screenIdx, screens: srcs.map((q) => ({ i: q.i, w: q.w, h: q.h, primary: q.primary })) });
      } catch (e) { send(s, { t: 'err', m: String(e.message || e) }); }
      return;
    }
    MX.invoke('remote.input', { sid, ev: m });
  }

  function endSession(sid) {
    const s = sess.get(sid); if (!s) return; sess.delete(sid);
    try { s.ch && s.ch.close(); s.mv && s.mv.close(); s.pc.close(); } catch (_) {}
    if (IDE) { if (!sess.size) { MX.invoke('remote.frames', { on: false }).catch(() => {}); if (ideStream) { ideStream.getTracks().forEach((t) => t.stop()); ideStream = null; ideDraw = null; } } return; }
    if (!sess.size && stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; streamIdx = -1; }
  }

  const canSend = () => [...sess.values()].some((s) => s.fc && s.fc.readyState === 'open');
  async function sendOne(fc, f) {
    const id = Math.random().toString(36).slice(2);
    fc.bufferedAmountLowThreshold = 1 << 20;
    fc.send(JSON.stringify({ t: 'file', id, name: f.name, size: f.size }));
    const CH = 16384, BLOCK = 1 << 20; let sent = 0, lastUi = 0;
    for (let o = 0; o < f.size; o += BLOCK) {
      const buf = new Uint8Array(await f.slice(o, o + BLOCK).arrayBuffer());
      for (let i = 0; i < buf.length; i += CH) {
        if (fc.readyState !== 'open') throw new Error('Phone disconnected');
        if (fc.bufferedAmount > (4 << 20)) await new Promise((r) => { fc.onbufferedamountlow = () => { fc.onbufferedamountlow = null; r(); }; });
        fc.send(buf.subarray(i, i + CH)); sent += Math.min(CH, buf.length - i);
      }
      xfer = { name: f.name, pct: Math.round(sent * 100 / f.size) };
      if (Date.now() - lastUi > 300) { lastUi = Date.now(); refresh(); }
    }
    fc.send(JSON.stringify({ t: 'fileend', id }));
  }
  async function sendFiles(files) {
    files = [...files]; if (!files.length) return;
    const targets = [...sess.values()].filter((s) => s.fc && s.fc.readyState === 'open');
    if (!targets.length) return toast('Open Mirrotex Remote on your phone and connect to this PC first', true);
    try {
      for (const f of files) { xfer = { name: f.name, pct: 0 }; refresh(); await sendOne(targets[0].fc, f); }
      xfer = null; refresh(); toast('Sent to ' + targets[0].name + ' — confirm the install on your phone');
    } catch (e) { xfer = null; refresh(); toast(String(e.message || e), true); }
  }
  document.addEventListener('change', (e) => { const t = e.target; if (t && t.id === 'rmApk') { const fl = [...t.files]; t.value = ''; sendFiles(fl); } });
  document.addEventListener('dragover', (e) => { if (e.target.closest && e.target.closest('#rmDrop')) e.preventDefault(); });
  document.addEventListener('drop', (e) => { if (e.target.closest && e.target.closest('#rmDrop')) { e.preventDefault(); e.stopPropagation(); sendFiles(e.dataTransfer.files); } }, true);

  MX.on('remote:status', (s) => { status = s; refresh(); });
  MX.on('remote:end', ({ sid }) => endSession(sid));
  MX.on('remote:signal', async ({ sid, msg, device }) => {
    try {
      if (msg.t === 'hello') return await startSession(sid, device);
      const s = sess.get(sid); if (!s) return;
      if (msg.t === 'answer') await s.pc.setRemoteDescription({ type: 'answer', sdp: msg.data });
      else if (msg.t === 'ice') await s.pc.addIceCandidate(JSON.parse(msg.data));
    } catch (e) { endSession(sid); toast('Remote: ' + (e.message || e), true); }
  });
  reload();

  /* ------------------------------------------------------------------ sheet */
  const left = (t) => { const s = Math.max(0, Math.round((t - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function ideHtml() {
    const st = status, on = st && st.enabled, ide = (st && st.ide) || {};
    const relay = st ? st.relay : { state: 'off' };
    const chip = (ok, text) => `<span class="tag ${ok ? 'ok' : 'warn2'}">${esc(text)}</span>`;
    const dev = (d) => `<div class="dev-row" style="cursor:default"><span class="ic">${icon('phone', 20)}</span><span><b>${esc(d.name)}</b><small>${d.via ? 'Watching via ' + (d.via === 'lan' ? 'Wi-Fi (LAN)' : 'Internet') : 'Paired · ' + (d.lastSeen ? 'last seen ' + new Date(d.lastSeen).toLocaleString() : 'not connected yet')}</small></span>
      <button class="ib" data-act="rmdel" data-id="${esc(d.id)}" title="Remove phone">${icon('trash', 16)}</button></div>`;
    return `<header>Mirror IDE to phone<button data-act="close">${icon('close', 18)}</button></header><div class="body">
      <p style="color:var(--muted);margin:0 0 8px">Watch this ${esc(ide.app || 'IDE')} window live in the Mirrotex phone app, on Wi-Fi or mobile data. View-only: the phone can't type into your IDE. It works while this IDE is open.</p>
      ${ide.supported === false ? '<p class="tag warn2" style="white-space:normal">Mirroring the IDE works on Windows for now. macOS and Linux are coming.</p>' : ''}
      <div class="row2" style="padding:6px 0"><span class="ic">${icon('globe', 20)}</span><span><b>Allow phone connections</b><small>Phones paired here can watch while this IDE is open</small></span>
        <button class="opt${on ? ' on' : ''}" data-act="rmon" data-on="${on ? 0 : 1}">${on ? 'On' : 'Off'}</button></div>
      ${on && st ? `<div class="chips" style="margin:2px 0 10px">${chip(st.lan.port, st.lan.port ? 'Wi-Fi ' + (st.lan.ips[0] || '') + ':' + st.lan.port : 'Wi-Fi unavailable')}${chip(relay.state === 'online', 'Internet ' + (relay.state === 'online' ? 'ready' : relay.state === 'idle' ? 'on pairing' : 'unreachable'))}</div>` : ''}
      ${pairing && pairing.expires > Date.now() ? `<div class="qrbox"><img src="${pairing.qr}" alt="Pairing QR"><div><b>Scan with the Mirrotex phone app</b><small>Expires in <span id="rmLeft">${left(pairing.expires)}</span> · phone and PC just need internet or the same Wi-Fi</small>
          <div class="field" style="margin-top:8px"><input id="rmCode" readonly value="${esc(pairing.code)}" onclick="this.select()"><button class="cta" data-act="rmcopy" title="Copy pairing link">${icon('copy', 16)}</button></div>
          <button class="opt" data-act="rmcancel">Cancel</button></div></div>`
        : `<button class="cta wide" data-act="rmpair" ${on ? '' : 'disabled'}>${icon('phone', 16)} Pair a new phone</button>`}
      <div class="sec">Paired phones</div>
      ${st && st.devices.length ? st.devices.map(dev).join('') : '<p style="color:var(--muted);padding:2px 10px">No phones yet.</p>'}
      <div class="sec">Internet relay</div>
      <div class="field"><input id="rmRelay" value="${esc(st ? st.relay.url : '')}" spellcheck="false" placeholder="https://your-relay.example.com"><button class="cta" data-act="rmrelay">${icon('tick', 16)}</button></div>
      <p style="color:var(--muted);font-size:11px">The relay only passes tiny signalling messages. Video goes directly between this PC and your phone, encrypted.</p></div>`;
  }
  function html() {
    if (IDE) return ideHtml();
    const st = status, on = st && st.enabled;
    const relay = st ? st.relay : { state: 'off' };
    const chip = (ok, text) => `<span class="tag ${ok ? 'ok' : 'warn2'}">${esc(text)}</span>`;
    const dev = (d) => `<div class="dev-row" style="cursor:default"><span class="ic">${icon('phone', 20)}</span><span><b>${esc(d.name)}</b><small>${d.via ? 'Connected via ' + (d.via === 'lan' ? 'Wi-Fi (LAN)' : 'Internet') : 'Paired · ' + (d.lastSeen ? 'last seen ' + new Date(d.lastSeen).toLocaleString() : 'not connected yet')}</small></span>
      <span style="display:flex;gap:6px;align-items:center"><button class="opt${d.control ? ' on' : ''}" data-act="rmctl" data-id="${esc(d.id)}" data-on="${d.control ? 0 : 1}" title="Allow this phone to control the PC">${d.control ? 'Control on' : 'View only'}</button><button class="ib" data-act="rmdel" data-id="${esc(d.id)}" title="Remove phone">${icon('trash', 16)}</button></span></div>`;
    return `<header>Phone remote<button data-act="close">${icon('close', 18)}</button></header><div class="body">
      <p style="color:var(--muted);margin:0 0 8px">See and control this PC from the Mirrotex phone app — live, no screenshots. Works on Wi-Fi and over the internet; it switches automatically.</p>
      <div class="row2" style="padding:6px 0"><span class="ic">${icon('sync', 20)}</span><span><b>Keep this PC awake</b><small>Stops sleep so your phone or another PC can always connect</small></span>
        <button class="opt${st && st.keepAwake ? ' on' : ''}" data-act="rmawake" data-on="${st && st.keepAwake ? 0 : 1}">${st && st.keepAwake ? 'On' : 'Off'}</button></div>
      <div class="row2" style="padding:6px 0"><span class="ic">${icon('globe', 20)}</span><span><b>Allow phone connections</b><small>Keeps running in the tray when the window is closed</small></span>
        <button class="opt${on ? ' on' : ''}" data-act="rmon" data-on="${on ? 0 : 1}">${on ? 'On' : 'Off'}</button></div>
      ${on && st ? `<div class="chips" style="margin:2px 0 10px">${chip(st.lan.port, st.lan.port ? 'Wi-Fi ' + (st.lan.ips[0] || '') + ':' + st.lan.port : 'Wi-Fi unavailable')}${chip(relay.state === 'online', 'Internet ' + (relay.state === 'online' ? 'ready' : relay.state === 'idle' ? 'on pairing' : 'unreachable'))}</div>` : ''}
      ${pairing && pairing.expires > Date.now() ? `<div class="qrbox"><img src="${pairing.qr}" alt="Pairing QR"><div><b>Scan with the Mirrotex phone app</b><small>Expires in <span id="rmLeft">${left(pairing.expires)}</span> · phone and PC just need internet or the same Wi-Fi</small>
          <div class="field" style="margin-top:8px"><input id="rmCode" readonly value="${esc(pairing.code)}" onclick="this.select()"><button class="cta" data-act="rmcopy" title="Copy pairing link">${icon('copy', 16)}</button></div>
          <button class="opt" data-act="rmcancel">Cancel</button></div></div>`
        : `<button class="cta wide" data-act="rmpair" ${on ? '' : 'disabled'}>${icon('phone', 16)} Pair a new phone</button>`}
      ${viewer.html()}
      <div class="sec">Send a file or app to your phone</div>
      <div class="drop" id="rmDrop" data-act="rmpick" style="cursor:pointer"><div class="cloud">${icon('upload', 26)}</div>${xfer ? `<b>Sending ${esc(xfer.name)} — ${xfer.pct}%</b>` : '<b>Drop a file or .apk here</b>or click to choose'}<br><small>${canSend() ? 'Phone connected — goes straight to it, then confirm the install on the phone' : 'Open Mirrotex Remote on the phone and connect to this PC first'}</small></div>
      <input type="file" id="rmApk" hidden>
      <div class="sec">Paired phones</div>
      ${st && st.devices.length ? st.devices.map(dev).join('') : '<p style="color:var(--muted);padding:2px 10px">No phones yet.</p>'}
      <div class="sec">Internet relay</div>
      <div class="field"><input id="rmRelay" value="${esc(st ? st.relay.url : '')}" spellcheck="false" placeholder="wss://your-relay.example.com"><button class="cta" data-act="rmrelay">${icon('tick', 16)}</button></div>
      <div class="sec">TURN server (optional)</div>
      <div class="field"><input id="rmTurn" value="${esc(st ? st.turn : '')}" spellcheck="false" placeholder="turn:your-vps:3478,user,password"><button class="cta" data-act="rmturn">${icon('tick', 16)}</button></div>
      <p style="color:var(--muted);font-size:11px">The relay only passes tiny signalling messages. Video and input go directly between PC and phone, encrypted. Run your own: <code>relay/server.js</code>.</p>
      ${navigator.platform.includes('Mac') ? '<p style="color:var(--muted);font-size:11px">macOS: allow Mirrotex under Privacy &amp; Security → Screen Recording and Accessibility.</p>' : ''}</div>`;
  }

  async function act(a, d) {
    const run = async (m, args) => { try { await MX.invoke(m, args); } catch (e) { toast(String(e.message || e), true); } await reload(); };
    if (a === 'rmon') return run('remote.enable', { on: d.on === '1' });
    if (a === 'rmpair') { try { pairing = await MX.invoke('remote.pair'); } catch (e) { return toast(String(e.message || e), true); } refresh(); clearInterval(countdown); countdown = setInterval(() => { const el = document.getElementById('rmLeft'); if (!el || !pairing) return clearInterval(countdown); if (pairing.expires <= Date.now()) { pairing = null; reload(); } else el.textContent = left(pairing.expires); }, 1000); return; }
    if (a === 'rmcancel') { pairing = null; return run('remote.cancel'); }
    if (a === 'rmcopy') { const v = pairing && pairing.code; try { await navigator.clipboard.writeText(v); toast('Pairing link copied'); } catch (_) { const i = document.getElementById('rmCode'); i && i.select(); document.execCommand('copy'); toast('Pairing link copied'); } return; }
    if (a.startsWith('rv')) return viewer.act(a, d);
    if (a === 'rmawake') return run('remote.awake', { on: d.on === '1' });
    if (a === 'rmpick') return document.getElementById('rmApk').click();
    if (a === 'rmdel') return run('remote.remove', { id: d.id });
    if (a === 'rmctl') return run('remote.control', { id: d.id, on: d.on === '1' });
    if (a === 'rmturn') return run('remote.turn', { v: document.getElementById('rmTurn').value });
    if (a === 'rmrelay') return run('remote.relay', { url: document.getElementById('rmRelay').value });
  }
  // lets the Notes window push a note image to a connected phone
  window.__mxShare = async (name, b64) => {
    if (!canSend()) return 'no-phone';
    try { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await sendFiles([new File([u], name, { type: 'image/png' })]); return 'sent'; } catch (_) { return 'error'; }
  };
  // a freshly paired phone ends the pairing view
  MX.on('remote:status', (s) => { if (pairing && s.devices.length && !s.pairing) { pairing = null; } });
  return { html, act, reload: () => { if (!IDE) viewer.reload(); return reload(); }, onOpen: () => { if (!IDE) viewer.reload(); return reload(); }, canSend, sendFiles };
}
