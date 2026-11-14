/**
 * The Walmart Supercenter at 131 W Gypsy Lane Rd (OSM 192325877) laid out: the departments of its floor plan
 * (references/WalmartInteriorReference.png) put into the real footprint, the shelving and other fixtures in each, every
 * shelf's products, the checkouts, counters, entrances, the walls, and a walking grid for the people. No three.js / DOM.
 *
 * World: +x east, -z north. The store faces north onto its parking lot. The plan is drawn with the front at the bottom,
 * so its left is east: plan pixel (px, py) -> world (W.x(px), W.z(py)), the plan's walls fitted to the footprint's main
 * box (x -2078..-1899, z 1637 front .. 1737 back). The footprint's two front bump-outs are the entrance vestibules (Home
 * & Pharmacy to the east, Grocery to the west), the north-east box the Garden Center.
 */
import { PRODUCTS_BY_DEPT, DEPTS } from './walmartCatalog.js';

export const FOOTPRINT = [
    [-1885.3, 1629.2], [-1885.2, 1646.4], [-1898.9, 1646.5], [-1898.7, 1687.6], [-1898.4, 1748.3], [-1913.8, 1748.4], [-1913.9, 1737],
    [-1985.8, 1737.4], [-1985.7, 1755.3], [-2002.1, 1755.4], [-2033.9, 1755.5], [-2034, 1737.6], [-2078.2, 1737.9], [-2078.3, 1713.2],
    [-2085.6, 1713.2], [-2085.8, 1677.6], [-2078.3, 1677.6], [-2078.5, 1653.2], [-2078.6, 1642.6], [-2078.6, 1637.4], [-2058.5, 1637.3],
    [-2058.6, 1627.2], [-2035.1, 1627.5], [-2020.9, 1627.1], [-2020.8, 1637.1], [-1976.1, 1636.9], [-1976.4, 1628.2], [-1964.3, 1628.4],
    [-1952.9, 1628.4], [-1952, 1636.8], [-1949.5, 1636.8], [-1949.5, 1643.5], [-1926.6, 1643.4], [-1926.7, 1629.4], [-1906.2, 1628.9],
];

// the sales floor's box, and the plan pixels its walls are at
export const STORE = { x0: -2078.3, x1: -1898.8, z0: 1637.1, z1: 1737.5 };
const PLAN = { left: 55, right: 1235, back: 245, front: 840 };
export const W = {
    x: (px) => STORE.x1 - (px - PLAN.left) * (STORE.x1 - STORE.x0) / (PLAN.right - PLAN.left),
    z: (py) => STORE.z1 - (py - PLAN.back) * (STORE.z1 - STORE.z0) / (PLAN.front - PLAN.back),
};
/** A plan rectangle (pixels) as a world one { x0, z0, x1, z1 } (x0 < x1, z0 < z1). */
export function rectOf(px0, py0, px1, py1) {
    const a = W.x(px0), b = W.x(px1), c = W.z(py0), d = W.z(py1);
    return { x0: Math.min(a, b), x1: Math.max(a, b), z0: Math.min(c, d), z1: Math.max(c, d) };
}

// the entrances (world): each a vestibule out from the front wall, sliding doors in its outer and inner walls
export const ENTRANCES = [
    { name: 'Home & Pharmacy', x0: -1976.3, x1: -1952.6, zOut: 1628.3, zIn: 1636.9 },
    { name: 'Grocery', x0: -2058.5, x1: -2035.2, zOut: 1627.3, zIn: 1637.3 },
];
export const GARDEN = { x0: -1926.6, x1: -1885.3, z0: 1629.2, z1: 1646.4, gateX: -1906, intoX: -1914 };   // the Garden Center (covered, fenced)
// Customer Service, the Vision Center and the Pharmacy: nooks along the inside of the front wall (z0 1637.1), the counter
// across each with the staff on the wall side and you on the store side; `solids` are their walls, shelves, stanchions...
// (`zb` the wall behind; the pharmacy's is further in: the front wall steps back to z 1643.5 east of the Home & Pharmacy doors)
const wz = (x, z0, z1) => ({ x0: x - 0.08, x1: x + 0.08, z0, z1 }), wx = (z, x0, x1) => ({ x0, x1, z0: z - 0.08, z1: z + 0.08 });
const rope = (z, x0, x1) => ({ ...wx(z, x0, x1), rope: true });
export const SERVICE_NOOKS = {
    service: {
        label: 'Customer Service', zb: 1637.1, x0: -2004.6, x1: -1990.9, counter: { x0: -2003.5, x1: -1992, z0: 1641.6, z1: 1642.4 }, staffZ: 1640.4,
        serve: { x: -1997.7, z: 1643.3 }, queue: { z: 1645.5, x0: -1996.4, step: 1.15, n: 6, ropes: [1644.6, 1646.4], rx0: -1999, rx1: -1990.6 },
        solids: [wz(-2004.6, 1637.1, 1642.4), wz(-1990.9, 1637.1, 1642.4), { x0: -2003.5, x1: -1992, z0: 1637.15, z1: 1637.75 },
            rope(1644.6, -1999, -1990.6), rope(1646.4, -1999, -1990.6)],
    },
    vision: {
        label: 'Vision Center', zb: 1637.1, x0: -1989.2, x1: -1977.4, counter: { x0: -1987.6, x1: -1983.6, z0: 1641.8, z1: 1642.5 }, staffZ: 1640.8,
        serve: { x: -1985.6, z: 1643.3 }, chair: { x: -1979.4, z: 1643.7 }, chart: { x: -1979.4, z: 1637.25 }, doc: { x: -1980.6, z: 1642.6 },
        solids: [wz(-1989.2, 1637.1, 1643), wz(-1981.4, 1637.1, 1645.6), wz(-1977.4, 1637.1, 1645.6), wx(1645.6, -1980.0, -1977.4)],
    },
    pharmacy: {
        label: 'Pharmacy', zb: 1643.5, x0: -1949.4, x1: -1927, counter: { x0: -1948.6, x1: -1933.4, z0: 1648.0, z1: 1648.8 }, staffZ: 1646.9,
        drop: { x: -1946, z: 1649.6 }, pick: { x: -1940.8, z: 1649.6 }, consult: { x: -1936.2, z: 1649.6 }, bp: { x: -1929.4, z: 1649.4 },
        shelves: [1644.45, 1645.85], shelfX: [-1948.4, -1934.6],
        solids: [wz(-1949.4, 1643.5, 1648.8), wz(-1932.6, 1643.5, 1648.8), { x0: -1948.4, x1: -1934.6, z0: 1644.2, z1: 1644.7 },
            { x0: -1948.4, x1: -1934.6, z0: 1645.6, z1: 1646.1 }, { x0: -1932.4, x1: -1927.2, z0: 1643.7, z1: 1644.5 }, { x0: -1929.7, x1: -1929.1, z0: 1649.1, z1: 1649.7 }],
    },
};

