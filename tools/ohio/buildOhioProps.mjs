#!/usr/bin/env node
/**
 * tools/ohio/buildOhioProps.mjs
 *
 * Street lamps, power lines and traffic signals for all of Ohio outside Bowling Green (js/game/ohioProps.js draws
 * them round the player with BG's own streetLamps.js / powerLines.js and ohioSignals.js), from the Geofabrik Ohio
 * .osm.pbf, into mapohio/props/<bx>_<bz>.json per 32 km block (40 x 40 map cells), in BG's formats:
 *   mapLamps: [x, y, z]       dm: OSM's highway=street_lamp nodes (post-top lanterns, head height y)
 *   lamps:    [x, z, yaw]     dm, mrad: cobra heads every SPACING m along streets where it's built up (density below),
 *                             staggered side to side, CURB m past the asphalt (US widths: tools/usRoadWidths.mjs)
 *   poles:    [x, z, kind]    dm: 0 distribution, 1 sub-transmission, 2 tower (powerLines.js)
 *   spans:    [a, b, line]    pole indices in this block
 *   signals:  [x, z, yaw, arm, heads, phase]   dm, mrad, dm: a mast pole per approach at a signalized junction (OSM
 *                             highway=traffic_signals, nodes within 30 m one junction), arm pointing over its lanes
 * Power: OSM's power=line / minor_line (towers, poles) and, since OSM maps few of rural Ohio's, a distribution line
 * along one side of most roads from residential to secondary (40% of residential streets, 85% of the rest) with no OSM line near it (poles every POLE_SPAN m).
 * Built up = buildings within 150 m of the spot (mapohio/bld, tools/ohio/buildOhioBuildingAttrs.py): >= URBAN.
 *
 *   node --max-old-space-size=16000 tools/ohio/buildOhioProps.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';

const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const BLD = path.join(ROOT, 'mapohio/bld');
const OUT = path.join(ROOT, 'mapohio/props');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const BLOCK = 32000;
// Bowling Green's own lamps / poles / signals (js/game/data): its map's box (config.js BG_BOUNDS) is left out
const BG = { minX: -9984, maxX: 6016, minZ: -9088, maxZ: 7552 };
const SPACING = { motorway: 70, trunk: 42, primary: 40, secondary: 42, tertiary: 48, unclassified: 55, residential: 52, living_street: 45,
    motorway_link: 50, trunk_link: 40, primary_link: 40, secondary_link: 42, tertiary_link: 45 };
const CURB = 0.9;
const POLE_ROADS = new Set(['secondary', 'tertiary', 'unclassified', 'residential']);
const POLE_SPAN = 45, POLE_OFF = 2.2;
const DENS = 50, URBAN = 25;   // buildings per 50 m cell, summed over the 7 x 7 round a spot (~350 m square)

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const hash01 = (n) => { let h = (n | 0) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const inBG = (x, z) => x > BG.minX && x < BG.maxX && z > BG.minZ && z < BG.maxZ;

// ---- building density (50 m cells over the box) ----
const X0 = projX(OHIO_BOX.minLon) - 1000, Z0 = projZ(OHIO_BOX.maxLat) - 1000;
const GW = Math.ceil((projX(OHIO_BOX.maxLon) + 1000 - X0) / DENS), GH = Math.ceil((projZ(OHIO_BOX.minLat) + 1000 - Z0) / DENS);
const dens = new Uint16Array(GW * GH);
{
    let nb = 0;
    for (const f of fs.readdirSync(BLD)) {
        if (!/^-?\d+_-?\d+\.json$/.test(f)) continue;
        const d = JSON.parse(fs.readFileSync(path.join(BLD, f), 'utf8'));
        for (const r of Object.values(d)) {
            const p = r.p;
            let x = 0, z = 0;
            for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
            const gx = Math.floor((x / (p.length / 2) - X0) / DENS), gz = Math.floor((z / (p.length / 2) - Z0) / DENS);
            if (gx >= 0 && gz >= 0 && gx < GW && gz < GH && dens[gz * GW + gx] < 65535) dens[gz * GW + gx]++;
            nb++;
        }
    }
    log(nb, 'buildings for the density grid', GW, 'x', GH);
}
// summed-area table: buildings in any square fast
const sat = new Uint32Array((GW + 1) * (GH + 1));
for (let z = 0; z < GH; z++) { let row = 0; for (let x = 0; x < GW; x++) { row += dens[z * GW + x]; sat[(z + 1) * (GW + 1) + x + 1] = sat[z * (GW + 1) + x + 1] + row; } }
function builtUp(x, z) {
    const gx = Math.floor((x - X0) / DENS), gz = Math.floor((z - Z0) / DENS);
    const a = Math.max(0, gx - 3), b = Math.max(0, gz - 3), c = Math.min(GW, gx + 4), d = Math.min(GH, gz + 4);
    if (c <= a || d <= b) return 0;
    return sat[d * (GW + 1) + c] - sat[b * (GW + 1) + c] - sat[d * (GW + 1) + a] + sat[b * (GW + 1) + a];
}

// ---- nodes ----
const file = fs.readFileSync(PBF);
let ids = new Float64Array(1 << 24), XS = new Float32Array(1 << 24), ZS = new Float32Array(1 << 24), n = 0;
const lampNodes = [], signalNodes = [], powerNodeKind = new Map();   // id -> 'tower' | 'pole'
scanPbf(file, {
    node(id, la, lo, t) {
        if (la < OHIO_BOX.minLat - 0.05 || la > OHIO_BOX.maxLat + 0.05 || lo < OHIO_BOX.minLon - 0.05 || lo > OHIO_BOX.maxLon + 0.05) return;
        if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
        ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
        if (t) {
            if (t.highway === 'street_lamp') lampNodes.push(n - 1);
            else if (t.highway === 'traffic_signals') signalNodes.push(id);
            if (t.power === 'tower' || t.power === 'portal') powerNodeKind.set(id, 'tower');
            else if (t.power === 'pole') powerNodeKind.set(id, 'pole');
        }
    },
});
const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
log(`${n} nodes, ${lampNodes.length} lamps, ${signalNodes.length} signal nodes, ${powerNodeKind.size} power poles / towers`);
const signalSet = new Set(signalNodes);

// ---- ways ----
const roads = [];      // { pts: [x, z, ...], hw, half, id, bridge }
const powerWays = [];  // { refs: [node index], line }
const signalWays = new Map();   // signal node id -> [{ half, dirs: [[dx, dz]] }]
scanPbf(file, {
    way(id, refs, t) {
        if (t.power === 'line' || t.power === 'minor_line') {
            const r = []; for (const q of refs) { const k = idx(q); if (k >= 0) r.push(k); }
            if (r.length >= 2) powerWays.push({ ids: refs, refs: r, line: t.power === 'line' ? 1 : 0 });
            return;
        }
        const hw = t.highway;
        if (!hw || t.area === 'yes' || !(hw in SPACING || hw === 'service')) return;
        const half = (parseFloat(t.width) || usRoadWidth(t) || 7) / 2;
        const pts = [];
        for (let i = 0; i < refs.length; i++) {
            const k = idx(refs[i]);
            if (k < 0) continue;
            pts.push(XS[k], ZS[k]);
            if (signalSet.has(refs[i])) {
                // the directions out of the signal along this way
                let l = signalWays.get(refs[i]);
                if (!l) signalWays.set(refs[i], (l = []));
                const dirs = [];
                for (const j of [i - 1, i + 1]) {
                    if (j < 0 || j >= refs.length) continue;
                    const kk = idx(refs[j]); if (kk < 0) continue;
                    const dx = XS[kk] - XS[k], dz = ZS[kk] - ZS[k], L = Math.hypot(dx, dz);
                    if (L > 0.5) dirs.push([dx / L, dz / L]);
                }
                l.push({ half, dirs, oneway: t.oneway === 'yes' || hw === 'motorway' || hw.endsWith('_link') && t.oneway !== 'no', x: XS[k], z: ZS[k] });
            }
        }
        if (hw !== 'service' && pts.length >= 4 && !(t.tunnel && t.tunnel !== 'no')) roads.push({ pts, hw, half, id, bridge: !!(t.bridge && t.bridge !== 'no') });
    },
});
log(`${roads.length} roads, ${powerWays.length} OSM power ways, ${signalWays.size} signal nodes on roads`);

// ---- per block output ----
const blocks = new Map();
const blockOf = (x, z) => {
    const k = Math.floor(x / BLOCK) + '_' + Math.floor(z / BLOCK);
    let b = blocks.get(k);
    if (!b) blocks.set(k, (b = { mapLamps: [], lamps: [], poles: [], spans: [], signals: [], poleIdx: new Map() }));
    return b;
};
const dm = (v) => Math.round(v * 10);

// OSM lamps
for (const k of lampNodes) if (!inBG(XS[k], ZS[k])) blockOf(XS[k], ZS[k]).mapLamps.push(dm(XS[k]), 46, dm(ZS[k]));

// walks a polyline, calling f(x, z, dx, dz) every `step` m from `start`
function walk(pts, start, step, f) {
    let s = start, acc = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 1e-3) continue;
        const dx = (bx - ax) / L, dz = (bz - az) / L;
        while (s <= acc + L) { const u = s - acc; f(ax + dx * u, az + dz * u, dx, dz); s += step; }
        acc += L;
    }
    return acc;
}

// generated lamps (a 17 m spacing grid keeps two roads' lamps apart, as BG's MIN_GAP)
const lampGrid = new Set();
const taken = (x, z, r) => { const gx = Math.floor(x / r), gz = Math.floor(z / r); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (lampGrid.has((gx + a) * 1e6 + gz + b)) return true; return false; };
for (const k of lampNodes) lampGrid.add(Math.floor(XS[k] / 17) * 1e6 + Math.floor(ZS[k] / 17));
let nl = 0;
for (const r of roads) {
    if (r.bridge) continue;
    let side = hash01(r.id) < 0.5 ? 1 : -1;
    walk(r.pts, 8 + hash01(r.id * 3) * 20, SPACING[r.hw], (x, z, dx, dz) => {
        side = -side;
        if (inBG(x, z) || builtUp(x, z) < URBAN) return;
        const off = r.half + CURB;
        const px = x - dz * off * side, pz = z + dx * off * side;
        if (taken(px, pz, 17)) return;
        lampGrid.add(Math.floor(px / 17) * 1e6 + Math.floor(pz / 17));
        // the arm reaches back over the road
        const yaw = Math.atan2(dz * side, -dx * side);
        blockOf(px, pz).lamps.push(dm(px), dm(pz), Math.round(yaw * 1000));
        nl++;
    });
}
log(nl, 'lamps along built-up streets');

// power: OSM lines (pole indices per block; a span between two blocks goes in the first pole's, its far pole copied)
const poleOf = (b, x, z, kind) => {
    const key = dm(x) + ',' + dm(z);
    let i = b.poleIdx.get(key);
    if (i === undefined) { i = b.poles.length / 3; b.poles.push(dm(x), dm(z), kind); b.poleIdx.set(key, i); }
    return i;
};
const powerNear = new Set();   // 60 m cells with an OSM line in them
let osmSpans = 0;
for (const w of powerWays) {
    for (let i = 0; i < w.refs.length; i++) {
        const k = w.refs[i];
        powerNear.add(Math.floor(XS[k] / 60) * 1e6 + Math.floor(ZS[k] / 60));
        if (i === 0) continue;
        const a = w.refs[i - 1];
        if (inBG(XS[a], ZS[a]) || inBG(XS[k], ZS[k])) continue;
        const kindOf = (j) => (powerNodeKind.get(w.ids[j]) === 'tower' ? 2 : w.line ? 1 : 0);
        const b = blockOf(XS[a], ZS[a]);
        b.spans.push(poleOf(b, XS[a], ZS[a], kindOf(i - 1)), poleOf(b, XS[k], ZS[k], kindOf(i)), w.line);
        osmSpans++;
    }
}
// (an OSM line's in-between points: fill the cells along it so roads beside it get no second line)
for (const w of powerWays) walk(w.refs.flatMap((k) => [XS[k], ZS[k]]), 0, 30, (x, z) => powerNear.add(Math.floor(x / 60) * 1e6 + Math.floor(z / 60)));
let genPoles = 0;
for (const r of roads) {
    if (!POLE_ROADS.has(r.hw) || r.bridge) continue;
    // (not every street has a line along it: residential ones often have theirs behind the houses, or buried)
    if (hash01(r.id * 11 + 3) > (r.hw === 'residential' ? 0.4 : 0.85)) continue;
    const side = hash01(r.id * 7 + 1) < 0.5 ? 1 : -1, off = r.half + POLE_OFF;
    let prev = null;
    walk(r.pts, 6, POLE_SPAN, (x, z, dx, dz) => {
        const px = x - dz * off * side, pz = z + dx * off * side;
        const skip = inBG(px, pz) || powerNear.has(Math.floor(px / 60) * 1e6 + Math.floor(pz / 60));
        if (skip) { prev = null; return; }
        const b = blockOf(prev ? prev.x : px, prev ? prev.z : pz);
        const i = poleOf(b, px, pz, 0);
        if (prev) b.spans.push(poleOf(b, prev.x, prev.z, 0), i, 0);
        prev = { x: px, z: pz };
        genPoles++;
    });
}
log(osmSpans, 'OSM power spans,', genPoles, 'generated poles along roads');

// signals: nodes within 30 m one junction; a mast per approach (merged within 30 degrees)
const sig = [...signalWays.entries()].map(([id, l]) => ({ id, l, x: l[0].x, z: l[0].z }));
const sgrid = new Map();
for (const s of sig) { const k = Math.floor(s.x / 30) * 1e6 + Math.floor(s.z / 30); if (!sgrid.has(k)) sgrid.set(k, []); sgrid.get(k).push(s); }
const seen = new Set();
let nj = 0, nm = 0;
for (const s of sig) {
    if (seen.has(s)) continue;
    // the junction: every signal node within 30 m (flood)
    const J = [s]; seen.add(s);
    for (let q = 0; q < J.length; q++) {
        const c = J[q], gx = Math.floor(c.x / 30), gz = Math.floor(c.z / 30);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of sgrid.get((gx + a) * 1e6 + gz + b) || []) {
            if (!seen.has(o) && Math.hypot(o.x - c.x, o.z - c.z) < 30) { seen.add(o); J.push(o); }
        }
    }
    const cx = J.reduce((t, o) => t + o.x, 0) / J.length, cz = J.reduce((t, o) => t + o.z, 0) / J.length;
    if (inBG(cx, cz)) continue;
    const apps = [];
    let cross = 4;
    for (const o of J) for (const w of o.l) {
        cross = Math.max(cross, w.half);
        for (const [dx, dz] of w.dirs) {
            if (apps.some((a) => a.dx * dx + a.dz * dz > 0.87)) continue;
            apps.push({ dx, dz, half: w.half });
        }
    }
    if (apps.length < 2) continue;
    // phase: approaches along the first one's axis go together
    const ax = apps[0].dx, az = apps[0].dz;
    for (const a of apps) {
        // the driver comes in along -d; the pole on their right on the near side of the junction, the arm over their lanes
        const back = cross + 2.0, side = a.half + 1.2;
        // (right of the incoming direction (-dx, -dz) is (dz, -dx))
        const rx = a.dz, rz = -a.dx;
        const qx = cx + a.dx * back + rx * side, qz = cz + a.dz * back + rz * side;
        const yaw = Math.atan2(-rx, -rz);   // the arm reaches from the pole back over the lanes (to the left of the pole)
        const arm = Math.max(3, Math.min(12, a.half + 0.5));
        const heads = a.half > 6 ? 3 : a.half > 4.2 ? 2 : 1;
        const phase = Math.abs(a.dx * ax + a.dz * az) > 0.7 ? 0 : 1;
        blockOf(qx, qz).signals.push(dm(qx), dm(qz), Math.round(yaw * 1000), dm(arm), heads, phase);
        nm++;
    }
    nj++;
}
log(nj, 'signalized junctions,', nm, 'masts');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const index = {};
for (const [k, b] of blocks) {
    delete b.poleIdx;
    fs.writeFileSync(path.join(OUT, k + '.json'), JSON.stringify(b));
    index[k] = { lamps: b.lamps.length / 3 + b.mapLamps.length / 3, poles: b.poles.length / 3, signals: b.signals.length / 6 };
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, block: BLOCK, blocks: index }));
log(blocks.size, 'blocks written to mapohio/props');
