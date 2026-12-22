// Buildings: every OSM footprint and building part extruded, roofed and merged into frustum-culled chunks.
import * as THREE from 'three';
import { geom, lin, lit, rnd } from './materials.js';
import { groundY } from './shared/terrain.js';

const PAL = {
  0: ['#9c5a47', '#a9674f', '#8f5042', '#b98a63', '#c2a077', '#8a7467', '#b9b2a6', '#a5614a', '#7d4b40'],
  1: ['#b7a58a', '#a77f64', '#c3b8a5', '#97816d', '#cbbfa9', '#a2694f', '#b5aea2', '#8e7c6c'],
  2: ['#7d95a3', '#8fa7b0', '#6f8794', '#9fb3b8', '#5f7682', '#86a09f', '#a9b7bd', '#75899a'],
  3: ['#c2bfb7', '#b0aca4', '#d0ccc2', '#a4a39f', '#bdb4a6', '#cfcac0'], 4: ['#a9a6a0', '#b9b5ad', '#8f8d89'],
  5: ['#2b2d30', '#3a3632', '#4a4f55'], 6: ['#cfd2d2', '#b9bfc2', '#dcdad4', '#9ba6ad', '#c4c0b8'], 7: ['#a9a59c'], 8: ['#b5a98f', '#a48b70', '#96614c', '#b9ae9a', '#8d7a66'], 9: ['#ffffff'], 10: ['#c9c1ae'], 11: ['#cfe0e0'],
};
/** Facade styles (see build-data.mjs) and the size of one window bay, in metres. */
export const CELL = [[2.7, 3.0], [3.1, 3.4], [1.7, 3.9], [6.5, 3.6], [4, 4], [1.55, 3.9], [3.6, 3.0], [3, 4], [4.2, 6.2], [4, 4], [3, 3], [1.5, 1.8], [4, 4], [6, 6], [3, 3], [2.4, 2.4]];
const CH = 256;

