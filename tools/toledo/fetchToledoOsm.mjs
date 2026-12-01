#!/usr/bin/env node
/**
 * Downloads the OSM data for Toledo, its inner suburbs and the I-75 corridor down to the
 * Bowling Green map (whose extract ends at lat 41.4497), in tiles from Overpass, into
 * .cache/toledo/raw/tile_<row>_<col>.osm. Tiles already downloaded are kept.
 * Next step: node tools/toledo/splitToledoOsm.mjs
 *
 *   node tools/toledo/fetchToledoOsm.mjs [--url=https://overpass-api.de/api/interpreter]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { TOLEDO_BBOX, FETCH_GRID } from './toledoConfig.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, '.cache/toledo/raw');
const URL_ARG = process.argv.find((a) => a.startsWith('--url='));
const OVERPASS = URL_ARG ? URL_ARG.slice(6) : 'https://overpass-api.de/api/interpreter';
fs.mkdirSync(OUT, { recursive: true });

const { minLat, minLon, maxLat, maxLon } = TOLEDO_BBOX;
const dLat = (maxLat - minLat) / FETCH_GRID.rows, dLon = (maxLon - minLon) / FETCH_GRID.cols;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let r = 0; r < FETCH_GRID.rows; r++) {
    for (let c = 0; c < FETCH_GRID.cols; c++) {
        const file = path.join(OUT, `tile_${r}_${c}.osm`);
        if (fs.existsSync(file) && fs.statSync(file).size > 1000) continue;
        const s = (minLat + r * dLat).toFixed(5), n = (minLat + (r + 1) * dLat).toFixed(5);
        const w = (minLon + c * dLon).toFixed(5), e = (minLon + (c + 1) * dLon).toFixed(5);
        const q = `[out:xml][timeout:900][maxsize:2000000000];(nwr(${s},${w},${n},${e}););(._;>;);out body;`;
        for (let attempt = 1; ; attempt++) {
            const t0 = Date.now();
            try {
                const res = await fetch(OVERPASS, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'osm-map-bake/1.0' },
                    body: 'data=' + encodeURIComponent(q),
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const text = await res.text();
                if (!text.includes('</osm>') || text.includes('runtime error')) throw new Error('incomplete answer: ' + text.slice(-300));
                fs.writeFileSync(file + '.part', text);
                fs.renameSync(file + '.part', file);
                console.log(`tile ${r},${c}: ${(text.length / 1e6).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
                break;
            } catch (err) {
                console.warn(`tile ${r},${c} attempt ${attempt} failed: ${err.message}`);
                if (attempt >= 6) throw err;
                await sleep(30000 * attempt);
            }
        }
        await sleep(5000);
    }
}
console.log('all tiles in', OUT);
