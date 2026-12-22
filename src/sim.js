// Service simulation: scheduled AI vehicles, the player's vehicle, signals, doors and riders.
import { Chain, surfaceY } from './net.js';
import { TYPES } from './vehicles.js';

const o1 = {}, o2 = {};
export const ROAM = 100 / 3.6, TURBO = 160 / 3.6; // free roam top speeds
export const CYCLE = 72; // street signal cycle, seconds
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Vehicle {
  constructor(path, trip, d) {
    this.path = path; this.line = path.line; this.mode = path.mode; this.type = TYPES[path.line === '2' ? 't1' : path.mode === 'subway' ? 'tr' : path.mode === 'tram' ? 'flexity' : 'bus'];
    this.chain = path.chain; this.h = 0; this.d = d; this.v = 0; this.a = 0; this.door = [0, 0]; this.doorWant = 0; this.dwell = 0; this.trip = trip; this.stops = path.stops; this.k = 0;
    while (this.k < this.stops.length && this.stops[this.k].s < d - 6) this.k++;
    this.pax = Math.floor(this.type.cap * (0.12 + Math.random() * 0.25)); this.player = false; this.dead = false; this.lat = 0; this.off = false; this.free = null; this.brake = false; this.serving = null; this.eb = 0;
    this.id = path.mode === 'subway' ? (path.line === '1' ? 5381 + (Math.random() * 450 | 0) : 5000 + (Math.random() * 370 | 0)) : path.mode === 'tram' ? 4400 + (Math.random() * 264 | 0) : 3100 + (Math.random() * 900 | 0);
  }
  get stop() { return this.stops[this.k]; }
  /** Departure / arrival times in seconds of the day for stop k, or null when off schedule. */
  sched(k = this.k) { if (!this.trip) return null; const t = this.path.times[this.trip[1]]; for (let i = 0; i < t.length; i += 3) if (t[i] === k) return [this.trip[0] + t[i + 1], this.trip[0] + t[i + 2]]; return null; }
  point(d, o) {
    if (this.free && !this.railed) { const f = this.free; o.dx = Math.sin(f.h); o.dz = Math.cos(f.h); const b = this.d - d; o.x = f.x - o.dx * b; o.z = f.z - o.dz * b; o.y = surfaceY(o.x, o.z); o.tun = 0; return o; }
    return this.chain.point(d, o);
  }
}

export class Sim {
  constructor(net, ground, solid) {
    this.net = net; this.solid = solid; this.roam = false; this.edges = ground.edges; this.signals = ground.signals.map(([x, z], i) => ({ x: x / 10, z: z / 10, off: (i * 23) % CYCLE })); this.vehicles = []; this.player = null; this.time = 8 * 3600 + 20 * 60; this.day = 0; this.events = []; this.queue = []; this.cursor = []; this.rides = 0;
    // the two directions of a line meet at in-map terminals, so a finished trip can continue into the return trip
    for (const p of net.paths) p.back = net.paths.filter((q) => q.line === p.line && q.dir !== p.dir).sort((a, b) => Math.abs(a.len - p.len) - Math.abs(b.len - p.len))[0];
    // subway block signals every ~200 m, positioned per segment
    this.blocks = []; for (const s of net.segs) if (s.sub && s.used) { s.bl = []; for (let d = Math.min(100, s.len / 2); d < s.len; d += 200) { s.bl.push(d); this.blocks.push({ seg: s, d }); } }
  }
  light(i, ph) { const t = (this.time + this.signals[i].off) % CYCLE, h = CYCLE / 2, u = ph ? (t + h) % CYCLE : t; return u < h - 6 ? 2 : u < h - 2 ? 1 : 0; } // 2 green 1 amber 0 red
  lightLeft(i, ph) { const t = (this.time + this.signals[i].off) % CYCLE, h = CYCLE / 2, u = ph ? (t + h) % CYCLE : t; return u < h - 2 ? h - 2 - u : CYCLE - u; }

