/**
 * Kaj Simulator - painted plants
 *
 * The two texture sheets the vegetation is drawn with, painted into canvases when the game loads (no image files):
 *   - plantAtlas(): 4 x 4 wild plants seen from the side (PLANTS: what each is, how tall and wide it stands), for the
 *     crossed-quad plants grass.js scatters by ground class
 *   - leafAtlas(): 4 x 2 sprays of foliage (LEAF_CELLS) in greys, for the leaf cards of vegetation.js's crowns (the
 *     species' colour tints them), plus a blossom head, a sumac fruit cluster (both in colour) and a plain white cell
 *     for trunks and the dark middles of crowns
 * Both come back as DataTextures whose transparent pixels carry their neighbours' colour (`bleed`), so the cut-out
 * edges don't go dark when the texture is minified.
 */
import * as THREE from 'three';

/** The wild plants, in atlas order (row by row from the top): [name, height m, width m]. */
export const PLANTS = [
    ['fern', 0.62, 0.9], ['burdock', 0.5, 0.9], ['goldenrod', 1.15, 0.75], ['coneflower', 0.95, 0.7],
    ['queenAnnesLace', 1.0, 0.75], ['milkweed', 1.05, 0.6], ['thistle', 1.05, 0.7], ['cattail', 2.0, 1.1],
    ['seedGrass', 1.25, 1.0], ['daisy', 0.5, 0.6], ['chicory', 0.9, 0.65], ['blackEyedSusan', 0.75, 0.65],
    ['dandelion', 0.22, 0.34], ['clover', 0.16, 0.5], ['sapling', 1.5, 0.95], ['mayapple', 0.42, 0.7]
];
export const PLANT_ID = Object.fromEntries(PLANTS.map((p, i) => [p[0], i]));
export const PLANT_GRID = 4;

/** The leaf sheet's cells: 4 across, 2 down. */
export const LEAF_CELLS = Object.freeze({ broad: 0, fine: 1, needle: 2, willow: 3, blossom: 4, plain: 5, drupe: 6, small: 7 });
export const LEAF_GRID = [4, 2];

const CELL = 256;

function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rgb = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;
/** A colour between a and b ([r, g, b]), lightened / darkened by `k`. */
const mixc = (a, b, t, k = 1) => rgb((a[0] + (b[0] - a[0]) * t) * k, (a[1] + (b[1] - a[1]) * t) * k, (a[2] + (b[2] - a[2]) * t) * k);

/**
 * A painter for one cell: coordinates are x -1..1 across, y 0 (the ground) .. 1 (the top), a margin kept clear
 * all round so neighbours never bleed in.
 */
function pen(g, cx, cy, seed) {
    const R = rng(seed);
    const X = (x) => cx + CELL / 2 + x * (CELL / 2 - 10), Y = (y) => cy + CELL - 8 - y * (CELL - 18);
    const S = (CELL - 18);
    const P = {
        R,
        /** A stem or blade from (x0, y0) to (x1, y1), bowed sideways by `bow`, `w` wide at the foot and tapering. */
        stem(x0, y0, x1, y1, bow, w, col, taper = 0.35) {
            const mx = (x0 + x1) / 2 + bow, my = (y0 + y1) / 2;
            const n = 7;
            g.strokeStyle = col;
            g.lineCap = 'round';
            let px = x0, py = y0;
            for (let i = 1; i <= n; i++) {
                const t = i / n, u = 1 - t;
                const x = u * u * x0 + 2 * u * t * mx + t * t * x1, y = u * u * y0 + 2 * u * t * my + t * t * y1;
                g.lineWidth = Math.max(0.8, w * S * (1 - t * (1 - taper)));
                g.beginPath(); g.moveTo(X(px), Y(py)); g.lineTo(X(x), Y(y)); g.stroke();
                px = x; py = y;
            }
            return [x1, y1];
        },
        /** Where a stem like that is at t (0..1), and which way it runs there. */
        along(x0, y0, x1, y1, bow, t) {
            const mx = (x0 + x1) / 2 + bow, my = (y0 + y1) / 2, u = 1 - t;
            const x = u * u * x0 + 2 * u * t * mx + t * t * x1, y = u * u * y0 + 2 * u * t * my + t * t * y1;
            const dx = 2 * u * (mx - x0) + 2 * t * (x1 - mx), dy = 2 * u * (my - y0) + 2 * t * (y1 - my);
            return [x, y, Math.atan2(dx * (CELL / 2 - 10), dy * S)];     // (angle from straight up, clockwise, in pixels)
        },
        /** A leaf from (x, y) pointing `ang` from straight up (clockwise), `len` long and `wid` wide, with a midrib. */
        leaf(x, y, ang, len, wid, col, rib = null, point = 0.5) {
            const L = len * S, W = wid * S;
            g.save();
            g.translate(X(x), Y(y));
            g.rotate(ang);
            g.fillStyle = col;
            g.beginPath();
            g.moveTo(0, 0);
            g.bezierCurveTo(W, -L * (1 - point) * 0.6, W * 0.7, -L * 0.85, 0, -L);
            g.bezierCurveTo(-W * 0.7, -L * 0.85, -W, -L * (1 - point) * 0.6, 0, 0);
            g.fill();
            if (rib) { g.strokeStyle = rib; g.lineWidth = Math.max(0.7, W * 0.12); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L * 0.92); g.stroke(); }
            g.restore();
        },
        disc(x, y, r, col, sy = 1) { g.fillStyle = col; g.beginPath(); g.ellipse(X(x), Y(y), r * S, r * S * sy, 0, 0, 7); g.fill(); },
        /** A ray flower: `n` petals round a centre. */
        rays(x, y, r, n, petal, centre, tilt = 0.75, cr = 0.33) {
            g.save();
            g.translate(X(x), Y(y));
            g.scale(1, tilt);
            g.fillStyle = petal;
            for (let i = 0; i < n; i++) {
                g.save();
                g.rotate(i / n * Math.PI * 2 + R() * 0.2);
                g.beginPath(); g.ellipse(0, -r * S * 0.62, r * S * 0.2, r * S * 0.42, 0, 0, 7); g.fill();
                g.restore();
            }
            g.fillStyle = centre;
            g.beginPath(); g.arc(0, 0, r * S * cr, 0, 7); g.fill();
            g.restore();
        },
        X, Y, S
    };
    return P;
}

