#!/usr/bin/env node
/**
 * tools/buildOhioMap.mjs
 *
 * Bakes the in-game Maps app's map of all of Ohio (js/game/ohioMap.js) from Geofabrik's Ohio extract, in the game's
 * world metres (the same projection as every other bake: OSM2World's Mercator round BG's origin, plus MAP_OFFSET).
 * Three levels, so the phone only ever holds what it shows:
 *
 *   ohiomap/state.json         the whole state: motorway / trunk / primary roads, big lakes, Lake Erie, big rivers,
 *                              the state line, and every city / town / village / hamlet / suburb name (places)
 *   ohiomap/r/<cx>_<cz>.json   32 km tiles: + secondary / tertiary roads, rivers, rail, parks and woods (> 0.2 km^2)
 *   ohiomap/s/<cx>_<cz>.json   4 km tiles: every street and service road with its name, all water, parks, streams
 *   ohiomap/index.json         { bounds, regionSize, streetSize, region: [keys], street: [keys] }
 *
 * Tiles use cityMap.js's streetMap.json shapes ({ roads: [{ n, c, p }], labels, water, rivers, rails, parks, woods }),
 * a way drawn in every tile its bounding box touches. Water areas are lists of rings (holes drawn even-odd).
 *
 *   node --max-old-space-size=12000 tools/buildOhioMap.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from './toledo/pbf.mjs';
import { O2W_ORIGIN } from './toledo/toledoConfig.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, 'ohiomap');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // = ANOTHERMAPO_CONFIG.MAP_OFFSET in mapLoader.js
const REGION = 32000, STREET = 4000;
// Ohio's own box (the extract carries bits of the states round it): lat 38.40..41.98, lon -84.82..-80.52, plus a margin
const CLIP = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };

const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service'];
const classOf = (hw) => CLASSES.indexOf(String(hw).replace(/_link$/, ''));

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

/** Sorted id list (binary search), as in extractToledo.mjs. */
class IdList {
    constructor() { this.a = new Float64Array(1 << 20); this.n = 0; }
    add(id) { if (this.n === this.a.length) { const b = new Float64Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = id; }
    finish() {
        this.a = this.a.subarray(0, this.n).sort();
        let w = 0;
        for (let i = 0; i < this.n; i++) if (i === 0 || this.a[i] !== this.a[w - 1]) this.a[w++] = this.a[i];
        this.a = this.a.slice(0, w); this.n = w; return this;
    }
    indexOf(id) {
        let lo = 0, hi = this.n - 1; const a = this.a;
        while (lo <= hi) { const m = (lo + hi) >> 1, v = a[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; }
        return -1;
    }
}

function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    // a ring (first point = last) has no baseline to measure against: split it at its farthest point
    const n = pts.length;
    if (n > 3 && pts[0][0] === pts[n - 1][0] && pts[0][1] === pts[n - 1][1]) {
        let k = 1, kd = -1;
        for (let i = 1; i < n - 1; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > kd) { kd = d; k = i; } }
        return simplifyLine(pts.slice(0, k + 1), tol).concat(simplifyLine(pts.slice(k), tol).slice(1));
    }
    return simplifyLine(pts, tol);
}
function simplifyLine(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
        const [a, b] = stack.pop();
        let worst = -1, wd = tol;
        const [ax, az] = pts[a], [bx, bz] = pts[b];
        const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
        for (let i = a + 1; i < b; i++) {
            const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / l;
            if (d > wd) { wd = d; worst = i; }
        }
        if (worst >= 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
    }
    return pts.filter((_, i) => keep[i]);
}
const flat = (pts) => { const o = new Array(pts.length * 2); pts.forEach(([x, z], i) => { o[i * 2] = Math.round(x); o[i * 2 + 1] = Math.round(z); }); return o; };
const areaOf = (pts) => { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(s) / 2; };
const lengthOf = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };

/** Joins ways (arrays of node ids) end to end into rings / chains. */
function assemble(wayRefs) {
    const chains = wayRefs.map((r) => r.slice());
    const closed = [], open = [];
    let changed = true;
    while (chains.length) {
        let c = chains.pop();
        changed = true;
        while (changed && c[0] !== c[c.length - 1]) {
            changed = false;
            for (let i = 0; i < chains.length; i++) {
                const d = chains[i];
                if (d[0] === c[c.length - 1]) c = c.concat(d.slice(1));
                else if (d[d.length - 1] === c[0]) c = d.concat(c.slice(1));
                else if (d[d.length - 1] === c[c.length - 1]) c = c.concat(d.slice(0, -1).reverse());
                else if (d[0] === c[0]) c = d.slice().reverse().concat(c.slice(1));
                else continue;
                chains.splice(i, 1); changed = true; break;
            }
        }
        (c[0] === c[c.length - 1] ? closed : open).push(c);
    }
    return { closed, open };
}

