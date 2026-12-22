// Downloads the current TTC GTFS feed from City of Toronto Open Data.
// The zip is looked up through the CKAN catalogue so the link never goes stale.
import fs from 'node:fs/promises';
import path from 'node:path';
import { RAW, UA } from './config.mjs';

const API = 'https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=ttc-routes-and-schedules';
const file = path.join(RAW, 'ttc_gtfs.zip');
await fs.mkdir(RAW, { recursive: true });
const pkg = await (await fetch(API, { headers: { 'User-Agent': UA } })).json();
const res = pkg.result.resources.find((r) => r.format === 'ZIP');
if (!res) throw new Error('no GTFS zip in the catalogue entry');
const have = await fs.stat(file).catch(() => null);
if (have && have.size === res.size && !process.argv.includes('--force')) {
  console.log('GTFS zip already up to date');
} else {
  console.log(`downloading ${(res.size / 1e6).toFixed(0)} MB (updated ${res.last_modified})`);
  const r = await fetch(res.url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  await fs.writeFile(file, Buffer.from(await r.arrayBuffer()));
  console.log('saved data/raw/ttc_gtfs.zip');
}
