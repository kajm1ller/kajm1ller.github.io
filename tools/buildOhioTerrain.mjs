#!/usr/bin/env node
/**
 * tools/buildOhioTerrain.mjs
 *
 * Bakes the ground of all of Ohio outside js/game/data/terrain.bin (Bowling Green, Toledo, the I-75 corridor) as
 * streamed tiles, terrain/ohio/<tx>_<tz>.bin, read by terrain.js (Terrain.attachTiles) as you go:
 *   - TILE m square (16 km), CELL m samples (16 m, the base's coarse level), on the same global lattice as that level
 *     (sample centres at 8 + 16k... in game x / z) with OVERLAP extra samples each side, so neighbouring tiles work out
 *     identical heights along their shared edge
 *   - each tile is a one-level terrain.bin (terrain.js encodeTerrain) with base TILE_BASE m (Ohio goes down to ~138 m at
 *     the Ohio River, below terrain.bin's 150)
 *   - every tile over the box round Ohio (the state line in ohiomap/state.json, plus MARGIN: CONFIG.WORLD.SAFE_BOUNDS is
 *     that box, so its corners in the states round Ohio have ground too), not wholly inside terrain.bin's box
 *   - terrain/ohio/index.json: { size, cell, overlap, tiles: [keys] }
 * Source: USGS 3DEP bare-earth DEM (the ImageServer buildTerrain.mjs uses), fetched in EPSG:3857 straight at 16 m,
 * cached in .cache/dem-ohio/ (re-runs only fetch what's missing).
 *
 *   node tools/buildOhioTerrain.mjs [--limit=N]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { encodeTerrain } from '../js/game/terrain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache/dem-ohio');
const OUT = path.join(ROOT, 'terrain/ohio');
export const TILE = 16000, CELL = 16, OVERLAP = 2, TILE_BASE = 100;
const MARGIN = 3000;
// terrain.bin's coarse level (tools/buildTerrain.mjs WORLD): tiles wholly inside it aren't needed
const BASE = { x0: -10000, z0: -45000, x1: 18000, z1: 7500 };
const LIMIT = (() => { const a = process.argv.find((s) => s.startsWith('--limit=')); return a ? +a.slice(8) : Infinity; })();

// projection, as buildTerrain.mjs
const B = { minLat: 41.3023, minLon: -83.7549, maxLat: 41.4497, maxLon: -83.5579 };
const R = 6378137, D2R = Math.PI / 180;
const LAT0 = (B.minLat + B.maxLat) / 2, LON0 = (B.minLon + B.maxLon) / 2, COSL = Math.cos(LAT0 * D2R);
const OX = -2324.73, OZ = -748.02;
const X0 = LON0 * D2R * R, Y0 = R * Math.log(Math.tan(Math.PI / 4 + LAT0 * D2R / 2));
const SERVICE = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';

function readTiff(buf) {
    const le = buf[0] === 0x49;
    const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
    const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
    const ifd = u32(4), n = u16(ifd), tags = {};
    for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4);
        const size = { 1: 1, 3: 2, 4: 4, 16: 8 }[type] || 4;
        const off = count * size > 4 ? u32(e + 8) : e + 8;
        const vals = [];
        for (let k = 0; k < count; k++) vals.push(size === 2 ? u16(off + k * 2) : size === 1 ? buf[off + k] : u32(off + k * 4));
        tags[tag] = vals;
    }
    const W = tags[256][0], H = tags[257][0];
    if ((tags[259] || [1])[0] !== 1) throw new Error('compressed TIFF');
    const data = new Float32Array(W * H);
    const rd = (o) => (le ? buf.readFloatLE(o) : buf.readFloatBE(o));
    if (tags[324]) {
        const tw = tags[322][0], th = tags[323][0], across = Math.ceil(W / tw);
        tags[324].forEach((off, t) => {
            const tx = (t % across) * tw, ty = Math.floor(t / across) * th;
            for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const X = tx + x, Y = ty + y; if (X < W && Y < H) data[Y * W + X] = rd(off + (y * tw + x) * 4); }
        });
    } else {
        const rps = (tags[278] || [H])[0];
        tags[273].forEach((off, s) => { const y0 = s * rps; for (let i = 0; i < rps * W && y0 * W + i < W * H; i++) data[y0 * W + i] = rd(off + i * 4); });
    }
    return { width: W, height: H, data };
}

/** Tiles touching Ohio (the state line's rings, even-odd, plus MARGIN). */
function ohioTiles() {
    const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'ohiomap/state.json'), 'utf8')).state;
    const rings = state.map((p) => { const r = []; for (let i = 0; i < p.length; i += 2) r.push([p[i], p[i + 1]]); return r; });
    const inside = (x, z) => {
        let c = false;
        for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const [xi, zi] = r[i], [xj, zj] = r[j];
            if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
        }
        return c;
    };
    const nearEdge = (x, z) => rings.some((r) => r.some(([px, pz]) => Math.abs(px - x) < MARGIN + 1000 && Math.abs(pz - z) < MARGIN + 1000));
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const r of rings) for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const out = [];
    for (let tx = Math.floor((x0 - MARGIN) / TILE); tx <= Math.floor((x1 + MARGIN) / TILE); tx++) {
        for (let tz = Math.floor((z0 - MARGIN) / TILE); tz <= Math.floor((z1 + MARGIN) / TILE); tz++) {
            const ax = tx * TILE, az = tz * TILE;
            if (ax >= BASE.x0 && ax + TILE <= BASE.x1 && az >= BASE.z0 && az + TILE <= BASE.z1) continue;
            out.push([tx, tz]);   // (the whole box: inside / nearEdge kept for a tighter cut if disk ever matters)
        }
    }
    return out;
}

