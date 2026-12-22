// Track network: real OSM track segments joined at switches, plus the GTFS paths that use them.
import { surfaceY } from './shared/terrain.js';

const tmp = { x: 0, y: 0, z: 0, dx: 0, dz: 1, tun: 0 };
export class Segment {
  constructor(i, p, scaleY, f) {
    const n = p.length / 3; this.i = i; this.n = n; this.p = new Float32Array(p.length); this.cum = new Float32Array(n); this.f = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      this.p[k * 3] = p[k * 3] / 10; this.p[k * 3 + 1] = p[k * 3 + 2] / scaleY; this.p[k * 3 + 2] = p[k * 3 + 1] / 10; this.f[k] = Array.isArray(f) ? f[k] : f || 0;
      if (k) this.cum[k] = this.cum[k - 1] + Math.hypot(this.p[k * 3] - this.p[k * 3 - 3], this.p[k * 3 + 2] - this.p[k * 3 - 1]);
    }
    this.len = Math.max(this.cum[n - 1], 0.01); this.x = []; this.sg = []; this.occ = [];
    this.vl = new Float32Array(n).fill(99); // comfortable speed through curves
    for (let k = 2; k < n - 2; k++) {
      const a = Math.atan2(this.p[k * 3] - this.p[k * 3 - 6], this.p[k * 3 + 2] - this.p[k * 3 - 4]), b = Math.atan2(this.p[k * 3 + 6] - this.p[k * 3], this.p[k * 3 + 8] - this.p[k * 3 + 2]);
      const d = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))), L = (this.cum[k + 2] - this.cum[k - 2]) / 2 || 1; if (d > 0.01) this.vl[k] = Math.max(3.6, Math.sqrt((1.15 * L) / d));
    }
  }
  at(s, o = tmp) {
    const { cum, p, n } = this; if (n < 2) { o.x = p[0]; o.y = p[1]; o.z = p[2]; return o; }
    let k = Math.min(n - 2, Math.max(0, Math.floor((s / this.len) * (n - 1))));
    while (k > 0 && cum[k] > s) k--; while (k < n - 2 && cum[k + 1] < s) k++;
    const a = k * 3, L = cum[k + 1] - cum[k] || 1e-6, t = (s - cum[k]) / L; // t may leave 0..1 to extrapolate
    o.dx = (p[a + 3] - p[a]) / L; o.dz = (p[a + 5] - p[a + 2]) / L; o.x = p[a] + (p[a + 3] - p[a]) * t; o.y = p[a + 1] + (p[a + 4] - p[a + 1]) * Math.min(1, Math.max(0, t)); o.z = p[a + 2] + (p[a + 5] - p[a + 2]) * t; o.tun = this.f[k]; o.k = k;
    return o;
  }
}
/** An ordered run of segments with a single distance coordinate. */
export class Chain {
  constructor(segs) { this.segs = segs; this.at = []; let d = 0; for (const s of segs) { this.at.push(d); d += s.len; } this.len = d; this.h = 0; }
  find(d) { let h = Math.min(this.h, this.segs.length - 1); while (h > 0 && this.at[h] > d) h--; while (h < this.segs.length - 1 && this.at[h + 1] <= d) h++; return (this.h = h); }
  point(d, o) { const h = this.find(d); return this.segs[h].at(d - this.at[h], o); }
  vlim(d) { const h = this.find(d), s = this.segs[h]; return s.vl[s.at(d - this.at[h]).k ?? 0]; }
}
export class Network {
  constructor(j) {
    this.feed = j.feed; this.lines = j.lines;
    this.segs = j.segs.map((q, i) => { const s = new Segment(i, q.p, 100, q.f); s.sub = q.k === 1; s.used = !!q.r; s.sg = q.sg.map(([i, d, ph]) => ({ i, s: d / 10, ph })); return s; });
    j.segs.forEach((q, i) => { this.segs[i].x = q.x.map((k) => this.segs[k]); });
    this.stopsBySeg = new Map();
    this.paths = j.paths.map((q, i) => {
      const bus = q.mode === 'bus', chain = new Chain(bus ? [new Segment(-1 - i, q.p, 10, 0)] : q.segs.map((k) => this.segs[k]));
      if (bus) chain.segs[0].sg = q.sg.map(([i, d, ph]) => ({ i, s: d / 10, ph }));
      const P = { ...q, i, chain, len: chain.len, color: j.lines.find((l) => l.id === q.line).color }; delete P.p;
      P.stops.forEach((s, k) => { s.k = k; s.path = P; s.wait = 0; s.key = `${i}:${k}`; });
      if (!bus) for (const s of P.stops) { const h = chain.find(s.s), sg = chain.segs[h], loc = s.s - chain.at[h], list = this.stopsBySeg.get(sg) ?? this.stopsBySeg.set(sg, []).get(sg); if (!list.some((o) => Math.abs(o.loc - loc) < 12)) list.push({ loc, stop: s }); }
      return P;
    });
    this.portals = []; // tunnel mouths, for camera and visibility decisions
    for (const s of this.segs) for (let k = 1; k < s.n; k++) if (s.f[k] !== s.f[k - 1] && !s.sub) this.portals.push([s.p[k * 3], s.p[k * 3 + 1], s.p[k * 3 + 2]]);
  }
  portalDist(x, z) { let m = 1e9; for (const p of this.portals) m = Math.min(m, Math.hypot(p[0] - x, p[2] - z)); return m; }
  /** Continue a chain past `h` through `next`, then keep going as straight as possible. */
  divert(chain, h, next) {
    const segs = chain.segs.slice(0, h + 1).concat(next); let cur = next, L = next.len; const seen = new Set(segs);
    while (cur.x.length && L < 4000) {
      const e = cur.at(cur.len, {}), ex = e.dx, ez = e.dz; let best = null, bv = -2;
      for (const o of cur.x) { const a = o.at(Math.min(o.len, 8), {}), v = a.dx * ex + a.dz * ez + (o.used ? 0.15 : 0); if (v > bv) { bv = v; best = o; } }
      if (seen.has(best)) break; seen.add(best); segs.push(best); L += best.len; cur = best;
    }
    return new Chain(segs);
  }
}
export { surfaceY };
