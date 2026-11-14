/**
 * tools/buildBridges.mjs
 *
 * Bakes the town's bridges (every OSM way with a bridge tag: roads, railways, paths) into the header of
 * js/game/data/terrain.bin, where everything that reads the terrain finds them (terrain.js Terrain.bridges /
 * deckAt). The lidar ground is bare earth: it keeps the embankments up to a bridge but not the bridge, so without
 * these a road over the interstate followed the ground down into the cutting and up the other side.
 *
 * Ways that carry on from one another (same kind, sharing an end node) are chained, so a deck split into several
 * OSM ways still has its two real ends (abutments). Each bridge: { k: 'road' | 'rail' | 'foot', w: width m,
 * l: layer, n: name, p: [x0, z0, x1, z1, ...] game x / z in decimetres }.
 *
 * Usage: node tools/buildBridges.mjs   (run after tools/buildTerrain.mjs; re-run it if the terrain is re-baked)
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OSM_FILE = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const TERRAIN_FILE = path.join(ROOT, 'js/game/data/terrain.bin');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // = mapLoader.js ANOTHERMAPO_CONFIG.MAP_OFFSET (as buildRoadMarkings.mjs)

const ROAD_W = { motorway: 11.5, trunk: 11, primary: 10, secondary: 9.5, tertiary: 9, unclassified: 7.5, residential: 7.5,
    living_street: 6, service: 5, motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 6, tertiary_link: 6 };
const FOOT = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'steps', 'bridleway', 'track']);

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

// ---- bridge ways ----
const ways = [];
{
    const re = /<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g;
    let m;
    while ((m = re.exec(osm))) {
        const body = m[2];
        if (!/k="bridge"/.test(body)) continue;
        const t = parseTags(body);
        if (!t.bridge || t.bridge === 'no') continue;
        let kind = null;
        if (t.highway && ROAD_W[t.highway]) kind = 'road';
        else if (t.highway && FOOT.has(t.highway)) kind = 'foot';
        else if (t.railway && /^(rail|light_rail|disused|abandoned|preserved)$/.test(t.railway)) kind = 'rail';
        if (!kind) continue;
        const refs = [...body.matchAll(/<nd ref="(\d+)"\s*\/>/g)].map((r) => r[1]).filter((id) => nodes.has(id));
        if (refs.length < 2) continue;
        let w = parseFloat(t.width);
        if (!Number.isFinite(w)) {
            if (kind === 'road') w = t.lanes ? Math.max(5, parseInt(t.lanes, 10) * 3.5 + 1) : ROAD_W[t.highway];
            else if (kind === 'rail') w = 4.6;
            else w = 2.8;
        }
        ways.push({ id: m[1], kind, w, layer: parseInt(t.layer || '1', 10) || 1, name: t.name || t.ref || '', refs });
    }
}

// ---- chained end to end (same kind) so each deck has its real two ends ----
const byEnd = new Map();
const addEnd = (id, w) => { let l = byEnd.get(id); if (!l) byEnd.set(id, (l = [])); l.push(w); };
for (const w of ways) { addEnd(w.refs[0], w); addEnd(w.refs[w.refs.length - 1], w); }
const used = new Set(), chains = [];
for (const w of ways) {
    if (used.has(w)) continue;
    used.add(w);
    let refs = w.refs.slice(), width = w.w;
    const grow = (atEnd) => {
        for (;;) {
            const endId = atEnd ? refs[refs.length - 1] : refs[0];
            const next = (byEnd.get(endId) || []).find((o) => !used.has(o) && o.kind === w.kind && (byEnd.get(endId) || []).length === 2);
            if (!next) return;
            used.add(next);
            width = Math.max(width, next.w);
            let r = next.refs.slice();
            if (atEnd) { if (r[0] !== endId) r.reverse(); refs = refs.concat(r.slice(1)); }
            else { if (r[r.length - 1] !== endId) r.reverse(); refs = r.slice(0, -1).concat(refs); }
        }
    };
    grow(true); grow(false);
    const pts = refs.map((id) => nodes.get(id));
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len < 4) continue;
    chains.push({ k: w.kind, w: Math.round(width * 10) / 10, l: w.layer, n: w.name, p: pts.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]) });
}

// ---- into terrain.bin's header ----
const bytes = fs.readFileSync(TERRAIN_FILE);
const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const n = dv.getUint32(4, true);
const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n)));
const body = bytes.subarray(8 + n);
head.bridges = chains;
let json = JSON.stringify(head);
while ((8 + Buffer.byteLength(json)) % 4) json += ' ';
const jb = Buffer.from(json, 'utf8');
const out = Buffer.alloc(8 + jb.length + body.length);
out.writeUInt32LE(dv.getUint32(0, true), 0);
out.writeUInt32LE(jb.length, 4);
jb.copy(out, 8);
Buffer.from(body).copy(out, 8 + jb.length);
fs.writeFileSync(TERRAIN_FILE, out);
const counts = chains.reduce((c, b) => ((c[b.k] = (c[b.k] || 0) + 1), c), {});
console.log(`${ways.length} bridge ways -> ${chains.length} bridges`, counts, `(terrain.bin ${(out.length / 1e6).toFixed(2)} MB)`);
const w = chains.filter((b) => /Wooster/.test(b.n)).map((b) => `${b.n} ${b.k} w${b.w} ${b.p.length / 2} pts from ${b.p[0] / 10},${b.p[1] / 10}`);
console.log(w.join('\n'));
