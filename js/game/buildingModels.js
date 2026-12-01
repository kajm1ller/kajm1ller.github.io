/**
 * js/game/buildingModels.js
 *
 * Hand-built buildings that realBuildings.js draws in place of its generic walls and roof, where a look in
 * buildingLooks.json says `model: '<name>'`. Each MODELS entry is (acc, b, kit): `acc` is the Acc the town is merged
 * into (keys as realBuildings' materials: wall styles such as 'brick_p' / 'concrete_p', 'trim', 'roof', 'awning',
 * 'glass', 'sign'), `b` the prepared building (ring clockwise in x/z, look in b.a) and `kit` = { y0, front, triangulate,
 * sign(text, over, quad) }. realBuildings still carves the old map building out and lays the parking lot.
 *
 *   mcdonalds    McDonald's, 1470 E Wooster St (references/mcdonalds1.png, mcdonalds2.png): the "arcade" remodel.
 */
import * as THREE from 'three';

const C = (v) => new THREE.Color(v);

/** A point helper for a frame at (ox, oz) with s along (ux, uz) and d out along its normal (-uz, ux): out of the building on a ring edge. */
function frame(ox, oz, ux, uz) {
    const nx = -uz, nz = ux;
    return (s, y, d) => ({ x: ox + ux * s + nx * d, y, z: oz + uz * s + nz * d });
}

/** A quad turned to face away from `ctr` (so a box's faces all point out whichever way its frame runs). */
function quadOut(acc, key, color, q, ctr) {
    const e1x = q[1].x - q[0].x, e1y = q[1].y - q[0].y, e1z = q[1].z - q[0].z;
    const e2x = q[2].x - q[0].x, e2y = q[2].y - q[0].y, e2z = q[2].z - q[0].z;
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const mx = (q[0].x + q[2].x) / 2 - ctr.x, my = (q[0].y + q[2].y) / 2 - ctr.y, mz = (q[0].z + q[2].z) / 2 - ctr.z;
    acc.poly(key, nx * mx + ny * my + nz * mz < 0 ? q.slice().reverse() : q, color);
}

/** A box in frame `at`: s0..s1 along, ya..yb up, d0..d1 out. `skip` names faces left off ('back', 'bottom', 'left', 'right', 'top', 'front'). */
function box(acc, key, color, at, s0, s1, ya, yb, d0, d1, skip = '') {
    const p = (i) => at(i & 1 ? s1 : s0, i & 2 ? yb : ya, i & 4 ? d1 : d0);
    const ctr = at((s0 + s1) / 2, (ya + yb) / 2, (d0 + d1) / 2);
    const faces = { front: [4, 5, 7, 6], back: [0, 1, 3, 2], top: [2, 3, 7, 6], bottom: [0, 1, 5, 4], left: [0, 2, 6, 4], right: [1, 3, 7, 5] };
    for (const [name, f] of Object.entries(faces)) {
        if (skip.includes(name)) continue;
        quadOut(acc, key, name === 'bottom' ? color.clone().multiplyScalar(0.8) : color, f.map(p), ctr);
    }
}

/** An n-sided prism standing at frame point (s, d): radius r, ya..yb. */
function prism(acc, key, color, at, s, d, r, ya, yb, n = 8, top = true) {
    const ctr = at(s, (ya + yb) / 2, d);
    const ring = [];
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; ring.push([s + Math.cos(a) * r, d + Math.sin(a) * r]); }
    for (let k = 0; k < n; k++) {
        const [a0, b0] = ring[k], [a1, b1] = ring[(k + 1) % n];
        quadOut(acc, key, color, [at(a0, ya, b0), at(a1, ya, b1), at(a1, yb, b1), at(a0, yb, b0)], ctr);
    }
    if (top) acc.poly(key, ring.map(([a, b]) => at(a, yb, b)), color, true);
}

/**
 * A flat bar bent along a curve in the frame's (s, y) plane: `pts` = [[s, y], ...], `hw` half its width across the curve,
 * d0..d1 its depth. The swoosh over the front and the golden arches.
 */
function ribbon(acc, key, color, at, pts, hw, d0, d1) {
    const n = pts.length;
    const nrm = pts.map((_, i) => {
        const [sa, ya] = pts[Math.max(0, i - 1)], [sb, yb] = pts[Math.min(n - 1, i + 1)];
        const l = Math.hypot(sb - sa, yb - ya) || 1;
        return [-(yb - ya) / l, (sb - sa) / l];
    });
    const under = color.clone().multiplyScalar(0.78);
    for (let i = 0; i + 1 < n; i++) {
        const side = (k, sg) => [pts[k][0] + nrm[k][0] * hw * sg, pts[k][1] + nrm[k][1] * hw * sg];
        const [a0, a1, b0, b1] = [side(i, 1), side(i + 1, 1), side(i, -1), side(i + 1, -1)];
        const ctr = at((pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2, (d0 + d1) / 2);
        for (const d of [d0, d1]) quadOut(acc, key, color, [at(b0[0], b0[1], d), at(b1[0], b1[1], d), at(a1[0], a1[1], d), at(a0[0], a0[1], d)], ctr);
        quadOut(acc, key, color, [at(a0[0], a0[1], d0), at(a1[0], a1[1], d0), at(a1[0], a1[1], d1), at(a0[0], a0[1], d1)], ctr);
        quadOut(acc, key, under, [at(b0[0], b0[1], d0), at(b1[0], b1[1], d0), at(b1[0], b1[1], d1), at(b0[0], b0[1], d1)], ctr);
    }
}

/** A run of black iron fence from (sa, da) to (sb, db) in frame `at`: posts, two rails, pickets. */
function fence(acc, at, sa, da, sb, db, y, h = 1.0) {
    const iron = C(0x1c1c1e);
    const len = Math.hypot(sb - sa, db - da), us = (sb - sa) / len, ud = (db - da) / len;
    // the run's own frame: s along it, d across it
    const o = at(sa, 0, da), e = at(sa + us, 0, da + ud);
    const f = frame(o.x, o.z, e.x - o.x, e.z - o.z);
    box(acc, 'trim', iron, f, 0, len, y + h - 0.06, y + h, -0.025, 0.025, 'bottom');
    box(acc, 'trim', iron, f, 0, len, y + 0.1, y + 0.15, -0.02, 0.02);
    for (let t = 0; t <= len + 0.01; t += Math.max(0.5, len / Math.max(1, Math.round(len / 2)))) box(acc, 'trim', iron, f, t - 0.035, t + 0.035, y, y + h + 0.06, -0.035, 0.035, 'bottom');
    for (let t = 0.12; t < len - 0.05; t += 0.13) box(acc, 'trim', iron, f, t - 0.009, t + 0.009, y + 0.1, y + h, -0.009, 0.009, 'bottom');
}

/** A black iron patio chair facing `face` radians in the frame's (s, d) plane. */
function chair(acc, at, s, d, face, y) {
    const iron = C(0x1e1e20);
    const cs = Math.cos(face), sn = Math.sin(face);
    const o = at(s, 0, d), e = at(s + cs, 0, d + sn);
    const f = frame(o.x, o.z, e.x - o.x, e.z - o.z);   // s across the seat, d towards the table
    for (const [a, b] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) box(acc, 'trim', iron, f, a - 0.02, a + 0.02, y, y + 0.46, b - 0.02, b + 0.02, 'bottom');
    box(acc, 'trim', iron, f, -0.23, 0.23, y + 0.44, y + 0.48, -0.23, 0.23);
    box(acc, 'trim', iron, f, -0.23, 0.23, y + 0.48, y + 0.95, -0.25, -0.22);
}

/** A round iron table: top, pedestal, foot. */
function table(acc, at, s, d, y) {
    const iron = C(0x1e1e20);
    prism(acc, 'trim', iron, at, s, d, 0.55, y + 0.72, y + 0.76, 12);
    prism(acc, 'trim', iron, at, s, d, 0.05, y, y + 0.72, 6, false);
    prism(acc, 'trim', iron, at, s, d, 0.3, y, y + 0.05, 8);
}

// ---- footprint helpers (New Knoxville's models follow their own footprints) ----

/** Edge i of the ring as a frame whose d points out of the building, its length, its outward normal. */
function edgeOut(ring, i) {
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    cx /= ring.length; cz /= ring.length;
    let [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
    const L = Math.hypot(x1 - x0, z1 - z0) || 1;
    if (-(z1 - z0) * ((x0 + x1) / 2 - cx) + (x1 - x0) * ((z0 + z1) / 2 - cz) < 0) [x0, z0, x1, z1] = [x1, z1, x0, z0];
    const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
    return { at: frame(x0, z0, ux, uz), L, nx: -uz, nz: ux };
}

/** The longest edge whose outside faces (nx, nz) (within ~45 degrees). */
function edgeFacing(ring, nx, nz) {
    let best = -1, bl = 0;
    for (let i = 0; i < ring.length; i++) { const e = edgeOut(ring, i); if (e.nx * nx + e.nz * nz > 0.7 && e.L > bl) { bl = e.L; best = i; } }
    return best;
}

/** A plain wall up edge `at` from s0 to s1, ya to yb, with uvs for the material's texture. */
function wallFace(acc, key, color, at, s0, s1, ya, yb, d = 0) {
    quadOut(acc, key, color, [{ ...at(s0, ya, d), u: s0 / 3.6, v: ya / 2.6 }, { ...at(s1, ya, d), u: s1 / 3.6, v: ya / 2.6 },
        { ...at(s1, yb, d), u: s1 / 3.6, v: yb / 2.6 }, { ...at(s0, yb, d), u: s0 / 3.6, v: yb / 2.6 }], at((s0 + s1) / 2, (ya + yb) / 2, d - 1));
}

/** Walls up every edge of the ring (each edge's frame to `each(edge, i)`), and a flat roof at yb. */
function shell(acc, kit, ring, key, color, ya, yb, roofColor, each = null) {
    for (let i = 0; i < ring.length; i++) {
        const e = edgeOut(ring, i);
        if (e.L < 0.2) continue;
        wallFace(acc, key, color, e.at, 0, e.L, ya, yb);
        if (each) each(e, i);
    }
    for (const [a, b, c] of kit.triangulate(ring)) acc.poly('roof', [ring[a], ring[b], ring[c]].map(([x, z]) => ({ x, y: yb + 0.02, z })), roofColor, true);
}

/** A flat polygon turned to face away from `from`. */
function polyOut(acc, key, color, pts, from) {
    const [a, b, c] = pts;
    const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y), ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z), nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    let mx = 0, my = 0, mz = 0;
    for (const p of pts) { mx += p.x; my += p.y; mz += p.z; }
    mx = mx / pts.length - from.x; my = my / pts.length - from.y; mz = mz / pts.length - from.z;
    acc.poly(key, nx * mx + ny * my + nz * mz < 0 ? pts.slice().reverse() : pts, color);
}

