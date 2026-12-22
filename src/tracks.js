// Rails, catenary, tunnel bores, stations and portals, all generated from the track graph.
import * as THREE from 'three';
import { G, geom, HASH, lin, lit } from './materials.js';
import { buf, layer, mk, ORDER, strip } from './ground.js';
import { surfaceY } from './shared/terrain.js';

const HW = 2.45, TOPS = 4.7, TOPT = 5.15, CELL = 220;
// Tile accents, loosely after each station's real wall finish.
const TILE = { Union: '#c9b37a', King: '#7d9f86', Queen: '#3f6e9c', TMU: '#e0b94a', College: '#b9524a', Wellesley: '#9a5560', Bloor: '#5f7fa8', Yonge: '#5f7fa8', 'St Andrew': '#7d8f9f', Osgoode: '#6b4b3a', 'St Patrick': '#4f8f62', "Queen's Park": '#8a3f4a', Museum: '#b08a4e', 'St George': '#5a9b8d', Spadina: '#b7793e', Bay: '#5c79a0', Bathurst: '#8f5a50' };
export const shortName = (n) => n.replace(/\s*Station.*$/, '').replace(/\s+(North|South|East|West) Side.*$/, '').replace('Queens Quay/Ferry Docks', 'Queens Quay');

function hashGrid(net) { // underground track points, for clearing walls where bores meet
  const m = new Map(), k = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  for (const s of net.segs) for (let i = 0; i < s.n; i++) if (s.p[i * 3 + 1] < -0.05) for (const h of i < s.n - 1 ? [0, 0.5] : [0]) { const a = i * 3, x = s.p[a] + (h ? (s.p[a + 3] - s.p[a]) * h : 0), z = s.p[a + 2] + (h ? (s.p[a + 5] - s.p[a + 2]) * h : 0), q = k(x, z); (m.get(q) ?? m.set(q, []).get(q)).push([x, s.p[a + 1], z, s.i, i]); }
  return (x, y, z, r, seg, i) => { const a = Math.floor(x / 8), b = Math.floor(z / 8); for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const p of m.get(`${a + u},${b + v}`) ?? []) if ((p[3] !== seg || Math.abs(p[4] - i) > 6) && Math.abs(p[1] - y) < 2.6 && Math.hypot(p[0] - x, p[2] - z) < r) return true; return false; };
}