// ---------------------------------------------------------------------------------------------------------------------
// The wild plants
// ---------------------------------------------------------------------------------------------------------------------
const GREEN = [70, 118, 44], DARK = [38, 74, 30], PALE = [128, 158, 76], GREY = [104, 132, 96], STRAW = [176, 152, 84];

const PAINT = {
    fern(P) {
        const R = P.R;
        for (let f = 0; f < 9; f++) {
            const dir = (f - 4) / 4 + (R() - 0.5) * 0.2, tx = dir * 0.92, ty = 0.55 + (1 - Math.abs(dir)) * 0.42, bow = dir * 0.12;
            const k = 0.75 + R() * 0.4, col = mixc(DARK, GREEN, 0.4 + R() * 0.6, k);
            P.stem(0, 0, tx, ty, bow, 0.012, mixc(DARK, GREEN, 0.3, k), 0.3);
            for (let i = 1; i < 15; i++) {
                const t = i / 15, [x, y, a] = P.along(0, 0, tx, ty, bow, t), len = 0.15 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.02;
                for (const s of [-1, 1]) P.leaf(x, y, a + s * 1.25, len, 0.02, col, null, 0.3);
            }
        }
    },
    burdock(P) {
        const R = P.R;
        for (let f = 0; f < 8; f++) {
            const a = (f - 3.5) / 3.5 * 1.25 + (R() - 0.5) * 0.25, len = 0.6 + R() * 0.38, k = 0.72 + R() * 0.45;
            P.leaf((R() - 0.5) * 0.1, 0.02, a, len, 0.17 + R() * 0.06, mixc(DARK, GREEN, 0.25 + R() * 0.6, k), mixc(PALE, GREEN, 0.3, k), 0.35);
        }
    },
    goldenrod(P) {
        const R = P.R;
        for (let s = 0; s < 5; s++) {
            const x1 = (s - 2) * 0.24 + (R() - 0.5) * 0.14, y1 = 0.68 + R() * 0.2, bow = (R() - 0.5) * 0.12, k = 0.8 + R() * 0.3;
            P.stem((s - 2) * 0.05, 0, x1, y1, bow, 0.013, mixc(DARK, GREEN, 0.5, k));
            for (let i = 2; i < 13; i++) { const [x, y, a] = P.along((s - 2) * 0.05, 0, x1, y1, bow, i / 14); P.leaf(x, y, a + (i % 2 ? 1 : -1) * (0.9 + R() * 0.3), 0.11, 0.016, mixc(DARK, GREEN, 0.3 + R() * 0.6, k)); }
            // the plume: arching sprays of tiny yellow flowers
            for (let b = 0; b < 6; b++) {
                const side = b % 2 ? 1 : -1, len = 0.12 + R() * 0.12, by = y1 - 0.02 + b * 0.012;
                for (let j = 0; j < 12; j++) {
                    const t = j / 12, px = x1 + side * len * t, py = by + 0.11 * Math.sin(t * 2.2) - t * t * 0.07 + b * 0.012;
                    P.disc(px + (R() - 0.5) * 0.02, py + (R() - 0.5) * 0.02, 0.011 + R() * 0.008, rgb(226 + R() * 28, 176 + R() * 40, 20 + R() * 30));
                }
            }
        }
    },
    coneflower(P) {
        const R = P.R;
        for (let s = 0; s < 5; s++) {
            const x1 = (s - 2) * 0.33 + (R() - 0.5) * 0.12, y1 = 0.62 + R() * 0.3, bow = (R() - 0.5) * 0.1;
            P.stem((s - 2) * 0.06, 0, x1, y1, bow, 0.012, mixc(DARK, GREEN, 0.5));
            for (let i = 1; i < 6; i++) { const [x, y, a] = P.along((s - 2) * 0.06, 0, x1, y1, bow, i / 8); P.leaf(x, y, a + (i % 2 ? 1 : -1) * 1.0, 0.16, 0.035, mixc(DARK, GREEN, 0.3 + R() * 0.5, 0.8 + R() * 0.3), mixc(DARK, GREEN, 0.2)); }
            // drooping petals under a domed cone
            const n = 11;
            for (let i = 0; i < n; i++) {
                const a = (i - (n - 1) / 2) / n * 2.5;
                P.leaf(x1 + Math.sin(a) * 0.02, y1, Math.PI - a * 0.62, 0.105, 0.018, rgb(196 + R() * 40, 96 + R() * 40, 166 + R() * 40), null, 0.5);
            }
            P.disc(x1, y1 + 0.012, 0.036, rgb(120, 62, 22), 0.8);
            P.disc(x1 - 0.008, y1 + 0.02, 0.016, rgb(176, 98, 30), 0.8);
        }
    },
    queenAnnesLace(P) {
        const R = P.R;
        for (let s = 0; s < 5; s++) {
            const x1 = (s - 2) * 0.36 + (R() - 0.5) * 0.14, y1 = 0.66 + R() * 0.26, bow = (R() - 0.5) * 0.1;
            P.stem((s - 2) * 0.04, 0, x1, y1, bow, 0.009, mixc(DARK, GREEN, 0.6));
            for (let i = 1; i < 5; i++) {
                const [x, y, a] = P.along((s - 2) * 0.04, 0, x1, y1, bow, i / 7), side = i % 2 ? 1 : -1;
                for (let j = 0; j < 5; j++) P.leaf(x, y, a + side * (0.6 + j * 0.22), 0.1 + R() * 0.05, 0.008, mixc(DARK, GREEN, 0.5 + R() * 0.4));      // feathery
            }
            // the umbel: rays to little clusters of white dots, flat on top
            const w = 0.15 + R() * 0.05;
            for (let i = 0; i < 46; i++) {
                const u = (R() * 2 - 1), v = R();
                P.disc(x1 + u * w, y1 + 0.035 * (1 - u * u) * v + 0.01, 0.012 + R() * 0.007, rgb(236 + R() * 19, 236 + R() * 19, 224 + R() * 20));
            }
            for (let i = 0; i < 7; i++) P.stem(x1, y1 - 0.05, x1 + (i - 3) / 3 * w * 0.9, y1 + 0.005, 0, 0.004, mixc(GREEN, PALE, 0.4), 1);
        }
    },
    milkweed(P) {
        const R = P.R;
        for (let s = 0; s < 3; s++) {
            const x0 = (s - 1) * 0.14, x1 = (s - 1) * 0.42 + (R() - 0.5) * 0.1, y1 = 0.74 + R() * 0.2, bow = (R() - 0.5) * 0.06;
            P.stem(x0, 0, x1, y1, bow, 0.022, mixc(GREEN, PALE, 0.3), 0.6);
            for (let i = 1; i < 8; i++) {
                const [x, y, a] = P.along(x0, 0, x1, y1, bow, i / 8.5), k = 0.78 + R() * 0.35;
                for (const side of [-1, 1]) P.leaf(x, y, a + side * (1.05 + R() * 0.2), 0.2, 0.062, mixc(DARK, GREEN, 0.45 + R() * 0.4, k), mixc(PALE, GREEN, 0.2, k), 0.45);
            }
            for (let c = 0; c < 3; c++) {
                const cx = x1 + (c - 1) * 0.1, cy = y1 + 0.01 - Math.abs(c - 1) * 0.04;
                for (let i = 0; i < 22; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * 0.06; P.disc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.9, 0.014, rgb(206 + R() * 36, 138 + R() * 40, 172 + R() * 40)); }
            }
        }
    },
    thistle(P) {
        const R = P.R;
        for (let s = 0; s < 4; s++) {
            const x0 = (s - 1.5) * 0.08, x1 = (s - 1.5) * 0.36 + (R() - 0.5) * 0.1, y1 = 0.62 + R() * 0.3, bow = (R() - 0.5) * 0.1;
            P.stem(x0, 0, x1, y1, bow, 0.015, mixc(GREY, GREEN, 0.4));
            for (let i = 1; i < 9; i++) {
                const [x, y, a] = P.along(x0, 0, x1, y1, bow, i / 10), side = i % 2 ? 1 : -1, len = 0.2 * (1 - i / 14);
                // a spiny leaf: a narrow blade with barbs off it
                P.leaf(x, y, a + side * 1.1, len, 0.022, mixc(GREY, DARK, 0.3 + R() * 0.4), mixc(GREY, PALE, 0.5));
                for (let j = 1; j < 5; j++) {
                    const bx = x + side * Math.sin(1.1) * len * j / 5, by = y + Math.cos(1.1) * len * j / 5 * 0.5;
                    for (const up of [-1, 1]) P.leaf(bx, by, a + side * 1.1 + up * 1.0, 0.045, 0.008, mixc(GREY, DARK, 0.4));
                }
            }
            P.disc(x1, y1, 0.04, mixc(GREY, DARK, 0.5), 1.2);
            for (let i = 0; i < 15; i++) P.leaf(x1, y1 + 0.03, (i - 7) / 7 * 0.75, 0.075 + R() * 0.02, 0.006, rgb(168 + R() * 40, 78 + R() * 40, 190 + R() * 40));
        }
    },
    cattail(P) {
        const R = P.R;
        for (let b = 0; b < 16; b++) {
            const dir = (R() * 2 - 1), x1 = dir * 0.7, y1 = 0.6 + R() * 0.38, k = 0.75 + R() * 0.4;
            P.stem((R() - 0.5) * 0.14, 0, x1, y1, dir * 0.1, 0.014, mixc(DARK, PALE, 0.25 + R() * 0.55, k), 0.25);
        }
        for (let s = 0; s < 5; s++) {
            const x0 = (s - 2) * 0.05, x1 = (s - 2) * 0.2 + (R() - 0.5) * 0.08, y1 = 0.74 + R() * 0.22;
            P.stem(x0, 0, x1, y1, 0, 0.008, mixc(GREEN, PALE, 0.5), 0.8);
            // the brown head, a spike above it
            const g = P;
            g.stem(x1 - (x1 - x0) * 0.16, y1 - 0.16, x1, y1 - 0.02, 0, 0.03, rgb(86 + R() * 20, 50 + R() * 12, 24), 0.95);
            g.stem(x1, y1 - 0.02, x1 + (x1 - x0) * 0.05, y1 + 0.03, 0, 0.006, rgb(150, 132, 80), 0.6);
        }
    },
    seedGrass(P) {
        const R = P.R;
        for (let b = 0; b < 26; b++) {
            const dir = (R() * 2 - 1), x1 = dir * 0.85, y1 = 0.45 + R() * 0.45 * (1 - Math.abs(dir) * 0.5), k = 0.75 + R() * 0.45;
            P.stem((R() - 0.5) * 0.12, 0, x1, y1, dir * 0.16, 0.009, mixc(GREEN, STRAW, R() * 0.75, k), 0.2);
        }
        for (let s = 0; s < 7; s++) {
            const dir = (s - 3) / 3 + (R() - 0.5) * 0.2, x1 = dir * 0.55, y1 = 0.78 + R() * 0.2, bow = dir * 0.1;
            P.stem(0, 0, x1, y1, bow, 0.006, mixc(STRAW, GREEN, 0.3), 0.6);
            // the feathery seed head
            for (let i = 0; i < 14; i++) {
                const [x, y, a] = P.along(0, 0, x1, y1, bow, 0.76 + i / 14 * 0.24);
                for (const side of [-1, 1]) P.leaf(x, y, a + side * (0.5 + R() * 0.4), 0.05 + R() * 0.02, 0.006, rgb(196 + R() * 30, 168 + R() * 30, 104 + R() * 30));
            }
        }
    },
    daisy(P) {
        const R = P.R;
        for (let b = 0; b < 16; b++) P.leaf((R() - 0.5) * 0.3, 0, (R() * 2 - 1) * 1.1, 0.3 + R() * 0.3, 0.02, mixc(DARK, GREEN, R(), 0.8 + R() * 0.35));
        for (let s = 0; s < 9; s++) {
            const x1 = (R() * 2 - 1) * 0.72, y1 = 0.5 + R() * 0.42;
            P.stem(x1 * 0.2, 0, x1, y1, (R() - 0.5) * 0.1, 0.008, mixc(DARK, GREEN, 0.6));
            P.rays(x1, y1, 0.075 + R() * 0.02, 13, rgb(244, 244, 236), rgb(236, 190, 30), 0.8);
        }
    },
    chicory(P) {
        const R = P.R;
        for (let b = 0; b < 7; b++) P.leaf((R() - 0.5) * 0.2, 0, (R() * 2 - 1) * 1.3, 0.22 + R() * 0.12, 0.035, mixc(DARK, GREEN, R(), 0.85));
        for (let s = 0; s < 5; s++) {
            const x0 = (s - 2) * 0.04, x1 = (s - 2) * 0.38 + (R() - 0.5) * 0.14, y1 = 0.7 + R() * 0.26, bow = (R() - 0.5) * 0.14;
            P.stem(x0, 0, x1, y1, bow, 0.01, mixc(GREY, GREEN, 0.5), 0.5);
            for (let i = 3; i < 10; i++) {
                const [x, y] = P.along(x0, 0, x1, y1, bow, i / 10 + R() * 0.04);
                if (R() < 0.75) P.rays(x + (R() - 0.5) * 0.05, y, 0.058, 12, rgb(118 + R() * 30, 150 + R() * 30, 232 + R() * 22), rgb(190, 204, 244), 0.85, 0.2);
            }
        }
    },
    blackEyedSusan(P) {
        const R = P.R;
        for (let b = 0; b < 9; b++) P.leaf((R() - 0.5) * 0.25, 0, (R() * 2 - 1) * 1.1, 0.25 + R() * 0.2, 0.04, mixc(DARK, GREEN, R(), 0.8 + R() * 0.3), mixc(DARK, GREEN, 0.2));
        for (let s = 0; s < 7; s++) {
            const x1 = (s - 3) * 0.26 + (R() - 0.5) * 0.14, y1 = 0.55 + R() * 0.38, bow = (R() - 0.5) * 0.1;
            P.stem(x1 * 0.2, 0, x1, y1, bow, 0.01, mixc(DARK, GREEN, 0.5));
            for (let i = 2; i < 6; i++) { const [x, y, a] = P.along(x1 * 0.2, 0, x1, y1, bow, i / 8); P.leaf(x, y, a + (i % 2 ? 1 : -1), 0.11, 0.024, mixc(DARK, GREEN, 0.4 + R() * 0.4)); }
            P.rays(x1, y1, 0.1 + R() * 0.02, 12, rgb(246, 180 + R() * 30, 18), rgb(58, 30, 16), 0.72, 0.36);
        }
    },
    dandelion(P) {
        const R = P.R;
        // a flat rosette of toothed leaves
        for (let b = 0; b < 13; b++) {
            const a = (b - 6) / 6 * 1.42 + (R() - 0.5) * 0.15, len = 0.5 + R() * 0.4, k = 0.8 + R() * 0.35, col = mixc(DARK, GREEN, 0.3 + R() * 0.6, k);
            P.leaf(0, 0.02, a, len, 0.06, col, mixc(PALE, GREEN, 0.3, k), 0.3);
            for (let j = 1; j < 5; j++) for (const side of [-1, 1]) P.leaf(Math.sin(a) * len * j / 5.5, 0.02 + Math.cos(a) * len * j / 5.5 * 0.9, a + side * 1.15, 0.1, 0.03, col);
        }
        for (let s = 0; s < 3; s++) {
            const x1 = (s - 1) * 0.4 + (R() - 0.5) * 0.15, y1 = 0.62 + R() * 0.3;
            P.stem(0, 0.05, x1, y1, (R() - 0.5) * 0.15, 0.022, rgb(150, 170, 96), 0.8);
            if (s === 1) {       // gone to seed: a puffball
                P.disc(x1, y1, 0.13, 'rgba(238,238,232,0.55)');
                for (let i = 0; i < 26; i++) { const a = R() * 6.28, d = 0.07 + R() * 0.07; P.disc(x1 + Math.cos(a) * d, y1 + Math.sin(a) * d, 0.013, rgb(246, 246, 240)); }
            } else P.rays(x1, y1, 0.15, 22, rgb(248, 206, 22), rgb(240, 176, 10), 0.6, 0.5);
        }
    },
    clover(P) {
        const R = P.R;
        for (let i = 0; i < 60; i++) {
            const x = (R() * 2 - 1) * 0.86, y = 0.1 + R() * 0.5 * (1 - Math.abs(x) * 0.4), k = 0.7 + R() * 0.5, col = mixc(DARK, GREEN, 0.3 + R() * 0.7, k);
            P.stem(x * 0.85, 0, x, y, 0, 0.012, mixc(DARK, GREEN, 0.4, k), 1);
            for (let j = 0; j < 3; j++) P.leaf(x, y, j * 2.094 + R() * 0.3, 0.14, 0.085, col, mixc(PALE, GREEN, 0.4, k), 0.25);
        }
        for (let s = 0; s < 7; s++) {
            const x = (R() * 2 - 1) * 0.75, y = 0.62 + R() * 0.3;
            P.stem(x * 0.9, 0.1, x, y, 0, 0.012, mixc(GREEN, PALE, 0.5), 1);
            for (let i = 0; i < 16; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * 0.085; P.disc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, 0.03, rgb(240 + R() * 15, 226 + R() * 26, 232 + R() * 20)); }
        }
    },
    sapling(P) {
        const R = P.R, bark = rgb(96, 74, 54);
        const twig = (x0, y0, x1, y1, w, depth) => {
            const bow = (R() - 0.5) * 0.1;
            P.stem(x0, y0, x1, y1, bow, w, bark, 0.5);
            const n = depth ? 9 : 6;
            for (let i = 2; i <= n; i++) {
                const [x, y, a] = P.along(x0, y0, x1, y1, bow, i / n), side = i % 2 ? 1 : -1, k = 0.72 + R() * 0.5;
                if (depth && i > 2 && i < n && R() < 0.75) twig(x, y, x + side * (0.25 + R() * 0.25), y + 0.12 + R() * 0.12, w * 0.5, 0);
                else P.leaf(x, y, a + side * (0.8 + R() * 0.4), 0.13 + R() * 0.05, 0.045, mixc(DARK, GREEN, 0.3 + R() * 0.7, k), mixc(PALE, GREEN, 0.4, k));
            }
            P.leaf(x1, y1, (R() - 0.5) * 0.5, 0.15, 0.045, mixc(GREEN, PALE, 0.4));
        };
        twig(0, 0, (R() - 0.5) * 0.2, 0.86, 0.022, 1);
    },
    mayapple(P) {
        const R = P.R;
        for (let s = 0; s < 7; s++) {
            const x = (s - 3) * 0.27 + (R() - 0.5) * 0.1, y = 0.5 + R() * 0.38, k = 0.75 + R() * 0.4;
            P.stem(x * 0.6, 0, x, y, 0, 0.018, mixc(GREEN, PALE, 0.4, k), 0.9);
            // an umbrella of lobes, seen a little from above
            for (let j = 0; j < 8; j++) {
                const a = j / 8 * 6.283;
                P.leaf(x, y, a, 0.2 * (0.55 + 0.45 * Math.abs(Math.sin(a))), 0.07, mixc(DARK, GREEN, 0.35 + R() * 0.55, k * (0.8 + 0.3 * Math.abs(Math.sin(a)))), null, 0.3);
            }
        }
    }
};

