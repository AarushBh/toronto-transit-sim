// Riders: simple instanced figures who wait at stops, board through open doors and walk away.
import * as THREE from 'three';
import { geom, lin, lit, rnd } from './materials.js';
import { surfaceY } from './shared/terrain.js';

const o = {}, MAX = 700;
export class People {
  constructor(scene, net) {
    this.net = net; this.stops = net.paths.flatMap((p) => p.stops); for (const s of this.stops) { const q = s.path.chain.point(s.s, {}); s.x = q.x; s.y = q.y; s.z = q.z; }
    const B = { pos: [], nor: [], col: [], idx: [] }, add = (g, c) => { if (g.index) g = g.toNonIndexed(); g.computeVertexNormals(); const k = B.pos.length / 3, n = g.attributes.position.count; B.pos.push(...g.attributes.position.array); B.nor.push(...g.attributes.normal.array); for (let i = 0; i < n; i++) { B.col.push(...lin(c)); B.idx.push(k + i); } };
    add(new THREE.BoxGeometry(0.15, 0.82, 0.18).translate(-0.1, 0.41, 0), '#5b6170'); add(new THREE.BoxGeometry(0.15, 0.82, 0.18).translate(0.1, 0.41, 0), '#5b6170'); add(new THREE.CylinderGeometry(0.17, 0.23, 0.66, 7).scale(1.12, 1, 0.75).translate(0, 1.13, 0), '#ffffff'); add(new THREE.IcosahedronGeometry(0.135, 1).translate(0, 1.6, 0), '#c99a78');
    this.im = new THREE.InstancedMesh(geom(B), lit({ vertexColors: true }, { key: 'ppl', noWeather: true }), MAX); this.im.frustumCulled = false; this.im.castShadow = true; this.im.count = 0; const C = new THREE.Color(); for (let i = 0; i < MAX; i++) this.im.setColorAt(i, C.setHSL(rnd(i), 0.12 + 0.5 * rnd(i + 9), 0.2 + 0.5 * rnd(i + 5))); scene.add(this.im); this.move = []; this.M = new THREE.Matrix4(); this.scale = 1;
  }
  spot(s, i, out) { // where rider i waits at stop s
    const p = s.path, sub = p.mode === 'subway', r1 = rnd(i * 3.3 + s.s), r2 = rnd(i * 7.7 + s.s * 2), d = sub ? s.a + 6 + r1 * (s.b - s.a - 12) : s.s - 2 - r1 * (p.mode === 'bus' ? 9 : 26); p.chain.point(d, o); const lat = (sub ? 2.7 + r2 * 1.5 : s.ug ? 2.4 + r2 * 2.2 : p.mode === 'bus' ? 3 + r2 * 1.4 : s.isl ? 2.1 + r2 * 0.9 : 5 + r2 * 1.6) * s.side; out.x = o.x - o.dz * lat; out.z = o.z + o.dx * lat; out.y = o.y + (sub ? 1.02 : s.ug ? 0.28 : s.isl ? 0.2 : 0); out.h = Math.atan2(o.dz * s.side, -o.dx * s.side) + (r2 - 0.5); return out;
  }
  exchange({ v, st, on, off }, cam) { // animate a handful near the camera
    if (Math.hypot(st.x - cam.x, st.z - cam.z) > 260) return; const D = v.type.doors, n = Math.min(26, on), m = Math.min(22, off), side = v.doorWant || st.side; const door = (k, lat, out) => { v.point(v.d - D[k % D.length], o); out.x = o.x - o.dz * lat * side; out.z = o.z + o.dx * lat * side; return out; }; const y = this.spot(st, 0, {}).y;
    for (let i = 0; i < n; i++) { const a = this.spot(st, i, {}); let best = 0, bd = 1e9; D.forEach((_, k) => { const q = door(k, v.type.w, {}), d = Math.hypot(q.x - a.x, q.z - a.z); if (d < bd) { bd = d; best = k; } }); this.move.push({ a, b: door(best, v.type.w - 0.5, {}), y, t: -1.4 - rnd(i) * 4, T: Math.max(1.4, bd / 1.6), id: i, in: true }); }
    for (let i = 0; i < m; i++) { const a = door(i, v.type.w - 0.5, {}), b = door(i, v.type.w + (st.path.mode === 'subway' ? 1.5 + rnd(i + 2) * 1.2 : 2 + rnd(i + 2) * 1.5), {}), l = (rnd(i * 5) - 0.5) * 14; b.x += o.dx * l; b.z += o.dz * l; this.move.push({ a, b, y, t: -1.2 - rnd(i + 40) * 3, T: 2 + Math.abs(l) / 1.3, id: 300 + i, in: false }); }
  }
  update(dt, cam, under, time) {
    let n = 0; const put = (x, y, z, h, id, bob) => { if (n >= MAX) return; const s = 0.92 + rnd(id) * 0.16; this.M.makeRotationY(h).scale(_s.set(s, s, s)).setPosition(x, y + (bob ? Math.abs(Math.sin(bob)) * 0.05 : 0), z); this.im.setMatrixAt(n++, this.M); };
    for (const s of this.stops) { const dx = s.x - cam.x, dz = s.z - cam.z; if (dx * dx + dz * dz > 52000 || (s.y < -2) !== under) continue; const w = Math.min(Math.floor(s.wait * this.scale), 46), q = {}; for (let i = 0; i < w; i++) { this.spot(s, i, q); put(q.x, q.y, q.z, q.h, i + s.k * 50); } }
    this.move = this.move.filter((m) => { m.t += dt; if (m.t > m.T) return false; const k = Math.max(0, m.t / m.T), x = m.a.x + (m.b.x - m.a.x) * k, z = m.a.z + (m.b.z - m.a.z) * k; if (m.t > 0 || m.in) put(x, m.y || surfaceY(x, z), z, m.t > 0 ? Math.atan2(m.b.x - m.a.x, m.b.z - m.a.z) : m.a.h ?? 0, m.id, m.t > 0 ? m.t * 9 : 0); return true; });
    this.im.count = n; this.im.instanceMatrix.needsUpdate = true;
  }
}
const _s = new THREE.Vector3();
