// Terrain, streets, parks, lake, trees, the Gardiner and the rail corridor.
import * as THREE from 'three';
import { G, geom, lin, lit, rnd } from './materials.js';
import { groundY, inZone, railY, surfaceY } from './shared/terrain.js';

export const ORDER = { sky: -120, lid: -100, base: -90, park: -80, water: -78, over: -76, walk: -70, road: -60, bed: -52, rail: -50, pool: -40 };
/** Flat layers sit exactly on the terrain; polygon offset plus draw order keeps them stable at any distance. */
export function layer(mesh, order) {
  const m = mesh.material; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -8; m.depthWrite = false;
  notInHole(m); mesh.renderOrder = order; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; return mesh;
}
/** Open-cut tunnel ramps mark the stencil first; every ground layer then skips those pixels. */
export function notInHole(m) { m.stencilWrite = true; m.stencilFunc = THREE.NotEqualStencilFunc; m.stencilRef = 1; m.stencilZPass = m.stencilFail = m.stencilZFail = THREE.KeepStencilOp; }

const P2 = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i] / 10, a[i + 1] / 10]); return o; };
function dense(p, step = 7) { // add points only where the terrain is not flat
  const o = [p[0]]; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > step && (inZone(...a, 40) || inZone(...b, 40) || inZone((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 40))) { const n = Math.ceil(L / step); for (let k = 1; k < n; k++) o.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); } o.push(b); } return o;
}
const buf = () => ({ pos: [], nor: [], col: [], idx: [], a: [] });
/** Mitred strip along a polyline; cb(k, side, along) supplies per-vertex extras. */
function strip(B, p, hw, y, col, extra) {
  const n = p.length, k0 = B.pos.length / 3; let s = 0;
  for (let i = 0; i < n; i++) {
    const a = p[Math.max(0, i - 1)], c = p[Math.min(n - 1, i + 1)], b = p[i]; if (i) s += Math.hypot(b[0] - a[0], b[1] - a[1]);
    let d1 = [b[0] - a[0], b[1] - a[1]], d2 = [c[0] - b[0], c[1] - b[1]]; const l1 = Math.hypot(...d1), l2 = Math.hypot(...d2); if (l1 < 1e-6) d1 = d2; if (l2 < 1e-6) d2 = d1;
    const u1 = Math.hypot(...d1) || 1, u2 = Math.hypot(...d2) || 1; let tx = d1[0] / u1 + d2[0] / u2, tz = d1[1] / u1 + d2[1] / u2; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const m = Math.min(1.8, 1 / Math.max(0.3, tx * (d1[0] / u1) + tz * (d1[1] / u1)));
    for (const q of [-1, 1]) { const x = b[0] - tz * hw * m * q, z = b[1] + tx * hw * m * q; B.pos.push(x, typeof y === 'function' ? y(b[0], b[1], i) : y, z); B.nor.push(0, 1, 0); if (col) B.col.push(...col); if (extra) B.a.push(...extra(q * hw, s)); }
    if (i) { const k = k0 + i * 2; B.idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
  return s;
}
function disc(B, x, z, r, y, col, extra, n = 12) { const k = B.pos.length / 3; B.pos.push(x, y, z); B.nor.push(0, 1, 0); if (col) B.col.push(...col); if (extra) B.a.push(...extra); for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; B.pos.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r); B.nor.push(0, 1, 0); if (col) B.col.push(...col); if (extra) B.a.push(...extra); if (i) B.idx.push(k, k + i + 1, k + i); } }
function poly(B, p, y, col, holes = []) { const k = B.pos.length / 3, all = [p, ...holes].flat(), V = (r) => r.map((q) => new THREE.Vector2(q[0], q[1])); for (const q of all) { B.pos.push(q[0], typeof y === 'function' ? y(...q) : y, q[1]); B.nor.push(0, 1, 0); if (col) B.col.push(...col); } for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(V(p), holes.map(V))) { const A = all[a], D = all[b], C = all[c]; (D[0] - A[0]) * (C[1] - A[1]) - (D[1] - A[1]) * (C[0] - A[0]) > 0 ? B.idx.push(k + a, k + c, k + b) : B.idx.push(k + a, k + b, k + c); } }
const mk = (B, mat, ex) => new THREE.Mesh(geom({ pos: B.pos, nor: B.nor, col: B.col.length ? B.col : null, idx: B.idx, extra: ex ? { [ex[0]]: [B.a, ex[1]] } : {} }), mat);

