// Sanity checks on the generated network: continuity, legal switches, stops, grades and clearances.
import fs from 'node:fs';
import path from 'node:path';
import { OUT } from './config.mjs';
const N = JSON.parse(fs.readFileSync(path.join(OUT, 'network.json'))); let bad = 0; const fail = (m) => { bad++; console.log('FAIL', m); };
const P = N.segs.map((s) => { const o = []; for (let i = 0; i < s.p.length; i += 3) o.push([s.p[i] / 10, s.p[i + 1] / 10, s.p[i + 2] / 100]); return o; });
for (const p of N.paths) {
  const tag = `${p.line} to ${p.head}`; if (p.segs) for (let i = 1; i < p.segs.length; i++) if (!N.segs[p.segs[i - 1]].x.includes(p.segs[i])) fail(`${tag}: illegal move between segments ${p.segs[i - 1]} and ${p.segs[i]}`);
  p.stops.forEach((s, i) => { if (s.s < 0 || s.s > p.len || (i && s.s <= p.stops[i - 1].s)) fail(`${tag}: stop order at ${s.n}`); }); if (!p.trips[0].length) fail(`${tag}: no weekday trips`);
  if (p.segs) { const q = p.segs.flatMap((i) => P[i]); let m = 0; for (let i = 1; i < q.length; i++) { const d = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); if (d > 9) fail(`${tag}: ${d.toFixed(0)} m gap`); if (d > 1) m = Math.max(m, Math.abs(q[i][2] - q[i - 1][2]) / d); } if (m > (p.mode === 'subway' ? 0.05 : 0.1)) fail(`${tag}: grade ${(m * 100).toFixed(1)}%`); }
}
// different lines crossing underground need room for a bore (about 4.9 m, rail to rail)
const pathOf = new Map(); for (const p of N.paths) for (const i of p.segs ?? []) (pathOf.get(i) ?? pathOf.set(i, new Set()).get(i)).add(p.mode === 'subway' ? p.line : 'streetcar');
const used = [...pathOf.keys()], grid = new Map(), k = (x, z) => `${Math.floor(x / 6)},${Math.floor(z / 6)}`, near = new Map(); for (const i of used) for (const q of P[i]) if (q[2] < -3) { const c = k(q[0], q[1]); (grid.get(c) ?? grid.set(c, []).get(c)).push([i, q]); }
for (const l of grid.values()) for (const [i, a] of l) for (const [j, b] of l) if (i < j) { const A = [...pathOf.get(i)][0], B = [...pathOf.get(j)][0]; if (A === B) continue; const dy = Math.abs(a[2] - b[2]); const key = `${[A, B].sort().join(' x ')} near ${Math.round(a[0] / 60) * 60},${Math.round(a[1] / 60) * 60}`; if (dy < 4.9 && !(near.get(key)?.[0] < dy)) near.set(key, [dy, a[2], b[2]]); }
for (const [key, [d, a, b]] of near) fail(`clearance ${key}: ${d.toFixed(1)} m (${a} / ${b})`);
console.log(`${N.paths.length} paths, ${N.paths.reduce((a, p) => a + p.stops.length, 0)} stops, ${N.segs.length} segments, feed ${N.feed}: ${bad ? bad + ' problems' : 'all checks passed'}`); process.exitCode = bad ? 1 : 0;
