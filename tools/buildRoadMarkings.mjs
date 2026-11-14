/**
 * tools/buildRoadMarkings.mjs
 *
 * Bakes the town's road markings, US style, from the OSM extract /mapfinal was exported from
 * (newmap2/OSM2World-latest-bin/map.osm). OSM2World painted every road as white dashed lanes (European, and with
 * no yellow anywhere, so every street read as one-way); the game drops those (mapLoader.js) and draws these instead
 * (js/game/roadMarkings.js):
 *   - two-way roads: a double solid yellow centre line; a centre turn lane (an odd lane count, or lanes:both_ways)
 *     gets solid + dashed yellow on each side of it
 *   - lanes going the same way: white dashes (3 m on, 9 m off); one-way streets have no yellow
 *   - motorways, trunk roads and the ramps: solid edge lines (yellow on the left of a one-way carriageway)
 *   - residential, unclassified and service streets: nothing, as in town
 *   - stop bars at stop signs and on the approaches to traffic lights
 * Lines stop short of every junction by the half-width of the crossing road. Lane width is 3.5 m (OSM2World's)
 * unless the way has a width tag. Ways on bridges or ramps are flagged so the game sets them on the deck.
 *
 * Usage: node tools/buildRoadMarkings.mjs  ->  js/game/data/roadMarkings.json
 *   { lines: [[kind, elevated, x0, z0, x1, z1, ...], ...] } in decimetres; kind 0 white solid, 1 white dashed,
 *   2 yellow solid, 3 yellow dashed, 4 stop bar
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OSM_FILE = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const OUT_FILE = path.join(ROOT, 'js/game/data/roadMarkings.json');
const MAP_OFFSET = { x: -2324.73, z: -748.02 };   // = ANOTHERMAPO_CONFIG.MAP_OFFSET in mapLoader.js (as buildStreetMap.mjs)

const LANE_W = 3.5;
const LINE_GAP = 0.11;            // each line of a double yellow sits this far off the boundary
const EDGE_IN = 0.3;              // edge lines this far in from the edge of the asphalt
const MARKED = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link']);
const DRIVABLE = new Set([...MARKED, 'residential', 'unclassified', 'living_street', 'service']);
const EDGED = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);
const K = { WHITE: 0, WHITE_DASH: 1, YELLOW: 2, YELLOW_DASH: 3, STOP: 4 };

const osm = fs.readFileSync(OSM_FILE, 'utf8');
const bm = /<bounds minlat="([-\d.]+)" minlon="([-\d.]+)" maxlat="([-\d.]+)" maxlon="([-\d.]+)"/.exec(osm);
const LAT0 = (parseFloat(bm[1]) + parseFloat(bm[3])) / 2;
const LON0 = (parseFloat(bm[2]) + parseFloat(bm[4])) / 2;
const R = 6378137, D2R = Math.PI / 180, KM = R * Math.cos(LAT0 * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(LAT0);
const project = (lat, lon) => [(lon - LON0) * D2R * KM + MAP_OFFSET.x, -(mercY(lat) - Y0) * KM + MAP_OFFSET.z];

function parseTags(body) {
    const tags = {};
    const re = /<tag k="([^"]*)" v="([^"]*)"\s*\/>/g;
    let m;
    while (body && (m = re.exec(body))) tags[m[1]] = m[2];
    return tags;
}

// ---- nodes (positions, and the stop signs / signals among them) ----
const nodes = new Map();
const control = new Map();     // node id -> { kind: 'stop' | 'signals', dir: 'forward' | 'backward' | null }
{
    const re = /<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"[^>]*?(\/>|>([\s\S]*?)<\/node>)/g;
    let m;
    while ((m = re.exec(osm))) {
        nodes.set(m[1], project(parseFloat(m[2]), parseFloat(m[3])));
        if (m[4]) {
            const t = parseTags(m[4]);
            if (t.highway === 'stop' || t.highway === 'traffic_signals') {
                control.set(m[1], { kind: t.highway === 'stop' ? 'stop' : 'signals', dir: t.direction === 'forward' || t.direction === 'backward' ? t.direction : null });
            }
        }
    }
}

// ---- the roads ----
const num = (v) => { const f = parseFloat(v); return Number.isFinite(f) ? f : null; };
const ways = [];
{
    const re = /<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g;
    let m;
    while ((m = re.exec(osm))) {
        const t = parseTags(m[2]);
        if (!DRIVABLE.has(t.highway) || t.area === 'yes' || t.tunnel === 'yes' || t.tunnel === 'building_passage') continue;
        const refs = [...m[2].matchAll(/<nd ref="(\d+)"\/>/g)].map((n) => n[1]).filter((r) => nodes.has(r));
        if (refs.length < 2) continue;
        const oneway = t.oneway === 'yes' || t.oneway === '1' || t.oneway === '-1' || t.highway === 'motorway' || t.junction === 'roundabout';
        if (t.oneway === '-1') refs.reverse();
        let lanes = num(t.lanes);
        if (!lanes || lanes < 1) lanes = oneway ? (t.highway === 'motorway' || t.highway === 'trunk' ? 2 : 1) : 2;
        lanes = Math.round(lanes);
        let fwd = num(t['lanes:forward']), back = num(t['lanes:backward']), centre = num(t['lanes:both_ways']) || 0;
        if (oneway) { fwd = lanes; back = 0; centre = 0; } else if (fwd === null || back === null) {
            if (fwd !== null) back = Math.max(0, lanes - fwd - centre);
            else if (back !== null) fwd = Math.max(0, lanes - back - centre);
            else {
                if (!centre && lanes >= 3 && lanes % 2 === 1) centre = 1;       // 3 or 5: a centre turn lane (E Wooster)
                fwd = back = Math.floor((lanes - centre) / 2);
                if (fwd + back + centre < lanes) fwd += lanes - (fwd + back + centre);
            }
        } else {
            centre = Math.max(centre, lanes - fwd - back);
        }
        const width = num(t.width) || lanes * LANE_W;
        const layer = num(t.layer) || 0;
        ways.push({
            id: m[1], hw: t.highway, refs, oneway, lanes: fwd + back + centre, fwd, back, centre,
            laneW: width / Math.max(1, fwd + back + centre), width,
            marked: MARKED.has(t.highway),
            elevated: t.bridge === 'yes' || layer > 0 || /_link$/.test(t.highway) || t.highway === 'motorway'
        });
    }
}

// How many way-ends / pass-throughs meet at each node: 3 or more is a junction
const incid = new Map();
const waysAt = new Map();
for (const w of ways) {
    w.refs.forEach((r, i) => {
        const k = i === 0 || i === w.refs.length - 1 ? 1 : 2;
        incid.set(r, (incid.get(r) || 0) + k);
        if (!waysAt.has(r)) waysAt.set(r, []);
        waysAt.get(r).push({ w, i });
    });
}
const isJunction = (r) => (incid.get(r) || 0) >= 3;

/** Unit direction of way `w` leaving node index i (towards i + s). */
function dirAt(w, i, s) {
    const j = Math.max(0, Math.min(w.refs.length - 1, i + s));
    const [ax, az] = nodes.get(w.refs[i]), [bx, bz] = nodes.get(w.refs[j]);
    const l = Math.hypot(bx - ax, bz - az) || 1;
    return [(bx - ax) / l, (bz - az) / l];
}