export function buildGround(gd, bounds, sigPos) {
  const root = new THREE.Group(); root.name = 'ground'; const [X0, Z0, X1, Z1] = bounds;
  // --- terrain: coarse quads, refined to 6 m where bridge approaches rise
  { const B = buf(), S = 128, F = 6.4, quad = (x, z, s, gy) => { const k = B.pos.length / 3; for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { B.pos.push(x + a * s, gy ? groundY(x + a * s, z + b * s) : 0, z + b * s); B.nor.push(0, 1, 0); } B.idx.push(k, k + 2, k + 1, k, k + 3, k + 2); };
    const x0 = X0 - 200, z0 = Z0 - 200; for (let x = x0; x < X1 + 200; x += S) for (let z = z0; z < Z1 + 200; z += S) { if (inZone(x + S / 2, z + S / 2, 95)) for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) quad(x + i * F, z + j * F, F, true); else quad(x, z, S, false); }
    const nx = x0 + Math.ceil((X1 + 200 - x0) / S) * S, nz = z0 + Math.ceil((Z1 + 200 - z0) / S) * S, big = (a, b, c, d) => { const k = B.pos.length / 3; B.pos.push(a, 0, b, c, 0, b, c, 0, d, a, 0, d); for (let i = 0; i < 4; i++) B.nor.push(0, 1, 0); B.idx.push(k, k + 2, k + 1, k, k + 3, k + 2); };
    big(-9000, -9000, 9000, z0); big(-9000, nz, 9000, 9000); big(-9000, z0, x0, nz); big(nx, z0, 9000, nz);
    const g = geom(B); g.computeVertexNormals(); const m = new THREE.Mesh(g, lit({ color: '#a7a69c' }, { key: 'base' })); notInHole(m.material); m.renderOrder = ORDER.base; m.receiveShadow = true; root.add(m); }
  // --- parks, squares, courts, parking lots: one layer, drawn largest first so small areas sit on big ones
  const cover = (list) => { const B = buf(), one = lin('#ffffff'); for (const [k, r, h] of list) { const k0 = B.pos.length / 3; poly(B, dense(P2(r), 10), surfaceY, one, h?.map(P2)); for (let i = k0; i < B.pos.length / 3; i++) B.a.push(k); }
    return mk(B, lit({ vertexColors: true }, { key: 'cover', snowK: '.85', vPars: 'attribute float aK;varying float vK;', vMain: 'vK=aK;', fPars: 'varying float vK;float ln(float x,float w){float a=abs(fract(x)-.5),f=fwidth(x);return smoothstep(.5-w-f,.5-w+f,a)*(1.-smoothstep(.25,.6,f));}', fMain: `
      float k=floor(vK+.5); vec2 p=vWP.xz; vec2 g=vec2(p.x*.9689-p.y*.2475,p.x*.2475+p.y*.9689); float n=h21(floor(p*.35)),n2=h21(floor(p*2.)); vec3 c;
      if(k<.5){ c=vec3(.50,.49,.455)*(.95+.08*n); c*=1.-.16*max(ln(g.x/3.,.012),ln(g.y/3.,.012)); c*=.97+.06*h21(floor(g/3.)); }
      else if(k<1.5) c=vec3(.10,.10,.105)*(.92+.14*n2);
      else if(k<2.5){ vec2 q=g*vec2(1.1,2.2); q.x+=.5*mod(floor(q.y),2.); c=vec3(.42,.40,.37)*(.86+.24*h21(floor(q))*(1.-smoothstep(.3,.9,fwidth(q.x)))); c*=1.-.18*max(ln(q.x,.02),ln(q.y,.04)); }
      else if(k<3.5){ vec2 q=g*vec2(2.2,4.4); q.x+=.5*mod(floor(q.y),2.); c=vec3(.36,.17,.12)*(.8+.35*h21(floor(q))*(1.-smoothstep(.3,.9,fwidth(q.x)))); }
      else if(k<4.5){ float q=g.x*3.2; c=vec3(.38,.27,.17)*(.8+.35*h21(vec2(floor(q),floor(g.y*.3)))*(1.-smoothstep(.3,.9,fwidth(q)))); c*=1.-.4*ln(q,.05); }
      else if(k<5.5) c=vec3(.47,.41,.32)*(.9+.18*n2);
      else if(k<6.5) c=mix(vec3(.17,.27,.085),vec3(.23,.33,.11),n)*(.92+.14*n2);
      else if(k<7.5) c=vec3(.42,.13,.09)*(.95+.1*n2);
      else if(k<8.5) c=mix(vec3(.12,.30,.10),vec3(.15,.35,.12),step(.5,fract(g.y/9.)));
      else if(k<9.5){ c=vec3(.13,.13,.135)*(.92+.14*n2); float row=fract(g.y/17.); c=mix(c,vec3(.62),ln(g.x/2.7,.025)*step(.0,row)*step(row,.32)+ln(g.x/2.7,.025)*step(.66,row)*step(row,.98)); }
      else if(k<10.5){ c=vec3(.10,.24,.33)*(.96+.08*n2); c=mix(c,vec3(.7),max(ln(g.x/7.5,.006),ln(g.y/7.5,.006))); }
      else if(k<11.5) c=mix(vec3(.50,.24,.12),vec3(.12,.32,.42),step(.55,h21(floor(p*.22))));
      else if(k<12.5){ c=vec3(.15,.25,.09)*(.85+.3*n2); float f=h21(floor(p*3.1)); vec3 fl=h21(floor(p*.5))<.5?vec3(.62,.16,.22):vec3(.68,.5,.12); c=mix(c,fl,step(.72,f)*(1.-smoothstep(.2,.8,fwidth(p.x*3.1)))); }
      else c=vec3(.66,.58,.43)*(.93+.12*n2);
      diffuseColor.rgb=c;` }), ['aK', 1]); };
  const areaP = (r) => { let s = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; s += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(s); };
  const onLand = [...gd.parks.map(([, r]) => [6, r]), ...gd.plazas.filter(([k]) => k !== 4)].map((q) => [q, areaP(q[1])]).sort((p, q) => q[1] - p[1]).map((q) => q[0]); root.add(layer(cover(onLand), ORDER.park), layer(cover(gd.plazas.filter(([k]) => k === 4)), ORDER.over));
  // --- Lake Ontario and the slips
  { const B = buf(), sh = P2(gd.lake), a = sh[0], b = sh[sh.length - 1]; poly(B, [...sh, [9000, b[1]], [9000, 9000], [-9000, 9000], [-9000, a[1]]], 0); for (const r of gd.water) poly(B, P2(r), 0);
    const wet = lit({ color: '#2f5f74' }, { key: 'water', noWeather: true, fMain: `
      vec2 q=vWP.xz*.09; float t=uTime*.35; float n=sin(q.x*1.7+t)+sin(q.y*2.3-t*1.3)+sin((q.x+q.y)*3.1+t*1.7)+sin((q.x-q.y*1.6)*5.-t*2.1)*.6; vec3 V=normalize(cameraPosition-vWP); float d=length(cameraPosition-vWP);
      vec3 N=normalize(vec3(cos(q.x*1.7+t)*.05,1.,cos(q.y*2.3-t*1.3)*.05)); float fr=pow(1.-max(dot(V,N),0.),4.); glow+=mix(uHorizon,uZenith,.35)*(.10+.6*fr); diffuseColor.rgb*=.9+.05*n; glow+=uHorizon*smoothstep(2.6,3.2,n)*.16*(1.-smoothstep(90.,380.,d));` }); root.add(layer(mk(B, wet), ORDER.water)); const Q = buf(), K = buf(), rim = lin('#a5a199'); for (const r of gd.pools) { const p = P2(r); poly(Q, p, (x, z) => surfaceY(x, z)); strip(K, [...p, p[0]], 0.45, surfaceY, rim); } const pw = wet.clone(); pw.onBeforeCompile = wet.onBeforeCompile; pw.customProgramCacheKey = wet.customProgramCacheKey; root.add(layer(mk(Q, pw), ORDER.over + 1), layer(mk(K, lit({ vertexColors: true })), ORDER.over + 2)); }
  // --- sidewalks, then carriageways with procedural markings
  const edges = gd.edges.map(([a, b, c, w, lanes, one, name, p]) => ({ a, b, c, w: w / 10, lanes, one, name: gd.names[name], p: P2(p) }));
  const nodes = gd.nodes.map(([x, z, y]) => ({ x: x / 10, z: z / 10, y: y / 10, e: [], sig: -1 }));
  edges.forEach((e, i) => { e.i = i; e.len = 0; for (let k = 1; k < e.p.length; k++) e.len += Math.hypot(e.p[k][0] - e.p[k - 1][0], e.p[k][1] - e.p[k - 1][1]); nodes[e.a].e.push(i); nodes[e.b].e.push(i); });
  nodes.forEach((n) => { let m = 24; sigPos.forEach((s, i) => { const d = Math.hypot(s[0] - n.x, s[1] - n.z); if (d < m) { m = d; n.sig = i; } }); });
  { const W = buf(), R = buf(), wc = lin('#b7b4aa'), minorCol = { 6: lin('#b3a898'), 7: lin('#77777a'), 8: lin('#bdb8aa') };
    const surf = edges.filter((e) => e.c >= 2);
    for (const e of surf) strip(W, dense(e.p), e.w / 2 + (e.c === 5 ? 2.2 : 3.2), surfaceY, wc);
    for (const n of nodes) { let r = 0; for (const i of n.e) if (edges[i].c >= 2) r = Math.max(r, edges[i].w / 2 + (edges[i].c === 5 ? 2.2 : 3.2)); if (r) disc(W, n.x, n.z, r, surfaceY(n.x, n.z), wc, null); }
    for (const [c, w, p] of gd.minor) strip(W, dense(P2(p)), w / 20, surfaceY, minorCol[c]);
    root.add(layer(mk(W, lit({ vertexColors: true }, { key: 'walk', fMain: 'vec2 j=abs(fract(vWP.xz/1.8)-.5);vec2 jw=fwidth(vWP.xz/1.8);diffuseColor.rgb*=1.-.10*(1.-smoothstep(.0,.6,max(jw.x,jw.y)))*step(.485,max(j.x,j.y));' })), ORDER.walk));
    for (const e of surf) { const L = e.len, sa = nodes[e.a].sig >= 0 ? 1 : 0, sb = nodes[e.b].sig >= 0 ? 1 : 0, fl = e.lanes + (e.one ? 16 : 0) + sa * 32 + sb * 64 + (e.c === 5 ? 128 : 0); strip(R, dense(e.p), e.w / 2, surfaceY, null, (l, s) => [l, s, L, fl + e.w / 100]); }
    for (const n of nodes) { let r = 0; for (const i of n.e) if (edges[i].c >= 2) r = Math.max(r, edges[i].w / 2); if (r) disc(R, n.x, n.z, r, surfaceY(n.x, n.z), null, [0, -99, 0, 0]); }
    root.add(layer(mk(R, lit({ color: '#5b5c5f' }, { key: 'road', snowK: '.5', vPars: 'attribute vec4 aR;varying vec4 vR;', vMain: 'vR=aR;', fPars: 'varying vec4 vR;float bnd(float x,float c,float h){float w=fwidth(x)*.75;return smoothstep(c-h-w,c-h+w,x)*(1.-smoothstep(c+h-w,c+h+w,x))*min(1.,h/(w+.0001)+.15);}', fMain: `
      diffuseColor.rgb*=.93+.11*h21(floor(vWP.xz*.8))+.05*h21(floor(vWP.xz*6.));
      if(vR.y>-50.&&vR.z>18.){ float fl=floor(vR.w+.001),W=fract(vR.w+.001)*100.; float lanes=mod(fl,16.),one=mod(floor(fl/16.),2.),sa=mod(floor(fl/32.),2.),sb=mod(floor(fl/64.),2.),res=step(128.,fl);
        float x=vR.x,s=vR.y,e=vR.z-s,mid=step(12.,s)*step(12.,e),pw=0.,yw=0.;
        if(one<.5&&res<.5) yw=bnd(abs(x),.18,.06)*mid;
        if(lanes>1.5&&res<.5){ float lw=(W-1.)/lanes; float u=(x+lanes*lw*.5)/lw; float q=abs(fract(u+.5)-.5)*lw; float in1=step(.5,u)*step(u,lanes-.5); if(one<.5) in1*=step(lw*.5,abs(x)); float w=fwidth(x); pw=(1.-smoothstep(.06,.06+w,q))*in1*mid*step(.62,fract(s/9.)); }
        float edge=W*.5-.5; if((sa>.5&&s>7.&&s<10.4)||(sb>.5&&e>7.&&e<10.4)){ float w=fwidth(x)/1.1; pw=max(pw,smoothstep(.22-w,.22+w,abs(fract(x/1.1)-.5))*step(abs(x),edge)*.85); }
        if((sa>.5&&abs(s-11.8)<.25&&(x<0.))||(sb>.5&&abs(e-11.8)<.25&&(x>0.||one>.5))) pw=max(pw,step(abs(x),edge)*.9);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.80,.77),pw*.85); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.56,.10),yw*.85); }
      if(uWet>0.){ vec3 V=normalize(cameraPosition-vWP); float fr=pow(1.-max(V.y,0.),3.); glow+=mix(uHorizon,uZenith,.3)*fr*.5*uWet*(1.-.3*h21(floor(vWP.xz*.5))); }` }), ['aR', 4]), ORDER.road)); }
  // --- elevated Gardiner: solid deck, parapets and bents
  { const B = buf(), top = lin('#58595c'), side = lin('#a5a29a'), box = []; const quad = (a, b, c, d, col) => { const k = B.pos.length / 3; B.pos.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) B.col.push(...col); B.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    for (const e of edges) if (e.c <= 1) { const ya = nodes[e.a].y, yb = nodes[e.b].y; if (ya < 0.1 && yb < 0.1) { continue; }
      const p = []; for (let i = 1; i < e.p.length; i++) { const a = e.p[i - 1], b = e.p[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 24)); for (let k = i === 1 ? 0 : 1; k <= n; k++) p.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
      let s = 0, prev = null; const h = e.w / 2 + 0.5;
      p.forEach((q, i) => { const a = p[Math.max(0, i - 1)], c = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L; if (i) s += Math.hypot(q[0] - a[0], q[1] - a[1]); const y = ya + (yb - ya) * Math.min(1, s / e.len), r = [q[0] + nx * h, y, q[1] + nz * h], l = [q[0] - nx * h, y, q[1] - nz * h];
        const lo = (v, d) => [v[0], Math.max(-0.2, v[1] + d), v[2]]; if (prev) { const [r0, l0] = prev; quad(l0, r0, r, l, top); quad(r0, lo(r0, -1.5), lo(r, -1.5), r, side); quad(l, lo(l, -1.5), lo(l0, -1.5), l0, side); quad(lo(l, -1.5), lo(r, -1.5), lo(r0, -1.5), lo(l0, -1.5), side); quad(lo(r0, 0.9), r0, r, lo(r, 0.9), side); quad(lo(r, 0.9), r, r0, lo(r0, 0.9), side); quad(lo(l0, 0.9), l0, l, lo(l, 0.9), side); quad(lo(l, 0.9), l, l0, lo(l0, 0.9), side); }
        prev = [r, l]; if (y > 4 && i % 2 === 1) box.push([q[0], y, q[1], Math.atan2(nx, nz), e.w]); }); }
    const g = geom(B); g.computeVertexNormals(); const m = new THREE.Mesh(g, lit({ vertexColors: true })); m.castShadow = m.receiveShadow = true; root.add(m);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 1, 1), lit({ color: '#98958d' }), box.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0); box.forEach(([x, y, z, r, w], i) => im.setMatrixAt(i, M.compose(new THREE.Vector3(x, (y - 1.4) / 2, z), Q.setFromAxisAngle(U, r), new THREE.Vector3(1, y - 1.4, w * 0.55)))); root.add(im); }
  // --- mainline railway on its viaduct
  { const B = buf(), R = buf(), bal = lin('#8a8178'), wall = lin('#a29d94'), st = lin('#80848a'); const near = (x, z) => surf2.some((e) => { for (let i = 1; i < e.p.length; i++) { const a = e.p[i - 1], b = e.p[i], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < e.w / 2 + 3) return true; } return false; }), surf2 = edges.filter((e) => e.c >= 2 && e.c < 5 && e.p[0][1] > -250 && e.p[0][1] < 420);
    for (const r of gd.rails) { const p = P2(r); if (p.length < 2) continue; const y = (x) => railY(x);
      strip(B, p, 2.4, (x) => y(x) + 0.02, bal); for (const o of [-0.7175, 0.7175]) { const q = p.map((c, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [c[0] - ((b[1] - a[1]) / L) * o, c[1] + ((b[0] - a[0]) / L) * o]; }); strip(R, q, 0.07, (x) => y(x) + 0.17, st); }
      for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], ya = y(a[0]), yb = y(b[0]); if (ya < 0.4) continue; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / L) * 2.4, nz = ((b[0] - a[0]) / L) * 2.4, open = near((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), d = (yy) => (open ? Math.max(0, yy - 1.1) : 0);
        for (const q of [1, -1]) { const k = B.pos.length / 3, A = [a[0] + nx * q, a[1] + nz * q], C = [b[0] + nx * q, b[1] + nz * q]; B.pos.push(A[0], ya, A[1], C[0], yb, C[1], C[0], d(yb), C[1], A[0], d(ya), A[1]); for (let v = 0; v < 4; v++) { B.nor.push((nx / 2.4) * q, 0, (nz / 2.4) * q); B.col.push(...wall); } q > 0 ? B.idx.push(k, k + 2, k + 1, k, k + 3, k + 2) : B.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
        if (open) { const k = B.pos.length / 3; B.pos.push(a[0] + nx, d(ya), a[1] + nz, a[0] - nx, d(ya), a[1] - nz, b[0] - nx, d(yb), b[1] - nz, b[0] + nx, d(yb), b[1] + nz); for (let v = 0; v < 4; v++) { B.nor.push(0, -1, 0); B.col.push(...wall); } B.idx.push(k, k + 2, k + 1, k, k + 3, k + 2); } } }
    const m = mk(B, lit({ vertexColors: true, side: THREE.DoubleSide })); m.receiveShadow = true; root.add(m, mk(R, lit({ vertexColors: true }))); }
  // --- street lamps (posts plus additive light pools at night)
  const lamps = []; for (const e of edges) if (e.c >= 2 && e.c <= 4) { let s = 14, acc = 0, side = 1; for (let i = 1; i < e.p.length; i++) { const a = e.p[i - 1], b = e.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; while (s < acc + L && s < e.len - 8) { const t = (s - acc) / L, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, o = (e.w / 2 + 0.9) * side; lamps.push([a[0] + (b[0] - a[0]) * t + nx * o, a[1] + (b[1] - a[1]) * t + nz * o, Math.atan2(-nx * side, -nz * side)]); side = e.one ? side : -side; s += 34; } acc += L; } }
  { const B = buf(), box = (x, y, z, w, h, d, c, em) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z), k = B.pos.length / 3; B.pos.push(...g.attributes.position.array); B.nor.push(...g.attributes.normal.array); for (let i = 0; i < 24; i++) { B.col.push(...lin(c)); B.a.push(em); } B.idx.push(...[...g.index.array].map((v) => v + k)); }; box(0, 4, 0, 0.16, 8, 0.16, '#5c6165', 0); box(0, 8, 1.1, 0.12, 0.12, 2.3, '#5c6165', 0); box(0, 7.93, 2.2, 0.3, 0.1, 0.7, '#dcdcd4', 1);
    const g = geom({ ...B, extra: { aE: [B.a, 1] } }), im = new THREE.InstancedMesh(g, lit({ vertexColors: true }, { key: 'lamp', vPars: 'attribute float aE;varying float vE;', vMain: 'vE=aE;', fPars: 'varying float vE;', fMain: 'glow+=vec3(1.,.86,.62)*vE*uNight*2.2;' }), lamps.length), M = new THREE.Matrix4();
    const pg = new THREE.CircleGeometry(9, 14).rotateX(-Math.PI / 2), pm = new THREE.ShaderMaterial({ uniforms: G, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 p;void main(){p=position.xz/9.;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uNight;varying vec2 p;void main(){float d=max(0.,1.-length(p));gl_FragColor=vec4(vec3(1.,.78,.5)*d*d*.62*uNight,1.);}' }), pools = new THREE.InstancedMesh(pg, pm, lamps.length);
    lamps.forEach(([x, z, r], i) => { const y = surfaceY(x, z); im.setMatrixAt(i, M.makeRotationY(r).setPosition(x, y, z)); pools.setMatrixAt(i, M.makeRotationY(r).setPosition(x + Math.sin(r) * 2.2, y, z + Math.cos(r) * 2.2)); }); im.frustumCulled = pools.frustumCulled = false; layer(pools, ORDER.pool); pools.name = 'pools'; root.add(im, pools); root.userData.lamps = im; root.userData.pools = pools; }
  // --- mapped trees, split into cells so off-screen ones are culled
  const trees = new THREE.Group(); trees.name = 'trees'; { const B = buf(), add = (g, c) => { const k = B.pos.length / 3; if (g.index) g = g.toNonIndexed(); g.computeVertexNormals(); B.pos.push(...g.attributes.position.array); B.nor.push(...g.attributes.normal.array); const n = g.attributes.position.count; for (let i = 0; i < n; i++) { B.col.push(...lin(c)); B.a.push(c === '#6b5644' ? 0 : 1); B.idx.push(k + i); } };
    add(new THREE.CylinderGeometry(0.022, 0.034, 0.4, 5).translate(0, 0.2, 0), '#6b5644'); add(new THREE.IcosahedronGeometry(0.27, 1).scale(1, 1.15, 1).translate(0, 0.66, 0), '#ffffff'); add(new THREE.IcosahedronGeometry(0.17, 0).translate(0.13, 0.5, 0.09), '#ffffff');
    const g = geom({ ...B, extra: { aL: [B.a, 1] } }), mat = lit({ vertexColors: true }, { key: 'tree', snowK: '.8' }), cells = new Map(); for (let i = 0; i < gd.trees.length; i += 3) { const x = gd.trees[i] / 10, z = gd.trees[i + 1] / 10, k = `${Math.floor(x / 400)},${Math.floor(z / 400)}`; (cells.get(k) ?? cells.set(k, []).get(k)).push([x, z, gd.trees[i + 2] / 10]); }
    const M = new THREE.Matrix4(), C = new THREE.Color(), cols = ['#5f8a3e', '#6d9445', '#4f7c3a', '#7b9a4b', '#58843f']; for (const l of cells.values()) { const im = new THREE.InstancedMesh(g, mat, l.length); l.forEach(([x, z, h], i) => { im.setMatrixAt(i, M.makeRotationY(i * 2.4).scale(new THREE.Vector3(h, h, h)).setPosition(x, groundY(x, z), z)); im.setColorAt(i, C.set(cols[Math.floor(rnd(x + z) * 5)])); }); im.castShadow = true; im.computeBoundingSphere(); trees.add(im); } }
  root.add(trees); root.userData.trees = trees; root.userData.graph = { nodes, edges }; return root;
}
export { buf, disc, mk, P2, strip };
