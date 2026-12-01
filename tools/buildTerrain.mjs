/**
 * tools/buildTerrain.mjs
 *
 * Bakes the real ground height of the map (js/game/data/terrain.bin, read by js/game/terrain.js) from the USGS 3D
 * Elevation Program's bare-earth lidar DEM (buildings and trees taken out; ponds flattened), fetched from its
 * ImageServer:
 *   https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer
 *
 * The game's projection (tools/build*.mjs, mapLoader.js MAP_OFFSET) is Web Mercator (EPSG:3857) scaled by
 * cos(LAT0), so tiles are asked for in EPSG:3857 with square pixels that land exactly on a grid in game x / z (asking
 * in lat / lon made the server stretch each tile and the tiles didn't meet).
 *
 * Two levels, both Uint16 centimetres above BASE:
 *   - coarse: the whole map (x -10000..18000, z -45000..7500: Bowling Green, the I-75 corridor and Toledo) every COARSE m
 *   - fine:   the town (the district boxes plus a margin) every FINE m
 * Raw tiles are cached in .cache/dem/ (gitignored); --refetch fetches them again.
 *
 * Usage: node tools/buildTerrain.mjs [--refetch]  ->  js/game/data/terrain.bin
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DISTRICTS } from '../js/game/districts.js';
import { encodeTerrain, TERRAIN_DATUM } from '../js/game/terrain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache/dem');
const OUT_FILE = path.join(ROOT, 'js/game/data/terrain.bin');
const REFETCH = process.argv.includes('--refetch');

// The OSM extract's bounds (map.osm) fix the projection's centre, as in every other bake
const B = { minLat: 41.3023, minLon: -83.7549, maxLat: 41.4497, maxLon: -83.5579 };
const R = 6378137, D2R = Math.PI / 180;
const LAT0 = (B.minLat + B.maxLat) / 2, LON0 = (B.minLon + B.maxLon) / 2, COSL = Math.cos(LAT0 * D2R);
const OX = -2324.73, OZ = -748.02;                  // = ANOTHERMAPO_CONFIG.MAP_OFFSET in mapLoader.js
const X0 = LON0 * D2R * R, Y0 = R * Math.log(Math.tan(Math.PI / 4 + LAT0 * D2R / 2));

const SRC_CELL = 4;                                   // m: what's fetched
// Bowling Green (x -10000..6000, z -9000..7500) and, north of it, Toledo and the I-75 corridor (tools/toledo/).
// z0 moved north by whole tiles (TILE * SRC_CELL = 4 km) so BG's cached tiles keep their names (TILE_ROW_SHIFT).
const WORLD = { x0: -10000, z0: -45000, x1: 18000, z1: 7500 };
const TILE_ROW_SHIFT = (-9000 - WORLD.z0) / 4000;
const COARSE = 16, FINE = 4, TOWN_MARGIN = 700;
const TILE = 1000;

const SERVICE = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';

/** Reads an uncompressed float32 single-band TIFF (strips or tiles). */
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

/** The 4 m source grid over WORLD (fetched tile by tile, cached). Rows run along +z (south). */
async function sourceGrid() {
    const nx = Math.round((WORLD.x1 - WORLD.x0) / SRC_CELL), nz = Math.round((WORLD.z1 - WORLD.z0) / SRC_CELL);
    const grid = new Float32Array(nx * nz).fill(NaN);
    fs.mkdirSync(CACHE, { recursive: true });
    for (let tz = 0; tz < Math.ceil(nz / TILE); tz++) {
        for (let tx = 0; tx < Math.ceil(nx / TILE); tx++) {
            const cw = Math.min(TILE, nx - tx * TILE), ch = Math.min(TILE, nz - tz * TILE);
            const file = path.join(CACHE, `t_${SRC_CELL}_${tx}_${tz - TILE_ROW_SHIFT}.tif`);
            let buf = !REFETCH && fs.existsSync(file) ? fs.readFileSync(file) : null;
            if (!buf) {
                const wx0 = WORLD.x0 + tx * TILE * SRC_CELL, wx1 = wx0 + cw * SRC_CELL, wz0 = WORLD.z0 + tz * TILE * SRC_CELL, wz1 = wz0 + ch * SRC_CELL;
                const minX = X0 + (wx0 - OX) / COSL, maxX = X0 + (wx1 - OX) / COSL, maxY = Y0 - (wz0 - OZ) / COSL, minY = Y0 - (wz1 - OZ) / COSL;
                const url = `${SERVICE}?bbox=${minX},${minY},${maxX},${maxY}&bboxSR=3857&imageSR=3857&size=${cw},${ch}&format=tiff&pixelType=F32&compression=None&interpolation=RSP_BilinearInterpolation&f=image`;
                for (let tries = 0; tries < 12 && !buf; tries++) {
                    try {
                        const r = await fetch(url);
                        const b = Buffer.from(await r.arrayBuffer());
                        if (b[0] === 0x49 || b[0] === 0x4d) buf = b;
                    } catch (e) { /* retried */ }
                    if (!buf) await new Promise((res) => setTimeout(res, 2500 * (tries + 1)));   // (the service drops requests now and then)
                }
                if (!buf) throw new Error(`tile ${tx},${tz} failed`);
                fs.writeFileSync(file, buf);
                process.stdout.write(`fetched ${tx},${tz} `);
            }
            const t = readTiff(buf);
            for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
                const v = t.data[y * t.width + x];
                grid[(tz * TILE + y) * nx + tx * TILE + x] = v > -1000 ? v : NaN;
            }
        }
    }
    return { nx, nz, grid };
}

