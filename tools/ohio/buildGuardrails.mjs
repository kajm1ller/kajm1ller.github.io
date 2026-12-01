#!/usr/bin/env node
/**
 * tools/ohio/buildGuardrails.mjs
 *
 * Steel guard rails along both sides of every on and off ramp in Ohio (motorway_link / trunk_link, BG's too), drawn by
 * js/game/guardrails.js, from the Geofabrik Ohio .osm.pbf into mapohio/guardrails/<bx>_<bz>.json per 32 km block:
 * { chunks: { "<cx>_<cz>": { lines: [[x, z, ...]] } } } (decimetres, 800 m chunks by a line's first point, lines split
 * every SPLIT m). Each rail runs OUT m past the ramp's drawn edge (its US width, tools/usRoadWidths.mjs), and is left
 * out wherever it would stand on or by another road (the gore where the ramp leaves or joins the motorway, ramps
 * merging, the street at its far end) and on bridges (they have their own parapets).
 *
 *   node --max-old-space-size=12000 tools/ohio/buildGuardrails.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, 'mapohio/guardrails');
const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const BLOCK = 32000, CHUNK = 800, SPLIT = 150, STEP = 2, OUT_M = 0.6, CLEAR = 2.5, MIN_RUN = 10;
const LINKS = new Set(['motorway_link', 'trunk_link']);
const ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service',
    'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const dm = (v) => Math.round(v * 10);
const segDist = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    return Math.hypot(px - ax - t * dx, pz - az - t * dz);
};

/**
 * The rail lines beside one ramp: its two edges offset by `off`, sampled every STEP m, kept where `clear(x, z)` says
 * nothing else is there, in runs of at least MIN_RUN m: [[[x, z], ...], ...]
 */
export function railsAlong(pts, off, clear) {
    const out = [];
    for (const side of [1, -1]) {
        let run = [];
        const flush = () => { if (run.length * STEP >= MIN_RUN) out.push(run); run = []; };
        for (let i = 0; i + 1 < pts.length; i++) {
            const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
            if (L < 1e-3) continue;
            const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz * side, nz = ux * side;
            for (let s = 0; s < L; s += STEP) {
                const x = ax + ux * s + nx * off, z = az + uz * s + nz * off;
                if (clear(x, z)) run.push([x, z]); else flush();
            }
        }
        flush();
    }
    return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const file = fs.readFileSync(PBF);
    const ways = [];
    const need = new Set();
    scanPbf(file, {
        way(id, refs, t) {
            if (!ROADS.has(t.highway) || t.area === 'yes' || refs.length < 2) return;
            const link = LINKS.has(t.highway);
            const elevated = (t.bridge && t.bridge !== 'no') || (t.tunnel && t.tunnel !== 'no');
            const half = (parseFloat(t.width) || usRoadWidth(t) || 6) / 2;
            ways.push({ refs, link, elevated, half });
            for (const r of refs) need.add(r);
        },
    });
    const pos = new Map();
    scanPbf(file, {
        node(id, la, lo) {
            if (!need.has(id)) return;
            if (la < OHIO_BOX.minLat - 0.2 || la > OHIO_BOX.maxLat + 0.2 || lo < OHIO_BOX.minLon - 0.2 || lo > OHIO_BOX.maxLon + 0.2) return;
            pos.set(id, [projX(lo), projZ(la)]);
        },
    });
    // every road's segments in a grid (the rails keep off them)
    const G = 40, grid = new Map();
    for (const w of ways) {
        w.pts = w.refs.map((r) => pos.get(r)).filter(Boolean);
        for (let i = 0; i + 1 < w.pts.length; i++) {
            const [ax, az] = w.pts[i], [bx, bz] = w.pts[i + 1], r = w.half + CLEAR + 1;
            for (let cx = Math.floor((Math.min(ax, bx) - r) / G); cx <= Math.floor((Math.max(ax, bx) + r) / G); cx++) {
                for (let cz = Math.floor((Math.min(az, bz) - r) / G); cz <= Math.floor((Math.max(az, bz) + r) / G); cz++) {
                    const k = cx * 1e6 + cz;
                    let l = grid.get(k);
                    if (!l) grid.set(k, (l = []));
                    l.push({ w, ax, az, bx, bz });
                }
            }
        }
    }
    const chunks = new Map();
    let km = 0, nRamps = 0;
    for (const w of ways) {
        if (!w.link || w.elevated || w.pts.length < 2) continue;
        nRamps++;
        const clear = (x, z) => {
            for (const s of grid.get(Math.floor(x / G) * 1e6 + Math.floor(z / G)) || []) {
                if (s.w === w) continue;
                if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.w.half + CLEAR) return false;
            }
            return true;
        };
        for (const run of railsAlong(w.pts, w.half + OUT_M, clear)) {
            for (let i = 0; i < run.length; i += Math.round(SPLIT / STEP)) {
                const piece = run.slice(i, i + Math.round(SPLIT / STEP) + 1);
                if (piece.length < 2) continue;
                km += ((piece.length - 1) * STEP) / 1000;
                const k = Math.floor(piece[0][0] / CHUNK) + '_' + Math.floor(piece[0][1] / CHUNK);
                if (!chunks.has(k)) chunks.set(k, { lines: [] });
                chunks.get(k).lines.push(piece.flatMap(([x, z]) => [dm(x), dm(z)]));
            }
        }
    }
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    const blocks = new Map();
    for (const [k, c] of chunks) {
        const [cx, cz] = k.split('_').map(Number);
        const bk = Math.floor((cx * CHUNK) / BLOCK) + '_' + Math.floor((cz * CHUNK) / BLOCK);
        if (!blocks.has(bk)) blocks.set(bk, {});
        blocks.get(bk)[k] = c;
    }
    const index = {};
    for (const [bk, ch] of blocks) { fs.writeFileSync(path.join(OUT, bk + '.json'), JSON.stringify({ chunks: ch })); index[bk] = Object.keys(ch).length; }
    fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, block: BLOCK, chunk: CHUNK, blocks: index }));
    console.log(`${nRamps} ramps, ${km.toFixed(0)} km of guard rail in ${chunks.size} chunks -> mapohio/guardrails`);
}
