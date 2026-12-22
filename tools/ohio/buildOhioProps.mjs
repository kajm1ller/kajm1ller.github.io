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
 *   signs:    [x, z, yaw, kind]   dm, mrad: a sign post facing the drivers it's for (yaw: its face's direction);
 *                             kind 0 stop, 1 all-way stop, 2 yield (signRules.mjs junctionControl), >= 10 speed limit mph
 *   names:    [string]        this block's street names, as on the sign (tools/signNames.mjs)
 *   nameSigns: [x, z, n, (name, angle) * n]   dm, mrad: green street name blades at junctions of differently named
 *                             streets, each blade along its street (BG's streetSigns.json format, names into `names`)
 * And mapohio/roads/<bx>_<bz>.json per 4 km block (RBLOCK) for the traffic round the player (highwayTraffic.js): every
 * drivable road (motorway to residential, not the links or service roads; BG's and the modelled towns' own streets left
 * to their city nav), split at its junctions, in highways.json's row format v2:
 *   [id, flags, lanesFwd, lanesBack, speed (dm/s), width (dm), a, b, ctl, density (cars per lane-km * 10), x0, z0, ...]
 *   ctl: what a driver arriving at b (bits 0-2) / at a (bits 3-5) has: 0 nothing, 1 stop sign, 2 / 3 signal phase 0 / 1,
 *   4 yield, as the signs and signals here are drawn. A road is in every block its box touches (ids are global).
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
import { signName } from '../signNames.mjs';
import { RANK, junctionControl, defaultMph, parseMph } from './signRules.mjs';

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
// the modelled towns' streets are in the city nav, whose RoadSigns / StreetSigns sign them (js/game/data/towns)
const TOWNS = JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/towns/index.json'), 'utf8')).towns.map((t) => t.box);
const inTown = (x, z) => TOWNS.some((b) => x > b[0] && x < b[2] && z > b[1] && z < b[3]);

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
const signNode = new Map();   // node index -> 'stop' | 'all' | 'yield' (OSM's highway=stop / give_way)
scanPbf(file, {
    node(id, la, lo, t) {
        if (la < OHIO_BOX.minLat - 0.05 || la > OHIO_BOX.maxLat + 0.05 || lo < OHIO_BOX.minLon - 0.05 || lo > OHIO_BOX.maxLon + 0.05) return;
        if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
        ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
        if (t) {
            if (t.highway === 'street_lamp') lampNodes.push(n - 1);
            else if (t.highway === 'traffic_signals') signalNodes.push(id);
            else if (t.highway === 'stop') signNode.set(n - 1, t.stop === 'all' ? 'all' : 'stop');
            else if (t.highway === 'give_way') signNode.set(n - 1, 'yield');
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
const sroads = [];     // roads for the signs: { refs: node indices, hw, half, name, oneway (1 / -1 / 0), rb, mph, bridge, tunnel }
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
        if (hw !== 'service') {
            const r = []; for (const q of refs) { const k = idx(q); if (k >= 0) r.push(k); }
            const rb = t.junction === 'roundabout' || t.junction === 'circular';
            const oneway = t.oneway === '-1' ? -1 : t.oneway === 'yes' || t.oneway === '1' || hw === 'motorway' || rb || (hw.endsWith('_link') && t.oneway !== 'no') ? 1 : 0;
            if (r.length >= 2) sroads.push({ refs: Int32Array.from(r), hw, half, name: t.name ? signName(t.name) : '', oneway, rb, mph: parseMph(t.maxspeed),
                lanes: parseInt(t.lanes, 10) || 0, lf: parseInt(t['lanes:forward'], 10) || 0, lb: parseInt(t['lanes:backward'], 10) || 0,
                bridge: !!(t.bridge && t.bridge !== 'no'), tunnel: !!(t.tunnel && t.tunnel !== 'no') });
        }
    },
});
log(`${roads.length} roads, ${powerWays.length} OSM power ways, ${signalWays.size} signal nodes on roads`);

// ---- per block output ----
const blocks = new Map();
const blockOf = (x, z) => {
    const k = Math.floor(x / BLOCK) + '_' + Math.floor(z / BLOCK);
    let b = blocks.get(k);
    if (!b) blocks.set(k, (b = { mapLamps: [], lamps: [], poles: [], spans: [], signals: [], signs: [], names: [], nameSigns: [], poleIdx: new Map(), nameIdx: new Map() }));
    return b;
};
const dm = (v) => Math.round(v * 10);
// a signal's phase for an approach along (dx, dz): east-west ones together, north-south the other half of the cycle
const signalPhase = (dx, dz) => (Math.abs(dx) >= Math.abs(dz) ? 0 : 1);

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
        const phase = signalPhase(a.dx, a.dz);
        blockOf(qx, qz).signals.push(dm(qx), dm(qz), Math.round(yaw * 1000), dm(arm), heads, phase);
        nm++;
    }
    nj++;
}
log(nj, 'signalized junctions,', nm, 'masts');