  /** Clear the board and place every trip that should be in the area at the current time. */
  populate(keep = null) {
    this.vehicles = keep ? [keep] : []; this.cursor = []; this.queue = []; if (this.roam) return; for (const p of this.net.paths) for (const s of p.stops) s.wait = p.mode === 'subway' ? 8 + Math.random() * 26 : Math.random() * 8;
    for (const p of this.net.paths) {
      const L = p.trips[this.day], first = p.stops[0]; let c = 0;
      for (; c < L.length; c++) {
        const [t0, k] = L[c], tt = p.times[k], enter = t0 - this.lead(p), end = t0 + tt[tt.length - 1] + 25; if (enter > this.time) break; if (end < this.time) continue;
        let d; const e = this.time - t0; if (e < 0) d = Math.max(this.minD(p), first.s + e * 8.5); else { d = first.s; for (let i = 3; i < tt.length; i += 3) { const a = tt[i - 1], b = tt[i + 1]; if (e >= a) d = p.stops[tt[i - 3]].s + (p.stops[tt[i]].s - p.stops[tt[i - 3]].s) * clamp((e - a) / Math.max(1, b - a), 0, 1); } if (e > tt[tt.length - 1]) d = Math.min(p.len - 1, d + (e - tt[tt.length - 1]) * 8); }
        this.spawn(p, L[c], d);
      }
      this.cursor.push(c);
    }
  }
  minD(p) { return Math.min(p.stops[0].s, p.mode === 'subway' ? 20 : 32); }
  lead(p) { return Math.max(0, (p.stops[0].s - this.minD(p)) / 9.5); }
  spawn(p, trip, d) { const v = new Vehicle(p, trip, d); this.occupy(); if (this.vehicles.some((o) => this.overlap(v, o))) return null; if (v.stop && Math.abs(v.stop.s - d) > 3) v.v = Math.min(8, p.chain.vlim(d)); this.vehicles.push(v); return v; }
  overlap(a, b) { const m = a.type.len + b.type.len; a.point(a.d, o1); b.point(b.d, o2); if (Math.hypot(o1.x - o2.x, o1.z - o2.z) > m + 20 || Math.abs(o1.y - o2.y) > 4) return false; for (let i = 0; i <= a.type.len; i += 8) { a.point(a.d - i, o1); for (let j = -10; j <= b.type.len + 10; j += 7) { b.point(b.d - j, o2); if (Math.hypot(o1.x - o2.x, o1.z - o2.z) < 2.2) return true; } } return false; }
  occupy() { // which stretch of which segment is covered by whom
    for (const s of this.occd ?? []) s.occ.length = 0; this.occd = [];
    for (const v of this.vehicles) { if (v.free) { v.railed = false; } const c = v.chain; let h = c.find(Math.max(0, v.d)); for (; h >= 0; h--) { const s = c.segs[h], a = c.at[h]; if (a + s.len < v.d - v.type.len) break; if (!s.occ.length) this.occd.push(s); s.occ.push([v, v.d - v.type.len - a, v.d - a]); } }
  }
  /** Distance from a vehicle's nose to the next vehicle's tail along its own route. */
  gap(v, max) { const c = v.chain; for (let h = c.find(Math.max(0, v.d)); h < c.segs.length && c.at[h] - v.d < max; h++) { let g = max; for (const [o, r, f] of c.segs[h].occ) if (o !== v && f + c.at[h] > v.d + 0.01) g = Math.min(g, r + c.at[h] - v.d); if (g < max) return Math.max(g, -5); } return max; }
  /** Next signal ahead: { dist, aspect } with aspect 0 red, 1 amber, 2 green. */
  nextSignal(v, max = 400) {
    const c = v.chain;
    for (let h = c.find(Math.max(0, v.d)); h < c.segs.length && c.at[h] - v.d < max; h++) { const s = c.segs[h];
      if (v.mode === 'subway') { for (const b of s.bl ?? []) { const d = c.at[h] + b - v.d; if (d > 0.5) return { dist: d, aspect: this.blockAspect(s, b, v), i: -1 }; } }
      else for (const q of s.sg) { const d = c.at[h] + q.s - v.d; if (d > -1.5) return { dist: d, aspect: this.light(q.i, q.ph), i: q.i, ph: q.ph }; } }
    return null;
  }
  blockAspect(s, b, self) { let d = -b, cur = s; for (let n = 0; n < 9 && cur; n++) { let best = 1e9; for (const [o, r, f] of cur.occ) if (o !== self && f + d > 0) best = Math.min(best, r + d); if (best < 1e9) return best < 210 ? 0 : best < 420 ? 1 : 2; d += cur.len; if (d > 420) return 2; cur = cur.x.find((x) => x.used) ?? cur.x[0]; } return 2; }

