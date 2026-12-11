'use strict';
// Works out a short human/AI-readable name for the screen that is currently open on the device,
// e.g. "Complete your profile (com.allymech.guru_app)". Used in capture file names.
const { adb } = require('./adb');

const slug = (s, max = 48) => String(s || '').normalize('NFKD').replace(/[^\w\s-]/g, ' ').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, max).toLowerCase();
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

/** Pick the most title-like text on a uiautomator dump: highest visible text, below the status bar. */
function titleFromDump(xml, height) {
  const out = [];
  const re = /<node [^>]*?>/g; let m;
  while ((m = re.exec(xml))) {
    const n = m[0];
    const pkg = (/package="([^"]*)"/.exec(n) || [])[1] || '';
    if (/^com\.android\.systemui$|^android$/.test(pkg)) continue;
    const text = unesc(((/ text="([^"]*)"/.exec(n) || [])[1] || (/content-desc="([^"]*)"/.exec(n) || [])[1] || '')).replace(/\s+/g, ' ').trim();
    const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n);
    if (!text || !b || text.length < 3 || text.length > 60) continue;
    const top = +b[2], bottom = +b[4];
    if (top < height * 0.025 || top > height * 0.16 || bottom - top > height * 0.12) continue;
    out.push({ text, top, left: +b[1] });
  }
  out.sort((a, b2) => a.top - b2.top || a.left - b2.left);
  return out.length ? out[0].text : '';
}

async function androidLabel(id, quick) {
  let pkg = '', act = '';
  try {
    const w = String(await adb(id, ['shell', 'dumpsys window | grep -m1 mCurrentFocus'], { timeout: 4000, allowFail: true }));
    const m = /([\w.]+)\/([\w.$]+)\}/.exec(w); if (m) { pkg = m[1]; act = m[2].replace(pkg, '').replace(/^\./, ''); }
  } catch (_) {}
  let title = '';
  if (!quick) try {
    const xml = String(await adb(id, ['exec-out', 'uiautomator', 'dump', '/dev/tty'], { timeout: 3500, allowFail: true }));
    const h = +((/bounds="\[0,0\]\[\d+,(\d+)\]"/.exec(xml) || [])[1] || 2400);
    title = titleFromDump(xml, h);
  } catch (_) {}
  const app = pkg ? pkg.split('.').slice(-1)[0] : '';
  return { title, app: pkg, activity: act, slug: slug(title) || slug(act && !/^MainActivity$/i.test(act) ? act : app) || slug(app) };
}

async function label(ctx) {
  if (ctx.web) {
    let p = ''; try { const u = new URL(ctx.web.url); p = u.host + u.pathname.replace(/\/$/, ''); } catch (_) {}
    const t = ctx.web.title || '';
    return { title: t || p, slug: slug(t) || slug(p) };
  }
  if (ctx.platform === 'ios') return { title: ctx.name || 'iphone', slug: slug(ctx.name || 'iphone') };
  if (!ctx.id) return { title: '', slug: '' };
  return androidLabel(ctx.id, ctx.quick);
}

module.exports = { label, slug, titleFromDump };
