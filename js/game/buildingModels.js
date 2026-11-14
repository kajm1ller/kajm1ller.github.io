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
    }
};