/** Box-averaged level of the source grid over [x0, x1) x [z0, z1) every `cell` m (cell a multiple of SRC_CELL). */
function level(src, x0, z0, x1, z1, cell) {
    const k = Math.round(cell / SRC_CELL);
    const nx = Math.round((x1 - x0) / cell), nz = Math.round((z1 - z0) / cell);
    const out = new Float32Array(nx * nz);
    const sx0 = Math.round((x0 - WORLD.x0) / SRC_CELL), sz0 = Math.round((z0 - WORLD.z0) / SRC_CELL);
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            let s = 0, n = 0;
            for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) {
                const X = sx0 + i * k + a, Z = sz0 + j * k + b;
                if (X < 0 || Z < 0 || X >= src.nx || Z >= src.nz) continue;
                const v = src.grid[Z * src.nx + X];
                if (!Number.isNaN(v)) { s += v; n++; }
            }
            out[j * nx + i] = n ? s / n : NaN;
        }
    }
    // fill any holes from their neighbours
    for (let pass = 0; pass < 8; pass++) {
        let holes = 0;
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
            if (!Number.isNaN(out[j * nx + i])) continue;
            let s = 0, n = 0;
            for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = out[(j + dj) * nx + i + di]; if (i + di >= 0 && i + di < nx && j + dj >= 0 && j + dj < nz && !Number.isNaN(v)) { s += v; n++; } }
            if (n) out[j * nx + i] = s / n; else holes++;
        }
        if (!holes) break;
    }
    return { x0, z0, cell, nx, nz, heights: out };
}

const src = await sourceGrid();
console.log();
let tx0 = Infinity, tx1 = -Infinity, tz0 = Infinity, tz1 = -Infinity;
for (const d of DISTRICTS) { tx0 = Math.min(tx0, d.minX); tx1 = Math.max(tx1, d.maxX); tz0 = Math.min(tz0, d.minZ); tz1 = Math.max(tz1, d.maxZ); }
const snap = (v, c, up) => (up ? Math.ceil(v / c) : Math.floor(v / c)) * c;
const coarse = level(src, WORLD.x0, WORLD.z0, WORLD.x1, WORLD.z1, COARSE);
const fine = level(src, snap(tx0 - TOWN_MARGIN, 16), snap(tz0 - TOWN_MARGIN, 16), snap(tx1 + TOWN_MARGIN, 16, true), snap(tz1 + TOWN_MARGIN, 16, true), FINE);
// coarseBox (terrain.js): Bowling Green's own map keeps the 64 m drawn grid it was baked on; outside it (Toledo, the rest of
// Ohio) the ground is drawn on the lidar's 16 m. Edges on 128 m lines (phones' coarse step).
const COARSE_BOX = {"x0":-9984,"x1":6016,"z0":-9088,"z1":7552};
const buf = encodeTerrain([coarse, fine], { source: 'USGS 3DEP bare-earth DEM (3DEPElevation ImageServer)', fetched: new Date().toISOString().slice(0, 10), coarseBox: COARSE_BOX });
fs.writeFileSync(OUT_FILE, buf);
console.log(`coarse ${coarse.nx} x ${coarse.nz} @ ${COARSE} m, fine ${fine.nx} x ${fine.nz} @ ${FINE} m (x ${fine.x0}..${fine.x0 + fine.nx * FINE}, z ${fine.z0}..${fine.z0 + fine.nz * FINE}), datum ${TERRAIN_DATUM} m`);
console.log(`wrote ${path.relative(ROOT, OUT_FILE)} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