// the Bakery and the Deli: side by side in the front-west corner (the front wall z 1637.3, the west wall x -2078.3), clear of the
// Grocery doors (x > -2058.5), the produce tables and the bakery's gondolas (z > 1654.8)
export const FRESH_NOOKS = {
    bakery: {
        label: 'Bakery', zb: 1637.3, x0: -2078.2, x1: -2068.5, counter: { x0: -2077.4, x1: -2069.3, z0: 1645.4, z1: 1646.2 }, staffZ: 1644.0,
        deco: { x: -2071.2, z: 1639.4 }, ovens: { x: -2076.2, z: 1638.6 },
        solids: [wz(-2068.5, 1637.3, 1646.2)],
    },
    deli: {
        label: 'Deli', zb: 1637.3, x0: -2068.5, x1: -2059.3, counter: { x0: -2067.7, x1: -2060.1, z0: 1645.4, z1: 1646.2 }, staffZ: 1644.0,
        slicer: { x: -2061.4, z: 1638.4 }, hot: { x0: -2062.6, x1: -2060.1 },
        solids: [wz(-2059.3, 1637.3, 1646.2), { x0: -2067.5, x1: -2059.6, z0: 1637.4, z1: 1638.0 }],
    },
};

// the gun counter (walmartGuns.js): Sporting Goods' back corner, east of its aisles (the back-left of the store as you walk
// in). Glass cases run across in front, the long guns in a rack on the back wall behind the clerk, the ammunition cabinet at
// its east end; a side wall on the west and a half door on the east close the clerk's side off.
export const GUN_NOOK = {
    label: 'Firearms', zb: 1737.0, x0: -1922.8, x1: -1899.0,
    counter: { x0: -1921.6, x1: -1903.6, z0: 1732.2, z1: 1733.0 }, staffZ: 1735.0, serve: { x: -1912.6, z: 1731.4 },
    rack: { x0: -1921.4, x1: -1908.4, z: 1736.4 }, ammo: { x0: -1907.4, x1: -1900.2, z: 1736.55 },
    solids: [{ x0: -1922.9, x1: -1922.7, z0: 1732.2, z1: 1737.0 }, { x0: -1903.6, x1: -1899.0, z0: 1732.3, z1: 1732.9 },
        { x0: -1921.4, x1: -1908.4, z0: 1736.2, z1: 1737.0 }, { x0: -1907.4, x1: -1900.2, z0: 1736.1, z1: 1737.0 }],
};

// the Subway nook (the bump-out east of the Grocery vestibule: the SUBWAY sign is on its front outside), its sandwich line
export const SUBWAY_NOOK = { x0: -2034.85, x1: -2021.15, z0: 1627.95, z1: 1637.1 };   // (just inside the building's own walls)
export const SUBWAY_LINE = { x0: -2033.4, x1: -2022.3, zb: 1630.6, zf: 1631.5, h: 0.95 };
export const SUBWAY_STAFF_Z = 1629.6, SUBWAY_CUSTOMER_Z = 1632.3;
export const AUTO_CARE = { x0: -1913.8, x1: -1898.6, z0: 1737.2, z1: 1748.3 };      // Auto Care Center (closed off: its bay doors face east)
export const STOCKROOM = { x0: -2033.9, x1: -1985.8, z0: 1737.5, z1: 1755.4 };      // the back room (employees only)

/**
 * The departments: [key, plan x0, y0, x1, y1, fixture, aisles run 'x' (east-west) or 'z' (north-south)]. Fixture as in
 * walmartCatalog.js DEPTS, here per area: gondola | wall | cooler | freezer | produce | rack | pallet | counter.
 */
const AREAS = [
    // the back wall row
    ['sports', 215, 250, 345, 334, 'gondola', 'z'], ['toys', 352, 250, 515, 334, 'gondola', 'z'], ['electronics', 525, 250, 755, 334, 'gondola', 'z'],
    ['office', 762, 250, 800, 334, 'gondola', 'z'], ['crafts', 806, 250, 870, 334, 'gondola', 'z'], ['pets', 876, 250, 975, 334, 'gondola', 'z'],
    // grocery
    ['dairy', 990, 246, 1232, 262, 'wall', 'x'], ['frozen', 1005, 266, 1165, 318, 'freezer', 'x'], ['alcohol', 1005, 320, 1165, 340, 'gondola', 'x'],
    ['cleaning', 1005, 345, 1165, 380, 'gondola', 'x'], ['paper', 1005, 383, 1165, 418, 'gondola', 'x'], ['deli', 1180, 300, 1232, 430, 'wall', 'z'],
    ['snacks', 1005, 422, 1165, 500, 'gondola', 'x'], ['grocery', 1005, 505, 1165, 640, 'gondola', 'x'], ['meat', 1180, 440, 1232, 640, 'wall', 'z'],
    ['produce', 1005, 648, 1112, 742, 'produce', 'x'], ['bakery', 1118, 652, 1232, 742, 'gondola', 'z'],
    // hardlines on the east side
    ['auto', 215, 368, 345, 410, 'gondola', 'x'], ['hardware', 272, 420, 345, 495, 'gondola', 'x'], ['paint', 272, 500, 345, 560, 'gondola', 'x'],
    ['hardware', 272, 565, 345, 630, 'gondola', 'x'], ['garden', 60, 470, 210, 745, 'pallet', 'z'], ['garden', 215, 660, 275, 745, 'gondola', 'z'],
    // home
    ['home', 375, 368, 515, 410, 'gondola', 'x'], ['furniture', 452, 415, 515, 452, 'pallet', 'x'], ['laundry', 375, 455, 445, 492, 'gondola', 'x'],
    ['bedding', 452, 458, 515, 520, 'gondola', 'x'], ['kitchen', 375, 525, 445, 590, 'gondola', 'x'], ['bath', 452, 525, 515, 582, 'gondola', 'x'],
    ['kitchen', 375, 592, 515, 630, 'gondola', 'x'],
    ['books', 548, 368, 600, 390, 'gondola', 'x'], ['party', 548, 395, 600, 500, 'gondola', 'x'], ['seasonal', 548, 508, 600, 640, 'gondola', 'x'],
    // apparel
    ['boys', 615, 368, 688, 440, 'rack', 'x'], ['girls', 692, 368, 788, 440, 'rack', 'x'], ['baby', 792, 368, 975, 450, 'gondola', 'x'],
    ['shoes', 615, 450, 755, 518, 'gondola', 'x'], ['mens', 615, 524, 755, 640, 'rack', 'x'], ['womens', 760, 450, 798, 640, 'rack', 'z'],
    ['shoes', 802, 452, 868, 518, 'gondola', 'x'], ['jewelry', 872, 462, 936, 518, 'counter', 'x'], ['intimates', 802, 524, 935, 598, 'rack', 'x'],
    ['womens', 940, 450, 975, 640, 'rack', 'z'], ['womens', 802, 602, 935, 640, 'rack', 'x'],
    // the front row
    ['clearance', 280, 660, 305, 745, 'gondola', 'z'], ['beauty', 310, 660, 365, 745, 'gondola', 'z'], ['personal', 370, 660, 420, 745, 'gondola', 'z'],
    ['health', 424, 660, 500, 712, 'gondola', 'z'],
];

