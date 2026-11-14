/**
 * tools/buildSidewalks.mjs
 *
 * Bakes the town's kerbs and sidewalks (drawn by js/game/sidewalks.js), Bowling Green style:
 *   - kerbs: a 6 in concrete kerb along both edges of every town street (the road graph in cityNav.json, at
 *     its measured asphalt half-width), rounded off round each corner, cut where a driveway / service road
 *     comes in (OSM highway=service), left off bridges and out-of-town roads
 *   - walks: the 5 ft concrete sidewalks people walk on: cityNav's walk edges that run alongside a street
 *     (mapped OSM sidewalks and the synthesized ones behind a ~2 m tree lawn), not park paths or crossings
 *   - plazas: downtown (the BARS district) the sidewalk runs from the kerb to the shop fronts, brick
 *     band along the kerb: one strip per street side, with its depth to the buildings at each point
 *
 * Usage: node tools/buildSidewalks.mjs  (after npm run build:nav)  ->  js/game/data/sidewalks.json
 *   { curbs: [[x, z, ...]], walks: [[x, z, ...]], plazas: [[x, z, depth, ...]] } in decimetres. Every line
 *   runs with the road on its right: its outward side (away from the street) is the left normal (-dz, dx).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DISTRICTS } from '../js/game/districts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OSM_FILE = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const NAV_FILE = path.join(ROOT, 'js/game/data/cityNav.json');
const BUILDINGS_FILE = path.join(ROOT, 'js/game/data/buildings.json');
const OUT_FILE = path.join(ROOT, 'js/game/data/sidewalks.json');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // = ANOTHERMAPO_CONFIG.MAP_OFFSET in mapLoader.js

const STEP = 0.5;               // kerb sampling (m)
const CORNER_R = 4.0;           // kerbs are pulled back this far from a corner and rounded off
const MAX_KERB_SPEED = 22;      // m/s: faster roads (out-of-town highways) have shoulders, not kerbs
const WALK_NEAR_ROAD = 6.5;     // a walk edge counts as a sidewalk within this of a street's edge
const PLAZA_MIN = 2.6, PLAZA_MAX = 6.5;   // downtown sidewalk depth from the back of the kerb (m)
const KERB_W = 0.15;

const nav = JSON.parse(fs.readFileSync(NAV_FILE, 'utf8'));
const buildings = JSON.parse(fs.readFileSync(BUILDINGS_FILE, 'utf8'));
const dm = (v) => Math.round(v * 10);

// ---------------------------------------------------------------------------------------------
// Spatial grids
// ---------------------------------------------------------------------------------------------
class Grid {
    constructor(cell) { this.cell = cell; this.map = new Map(); this.stamp = 0; }
    key(i, j) { return i * 100003 + j; }
    add(item, minX, minZ, maxX, maxZ) {
        const c = this.cell;
        for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++) {
            for (let j = Math.floor(minZ / c); j <= Math.floor(maxZ / c); j++) {
                const k = this.key(i, j);
                let a = this.map.get(k);
                if (!a) this.map.set(k, (a = []));
                a.push(item);
            }
        }
    }
    query(minX, minZ, maxX, maxZ, fn) {
        const c = this.cell, s = ++this.stamp;
        for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++) {
            for (let j = Math.floor(minZ / c); j <= Math.floor(maxZ / c); j++) {
                const a = this.map.get(this.key(i, j));
                if (!a) continue;
                for (const it of a) { if (it._s === s) continue; it._s = s; fn(it); }
            }
        }
    }
}

function segDist(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

// ---- roads ----
const roads = nav.roads.map(([a, b, oneway, hw, lanes, speed, w, flat], id) => {
    const pts = [];
    for (let i = 0; i < flat.length; i += 2) pts.push([flat[i] / 10, flat[i + 1] / 10]);
    return { id, a, b, hw: hw / 10, speed: speed / 10, pts };
});
const roadSegs = new Grid(24);
for (const r of roads) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
        roadSegs.add({ r, ax, az, bx, bz }, Math.min(ax, bx) - r.hw, Math.min(az, bz) - r.hw, Math.max(ax, bx) + r.hw, Math.max(az, bz) + r.hw);
    }
}
/** How far (x, z) is inside the asphalt of a road other than `skip` (> 0 inside) and that road. */
function onOtherRoad(x, z, skip, margin = 0) {
    let best = -Infinity;
    roadSegs.query(x - 10, z - 10, x + 10, z + 10, (s) => {
        if (skip && skip.has(s.r.id)) return;
        const d = s.r.hw + margin - segDist(x, z, s.ax, s.az, s.bx, s.bz);
        if (d > best) best = d;
    });
    return best;
}
/** Distance from (x, z) to the nearest street's asphalt edge (negative on it) and its road. */
function nearestRoadEdge(x, z, r = 12) {
    let best = Infinity, road = null;
    roadSegs.query(x - r, z - r, x + r, z + r, (s) => {
        const d = segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.r.hw;
        if (d < best) { best = d; road = s.r; }
    });
    return { d: best, road };
}

