/**
 * Walmart's parking lot redone (walmart.js builds it once the walking nav is in): painted lines round the lot's real
 * stalls (CityNav's, the ones parkedCars.js fills, from OSM), landscaped islands with a tree at each end of every double
 * row and the lot's tall twin-headed light poles on them, cart corrals, handicap stalls by the doors, the fire lane along
 * the front with its crosswalks and stop bars, and the raised sidewalk along the store. Paint is drawn just over the map's
 * own asphalt (polygon offset, so it never fights it).
 */
import * as THREE from 'three';
import { mat, canvasTex } from '../barKit.js';
import { ENTRANCES, GARDEN, FOOTPRINT, insideFootprint } from './walmartLayout.js';

export const LOT = { x0: -2215, x1: -1840, z0: 1470, z1: 1760 };
const STALL_W = 2.7, STALL_L = 5.5;

let PAINT = null;
function paint(color) {
    PAINT = PAINT || {};
    if (!PAINT[color]) {
        PAINT[color] = new THREE.MeshBasicMaterial({ color, toneMapped: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    }
    return PAINT[color];
}
function textMat(text, color = '#ffffff') {
    const tex = canvasTex(`wm_paint_${text}_${color}`, 256, 96, (g) => {
        g.clearRect(0, 0, 256, 96);
        g.fillStyle = color;
        g.font = 'bold 74px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, 128, 50);
    }, { repeat: false, transparent: true });
    return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
}
function handicapMat() {
    const tex = canvasTex('wm_handicap', 128, 128, (g) => {
        g.clearRect(0, 0, 128, 128);
        g.fillStyle = '#ffffff';
        g.beginPath(); g.arc(64, 30, 11, 0, 7); g.fill();
        g.lineWidth = 9; g.strokeStyle = '#ffffff';
        g.beginPath(); g.arc(58, 80, 26, 0.3, 5.2); g.stroke();
        g.fillRect(56, 42, 10, 34); g.fillRect(56, 70, 34, 9); g.fillRect(82, 70, 9, 34);
    }, { repeat: false, transparent: true });
    return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
}

/** The stalls of the lot (CityNav's), minus any under the store, its sidewalk or the fire lane. */
export function lotStalls(nav) {
    const out = [];
    if (!nav || !nav.stallCount) return out;
    for (let i = 0; i < nav.stallCount; i++) {
        const x = nav.stallX[i], z = nav.stallZ[i];
        if (x < LOT.x0 || x > LOT.x1 || z < LOT.z0 || z > LOT.z1) continue;
        if (insideFootprint(x, z) || (z > 1610 && z < 1650 && x < -1880)) continue;
        out.push({ i, x, z, yaw: nav.stallYaw[i] });
    }
    return out;
}

/**
 * Groups stalls into rows (a column of stalls side by side, same x within 0.6 m, running in z, or the other way) and pairs
 * back-to-back rows into double rows. Returns [{ axis: 'z' | 'x', across, a0, a1, w }] (a double row: centre across its
 * width `across`, from a0 to a1 along it, w wide).
 */
export function doubleRows(stalls) {
    const cols = new Map();
    for (const s of stalls) {
        const runsZ = Math.abs(Math.cos(s.yaw)) < 0.5;            // car faces along x: the row runs along z
        const key = `${runsZ ? 'z' : 'x'}:${Math.round((runsZ ? s.x : s.z) / 0.6)}`;
        if (!cols.has(key)) cols.set(key, { axis: runsZ ? 'z' : 'x', at: 0, n: 0, along: [] });
        const c = cols.get(key);
        c.at += runsZ ? s.x : s.z; c.n++;
        c.along.push(runsZ ? s.z : s.x);
    }
    const rows = [];
    for (const c of cols.values()) {
        c.at /= c.n;
        c.along.sort((a, b) => a - b);
        // split where there's a gap (a cross aisle)
        let start = c.along[0];
        for (let k = 1; k <= c.along.length; k++) {
            if (k === c.along.length || c.along[k] - c.along[k - 1] > STALL_W * 2.2) {
                rows.push({ axis: c.axis, at: c.at, a0: start - STALL_W / 2, a1: c.along[k - 1] + STALL_W / 2 });
                if (k < c.along.length) start = c.along[k];
            }
        }
    }
    // pair rows ~ one stall length apart either side of a shared line
    const pairs = [], used = new Set();
    rows.sort((a, b) => a.at - b.at);
    for (let i = 0; i < rows.length; i++) {
        if (used.has(i)) continue;
        const r = rows[i];
        let best = -1;
        for (let j = i + 1; j < rows.length; j++) {
            const q = rows[j];
            if (used.has(j) || q.axis !== r.axis) continue;
            if (Math.abs(q.at - r.at - STALL_L * 2) < 1.6 && q.a0 < r.a1 && q.a1 > r.a0) { best = j; break; }
        }
        if (best >= 0) {
            const q = rows[best];
            used.add(i); used.add(best);
            pairs.push({ axis: r.axis, across: (r.at + q.at) / 2, a0: Math.min(r.a0, q.a0), a1: Math.max(r.a1, q.a1), w: q.at - r.at + STALL_L });
        } else {
            used.add(i);
            pairs.push({ axis: r.axis, across: r.at, a0: r.a0, a1: r.a1, w: STALL_L, single: true });
        }
    }
    return pairs;
}

/**
 * Builds the lot into `kit` (world coordinates). `ground(x, z)` is the terrain; `y0` the store's floor (the sidewalk's top).
 * Returns { islands, corrals, poles, sidewalk } for collision and the carts.
 */
export function buildLot(kit, nav, ground, y0) {
    const stalls = lotStalls(nav);
    const white = paint(0xf4f4f0), yellow = paint(0xf2c200), blue = paint(0x1e5bd6);
    const line = (m, x0, z0, x1, z1, w = 0.11) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.05) return;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const g = new THREE.PlaneGeometry(w, len);
        g.rotateX(-Math.PI / 2);
        g.rotateY(Math.atan2(x1 - x0, z1 - z0));
        kit._add(m, g, cx, ground(cx, cz) + 0.03, cz);
    };
    // ---- stall lines: each stall's two sides (shared ones once), the handicap ones blue with the symbol
    const seen = new Set();
    const hc = handicapMat();
    const nearDoor = (x, z) => ENTRANCES.some((e) => Math.abs(x - (e.x0 + e.x1) / 2) < 14 && z > 1585);
    for (const s of stalls) {
        const runsZ = Math.abs(Math.cos(s.yaw)) < 0.5;
        const isHc = nearDoor(s.x, s.z);
        for (const side of [-1, 1]) {
            const key = runsZ ? `z${Math.round(s.x * 2)}:${Math.round((s.z + side * STALL_W / 2) * 4)}` : `x${Math.round(s.z * 2)}:${Math.round((s.x + side * STALL_W / 2) * 4)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (runsZ) line(isHc ? blue : white, s.x - STALL_L / 2, s.z + side * STALL_W / 2, s.x + STALL_L / 2, s.z + side * STALL_W / 2);
            else line(isHc ? blue : white, s.x + side * STALL_W / 2, s.z - STALL_L / 2, s.x + side * STALL_W / 2, s.z + STALL_L / 2);
        }
        if (isHc) {
            const g = new THREE.PlaneGeometry(1.3, 1.3);
            g.rotateX(-Math.PI / 2);
            g.rotateY(s.yaw);
            kit._add(hc, g, s.x, ground(s.x, s.z) + 0.035, s.z);
        }
    }
    // ---- islands at each end of every double row: a raised curbed bed of grass, a tree; light poles on every other one
    const rows = doubleRows(stalls);
    const curb = mat('wm_curb', { color: 0xc9c6bd, glow: 0, rough: 0.9 }), grass = mat('wm_isle_grass', { color: 0x4f7a32, glow: 0, rough: 1 });
    const bark = mat('wm_bark', { color: 0x5a4330, glow: 0 }), leaf = mat('wm_leaf', { color: 0x3c6e2a, glow: 0, rough: 1 });
    const pole = mat('wm_lotpole', { color: 0x6f7477, glow: 0, rough: 0.5, metal: 0.6 }), head = mat('wm_lothead', { color: 0x2d3033, glow: 0, rough: 0.6 });
    const lampM = mat('wm_lotlamp', { color: 0xfff4d6, basic: true });
    const corralM = mat('wm_corral', { color: 0xb9bec2, glow: 0, rough: 0.4, metal: 0.6 }), corralTop = mat('wm_corraltop', { color: 0x0071ce, glow: 0.1, rough: 0.6 });
    const islands = [], corrals = [], poles = [];
    rows.forEach((r, k) => {
        if (r.a1 - r.a0 < STALL_W * 5) return;   // (a stub of a row: no islands)
        for (const end of [-1, 1]) {
            const a = end < 0 ? r.a0 - 1.4 : r.a1 + 1.4;
            const [x, z, w, d] = r.axis === 'z' ? [r.across, a, r.w, 2.4] : [a, r.across, 2.4, r.w];
            const g = ground(x, z);
            kit.box(curb, w, 0.18, d, x, g + 0.09, z);
            kit.box(grass, w - 0.3, 0.02, d - 0.3, x, g + 0.18, z);
            islands.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
            // a little tree on the island
            const tx = r.axis === 'z' ? x - w / 4 : x, tz = r.axis === 'z' ? z : z - d / 4;
            kit.cyl(bark, 0.07, 0.1, 2.2, tx, g + 1.2, tz, { seg: 6 });
            kit.sphere(leaf, 1.2, tx, g + 2.9, tz, 8);
            if ((k + (end > 0 ? 1 : 0)) % 2 === 0) {
                // a tall pole with two heads out on arms
                const px = r.axis === 'z' ? x + w / 4 : x, pz = r.axis === 'z' ? z : z + d / 4;
                kit.box(curb, 0.6, 0.6, 0.6, px, g + 0.3, pz);
                kit.cyl(pole, 0.11, 0.17, 11.4, px, g + 6.3, pz, { seg: 8 });
                for (const s of [-1, 1]) {
                    const hx = px + (r.axis === 'z' ? 0 : s * 1.1), hz = pz + (r.axis === 'z' ? s * 1.1 : 0);
                    kit.box(pole, r.axis === 'z' ? 0.08 : 2.2, 0.08, r.axis === 'z' ? 2.2 : 0.08, px, g + 11.9, pz);
                    kit.box(head, 0.7, 0.18, 0.5, hx, g + 11.85, hz);
                    kit.box(lampM, 0.55, 0.02, 0.38, hx, g + 11.75, hz);
                }
                poles.push({ x: px, z: pz });
            }
            // a cart corral beside the island on every third row, out in the aisle-facing stall line
            if (k % 3 === 1 && end > 0) {
                const cx = r.axis === 'z' ? x : x + 2.4, cz = r.axis === 'z' ? z - 2.6 : z;
                const L = r.axis === 'z' ? [1.6, 4.2] : [4.2, 1.6];
                for (const s of [-1, 1]) {
                    if (r.axis === 'z') kit.box(corralM, 0.06, 1.0, L[1], cx + s * 0.8, g + 0.5, cz);
                    else kit.box(corralM, L[0], 1.0, 0.06, cx, g + 0.5, cz + s * 0.8);
                }
                kit.box(corralTop, L[0] + 0.1, 0.5, L[1] > L[0] ? 0.08 : L[1], cx, g + 2.0, r.axis === 'z' ? cz + L[1] / 2 : cz);
                corrals.push({ x: cx, z: cz, axis: r.axis, x0: cx - L[0] / 2, x1: cx + L[0] / 2, z0: cz - L[1] / 2, z1: cz + L[1] / 2 });
            }
        }
    });

    // ---- the storefront: a raised sidewalk along the front (round the vestibules), a yellow curb, the fire lane and its
    // crosswalks to each entrance, stop bars and "STOP"
    const walk = mat('wm_walk', { color: 0xbdb9b0, glow: 0, rough: 0.95 });
    const sidewalk = [
        { x0: -2085, x1: -1926.6, z0: 1621.5, z1: 1637.2 },
        { x0: -1926.6, x1: -1884.5, z0: 1621.5, z1: 1629.3 },
    ];
    for (const s of sidewalk) {
        const g = Math.min(ground(s.x0, s.z0), ground(s.x1, s.z0), ground((s.x0 + s.x1) / 2, s.z0));
        kit.block(walk, s.x0, g - 0.2, s.z0, s.x1, y0, s.z1, { tile: [2, 2] });
        // the curb's face painted yellow (facing the lot)
        kit._add(yellow, new THREE.PlaneGeometry(s.x1 - s.x0, Math.max(0.1, y0 - g)), (s.x0 + s.x1) / 2, (g + y0) / 2, s.z0 - 0.005, 0, Math.PI, 0);
    }
    const laneZ0 = 1612.5, laneZ1 = 1621.4;
    for (const e of ENTRANCES) {
        const c = (e.x0 + e.x1) / 2;
        for (let x = c - 4; x <= c + 4; x += 1.0) line(white, x, laneZ0, x, laneZ1, 0.5);
        line(white, c - 6.2, laneZ0 - 1.4, c + 6.2, laneZ0 - 1.4, 0.4);         // stop bars either side
        line(white, c - 6.2, laneZ1 + 0.2, c - 4.6, laneZ1 + 0.2, 0.4);
        const stop = new THREE.PlaneGeometry(4.2, 1.6);
        stop.rotateX(-Math.PI / 2);
        kit._add(textMat('STOP'), stop, c + 9, ground(c + 9, laneZ0 + 2) + 0.04, laneZ0 + 2);
    }
    // the fire lane's edge line, its yellow "FIRE LANE" text every 30 m
    line(yellow, -2085, laneZ0, -1884, laneZ0, 0.15);
    for (let x = -2070; x < -1890; x += 30) {
        if (ENTRANCES.some((e) => Math.abs(x - (e.x0 + e.x1) / 2) < 14)) continue;
        const t = new THREE.PlaneGeometry(4.4, 1.0);
        t.rotateX(-Math.PI / 2);
        kit._add(textMat('FIRE LANE', '#f2c200'), t, x, ground(x, (laneZ0 + laneZ1) / 2) + 0.04, (laneZ0 + laneZ1) / 2);
    }
    // the Garden Center's own front: pallets of mulch and soil out on the sidewalk under the fence
    const palletM = mat('wm_lotpallet', { color: 0x9a7a4e, glow: 0, rough: 0.9 }), soil = mat('wm_soilbags', { color: 0x5d4636, glow: 0, rough: 0.9 });
    for (let x = GARDEN.x0 + 2; x < GARDEN.x1 - 1; x += 3.2) {
        if (Math.abs(x - GARDEN.gateX) < 3) continue;
        kit.box(palletM, 1.2, 0.14, 1.0, x, y0 + 0.07, GARDEN.z0 - 2.2);
        kit.box(soil, 1.1, 0.7, 0.9, x, y0 + 0.5, GARDEN.z0 - 2.2);
    }
    return { stalls, rows, islands, corrals, poles, sidewalk };
}

/** On the raised sidewalk (its top height), or null. */
export function sidewalkAt(lot, x, z) {
    if (!lot) return null;
    for (const s of lot.sidewalk) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) return true;
    return null;
}
export { FOOTPRINT };
