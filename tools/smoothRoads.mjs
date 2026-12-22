/**
 * tools/smoothRoads.mjs
 *
 * Mapped roads are polylines: a motorway ramp's curve is a handful of nodes with straight runs between them, a
 * roundabout a polygon of 8-12, and OSM2World (and every bake after it) draws exactly that, kinks and all. This puts
 * nodes along a curve between the existing ones (a centripetal Catmull-Rom spline through them, its ends carried on
 * through the road it joins where that road continues the line), every SPACING metres, on the roads where it shows:
 * motorways, trunks, the links, roundabouts and the roads into them. Existing nodes never move (junctions stay joined); straight runs and
 * bridges / tunnels are left alone; a segment already shorter than the spacing gets nothing, so a second run adds
 * (almost) nothing.
 *
 *   smoothOsmText(text) -> { text, ways, nodes }
 *   node tools/smoothRoads.mjs <map.osm>          (in place; tools/exportBg.mjs runs it after widening)
 */
import fs from 'fs';
import { fileURLToPath } from 'url';

export const SMOOTH = {
    SPACING: { motorway: 8, trunk: 8, link: 3, roundabout: 2.5 },
    MIN_TURN: 2 * Math.PI / 180,   // a corner gentler than this at both ends of a segment: left straight
    CONTINUE: 60 * Math.PI / 180,  // the next road carries the curve on if it turns less than this
    MAX_TURN: 60 * Math.PI / 180,  // a node turning more than this is a corner (a ramp meeting a street): kept sharp
    ID0: 9_100_000_000_000         // new node ids from here (far past OSM's)
};

const LINKS = new Set(['motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', ...LINKS]);

/** Which spacing a way gets (null: not smoothed). */
export function smoothKind(tags) {
    if (!tags.highway || !ROADS.has(tags.highway)) return null;
    if ((tags.bridge && tags.bridge !== 'no') || (tags.tunnel && tags.tunnel !== 'no')) return null;
    if (tags.junction === 'roundabout' || tags.junction === 'circular') return 'roundabout';
    if (tags.highway === 'motorway' || tags.highway === 'trunk') return tags.highway;
    if (LINKS.has(tags.highway)) return 'link';
    return null;
}

