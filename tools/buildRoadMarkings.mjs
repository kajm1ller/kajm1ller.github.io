/**
 * tools/buildRoadMarkings.mjs
 *
 * Bakes the town's road markings, US style (tools/roadMarkingsCore.mjs), from the OSM extract /mapfinal was exported
 * from (newmap2/OSM2World-latest-bin/map.osm). OSM2World painted every road as white dashed lanes (European, and with
 * no yellow anywhere, so every street read as one-way); the game drops those (mapLoader.js) and draws these instead
 * (js/game/roadMarkings.js). The rest of Ohio: tools/ohio/buildOhioRoadMarkings.mjs.
 *
 * Usage: node tools/buildRoadMarkings.mjs  ->  js/game/data/roadMarkings.json
 *   { lines: [[kind, elevated, x0, z0, x1, z1, ...], ...] } in decimetres; kind 0 white solid, 1 white dashed,
 *   2 yellow solid, 3 yellow dashed, 4 stop bar
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { bakeMarkings, controlOf } from './roadMarkingsCore.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OSM_FILE = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const OUT_FILE = path.join(ROOT, process.argv[2] || 'js/game/data/roadMarkings.json');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // = ANOTHERMAPO_CONFIG.MAP_OFFSET in mapLoader.js (as buildStreetMap.mjs)

const osm = fs.readFileSync(OSM_FILE, 'utf8');
const bm = /<bounds minlat="([-\d.]+)" minlon="([-\d.]+)" maxlat="([-\d.]+)" maxlon="([-\d.]+)"/.exec(osm);
const LAT0 = (parseFloat(bm[1]) + parseFloat(bm[3])) / 2;
const LON0 = (parseFloat(bm[2]) + parseFloat(bm[4])) / 2;
const R = 6378137, D2R = Math.PI / 180, KM = R * Math.cos(LAT0 * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(LAT0);
const project = (lat, lon) => [(lon - LON0) * D2R * KM + MAP_OFFSET.x, -(mercY(lat) - Y0) * KM + MAP_OFFSET.z];

function parseTags(body) {
    const tags = {};
    const re = /<tag k="([^"]*)" v="([^"]*)"\s*\/>/g;
    let m;
    while (body && (m = re.exec(body))) tags[m[1]] = m[2];
    return tags;
}

// ---- nodes (positions, and the stop signs / signals among them) ----
const nodes = new Map();
const control = new Map();     // node id -> { kind: 'stop' | 'signals', dir }
{
    const re = /<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"[^>]*?(\/>|>([\s\S]*?)<\/node>)/g;
    let m;
    while ((m = re.exec(osm))) {
        nodes.set(m[1], project(parseFloat(m[2]), parseFloat(m[3])));
        if (m[4]) {
            const t = parseTags(m[4]);
            const c = controlOf(t);
            if (c) control.set(m[1], c);
        }
    }
}

const ways = [];
{
    const re = /<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g;
    let m;
    while ((m = re.exec(osm))) ways.push({ id: m[1], tags: parseTags(m[2]), refs: [...m[2].matchAll(/<nd ref="(\d+)"\/>/g)].map((n) => n[1]) });
}
const { lines, stretches, bars } = bakeMarkings({ ways, pos: (r) => nodes.get(r), control });
fs.writeFileSync(OUT_FILE, JSON.stringify({ lines }));
console.log(`${stretches} stretches of marked road, ${lines.length} lines (${bars} stop bars) -> ${path.relative(ROOT, OUT_FILE)} (${(fs.statSync(OUT_FILE).size / 1e6).toFixed(2)} MB)`);
