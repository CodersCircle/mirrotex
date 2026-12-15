'use strict';
// Mirrotex "mirror this IDE to your phone" — runs inside the VS Code / Cursor / Antigravity extension host.
// Pairing, LAN + relay signalling reuse RemoteHost (same protocol as the desktop app, so the phone app needs no change).
// The extension host has no screen capture of its own, so a small helper grabs the IDE *window* (Windows: PrintWindow,
// works even when covered) and streams JPEG frames; the webview turns them into a WebRTC video track for the phone.
// The mirror is view-only: the phone is told "control: false" and every input event is dropped.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const QRCode = require('qrcode');
const { RemoteHost } = require('../remote/host');

const PS = String.raw`param([int]$ProcId, [string]$Hint, [string]$App, [int]$Fps, [int]$MaxW, [int]$Q)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging;
using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Diagnostics;
public static class G {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  static volatile bool force;
  static IntPtr Find(uint pid, string hint, string app) {
    IntPtr best = IntPtr.Zero; int bestScore = 0; long bestArea = 0;
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      RECT r; if (!GetWindowRect(h, out r)) return true;
      long w = r.R - r.L, hh = r.B - r.T; if (w < 300 || hh < 200) return true;
      uint p; GetWindowThreadProcessId(h, out p);
      var sb = new StringBuilder(512); GetWindowText(h, sb, 512); string t = sb.ToString();
      int s = 0;
      if (p == pid) s += 4;
      if (hint.Length > 0 && t.IndexOf(hint, StringComparison.OrdinalIgnoreCase) >= 0) s += 2;
      if (app.Length > 0 && t.IndexOf(app, StringComparison.OrdinalIgnoreCase) >= 0) s += 1;
      if (!(p == pid || (app.Length > 0 && t.IndexOf(app, StringComparison.OrdinalIgnoreCase) >= 0))) return true;
      long a = w * hh;
      if (s > bestScore || (s == bestScore && a > bestArea)) { best = h; bestScore = s; bestArea = a; }
      return true;
    }, IntPtr.Zero);
    return best;
  }
  static ImageCodecInfo Jpeg() { foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") return c; return null; }
  public static void Run(int pid, string hint, string app, int fps, int maxW, int q) {
    SetProcessDPIAware();
    var th = new Thread(delegate () { try { string l; while ((l = Console.In.ReadLine()) != null) if (l == "k") force = true; } catch (Exception) { } Environment.Exit(0); });
    th.IsBackground = true; th.Start();
    Stream o = Console.OpenStandardOutput();
    var codec = Jpeg(); var ep = new EncoderParameters(1); ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)q);
    byte[] prev = null; var since = Stopwatch.StartNew(); var tick = Stopwatch.StartNew(); int gap = 1000 / Math.Max(1, fps);
    while (true) {
      tick.Restart();
      try {
        IntPtr h = Find((uint)pid, hint, app);
        if (h != IntPtr.Zero) {
          RECT c; GetClientRect(h, out c); int w = c.R - c.L, hh = c.B - c.T;
          if (w > 50 && hh > 50) {
            using (var bmp = new Bitmap(w, hh, PixelFormat.Format24bppRgb)) {
              using (var g = Graphics.FromImage(bmp)) { IntPtr dc = g.GetHdc(); try { PrintWindow(h, dc, 3); } finally { g.ReleaseHdc(dc); } }
              Bitmap src = bmp; Bitmap scaled = null;
              if (w > maxW) { int nh = (int)((long)hh * maxW / w); scaled = new Bitmap(maxW, nh, PixelFormat.Format24bppRgb);
                using (var g2 = Graphics.FromImage(scaled)) { g2.InterpolationMode = InterpolationMode.HighQualityBilinear; g2.DrawImage(bmp, 0, 0, maxW, nh); } src = scaled; }
              byte[] jpg; using (var ms = new MemoryStream()) { src.Save(ms, codec, ep); jpg = ms.ToArray(); }
              if (scaled != null) scaled.Dispose();
              bool same = prev != null && prev.Length == jpg.Length && Same(prev, jpg);
              if (!same || force || since.ElapsedMilliseconds > 2500) {
                force = false; since.Restart(); prev = jpg;
                byte[] head = BitConverter.GetBytes(jpg.Length); o.Write(head, 0, 4); o.Write(jpg, 0, jpg.Length); o.Flush();
              }
            }
          }
        }
      } catch (IOException) { return; } catch (Exception) { }
      int wait = gap - (int)tick.ElapsedMilliseconds; if (wait > 0) Thread.Sleep(wait);
    }
  }
  static bool Same(byte[] a, byte[] b) { for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false; return true; }
}
'@
[G]::Run($ProcId, $Hint, $App, $Fps, $MaxW, $Q)
`;

