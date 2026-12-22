// Low-poly TTC fleet, drawn with one InstancedMesh per car body. Doors slide in the vertex shader.
import * as THREE from 'three';
import { G, geom, lin, lit } from './materials.js';

// Local frame: +z forward, +y up, +x left of travel. y = 0 is the railhead / road.
class Body {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.idx = []; this.e = []; this.uv = []; }
  quad(a, b, c, d, col, o = {}) { // counter-clockwise from outside
    const k = this.pos.length / 3, u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => d[i] - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], L = Math.hypot(...n) || 1, c3 = typeof col === 'string' ? lin(col) : col;
    this.pos.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) { this.nor.push(n[0] / L, n[1] / L, n[2] / L); this.col.push(...c3); this.e.push(o.e ?? 0, o.dz ?? 0, o.ds ?? 0); } this.uv.push(...(o.uv ?? [0, 0, 1, 0, 1, 1, 0, 1])); this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  box(x, y, z, w, h, l, col, o) { // centre x/z, base y
    const X = w / 2, Z = l / 2, p = (i, j, k) => [x + i * X, y + (j + 1) * h / 2, z + k * Z];
    this.quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), col, o); this.quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), col, o); this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), col, o);
    this.quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), col, o); this.quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), col, o); this.quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), col, o);
  }
  side(s, z0, z1, y0, y1, x, col, o) { // panel on the left (s = 1) or right (s = -1) flank
    const X = x * s; s > 0 ? this.quad([X, y0, z1], [X, y0, z0], [X, y1, z0], [X, y1, z1], col, o) : this.quad([X, y0, z0], [X, y0, z1], [X, y1, z1], [X, y1, z0], col, o);
  }
  front(z, x0, x1, y0, y1, col, o, back) { back ? this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z].slice(), col, { ...o, flip: 1 }) : this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], col, o); }
  rear(z, x0, x1, y0, y1, col, o) { this.quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], col, o); }
  /** Body shell: cross-section [x, y, colour] from sill to roof centre, swept through sections [z, xScale, topScale]. */
  shell(prof, secs, ends = [0, 0]) {
    const top = Math.max(...prof.map((p) => p[1])), at = (p, s, m) => [p[0] * s[1] * m, p[1] > top * 0.6 ? p[1] * (1 - (1 - s[2]) * ((p[1] - top * 0.6) / (top * 0.4))) : p[1], s[0]];
    for (let k = 1; k < secs.length; k++) for (let i = 1; i < prof.length; i++) { const a = prof[i - 1], b = prof[i], s = secs[k - 1], t = secs[k], c = b[2]; this.quad(at(a, t, 1), at(a, s, 1), at(b, s, 1), at(b, t, 1), c); this.quad(at(a, s, -1), at(a, t, -1), at(b, t, -1), at(b, s, -1), c); }
    ends.forEach((c, q) => { if (!c) return; const s = secs[q ? 0 : secs.length - 1]; for (let i = 1; i < prof.length; i++) { const a = prof[i - 1], b = prof[i], A = at(a, s, 1), B = at(b, s, 1), C = at(b, s, -1), D = at(a, s, -1), cc = typeof c === 'string' ? c : b[2]; q ? this.quad(A, D, C, B, cc) : this.quad(D, A, B, C, cc); } });
  }
  door(s, z, w, y0, y1, x, col, glass) { // a pair of sliding leaves over a lit opening
    const l = w / 2; this.side(s, z - l, z + l, y0, y1, x + 0.004, '#d9d3c4', { e: 5 });
    for (const q of [-1, 1]) { const zc = z + (q * l) / 2, o = { dz: q * l * 0.96, ds: s }; this.side(s, zc - l / 2 + 0.01, zc + l / 2 - 0.01, y0, y1, x + 0.03, col, o); this.side(s, zc - l / 2 + 0.12, zc + l / 2 - 0.12, y0 + 0.75, y1 - 0.18, x + 0.036, '#1b242b', { ...o, e: glass ?? 3 }); }
  }
  windows(s, list, y0, y1, x) { for (const [a, b] of list) this.side(s, a, b, y0, y1, x, '#1b242b', { e: 3 }); }
  wheels(zs, x, r, col = '#2a2b2d') { for (const z of zs) for (const s of [-1, 1]) { const n = 10; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832, X = x * s; const p = (t, k) => [X * k, r + Math.sin(t) * r, z + Math.cos(t) * r]; s > 0 ? this.quad([X, r, z], p(b, 1), p(a, 1), [X, r, z], col) : this.quad([X, r, z], p(a, 1), p(b, 1), [X, r, z], col); this.quad(p(a, 1), p(b, 1), p(b, 0.75), p(a, 0.75), col); this.quad(p(b, 1), p(a, 1), p(a, 0.75), p(b, 0.75), col); } } }
  build() { const g = geom({ pos: this.pos, nor: this.nor, col: this.col, idx: this.idx, extra: { aE: [this.e, 3] } }); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); return g; }
}