// ---- buildings ----
const bGrid = new Grid(40);
const centroids = new Grid(60);
for (const id of Object.keys(buildings)) {
    const p = buildings[id].p;
    if (!p || p.length < 6) continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, cx = 0, cz = 0;
    for (let i = 0; i < p.length; i += 2) {
        minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minZ = Math.min(minZ, p[i + 1]); maxZ = Math.max(maxZ, p[i + 1]);
        cx += p[i]; cz += p[i + 1];
    }
    const n = p.length / 2;
    bGrid.add({ p, minX, minZ, maxX, maxZ }, minX, minZ, maxX, maxZ);
    centroids.add({ x: cx / n, z: cz / n }, cx / n, cz / n, cx / n, cz / n);
}
function inBuilding(x, z) {
    let hit = false;
    bGrid.query(x, z, x, z, (b) => {
        if (hit || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return;
        let inside = false;
        const p = b.p;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
            const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
            if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
        }
        if (inside) hit = true;
    });
    return hit;
}
function urban(x, z) {
    let n = 0;
    centroids.query(x - 60, z - 60, x + 60, z + 60, (c) => { if (Math.hypot(c.x - x, c.z - z) < 60) n++; });
    return n >= 3;
}

// ---- OSM: bridges, tunnels and the driveways / service roads that meet the streets ----
const osm = fs.readFileSync(OSM_FILE, 'utf8');
const bm = /<bounds minlat="([-\d.]+)" minlon="([-\d.]+)" maxlat="([-\d.]+)" maxlon="([-\d.]+)"/.exec(osm);
const LAT0 = (parseFloat(bm[1]) + parseFloat(bm[3])) / 2;
const LON0 = (parseFloat(bm[2]) + parseFloat(bm[4])) / 2;
const RE = 6378137, D2R = Math.PI / 180, KM = RE * Math.cos(LAT0 * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(LAT0);
const project = (lat, lon) => [(lon - LON0) * D2R * KM + MAP_OFFSET.x, -(mercY(lat) - Y0) * KM + MAP_OFFSET.z];
const nodes = new Map();
{
    const re = /<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"/g;
    let m;
    while ((m = re.exec(osm))) nodes.set(m[1], project(parseFloat(m[2]), parseFloat(m[3])));
}
const bridgeSegs = new Grid(40);
const mouths = [];   // { x, z, dx, dz, half }: where a service road meets a street, its direction away from it
{
    const re = /<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g;
    let m;
    while ((m = re.exec(osm))) {
        const body = m[2];
        const hw = /<tag k="highway" v="([^"]*)"/.exec(body);
        if (!hw) continue;
        const refs = [...body.matchAll(/<nd ref="(\d+)"\/>/g)].map((n) => nodes.get(n[1])).filter(Boolean);
        if (refs.length < 2) continue;
        const elevated = /<tag k="(bridge|tunnel)" v="(?!no)[^"]*"/.test(body) || /<tag k="layer" v="-?[1-9]/.test(body);
        if (elevated) {
            for (let i = 0; i + 1 < refs.length; i++) {
                const [ax, az] = refs[i], [bx, bz] = refs[i + 1];
                bridgeSegs.add({ ax, az, bx, bz }, Math.min(ax, bx) - 12, Math.min(az, bz) - 12, Math.max(ax, bx) + 12, Math.max(az, bz) + 12);
            }
        }
        if (hw[1] !== 'service') continue;
        const kind = (/<tag k="service" v="([^"]*)"/.exec(body) || [])[1] || '';
        const width = parseFloat((/<tag k="width" v="([\d.]+)"/.exec(body) || [])[1]) || (kind === 'driveway' ? 3.4 : kind === 'alley' ? 4.5 : 6);
        for (const [i, j] of [[0, 1], [refs.length - 1, refs.length - 2]]) {
            const [x, z] = refs[i], [nx, nz] = refs[j];
            const L = Math.hypot(nx - x, nz - z) || 1;
            mouths.push({ x, z, dx: (nx - x) / L, dz: (nz - z) / L, half: width / 2 + 1.0 });
        }
    }
}
function nearBridge(x, z) {
    let hit = false;
    bridgeSegs.query(x, z, x, z, (s) => { if (!hit && segDist(x, z, s.ax, s.az, s.bx, s.bz) < 12) hit = true; });
    return hit;
}
const mouthGrid = new Grid(30);
for (const mo of mouths) mouthGrid.add(mo, mo.x - 12, mo.z - 12, mo.x + 12, mo.z + 12);
/** A kerb point the mouth of a service road / driveway takes out. */
function inMouth(x, z, ox, oz) {
    let hit = false;
    mouthGrid.query(x, z, x, z, (mo) => {
        if (hit) return;
        // the mouth's service road must head out on this kerb's side of the street
        if (mo.dx * ox + mo.dz * oz < 0.3) return;
        const rx = x - mo.x, rz = z - mo.z;
        const along = rx * mo.dz - rz * mo.dx;        // across the service road
        const out = rx * mo.dx + rz * mo.dz;          // along it, away from the street
        if (Math.abs(along) < mo.half && out > -12 && out < 6) hit = true;
    });
    return hit;
}