/** How far back from junction node r way w's lines stop: half the widest road crossing it there, plus a metre. */
function setback(r, w, i, s) {
    const [dx, dz] = dirAt(w, i, s);
    let half = 0;
    for (const { w: o, i: oi } of waysAt.get(r) || []) {
        if (o.hw === 'service' && o !== w && !o.marked) { half = Math.max(half, 2.5); continue; }   // a driveway: just its mouth
        for (const os of [1, -1]) {
            if (o === w && os === s) continue;
            if ((oi === 0 && os === -1) || (oi === o.refs.length - 1 && os === 1)) continue;
            const [ox, oz] = dirAt(o, oi, os);
            if (Math.abs(dx * ox + dz * oz) > 0.9) continue;            // carries straight on: not across our path
            half = Math.max(half, o.width / 2);
        }
    }
    return half ? half + 1.0 : 0;
}

// ---- polyline helpers ----
function cut(pts, a, b) {
    // the stretch of polyline pts between distances a and b along it
    const out = [];
    let d = 0;
    for (let k = 1; k < pts.length; k++) {
        const [x0, z0] = pts[k - 1], [x1, z1] = pts[k];
        const l = Math.hypot(x1 - x0, z1 - z0);
        if (d + l >= a && d <= b) {
            const t0 = Math.max(0, (a - d) / (l || 1)), t1 = Math.min(1, (b - d) / (l || 1));
            if (!out.length) out.push([x0 + (x1 - x0) * t0, z0 + (z1 - z0) * t0]);
            out.push([x0 + (x1 - x0) * t1, z0 + (z1 - z0) * t1]);
        }
        d += l;
    }
    return out;
}
const lengthOf = (pts) => { let d = 0; for (let k = 1; k < pts.length; k++) d += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return d; };
/** pts moved sideways by `off` (+ = right of the direction of travel), mitred at the corners. */
function offset(pts, off) {
    if (!off) return pts.map((p) => p.slice());
    const n = pts.length, out = [];
    for (let k = 0; k < n; k++) {
        const a = pts[Math.max(0, k - 1)], b = pts[k], c = pts[Math.min(n - 1, k + 1)];
        let n1x = 0, n1z = 0, n2x = 0, n2z = 0;
        if (k > 0) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; n1x = -(b[1] - a[1]) / l; n1z = (b[0] - a[0]) / l; }
        if (k < n - 1) { const l = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1; n2x = -(c[1] - b[1]) / l; n2z = (c[0] - b[0]) / l; }
        if (k === 0) { n1x = n2x; n1z = n2z; }
        if (k === n - 1) { n2x = n1x; n2z = n1z; }
        let mx = n1x + n2x, mz = n1z + n2z;
        const ml = Math.hypot(mx, mz) || 1;
        mx /= ml; mz /= ml;
        const scale = 1 / Math.max(0.5, mx * n1x + mz * n1z);   // mitre, capped
        // (-dz, dx) is the right of travel in this frame (x east, z south: heading north, it points east)
        out.push([b[0] + mx * off * scale, b[1] + mz * off * scale]);
    }
    return out;
}
/** Points every `step` m along pts (for lines that need sampling on bridges and ramps). */
function densify(pts, step) {
    const out = [pts[0]];
    for (let k = 1; k < pts.length; k++) {
        const [x0, z0] = pts[k - 1], [x1, z1] = pts[k];
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
        for (let q = 1; q <= n; q++) out.push([x0 + (x1 - x0) * q / n, z0 + (z1 - z0) * q / n]);
    }
    return out;
}