// fixture sizes (m)
// (as in the reference video: tall grey gondolas packed to the top, endcaps on both ends, wall shelving along the walls)
export const FIX = {
    gondola: { depth: 1.2, h: 2.3, levels: [0.1, 0.46, 0.82, 1.18, 1.54, 1.9] },
    endcap: { depth: 0.55, h: 1.75, levels: [0.1, 0.48, 0.86, 1.24] },
    wall: { depth: 0.65, h: 2.6, levels: [0.1, 0.5, 0.9, 1.3, 1.7, 2.1] },
    island: { depth: 1.2, h: 0.95, levels: [0.55] },
    cooler: { depth: 0.95, h: 2.25, levels: [0.12, 0.52, 0.92, 1.32, 1.72] },
    freezer: { depth: 1.7, h: 2.15, levels: [0.12, 0.52, 0.92, 1.32, 1.72] },
    produce: { depth: 1.3, h: 0.95, levels: [0.62] },
    rack: { r: 0.62, h: 1.5 },
    pallet: { depth: 1.1, h: 0.15, levels: [0.15, 0.62, 1.09] },
    counter: { depth: 0.7, h: 1.0, levels: [0.55, 0.85] },
};
const AISLE = 1.95;          // walking room between two runs
const END_GAP = 1.75;        // clear at each end of a run (its endcap stands in it)
const WALL_ROOM = 3.1;       // floor kept clear along the outer walls (their shelving and an aisle in front of it)
const MAX_RUN = 26;          // longer runs are broken by a cross aisle

/** Deterministic random from a seed. */
export function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** The runs of shelving in an area: parallel runs along its `axis`, each double sided unless backed onto a wall. */
function runsFor(area, r, axis, fixture) {
    const F = FIX[fixture];
    const along0 = axis === 'x' ? r.x0 : r.z0, along1 = axis === 'x' ? r.x1 : r.z1;
    const across0 = axis === 'x' ? r.z0 : r.x0, across1 = axis === 'x' ? r.z1 : r.x1;
    const span = across1 - across0, pitch = F.depth + AISLE;
    const n = Math.max(1, Math.round(span / pitch));
    const out = [];
    const len = along1 - along0 - 2 * END_GAP;
    if (len < 1.5) return out;
    const pieces = Math.ceil(len / MAX_RUN), gap = 2.4, pl = (len - gap * (pieces - 1)) / pieces;
    for (let i = 0; i < n; i++) {
        const c = across0 + (i + 0.5) * span / n;
        for (let k = 0; k < pieces; k++) {
            const a = along0 + END_GAP + k * (pl + gap), b = a + pl;
            out.push(axis === 'x'
                ? { x0: a, x1: b, z0: c - F.depth / 2, z1: c + F.depth / 2 }
                : { x0: c - F.depth / 2, x1: c + F.depth / 2, z0: a, z1: b });
        }
    }
    return out;
}

// ---------------------------------------------------------------- the planogram ----------
// How a department's shelves are stocked, the way a real store's are: its product lines each get their own run of whole bays
// (4 ft sections), in order down the aisle, facing each other across it; shelves are set to the height of what's on them;
// inside a section the big sizes are low, the same product stands together, and a line with few products is stocked in
// vertical columns. Endcaps and promo pallets are one thing, massed.
const BAY = 1.22;
const ADJUSTABLE = new Set(['gondola', 'wall']);

