/**
 * tools/buildRailLines.mjs
 *
 * Bakes the railway lines trains run on (js/game/train.js) from the OSM extract /mapfinal was exported from
 * (newmap2/OSM2World-latest-bin/map.osm): each running line (railway=rail without a service tag, grouped by ref /
 * name: the CSX Toledo Subdivision and the Toledo Branch) chained end to end into one polyline, cut to the world, and
 * the level crossings on it: every node it shares with a road cars drive on.
 *
 * Usage: node tools/buildRailLines.mjs  ->  js/game/data/railLines.json
 *   { lines: [{ name, pts: [x0, z0, x1, z1, ...] (dm), bridge: [i, ...] (point indices on a bridge),
 *               crossings: [[x, z, s], ...] (dm; s = distance along the line) }] }
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OSM_FILE = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const OUT_FILE = path.join(ROOT, 'js/game/data/railLines.json');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // = ANOTHERMAPO_CONFIG.MAP_OFFSET in mapLoader.js (as buildStreetMap.mjs)
const WORLD = { minX: -9975, maxX: 5925, minZ: -8968, maxZ: 7472 };
const ROADS = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
    'tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street', 'service']);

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

const nodes = new Map();
{
    const re = /<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"/g;
    let m;
    while ((m = re.exec(osm))) nodes.set(m[1], project(parseFloat(m[2]), parseFloat(m[3])));
}

const groups = new Map();        // line name -> [{ nds, bridge }]
const roadNodes = new Set();
{
    const re = /<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g;
    let m;
    while ((m = re.exec(osm))) {
        const t = parseTags(m[2]);
        const nds = [...m[2].matchAll(/<nd ref="(\d+)"\/>/g)].map((n) => n[1]).filter((id) => nodes.has(id));
        if (nds.length < 2) continue;
        if (t.highway && ROADS.has(t.highway) && t.area !== 'yes') for (const id of nds) roadNodes.add(id);
        if (t.railway === 'rail' && !t.service) {
            const key = t.ref || t.name || 'rail';
            if (!groups.has(key)) groups.set(key, { name: t.name || key, ways: [] });
            groups.get(key).ways.push({ nds, bridge: t.bridge === 'yes' });
        }
    }
}

/** Chains a line's ways into the longest run joined end to end. */
function chain(ways) {
    const left = ways.slice();
    let run = left.shift();
    let nds = run.nds.slice();
    const bridgeNodes = new Set(run.bridge ? run.nds : []);
    for (let grown = true; grown && left.length;) {
        grown = false;
        for (let i = 0; i < left.length; i++) {
            const w = left[i], a = w.nds[0], b = w.nds[w.nds.length - 1];
            const head = nds[0], tail = nds[nds.length - 1];
            let add = null;
            if (a === tail) nds = nds.concat((add = w.nds).slice(1));
            else if (b === tail) nds = nds.concat((add = w.nds.slice().reverse()).slice(1));
            else if (b === head) nds = (add = w.nds).slice(0, -1).concat(nds);
            else if (a === head) nds = (add = w.nds.slice().reverse()).slice(0, -1).concat(nds);
            if (!add) continue;
            if (w.bridge) for (const id of w.nds) bridgeNodes.add(id);
            left.splice(i, 1);
            grown = true;
            break;
        }
    }
    if (left.length) console.warn(`  ${left.length} way(s) not joined to the line`);
    return { nds, bridgeNodes };
}

const inside = ([x, z]) => x > WORLD.minX && x < WORLD.maxX && z > WORLD.minZ && z < WORLD.maxZ;
const lines = [];
for (const { name, ways } of groups.values()) {
    const { nds, bridgeNodes } = chain(ways);
    // the longest stretch inside the world
    let best = [0, -1];
    for (let i = 0, start = -1; i <= nds.length; i++) {
        const ok = i < nds.length && inside(nodes.get(nds[i]));
        if (ok && start < 0) start = i;
        if (!ok && start >= 0) {
            if (i - 1 - start > best[1] - best[0]) best = [start, i - 1];
            start = -1;
        }
    }
    const run = nds.slice(best[0], best[1] + 1);
    if (run.length < 2) continue;
    const pts = [], bridge = [], crossings = [];
    let s = 0;
    run.forEach((id, i) => {
        const [x, z] = nodes.get(id);
        if (i) s += Math.hypot(x - pts[pts.length - 2] / 10, z - pts[pts.length - 1] / 10);
        pts.push(Math.round(x * 10), Math.round(z * 10));
        if (bridgeNodes.has(id)) bridge.push(i);
        if (roadNodes.has(id) && !bridgeNodes.has(id)) crossings.push([Math.round(x * 10), Math.round(z * 10), Math.round(s * 10)]);
    });
    lines.push({ name, pts, bridge, crossings });
    console.log(`${name}: ${(s / 1000).toFixed(1)} km, ${run.length} points, ${crossings.length} crossings`);
}

fs.writeFileSync(OUT_FILE, JSON.stringify({ lines }));
console.log(`wrote ${path.relative(ROOT, OUT_FILE)} (${(fs.statSync(OUT_FILE).size / 1024).toFixed(0)} KB)`);
