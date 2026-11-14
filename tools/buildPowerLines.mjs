/**
 * tools/buildPowerLines.mjs
 *
 * Bakes the overhead power lines from the OSM extract /mapfinal was exported from
 * (newmap2/OSM2World-latest-bin/map.osm) for js/game/powerLines.js, which draws them itself (mapPartParse.js
 * drops OSM2World's Powerpole / PowerMinorLine / PowerLine objects):
 *   poles: [x*10, z*10, kind, ...]  kind 0 distribution pole, 1 sub-transmission pole (power=line on poles),
 *                                   2 tower / portal (OSM2World's tower stays in the map; only the wires hang off it)
 *   spans: [a, b, line, ...]        pole indices, line 1 for power=line, 0 for minor_line
 *
 * Usage: node tools/buildPowerLines.mjs  ->  js/game/data/powerLines.json
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OSM_FILE = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const OUT_FILE = path.join(ROOT, 'js/game/data/powerLines.json');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // ANOTHERMAPO_CONFIG.MAP_OFFSET (mapLoader.js)

const osm = fs.readFileSync(OSM_FILE, 'utf8');
const bm = /<bounds minlat="([-\d.]+)" minlon="([-\d.]+)" maxlat="([-\d.]+)" maxlon="([-\d.]+)"/.exec(osm);
const LAT0 = (parseFloat(bm[1]) + parseFloat(bm[3])) / 2;
const LON0 = (parseFloat(bm[2]) + parseFloat(bm[4])) / 2;
const R = 6378137, D2R = Math.PI / 180;
const K = R * Math.cos(LAT0 * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(LAT0);
const project = (lat, lon) => [(lon - LON0) * D2R * K + MAP_OFFSET.x, -(mercY(lat) - Y0) * K + MAP_OFFSET.z];

// every node's position, and the power=* ones' kind
const pos = new Map(), power = new Map();
{
    const re = /<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"[^>]*?(\/>|>([\s\S]*?)<\/node>)/g;
    let m;
    while ((m = re.exec(osm))) {
        pos.set(m[1], project(parseFloat(m[2]), parseFloat(m[3])));
        const p = m[5] && /k="power" v="([^"]+)"/.exec(m[5]);
        if (p) power.set(m[1], p[1]);
    }
}

const poles = [], index = new Map(), spans = [];
const poleOf = (id, line) => {
    let i = index.get(id);
    if (i !== undefined) {
        if (line && poles[i * 3 + 2] === 0) poles[i * 3 + 2] = 1;
        return i;
    }
    const p = pos.get(id);
    if (!p) return -1;
    const t = power.get(id);
    const kind = t === 'tower' || t === 'portal' ? 2 : line ? 1 : 0;
    i = poles.length / 3;
    poles.push(Math.round(p[0] * 10), Math.round(p[1] * 10), kind);
    index.set(id, i);
    return i;
};
{
    const re = /<way id="\d+"[^>]*>([\s\S]*?)<\/way>/g;
    let m;
    while ((m = re.exec(osm))) {
        const t = /k="power" v="(line|minor_line)"/.exec(m[1]);
        if (!t || /k="location" v="underground"/.test(m[1])) continue;
        const line = t[1] === 'line' ? 1 : 0;
        const refs = [...m[1].matchAll(/<nd ref="(\d+)"/g)].map((x) => poleOf(x[1], line)).filter((i) => i >= 0);
        for (let k = 1; k < refs.length; k++) if (refs[k] !== refs[k - 1]) spans.push(refs[k - 1], refs[k], line);
    }
}
// poles standing on their own (no mapped line through them)
for (const [id, t] of power) if (t === 'pole') poleOf(id, 0);

fs.writeFileSync(OUT_FILE, JSON.stringify({ poles, spans }));
console.log(`${poles.length / 3} poles, ${spans.length / 3} spans -> ${path.relative(ROOT, OUT_FILE)}`);
