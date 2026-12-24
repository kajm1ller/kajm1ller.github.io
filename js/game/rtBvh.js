/**
 * js/game/rtBvh.js
 *
 * The bounding volume tree the Photorealistic setting's rays go through (photoFx.js), and turning the map near you into
 * the triangles it holds. No three.js: it runs in rtWorker.js, and in node for the tests (rtBvh.test.js).
 *
 *   const { nodes, tris } = buildBvh(triangleArray);     // texture-ready Float32Arrays (RGBA texels)
 *   traceBvh(bvh, [ox, oy, oz], [dx, dy, dz], tMax)      // what the shader does, in JS (tests)
 *
 * A triangle in (STRIDE floats): v0.xyz, v1.xyz, v2.xyz, albedo (packed), emission (packed), soft (1: leaves, that let
 * some light through and are only met from outside).
 * tris out: 3 texels each: [v0, albedo] [edge1, emission] [edge2, soft].
 * nodes out: 4 texels each: [left min, link] [left max, count] [right min, link] [right max, count]. count 0: link is a
 * node; else a leaf of `count` triangles from `link`. Node 0 is the root.
 */
export const STRIDE = 12;
export const LEAF = 4;
export const MAX_DEPTH = 40;         // (the shader's stack)
const BINS = 14, MEDIAN_FROM = 20;   // below this depth halves by count: 2^20 triangles more at most

const enc = (v) => Math.max(0, Math.min(255, Math.round(Math.sqrt(Math.max(0, v)) * 255)));
/** A linear colour 0..1 in one float (8 bits each, square-root coded). */
export const packColor = (r, g, b) => enc(r) * 65536 + enc(g) * 256 + enc(b);
export const unpackColor = (n) => [Math.floor(n / 65536), Math.floor(n / 256) % 256, n % 256].map((v) => (v / 255) ** 2);

