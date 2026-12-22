// Places you can choose to start at. x east, z south, in metres from Union Station; a, r and h set the preview camera.
export const PLACES = [
  { id: 'union', short: 'Union Station', a: 3.3, name: 'Union Station', about: 'The main train station, by the CN Tower', x: 0, z: 40, r: 230, h: 110 },
  { id: 'cn', short: 'CN Tower', name: 'CN Tower and Rogers Centre', about: 'The tower and the Blue Jays stadium', x: -600, z: 340, r: 620, h: 260, ty: 170 },
  { id: 'cityhall', short: 'City Hall', a: 0.15, name: 'City Hall', about: 'Nathan Phillips Square and the TORONTO sign', x: -235, z: -830, r: 190, h: 85 },
  { id: 'dundas', short: 'Yonge-Dundas', a: 0.6, name: 'Yonge-Dundas Square', about: 'Now Sankofa Square: big screens, Eaton Centre', x: 27, z: -1207, r: 150, h: 80 },
  { id: 'market', short: 'Old Town', a: -1.0, name: 'St. Lawrence Market', about: 'Near the Flatiron building and Berczy Park', x: 440, z: -300, r: 200, h: 85 },
  { id: 'harbour', short: 'Harbourfront', a: 0.15, name: 'Harbourfront', about: 'The lake, boats and beaches', x: -380, z: 640, r: 280, h: 75 },
  { id: 'chinatown', short: 'Chinatown', name: 'Chinatown and Kensington Market', about: 'Spadina Avenue at Dundas', x: -1330, z: -1010, r: 200, h: 90 },
  { id: 'queenw', short: 'Queen West', name: 'Queen Street West', about: 'Shops, music bars and OCAD University', x: -880, z: -640, r: 230, h: 100 },
  { id: 'queenspark', short: "Queen's Park", a: 0.2, name: "Queen's Park", about: 'The Ontario parliament buildings', x: -893, z: -1919, r: 210, h: 90 },
  { id: 'rom', short: 'ROM', a: 3.5, name: 'Royal Ontario Museum', about: 'The crystal-shaped museum on Bloor', x: -1137, z: -2488, r: 170, h: 95 },
  { id: 'uoft', short: 'U of T', name: 'University of Toronto', about: 'Robarts Library and St. George campus', x: -1525, z: -2130, r: 230, h: 110 },
  { id: 'exhibition', short: 'Exhibition', a: -1.2, name: 'Exhibition Place', about: "The Princes' Gates, out west", x: -2330, z: 1168, r: 170, h: 70 },
  { id: 'village', short: 'The Village', name: 'The Village', about: 'Church and Wellesley, northeast of downtown', x: 250, z: -2330, r: 260, h: 120 },
];

/** Every line and direction that can start near a place in the given kind of vehicle, best first. */
export function startsAt(net, mode, place) {
  const out = [], o = {};
  for (const p of net.paths) {
    if (p.mode !== mode) continue; let best = null;
    for (let k = 0; k < p.stops.length - 2; k++) { p.chain.point(p.stops[k].s, o); const d = Math.hypot(o.x - place.x, o.z - place.z); if (!best || d < best.d) best = { path: p, k, d, left: p.stops.length - 1 - k }; }
    if (!best || best.d > (mode === 'subway' ? 520 : 420)) continue;
    const twin = out.findIndex((q) => q.path.line === p.line && q.path.dir === p.dir); // short-turn versions of the same trip
    if (twin < 0) out.push(best); else if (best.left > out[twin].left) out[twin] = best;
  }
  return out.filter((q) => q.left > 2 || out.length < 3).sort((a, b) => a.d - b.d).slice(0, 4);
}

/** Famous places a trip will pass after the starting stop, in order. */
export function passes(path, k, skip) {
  const out = [], o = {}; for (const s of path.stops.slice(k + 1)) { path.chain.point(s.s, o); for (const p of PLACES) if (p.id !== skip && !out.includes(p) && Math.hypot(o.x - p.x, o.z - p.z) < 330) out.push(p); }
  return out;
}