  update(dt, input) {
    this.time = (this.time + dt) % 86400; this.occupy();
    if (!this.roam) this.net.paths.forEach((p, i) => { const L = p.trips[this.day]; while (this.cursor[i] < L.length && L[this.cursor[i]][0] - this.lead(p) <= this.time) { const t = L[this.cursor[i]++]; this.queue.push([p, t, this.time + 150]); } });
    this.queue = this.queue.filter(([p, t, dl]) => !this.spawn(p, t, this.minD(p)) && this.time < dl); this.occupy();
    for (const v of this.vehicles) { if (v.player) this.drive(v, dt, input); else this.auto(v, dt); this.doors(v, dt); }
    this.vehicles = this.vehicles.filter((v) => !v.dead);
    this.waitT = (this.waitT ?? 9) + dt; if (this.waitT > 2) { this.waitT = 0; for (const p of this.net.paths) for (const s of p.stops) { const cap = p.mode === 'subway' ? 46 : 11; if (s.wait < cap) s.wait = Math.min(cap, s.wait + (p.mode === 'subway' ? 1.1 : 0.12) * (0.4 + Math.random())); } }
  }
  auto(v, dt) {
    const T = v.type, st = v.stop; let lim = Math.min(v.mode === 'subway' ? 16.5 : v.mode === 'tram' ? 10.5 : 11, T.vmax);
    for (const a of [0, 8, 18, 32, 50]) { const q = v.chain.vlim(Math.min(v.d + a, v.chain.len - 0.1)); lim = Math.min(lim, Math.sqrt(q * q + 2 * 0.9 * a)); } lim = Math.min(lim, v.chain.vlim(Math.max(0, v.d - T.len * 0.5)) + 1);
    const to = (d) => Math.sqrt(2 * T.brk * 0.62 * Math.max(0, d));
    if (st) { const d = st.s - v.d; lim = Math.min(lim, to(d) + 0.25); if (d < 0.8 && v.v < 0.5) { this.dwell(v, st, dt); return; } }
    const g = this.gap(v, 160); lim = Math.min(lim, to(g - (v.mode === 'subway' ? 30 : 4)));
    const sg = this.nextSignal(v, 160); if (sg && v.mode !== 'subway') { if (sg.aspect < 2 && sg.dist > 0 && (sg.aspect === 0 || sg.dist > (v.v * v.v) / (2 * T.brk * 0.7))) lim = Math.min(lim, to(sg.dist - 0.5)); }
    const a = clamp((lim - v.v) / Math.max(dt, 0.05), -T.brk, T.acc * 0.85 * (1 - 0.5 * (v.v / T.vmax))); v.brake = a < -0.3; v.v = Math.max(0, v.v + a * dt); v.a = a; v.d += v.v * dt; if (v.d > v.chain.len - 1) v.dead = true;
  }
  dwell(v, st, dt) { v.v = 0; v.brake = true; if (v.serving !== st) { v.serving = st; v.dwell = 0; v.doorWant = st.side; this.exchange(v, st); } v.dwell += dt; const s = v.sched(), min = v.mode === 'subway' ? 17 : 11, hold = s ? s[1] - this.time : 0; if (v.dwell > min && (hold <= 0 || v.dwell > 45)) { v.doorWant = 0; if (v.door[0] + v.door[1] < 0.02) { v.serving = null; v.k++; if (v.k >= v.stops.length && v.path.len - v.d < v.type.len * 0.6) v.dead = true; } } }
  exchange(v, st) { const last = v.k === v.stops.length - 1, off = Math.min(v.pax, Math.floor(v.pax * (last ? 0.6 : 0.12 + Math.random() * 0.16))), on = Math.min(Math.floor(st.wait), v.type.cap - v.pax + off); v.pax += on - off; st.wait -= on; this.events.push({ t: 'exchange', v, st, on, off }); return { on, off }; }
  doors(v, dt) { const L = v.doorWant < 0 ? 1 : 0, Rr = v.doorWant > 0 ? 1 : 0, s = dt / 1.3; v.door[0] += clamp(L - v.door[0], -s, s); v.door[1] += clamp(Rr - v.door[1], -s, s); }