export function buildBvh(src) {
    const n = Math.floor(src.length / STRIDE);
    const order = new Uint32Array(n), bmin = new Float32Array(n * 3), bmax = new Float32Array(n * 3), cen = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        order[i] = i;
        for (let a = 0; a < 3; a++) {
            const p = src[i * STRIDE + a], q = src[i * STRIDE + 3 + a], r = src[i * STRIDE + 6 + a];
            const lo = Math.min(p, q, r), hi = Math.max(p, q, r);
            bmin[i * 3 + a] = lo; bmax[i * 3 + a] = hi; cen[i * 3 + a] = (lo + hi) / 2;
        }
    }
    const nodes = [];
    const boxOf = (from, to) => {
        const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (let i = from; i < to; i++) {
            const t = order[i] * 3;
            for (let a = 0; a < 3; a++) { if (bmin[t + a] < b[a]) b[a] = bmin[t + a]; if (bmax[t + a] > b[3 + a]) b[3 + a] = bmax[t + a]; }
        }
        return b;
    };
    const cnt = new Uint32Array(BINS), blo = new Float64Array(BINS * 3), bhi = new Float64Array(BINS * 3), rightArea = new Float64Array(BINS);
    const area = (x, y, z) => x * y + y * z + z * x;
    /** Splits order[from, to) in two; returns the first of the second half. */
    const split = (from, to, depth) => {
        const c0 = [Infinity, Infinity, Infinity], c1 = [-Infinity, -Infinity, -Infinity];
        for (let i = from; i < to; i++) for (let a = 0; a < 3; a++) { const v = cen[order[i] * 3 + a]; if (v < c0[a]) c0[a] = v; if (v > c1[a]) c1[a] = v; }
        let best = Infinity, bestAxis = -1, bestBin = 0;
        if (depth < MEDIAN_FROM) for (let axis = 0; axis < 3; axis++) {
            const w = c1[axis] - c0[axis];
            if (!(w > 1e-6)) continue;
            cnt.fill(0); blo.fill(Infinity); bhi.fill(-Infinity);
            const k = BINS / w * 0.99999;
            for (let i = from; i < to; i++) {
                const t = order[i] * 3, b = Math.floor((cen[t + axis] - c0[axis]) * k);
                cnt[b]++;
                for (let a = 0; a < 3; a++) { if (bmin[t + a] < blo[b * 3 + a]) blo[b * 3 + a] = bmin[t + a]; if (bmax[t + a] > bhi[b * 3 + a]) bhi[b * 3 + a] = bmax[t + a]; }
            }
            let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, m = 0;
            const grow = (b) => {
                if (!cnt[b]) return;
                m += cnt[b];
                x0 = Math.min(x0, blo[b * 3]); y0 = Math.min(y0, blo[b * 3 + 1]); z0 = Math.min(z0, blo[b * 3 + 2]);
                x1 = Math.max(x1, bhi[b * 3]); y1 = Math.max(y1, bhi[b * 3 + 1]); z1 = Math.max(z1, bhi[b * 3 + 2]);
            };
            for (let b = BINS - 1; b > 0; b--) { grow(b); rightArea[b] = m ? m * area(x1 - x0, y1 - y0, z1 - z0) : 0; }
            x0 = y0 = z0 = Infinity; x1 = y1 = z1 = -Infinity; m = 0;
            for (let b = 0; b < BINS - 1; b++) {
                grow(b);
                if (!m || m === to - from) continue;
                const cost = m * area(x1 - x0, y1 - y0, z1 - z0) + rightArea[b + 1];
                if (cost < best) { best = cost; bestAxis = axis; bestBin = b; }
            }
        }
        if (bestAxis >= 0) {
            const k = BINS / (c1[bestAxis] - c0[bestAxis]) * 0.99999, lo = c0[bestAxis];
            let i = from, j = to - 1;
            while (i <= j) {
                if (Math.floor((cen[order[i] * 3 + bestAxis] - lo) * k) <= bestBin) i++;
                else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
            }
            if (i > from && i < to) return i;
        }
        // all in one place, or very deep: halves along the longest side
        let axis = 0;
        for (let a = 1; a < 3; a++) if (c1[a] - c0[a] > c1[axis] - c0[axis]) axis = a;
        order.subarray(from, to).sort((p, q) => cen[p * 3 + axis] - cen[q * 3 + axis]);
        return (from + to) >> 1;
    };
    const EMPTY = [1e30, 1e30, 1e30, -1e30, -1e30, -1e30];
    const put = (at, side, box, link, count) => {
        const o = at * 16 + side * 8;
        nodes[o] = box[0]; nodes[o + 1] = box[1]; nodes[o + 2] = box[2]; nodes[o + 3] = link;
        nodes[o + 4] = box[3]; nodes[o + 5] = box[4]; nodes[o + 6] = box[5]; nodes[o + 7] = count;
    };
    let made = 1, deepest = 1;
    for (let i = 0; i < 16; i++) nodes.push(0);
    const todo = [[0, 0, n, 0]];
    while (todo.length) {
        const [at, from, to, depth] = todo.pop();
        if (depth + 1 > deepest) deepest = depth + 1;
        if (to - from <= LEAF) {       // (only a root this small gets here)
            put(at, 0, to > from ? boxOf(from, to) : EMPTY, from, Math.max(1, to - from));
            put(at, 1, EMPTY, 0, 1);
            continue;
        }
        const mid = split(from, to, depth);
        [[from, mid], [mid, to]].forEach(([a, b], side) => {
            const box = boxOf(a, b);
            if (b - a <= LEAF) { put(at, side, box, a, b - a); return; }
            const child = made++;
            for (let i = 0; i < 16; i++) nodes.push(0);
            put(at, side, box, child, 0);
            todo.push([child, a, b, depth + 1]);
        });
    }
    const tris = new Float32Array(Math.max(1, n) * 12);
    for (let i = 0; i < n; i++) {
        const s = order[i] * STRIDE, o = i * 12;
        for (let a = 0; a < 3; a++) {
            tris[o + a] = src[s + a];
            tris[o + 4 + a] = src[s + 3 + a] - src[s + a];
            tris[o + 8 + a] = src[s + 6 + a] - src[s + a];
        }
        tris[o + 3] = src[s + 9]; tris[o + 7] = src[s + 10]; tris[o + 11] = src[s + 11];
    }
    return { nodes: Float32Array.from(nodes), tris, count: n, depth: deepest };
}

/** The nearest triangle a ray meets: { t, tri } or null. (As the shader's rtTrace.) */
export function traceBvh({ nodes, tris, count }, o, d, tMax = Infinity) {
    if (!count) return null;
    const inv = d.map((v) => 1 / (Math.abs(v) < 1e-9 ? 1e-9 : v));
    let best = tMax, tri = -1;
    const box = (p) => {
        let near = 0, far = best;
        for (let a = 0; a < 3; a++) {
            const x = (nodes[p + a] - o[a]) * inv[a], y = (nodes[p + 4 + a] - o[a]) * inv[a];
            near = Math.max(near, Math.min(x, y)); far = Math.min(far, Math.max(x, y));
        }
        return near <= far ? near : Infinity;
    };
    const stack = [[0, 0]];
    while (stack.length) {
        const [link, n] = stack.pop();
        if (n) {
            for (let i = link; i < link + n; i++) {
                const k = i * 12, e1 = tris.subarray(k + 4, k + 7), e2 = tris.subarray(k + 8, k + 11);
                const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
                const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
                if (Math.abs(det) < 1e-12) continue;
                const s = [o[0] - tris[k], o[1] - tris[k + 1], o[2] - tris[k + 2]];
                const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
                if (u < 0 || u > 1) continue;
                const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
                const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
                if (v < 0 || u + v > 1) continue;
                const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
                if (t > 1e-6 && t < best) { best = t; tri = i; }
            }
            continue;
        }
        const p = link * 16, l = box(p), r = box(p + 8);
        const L = [nodes[p + 3], nodes[p + 7]], R = [nodes[p + 11], nodes[p + 15]];
        if (l <= r) { if (r < Infinity) stack.push(R); if (l < Infinity) stack.push(L); }
        else { if (l < Infinity) stack.push(L); stack.push(R); }
    }
    return tri < 0 ? null : { t: best, tri };
}

