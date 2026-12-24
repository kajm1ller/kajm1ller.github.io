/**
 * js/game/roadWear.js
 *
 * What years of traffic do to a road, as one tiling map worked out at load: dips and heaves, long cracks, crazed
 * (alligator) patches, sealed cracks (smooth black tar), square repairs, stains. wetGround.js lays it over every asphalt
 * surface and the paint on it, two ways round at once so it doesn't look tiled; roadHeight() is the same map for the
 * wheels (game.html updateGroundFx: the car shakes over the bumps you see).
 *
 *   red, green: the slope along x and z (ROAD_WEAR.SLOPE at full); blue: how light it is (half: as it was); alpha: tar
 */
import * as THREE from 'three';

export const ROAD_WEAR = {
    SIZE: 16,            // m the map covers (it has to go into wetGround.js PUDDLE.PERIOD)
    TEXELS: 1024,
    SLOPE: 0.6           // the steepest slope it holds
};

function build() {
    const n = ROAD_WEAR.TEXELS, m = n / ROAD_WEAR.SIZE, mask = n - 1;      // m: texels to the metre
    const high = new Float32Array(n * n), tone = new Float32Array(n * n), tar = new Float32Array(n * n);   // high: metres
    let seed = 419;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const ease = (t) => t * t * (3 - 2 * t);
    const noise = (cells, up, light) => {
        const g = new Float32Array(cells * cells).map(() => rnd() * 2 - 1), at = new Int32Array(n), to = new Int32Array(n), k = new Float32Array(n);
        for (let i = 0; i < n; i++) { const u = i / n * cells; at[i] = Math.floor(u); to[i] = (at[i] + 1) % cells; k[i] = ease(u - at[i]); }
        for (let y = 0; y < n; y++) {
            const a = at[y] * cells, b = to[y] * cells, t = k[y];
            for (let x = 0; x < n; x++) {
                const i = at[x], j = to[x], s = k[x], p = g[a + i] + (g[a + j] - g[a + i]) * s, q = g[b + i] + (g[b + j] - g[b + i]) * s, v = p + (q - p) * t;
                high[y * n + x] += v * up; tone[y * n + x] += v * light;
            }
        }
    };
    noise(7, 0.012, 0.1);
    noise(19, 0.006, 0.08);
    noise(61, 0.0022, 0.06);
    noise(251, 0.0007, 0.05);

    // Square repairs: a hair higher or lower, newer (darker) or older, their edges sealed
    for (let r = 0; r < 5; r++) {
        const w = Math.round((0.8 + rnd() * 1.6) * m), h = Math.round((0.8 + rnd() * 2.6) * m), x0 = Math.floor(rnd() * n), y0 = Math.floor(rnd() * n);
        const up = (rnd() < 0.5 ? -1 : 1) * (0.005 + rnd() * 0.005), light = rnd() < 0.7 ? -0.2 - rnd() * 0.12 : 0.14;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const p = ((y0 + y) & mask) * n + ((x0 + x) & mask), edge = Math.min(x, y, w - 1 - x, h - 1 - y);
            high[p] += up * Math.min(1, edge / 3);
            tone[p] += edge < 2.5 ? -0.34 : light;
            if (edge < 2.5) tar[p] = 0.7;
        }
    }
    /** A round brush, wrapped round the map's edges. */
    const dab = (cx, cy, r, down, dark, seal) => {
        const R = Math.ceil(r + 1);
        for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
            const px = Math.floor(cx) + x, py = Math.floor(cy) + y, d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy), k = Math.max(0, Math.min(1, r + 0.5 - d));
            if (!k) continue;
            const p = (py & mask) * n + (px & mask);
            tone[p] = Math.min(tone[p], tone[p] * (1 - k) - dark * k);
            if (seal) tar[p] = Math.max(tar[p], k); else high[p] = Math.min(high[p], high[p] * (1 - k) - down * k);
        }
    };
    const crack = (x, y, a, length, wander, r, seal) => {
        const a0 = a;
        for (let d = 0; d < length; d += 0.8) {
            a += (rnd() - 0.5) * wander + (a0 - a) * 0.03;
            x += Math.cos(a) * 0.8; y += Math.sin(a) * 0.8;
            dab(x, y, r * (0.6 + rnd() * 0.7), 0.006, seal ? 0.42 : 0.5, seal);
            if (!seal && rnd() < 0.004) crack(x, y, a + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.7), length * 0.25, wander, r * 0.7, false);
        }
    };
    for (let i = 0; i < 9; i++) crack(rnd() * n, rnd() * n, Math.floor(rnd() * 4) * Math.PI / 2 + (rnd() - 0.5) * 0.7, (2 + rnd() * 6) * m, 0.5, 0.75, false);
    for (let i = 0; i < 4; i++) crack(rnd() * n, rnd() * n, Math.floor(rnd() * 4) * Math.PI / 2 + (rnd() - 0.5) * 0.4, (3 + rnd() * 5) * m, 0.22, 2.4, true);
    // Crazed: a net of cracks round cells a hand across, thinning out towards the rim
    for (let i = 0; i < 4; i++) {
        const cx = rnd() * n, cy = rnd() * n, R = (0.7 + rnd() * 0.8) * m, cell = 0.12 * m, N = Math.ceil(R / cell) + 1, pts = [];
        for (let v = -N; v <= N; v++) for (let u = -N; u <= N; u++) pts.push([(u + 0.1 + rnd() * 0.8) * cell, (v + 0.1 + rnd() * 0.8) * cell]);
        const W = 2 * N + 1;
        for (let y = -Math.floor(R); y < R; y++) for (let x = -Math.floor(R); x < R; x++) {
            const far = Math.hypot(x, y) / R;
            if (far > 1) continue;
            const u0 = Math.floor(x / cell) + N, v0 = Math.floor(y / cell) + N;
            let d1 = 1e9, d2 = 1e9;
            for (let v = Math.max(0, v0 - 1); v <= Math.min(W - 1, v0 + 1); v++) for (let u = Math.max(0, u0 - 1); u <= Math.min(W - 1, u0 + 1); u++) {
                const q = pts[v * W + u], d = Math.hypot(q[0] - x, q[1] - y);
                if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
            }
            const p = ((Math.floor(cy) + y) & mask) * n + ((Math.floor(cx) + x) & mask), k = Math.max(0, 1 - (d2 - d1) / 1.7) * Math.min(1, (1 - far) * 3);
            high[p] -= 0.005 * k + 0.006 * (1 - far * far);       // (the middle has sunk)
            tone[p] -= 0.42 * k + 0.05 * (1 - far);
        }
    }
    // Oil and coolant
    for (let i = 0; i < 16; i++) {
        const cx = rnd() * n, cy = rnd() * n, R = (0.08 + rnd() * 0.28) * m, dark = 0.1 + rnd() * 0.16;
        for (let y = -Math.ceil(R); y <= R; y++) for (let x = -Math.ceil(R); x <= R; x++) {
            const k = 1 - Math.hypot(x, y) / R;
            if (k > 0) tone[((Math.floor(cy) + y) & mask) * n + ((Math.floor(cx) + x) & mask)] -= dark * Math.min(1, k * 2.5);
        }
    }

    const out = new Uint8Array(n * n * 4), byte = (v) => Math.max(0, Math.min(255, Math.round(v))), slope = m / 2 / ROAD_WEAR.SLOPE * 127.5;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const p = y * n + x, q = p * 4;
        out[q] = byte(127.5 + (high[y * n + ((x + 1) & mask)] - high[y * n + ((x - 1) & mask)]) * slope);
        out[q + 1] = byte(127.5 + (high[((y + 1) & mask) * n + x] - high[((y - 1) & mask) * n + x]) * slope);
        out[q + 2] = byte(127.5 + tone[p] * 127.5);
        out[q + 3] = byte(tar[p] * 255);
    }
    return { out, high };
}

let made = null;
const get = () => made || (made = build());

/** The map (made the first time it's asked for). */
export function roadWearTexture() {
    const g = get();
    if (g.texture) return g.texture;
    const t = g.texture = new THREE.DataTexture(g.out, ROAD_WEAR.TEXELS, ROAD_WEAR.TEXELS, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
}

/** How high the road's surface stands at (x, z), in metres either side of flat, evened out over a tyre's width. */
export function roadHeight(x, z) {
    const { high } = get(), n = ROAD_WEAR.TEXELS, k = n / ROAD_WEAR.SIZE;
    let s = 0;
    for (let v = -4; v <= 4; v += 4) for (let u = -4; u <= 4; u += 4) s += high[((Math.floor(z * k) + v) & (n - 1)) * n + ((Math.floor(x * k) + u) & (n - 1))];
    return s / 9;
}
