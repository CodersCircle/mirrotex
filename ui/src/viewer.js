// Mirrotex "PC to PC": this renderer shows ANOTHER PC's screen (WebRTC) and sends mouse / keyboard / clipboard / files to it.
// Signalling goes through the main process (remote/client.js); the peer connection lives here.
const STUN = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
const iceFor = (turn) => { const [url, username, credential] = String(turn || '').split(',').map((x) => x.trim()); return url ? [STUN, { urls: [url], username, credential }] : [STUN]; };
const NAMED = { Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Escape: 'Escape', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ' ': 'Space' };
for (let i = 1; i <= 12; i++) NAMED['F' + i] = 'F' + i;
const CSS = `
#mxv{position:fixed;inset:0;z-index:99999;background:#000;display:flex;flex-direction:column;font:13px system-ui,Segoe UI,sans-serif;color:#e8e8f0}
#mxv .bar{display:flex;align-items:center;gap:6px;padding:6px 10px;background:#0b0b10;border-bottom:1px solid #22222c;flex-wrap:wrap}
#mxv .bar b{margin-right:2px}#mxv .st{color:#7be0a0;font-size:12px;margin-right:auto}
#mxv button,#mxv select{background:#22222c;color:#e8e8f0;border:0;border-radius:8px;padding:6px 10px;font:inherit;cursor:pointer}
#mxv button:hover,#mxv select:hover{background:#2c2c3a}#mxv button.on{background:#7b45f6}
#mxv .stage{flex:1;position:relative;overflow:hidden;outline:none;cursor:none;background:#000}
#mxv video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
#mxv .msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;color:#aaa;text-align:center;padding:20px}
#mxv .toast{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);background:#22222cee;padding:8px 14px;border-radius:10px;display:none}
#mxv.full .bar{position:absolute;top:0;left:0;right:0;z-index:3;transform:translateY(-100%);transition:transform .15s}
#mxv.full .bar.show{transform:none}#mxv .hot{display:none;position:absolute;top:0;left:0;right:0;height:6px;z-index:4}#mxv.full .hot{display:block}
#mxv .prog{position:absolute;left:12px;right:12px;bottom:12px;background:#22222cee;padding:10px 14px;border-radius:10px;display:none}
#mxv .prog i{display:block;height:5px;background:#7b45f6;border-radius:3px;margin-top:6px;width:0}
`;