  // ------------------------------------------------------------ player
  take(v) {
    if (this.player && this.player !== v) this.release(this.player); v.player = true; this.player = v; v.score = v.score ?? { stops: 0, on: 0, acc: [], red: 0, missed: 0, dist: 0 }; v.doorWant = v.serving ? v.doorWant : 0;
    if (v.mode === 'bus') { v.point(v.d, o1); v.free = { x: o1.x, z: o1.z, h: Math.atan2(o1.dx, o1.dz), st: 0 }; v.railed = false; } v.chain = new Chain(v.chain.segs); return v;
  }
  release(v) { v.player = false; if (v.free) { v.free = null; } if (v.off || (v.stop && Math.abs(v.stop.s - v.d) < 1)) v.dead = v.off; if (!v.off) v.chain = v.path.chain; }
  /** A fresh vehicle at a stop, taking the slot of whatever the schedule has nearest. */
  placeAt(path, k, time = this.time) { const s = path.stops[k], trips = path.trips[this.day]; let best = null, bd = 1e9; for (const t of trips) { const tt = path.times[t[1]]; for (let i = 0; i < tt.length; i += 3) if (tt[i] === k) { const e = Math.abs(t[0] + tt[i + 2] - time - 25); if (e < bd) { bd = e; best = t; } } } const v = new Vehicle(path, bd < 900 ? best : null, s.s); v.k = k; this.vehicles = this.vehicles.filter((o) => { if (o.path.i === path.i && o.trip === best) return false; const m = v.type.len + 30; return !this.overlap(v, o) && !(o.chain === path.chain && Math.abs(o.d - v.d) < m); }); v.serving = s; v.dwell = 0; v.doorWant = s.side; v.door = s.side > 0 ? [0, 1] : [1, 0]; this.vehicles.push(v); return v; }
  toggleDoors(v) {
    if (v.doorWant) { v.doorWant = 0; if (v.serving) { if (v.serving === v.stop) { v.k++; } v.serving = null; } return { t: 'close' }; }
    if (Math.abs(v.v) > 0.25) return { t: 'moving' }; const win = v.mode === 'subway' ? 7 : 10; let s = null, k = -1;
    v.stops.forEach((q, i) => { if (i >= v.k - 1 && Math.abs(q.s - v.d) < win && (!s || Math.abs(q.s - v.d) < Math.abs(s.s - v.d))) { s = q; k = i; } }); if (!s || (v.free && Math.abs(v.lat) > 5.5)) return { t: 'nostop' };
    const again = v.lastServed === s; v.k = k; v.serving = s; v.lastServed = s; v.doorWant = s.side; const err = Math.abs(s.s - v.d), sc = v.sched(k), late = sc ? this.time - sc[0] : null; let ex = { on: 0, off: 0 };
    if (!again) { ex = this.exchange(v, s); v.score.stops++; v.score.on += ex.on; v.score.acc.push(err); this.rides += ex.on; } return { t: 'open', s, err, late, ...ex, last: k === v.stops.length - 1 };
  }
  drive(v, dt, inp) {
    if (this.roam) { this.cruise(v, dt, inp); return; }
    const T = v.type; let u = inp.throttle; const locked = v.doorWant !== 0 || v.door[0] + v.door[1] > 0.05; if (locked) u = Math.min(u, 0);
    let a; if (v.eb > 0) { a = -T.brk * 1.6 * Math.sign(v.v || 1); if (Math.abs(v.v) < 0.1) v.eb -= dt; v.brake = true; }
    else if (u > 0) { a = v.v < -0.05 ? T.brk : T.acc * u * (1 - 0.72 * clamp(v.v / T.vmax, 0, 1)) - 0.02; v.brake = false; } else if (u < 0) { if (v.v > 0.05) { a = T.brk * u; v.revOk = false; } else if (locked) a = 0; else { if (!v.revOk && inp.fresh) v.revOk = true; a = v.revOk ? 0.5 * u : 0; if (!v.revOk) v.v = 0; } v.brake = v.v > 0.05 || !v.revOk; } else { const hold = v.v < 0 || v.v < 0.8; a = -Math.sign(v.v) * (hold ? 0.9 : 0.035 + 0.0012 * v.v * v.v * 0.12); v.brake = hold; } // a crawl settles to a stop by itself
    if (inp.easy && !v.eb && !locked && u >= 0 && v.v >= 0) { const lim = this.easyLimit(v); if (v.v + a * dt > lim) { a = Math.max(-T.brk, (lim - v.v) / Math.max(dt, 0.02)); v.brake = a < -0.3; } }
    if (locked && v.v <= 0) a = 0; const was = v.v; v.v += a * dt; if (was > 0 && v.v < 0 && u <= 0) v.v = 0; if (was < 0 && v.v > 0) v.v = 0; if (u === 0 && Math.abs(v.v) < 0.06) v.v = 0; v.v = clamp(v.v, v.mode === 'bus' ? -2.5 : -1.5, T.vmax); v.a = a;
    if (v.mode === 'bus') this.steer(v, dt, inp); else {
      // hold behind anything already on the track
      const g = this.gap(v, 80); if (g < 1.2 && v.v > 0) { if (v.v > 2) this.events.push({ t: 'bump', v }); v.v = 0; } v.d += v.v * dt; if (v.d < Math.min(T.len, 30)) { v.d = Math.max(v.d, 2); } if (v.d > v.chain.len - 1.5) { v.d = v.chain.len - 1.5; if (v.v > 0) { v.v = 0; this.events.push({ t: 'end', v }); } }
    }
    v.score.dist += Math.abs(v.v) * dt;
    // signals passed
    const sg = this.nextSignal(v, 120), p = v.prevSig; if (p && (!sg || sg.dist > p.dist + 8) && p.dist < 3 && v.v > 0.5) { if (p.aspect === 0 && v.redOk) { v.score.red++; if (v.mode === 'subway') v.eb = 1.5; this.events.push({ t: 'red', v }); } } if (!sg || sg.aspect !== 0) v.redOk = false; else if (!(p && p.aspect === 0 && sg.dist < p.dist + 8)) v.redOk = sg.dist > (v.v * v.v) / (2 * T.brk * 0.7) + v.v * 0.8; /* only a red the driver had room to stop for counts */ v.prevSig = sg;
    // missed stop
    const s = v.stop; if (s && v.d > s.s + (v.mode === 'subway' ? 22 : 20) && !v.serving) { if (v.lastServed !== s) { v.score.missed++; this.events.push({ t: 'missed', v, s }); } v.k++; }
  }
  /** Free roam: no timetable, stops, signals or other TTC vehicles, and any vehicle does 100 km/h. */
  loosen(v) { v.trip = null; v.stops = []; v.k = 0; v.serving = null; v.doorWant = 0; v.door = [0, 0]; v.prevSig = null; v.off = false; }
  cruise(v, dt, inp) {
    const bus = v.mode === 'bus', top = inp.boost ? TURBO : ROAM, u = inp.throttle, was = v.v; let a;
    if (inp.hand) a = -13 * Math.sign(was); else if (u > 0) a = was < 0 ? 10 : (inp.boost ? 8 : 5.5) * u; else if (u < 0) a = (was > 0.05 ? 10 : 3.5) * u; else a = -Math.sign(was) * 0.7;
    let n = was + a * dt; if ((inp.hand || u === 0) && n * was <= 0) n = 0; if (n > top) n = Math.max(top, was - 14 * dt); n = Math.max(n, -8); v.a = clamp(a, -2, 2); v.brake = inp.hand || (u < 0 && was > 0.05); v.v = n; v.score.dist += Math.abs(n) * dt;
    if (bus) { this.wander(v, dt, inp); return; }
    if (v.chain.len - v.d < 300) this.extend(v); v.d += n * dt; if (v.d < 2) { v.d = 2; v.v = Math.max(0, v.v); } if (v.d > v.chain.len - 1.5) { v.d = v.chain.len - 1.5; v.v = 0; this.events.push({ t: 'edge', v }); }
  }
  /** Keep going where the track does, and forget the part far behind. */
  extend(v) {
    const last = v.chain.segs[v.chain.segs.length - 1]; if (!last.x.length) return; const h0 = v.chain.find(Math.max(0, v.d - v.type.len - 60)), cut = v.chain.at[h0], base = new Chain(v.chain.segs.slice(h0)), e = last.at(last.len, {}), ex = e.dx, ez = e.dz; let best = null, bv = -2;
    for (const o of last.x) { const q = o.at(Math.min(o.len, 8), {}), w = q.dx * ex + q.dz * ez; if (w > bv) { bv = w; best = o; } } v.chain = this.net.divert(base, base.segs.length - 1, best); v.d -= cut;
  }
  /** True where a bus cannot go: buildings, water and the edge of the map. */
  blocked(x, z) { const [x0, z0, x1, z1] = this.bounds; return this.solid(x, z) || x < x0 + 12 || z < z0 + 12 || x > x1 - 12 || z > z1 - 12; }
  /** Steering that follows the street when the player is not steering, or 0 when no street lines up. */
  follow(f) {
    if (!this.roads) { this.roads = new Map(); for (const e of this.edges) { if (e[2] < 2) continue; const p = e[7]; for (let i = 2; i < p.length; i += 2) { const ax = p[i - 2] / 10, az = p[i - 1] / 10, bx = p[i] / 10, bz = p[i + 1] / 10, L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue; const q = [ax, az, (bx - ax) / L, (bz - az) / L, L, e[3] / 20], was = new Set(); for (let d = 0; d <= L + 15; d += 15) { const t = Math.min(d, L), k = `${Math.floor((ax + q[2] * t) / 30)},${Math.floor((az + q[3] * t) / 30)}`; if (!was.has(k)) { was.add(k); (this.roads.get(k) ?? this.roads.set(k, []).get(k)).push(q); } } } } }
    const look = 6 + Math.abs(f.v) * 0.45, hx = Math.sin(f.h), hz = Math.cos(f.h), x = f.x + hx * look, z = f.z + hz * look, cx = Math.floor(x / 30), cz = Math.floor(z / 30); let best = 1e9, out = 0;
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const [ax, az, dx, dz, L, half] of this.roads.get(`${cx + i},${cz + j}`) ?? []) {
      const t = clamp((x - ax) * dx + (z - az) * dz, 0, L), px = x - ax - dx * t, pz = z - az - dz * t, dist = Math.hypot(px, pz); if (dist > half + 9) continue; const s = Math.sign(dx * hx + dz * hz) || 1, ux = dx * s, uz = dz * s, turn = Math.atan2(ux * hz - uz * hx, ux * hx + uz * hz); if (Math.abs(turn) > 0.6) continue; const score = dist + Math.abs(turn) * 14; if (score >= best) continue; best = score;
      const side = px * uz - pz * ux, room = Math.max(0, half - 2.2), over = side - clamp(side, -room, room); out = turn - over * 0.09; } // positive side is to the left of travel, as positive steering is
    return clamp(out * 1.3, -0.35, 0.35);
  }
  wander(v, dt, inp) { // a bus with no route
    const f = v.free, WB = 6.3, hits = (x, z, h) => { let n = 0; for (const q of [0.3, -4, -8, -11.8]) for (const w of [-1.1, 0, 1.1]) if (this.blocked(x + Math.sin(h) * q + Math.cos(h) * w, z + Math.cos(h) * q - Math.sin(h) * w)) n++; return n; }; f.v = v.v;
    const want = inp.steer ? (inp.steer * 0.62) / (1 + Math.abs(v.v) * 0.11) : inp.assist && v.v > 2 ? this.follow(f) / (1 + v.v * 0.03) : 0; f.st += clamp(want - f.st, -1.9 * dt, 1.9 * dt); const nh = f.h + (v.v / WB) * Math.tan(f.st) * dt, now = hits(f.x, f.z, f.h);
    for (const k of [0, 0.04, -0.04, 0.1, -0.1, 0.2, -0.2]) { const h = nh + k, nx = f.x + Math.sin(h) * v.v * dt, nz = f.z + Math.cos(h) * v.v * dt, n = hits(nx, nz, h); if (n === 0 || (n < 12 && n <= now)) { f.h = h; f.x = nx; f.z = nz; if (Math.abs(v.v) > 0.8) v.wall = false; if (k) v.v *= 1 - 1.6 * dt; return; } } // graze along a wall instead of sticking to it
    if (Math.abs(v.v) > 1.5) this.events.push({ t: 'bump', v }); if (v.v > 0) v.wall = true; v.v = 0;
  }
  /** Face the other way: a bus on the spot, a train or streetcar on the nearest track back. */
  turnAround(v) {
    v.v = 0; v.wall = false; if (v.mode === 'bus') { const f = v.free, L = v.type.len; f.x -= Math.sin(f.h) * L; f.z -= Math.cos(f.h) * L; f.h += Math.PI; f.st = 0; return true; }
    v.point(v.d, o1); const dx = o1.dx, dz = o1.dz; v.point(v.d - v.type.len, o1); const { x, y, z } = o1; let best = null; for (const p of this.net.paths) { if (p.mode !== v.mode) continue; for (let d = 0; d < p.len; d += 15) { p.chain.point(d, o2); if (o2.dx * dx + o2.dz * dz > -0.5 || Math.abs(o2.y - y) > 7) continue; const e = Math.hypot(o2.x - x, o2.z - z); if (!best || e < best.e) best = { e, p, d }; } }
    if (!best || best.e > 400) return false; const p = best.p; v.path = p; v.line = p.line; v.chain = new Chain(p.chain.segs); v.d = Math.max(best.d, Math.min(v.type.len, 30)); return true;
  }
  /** Easy driving: the fastest speed that still stops at the next platform, red light or vehicle. */
  easyLimit(v) {
    const T = v.type, sub = v.mode === 'subway', to = (d) => Math.sqrt(2 * T.brk * 0.55 * Math.max(0, d)); let lim = T.vmax; for (const a of [0, 8, 18, 32, 50, 75]) { const q = v.chain.vlim(Math.min(v.d + a, v.chain.len - 0.1)); lim = Math.min(lim, Math.sqrt(q * q + 2 * 0.8 * a)); }
    const s = v.stop; if (s && !v.serving && !v.off) { const d = s.s - v.d; if (d > -(sub ? 7 : 10)) lim = Math.min(lim, d < 0.35 ? 0 : to(d - 0.2) + 0.25); }
    const sg = this.nextSignal(v, 260); if (sg && sg.aspect < 2 && sg.dist > 0 && (sg.aspect === 0 || sg.dist > (v.v * v.v) / (2 * T.brk * 0.6))) lim = Math.min(lim, to(sg.dist - 3)); if (v.mode !== 'bus' || Math.abs(v.lat) < 2) lim = Math.min(lim, to(this.gap(v, 160) - (sub ? 25 : 4))); return lim;
  }
  steer(v, dt, inp) { // kinematic bicycle with an optional lane-keeping assist
    const f = v.free, c = v.chain, WB = 6.3; let best = 1e9, bd = v.d; for (let q = -14; q <= 22; q += 1.5) { const d = clamp(v.d + q, 0, c.len); c.point(d, o1); const e = Math.hypot(o1.x - f.x, o1.z - f.z); if (e < best) { best = e; bd = d; } }
    const fx = Math.sin(f.h), fz = Math.cos(f.h); c.point(bd, o1); v.d = clamp(bd + (f.x - o1.x) * o1.dx + (f.z - o1.z) * o1.dz, 0, c.len - 1); c.point(v.d, o1); v.lat = -(f.x - o1.x) * o1.dz + (f.z - o1.z) * o1.dx; if (v.d > c.len - 4) this.events.push({ t: 'end', v });
    let want = inp.steer * 0.62 / (1 + Math.abs(v.v) * 0.075); if (!inp.steer && inp.assist && Math.abs(v.lat) < 14 && v.v >= 0) { const look = 5 + v.v * 1.0; c.point(Math.min(c.len, v.d + look), o2); const dx = o2.x - f.x, dz = o2.z - f.z, al = Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz); want = clamp(Math.atan2(2 * WB * Math.sin(al), Math.max(5, Math.hypot(dx, dz))), -0.65, 0.65); }
    f.st += clamp(want - f.st, -1.5 * dt, 1.5 * dt); const nh = f.h + (v.v / WB) * Math.tan(f.st) * dt, nx = f.x + Math.sin(nh) * v.v * dt, nz = f.z + Math.cos(nh) * v.v * dt; let hit = false; for (const q of [0.3, -6, -11.8]) for (const w of [-1.1, 1.1]) if (this.solid(nx + Math.sin(nh) * q + Math.cos(nh) * w, nz + Math.cos(nh) * q - Math.sin(nh) * w)) hit = true;
    const g = this.gap(v, 30); if (hit || (g < 1 && Math.abs(v.lat) < 2 && v.v > 0)) { if (Math.abs(v.v) > 1.5) this.events.push({ t: 'bump', v }); v.v = hit ? -Math.sign(v.v) * Math.min(1, Math.abs(v.v) * 0.2) : 0; } else { f.h = nh; f.x = nx; f.z = nz; } v.off = Math.abs(v.lat) > 40;
  }
  /** The next facing switch ahead, with its options sorted left to right. */
  junction(v, max = 260) {
    if (v.mode === 'bus') return null; const c = v.chain; for (let h = c.find(Math.max(0, v.d)); h < c.segs.length; h++) { const s = c.segs[h], d = c.at[h] + s.len - v.d; if (d > max) return null; if (s.x.length < 2 || d < 1) continue; const e = s.at(s.len, {}), ex = e.dx, ez = e.dz;
      const opts = s.x.map((n) => { const a = n.at(Math.min(n.len, 22), {}), b = n.at(0, {}), dx = a.x - b.x, dz = a.z - b.z; return { seg: n, ang: Math.atan2(-dx * ez + dz * ex, dx * ex + dz * ez) }; }).sort((a, b) => a.ang - b.ang); return { h, dist: d, opts, cur: opts.findIndex((q) => q.seg === c.segs[h + 1]) }; } return null;
  }
  setSwitch(v, j, i) {
    const o = j.opts[i]; if (!o || o.seg === v.chain.segs[j.h + 1]) return; if (this.roam) { v.chain = this.net.divert(v.chain, j.h, o.seg); return; } const P = v.path.chain, onPath = v.chain.segs.slice(0, j.h + 1).every((s, q) => s === P.segs[q]) && P.segs[j.h + 1] === o.seg;
    if (onPath) { v.chain = new Chain(P.segs); v.stops = v.path.stops; v.off = false; } else { v.chain = this.net.divert(v.chain, j.h, o.seg); v.off = true; const st = []; v.chain.segs.forEach((s, h) => { for (const q of this.net.stopsBySeg.get(s) ?? []) st.push({ ...q.stop, s: v.chain.at[h] + q.loc, a: undefined, k: undefined }); }); v.stops = st.sort((a, b) => a.s - b.s); }
    v.k = 0; while (v.k < v.stops.length && v.stops[v.k].s < v.d - 5) v.k++;
  }
}