log('reading', PBF);
const file = fs.readFileSync(PBF);

// --- pass 1: relations (water / park multipolygons, the state line) ----------------------------------------
const relWater = [], relGreen = [], stateWays = new Set(), memberWays = new Set();
let stateName = null;
scanPbf(file, {
    relation(id, members, t) {
        const isMp = t.type === 'multipolygon';
        if (t.boundary === 'administrative' && t.admin_level === '4' && t.name === 'Ohio') {
            stateName = t.name;
            for (const m of members) if (m.type === 'way') { stateWays.add(m.ref); memberWays.add(m.ref); }
            return;
        }
        if (!isMp) return;
        const water = t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin';
        const green = t.leisure === 'park' || t.leisure === 'golf_course' || t.leisure === 'nature_reserve' || t.landuse === 'recreation_ground' || t.landuse === 'cemetery'
            || t.natural === 'wood' || t.landuse === 'forest' || t.boundary === 'protected_area' || t.boundary === 'national_park';
        if (!water && !green) return;
        const outer = members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.ref);
        const inner = members.filter((m) => m.type === 'way' && m.role === 'inner').map((m) => m.ref);
        for (const w of outer.concat(inner)) memberWays.add(w);
        const wood = !water && (t.natural === 'wood' || t.landuse === 'forest');
        (water ? relWater : relGreen).push({ outer, inner, wood, name: t.name || '' });
    },
});
log(`relations: ${relWater.length} water, ${relGreen.length} green, state line ${stateWays.size} ways (${stateName || 'not found'})`);

// --- pass 2: ways ------------------------------------------------------------------------------------------------
const ways = [];               // { kind, refs, c, n, ... }
const memberRefs = new Map();  // way id -> refs (relation members)
const coast = [];
const needed = new IdList();
scanPbf(file, {
    way(id, refs, t) {
        if (memberWays.has(id)) memberRefs.set(id, refs);
        let kind = null, extra = {};
        if (t.highway && classOf(t.highway) >= 0 && t.area !== 'yes') { kind = 'road'; extra = { c: classOf(t.highway), n: t.name || t.ref || '', ref: t.ref || '' }; }
        else if (t.railway === 'rail' && t.service !== 'yard' && t.service !== 'siding' && t.service !== 'spur') kind = 'rail';
        else if (t.natural === 'coastline') { coast.push(refs); for (const r of refs) needed.add(r); return; }
        else if (t.waterway === 'river' || t.waterway === 'canal') { kind = 'river'; extra = { big: true, n: t.name || '' }; }
        else if (t.waterway === 'stream') { kind = 'river'; extra = { big: false, n: t.name || '' }; }
        else if (refs.length > 3 && refs[0] === refs[refs.length - 1]) {
            if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin') kind = 'water';
            else if (t.leisure === 'park' || t.leisure === 'golf_course' || t.leisure === 'nature_reserve' || t.landuse === 'recreation_ground' || t.landuse === 'cemetery') kind = 'park';
            else if (t.natural === 'wood' || t.landuse === 'forest') kind = 'wood';
            if (kind) extra = { n: t.name || '' };
        }
        if (!kind) return;
        ways.push({ kind, refs, ...extra });
        for (const r of refs) needed.add(r);
    },
});
for (const refs of memberRefs.values()) for (const r of refs) needed.add(r);
needed.finish();
log(`ways: ${ways.length} kept, ${coast.length} coastline, ${memberRefs.size} relation members; ${needed.n} nodes needed`);

// --- pass 3: node coordinates, places ------------------------------------------------------------------------------
const NX = new Float64Array(needed.n).fill(NaN), NZ = new Float64Array(needed.n).fill(NaN), NLAT = new Float32Array(needed.n), NLON = new Float32Array(needed.n);
const places = [];
const PLACE_RANK = { city: 0, town: 1, village: 2, suburb: 3, hamlet: 4, neighbourhood: 5, quarter: 4, locality: 6 };
scanPbf(file, {
    node(id, la, lo, t) {
        const i = needed.indexOf(id);
        if (i >= 0) { NX[i] = projX(lo); NZ[i] = projZ(la); NLAT[i] = la; NLON[i] = lo; }
        if (t && t.place && t.name && PLACE_RANK[t.place] !== undefined && la >= CLIP.minLat && la <= CLIP.maxLat && lo >= CLIP.minLon && lo <= CLIP.maxLon) {
            places.push({ n: t.name, k: PLACE_RANK[t.place], pop: parseInt(String(t.population || '0').replace(/[^\d]/g, ''), 10) || 0, x: Math.round(projX(lo)), z: Math.round(projZ(la)) });
        }
    },
});
log(`coordinates done; ${places.length} places`);