/** One product's width on a shelf `gap` high: { fit, w }. */
function facing(p, gap) {
    const fit = Math.min(1, (gap * 0.92) / p.size[1]);
    return { fit, w: Math.max(0.05, p.size[0] * fit) };
}
/** The products of a department, grouped by product line, in the catalogue's (aisle) order. */
function linesOf(list) {
    const m = new Map();
    for (const p of list) { if (!m.has(p.line)) m.set(p.line, []); m.get(p.line).push(p); }
    return [...m.values()];
}
/** `n` bays shared out over the groups: at least one each, in proportion to the shelf they need. */
function shareBays(groups, n) {
    const need = groups.map((g) => g.reduce((t, p) => t + p.size[0], 0)), all = need.reduce((a, b) => a + b, 0) || 1;
    const out = need.map((w) => Math.max(1, Math.round(w / all * n)));
    const ratio = (i) => out[i] / (need[i] || 1);
    for (let sum = out.reduce((a, b) => a + b, 0); sum !== n;) {
        let best = -1;
        for (let i = 0; i < out.length; i++) {
            if (sum > n && out[i] < 2) continue;
            if (best < 0 || (sum > n ? ratio(i) > ratio(best) : ratio(i) < ratio(best))) best = i;
        }
        if (best < 0) break;
        out[best] += sum > n ? -1 : 1;
        sum += sum > n ? -1 : 1;
    }
    return out;
}
/** Shelf heights for a face of `fixture` holding things about `h` tall (fixed fixtures keep theirs). */
function levelsFor(fixture, h) {
    const F = FIX[fixture];
    let ys = F.levels;
    if (ADJUSTABLE.has(fixture)) {
        const top = F.levels[F.levels.length - 1] + 0.2, n = Math.max(3, Math.min(7, Math.round((top - 0.1) / (h * 1.1 + 0.08))));
        ys = Array.from({ length: n }, (_, i) => 0.1 + i * (top - 0.1) / n);
    }
    return ys.map((y, i) => ({ y, gap: (i + 1 < ys.length ? ys[i + 1] : F.h + 0.25) - y - 0.05, blocks: [] }));
}
/** One shelf from s0 to s1: every product at least one facing, the room left shared out evenly; what won't fit is left off. */
function stockRow(lv, s0, s1, ps) {
    const len = s1 - s0 - 0.03, items = [];
    let used = 0;
    for (const p of ps) { const q = facing(p, lv.gap); if (used + q.w > len) continue; used += q.w; items.push({ p, ...q, n: 1 }); }
    for (let more = items.length > 0; more;) {
        more = false;
        // (always the product with the least frontage so far)
        const q = items.filter((o) => used + o.w <= len).sort((a, b) => a.n * a.w - b.n * b.w)[0];
        if (q) { q.n++; used += q.w; more = true; }
    }
    const pad = items.length ? Math.max(0, len - used) / items.length : 0;
    let at = s0 + 0.015 + pad / 2;
    for (const o of items) {
        lv.blocks.push({ id: o.p.id, s0: at, s1: at + o.n * o.w, facings: o.n, fit: o.fit, w: o.w });
        at += o.n * o.w + pad;
    }
}
/** One section (a product line's stretch of a face): few products stand in columns, more go in rows, big ones low. */
function stockSection(levels, s0, s1, ps) {
    const n = levels.length;
    if (ps.length < n && s1 - s0 > 0.3) {
        const cw = (s1 - s0) / ps.length;
        ps.forEach((p, i) => { for (const lv of levels) stockRow(lv, s0 + i * cw, s0 + (i + 1) * cw, [p]); });
        return;
    }
    const big = ps.slice().sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
    levels.forEach((lv, i) => {
        const row = big.slice(Math.floor(i * big.length / n), Math.floor((i + 1) * big.length / n));
        stockRow(lv, s0, s1, row.sort((a, b) => a.color - b.color || (a.name < b.name ? -1 : 1)));   // (like next to like)
    });
}
/** Stocks all of a department's ordinary shelving. `slots`: { face, fixture, len, whole (one section to the face) }, in walking order. */
function stockDept(list, slots) {
    if (!slots.length || !list.length) return;
    const bays = [];
    for (const sl of slots) {
        const n = sl.whole ? 1 : Math.max(1, Math.round(sl.len / BAY));
        for (let i = 0; i < n; i++) bays.push({ sl, s0: i * sl.len / n, s1: (i + 1) * sl.len / n });
    }
    let groups = linesOf(list);
    if (groups.length > bays.length) {   // (more lines than bays: neighbours share)
        const n = groups.length, merged = [];
        for (let i = 0; i < bays.length; i++) merged.push(groups.slice(Math.floor(i * n / bays.length), Math.floor((i + 1) * n / bays.length)).flat());
        groups = merged;
    }
    const counts = shareBays(groups, bays.length);
    let at = 0;
    const sections = [];
    groups.forEach((g, gi) => {
        // its bays, joined into one stretch per face
        const parts = [];
        for (let k = 0; k < counts[gi] && at < bays.length; k++, at++) {
            const b = bays[at], last = parts[parts.length - 1];
            if (last && last.sl === b.sl && !b.sl.whole) last.s1 = b.s1; else parts.push({ sl: b.sl, s0: b.s0, s1: b.s1 });
        }
        const total = parts.reduce((t, p) => t + p.s1 - p.s0, 0) || 1;
        let done = 0;
        parts.forEach((p, i) => {
            const from = Math.floor(done / total * g.length);
            done += p.s1 - p.s0;
            const to = i === parts.length - 1 ? g.length : Math.floor(done / total * g.length);
            // (more stretches than products: the same ones again)
            sections.push({ ...p, ps: to > from ? g.slice(from, to) : [g[i % g.length]] });
        });
    });
    for (const sl of slots) {
        const mine = sections.filter((q) => q.sl === sl);
        const hs = mine.flatMap((q) => q.ps.map((p) => p.size[1])).sort((a, b) => a - b);
        sl.face.levels = sl.levelDefs ? sl.levelDefs.map((d) => ({ ...d, blocks: [] })) : levelsFor(sl.fixture, hs.length ? hs[Math.floor(hs.length * 0.7)] : 0.3);
        for (const q of mine) stockSection(sl.face.levels, q.s0, q.s1, q.ps);
    }
}
/** An endcap or a promo pallet: one product piled up (a second one on the lower half). */
function stockMassed(sl, ps) {
    const lv = sl.face.levels, half = Math.ceil(lv.length / 2);
    lv.forEach((l, i) => stockRow(l, 0, sl.len, [ps[ps.length > 1 && i < half ? 1 : 0]]));
}

/**
 * The whole layout. Fixtures: { type, dept, x0, z0, x1, z1, axis (the run's direction), h, faces: [{ dir (+1 / -1: the
 * face looks along +/- the axis across the run), levels: [{ y, gap, blocks }] }] }; racks / tables / pallets are fixtures
 * too (faces round them). Also the walls (collision rects), the checkouts, counters, service spots, the walking grid.
 */
