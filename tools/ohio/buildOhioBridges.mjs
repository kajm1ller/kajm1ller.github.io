#!/usr/bin/env node
/**
 * tools/ohio/buildOhioBridges.mjs
 *
 * Every bridge in Ohio outside Bowling Green's map (BG's are in terrain.bin's header from tools/buildBridges.mjs), so
 * the roads and railways the map draws over them go over them, not down to the ground underneath (the lidar is bare
 * earth: the embankments are in it, the bridges not):
 *   - bridge ways (roads, railways, paths) from Geofabrik's Ohio extract, chained end to end as buildBridges.mjs does,
 *     each { i: id, k, w, l, n, p: [x, z, ...] decimetres, u: under } where u lists the roads / railways passing under
 *     it ([ax, az, bx, bz, half width] decimetres) so piers stand clear of them (bridges.js)
 *   - bridges wholly inside terrain.bin's base level (Toledo, the corridor) go into its header as `bridgesMore`; every
 *     other one into the header of each terrain/ohio tile it touches (terrain.js adds them as tiles arrive, once all the
 *     tiles under it are here, keyed by id so it's built once)
 *
 *   node --max-old-space-size=16000 tools/ohio/buildOhioBridges.mjs   (after buildOhioTerrain.mjs; re-run if it is)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
// Ohio's box (as extractOhio.mjs, which can't be imported: it runs the extraction)
const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const BG_OSM = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const TERRAIN_FILE = path.join(ROOT, 'js/game/data/terrain.bin');
const TILE_DIR = path.join(ROOT, 'terrain/ohio');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const ROAD_W = { motorway: 11.5, trunk: 11, primary: 10, secondary: 9.5, tertiary: 9, unclassified: 7.5, residential: 7.5,
    living_street: 6, service: 5, motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 6, tertiary_link: 6 };
const FOOT = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'steps', 'bridleway', 'track']);
const UNDER_HW = { motorway: 7.5, trunk: 7, primary: 6.5, secondary: 6, tertiary: 5.5, unclassified: 4.5, residential: 4.5, living_street: 3.5, service: 3.5 };

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

const bgWays = new Set();
for (const m of fs.readFileSync(BG_OSM, 'utf8').matchAll(/<way id="(\d+)"/g)) bgWays.add(+m[1]);
const file = fs.readFileSync(PBF);

// node coordinates (everything in the box, in id order: binary search)
let ids = new Float64Array(1 << 24), XS = new Float32Array(1 << 24), ZS = new Float32Array(1 << 24), n = 0;
scanPbf(file, {
    node(id, la, lo) {
        if (la < OHIO_BOX.minLat - 0.05 || la > OHIO_BOX.maxLat + 0.05 || lo < OHIO_BOX.minLon - 0.05 || lo > OHIO_BOX.maxLon + 0.05) return;
        if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
        ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
    },
});
const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
log(`${n} nodes`);

// bridge ways, and every road / railway that could pass under one
const ways = [];
const unders = [];   // [x0, z0, x1, z1 (bbox), points, half width]
scanPbf(file, {
    way(id, refs, t) {
        const isBridge = t.bridge && t.bridge !== 'no';
        if (isBridge && !bgWays.has(id)) {
            let kind = null;
            if (t.highway && ROAD_W[t.highway]) kind = 'road';
            else if (t.highway && FOOT.has(t.highway)) kind = 'foot';
            else if (t.railway && /^(rail|light_rail|disused|abandoned|preserved)$/.test(t.railway)) kind = 'rail';
            if (!kind) return;
            const r = refs.filter((q) => idx(q) >= 0);
            if (r.length < 2) return;
            let w = parseFloat(t.width);
            // (roads as drawn: the US widths the region files carry, tools/usRoadWidths.mjs)
            if (!Number.isFinite(w)) w = kind === 'road' ? (usRoadWidth(t) || ROAD_W[t.highway]) : kind === 'rail' ? 4.6 : 2.8;
            ways.push({ id, kind, w, layer: parseInt(t.layer || '1', 10) || 1, name: t.name || t.ref || '', refs: r });
        } else if (!isBridge && ((t.highway && UNDER_HW[t.highway.replace(/_link$/, '')]) || t.railway === 'rail')) {
            const pts = [];
            for (const q of refs) { const k = idx(q); if (k >= 0) pts.push(XS[k], ZS[k]); }
            if (pts.length < 4) return;
            const hw = t.railway === 'rail' ? 3 : Math.max(UNDER_HW[t.highway.replace(/_link$/, '')], (parseFloat(t.width) || usRoadWidth(t) || 0) / 2);
            unders.push({ pts, hw: hw + 1.5 });
        }
    },
});
log(`${ways.length} bridge ways, ${unders.length} roads / railways that may pass under`);

// chained end to end (same kind), as buildBridges.mjs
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
            const list = byEnd.get(endId) || [];
            const next = list.find((o) => !used.has(o) && o.kind === w.kind && list.length === 2);
            if (!next) return;
            used.add(next);
            width = Math.max(width, next.w);
            let r = next.refs.slice();
            if (atEnd) { if (r[0] !== endId) r.reverse(); refs = refs.concat(r.slice(1)); } else { if (r[r.length - 1] !== endId) r.reverse(); refs = r.slice(0, -1).concat(refs); }
        }
    };
    grow(true); grow(false);
    const pts = refs.map((q) => { const k = idx(q); return [XS[k], ZS[k]]; });
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len < 4) continue;
    chains.push({ i: chains.length, k: w.kind, w: Math.round(width * 10) / 10, l: w.layer, n: w.name, pts });
}
log(`${chains.length} bridges`);

// what passes under each: segments within its corridor (a 50 m grid of the bridges' corridors to find them)
const G = 50, near = new Map();
chains.forEach((c, ci) => {
    const pad = c.w / 2 + 10;
    for (let i = 1; i < c.pts.length; i++) {
        const [ax, az] = c.pts[i - 1], [bx, bz] = c.pts[i];
        for (let gx = Math.floor((Math.min(ax, bx) - pad) / G); gx <= Math.floor((Math.max(ax, bx) + pad) / G); gx++) {
            for (let gz = Math.floor((Math.min(az, bz) - pad) / G); gz <= Math.floor((Math.max(az, bz) + pad) / G); gz++) {
                const k = gx * 1e6 + gz;
                let l = near.get(k);
                if (!l) near.set(k, (l = new Set()));
                l.add(ci);
            }
        }
    }
});
const segDist = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)); return Math.hypot(ax + dx * t - px, az + dz * t - pz); };
const under = chains.map(() => []);
for (const u of unders) {
    for (let i = 2; i + 1 < u.pts.length; i += 2) {
        const ax = u.pts[i - 2], az = u.pts[i - 1], bx = u.pts[i], bz = u.pts[i + 1];
        const cand = new Set();
        for (let gx = Math.floor(Math.min(ax, bx) / G); gx <= Math.floor(Math.max(ax, bx) / G); gx++) for (let gz = Math.floor(Math.min(az, bz) / G); gz <= Math.floor(Math.max(az, bz) / G); gz++) {
            const l = near.get(gx * 1e6 + gz);
            if (l) for (const c of l) cand.add(c);
        }
        for (const ci of cand) {
            const c = chains[ci];
            // close to the bridge's line somewhere along this segment (its middle, ends, or a bridge point near it)
            let d = Infinity;
            for (let j = 1; j < c.pts.length; j++) {
                d = Math.min(d, segDist((ax + bx) / 2, (az + bz) / 2, ...c.pts[j - 1], ...c.pts[j]), segDist(ax, az, ...c.pts[j - 1], ...c.pts[j]), segDist(bx, bz, ...c.pts[j - 1], ...c.pts[j]),
                    segDist(...c.pts[j], ax, az, bx, bz));
            }
            if (d < c.w / 2 + u.hw + 2) under[ci].push([ax, az, bx, bz, u.hw].map((v) => Math.round(v * 10)));
        }
    }
}
log(`under-crossings: ${under.reduce((s, l) => s + l.length, 0)} segments under ${under.filter((l) => l.length).length} bridges`);

// into terrain.bin (wholly inside its base level) or the tiles they touch
const out = (c) => ({ i: c.i, k: c.k, w: c.w, l: c.l, n: c.n, p: c.pts.flatMap(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]), u: under[c.i] });
const headOf = (bytes) => { const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const hl = dv.getUint32(4, true); return { magic: dv.getUint32(0, true), hl, head: JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hl))) }; };
const withHead = (bytes, magic, hl, head) => {
    let json = JSON.stringify(head);
    while ((8 + Buffer.byteLength(json)) % 4) json += ' ';
    const jb = Buffer.from(json, 'utf8');
    const o = Buffer.alloc(8 + jb.length + bytes.length - 8 - hl);
    o.writeUInt32LE(magic, 0); o.writeUInt32LE(jb.length, 4); jb.copy(o, 8); Buffer.from(bytes).copy(o, 8 + jb.length, 8 + hl);
    return o;
};
const base = fs.readFileSync(TERRAIN_FILE);
const B = headOf(base);
const L0 = B.head.levels[0];
const inBase = (x, z) => x > L0.x0 + 16 && x < L0.x0 + L0.nx * L0.cell - 16 && z > L0.z0 + 16 && z < L0.z0 + L0.nz * L0.cell - 16;
const index = JSON.parse(fs.readFileSync(path.join(TILE_DIR, 'index.json'), 'utf8'));
const S = index.size, haveTile = new Set(index.tiles);
const baseList = [], perTile = new Map();
for (const c of chains) {
    if (c.pts.every(([x, z]) => inBase(x, z))) { baseList.push(out(c)); continue; }
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of c.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const o = out(c);
    for (let tx = Math.floor((x0 - 100) / S); tx <= Math.floor((x1 + 100) / S); tx++) for (let tz = Math.floor((z0 - 100) / S); tz <= Math.floor((z1 + 100) / S); tz++) {
        const k = tx + '_' + tz;
        if (!haveTile.has(k)) continue;
        if (!perTile.has(k)) perTile.set(k, []);
        perTile.get(k).push(o);
    }
}
B.head.bridgesMore = baseList;
fs.writeFileSync(TERRAIN_FILE, withHead(base, B.magic, B.hl, B.head));
let tilesWritten = 0;
for (const k of index.tiles) {
    const f = path.join(TILE_DIR, k + '.bin');
    const bytes = fs.readFileSync(f);
    const h = headOf(bytes);
    const list = perTile.get(k) || [];
    if (!list.length && !h.head.bridges) continue;
    h.head.bridges = list;
    fs.writeFileSync(f, withHead(bytes, h.magic, h.hl, h.head));
    tilesWritten++;
}
log(`${baseList.length} bridges into terrain.bin (bridgesMore), the rest into ${tilesWritten} tiles (${[...perTile.values()].reduce((s, l) => s + l.length, 0)} placements)`);