const ptsOf = (refs) => {
    const out = [];
    for (const r of refs) { const i = needed.indexOf(r); if (i >= 0 && !Number.isNaN(NX[i])) out.push([NX[i], NZ[i]]); }
    return out;
};
const inClip = (refs) => {
    for (const r of refs) {
        const i = needed.indexOf(r);
        if (i >= 0 && NLAT[i] >= CLIP.minLat && NLAT[i] <= CLIP.maxLat && NLON[i] >= CLIP.minLon && NLON[i] <= CLIP.maxLon) return true;
    }
    return false;
};

// --- outputs --------------------------------------------------------------------------------------------------------
const newTile = () => ({ roads: [], labels: [], water: [], rivers: [], rails: [], parks: [], woods: [] });
const state = Object.assign(newTile(), { state: [], places: [] });
const regionTiles = new Map(), streetTiles = new Map();
const tileOf = (map, size, key) => { let t = map.get(key); if (!t) { t = newTile(); map.set(key, t); } return t; };
/** Every tile of `size` the points' bounding box touches. */
function eachTile(map, size, pts, fn) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    for (let cx = Math.floor(x0 / size); cx <= Math.floor(x1 / size); cx++) for (let cz = Math.floor(z0 / size); cz <= Math.floor(z1 / size); cz++) {
        const m = 40;   // (a little past the edge, so lines and fills meet their neighbours' without a seam)
        fn(tileOf(map, size, cx + '_' + cz), { x0: cx * size - m, z0: cz * size - m, x1: (cx + 1) * size + m, z1: (cz + 1) * size + m });
    }
}
/** A flat [x, z, ...] ring cut to a rectangle (Sutherland-Hodgman: the rectangle is convex, so even-odd holes still work). */
function clipRing(p, r) {
    let pts = [];
    for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
    const edges = [[(q) => q[0] >= r.x0, (a, b) => [r.x0, a[1] + (b[1] - a[1]) * (r.x0 - a[0]) / (b[0] - a[0])]],
        [(q) => q[0] <= r.x1, (a, b) => [r.x1, a[1] + (b[1] - a[1]) * (r.x1 - a[0]) / (b[0] - a[0])]],
        [(q) => q[1] >= r.z0, (a, b) => [a[0] + (b[0] - a[0]) * (r.z0 - a[1]) / (b[1] - a[1]), r.z0]],
        [(q) => q[1] <= r.z1, (a, b) => [a[0] + (b[0] - a[0]) * (r.z1 - a[1]) / (b[1] - a[1]), r.z1]]];
    for (const [inside, cut] of edges) {
        if (!pts.length) break;
        const out = [];
        for (let i = 0; i < pts.length; i++) {
            const a = pts[(i + pts.length - 1) % pts.length], b = pts[i];
            if (inside(b)) { if (!inside(a)) out.push(cut(a, b)); out.push(b); } else if (inside(a)) out.push(cut(a, b));
        }
        pts = out;
    }
    return pts.length >= 3 ? flat(pts) : null;
}
const clipRings = (rings, r) => rings.map((p) => clipRing(p, r)).filter(Boolean);
/** A flat polyline cut to the runs of it that cross a rectangle. */
function clipLine(p, r) {
    const out = [];
    let run = null;
    for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
        const hit = Math.max(ax, bx) >= r.x0 && Math.min(ax, bx) <= r.x1 && Math.max(az, bz) >= r.z0 && Math.min(az, bz) <= r.z1;
        if (hit) { if (!run) { run = [ax, az]; out.push(run); } run.push(bx, bz); } else run = null;
    }
    return out;
}
const ringsFlat = (rings, tol) => rings.map((r) => flat(simplify(r, tol))).filter((r) => r.length >= 6);