const lines = [];
const dm = (v) => Math.round(v * 10);
function emit(kind, elevated, pts) {
    if (pts.length < 2 || lengthOf(pts) < 0.5) return;
    const flat = [kind, elevated ? 1 : 0];
    for (const [x, z] of (elevated ? densify(pts, 4) : pts)) flat.push(dm(x), dm(z));
    lines.push(flat);
}

/** The lines along one stretch of road (junction to junction, already trimmed). */
function paint(w, pts) {
    const W = w.lanes * w.laneW, lw = w.laneW;
    const order = [...Array(w.back).fill('b'), ...Array(w.centre).fill('c'), ...Array(w.fwd).fill('f')];
    for (let i = 1; i < order.length; i++) {
        const x = -W / 2 + i * lw, L = order[i - 1], Rt = order[i];
        if (L === Rt && L !== 'c') emit(K.WHITE_DASH, w.elevated, offset(pts, x));
        else if (L === 'b' && Rt === 'f') { emit(K.YELLOW, w.elevated, offset(pts, x - LINE_GAP)); emit(K.YELLOW, w.elevated, offset(pts, x + LINE_GAP)); }
        else if (L === 'b' && Rt === 'c') { emit(K.YELLOW, w.elevated, offset(pts, x - LINE_GAP)); emit(K.YELLOW_DASH, w.elevated, offset(pts, x + LINE_GAP)); }
        else if (L === 'c' && Rt === 'f') { emit(K.YELLOW_DASH, w.elevated, offset(pts, x - LINE_GAP)); emit(K.YELLOW, w.elevated, offset(pts, x + LINE_GAP)); }
    }
    if (EDGED.has(w.hw)) {
        emit(K.WHITE, w.elevated, offset(pts, W / 2 - EDGE_IN));
        emit(w.oneway ? K.YELLOW : K.WHITE, w.elevated, offset(pts, -W / 2 + EDGE_IN));
    }
}