export function buildLayout() {
    const rand = rng(1473);
    const fixtures = [];
    const slots = {}, massed = [];
    const slot = (dept, o) => { (slots[dept] = slots[dept] || []).push(o); return o.face; };
    /** Faces of a shelving fixture, stocked at the end (stockDept). */
    const shelfFaces = (dept, fixture, len, sides, whole = false) => sides.map((dir) => slot(dept, { face: { dir, levels: [] }, fixture, len, whole }));
    /** One face with levels of its own (tables, racks, cases, pallets). */
    const ownFace = (dept, len, levelDefs, dir = 1) => slot(dept, { face: { dir, levels: [] }, len, whole: true, levelDefs });
    /** Faces that show one thing, massed: not part of the department's run. */
    const massFaces = (dept, fixture, len, sides) => sides.map((dir) => {
        const face = { dir, levels: FIX[fixture].levels.map((y, li, L) => ({ y, gap: (li + 1 < L.length ? L[li + 1] : FIX[fixture].h + 0.25) - y - 0.05, blocks: [] })) };
        massed.push({ dept, face, len });
        return face;
    });
    const areas = [];
    for (const [dept, px0, py0, px1, py1, fixture, axis] of AREAS) {
        const r = rectOf(px0, py0, px1, py1);
        areas.push({ dept, ...r, name: DEPTS[dept].name });
        if (fixture === 'gondola' || fixture === 'freezer') {
            // (kept off the outer walls: their own shelving runs along them)
            const rr = { x0: Math.max(r.x0, STORE.x0 + WALL_ROOM), x1: Math.min(r.x1, STORE.x1 - WALL_ROOM), z0: r.z0, z1: Math.min(r.z1, STORE.z1 - WALL_ROOM) };
            for (const run of runsFor(dept, rr, axis, fixture)) {
                const len = axis === 'x' ? run.x1 - run.x0 : run.z1 - run.z0;
                fixtures.push({ type: fixture, dept, ...run, axis, h: FIX[fixture].h, faces: shelfFaces(dept, fixture, len, [-1, 1]) });
                if (fixture !== 'gondola') continue;
                // an endcap on each end, facing out along the run (promotions: what the aisle's selling)
                const E = FIX.endcap, c = axis === 'x' ? (run.z0 + run.z1) / 2 : (run.x0 + run.x1) / 2;
                for (const end of [-1, 1]) {
                    const at = end < 0 ? (axis === 'x' ? run.x0 : run.z0) : (axis === 'x' ? run.x1 : run.z1);
                    const a0 = end < 0 ? at - E.depth : at, a1 = end < 0 ? at : at + E.depth;
                    const ec = axis === 'x' ? { x0: a0, x1: a1, z0: c - 0.6, z1: c + 0.6 } : { x0: c - 0.6, x1: c + 0.6, z0: a0, z1: a1 };
                    fixtures.push({ type: 'endcap', dept, ...ec, axis: axis === 'x' ? 'z' : 'x', h: E.h, faces: massFaces(dept, 'endcap', 1.2, [end]) });
                }
            }
        } else if (fixture === 'wall') {
            // shelving / coolers along the outer wall the area backs onto (the back wall, or the west wall)
            const F = dept === 'deli' || dept === 'meat' || dept === 'dairy' ? FIX.cooler : FIX.wall;
            const type = F === FIX.cooler ? 'cooler' : 'wall';
            const run = axis === 'x' ? { x0: r.x0 + 0.6, x1: r.x1 - 0.6, z0: STORE.z1 - 0.2 - F.depth, z1: STORE.z1 - 0.2, dir: -1 }
                : { x0: STORE.x0 + 0.2, x1: STORE.x0 + 0.2 + F.depth, z0: r.z0 + 0.4, z1: r.z1 - 0.4, dir: 1 };
            const len = axis === 'x' ? run.x1 - run.x0 : run.z1 - run.z0;
            fixtures.push({ type, dept, x0: run.x0, x1: run.x1, z0: run.z0, z1: run.z1, axis, h: F.h, wallSide: true,
                faces: shelfFaces(dept, type, len, [run.dir]) });
        } else if (fixture === 'produce') {
            // angled tables in a grid
            for (let x = r.x0 + 2.2; x + 1.3 < r.x1 - 1.4; x += 3.6) {
                for (let z = r.z0 + 2.0; z + 1.3 < r.z1 - 1.5; z += 3.1) {
                    fixtures.push({ type: 'produce', dept, x0: x, x1: x + 2.5, z0: z, z1: z + 1.3, axis: 'x', h: FIX.produce.h,
                        faces: shelfFaces(dept, 'produce', 2.5, [-1, 1], true) });
                }
            }
        } else if (fixture === 'rack') {
            // round racks of hanging clothes (and a folding table now and then)
            let k = 0;
            for (let x = r.x0 + 1.7; x < r.x1 - 1.4; x += 2.7) {
                for (let z = r.z0 + 1.7; z < r.z1 - 1.4; z += 2.7) {
                    const table = (k++ % 5) === 3;
                    const R = FIX.rack.r;
                    if (table) fixtures.push({ type: 'table', dept, x0: x - 0.8, x1: x + 0.8, z0: z - 0.5, z1: z + 0.5, axis: 'x', h: 0.8,
                        faces: [ownFace(dept, 1.5, [{ y: 0.8, gap: 0.5 }])] });
                    else fixtures.push({ type: 'rack', dept, x0: x - R, x1: x + R, z0: z - R, z1: z + R, cx: x, cz: z, axis: 'x', h: FIX.rack.h,
                        faces: [ownFace(dept, Math.PI * 2 * R, [{ y: 1.45, gap: 1.0 }])] });
                }
            }
        } else if (fixture === 'pallet') {
            for (let x = r.x0 + 1.6; x + 1.2 < r.x1 - 1.0; x += 2.9) {
                for (let z = r.z0 + 1.6; z + 1.1 < r.z1 - 1.0; z += 2.7) {
                    fixtures.push({ type: 'pallet', dept, x0: x, x1: x + 1.25, z0: z, z1: z + 1.1, axis: 'x', h: 1.5,
                        faces: [ownFace(dept, 1.2, FIX.pallet.levels.map((y) => ({ y, gap: 0.45 })))] });
                }
            }
        } else if (fixture === 'counter') {
            // a U of glass jewelry cases with a clerk inside
            const t = 0.7;
            for (const c of [{ x0: r.x0 + 1, x1: r.x1 - 1, z0: r.z0 + 1, z1: r.z0 + 1 + t, dir: -1 }, { x0: r.x0 + 1, x1: r.x0 + 1 + t, z0: r.z0 + 1 + t, z1: r.z1 - 1, dir: -1, axis: 'z' },
                { x0: r.x1 - 1 - t, x1: r.x1 - 1, z0: r.z0 + 1 + t, z1: r.z1 - 1, dir: 1, axis: 'z' }]) {
                const axis2 = c.axis || 'x', len = axis2 === 'x' ? c.x1 - c.x0 : c.z1 - c.z0;
                fixtures.push({ type: 'case', dept, x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1, axis: axis2, h: FIX.counter.h,
                    faces: [ownFace(dept, len, FIX.counter.levels.map((y) => ({ y, gap: 0.22 })), c.dir)] });
            }
        }
    }

    // ---- the outer walls: every department that backs onto one has wall shelving down it (coolers for the fresh ones,
    // which their own areas already put there) and its name in big letters on the wall over it (wallSigns)
    const wallSigns = [];
    const FRESH_WORDS = { dairy: ['DAIRY', 'YOGURT', 'EGGS', 'JUICE', 'BUTTER', 'CHEESE'], meat: ['BEEF', 'PORK', 'POULTRY', 'SEAFOOD'], deli: ['DELI'],
        bakery: ['BAKERY'], frozen: ['FROZEN'] };
    const FRESH = new Set(['dairy', 'meat', 'deli', 'bakery', 'frozen', 'produce', 'alcohol']);
    const DOORS_BACK = [[-2012, -2008], [-1908, -1904]];      // (the back rooms' doors: kept clear)
    const signFor = (dept, wall, a0, a1) => {
        const words = FRESH_WORDS[dept] || [DEPTS[dept].name.toUpperCase()];
        const n = words.length, step = (a1 - a0) / n;
        words.forEach((text, i) => wallSigns.push({ text, dept, wall, a0: a0 + i * step, a1: a0 + (i + 1) * step, style: FRESH.has(dept) ? 'fresh' : 'gm' }));
    };
    const addWallRun = (dept, wall, a0, a1, type = 'wall') => {
        const F = FIX[type];
        for (const [s0, s1] of wall === 'back' ? cutRuns(a0, a1, DOORS_BACK) : [[a0, a1]]) {
            if (s1 - s0 < 2) continue;
            const run = wall === 'back' ? { x0: s0, x1: s1, z0: STORE.z1 - 0.2 - F.depth, z1: STORE.z1 - 0.2, axis: 'x', dir: -1 }
                : wall === 'west' ? { x0: STORE.x0 + 0.2, x1: STORE.x0 + 0.2 + F.depth, z0: s0, z1: s1, axis: 'z', dir: 1 }
                    : { x0: STORE.x1 - 0.2 - F.depth, x1: STORE.x1 - 0.2, z0: s0, z1: s1, axis: 'z', dir: -1 };
            fixtures.push({ type, dept, x0: run.x0, x1: run.x1, z0: run.z0, z1: run.z1, axis: run.axis, h: F.h, wallSide: true, faces: shelfFaces(dept, type, s1 - s0, [run.dir]) });
        }
    };
    const near = (a, wall) => wall === 'back' ? a.z1 > STORE.z1 - 3 : wall === 'west' ? a.x0 < STORE.x0 + 3 : a.x1 > STORE.x1 - 3;
    const hasWallRun = (dept) => fixtures.some((f) => f.wallSide && f.dept === dept);
    for (const wall of ['back', 'west', 'east']) {
        for (const a of areas) {
            if (!near(a, wall)) continue;
            const a0 = wall === 'back' ? a.x0 + 0.3 : a.z0 + 0.3, a1 = wall === 'back' ? a.x1 - 0.3 : a.z1 - 0.3;
            if (a1 - a0 < 3) continue;
            if (!hasWallRun(a.dept) || (wall === 'back' && a.dept !== 'dairy')) {
                if (!(FRESH.has(a.dept) && hasWallRun(a.dept))) addWallRun(a.dept, wall, a0, a1, a.dept === 'frozen' ? 'cooler' : 'wall');
            }
            if (!wallSigns.some((s) => s.dept === a.dept && s.wall === wall)) signFor(a.dept, wall, a0, a1);
        }
    }
    // the meat wall's island cases out in front of it
    const meat = areas.find((a) => a.dept === 'meat');
    if (meat) {
        for (let z = meat.z0 + 1.5; z + 5 < meat.z1 - 1; z += 6.6) {
            const x0 = STORE.x0 + 4.4;
            fixtures.push({ type: 'island', dept: 'meat', x0, x1: x0 + FIX.island.depth, z0: z, z1: z + 5, axis: 'z', h: FIX.island.h, faces: shelfFaces('meat', 'island', 5, [-1, 1]) });
        }
    }
    // pallets of whatever's on promotion down the middle of the main aisles (the "action alley")
    const alleys = [{ z: (W.z(334) + W.z(368)) / 2, x0: W.x(985), x1: W.x(220) }, { z: (W.z(640) + W.z(652)) / 2 + 0.3, x0: W.x(985), x1: W.x(280) }];
    const promo = ['snacks', 'alcohol', 'paper', 'sports', 'toys', 'garden', 'seasonal', 'cleaning', 'electronics', 'party'];
    let pk = 0;
    for (const al of alleys) {
        for (let x = Math.min(al.x0, al.x1) + 6; x < Math.max(al.x0, al.x1) - 6; x += 15) {
            const dept = promo[pk++ % promo.length];
            fixtures.push({ type: 'pallet', dept, x0: x - 0.62, x1: x + 0.62, z0: al.z - 0.55, z1: al.z + 0.55, axis: 'x', h: 1.5, promo: true,
                faces: massFaces(dept, 'pallet', 1.2, [1]) });
        }
    }
    // ---- every department's shelves are known now: stock them
    for (const dept of Object.keys(slots)) stockDept(PRODUCTS_BY_DEPT[dept] || [], slots[dept]);
    const massNext = {};
    for (const m of massed) {
        const groups = linesOf(PRODUCTS_BY_DEPT[m.dept] || []);
        if (!groups.length) continue;
        const k = massNext[m.dept] = (massNext[m.dept] || 0) + 1, g = groups[k % groups.length];
        stockMassed(m, [g[k % g.length], g[(k + 1) % g.length]]);
    }

    // ---- the front end: checkout lanes (cashiers), self-checkout, service desks, the pharmacy, deli and bakery counters, Subway
    const co = rectOf(585, 664, 980, 712);
    const lanes = [];
    const nLanes = 18, laneW = (co.x1 - co.x0) / nLanes;
    for (let i = 0; i < nLanes; i++) {
        const x = co.x1 - (i + 0.5) * laneW;          // lane 1 at the east end
        lanes.push({ n: i + 1, x, belt: { x0: x - 0.35, x1: x + 0.35, z0: co.z0 + 1.0, z1: co.z1 - 1.6 }, cashier: { x: x + 0.95, z: co.z0 + 2.4 },
            register: { x: x + 0.75, z: co.z0 + 1.5 }, pay: { x: x - 0.2, z: co.z0 + 1.3 }, queueAt: { x: x - 0.2, z: co.z1 + 0.9 },
            open: i % 3 !== 2 && i < 15, self: false });
    }
    const self = rectOf(560, 664, 585, 712);
    for (let k = 0; k < 6; k++) {
        const z = self.z0 + 1.2 + k * ((self.z1 - self.z0 - 2.4) / 5);
        lanes.push({ n: 100 + k, x: (self.x0 + self.x1) / 2, self: true, open: true, kiosk: { x: (self.x0 + self.x1) / 2 + 0.6, z },
            pay: { x: (self.x0 + self.x1) / 2 - 0.4, z }, queueAt: { x: (self.x0 + self.x1) / 2 - 0.4 - (k % 2) * 0.9, z: self.z1 + 1.2 } });
    }
    const counters = [
        // the Bakery and the Deli: nooks side by side along the front wall west of the Grocery doors (walmartFresh.js)
        ...Object.entries(FRESH_NOOKS).map(([kind, n]) => ({ kind, ...n.counter, label: n.label, staffZ: n.staffZ, staffYaw: 0, own: true })),
        // Customer Service, the Vision Center and the Pharmacy: nooks along the front wall (walmartServices.js), staff behind
        ...Object.entries(SERVICE_NOOKS).map(([kind, n]) => ({ kind, ...n.counter, label: n.label, staffZ: n.staffZ, staffYaw: 0, own: true })),
        // Subway: in its own nook beside the Grocery entrance (SUBWAY_NOOK), the line run along it, its staff behind
        { kind: 'subway', x0: SUBWAY_LINE.x0, x1: SUBWAY_LINE.x1, z0: SUBWAY_LINE.zb, z1: SUBWAY_LINE.zf, label: 'SUBWAY', staffZ: SUBWAY_STAFF_Z, staffYaw: 0, own: true },
        // the gun counter (walmartGuns.js): the clerk behind the glass, facing the store
        { kind: 'guns', ...GUN_NOOK.counter, label: GUN_NOOK.label, staffZ: GUN_NOOK.staffZ, staffYaw: Math.PI, own: true },
    ];
    // restrooms by the front: a door in a wall box
    const restrooms = { ...rectOf(760, 790, 800, 838), door: { x: W.x(780), z: W.z(790) } };

    // ---- walls (collision boxes): the outer walls with their openings, the vestibules' inner walls, the back rooms
    const walls = [];
    const T = 0.35;
    const wallX = (z, xa, xb, gaps = []) => cutRuns(Math.min(xa, xb), Math.max(xa, xb), gaps).forEach(([a, b]) => walls.push({ x0: a, x1: b, z0: z - T / 2, z1: z + T / 2 }));
    const wallZ = (x, za, zb, gaps = []) => cutRuns(Math.min(za, zb), Math.max(za, zb), gaps).forEach(([a, b]) => walls.push({ x0: x - T / 2, x1: x + T / 2, z0: a, z1: b }));
    for (let i = 0; i < FOOTPRINT.length; i++) {
        const [ax, az] = FOOTPRINT[i], [bx, bz] = FOOTPRINT[(i + 1) % FOOTPRINT.length];
        const gaps = [];
        // the vestibules' outer doors (two pairs each), the Garden Center's gate
        for (const e of ENTRANCES) if (Math.abs(az - e.zOut) < 1.2 && Math.abs(bz - e.zOut) < 1.2) {
            const c = (e.x0 + e.x1) / 2;
            gaps.push([c - 6.2, c - 3.4], [c + 3.4, c + 6.2]);
        }
        if (Math.abs(az - GARDEN.z0) < 1 && Math.abs(bz - GARDEN.z0) < 1) gaps.push([GARDEN.gateX - 2, GARDEN.gateX + 2]);
        if (Math.abs(ax - bx) > Math.abs(az - bz)) wallX((az + bz) / 2, ax, bx, gaps);
        else wallZ((ax + bx) / 2, az, bz, gaps);
    }
    // inner wall of each vestibule: two sliding doors into the store
    for (const e of ENTRANCES) {
        const c = (e.x0 + e.x1) / 2;
        wallX(e.zIn, e.x0, e.x1, [[c - 6.2, c - 3.4], [c + 3.4, c + 6.2]]);
    }
    // between the Garden Center and the store (the front wall carries on east of the jog), a wide way through
    wallX(1643.5, GARDEN.x0, STORE.x1, [[GARDEN.intoX - 2.2, GARDEN.intoX + 2.2]]);
    // the back rooms: closed (a door you can't go through: employees only)
    wallX(STORE.z1, AUTO_CARE.x0, AUTO_CARE.x1);
    wallX(STORE.z1, STOCKROOM.x0, STOCKROOM.x1);
    // the restrooms (a box with a doorway) and the front desks / counters as solid boxes
    wallX(restrooms.z1, restrooms.x0, restrooms.x1);
    wallX(restrooms.z0, restrooms.x0, restrooms.x1, [[restrooms.door.x - 0.7, restrooms.door.x + 0.7]]);
    wallZ(restrooms.x0, restrooms.z0, restrooms.z1);
    wallZ(restrooms.x1, restrooms.z0, restrooms.z1);

    // ---- solid boxes (the player, carts and people keep out of them)
    const N = SUBWAY_NOOK, SL = SUBWAY_LINE;
    const subwaySolids = [
        { x0: N.x0 + 0.3, x1: N.x1 - 0.3, z0: N.z0, z1: N.z0 + 0.75 },                       // the back counter, oven, bread rack
        { x0: N.x0 - 0.2, x1: N.x0 + 0.06, z0: N.z0, z1: N.z1 },                             // the wall to the vestibule
        { x0: N.x0, x1: SL.x0, z0: N.z0, z1: SL.zf }, { x0: SL.x1, x1: N.x1, z0: N.z0, z1: SL.zf },   // the ends of the line (staff only behind)
        { x0: N.x0 + 0.1, x1: N.x0 + 0.75, z0: SUBWAY_CUSTOMER_Z + 1.2, z1: SUBWAY_CUSTOMER_Z + 2.6 }, // the fountain
        { x0: N.x1 - 0.7, x1: N.x1 - 0.1, z0: SUBWAY_CUSTOMER_Z + 0.4, z1: SUBWAY_CUSTOMER_Z + 1.4 }, // the chips rack
    ];
    const solids = [];
    const pushSolid = (o, kind) => solids.push({ x0: o.x0, x1: o.x1, z0: o.z0, z1: o.z1, kind });
    for (const f of fixtures) pushSolid(f, f.type);
    for (const w of walls) pushSolid(w, 'wall');
    for (const l of lanes) {
        if (l.self) pushSolid({ x0: l.kiosk.x - 0.3, x1: l.kiosk.x + 0.3, z0: l.kiosk.z - 0.3, z1: l.kiosk.z + 0.3 }, 'kiosk');
        else pushSolid(l.belt, 'belt');
    }
    for (const c of counters) pushSolid(c, 'counter');
    for (const b of subwaySolids) pushSolid(b, 'counter');
    for (const n of Object.values(SERVICE_NOOKS)) for (const b of n.solids) pushSolid(b, 'counter');
    for (const n of Object.values(FRESH_NOOKS)) for (const b of n.solids) pushSolid(b, 'counter');
    for (const b of GUN_NOOK.solids) pushSolid(b, 'counter');

    const layout = { fixtures, areas, lanes, counters, restrooms, walls, solids, wallSigns, footprint: FOOTPRINT, store: STORE, entrances: ENTRANCES };
    layout.grid = buildGrid(layout);
    layout.spots = spotsFor(layout);
    return layout;
}

