/**
 * tools/sidewalkLines.mjs
 *
 * Line geometry shared by the kerb / sidewalk bakes (tools/buildSidewalks.mjs for Bowling Green,
 * tools/ohio/buildOhioSidewalks.mjs for the rest of Ohio): a bucket grid, offset lines, Douglas-Peucker, and the
 * rounded corners that join kerb runs into long lines with the street on their right.
 */

export class Grid {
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

export function segDist(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

/** The polyline P ([{ x, z, ... }]) offset by `off(p)` (+ left), resampled every `step`, with outward normals. */
export function offsetLine(P, off, side, step) {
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
    const res = [];
    for (let i = 0; i + 1 < out.length; i++) {
        const a = out[i], b = out[i + 1];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        const n = Math.max(1, Math.ceil(L / step));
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
export function simplify(pts, tol) {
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

/**
 * Splits an offset kerb line into runs of kept points (`cut[i]` '' keeps; 'j' = in a junction, whose ends are pulled
 * back `pull` points for the rounded corner) and pushes them onto `kerbRuns` as { run: { pts, ends }, side }.
 */
export function kerbRunsOf(line, cut, side, pull, kerbRuns) {
    let i = 0;
    while (i < line.length) {
        if (cut[i]) { i++; continue; }
        let j = i;
        while (j + 1 < line.length && !cut[j + 1]) j++;
        let a = i, b = j;
        const startJ = i > 0 && cut[i - 1] === 'j', endJ = j + 1 < line.length && cut[j + 1] === 'j';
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
}

/**
 * Rounded corners: an end pulled back from a junction meets the end of the kerb round the corner (a quadratic with
 * its control point at the corner, unless it cuts across a street: `onOtherRoad(x, z, null, margin)` > 0). Then each
 * run is joined with its corners into long lines, street on the right, simplified: returns [[[x, z], ...], ...].
 */
export function joinKerbs(kerbRuns, onOtherRoad, tol = 0.04) {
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

    const curbs = [];
    // lines run with the street on their right: a kerb offset to the left of the chain (side 1) already has it
    // there, the right-hand kerbs are reversed
    for (const { run, side } of kerbRuns) run.rev = side === -1;
    const link = new Map();   // end -> { fillet, other }
    for (const fl of fillets) { link.set(fl.e, { fl, other: fl.f }); link.set(fl.f, { fl, other: fl.e }); }
    const done = new Set();
    const startOf = (run) => {
        // walk backwards to a run whose start (street-on-right order) is free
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
        const s = simplify(line, tol);
        if (s.length >= 2) curbs.push(s);
    }
    return { curbs, corners: fillets.length };
}
