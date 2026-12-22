// Turns raw OSM + GTFS into the compact JSON the game loads from public/data.
import fs from 'node:fs';
import path from 'node:path';
import { BBOX, ORIGIN, OUT, RAW, project } from './config.mjs';
import { area, centroid, dist, Heap, inside, length, nearest, resample, simplify, smooth } from './geo.mjs';
import { readGtfs } from './gtfs.mjs';
import { setZones, surfaceY } from '../src/shared/terrain.js';

const T0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s]`, ...a);
const [X0, Z1] = project(BBOX.s, BBOX.w), [X1, Z0] = project(BBOX.n, BBOX.e);
const within = (p, m = 0) => p[0] > X0 - m && p[0] < X1 + m && p[1] > Z0 - m && p[1] < Z1 + m;
const dm = (v) => Math.round(v * 10);
const flat = (p) => p.flatMap((q) => [dm(q[0]), dm(q[1])]);
fs.mkdirSync(OUT, { recursive: true });
const save = (name, o) => { const s = JSON.stringify(o); fs.writeFileSync(path.join(OUT, name), s); log(`${name} ${(s.length / 1024).toFixed(0)} KB`); };

// ---------------------------------------------------------------- OSM
const els = JSON.parse(fs.readFileSync(path.join(RAW, 'osm.json'), 'utf8'));
const pos = new Map(), nodeTags = [], ways = [], wayById = new Map(), rels = [];
for (const e of els) {
  if (e.type === 'node') { const p = project(e.lat, e.lon); pos.set(e.id, p); if (e.tags) nodeTags.push([e.id, p, e.tags]); }
  else if (e.type === 'way') { e.tags ??= {}; ways.push(e); wayById.set(e.id, e); } else { e.tags ??= {}; rels.push(e); }
}
const pts = (w) => w.nodes.filter((n) => pos.has(n)).map((n) => pos.get(n));
const ring = (w) => { const p = pts(w); if (p.length > 1 && dist(p[0], p[p.length - 1]) < 0.01) p.pop(); return p; };
const num = (v) => { const f = parseFloat(v); return Number.isFinite(f) ? f : undefined; };
log(`OSM: ${pos.size} nodes, ${ways.length} ways, ${rels.length} relations`);

// Road bridges over the rail corridor become raised zones in the height field.
const zoneFor = (name, h, ramp) => {
  const p = ways.filter((w) => w.tags.name === name && w.tags.bridge && w.tags.layer === '1' && /primary|secondary|tertiary/.test(w.tags.highway || '')).flatMap(pts).filter((q) => within(q, 50));
  if (p.length < 2) return null;
  let A, B, m = 0; for (const a of p) for (const b of p) if (dist(a, b) > m) { m = dist(a, b); A = a; B = b; }
  return { name, x: (A[0] + B[0]) / 2, z: (A[1] + B[1]) / 2, ux: (B[0] - A[0]) / m, uz: (B[1] - A[1]) / m, half: m / 2, ramp, h, w0: 24, w1: 70 };
};
const zones = [zoneFor('Spadina Avenue', 6.8, 125), zoneFor('Bathurst Street', 6.8, 125), zoneFor('Blue Jays Way', 6.8, 80)].filter(Boolean)
  .map((q) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : v])));
setZones(zones);
log('bridge zones', zones.map((z) => `${z.name} L${(z.half * 2).toFixed(0)}`).join(', '));

// ---------------------------------------------------------------- buildings
const DEFAULT_LEVELS = { house: 2.5, detached: 2.5, semidetached_house: 2.5, terrace: 2.5, residential: 3, garage: 1, garages: 1, shed: 1, service: 1, roof: 1.3, kiosk: 1, toilets: 1, church: 4, school: 3, university: 4, college: 4, hospital: 8, hotel: 12, office: 8, retail: 2.5, commercial: 3, apartments: 5, dormitory: 6, parking: 4, train_station: 4, stadium: 7, public: 5, government: 6, construction: 6 };
const HEIGHT_FIX = { 4321312: 19, 14744491: 21, 15089986: 24, 19882585: 34, 8032167: 18, 4942687: 22 }; // tagged without a usable height
const SKIP = new Set([32742038, 7969701]); // CN Tower / Rogers Centre outlines: modelled by hand
const HERO = new Set([61014138, 178910280, 178910281, 169777693, 27616814, 961216771, 961216772]); // replaced by hand-built models in src/landmarks.js
const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'terrace']);
const hash = (n) => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; };

const shapes = [];
function addShape(id, tags, rings, holes = []) {
  const part = !!tags['building:part'] && tags['building:part'] !== 'no';
  for (let r of rings) {
    if (r.length < 3) continue;
    const a = Math.abs(area(r)); if (a < (part ? 0.25 : 9)) continue;
    r = simplify([...r, r[0]], Math.min(0.25, Math.sqrt(a) * 0.05)).slice(0, -1);
    if (r.length < 3) continue;
    const c = centroid(r); if (!within(c, 60)) continue;
    if (area(r) < 0) r.reverse();
    shapes.push({ id, tags, r, a, c, holes: holes.filter((h) => h.length > 2 && inside(h[0], r)).map((h) => { h = simplify([...h, h[0]], 0.3).slice(0, -1); return area(h) > 0 ? h.reverse() : h; }).filter((h) => h.length > 2), part });
  }
}
function relRings(rel, role) { // stitch member ways into closed rings
  const segs = rel.members.filter((m) => m.type === 'way' && (m.role || 'outer') === role && wayById.has(m.ref)).map((m) => wayById.get(m.ref).nodes.slice()), out = [];
  while (segs.length) {
    let cur = segs.pop();
    for (let go = true; go && cur[0] !== cur[cur.length - 1];) {
      go = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], e = cur[cur.length - 1];
        if (s[0] === e || s[s.length - 1] === e) { cur = cur.concat((s[0] === e ? s : s.reverse()).slice(1)); segs.splice(i, 1); go = true; break; }
      }
    }
    if (cur[0] === cur[cur.length - 1]) out.push(cur.slice(0, -1).filter((n) => pos.has(n)).map((n) => pos.get(n)));
  }
  return out;
}
const isB = (t) => (t.building && t.building !== 'no') || (t['building:part'] && t['building:part'] !== 'no');
const under = (t) => num(t.layer) < 0 || t.location === 'underground';
const inRel = new Set();
for (const r of rels) if (isB(r.tags) && !under(r.tags)) {
  const outer = relRings(r, 'outer'); if (!outer.length) continue;
  for (const m of r.members) if (m.role === 'outer') inRel.add(m.ref);
  addShape(r.id, r.tags, outer, relRings(r, 'inner'));
}
for (const w of ways) if (isB(w.tags) && !under(w.tags) && !SKIP.has(w.id) && !(inRel.has(w.id) && !w.tags['building:part']) && w.tags.building !== 'bridge') addShape(w.id, w.tags, [ring(w)]);

// Simple 3D Buildings rule: when parts describe a building, drop its plain outline.
const outlines = shapes.filter((s) => !s.part), parts = shapes.filter((s) => s.part);
const cell = new Map(), key = (x, z) => `${Math.floor(x / 60)},${Math.floor(z / 60)}`;
for (const p of parts) { const k = key(...p.c); (cell.get(k) ?? cell.set(k, []).get(k)).push(p); }
for (const o of outlines) {
  const xs = o.r.map((q) => q[0]), zs = o.r.map((q) => q[1]); const mine = [];
  for (let i = Math.floor(Math.min(...xs) / 60); i <= Math.floor(Math.max(...xs) / 60); i++) for (let j = Math.floor(Math.min(...zs) / 60); j <= Math.floor(Math.max(...zs) / 60); j++)
    for (const p of cell.get(`${i},${j}`) || []) if (inside(p.c, o.r) && p.a < o.a * 1.05) mine.push(p);
  for (const p of mine) if (!p.parent || p.parent.a > o.a) p.parent = o;
  if (!mine.length) continue;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), low = mine.filter((p) => (num(p.tags.min_height) || 0) < 9 && !(num(p.tags['building:min_level']) > 2)); let n = 0, c = 0;
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { const q = [x0 + ((x1 - x0) * (i + 0.5)) / 24, z0 + ((z1 - z0) * (j + 0.5)) / 24]; if (!inside(q, o.r) || o.holes.some((h) => inside(q, h))) continue; n++; if (low.some((p) => inside(q, p.r))) c++; }
  if (n && c / n > 0.6) o.drop = true;
}
const MAT = { brick: 0, stone: 1, sandstone: 1, limestone: 1, concrete: 2, cement_block: 2, glass: 3, flass: 3, metal: 3, steel: 3, plaster: 1, stucco: 1 };
const CSS = { red: '9b5546', beige: 'cfc3a6', white: 'e2e1db', grey: '9d9d9a', gray: '9d9d9a', black: '2b2d30', brown: '80604c', lightgrey: 'c4c4c0', lightgray: 'c4c4c0', silver: 'b9bdc0', orange: 'b9774e', yellow: 'd0b574', green: '5f8f7b', teal: '4f8a86', turquoise: '6fae9f', blue: '5b7c9c', maroon: '6e3b38', olive: '7e7a52', buff: 'd3bd94', cream: 'e0d6bd', pink: 'c99a90', lightslategray: '778899', darkgrey: '6d6f70', darkgray: '6d6f70', tan: 'c8b08a', gold: 'c9a552', purple: '6f6482' };
const ROOFMAT = { copper: '6f9f8c', slate: '54575b', glass: '9fc0c8', metal: '9aa0a3', grass: '7f9c58', roof_tiles: '8a5a45', gravel: '9a968d', tar_paper: '6f6d69', concrete: 'a9a7a1', stone: 'b1aa9b', sandstone: 'b59a78' };
/** OSM colours are often pure web colours: pull them toward believable building materials. */
function tone(v, glass) {
  if (!v) return -1; v = v.trim().toLowerCase(); let hx = CSS[v]; if (hx) return parseInt(hx, 16);
  const m = /^#?([0-9a-f]{6})$/.exec(v); if (!m) return -1; hx = parseInt(m[1], 16);
  let r = (hx >> 16) / 255, g = ((hx >> 8) & 255) / 255, b = (hx & 255) / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), L = (mx + mn) / 2, S = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * L - 1)), cap = glass ? 0.26 : 0.34, k = S > cap ? cap / S : 1, L2 = Math.min(0.88, Math.max(0.2, L));
  return [r, g, b].reduce((a, c) => a * 256 + Math.round(255 * Math.min(1, Math.max(0, (c - L) * k + L2))), 0);
}
// name, facade colour, facade style, roof colour
const NAMED = [[/Royal Bank Plaza/, 0xb99f66, 2], [/Toronto.Dominion|TD (Bank|North|South|West) Tower|Ernst & Young Tower|TD Centre|Maritime Life/, 0x1d1f22, 5], [/Scotia Plaza/, 0x86382f, 1], [/First Canadian Place/, 0xf0f0ec, 3], [/Commerce Court West/, 0xb4b9bb, 5], [/Commerce Court North/, 0xb9ab8c, 1], [/Robarts|Fisher Rare/, 0xa9a398, 7], [/Old City Hall/, 0xbfab94, 8, 0x7d9c8c], [/^Royal Ontario Museum/, 0xc6b79b, 8], [/Royal York/, 0xcbbd9e, 1, 0x6fa18b], [/Sheraton Centre/, 0xb5aa98, 3], [/Manulife Centre/, 0xb0a79a, 3], [/Ontario Legislative/, 0xb98a78, 8, 0x6f6763], [/^University College$/, 0xb9ab8f, 8, 0x67676a], [/Soldiers' Tower|^Hart House|^Knox College|Trinity College|Burwash|Emmanuel College|Knox Presbyterian/, 0xb7ab95, 8, 0x5d6063], [/Victoria College/, 0xa8705a, 8, 0x5d5a58], [/^Union Station$/, 0xd2c8b0, 10, 0x9b9a92], [/Osgoode Hall/, 0xd8cba9, 8, 0x77787a], [/Canada Life$/, 0xcfc5ae, 1], [/Casa Loma/, 0xb7a98c, 8], [/Convocation Hall/, 0xc8a883, 10, 0x7fae9c], [/Gooderham Building/, 0x9a4f3f, 1, 0x7aa694], [/Whitney Block/, 0xcbbfa4, 1], [/Princes' Gates/, 0xd9cfb9, 10], [/Aura$/, 0x4d6f96, 2], [/^L Tower/, 0x6f93ab, 6], [/One Bloor East/, 0x9db3bf, 6], [/Ontario Institute for Studies/, 0xc4bdae, 3], [/Allan Gardens/, 0xc9dcdc, 11, 0xc9dcdc], [/Maple Leaf Gardens|Mattamy/, 0xcbb68c, 1], [/St\. Lawrence Market South/, 0xa0563f, 8], [/Dominion Public|Canada Permanent|Royal Bank Building|Canadian Pacific Building/, 0xc9bea6, 1], [/King Edward/, 0xb58b6b, 1], [/Reference Library/, 0xa65f49, 3], [/Honest/, 0xd8402c, 1]];
// facade style and colour for single shapes the tags describe too loosely
const FIX = { 27767543: [7, 0xcdc8bc], 27767544: [7, 0xcdc8bc], 963504341: [2, 0x4f6670], 963504342: [2, 0x4f6670], 27767545: [10, 0xe2dfd6], 198500761: [5, 0x8f8b82], 963504345: [2, 0x5a6d74], 969693598: [8, 0xbfab94], 178583110: [10, 0xbdb8ad], 1105572885: [2, 0x7f959c], 1105572886: [2, 0x7f959c] };
const LANDMARK_OISE = 10725629;
const ROOF = { gabled: 1, pyramidal: 2, dome: 3, onion: 3, skillion: 4, hipped: 5, 'half-hipped': 5, round: 6, mansard: 7, gambrel: 7, saltbox: 1 };
// shops, restaurants and the like give a building a storefront
const poi = nodeTags.filter(([, p, t]) => (t.shop || /^(restaurant|cafe|fast_food|bar|pub|bank|pharmacy|ice_cream|nightclub|clinic|dentist)$/.test(t.amenity || '')) && !(num(t.level) > 0 || num(t.level) < 0) && within(p, 50)).map(([, p]) => p), pg = new Map();
for (const p of poi) { const k = key(...p); (pg.get(k) ?? pg.set(k, []).get(k)).push(p); }
const buildings = [], carPts = ways.filter((w) => /primary|secondary|tertiary|residential/.test(w.tags.highway || '')).map((w) => pts(w)).filter((p) => p.length > 1), roadNear = (q) => carPts.reduce((m, p) => Math.min(m, nearest(q, p).d), 1e9);
const rogers = ring(wayById.get(7969701)), cn = ring(wayById.get(32742038));
let est = 0;
for (const s of shapes) {
  if (s.drop || HERO.has(s.id) || HERO.has(s.parent?.id) || inside(s.c, rogers) || inside(s.c, cn)) continue;
  const t = s.tags, pt = s.parent?.tags ?? {}, kind = t.building && t.building !== 'yes' ? t.building : t['building:part'] && !/yes|no/.test(t['building:part']) ? t['building:part'] : pt.building ?? 'yes';
  const h1 = hash(s.id), levels = num(t['building:levels']);
  let h = HEIGHT_FIX[s.id] ?? num(t.height);
  if (h === undefined || h < 1.05) h = levels ? levels * (kind === 'office' ? 3.9 : 3.15) + 1.5 + (num(t['roof:levels']) || 0) * 3 : undefined;
  if (h === undefined) {
    est++;
    let L = DEFAULT_LEVELS[kind]; if (s.a < 45) L = 1; else L ??= s.a < 200 ? 2.5 : s.a < 700 ? 3.5 : 4.5;
    if (kind === 'apartments' && s.a > 900) L = 9;
    h = L * 3.2 * (0.85 + 0.3 * h1) + 0.6;
  }
  const min = num(t.min_height) ?? (num(t['building:min_level']) ? num(t['building:min_level']) * 3.3 : kind === 'roof' ? Math.max(0, h - 0.6) : 0);
  if (h - min < 0.3) h = min + 0.5;
  /* Facade style: 0 house, 1 punched masonry, 2 curtain wall, 3 ribbon concrete, 4 plain, 5 steel-and-glass modernist,
     6 balcony condo, 7 blank ribbed concrete, 8 tall arched windows, 10 smooth stone, 11 greenhouse glass */
  const mt = t['building:material'] ?? t['building:facade:material'] ?? pt['building:material'], m = MAT[mt], church = /church|cathedral|chapel|synagogue/.test(kind);
  let style = HOUSE.has(kind) || (h < 11 && s.a < 220 && !s.part) ? 0 : church ? 8 : /apartments|residential|hotel/.test(kind) && h > 32 && m !== 0 && m !== 1 ? (h1 < 0.72 ? 6 : 2) : m === 3 ? 2 : m === 2 ? 3 : m !== undefined ? 1 : h > 70 ? (h1 < 0.72 ? 2 : 3) : h > 28 ? (h1 < 0.4 ? 2 : h1 < 0.7 ? 3 : 1) : kind === 'office' ? 2 : 1;
  if (/roof|garage|shed|stadium|steps/.test(kind)) style = 4; if (kind === 'column' || (s.part && s.a < 3)) style = 10; if (kind === 'conservatory' || kind === 'greenhouse') style = 11;
  let roof = ROOF[t['roof:shape']] ?? 0;
  if (!roof && style === 0 && s.r.length === 4 && s.a < 260 && h > 5) roof = 1;
  if (!roof && church && !s.part && s.a > 120) roof = 1;
  let rh = roof ? Math.min(num(t['roof:height']) ?? (roof === 1 && church ? Math.min(9, h * 0.45) : roof === 1 || roof === 5 ? 2.6 : roof === 3 ? Math.sqrt(s.a / Math.PI) * 0.9 : 3), h - min) : 0;
  if (roof && num(t['roof:height']) === undefined && num(t['roof:angle'])) rh = Math.min(h - min, Math.sqrt(s.a) * 0.5 * Math.tan((num(t['roof:angle']) * Math.PI) / 180));
  const fullName = t.name && NAMED.some(([r]) => r.test(t.name)) ? t.name : pt.name || t.name || '', nm = NAMED.find(([r]) => r.test(fullName));
  const own = tone(t['building:colour'], m === 3), colour = own >= 0 && nm && s.part && !/Union|Legislative|Old City|Royal Ontario|Robarts|Osgoode/.test(fullName) ? own : nm ? nm[1] : own >= 0 ? own : tone(pt['building:colour'], m === 3);
  if (nm && style !== 10 && style !== 4) style = nm[2];
  const rm = t['roof:material'] ?? (t['roof:shape'] ? pt['roof:material'] : undefined); let rcol = tone(t['roof:colour'] ?? (roof ? pt['roof:colour'] : undefined)); if (rcol < 0 || (rm === 'copper' && roof)) rcol = rm && ROOFMAT[rm] ? parseInt(ROOFMAT[rm], 16) : rcol; if (nm && nm[3] && roof) rcol = nm[3];
  const dir = num(t['roof:direction']) ?? { N: 0, NNE: 22, NE: 45, E: 90, SE: 135, S: 180, SSW: 202, SW: 225, W: 270, NW: 315 }[t['roof:direction']] ?? -1, across = t['roof:orientation'] === 'across' ? 1 : 0;
  const civic = nm || church || /Roy Thomson|Royal York|City Hall|Four Seasons Centre|Scotiabank Arena|Rogers Centre|Art Gallery|Aquarium/.test(fullName) || /university|college|civic|public|government|hospital|train_station|stadium|school|conservatory|museum|townhall|dormitory|fire_station/.test(`${kind} ${pt.building ?? ''} ${t.amenity ?? ''} ${pt.amenity ?? ''} ${t.tourism ?? ''} ${pt.tourism ?? ''}`);
  let shop = 0; if (!civic && min < 1 && style !== 4 && style !== 10 && h > 3) { if (kind === 'retail') shop = 1; else { const xs = s.r.map((q) => q[0]), zs = s.r.map((q) => q[1]); out: for (let i = Math.floor((Math.min(...xs) - 4) / 60); i <= Math.floor((Math.max(...xs) + 4) / 60); i++) for (let j = Math.floor((Math.min(...zs) - 4) / 60); j <= Math.floor((Math.max(...zs) + 4) / 60); j++) for (const p of pg.get(`${i},${j}`) || []) if (inside(p, s.r) || nearest(p, [...s.r, s.r[0]]).d < 2.5) { shop = 1; break out; } } }
  if (shop && style === 0 && !HOUSE.has(kind) && h > 5) style = 1;
  if (/Royal Ontario/.test(fullName) && m === 3) { style = 13; } if (/Maple Leaf Gardens|Mattamy/.test(fullName) && min < 1) style = 1; const fx = FIX[s.id] ?? (kind === 'yes' && !s.part && s.a < 42 && !t.height && !t['building:levels'] ? [10, 0xb7b2a8] : undefined); if (fx) style = fx[0];
  const b = [dm(h), dm(min), style + shop * 16, roof, dm(rh), Math.floor(h1 * 9999), fx ? fx[1] : style === 13 ? 0xb9bfc3 : colour, flat(s.r), s.holes.length ? s.holes.map(flat) : 0, rm === 'glass' ? -2 : rcol, dir < 0 ? -1 - across : dir];
  if (b[8] === 0 && b[9] === -1 && b[10] === -1) b.length = 8;
  buildings.push(b);
  // churches mapped as a plain outline still get a tower and spire at the street end
  if (church && !s.part && s.a > 220 && !shapes.some((q) => q.parent === s)) {
    let L = 0, d = [1, 0]; for (let i = 0; i < s.r.length; i++) { const p = s.r[i], q = s.r[(i + 1) % s.r.length], l = dist(p, q); if (l > L) { L = l; d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; } }
    const n = [-d[1], d[0]], pr = s.r.map((q) => [(q[0] - s.c[0]) * d[0] + (q[1] - s.c[1]) * d[1], (q[0] - s.c[0]) * n[0] + (q[1] - s.c[1]) * n[1]]), u0 = Math.min(...pr.map((q) => q[0])), u1 = Math.max(...pr.map((q) => q[0])), v0 = Math.min(...pr.map((q) => q[1])), v1 = Math.max(...pr.map((q) => q[1])), w = Math.min(6.5, (v1 - v0) * 0.32) / 2;
    const ends = [u0 + w, u1 - w].flatMap((u) => [v0 + w, 0, v1 - w].map((v) => [s.c[0] + d[0] * u + n[0] * v, s.c[1] + d[1] * u + n[1] * v])).filter((q) => inside(q, s.r)).sort((p, q) => roadNear(p) - roadNear(q)); const e = ends[0];
    if (e) { const sq = [[-w, -w], [w, -w], [w, w], [-w, w]].map(([a, c]) => [e[0] + d[0] * a + n[0] * c, e[1] + d[1] * a + n[1] * c]), th = h * 1.35 + 5, sp = h1 < 0.7 ? 7 + h1 * 14 : 2.2; buildings.push([dm(th + sp), 0, 8, 2, dm(sp), Math.floor(h1 * 9999), colour, flat(area(sq) < 0 ? sq.reverse() : sq), 0, rcol, -1]); }
  }
}
log(`buildings: ${buildings.length} shapes (${est} heights estimated from type and footprint)`);

// ---------------------------------------------------------------- roads
const CLS = { motorway: 0, motorway_link: 1, primary: 2, primary_link: 2, secondary: 3, secondary_link: 3, tertiary: 4, tertiary_link: 4, residential: 5, unclassified: 5, living_street: 5, pedestrian: 6, service: 7, footway: 8, path: 8, cycleway: 8 };
const names = [''], nameIdx = new Map([['', 0]]);
const nameOf = (n = '') => { if (!nameIdx.has(n)) { nameIdx.set(n, names.length); names.push(n); } return nameIdx.get(n); };
const use = new Map(), carWays = [], minor = [];
for (const w of ways) {
  const t = w.tags, c = CLS[t.highway]; if (c === undefined || t.area === 'yes') continue;
  const L = num(t.layer) || 0;
  if ((L < 0 && c > 4) || t.indoor === 'yes' || (t.tunnel === 'yes' && c > 4)) continue;
  if (c >= 6) {
    if (c === 8 && (/sidewalk|crossing|traffic_island/.test(t.footway || '') || L > 0 || t.bridge || t.covered === 'yes')) continue;
    if (c === 7 && (t.service === 'driveway' || t.service === 'parking_aisle' || L > 0 || t.bridge)) continue;
    const p = simplify(pts(w), 0.4); if (p.length > 1 && p.some((q) => within(q, 80))) minor.push([c, dm(c === 6 ? 7 : c === 7 ? 4 : 2), flat(p)]);
    continue;
  }
  const lanes = num(t.lanes) ?? (c === 0 ? 3 : c === 1 ? 1 : c <= 3 ? (t.oneway === 'yes' ? 2 : 4) : c === 4 ? (t.oneway === 'yes' ? 1 : 2) : t.oneway === 'yes' ? 1 : 2);
  carWays.push({ w, c, lanes, width: c <= 1 ? lanes * 3.6 + 1.5 : Math.max(c === 5 ? 7 : 7.5, lanes * 3.2 + (c === 5 ? 1.8 : 1)), oneway: t.oneway === 'yes' || c === 0 || t.oneway === '-1', rev: t.oneway === '-1', name: t.name });
  w.nodes.forEach((n, i) => use.set(n, (use.get(n) || 0) + (i === 0 || i === w.nodes.length - 1 ? 1 : 2)));
}
const rNodes = [], rIdx = new Map(), rEdges = [];
const rNode = (n) => { if (!rIdx.has(n)) { rIdx.set(n, rNodes.length); rNodes.push({ p: pos.get(n), e: [], hw: false }); } return rIdx.get(n); };
for (const { w, c, lanes, width, oneway, rev, name } of carWays) {
  let ids = w.nodes.filter((n) => pos.has(n)); if (rev) ids = ids.slice().reverse();
  let cur = [ids[0]];
  for (let i = 1; i < ids.length; i++) {
    cur.push(ids[i]);
    if (i === ids.length - 1 || use.get(ids[i]) > 2 || (use.get(ids[i]) === 2 && cur.length > 60)) {
      const p = simplify(cur.map((n) => pos.get(n)), 0.3);
      if (p.some((q) => within(q, 150))) {
        const a = rNode(cur[0]), b = rNode(cur[cur.length - 1]), k = rEdges.length;
        rEdges.push({ a, b, c, lanes, width, oneway, name, p, len: length(p) }); rNodes[a].e.push(k); rNodes[b].e.push(k);
        if (c === 0) rNodes[a].hw = rNodes[b].hw = true;
      }
      cur = [ids[i]];
    }
  }
}
// Gardiner deck height: 9 m on the mainline, easing down the ramps to street level.
const GY = 9, ny = rNodes.map((n) => (n.hw ? GY : 0));
for (let it = 0; it < 40; it++) for (const e of rEdges) if (e.c === 1) {
  for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) if (!rNodes[b].hw && rNodes[b].e.every((k) => rEdges[k].c === 1)) ny[b] = Math.max(ny[b], ny[a] - e.len * 0.055);
}
log(`roads: ${rEdges.length} drivable edges, ${rNodes.length} nodes, ${minor.length} paths and lanes`);

// ---------------------------------------------------------------- traffic signals
const sigRaw = nodeTags.filter(([, p, t]) => t.highway === 'traffic_signals' && within(p, 60)).map(([, p]) => p);
const signals = [];
for (const p of sigRaw) {
  const g = signals.find((s) => dist(s.c, p) < 32);
  if (g) { g.m.push(p); g.c = [g.m.reduce((a, q) => a + q[0], 0) / g.m.length, g.m.reduce((a, q) => a + q[1], 0) / g.m.length]; } else signals.push({ c: p, m: [p] });
}
// "North" follows Yonge Street; approaches within 45 degrees of it share one phase.
const NS = [-0.2475, -0.9689], phaseOf = (dx, dz) => (Math.abs(dx * NS[0] + dz * NS[1]) / Math.hypot(dx, dz) > 0.7071 ? 0 : 1);
log(`signals: ${signals.length} intersections from ${sigRaw.length} signal nodes`);

// ---------------------------------------------------------------- land
const lakeWay = pts(wayById.get(22952597)); // Lake Ontario shoreline, west to east
const lake = simplify(lakeWay.filter((p) => p[0] > X0 - 1500 && p[0] < X1 + 1500), 0.5);
const water = [], parks = [], pools = [], plazas = [], jets = [];
const SURF = { asphalt: 1, paving_stones: 2, sett: 2, brick: 3, bricks: 3, wood: 4, fine_gravel: 5, gravel: 5, compacted: 5, sand: 13, grass: 6, tartan: 7, artificial_turf: 8, dirt: 5, metal: 2 };
const tidy = (r, e = 0.35) => simplify([...r, r[0]], e).slice(0, -1);
const cover = (t) => { // which ground finish an area gets; -1 means not drawn
  if (num(t.layer) < 0 || t.indoor === 'yes' || t.tunnel || t.covered === 'yes' || t.location === 'underground') return -1;
  if (t.man_made === 'pier') return t.surface === 'concrete' ? 0 : 4;
  if (t['area:highway'] || (t.highway && /pedestrian|footway|service|living_street/.test(t.highway) && t.area === 'yes') || t.place === 'square' || t.leisure === 'plaza') return SURF[t.surface] ?? (t.highway === 'service' ? 1 : 0);
  if (t.amenity === 'parking' && t.parking !== 'underground' && t.parking !== 'multi-storey' && !t.building) return 9;
  if (t.leisure === 'pitch' || t.leisure === 'track') return /tennis|basketball|hockey/.test(t.sport || '') ? 10 : t.leisure === 'track' ? 7 : 8;
  if (t.leisure === 'playground') return 11; if (t.landuse === 'flowerbed' || (t.leisure === 'garden' && !t.name)) return 12;
  if (t.natural === 'beach' || t.natural === 'sand') return 13;
  if (t.landuse === 'construction' || t.landuse === 'brownfield') return 5;
  return -1;
};
const addPlaza = (t, r, holes = []) => {
  const k = cover(t); if (k < 0 || Math.abs(area(r)) < 12 || !within(centroid(r), 60)) return; let y = 0; if (num(t.layer) > 0 && (t.bridge || num(t.level) > 0)) y = 1; if (y) return;
  plazas.push([k, flat(tidy(r)), ...(holes.length ? [holes.map((h) => flat(tidy(h)))] : [])]);
};
for (const w of ways) {
  const t = w.tags; if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue; const r = ring(w); if (r.length < 3 || !within(centroid(r), 100)) continue;
  if (isB(t)) continue;
  if (t.natural === 'water' || t.amenity === 'fountain' || t.leisure === 'swimming_pool' || t.waterway === 'riverbank') { if (num(t.layer) < 0 || t.location === 'indoor' || t.indoor === 'yes') continue; (Math.abs(area(r)) > 2000 ? water : pools).push(flat(tidy(r, 0.3))); if (t.amenity === 'fountain' || t.water === 'fountain') jets.push(...centroid(r).map(dm), dm(Math.sqrt(Math.abs(area(r)) / Math.PI))); }
  else if (/^(park|garden|recreation_ground|grass|village_green|cemetery|meadow)$/.test(t.leisure === 'garden' && !t.name ? '' : t.leisure || t.landuse || '')) { if (Math.abs(area(r)) > 60 && !(num(t.layer) > 0)) parks.push([0, flat(tidy(r, 0.4))]); }
  else addPlaza(t, r);
}
for (const r of rels) { if (r.tags.type !== 'multipolygon' || isB(r.tags)) continue; const t = r.tags, out = relRings(r, 'outer').filter((o) => o.length > 2 && within(centroid(o), 100)); if (!out.length) continue; const inn = relRings(r, 'inner');
  if (t.leisure === 'park' || t.landuse === 'grass' || t.leisure === 'garden') for (const o of out) parks.push([0, flat(tidy(o, 0.4))]); else if (t.natural === 'water' && !(num(t.layer) < 0)) { for (const o of out) if (Math.abs(area(o)) < 60000) (Math.abs(area(o)) > 2000 ? water : pools).push(flat(tidy(o, 0.3))); } else for (const o of out) addPlaza(t, o, inn.filter((h) => h.length > 2 && inside(h[0], o))); }
for (const r of rels) if (r.tags.leisure === 'park' && r.tags.type !== 'multipolygon') for (const o of relRings(r, 'outer')) if (within(centroid(o), 100)) parks.push([0, flat(tidy(o, 0.4))]);
parks.sort((p, q) => Math.abs(area(q[1].reduce((l, v, i) => (i & 1 ? l[l.length - 1].push(v) : l.push([v]), l), []))) - Math.abs(area(p[1].reduce((l, v, i) => (i & 1 ? l[l.length - 1].push(v) : l.push([v]), l), []))));
const trees = nodeTags.filter(([, p, t]) => t.natural === 'tree' && within(p, 20)).flatMap(([id, p]) => [dm(p[0]), dm(p[1]), 40 + Math.floor(hash(id) * 55)]);
for (const w of ways) if (w.tags.natural === 'tree_row' || w.tags.natural === 'wood') { const r = pts(w); if (r.length < 2 || !within(r[0], 20)) continue; if (w.tags.natural === 'tree_row') resample(r, 7).forEach((p, i) => trees.push(dm(p[0]), dm(p[1]), 50 + Math.floor(hash(w.id + i) * 30))); else { const xs = r.map((q) => q[0]), zs = r.map((q) => q[1]); for (let x = Math.min(...xs), i = 0; x < Math.max(...xs); x += 7) for (let z = Math.min(...zs); z < Math.max(...zs); z += 7, i++) { const q = [x + hash(i) * 5, z + hash(i + 9e3) * 5]; if (inside(q, r)) trees.push(dm(q[0]), dm(q[1]), 60 + Math.floor(hash(i + 7) * 60)); } } }

// ---------------------------------------------------------------- street furniture, monuments, walls, walkways
const furn = { bench: [], post: [], waste: [], rack: [], flag: [], statue: [], sculpt: [], fountain: [], bollard: [], share: [], hydrant: [], picnic: [], phone: [] };
const roadSegs = new Map(); for (const e of rEdges) if (e.c >= 2) for (let i = 1; i < e.p.length; i++) { const L = dist(e.p[i - 1], e.p[i]), n = Math.ceil(L / 25) || 1; for (let k = 0; k <= n; k++) { const q = [e.p[i - 1][0] + ((e.p[i][0] - e.p[i - 1][0]) * k) / n, e.p[i - 1][1] + ((e.p[i][1] - e.p[i - 1][1]) * k) / n], kk = key(...q); (roadSegs.get(kk) ?? roadSegs.set(kk, new Set()).get(kk)).add(e); } }
const toRoad = (p) => { let b = { d: 1e9 }; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const e of roadSegs.get(key(p[0] + i * 60, p[1] + j * 60)) || []) { const n = nearest(p, e.p); if (n.d - e.width / 2 < b.d) b = { ...n, d: n.d - e.width / 2, w: e.width }; } return b; };
const bGrid = new Map(); for (const s of shapes) if (!s.drop || s.part) for (let i = Math.floor(Math.min(...s.r.map((q) => q[0])) / 60); i <= Math.floor(Math.max(...s.r.map((q) => q[0])) / 60); i++) for (let j = Math.floor(Math.min(...s.r.map((q) => q[1])) / 60); j <= Math.floor(Math.max(...s.r.map((q) => q[1])) / 60); j++) { const k = `${i},${j}`; (bGrid.get(k) ?? bGrid.set(k, []).get(k)).push(s); }
const inBld = (p) => (bGrid.get(key(...p)) || []).some((s) => !((num(s.tags.min_height) || 0) > 2) && inside(p, s.r));
const put = (l, p, extra = []) => { const n = toRoad(p); if (n.d < 0.2) return; const a = Number.isFinite(n.x) ? Math.atan2(n.x - p[0], n.z - p[1]) : 0; l.push(dm(p[0]), dm(p[1]), Math.round(a * 100), ...extra); };
for (const [id, p, t] of nodeTags) { if (!within(p, 0) || t.indoor === 'yes' || num(t.level) < 0 || num(t.level) > 0 || num(t.layer) < 0 || inBld(p)) continue;
  if (t.amenity === 'bench') { if (t.direction !== undefined && num(t.direction) !== undefined) furn.bench.push(dm(p[0]), dm(p[1]), Math.round(((180 - num(t.direction)) * Math.PI) / 1.8)); else put(furn.bench, p); }
  else if (t.amenity === 'post_box') put(furn.post, p); else if (/^waste_basket|^recycling/.test(t.amenity || '')) put(furn.waste, p); else if (t.amenity === 'bicycle_parking') put(furn.rack, p); else if (t.amenity === 'bicycle_rental') put(furn.share, p); else if (t.man_made === 'flagpole' || t.man_made === 'flag') put(furn.flag, p, [/canada/i.test(t['flag:name'] || t.subject || t.country || '') ? 1 : /ontario/i.test(t['flag:name'] || t.subject || '') ? 2 : 1]); else if (t.emergency === 'fire_hydrant') put(furn.hydrant, p); else if (t.barrier === 'bollard') put(furn.bollard, p); else if (t.leisure === 'picnic_table') put(furn.picnic, p); else if (t.amenity === 'telephone') put(furn.phone, p);
  else if (t.amenity === 'fountain') { const near = nodeTags.some(([o, q, u]) => o !== id && u.amenity === 'fountain' && dist(p, q) < 13), wet = pools.some((r) => { const P = []; for (let i = 0; i < r.length; i += 2) P.push([r[i] / 10, r[i + 1] / 10]); return inside(p, P); }); if (near || wet) jets.push(dm(p[0]), dm(p[1]), 12); else put(furn.fountain, p); } else if (t.tourism === 'artwork' || t.historic === 'memorial' || t.historic === 'monument') { if (/plaque|stolperstein|mural|graffiti/.test(`${t.artwork_type} ${t.memorial}`) || t.artwork_type === 'mosaic') continue; put(/statue|bust/.test(`${t.artwork_type} ${t.memorial}`) || t['memorial'] === 'statue' ? furn.statue : furn.sculpt, p, [Math.floor(hash(id) * 5)]); } }
const WALL = { wall: [2, 0], retaining_wall: [1.1, 0], city_wall: [3, 0], fence: [1.5, 1], hedge: [1.3, 2], guard_rail: [0.8, 1], handrail: [1, 1], railing: [1, 1] }, walls = [];
for (const w of ways) { const k = WALL[w.tags.barrier]; if (!k || num(w.tags.layer) < 0 || num(w.tags.level) < 0 || w.tags.indoor === 'yes') continue; const p = simplify(pts(w), 0.25); if (p.length > 1 && p.some((q) => within(q, 0))) walls.push([k[1], dm(Math.min(4, num(w.tags.height) ?? k[0])), flat(p)]); }
const decks = [], steps = [];
for (const w of ways) { const t = w.tags; if (!/footway|pedestrian|cycleway|path/.test(t.highway || '') || !(num(t.layer) >= 1) || !t.bridge || t.indoor === 'yes') continue; const p = simplify(pts(w), 0.25); if (p.length > 1 && length(p) > 6 && within(p[0], 0)) decks.push([t.covered === 'yes' || t.bridge === 'covered' || t.tunnel === 'building_passage' ? 1 : 0, dm(num(t.width) ?? 3.4), Math.min(3, num(t.layer)), flat(p)]); }
for (const w of ways) if (w.tags.highway === 'steps' && !w.tags.tunnel && w.tags.indoor !== 'yes' && !(num(w.tags.layer) < 0) && !(num(w.tags.level) < 0)) { const p = pts(w); if (p.length > 1 && within(p[0], 0) && !inBld(p[0]) && length(p) < 40) steps.push([dm(Math.min(9, num(w.tags.width) ?? 2.4)), flat(p)]); }
// subway entrances, named after the closest station
const stn = nodeTags.concat(ways.filter((w) => w.tags.railway === 'station' && w.nodes).map((w) => [w.id, centroid(ring(w)), w.tags])).filter(([, , t]) => t.railway === 'station' && (t.station === 'subway' || t.subway === 'yes' || /TTC/.test(`${t.operator} ${t.network}`)) && t.name);
const entrances = nodeTags.filter(([, p, t]) => t.railway === 'subway_entrance' && within(p, 0)).map(([, p, t]) => { let b = null, m = 420; for (const [, q, u] of stn) { const d = dist(p, q); if (d < m) { m = d; b = u.name; } } const n = toRoad(p); return [dm(p[0]), dm(p[1]), Math.round((Number.isFinite(n.x) ? Math.atan2(n.x - p[0], n.z - p[1]) : 0) * 100), inBld(p) || (bGrid.get(key(...p)) || []).some((s) => nearest(p, [...s.r, s.r[0]]).d < 1.5) ? 1 : 0, (b || t.name || '').replace(/ Station.*/, ''), n.d < 0 ? 1 : 0]; });
log(`ground: ${plazas.length} paved areas, ${pools.length} pools, ${walls.length} walls and fences, ${decks.length} raised walkways, ${entrances.length} subway entrances, furniture ${Object.entries(furn).map(([k, v]) => `${k} ${Math.round(v.length / (/flag|statue|sculpt/.test(k) ? 4 : 3))}`).join(', ')}`);
const rails = [];
for (const w of ways) if (w.tags.railway === 'rail' && !w.tags.tunnel) { const p = simplify(pts(w), 0.15).filter((q) => within(q, 500)); if (p.length > 1) rails.push(flat(resample(p, 20))); }
const places = [];
for (const w of ways) if (w.tags.place === 'square' && w.tags.name) places.push([w.tags.name, ...centroid(ring(w)).map(dm)]);
log(`land: ${parks.length} parks, ${water.length} slips, ${trees.length / 3} mapped trees, ${rails.length} mainline tracks`);

// ---------------------------------------------------------------- TTC track graph
const DEPTH = { '-1': -6.6, '-2': -11, '-3': -18, '-4': -25 };
// Line 1 dives a level just past Spadina, off the map; keep it level so the platform stays flat.
const LAYER_FIX = { 550878794: '-2', 550885426: '-2' };
const EXT = 420; // keep this much track beyond the map edge so vehicles enter and leave out of sight
const g = new Map(), tedges = [];
const gn = (n) => g.get(n) ?? g.set(n, { p: pos.get(n), out: [], in: [], tgt: [] }).get(n);
// Streetcar ways are mapped in the direction of travel; subway ways are not always. Trains keep
// right, so orient each subway track to have its twin on the left, then make neighbours agree.
const subs = ways.filter((w) => w.tags.railway === 'subway' && !w.tags.service);
const flip = new Map(), conf = new Map();
for (const w of subs) {
  const p = resample(pts(w).filter((q) => within(q, EXT + 200)), 40); let v = 0; if (p.length < 2) { flip.set(w.id, 1); conf.set(w.id, 0); continue; }
  for (const q of p) { let b = { d: 45 }; for (const o of subs) if (o !== w && o.tags.layer === w.tags.layer) { const n = nearest(q, pts(o)); if (n.d > 1.5 && n.d < b.d) b = n; } if (b.d < 45) { const m = nearest([b.x, b.z], pts(w)); v += m.side < 0 ? 1 : -1; } }
  flip.set(w.id, v >= 0 ? 1 : -1); conf.set(w.id, Math.abs(v));
}
const oq = new Heap(), fixed = new Set(); for (const w of subs) oq.push(-conf.get(w.id), w); // surest first
while (oq.size) {
  const [c, w] = oq.pop(); if (fixed.has(w.id)) continue; fixed.add(w.id);
  for (const [n, end] of [[w.nodes[0], 0], [w.nodes[w.nodes.length - 1], 1]]) for (const o of subs) {
    if (o === w || fixed.has(o.id) || conf.get(o.id) >= 3) continue;
    const oe = o.nodes[0] === n ? 0 : o.nodes[o.nodes.length - 1] === n ? 1 : -1; if (oe < 0) continue;
    const at = (x, k) => { const p = pts(x), q = k ? p.slice().reverse() : p, L = dist(q[0], q[1]) || 1; return [(q[1][0] - q[0][0]) / L, (q[1][1] - q[0][1]) / L]; }, u = at(w, end), v = at(o, oe);
    if (u[0] * v[0] + u[1] * v[1] > -0.5) continue; // not a straight continuation
    flip.set(o.id, oe !== end ? flip.get(w.id) : -flip.get(w.id)); conf.set(o.id, Math.min(-c, 50) - 0.01); oq.push(c + 0.01, o);
  }
}
for (const w of ways) {
  const kind = w.tags.railway; if (kind !== 'tram' && kind !== 'subway') continue;
  if (kind === 'subway' && w.tags.service) continue;
  const under_ = w.tags.tunnel === 'yes' || kind === 'subway', y = under_ ? DEPTH[LAYER_FIX[w.id] ?? w.tags.layer] ?? -11 : 0;
  const ids = w.nodes.filter((n) => pos.has(n)); if (flip.get(w.id) === -1) ids.reverse();
  for (let i = 1; i < ids.length; i++) {
    const A = pos.get(ids[i - 1]), B = pos.get(ids[i]); if (!within(A, EXT) && !within(B, EXT)) continue;
    const e = { a: ids[i - 1], b: ids[i], L: dist(A, B), kind, tun: under_, y, link: kind === 'subway' && !/^Line/.test(w.tags.name || ''), svc: !!w.tags.service, yard: /crossover|siding|yard|spur/.test(w.tags.service || '') };
    tedges.push(e); gn(e.a).out.push(e); gn(e.b).in.push(e); gn(e.a).tgt.push(e); gn(e.b).tgt.push(e);
  }
}
// Vertical profile: start from the layer depth, then relax until no grade is steeper than allowed.
const PORTAL = -5.6;
for (const n of g.values()) {
  const t = n.tgt.some((e) => e.tun), s = n.tgt.some((e) => !e.tun);
  n.portal = t && s; const main = n.tgt.filter((e) => !e.link); n.main = main.length > 0; const src = n.main ? main : n.tgt; n.y = n.portal ? PORTAL : t ? src.reduce((a, e) => a + e.y, 0) / src.length : 0; n.tun = t;
}
const pq = new Heap(); // open-cut ramps climb from each portal at 7 %
for (const [id, n] of g) if (n.portal) pq.push(0, id);
const seen = new Map();
while (pq.size) { const [d, id] = pq.pop(); if (seen.has(id) || d > 90) continue; seen.set(id, d); const n = g.get(id); if (!n.tun) n.y = Math.min(n.y, PORTAL + d * 0.07); for (const e of [...n.out, ...n.in]) if (!e.tun) pq.push(d + e.L, e.a === id ? e.b : e.a); }
for (let k = 0; k < 400; k++) { // tunnels: spread level changes over real grades
  let mv = 0;
  for (const e of tedges) if (e.tun) {
    const a = g.get(e.a), b = g.get(e.b), max = e.L * (e.kind === 'tram' ? 0.065 : e.link ? 0.085 : 0.036), d = b.y - a.y;
    if (Math.abs(d) > max) { const c = (Math.abs(d) - max) * Math.sign(d); if (e.link) { if (!b.main && (a.main || c > 0 === b.y < a.y)) b.y -= c; else if (!a.main) a.y += c; } /* connectors bend to fit the main lines */ else if (e.kind === 'tram' && !a.portal && !b.portal) { if (c > 0) a.y += c; else b.y -= c; } else if (a.portal) b.y -= c; else if (b.portal) a.y += c; else if (c > 0) b.y -= c; else a.y += c; /* only ever lower the shallower track */ mv = Math.max(mv, Math.abs(c)); }
  }
  if (mv < 0.02) break;
}
for (const [id, n] of g) if ((n.out[0] ?? n.in[0]).kind === 'subway' && (n.out.length === 0 || n.in.length === 0) && within(n.p, 0)) log('  ! subway track end inside the map', id, n.p.map(Math.round), 'in', n.in.length, 'out', n.out.length);
// ---------------------------------------------------------------- GTFS
const LINES = [
  { id: '1', mode: 'subway', name: 'Yonge-University', color: '#D5C82B' }, { id: '2', mode: 'subway', name: 'Bloor-Danforth', color: '#008000' },
  { id: '501', mode: 'tram', name: 'Queen' }, { id: '504', mode: 'tram', name: 'King' }, { id: '505', mode: 'tram', name: 'Dundas' }, { id: '506', mode: 'tram', name: 'Carlton' },
  { id: '509', mode: 'tram', name: 'Harbourfront' }, { id: '510', mode: 'tram', name: 'Spadina' }, { id: '511', mode: 'tram', name: 'Bathurst' },
  { id: '19', mode: 'bus', name: 'Bay' }, { id: '94', mode: 'bus', name: 'Wellesley' }, { id: '13', mode: 'bus', name: 'Avenue Rd' }, { id: '72', mode: 'bus', name: 'Pape' },
];
const gtfs = await readGtfs(path.join(RAW, 'ttc_gtfs.zip'), new Set(LINES.map((l) => l.id)), project, (p) => within(p, 0), log);

const rAdj = rNodes.map(() => []);
rEdges.forEach((e, i) => { if (e.c < 2) return; rAdj[e.a].push([i, e.b, 1]); if (!e.oneway) rAdj[e.b].push([i, e.a, -1]); });
const grid = new Map();
rNodes.forEach((n, i) => { if (!n.hw) { const k = key(...n.p); (grid.get(k) ?? grid.set(k, []).get(k)).push(i); } });

/** Cheapest route through a graph that hugs a GTFS shape. */
function follow(shape, cands, next, posOf, tol = 22) {
  const near = cands.map((id) => [id, nearest(posOf(id), shape)]).filter(([, n]) => n.d < tol).sort((a, b) => a[1].s - b[1].s);
  if (near.length < 2) return null;
  const L = length(shape); let best = null;
  for (const [src, a] of near.slice(0, 24)) {
    const D = new Map([[src, 0]]), via = new Map(), h = new Heap(), done = new Set(); h.push(0, src);
    while (h.size) {
      const [d, u] = h.pop(); if (done.has(u)) continue; done.add(u);
      for (const [e, v, len, mid, k] of next(u)) {
        const dev = nearest(mid, shape).d; if (dev > tol * 3) continue;
        const c = d + len * (1 + (dev / (tol / 3.6)) ** 2) * k; if (c < (D.get(v) ?? Infinity)) { D.set(v, c); via.set(v, [u, e]); h.push(c, v); }
      }
    }
    for (let j = near.length - 1; j > near.length - 40 && j > 0; j--) {
      const [dst, b] = near[j]; if (!D.has(dst) || dst === src) continue;
      const cover = b.s - a.s, cost = D.get(dst); if (cover < 100) continue;
      const score = cover * (tol > 30 ? 9 : 3) - cost - a.d * 4 - b.d * 4; if (!best || score > best.score) best = { score, src, dst, via, cover, L };
    }
  }
  if (!best) return null;
  const out = []; for (let u = best.dst; u !== best.src;) { const [p, e] = best.via.get(u); out.push(e); u = p; }
  return { edges: out.reverse(), src: best.src, cover: best.cover / best.L };
}
const trackEdges = { tram: [], subway: [] };
for (const e of tedges) { trackEdges[e.kind].push(e); const a = g.get(e.a).p, b = g.get(e.b).p; e.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; e.dir = [(b[0] - a[0]) / (e.L || 1), (b[1] - a[1]) / (e.L || 1)]; }
// Rails cross each other at diamonds without connecting, so only gentle turns are legal moves.
const legal = (e) => g.get(e.b).out.filter((f) => f.L < 0.3 || e.L < 0.3 || e.dir[0] * f.dir[0] + e.dir[1] * f.dir[1] > 0.72);

// Match every streetcar / subway shape first: segments must also split where trips start and end.
const cuts = new Set(), matched = new Map();
for (const line of LINES) if (line.mode !== 'bus') for (const s of gtfs.shapes) if (s.route === line.id) {
  const shape = simplify(s.pts, 0.5); if (length(shape) < 250) continue;
  const r = follow(shape, trackEdges[line.mode], (u) => legal(u).map((e) => [e, e, e.L, e.mid, e.yard ? 1.35 : 1]), (e) => e.mid, line.mode === 'subway' ? 40 : 22);
  if (!r) continue; r.edges.unshift(r.src); matched.set(s, r); if (r.cover < 0.5) continue;
  let first = r.edges[0].a, last = r.edges[r.edges.length - 1].b;
  if (s.inEnd) { let run = 0; while (g.get(last).out.length === 1 && run < 22) { const e = g.get(last).out[0]; r.edges.push(e); run += e.L; last = e.b; } } // overrun past the last stop
  if (s.inStart) { let run = 0; while (g.get(first).in.length === 1 && run < 34) { const e = g.get(first).in[0]; r.edges.unshift(e); run += e.L; first = e.a; } } // room for the vehicle behind the first stop
  if (s.inStart) cuts.add(first); if (s.inEnd) cuts.add(last);
}
// Collapse node chains into segments between real junctions.
const isJ = (n) => { const q = g.get(n); return cuts.has(n) || q.in.length !== 1 || q.out.length !== 1; };
const segs = [], segOf = new Map();
for (const [id, n] of g) if (isJ(id)) for (const e0 of n.out) {
  const chain = [e0]; let e = e0; while (!isJ(e.b)) { e = g.get(e.b).out[0]; chain.push(e); if (chain.length > 5000) break; }
  for (const c of chain) segOf.set(c, segs.length); segs.push({ from: e0.a, to: e.b, chain });
}
for (const s of segs) {
  const nn = [s.from, ...s.chain.map((e) => e.b)];
  let p = nn.map((id) => { const q = g.get(id); return [...q.p, q.tun ? q.y : q.y < -0.05 ? q.y : 0]; });
  p = smooth(resample(p, 5), 4);
  for (const q of p) if (q[2] >= 0) q[2] = surfaceY(q[0], q[1]);
  // tunnel flag per point, looked up from the source way it lies on
  const flags = []; let acc = 0, k = 0; const L = s.chain.reduce((a, e) => a + e.L, 0);
  for (let i = 0; i < p.length; i++) { const w = (L * i) / (p.length - 1); while (k < s.chain.length - 1 && acc + s.chain[k].L < w - 0.01) acc += s.chain[k++].L; flags.push(s.chain[k].tun ? 1 : 0); }
  s.p = p; s.f = flags; s.kind = s.chain[0].kind; s.len = length(p); s.yard = s.chain.every((e) => e.yard);
}
for (const s of segs) { const L = legal(s.chain[s.chain.length - 1]); s.next = [...new Set(L.map((e) => segOf.get(e)))]; }
log(`track: ${segs.length} segments, ${(segs.reduce((a, s) => a + s.len, 0) / 1000).toFixed(1)} km, ${[...g.values()].filter((n) => n.out.length > 1).length} facing switches, ${[...g.values()].filter((n) => n.portal).length} portals`);


const paths = [], lines = [];
for (const line of LINES) {
  const shapesHere = gtfs.shapes.filter((s) => s.route === line.id), byKey = new Map();
  for (const s of shapesHere) {
    const shape = simplify(s.pts, 0.5); if (length(shape) < 250) continue;
    let r, k;
    if (line.mode === 'bus') {
      const cand = new Set(); for (const p of resample(shape, 25)) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const n of grid.get(key(p[0] + i * 60, p[1] + j * 60)) || []) cand.add(n);
      r = follow(shape, [...cand], (u) => rAdj[u].map(([i, v, d]) => [i * d || (d < 0 ? -0.5 : 0), v, rEdges[i].len, rEdges[i].p[rEdges[i].p.length >> 1], 1]), (n) => rNodes[n].p);
      if (r) k = r.edges.join();
    } else {
      r = matched.get(s);
      if (r) { r.segs = [...new Set(r.edges.map((e) => segOf.get(e)))]; k = r.segs.join(); }
    }
    if (!r || r.cover < 0.5) { if (s.trips.length > 20) log(`  ! ${line.id} dir ${s.dir} shape ${s.id} (${s.trips.length} trips) not matched, cover ${r?.cover?.toFixed(2)}`); continue; }
    const m = byKey.get(`${s.dir}|${k}`) ?? byKey.set(`${s.dir}|${k}`, { dir: s.dir, r, shape, trips: [], heads: new Map() }).get(`${s.dir}|${k}`);
    for (const t of s.trips) { m.trips.push(t); m.heads.set(t.head, (m.heads.get(t.head) || 0) + 1); }
  }
  const total = [...byKey.values()].reduce((a, m) => a + m.trips.length, 0), mine = [];
  for (const m of [...byKey.values()].sort((a, b) => b.trips.length - a.trips.length)) {
    if (m.trips.length < Math.max(12, total * 0.04)) continue;
    const P = { line: line.id, mode: line.mode, dir: m.dir, head: [...m.heads].sort((a, b) => b[1] - a[1])[0][0] };
    let poly;
    if (line.mode === 'bus') {
      let c = [];
      for (const k of m.r.edges) { // drive in the curb lane: offset right of the centreline
        const fwd = k > 0 || Object.is(k, 0), e = rEdges[Math.abs(Math.round(k))] ?? rEdges[0], q = fwd ? e.p : e.p.slice().reverse(), off = Math.max(1.7, e.width / 2 - 2.1);
        const f = resample(q, 6); for (let i = 0; i < f.length; i++) { const a = f[Math.max(0, i - 1)], b = f[Math.min(f.length - 1, i + 1)], L = dist(a, b) || 1; if (c.length && dist(c[c.length - 1], f[i]) < 1.5) continue; c.push([f[i][0] - ((b[1] - a[1]) / L) * off, f[i][1] + ((b[0] - a[0]) / L) * off]); }
      }
      c = smooth(resample(c, 4), 14); poly = c.map((q) => [...q, surfaceY(...q)]);
      P.p = poly.flatMap((q) => [dm(q[0]), dm(q[1]), dm(q[2])]);
    } else { P.segs = m.r.segs; poly = P.segs.flatMap((i, k) => (k ? segs[i].p.slice(1) : segs[i].p)); }
    P.len = +length(poly).toFixed(1); P.poly = poly;
    // stops, in trip order, projected onto the path
    const pattern = m.trips.slice().sort((a, b) => b.t.length - a.t.length)[0], idx = new Map();
    P.stops = [];
    for (const [sid] of pattern.t) { const st = gtfs.stops.get(sid), n = nearest(st.p, poly); if (n.d < 40 && (!P.stops.length || n.s > P.stops[P.stops.length - 1].s + 20)) { idx.set(sid, P.stops.length); P.stops.push({ name: st.name, id: sid, s: n.s, d: n.d, side: Math.sign(n.side) || 1 }); } }
    const tpl = new Map(); P.trips = [[], [], []]; P.times = [];
    for (const t of m.trips) {
      const hit = t.t.filter(([sid]) => idx.has(sid)); if (hit.length < 2) continue;
      const start = hit[0][1], rel = hit.map(([sid, a, d]) => [idx.get(sid), a - start, d - start]), k = JSON.stringify(rel);
      if (!tpl.has(k)) { tpl.set(k, P.times.length); P.times.push(rel.flat()); } P.trips[t.day].push([start, tpl.get(k)]);
    }
    P.trips.forEach((l) => l.sort((a, b) => a[0] - b[0]));
    mine.push(paths.length); paths.push(P);
    log(`  ${line.id} dir ${P.dir} "${P.head}" ${(P.len / 1000).toFixed(2)} km, ${P.stops.length} stops, ${P.trips.map((t) => t.length).join('/')} trips, cover ${(m.r.cover * 100).toFixed(0)}%`);
  }
  if (mine.length) lines.push({ ...line, color: line.color ?? '#DA251D', paths: mine }); else log(`  ${line.id} ${line.name}: never enters the map in this feed, left out`);
}

// ---------------------------------------------------------------- platforms
const platPolys = ways.filter((w) => w.tags.railway === 'platform' || w.tags.public_transport === 'platform').map((w) => ({ w, r: pts(w), lay: num(w.tags.layer) || 0 })).filter((q) => q.r.length > 1);
const cleanName = (n) => n.replace(/\s*[-–]\s*(North|South|East|West)bound.*$/i, '').replace(/\s*[-–]\s*Subway Platform.*$/i, '').replace(/\s+/g, ' ').trim();
const stations = new Map();
for (const P of paths) for (const st of P.stops) {
  st.name = cleanName(st.name);
  if (P.mode === 'subway') {
    let best = null;
    for (const q of platPolys) if (q.lay < 0) { const c = q.r.reduce((a, p) => [a[0] + p[0] / q.r.length, a[1] + p[1] / q.r.length], [0, 0]), n = nearest(c, P.poly); if (n.d < 15 && Math.abs(n.s - st.s) < 170) { const v = n.d + Math.abs(n.s - st.s) * 0.02 + (q.w.tags.layer === '-1' ? 1 : 0); if (!best || v < best.v) best = { v, q, n }; } }
    if (best) { const ss = best.q.r.map((p) => nearest(p, P.poly).s); st.s0 = Math.min(...ss); st.s1 = Math.max(...ss); st.side = Math.sign(best.n.side); } else { st.s0 = st.s - 76; st.s1 = st.s + 76; st.guess = true; }
    if (st.s1 - st.s0 < 142) { const c = (st.s0 + st.s1) / 2; st.s0 = c - 74; st.s1 = c + 74; }
    st.s = Math.min(P.len - 2, st.s1 - 4);
  } else {
    const c = nearest([0, 0], [[0, 0], [1, 0]]) && P.poly; let at = 0, s = 0; for (; at < c.length - 1 && s < st.s; at++) s += dist(c[at], c[at + 1]);
    const q = c[at]; st.isl = platPolys.some((k) => k.r.some((p) => dist(p, q) < 14)) ? 1 : 0; st.side = 1; // TTC surface vehicles board on the right
    st.s = Math.max(16, Math.min(P.len - 1, st.s + 2)); if (q[2] < -3) { st.ug = 1; }
  }
}
for (const P of paths) if (P.mode === 'subway') log(`  Line ${P.line} dir ${P.dir}:`, P.stops.map((s) => `${s.name}${s.guess ? '(?)' : ''}[${s.side > 0 ? 'R' : 'L'}]`).join(' > '));
const surfacePlat = platPolys.filter((q) => q.lay >= 0 && within(q.r[0], 0) && !q.w.tags.tunnel).map((q) => { const cl = q.w.nodes[0] === q.w.nodes[q.w.nodes.length - 1]; return [cl ? 1 : 0, flat(cl ? q.r.slice(0, -1) : q.r)]; });

// Signals met by each track segment / bus path: [signal, stop-line s, phase]
function sigOn(poly, r0) {
  const out = [];
  signals.forEach((sg, i) => { const n = nearest(sg.c, poly); if (n.d < 16 && (poly[n.i][2] ?? 0) > -0.5) { const s = n.s - r0; if (s > 2) out.push([i, dm(s), phaseOf(...n.dir)]); } });
  return out.sort((a, b) => a[1] - b[1]);
}
const onRoute = new Set(paths.flatMap((P) => P.segs ?? []));
save('city.json', { origin: ORIGIN, bounds: [X0, Z0, X1, Z1].map((v) => +v.toFixed(1)), buildings });
const HEROES = { fcp: 27767627, scotia: 141694075, tdbank: 141693728, ccw: 27767628, rbps: 27767625, rbpn: 27767624, tdct: 340689683, baywell: 340695625, royalyork: 31728160, union: 14744491, arena: 19882585, harbourcastle: 168876332, tiptop: 22952571, oise: 10725629, massey: 62004062, mirvish: 127288088, tiff: 150431484, alex: 61429981, pow: 61429973, hhof: 62255416, market: 24626769, ago: 141693334, rom: 4942687, qqt: 34615193, mlg: 20060888, sheraton: 367653677, chelsea: 27778414, cbc: 7969162, aura: 261802899, tenor: 366547307, atrium: 27778593, eaton: 4321312, ripley: 197447638, metrohall: 96144517, roundhouse: 24008403, sunlife: 27767637, ey: 367347131, hilton: 27767640, manulife: 85613576, bay: 31728272, hbc: 150908270, sickkids: 24589772, sinai: 43809864, slc: 298926536, reflib: 28156063, dragoncity: 31727498, chinatown: 7975140, onebloor: 303709935, delta: 231284913, telus: 34320500, opera: 6694663, roythomson: 141694015, rth: 169777693, sharp: 27616814, powerplant: 35893777, enercare: 227711309, convention: 32023077, bata: 22372216, varsity: 8095834, much: 25822542, canadalife: 34121572, gates: 22952678, robarts: 7991747, queenspark: 15089986, oldcityhall: 3116, cityhall: 198500761, meridian: 42334918, gooderham: 300884214, reference: 28156063, osgoode: 37964, conhall: 330718925, stmichael: 43808581, stjames: 35154281, horseshoe: 0, onebloorw: 27991582, cadillac: 34545732, dundastower: 54777875, bmofield: 0, radisson: 35893795, ritz: 44076451, shangri: 25491342, rbcc: 44076453, bap: 25108215, tdterrace: 686163960, daniels: 8101762, uc: 8032167, casaloma: 0, collegepark: 305364537, silos: 21646938, gardens: 33405981 }, hero = {};
for (const [k, id] of Object.entries(HEROES)) { const w = wayById.get(id), r = w ? ring(w) : (() => { const q = rels.find((x) => x.id === id); return q ? relRings(q, 'outer')[0] : null; })(); if (!r || r.length < 3) { if (id) log(`  hero ${k} missing`); continue; } let top = 0; for (const b of buildings) { const c = [b[7][0] / 10, b[7][1] / 10], c2 = [(b[7][0] + b[7][4]) / 20, (b[7][1] + b[7][5]) / 20]; if (inside(c, r) || inside(c2, r)) top = Math.max(top, b[0]); } const q = area(r) < 0 ? r.slice().reverse() : r; hero[k] = { h: top, r: flat(simplify([...q, q[0]], 0.6).slice(0, -1)) }; }
save('ground.json', { zones, names, nodes: rNodes.map((n, i) => [dm(n.p[0]), dm(n.p[1]), dm(ny[i])]),
  edges: rEdges.map((e) => [e.a, e.b, e.c, dm(e.width), e.lanes, e.oneway ? 1 : 0, nameOf(e.name), flat(e.p)]),
  minor, lake: flat(lake), water, pools, plazas, jets, walls, decks, steps, furn, entrances, parks, trees, rails, places, signals: signals.map((s) => flat([s.c])), platforms: surfacePlat,
  lm: Object.fromEntries(Object.entries({ union: 14744491, eaton: 4321312, queenspark: 15089986, cityhall: 198500761, oise: 10725629, robarts: 7991747, rom: 4942687, arena: 19882585 }).map(([k, id]) => {
    const r = wayById.has(id) ? ring(wayById.get(id)) : relRings(rels.find((q) => q.id === id), 'outer')[0]; const top = Math.max(...buildings.filter((b) => inside([b[7][0] / 10, b[7][1] / 10], r) || dist([b[7][0] / 10, b[7][1] / 10], r[0]) < 1).map((b) => b[0]), 100); return [k, [...centroid(r).map(dm), top]]; })),
  hero,
  rogers: flat(rogers), cn: centroid(cn).map(dm) });
save('network.json', { feed: gtfs.feed,
  segs: segs.map((s, i) => ({ k: s.kind === 'subway' ? 1 : 0, x: s.next, r: onRoute.has(i) ? 1 : 0, p: s.p.flatMap((q) => [dm(q[0]), dm(q[1]), Math.round(q[2] * 100)]), f: s.f.every((v) => v === s.f[0]) ? s.f[0] : s.f, sg: s.kind === 'tram' ? sigOn(s.p, 13) : [] })),
  lines, paths: paths.map(({ poly, stops, ...P }) => ({ ...P, sg: P.mode === 'bus' ? sigOn(poly, 14) : undefined, stops: stops.map((s) => ({ n: s.name, s: +s.s.toFixed(1), side: s.side, ...(s.s0 !== undefined && { a: +s.s0.toFixed(1), b: +s.s1.toFixed(1) }), ...(s.isl && { isl: 1 }), ...(s.ug && { ug: 1 }) })) })) });
log('done');