// ---- signs: stop / yield at junctions, street names, speed limits ----
const sigNodeIdx = new Set(signalNodes.map(idx));
const ctlAt = new Map();   // 'junction node|road|step' -> control code for the drivers coming in (roads bake below)
let outs = null;
{
    // junctions: nodes with 3+ ways out of them (service roads / driveways not counted)
    outs = new Uint8Array(n);
    for (const r of sroads) for (let i = 0; i < r.refs.length; i++) { const k = r.refs[i]; outs[k] = Math.min(255, outs[k] + (i > 0) + (i < r.refs.length - 1)); }
    const at = new Map();   // junction node -> [[road, i]]
    for (const r of sroads) for (let i = 0; i < r.refs.length; i++) if (outs[r.refs[i]] >= 3) { const k = r.refs[i]; let l = at.get(k); if (!l) at.set(k, (l = [])); l.push([r, i]); }
    log(at.size, 'junctions');
    // along road r from its point i toward step (+1 / -1): the direction ~8 m out, and an OSM stop / yield within 40 m
    const approach = (r, i, step) => {
        const k0 = r.refs[i], x0 = XS[k0], z0 = ZS[k0];
        let dx = 0, dz = 0, osm = null, sig = false;
        for (let j = i + step; j >= 0 && j < r.refs.length; j += step) {
            const k = r.refs[j], d = Math.hypot(XS[k] - x0, ZS[k] - z0);
            if (d > 40) break;
            if (!osm && signNode.has(k) && outs[k] < 3) osm = signNode.get(k);
            if (d < 30 && sigNodeIdx.has(k)) sig = true;
            if (!dx && !dz && d > 0.5 && (d >= 8 || j === 0 || j === r.refs.length - 1)) { dx = (XS[k] - x0) / d; dz = (ZS[k] - z0) / d; }
        }
        if (!dx && !dz) {   // (the next point is over 40 m away)
            const k = r.refs[i + step], d = Math.hypot(XS[k] - x0, ZS[k] - z0);
            if (d < 0.5) return null;
            dx = (XS[k] - x0) / d; dz = (ZS[k] - z0) / d;
        }
        return { dx, dz, osm, sig, step, road: r, rank: r.hw.endsWith('_link') ? 0.5 : RANK[r.hw] || 0, roundabout: r.rb, half: r.half,
            incoming: step < 0 ? r.oneway !== -1 : r.oneway !== 1 };
    };
    sroads.forEach((r, i) => { r.ri = i; });
    const nameGrid = new Map();
    let nStop = 0, nAll = 0, nYield = 0, nName = 0;
    for (const [k, list] of at) {
        const jx = XS[k], jz = ZS[k];
        if (inBG(jx, jz) || inTown(jx, jz)) continue;
        if (list.some(([r]) => r.hw === 'motorway' || r.bridge || r.tunnel)) continue;   // interchanges, overpasses
        const apps = [];
        for (const [r, i] of list) for (const step of [-1, 1]) if (i + step >= 0 && i + step < r.refs.length) { const a = approach(r, i, step); if (a) apps.push(a); }
        if (apps.length < 3 || apps.every((a) => a.rank === 0.5)) continue;   // (ramps forking)
        const cross = Math.max(...apps.map((a) => a.half));
        const signalized = sigNodeIdx.has(k) || apps.some((a) => a.sig);
        const ctl = signalized ? apps.map(() => null) : junctionControl(apps, hash01(k));
        apps.forEach((a, i) => {
            const c = ctl[i];
            if (a.incoming) {
                const code = signalized ? 2 + signalPhase(a.dx, a.dz) : c === 'stop' || c === 'allway' ? 1 : c === 'yield' ? 4 : 0;
                if (code) ctlAt.set(k + '|' + a.road.ri + '|' + a.step, code);
            }
            if (!c) return;
            // the driver comes in along -d: on their right (dz, -dx), short of the crossing road, facing them (+d)
            const back = cross + 1.5, side = a.half + 1.0;
            const x = jx + a.dx * back + a.dz * side, z = jz + a.dz * back - a.dx * side;
            blockOf(x, z).signs.push(dm(x), dm(z), Math.round(Math.atan2(a.dx, a.dz) * 1000), c === 'stop' ? 0 : c === 'allway' ? 1 : 2);
            if (c === 'stop') nStop++; else if (c === 'allway') nAll++; else nYield++;
        });
        // a street name post on the corner between two differently named streets (nearest a right angle)
        const named = apps.filter((a) => a.road.name && a.rank >= 1);
        let pa = null, pb = null, bc = 2;
        for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) {
            if (named[i].road.name === named[j].road.name) continue;
            const c = Math.abs(named[i].dx * named[j].dx + named[i].dz * named[j].dz);
            if (c < bc) { bc = c; pa = named[i]; pb = named[j]; }
        }
        if (!pa) continue;
        let bx = pa.dx + pb.dx, bz = pa.dz + pb.dz;
        const bl = Math.hypot(bx, bz);
        if (bl < 0.15) continue;
        bx /= bl; bz /= bl;
        const sinHalf = Math.sqrt(Math.max(0.05, (1 - (pa.dx * pb.dx + pa.dz * pb.dz)) / 2));
        const d = Math.min(20, (cross + 1.2) / sinHalf);
        const x = jx + bx * d, z = jz + bz * d;
        // (a dual carriageway's two junction nodes: one post)
        const key = [pa.road.name, pb.road.name].sort().join('|');
        const gx = Math.floor(x / 60), gz = Math.floor(z / 60);
        let dup = false;
        for (let a = -1; a <= 1 && !dup; a++) for (let b = -1; b <= 1; b++) if ((nameGrid.get((gx + a) * 1e6 + gz + b) || []).includes(key)) { dup = true; break; }
        if (dup) continue;
        const gk = gx * 1e6 + gz; if (!nameGrid.has(gk)) nameGrid.set(gk, []); nameGrid.get(gk).push(key);
        const B = blockOf(x, z);
        const ni = (nm) => { let v = B.nameIdx.get(nm); if (v === undefined) { v = B.names.length; B.names.push(nm); B.nameIdx.set(nm, v); } return v; };
        B.nameSigns.push(dm(x), dm(z), 2, ni(pa.road.name), Math.round(Math.atan2(pa.dx, pa.dz) * 1000), ni(pb.road.name), Math.round(Math.atan2(pb.dx, pb.dz) * 1000));
        nName++;
    }
    log(nStop, 'stop signs,', nAll, 'all-way stop signs,', nYield, 'yield signs,', nName, 'street name posts');
    // speed limits: 50 m into a road, then every mile or so, on the right; none within 500 m of the same limit facing the same way
    const EVERY = { motorway: 3200, trunk: 1600, primary: 1600, secondary: 1600 };
    const spGrid = new Map();
    let nSpeed = 0;
    for (const r of sroads) {
        if (r.bridge || r.tunnel || r.rb || !(r.hw in RANK || r.hw === 'motorway')) continue;
        const pts = []; for (const k of r.refs) pts.push(XS[k], ZS[k]);
        for (const dir of [1, -1]) {
            if ((dir === 1 && r.oneway === -1) || (dir === -1 && r.oneway === 1)) continue;
            const P = dir === 1 ? pts : (() => { const q = []; for (let i = pts.length - 2; i >= 0; i -= 2) q.push(pts[i], pts[i + 1]); return q; })();
            walk(P, 50, EVERY[r.hw] || 1200, (x, z, dx, dz) => {
                if (inBG(x, z) || inTown(x, z)) return;
                const mph = r.mph || defaultMph(r.hw, builtUp(x, z) >= URBAN);
                if (!mph) return;
                const side = r.half + 1.0;
                const px = x - dz * side, pz = z + dx * side;   // (right of travel (dx, dz) is (-dz, dx))
                const q = Math.round(Math.atan2(dx, dz) / (Math.PI / 2)) & 3, key = mph * 4 + q;
                const gx = Math.floor(px / 250), gz = Math.floor(pz / 250);
                for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const o of spGrid.get((gx + a) * 1e6 + gz + b) || []) if (o[0] === key && Math.hypot(o[1] - px, o[2] - pz) < 500) return;
                const gk = gx * 1e6 + gz; if (!spGrid.has(gk)) spGrid.set(gk, []); spGrid.get(gk).push([key, px, pz]);
                blockOf(px, pz).signs.push(dm(px), dm(pz), Math.round(Math.atan2(-dx, -dz) * 1000), mph);
                nSpeed++;
            });
        }
    }
    log(nSpeed, 'speed limit signs');
}

