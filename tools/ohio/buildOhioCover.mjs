#!/usr/bin/env node
/**
 * tools/ohio/buildOhioCover.mjs
 *
 * What grows where in Ohio outside Bowling Green (BG has its own, finer, vegetation.bin), for ohioNature.js, from the
 * USDA NASS Cropland Data Layer 2025 for Ohio (30 m, downloaded once into .cache/ohio/cdl_2025_39.tif), into
 * mapohio/cover/<bx>_<bz>.bin per 32 km block (zlib, COVER_RES m cells, rows along +z):
 *   bits 0-3  ground class (vegetation.js GROUND: lawn, meadow, corn, soy, wheat, hay, wetland, woods, scrub, pasture)
 *   bits 4-5  trees: 0 none, 1 a few (yards, scrub), 2 some (parks, open space), 3 woods
 *   bit 6     no trees here: roads (US widths + 1.5 m), railways, buildings (mapohio/bld), water
 *   bit 7     conifers (evergreen forest)
 * Index: mapohio/cover/index.json { res, block, blocks: [keys] }.
 *
 *   node --max-old-space-size=12000 tools/ohio/buildOhioCover.mjs
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { openTiff, download } from '../geotiff.mjs';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const CDL = path.join(ROOT, '.cache/ohio/cdl_2025_39.tif');
const BLD = path.join(ROOT, 'mapohio/bld');
const OUT = path.join(ROOT, 'mapohio/cover');
const BLOCK = 32000, RES = 10, N = BLOCK / RES;
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const BG = { minX: -9984, maxX: 6016, minZ: -9088, maxZ: 7552 };
const G = { NONE: 0, LAWN: 1, ROUGH: 2, MEADOW: 3, CORN: 4, SOY: 5, WHEAT: 6, HAY: 7, WETLAND: 8, FAIRWAY: 9, WOODS: 10, SCRUB: 11, PASTURE: 12 };

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const lonOf = (x) => (x - MAP_OFFSET.x) / (D2R * K) + O2W_ORIGIN.lon;
const latOf = (z) => (2 * Math.atan(Math.exp(-(z - MAP_OFFSET.z) / K + Y0)) - Math.PI / 2) / D2R;
// EPSG:5070 (the CDL's)
const A = 6378137, F = 1 / 298.257222101, E2 = 2 * F - F * F, E = Math.sqrt(E2);
const q = (p) => { const s = Math.sin(p); return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s))); };
const mm = (p) => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
const P1 = 29.5 * D2R, P2 = 45.5 * D2R, P0 = 23 * D2R, L0 = -96 * D2R;
const NN = (mm(P1) ** 2 - mm(P2) ** 2) / (q(P2) - q(P1)), CC = mm(P1) ** 2 + NN * q(P1), R0 = A * Math.sqrt(CC - NN * q(P0)) / NN;
const albers = (lat, lon) => { const r = A * Math.sqrt(CC - NN * q(lat * D2R)) / NN, t = NN * (lon * D2R - L0); return [r * Math.sin(t), R0 - r * Math.cos(t)]; };

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

/** CDL code -> [ground, trees, conifer] */
function cdlClass(v) {
    switch (v) {
        case 1: case 12: case 13: return [G.CORN, 0, 0];
        case 5: case 26: case 239: case 240: case 254: return [G.SOY, 0, 0];
        case 21: case 22: case 23: case 24: case 25: case 27: case 28: case 29: case 205: case 236: return [G.WHEAT, 0, 0];
        case 36: case 37: case 58: case 59: case 60: return [G.HAY, 0, 0];
        case 176: return [G.PASTURE, 0, 0];
        case 61: case 152: return [v === 152 ? G.SCRUB : G.MEADOW, v === 152 ? 1 : 0, 0];
        case 121: return [G.LAWN, 2, 0];
        case 122: case 123: return [G.LAWN, 1, 0];
        case 124: return [G.NONE, 0, 0];
        case 141: case 143: return [G.WOODS, 3, 0];
        case 142: return [G.WOODS, 3, 1];
        case 190: return [G.WETLAND, 3, 0];
        case 195: return [G.WETLAND, 0, 0];
        case 0: case 81: case 83: case 87: case 88: case 111: case 112: case 131: return [G.NONE, 0, 0];
        default: return [G.MEADOW, 0, 0];   // (other crops, fruit, idle land)
    }
}

// ---- the CDL ----
if (!fs.existsSync(CDL)) {
    const r = await (await fetch('https://nassgeodata.gmu.edu/axis2/services/CDLService/GetCDLFile?year=2025&fips=39')).text();
    await download(/<returnURL>(.*?)<\/returnURL>/.exec(r)[1], CDL);
}
const cdl = openTiff(CDL);
log('CDL', cdl.W, 'x', cdl.H);

