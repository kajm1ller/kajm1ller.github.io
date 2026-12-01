#!/usr/bin/env node
/**
 * tools/ohio/buildOhioRoadMarkings.mjs
 *
 * US road markings for all of Ohio outside Bowling Green (whose own are js/game/data/roadMarkings.json), the same
 * rules (tools/roadMarkingsCore.mjs) on the Geofabrik Ohio .osm.pbf, ways without a width tag at the US width
 * OSM2World drew them at (tools/usRoadWidths.mjs), into mapohio/markings/<bx>_<bz>.json per 32 km block:
 * { chunks: { "<cx>_<cz>": { lines } } }, 800 m chunks by a line's first point (roadMarkings.js OhioRoadMarkings
 * streams them). Each block is baked from every way within reach of it, painting only the stretches that start in it.
 *
 *   node --max-old-space-size=16000 tools/ohio/buildOhioRoadMarkings.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';
import { bakeMarkings, controlOf, DRIVABLE } from '../roadMarkingsCore.mjs';

const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, 'mapohio/markings');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const BLOCK = 32000, CHUNK = 800, MARGIN = 300;
const BG = { minX: -9984, maxX: 6016, minZ: -9088, maxZ: 7552 };   // as buildOhioProps.mjs: BG has its own
const TAGS = ['highway', 'area', 'tunnel', 'oneway', 'junction', 'lanes', 'lanes:forward', 'lanes:backward', 'lanes:both_ways', 'width', 'layer', 'bridge'];

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const inBG = (x, z) => x > BG.minX && x < BG.maxX && z > BG.minZ && z < BG.maxZ;

const file = fs.readFileSync(PBF);
let ids = new Float64Array(1 << 24), XS = new Float32Array(1 << 24), ZS = new Float32Array(1 << 24), n = 0;
const controlAt = [];   // [node index, control]
scanPbf(file, {
    node(id, la, lo, t) {
        if (la < OHIO_BOX.minLat - 0.05 || la > OHIO_BOX.maxLat + 0.05 || lo < OHIO_BOX.minLon - 0.05 || lo > OHIO_BOX.maxLon + 0.05) return;
        if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
        ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
        const c = t && controlOf(t);
        if (c) controlAt.push([n - 1, c]);
    },
});
const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
log(n, 'nodes,', controlAt.length, 'stop signs / signals');

const ways = [];   // { id, tags, refs (node indices), box }
scanPbf(file, {
    way(id, refs, t) {
        if (!DRIVABLE.has(t.highway)) return;
        const tags = {};
        for (const k of TAGS) if (t[k] !== undefined) tags[k] = t[k];
        if (!tags.width) { const w = usRoadWidth(t); if (w) tags.width = String(w); }
        const r = [];
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        for (const q of refs) {
            const k = idx(q);
            if (k < 0) continue;
            r.push(k);
            minX = Math.min(minX, XS[k]); maxX = Math.max(maxX, XS[k]); minZ = Math.min(minZ, ZS[k]); maxZ = Math.max(maxZ, ZS[k]);
        }
        if (r.length >= 2) ways.push({ id, tags, refs: r, box: [minX, minZ, maxX, maxZ] });
    },
});
log(ways.length, 'drivable ways');

const blockKeys = new Set();
for (const w of ways) {
    if (w.tags.highway === 'service') continue;
    for (let bx = Math.floor(w.box[0] / BLOCK); bx <= Math.floor(w.box[2] / BLOCK); bx++) for (let bz = Math.floor(w.box[1] / BLOCK); bz <= Math.floor(w.box[3] / BLOCK); bz++) blockKeys.add(bx + '_' + bz);
}
const pos = (r) => [XS[r], ZS[r]];
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const index = {};
let total = 0, bars = 0;
for (const bk of blockKeys) {
    const [bx, bz] = bk.split('_').map(Number);
    const x0 = bx * BLOCK, z0 = bz * BLOCK, x1 = x0 + BLOCK, z1 = z0 + BLOCK;
    const mine = ways.filter((w) => w.box[2] >= x0 - MARGIN && w.box[0] <= x1 + MARGIN && w.box[3] >= z0 - MARGIN && w.box[1] <= z1 + MARGIN);
    const control = new Map(controlAt.filter(([k]) => XS[k] >= x0 && XS[k] < x1 && ZS[k] >= z0 && ZS[k] < z1));
    const keep = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1 && !inBG(x, z);
    const res = bakeMarkings({ ways: mine, pos, control, keep });
    if (!res.lines.length) continue;
    const chunks = {};
    for (const l of res.lines) {
        const k = Math.floor(l[2] / 10 / CHUNK) + '_' + Math.floor(l[3] / 10 / CHUNK);
        (chunks[k] || (chunks[k] = { lines: [] })).lines.push(l);
    }
    fs.writeFileSync(path.join(OUT, bk + '.json'), JSON.stringify({ chunks }));
    index[bk] = Object.keys(chunks).length;
    total += res.lines.length; bars += res.bars;
    log(bk, res.stretches, 'stretches,', res.lines.length, 'lines');
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, block: BLOCK, chunk: CHUNK, blocks: index }));
log(`${Object.keys(index).length} blocks, ${total} lines (${bars} stop bars) -> mapohio/markings`);