// ---- the roads for the traffic: split at junctions, each end with its control ----
{
    const ROADS = path.join(ROOT, 'mapohio/roads'), RBLOCK = 4000, MPS = 0.44704;
    const rblocks = new Map();
    let id = 0, nWays = 0, km = 0;
    for (const r of sroads) {
        const big = r.hw === 'motorway' || r.hw === 'trunk';
        if (!(r.hw in RANK) && !big) continue;   // (links, service roads)
        if (r.tunnel && !big) continue;
        const L = r.refs.length;
        let i0 = 0;
        for (let i = 1; i < L; i++) {
            if (i < L - 1 && outs[r.refs[i]] < 3) continue;
            // the piece i0..i: its ends' controls for drivers going forward (arriving at i) / back (arriving at i0)
            let a = r.refs[i0], b = r.refs[i];
            let ctl = (ctlAt.get(b + '|' + r.ri + '|-1') || 0) | ((ctlAt.get(a + '|' + r.ri + '|1') || 0) << 3);
            const pts = [];
            for (let j = i0; j <= i; j++) pts.push(XS[r.refs[j]], ZS[r.refs[j]]);
            const piece0 = i0;
            i0 = i;
            const mx = pts[(pts.length >> 2) * 2], mz = pts[(pts.length >> 2) * 2 + 1];
            if (!big && (inBG(pts[0], pts[1]) || inTown(pts[0], pts[1]))) continue;
            if (!big && (inBG(mx, mz) || inTown(mx, mz))) continue;
            let len = 0;
            for (let j = 2; j < pts.length; j += 2) len += Math.hypot(pts[j] - pts[j - 2], pts[j + 1] - pts[j - 1]);
            if (len < 1 || piece0 === i) continue;
            // one way against the drawing: reversed, so forward is the way it goes
            if (r.oneway === -1) {
                const q = []; for (let j = pts.length - 2; j >= 0; j -= 2) q.push(pts[j], pts[j + 1]);
                pts.length = 0; pts.push(...q);
                [a, b] = [b, a];
                ctl = ((ctl >> 3) & 7) | ((ctl & 7) << 3);
            }
            const ow = r.oneway !== 0;
            let fwd, back;
            if (ow) { fwd = r.lanes || (big ? 2 : 1); back = 0; } else if (r.lf > 0 && r.lb > 0) { fwd = r.lf; back = r.lb; } else { const n2 = r.lanes || (big ? 4 : 2); fwd = Math.max(1, Math.ceil(n2 / 2)); back = Math.max(1, n2 - fwd); }
            const bu = builtUp(mx, mz);
            const mph = r.mph || defaultMph(r.hw, bu >= URBAN) || 25;
            // cars per lane-km: arterials busy, side streets nearly empty, the country quieter still
            const D = r.hw === 'primary' || r.hw === 'secondary' ? [5, 2.5, 1.2] : r.hw === 'tertiary' ? [3, 1.5, 0.6] : [1, 0.5, 0.15];
            const dens = big ? 13 : D[bu >= URBAN ? 0 : bu >= 8 ? 1 : 2];
            const flags = (ow ? 1 : 0) | (r.bridge ? 2 : 0) | (r.hw === 'motorway' ? 4 : 0);
            const row = [id++, flags, fwd, back, dm(mph * MPS), dm(r.half * 2), a, b, ctl, dm(dens)];
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
            for (let j = 0; j < pts.length; j += 2) {
                row.push(dm(pts[j]), dm(pts[j + 1]));
                x0 = Math.min(x0, pts[j]); x1 = Math.max(x1, pts[j]); z0 = Math.min(z0, pts[j + 1]); z1 = Math.max(z1, pts[j + 1]);
            }
            for (let bx = Math.floor(x0 / RBLOCK); bx <= Math.floor(x1 / RBLOCK); bx++) for (let bz = Math.floor(z0 / RBLOCK); bz <= Math.floor(z1 / RBLOCK); bz++) {
                const k = bx + '_' + bz;
                let l = rblocks.get(k);
                if (!l) rblocks.set(k, (l = []));
                l.push(row);
            }
            nWays++; km += len / 1000;
        }
    }
    fs.rmSync(ROADS, { recursive: true, force: true });
    fs.mkdirSync(ROADS, { recursive: true });
    for (const [k, ways] of rblocks) fs.writeFileSync(path.join(ROADS, k + '.json'), JSON.stringify({ version: 2, ways }));
    fs.writeFileSync(path.join(ROADS, 'index.json'), JSON.stringify({ version: 2, block: RBLOCK, blocks: [...rblocks.keys()] }));
    log(nWays, 'road pieces,', km.toFixed(0), 'km, in', rblocks.size, 'blocks of mapohio/roads');
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const index = {};
for (const [k, b] of blocks) {
    delete b.poleIdx; delete b.nameIdx;
    fs.writeFileSync(path.join(OUT, k + '.json'), JSON.stringify(b));
    index[k] = { lamps: b.lamps.length / 3 + b.mapLamps.length / 3, poles: b.poles.length / 3, signals: b.signals.length / 6, signs: b.signs.length / 4 };
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, block: BLOCK, blocks: index }));
log(blocks.size, 'blocks written to mapohio/props');
