#!/usr/bin/env node
/**
 * tools/ohio/buildOhioWater.mjs
 *
 * Ohio's lakes, ponds, rivers and creeks outside Bowling Green, drawn by js/game/ohioWater.js. OSM2World left most of
 * them out or too thin to see: big multipolygon lakes (Grand Lake St Marys, 52 km^2) failed in it whole, and it drew
 * streams ~1 m wide under the grass. From the Geofabrik Ohio .osm.pbf into mapohio/water/<bx>_<bz>.json per 32 km
 * block: { chunks: { "<cx>_<cz>": { polys: [[x, z, ...]], lines: [[w, x, z, ...]] } } } (decimetres, 800 m chunks):
 *   polys  natural=water / waterway=riverbank / landuse=reservoir|basin areas (ways and multipolygon relations, inner
 *          rings as holes), triangulated and clipped to each chunk: each a convex polygon in the chunk
 *   lines  waterway=river / canal / stream / brook / ditch / drain centre lines at their width (the width tag, else
 *          by kind), split every 200 m by their first point, left out inside a water area and in culverts / tunnels
 *
 *   node --max-old-space-size=16000 tools/ohio/buildOhioWater.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as THREE from 'three';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';

const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, 'mapohio/water');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const BLOCK = 32000, CHUNK = 800, SPLIT = 200;
const BG = { minX: -9984, maxX: 6016, minZ: -9088, maxZ: 7552 };   // config.js BG_BOUNDS: BG's map has its own
// (what each kind of waterway is drawn at, without a width tag: Ohio's creeks are a few metres, rivers tens)
const LINE_W = { river: 18, canal: 9, stream: 3, brook: 2, ditch: 1.8, drain: 1.5 };

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const inBG = (x, z) => x > BG.minX && x < BG.maxX && z > BG.minZ && z < BG.maxZ;
const dm = (v) => Math.round(v * 10);
const isWaterArea = (t) => t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin';
const underground = (t) => (t.tunnel && t.tunnel !== 'no') || t.location === 'underground' || /^-[1-9]/.test(t.layer || '');

const file = fs.readFileSync(PBF);
// ---- relations first: which ways are a water multipolygon's rings ----
const rels = [];
const memberWays = new Set();
scanPbf(file, {
    relation(id, members, t) {
        if (t.type !== 'multipolygon' || !isWaterArea(t)) return;
        const m = members.filter((x) => x.type === 'way');
        rels.push({ id, m });
        for (const x of m) memberWays.add(x.ref);
    },
});
log(rels.length, 'water multipolygons');

// ---- nodes ----
let ids = new Float64Array(1 << 24), XS = new Float32Array(1 << 24), ZS = new Float32Array(1 << 24), n = 0;
scanPbf(file, {
    node(id, la, lo) {
        if (la < OHIO_BOX.minLat - 0.1 || la > OHIO_BOX.maxLat + 0.1 || lo < OHIO_BOX.minLon - 0.1 || lo > OHIO_BOX.maxLon + 0.1) return;
        if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
        ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
    },
});
const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
log(n, 'nodes');

// ---- ways: water areas, member rings, waterway lines ----
const areas = [];        // { outer: [[x, z]], holes: [[[x, z]]] }
const wayRefs = new Map();   // member way id -> node ids
const lines = [];        // { w, pts: [[x, z]] }
const pts = (refs) => { const p = []; for (const q of refs) { const k = idx(q); if (k >= 0) p.push([XS[k], ZS[k]]); } return p; };
scanPbf(file, {
    way(id, refs, t) {
        if (memberWays.has(id)) wayRefs.set(id, refs);
        if (isWaterArea(t) && refs.length >= 4 && refs[0] === refs[refs.length - 1] && !underground(t)) {
            const p = pts(refs);
            if (p.length >= 4) areas.push({ outer: p, holes: [] });
            return;
        }
        const kind = t.waterway;
        if (!(kind in LINE_W) || underground(t) || t.intermittent === 'yes' && kind === 'ditch') return;
        const w = Math.max(0.8, Math.min(60, parseFloat(t.width) || LINE_W[kind]));
        const p = pts(refs);
        if (p.length >= 2) lines.push({ w, pts: p });
    },
});
// multipolygon rings: member ways joined end to end
function rings(ways) {
    const out = [], open = ways.map((r) => r.slice());
    while (open.length) {
        let ring = open.pop();
        let guard = 0;
        while (ring[0] !== ring[ring.length - 1] && guard++ < 10000) {
            const end = ring[ring.length - 1];
            const i = open.findIndex((w) => w[0] === end || w[w.length - 1] === end);
            if (i < 0) break;
            const w = open.splice(i, 1)[0];
            ring = ring.concat((w[0] === end ? w : w.slice().reverse()).slice(1));
        }
        if (ring.length >= 4 && ring[0] === ring[ring.length - 1]) out.push(ring);
    }
    return out;
}
function inRing(x, z, r) {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, zi] = r[i], [xj, zj] = r[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
}
let relRings = 0;
for (const rel of rels) {
    const get = (role) => rel.m.filter((x) => (role === 'inner' ? x.role === 'inner' : x.role !== 'inner')).map((x) => wayRefs.get(x.ref)).filter(Boolean);
    const outers = rings(get('outer')).map(pts).filter((p) => p.length >= 4), inners = rings(get('inner')).map(pts).filter((p) => p.length >= 4);
    const polys = outers.map((o) => ({ outer: o, holes: [] }));
    for (const h of inners) { const p = polys.find((q) => inRing(h[0][0], h[0][1], q.outer)); if (p) p.holes.push(h); }
    areas.push(...polys);
    relRings += outers.length;
}
log(areas.length, 'water areas (' + relRings + ' from relations),', lines.length, 'waterway lines');

// ---- triangulate the areas, clip the triangles to chunks ----
const chunks = new Map();   // "cx_cz" -> { polys, lines }
const chunkOf = (x, z) => { const k = Math.floor(x / CHUNK) + '_' + Math.floor(z / CHUNK); let c = chunks.get(k); if (!c) chunks.set(k, (c = { polys: [], lines: [] })); return c; };
/** Sutherland-Hodgman: polygon [[x, z]] clipped to the box. */
function clip(poly, x0, z0, x1, z1) {
    const edge = (p, inside, cut) => { const out = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const ia = inside(a), ib = inside(b); if (ia) out.push(a); if (ia !== ib) out.push(cut(a, b)); } return out; };
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let p = poly;
    p = edge(p, (q) => q[0] >= x0, (a, b) => lerp(a, b, (x0 - a[0]) / (b[0] - a[0]))); if (p.length < 3) return p;
    p = edge(p, (q) => q[0] <= x1, (a, b) => lerp(a, b, (x1 - a[0]) / (b[0] - a[0]))); if (p.length < 3) return p;
    p = edge(p, (q) => q[1] >= z0, (a, b) => lerp(a, b, (z0 - a[1]) / (b[1] - a[1]))); if (p.length < 3) return p;
    return edge(p, (q) => q[1] <= z1, (a, b) => lerp(a, b, (z1 - a[1]) / (b[1] - a[1])));
}
// (lines inside a water area are left out: a 20 m grid of the cells the areas cover)
// (a bitmap of 20 m cells per chunk: Lake Erie alone is ~25 M cells, past a Set's limit)
const coveredMap = new Map();
const CPC = CHUNK / 20;
const covered = {
    add(x, z) { const k = Math.floor(x / CHUNK) * 1e6 + Math.floor(z / CHUNK); let b = coveredMap.get(k); if (!b) coveredMap.set(k, (b = new Uint8Array(CPC * CPC))); b[Math.floor((z - Math.floor(z / CHUNK) * CHUNK) / 20) * CPC + Math.floor((x - Math.floor(x / CHUNK) * CHUNK) / 20)] = 1; },
    has(x, z) { const b = coveredMap.get(Math.floor(x / CHUNK) * 1e6 + Math.floor(z / CHUNK)); return !!b && !!b[Math.floor((z - Math.floor(z / CHUNK) * CHUNK) / 20) * CPC + Math.floor((x - Math.floor(x / CHUNK) * CHUNK) / 20)]; },
};
let tris = 0, failed = 0, areaM2 = 0;
for (const a of areas) {
    const ring = (r) => { const q = r.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, z)); return THREE.ShapeUtils.isClockWise(q) ? q : q.reverse(); };
    const outer = ring(a.outer), holes = a.holes.map((h) => ring(h).reverse());
    let faces;
    try { faces = THREE.ShapeUtils.triangulateShape(outer, holes); } catch { failed++; continue; }
    const all = outer.concat(...holes);
    for (const [i, j, k] of faces) {
        const t = [all[i], all[j], all[k]].map((v) => [v.x, v.y]);
        const x0 = Math.min(t[0][0], t[1][0], t[2][0]), x1 = Math.max(t[0][0], t[1][0], t[2][0]), z0 = Math.min(t[0][1], t[1][1], t[2][1]), z1 = Math.max(t[0][1], t[1][1], t[2][1]);
        areaM2 += Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
        for (let cx = Math.floor(x0 / CHUNK); cx <= Math.floor(x1 / CHUNK); cx++) {
            for (let cz = Math.floor(z0 / CHUNK); cz <= Math.floor(z1 / CHUNK); cz++) {
                const p = clip(t, cx * CHUNK, cz * CHUNK, (cx + 1) * CHUNK, (cz + 1) * CHUNK);
                if (p.length < 3) continue;
                const mx = p.reduce((s, q) => s + q[0], 0) / p.length, mz = p.reduce((s, q) => s + q[1], 0) / p.length;
                if (inBG(mx, mz)) continue;
                chunkOf(mx, mz).polys.push(p.flatMap(([x, z]) => [dm(x), dm(z)]));
                tris++;
            }
        }
        // the 20 m cells whose centres it covers (scanline down each 20 m column: slivers cost their area, not their box)
        for (let x = Math.floor(x0 / 20) * 20 + 10; x < x1; x += 20) {
            let lo = Infinity, hi = -Infinity;
            for (let e = 0; e < 3; e++) {
                const [ax, az] = t[e], [bx, bz] = t[(e + 1) % 3];
                if ((ax <= x) === (bx <= x)) continue;
                const z = az + ((x - ax) / (bx - ax)) * (bz - az);
                lo = Math.min(lo, z); hi = Math.max(hi, z);
            }
            for (let z = Math.ceil((lo - 10) / 20) * 20 + 10; z <= hi; z += 20) covered.add(x, z);
        }
    }
}
log(tris, 'clipped pieces,', failed, 'areas failed to triangulate,', (areaM2 / 1e6).toFixed(0), 'km^2 of water');

