import { fileURLToPath } from 'node:url';
import path from 'node:path';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RAW = path.join(ROOT, 'data/raw');
export const OUT = path.join(ROOT, 'public/data');
// Waterfront -> just north of Bloor, Bathurst -> St Lawrence Market.
export const BBOX = { s: 43.6335, n: 43.6715, w: -79.4125, e: -79.3672 };
// Local metric frame: metres east (+x) / south (+z) of Union Station.
export const ORIGIN = { lat: 43.6453, lon: -79.3806 };
const KY = 111132.9 - 559.8 * Math.cos(2 * ORIGIN.lat * Math.PI / 180);
const KX = 111412.8 * Math.cos(ORIGIN.lat * Math.PI / 180) - 93.5 * Math.cos(3 * ORIGIN.lat * Math.PI / 180);
export const project = (lat, lon) => [(lon - ORIGIN.lon) * KX, -(lat - ORIGIN.lat) * KY];
export const UA = 'toronto-transit-sim/0.1';