// ---------------------------------------------------------------------------------------------------------------------
// Foliage for the crowns (greys: the species' colour tints them)
// ---------------------------------------------------------------------------------------------------------------------
const grey = (v) => rgb(v, v, v);

const FOLIAGE = {
    /** Sprays of broad leaves: twigs from the middle outwards, leaves all along them. */
    broad(g, cx, cy, R) {
        const c = CELL / 2, P = leafPen(g, cx + c, cy + c);
        for (let t = 0; t < 13; t++) {
            const a = t / 13 * 6.283 + R() * 0.4, len = 62 + R() * 46, bend = (R() - 0.5) * 0.7;
            for (let i = 1; i <= 7; i++) {
                const f = i / 7, aa = a + bend * f, x = Math.cos(aa) * len * f, y = Math.sin(aa) * len * f;
                const v = 176 + f * 54 + R() * 25;
                for (const side of [-1, 1]) P.leaf(x, y, aa + side * (0.75 + R() * 0.5), 19 + R() * 9, 7.5 + R() * 3, grey(v - (side < 0 ? 16 : 0)), grey(v - 34));
            }
            P.leaf(Math.cos(a + bend) * len, Math.sin(a + bend) * len, a + bend, 22, 8, grey(246), grey(205));
        }
    },
    /** Compound leaves: a thin stalk with rows of little leaflets, air between them. */
    fine(g, cx, cy, R) {
        const c = CELL / 2, P = leafPen(g, cx + c, cy + c);
        for (let t = 0; t < 19; t++) {
            const a = t / 19 * 6.283 + R() * 0.5, r0 = 6 + R() * 34, len = 60 + R() * 30, bend = (R() - 0.5) * 0.6;
            const x0 = Math.cos(a) * r0, y0 = Math.sin(a) * r0, v = 185 + R() * 50;
            P.line(x0, y0, x0 + Math.cos(a + bend) * len, y0 + Math.sin(a + bend) * len, 1.4, grey(v - 50));
            for (let i = 1; i <= 9; i++) {
                const f = i / 9, aa = a + bend * f, x = x0 + Math.cos(aa) * len * f, y = y0 + Math.sin(aa) * len * f;
                for (const side of [-1, 1]) P.leaf(x, y, aa + side * 1.15, 10 + R() * 3, 3.3, grey(v + f * 22 - (side < 0 ? 18 : 0)));
            }
        }
    },
    /** Conifer boughs: twigs thick with short needles. */
    needle(g, cx, cy, R) {
        // (boughs fanning out and down from above the middle, as a conifer's hang)
        const c = CELL / 2, P = leafPen(g, cx + c, cy + c - 46);
        const twig = (x0, y0, a, len, depth) => {
            const v = 160 + R() * 50;
            P.line(x0, y0, x0 + Math.cos(a) * len, y0 + Math.sin(a) * len, depth ? 2.2 : 1.4, grey(v - 54));
            const n = Math.round(len / 3.2);
            for (let i = 0; i <= n; i++) {
                const f = i / n, x = x0 + Math.cos(a) * len * f, y = y0 + Math.sin(a) * len * f;
                for (const side of [-1, 1]) P.line(x, y, x + Math.cos(a + side * 0.95) * (8 + R() * 3), y + Math.sin(a + side * 0.95) * (8 + R() * 3), 1.5, grey(v + f * 46 + R() * 26 - (side < 0 ? 16 : 0)));
                if (depth && i > 1 && i < n - 1 && R() < 0.3) twig(x, y, a + (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.35), len * (1 - f) * 0.8 + 12, 0);
            }
        };
        for (let t = 0; t < 9; t++) { const a = Math.PI / 2 + (t - 4) / 4 * 1.25 + (R() - 0.5) * 0.2; twig(Math.cos(a) * 6, Math.sin(a) * 6, a, (112 + R() * 44) * (1 - Math.abs(t - 4) * 0.07), 1); }
        for (let t = 0; t < 4; t++) { const a = -Math.PI / 2 + (t - 1.5) * 0.7; twig(0, 0, a, 44 + R() * 22, 0); }
    },
    /** Willow: long strands hanging straight down, narrow leaves down both sides. */
    willow(g, cx, cy, R) {
        const P = leafPen(g, cx + CELL / 2, cy + 10);
        for (let s = 0; s < 17; s++) {
            const x0 = (s - 8) / 8 * 96 + (R() - 0.5) * 12, len = 150 + R() * 82, sway = (R() - 0.5) * 26, v = 180 + R() * 55;
            P.line(x0, 0, x0 + sway, len, 1.3, grey(v - 50));
            for (let i = 1; i < 26; i++) {
                const f = i / 26, x = x0 + sway * f, y = len * f;
                for (const side of [-1, 1]) P.leaf(x, y, Math.PI / 2 + side * (0.42 + R() * 0.2), 13 + R() * 5, 2.6, grey(v + R() * 30 - (side < 0 ? 20 : 0)));
            }
        }
    },
    /** A mophead of four-petalled florets (white: the vertex colour makes it blue, pink or cream). */
    blossom(g, cx, cy, R) {
        const c = CELL / 2, P = leafPen(g, cx + c, cy + c);
        for (let i = 0; i < 120; i++) {
            const a = R() * 6.283, d = Math.sqrt(R()) * 100, x = Math.cos(a) * d, y = Math.sin(a) * d, v = 190 + R() * 60 - d * 0.35, rot = R() * 1.6;
            for (let p = 0; p < 4; p++) P.leaf(x, y, rot + p * 1.5708, 13, 7.5, grey(v));
            P.dot(x, y, 2.4, grey(v - 60));
        }
    },
    plain(g, cx, cy) { g.fillStyle = '#ffffff'; g.fillRect(cx, cy, CELL, CELL); },
    /** Sumac's fruit: upright red cones of drupes (in colour). */
    drupe(g, cx, cy, R) {
        const P = leafPen(g, cx + CELL / 2, cy + CELL - 14);
        for (let s = 0; s < 5; s++) {
            const x0 = (s - 2) * 44 + (R() - 0.5) * 14, h = 120 + R() * 70;
            P.line(x0, 0, x0, -30, 3, rgb(96, 66, 44));
            for (let i = 0; i < 150; i++) {
                const f = R(), w = (1 - f) * 21 + 3;
                P.dot(x0 + (R() * 2 - 1) * w, -26 - f * h, 4.2 + R() * 2, rgb(150 + R() * 60, 24 + R() * 30, 22 + R() * 22));
            }
        }
    },
    /** Small dense leaves (boxwood, privet): a tight mass. */
    small(g, cx, cy, R) {
        const c = CELL / 2, P = leafPen(g, cx + c, cy + c);
        for (let i = 0; i < 520; i++) {
            const a = R() * 6.283, d = Math.pow(R(), 0.62) * 108, v = 160 + R() * 80 - (1 - d / 108) * 26;
            P.leaf(Math.cos(a) * d, Math.sin(a) * d, R() * 6.283, 8.5 + R() * 4, 4.2, grey(v), R() < 0.3 ? grey(v - 40) : null);
        }
    }
};

