// Downloads raw OpenStreetMap data for the bounded downtown area.
//   npm run data:osm                 tiled requests to the OSM API (default)
//   npm run data:osm -- --overpass   one query to an Overpass mirror instead
import fs from 'node:fs/promises';
import path from 'node:path';
import { BBOX, RAW, UA } from './config.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Mirrors sometimes answer 200 with an HTML error page, so validate the body too.
async function getJSON(url, init = {}, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(60000) });
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 120)}`);
      const j = JSON.parse(text);
      if (!Array.isArray(j.elements)) throw new Error('no elements in reply');
      return j.elements;
    } catch (e) {
      if (i >= tries) throw e;
      console.warn(`  retry ${i}: ${e.message}`);
      await sleep(1500 * 2 ** i);
    }
  }
}

async function viaOverpass() {
  const b = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
  const q = `[out:json][timeout:120];nwr(${b});(._;>;);out body;`;
  for (const host of ['https://overpass-api.de', 'https://overpass.kumi.systems', 'https://overpass.private.coffee']) {
    try {
      return await getJSON(`${host}/api/interpreter`, { method: 'POST', body: new URLSearchParams({ data: q }) }, 2);
    } catch (e) { console.warn(`${host}: ${e.message}`); }
  }
  throw new Error('every Overpass mirror failed');
}

async function viaApi() {
  const cols = 4, rows = 5, tiles = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const dx = (BBOX.e - BBOX.w) / cols, dy = (BBOX.n - BBOX.s) / rows;
    tiles.push([BBOX.w + c * dx, BBOX.s + r * dy, BBOX.w + (c + 1) * dx, BBOX.s + (r + 1) * dy].map((v) => v.toFixed(5)));
  }
  const all = []; let next = 0, done = 0;
  const worker = async () => {
    while (next < tiles.length) {
      const t = tiles[next++];
      const els = await getJSON(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${t.join(',')}`);
      for (const e of els) all.push(e);
      console.log(`tile ${++done}/${tiles.length}: ${els.length} elements`);
    }
  };
  await Promise.all([worker(), worker(), worker()]); // stay polite: 3 at a time
  return all;
}

const els = process.argv.includes('--overpass') ? await viaOverpass() : await viaApi();
const seen = new Set(), out = [];
for (const e of els) {
  const k = e.type[0] + e.id;
  if (seen.has(k)) continue;
  seen.add(k);
  out.push({ type: e.type, id: e.id, lat: e.lat, lon: e.lon, nodes: e.nodes, members: e.members, tags: e.tags });
}
await fs.mkdir(RAW, { recursive: true });
await fs.writeFile(path.join(RAW, 'osm.json'), JSON.stringify(out));
console.log(`saved ${out.length} unique elements to data/raw/osm.json`);
