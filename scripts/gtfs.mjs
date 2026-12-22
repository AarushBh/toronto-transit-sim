// Minimal streaming GTFS reader: stop_times.txt is ~300 MB, so it is scanned chunk by chunk.
import fs from 'node:fs';
import { Unzip, UnzipInflate } from 'fflate';

function split(l) { // CSV line -> fields
  if (!l.includes('"')) return l.split(',');
  const o = []; let c = '', q = false;
  for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; }
  o.push(c); return o;
}
async function table(zip, name, onRow) {
  const dec = new TextDecoder(); let rest = '', head = null, err = null;
  const line = (l) => { if (l.endsWith('\r')) l = l.slice(0, -1); if (!l) return; const f = split(l); if (!head) { head = Object.fromEntries(f.map((k, i) => [k.replace(/^\ufeff/, '').trim(), i])); return; } onRow(f, head); };
  const u = new Unzip((f) => {
    if (f.name !== name) return;
    f.ondata = (e, d, fin) => { if (e) { err = e; return; } const s = rest + dec.decode(d, { stream: !fin }), a = s.split('\n'); rest = a.pop(); for (const l of a) line(l); if (fin && rest) line(rest); };
    f.start();
  });
  u.register(UnzipInflate);
  for await (const c of fs.createReadStream(zip, { highWaterMark: 1 << 20 })) u.push(c);
  u.push(new Uint8Array(0), true); if (err) throw err; if (!head) throw new Error(`${name} missing from GTFS zip`);
}
const sec = (t) => { const [h, m, s] = t.split(':'); return h * 3600 + m * 60 + +s; };

export async function readGtfs(zip, want, project, inMap, log) {
  const rid = new Map(), day = new Map(), shp = new Map(), trips = new Map(), stops = new Map(); let feed = '';
  await table(zip, 'routes.txt', (f, h) => { if (want.has(f[h.route_short_name])) rid.set(f[h.route_id], f[h.route_short_name]); });
  await table(zip, 'calendar.txt', (f, h) => { feed = `${f[h.start_date]}-${f[h.end_date]}`; const d = f[h.monday] === '1' && f[h.friday] === '1' ? 0 : f[h.saturday] === '1' ? 1 : f[h.sunday] === '1' ? 2 : -1; if (d >= 0) day.set(f[h.service_id], d); });
  await table(zip, 'trips.txt', (f, h) => {
    const r = rid.get(f[h.route_id]), d = day.get(f[h.service_id]); if (!r || d === undefined) return;
    const head = f[h.trip_headsign]; if (/Replacement Bus/i.test(head)) return; // streetcar routes only run streetcars here
    const t = { head: head.replace(/^.*?\btowards\s+/i, ''), dir: +f[h.direction_id], day: d, t: [] };
    trips.set(f[h.trip_id], t); const s = f[h.shape_id];
    (shp.get(s) ?? shp.set(s, { id: s, route: r, dir: t.dir, pts: [], trips: [] }).get(s)).trips.push(t);
  });
  await table(zip, 'shapes.txt', (f, h) => { const s = shp.get(f[h.shape_id]); if (s) s.pts.push([+f[h.shape_pt_sequence], ...project(+f[h.shape_pt_lat], +f[h.shape_pt_lon])]); });
  await table(zip, 'stops.txt', (f, h) => { const p = project(+f[h.stop_lat], +f[h.stop_lon]); if (inMap(p)) stops.set(f[h.stop_id], { p, name: f[h.stop_name] }); });
  log(`GTFS ${feed}: ${trips.size} trips, ${stops.size} stops in the map; scanning stop times...`);
  await table(zip, 'stop_times.txt', (f, h) => { const t = trips.get(f[h.trip_id]); if (t && stops.has(f[h.stop_id])) t.t.push([f[h.stop_id], sec(f[h.arrival_time]), sec(f[h.departure_time]), +f[h.stop_sequence]]); });
  for (const t of trips.values()) t.t.sort((a, b) => a[3] - b[3]);
  const shapes = [];
  for (const s of shp.values()) { // clip to the map plus a margin; keep the longest run inside
    s.pts.sort((a, b) => a[0] - b[0]); const p = s.pts.map((q) => [q[1], q[2]]), d = []; let best = [], cur = [];
    for (let i = 0; i < p.length; i++) { d.push(p[i]); const n = p[i + 1]; if (n) { const L = Math.hypot(n[0] - p[i][0], n[1] - p[i][1]), k = Math.floor(L / 30); for (let j = 1; j <= k; j++) d.push([p[i][0] + ((n[0] - p[i][0]) * j) / (k + 1), p[i][1] + ((n[1] - p[i][1]) * j) / (k + 1)]); } }
    for (const q of d) if (inMap(q)) cur.push(q); else { if (cur.length > best.length) best = cur; cur = []; }
    if (cur.length > best.length) best = cur;
    s.inStart = best[0] === d[0]; s.inEnd = best[best.length - 1] === d[d.length - 1]; s.pts = best; s.trips = s.trips.filter((t) => t.t.length > 1); if (best.length > 5 && s.trips.length) shapes.push(s);
  }
  return { feed, shapes, stops };
}
