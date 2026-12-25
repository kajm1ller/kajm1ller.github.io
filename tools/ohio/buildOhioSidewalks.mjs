#!/usr/bin/env node
/**
 * tools/ohio/buildOhioSidewalks.mjs
 *
 * Kerbs and sidewalks for all of Ohio outside Bowling Green (whose own are js/game/data/sidewalks.json), drawn round
 * the player by sidewalks.js OhioSidewalks, from the Geofabrik Ohio .osm.pbf and mapohio/bld, into
 * mapohio/sidewalks/<bx>_<bz>.json per 32 km block: { chunks: { "<cx>_<cz>": { curbs, curbFlags, walks, plazas } } },
 * 800 m chunks (by a line's first point), each in sidewalks.js's format (decimetres, street on the right):
 *   - kerbs along both edges of built-up streets (residential to primary; not motorways / trunks, bridges, tunnels),
 *     at the US-width asphalt's edge (tools/usRoadWidths.mjs: what OSM2World drew), pulled back and rounded at
 *     junctions, cut at service road / driveway mouths; split every SPLIT m (curbFlags: which ends carry on, unramped)
 *   - sidewalks: OSM's footway=sidewalk ways, and where it's denser still and OSM has none, a 5 ft walk behind a tree
 *     lawn (WALK_GAP from the kerb, as BG's); where a building stands within PLAZA_MAX of the kerb (Main Street), the
 *     walk runs from the kerb to the fronts instead (plazas)
 * Built up = buildings in the ~350 m square round the spot (as buildOhioProps.mjs): KERB_MIN for kerbs, WALK_MIN for walks.
 *
 *   node --max-old-space-size=16000 tools/ohio/buildOhioSidewalks.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';
import { Grid, segDist, offsetLine, simplify, kerbRunsOf, joinKerbs } from '../sidewalkLines.mjs';

const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const BLD = path.join(ROOT, 'mapohio/bld');
const OUT = path.join(ROOT, 'mapohio/sidewalks');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const BLOCK = 32000, CHUNK = 800, BLD_CELL = 800;
const BG = { minX: -9984, maxX: 6016, minZ: -9088, maxZ: 7552 };   // config.js BG_BOUNDS: BG has its own
const KERB_ROADS = new Set(['residential', 'living_street', 'unclassified', 'tertiary', 'tertiary_link', 'secondary', 'secondary_link', 'primary', 'primary_link']);
const OTHER_ROADS = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);
const STEP = 1.0, CORNER_R = 4.0, KERB_W = 0.15;
const WALK_GAP = 2.9;                   // kerb to the walk's middle (cityNav's SIDEWALK_GAP)
const PLAZA_MIN = 2.6, PLAZA_MAX = 6.5;
const SPLIT = 200;                      // m: longest kerb piece (so a chunk's lines stay near it)
const DENS = 50, KERB_MIN = 40, WALK_MIN = 70;

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const inBG = (x, z) => x > BG.minX && x < BG.maxX && z > BG.minZ && z < BG.maxZ;
const dm = (v) => Math.round(v * 10);

// ---- building density (as buildOhioProps.mjs) ----
const X0 = projX(OHIO_BOX.minLon) - 1000, Z0 = projZ(OHIO_BOX.maxLat) - 1000;
const GW = Math.ceil((projX(OHIO_BOX.maxLon) + 1000 - X0) / DENS), GH = Math.ceil((projZ(OHIO_BOX.minLat) + 1000 - Z0) / DENS);
const dens = new Uint16Array(GW * GH);
const bldFiles = fs.readdirSync(BLD).filter((f) => /^-?\d+_-?\d+\.json$/.test(f));
const readBld = (f) => { try { return JSON.parse(fs.readFileSync(path.join(BLD, f), 'utf8')); } catch { return null; } };
for (const f of bldFiles) {
    for (const r of Object.values(readBld(f) || {})) {
        const p = r.p;
        let x = 0, z = 0;
        for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
        const gx = Math.floor((x / (p.length / 2) - X0) / DENS), gz = Math.floor((z / (p.length / 2) - Z0) / DENS);
        if (gx >= 0 && gz >= 0 && gx < GW && gz < GH && dens[gz * GW + gx] < 65535) dens[gz * GW + gx]++;
    }
}
const sat = new Uint32Array((GW + 1) * (GH + 1));
for (let z = 0; z < GH; z++) { let row = 0; for (let x = 0; x < GW; x++) { row += dens[z * GW + x]; sat[(z + 1) * (GW + 1) + x + 1] = sat[z * (GW + 1) + x + 1] + row; } }
// Downtown and among the bars there are few buildings, all of them big, and along the strip fewer still: what's built up there
// is the town's regions' to say (mapohio/towns, buildOhioTowns.mjs: 0 downtown, 1 bars, 4 shops)
const townDense = new Map();
{
    const dir = path.join(ROOT, 'mapohio/towns'), f = path.join(dir, 'index.json');
    if (fs.existsSync(f)) {
        const idx = JSON.parse(fs.readFileSync(f, 'utf8')), PER = idx.block / idx.cell;
        for (const key of idx.blocks) {
            const [bx, bz] = key.split('_').map(Number), runs = JSON.parse(fs.readFileSync(path.join(dir, key + '.json'), 'utf8'));
            let i = 0;
            for (let k = 0; k < runs.length; k += 2) {
                const r = runs[k] ? (runs[k] - 1) % 7 : -1;
                if (r === 0 || r === 1 || r === 4) for (let j = i; j < i + runs[k + 1]; j++) townDense.set((bx * PER + j % PER) * 100003 + bz * PER + Math.floor(j / PER), r === 4 ? KERB_MIN : WALK_MIN);
                i += runs[k + 1];
            }
        }
    }
}
function builtUp(x, z) {
    return Math.max(densityAt(x, z), townDense.get(Math.floor(x / 100) * 100003 + Math.floor(z / 100)) || 0);
}
function densityAt(x, z) {
    const gx = Math.floor((x - X0) / DENS), gz = Math.floor((z - Z0) / DENS);
    const a = Math.max(0, gx - 3), b = Math.max(0, gz - 3), c = Math.min(GW, gx + 4), d = Math.min(GH, gz + 4);
    if (c <= a || d <= b) return 0;
    return sat[d * (GW + 1) + c] - sat[b * (GW + 1) + c] - sat[d * (GW + 1) + a] + sat[b * (GW + 1) + a];
}
log(bldFiles.length, 'building cells for the density grid');

// ---- nodes ----
const file = fs.readFileSync(PBF);
let ids = new Float64Array(1 << 24), XS = new Float32Array(1 << 24), ZS = new Float32Array(1 << 24), n = 0;
scanPbf(file, {
    node(id, la, lo) {
        if (la < OHIO_BOX.minLat - 0.05 || la > OHIO_BOX.maxLat + 0.05 || lo < OHIO_BOX.minLon - 0.05 || lo > OHIO_BOX.maxLon + 0.05) return;
        if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
        ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
    },
});
const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
log(n, 'nodes');

// ---- ways ----
const roads = [];        // { id, hw, half, pts: [{ x, z }], a, b (end node ids), bridge, kerb, box }
const services = [];     // { pts, half }
const osmWalks = [];     // [[x, z], ...]
scanPbf(file, {
    way(id, refs, t) {
        const hw = t.highway;
        if (!hw || t.area === 'yes') return;
        const isWalk = hw === 'footway' && t.footway === 'sidewalk';
        if (!(KERB_ROADS.has(hw) || OTHER_ROADS.has(hw) || hw === 'service' || isWalk)) return;
        const pts = [];
        for (const q of refs) { const k = idx(q); if (k >= 0) pts.push({ x: XS[k], z: ZS[k] }); }
        if (pts.length < 2) return;
        const elevated = (t.bridge && t.bridge !== 'no') || (t.tunnel && t.tunnel !== 'no') || /^-?[1-9]/.test(t.layer || '');
        if (isWalk) { if (!elevated) osmWalks.push(pts.map((p) => [p.x, p.z])); return; }
        const half = (parseFloat(t.width) || usRoadWidth(t) || 7) / 2;
        if (hw === 'service') { services.push({ pts, half: half + 1.0 }); return; }
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
        roads.push({ id: roads.length, hw, half, pts, a: refs[0], b: refs[refs.length - 1], refs, bridge: elevated, kerb: KERB_ROADS.has(hw), box: [minX - half, minZ - half, maxX + half, maxZ + half] });
    },
});
log(roads.length, 'roads,', services.length, 'service ways,', osmWalks.length, 'OSM sidewalks');

// ---- chains of kerb roads through nodes only two roads share (OSM splits streets anywhere) ----
const endIds = new Set();
for (const r of roads) { endIds.add(r.a); endIds.add(r.b); }
const nodeRoads = new Map();   // end node id -> roads touching it (at any of their nodes)
for (const r of roads) for (const q of r.refs) if (endIds.has(q)) { let l = nodeRoads.get(q); if (!l) nodeRoads.set(q, (l = [])); if (l[l.length - 1] !== r) l.push(r); }
for (const r of roads) delete r.refs;
const used = new Set();
const chains = [];
for (const r0 of roads) {
    if (!r0.kerb || r0.bridge || used.has(r0.id)) continue;
    used.add(r0.id);
    const seq = [{ r: r0, fwd: true }];
    for (const dir of [1, -1]) {
        let cur = r0, node = dir === 1 ? r0.b : r0.a;
        for (;;) {
            const es = nodeRoads.get(node);
            if (!es || es.length !== 2) break;
            const nx = es[0] === cur ? es[1] : es[0];
            if (!nx.kerb || nx.bridge || used.has(nx.id) || Math.abs(nx.half - cur.half) > 1.2 || (nx.a !== node && nx.b !== node)) break;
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
        for (let i = 0; i < p.length; i++) { if (pts.length && i === 0) continue; pts.push({ x: p[i].x, z: p[i].z, hw: r.half }); }
    }
    // (a chain wholly out in the country is skipped here, cheaply)
    if (!pts.some((p, i) => i % 8 === 0 && builtUp(p.x, p.z) >= KERB_MIN && !inBG(p.x, p.z))) continue;
    chains.push({ pts, ids: new Set(seq.map((q) => q.r.id)) });
}
nodeRoads.clear();
log(chains.length, 'built-up street chains');

// ---- per block ----
const blockKey = (x, z) => Math.floor(x / BLOCK) + '_' + Math.floor(z / BLOCK);
const byBlock = new Map();
for (const ch of chains) { const k = blockKey(ch.pts[0].x, ch.pts[0].z); if (!byBlock.has(k)) byBlock.set(k, []); byBlock.get(k).push(ch); }
const walkByBlock = new Map();
for (const w of osmWalks) { if (inBG(w[0][0], w[0][1]) || builtUp(w[0][0], w[0][1]) < KERB_MIN) continue; const k = blockKey(w[0][0], w[0][1]); if (!walkByBlock.has(k)) walkByBlock.set(k, []); walkByBlock.get(k).push(w); }
const osmWalkNear = new Set();   // 8 m cells an OSM sidewalk runs through
const nearKey = (x, z) => Math.floor(x / 8) * 1e6 + Math.floor(z / 8);
for (const w of osmWalks) {
    for (let i = 0; i + 1 < w.length; i++) {
        const [ax, az] = w[i], [bx, bz] = w[i + 1], L = Math.hypot(bx - ax, bz - az);
        for (let s = 0; s <= L; s += 4) { const x = ax + (bx - ax) * s / (L || 1), z = az + (bz - az) * s / (L || 1); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) osmWalkNear.add(nearKey(x + a * 8, z + b * 8)); }
    }
}
const keys = new Set([...byBlock.keys(), ...walkByBlock.keys()]);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const index = {};
const tot = { kerbKm: 0, walkKm: 0, plazaKm: 0, corners: 0 };
const lenOf = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return s; };

for (const bk of keys) {
    const [bx, bz] = bk.split('_').map(Number);
    const M = 300;   // (chains starting in this block reach out of it)
    const box = [bx * BLOCK - M, bz * BLOCK - M, (bx + 1) * BLOCK + M, (bz + 1) * BLOCK + M];
    const myChains = byBlock.get(bk) || [];
    for (const ch of myChains) for (const p of ch.pts) { box[0] = Math.min(box[0], p.x - M); box[1] = Math.min(box[1], p.z - M); box[2] = Math.max(box[2], p.x + M); box[3] = Math.max(box[3], p.z + M); }
    const inBox = (b) => b[2] >= box[0] && b[0] <= box[2] && b[3] >= box[1] && b[1] <= box[3];

    // streets, bridges and driveway mouths round the block
    const roadSegs = new Grid(24), bridgeSegs = new Grid(40), mouthGrid = new Grid(30);
    for (const r of roads) {
        if (!inBox(r.box)) continue;
        for (let i = 0; i + 1 < r.pts.length; i++) {
            const { x: ax, z: az } = r.pts[i], { x: bx2, z: bz2 } = r.pts[i + 1];
            if (r.bridge) bridgeSegs.add({ ax, az, bx: bx2, bz: bz2 }, Math.min(ax, bx2) - 12, Math.min(az, bz2) - 12, Math.max(ax, bx2) + 12, Math.max(az, bz2) + 12);
            else roadSegs.add({ r, ax, az, bx: bx2, bz: bz2 }, Math.min(ax, bx2) - r.half, Math.min(az, bz2) - r.half, Math.max(ax, bx2) + r.half, Math.max(az, bz2) + r.half);
        }
    }
    for (const s of services) {
        const p0 = s.pts[0];
        if (p0.x < box[0] - 2000 || p0.x > box[2] + 2000 || p0.z < box[1] - 2000 || p0.z > box[3] + 2000) continue;
        for (const [i, j] of [[0, 1], [s.pts.length - 1, s.pts.length - 2]]) {
            const { x, z } = s.pts[i], q = s.pts[j], L = Math.hypot(q.x - x, q.z - z) || 1;
            if (x < box[0] || x > box[2] || z < box[1] || z > box[3]) continue;
            mouthGrid.add({ x, z, dx: (q.x - x) / L, dz: (q.z - z) / L, half: s.half }, x - 12, z - 12, x + 12, z + 12);
        }
    }
    const onOtherRoad = (x, z, skip, margin = 0) => {
        let best = -Infinity;
        roadSegs.query(x - 10, z - 10, x + 10, z + 10, (s) => {
            if (skip && skip.has(s.r.id)) return;
            const d = s.r.half + margin - segDist(x, z, s.ax, s.az, s.bx, s.bz);
            if (d > best) best = d;
        });
        return best;
    };
    const nearBridge = (x, z) => { let hit = false; bridgeSegs.query(x, z, x, z, (s) => { if (!hit && segDist(x, z, s.ax, s.az, s.bx, s.bz) < 12) hit = true; }); return hit; };
    const inMouth = (x, z, ox, oz) => {
        let hit = false;
        mouthGrid.query(x, z, x, z, (mo) => {
            if (hit || mo.dx * ox + mo.dz * oz < 0.3) return;
            const rx = x - mo.x, rz = z - mo.z, along = rx * mo.dz - rz * mo.dx, out = rx * mo.dx + rz * mo.dz;
            if (Math.abs(along) < mo.half && out > -12 && out < 6) hit = true;
        });
        return hit;
    };
    // buildings round the block (mapohio/bld cells)
    const bGrid = new Grid(40);
    for (let cx = Math.floor(box[0] / BLD_CELL); cx <= Math.floor(box[2] / BLD_CELL); cx++) {
        for (let cz = Math.floor(box[1] / BLD_CELL); cz <= Math.floor(box[3] / BLD_CELL); cz++) {
            const f = `${cx}_${cz}.json`;
            if (!fs.existsSync(path.join(BLD, f))) continue;
            for (const r of Object.values(readBld(f) || {})) {
                const p = r.p;
                let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
                for (let i = 0; i < p.length; i += 2) { minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minZ = Math.min(minZ, p[i + 1]); maxZ = Math.max(maxZ, p[i + 1]); }
                bGrid.add({ p, minX, minZ, maxX, maxZ }, minX, minZ, maxX, maxZ);
            }
        }
    }
    const inBuilding = (x, z) => {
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
    };

    const kerbRuns = [], walks = [], plazas = [];
    for (const ch of myChains) {
        for (const side of [1, -1]) {
            const line = offsetLine(ch.pts, (p) => p.hw, side, STEP);
            const cut = line.map((p) => {
                if (inBG(p.x, p.z) || builtUp(p.x, p.z) < KERB_MIN) return 'x';
                if (onOtherRoad(p.x, p.z, ch.ids, -0.05) > 0) return 'j';
                if (nearBridge(p.x, p.z)) return 'x';
                if (inMouth(p.x, p.z, p.ox, p.oz)) return 'd';
                if (inBuilding(p.x + p.ox * 0.3, p.z + p.oz * 0.3)) return 'x';
                return '';
            });
            kerbRunsOf(line, cut, side, Math.round(CORNER_R / STEP), kerbRuns);
            // the walk behind it: a sidewalk behind the tree lawn, or the whole way to the shop fronts
            let walk = [], plaza = [];
            const flushW = () => { if (walk.length >= 3) walks.push(walk); walk = []; };
            const flushP = () => { if (plaza.length >= 4) plazas.push(plaza); plaza = []; };
            for (let k = 0; k < line.length; k += 2) {
                const p = line[k];
                if (cut[k] === 'j' || cut[k] === 'x' || builtUp(p.x, p.z) < WALK_MIN) { flushW(); flushP(); continue; }
                const bx2 = p.x + p.ox * KERB_W, bz2 = p.z + p.oz * KERB_W;
                let front = 0;
                for (let d = 0.5; d <= PLAZA_MAX; d += 0.5) {
                    if (inBuilding(bx2 + p.ox * d, bz2 + p.oz * d)) { front = d; break; }
                    if (onOtherRoad(bx2 + p.ox * d, bz2 + p.oz * d, ch.ids, 0.3) > 0) break;
                }
                if (front && cut[k] !== 'd') {
                    flushW();
                    plaza.push({ x: bx2, z: bz2, d: Math.max(PLAZA_MIN * 0.5, front - 0.3), ox: p.ox, oz: p.oz });
                    continue;
                }
                flushP();
                const wx = p.x + p.ox * WALK_GAP, wz = p.z + p.oz * WALK_GAP;
                if (osmWalkNear.has(nearKey(wx, wz)) || inBuilding(wx, wz) || onOtherRoad(wx, wz, ch.ids, 1.0) > 0) { flushW(); continue; }
                walk.push([wx, wz]);
            }
            flushW(); flushP();
        }
    }
    for (const w of walkByBlock.get(bk) || []) walks.push(w);
    const { curbs, corners } = joinKerbs(kerbRuns, onOtherRoad, 0.05);
    tot.corners += corners;

    // into chunks: kerbs split every SPLIT m (curbFlags bit 1: the start carries on, bit 2: the end)
    const chunks = {};
    const chunkOf = (x, z) => { const k = Math.floor(x / CHUNK) + '_' + Math.floor(z / CHUNK); return chunks[k] || (chunks[k] = { curbs: [], curbFlags: [], walks: [], plazas: [] }); };
    const flat = (l) => l.flatMap(([x, z]) => [dm(x), dm(z)]);
    for (const c of curbs) {
        tot.kerbKm += lenOf(c) / 1000;
        let start = 0, acc = 0;
        for (let i = 1; i < c.length; i++) {
            acc += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
            if (acc < SPLIT && i < c.length - 1) continue;
            const piece = c.slice(start, i + 1), ch = chunkOf(piece[0][0], piece[0][1]);
            ch.curbs.push(flat(piece));
            ch.curbFlags.push((start > 0 ? 1 : 0) | (i < c.length - 1 ? 2 : 0));
            start = i; acc = 0;
        }
    }
    for (const w of walks) {
        const s = simplify(w, 0.05);
        tot.walkKm += lenOf(s) / 1000;
        chunkOf(s[0][0], s[0][1]).walks.push(flat(s));
    }
    for (const s of plazas) {
        // street on the right: the outward normal is the left normal (-dz, dx) of the strip's direction
        const a = s[0], b = s[s.length - 1];
        if (-(b.z - a.z) * a.ox + (b.x - a.x) * a.oz < 0) s.reverse();
        tot.plazaKm += lenOf(s.map((p) => [p.x, p.z])) / 1000;
        chunkOf(s[0].x, s[0].z).plazas.push(s.flatMap((p) => [dm(p.x), dm(p.z), dm(p.d)]));
    }
    for (const c of Object.values(chunks)) if (c.curbFlags.every((f) => !f)) delete c.curbFlags;
    const nc = Object.keys(chunks).length;
    if (!nc) continue;
    fs.writeFileSync(path.join(OUT, bk + '.json'), JSON.stringify({ chunks }));
    index[bk] = nc;
    log(bk, myChains.length, 'chains,', nc, 'chunks');
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, block: BLOCK, chunk: CHUNK, blocks: index }));
log(`${Object.keys(index).length} blocks: kerbs ${tot.kerbKm.toFixed(0)} km (${tot.corners} corners), sidewalks ${tot.walkKm.toFixed(0)} km, Main Street ${tot.plazaKm.toFixed(0)} km`);