// ---- the asphalt as drawn (/mapfinal): kerbs go on its real edge, not the nav's half-width estimate ----
console.time('asphalt');
const OBJ_DIR = path.join(ROOT, 'mapfinal');
const aTris = [];
const aGrid = new Grid(8);
for (const f of fs.readdirSync(OBJ_DIR).filter((f) => f.endsWith('.obj'))) {
    const lines = fs.readFileSync(path.join(OBJ_DIR, f), 'utf8').split('\n');
    const V = [];
    let on = false;
    for (const L of lines) {
        if (L.charCodeAt(0) === 118 && L.charCodeAt(1) === 32) {
            const p = L.split(/\s+/);
            V.push(+p[1] + MAP_OFFSET.x, +p[2], +p[3] + MAP_OFFSET.z);
        } else if (L.startsWith('usemtl')) {
            on = L.includes('ASPHALT');
        } else if (on && L.startsWith('f ')) {
            const q = L.trim().split(/\s+/).slice(1).map((t) => { const i = parseInt(t, 10); return (i < 0 ? V.length / 3 + i : i - 1) * 3; });
            for (let k = 1; k + 1 < q.length; k++) {
                const a = q[0], b = q[k], c = q[k + 1];
                if (Math.max(V[a + 1], V[b + 1], V[c + 1]) > 0.5) continue;     // bridges, ramps
                const t = { ax: V[a], az: V[a + 2], bx: V[b], bz: V[b + 2], cx: V[c], cz: V[c + 2] };
                t.d = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
                if (Math.abs(t.d) < 1e-9) continue;
                const minX = Math.min(t.ax, t.bx, t.cx), maxX = Math.max(t.ax, t.bx, t.cx), minZ = Math.min(t.az, t.bz, t.cz), maxZ = Math.max(t.az, t.bz, t.cz);
                if ((maxX - minX) * (maxZ - minZ) > 40000) continue;
                aGrid.add(t, minX, minZ, maxX, maxZ);
                aTris.push(t);
            }
        }
    }
}
console.timeEnd('asphalt');
console.log(`asphalt triangles ${aTris.length}`);
function isAsphalt(x, z) {
    const c = aGrid.map.get(aGrid.key(Math.floor(x / 8), Math.floor(z / 8)));
    if (!c) return false;
    for (const t of c) {
        const l1 = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / t.d;
        if (l1 < -1e-4) continue;
        const l2 = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / t.d;
        if (l2 >= -1e-4 && 1 - l1 - l2 >= -1e-4) return true;
    }
    return false;
}
/**
 * Moves each point of a kerb line (outward normals ox / oz) onto the drawn asphalt's edge: searched along the
 * normal, then median-smoothed along the line so driveway aprons and junction flares don't pull it about.
 */