/** [a, b] minus the gaps (each [g0, g1]): the solid pieces. */
function cutRuns(a, b, gaps) {
    const out = [];
    let s = a;
    for (const [g0, g1] of gaps.slice().sort((p, q) => p[0] - q[0])) {
        if (g1 <= s || g0 >= b) continue;
        if (g0 > s) out.push([s, g0]);
        s = Math.max(s, g1);
    }
    if (s < b) out.push([s, b]);
    return out;
}

/** Inside the footprint (even-odd). */
export function insideFootprint(x, z, ring = FOOTPRINT) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i], [xj, zj] = ring[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
}

// ---- the walking grid: CELL m squares over the footprint's box; a cell is open if it's inside, clear of solids by `PAD`
export const GRID = { CELL: 0.5, PAD: 0.3 };
function buildGrid(L) {
    const xs = L.footprint.map((p) => p[0]), zs = L.footprint.map((p) => p[1]);
    const ox = Math.min(...xs) - 3, oz = Math.min(...zs) - 6;
    const w = Math.ceil((Math.max(...xs) + 3 - ox) / GRID.CELL), h = Math.ceil((Math.max(...zs) + 3 - oz) / GRID.CELL);
    const open = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const x = ox + (i + 0.5) * GRID.CELL, z = oz + (j + 0.5) * GRID.CELL;
        // the store inside, plus a strip of the sidewalk outside the front so people can walk in from the lot
        open[j * w + i] = insideFootprint(x, z) || (z < STORE.z0 && z > STORE.z0 - 15 && x > STORE.x0 - 2 && x < -1880) ? 1 : 0;
    }
    // the back rooms are closed
    for (const r of [AUTO_CARE, STOCKROOM]) markRect(open, w, h, ox, oz, r, 0, 0);
    for (const s of L.solids) markRect(open, w, h, ox, oz, s, 0, GRID.PAD);
    return { ox, oz, w, h, cell: GRID.CELL, open };
}
function markRect(open, w, h, ox, oz, r, v, pad) {
    const i0 = Math.max(0, Math.floor((r.x0 - pad - ox) / GRID.CELL)), i1 = Math.min(w - 1, Math.floor((r.x1 + pad - ox) / GRID.CELL));
    const j0 = Math.max(0, Math.floor((r.z0 - pad - oz) / GRID.CELL)), j1 = Math.min(h - 1, Math.floor((r.z1 + pad - oz) / GRID.CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) open[j * w + i] = v;
}

/** Is a point walkable on the grid. */
export function gridOpen(G, x, z) {
    const i = Math.floor((x - G.ox) / G.cell), j = Math.floor((z - G.oz) / G.cell);
    return i >= 0 && j >= 0 && i < G.w && j < G.h && G.open[j * G.w + i] === 1;
}
/** The nearest open cell's centre to (x, z) within `r` m, or null. */
export function nearestOpen(G, x, z, r = 4) {
    const ci = Math.floor((x - G.ox) / G.cell), cj = Math.floor((z - G.oz) / G.cell), R = Math.ceil(r / G.cell);
    let best = null, bd = Infinity;
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= G.w || j >= G.h || !G.open[j * G.w + i]) continue;
        const d = di * di + dj * dj;
        if (d < bd) { bd = d; best = [G.ox + (i + 0.5) * G.cell, G.oz + (j + 0.5) * G.cell]; }
    }
    return best;
}

