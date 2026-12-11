import assert from 'node:assert/strict';
import { findShift, fixedBottom, frameDiff } from '../ui/src/stitch.js';
import { splitNals } from '../ui/src/h264.js';

// ---- synthetic scrolling page ----
const W = 120, H = 400, PAGE = 1600, HEADER = 30, FOOTER = 40;
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const page = new Uint8ClampedArray(W * PAGE * 4);
for (let y = 0; y < PAGE; y++) {
  const block = Math.floor(y / 17) % 5, base = [255, 30, 200, 90, 160][block];
  for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; const v = (x % 7 === 0 || (y % 23) === 0) ? (rnd() * 255) | 0 : base; page[o] = v; page[o + 1] = (v * 3) & 255; page[o + 2] = 255 - v; page[o + 3] = 255; }
}
function frame(scroll) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    if (y < HEADER) { data.set([20, 20, 120, 255], o); continue; }
    if (y >= H - FOOTER) { data.set([240, 240, 240, 255], o); continue; }
    const src = ((scroll + y) * W + x) * 4; data.set(page.subarray(src, src + 4), o);
  }
  return { data, width: W, height: H };
}
const a = frame(0), b = frame(170), c = frame(170); 
assert.equal(fixedBottom(a, b), FOOTER);
assert.equal(findShift(a, c, { footer: FOOTER }).shift, 170);
assert.equal(findShift(b, c, { footer: FOOTER }).shift, 0);
const f3 = frame(300);
const r = findShift(b, f3, { footer: FOOTER, expected: 130 });
assert.ok(r.ok && r.shift === 130, 'shift ' + JSON.stringify(r));
assert.ok(frameDiff(a, b) > 5);

// ---- NAL splitting ----
const stream = new Uint8Array([0,0,0,1,0x67,1,2,3, 0,0,0,1,0x68,9, 0,0,1,0x65,5,5,5,5, 0,0,0,1,0x41,7]);
const { nals, rest } = splitNals(stream);
assert.deepEqual(nals.map((n) => [...n]), [[0x67,1,2,3],[0x68,9],[0x65,5,5,5,5]]);
assert.deepEqual([...rest], [0,0,0,1,0x41,7]);
console.log('all tests passed');
