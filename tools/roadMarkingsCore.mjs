/**
 * tools/roadMarkingsCore.mjs
 *
 * US road markings from OSM ways, shared by tools/buildRoadMarkings.mjs (Bowling Green) and
 * tools/ohio/buildOhioRoadMarkings.mjs (the rest of Ohio):
 *   - two-way roads: a double solid yellow centre line; a centre turn lane (an odd lane count, or lanes:both_ways)
 *     gets solid + dashed yellow on each side of it
 *   - lanes going the same way: white dashes (3 m on, 9 m off); one-way streets have no yellow
 *   - motorways, trunk roads and the ramps: solid edge lines (yellow on the left of a one-way carriageway)
 *   - residential, unclassified and service streets: nothing, as in town
 *   - stop bars at stop signs and on the approaches to traffic lights
 * Lines stop short of every junction by the half-width of the crossing road. Lane width is 3.5 m (OSM2World's)
 * unless the way has a width tag. Ways on bridges or ramps are flagged so the game sets them on the deck.
 *
 * bakeMarkings({ ways: [{ id, tags, refs }], pos: (ref) => [x, z] | undefined, control: Map(ref -> tags), keep })
 *   -> { lines: [[kind, elevated, x0, z0, x1, z1, ...]] (decimetres), stretches, bars }
 * Every way touching a node must be in `ways` for its junction to be seen; `keep(x, z)` (optional) picks the stretches
 * (by their first node) and stop bars (by their node) to paint, so blocks baked apart don't paint the same twice.
 * Kinds: 0 white solid, 1 white dashed, 2 yellow solid, 3 yellow dashed, 4 stop bar.
 */

const LANE_W = 3.5;
const LINE_GAP = 0.11;            // each line of a double yellow sits this far off the boundary
const EDGE_IN = 0.3;              // edge lines this far in from the edge of the asphalt
const MARKED = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link']);
export const DRIVABLE = new Set([...MARKED, 'residential', 'unclassified', 'living_street', 'service']);
const EDGED = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);
const K = { WHITE: 0, WHITE_DASH: 1, YELLOW: 2, YELLOW_DASH: 3, STOP: 4 };
const num = (v) => { const f = parseFloat(v); return Number.isFinite(f) ? f : null; };

/** The control a node's tags put there (a stop sign or signals), or null. */
export function controlOf(t) {
    if (t.highway !== 'stop' && t.highway !== 'traffic_signals') return null;
    return { kind: t.highway === 'stop' ? 'stop' : 'signals', dir: t.direction === 'forward' || t.direction === 'backward' ? t.direction : null };
}

