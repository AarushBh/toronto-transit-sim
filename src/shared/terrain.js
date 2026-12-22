// Height field shared by the data builder and the game. Downtown is modelled flat (y = 0)
// except for the road bridges that carry streets and streetcars over the rail corridor.
const sm = (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
let zones = [];
export const setZones = (z) => { zones = z; };

function zoneAt(x, z, q) {
  const dx = x - q.x, dz = z - q.z;
  return [Math.abs(dx * q.ux + dz * q.uz), Math.abs(-dx * q.uz + dz * q.ux)];
}
/** Height of the road / track surface. */
export function surfaceY(x, z) {
  let y = 0;
  for (const q of zones) {
    const [t, l] = zoneAt(x, z, q);
    if (t > q.half + q.ramp || l > q.w1) continue;
    y = Math.max(y, q.h * sm(1 - (t - q.half) / q.ramp) * sm(1 - (l - q.w0) / (q.w1 - q.w0)));
  }
  return y;
}
/** Height of the bare ground: same as the surface, but open under the bridge spans. */
export function groundY(x, z) {
  for (const q of zones) {
    const [t, l] = zoneAt(x, z, q);
    if (t < q.half - 4 && l < q.w1) return 0;
  }
  return surfaceY(x, z);
}
export const inZone = (x, z, pad = 0) => zones.some((q) => { const [t, l] = zoneAt(x, z, q); return t < q.half + q.ramp + pad && l < q.w1 + pad; });
/** Mainline railway: at grade in the west, on the viaduct from Rogers Centre to Union and east. */
export const railY = (x) => 6 * sm((x + 760) / 330);