function snapToAsphalt(line) {
    const n = line.length, delta = new Float32Array(n), ok = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        const p = line[i];
        let lo = -1.6, hi = 0.8;
        if (!isAsphalt(p.x + p.ox * lo, p.z + p.oz * lo) || isAsphalt(p.x + p.ox * hi, p.z + p.oz * hi)) continue;
        for (let k = 0; k < 8; k++) {
            const m = (lo + hi) / 2;
            if (isAsphalt(p.x + p.ox * m, p.z + p.oz * m)) lo = m; else hi = m;
        }
        delta[i] = (lo + hi) / 2;
        ok[i] = 1;
    }
    const W = 8, out = new Float32Array(n), buf = [];
    let any = false;
    for (let i = 0; i < n; i++) {
        buf.length = 0;
        for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) if (ok[j]) buf.push(delta[j]);
        if (buf.length >= 3) { buf.sort((a, b) => a - b); out[i] = buf[buf.length >> 1]; any = true; } else out[i] = NaN;
    }
    if (!any) return;
    // fill the unmeasured stretches from the nearest measured value
    let last = NaN;
    for (let i = 0; i < n; i++) { if (Number.isNaN(out[i])) out[i] = last; else last = out[i]; }
    last = NaN;
    for (let i = n - 1; i >= 0; i--) { if (Number.isNaN(out[i])) out[i] = last; else last = out[i]; }
    for (let i = 0; i < n; i++) {
        const d = Number.isNaN(out[i]) ? 0 : out[i];
        line[i].x += line[i].ox * d;
        line[i].z += line[i].oz * d;
    }
}

const downtown = DISTRICTS.filter((d) => d.type === 'BARS');
const inDowntown = (x, z) => downtown.some((d) => x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ);

// ---------------------------------------------------------------------------------------------
// Chains of road edges through plain (two-edge) nodes, so bends offset cleanly
// ---------------------------------------------------------------------------------------------
const nodeEdges = new Map();
for (const r of roads) for (const n of [r.a, r.b]) { if (!nodeEdges.has(n)) nodeEdges.set(n, []); nodeEdges.get(n).push(r); }
const used = new Set();
const chains = [];
for (const r0 of roads) {
    if (used.has(r0.id)) continue;
    used.add(r0.id);
    const seq = [{ r: r0, fwd: true }];
    for (const dir of [1, -1]) {
        let cur = r0, node = dir === 1 ? r0.b : r0.a;
        for (;;) {
            const es = nodeEdges.get(node);
            if (es.length !== 2) break;
            const nx = es[0] === cur ? es[1] : es[0];
            if (used.has(nx.id) || Math.abs(nx.hw - cur.hw) > 1.2) break;
            used.add(nx.id);
            const fwd = dir === 1 ? nx.a === node : nx.b === node;
            if (dir === 1) seq.push({ r: nx, fwd }); else seq.unshift({ r: nx, fwd });
            node = fwd ? nx.b : nx.a;
            cur = nx;
        }
    }
    const pts = [];
    for (const { r, fwd } of seq) {
        const p = fwd ? r.pts : [...r.pts].reverse();
        for (let i = 0; i < p.length; i++) {
            if (pts.length && i === 0) continue;
            pts.push({ x: p[i][0], z: p[i][1], hw: r.hw, speed: r.speed });
        }
    }
    chains.push({ pts, ids: new Set(seq.map((q) => q.r.id)) });
}