const RED = '#c4161c', WHITE = '#e9e8e4', BLACK = '#17191b', STEEL = '#b9bec2';
const sign = (b, z, w, y0, y1, rear) => (rear ? b.rear(z, -w, w, y0, y1, '#000000', { e: 4 }) : b.front(z, -w, w, y0, y1, '#000000', { e: 4, uv: [1, 0, 0, 0, 0, 1, 1, 1].map((v, i) => (i % 2 ? v : 1 - v)) }));
function bogies(b, zs, col = '#2c2e30') { for (const z of zs) { b.box(0, 0.12, z, 2.1, 0.62, 2.5, col); b.wheels([z - 0.9, z + 0.9], 0.86, 0.42, '#3a3c3e'); } }

function subwayCar(kind, cab) { // Toronto Rocket (articulated, black mask) or T1 (aluminium, red stripe)
  const b = new Body(), tr = kind === 'tr', L = tr ? 22.9 : 22.7, h = L / 2, x = 1.55, skin = tr ? '#c3c7ca' : '#b4b8ba', st = tr ? RED : '#b21f24';
  const prof = [[1.46, 0.75, '#4a4d50'], [1.55, 1.0, skin], [1.55, 1.42, skin], [1.55, 1.56, st], [1.55, 2.95, skin], [1.42, 3.32, skin], [1.0, 3.56, '#9a9ea1'], [0, 3.64, '#8f9396']], end = cab ? h : h - (tr ? 0.05 : 0.35);
  b.shell(prof, cab ? [[-h + (tr ? 0.05 : 0.35), 1, 1], [h - (tr ? 1.5 : 0.4), 1, 1], [h, tr ? 0.9 : 0.97, tr ? 0.93 : 0.98]] : [[-end, 1, 1], [end, 1, 1]], [cab ? (tr ? BLACK : skin) : '#5a5d60', '#5a5d60']);
  for (const s of [-1, 1]) { const D = [-8.35, -2.8, 2.8, 8.35]; for (const z of D) b.door(s, z, 1.55, 1.06, 3.0, x, tr ? '#b2171d' : skin); b.windows(s, [[-7.2, -5.7], [-5.4, -3.9], [-1.6, 1.6], [3.9, 5.4], [5.7, 7.2]], 1.85, 2.78, x + 0.012); if (cab) b.side(s, 9.6, 10.25, 1.9, 2.75, x + 0.012, '#1b242b', { e: 6 }); if (!tr) b.side(s, -h + 0.35, h - 0.4, 0.98, 1.06, x + 0.014, '#8d9193'); }
  if (cab) { const z = h + 0.012, k = tr ? 0.9 : 0.97; b.front(z, -1.28 * k, 1.28 * k, 1.75, 2.78, '#10161a', { e: 6 }); sign(b, z + 0.004, 0.8, 2.86, 3.14); if (tr) { b.front(z, -1.36, 1.36, 0.98, 1.18, RED); } else { b.front(z, -0.42, 0.42, 1.08, 2.85, '#9fa4a6'); b.front(z + 0.004, -0.28, 0.28, 1.85, 2.7, '#10161a', { e: 6 }); b.front(z, -1.45, 1.45, 1.4, 1.56, st); } for (const s of [-1, 1]) { b.front(z + 0.006, s * 1.0 - 0.17, s * 1.0 + 0.17, 1.24, 1.42, '#ffffff', { e: 1 }); b.front(z + 0.006, s * 0.62 - 0.1, s * 0.62 + 0.1, 1.24, 1.4, '#ff2a20', { e: 2 }); } b.box(0, 0.55, h - 0.1, 0.5, 0.35, 0.7, '#2b2d2f'); }
  bogies(b, [-7.6, 7.6]); b.box(0, 0.45, 0, 2.3, 0.5, 6.5, '#33363a'); return { g: b.build(), L };
}
function flexity(kind) { // Flexity Outlook: cab module, door module, or centre module with pantograph
  const b = new Body(), L = kind === 'cab' ? 6.7 : kind === 'mid' ? 5.4 : 6.0, h = L / 2, x = 1.27, prof = [[1.18, 0.22, '#3a3c3e'], [1.27, 0.42, BLACK], [1.27, 1.1, RED], [1.27, 1.2, WHITE], [1.27, 2.72, WHITE], [1.27, 3.0, RED], [1.12, 3.32, RED], [0, 3.42, '#8f9294']];
  const g = 0.28; if (kind === 'cab') b.shell(prof, [[-h + g, 1, 1], [h - 1.9, 1, 1], [h - 0.7, 0.88, 0.97], [h, 0.68, 0.86]], [RED, '#333']); else b.shell(prof, [[-h + g, 1, 1], [h - g, 1, 1]], ['#333', '#333']);
  b.box(0, 0.4, -h, 2.25, 2.75, 0.6, '#2b2c2e'); // bellows
  for (const s of [-1, 1]) { const X = x + 0.012;
    if (kind === 'cab') { b.windows(s, s < 0 ? [[-2.9, -2.0], [-0.45, 1.2]] : [[-2.9, -1.2], [-1.0, 1.2]], 1.3, 2.62, X); if (s < 0) b.door(s, -1.2, 1.3, 0.34, 2.66, x, BLACK); b.quad(...(s > 0 ? [[1.13, 1.3, h - 0.72], [1.285, 1.3, h - 1.85], [1.285, 2.66, h - 1.85], [1.11, 2.62, h - 0.72]] : [[-1.285, 1.3, h - 1.85], [-1.13, 1.3, h - 0.72], [-1.11, 2.62, h - 0.72], [-1.285, 2.66, h - 1.85]]), '#10161a', { e: 6 }); }
    else if (kind === 'door') { b.windows(s, s < 0 ? [[-2.5, -0.95], [0.95, 2.5]] : [[-2.5, -0.1], [0.1, 2.5]], 1.3, 2.62, X); if (s < 0) b.door(s, 0, 1.6, 0.34, 2.66, x, BLACK); } else b.windows(s, [[-2.2, -0.1], [0.1, 2.2]], 1.3, 2.62, X); }
  if (kind === 'cab') { const z = h + 0.012; b.quad([-0.83, 1.28, z], [0.83, 1.28, z], [0.8, 2.52, z], [-0.8, 2.52, z], '#10161a', { e: 6 }); for (const s of [-1, 1]) b.quad(...(s > 0 ? [[0.86, 1.28, h + 0.01], [1.12, 1.28, h - 0.7], [1.1, 2.55, h - 0.7], [0.82, 2.5, h + 0.01]] : [[-1.12, 1.28, h - 0.7], [-0.86, 1.28, h + 0.01], [-0.82, 2.5, h + 0.01], [-1.1, 2.55, h - 0.7]]), '#10161a', { e: 6 }); sign(b, z + 0.004, 0.74, 2.58, 2.86); for (const s of [-1, 1]) { b.front(z, s * 0.62 - 0.16, s * 0.62 + 0.16, 0.78, 0.94, '#fff', { e: 1 }); b.front(z, s * 0.62 - 0.16, s * 0.62 + 0.16, 0.6, 0.7, '#f22', { e: 2 }); } bogies(b, [-0.4]); }
  if (kind === 'mid') { bogies(b, [0]); b.box(0, 3.4, 0, 1.5, 0.28, 3.2, '#77797b'); const c = '#3a3d40'; for (const s of [-1, 1]) { b.quad([s * 0.5 - 0.04, 3.7, -1.1], [s * 0.5 + 0.04, 3.7, -1.1], [s * 0.36 + 0.04, 4.45, 0.7], [s * 0.36 - 0.04, 4.45, 0.7], c); b.quad([s * 0.36 - 0.04, 4.45, 0.7], [s * 0.36 + 0.04, 4.45, 0.7], [s * 0.3 + 0.04, 5.0, -0.3], [s * 0.3 - 0.04, 5.0, -0.3], c); b.quad([s * 0.5 + 0.04, 3.7, -1.1], [s * 0.5 - 0.04, 3.7, -1.1], [s * 0.36 - 0.04, 4.45, 0.7], [s * 0.36 + 0.04, 4.45, 0.7], c); } b.box(0, 4.98, -0.3, 1.7, 0.05, 0.28, c); } else b.box(0, 3.38, 0, 1.7, 0.24, 2.6, '#9a9c9e');
  return { g: b.build(), L };
}
function bus() { // Nova LFS in the red and white TTC livery with the hybrid roof fairing
  const b = new Body(), L = 12.2, h = L / 2, x = 1.275, prof = [[1.2, 0.3, '#2b2d2f'], [1.275, 0.42, BLACK], [1.275, 1.05, RED], [1.275, 1.13, BLACK], [1.275, 2.55, WHITE], [1.275, 2.85, RED], [1.1, 3.05, WHITE], [0, 3.1, WHITE]];
  b.shell(prof, [[-h, 0.97, 0.97], [-h + 0.3, 1, 1], [h - 0.9, 1, 1], [h, 0.93, 0.95]], [RED, RED]); b.box(0, 3.05, -2.2, 1.9, 0.3, 4.6, WHITE); b.box(0, 3.05, 3, 1.5, 0.16, 1.6, '#c9c9c5');
  for (const s of [-1, 1]) { b.side(s, -h + 0.5, h - 0.9, 1.25, 2.5, x + 0.008, '#202428'); b.windows(s, s < 0 ? [[-5.4, -3.6], [-3.45, -1.55], [0.4, 1.9], [2.05, 3.6]] : [[-5.4, -3.6], [-3.45, -1.6], [-1.45, 0.4], [0.55, 2.4], [2.55, 4.1], [4.25, 5.1]], 1.33, 2.42, x + 0.014); }
  b.door(-1, 4.55, 1.2, 0.36, 2.5, x + 0.005, BLACK); b.door(-1, -0.6, 1.4, 0.36, 2.5, x + 0.005, BLACK);
  const z = h + 0.012; b.quad([-1.1, 1.08, z], [1.1, 1.08, z], [1.08, 2.45, z], [-1.08, 2.45, z], '#10161a', { e: 6 }); sign(b, z + 0.004, 1.0, 2.5, 2.84); b.front(z, -1.12, 1.12, 0.42, 0.62, BLACK); for (const s of [-1, 1]) b.front(z + 0.004, s * 0.85 - 0.2, s * 0.85 + 0.2, 0.7, 0.88, '#fff', { e: 1 });
  b.rear(-h - 0.012, -0.95, 0.95, 1.7, 2.45, '#1b242b', { e: 3 }); sign(b, -h - 0.014, 0.45, 2.52, 2.78, true); for (const s of [-1, 1]) b.rear(-h - 0.014, s * 1.02 - 0.1, s * 1.02 + 0.1, 0.8, 1.5, '#f22', { e: 2 });
  b.wheels([3.55, -2.75], 1.24, 0.48); return { g: b.build(), L };
}