async function fetchTile(tx, tz) {
    const n = TILE / CELL + 2 * OVERLAP;
    const x0 = tx * TILE - OVERLAP * CELL, z0 = tz * TILE - OVERLAP * CELL;
    const file = path.join(CACHE, `t16_${tx}_${tz}.tif`);
    if (fs.existsSync(file) && fs.statSync(file).size > 1000) return { x0, z0, n, buf: fs.readFileSync(file) };
    const wx0 = x0, wx1 = x0 + n * CELL, wz0 = z0, wz1 = z0 + n * CELL;
    const minX = X0 + (wx0 - OX) / COSL, maxX = X0 + (wx1 - OX) / COSL, maxY = Y0 - (wz0 - OZ) / COSL, minY = Y0 - (wz1 - OZ) / COSL;
    const url = `${SERVICE}?bbox=${minX},${minY},${maxX},${maxY}&bboxSR=3857&imageSR=3857&size=${n},${n}&format=tiff&pixelType=F32&compression=None&interpolation=RSP_BilinearInterpolation&f=image`;
    for (let tries = 0; tries < 12; tries++) {
        try {
            const r = await fetch(url);
            const b = Buffer.from(await r.arrayBuffer());
            if (b[0] === 0x49 || b[0] === 0x4d) { fs.writeFileSync(file, b); return { x0, z0, n, buf: b }; }
        } catch (e) { /* retried */ }
        await new Promise((res) => setTimeout(res, 2500 * (tries + 1)));
    }
    throw new Error(`tile ${tx},${tz} failed`);
}

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
// nearest Bowling Green first: the corridor and the cities you can drive to soonest are there earliest
const tiles = ohioTiles().sort((a, b) => Math.hypot(a[0] + 0.5, a[1] + 0.5) - Math.hypot(b[0] + 0.5, b[1] + 0.5)).slice(0, LIMIT);
console.log(`${tiles.length} tiles`);
const t0 = Date.now();
const done = [];
let i = 0;
const worker = async () => {
    while (i < tiles.length) {
        const [tx, tz] = tiles[i++];
        const key = `${tx}_${tz}`;
        const outFile = path.join(OUT, key + '.bin');
        if (!fs.existsSync(outFile)) {
            const { x0, z0, n, buf } = await fetchTile(tx, tz);
            const t = readTiff(buf);
            const heights = new Float32Array(n * n);
            let holes = 0;
            for (let k = 0; k < n * n; k++) { const v = t.data[k]; heights[k] = v > -1000 ? v : NaN; if (!(v > -1000)) holes++; }
            // holes (no data: the lake's far side): from their neighbours, else the lake's surface
            for (let pass = 0; pass < 64 && holes; pass++) {
                holes = 0;
                for (let j = 0; j < n; j++) for (let q = 0; q < n; q++) {
                    if (!Number.isNaN(heights[j * n + q])) continue;
                    let s = 0, c = 0;
                    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const qq = q + a, jj = j + b; if (qq >= 0 && qq < n && jj >= 0 && jj < n && !Number.isNaN(heights[jj * n + qq])) { s += heights[jj * n + qq]; c++; } }
                    if (c) heights[j * n + q] = s / c; else holes++;
                }
            }
            for (let k = 0; k < n * n; k++) if (Number.isNaN(heights[k])) heights[k] = 174;   // (Lake Erie's surface)
            fs.writeFileSync(outFile, encodeTerrain([{ x0, z0, cell: CELL, nx: n, nz: n, heights }], { base: TILE_BASE, tile: key, source: 'USGS 3DEP bare-earth DEM' }));
        }
        done.push(key);
        if (done.length % 10 === 0) console.log(`${done.length}/${tiles.length} (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
    }
};
await Promise.all([worker(), worker()]);   // (two at a time: the service is slow, and we don't want to hammer it)
const all = fs.readdirSync(OUT).filter((f) => f.endsWith('.bin')).map((f) => f.slice(0, -4)).sort();
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, size: TILE, cell: CELL, overlap: OVERLAP, base: TILE_BASE, built: new Date().toISOString(), tiles: all }));
console.log(`wrote ${all.length} tiles to ${OUT}`);