export function buildingMaterial() {
  return lit({ vertexColors: true }, {
    key: 'bld', vPars: 'attribute vec4 aW;varying vec4 vW;', vMain: 'vW=aW;', fPars: `varying vec4 vW;
      float bx(float x,float a,float b,float w){return smoothstep(a-w,a+w,x)*(1.-smoothstep(b-w,b+w,x));}
      vec3 shopHue(float r){return r<.16?vec3(.62,.09,.07):r<.3?vec3(.05,.2,.38):r<.42?vec3(.06,.28,.17):r<.56?vec3(.09,.09,.1):r<.68?vec3(.74,.5,.08):r<.8?vec3(.72,.7,.66):r<.9?vec3(.36,.1,.32):vec3(.04,.36,.4);}`,
    fMain: `
    float cd=floor(vW.w+.5),shop=0.; if(cd>15.5){shop=1.;cd-=16.;} float st=cd;
    vec3 V=normalize(cameraPosition-vWP),base=diffuseColor.rgb; float dist=length(cameraPosition-vWP);
    vec3 R=reflect(-V,wn); vec3 sky=mix(uHorizon,uZenith,clamp(R.y*1.4,0.,1.)); sky=mix(sky,mix(uHorizon*.62,uHorizon*.3,clamp(-R.y*2.5,0.,1.)),smoothstep(.05,-.16,R.y));
    float along=dot(vWP.xz,vec2(-wn.z,wn.x));
    if(st>-.5){
      diffuseColor.rgb*=mix(.84,1.,smoothstep(0.,12.,vWP.y));
      vec2 g=vW.xy,id=floor(g),f=fract(g),w=max(fwidth(g),vec2(.0001)); float far=smoothstep(.3,.85,max(w.x,w.y));
      float mask=0.,cover=0.,refl=.3,lit0=.55; vec3 glass=vec3(.05,.065,.08),trim=base; float trimM=0.;
      if(st<1.5||(st>7.5&&st<8.5)){ // masonry: courses close up
        vec2 br=vec2(along*1.7,vWP.y*4.6); br.x+=.5*mod(floor(br.y),2.); vec2 bf=abs(fract(br)-.5),bw=fwidth(br); float jt=max(smoothstep(.42,.5,bf.y),smoothstep(.455,.5,bf.x))*(1.-smoothstep(.12,.45,max(bw.x,bw.y)));
        diffuseColor.rgb*=(.94+.12*h21(floor(br)+7.)*(1.-smoothstep(.2,.6,max(bw.x,bw.y))))*(1.-.16*jt); }
      if(st<1.5){ vec2 lo=st<.5?vec2(.27,.26):vec2(.24,.22),hi=st<.5?vec2(.73,.78):vec2(.76,.80); mask=bx(f.x,lo.x,hi.x,w.x)*bx(f.y,lo.y,hi.y,w.y); cover=(hi.x-lo.x)*(hi.y-lo.y);
        float o=bx(f.x,lo.x-.05,hi.x+.05,w.x)*bx(f.y,lo.y-.07,hi.y+.09,w.y); trimM=o-mask; trim=mix(base*1.32,vec3(.86,.84,.79),.35); float mu=1.-smoothstep(.015,.015+w.x,abs(f.x-.5)); float mv=1.-smoothstep(.015,.015+w.y,abs(f.y-(lo.y+hi.y)*.5)); trimM=max(trimM,mask*max(mu,mv)*(1.-far)); }
      else if(st<2.5){ mask=bx(f.x,.05,.95,w.x)*bx(f.y,.14,.985,w.y); cover=.76; refl=.6; glass=base*(.42+.2*h21(id+vW.z*9.)); lit0=.5; trim=base*.8; float sp=bx(f.y,.0,.14,w.y); diffuseColor.rgb=mix(diffuseColor.rgb,base*.62,sp*(1.-far)); }
      else if(st<3.5){ mask=bx(f.x,.02,.98,w.x)*bx(f.y,.36,.86,w.y); cover=.48; glass=vec3(.07,.09,.1); float mu=1.-smoothstep(.01,.01+w.x,abs(fract(f.x*4.)-.5)*.25); mask*=1.-.8*mu*(1.-far); }
      else if(st<4.5){ float jt=max(1.-smoothstep(.0,.02+w.y,abs(f.y-.02)),1.-smoothstep(.0,.015+w.x,abs(f.x-.02))); diffuseColor.rgb*=1.-.12*jt*(1.-far); }
      else if(st<5.5){ mask=bx(f.x,.14,.98,w.x)*bx(f.y,.2,.97,w.y); cover=.64; refl=.42; glass=mix(vec3(.045,.045,.05),base*.4,.4); lit0=.42; float ib=1.-smoothstep(.05,.05+w.x,abs(f.x-.03)); diffuseColor.rgb*=1.+.5*ib*(1.-far); }
      else if(st<6.5){ float bay=step(.34,h21(vec2(floor(id.x/2.),vW.z*13.))); float slab=1.-smoothstep(.12-w.y,.12+w.y,f.y); float rail=bx(f.y,.12,.44,w.y); mask=(1.-slab)*mix(bx(f.x,.06,.94,w.x),1.,bay); cover=.82; refl=.42; lit0=.55; glass=mix(vec3(.07,.1,.13),vec3(.2,.27,.31),h21(id+3.)*.5);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.87,.86)*(.6+.4*base),slab*.75); vec3 rg=mix(vec3(.36,.46,.5),base,.25); glass=mix(glass*(bay>.5?.72:1.),rg,rail*bay*.6); refl=mix(refl,.8,rail*bay); }
      else if(st<7.5){ float rb=abs(fract(along*1.1)-.5)*2.,rw=fwidth(along*1.1); diffuseColor.rgb*=mix(mix(.72,1.06,smoothstep(.12,.5,rb)),.93,smoothstep(.2,.7,rw)); float jt=1.-smoothstep(.0,.03+w.y,abs(f.y-.03)); diffuseColor.rgb*=1.-.18*jt*(1.-far); }
      else if(st<8.5){ float q=f.y; float hw=.19*(q>.62?sqrt(max(0.,1.-pow((q-.62)/.24,2.))):1.); float dx=abs(f.x-.5); mask=(1.-smoothstep(hw-w.x,hw+w.x,dx))*bx(q,.16,.86,w.y); cover=.22; float ho=hw+.055; trimM=(1.-smoothstep(ho-w.x,ho+w.x,dx))*bx(q,.11,.93,w.y)*step(.0001,hw)-mask; trimM=max(trimM,0.); trim=base*1.28; float mu=1.-smoothstep(.012,.012+w.x,dx); trimM=max(trimM,mask*mu*(1.-far)); lit0=.5; }
      else if(st<9.5){ vec3 lc=base; if(vW.z>.5&&vW.z<1.5){ float hu=uTime*.03+along*.03; lc=.5+.5*cos(6.2832*(hu+vec3(0.,.33,.67))); lc=mix(vec3(.95),lc,.62); } diffuseColor.rgb=lc*.8; glow+=lc*mix(.18,1.,uNight); }
      else if(st<10.5){ float jy=1.-smoothstep(.02,.02+fwidth(vWP.y)*1.,abs(fract(vWP.y*.9)-.5)); diffuseColor.rgb*=1.-.09*jy*(1.-smoothstep(.1,.5,fwidth(vWP.y))); }
      else if(st<11.5){ mask=bx(f.x,.06,.94,w.x)*bx(f.y,.05,.95,w.y); cover=.78; refl=.65; glass=mix(base*.62,vec3(.5,.62,.64),.4); lit0=.85; }
      else if(st>14.5){ vec2 q=vec2(vW.x+vW.y,vW.x-vW.y); vec2 qf=fract(q),qw=fwidth(q); float ln=max(1.-smoothstep(.03,.03+qw.x,abs(qf.x-.5)),1.-smoothstep(.03,.03+qw.y,abs(qf.y-.5))); mask=1.-ln; cover=.85; refl=.85; glass=mix(vec3(.12,.2,.26),vec3(.24,.34,.4),h21(floor(q)+3.)); trim=vec3(.62,.66,.68); diffuseColor.rgb=trim; lit0=.35; far*=.8; }
      else if(st>13.5){ float px=step(.80,h21(floor(vW.xy*1.5)+11.)); float px2=step(.93,h21(floor(vW.xy*.75)+5.)); float k=max(px,px2); mask=k*(1.-far*.4); cover=.16; glass=vec3(.02); refl=.25; lit0=.75; }
      else if(st>12.5){ float dg=vWP.y*.55+along*.21; float jt=1.-smoothstep(.0,.05+fwidth(dg),abs(fract(dg)-.5)); diffuseColor.rgb=base*(.86+.18*h21(vec2(floor(dg+.5),3.)))*(1.-.18*jt*(1.-far)); glow+=sky*.22*(1.-.7*uNight); float d2=vWP.y*.09-along*.05+vW.z*3.,d3=vWP.y*.03+along*.085; float sl=bx(fract(d2),.42,.60,fwidth(d2))*step(.45,h21(vec2(floor(d2),floor(d3)))); mask=sl*step(abs(wn.y),.75); cover=mask; far=0.; glass=vec3(.05,.07,.09); refl=.7; lit0=.3; }
      else { vec2 q=vec2(along*.33,vWP.y*.33); float t=floor(uTime*.22+vW.z*5.); float a=sin(q.x*1.7+uTime*.8+t*2.)+sin(q.y*2.1-uTime*.6+t); vec3 c1=vec3(h21(vec2(t,vW.z)),h21(vec2(t+3.,vW.z)),h21(vec2(t+7.,vW.z))); vec3 c2=c1.brg*.9+.1; vec3 c=mix(c1,c2,smoothstep(-.4,.4,a)); c=mix(c,vec3(1.),bx(fract(q.y*.33+t*.3),.42,.58,.02)*step(.3,h21(floor(q*vec2(3.,1.))+t))); diffuseColor.rgb=vec3(.02); glow+=c*mix(.75,1.15,uNight); }
      mask=mix(mask,cover,far); trimM*=1.-far;
      diffuseColor.rgb=mix(diffuseColor.rgb,trim*mix(.72,1.,smoothstep(0.,14.,vWP.y)),trimM);
      if(shop>.5&&vWP.y<4.7&&abs(wn.y)<.3){ float bw=7.4; float sx=along/bw+vW.z*3.; float sid=floor(sx),fx=fract(sx),wx=fwidth(sx),hy=vWP.y,wy=fwidth(hy); float r=h21(vec2(sid,floor(vW.z*777.))),r2=h21(vec2(sid+31.,floor(vW.z*777.))); vec3 hue=shopHue(r);
        float pier=1.-bx(fx,.035,.965,wx); float gl=bx(hy,.55,2.95,wy)*(1.-pier); float door=bx(fx,.44,.56,wx)*bx(hy,.08,2.6,wy); float mull=1.-smoothstep(.008,.008+wx,abs(fract(fx*4.)-.5)*.25); float sg=bx(hy,3.15,4.05,wy)*(1.-pier);
        float letters=bx(hy,3.38,3.82,wy)*bx(fx,.2,.2+.3+.3*r2,wx)*step(.32,h21(vec2(floor(fx*26.),sid+r*9.)))*(1.-smoothstep(.02,.07,wx)); vec3 lc=dot(hue,vec3(.33))>.5?vec3(.08):vec3(.95,.93,.86);
        vec2 cell=vec2(floor(fx*4.),sid); float kind=h21(cell+5.),ix=fract(fx*4.),back=smoothstep(2.9,.6,hy); vec3 wall=mix(vec3(.20,.17,.14),vec3(.34,.29,.23),h21(vec2(sid,9.))); float shelf=step(.5,fract(hy*1.9))*step(kind,.55), item=step(.35,h21(vec2(floor(fx*34.),floor(hy*1.9)+sid))); vec3 goods=mix(vec3(.45,.36,.26),hue,.35)*(.55+.6*h21(vec2(floor(fx*34.),floor(hy*1.9)+sid*3.))); vec3 inside=mix(wall*(.75+.4*back),goods,shelf*item*.55*(1.-smoothstep(.02,.08,wx))); inside=mix(inside,hue*.7+.12,step(.8,kind)*bx(ix,.18,.82,wx*4.)*bx(hy,1.,2.5,wy));
        diffuseColor.rgb=mix(base*.5,vec3(.12,.12,.13),step(hy,3.1)); diffuseColor.rgb=mix(diffuseColor.rgb,inside*.5,gl*(1.-mull)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.09,.1,.11),door*.7); diffuseColor.rgb=mix(diffuseColor.rgb,hue,sg); diffuseColor.rgb=mix(diffuseColor.rgb,lc,letters*sg); diffuseColor.rgb=mix(diffuseColor.rgb,base*.85,pier);
        float cl=bx(hy,4.3,4.7,wy); diffuseColor.rgb=mix(diffuseColor.rgb,base*1.1,cl);
        float on=step(.18,r2); glow+=vec3(1.,.84,.62)*inside*gl*mix(.1,2.1*on,uNight)+sky*(.13+.5*pow(1.-max(dot(V,wn),0.),3.))*gl*(1.-uNight)+(hue*.75+lc*letters*1.1)*sg*uNight*on; mask=0.; }
      diffuseColor.rgb=mix(diffuseColor.rgb,glass,mask*.92);
      float fr=.16+.7*pow(1.-max(dot(V,wn),0.),3.); glow+=sky*fr*mask*refl*(1.-.6*uNight);
      float r=h21(id+vW.z*71.3),on=step(lit0,r)*uNight; vec3 tint=mix(vec3(1.,.74,.42),vec3(.86,.93,1.),step(.72,fract(r*17.3))*step(1.5,st)*(1.-step(5.5,st)));
      float lum=fract(r*7.7); glow+=tint*mix(on*(.10+.62*lum*lum),uNight*(1.-lit0)*.36,far)*mask*(st>10.5&&st<11.5?.55:1.);
    } else if(st>-1.5){ float n=h21(floor(vWP.xz*.7))*.10+h21(floor(vWP.xz*3.))*.07*(1.-smoothstep(40.,160.,dist)); diffuseColor.rgb*=.9+n; }
    else { float q=along*0.+vWP.y*3.2,wq=fwidth(q); diffuseColor.rgb*=1.-.2*smoothstep(.3,.5,abs(fract(q)-.5))*(1.-smoothstep(.3,.8,wq)); }` });
}