// ---- lines into chunks ----
let lineKm = 0;
for (const { w, pts: p } of lines) {
    let acc = 0;
    const keep = (a, b) => !(covered.has(a[0], a[1]) && covered.has(b[0], b[1])) && !inBG(a[0], a[1]);
    // split where it runs into water areas, and every SPLIT m
    let piece = [];
    const flush = () => {
        if (piece.length >= 2) { chunkOf(piece[0][0], piece[0][1]).lines.push([dm(w), ...piece.flatMap(([x, z]) => [dm(x), dm(z)])]); }
        piece = [];
    };
    for (let i = 0; i + 1 < p.length; i++) {
        const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!keep(a, b)) { flush(); acc = 0; continue; }
        if (!piece.length) piece.push(a);
        piece.push(b);
        acc += L; lineKm += L / 1000;
        if (acc > SPLIT) { flush(); piece.push(b); acc = 0; }
    }
    flush();
}
log(lineKm.toFixed(0), 'km of waterways');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const blocks = new Map();
for (const [k, c] of chunks) {
    const [cx, cz] = k.split('_').map(Number);
    const bk = Math.floor((cx * CHUNK) / BLOCK) + '_' + Math.floor((cz * CHUNK) / BLOCK);
    if (!blocks.has(bk)) blocks.set(bk, {});
    if (!c.polys.length) delete c.polys;
    if (!c.lines.length) delete c.lines;
    blocks.get(bk)[k] = c;
}
const index = {};
for (const [bk, ch] of blocks) {
    fs.writeFileSync(path.join(OUT, bk + '.json'), JSON.stringify({ chunks: ch }));
    index[bk] = Object.keys(ch).length;
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, block: BLOCK, chunk: CHUNK, blocks: index }));
log(blocks.size, 'blocks written to mapohio/water');
