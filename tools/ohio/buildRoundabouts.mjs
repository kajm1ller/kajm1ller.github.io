/**
 * tools/ohio/buildRoundabouts.mjs
 *
 * Every roundabout in Ohio (BG's too) from the Geofabrik Ohio .osm.pbf, for js/game/roundabouts.js: the ring
 * (junction=roundabout / circular ways joined by shared nodes into one ring), its centre and radius (to the ring road's
 * centre line), the ring road's half width, and the roads into / out of it (legs): where each joins the ring, the way it
 * leaves, entering / leaving / both, its half width, and whether an entry and an exit next to each other make a divided
 * approach (a splitter island between them).
 *
 *   node --max-old-space-size=8000 tools/ohio/buildRoundabouts.mjs     (~3 min) -> mapohio/roundabouts.json
 *
 * Row: [x, z, r, half, inBG, legs] (decimetres for x / z / r / half), leg: [angle (mrad round the centre, atan2(dz, dx)),
 * dirAngle (mrad, the leg's way out from the ring), kind (1 in, 2 out, 3 both), half (dm), pair (index of the leg it
 * makes a divided approach with, or -1)].
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, 'mapohio/roundabouts.json');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // = mapLoader.js ANOTHERMAPO_CONFIG.MAP_OFFSET
const BG = { minX: -9984, maxX: 6016, minZ: -9088, maxZ: 7552 };
const ROADS = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|(motorway|trunk|primary|secondary|tertiary)_link)$/;

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const isRing = (t) => t && t.highway && ROADS.test(t.highway) && (t.junction === 'roundabout' || t.junction === 'circular');

const file = fs.readFileSync(PBF);

// 1. the ring ways
const rings = [];
const ringNodes = new Set();
scanPbf(file, { way(id, refs, t) { if (!isRing(t)) return; rings.push({ id, refs: refs.slice(), t }); for (const r of refs) ringNodes.add(r); } });
log(rings.length, 'roundabout ways,', ringNodes.size, 'nodes');

// 2. roads touching them
const legsWays = [];
const need = new Set(ringNodes);
scanPbf(file, {
    way(id, refs, t) {
        if (!t.highway || !ROADS.test(t.highway) || isRing(t)) return;
        let hit = false;
        for (const r of refs) if (ringNodes.has(r)) { hit = true; break; }
        if (!hit) return;
        legsWays.push({ id, refs: refs.slice(), t });
        for (const r of refs) need.add(r);
    }
});
log(legsWays.length, 'roads into them');

// 3. where those nodes are
const P = new Map();
scanPbf(file, { node(id, la, lo) { if (need.has(id)) P.set(id, [projX(lo), projZ(la)]); } });
log(P.size, 'nodes placed');

// rings: ways joined by shared nodes (union-find on way index)
const parent = rings.map((_, i) => i);
const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
const byNode = new Map();
rings.forEach((w, i) => { for (const r of w.refs) { const j = byNode.get(r); if (j === undefined) byNode.set(r, i); else parent[find(i)] = find(j); } });
const groups = new Map();
rings.forEach((w, i) => { const g = find(i); let l = groups.get(g); if (!l) groups.set(g, (l = [])); l.push(w); });

const out = [];
let skipped = 0;
for (const ways of groups.values()) {
    const ids = new Set();
    for (const w of ways) for (const r of w.refs) if (P.has(r)) ids.add(r);
    if (ids.size < 4) { skipped++; continue; }
    // centre: the mean of the ring's points (they're spread round it about evenly); radius: their mean distance
    let cx = 0, cz = 0;
    for (const id of ids) { const p = P.get(id); cx += p[0]; cz += p[1]; }
    cx /= ids.size; cz /= ids.size;
    let r = 0, rMin = Infinity, rMax = 0;
    for (const id of ids) { const p = P.get(id); const d = Math.hypot(p[0] - cx, p[1] - cz); r += d; rMin = Math.min(rMin, d); rMax = Math.max(rMax, d); }
    r /= ids.size;
    // (not a ring: a one-way loop half mapped, or an oval far from round)
    if (r < 5 || r > 90 || rMax - rMin > Math.max(6, r * 0.45)) { skipped++; continue; }
    const half = Math.max(...ways.map((w) => usRoadWidth(w.t) || 7)) / 2;
    const legs = [];
    for (const lw of legsWays) {
        const refs = lw.refs;
        const ow = lw.t.oneway === '-1' ? -1 : ['yes', '1', 'true'].includes(lw.t.oneway) || lw.t.highway === 'motorway' || (lw.t.highway.endsWith('_link') && lw.t.oneway !== 'no') ? 1 : 0;
        for (let i = 0; i < refs.length; i++) {
            if (!ids.has(refs[i]) || !P.has(refs[i])) continue;
            // the way away from the ring, either side of this node (not along it: those are the ring's own neighbours)
            for (const s of [-1, 1]) {
                const j = i + s;
                if (j < 0 || j >= refs.length || ids.has(refs[j]) || !P.has(refs[j])) continue;
                const a = P.get(refs[i]);
                // the direction ~15 m out (a mapped flare's first few metres bend)
                let k = j, q = P.get(refs[j]);
                while (Math.hypot(q[0] - a[0], q[1] - a[1]) < 15 && k + s >= 0 && k + s < refs.length && P.has(refs[k + s])) { k += s; q = P.get(refs[k]); }
                // into the ring when the way runs towards it
                const toward = s === -1 ? 1 : -1;   // (travel along the way's order from refs[j] to refs[i])
                const kind = ow === 0 ? 3 : (ow === toward ? 1 : 2);
                legs.push({ ang: Math.atan2(a[1] - cz, a[0] - cx), dir: Math.atan2(q[1] - a[1], q[0] - a[0]), kind, half: (usRoadWidth(lw.t) || 7) / 2, pair: -1 });
            }
        }
    }
    // a one-way entry and exit side by side: one divided approach
    // (nearest pairs first: an entry between two exits goes with the closer)
    const cand = [];
    for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) {
        const A = legs[i], B = legs[j];
        if (A.kind === 3 || B.kind === 3 || A.kind === B.kind) continue;
        let d = Math.abs(A.ang - B.ang); if (d > Math.PI) d = 2 * Math.PI - d;
        if (d * r < 16) cand.push([d, i, j]);
    }
    for (const [, i, j] of cand.sort((a, b) => a[0] - b[0])) if (legs[i].pair < 0 && legs[j].pair < 0) { legs[i].pair = j; legs[j].pair = i; }
    const inBG = cx > BG.minX && cx < BG.maxX && cz > BG.minZ && cz < BG.maxZ ? 1 : 0;
    out.push([Math.round(cx * 10), Math.round(cz * 10), Math.round(r * 10), Math.round(half * 10), inBG,
        legs.map((l) => [Math.round(l.ang * 1000), Math.round(l.dir * 1000), l.kind, Math.round(l.half * 10), l.pair])]);
}
fs.writeFileSync(OUT, JSON.stringify({ version: 1, roundabouts: out }));
log(out.length, 'roundabouts written,', skipped, 'skipped;', out.filter((o) => o[4]).length, 'in BG ->', path.relative(ROOT, OUT));
