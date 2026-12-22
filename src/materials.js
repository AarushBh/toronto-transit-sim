import * as THREE from 'three';
// Uniforms shared by every material: one place to drive night, weather and tunnels.
export const G = {
  uNight: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 }, uTime: { value: 0 },
  uZenith: { value: new THREE.Color('#6fa3d8') }, uHorizon: { value: new THREE.Color('#cfe0ea') },
  uHead: { value: new THREE.Vector3() }, uHeadDir: { value: new THREE.Vector3(0, 0, 1) }, uHeadOn: { value: 1 },
};
export const HASH = `float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}`;
/** Lambert material with world normal, snow / wet handling and optional extra shader code. */
export function lit(opts = {}, x = {}) {
  const m = new THREE.MeshLambertMaterial(opts);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, x.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWN;varying vec3 vWP;${x.vPars ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${x.vMain ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        mat4 wm=modelMatrix;
        #ifdef USE_INSTANCING
        wm=modelMatrix*instanceMatrix;
        #endif
        vWN=mat3(wm)*normal; vWP=(wm*vec4(transformed,1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vWN;varying vec3 vWP;uniform float uNight,uSnow,uWet,uTime;uniform vec3 uZenith,uHorizon;${HASH}${x.fPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 wn=normalize(vWN); vec3 glow=vec3(0.);
        ${x.fMain ?? ''}
        ${x.noWeather ? '' : `float sn=uSnow*smoothstep(.45,.8,wn.y)*(.82+.18*h21(floor(vWP.xz*1.5)))${x.snowK ? `*${x.snowK}` : ''}; diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.28*uWet*step(.5,wn.y)),vec3(.86,.89,.93),sn);`}`)
      .replace('#include <fog_fragment>', '').replace('#include <tonemapping_fragment>', '#include <fog_fragment>\n#include <tonemapping_fragment>')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=glow;');
    x.after?.(s);
  };
  m.customProgramCacheKey = () => x.key ?? 'lit';
  return m;
}
export const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
export function geom(o) { // {pos, nor?, col?, idx?, extra:{name:[array,size]}}
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  if (o.nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3)); if (o.col) g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
  for (const [k, [a, n]] of Object.entries(o.extra ?? {})) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  if (o.idx) g.setIndex(o.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(o.idx, 1) : new THREE.Uint16BufferAttribute(o.idx, 1)); return g;
}
export const rnd = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