module.exports = function ideRemote({ dataDir, name, appName, workspaceName, emit, log }) {
  const supported = process.platform === 'win32';
  const host = new RemoteHost({ dataDir, name });
  host.cfg.keepAwake = false;
  const L = (m) => { try { log && log(m); } catch (_) {} };

  // ---- frame grabber
  let proc = null, want = false, buf = Buffer.alloc(0), crashes = 0, retry = null, lastErr = '';
  function stopGrab() {
    want = false; clearTimeout(retry);
    if (proc) { const p = proc; proc = null; try { p.stdin.end(); } catch (_) {} setTimeout(() => { try { p.kill(); } catch (_) {} }, 800); }
  }
  function startGrab() {
    if (!supported) throw new Error('Mirroring the IDE to the phone works on Windows for now (macOS and Linux are coming).');
    want = true;
    if (proc) { try { proc.stdin.write('k\n'); } catch (_) {} return; }
    const file = path.join(os.tmpdir(), 'mirrotex-ide-grab.ps1');
    fs.writeFileSync(file, '﻿' + PS);
    const ws = String(workspaceName() || '');
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file,
      '-ProcId', String(process.ppid), '-Hint', ws, '-App', String(appName || ''), '-Fps', '8', '-MaxW', '1920', '-Q', '66'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    proc = p; buf = Buffer.alloc(0); lastErr = '';
    p.stderr.on('data', (d) => { lastErr += d.toString().slice(0, 400); });
    p.stdin.on('error', () => {});
    p.stdout.on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= 4) {
        const n = buf.readUInt32LE(0);
        if (n <= 0 || n > 20 * 1024 * 1024) { buf = Buffer.alloc(0); break; }
        if (buf.length < 4 + n) break;
        const jpg = Buffer.from(buf.subarray(4, 4 + n)); buf = buf.subarray(4 + n); crashes = 0;
        emit('ideframe', { b: jpg });
      }
    });
    p.on('exit', (code) => {
      if (proc !== p) return; proc = null;
      if (want && crashes < 4) { crashes++; L('IDE grabber exited (' + code + ') ' + lastErr + ' — restarting'); retry = setTimeout(() => { try { startGrab(); } catch (_) {} }, 1500 * crashes); }
      else if (want) L('IDE grabber stopped: ' + lastErr);
    });
  }

  // ---- same surface as the desktop app's remote.* methods (the shared UI calls these)
  const noList = async () => [];
  const api = {
    status: () => Object.assign(host.status(), { keepAwake: false, ide: { supported, app: appName || 'IDE' } }),
    pair: () => host.startPairing(QRCode),
    cancel: () => { host.cancelPairing(); return true; },
    remove: ({ id }) => { host.removeDevice(id); return true; },
    control: () => true,
    enable: ({ on }) => { host.setEnabled(on); return true; },
    awake: () => false,
    turn: ({ v }) => { host.setTurn(v); return true; },
    relay: ({ url }) => { host.setRelay(url); return true; },
    signal: ({ sid, msg }) => host.send(sid, msg),
    sources: () => [{ i: 0, id: 'ide', w: 1920, h: 1080, primary: true, label: appName || 'IDE' }],
    input: () => false,
    clip: () => '',
    saveFile: () => { throw new Error('This is a view-only IDE mirror'); },
    injectorInfo: () => ({ ok: false, error: 'view only' }),
    frames: ({ on }) => { if (on) startGrab(); else stopGrab(); return true; },
    cList: noList, cAdd: () => { throw new Error('Not available here'); }, cRemove: noList, cConnect: () => { throw new Error('Not available here'); },
    cEnd: () => true, cSignal: () => false, cProbe: async () => ({}), cWake: () => false, cMacs: () => true, cSave: () => '',
  };

  host.on('status', () => emit('remote:status', api.status()));
  host.on('signal', (p) => {
    if (p.msg && p.msg.t === 'hello' && p.device) p.device.control = false; // view-only mirror
    emit('remote:signal', p);
  });
  host.on('end', (p) => emit('remote:end', p));

  return {
    api, host,
    start() { host.start(); },
    stop() { stopGrab(); host.stop(); },
    hasDevices: () => host.cfg.devices.some((d) => !d.pending),
  };
};