/** The chain's edge offset by `off` (+ left), resampled every STEP, with outward normals. */
function offsetLine(P, off, side) {
    const out = [];
    for (let i = 0; i < P.length; i++) {
        const p = P[i], prev = P[Math.max(0, i - 1)], next = P[Math.min(P.length - 1, i + 1)];
        let n1x = 0, n1z = 0, n2x = 0, n2z = 0;
        if (i > 0) { const L = Math.hypot(p.x - prev.x, p.z - prev.z) || 1; n1x = -(p.z - prev.z) / L; n1z = (p.x - prev.x) / L; }
        if (i < P.length - 1) { const L = Math.hypot(next.x - p.x, next.z - p.z) || 1; n2x = -(next.z - p.z) / L; n2z = (next.x - p.x) / L; }
        if (i === 0) { n1x = n2x; n1z = n2z; }
        if (i === P.length - 1) { n2x = n1x; n2z = n1z; }
        let mx = n1x + n2x, mz = n1z + n2z;
        const ml = Math.hypot(mx, mz) || 1;
        mx /= ml; mz /= ml;
        const cosA = Math.max(0.5, mx * n1x + mz * n1z);
        const d = off(p) / cosA;
        out.push({ x: p.x + mx * side * d, z: p.z + mz * side * d, ox: mx * side, oz: mz * side, src: p });
    }
    // resample
    const res = [];
    for (let i = 0; i + 1 < out.length; i++) {
        const a = out[i], b = out[i + 1];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        const n = Math.max(1, Math.ceil(L / STEP));
        for (let k = 0; k < n; k++) {
            const t = k / n;
            res.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ox: a.ox + (b.ox - a.ox) * t, oz: a.oz + (b.oz - a.oz) * t, src: t < 0.5 ? a.src : b.src });
        }
    }
    if (out.length) res.push(out[out.length - 1]);
    for (const p of res) { const l = Math.hypot(p.ox, p.oz) || 1; p.ox /= l; p.oz /= l; }
    return res;
}