let stretches = 0;
for (const w of ways) {
    if (!w.marked) continue;
    // split at junctions, each stretch trimmed back from the junctions at its ends
    let start = 0;
    for (let i = 1; i < w.refs.length; i++) {
        if (i < w.refs.length - 1 && !isJunction(w.refs[i])) continue;
        const pts = w.refs.slice(start, i + 1).map((r) => nodes.get(r));
        const len = lengthOf(pts);
        const a = isJunction(w.refs[start]) ? setback(w.refs[start], w, start, 1) : 0;
        const b = isJunction(w.refs[i]) ? setback(w.refs[i], w, i, -1) : 0;
        if (len - a - b > 2) { paint(w, cut(pts, a, len - b)); stretches++; }
        start = i;
    }
}

// ---- stop bars ----
let bars = 0;
/** A bar across the lanes coming into node index i of w from the side s (-1: travelling with the way, +1: against it). */
function stopBar(w, i, s, back) {
    const [dx, dz] = dirAt(w, i, s);                           // pointing back along the approach
    const [x, z] = nodes.get(w.refs[i]);
    const cx = x + dx * back, cz = z + dz * back;
    const rx = dz, rz = -dx;                                   // the approaching driver's right ((dx, dz) points back the way they came)
    const W = w.lanes * w.laneW;
    // the approaching lanes: all of a one-way, else the half on the driver's right (+ the side away from the centre line)
    const from = w.oneway ? -W / 2 : 0, to = W / 2 - 0.2;
    const p0 = [cx + rx * from, cz + rz * from], p1 = [cx + rx * to, cz + rz * to];
    emit(K.STOP, w.elevated, [p0, p1]);
    bars++;
}
for (const [r, c] of control) {
    const at = waysAt.get(r);
    if (!at) continue;
    if (isJunction(r)) {
        // at the junction node itself: every approach of the lesser roads for a stop sign, every approach for signals
        const rank = (hw) => ['service', 'living_street', 'residential', 'unclassified', 'tertiary_link', 'tertiary', 'secondary_link', 'secondary', 'primary_link', 'primary', 'trunk_link', 'trunk', 'motorway_link', 'motorway'].indexOf(hw);
        const low = Math.min(...at.map(({ w }) => rank(w.hw)));
        for (const { w, i } of at) {
            if (w.hw === 'service') continue;
            if (c.kind === 'stop' && rank(w.hw) !== low) continue;
            for (const s of [-1, 1]) {
                if ((i === 0 && s === -1) || (i === w.refs.length - 1 && s === 1)) continue;
                if (w.oneway && s === 1) continue;                // no one comes the wrong way up a one-way
                stopBar(w, i, s, setback(r, w, i, s) + 0.25);       // (right where the centre line ends)
            }
        }
    } else {
        // before the junction: facing whichever way the tag says, else towards the nearer junction
        for (const { w, i } of at) {
            if (w.hw === 'service') continue;
            let s;
            if (c.dir) s = c.dir === 'forward' ? -1 : 1;
            else {
                let df = Infinity, db = Infinity;
                for (let k = i + 1; k < w.refs.length; k++) if (isJunction(w.refs[k])) { df = k - i; break; }
                for (let k = i - 1; k >= 0; k--) if (isJunction(w.refs[k])) { db = i - k; break; }
                s = df <= db ? -1 : 1;
            }
            if (w.oneway && s === 1) continue;
            stopBar(w, i, s, 0);
        }
    }
}

fs.writeFileSync(OUT_FILE, JSON.stringify({ lines }));
console.log(`${stretches} stretches of marked road, ${lines.length} lines (${bars} stop bars) -> ${path.relative(ROOT, OUT_FILE)} (${(fs.statSync(OUT_FILE).size / 1e6).toFixed(2)} MB)`);