export function createViewer({ MX, esc, toast, refresh }) {
  let peers = [], presence = {}, cur = null, ui = null;
  const reload = async () => {
    try { peers = await MX.invoke('remote.cList'); } catch (_) {} refresh();
    for (const p of peers) MX.invoke('remote.cProbe', { id: p.id }).then((r) => { presence[p.id] = r; refresh(); }).catch(() => {});
  };

  /* ------------------------------------------------------------ sheet section */
  function html() {
    const dot = (id) => { const s = presence[id]; return `<i style="display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:${s === 'lan' || s === 'internet' ? '#5be37d' : s === 'offline' ? '#ffb454' : '#888'}"></i>${s === 'lan' ? 'Online · same Wi-Fi' : s === 'internet' ? 'Online · internet' : s === 'offline' ? 'Offline' : 'Checking…'}`; };
    return `<div class="sec">View another PC (PC to PC)</div>
      <p style="color:var(--muted);margin:0 0 8px;font-size:12px">On the other PC: Mirrotex → More → Phone remote → <b>Pair a new phone</b> → copy the link. Paste it here once; the PC stays in this list.</p>
      <div class="field"><input id="rvCode" placeholder="mirrotex://pair?d=…" spellcheck="false"><button class="cta" data-act="rvadd" title="Add PC">Add</button></div>
      ${peers.length ? peers.map((p) => `<div class="dev-row" style="cursor:default"><span class="ic">${'🖥'}</span><span><b>${esc(p.name)}</b><small>${dot(p.id)}</small></span>
        <span style="display:flex;gap:6px;align-items:center"><button class="opt on" data-act="rvgo" data-id="${esc(p.id)}">Connect</button>${presence[p.id] === 'offline' ? `<button class="opt" data-act="rvwake" data-id="${esc(p.id)}" title="Wake-on-LAN (same network)">Wake</button>` : ''}<button class="ib" data-act="rvdel" data-id="${esc(p.id)}" title="Forget this PC">✕</button></span></div>`).join('') : '<p style="color:var(--muted);padding:2px 10px">No other PCs yet.</p>'}`;
  }
  async function act(a, d) {
    if (a === 'rvadd') { const el = document.getElementById('rvCode'); const v = el && el.value.trim(); if (!v) return; try { peers = await MX.invoke('remote.cAdd', { code: v }); toast('PC added'); } catch (e) { toast(String(e.message || e), true); } return reload(); }
    if (a === 'rvdel') { peers = await MX.invoke('remote.cRemove', { id: d.id }); return reload(); }
    if (a === 'rvwake') { try { await MX.invoke('remote.cWake', { id: d.id }); toast('Wake signal sent — give it ~20 s'); setTimeout(reload, 20000); } catch (e) { toast(String(e.message || e), true); } return; }
    if (a === 'rvgo') return connect(d.id);
  }

  /* ------------------------------------------------------------ viewer window */
  function build(name) {
    if (!document.getElementById('mxvCss')) { const st = document.createElement('style'); st.id = 'mxvCss'; st.textContent = CSS; document.head.appendChild(st); }
    const root = document.createElement('div'); root.id = 'mxv';
    root.innerHTML = `<div class="hot"></div><div class="bar"><button data-v="back" title="Disconnect">←</button><b>${esc(name)}</b><span class="st">Connecting…</span>
      <select data-v="screen" style="display:none" title="Screen"></select>
      <select data-v="q" title="Quality"><option value="2500">Data saver</option><option value="6000" selected>Balanced</option><option value="12000">Sharp</option></select>
      <select data-v="keys" title="Special keys"><option value="">Special keys…</option><option value="Meta">Win key</option><option value="alttab">Alt+Tab</option><option value="wind">Win+D</option><option value="winl">Win+L (lock)</option><option value="altf4">Alt+F4</option><option value="esc">Esc</option><option value="taskmgr">Ctrl+Shift+Esc</option></select>
      <button data-v="cap" class="on" title="Send my keyboard to the other PC">Keyboard ✓</button>
      <button data-v="paste" title="Type my clipboard on the other PC">Paste mine →</button>
      <button data-v="copy" title="Copy the other PC's clipboard to mine">← Copy theirs</button>
      <button data-v="file" title="Send a file to the other PC">Send file</button><input type="file" data-v="fin" hidden>
      <button data-v="full" title="Full screen (hides this bar)">⛶ Full screen</button></div>
      <div class="stage" tabindex="0"><video autoplay playsinline muted></video><div class="msg">Connecting…</div><div class="prog"><span></span><i></i></div><div class="toast"></div></div>`;
    document.body.appendChild(root);
    const $ = (s) => root.querySelector(s);
    return { root, bar: $('.bar'), st: $('.st'), video: $('video'), stage: $('.stage'), msg: $('.msg'), toastEl: $('.toast'), prog: $('.prog'), $ };
  }
  const note = (t) => { if (!ui) return; ui.toastEl.textContent = t; ui.toastEl.style.display = 'block'; clearTimeout(ui._tt); ui._tt = setTimeout(() => (ui.toastEl.style.display = 'none'), 3500); };
  const sendCtl = (m) => { try { if (cur && cur.ch && cur.ch.readyState === 'open') cur.ch.send(JSON.stringify(m)); } catch (_) {} };
  const key = (k, mods = []) => sendCtl({ t: 'key', k, mods });

  async function connect(id) {
    if (cur) await disconnect(true);
    const p = peers.find((x) => x.id === id); const name = p ? p.name : 'PC';
    ui = build(name); bind();
    try {
      const r = await MX.invoke('remote.cConnect', { id });
      cur = { sid: r.sid, peerId: id, turn: r.turn, via: r.via, name, pc: null, ch: null, mv: null, fc: null, pendIce: [], remoteSet: false, rx: null, lastMv: 0, ping: null, live: false, rtt: -1 };
      cur.timer = setTimeout(() => { if (cur && !cur.live) fail('Timed out connecting'); }, 20000);
      ui.st.textContent = 'Connecting via ' + r.via + '…';
    } catch (e) { toast(String(e.message || e), true); closeUi(); }
  }
  function fail(m) { if (!ui) return; ui.msg.style.display = 'flex'; ui.msg.innerHTML = `<div>${esc(m)}</div><button data-v="retry" style="background:#7b45f6;color:#fff;border:0;border-radius:8px;padding:8px 16px;cursor:pointer">Reconnect</button>`; ui.msg.querySelector('[data-v=retry]').onclick = () => connect(cur ? cur.peerId : null); ui.st.textContent = m; }
  async function disconnect(silent) {
    const c = cur; cur = null;
    if (c) { clearInterval(c.ping); clearTimeout(c.timer); try { c.pc && c.pc.close(); } catch (_) {} try { await MX.invoke('remote.cEnd', { sid: c.sid }); } catch (_) {} }
    if (!silent) closeUi(); else closeUi();
  }
  function closeUi() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    document.removeEventListener('keydown', onKey, true); document.removeEventListener('keyup', onKey, true);
    if (ui) { ui.root.remove(); ui = null; }
  }

  MX.on('client:end', ({ sid }) => { if (cur && cur.sid === sid) { clearInterval(cur.ping); try { cur.pc && cur.pc.close(); } catch (_) {} cur.live = false; fail('Disconnected from the other PC'); } });
  MX.on('client:signal', async ({ sid, msg }) => {
    if (!cur || cur.sid !== sid) return;
    try {
      if (msg.t === 'offer') {
        const pc = new RTCPeerConnection({ iceServers: iceFor(cur.turn), bundlePolicy: 'max-bundle' }); cur.pc = pc;
        pc.ontrack = (e) => { if (ui) { ui.video.srcObject = e.streams[0]; ui.video.play().catch(() => {}); } };
        pc.ondatachannel = (e) => {
          const ch = e.channel;
          if (ch.label === 'ctl') { cur.ch = ch; ch.onmessage = (ev) => onCtl(ev.data); }
          else if (ch.label === 'mv') cur.mv = ch;
          else if (ch.label === 'file') { cur.fc = ch; ch.binaryType = 'arraybuffer'; ch.onmessage = onFile; }
        };
        pc.onicecandidate = (e) => { if (e.candidate) MX.invoke('remote.cSignal', { sid, msg: { t: 'ice', data: JSON.stringify(e.candidate) } }); };
        pc.onconnectionstatechange = () => {
          if (!cur || cur.pc !== pc) return;
          if (pc.connectionState === 'connected') live();
          else if (['failed', 'closed'].includes(pc.connectionState)) { clearInterval(cur.ping); cur.live = false; fail('Connection lost'); }
        };
        await pc.setRemoteDescription({ type: 'offer', sdp: msg.data }); cur.remoteSet = true;
        const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
        await MX.invoke('remote.cSignal', { sid, msg: { t: 'answer', data: ans.sdp } });
        for (const c of cur.pendIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      } else if (msg.t === 'ice') {
        const c = JSON.parse(msg.data); if (!c || !c.candidate) return;
        if (cur.pc && cur.remoteSet) await cur.pc.addIceCandidate(c).catch(() => {}); else cur.pendIce.push(c);
      }
    } catch (e) { fail('Connection error: ' + (e.message || e)); }
  });
  function live() {
    cur.live = true; clearTimeout(cur.timer); ui.msg.style.display = 'none'; ui.stage.focus();
    ui.st.textContent = cur.via;
    clearInterval(cur.ping); cur.ping = setInterval(() => sendCtl({ t: 'ping', ts: Date.now() }), 2000);
  }
  function onCtl(raw) {
    let m; try { m = JSON.parse(raw); } catch (_) { return; }
    if (m.t === 'pong') { cur.rtt = Date.now() - m.ts; ui && (ui.st.textContent = `${cur.via} · ${cur.rtt} ms`); }
    else if (m.t === 'info') {
      if (m.macs && m.macs.length) MX.invoke('remote.cMacs', { id: cur.peerId, macs: m.macs });
      if (m.screens && ui) { const sel = ui.$('[data-v=screen]'); sel.style.display = m.screens.length > 1 ? '' : 'none'; sel.innerHTML = m.screens.map((s) => `<option value="${s.i}">Screen ${s.i + 1}${s.primary ? ' (main)' : ''} ${s.w}×${s.h}</option>`).join(''); if (m.cur != null) sel.value = m.cur; }
      if (m.control === false) note('View only — control is off on that PC');
    } else if (m.t === 'clip') { navigator.clipboard.writeText(m.s || '').then(() => note('Copied the other PC\'s clipboard'), () => note('Could not write to clipboard')); }
    else if (m.t === 'filedone') note(m.ok ? 'File sent' : 'Other PC: ' + (m.err || 'failed'));
  }

  /* ------------------------------------------------------------ input */
  function rect() {
    const b = ui.video.getBoundingClientRect(), vw = ui.video.videoWidth, vh = ui.video.videoHeight;
    if (!vw || !vh) return { l: b.left, t: b.top, w: b.width, h: b.height };
    const k = Math.min(b.width / vw, b.height / vh), w = vw * k, h = vh * k;
    return { l: b.left + (b.width - w) / 2, t: b.top + (b.height - h) / 2, w, h };
  }
  const norm = (e) => { const r = rect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.l) / r.w)), y: Math.min(1, Math.max(0, (e.clientY - r.t) / r.h)) }; };
  const btn = (b) => (b === 2 ? 'right' : b === 1 ? 'middle' : 'left');
  let capture = true;
  function onKey(e) {
    if (!ui || !cur || !capture || e.metaKey && e.key === 'Meta' && false) return;
    if (!ui.root.contains(document.activeElement) && document.activeElement !== document.body && !ui.stage.contains(document.activeElement)) return;
    if (['Control', 'Shift', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) { e.preventDefault(); return; }
    e.preventDefault(); e.stopPropagation();
    if (e.type === 'keyup') return;
    const named = NAMED[e.key]; const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.metaKey && 'meta', e.shiftKey && (e.ctrlKey || e.altKey || e.metaKey || named) && 'shift'].filter(Boolean);
    if (named) return sendCtl({ t: 'key', k: named, mods });
    if (e.key.length === 1 && (e.ctrlKey || e.altKey || e.metaKey)) return sendCtl({ t: 'key', k: e.key.toLowerCase(), mods });
    if (e.key.length === 1) sendCtl({ t: 'text', s: e.key });
  }
  function bind() {
    const { stage, root, bar } = ui;
    document.addEventListener('keydown', onKey, true); document.addEventListener('keyup', onKey, true);
    stage.addEventListener('pointermove', (e) => { if (!cur) return; const n = Date.now(); if (n - cur.lastMv < 10) return; cur.lastMv = n; const p = norm(e); const m = { t: 'move', x: p.x, y: p.y }; const ch = cur.mv && cur.mv.readyState === 'open' ? cur.mv : cur.ch; try { ch && ch.readyState === 'open' && ch.send(JSON.stringify(m)); } catch (_) {} });
    stage.addEventListener('pointerdown', (e) => { e.preventDefault(); stage.focus(); stage.setPointerCapture(e.pointerId); const p = norm(e); sendCtl({ t: 'down', b: btn(e.button), x: p.x, y: p.y }); });
    stage.addEventListener('pointerup', (e) => { const p = norm(e); sendCtl({ t: 'up', b: btn(e.button), x: p.x, y: p.y }); });
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    stage.addEventListener('wheel', (e) => { e.preventDefault(); const f = (v) => (v === 0 ? 0 : Math.sign(v) * Math.max(1, Math.round(Math.abs(v) / 40))); sendCtl({ t: 'scroll', dy: f(e.deltaY), dx: f(e.deltaX) }); }, { passive: false });
    ui.root.querySelector('.hot').addEventListener('mouseenter', () => bar.classList.add('show'));
    bar.addEventListener('mouseleave', () => bar.classList.remove('show'));
    root.addEventListener('click', async (e) => {
      const v = e.target.closest('[data-v]'); if (!v) return; const a = v.dataset.v;
      if (a === 'back') return disconnect();
      if (a === 'cap') { capture = !capture; v.classList.toggle('on', capture); v.textContent = capture ? 'Keyboard ✓' : 'Keyboard ✗'; return; }
      if (a === 'paste') { try { const t = await navigator.clipboard.readText(); if (t) { sendCtl({ t: 'text', s: t }); note('Pasted on the other PC'); } else note('Your clipboard is empty'); } catch (_) { note('Allow clipboard access'); } return; }
      if (a === 'copy') { key('c', ['ctrl']); setTimeout(() => sendCtl({ t: 'clipget' }), 250); return; }
      if (a === 'file') return ui.$('[data-v=fin]').click();
      if (a === 'full') { if (document.fullscreenElement) { document.exitFullscreen(); root.classList.remove('full'); } else { await root.requestFullscreen().catch(() => {}); root.classList.add('full'); } ui.stage.focus(); }
    });
    root.addEventListener('change', (e) => {
      const v = e.target.closest('[data-v]'); if (!v) return; const a = v.dataset.v;
      if (a === 'screen') sendCtl({ t: 'screen', i: +v.value });
      if (a === 'q') sendCtl({ t: 'quality', kbps: +v.value });
      if (a === 'keys') { const m = { Meta: ['Meta'], alttab: ['Tab', ['alt']], wind: ['d', ['meta']], winl: ['l', ['meta']], altf4: ['F4', ['alt']], esc: ['Escape'], taskmgr: ['Escape', ['ctrl', 'shift']] }[v.value]; if (m) key(m[0], m[1] || []); v.value = ''; ui.stage.focus(); }
      if (a === 'fin') { const f = v.files[0]; v.value = ''; if (f) sendFile(f); }
    });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && ui) ui.root.classList.remove('full'); }, { once: false });
  }

  /* ------------------------------------------------------------ files (direct, same protocol as the phone) */
  async function sendFile(f) {
    const fc = cur && cur.fc; if (!fc || fc.readyState !== 'open') return note('Not connected');
    const id = Math.random().toString(36).slice(2); fc.bufferedAmountLowThreshold = 1 << 20;
    fc.send(JSON.stringify({ t: 'file', id, name: f.name, size: f.size }));
    ui.prog.style.display = 'block'; const bar = ui.prog.querySelector('i'), lab = ui.prog.querySelector('span'); lab.textContent = 'Sending ' + f.name;
    const CH = 16384, BLOCK = 1 << 20; let sent = 0;
    try {
      for (let o = 0; o < f.size; o += BLOCK) {
        const buf = new Uint8Array(await f.slice(o, o + BLOCK).arrayBuffer());
        for (let i = 0; i < buf.length; i += CH) {
          if (fc.readyState !== 'open') throw new Error('Disconnected');
          if (fc.bufferedAmount > (4 << 20)) await new Promise((r) => { fc.onbufferedamountlow = () => { fc.onbufferedamountlow = null; r(); }; });
          fc.send(buf.subarray(i, i + CH)); sent += Math.min(CH, buf.length - i);
        }
        bar.style.width = Math.round(sent * 100 / f.size) + '%';
      }
      fc.send(JSON.stringify({ t: 'fileend', id }));
    } catch (e) { note('Send failed: ' + (e.message || e)); }
    setTimeout(() => { if (ui) { ui.prog.style.display = 'none'; bar.style.width = '0'; } }, 800);
  }
  async function onFile(e) {
    if (typeof e.data === 'string') {
      let j; try { j = JSON.parse(e.data); } catch (_) { return; }
      if (j.t === 'file') cur.rx = { id: j.id, name: j.name, size: j.size, parts: [], got: 0 };
      else if (j.t === 'fileend' && cur.rx && cur.rx.id === j.id) {
        const r = cur.rx; cur.rx = null; let ok = r.got === r.size, err = ok ? '' : 'incomplete transfer';
        if (ok) { try { const all = new Uint8Array(r.got); let o = 0; for (const p of r.parts) { all.set(p, o); o += p.length; } await MX.invoke('remote.cSave', { name: r.name, bytes: all }); note('Received ' + r.name + ' (Downloads/Mirrotex)'); } catch (er) { ok = false; err = String(er.message || er); } }
        sendCtl({ t: 'filedone', id: j.id, ok, err });
      }
    } else if (cur.rx) { const u = new Uint8Array(e.data); cur.rx.parts.push(u); cur.rx.got += u.length; if (ui && cur.rx.size) { ui.prog.style.display = 'block'; ui.prog.querySelector('span').textContent = 'Receiving ' + cur.rx.name; ui.prog.querySelector('i').style.width = Math.round(cur.rx.got * 100 / cur.rx.size) + '%'; } }
  }

  window.mxViewer = { connect, disconnect, sendFile, get cur() { return cur; }, get ui() { return ui; } }; // debugging hook
  return { html, act, reload, isOpen: () => !!ui };
}