/** A point on the centripetal Catmull-Rom segment p1 -> p2 (controls p0, p3), t in 0..1. Points are [x, z]. */
export function catmullRom(p0, p1, p2, p3, t) {
    const d = (a, b) => Math.max(1e-6, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const u = t1 + (t2 - t1) * t;
    const lerp = (a, b, ta, tb) => { const k = (u - ta) / (tb - ta); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };
    const A1 = lerp(p0, p1, t0, t1), A2 = lerp(p1, p2, t1, t2), A3 = lerp(p2, p3, t2, t3);
    const B1 = lerp(A1, A2, t0, t2), B2 = lerp(A2, A3, t1, t3);
    return lerp(B1, B2, t1, t2);
}

const turn = (a, b, c) => {
    const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
    return Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
};

/**
 * Smooths polylines given as arrays of node ids. `pos(id)` -> [x, z] in metres; `more(id, fromId)` -> the id of the
 * node a road through `id` continues on to, beyond `fromId`'s way (or null). Returns, per way, the new id list with
 * inserted points as { x, z } objects in place.
 */
export function smoothLine(ids, pos, spacing, more = () => null) {
    const closed = ids.length > 3 && ids[0] === ids[ids.length - 1];
    const n = ids.length;
    const P = ids.map(pos);
    const at = (i) => {
        if (i >= 0 && i < n) return P[i];
        if (closed) return P[i < 0 ? n - 1 + i : i - n + 1];
        // past an end: the road it continues into, else the mirror of the last segment
        const end = i < 0 ? 0 : n - 1, inner = i < 0 ? 1 : n - 2;
        const nx = more(ids[end], ids[inner]);
        if (nx !== null && nx !== undefined) {
            const q = pos(nx);
            if (q && turn(P[inner], P[end], q) < SMOOTH.CONTINUE) return q;
        }
        return [2 * P[end][0] - P[inner][0], 2 * P[end][1] - P[inner][1]];
    };
    const out = [ids[0]];
    for (let i = 0; i + 1 < n; i++) {
        const p1 = P[i], p2 = P[i + 1];
        let p0 = at(i - 1), p3 = at(i + 2);
        // (into a sharp corner straight: the curve stays on its side, it doesn't swing out round it)
        if (turn(p0, p1, p2) > SMOOTH.MAX_TURN) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
        if (turn(p1, p2, p3) > SMOOTH.MAX_TURN) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
        const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const k = Math.round(L / spacing);   // (round: a re-run, its segments all near the spacing, adds nothing)
        if (k > 1 && (turn(p0, p1, p2) > SMOOTH.MIN_TURN || turn(p1, p2, p3) > SMOOTH.MIN_TURN)) {
            for (let j = 1; j < k; j++) { const q = catmullRom(p0, p1, p2, p3, j / k); out.push({ x: q[0], z: q[1] }); }
        }
        out.push(ids[i + 1]);
    }
    return out;
}

const attr = (s, k) => { const m = new RegExp(`\\b${k}="([^"]*)"`).exec(s); return m ? m[1] : null; };

/** Smooths the roads of an .osm document (text). */
export function smoothOsmText(text) {
    const nodes = new Map();
    for (const m of text.matchAll(/<node\b[^>]*>/g)) {
        const id = attr(m[0], 'id'), lat = attr(m[0], 'lat'), lon = attr(m[0], 'lon');
        if (id && lat && lon) nodes.set(id, [parseFloat(lat), parseFloat(lon)]);
    }
    let lat0 = 0;
    for (const v of nodes.values()) { lat0 = v[0]; break; }
    const M = 111320, kx = M * Math.cos(lat0 * Math.PI / 180);
    const pos = (id) => { const v = nodes.get(id); return v ? [v[1] * kx, -v[0] * M] : null; };

    // every road way (for carrying a curve on), and the ones smoothed
    const ways = [];
    const byNode = new Map();
    const wayRe = /<way\b[^>]*>[\s\S]*?<\/way>/g;
    for (const m of text.matchAll(wayRe)) {
        const body = m[0];
        const tags = {};
        for (const t of body.matchAll(/<tag k="([^"]*)" v="([^"]*)"\s*\/>/g)) tags[t[1]] = t[2];
        if (!tags.highway || !ROADS.has(tags.highway)) continue;
        const refs = [...body.matchAll(/<nd ref="(\d+)"\s*\/>/g)].map((r) => r[1]).filter((id) => nodes.has(id));
        if (refs.length < 2) continue;
        const w = { index: m.index, body, refs, kind: smoothKind(tags), noSmooth: (tags.bridge && tags.bridge !== 'no') || (tags.tunnel && tags.tunnel !== 'no') };
        ways.push(w);
        for (const id of refs) { let l = byNode.get(id); if (!l) byNode.set(id, (l = [])); l.push(w); }
    }
    // the next node beyond `id` on the straightest other road through it
    const more = (self) => (id, fromId) => {
        const a = pos(fromId), b = pos(id);
        let best = null, bestTurn = SMOOTH.CONTINUE;
        for (const w of byNode.get(id) || []) {
            if (w === self) continue;
            const i = w.refs.indexOf(id);
            for (const j of [i - 1, i + 1]) {
                if (j < 0 || j >= w.refs.length) continue;
                const t = turn(a, b, pos(w.refs[j]));
                if (t < bestTurn) { bestTurn = t; best = w.refs[j]; }
            }
        }
        return best;
    };

    // the roads into and out of a roundabout too (their flares into the ring)
    const ringNodes = new Set();
    for (const w of ways) if (w.kind === 'roundabout') for (const id of w.refs) ringNodes.add(id);
    for (const w of ways) if (!w.kind && !w.noSmooth && w.refs.some((id) => ringNodes.has(id))) w.kind = 'link';

    let next = SMOOTH.ID0, added = 0, smoothed = 0;
    const newNodes = [];
    const edits = [];
    for (const w of ways) {
        if (!w.kind) continue;
        const line = smoothLine(w.refs, pos, SMOOTH.SPACING[w.kind], more(w));
        if (line.length === w.refs.length) continue;
        const ids = line.map((p) => {
            if (typeof p === 'string') return p;
            const id = String(next++);
            newNodes.push(`  <node id="${id}" lat="${(-p.z / M).toFixed(7)}" lon="${(p.x / kx).toFixed(7)}" version="1"/>\n`);
            added++;
            return id;
        });
        // the way's <nd> list replaced (its tags and the rest as they were)
        const firstNd = w.body.indexOf('<nd ');
        const lastNd = w.body.lastIndexOf('<nd ');
        const lastEnd = w.body.indexOf('>', lastNd) + 1;
        const indent = (/\n([ \t]*)<nd /.exec(w.body) || [null, '    '])[1];
        const nds = ids.map((id, i) => `${i ? indent : ''}<nd ref="${id}"/>`).join('\n');
        edits.push({ at: w.index + firstNd, end: w.index + lastEnd, text: nds });
        smoothed++;
    }
    // apply back to front, then the new nodes before the first way
    let out = text;
    for (const e of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.text + out.slice(e.end);
    const firstWay = out.search(/\n[ \t]*<way\b/);
    if (newNodes.length) out = out.slice(0, firstWay + 1) + newNodes.join('') + out.slice(firstWay + 1);
    return { text: out, ways: smoothed, nodes: added };
}

export function smoothOsmFile(file) {
    const r = smoothOsmText(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, r.text);
    return r;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const f = process.argv[2];
    if (!f) { console.error('usage: node tools/smoothRoads.mjs <map.osm>'); process.exit(1); }
    const r = smoothOsmFile(f);
    console.log(`smoothed ${r.ways} ways, ${r.nodes} nodes added`);
}
