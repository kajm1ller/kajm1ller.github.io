#!/usr/bin/env node
/**
 * tools/ohio/gradeRoads.mjs
 *
 * Grades the ground under Ohio's roads, as road builders do: the lidar's 16 m grid put every road straight on the bare
 * earth, ditches, embankment edges and all, so roads and ramps came out bumpy, and a bridge's deck (on its embankment
 * tops, terrain.js _addBridges) rarely met the road coming up to it. Each road gets a smooth profile along its centre
 * line (the lidar there, smoothed over a stretch that grows with the road's class), and every grid sample under and
 * beside it is moved to that profile (fully within HALF + FULL m of the centre line, fading out by HALF + FADE; where
 * roads meet, a weighted mean, the bigger road weighing more). A road coming off a bridge starts, for its first 15 m,
 * at exactly the height terrain.js gives that end of the deck (the highest lidar within 15 m beyond it), so the deck
 * and the road meet. Bridges' own ways and tunnels aren't graded (the ground under a bridge stays the ground).
 *
 * Reads the raw tiles / terrain.bin from a backup it makes the first time (.cache/terrain-raw/), so it can be run again;
 * writes terrain/ohio/<tx>_<tz>.bin and the base level of js/game/data/terrain.bin outside Bowling Green's box
 * (coarseBox: BG's own ground is left exactly as it is). After it: clear .cache/mapohio-bin* and restart the server.
 * Motorways, trunks and their ramps also get their profile written into the header (`roadDecks`): terrain.js gives
 * them their own smooth surface (roadDeckAt / surfaceAt) and mapPartParse.js lays the road on it.
 *
 *   node --max-old-space-size=16000 tools/ohio/gradeRoads.mjs [--near=x,z,r]   (--near: only the tiles round there)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';
import { Terrain, encodeTerrain } from '../../js/game/terrain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const TILES = path.join(ROOT, 'terrain/ohio');
const BASE = path.join(ROOT, 'js/game/data/terrain.bin');
const RAW = path.join(ROOT, '.cache/terrain-raw');
const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const STEP = 6;                 // m between profile samples
// Roads that get their own smooth surface (terrain.js roadDeckAt): the 16 m grid can't draw a ramp a few metres wide
// climbing beside the motorway (the ground between them is a slope the grid samples either side of), so the road itself
// follows its profile and the ground meets it at the edges (mapPartParse.js)
const DECK_CLASSES = new Set(['motorway', 'trunk', 'motorway_link', 'trunk_link', 'primary_link']);
const FULL = 7, FADE = 22;      // m past the road's edge: fully graded, faded out by
// smoothing length (m) and weight where roads meet, by class
const CLASS = {
    motorway: [140, 6], trunk: [120, 5], primary: [90, 4], secondary: [70, 3], tertiary: [60, 2.5],
    motorway_link: [70, 4.5], trunk_link: [70, 4], primary_link: [50, 3], secondary_link: [45, 2.5], tertiary_link: [40, 2],
    unclassified: [45, 1.5], residential: [40, 1.5], living_street: [30, 1]
};

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

/** A file's header and its levels' raw Uint16 samples. */
function readBin(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n)));
    return head;
}

/**
 * A road's profile: heights every STEP m along pts from `ground`, smoothed over `len` m (three box passes), the samples
 * in `pins` ({ at: 0 | 1, y, run }) held at y for `run` m from that end (and after each pass).
 */