const V2 = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push({ x: a[i] / 10, y: a[i + 1] / 10 }); return o; };
const areaOf = (r) => { let s = 0; for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a.x * b.y - b.x * a.y; } return s / 2; };
/** Tightest box around a ring: centre, long axis, half sizes. */
export function obb(r) {
  let best = null; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 0.4) continue; const ux = (b.x - a.x) / L, uz = (b.y - a.y) / L; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const p of r) { const u = p.x * ux + p.y * uz, v = -p.x * uz + p.y * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } const A = (u1 - u0) * (v1 - v0); if (!best || A < best.A) best = { A, ux, uz, u0, u1, v0, v1 }; }
  if (!best) return { x: r[0].x, y: r[0].y, ux: 1, uz: 0, a: 1, b: 1 }; let { ux, uz, u0, u1, v0, v1 } = best; const u = (u0 + u1) / 2, v = (v0 + v1) / 2, x = u * ux - v * uz, y = u * uz + v * ux; let a = (u1 - u0) / 2, b = (v1 - v0) / 2; if (b > a) { [a, b] = [b, a]; [ux, uz] = [-uz, ux]; } return { x, y, ux, uz, a, b };
}
function clip(p, f) { const o = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], A = f(a), B = f(b); if (A >= 0) o.push(a); if ((A > 0 && B < 0) || (A < 0 && B > 0)) { const t = A / (A - B); o.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); } } return o; }