/** A window: frame, glass, sill, in edge frame `at` (s centred, ya..yb). */
function win(acc, at, s, w, ya, yb, frameC, glassC, sillC = null) {
    box(acc, 'trim', frameC, at, s - w / 2 - 0.08, s + w / 2 + 0.08, ya - 0.08, yb + 0.08, 0, 0.04, 'back');
    box(acc, 'trim', glassC, at, s - w / 2, s + w / 2, ya, yb, 0, 0.06, 'back');
    if (sillC) box(acc, 'trim', sillC, at, s - w / 2 - 0.12, s + w / 2 + 0.12, ya - 0.2, ya - 0.06, 0, 0.14, 'back');
}

export const MODELS = {
    mcdonalds(acc, b, kit) {
        const { ring } = b, y0 = kit.y0;
        const H = 4.9;                                   // the white box's top
        const white = C(0xe9e7e1), joint = C(0xc4c2bc), tan = C(0xb89a78), tanDark = C(0x9e8262);
        const yellow = C(0xffbc0d), bronze = C(0x3a3632), dark = C(0x3f5870), frameC = C(0xb6babd);

        // the drive-thru runs down the left-hand side as you face the front (the vestibule's side, as on Wooster): a window on
        // each stretch of that side's wall that runs back from the front
        const [gx0, gz0] = ring[kit.front], [gx1, gz1] = ring[(kit.front + 1) % ring.length];
        const gL = Math.hypot(gx1 - gx0, gz1 - gz0), gux = (gx1 - gx0) / gL, guz = (gz1 - gz0) / gL;
        const driveSide = new Set();
        ring.forEach(([x0, z0], i) => {
            const [x1, z1] = ring[(i + 1) % ring.length], l = Math.hypot(x1 - x0, z1 - z0);
            const along = (((x0 + x1) / 2 - gx0) * gux + ((z0 + z1) / 2 - gz0) * guz) / gL;
            if (i !== kit.front && l > 6 && along < 0.3 && Math.abs(((x1 - x0) * gux + (z1 - z0) * guz) / l) < 0.3) driveSide.add(i);
        });

        // ---- every wall: a tan brick base, white panels above, a parapet cap; the flat roof ----
        for (let i = 0; i < ring.length; i++) {
            if (i === kit.front) continue;
            const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
            const L = Math.hypot(x1 - x0, z1 - z0);
            if (L < 0.2) continue;
            const at = frame(x0, z0, (x1 - x0) / L, (z1 - z0) / L);
            acc.poly('brick_p', [{ ...at(0, y0, 0), u: 0, v: 0 }, { ...at(L, y0, 0), u: L / 3.6, v: 0 }, { ...at(L, 1.0, 0), u: L / 3.6, v: 0.38 }, { ...at(0, 1.0, 0), u: 0, v: 0.38 }], tan);
            acc.poly('concrete_p', [{ ...at(0, 1.0, 0), u: 0, v: 0 }, { ...at(L, 1.0, 0), u: L / 4.2, v: 0 }, { ...at(L, H, 0), u: L / 4.2, v: 1.2 }, { ...at(0, H, 0), u: 0, v: 1.2 }], white);
            box(acc, 'trim', joint, at, 0, L, 0.98, 1.06, 0, 0.03, 'back bottom');
            for (let s = 2.4; s < L - 0.5; s += 2.4) box(acc, 'trim', joint, at, s - 0.025, s + 0.025, 1.06, H, 0, 0.02, 'back bottom');
            box(acc, 'trim', C(0xd4d2cc), at, -0.05, L + 0.05, H, H + 0.22, -0.3, 0.06);
            if (driveSide.has(i)) {
                // a sliding window (pay on the first stretch back, food on the next) under a yellow canopy, mid-wall
                {
                    const sc = L / 2;
                    box(acc, 'glass', dark, at, sc - 0.75, sc + 0.75, 1.0, 2.2, 0, 0.02, 'back bottom');
                    for (const e of [sc - 0.78, sc, sc + 0.78]) box(acc, 'trim', frameC, at, e - 0.04, e + 0.04, 1.0, 2.2, 0, 0.07, 'back bottom');
                    box(acc, 'trim', frameC, at, sc - 0.82, sc + 0.82, 0.92, 1.0, 0, 0.3);           // the counter shelf
                    box(acc, 'trim', frameC, at, sc - 0.82, sc + 0.82, 2.2, 2.28, 0, 0.07, 'back');
                    box(acc, 'awning', yellow, at, sc - 1.4, sc + 1.4, 2.5, 2.72, 0, 1.0);
                    box(acc, 'trim', C(0x9a9c9e), at, sc - 1.4, sc + 1.4, 2.4, 2.5, 0, 1.02);
                }
            }
            // a steel service door near the far end of each long wall but the drive-thru's
            if (!driveSide.has(i) && L > 12) box(acc, 'trim', C(0x8a8c8e), at, L * 0.75 - 0.5, L * 0.75 + 0.5, y0, 2.15, 0, 0.05, 'back bottom');
        }
        for (const [a, bb, cc] of kit.triangulate(ring)) acc.poly('roof', [ring[a], ring[bb], ring[cc]].map(([x, z]) => ({ x, y: H + 0.05, z })), C(0x5a5c5e), true);

        // ---- the front (towards Wooster): s = 0 is on the left as you face it ----
        const [fx0, fz0] = ring[kit.front], [fx1, fz1] = ring[(kit.front + 1) % ring.length];
        const L = Math.hypot(fx1 - fx0, fz1 - fz0);
        const at = frame(fx0, fz0, (fx1 - fx0) / L, (fz1 - fz0) / L);
        const V = 2.6;                                   // the entrance vestibule's width
        const P = 1.2;                                   // how far the white box stands out in front of it

        // the vestibule: tan brick, a glass door and side light, the street number, a flat canopy with "Welcome" on it
        const vTop = 4.0;
        acc.poly('brick_p', [{ ...at(0, y0, 0), u: 0, v: 0 }, { ...at(V, y0, 0), u: V / 3.6, v: 0 }, { ...at(V, vTop, 0), u: V / 3.6, v: 1.3 }, { ...at(0, vTop, 0), u: 0, v: 1.3 }], tan);
        acc.poly('brick_p', [{ ...at(0, vTop, 0), u: 0, v: 1.3 }, { ...at(V, vTop, 0), u: V / 3.6, v: 1.3 }, { ...at(V, H, 0), u: V / 3.6, v: 1.6 }, { ...at(0, H, 0), u: 0, v: 1.6 }], tanDark);
        box(acc, 'trim', C(0x8a7458), at, -0.04, V, vTop - 0.08, vTop + 0.04, 0, 0.08, 'back');   // a soldier course
        box(acc, 'trim', C(0xd4d2cc), at, -0.05, V, H, H + 0.22, -0.3, 0.06);
        box(acc, 'glass', dark, at, 0.35, 2.25, y0, 2.95, 0, 0.02, 'back bottom');
        for (const s of [0.35, 0.95, 1.95, 2.25]) box(acc, 'trim', frameC, at, s - 0.04, s + 0.04, y0, 2.95, 0, 0.06, 'back bottom');
        for (const y of [y0 + 0.2, 2.3, 2.95]) box(acc, 'trim', frameC, at, 0.31, 2.29, y - 0.04, y + 0.04, 0, 0.06, 'back');
        box(acc, 'trim', C(0xd8dadc), at, 1.1, 1.85, 1.0, 1.05, 0.04, 0.1);              // push bar
        kit.sign('McD Number', {}, [at(1.0, 2.42, 0.03), at(1.9, 2.42, 0.03), at(1.9, 2.59, 0.03), at(1.0, 2.59, 0.03)]);
        box(acc, 'trim', C(0x7a7c7e), at, -0.7, V, 3.25, 3.5, 0, 1.25);                  // canopy
        kit.sign('McD Welcome', { bare: true }, [at(-0.45, 3.5, 1.12), at(2.25, 3.5, 1.12), at(2.25, 4.0, 1.12), at(-0.45, 4.0, 1.12)]);

        // the white box, standing P out from the rest of the front
        const s0 = V, s1 = L;
        box(acc, 'concrete_p', white, at, s0, s1, y0, H, 0, P, 'back bottom front top');
        box(acc, 'trim', C(0xd4d2cc), at, s0 - 0.05, s1 + 0.05, H, H + 0.22, -0.05, P + 0.06);
        const front = (sa, sb, ya, yb, key = 'concrete_p', color = white) => acc.poly(key, [
            { ...at(sa, ya, P), u: 0, v: 0 }, { ...at(sb, ya, P), u: (sb - sa) / 4.2, v: 0 }, { ...at(sb, yb, P), u: (sb - sa) / 4.2, v: (yb - ya) / 3.2 }, { ...at(sa, yb, P), u: 0, v: (yb - ya) / 3.2 }], color);
        // two windows on tan brick kneewalls, a yellow awning over each; panel joints in between
        const wins = [[s0 + 0.75, s0 + 2.75], [s0 + 3.35, s0 + 5.35]];
        let s = s0;
        for (const [wa, wb] of wins) {
            front(s, wa, y0, H);
            front(wa, wb, y0, 1.0, 'brick_p', tan);
            front(wa, wb, 3.05, H);
            box(acc, 'glass', dark, at, wa, wb, 1.0, 3.05, P - 0.12, P - 0.1, 'back bottom');
            box(acc, 'trim', bronze, at, wa, wb, 1.0, 1.08, P - 0.12, P + 0.04);              // sill
            box(acc, 'trim', bronze, at, wa, wb, 2.97, 3.05, P - 0.12, P + 0.02, 'top');
            for (const e of [wa, wb]) box(acc, 'trim', bronze, at, e - 0.05, e + 0.05, 1.0, 3.05, P - 0.12, P + 0.02);
            box(acc, 'trim', bronze, at, (wa + wb) / 2 - 0.03, (wa + wb) / 2 + 0.03, 1.0, 3.05, P - 0.12, P - 0.06);
            // the awning: a box with a sloped face, grey trim along the bottom
            const aa = wa - 0.2, ab = wb + 0.2, out = 0.8, aTop = 3.75, aLow = 3.2;
            const q = (key, color, pts) => quadOut(acc, key, color, pts, at((aa + ab) / 2, 3.3, P + 0.2));
            q('awning', yellow, [at(aa, aTop, P), at(ab, aTop, P), at(ab, aTop, P + 0.25), at(aa, aTop, P + 0.25)]);
            q('awning', yellow, [at(aa, aTop, P + 0.25), at(ab, aTop, P + 0.25), at(ab, aLow, P + out), at(aa, aLow, P + out)]);
            for (const e of [aa, ab]) {
                const end = [at(e, aTop, P), at(e, aTop, P + 0.25), at(e, aLow, P + out), at(e, aLow - 0.12, P + out), at(e, aLow - 0.12, P)];
                acc.poly('awning', end, yellow.clone().multiplyScalar(0.92));
                acc.poly('awning', end.slice().reverse(), yellow.clone().multiplyScalar(0.92));
            }
            box(acc, 'trim', C(0x9a9c9e), at, aa, ab, aLow - 0.14, aLow, P, P + out + 0.02);
            s = wb;
        }
        front(s, s1, y0, H);
        for (const sj of [s0 + 0.35, s0 + 3.05, s0 + 5.75, s0 + 6.7]) if (sj < s1 - 0.1) box(acc, 'trim', joint, at, sj - 0.025, sj + 0.025, y0 + 0.3, H, P, P + 0.02, 'back bottom');
        box(acc, 'trim', joint, at, s0, s1, 3.95, 4.0, P, P + 0.02, 'back bottom');
        box(acc, 'trim', joint, at, s0, wins[0][0], 1.0, 1.05, P, P + 0.02, 'back bottom');
        box(acc, 'trim', joint, at, wins[1][1], s1, 1.0, 1.05, P, P + 0.02, 'back bottom');
        kit.sign("McD Order Ahead", {}, [at(wins[1][0] + 0.12, 1.4, P - 0.09), at(wins[1][1] - 0.12, 1.4, P - 0.09), at(wins[1][1] - 0.12, 2.81, P - 0.09), at(wins[1][0] + 0.12, 2.81, P - 0.09)]);
        prism(acc, 'trim', C(0xf2f2f2), at, s0 + 5.6, P + 0.08, 0.1, 4.25, 4.4, 6);             // security camera dome

        // the brick band above it with the channel letters
        const bA = s0 + 0.6, bB = s1 - 0.35, bTop = H + 1.3, bD = P - 0.1;
        box(acc, 'brick_p', tan, at, bA, bB, H - 0.1, bTop, -0.7, bD);
        box(acc, 'trim', C(0x8a7458), at, bA - 0.04, bB + 0.04, bTop, bTop + 0.12, -0.74, bD + 0.04);
        const lw = Math.min((bB - bA) * 0.86, (bTop - H - 0.32) * 5.33), lh = lw / 5.33, lA = (bA + bB - lw) / 2, lB = lA + lw, lY = H + 0.22 + (bTop - H - 0.22 - lh) / 2;
        kit.sign("McDonald's Letters", { bare: true }, [at(lA, lY, bD + 0.01), at(lB, lY, bD + 0.01), at(lB, lY + lh, bD + 0.01), at(lA, lY + lh, bD + 0.01)]);

        // the yellow swoosh: low over the vestibule, rising across the front and out past the right-hand corner
        const sA = -1.3, sB = s1 + 0.15, yL = H + 0.85, yR = H + 2.45, curve = [];
        for (let k = 0; k <= 24; k++) {
            const t = k / 24;
            curve.push([sA + (sB - sA) * t, yL + (yR - yL) * (1 - Math.pow(1 - t, 1.7)) - 0.25 * t * t]);
        }
        ribbon(acc, 'awning', yellow, at, curve, 0.2, 0.55, 0.85);
        for (const t of [0.42, 0.66, 0.9]) {
            const [cs, cy] = curve[Math.round(t * 24)];
            box(acc, 'trim', C(0xb0b3b6), at, cs - 0.04, cs + 0.04, cs > bA && cs < bB ? bTop + 0.12 : H + 0.22, cy - 0.15, 0.66, 0.74);
        }

        // ---- the patio: concrete, a rock bed round it, black iron fence, tables and chairs, a bench, a bin, a shrub ----
        const py = 0.16;
        const pa = s0 - 0.9, pb = s1 + 0.3, pd = P + 5.0;
        box(acc, 'trim', C(0xc9c6be), at, pa, pb, y0, py, P, pd, 'back bottom');
        box(acc, 'trim', C(0xc9c6be), at, -0.6, pa, y0, py, 0, 3.2, 'back bottom');              // the walk to the door
        box(acc, 'trim', C(0x8a6a4e), at, pa - 1.6, pb + 2.2, y0, py - 0.04, pd, pd + 1.2, 'back bottom');   // rock mulch (the drive-thru lane runs just past it)
        box(acc, 'trim', C(0x8a6a4e), at, pb, pb + 2.2, y0, py - 0.04, P, pd, 'back bottom');
        box(acc, 'trim', C(0xb4b2ac), at, pa - 1.7, pb + 2.3, y0, py + 0.06, pd + 1.2, pd + 1.4, 'back bottom');   // kerb
        fence(acc, at, pa + 0.15, pd - 0.15, pb - 0.15, pd - 0.15, py);
        fence(acc, at, pb - 0.15, pd - 0.15, pb - 0.15, P + 0.15, py);
        fence(acc, at, pa + 0.15, pd - 0.15, pa + 0.15, P + 2.1, py);
        fence(acc, at, -0.4, 3.0, pa - 0.1, 3.0, py, 0.9);                                         // along the walk by the door
        for (const [ts, td] of [[s0 + 1.6, P + 2.6], [s0 + 4.6, P + 3.0]]) {
            table(acc, at, ts, td, py);
            for (const a of [0.3, 2.4, 4.4]) chair(acc, at, ts + Math.cos(a) * 0.85, td + Math.sin(a) * 0.85, a + Math.PI, py);
        }
        const bench = C(0x1e1e20);
        box(acc, 'trim', bench, at, s0 + 3.6, s0 + 5.0, py + 0.42, py + 0.47, P + 0.2, P + 0.62);
        box(acc, 'trim', bench, at, s0 + 3.6, s0 + 5.0, py + 0.47, py + 0.95, P + 0.18, P + 0.22);
        for (const e of [s0 + 3.65, s0 + 4.95]) box(acc, 'trim', bench, at, e - 0.03, e + 0.03, py, py + 0.45, P + 0.2, P + 0.62);
        prism(acc, 'trim', C(0xd8c27a), at, s0 + 3.0, P + 0.45, 0.3, py, py + 1.0, 10);       // the bin
        prism(acc, 'trim', C(0x4a4c4e), at, s0 + 3.0, P + 0.45, 0.31, py + 0.95, py + 1.05, 10);
        prism(acc, 'trim', C(0x4f7a34), at, pb + 0.9, P + 1.0, 0.7, py, py + 1.1, 9);           // shrub
        prism(acc, 'trim', C(0x5c8a3c), at, pb + 0.9, P + 1.0, 0.5, py + 1.1, py + 1.35, 9);

        // ---- the pole sign out by the road: LED board, the red cabinet, the golden arches on top ----
        const ps = b.a.pylons && b.a.pylons[0];
        if (ps) {
            const ux = (fx1 - fx0) / L, uz = (fz1 - fz0) / L;
            const pa2 = frame(ps.x, ps.z, ux, uz);             // s along the street, d across it
            const poleC = C(0x8a8d90);
            box(acc, 'trim', poleC, pa2, -0.24, 0.24, y0, 10.0, -0.24, 0.24, 'bottom');
            box(acc, 'trim', C(0x6a6c6e), pa2, -0.5, 0.5, y0, 0.25, -0.5, 0.5, 'bottom');
            // the LED board
            const bw = 2.7, bh = 1.86, by = 3.4;
            box(acc, 'trim', C(0x1b1b1d), pa2, -bw / 2, bw / 2, by, by + bh, -0.28, 0.28);
            for (const sg of [1, -1]) {
                const d = 0.29 * sg, w = 2.5 / 2 * sg, h = 1.72;
                kit.sign('McD App Board', {}, [pa2(w, by + 0.07, -d), pa2(-w, by + 0.07, -d), pa2(-w, by + 0.07 + h, -d), pa2(w, by + 0.07 + h, -d)]);
            }
            // the cabinet: a grey bottom, the red box with its faces, a darker rim
            const cw = 3.6, cy = 8.3, ch = 1.45;
            box(acc, 'trim', C(0x6a6c6e), pa2, -1.5, 1.5, cy - 0.28, cy, -0.25, 0.25);
            box(acc, 'trim', C(0x8a0b1f), pa2, -cw / 2, cw / 2, cy, cy + ch, -0.32, 0.32);
            for (const sg of [1, -1]) {
                const d = 0.33 * sg, w = 3.48 / 2 * sg;
                kit.sign("McDonald's Billions", {}, [pa2(w, cy + 0.07, -d), pa2(-w, cy + 0.07, -d), pa2(-w, cy + 0.07 + 1.3, -d), pa2(w, cy + 0.07 + 1.3, -d)]);
            }
            // the golden arches: two tall parabolas sharing the middle leg, on the cabinet's top
            const base = cy + ch, ah = 2.5, hw = 0.82;
            for (const c of [-hw, hw]) {
                const pts = [];
                for (let k = 0; k <= 18; k++) {
                    const u = -1 + (2 * k) / 18;
                    pts.push([c + u * hw, base + ah * (1 - Math.pow(Math.abs(u), 2.3))]);
                }
                ribbon(acc, 'awning', yellow, pa2, pts, 0.13, -0.16, 0.16);
            }
        }
    },

    /**
     * First United Church of Christ, 107 W Bremen St, New Knoxville (references/church1-4.png): orange-red brick on a
     * limestone base; a cross-gabled slate roof, its two big gables to St Marys St (east) and Bremen St (south), each
     * with a great pointed window (tracery rose over tall lights), the north and west ends hipped; the clock tower in the
     * corner between the gables over a low crenellated entrance block: brick shaft, slate belfry with white arched
     * louvres, four clocks under white gablets, a tall octagonal slate spire; the side walls in bays between stone-capped
     * buttresses with two rows of pointed windows in pairs, basement windows in the stone. Laid on the footprint's box.
     */
    nkFirstUcc(acc, b) {
        const { ring } = b;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const W = x1 - x0, D = z1 - z0;                 // s east 0..W, d south 0..D (~34 x 30)
        const brick = C(0xc66a45), brickDk = C(0xb05c3b), stone = C(0xcdc6b4), cap = C(0xbcb5a3), white = C(0xeeede6);
        const slate = C(0x565b60), slateDk = C(0x474c52), glass = C(0x3c5654), sill = C(0xd9d3c4);
        const STAIN = [C(0x5b7a52), C(0x9c7a3c), C(0x6d4f78), C(0x4f6f8a), C(0xa0583c)];
        const E = 10.5, BASE = 1.6;                     // eaves, the limestone base's top
        const P = (s, y, d) => ({ x: x0 + s, y, z: z0 + d });
        const inside = P(W * 0.4, 6, D * 0.4);
        const out = (key, color, pts, from = inside) => {
            const [a, bb, c] = pts;
            const nx = (bb.y - a.y) * (c.z - a.z) - (bb.z - a.z) * (c.y - a.y), ny = (bb.z - a.z) * (c.x - a.x) - (bb.x - a.x) * (c.z - a.z), nz = (bb.x - a.x) * (c.y - a.y) - (bb.y - a.y) * (c.x - a.x);
            let mx = 0, my = 0, mz = 0;
            for (const p of pts) { mx += p.x; my += p.y; mz += p.z; }
            mx = mx / pts.length - from.x; my = my / pts.length - from.y; mz = mz / pts.length - from.z;
            acc.poly(key, nx * mx + ny * my + nz * mz < 0 ? pts.slice().reverse() : pts, color);
        };
        // a wall's frame: (s along it, y, d out of it) from (sa, da) heading (ux, uz) in building coordinates
        const wall = (sa, da, ux, uz) => (s, y, d) => P(sa + ux * s - uz * d, y, da + uz * s + ux * d);
        const walls = {
            N: { at: wall(W, 0, -1, 0), L: W }, W: { at: wall(0, 0, 0, 1), L: D },
            S: { at: wall(0, D, 1, 0), L: 24 }, E: { at: wall(W, D, 0, -1), L: D }
        };
        // flat face in a wall frame, with uvs for the brick
        const face = (at, key, color, sa, sb, ya, yb, d = 0, from) => out(key, color, [
            { ...at(sa, ya, d), u: sa / 3.6, v: ya / 2.6 }, { ...at(sb, ya, d), u: sb / 3.6, v: ya / 2.6 },
            { ...at(sb, yb, d), u: sb / 3.6, v: yb / 2.6 }, { ...at(sa, yb, d), u: sa / 3.6, v: yb / 2.6 }], from || at((sa + sb) / 2, (ya + yb) / 2, d - 1));
        // a pointed (equilateral) arch's outline: span w centred on s, from yb up, springing at ys
        const arch = (at, s, w, yb, ys, d, n = 6) => {
            const pts = [at(s - w / 2, yb, d), at(s + w / 2, yb, d)];
            for (let k = 0; k <= n; k++) { const a = (k / n) * (Math.PI / 3); pts.push(at(s - w / 2 + w * Math.cos(a), ys + w * Math.sin(a), d)); }
            for (let k = n - 1; k >= 0; k--) { const a = Math.PI - (k / n) * (Math.PI / 3); pts.push(at(s + w / 2 + w * Math.cos(a), ys + w * Math.sin(a), d)); }
            return pts;
        };
        const lancet = (at, s, w, yb, ys, colour = glass) => {
            out('trim', white, arch(at, s, w + 0.24, yb - 0.08, ys, 0.04), at(s, ys, -1));        // white frame
            out('trim', colour, arch(at, s, w, yb, ys, 0.07), at(s, ys, -1));
            box(acc, 'trim', sill, at, s - w / 2 - 0.15, s + w / 2 + 0.15, yb - 0.22, yb - 0.08, 0, 0.16);
            // the grey stone hood over the arch (the photos' label stops)
            box(acc, 'trim', cap, at, s - w / 2 - 0.3, s - w / 2 - 0.05, ys - 0.1, ys + 0.25, 0, 0.14);
            box(acc, 'trim', cap, at, s + w / 2 + 0.05, s + w / 2 + 0.3, ys - 0.1, ys + 0.25, 0, 0.14);
        };

        // ---- the side walls (north, west): limestone base, brick, bays between buttresses ----
        for (const k of ['N', 'W']) {
            const { at, L } = walls[k];
            face(at, 'concrete_p', stone, 0, L, 0, BASE);
            face(at, 'brick_p', brick, 0, L, BASE, E);
            box(acc, 'trim', cap, at, 0, L, BASE - 0.12, BASE + 0.06, 0, 0.12, 'back');
            box(acc, 'trim', white, at, -0.2, L + 0.2, E - 0.35, E, 0, 0.3, 'back');          // the white cornice
            const bays = Math.max(3, Math.round(L / 4.6)), bw = L / bays;
            for (let i = 0; i <= bays; i++) {
                const s = Math.min(L - 0.35, Math.max(0.35, i * bw));
                box(acc, 'brick_p', brickDk, at, s - 0.35, s + 0.35, BASE, E - 1.2, 0, 0.32, 'back');
                for (const y of [4.6, 7.4, E - 1.2]) box(acc, 'trim', cap, at, s - 0.42, s + 0.42, y - 0.3, y, 0, 0.42, 'back');
            }
            for (let i = 0; i < bays; i++) {
                const c = (i + 0.5) * bw;
                for (const o of [-0.62, 0.62]) {
                    lancet(at, c + o, 0.8, 2.6, 4.9, STAIN[(i + (o > 0 ? 1 : 0)) % STAIN.length]);
                    lancet(at, c + o, 0.8, 6.3, 8.7, STAIN[(i + 2 + (o > 0 ? 1 : 0)) % STAIN.length]);
                }
                for (const o of [-0.9, 0.9]) box(acc, 'trim', glass, at, c + o - 0.38, c + o + 0.38, 0.35, 1.25, 0, 0.05, 'back');   // basement
            }
        }

        // ---- the two gables: east (St Marys) over d 0..22, south (Bremen) over s 0..24 ----
        const disc = (at, s, y, r, d, color, n = 16) => {
            const pts = [];
            for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; pts.push(at(s + Math.cos(a) * r, y + Math.sin(a) * r, d)); }
            out('trim', color, pts, at(s, y, -1));
        };
        const gable = (at, sa, sb, peakS, span, rise) => {
            face(at, 'concrete_p', stone, sa, sb, 0, BASE);
            face(at, 'brick_p', brick, sa, sb, BASE, E);
            box(acc, 'trim', cap, at, sa, sb, BASE - 0.12, BASE + 0.06, 0, 0.12, 'back');
            const a = peakS - span / 2, bS = peakS + span / 2;
            out('brick_p', brick, [{ ...at(a, E, 0), u: a / 3.6, v: E / 2.6 }, { ...at(bS, E, 0), u: bS / 3.6, v: E / 2.6 }, { ...at(peakS, E + rise, 0), u: peakS / 3.6, v: (E + rise) / 2.6 }], at(peakS, E, -1));
            // white rake boards up both slopes (just under the roof's edge), and the cornice returns
            ribbon(acc, 'trim', white, at, [[a - 0.5, E - 0.25], [peakS, E + rise - 0.1], [bS + 0.5, E - 0.25]], 0.22, 0, 0.35);
            box(acc, 'trim', white, at, a - 0.2, a + 0.9, E - 0.4, E, 0, 0.3);
            box(acc, 'trim', white, at, bS - 0.9, bS + 0.2, E - 0.4, E, 0, 0.3);
            // the great window: a white-framed pointed arch, a rose of stained glass in its head, tall lights below
            const w = 7.2, ys = E + 1.2;
            out('trim', white, arch(at, peakS, w + 0.8, 3.2, ys, 0.05, 10), at(peakS, ys, -1));
            out('trim', glass, arch(at, peakS, w, 3.6, ys, 0.09, 10), at(peakS, ys, -1));
            for (let k = 1; k < 6; k++) box(acc, 'trim', white, at, peakS - w / 2 + (k * w) / 6 - 0.07, peakS - w / 2 + (k * w) / 6 + 0.07, 3.6, ys, 0, 0.13, 'back');
            box(acc, 'trim', white, at, peakS - w / 2, peakS + w / 2, ys - 0.12, ys + 0.08, 0, 0.14, 'back');
            const ry = ys + 2.9, rr = 2.4;
            disc(at, peakS, ry, rr + 0.25, 0.11, white, 20);
            for (let k = 0; k < 8; k++) {
                const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
                out('trim', STAIN[k % STAIN.length], [at(peakS, ry, 0.14), at(peakS + Math.cos(a0) * rr, ry + Math.sin(a0) * rr, 0.14), at(peakS + Math.cos(a1) * rr, ry + Math.sin(a1) * rr, 0.14)], at(peakS, ry, -1));
            }
            disc(at, peakS, ry, 0.55, 0.17, white, 10);
            box(acc, 'trim', white, at, peakS - 0.4, peakS + 0.4, E + rise - 2.4, E + rise - 1.6, 0, 0.1, 'back');   // the oculus vent high up
        };
        gable(walls.E.at, D - 22, D, D - 11, 22, 11);   // (the east wall runs north from the south-east corner: s = D - d)
        gable(walls.S.at, 0, 24, 12, 24, 12);

        // ---- roofs: E-W over d 0..22 (west end hipped), N-S over s 0..24 (north end hipped) ----
        const roof = (pts) => acc.poly('roof', pts.map((p) => ({ ...p, u: p.x * 0.25, v: p.z * 0.25 })), slate);
        const ov = 0.5;
        // E-W: ridge at d 11, E + 11, from s 11 (the hip) to W
        roof([P(-ov, E - 0.2, -ov), P(W + ov, E - 0.2, -ov), P(W + ov, E + 11, 11), P(11, E + 11, 11)]);
        roof([P(-ov, E - 0.2, 22 + ov), P(W + ov, E - 0.2, 22 + ov), P(W + ov, E + 11, 11), P(11, E + 11, 11)]);
        roof([P(-ov, E - 0.2, -ov), P(-ov, E - 0.2, 22 + ov), P(11, E + 11, 11)]);
        // N-S: ridge at s 12, E + 12, from d 12 (the hip) to D
        roof([P(-ov, E - 0.2, -ov), P(-ov, E - 0.2, D + ov), P(12, E + 12, D + ov), P(12, E + 12, 12)]);
        roof([P(24 + ov, E - 0.2, -ov), P(24 + ov, E - 0.2, D + ov), P(12, E + 12, D + ov), P(12, E + 12, 12)]);
        roof([P(-ov, E - 0.2, -ov), P(24 + ov, E - 0.2, -ov), P(12, E + 12, 12)]);
        for (const [a, c] of [[P(11, E + 11.05, 11), P(W + ov, E + 11.05, 11)], [P(12, E + 12.05, 12), P(12, E + 12.05, D + ov)]]) {
            const f = frame(a.x, a.z, Math.sign(c.x - a.x) || 0, Math.sign(c.z - a.z) || 0);
            box(acc, 'trim', slateDk, (s, y, d) => f(s, y, d), 0, Math.hypot(c.x - a.x, c.z - a.z), a.y - 0.1, a.y + 0.15, -0.15, 0.15);   // ridge caps
        }
        // the inner walls round the tower's corner, up to the eaves
        face(wall(24, D, 0, -1), 'brick_p', brick, 0, 8, BASE, E, 0, P(20, 6, 26));
        face(wall(W, 22, -1, 0), 'brick_p', brick, 0, 10, BASE, E, 0, P(28, 6, 18));
        // the chimney at the back
        box(acc, 'brick_p', brickDk, frame(x0, z0, 1, 0), 2, 3.2, E - 1, E + 7.5, 0.8, 2.0);

        // ---- the entrance block and the tower in the south-east corner (s 24..W, d 22..D) ----
        const tb = frame(x0, z0, 1, 0);   // (s east, d south)
        const EB = 7.2;
        box(acc, 'concrete_p', stone, tb, 24, W, 0, BASE, 22, D, 'top back');
        box(acc, 'brick_p', brick, tb, 24, W, BASE, EB, 22, D, 'back');
        for (let s = 24.6; s <= W; s += 0.9) box(acc, 'trim', cap, tb, s - 0.32, s + 0.12, EB, EB + 0.55, D - 0.25, D, 'bottom');   // crenellations
        for (let d = 22.4; d <= D; d += 0.9) box(acc, 'trim', cap, tb, W - 0.25, W, EB, EB + 0.55, d - 0.32, d + 0.12, 'bottom');
        const doorS = walls.S.at, doorE = walls.E.at;
        for (const [at, s] of [[doorS, 28.4], [doorS, 32.2], [doorE, 2.6]]) {
            out('trim', white, arch(at, s, 1.7, 0.05, 2.5, 0.06), at(s, 2, -1));
            box(acc, 'trim', cap, at, s - 1.25, s + 1.25, 0, 0.25, 0, 1.2);                     // the step
        }
        // corner buttresses with pinnacles
        for (const [s, d] of [[24.3, D - 0.3], [W - 0.3, D - 0.3], [W - 0.3, 22.3]]) {
            box(acc, 'brick_p', brickDk, tb, s - 0.45, s + 0.45, 0, EB + 1.2, d - 0.45, d + 0.45);
            prism(acc, 'trim', cap, tb, s, d, 0.45, EB + 1.2, EB + 1.5, 4);
        }
        // the tower: a brick shaft, then the slate belfry, the clock stage, the spire
        const TS = 27.2, TD = 23.2, T = 6;              // its north-west corner and size
        const tc = [TS + T / 2, TD + T / 2];
        // (the photos: brick only up to just over the entrance block, slate from there to the spire)
        box(acc, 'brick_p', brick, tb, TS, TS + T, EB, 10, TD, TD + T);
        box(acc, 'trim', white, tb, TS - 0.15, TS + T + 0.15, 9.8, 10.3, TD - 0.15, TD + T + 0.15);
        for (const [s, d] of [[TS, TD], [TS + T, TD], [TS, TD + T], [TS + T, TD + T]]) prism(acc, 'trim', slateDk, tb, s, d, 0.55, 10.3, 25.5, 8);   // the corner turrets
        box(acc, 'roof', slate, tb, TS + 0.3, TS + T - 0.3, 10.3, 25.5, TD + 0.3, TD + T - 0.3);
        box(acc, 'trim', white, tb, TS - 0.1, TS + T + 0.1, 15.6, 15.9, TD - 0.1, TD + T + 0.1);
        // white arched louvres on each face of the belfry, the clocks above
        // (each face's frame runs so its d points out of the tower)
        const faces = [[wall(TS + 0.3, TD + T - 0.3, 1, 0)], [wall(TS + T - 0.3, TD + 0.3, -1, 0)], [wall(TS + 0.3, TD + 0.3, 0, 1)], [wall(TS + T - 0.3, TD + T - 0.3, 0, -1)]];
        const tctr = P(tc[0], 20, tc[1]);
        for (const [at0] of faces) {
            const L = T - 0.6;
            for (const o of [-0.85, 0.85]) {
                // tall white-framed louvred lancets in the belfry, and a short pair in the stage below
                out('trim', white, arch(at0, L / 2 + o, 1.25, 16.4, 20.6, 0.03), tctr);
                out('trim', C(0x2b2e31), arch(at0, L / 2 + o, 0.95, 16.6, 20.6, 0.06), tctr);
                for (let y = 16.9; y < 20.8; y += 0.4) box(acc, 'trim', white, at0, L / 2 + o - 0.45, L / 2 + o + 0.45, y, y + 0.06, 0, 0.09, 'back');
                out('trim', white, arch(at0, L / 2 + o, 0.9, 11.4, 14.0, 0.03), tctr);
                out('trim', glass, arch(at0, L / 2 + o, 0.65, 11.6, 14.0, 0.06), tctr);
            }
            // the clock under its white gablet
            out('trim', white, [at0(-0.1, 22.3, 0.05), at0(L + 0.1, 22.3, 0.05), at0(L / 2, 25.6, 0.05)], tctr);
            disc(at0, L / 2, 23.1, 1.05, 0.1, white);
            disc(at0, L / 2, 23.1, 0.12, 0.2, C(0x26282b), 6);
            box(acc, 'trim', C(0x26282b), at0, L / 2 - 0.04, L / 2 + 0.04, 23.1, 23.8, 0, 0.17, 'back');
            box(acc, 'trim', C(0x26282b), (s, y, d) => at0(s, y, d), L / 2, L / 2 + 0.55, 23.06, 23.14, 0, 0.17, 'back');
        }
        box(acc, 'trim', white, tb, TS - 0.2, TS + T + 0.2, 25.4, 25.8, TD - 0.2, TD + T + 0.2);
        // the spire: an octagonal slate cone, white bands, the finial and its cross
        const R0 = T / 2 - 0.2, Y0 = 25.8, Y1 = 46;
        for (let k = 0; k < 8; k++) {
            const a0 = (k / 8) * Math.PI * 2 + Math.PI / 8, a1 = ((k + 1) / 8) * Math.PI * 2 + Math.PI / 8;
            out('roof', k % 2 ? slate : slateDk, [P(tc[0] + Math.cos(a0) * R0, Y0, tc[1] + Math.sin(a0) * R0), P(tc[0] + Math.cos(a1) * R0, Y0, tc[1] + Math.sin(a1) * R0), P(tc[0], Y1, tc[1])], P(tc[0], Y0 + 3, tc[1]));
        }
        for (const [s, d] of [[TS, TD], [TS + T, TD], [TS, TD + T], [TS + T, TD + T]]) {   // the turrets' little spires
            for (let k = 0; k < 6; k++) {
                const a0 = (k / 6) * Math.PI * 2, a1 = ((k + 1) / 6) * Math.PI * 2;
                out('roof', slateDk, [P(s + Math.cos(a0) * 0.55, 25.5, d + Math.sin(a0) * 0.55), P(s + Math.cos(a1) * 0.55, 25.5, d + Math.sin(a1) * 0.55), P(s, 28.2, d)], P(s, 25.6, d));
            }
        }
        const gold = C(0xb99a4c);
        prism(acc, 'trim', gold, tb, tc[0], tc[1], 0.07, Y1 - 0.5, Y1 + 1.6, 6);
        box(acc, 'trim', gold, tb, tc[0] - 0.45, tc[0] + 0.45, Y1 + 0.95, Y1 + 1.1, tc[1] - 0.04, tc[1] + 0.04);
    },

    /**
     * New Knoxville United Methodist Church, Main at German (references/methchurch.png): dark red-brown brick under big
     * grey hipped roofs, a square crenellated bell tower on the corner (stone bands, paired arched louvres up top), the
     * sanctuary's gable to Main with a great arched window of three lights, gabled entrance porches on white columns,
     * tall arched windows down the sides, a chimney. Laid on the footprint's box (s east, d south; Main is east).
     */
    nkMethodist(acc, b) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const W = x1 - x0, D = z1 - z0;                 // ~26 x 19
        const brick = C(0x7c3a2d), brickDk = C(0x6a3126), stone = C(0xcfc7b5), white = C(0xf0efe9), roofC = C(0x5f6367), glass = C(0x4a5f6a);
        const STAIN = [C(0x6f8a6a), C(0xa58a4a), C(0x6c5a80)];
        const E = 6.6;
        const P = (s, y, d) => ({ x: x0 + s, y, z: z0 + d });
        const tb = frame(x0, z0, 1, 0);                 // (s east, d south)
        const wall = (sa, da, ux, uz) => (s, y, d) => P(sa + ux * s - uz * d, y, da + uz * s + ux * d);
        const sides = { N: [wall(W, 0, -1, 0), W], W: [wall(0, 0, 0, 1), D], S: [wall(0, D, 1, 0), W - 5], E: [wall(W, D - 5, 0, -1), D - 5] };
        for (const [k, [at, L]] of Object.entries(sides)) {
            wallFace(acc, 'brick_p', brickDk, at, 0, L, 0, 0.7);
            wallFace(acc, 'brick_p', brick, at, 0, L, 0.7, E);
            box(acc, 'trim', white, at, -0.2, L + 0.2, E - 0.3, E, 0, 0.35, 'back');
            if (k === 'E') continue;
            for (let s = 2.2; s < L - 1.5; s += 3.2) {
                const pts = [];
                for (let q = 0; q <= 8; q++) { const a = Math.PI - (q / 8) * Math.PI; pts.push(at(s + Math.cos(a) * 0.5, 4.6 + Math.sin(a) * 0.5, 0.06)); }
                quadOut(acc, 'trim', white, [at(s - 0.62, 1.6, 0.03), at(s + 0.62, 1.6, 0.03), at(s + 0.62, 4.65, 0.03), at(s - 0.62, 4.65, 0.03)], at(s, 3, -1));
                quadOut(acc, 'trim', STAIN[Math.round(s) % 3], [at(s - 0.5, 1.7, 0.06), at(s + 0.5, 1.7, 0.06), at(s + 0.5, 4.6, 0.06), at(s - 0.5, 4.6, 0.06)], at(s, 3, -1));
                polyOut(acc, 'trim', STAIN[Math.round(s) % 3], [at(s - 0.5, 4.6, 0.06), ...pts.slice(1, -1), at(s + 0.5, 4.6, 0.06)], at(s, 3, -1));
                box(acc, 'trim', stone, at, s - 0.7, s + 0.7, 1.45, 1.6, 0, 0.12, 'back');
            }
        }
        // the big hipped roof over it all
        const ov = 0.4, R = 4.2;
        const roof = (pts) => acc.poly('roof', pts.map((p) => ({ ...p, u: p.x * 0.25, v: p.z * 0.25 })), roofC);
        const hx0 = -ov, hx1 = W + ov, hz0 = -ov, hz1 = D + ov, inset = (hz1 - hz0) / 2;
        roof([P(hx0, E, hz0), P(hx1, E, hz0), P(hx1 - inset, E + R, hz0 + inset), P(hx0 + inset, E + R, hz0 + inset)]);
        roof([P(hx0, E, hz1), P(hx1, E, hz1), P(hx1 - inset, E + R, hz1 - inset), P(hx0 + inset, E + R, hz1 - inset)]);
        roof([P(hx0, E, hz0), P(hx0, E, hz1), P(hx0 + inset, E + R, hz0 + inset)]);
        roof([P(hx1, E, hz0), P(hx1, E, hz1), P(hx1 - inset, E + R, hz0 + inset)]);
        // the sanctuary's cross-gable to Main: span d 3..13, its ridge east from the middle
        const g0 = 3, g1 = 13.5, gm = (g0 + g1) / 2, GR = 4.8;
        roof([P(W / 2, E, g0 - ov), P(W + 0.6, E, g0 - ov), P(W + 0.6, E + GR, gm), P(W / 2, E + GR, gm)]);
        roof([P(W / 2, E, g1 + ov), P(W + 0.6, E, g1 + ov), P(W + 0.6, E + GR, gm), P(W / 2, E + GR, gm)]);
        const ge = wall(W, g1, 0, -1);                  // the gable's face, s north from d g1
        quadOut(acc, 'brick_p', brick, [{ ...ge(0, E, 0), u: 0, v: 2.5 }, { ...ge(g1 - g0, E, 0), u: 2.8, v: 2.5 }, { ...ge((g1 - g0) / 2, E + GR, 0), u: 1.4, v: 4.4 }], ge(5, E, -1));
        ribbon(acc, 'trim', white, ge, [[-0.6, E - 0.25], [(g1 - g0) / 2, E + GR - 0.05], [g1 - g0 + 0.6, E - 0.25]], 0.2, 0, 0.4);
        // its great window: three arched lights under one arch, stone surround
        const gc = (g1 - g0) / 2;
        const archPts = (s, w, yb, ys, d) => { const p = [ge(s - w / 2, yb, d), ge(s + w / 2, yb, d)]; for (let q = 0; q <= 10; q++) { const a = (q / 10) * Math.PI; p.push(ge(s + Math.cos(a) * w / 2, ys + Math.sin(a) * w / 2, d)); } return p; };
        polyOut(acc, 'trim', stone, archPts(gc, 4.2, 1.4, 6.2, 0.04), ge(gc, 4, -1));
        polyOut(acc, 'trim', glass, archPts(gc, 3.7, 1.6, 6.2, 0.08), ge(gc, 4, -1));
        for (const o of [-1.25, 0, 1.25]) box(acc, 'trim', white, ge, gc + o + 0.6 - 0.06, gc + o + 0.6 + 0.06, 1.6, 6.2 + (o ? 1.2 : 1.85), 0, 0.12, 'back');
        // the corner tower (s W-5..W, d D-5..D), its stone bands, louvres and crenellations
        const TS = W - 5, TD = D - 5, TH = 16.5;
        box(acc, 'brick_p', brick, tb, TS, W, 0, TH, TD, D);
        for (const y of [0.7, 6.4, 12.2]) box(acc, 'trim', stone, tb, TS - 0.08, W + 0.08, y - 0.15, y, TD - 0.08, D + 0.08);
        box(acc, 'trim', stone, tb, TS - 0.15, W + 0.15, TH - 0.25, TH, TD - 0.15, D + 0.15);
        for (const [s, d] of [[TS, TD], [W - 1, TD], [TS, D - 1], [W - 1, D - 1], [TS + 2, TD], [TS + 2, D - 1], [TS, TD + 2], [W - 1, TD + 2]]) box(acc, 'brick_p', brick, tb, s, s + 1, TH, TH + 1.1, d, d + 1);
        for (const o of [1.7, 3.3]) {
            for (const [a, c] of [[0.4, 13.1], [0.3, 13.2]]) {
                const col = a > 0.35 ? white : C(0x2b2e31), dd = a > 0.35 ? 0.05 : 0.08, top = c + (a > 0.35 ? 2.3 : 2.1);
                box(acc, 'trim', col, tb, TS + o - a, TS + o + a, c, top, D, D + dd);           // south
                box(acc, 'trim', col, tb, TS + o - a, TS + o + a, c, top, TD - dd, TD);         // north
                box(acc, 'trim', col, tb, W, W + dd, c, top, TD + o - a, TD + o + a);           // east
                box(acc, 'trim', col, tb, TS - dd, TS, c, top, TD + o - a, TD + o + a);         // west
            }
        }
        box(acc, 'trim', white, tb, TS + 2.2, TS + 2.8, 8.8, 10.2, D, D + 0.06);
        box(acc, 'trim', white, tb, W, W + 0.06, 8.8, 10.2, TD + 2.2, TD + 2.8);
        // the entrance porches: on Main north of the gable, on German west of the tower
        const porch = (at, s, w) => {
            for (const o of [-w / 2 + 0.2, w / 2 - 0.2]) prism(acc, 'trim', white, at, s + o, 2.2, 0.16, 0, 2.9, 8);
            box(acc, 'trim', white, at, s - w / 2, s + w / 2, 2.9, 3.3, 0, 2.6);
            const ridge = (pts) => acc.poly('roof', pts, roofC);
            ridge([at(s - w / 2 - 0.2, 3.3, 2.8), at(s, 4.6, 2.8), at(s, 4.6, -0.1), at(s - w / 2 - 0.2, 3.3, -0.1)]);
            ridge([at(s + w / 2 + 0.2, 3.3, 2.8), at(s, 4.6, 2.8), at(s, 4.6, -0.1), at(s + w / 2 + 0.2, 3.3, -0.1)]);
            quadOut(acc, 'trim', white, [at(s - w / 2, 3.3, 2.75), at(s + w / 2, 3.3, 2.75), at(s, 4.5, 2.75)], at(s, 3.5, 0));
            box(acc, 'trim', C(0x6b2a24), at, s - 0.55, s + 0.55, 0, 2.3, 0, 0.08, 'back');   // the red door
        };
        porch(sides.E[0], D - 5 - 1.6, 2.6);
        porch(sides.S[0], TS - 2.2, 2.6);
        box(acc, 'brick_p', brickDk, tb, 8, 9.2, E, E + 5.8, 7, 8.2);   // chimney
    },

    /**
     * New Knoxville Local School, S Main (references/school.png): three storeys of tan-orange brick on a darker base,
     * flat-roofed, a limestone band under the coping, brick pilasters between window bays, banks of dark-framed windows
     * on each floor. Follows its footprint.
     */
    nkSchool(acc, b, kit) {
        const brick = C(0xe0975f), base = C(0xa36848), stone = C(0xdcd0b8), frameC = C(0x34312e), glass = C(0x51606a);
        const H = 12.6;
        shell(acc, kit, b.ring, 'brick_p', brick, 0, H, C(0x8a8d90), ({ at, L }) => {
            wallFace(acc, 'brick_p', base, at, 0, L, 0, 1.0, 0.01);
            box(acc, 'trim', stone, at, -0.05, L + 0.05, H - 1.25, H - 0.95, 0, 0.08, 'back');
            box(acc, 'trim', stone, at, -0.1, L + 0.1, H - 0.05, H + 0.25, -0.05, 0.12);
            if (L < 5) return;
            // bays of three windows between pilasters
            const bays = Math.max(1, Math.round(L / 7.5)), bw = L / bays;
            for (let k = 0; k <= bays; k++) box(acc, 'brick_p', brick.clone().multiplyScalar(0.93), at, Math.max(0, k * bw - 0.35), Math.min(L, k * bw + 0.35), 1.0, H - 1.25, 0, 0.18, 'back');
            for (let k = 0; k < bays; k++) {
                const c = (k + 0.5) * bw, n = bw > 6 ? 3 : bw > 3.5 ? 2 : 1, w = Math.min(1.5, (bw - 1.4) / n - 0.25);
                if (w < 0.6) continue;
                for (let j = 0; j < n; j++) {
                    const s = c + (j - (n - 1) / 2) * (w + 0.3);
                    for (const [ya, yb] of [[1.4, 3.3], [5.0, 7.1], [8.5, 10.6]]) {
                        win(acc, at, s, w, ya, yb, frameC, glass, stone);
                        box(acc, 'trim', frameC, at, s - w / 2, s + w / 2, ya + (yb - ya) * 0.62, ya + (yb - ya) * 0.62 + 0.06, 0, 0.08, 'back');
                    }
                }
            }
        });
    },

    /**
     * Main St. Restaurant, N Main (references/mainstreet1-4.png): a one-storey painted block diner, blue-grey, under a
     * white overhanging flat roof edge; red doors and Rangers banners on the front, the red mustang roundel, a brown
     * wood rail round the front patio, the drive-thru window down the side ("DRIVE THRU / BEER - PIZZA - ICE CREAM"),
     * the lit pole sign at the corner, kitchen vents on the roof.
     */
    nkMainStRest(acc, b, kit) {
        const ring = b.ring;
        const paint = C(0xa3aeb8), white = C(0xeeeeea), red = C(0xa8262a), wood = C(0x6b3a2a), glass = C(0x3e4c58);
        const H = 3.5;
        shell(acc, kit, ring, 'concrete_p', paint, 0, H, C(0x8e9295), ({ at, L }) => {
            box(acc, 'trim', white, at, -0.45, L + 0.45, H - 0.15, H + 0.4, 0, 0.45);      // the white fascia, overhanging
        });
        const f = edgeOut(ring, kit.front), at = f.at, L = f.L;
        // the front: banners, windows, the roundel, the door
        box(acc, 'trim', red, at, 0.5, 1.6, 0.8, 2.8, 0, 0.06, 'back');
        win(acc, at, 2.8, 1.4, 1.1, 2.4, white, glass);
        box(acc, 'trim', C(0x1d1d1f), at, 4.0, 4.9, 0.8, 2.8, 0, 0.06, 'back');
        for (let k = 0; k < 16; k++) {
            const a0 = (k / 16) * Math.PI * 2, a1 = ((k + 1) / 16) * Math.PI * 2, cs = L * 0.55, cy = 2.1;
            quadOut(acc, 'trim', C(0x1d1d1f), [at(cs, cy, 0.05), at(cs + Math.cos(a0) * 0.85, cy + Math.sin(a0) * 0.85, 0.05), at(cs + Math.cos(a1) * 0.85, cy + Math.sin(a1) * 0.85, 0.05)], at(cs, cy, -1));
            quadOut(acc, 'trim', red, [at(cs, cy, 0.07), at(cs + Math.cos(a0) * 0.7, cy + Math.sin(a0) * 0.7, 0.07), at(cs + Math.cos(a1) * 0.7, cy + Math.sin(a1) * 0.7, 0.07)], at(cs, cy, -1));
        }
        win(acc, at, L * 0.72, 1.2, 1.2, 2.4, white, glass);
        box(acc, 'trim', red, at, L - 2.2, L - 1.3, 0, 2.2, 0, 0.07, 'back');
        win(acc, at, L - 0.7, 0.6, 1.0, 2.3, white, glass);
        // the patio rail
        for (const [sa, sb, da, db] of [[0.3, L - 2.6, 3.6, 3.6], [0.3, 0.3, 0.3, 3.6], [L - 2.6, L - 2.6, 0.3, 3.6]]) {
            const len = Math.hypot(sb - sa, db - da), n = Math.max(1, Math.round(len / 1.8));
            for (let k = 0; k <= n; k++) { const t = k / n; box(acc, 'trim', wood, at, sa + (sb - sa) * t - 0.07, sa + (sb - sa) * t + 0.07, 0, 1.05, da + (db - da) * t - 0.07, da + (db - da) * t + 0.07); }
            const o = at(sa, 0, da), e = at(sb, 0, db), ln = Math.hypot(e.x - o.x, e.z - o.z) || 1;
            const rf = frame(o.x, o.z, (e.x - o.x) / ln, (e.z - o.z) / ln);
            for (const y of [0.5, 0.95]) box(acc, 'trim', wood, rf, 0, ln, y, y + 0.09, -0.04, 0.04);
        }
        // the pole sign at the corner by the drive
        const ps = L + 1.2, pd = 2.0;
        box(acc, 'trim', C(0x2a2a2c), at, ps - 0.12, ps + 0.12, 0, 5.2, pd - 0.12, pd + 0.12);
        // (its faces up and down Main, as the photos; read left to right: d falling on the +s face, rising on the -s one)
        box(acc, 'trim', C(0xe8e2cc), at, ps - 0.2, ps + 0.2, 5.2, 7.4, pd - 0.95, pd + 0.95);
        kit.sign('Main St. Restaurant', { bg: '#efe8cf', fg: '#1a1a1a' }, [at(ps + 0.21, 5.3, pd + 0.9), at(ps + 0.21, 5.3, pd - 0.9), at(ps + 0.21, 7.3, pd - 0.9), at(ps + 0.21, 7.3, pd + 0.9)]);
        kit.sign('Main St. Restaurant', { bg: '#efe8cf', fg: '#1a1a1a' }, [at(ps - 0.21, 5.3, pd - 0.9), at(ps - 0.21, 5.3, pd + 0.9), at(ps - 0.21, 7.3, pd + 0.9), at(ps - 0.21, 7.3, pd - 0.9)]);
        // the drive-thru side: the edge next round the ring from the front, whichever side is longer
        let best = null;
        for (let i = 0; i < ring.length; i++) {
            if (i === kit.front) continue;
            const e = edgeOut(ring, i);
            if (Math.abs(e.nx * f.nx + e.nz * f.nz) < 0.3 && (!best || e.L > best.L)) best = e;
        }
        if (best) {
            const s0 = best.L * 0.25, s1 = Math.min(best.L - 1.5, s0 + 6);
            kit.sign('Drive Thru', { bare: true, fg: '#b3202a' }, [best.at(s0, 1.6, 0.05), best.at(s1, 1.6, 0.05), best.at(s1, 2.6, 0.05), best.at(s0, 2.6, 0.05)]);
            kit.sign('Beer - Pizza - Ice Cream', { bare: true, fg: '#b3202a' }, [best.at(s0, 1.1, 0.05), best.at(s1, 1.1, 0.05), best.at(s1, 1.55, 0.05), best.at(s0, 1.55, 0.05)]);
            win(acc, best.at, best.L - 1.0, 0.9, 1.0, 2.2, red, glass);
        }
        // roof vents
        let cx = 0, cz = 0;
        for (const [x, z] of ring) { cx += x; cz += z; }
        cx /= ring.length; cz /= ring.length;
        const rf = frame(cx, cz, 1, 0);
        prism(acc, 'trim', C(0xc9cbcc), rf, -2, 1, 0.35, H, H + 0.9, 10);
        prism(acc, 'trim', C(0xc9cbcc), rf, 2.5, -1.5, 0.3, H, H + 0.7, 10);
    },

    /** Village Market, the Marathon on S Main (references/marathon.png): a one-storey silver metal-sided store under a red awning, glass doors. */
    nkMarathonStore(acc, b, kit) {
        const metal = C(0xd3d6d8), red = C(0xc8262c), glass = C(0x2f3a44), frameC = C(0x3a3c40);
        const H = 4.6;
        shell(acc, kit, b.ring, 'metal', metal, 0, H, C(0x9a9ea2), ({ at, L }) => box(acc, 'trim', C(0xe4e6e7), at, -0.1, L + 0.1, H - 0.25, H + 0.15, 0, 0.12));
        const { at, L } = edgeOut(b.ring, kit.front);
        const a0 = L * 0.12, a1 = L * 0.66;
        // the glass front under the awning
        for (let s = a0 + 0.8; s < a1 - 0.5; s += 1.6) win(acc, at, s, 1.3, 0.3, 2.4, frameC, glass);
        // the red awning, sloping out
        acc.poly('awning', [at(a0, 2.75, 1.1), at(a1, 2.75, 1.1), at(a1, 3.9, 0.02), at(a0, 3.9, 0.02)], red);
        kit.sign('Village Market', { bare: true, fg: '#ffffff' }, [at(a0 + 1.5, 3.05, 0.78), at(a1 - 1.5, 3.05, 0.78), at(a1 - 1.5, 3.6, 0.27), at(a0 + 1.5, 3.6, 0.27)]);
        box(acc, 'trim', C(0xf3f3f1), at, L - 2.4, L - 1.4, 0, 1.6, 0.1, 0.9);   // the ice chest
    },

    /** The Marathon canopy (references/marathon.png): white columns, a white fascia with the blue band and red line, MARATHON on each side, two pump islands; the pole sign by the street. */
    nkMarathonCanopy(acc, b, kit) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const white = C(0xf4f4f2), blue = C(0x1c3f94), red = C(0xd2232a), grey = C(0x9da1a5);
        const tb = frame(x0, z0, 1, 0), W = x1 - x0, D = z1 - z0, Y0 = 4.7, Y1 = 5.75, ov = 1.2;
        box(acc, 'trim', white, tb, -ov, W + ov, Y0, Y1, -ov, D + ov);
        for (const [s0, s1, d0, d1] of [[-ov, W + ov, -ov - 0.02, -ov], [-ov, W + ov, D + ov, D + ov + 0.02]]) {
            box(acc, 'trim', blue, tb, s0, s1, Y0 + 0.35, Y0 + 0.75, d0, d1);
            box(acc, 'trim', red, tb, s0, s1, Y0 + 0.2, Y0 + 0.28, d0, d1);
        }
        for (const [s0, s1, d0, d1] of [[-ov - 0.02, -ov, -ov, D + ov], [W + ov, W + ov + 0.02, -ov, D + ov]]) {
            box(acc, 'trim', blue, tb, s0, s1, Y0 + 0.35, Y0 + 0.75, d0, d1);
            box(acc, 'trim', red, tb, s0, s1, Y0 + 0.2, Y0 + 0.28, d0, d1);
        }
        const st = { bg: '#f4f4f2', fg: '#1c3f94' };
        const sg = (q) => kit.sign('Marathon', st, q);
        sg([tb(W / 2 - 3, Y0 + 0.3, D + ov + 0.04), tb(W / 2 + 3, Y0 + 0.3, D + ov + 0.04), tb(W / 2 + 3, Y1 - 0.08, D + ov + 0.04), tb(W / 2 - 3, Y1 - 0.08, D + ov + 0.04)]);
        sg([tb(W / 2 + 3, Y0 + 0.3, -ov - 0.04), tb(W / 2 - 3, Y0 + 0.3, -ov - 0.04), tb(W / 2 - 3, Y1 - 0.08, -ov - 0.04), tb(W / 2 + 3, Y1 - 0.08, -ov - 0.04)]);
        sg([tb(W + ov + 0.04, Y0 + 0.3, D / 2 + 3), tb(W + ov + 0.04, Y0 + 0.3, D / 2 - 3), tb(W + ov + 0.04, Y1 - 0.08, D / 2 - 3), tb(W + ov + 0.04, Y1 - 0.08, D / 2 + 3)]);
        // two islands along the canopy, a column and two pumps on each
        for (const s of [W * 0.28, W * 0.72]) {
            box(acc, 'concrete_p', C(0xc9c7c1), tb, s - 0.6, s + 0.6, 0, 0.18, 0.8, D - 0.8);
            box(acc, 'trim', white, tb, s - 0.22, s + 0.22, 0.18, Y0, D / 2 - 0.22, D / 2 + 0.22);
            for (const d of [1.8, D - 1.8]) {
                box(acc, 'trim', white, tb, s - 0.35, s + 0.35, 0.18, 1.9, d - 0.45, d + 0.45);
                box(acc, 'trim', blue, tb, s - 0.36, s + 0.36, 0.5, 1.2, d - 0.46, d + 0.46);
                box(acc, 'trim', grey, tb, s - 0.2, s + 0.2, 1.3, 1.7, d - 0.47, d + 0.47);
            }
        }
        // the pole sign out by Main (east of the canopy)
        const ps = W + 9, pd = D + 2;
        box(acc, 'trim', C(0xdcdcdc), tb, ps - 0.18, ps + 0.18, 0, 7.5, pd - 0.18, pd + 0.18);
        box(acc, 'trim', blue, tb, ps - 0.25, ps + 0.25, 7.5, 10.6, pd - 1.1, pd + 1.1);
        kit.sign('Marathon', { bg: '#1c3f94', fg: '#ffffff' }, [tb(ps + 0.27, 8.8, pd + 1.05), tb(ps + 0.27, 8.8, pd - 1.05), tb(ps + 0.27, 10.5, pd - 1.05), tb(ps + 0.27, 10.5, pd + 1.05)]);
        kit.sign('Marathon', { bg: '#1c3f94', fg: '#ffffff' }, [tb(ps - 0.27, 8.8, pd - 1.05), tb(ps - 0.27, 8.8, pd + 1.05), tb(ps - 0.27, 10.5, pd + 1.05), tb(ps - 0.27, 10.5, pd - 1.05)]);
        box(acc, 'trim', C(0x26282b), tb, ps - 0.24, ps + 0.24, 7.6, 8.6, pd - 1.0, pd + 1.0);   // the price board
    },

    /**
     * Katterheinrich Chevrolet, S Main (references/chevrolet.png): white painted block with a blue band round it under a
     * grey metal roof, the showroom at the Main Street end (tall windows, blue awnings, a stepped parapet with the
     * Chevrolet sign), the Chevrolet pylon sign in the lot.
     */
    nkChevy(acc, b, kit) {
        const white = C(0xeef0f0), blue = C(0x1f56a8), glass = C(0x384652);
        const H = 4.9;
        shell(acc, kit, b.ring, 'concrete_p', white, 0, H, C(0x8f969c), ({ at, L }) => {
            box(acc, 'trim', blue, at, -0.02, L + 0.02, 3.3, 3.75, 0, 0.06, 'back');
            box(acc, 'trim', C(0xdfe2e3), at, -0.05, L + 0.05, H - 0.05, H + 0.2, -0.05, 0.12);
        });
        const { at, L } = edgeOut(b.ring, kit.front);
        // the showroom at the north end of the Main Street face
        const s1 = Math.min(L, 14);
        box(acc, 'concrete_p', white, at, 0, s1, H, 6.6, -0.3, 0);
        box(acc, 'concrete_p', white, at, 3, s1 - 3, 6.6, 7.4, -0.3, 0);
        box(acc, 'trim', blue, at, 0, s1, 5.4, 5.75, 0, 0.06, 'back');
        kit.sign('Chevrolet', { bg: '#eef0f0', fg: '#1f56a8' }, [at(3.4, 5.85, 0.05), at(s1 - 3.4, 5.85, 0.05), at(s1 - 3.4, 7.2, 0.05), at(3.4, 7.2, 0.05)]);
        for (let s = 1.6; s < s1 - 1; s += 2.6) win(acc, at, s, 1.8, 0.4, 2.9, C(0xd8dcde), glass);
        acc.poly('awning', [at(0.3, 2.9, 1.1), at(s1 - 0.3, 2.9, 1.1), at(s1 - 0.3, 3.3, 0.02), at(0.3, 3.3, 0.02)], blue);
        for (let s = s1 + 3; s < L - 2; s += 7) win(acc, at, s, 1.2, 1.0, 2.4, C(0xd8dcde), glass);
        // the pylon out in the lot, past the showroom's end
        const ps = -6, pd = 3;
        for (const o of [-0.7, 0.7]) box(acc, 'trim', C(0x1d1d1f), at, ps + o - 0.15, ps + o + 0.15, 0, 4.2, pd - 0.15, pd + 0.15);
        box(acc, 'trim', C(0xb7bcbf), at, ps - 1.5, ps + 1.5, 0, 0.5, pd - 0.5, pd + 0.5);
        box(acc, 'trim', C(0x1d1d1f), at, ps - 1.25, ps + 1.25, 4.2, 7.6, pd - 0.2, pd + 0.2);
        kit.sign('Chevrolet', { bg: '#f4f4f2', fg: '#1f56a8' }, [at(ps - 1.15, 5.3, pd + 0.22), at(ps + 1.15, 5.3, pd + 0.22), at(ps + 1.15, 7.5, pd + 0.22), at(ps - 1.15, 7.5, pd + 0.22)]);
        kit.sign('Katterheinrich', { bg: '#1d1d1f', fg: '#ffffff' }, [at(ps - 1.15, 4.4, pd + 0.22), at(ps + 1.15, 4.4, pd + 0.22), at(ps + 1.15, 5.15, pd + 0.22), at(ps - 1.15, 5.15, pd + 0.22)]);
        kit.sign('Chevrolet', { bg: '#f4f4f2', fg: '#1f56a8' }, [at(ps + 1.15, 5.3, pd - 0.22), at(ps - 1.15, 5.3, pd - 0.22), at(ps - 1.15, 7.5, pd - 0.22), at(ps + 1.15, 7.5, pd - 0.22)]);
    }
};