/**
 * A* over the grid (8-way, no corner cutting) from (x0, z0) to (x1, z1): [[x, z], ...] smoothed to the corners that
 * matter, or null. `budget` caps the cells looked at.
 */
export function findPath(G, x0, z0, x1, z1, budget = 60000) {
    const a = nearestOpen(G, x0, z0, 3), b = nearestOpen(G, x1, z1, 3);
    if (!a || !b) return null;
    const W_ = G.w, N = G.w * G.h;
    const si = Math.floor((a[0] - G.ox) / G.cell) + Math.floor((a[1] - G.oz) / G.cell) * W_;
    const gi = Math.floor((b[0] - G.ox) / G.cell) + Math.floor((b[1] - G.oz) / G.cell) * W_;
    if (!G._g || G._g.length !== N) { G._g = new Float32Array(N); G._from = new Int32Array(N); G._seen = new Uint32Array(N); G._stamp = 0; }
    const g = G._g, from = G._from, seen = G._seen;
    const stamp = ++G._stamp;
    const gx = gi % W_, gz = (gi / W_) | 0;
    const H = (k) => { const dx = Math.abs((k % W_) - gx), dz = Math.abs(((k / W_) | 0) - gz); return (dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz)); };
    const heap = [], push = (f, k) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    seen[si] = stamp; g[si] = 0; from[si] = -1;
    push(H(si), si);
    let found = false, n = 0;
    const closed = new Set();
    while (heap.length && n++ < budget) {
        const [, k] = pop();
        if (k === gi) { found = true; break; }
        if (closed.has(k)) continue;
        closed.add(k);
        const ki = k % W_, kj = (k / W_) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const i = ki + di, j = kj + dj;
            if (i < 0 || j < 0 || i >= W_ || j >= G.h) continue;
            const m = j * W_ + i;
            if (!G.open[m]) continue;
            if (di && dj && (!G.open[kj * W_ + i] || !G.open[j * W_ + ki])) continue;   // (no cutting corners)
            const ng = g[k] + (di && dj ? Math.SQRT2 : 1);
            if (seen[m] === stamp && ng >= g[m]) continue;
            seen[m] = stamp; g[m] = ng; from[m] = k;
            push(ng + H(m), m);
        }
    }
    if (!found) return null;
    const cells = [];
    for (let k = gi; k >= 0; k = from[k]) cells.push(k);
    cells.reverse();
    const pts = cells.map((k) => [G.ox + ((k % W_) + 0.5) * G.cell, G.oz + (((k / W_) | 0) + 0.5) * G.cell]);
    // string-pulling: keep a point only where the straight line from the last kept one stops being clear
    const out = [pts[0]];
    let last = 0;
    for (let i = 2; i < pts.length; i++) {
        if (!lineClear(G, pts[last][0], pts[last][1], pts[i][0], pts[i][1])) { out.push(pts[i - 1]); last = i - 1; }
    }
    out.push(pts[pts.length - 1]);
    out.push([x1, z1]);
    return out;
}
/** Whether the straight walk between two points stays on open cells (sampled every half cell, with a little width). */
export function lineClear(G, xa, za, xb, zb) {
    const d = Math.hypot(xb - xa, zb - za), n = Math.ceil(d / (G.cell * 0.5));
    const nx = -(zb - za) / (d || 1) * 0.2, nz = (xb - xa) / (d || 1) * 0.2;
    for (let k = 0; k <= n; k++) {
        const t = k / (n || 1), x = xa + (xb - xa) * t, z = za + (zb - za) * t;
        if (!gridOpen(G, x, z) || !gridOpen(G, x + nx, z + nz) || !gridOpen(G, x - nx, z - nz)) return false;
    }
    return true;
}