export function bakeMarkings({ ways: raw, pos, control, keep = () => true }) {
    // ---- the roads ----
    const ways = [];
    for (const { id, tags: t, refs: r0 } of raw) {
        if (!DRIVABLE.has(t.highway) || t.area === 'yes' || t.tunnel === 'yes' || t.tunnel === 'building_passage') continue;
        const refs = r0.filter((r) => pos(r));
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
        ways.push({ layer, prio: prioOf(t.highway),
            id, hw: t.highway, refs, oneway, lanes: fwd + back + centre, fwd, back, centre,
            laneW: width / Math.max(1, fwd + back + centre), width,
            marked: MARKED.has(t.highway),
            elevated: t.bridge === 'yes' || layer > 0 || /_link$/.test(t.highway) || t.highway === 'motorway'
        });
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
        const [ax, az] = pos(w.refs[i]), [bx, bz] = pos(w.refs[j]);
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

    /**
     * The roads whose pavement the lines of w's stretch ending at junction node r may run onto: the more important roads
     * at r, and those one way further on (same level) — a ramp that joins at a shallow angle, or leaves from the middle
     * of a street, runs along that street's lanes for a while, and its lines must start only where it has left it.
     */
    function overRoads(r, w) {
        const out = new Set(), seen = new Set([r]);
        let front = [r];
        for (let depth = 0; depth < 2; depth++) {
            const next = [];
            for (const n of front) for (const { w: o } of waysAt.get(n) || []) {
                if (o === w || o.hw === 'service') continue;
                if (depth > 0 && o.layer !== w.layer) continue;
                if (o.prio > w.prio) out.add(o);
                for (const e of [o.refs[0], o.refs[o.refs.length - 1]]) if (!seen.has(e)) { seen.add(e); next.push(e); }
            }
            front = next;
        }
        return [...out].map((o) => ({ half: o.width / 2 + 0.15, pts: o.refs.map((q) => pos(q)) }));
    }
    /** How far from the start of line pts it stays on one of the roads `over` (contiguously), up to 150 m. */
    function onOthers(pts, over) {
        if (!over.length) return 0;
        const inside = ([x, z]) => over.some((o) => {
            for (let k = 1; k < o.pts.length; k++) if (pointSegDist(x, z, o.pts[k - 1], o.pts[k]) < o.half) return true;
            return false;
        });
        const L = Math.min(lengthOf(pts), 150);
        let d = 0;
        for (const [x, z] of densify(pts, 0.5)) {
            if (!inside([x, z])) break;
            if (d > L) break;
            d += 0.5;
        }
        return d;
    }

    const lines = [];
    const dm = (v) => Math.round(v * 10);
    let clipA = [], clipB = [];
    function emit(kind, elevated, pts) {
        if (pts.length < 2 || lengthOf(pts) < 0.5) return;
        if (kind !== K.STOP && (clipA.length || clipB.length)) {
            const L = lengthOf(pts);
            const a = onOthers(pts, clipA), b = onOthers(pts.slice().reverse(), clipB);
            if (L - a - b < 1) return;
            if (a || b) pts = cut(pts, a, L - b);
        }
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
            const pts = w.refs.slice(start, i + 1).map((r) => pos(r));
            if (keep(pts[0][0], pts[0][1])) {
                const len = lengthOf(pts);
                const a = isJunction(w.refs[start]) ? setback(w.refs[start], w, start, 1) : 0;
                const b = isJunction(w.refs[i]) ? setback(w.refs[i], w, i, -1) : 0;
                if (len - a - b > 2) {
                    // (at a way's own ends too: a ramp that runs on into a street of another class)
                    clipA = isJunction(w.refs[start]) || start === 0 ? overRoads(w.refs[start], w) : [];
                    clipB = isJunction(w.refs[i]) || i === w.refs.length - 1 ? overRoads(w.refs[i], w) : [];
                    paint(w, cut(pts, a, len - b)); stretches++;
                    clipA = clipB = [];
                }
            }
            start = i;
        }
    }

    // ---- stop bars ----
    let bars = 0;
    /** A bar across the lanes coming into node index i of w from the side s (-1: travelling with the way, +1: against it). */
    function stopBar(w, i, s, back) {
        const [dx, dz] = dirAt(w, i, s);                           // pointing back along the approach
        const [x, z] = pos(w.refs[i]);
        const cx = x + dx * back, cz = z + dz * back;
        const rx = dz, rz = -dx;                                   // the approaching driver's right ((dx, dz) points back the way they came)
        const W = w.lanes * w.laneW;
        // the approaching lanes: all of a one-way, else the half on the driver's right (+ the side away from the centre line)
        const from = w.oneway ? -W / 2 : 0, to = W / 2 - 0.2;
        const p0 = [cx + rx * from, cz + rz * from], p1 = [cx + rx * to, cz + rz * to];
        emit(K.STOP, w.elevated, [p0, p1]);
        bars++;
    }
    const rank = (hw) => ['service', 'living_street', 'residential', 'unclassified', 'tertiary_link', 'tertiary', 'secondary_link', 'secondary', 'primary_link', 'primary', 'trunk_link', 'trunk', 'motorway_link', 'motorway'].indexOf(hw);
    for (const [r, c] of control) {
        const at = waysAt.get(r);
        if (!at) continue;
        const p = pos(r);
        if (!p || !keep(p[0], p[1])) continue;
        if (isJunction(r)) {
            // at the junction node itself: every approach of the lesser roads for a stop sign, every approach for signals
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
    return { lines, stretches, bars };
}

/** How much a road's lines give way: links below every road they join, then by class. */
function prioOf(hw) {
    if (/_link$/.test(hw)) return 0.5;
    return { motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2 }[hw] || 1;
}
function pointSegDist(px, pz, [ax, az], [bx, bz]) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    return Math.hypot(px - ax - dx * t, pz - az - dz * t);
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