/** Writes walls, roofs and arbitrary three.js geometry into merged chunks that share the facade material. */
export class Mason {
  constructor(bounds) { [this.X0, this.Z0] = bounds; this.chunks = new Map(); }
  at(x, z) { const k = `${Math.floor((x - this.X0) / CH)},${Math.floor((z - this.Z0) / CH)}`; return this.chunks.get(k) ?? this.chunks.set(k, { pos: [], nor: [], col: [], w: [], idx: [] }).get(k); }
  tri(c, a, b, d, col, s = 0, st = -1, up = true) {
    let nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    if (up && ny < 0) { [b, d] = [d, b]; nx = -nx; ny = -ny; nz = -nz; } const L = Math.hypot(nx, ny, nz); if (L < 1e-7) return; const k = c.pos.length / 3; c.pos.push(...a, ...b, ...d);
    const cw = CELL[st] ?? [1, 1], al = Math.hypot(nx, nz) || 1, tx = -nz / al, tz = nx / al; for (const p of [a, b, d]) { c.nor.push(nx / L, ny / L, nz / L); c.col.push(...col); c.w.push(al > 0.02 * L ? (p[0] * tx + p[2] * tz) / cw[0] : p[0] / cw[0], (ny / L > 0.7 ? p[2] : p[1]) / cw[1], s, st); } c.idx.push(k, k + 1, k + 2);
  }
  /** Vertical walls round a ring; top may vary per point. */
  walls(c, ring, lo, top, base, s, style, col) {
    const cell = CELL[style % 16] ?? [4, 4], T = typeof top === 'function' ? top : () => top;
    for (let i = 0, n = ring.length; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n], L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 0.03) continue; const ta = T(a), tb = T(b); if (ta - lo < 0.02 && tb - lo < 0.02) continue;
      const nx = (b.y - a.y) / L, nz = -(b.x - a.x) / L, k = c.pos.length / 3, nc = Math.max(1, Math.round(L / cell[0])), ref = Math.max(0.5, base - lo), nf = Math.max(1, Math.round(ref / cell[1])), st = (L < 1.6 || ref < 2.2) && style % 16 < 9 && style % 16 !== 7 ? 4 : style, u0 = i * 37;
      c.pos.push(a.x, lo, a.y, b.x, lo, b.y, b.x, tb, b.y, a.x, ta, a.y); for (let q = 0; q < 4; q++) { c.nor.push(nx, 0, nz); c.col.push(...col); }
      c.w.push(u0, 0, s, st, u0 + nc, 0, s, st, u0 + nc, (nf * (tb - lo)) / ref, s, st, u0, (nf * (ta - lo)) / ref, s, st); c.idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    }
  }
  cap(c, r, H, y, col, s, up = true, st = -1) {
    const flat = r.concat(...H), k = c.pos.length / 3, cw = CELL[st] ?? [1, 1]; for (const p of flat) { c.pos.push(p.x, y, p.y); c.nor.push(0, up ? 1 : -1, 0); c.col.push(...col); c.w.push(p.x / cw[0], p.y / cw[1], s, st); }
    const v = (p) => new THREE.Vector2(p.x, p.y); for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(r.map(v), H.map((h) => h.map(v)))) { const A = flat[a], B = flat[b], D = flat[d], w = (B.x - A.x) * (D.y - A.y) - (B.y - A.y) * (D.x - A.x) > 0; w === up ? c.idx.push(k + a, k + d, k + b) : c.idx.push(k + a, k + b, k + d); }
  }
  /** A complete block: walls plus any OSM roof shape. Colours are linear rgb triples. */
  prism(r, lo, top, { style = 4, col = [0.6, 0.6, 0.58], roof = 0, rh = 0, seed = 0, H = [], rcol, dir = -1, glass = false, plain = false } = {}) {
    if (areaOf(r) < 0) r = r.slice().reverse(); const o = obb(r); let cx = 0, cz = 0; for (const p of r) { cx += p.x / r.length; cz += p.y / r.length; }
    const c = this.at(cx, cz), s = seed / 9999, eave = roof ? top - rh : top, rc = rcol ?? (roof ? lin(s < 0.5 ? '#4b4642' : '#5d4a42') : col.map((v) => v * 0.35 + 0.17)), rs = glass ? 11 : roof ? -2 : -1, facet = (a, b, d) => this.tri(c, a, b, d, rc, s, rs), P = (p, y) => [p.x, y, p.y];
    const slab = (poly, f) => { if (poly.length < 3) return; for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p.x, p.y)), [])) facet(P(poly[a], f(poly[a])), P(poly[b], f(poly[b])), P(poly[d], f(poly[d]))); };
    const across = dir === -2; let X = o; if (across) X = { ...o, ux: -o.uz, uz: o.ux, a: o.b, b: o.a }; else if (dir >= 0 && (roof === 1 || roof === 6)) { const d = (dir * Math.PI) / 180, dx = Math.sin(d), dz = -Math.cos(d); if (Math.abs(dx * o.ux + dz * o.uz) > 0.7071) X = { ...o, ux: -o.uz, uz: o.ux, a: o.b, b: o.a }; } const V = (p) => -(p.x - X.x) * X.uz + (p.y - X.y) * X.ux;
    if (roof === 1 || roof === 6) { // ridge along the long side; barrel vaults use the same slicing with more bands
      const n = roof === 1 ? 2 : 8, cuts = []; for (let i = 0; i <= n; i++) cuts.push(roof === 1 ? -X.b + (i * 2 * X.b) / n : -X.b * Math.cos((i * Math.PI) / n)); const hf = (p) => { const t = Math.min(1, Math.abs(V(p)) / X.b); return eave + rh * (roof === 1 ? 1 - t : Math.sqrt(Math.max(0, 1 - t * t))); };
      const ring = []; r.forEach((a, i) => { const b = r[(i + 1) % r.length], va = V(a), vb = V(b); ring.push(a); const m = cuts.slice(1, -1).filter((q) => (va < q - 1e-4 && vb > q + 1e-4) || (va > q + 1e-4 && vb < q - 1e-4)); if (vb < va) m.reverse(); for (const q of m) { const t = (q - va) / (vb - va); ring.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); } });
      this.walls(c, ring, lo, hf, eave, s, style, col); for (let i = 1; i <= n; i++) slab(clip(clip(r, (p) => V(p) - cuts[i - 1] + (i === 1 ? 0.01 : 0)), (p) => cuts[i] - V(p) + (i === n ? 0.01 : 0)), hf); H = []; }
    else if (roof === 4) { const d = (Math.max(0, dir) * Math.PI) / 180, dx = Math.sin(d), dz = -Math.cos(d), pr = r.map((p) => p.x * dx + p.y * dz), m0 = Math.min(...pr), m1 = Math.max(...pr), hf = (p) => top - (rh * (p.x * dx + p.y * dz - m0)) / (m1 - m0 || 1); this.walls(c, r, lo, hf, eave, s, style, col); slab(r, hf); }
    else {
      this.walls(c, r, lo, eave, eave, s, style, col); for (const h of H) this.walls(c, h, lo, eave, eave, s, style, col);
      if (roof === 5 || roof === 7) { const keep = Math.max(0, o.a - o.b) / o.a, img = r.map((p) => { const u = (p.x - o.x) * o.ux + (p.y - o.y) * o.uz, v = -(p.x - o.x) * o.uz + (p.y - o.y) * o.ux, q = roof === 5 ? [u * keep, 0] : [u * (1 - Math.min(0.35, rh * 0.45 / o.a)), v * (1 - Math.min(0.35, rh * 0.45 / o.b))]; return { x: o.x + q[0] * o.ux - q[1] * o.uz, y: o.y + q[0] * o.uz + q[1] * o.ux }; }); for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length; facet(P(r[i], eave), P(r[j], eave), P(img[j], top)); facet(P(r[i], eave), P(img[j], top), P(img[i], top)); } if (roof === 7) this.cap(c, img, [], top, rc, s); }
      else if (roof === 2 || roof === 3) { const rings = roof === 2 ? [[1, 0], [0, 1]] : [[1, 0], [0.966, 0.259], [0.866, 0.5], [0.707, 0.707], [0.5, 0.866], [0.259, 0.966], [0, 1]], at = (p, [k, y]) => [cx + (p.x - cx) * k, eave + rh * y, cz + (p.y - cz) * k]; for (let q = 1; q < rings.length; q++) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; facet(at(a, rings[q - 1]), at(b, rings[q - 1]), at(b, rings[q])); if (rings[q][0]) facet(at(a, rings[q - 1]), at(b, rings[q]), at(a, rings[q])); } }
      else { this.cap(c, r, H, top, rc, s, true, glass ? 11 : -1); const A = Math.abs(areaOf(r)), t = style % 16;
        if (!plain && (t === 1 || t === 8) && lo < 1 && top > 6 && top < 45 && A > 70) { const n = r.length, off = r.map((p, i) => { const a = r[(i + n - 1) % n], b = r[(i + 1) % n], l1 = Math.hypot(p.x - a.x, p.y - a.y) || 1, l2 = Math.hypot(b.x - p.x, b.y - p.y) || 1, x1 = (p.y - a.y) / l1, y1 = -(p.x - a.x) / l1, x2 = (b.y - p.y) / l2, y2 = -(b.x - p.x) / l2, m = Math.max(0.5, 1 + x1 * x2 + y1 * y2); return { x: p.x + ((x1 + x2) / m) * 0.35, y: p.y + ((y1 + y2) / m) * 0.35 }; }), cc = col.map((v) => Math.min(1, v * 1.22 + 0.02)); this.walls(c, off, top - 0.75, top + 0.4, top + 0.4, s, 4, cc); this.cap(c, off, [], top + 0.02, rc, s); }
        if (!plain && !glass && A > 260 && top - lo > 9 && t !== 8 && t !== 10 && t !== 11 && t !== 9) { const big = top > 30, w = Math.min(o.b * (big ? 1.1 : 0.5), 13), l = Math.min(o.a * (big ? 0.95 : 0.35), 20), hh = big ? 4.6 : 2.2, dx = big ? 0 : (rnd(seed) - 0.5) * o.a * 0.6, bx = (u, v) => ({ x: o.x + (u + dx) * o.ux - v * o.uz, y: o.y + (u + dx) * o.uz + v * o.ux }), q = [bx(-l / 2, -w / 2), bx(l / 2, -w / 2), bx(l / 2, w / 2), bx(-l / 2, w / 2)]; if (q.every((p) => THREE.ShapeUtils && inRing(p, r))) { const g = col.map((v) => v * 0.55 + 0.2); this.walls(c, q, top, top + hh, top + hh, s, 4, g); this.cap(c, q, [], top + hh, g.map((v) => v * 0.8), s); } } }
    }
    if (lo > 1) this.cap(c, r, H, lo, col.map((v) => v * 0.7), s, false);
  }
  /** Merge any three.js geometry, already placed in world space. */
  add(g, col, st = -1, s = 0) {
    if (g.index) g = g.toNonIndexed(); if (!g.attributes.normal) g.computeVertexNormals(); const p = g.attributes.position.array, n = g.attributes.normal.array, c = this.at(p[0], p[2]), k = c.pos.length / 3, cw = CELL[st] ?? [1, 1];
    for (let i = 0; i < p.length; i += 3) { c.pos.push(p[i], p[i + 1], p[i + 2]); c.nor.push(n[i], n[i + 1], n[i + 2]); c.col.push(...col); const l = Math.hypot(n[i], n[i + 2]) || 1; c.w.push(((-p[i] * n[i + 2] + p[i + 2] * n[i]) / l) / cw[0], p[i + 1] / cw[1], s, st); c.idx.push(k + i / 3); }
  }
  build() {
    const mat = buildingMaterial(), group = new THREE.Group(); group.name = 'city'; let tris = 0;
    for (const c of this.chunks.values()) { const g = geom({ pos: c.pos, nor: c.nor, col: c.col, idx: c.idx, extra: { aW: [c.w, 4] } }); g.computeBoundingSphere(); const me = new THREE.Mesh(g, mat); me.castShadow = me.receiveShadow = true; me.matrixAutoUpdate = false; group.add(me); tris += c.idx.length / 3; }
    group.userData = { tris, chunks: this.chunks.size, mat }; return group;
  }
}
export function inRing(q, r) { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].y > q.y) !== (r[j].y > q.y) && q.x < ((r[j].x - r[i].x) * (q.y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) k = !k; return k; }