/** Consists: each module gives its body, offset of its front from the nose, and whether it is turned around. */
export const TYPES = (() => {
  const subway = (n, L) => { const m = []; for (let i = 0; i < n; i++) m.push({ i, off: i * L, L }); return m; }, sd = (n, L) => { const d = []; for (let i = 0; i < n; i++) for (const z of [-8.35, -2.8, 2.8, 8.35]) d.push(i * L + L / 2 - z); return d; };
  const flex = [['flexCab', 6.7], ['flexDoor', 6.0], ['flexMid', 5.4], ['flexDoor', 6.0], ['flexCab', 6.7]]; let o = 0; const fm = flex.map(([body, L], i) => { const m = { body, off: o, L, flip: i === 4 }; o += L; return m; });
  return {
    tr: { mode: 'subway', name: 'Toronto Rocket', mods: subway(6, 22.9).map((m) => ({ ...m, body: m.i === 0 || m.i === 5 ? 'trCab' : 'trMid', flip: m.i === 5 })), len: 137.4, doors: sd(6, 22.9), cap: 1080, w: 1.55, floor: 1.06, eye: [-0.55, 2.3, -1.4], vmax: 22.2, acc: 1.15, brk: 1.35, half: 0.36 },
    t1: { mode: 'subway', name: 'T1', mods: subway(6, 22.7).map((m) => ({ ...m, body: m.i === 0 || m.i === 5 ? 't1Cab' : 't1Mid', flip: m.i === 5 })), len: 136.2, doors: sd(6, 22.7), cap: 1000, w: 1.55, floor: 1.06, eye: [-0.65, 2.3, -0.9], vmax: 22.2, acc: 1.05, brk: 1.3, half: 0.36 },
    flexity: { mode: 'tram', name: 'Flexity Outlook', mods: fm, len: o, doors: [4.55, 9.7, 21.1, 26.25], cap: 130, w: 1.27, floor: 0.34, eye: [0, 2.05, -1.2], vmax: 15.3, acc: 1.2, brk: 1.6, half: 0.4 },
    bus: { mode: 'bus', name: 'Nova LFS hybrid', mods: [{ body: 'bus', off: 0, L: 12.2 }], len: 12.2, doors: [1.55, 6.7], cap: 55, w: 1.28, floor: 0.36, eye: [0.45, 2.05, -0.95], vmax: 17, acc: 1.25, brk: 2.6, half: 0.3 },
  };
})();

