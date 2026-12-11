import * as H from '@hugeicons/core-free-icons';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../ui/src/icons.js', import.meta.url), 'utf8');
const pairs = [...src.matchAll(/(\w+): '(\w+Icon|\w+)'/g)].filter(m => /^[A-Z]/.test(m[2]));
const bad = pairs.filter(([, k, v]) => !H[v]).map(m => m[1] + ':' + m[2]);
console.log(bad.length ? 'MISSING ' + bad.join(', ') : 'all ' + pairs.length + ' icons ok');
for (const b of bad) { const stem = b.split(':')[1].replace(/Icon$/, '').replace(/\d+$/, ''); console.log(b, '→', Object.keys(H).filter(k => k.startsWith(stem) && k.endsWith('Icon')).slice(0, 6).join(', ')); }