export function buildCity(data, M) {
  for (const [h, m, code, roof, rh, seed, colour, fp, holes, rcol = -1, dir = -1] of data.buildings) {
    const r = V2(fp), style = code % 16, s = seed / 9999; let top = h / 10, lo = m / 10, cx = 0, cz = 0; for (const p of r) { cx += p.x / r.length; cz += p.y / r.length; }
    const gy = groundY(cx, cz); if (gy > 0.05) { top += gy; if (lo > 0) lo += gy; }
    const pal = PAL[style], raw = lin(colour >= 0 ? colour : pal[Math.floor(s * pal.length * 0.999)]), lum = raw[0] * 0.3 + raw[1] * 0.59 + raw[2] * 0.11, base = style === 5 ? raw : raw.map((v) => v * 0.84 + lum * 0.16 + 0.022), j = 0.93 + 0.14 * rnd(seed);
    M.prism(r, lo, top, { style: code, col: base.map((v) => v * j), roof, rh: rh / 10, seed, H: (holes || []).map(V2), rcol: rcol >= 0 ? lin(rcol) : undefined, dir, glass: rcol === -2 });
  }
}

/** 2 m occupancy grid of building footprints, used for bus collisions. */
export function solidGrid(data, edges = [], water = []) {
  const S = 2, [X0, Z0, X1, Z1] = data.bounds, W = Math.ceil((X1 - X0) / S), H = Math.ceil((Z1 - Z0) / S), g = new Uint8Array(W * H);
  for (const b of [...data.buildings, ...water.map((r) => [0, 0, 0, 0, 0, 0, 0, r])]) {
    if (b[1] > 45) continue; const r = b[7], n = r.length / 2; let z0 = 1e9, z1 = -1e9; for (let i = 0; i < n; i++) { z0 = Math.min(z0, r[i * 2 + 1] / 10); z1 = Math.max(z1, r[i * 2 + 1] / 10); }
    for (let j = Math.max(0, Math.floor((z0 - Z0) / S)); j <= Math.min(H - 1, Math.floor((z1 - Z0) / S)); j++) {
      const z = Z0 + (j + 0.5) * S, xs = []; for (let i = 0; i < n; i++) { const k = (i + 1) % n, az = r[i * 2 + 1] / 10, bz = r[k * 2 + 1] / 10; if (az > z !== bz > z) xs.push(r[i * 2] / 10 + ((r[k * 2] - r[i * 2]) / 10) * ((z - az) / (bz - az))); }
      xs.sort((a, b) => a - b); for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil((xs[q] - X0) / S - 0.5)); i <= Math.min(W - 1, Math.floor((xs[q + 1] - X0) / S - 0.5)); i++) g[j * W + i] = 1;
    }
  }
  for (const e of edges) for (let k = 1; k < e.p.length; k++) { // carriageways are always clear, even where a footprint overlaps one
    const a = e.p[k - 1], b = e.p[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, h = e.w / 2 + 0.6; for (let d = 0; d <= L; d += 1) for (let o = -h; o <= h; o += 1) { const i = Math.floor((a[0] + ((b[0] - a[0]) * d - (b[1] - a[1]) * o) / L - X0) / S), j = Math.floor((a[1] + ((b[1] - a[1]) * d + (b[0] - a[0]) * o) / L - Z0) / S); if (i >= 0 && j >= 0 && i < W && j < H) g[j * W + i] = 0; }
  }
  return (x, z) => { const i = Math.floor((x - X0) / S), j = Math.floor((z - Z0) / S); return i >= 0 && j >= 0 && i < W && j < H && g[j * W + i] === 1; };
}