/** Douglas-Peucker on [x, z] points */
function simplify(pts, tol) {
    if (pts.length <= 2) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
        const [a, b] = stack.pop();
        let best = -1, bi = -1;
        for (let i = a + 1; i < b; i++) {
            const d = segDist(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
            if (d > best) { best = d; bi = i; }
        }
        if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
}

// ---------------------------------------------------------------------------------------------
// Kerbs
// ---------------------------------------------------------------------------------------------
const kerbRuns = [];   // { pts: [[x, z]], ends: [{ at: 0 | 1, cx, cz, tx, tz }] }
const plazas = [];
for (const ch of chains) {
    if (ch.pts.length < 2) continue;
    for (const side of [1, -1]) {
        const line = offsetLine(ch.pts, (p) => p.hw, side);
        snapToAsphalt(line);
        // keep: an urban, slow-enough street at ground level, off every other street and driveway mouth
        const cut = line.map((p) => {
            if (p.src.speed > MAX_KERB_SPEED) return 'x';
            if (onOtherRoad(p.x, p.z, ch.ids, -0.05) > 0) return 'j';           // in a junction
            if (nearBridge(p.x, p.z) || !urban(p.x, p.z)) return 'x';
            if (inMouth(p.x, p.z, p.ox, p.oz)) return 'd';
            if (inBuilding(p.x + p.ox * 0.3, p.z + p.oz * 0.3)) return 'x';
            return '';
        });
        // runs of kept points; ends next to a junction are pulled back CORNER_R for the rounded corner
        let i = 0;
        while (i < line.length) {
            if (cut[i]) { i++; continue; }
            let j = i;
            while (j + 1 < line.length && !cut[j + 1]) j++;
            let a = i, b = j;
            const startJ = i > 0 && cut[i - 1] === 'j', endJ = j + 1 < line.length && cut[j + 1] === 'j';
            const pull = Math.round(CORNER_R / STEP);
            if (startJ) a = Math.min(b, a + pull);
            if (endJ) b = Math.max(a, b - pull);
            if (b - a >= 2) {
                const pts = line.slice(a, b + 1);
                const run = { pts, ends: [] };
                if (startJ) run.ends.push({ at: 0, c: line[i - 1], p: pts[0], t: { x: pts[0].x - pts[1].x, z: pts[0].z - pts[1].z } });
                if (endJ) { const n = pts.length; run.ends.push({ at: 1, c: line[j + 1], p: pts[n - 1], t: { x: pts[n - 1].x - pts[n - 2].x, z: pts[n - 1].z - pts[n - 2].z } }); }
                for (const e of run.ends) { const l = Math.hypot(e.t.x, e.t.z) || 1; e.t.x /= l; e.t.z /= l; e.run = run; }
                kerbRuns.push({ run, side });
            }
            i = j + 1;
        }
        // Downtown: the sidewalk from the kerb to the shop fronts
        if (line.length > 4) {
            let strip = [];
            const flush = () => { if (strip.length >= 4) plazas.push(strip); strip = []; };
            for (let k = 0; k < line.length; k += 2) {
                const p = line[k];
                if (cut[k] === 'j' || cut[k] === 'x' || !inDowntown(p.x, p.z)) { flush(); continue; }
                const bx = p.x + p.ox * KERB_W, bz = p.z + p.oz * KERB_W;
                let depth = PLAZA_MIN;
                for (let d = 0.5; d <= PLAZA_MAX; d += 0.25) {
                    const x = bx + p.ox * d, z = bz + p.oz * d;
                    if (inBuilding(x, z)) { depth = Math.max(PLAZA_MIN * 0.5, d - 0.05); break; }
                    if (onOtherRoad(x, z, ch.ids, 0.3) > 0) { depth = Math.max(0.5, d - 0.6); break; }
                    if (d >= PLAZA_MAX - 0.01) depth = PLAZA_MIN;
                }
                strip.push([bx, bz, depth]);
            }
            flush();
        }
    }
}

// Rounded corners: an end pulled back from a junction meets the end of the kerb round the corner
const ends = kerbRuns.flatMap(({ run }) => run.ends);
const endGrid = new Grid(16);
for (const e of ends) endGrid.add(e, e.c.x, e.c.z, e.c.x, e.c.z);
const fillets = [];
const taken = new Set();
const pairs = [];
for (const e of ends) {
    endGrid.query(e.c.x - 3, e.c.z - 3, e.c.x + 3, e.c.z + 3, (f) => {
        if (f === e || f.run === e.run) return;
        const d = Math.hypot(f.c.x - e.c.x, f.c.z - e.c.z);
        if (d > 2.5) return;
        // the two kerbs must head into the corner from different directions
        if (e.t.x * f.t.x + e.t.z * f.t.z > 0.5) return;
        pairs.push({ e, f, d });
    });
}
pairs.sort((p, q) => p.d - q.d);
for (const { e, f } of pairs) {
    if (taken.has(e) || taken.has(f)) continue;
    // Quadratic curve from e to f with its control point at the corner
    const cx = (e.c.x + f.c.x) / 2, cz = (e.c.z + f.c.z) / 2;
    const pts = [];
    let ok = true;
    for (let k = 0; k <= 10; k++) {
        const t = k / 10, u = 1 - t;
        const x = u * u * e.p.x + 2 * u * t * cx + t * t * f.p.x;
        const z = u * u * e.p.z + 2 * u * t * cz + t * t * f.p.z;
        if (k > 0 && k < 10 && onOtherRoad(x, z, null, -1.4) > 0) { ok = false; break; }   // cuts across a street
        pts.push({ x, z });
    }
    if (!ok) continue;
    taken.add(e); taken.add(f);
    fillets.push({ e, f, pts });
}

// Join each run with its fillets into long lines (fewer ends to cap), keeping the street on the right
const curbs = [];
{
    // Build an adjacency: run end -> fillet -> other run end
    const runOf = new Map();
    for (const { run, side } of kerbRuns) {
        // lines run with the street on their right: a kerb offset to the left of the chain (side 1)
        // already has it there, the right-hand kerbs are reversed
        run.rev = side === -1;
        runOf.set(run, run);
    }
    const link = new Map();   // end -> { fillet, other }
    for (const fl of fillets) { link.set(fl.e, { fl, other: fl.f }); link.set(fl.f, { fl, other: fl.e }); }
    const done = new Set();
    // Traverse from an end with no fillet (or anywhere for loops)
    const startOf = (run) => {
        // walk backwards to find a run whose "start" in street-on-right order is free
        let r = run, guard = 0;
        for (;;) {
            const s = r.rev ? r.ends.find((x) => x.at === 1) : r.ends.find((x) => x.at === 0);
            const l = s && link.get(s);
            if (!l || guard++ > 10000) return r;
            const nr = l.other.run;
            if (nr === run) return r;    // a loop
            r = nr;
        }
    };
    for (const { run } of kerbRuns) {
        if (done.has(run)) continue;
        let r = startOf(run);
        const line = [];
        let guard = 0;
        while (r && !done.has(r) && guard++ < 100000) {
            done.add(r);
            const pts = r.rev ? [...r.pts].reverse() : r.pts;
            for (const p of pts) line.push([p.x, p.z]);
            const tail = r.rev ? r.ends.find((x) => x.at === 0) : r.ends.find((x) => x.at === 1);
            const l = tail && link.get(tail);
            if (!l) break;
            const fp = l.fl.e === tail ? l.fl.pts : [...l.fl.pts].reverse();
            for (let k = 1; k < fp.length - 1; k++) line.push([fp[k].x, fp[k].z]);
            r = l.other.run;
        }
        const s = simplify(line, 0.04);
        if (s.length >= 2) curbs.push(s);
    }
}

// ---------------------------------------------------------------------------------------------
// Sidewalks: the walk graph's edges that run along a street
// ---------------------------------------------------------------------------------------------
const plazaGrid = new Grid(20);
for (const s of plazas) {
    for (let k = 0; k + 1 < s.length; k++) {
        const [ax, az, da] = s[k], [bx, bz] = s[k + 1];
        plazaGrid.add({ ax, az, bx, bz, d: da + 0.6 }, Math.min(ax, bx) - 8, Math.min(az, bz) - 8, Math.max(ax, bx) + 8, Math.max(az, bz) + 8);
    }
}
function inPlaza(x, z) {
    let hit = false;
    plazaGrid.query(x, z, x, z, (s) => { if (!hit && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.d) hit = true; });
    return hit;
}
const W = nav.walk;
const wx = (i) => W.x[i] / 10, wz = (i) => W.z[i] / 10;
const walkSegs = [];
for (let k = 0; k < W.e.length; k += 3) {
    const a = W.e[k], b = W.e[k + 1], kind = W.e[k + 2];
    if (kind === 1) continue;                    // crosses a street
    const ax = wx(a), az = wz(a), bx = wx(b), bz = wz(b);
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.2 || L > 40) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const ea = nearestRoadEdge(ax, az), eb = nearestRoadEdge(bx, bz), em = nearestRoadEdge(mx, mz);
    if (!(ea.d < WALK_NEAR_ROAD && eb.d < WALK_NEAR_ROAD)) continue;     // a park / campus path
    if (em.d < 0.6 || ea.d < 0.3 || eb.d < 0.3) continue;                  // on the street itself
    if (em.road && em.road.speed > MAX_KERB_SPEED) continue;
    if (inPlaza(ax, az) && inPlaza(bx, bz)) continue;                     // downtown: the plaza covers it
    if (inBuilding(mx, mz)) continue;
    walkSegs.push([a, b]);
}
// Chain the segments through two-edge nodes
const wadj = new Map();
for (const [a, b] of walkSegs) {
    if (!wadj.has(a)) wadj.set(a, []);
    if (!wadj.has(b)) wadj.set(b, []);
    wadj.get(a).push(b); wadj.get(b).push(a);
}
const segUsed = new Set();
const skey = (a, b) => (a < b ? a + ':' + b : b + ':' + a);
const walks = [];
for (const [a0, b0] of walkSegs) {
    if (segUsed.has(skey(a0, b0))) continue;
    segUsed.add(skey(a0, b0));
    const seq = [a0, b0];
    for (const dir of [1, -1]) {
        let prev = dir === 1 ? a0 : b0, cur = dir === 1 ? b0 : a0;
        for (;;) {
            const nb = wadj.get(cur);
            if (nb.length !== 2) break;
            const nx = nb[0] === prev ? nb[1] : nb[0];
            if (segUsed.has(skey(cur, nx))) break;
            // don't run round a sharp bend in one strip (each strip mitres its joins)
            const v1x = wx(cur) - wx(prev), v1z = wz(cur) - wz(prev), v2x = wx(nx) - wx(cur), v2z = wz(nx) - wz(cur);
            const c = (v1x * v2x + v1z * v2z) / ((Math.hypot(v1x, v1z) * Math.hypot(v2x, v2z)) || 1);
            if (c < 0.2) break;
            segUsed.add(skey(cur, nx));
            if (dir === 1) seq.push(nx); else seq.unshift(nx);
            prev = cur; cur = nx;
        }
    }
    walks.push(seq.map((i) => [wx(i), wz(i)]));
}