/** Where people stand: in front of each shelf block (shopping), at each lane, the greeters' spots. */
function spotsFor(L) {
    const shop = [];
    for (let fi = 0; fi < L.fixtures.length; fi++) {
        const f = L.fixtures[fi];
        if (f.type === 'rack' || f.type === 'table') {
            const p = nearestOpen(L.grid, f.cx !== undefined ? f.cx + 1.2 : f.x1 + 0.9, f.cz !== undefined ? f.cz : (f.z0 + f.z1) / 2, 2);
            if (p) shop.push({ fi, face: 0, x: p[0], z: p[1], look: [f.cx !== undefined ? f.cx : (f.x0 + f.x1) / 2, f.cz !== undefined ? f.cz : (f.z0 + f.z1) / 2] });
            continue;
        }
        f.faces.forEach((face, fc) => {
            const len = f.axis === 'x' ? f.x1 - f.x0 : f.z1 - f.z0;
            for (let s = 0.8; s < len - 0.4; s += 2.6) {
                // the point in the aisle in front of this face
                const cx = f.axis === 'x' ? f.x0 + s : (face.dir > 0 ? f.x1 + 0.75 : f.x0 - 0.75);
                const cz = f.axis === 'x' ? (face.dir > 0 ? f.z1 + 0.75 : f.z0 - 0.75) : f.z0 + s;
                if (!gridOpen(L.grid, cx, cz)) continue;
                const lx = f.axis === 'x' ? cx : (f.x0 + f.x1) / 2, lz = f.axis === 'x' ? (f.z0 + f.z1) / 2 : cz;
                shop.push({ fi, face: fc, s, x: cx, z: cz, look: [lx, lz] });
            }
        });
    }
    const greeters = L.entrances.map((e) => ({ x: (e.x0 + e.x1) / 2 + 2, z: e.zIn + 2.2, look: [(e.x0 + e.x1) / 2, e.zOut] }));
    return { shop, greeters };
}

/** Which department area (by the plan) a point's in, or null. */
export function areaAt(L, x, z) {
    for (const a of L.areas) if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1) return a;
    return null;
}