/** A painter in pixels round (ox, oy), for the foliage cells (angles as Math.atan2: 0 along +x). */
function leafPen(g, ox, oy) {
    return {
        leaf(x, y, ang, len, wid, col, rib = null) {
            g.save();
            g.translate(ox + x, oy + y);
            g.rotate(ang);
            g.fillStyle = col;
            g.beginPath();
            g.moveTo(0, 0);
            g.bezierCurveTo(len * 0.3, wid, len * 0.75, wid * 0.8, len, 0);
            g.bezierCurveTo(len * 0.75, -wid * 0.8, len * 0.3, -wid, 0, 0);
            g.fill();
            if (rib) { g.strokeStyle = rib; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.92, 0); g.stroke(); }
            g.restore();
        },
        line(x0, y0, x1, y1, w, col) { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(ox + x0, oy + y0); g.lineTo(ox + x1, oy + y1); g.stroke(); },
        dot(x, y, r, col) { g.fillStyle = col; g.beginPath(); g.arc(ox + x, oy + y, r, 0, 7); g.fill(); }
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// Canvas -> texture
// ---------------------------------------------------------------------------------------------------------------------
/**
 * Gives every transparent pixel within `passes` pixels of a painted one the colour of its painted neighbours (alpha
 * stays 0), so minified cut-outs don't blend towards black at their edges.
 */
export function bleed(data, w, h, passes = 4) {
    let solid = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) solid[i] = data[i * 4 + 3] > 24 ? 1 : 0;
    for (let p = 0; p < passes; p++) {
        const next = solid.slice();
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (solid[i]) continue;
            let r = 0, g = 0, b = 0, n = 0;
            if (x > 0 && solid[i - 1]) { r += data[(i - 1) * 4]; g += data[(i - 1) * 4 + 1]; b += data[(i - 1) * 4 + 2]; n++; }
            if (x < w - 1 && solid[i + 1]) { r += data[(i + 1) * 4]; g += data[(i + 1) * 4 + 1]; b += data[(i + 1) * 4 + 2]; n++; }
            if (y > 0 && solid[i - w]) { r += data[(i - w) * 4]; g += data[(i - w) * 4 + 1]; b += data[(i - w) * 4 + 2]; n++; }
            if (y < h - 1 && solid[i + w]) { r += data[(i + w) * 4]; g += data[(i + w) * 4 + 1]; b += data[(i + w) * 4 + 2]; n++; }
            if (!n) continue;
            data[i * 4] = r / n; data[i * 4 + 1] = g / n; data[i * 4 + 2] = b / n;
            next[i] = 1;
        }
        solid = next;
    }
    return data;
}