// ---------------------------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------------------------
const flat = (line) => line.flatMap(([x, z]) => [dm(x), dm(z)]);
const out = {
    version: 1,
    units: 'decimetres; every line has the street on its right (outward = left normal)',
    curbs: curbs.map(flat),
    walks: walks.map((w) => flat(simplify(w, 0.05))),
    plazas: plazas.map((s) => s.flatMap(([x, z, d]) => [dm(x), dm(z), dm(d)]))
};
// Plaza strips were built along the chain's offset direction: put them street-on-right too
for (let i = 0; i < out.plazas.length; i++) {
    const s = plazas[i];
    if (s.length < 2) continue;
    // outward normal of the strip as stored vs the left normal of its direction
    const [ax, az] = s[0], [bx, bz] = s[1];
    const lx = -(bz - az), lz = bx - ax;
    // the street is behind the first point: a point just inside the kerb, opposite the depth direction
    const probe = nearestRoadEdge(ax + lx * 0.3, az + lz * 0.3);
    const probe2 = nearestRoadEdge(ax - lx * 0.3, az - lz * 0.3);
    if (probe.d < probe2.d) {
        // the street is on the left: reverse
        const rev = [];
        for (let k = s.length - 1; k >= 0; k--) rev.push(dm(s[k][0]), dm(s[k][1]), dm(s[k][2]));
        out.plazas[i] = rev;
    }
}
const len = (arr, stride) => arr.reduce((t, l) => { let s = 0; for (let k = stride; k < l.length; k += stride) s += Math.hypot(l[k] - l[k - stride], l[k + 1] - l[k + 1 - stride]); return t + s / 10; }, 0);
console.log(`kerbs ${out.curbs.length} lines ${(len(out.curbs, 2) / 1000).toFixed(1)} km (${fillets.length} corners, ${mouths.length} service road ends), ` +
    `sidewalks ${out.walks.length} strips ${(len(out.walks, 2) / 1000).toFixed(1)} km, downtown ${out.plazas.length} strips ${(len(out.plazas, 3) / 1000).toFixed(1)} km`);
fs.writeFileSync(OUT_FILE, JSON.stringify(out));
console.log(`wrote ${path.relative(ROOT, OUT_FILE)} (${(fs.statSync(OUT_FILE).size / 1024 / 1024).toFixed(2)} MB)`);
