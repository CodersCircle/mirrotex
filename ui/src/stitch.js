// Pure pixel logic for "long screenshot" (scroll capture). Frames are {data:Uint8ClampedArray RGBA, width, height}.

function rowDiff(a, ay, b, by, w, step = 4) {
  let sum = 0, n = 0;
  const ao = ay * w * 4, bo = by * w * 4;
  for (let x = 0; x < w; x += step) {
    const i = x * 4;
    sum += Math.abs(a.data[ao + i] - b.data[bo + i]) + Math.abs(a.data[ao + i + 1] - b.data[bo + i + 1]) + Math.abs(a.data[ao + i + 2] - b.data[bo + i + 2]);
    n += 3;
  }
  return sum / n;
}
function rowVariance(f, y) {
  const o = y * f.width * 4; let min = 255, max = 0;
  for (let x = 0; x < f.width; x += 4) { const v = f.data[o + x * 4] + f.data[o + x * 4 + 1] + f.data[o + x * 4 + 2]; const g = v / 3; if (g < min) min = g; if (g > max) max = g; }
  return max - min;
}

/** Mean abs diff over whole frame rows [y0,y1) at identical positions. */
export function frameDiff(a, b, y0 = 0, y1 = a.height) {
  let sum = 0, n = 0;
  for (let y = y0; y < y1; y += 3) { sum += rowDiff(a, y, b, y, a.width); n++; }
  return n ? sum / n : 0;
}

/** Height of the fixed (non-scrolling) strip at the bottom shared by both frames. */
export function fixedBottom(a, b, maxFrac = 0.25) {
  let h = 0; const max = Math.floor(a.height * maxFrac);
  while (h < max && rowDiff(a, a.height - 1 - h, b, b.height - 1 - h, a.width, 2) < 1.5) h++;
  return h;
}

/** Height of the fixed strip at the top (status bar / sticky app bar) shared by both frames. */
export function fixedTop(a, b, maxFrac = 0.3) {
  let h = 0; const max = Math.floor(a.height * maxFrac);
  while (h < max && rowDiff(a, h, b, h, a.width, 2) < 1.5) h++;
  return h;
}

/**
 * Find how many pixels `next` scrolled relative to `prev` (content moved up by s). 0 = no scroll.
 * Returns {shift, score, ok}. ok=false when no confident match.
 */
export function findShift(prev, next, { expected = 0, footer = 0 } = {}) {
  const H = prev.height, W = prev.width;
  const usableBottom = H - footer;
  if (frameDiff(prev, next, 0, usableBottom) < 0.6) return { shift: 0, score: 0, ok: true };
  // choose the most textured strip of `next` (below a possible sticky header) as the template
  const stripH = Math.max(24, Math.round(H * 0.08));
  let best = null;
  const top = fixedTop(prev, next) + 2;
  for (let a = top; a <= top + Math.round(H * 0.2); a += Math.round(stripH / 2)) {
    if (a + stripH >= usableBottom) break;
    let v = 0; for (let y = a; y < a + stripH; y += 4) v += rowVariance(next, y);
    if (!best || v > best.v) best = { a, v };
  }
  if (!best || best.v < 40) return { shift: 0, score: 999, ok: false };
  const a = best.a;
  let bestS = -1, bestScore = Infinity, second = Infinity;
  for (let s = 1; a + s + stripH <= usableBottom; s++) {
    let sc = 0, n = 0;
    for (let y = 0; y < stripH; y += 3) { sc += rowDiff(next, a + y, prev, a + y + s, W, 4); n++; if (sc / n > bestScore * 1.2 + 6) { sc = Infinity; break; } }
    sc = sc === Infinity ? Infinity : sc / n;
    const penal = expected ? Math.abs(s - expected) / H * 0.5 : 0;
    const tot = sc + penal;
    if (tot < bestScore) { second = bestScore; bestScore = tot; bestS = s; } else if (tot < second) second = tot;
  }
  const ok = bestS > 0 && bestScore < 4;
  return { shift: bestS, score: bestScore, ok };
}
