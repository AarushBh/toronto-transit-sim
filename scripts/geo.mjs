export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function area(p) { let s = 0; for (let i = 0, n = p.length; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
export function centroid(p) {
  let x = 0, z = 0, s = 0;
  for (let i = 0, n = p.length; i < n; i++) { const a = p[i], b = p[(i + 1) % n], c = a[0] * b[1] - b[0] * a[1]; x += (a[0] + b[0]) * c; z += (a[1] + b[1]) * c; s += c; }
  return Math.abs(s) < 1e-6 ? p[0] : [x / (3 * s), z / (3 * s)];
}
export function inside(pt, p) {
  let r = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > pt[1]) !== (p[j][1] > pt[1]) && pt[0] < (p[j][0] - p[i][0]) * (pt[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r;
  return r;
}
/** Closest point on a polyline: { d, s, i, side } (side > 0 means right of travel). */
export function nearest(pt, line) {
  let best = { d: Infinity }, s = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1e-9;
    const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dz) / (L * L)));
    const x = a[0] + dx * t, z = a[1] + dz * t, d = Math.hypot(pt[0] - x, pt[1] - z);
    if (d < best.d) best = { d, s: s + t * L, i, side: (-(pt[0] - a[0]) * dz + (pt[1] - a[1]) * dx) / L, x, z, dir: [dx / L, dz / L] };
    s += L;
  }
  return best;
}
export const length = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += dist(l[i - 1], l[i]); return s; };
export function simplify(p, tol) { // Douglas-Peucker
  if (p.length < 3) return p;
  let m = 0, k = 0; const a = p[0], b = p[p.length - 1], L = dist(a, b);
  for (let i = 1; i < p.length - 1; i++) {
    const d = L < 1e-6 ? dist(p[i], a) : Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / L;
    if (d > m) { m = d; k = i; }
  }
  return m <= tol ? [a, b] : [...simplify(p.slice(0, k + 1), tol).slice(0, -1), ...simplify(p.slice(k), tol)];
}
/** Uniform resample to about `step` metres; keeps the ends. Works on points of any dimension. */
export function resample(p, step) {
  const L = length(p), n = Math.max(1, Math.round(L / step)), out = [p[0]]; let i = 1, s = 0;
  for (let k = 1; k < n; k++) {
    const want = (L * k) / n;
    while (i < p.length - 1 && s + dist(p[i - 1], p[i]) < want) { s += dist(p[i - 1], p[i]); i++; }
    const d = dist(p[i - 1], p[i]) || 1e-9, t = (want - s) / d;
    out.push(p[i - 1].map((v, c) => v + (p[i][c] - v) * t));
  }
  out.push(p[p.length - 1]); return out;
}
export function smooth(p, passes, w = 0.5) {
  for (let k = 0; k < passes; k++) p = p.map((q, i) => (i === 0 || i === p.length - 1 ? q : q.map((v, c) => v + w * ((p[i - 1][c] + p[i + 1][c]) / 2 - v))));
  return p;
}
export class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, r = a[0], l = a.pop(); if (a.length) { a[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[i][0] <= a[c][0]) break; [a[c], a[i]] = [a[i], a[c]]; i = c; } } return r; }
  get size() { return this.a.length; }
}