function toTexture(canvas, anisotropy) {
    const w = canvas.width, h = canvas.height;
    const img = canvas.getContext('2d').getImageData(0, 0, w, h);
    bleed(img.data, w, h, 5);
    // (rows flipped: a DataTexture's first row is the bottom one)
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(img.data.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
}

let _plants = null, _leaves = null;

/** The canvas the wild plants are painted on (for a look at them: tools/vegetationPreview.html?view=atlas). */
export function paintPlants() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = CELL * PLANT_GRID;
    const g = cv.getContext('2d');
    PLANTS.forEach(([name], i) => {
        const cx = (i % PLANT_GRID) * CELL, cy = Math.floor(i / PLANT_GRID) * CELL;
        g.save();
        g.beginPath(); g.rect(cx + 3, cy + 3, CELL - 6, CELL - 6); g.clip();     // (nothing strays into the next cell)
        PAINT[name](pen(g, cx, cy, 9001 + i * 131));
        g.restore();
    });
    return cv;
}
export function paintLeaves() {
    const cv = document.createElement('canvas');
    cv.width = CELL * LEAF_GRID[0];
    cv.height = CELL * LEAF_GRID[1];
    const g = cv.getContext('2d');
    for (const [name, i] of Object.entries(LEAF_CELLS)) {
        const cx = (i % LEAF_GRID[0]) * CELL, cy = Math.floor(i / LEAF_GRID[0]) * CELL;
        g.save();
        g.beginPath(); g.rect(cx + 3, cy + 3, CELL - 6, CELL - 6); g.clip();     // (nothing strays into the next cell)
        FOLIAGE[name](g, cx, cy, rng(7001 + i * 977));
        g.restore();
    }
    return cv;
}

/** The plants' texture (made once); null where there's no canvas (unit tests). */
export function plantAtlas(anisotropy = 4) {
    if (typeof document === 'undefined') return null;
    return _plants || (_plants = toTexture(paintPlants(), anisotropy));
}
/** The foliage texture (made once); null where there's no canvas. */
export function leafAtlas(anisotropy = 4) {
    if (typeof document === 'undefined') return null;
    return _leaves || (_leaves = toTexture(paintLeaves(), anisotropy));
}