export function roadProfile(pts, ground, len, pins = []) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[cum.length - 1];
    const n = Math.max(2, Math.round(L / STEP) + 1);
    const xs = new Float64Array(n), zs = new Float64Array(n);
    let k = 1;
    for (let i = 0; i < n; i++) {
        const s = (L * i) / (n - 1);
        while (k < cum.length - 1 && cum[k] < s) k++;
        const f = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1);
        xs[i] = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f;
        zs[i] = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f;
    }
    let h = new Float64Array(n);
    for (let i = 0; i < n; i++) h[i] = ground(xs[i], zs[i]);
    const ds = L / (n - 1 || 1);
    const pin = () => {
        for (const p of pins) {
            const m = Math.min(n, Math.round(p.run / ds) + 1);
            for (let q = 0; q < m; q++) h[p.at === 0 ? q : n - 1 - q] = p.y;
        }
    };
    pin();
    const r = Math.max(1, Math.round(len / 3 / ds / 2));
    for (let pass = 0; pass < 3; pass++) {
        const o = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            // (a window that shrinks at the ends, so the ends keep their own height)
            const w = Math.min(r, i, n - 1 - i);
            let s = 0;
            for (let q = i - w; q <= i + w; q++) s += h[q];
            o[i] = s / (2 * w + 1);
        }
        h = o;
        pin();
    }
    return { xs, zs, h, len: L };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const near = (process.argv.find((a) => a.startsWith('--near=')) || '').slice(7).split(',').map(Number);
    const nearBox = near.length === 3 ? [near[0] - near[2], near[1] - near[2], near[0] + near[2], near[1] + near[2]] : null;

    // ---- the raw ground (backed up once) ----
    fs.mkdirSync(path.join(RAW, 'ohio'), { recursive: true });
    if (!fs.existsSync(path.join(RAW, 'terrain.bin'))) fs.copyFileSync(BASE, path.join(RAW, 'terrain.bin'));
    const index = JSON.parse(fs.readFileSync(path.join(TILES, 'index.json'), 'utf8'));
    for (const k of index.tiles) { const f = path.join(RAW, 'ohio', k + '.bin'); if (!fs.existsSync(f)) fs.copyFileSync(path.join(TILES, k + '.bin'), f); }
    const rawBase = new Uint8Array(fs.readFileSync(path.join(RAW, 'terrain.bin')));
    const T = Terrain.decode(rawBase);
    T.attachTiles(index, (k) => { try { return new Uint8Array(fs.readFileSync(path.join(RAW, 'ohio', k + '.bin'))); } catch { return null; } }, 48);
    const ground = (x, z) => T.smoothHeightAt(x, z);
    const baseHead = readBin(rawBase);
    const CB = baseHead.coarseBox;
    const inBG = (x, z) => CB && x >= CB.x0 && x <= CB.x1 && z >= CB.z0 && z <= CB.z1;
    log('raw ground ready,', index.tiles.length, 'tiles');

    // ---- bridge ends (as terrain.js puts them: the highest lidar within 15 m beyond each end) ----
    const bridgeData = [...(baseHead.bridges || []), ...(baseHead.bridgesMore || [])];
    const seen = new Set(bridgeData.map((b) => b.i).filter((i) => i !== undefined));
    for (const k of index.tiles) {
        const h = readBin(new Uint8Array(fs.readFileSync(path.join(RAW, 'ohio', k + '.bin'))));
        for (const b of h.bridges || []) if (b.i === undefined || !seen.has(b.i)) { if (b.i !== undefined) seen.add(b.i); bridgeData.push(b); }
    }
    const ends = new Map();   // 4 m cell -> [{ x, z, y }]
    let nEnds = 0;
    for (const b of bridgeData) {
        const p = b.p, n = p.length / 2;
        if (n < 2) continue;
        for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
            const x = p[i * 2] / 10, z = p[i * 2 + 1] / 10, dx = x - p[j * 2] / 10, dz = z - p[j * 2 + 1] / 10, l = Math.hypot(dx, dz) || 1;
            if (nearBox && (x < nearBox[0] - 2000 || x > nearBox[2] + 2000 || z < nearBox[1] - 2000 || z > nearBox[3] + 2000)) continue;
            let y = -Infinity;
            for (let d = 0; d <= 15; d++) y = Math.max(y, ground(x + (dx / l) * d, z + (dz / l) * d));
            const key = Math.floor(x / 4) * 1e6 + Math.floor(z / 4);
            if (!ends.has(key)) ends.set(key, []);
            ends.get(key).push({ x, z, y });
            nEnds++;
        }
    }
    const endNear = (x, z) => {
        let best = null, bd = 3;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const e of ends.get((Math.floor(x / 4) + a) * 1e6 + Math.floor(z / 4) + b) || []) {
            const d = Math.hypot(e.x - x, e.z - z);
            if (d < bd) { bd = d; best = e; }
        }
        return best;
    };
    log(bridgeData.length, 'bridges,', nEnds, 'ends');

    // ---- BG's motorways and ramps as its map draws them (map.osm, curved by tools/smoothRoads.mjs in exportBg.mjs):
    // their surfaces follow exactly that line and width, or the drawn road strays off its own surface ----
    const bgDrawn = new Map();   // way id -> { pts, half }
    {
        const osm = fs.readFileSync(path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm'), 'utf8');
        const np = new Map();
        for (const m of osm.matchAll(/<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"/g)) np.set(m[1], [projX(+m[3]), projZ(+m[2])]);
        for (const m of osm.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
            const hw = /<tag k="highway" v="([^"]*)"/.exec(m[2]);
            if (!hw || !DECK_CLASSES.has(hw[1])) continue;
            const pts = [...m[2].matchAll(/<nd ref="(\d+)"/g)].map((r) => np.get(r[1])).filter(Boolean);
            const w = /<tag k="width" v="([\d.]+)"/.exec(m[2]);
            if (pts.length >= 2) bgDrawn.set(+m[1], { pts, half: w ? +w[1] / 2 : null });
        }
        log(bgDrawn.size, "of BG's motorways / ramps as drawn");
    }

    // ---- roads ----
    const file = fs.readFileSync(PBF);
    const roads = [];
    const need = new Set();
    scanPbf(file, {
        way(id, refs, t) {
            if (!(t.highway in CLASS) || t.area === 'yes') return;
            if ((t.bridge && t.bridge !== 'no') || (t.tunnel && t.tunnel !== 'no') || t.covered === 'yes') return;
            if (refs.length < 2) return;
            roads.push({ id, refs, t });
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
    need.clear();
    const ways = [];
    for (const { id, refs, t } of roads) {
        let pts = refs.map((r) => pos.get(r)).filter(Boolean);
        if (pts.length < 2) continue;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        if (nearBox && (x1 < nearBox[0] || x0 > nearBox[2] || z1 < nearBox[1] || z0 > nearBox[3])) continue;
        let half = (parseFloat(t.width) || usRoadWidth(t) || 7) / 2;
        const [len, wt] = CLASS[t.highway];
        const deck = DECK_CLASSES.has(t.highway);
        const drawn = deck && bgDrawn.get(id);
        if (drawn && pts.some(([x, z]) => inBG(x, z))) { pts = drawn.pts; if (drawn.half) half = drawn.half; }
        ways.push({ id: ways.length, deck, link: /_link$/.test(t.highway), pts, half, len, wt, box: [x0 - half - FADE, z0 - half - FADE, x1 + half + FADE, z1 + half + FADE], prof: null });
    }
    roads.length = 0; pos.clear();
    log(ways.length, 'roads to grade');

    // ---- each tile (and the base level): every sample near a road to the roads' profiles ----
    let pinned = 0;
    const profileOf = (w) => {
        if (w.prof) return w.prof;
        const pins = [];
        const n = w.pts.length;
        for (const [at, i] of [[0, 0], [1, n - 1]]) {
            const e = endNear(w.pts[i][0], w.pts[i][1]);
            if (e) { pins.push({ at, y: e.y, run: 15 }); pinned++; }
        }
        w.prof = roadProfile(w.pts, ground, w.len, pins);
        if (w.deck && w.link) meetMain(w, w.prof);
        return w.prof;
    };
    // ---- ramps meet their motorway: graded apart, a ramp running beside the motorway before it splits off came out up
    // to ~0.7 m off it, and where their surfaces overlap one buried the other. Over the stretch it's on (or touching) the
    // main road's surface, the ramp takes the main road's height there, the difference eased out over MEET_EASE m beyond.
    const MEET_EASE = 80, MAIN_CELL = 64;
    const mainGrid = new Map();   // 64 m cell -> [{ w, i }] segments of the motorways' and trunks' profiles
    let mainReady = false, met = 0;
    const mainSegs = () => {
        if (mainReady) return;
        mainReady = true;
        for (const m of ways) {
            if (!m.deck || m.link) continue;
            const P = profileOf(m);
            m.keep = true;                                         // (held to the end: ramps anywhere may need it)
            for (let i = 0; i + 1 < P.xs.length; i++) {
                const cx = Math.floor((P.xs[i] + P.xs[i + 1]) / 2 / MAIN_CELL), cz = Math.floor((P.zs[i] + P.zs[i + 1]) / 2 / MAIN_CELL);
                const k = cx * 1e6 + cz;
                if (!mainGrid.has(k)) mainGrid.set(k, []);
                mainGrid.get(k).push({ w: m, i });
            }
        }
        log(mainGrid.size, "cells of motorway / trunk surface for the ramps to meet");
    };
    /** The main road surface over (x, z) within reach r of its edge: its height there, or null. */
    const mainAt = (x, z, r) => {
        let best = null, bestE = r;
        const cx = Math.floor(x / MAIN_CELL), cz = Math.floor(z / MAIN_CELL);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const { w: m, i } of mainGrid.get((cx + a) * 1e6 + cz + b) || []) {
            const P = m.prof, ax = P.xs[i], az = P.zs[i], ex = P.xs[i + 1] - ax, ez = P.zs[i + 1] - az, l2 = ex * ex + ez * ez || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
            const e = Math.hypot(x - ax - ex * t, z - az - ez * t) - m.half;
            if (e < bestE) { bestE = e; best = P.h[i] + (P.h[i + 1] - P.h[i]) * t; }
        }
        return best;
    };
    function meetMain(w, P) {
        mainSegs();
        const n = P.h.length, ds = P.len / (n - 1 || 1);
        const tgt = new Float64Array(n).fill(NaN);
        let any = false;
        for (let i = 0; i < n; i++) {
            const y = mainAt(P.xs[i], P.zs[i], w.half + 0.5);         // its edge on or touching the main road's
            if (y !== null && Math.abs(y - P.h[i]) < 2.5) { tgt[i] = y; any = true; }   // (not one passing over or under it)
        }
        if (!any) return;
        met++;
        // the offset to apply: on the main road the whole difference; off it, the nearest on-road sample's, fading out
        const off = new Float64Array(n);
        let last = -1;
        for (let i = 0; i < n; i++) if (!Number.isNaN(tgt[i])) { off[i] = tgt[i] - P.h[i]; last = i; } else if (last >= 0) off[i] = (tgt[last] - P.h[last]) * Math.max(0, 1 - (i - last) * ds / MEET_EASE);
        last = -1;
        for (let i = n - 1; i >= 0; i--) {
            if (!Number.isNaN(tgt[i])) { last = i; continue; }
            if (last < 0) continue;
            const o = (tgt[last] - P.h[last]) * Math.max(0, 1 - (last - i) * ds / MEET_EASE);
            if (Math.abs(o) > Math.abs(off[i])) off[i] = o;
        }
        for (let i = 0; i < n; i++) P.h[i] += off[i];
    }
    /** Grades level L's samples (heights Float32Array of game y) in place; `skip(x, z)` leaves a sample be. */
    const grade = (L, h, skip) => {
        const X1 = L.x0 + L.nx * L.cell, Z1 = L.z0 + L.nz * L.cell;
        const sumW = new Float32Array(L.nx * L.nz), sumWH = new Float32Array(L.nx * L.nz), maxF = new Float32Array(L.nx * L.nz);
        let touched = 0;
        for (const w of ways) {
            const b = w.box;
            if (b[2] < L.x0 || b[0] > X1 || b[3] < L.z0 || b[1] > Z1) continue;
            const P = profileOf(w), R = w.half + FADE;
            for (let i = 0; i + 1 < P.xs.length; i++) {
                const ax = P.xs[i], az = P.zs[i], ex = P.xs[i + 1] - ax, ez = P.zs[i + 1] - az, l2 = ex * ex + ez * ez || 1;
                const gx0 = Math.max(0, Math.floor((Math.min(ax, ax + ex) - R - L.x0) / L.cell - 0.5)), gx1 = Math.min(L.nx - 1, Math.ceil((Math.max(ax, ax + ex) + R - L.x0) / L.cell - 0.5));
                const gz0 = Math.max(0, Math.floor((Math.min(az, az + ez) - R - L.z0) / L.cell - 0.5)), gz1 = Math.min(L.nz - 1, Math.ceil((Math.max(az, az + ez) + R - L.z0) / L.cell - 0.5));
                for (let gz = gz0; gz <= gz1; gz++) {
                    const z = L.z0 + (gz + 0.5) * L.cell;
                    for (let gx = gx0; gx <= gx1; gx++) {
                        const x = L.x0 + (gx + 0.5) * L.cell;
                        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
                        const d = Math.hypot(x - ax - ex * t, z - az - ez * t);
                        if (d >= R) continue;
                        const f = d <= w.half + FULL ? 1 : 1 - (d - w.half - FULL) / (FADE - FULL);
                        const k = gz * L.nx + gx;
                        const y = P.h[i] + (P.h[i + 1] - P.h[i]) * t;
                        const wgt = f * f * w.wt;
                        sumW[k] += wgt; sumWH[k] += wgt * y;
                        if (f > maxF[k]) maxF[k] = f;
                    }
                }
            }
        }
        for (let k = 0; k < h.length; k++) {
            if (!(maxF[k] > 0)) continue;
            const gx = k % L.nx, gz = (k - gx) / L.nx;
            if (skip && skip(L.x0 + (gx + 0.5) * L.cell, L.z0 + (gz + 0.5) * L.cell)) continue;
            const y = sumWH[k] / sumW[k], f = maxF[k];
            h[k] += (y - h[k]) * f;
            touched++;
        }
        return touched;
    };
    // heights as stored -> game y and back (decode: (base - datum) + v * scale)
    const toLevels = (bytes) => {
        const head = readBin(bytes), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let off = 8 + dv.getUint32(4, true);
        const out = head.levels.map((L) => {
            const c = L.nx * L.nz, h = new Float32Array(c), b = head.base - head.datum;
            for (let i = 0; i < c; i++) h[i] = b + dv.getUint16(off + i * 2, true) * head.scale;
            off += c * 2 + ((c * 2) % 4);
            return { L, h };
        });
        return { head, out };
    };
    /** The road surfaces over the box (x0, z0, x1, z1): { i, w (half width, dm), p ([x, z] dm along it), h (game y, cm) }. */
    const decksIn = (x0, z0, x1, z1) => {
        const out = [];
        for (const w of ways) {
            if (!w.deck) continue;
            const b = w.box;
            if (b[2] < x0 || b[0] > x1 || b[3] < z0 || b[1] > z1) continue;
            const P = profileOf(w), p = [], h = [];
            for (let i = 0; i < P.xs.length; i++) { p.push(Math.round(P.xs[i] * 10), Math.round(P.zs[i] * 10)); h.push(Math.round(P.h[i] * 100)); }
            out.push({ i: w.id, w: Math.round(w.half * 10), p, h });
        }
        return out;
    };
    const write = (file, head, levels) => {
        const { levels: _drop, ...meta } = head;
        const b = head.base - head.datum;
        // encodeTerrain wants metres above meta.base (the stored zero): game y + datum
        const enc = encodeTerrain(levels.map(({ L, h }) => ({ ...L, heights: Float32Array.from(h, (v) => v - b + head.base) })), meta);
        fs.writeFileSync(file, enc);
    };

    const tileKeys = index.tiles.filter((k) => {
        if (!nearBox) return true;
        const [tx, tz] = k.split('_').map(Number), S = index.size;
        return !((tx + 1) * S < nearBox[0] || tx * S > nearBox[2] || (tz + 1) * S < nearBox[1] || tz * S > nearBox[3]);
    }).sort((a, b) => { const [ax, az] = a.split('_').map(Number), [bx, bz] = b.split('_').map(Number); return az - bz || ax - bx; });
    let total = 0;
    for (const k of tileKeys) {
        const { head, out } = toLevels(new Uint8Array(fs.readFileSync(path.join(RAW, 'ohio', k + '.bin'))));
        let n = 0;
        for (const lv of out) n += grade(lv.L, lv.h, inBG);
        { const [tx, tz] = k.split('_').map(Number), S = index.size; head.roadDecks = decksIn(tx * S, tz * S, (tx + 1) * S, (tz + 1) * S); }
        write(path.join(TILES, k + '.bin'), head, out);
        total += n;
        log(k, n, 'samples graded');
        // (profiles of roads wholly behind us can go)
        for (const w of ways) if (w.prof && !w.keep && w.box[3] < (parseInt(k.split('_')[1], 10)) * index.size - 2000) w.prof = null;
    }
    // the base level (Toledo, the corridor) outside BG's box; BG's own ground and fine level as they are
    {
        const { head, out } = toLevels(rawBase);
        const lv = out[0];
        if (!nearBox || !(nearBox[2] < lv.L.x0 || nearBox[0] > lv.L.x0 + lv.L.nx * lv.L.cell || nearBox[3] < lv.L.z0 || nearBox[1] > lv.L.z0 + lv.L.nz * lv.L.cell)) {
            const n = grade(lv.L, lv.h, inBG);
            // (BG's ground stays as it is, but its motorways and ramps get their surface too: on its 4 / 16 m grid they rode
            // over every kink and bump of the lidar, ~0.4% change of grade every 2 m)
            head.roadDecks = decksIn(lv.L.x0, lv.L.z0, lv.L.x0 + lv.L.nx * lv.L.cell, lv.L.z0 + lv.L.nz * lv.L.cell);
            write(BASE, head, out);
            total += n;
            log('base level:', n, 'samples graded');
        }
    }
    log(`done: ${total} samples graded, ${pinned} road ends met to bridge decks, ${met} ramps met to their motorway`);
}