let nRoads = 0;
for (const w of ways) {
    if (!inClip(w.refs)) continue;
    const pts = ptsOf(w.refs);
    if (pts.length < 2) continue;
    if (w.kind === 'road') {
        nRoads++;
        if (w.c <= 2) state.roads.push({ n: w.n, c: w.c, p: flat(simplify(pts, 60)) });
        if (w.c <= 4) { const p = flat(simplify(pts, 10)); eachTile(regionTiles, REGION, pts, (t, r) => { for (const q of clipLine(p, r)) t.roads.push({ n: w.n, c: w.c, p: q }); }); }
        const p = flat(simplify(pts, 3));
        eachTile(streetTiles, STREET, pts, (t, r) => { for (const q of clipLine(p, r)) t.roads.push({ n: w.n, c: w.c, p: q }); });
    } else if (w.kind === 'rail') {
        const p = flat(simplify(pts, 8));
        eachTile(regionTiles, REGION, pts, (t, r) => t.rails.push(...clipLine(p, r)));
        eachTile(streetTiles, STREET, pts, (t, r) => t.rails.push(...clipLine(p, r)));
    } else if (w.kind === 'river') {
        if (w.big) {
            state.rivers.push(flat(simplify(pts, 80)));
            const p = flat(simplify(pts, 12));
            eachTile(regionTiles, REGION, pts, (t, r) => t.rivers.push(...clipLine(p, r)));
        }
        const p = flat(simplify(pts, 4));
        eachTile(streetTiles, STREET, pts, (t, r) => t.rivers.push(...clipLine(p, r)));
    } else {
        const a = areaOf(pts), list = w.kind === 'water' ? 'water' : w.kind === 'park' ? 'parks' : 'woods';
        if (list === 'water' && a > 2e6) state.water.push(ringsFlat([pts], 80));
        if (a > (list === 'water' ? 5e4 : list === 'woods' ? 1e6 : 2e5)) { const r = ringsFlat([pts], list === 'woods' ? 25 : 15); if (r.length) eachTile(regionTiles, REGION, pts, (t, rc) => { const c = clipRings(r, rc); if (c.length) t[list].push(c); }); }
        if (list !== 'woods' || a > 2e4) { const r = ringsFlat([pts], 4); if (r.length) eachTile(streetTiles, STREET, pts, (t, rc) => { const c = clipRings(r, rc); if (c.length) t[list].push(c); }); }
    }
}
// multipolygons
for (const rel of relWater.concat(relGreen)) {
    const outerRefs = rel.outer.map((w) => memberRefs.get(w)).filter(Boolean);
    if (!outerRefs.length || !outerRefs.some(inClip)) continue;
    const outer = assemble(outerRefs).closed.map(ptsOf).filter((p) => p.length > 3);
    const inner = assemble(rel.inner.map((w) => memberRefs.get(w)).filter(Boolean)).closed.map(ptsOf).filter((p) => p.length > 3);
    if (!outer.length) continue;
    const all = outer.concat(inner);
    const a = outer.reduce((s, p) => s + areaOf(p), 0) - inner.reduce((s, p) => s + areaOf(p), 0);
    const list = relWater.includes(rel) ? 'water' : rel.wood ? 'woods' : 'parks';
    const flatPts = all.flat();
    if (list === 'water' && a > 2e6) state.water.push(ringsFlat(all, 80));
    if (a > (list === 'water' ? 5e4 : list === 'woods' ? 1e6 : 2e5)) { const r = ringsFlat(all, list === 'woods' ? 25 : 15); if (r.length) eachTile(regionTiles, REGION, flatPts, (t, rc) => { const c = clipRings(r, rc); if (c.length) t[list].push(c); }); }
    { const r = ringsFlat(all, 4); if (r.length) eachTile(streetTiles, STREET, flatPts, (t, rc) => { const c = clipRings(r, rc); if (c.length) t[list].push(c); }); }
}
log(`${nRoads} roads; ${regionTiles.size} region tiles, ${streetTiles.size} street tiles`);