// ---- roads and railways (bucketed by block) ----
const roadsBy = new Map();
const addSeg = (x0, z0, x1, z1, half) => {
    const keys = new Set();
    for (const [x, z] of [[x0, z0], [x1, z1]]) keys.add(Math.floor(x / BLOCK) + '_' + Math.floor(z / BLOCK));
    for (const k of keys) { if (!roadsBy.has(k)) roadsBy.set(k, []); roadsBy.get(k).push(x0, z0, x1, z1, half); }
};
{
    const file = fs.readFileSync(PBF);
    let ids = new Float64Array(1 << 24), XS = new Float32Array(1 << 24), ZS = new Float32Array(1 << 24), n = 0;
    scanPbf(file, {
        node(id, la, lo) {
            if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
            ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
        },
    });
    const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
    let nw = 0;
    scanPbf(file, {
        way(id, refs, t) {
            let half = 0;
            if (t.highway && t.area !== 'yes') half = ((parseFloat(t.width) || usRoadWidth(t) || (/footway|path|cycleway|steps|pedestrian/.test(t.highway) ? 2 : t.highway === 'track' ? 3 : 0)) / 2);
            else if (t.railway === 'rail' || t.railway === 'light_rail') half = 2.5;
            if (!half) return;
            half += 1.5;
            let px = null, pz = null;
            for (const r of refs) {
                const k = idx(r); if (k < 0) continue;
                if (px !== null) addSeg(px, pz, XS[k], ZS[k], half);
                px = XS[k]; pz = ZS[k];
            }
            nw++;
        },
    });
    log(nw, 'roads / railways');
}

// ---- blocks: every block the map has ----
const blocks = new Set();
for (const f of fs.readdirSync(BLD)) {
    const m = /^(-?\d+)_(-?\d+)\.json$/.exec(f);
    if (m) blocks.add(Math.floor(+m[1] * 800 / BLOCK) + '_' + Math.floor(+m[2] * 800 / BLOCK));
}
for (const f of fs.readdirSync(path.join(ROOT, 'mapohio'))) {
    const m = /^c_(-?\d+)_(-?\d+)_/.exec(f);
    if (m) blocks.add(Math.floor(+m[1] * 800 / BLOCK) + '_' + Math.floor(+m[2] * 800 / BLOCK));
}
log(blocks.size, 'blocks');

fs.mkdirSync(OUT, { recursive: true });
const grid = new Uint8Array(N * N);
let done = 0;
for (const key of [...blocks].sort()) {
    const [bx, bz] = key.split('_').map(Number), X0 = bx * BLOCK, Z0 = bz * BLOCK;
    // cover from the CDL at each cell's centre
    // (looked up once per 3 x 3 cells: the CDL is 30 m)
    for (let j = 0; j < N; j += 3) {
        const z = Z0 + (j + 1.5) * RES, lat = latOf(z);
        for (let i = 0; i < N; i += 3) {
            const x = X0 + (i + 1.5) * RES;
            let c;
            if (x > BG.minX && x < BG.maxX && z > BG.minZ && z < BG.maxZ) c = 64;   // (BG's own)
            else {
                const [ax, ay] = albers(lat, lonOf(x));
                const v = cdl.at(Math.floor((ax - cdl.tie[3]) / cdl.scale[0]), Math.floor((cdl.tie[4] - ay) / cdl.scale[1])) || 0;
                const [g, tr, con] = cdlClass(v);
                c = g | (tr << 4) | (g === G.NONE && tr === 0 ? 64 : 0) | (con << 7);
            }
            for (let jj = j; jj < Math.min(N, j + 3); jj++) for (let ii = i; ii < Math.min(N, i + 3); ii++) grid[jj * N + ii] = c;
        }
    }
    // roads: every cell within half of a segment
    const segs = roadsBy.get(key) || [];
    for (let s = 0; s < segs.length; s += 5) {
        const x0 = segs[s], z0 = segs[s + 1], x1 = segs[s + 2], z1 = segs[s + 3], h = segs[s + 4];
        const L = Math.hypot(x1 - x0, z1 - z0), steps = Math.max(1, Math.ceil(L / (RES * 0.5)));
        const reach = Math.ceil(h / RES);
        for (let k = 0; k <= steps; k++) {
            const x = x0 + ((x1 - x0) * k) / steps, z = z0 + ((z1 - z0) * k) / steps;
            const ci = Math.floor((x - X0) / RES), cj = Math.floor((z - Z0) / RES);
            for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) {
                const ii = ci + di, jj = cj + dj;
                if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue;
                const cx = X0 + (ii + 0.5) * RES, cz = Z0 + (jj + 0.5) * RES;
                if (Math.hypot(cx - x, cz - z) <= h + RES * 0.35) grid[jj * N + ii] |= 64;
            }
        }
    }
    // buildings: every cell whose centre is in a footprint (plus the cells round it: a crown mustn't swallow a house)
    for (let cx = bx * 40; cx < bx * 40 + 40; cx++) for (let cz = bz * 40; cz < bz * 40 + 40; cz++) {
        const f = path.join(BLD, cx + '_' + cz + '.json');
        if (!fs.existsSync(f)) continue;
        for (const r of Object.values(JSON.parse(fs.readFileSync(f, 'utf8')))) {
            const p = r.p;
            let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
            for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
            for (let jj = Math.floor((b - 4 - Z0) / RES); jj <= Math.floor((d + 4 - Z0) / RES); jj++) {
                if (jj < 0 || jj >= N) continue;
                for (let ii = Math.floor((a - 4 - X0) / RES); ii <= Math.floor((c + 4 - X0) / RES); ii++) if (ii >= 0 && ii < N) grid[jj * N + ii] |= 64;
            }
        }
    }
    fs.writeFileSync(path.join(OUT, key + '.bin'), zlib.deflateSync(grid, { level: 6 }));
    if (++done % 10 === 0) log(done, '/', blocks.size, 'blocks');
}
cdl.close();
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, res: RES, block: BLOCK, blocks: [...blocks].sort() }));
log('done', done, 'blocks into mapohio/cover');