export class Fleet {
  constructor(scene, paths) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 64 * paths.length; const x = cv.getContext('2d'); x.fillStyle = '#080706'; x.fillRect(0, 0, 1024, cv.height); x.textBaseline = 'middle'; x.fillStyle = '#ffb433';
    paths.forEach((p, i) => { const t = `${p.line}  ${p.head.replace(/ Station$/, '').replace('Vaughan Metropolitan Centre', 'Vaughan')}`.toUpperCase(); x.font = '700 50px "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif'; const w = x.measureText(t).width; x.save(); x.translate(512, i * 64 + 34); if (w > 990) x.scale(990 / w, 1); x.textAlign = 'center'; x.fillText(t, 0, 0); x.restore(); });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; const N = paths.length;
    const mat = lit({ vertexColors: true }, { key: 'fleet', noWeather: true, uniforms: { uSign: { value: tex }, uRows: { value: N } }, vPars: 'attribute vec3 aE;attribute vec4 iS;varying vec3 vE;varying vec4 vS;varying vec2 vU;', vMain: 'vE=aE;vS=iS;vU=uv;transformed.z+=aE.y*(aE.z>0.?iS.x:aE.z<0.?iS.y:0.);', fPars: 'varying vec3 vE;varying vec4 vS;varying vec2 vU;uniform sampler2D uSign;uniform float uRows;', fMain: `
      float e=floor(vE.x+.5); float lights=max(uNight,step(100.,vS.w)); float brake=step(.5,mod(vS.w,100.));
      vec3 V=normalize(cameraPosition-vWP);
      if(e==1.) glow+=vec3(1.,.97,.9)*(.55+2.2*lights)*step(-.5,vS.w); else if(e==2.) glow+=vec3(1.,.06,.04)*(.12+.55*lights+1.3*brake);
      else if(e==3.||e==6.){ vec3 R=reflect(-V,wn); float fr=.12+.6*pow(1.-max(dot(V,wn),0.),3.); glow+=mix(uHorizon,uZenith,clamp(R.y,0.,1.))*fr*(1.-.8*lights); if(e==3.) glow+=vec3(1.,.93,.80)*(.10+.62*lights)*(.86+.14*sin(vWP.y*9.)); }
      else if(e==4.){ vec3 t=texture2D(uSign,vec2(vU.x,1.-(vS.z+1.-vU.y)/uRows)).rgb; diffuseColor.rgb=vec3(.01); glow+=t*1.5; }
      else if(e==5.) glow+=vec3(1.,.95,.84)*(.22+.5*lights);` });
    const defs = { trCab: subwayCar('tr', true), trMid: subwayCar('tr', false), t1Cab: subwayCar('t1', true), t1Mid: subwayCar('t1', false), flexCab: flexity('cab'), flexDoor: flexity('door'), flexMid: flexity('mid'), bus: bus() }; this.m = {}; this.mat = mat;
    for (const [k, d] of Object.entries(defs)) { const cap = k.endsWith('Mid') && k[0] === 't' ? 200 : 110, im = new THREE.InstancedMesh(d.g, mat, cap); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); const s = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); s.setUsage(THREE.DynamicDrawUsage); d.g.setAttribute('iS', s); im.frustumCulled = false; im.castShadow = true; im.count = 0; im.cap = cap; scene.add(im); this.m[k] = im; }
    this.M = new THREE.Matrix4(); this.Z = new THREE.Vector3(); this.X = new THREE.Vector3(); this.Y = new THREE.Vector3(); this.P = new THREE.Vector3();
  }
  begin() { for (const k in this.m) this.m[k].count = 0; }
  add(body, x, y, z, fx, fy, fz, flip, doorL, doorR, sign, lights, brake) {
    const im = this.m[body]; if (im.count >= im.cap) return; if (flip) { fx = -fx; fy = -fy; fz = -fz; [doorL, doorR] = [doorR, doorL]; }
    this.Z.set(fx, fy, fz).normalize(); this.X.set(0, 1, 0).cross(this.Z).normalize(); this.Y.crossVectors(this.Z, this.X); this.M.makeBasis(this.X, this.Y, this.Z).setPosition(x, y, z);
    const i = im.count++; im.setMatrixAt(i, this.M); im.geometry.attributes.iS.setXYZW(i, doorL, doorR, sign, (lights ? 100 : 0) + (brake ? 1 : 0));
  }
  end() { for (const k in this.m) { const im = this.m[k]; im.visible = im.count > 0; im.instanceMatrix.needsUpdate = true; im.geometry.attributes.iS.needsUpdate = true; } }
}