// Lake Erie: OSM draws it as coastline (land on the left). The mainland shore runs east -> west along Ohio's north;
// it's closed off through the lake's far side (north of the state's box) into a water polygon, islands drawn as land.
{
    const { closed, open } = assemble(coast);
    const topZ = Math.round(projZ(CLIP.maxLat + 0.3));
    const lake = [], islands = [];
    for (const c of open) {
        const pts = ptsOf(c);
        if (pts.length < 2 || lengthOf(pts) < 5000) continue;
        const [sx] = pts[0], [ex] = pts[pts.length - 1];
        lake.push(pts.concat([[ex, topZ], [sx, topZ]]));
    }
    for (const c of closed) {
        const pts = ptsOf(c);
        if (pts.length > 3 && areaOf(pts) > 1e4) islands.push(pts);
    }
    // even-odd: the lake polygons with the islands as holes
    const rings = lake.concat(islands);
    if (rings.length) {
        state.water.push(ringsFlat(rings, 60));
        const flatPts = rings.flat();
        const reg = ringsFlat(rings, 15), st = ringsFlat(rings, 6);
        eachTile(regionTiles, REGION, flatPts, (t, rc) => { const c = clipRings(reg, rc); if (c.length) t.water.push(c); });
        eachTile(streetTiles, STREET, flatPts, (t, rc) => { const c = clipRings(st, rc); if (c.length) t.water.push(c); });
    }
    log(`Lake Erie: ${lake.length} shore chains, ${islands.length} islands (${open.length} open / ${closed.length} closed coastline chains)`);
}
// the state line
{
    const { closed, open } = assemble([...stateWays].map((w) => memberRefs.get(w)).filter(Boolean));
    state.state = closed.concat(open).map((c) => flat(simplify(ptsOf(c), 40))).filter((p) => p.length >= 4);
}
// places, biggest first (the map writes them in this order and skips the ones that would overlap)
places.sort((a, b) => a.k - b.k || b.pop - a.pop);
state.places = places.map(({ n, k, pop, x, z }) => (pop ? { n, k, pop, x, z } : { n, k, x, z }));

// labels: street tiles name their streets as cityMap.js's bake does; region tiles their bigger roads
function pointAlong(p, d) {
    for (let i = 2; i < p.length; i += 2) {
        const seg = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        if (d <= seg || i === p.length - 2) {
            const k = seg ? Math.min(1, d / seg) : 0;
            return { x: p[i - 2] + (p[i] - p[i - 2]) * k, z: p[i - 1] + (p[i + 1] - p[i - 1]) * k, a: Math.atan2(p[i + 1] - p[i - 1], p[i] - p[i - 2]) };
        }
        d -= seg;
    }
    return { x: p[0], z: p[1], a: 0 };
}
function labelsFor(roads, maxClass, minLen, spacing) {
    const out = [];
    for (const r of roads) {
        if (!r.n || r.c > maxClass) continue;
        let len = 0;
        for (let i = 2; i < r.p.length; i += 2) len += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]);
        if (len < minLen) continue;
        const mid = pointAlong(r.p, len / 2);
        let a = mid.a;
        if (a > Math.PI / 2) a -= Math.PI;
        if (a < -Math.PI / 2) a += Math.PI;
        out.push({ n: r.n, c: r.c, x: Math.round(mid.x), z: Math.round(mid.z), a: +a.toFixed(2), len });
    }
    out.sort((a, b) => b.len - a.len);
    const kept = [];
    for (const l of out) if (!kept.some((k) => k.n === l.n && Math.hypot(k.x - l.x, k.z - l.z) < spacing)) kept.push(l);
    return kept.map(({ n, c, x, z, a }) => ({ n, c, x, z, a }));
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'r'), { recursive: true });
fs.mkdirSync(path.join(OUT, 's'), { recursive: true });
const write = (rel, obj) => { const s = JSON.stringify(obj); fs.writeFileSync(path.join(OUT, rel), s); return s.length; };
state.labels = labelsFor(state.roads, 1, 3000, 25000);
let bytes = write('state.json', state);
const index = { version: 1, classes: CLASSES, regionSize: REGION, streetSize: STREET, region: [], street: [] };
for (const [key, t] of regionTiles) {
    t.labels = labelsFor(t.roads, 4, 400, 3000);
    bytes += write(`r/${key}.json`, t);
    index.region.push(key);
}
for (const [key, t] of streetTiles) {
    t.labels = labelsFor(t.roads, 7, 45, 200);
    for (const r of t.roads) delete r.len;
    bytes += write(`s/${key}.json`, t);
    index.street.push(key);
}
let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
for (const p of state.state) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
index.bounds = Number.isFinite(x0) ? [x0, z0, x1, z1] : [projX(CLIP.minLon), projZ(CLIP.maxLat), projX(CLIP.maxLon), projZ(CLIP.minLat)].map(Math.round);
write('index.json', index);
log(`wrote ${OUT}: state ${(fs.statSync(path.join(OUT, 'state.json')).size / 1e6).toFixed(1)} MB, ${index.region.length} region + ${index.street.length} street tiles, ${(bytes / 1e6).toFixed(0)} MB in all; bounds ${index.bounds}`);