// An icosahedron: a tree's crown
const PHI = 1.618034, S0 = 1 / Math.hypot(1, PHI);
const ICO_V = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]].map((v) => v.map((x) => x * S0));
const ICO_F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];

/**
 * The triangles within `radius` of `focus`, relative to it.
 * @param {Map} geoms id -> { pos: Float32Array, idx: typed array | null, col: Uint8Array rgb (square-root coded) | null }
 * @param {{ id, m: number[16], groups: { start, count, alb: [r,g,b], emi: [r,g,b], vc }[] }[]} items   (vc: times the vertex colours)
 * @param {number[]} trees 9 each: centre xyz (world), radii xyz, colour rgb
 */
export function gatherTriangles(geoms, items, trees, focus, radius, max = 500000) {
    let out = new Float32Array(STRIDE * 65536), n = 0;
    const R2 = radius * radius, near2 = (radius * 0.45) ** 2;
    const room = () => { if ((n + 1) * STRIDE > out.length) { const b = new Float32Array(out.length * 2); b.set(out); out = b; } };
    for (const it of items) {
        const g = geoms.get(it.id);
        if (!g) continue;
        const { pos, idx, col } = g, m = it.m, total = idx ? idx.length : pos.length / 3;
        const tx = m[12] - focus[0], ty = m[13] - focus[1], tz = m[14] - focus[2];
        for (const gr of it.groups) {
            const end = Math.min(total, gr.start + gr.count);
            const emi = packColor(gr.emi[0], gr.emi[1], gr.emi[2]);
            for (let i = gr.start; i + 2 < end && n < max; i += 3) {
                const a = (idx ? idx[i] : i) * 3, b = (idx ? idx[i + 1] : i + 1) * 3, c = (idx ? idx[i + 2] : i + 2) * 3;
                const ax = pos[a] * m[0] + pos[a + 1] * m[4] + pos[a + 2] * m[8] + tx, az = pos[a] * m[2] + pos[a + 1] * m[6] + pos[a + 2] * m[10] + tz;
                const bx = pos[b] * m[0] + pos[b + 1] * m[4] + pos[b + 2] * m[8] + tx, bz = pos[b] * m[2] + pos[b + 1] * m[6] + pos[b + 2] * m[10] + tz;
                const cx = pos[c] * m[0] + pos[c + 1] * m[4] + pos[c + 2] * m[8] + tx, cz = pos[c] * m[2] + pos[c + 1] * m[6] + pos[c + 2] * m[10] + tz;
                // (the nearest its box comes to the focus: big triangles whose middle is far away still count)
                const nx = Math.max(Math.min(ax, bx, cx), 0, -Math.max(ax, bx, cx)), nz = Math.max(Math.min(az, bz, cz), 0, -Math.max(az, bz, cz));
                const d2 = nx * nx + nz * nz;
                if (d2 > R2) continue;
                const ay = pos[a] * m[1] + pos[a + 1] * m[5] + pos[a + 2] * m[9] + ty, by = pos[b] * m[1] + pos[b + 1] * m[5] + pos[b + 2] * m[9] + ty, cy = pos[c] * m[1] + pos[c + 1] * m[5] + pos[c + 2] * m[9] + ty;
                const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
                const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, ar2 = x * x + y * y + z * z;
                if (!(ar2 > 1e-10) || (d2 > near2 && ar2 < 0.09)) continue;      // (slivers; trim, when it's far off)
                room();
                const o = n++ * STRIDE;
                out[o] = ax; out[o + 1] = ay; out[o + 2] = az; out[o + 3] = bx; out[o + 4] = by; out[o + 5] = bz; out[o + 6] = cx; out[o + 7] = cy; out[o + 8] = cz;
                let r = gr.alb[0], gg = gr.alb[1], bb = gr.alb[2];
                if (col && gr.vc) { r *= (col[a] / 255) ** 2; gg *= (col[a + 1] / 255) ** 2; bb *= (col[a + 2] / 255) ** 2; }
                out[o + 9] = packColor(r, gg, bb); out[o + 10] = emi; out[o + 11] = 0;
            }
        }
    }
    for (let t = 0; t + 8 < trees.length; t += 9) {
        const x = trees[t] - focus[0], y = trees[t + 1] - focus[1], z = trees[t + 2] - focus[2];
        if (x * x + z * z > R2) continue;
        const alb = packColor(trees[t + 6], trees[t + 7], trees[t + 8]);
        for (const f of ICO_F) {
            room();
            const o = n++ * STRIDE;
            f.forEach((k, j) => {
                out[o + j * 3] = x + ICO_V[k][0] * trees[t + 3]; out[o + j * 3 + 1] = y + ICO_V[k][1] * trees[t + 4]; out[o + j * 3 + 2] = z + ICO_V[k][2] * trees[t + 5];
            });
            out[o + 9] = alb; out[o + 10] = 0; out[o + 11] = 1;
        }
    }
    return out.subarray(0, n * STRIDE);
}