/** Driver's cab interior, parented to the camera rig in cab view. */
export function buildCab(mode) {
  const b = new Body(), g = new THREE.Group(), D = '#26292c', D2 = '#34383c', W = mode === 'bus' ? 1.22 : mode === 'tram' ? 1.02 : 1.42;
  // origin is the driver's eye; +z looks out of the windscreen
  const zf = mode === 'tram' ? 1.25 : 1.35; b.box(0, -1.2, zf - 0.28, W * 2, 0.62, 0.62, D); b.quad([-W, -0.58, zf - 0.6], [W, -0.58, zf - 0.6], [W, -0.46, zf + 0.02], [-W, -0.46, zf + 0.02], D2); b.quad([W, -0.58, zf - 0.6], [-W, -0.58, zf - 0.6], [-W, -0.46, zf + 0.02], [W, -0.46, zf + 0.02], D2);
  for (const s of [-1, 1]) { b.box(s * (W + 0.02), -1.2, zf - 0.02, 0.13, 2.1, 0.12, D); b.box(s * (W + 0.05), -1.2, zf - 1.1, 0.06, 0.95, 2.1, D2); b.box(s * (W + 0.05), -1.2, zf - 1.3, 0.1, 2.1, 0.12, D); } b.box(0, 0.56, zf - 0.02, W * 2, 0.4, 0.12, D); b.box(0, 0.9, zf - 1, W * 2 + 0.2, 0.05, 2.2, '#4a4e52');
  if (mode === 'subway') b.box(-0.62, -0.5, zf, 0.09, 1.3, 0.08, D);
  const m = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true })); m.name = 'shell'; g.add(m);
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.25), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); scr.position.set(0, -0.4, zf - 0.2); scr.rotation.set(0.55, Math.PI, 0, 'YXZ'); g.add(scr);
  let wheel = null; if (mode === 'bus') { wheel = new THREE.Group(); const r = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.018, 8, 28), new THREE.MeshLambertMaterial({ color: '#111315' })); wheel.add(r); for (const a of [0, 2.1, 4.2]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.02), r.material); s.position.set(Math.sin(a) * 0.12, Math.cos(a) * 0.12, 0); s.rotation.z = -a; wheel.add(s); } const h = new THREE.Group(); h.add(wheel); h.position.set(0, -0.5, zf - 0.72); h.rotation.x = 0.95; g.add(h); scr.position.x = 0.0; scr.position.y = -0.36; scr.position.z = zf - 0.1; }
  const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.2, 8).translate(0, 0.1, 0), new THREE.MeshLambertMaterial({ color: '#c4161c' })); lever.position.set(mode === 'bus' ? -0.6 : 0.52, -0.56, zf - 0.42); g.add(lever);
  g.userData = { ctx: cv.getContext('2d'), tex: t, wheel, lever }; return g;
}
export { G };