export function tunnelMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { ...G }, vertexShader: 'attribute vec4 aT;attribute vec3 color;varying vec4 vT;varying vec3 c;varying vec3 wp;varying vec3 n;void main(){vT=aT;c=color;wp=position;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    // aT: across (m), along (m), kind, tunnel(0)/station(1)/open cut(2). kinds: 0 trackbed 1 wall 2 ceiling 3 platform 4 platform face 5 rail
    fragmentShader: `uniform vec3 uHead,uHeadDir,uHorizon;uniform float uHeadOn,uNight;varying vec4 vT;varying vec3 c;varying vec3 wp;varying vec3 n;${HASH}
    void main(){ float k=floor(vT.z+.5),st=floor(vT.w+.5); vec2 u=vT.xy; vec3 col=c; float w=max(fwidth(u.x),fwidth(u.y)),far=smoothstep(.12,.7,w); vec3 em=vec3(0.);
      if(k<.5){ float sl=smoothstep(.12,.16,abs(fract(u.y/.75)-.5)); col*=mix(mix(1.35,.7,sl),.95,far)*step(abs(u.x),1.35)+ (1.-step(abs(u.x),1.35))*.8; }
      else if(k<1.5){ if(st>.5&&st<1.5){ vec2 t=abs(fract(u/vec2(.6,.3))-.5); float g=step(.47,t.x)+step(.44,t.y); vec3 tile=u.y<0.?c:mix(vec3(.80,.79,.74),c,step(2.75,u.x)*step(u.x,3.35)); tile=mix(tile,c*.75,step(u.x,.35)); col=tile*(1.-.16*min(g,1.)*(1.-far))*(.94+.1*h21(floor(u/vec2(.6,.3)))*(1.-far)); }
        else { float rb=step(.46,abs(fract(u.y/1.5)-.5)); col*=(1.-.28*rb*(1.-far))*(.9+.16*h21(floor(u*vec2(.8,.7)))); float cb=smoothstep(.05,.03,abs(u.x-1.9))+smoothstep(.05,.03,abs(u.x-2.15))+smoothstep(.06,.04,abs(u.x-.9)); col=mix(col,vec3(.05),clamp(cb,0.,1.)*(1.-far)*step(st,.5)); } }
      else if(k<2.5){ col*=.8; }
      else if(k<3.5){ vec2 t=abs(fract(u/.6)-.5); col*=1.-.10*step(.47,max(t.x,t.y))*(1.-far); col=mix(col,vec3(.86,.68,.12),step(u.x,.62)*step(.06,u.x)); }
      // light: ceiling fittings every 12 m in running tunnel, continuous strips in stations, plus the train's headlight
      float lp=abs(fract(u.y/12.)-.5)*12.; float pool=st>.5&&st<1.5?1.05:.13+.75*exp(-lp*lp*.09);
      if(k>1.5&&k<2.5){ if(st>.5&&st<1.5){ float a=abs(fract((u.x+.6)/3.2)-.5)*3.2; em+=vec3(1.,.97,.88)*smoothstep(.16,.12,a)*1.1*step(.06,fract(u.y/3.)); } }
      if(k>.5&&k<1.5&&st<.5&&abs(u.x-3.6)<.12&&lp<.5) em+=vec3(1.,.9,.7)*1.6;
      if(st>1.5) pool=mix(.95,.32,uNight);
      vec3 d=wp-uHead; float L=length(d); float hd=uHeadOn*smoothstep(.72,.97,dot(d/L,uHeadDir))*exp(-L*.02)*1.25*(st>1.5?uNight:1.);
      float shade=k>.5&&k<1.5?.86:k>1.5&&k<2.5?.62:1.; vec3 lc=st>.5?vec3(1.,.985,.94):vec3(1.,.90,.72);
      vec3 o=col*(pool*lc*shade+hd*vec3(1.,.96,.86))+em; float vd=length(cameraPosition-wp); o=mix(o,vec3(.018,.022,.03),smoothstep(140.,620.,vd)); gl_FragColor=vec4(o,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
}

export function buildTracks(net, roadHalf) {
  const under = new THREE.Group(), surf = new THREE.Group(); under.name = 'tunnels'; surf.name = 'tracks';
  const hit = hashGrid(net), chunks = new Map(), conc = lin('#8d8a84'), bed = lin('#6d6962'), steel = lin('#b9bcc0');
  const get = (x, z) => { const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; return chunks.get(k) ?? chunks.set(k, { pos: [], nor: [], col: [], idx: [], t: [] }).get(k); };
  const quad = (a, b, c, d, col, ta, tb, tc, td, kind, st) => { // a,b,c,d counter-clockwise as seen by the viewer
    const B = get(a[0], a[2]), k = B.pos.length / 3; B.pos.push(...a, ...b, ...c, ...d); const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1;
    for (const t of [ta, tb, tc, td]) { B.nor.push(nx / L, ny / L, nz / L); B.col.push(...col); B.t.push(t[0], t[1], kind, st); } B.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  // ---- which stretches of each segment are stations
  const stn = new Map(), signs = [], platforms = [];
  for (const P of net.paths) if (P.mode !== 'bus') for (const s of P.stops) {
    if (P.mode === 'tram' && !s.ug) continue; const a = s.a ?? s.s - 34, b = s.b ?? s.s + 3, name = shortName(s.n), col = lin(TILE[name] ?? '#7f8f96'), key = `${Math.round(P.chain.point((a + b) / 2, {}).x / 6)},${Math.round(P.chain.point((a + b) / 2, {}).z / 6)},${s.side}`;
    for (let h = 0; h < P.chain.segs.length; h++) { const sg = P.chain.segs[h], o = P.chain.at[h]; if (o + sg.len < a || o > b) continue; const l = stn.get(sg) ?? stn.set(sg, []).get(sg); if (!l.some((q) => q.name === name)) l.push({ a: a - o, b: b - o, side: s.side, col, name, sub: P.mode === 'subway' }); }
    if (!platforms.some((q) => q.key === key)) platforms.push({ key, P, s, a, b, name, col });
  }
  const R = (p, l, y) => [p.x - p.dz * l, p.y + y, p.z + p.dx * l]; // l > 0 is right of travel
  const lids = buf(), rails = { pos: [], nor: [], col: [], idx: [] }; const railBox = (A, B, l) => { const w = 0.05, h = 0.0; const q = (a, b, c, d, n) => { const k = rails.pos.length / 3; rails.pos.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) { rails.nor.push(...n); rails.col.push(...steel); } rails.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }; q(R(A, l - w, h), R(A, l + w, h), R(B, l + w, h), R(B, l - w, h), [0, 1, 0]); q(R(A, l + w, h), R(A, l + w, -0.16), R(B, l + w, -0.16), R(B, l + w, h), [-A.dz, 0, A.dx]); q(R(B, l - w, h), R(B, l - w, -0.16), R(A, l - w, -0.16), R(A, l - w, h), [A.dz, 0, -A.dx]); };
  const spacing = (p, side, seg, i) => { for (let l = 3; l < 24; l += 0.5) { const q = R(p, l * side, 0); if (hit(q[0], q[1], q[2], 0.9, seg, i)) return l; } return 99; };
  const pillars = [], dist0 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  for (const sg of net.segs) {
    const L = stn.get(sg) ?? []; if (sg.sub && !sg.used && !sg.x.length) continue;
    const cuts = new Set(sg.cum); for (const q of L) for (const v of [q.a, q.b]) if (v > 0 && v < sg.len) cuts.add(v); const cs = [...cuts].sort((a, b) => a - b);
    for (let k = 0; k < cs.length - 1; k++) {
      const s0 = cs[k], s1 = cs[k + 1]; if (s1 - s0 < 0.02) continue; const A = sg.at(s0, {}), B = sg.at(s1, {}), m = (s0 + s1) / 2, M = sg.at(m, {}); if (A.y > -0.02 && B.y > -0.02) continue; const i = M.k, tun = sg.f[i] === 1 && sg.f[Math.min(sg.n - 1, i + 1)] === 1, H = sg.sub ? TOPS : TOPT;
      // shared edge directions so consecutive quads meet without gaps
      const e0 = sg.at(Math.max(0, s0 - 0.6), {}), e1 = sg.at(Math.min(sg.len, s1 + 0.6), {}); const nm = (p, q) => { const x = p.dx + q.dx, z = p.dz + q.dz, l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; }; const na = nm(e0, M), nb = nm(M, e1); A.dx = na.x; A.dz = na.z; B.dx = nb.x; B.dz = nb.z;
      const u0 = s0 + sg.i * 13, u1 = s1 + sg.i * 13, q = L.find((v) => m > v.a && m < v.b), kindSt = tun ? 0 : 2, F = -0.18;
      quad(R(A, -HW, F), R(A, HW, F), R(B, HW, F), R(B, -HW, F), bed, [-HW, u0], [HW, u0], [HW, u1], [-HW, u1], 0, q ? 1 : kindSt); for (const l of [-0.7475, 0.7475]) railBox(A, B, l);
      if (!tun) { // open cut: retaining walls up to a parapet, and a stencil lid that opens the street
        const k0 = lids.pos.length / 3; lids.pos.push(...[R(A, -HW, 0), R(A, HW, 0), R(B, HW, 0), R(B, -HW, 0)].flatMap((v) => [v[0], 0.0, v[2]])); lids.nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0); lids.idx.push(k0, k0 + 1, k0 + 2, k0, k0 + 2, k0 + 3); }
      const ce = tun ? null : 0.85;
      for (const side of [1, -1]) {
        const c = R(M, HW * side, 0); if (q && side === q.side) { // platform side
          const gap = spacing(M, side, sg.i, i), centre = gap < 14, W = centre ? gap / 2 : 1.55 + 4.4, ph = q.sub ? 1.02 : 0.28, e = 1.6 * side, w = W * side, t = (l) => Math.abs(l) - 1.6; const up = (a, b, c2, d, ...r) => (side > 0 ? quad(a, b, c2, d, ...r) : quad(d, c2, b, a, r[0], r[4], r[3], r[2], r[1], r[5], r[6]));
          up(R(A, e, ph), R(A, w, ph), R(B, w, ph), R(B, e, ph), lin('#a9a49a'), [0, u0], [t(w), u0], [t(w), u1], [0, u1], 3, 1); up(R(A, e, F), R(A, e, ph), R(B, e, ph), R(B, e, F), lin('#75726c'), [0, u0], [1.2, u0], [1.2, u1], [0, u1], 4, 1);
          up(R(B, HW * side, H), R(B, w, H), R(A, w, H), R(A, HW * side, H), conc, [0, u1], [t(w), u1], [t(w), u0], [0, u0], 2, 1);
          if (!centre) up(R(A, w, ph), R(A, w, H), R(B, w, H), R(B, w, ph), q.col, [0, u0], [H - ph, u0], [H - ph, u1], [0, u1], 1, 1);
          for (const [lim, P, dir] of [[q.a, A, 1], [q.b, B, -1]]) if (Math.abs((dir > 0 ? s0 : s1) - lim) < 0.03) { const a = R(P, 1.62 * side, F), b = R(P, w, F), c2 = R(P, w, H), d = R(P, 1.62 * side, H), a2 = R(P, HW * side, ph), T = [[0, 0], [t(w), 0], [t(w), H], [0, H]].map(([x, y]) => [y, x]); (dir * side < 0 ? quad(a, b, c2, d, conc, ...T, 1, 1) : quad(b, a, d, c2, conc, T[1], T[0], T[3], T[2], 1, 1)); }
          if (centre && Math.floor(s0 / 9) !== Math.floor(s1 / 9)) pillars.push([...R(M, w, 0), Math.atan2(M.dx, M.dz), H, q.col, ph]); continue;
        }
        if (hit(c[0], c[1], c[2], HW - 0.08, sg.i, i)) { if (tun && !q && side > 0 && Math.floor(s0 / 6) !== Math.floor(s1 / 6)) { const g = spacing(M, 1, sg.i, i); if (g > 3.6 && g < 6) pillars.push([...R(M, g / 2, 0), Math.atan2(M.dx, M.dz), H, conc, F]); } continue; }
        const y0 = F, yA = tun ? H : ce - A.y, yB = tun ? H : ce - B.y, a = R(A, HW * side, y0), b = R(B, HW * side, y0), c2 = R(B, HW * side, yB), d = R(A, HW * side, yA), col = q ? q.col : tun ? conc : lin('#a9a59b'), T = [[y0 + 0.18, u0], [y0 + 0.18, u1], [yB, u1], [yA, u0]];
        side > 0 ? quad(a, d, c2, b, col, T[0], T[3], T[2], T[1], 1, q ? 1 : kindSt) : quad(b, c2, d, a, col, T[1], T[2], T[3], T[0], 1, q ? 1 : kindSt);
        if (!tun) { const o = 0.3 * side, a1 = R(A, HW * side + o, yA), b1 = R(B, HW * side + o, yB), a0 = R(A, HW * side + o, -A.y), b0 = R(B, HW * side + o, -B.y), T0 = [[1, u0], [1, u1], [0, u1], [0, u0]]; side > 0 ? (quad(a0, b0, b1, a1, col, ...T0, 1, 2), quad(d, a1, b1, c2, col, ...T0, 1, 2)) : (quad(b0, a0, a1, b1, col, ...T0, 1, 2), quad(c2, b1, a1, d, col, ...T0, 1, 2)); }
      }
      if (tun) quad(R(B, -HW, H), R(B, HW, H), R(A, HW, H), R(A, -HW, H), conc, [-HW, u1], [HW, u1], [HW, u0], [-HW, u0], 2, q ? 1 : 0);
      if (!tun && sg.f[Math.min(sg.n - 1, i + 1)] !== sg.f[i]) portalFace(sg.f[i] ? A : B, H); else {
        if (!tun && i === 0 && A.y < -5) portalFace(A, H); if (!tun && s1 >= sg.len - 0.01 && B.y < -5) portalFace(B, H); }
    }
  }
  function portalFace(P, H) { const y0 = H, y1 = 0.95 - P.y, a = R(P, -HW - 0.3, y0), b = R(P, HW + 0.3, y0), c = R(P, HW + 0.3, y1), d = R(P, -HW - 0.3, y1), col = lin('#b3aea3'), T = [[1, 0], [1, 5], [0, 5], [0, 0]]; quad(a, b, c, d, col, ...T, 1, 2); quad(b, a, d, c, col, ...T, 1, 2); }
  const tm = tunnelMaterial(); for (const B of chunks.values()) { const m = new THREE.Mesh(geom({ pos: B.pos, nor: B.nor, col: B.col, idx: B.idx, extra: { aT: [B.t, 4] } }), tm); m.matrixAutoUpdate = false; m.geometry.computeBoundingSphere(); under.add(m); }
  { const g = geom(rails), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#8f9398' })); under.add(m); }
  { const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 1, 0.42), new THREE.MeshBasicMaterial(), pillars.length || 1), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), C = new THREE.Color(); pillars.forEach(([x, y, z, r, H, c, f], i) => { im.setMatrixAt(i, M.compose(new THREE.Vector3(x, y + (H + f) / 2, z), Q.setFromAxisAngle(U, r), new THREE.Vector3(1, H - f, 1))); im.setColorAt(i, C.setRGB(c[0] * 0.62, c[1] * 0.62, c[2] * 0.62)); }); im.frustumCulled = false; under.add(im); }
  // ---- station name signs
  { const names = [...new Set(platforms.map((p) => p.name))], cv = document.createElement('canvas'); cv.width = 1024; cv.height = 96 * names.length; const x = cv.getContext('2d'); names.forEach((n, i) => { x.fillStyle = '#16181b'; x.fillRect(0, i * 96, 1024, 96); x.fillStyle = '#c8102e'; x.fillRect(0, i * 96, 1024, 8); x.fillStyle = '#fff'; x.font = '600 62px Futura, "Century Gothic", "Avenir Next", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n.toUpperCase(), 512, i * 96 + 54); });
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const B = { pos: [], idx: [], uv: [] };
    for (const p of platforms) { const vi = names.indexOf(p.name), v1 = 1 - vi / names.length, v0 = 1 - (vi + 1) / names.length; for (let s = p.a + 14; s < p.b - 6; s += 24) { const q = p.P.chain.point(s, {}); if (q.y > -3) continue; const opp = -HW * p.s.side * 0.985, h = 2.5; const put = (l, face, w = 3.4, hh = 0.32, y = h) => { const o = R(q, l, y), k = B.pos.length / 3; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.pos.push(o[0] + q.dx * a * (w / 2) * face, o[1] + b * hh, o[2] + q.dz * a * (w / 2) * face); B.uv.push(0, v0, 1, v0, 1, v1, 0, v1); B.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
      put(opp, opp > 0 ? -1 : 1); put(3.9 * p.s.side, p.s.side, 3.0, 0.28, 3.3); put(3.9 * p.s.side - 0.02 * p.s.side, -p.s.side, 3.0, 0.28, 3.3); } }
    const g = geom({ pos: B.pos, idx: B.idx }); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2)); under.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, toneMapped: false }))); }
  // ---- street-level streetcar track: concrete bed, rails, overhead wire and poles
  { const bedB = buf(), rl = buf(), wire = [], poles = [], cb = lin('#8c8b87'), rc = lin('#5b5f64');
    for (const s of net.segs) if (!s.sub) { let run = []; const flush = () => { if (run.length > 1) { strip(bedB, run, 1.35, (x, z) => surfaceY(x, z), cb); for (const o of [-0.7475, 0.7475]) { const q = run.map((c, i) => { const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [c[0] - ((b[1] - a[1]) / L) * o, c[1] + ((b[0] - a[0]) / L) * o]; }); strip(rl, q, 0.055, (x, z) => surfaceY(x, z), rc); } } run = []; };
      for (let k = 0; k < s.n; k++) { const y = s.p[k * 3 + 1]; if (y > -0.05) run.push([s.p[k * 3], s.p[k * 3 + 2]]); else flush(); } flush();
      for (let k = 1; k < s.n; k++) { const a = k * 3, h = (j) => s.p[j + 1] + (s.f[j / 3] ? 5.0 : Math.min(5.7, 5.0 + Math.max(0, 0.7 + Math.min(0, s.p[j + 1]) * 0.2))); wire.push(s.p[a - 3], h(a - 3), s.p[a - 1], s.p[a], h(a), s.p[a + 2]); }
      for (let d = 12; d < s.len && s.len > 40; d += 38) { const q = s.at(d, {}); if (q.y < -0.05) continue; const off = roadHalf(q.x, q.z, q); poles.push([...R(q, off, 0), Math.atan2(q.dz, -q.dx), off]); wire.push(...R(q, off, 6.5), ...R(q, 0, 5.75)); } }
    surf.add(layer(mk(bedB, lit({ vertexColors: true }, { key: 'bed' })), ORDER.bed), layer(mk(rl, lit({ vertexColors: true }, { key: 'rl', noWeather: true, fMain: 'glow+=uHorizon*.12*(1.-.6*uNight);' })), ORDER.rail));
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); const wm = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#23272b', transparent: true, opacity: 0.75 })); wm.name = 'wire'; surf.add(wm);
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.13, 7, 6).translate(0, 3.5, 0), lit({ color: '#6b7074' }), poles.length), M = new THREE.Matrix4(); poles.forEach(([x, y, z, r], i) => im.setMatrixAt(i, M.makeRotationY(r).setPosition(x, y, z))); im.frustumCulled = false; surf.add(im); }
  // stencil lids are drawn before the ground
  const lid = new THREE.Mesh(geom(lids), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp })); lid.renderOrder = ORDER.lid; lid.frustumCulled = false; surf.add(lid);
  under.userData.platforms = platforms; return { under, surf, platforms };
}
