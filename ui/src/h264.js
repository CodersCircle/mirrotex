// Annex-B H.264 → canvas using WebCodecs. Input: raw bytes from `adb screenrecord --output-format=h264`.

/** Split a byte buffer into NAL units (start-code delimited). Returns {nals, rest} where rest is the
 *  trailing (possibly incomplete) NAL including its start code, so it can be prepended to next chunk. */
export function splitNals(buf) {
  const starts = [];
  for (let i = 0; i + 2 < buf.length; i++) {
    if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1) { starts.push(i + 3); i += 2; }
  }
  const nals = [];
  for (let k = 0; k < starts.length - 1; k++) {
    let end = starts[k + 1] - 3;
    while (end > starts[k] && buf[end - 1] === 0) end--; // trailing zero byte of 4-byte start code
    nals.push(buf.subarray(starts[k], end));
  }
  let rest = new Uint8Array(0);
  if (starts.length) {
    let s = starts[starts.length - 1] - 3;
    if (s > 0 && buf[s - 1] === 0) s--;
    rest = buf.subarray(s);
  } else rest = buf.length > 3 ? buf.subarray(buf.length - 3) : buf;
  return { nals, rest };
}

const SC = new Uint8Array([0, 0, 0, 1]);
function concat(...parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const hex2 = (n) => n.toString(16).padStart(2, '0');
export function codecFromSps(sps) { return 'avc1.' + hex2(sps[1]) + hex2(sps[2]) + hex2(sps[3]); }

export class H264Player {
  constructor(canvas, onFrame) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.onFrame = onFrame;
    this.buf = new Uint8Array(0); this.sps = null; this.pps = null; this.decoder = null; this.needKey = true; this.ts = 0; this.timer = null; this.frames = 0;
  }
  static supported() { return typeof VideoDecoder !== 'undefined'; }
  reset() {
    clearTimeout(this.timer); this.buf = new Uint8Array(0); this.sps = this.pps = null; this.needKey = true;
    if (this.decoder && this.decoder.state !== 'closed') { try { this.decoder.close(); } catch (_) {} }
    this.decoder = null;
  }
  push(chunk) {
    this.buf = this.buf.length ? concat(this.buf, chunk) : chunk;
    const { nals, rest } = splitNals(this.buf);
    this.buf = rest;
    for (const n of nals) this.nal(n);
    clearTimeout(this.timer);
    if (this.buf.length > 4) this.timer = setTimeout(() => this.flush(), 45);
  }
  flush() { // the last NAL has no following start code; decode it if it looks complete
    const { nals } = splitNals(concat(this.buf, SC));
    this.buf = new Uint8Array(0);
    for (const n of nals) this.nal(n);
  }
  configure(sps) {
    if (this.decoder && this.decoder.state !== 'closed') { try { this.decoder.close(); } catch (_) {} }
    this.decoder = new VideoDecoder({
      output: (f) => {
        if (this.canvas.width !== f.displayWidth || this.canvas.height !== f.displayHeight) { this.canvas.width = f.displayWidth; this.canvas.height = f.displayHeight; }
        this.ctx.drawImage(f, 0, 0); f.close(); this.frames++;
        if (this.onFrame) this.onFrame(this.canvas.width, this.canvas.height);
      },
      error: () => { this.needKey = true; this.decoder = null; this.lastSps = null; },
    });
    this.decoder.configure({ codec: codecFromSps(sps), optimizeForLatency: true, avc: { format: 'annexb' } });
    this.lastSps = sps; this.needKey = true;
  }
  nal(n) {
    if (!n.length) return;
    const t = n[0] & 31;
    if (t === 7) { this.sps = n; if (!this.decoder || !this.lastSps || this.lastSps.length !== n.length || this.lastSps.some((b, i) => b !== n[i])) this.configure(n); return; }
    if (t === 8) { this.pps = n; return; }
    if (!this.decoder || this.decoder.state !== 'configured') return;
    if (t === 5) {
      if (!this.sps || !this.pps) return;
      this.needKey = false;
      this.decode('key', concat(SC, this.sps, SC, this.pps, SC, n));
    } else if (t === 1 && !this.needKey) {
      if (this.decoder.decodeQueueSize > 8) return; // fall behind → drop, wait for next keyframe is costly; skip only when badly queued
      this.decode('delta', concat(SC, n));
    }
  }
  decode(type, data) {
    try { this.decoder.decode(new EncodedVideoChunk({ type, timestamp: (this.ts += 16666), data })); } catch (_) { this.needKey = true; }
  }
}
