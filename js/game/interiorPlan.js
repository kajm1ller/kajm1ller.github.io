/**
 * js/game/interiorPlan.js
 *
 * What's inside an ordinary building: rooms, doors, stairs, windows, furniture, seats and places to stand, generated from
 * its real footprint and what it's used for, the same every time for the same building. No three.js (interiors.js draws
 * it and runs it; test/unit/interiorPlan.test.js walks every building in town).
 *
 * Everything is in a local frame: u along the footprint's main wall direction, v inward from the wall the door's on,
 * y up from the ground floor. Each room is a closed box seen from inside. Collision is "stand inside a room or a doorway,
 * off the furniture" rather than wall boxes, so a plan can't leak.
 */
import { districtAt } from './districts.js';
import { furnish, kitchenette } from './interiorFurnish.js';

export const INT = Object.freeze({
    WALL: 0.06,         // m: each room's walls stand this far in from its edge
    DOOR_W: 1.1,        // (the player is 0.8 m wide)
    DOOR_H: 2.1,
    R: 0.4,             // the player's half width
    HOUSE_H: 2.8,       // floor to floor
    SHOP_H: 3.6,
    HALL: 1.45,
    REACH: 2.2,         // m: how close to a door to use it
    PORTAL_W: 1.1       // the gap a street or flat door hangs in
});

// ---------------------------------------------------------------- which buildings, and what they are ----------
const NO_ROOMS = new Set(['roof', 'carport', 'grandstand', 'stadium', 'silo', 'storage_tank', 'construction', 'ruins', 'stairs', 'transportation', 'bridge']);
const NO_ROOMS_AMENITY = new Set(['shelter', 'bicycle_parking', 'vending_machine', 'car_wash', 'fuel']);
const FAST_FOOD = /mcdonald|wendy|burger king|taco bell|arby|panera|rally'?s|dunkin|culver|subway|kfc|pizza hut|domino|papa john|little caesar|chipotle|starbucks|tim horton|popeye|sonic\b|white castle|jimmy john|hardee|dairy queen|\bdq\b|marco'?s|qdoba|wingstop|chick-fil|steak ?n|five guys|jersey mike|firehouse subs|potbelly|hungry howie/i;

/** The kind of inside a building has ('house', 'apartment', 'retail', ...), or null if it's left alone. `kind` is realBuildings' classify(b).kind. */
export function interiorProfile(b, kind) {
    const a = b.a, bt = a.bt || '';
    if (a.model || a.own) return null;                         // hand-built
    if (b.area < 9 || NO_ROOMS.has(bt) || NO_ROOMS_AMENITY.has(a.amenity)) return null;
    if (a.amenity === 'fast_food' || FAST_FOOD.test(JSON.stringify([a.nm, a.sign, a.signs, a.pylons]))) return null;
    if (bt === 'university' || bt === 'college' || a.amenity === 'university' || a.amenity === 'college') return null;
    const d = districtAt(b.cx, b.cz);
    if (d && d.type === 'UNIVERSITY') return null;

    const am = a.amenity, sh = a.shop;
    if (am === 'pub' || am === 'bar' || am === 'nightclub' || am === 'biergarten') return 'bar';
    if (am === 'restaurant' || am === 'cafe' || am === 'ice_cream' || am === 'events_venue') return 'restaurant';
    if (am === 'place_of_worship' || bt === 'church' || bt === 'chapel' || bt === 'cathedral') return 'church';
    if (am === 'school' || am === 'childcare' || bt === 'school' || bt === 'kindergarten') return 'school';
    if (am === 'clinic' || am === 'doctors' || am === 'dentist' || am === 'veterinary' || am === 'social_facility' || bt === 'hospital' || bt === 'clinic') return 'clinic';
    if (am === 'library') return 'library';
    if (am === 'bank' || am === 'post_office' || am === 'pharmacy' || ['hairdresser', 'beauty', 'laundry', 'dry_cleaning', 'funeral_directors', 'rental', 'mobile_phone', 'tobacco'].includes(sh)) return 'service';
    if (['car_repair', 'tyres', 'storage_rental'].includes(sh) || am === 'fire_station') return 'garage';
    if (sh) return 'retail';
    if (a.office || ['courthouse', 'townhall', 'community_centre', 'police', 'arts_centre', 'prison', 'studio', 'animal_shelter', 'recycling'].includes(am) || bt === 'office' || bt === 'government' || bt === 'public') return 'office';
    if (kind === 'apt') return 'apartment';
    if (kind === 'small') return 'shed';
    if (kind === 'factory') return 'industrial';
    if (kind === 'civic') return 'office';
    if (kind === 'shop') return bt === 'retail' ? 'retail' : ['retail', 'service', 'office'][parseInt(b.id, 10) % 3 || 0];
    if (kind === 'house') return bt === 'apartments' ? 'apartment' : 'house';
    return b.area > 2000 ? 'industrial' : a.fl >= 2 || (d && d.type === 'STUDENT') ? 'apartment' : 'office';
}

// ---------------------------------------------------------------- small helpers ----------
function rng(seed) {
    let s = (seed * 2654435761 >>> 0) || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pick = (r, list) => list[Math.floor(r() * list.length)];
function inPoly(poly, x, y) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
}
function polyDist(poly, x, y) {
    let best = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [ax, ay] = poly[j], [bx, by] = poly[i], ex = bx - ax, ey = by - ay;
        const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1);
        best = Math.min(best, Math.hypot(x - ax - ex * t, y - ay - ey * t));
    }
    return best;
}

/** Axis-aligned rectangles filling the polygon (largest first), each at least 2 m across, touching where they meet. */
export function decompose(poly, inset = 0.2, maxRects = 5, minSide = 2) {
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [u, v] of poly) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const res = clamp(Math.sqrt((u1 - u0) * (v1 - v0)) / 50, 0.25, 1.5);
    const W = Math.ceil((u1 - u0) / res), H = Math.ceil((v1 - v0) / res);
    const ok = (u, v) => inPoly(poly, u, v) && polyDist(poly, u, v) >= inset - 0.01;
    const free = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) free[j * W + i] = ok(u0 + (i + 0.5) * res, v0 + (j + 0.5) * res) ? 1 : 0;
    const rects = [];
    const clear = (r) => {   // every sample along a candidate rectangle's edges is in the footprint and off the rectangles so far
        const n = (a, b) => Math.max(2, Math.ceil((b - a) / 0.5));
        for (let k = 0, m = n(r.u0, r.u1); k <= m; k++) { const u = r.u0 + (r.u1 - r.u0) * k / m; if (!ok(u, r.v0) || !ok(u, r.v1)) return false; }
        for (let k = 0, m = n(r.v0, r.v1); k <= m; k++) { const v = r.v0 + (r.v1 - r.v0) * k / m; if (!ok(r.u0, v) || !ok(r.u1, v)) return false; }
        return !rects.some((o) => r.u0 < o.u1 - 1e-6 && r.u1 > o.u0 + 1e-6 && r.v0 < o.v1 - 1e-6 && r.v1 > o.v0 + 1e-6);
    };
    const heights = new Int32Array(W);
    for (let n = 0; n < maxRects; n++) {
        heights.fill(0);
        let best = null, bestA = 0;
        for (let j = 0; j < H; j++) {
            const st = [];
            for (let i = 0; i <= W; i++) {
                const h = i < W ? (free[j * W + i] ? (heights[i] += 1) : (heights[i] = 0)) : 0;
                let start = i;
                while (st.length && st[st.length - 1][1] >= h) {
                    const [s, sh] = st.pop();
                    const a = sh * (i - s);
                    if (a > bestA && sh * res >= Math.min(1.5, minSide) && (i - s) * res >= Math.min(1.5, minSide)) { bestA = a; best = [s, i, j - sh + 1, j + 1]; }
                    start = s;
                }
                st.push([start, h]);
            }
        }
        if (!best) break;
        const r = { u0: u0 + best[0] * res, u1: u0 + best[1] * res, v0: v0 + best[2] * res, v1: v0 + best[3] * res };
        for (let j = best[2]; j < best[3]; j++) for (let i = best[0]; i < best[1]; i++) free[j * W + i] = 0;
        // (the grid only knows whole cells: shrink onto the footprint if a corner pokes out, then grow to its real edges)
        for (let k = 0; k < 8 && !clear(r); k++) { r.u0 += 0.1; r.u1 -= 0.1; r.v0 += 0.1; r.v1 -= 0.1; }
        if (!clear(r)) continue;
        for (const side of ['u0', 'u1', 'v0', 'v1']) {
            const s = side.endsWith('0') ? -0.05 : 0.05;
            for (let k = 0; k < 40; k++) { const t = { ...r }; t[side] += s; if (!clear(t)) break; r[side] = t[side]; }
        }
        if (Math.min(r.u1 - r.u0, r.v1 - r.v0) >= minSide && (r.u1 - r.u0) * (r.v1 - r.v0) >= minSide * 3) rects.push(r);
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
            const cu = u0 + (i + 0.5) * res, cv = v0 + (j + 0.5) * res;
            if (cu > r.u0 && cu < r.u1 && cv > r.v0 && cv < r.v1) free[j * W + i] = 0;
        }
    }
    return rects.sort((a, b) => (b.u1 - b.u0) * (b.v1 - b.v0) - (a.u1 - a.u0) * (a.v1 - a.v0));
}

/** The local frame: U and V world unit vectors, O the world point of (0, 0). V points inward from the door's wall. */
export function frameOf(ring, door) {
    let lx = 1, lz = 0, best = 0;
    for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
        if (L > best) { best = L; lx = (bx - ax) / L; lz = (bz - az) / L; }
    }
    // of the four ways round, the one whose V goes most directly in from the door
    let vx = 0, vz = 1, top = -Infinity;
    for (const [cx, cz] of [[lx, lz], [-lz, lx], [-lx, -lz], [lz, -lx]]) {
        const d = -(cx * door.nx + cz * door.nz);
        if (d > top) { top = d; vx = cx; vz = cz; }
    }
    const ux = vz, uz = -vx;
    let mu = Infinity, mv = Infinity;
    for (const [x, z] of ring) { mu = Math.min(mu, x * ux + z * uz); mv = Math.min(mv, x * vx + z * vz); }
    return { ux, uz, vx, vz, ox: ux * mu + vx * mv, oz: uz * mu + vz * mv };
}
export const toWorld = (f, u, v) => [f.ox + f.ux * u + f.vx * v, f.oz + f.uz * u + f.vz * v];
export const toLocal = (f, x, z) => [(x - f.ox) * f.ux + (z - f.oz) * f.uz, (x - f.ox) * f.vx + (z - f.oz) * f.vz];

// ---------------------------------------------------------------- colours ----------
const PAINT = ['#b9b2a4', '#a9b0ab', '#b7a998', '#a6acb5', '#b5ae92', '#ac9f9a', '#a3ad9c', '#b8b0a8'];
const FABRIC = ['#54606e', '#6d4f45', '#4d5f4f', '#7a6a52', '#5a4d63', '#6f3f3f', '#3f4c5c'];
const WOOD = ['#6e4a2e', '#7f5a38', '#5a3d27', '#8a6a45', '#4a3322'];
const STOCK = ['#a8473d', '#c28a35', '#4d7fa3', '#5f8a4f', '#8a5a94', '#c4b45a', '#3f7f7a', '#b56a3f', '#d0d0c8'];
const BOOKS = ['#6e2f2a', '#2f4a63', '#3e5a3c', '#7a6a3f', '#4a3a55', '#8a8478', '#23262b', '#9a5a2e', '#5f2438', '#b4ad98'];
const W_ = '#c9c6bd', STEEL = '#8d9195', DARK = '#26272a', BLACK = '#17181a', CHROME = '#b3b7ba';

// ---------------------------------------------------------------- the plan ----------
export class Plan {
    constructor(b, frame, poly, seed, o = {}) {
        this.b = b; this.frame = frame; this.poly = poly; this.r = rng(seed); this.seed = seed;
        this.H = o.H || INT.HOUSE_H; this.rooms = []; this.doors = []; this.windows = []; this.boxes = []; this.cols = [];
        this.spots = []; this.portals = []; this.lamps = []; this.units = []; this.profile = o.profile; this.open = o.open !== false;
        this.party = o.party || null;
    }
    room(kind, f, u0, u1, v0, v1, o = {}) {
        if (u1 - u0 < 0.9 || v1 - v0 < 0.9) return null;
        const r = { kind, f, u0, u1, v0, v1, y: f * this.H, h: o.h || this.H - 0.32, floor: o.floor || 'wood', floorCol: o.floorCol || pick(this.r, WOOD), wall: o.wall || this.paint || (this.paint = pick(this.r, PAINT)),
            ceil: o.ceil || '#b4b0a7', occ: [], stair: o.stair || null, noWin: !!o.noWin };
        this.rooms.push(r);
        return r;
    }
    /** The wall two rooms on one level share, or null: { wall: 'u' | 'v', at, s0, s1 }. */
    shared(a, b) {
        const T = 0.12;
        if (Math.abs(a.u1 - b.u0) < T || Math.abs(b.u1 - a.u0) < T) {
            const s0 = Math.max(a.v0, b.v0), s1 = Math.min(a.v1, b.v1);
            if (s1 - s0 > 0) return { wall: 'u', at: Math.abs(a.u1 - b.u0) < T ? (a.u1 + b.u0) / 2 : (b.u1 + a.u0) / 2, s0, s1 };
        }
        if (Math.abs(a.v1 - b.v0) < T || Math.abs(b.v1 - a.v0) < T) {
            const s0 = Math.max(a.u0, b.u0), s1 = Math.min(a.u1, b.u1);
            if (s1 - s0 > 0) return { wall: 'v', at: Math.abs(a.v1 - b.v0) < T ? (a.v1 + b.v0) / 2 : (b.v1 + a.v0) / 2, s0, s1 };
        }
        return null;
    }
    door(a, b, o = {}) {
        const e = this.shared(a, b), w = o.w || INT.DOOR_W;
        const y = o.y !== undefined ? o.y : Math.max(a.y, b.y);
        if (!e || e.s1 - e.s0 < w + 0.2) return null;
        const c = clamp(o.at !== undefined ? o.at : (e.s0 + e.s1) / 2, e.s0 + w / 2 + 0.1, e.s1 - w / 2 - 0.1);
        const d = { a, b, wall: e.wall, at: e.at, c0: c - w / 2, c1: c + w / 2, y, h: o.h || INT.DOOR_H };
        this.doors.push(d);
        this._zone(a, d); this._zone(b, d);
        return d;
    }
    _zone(room, d) {   // nothing stands in front of a door
        const M = 0.45, D = 1.2;
        room.occ.push(d.wall === 'u' ? { u0: d.at - D, u1: d.at + D, v0: d.c0 - M, v1: d.c1 + M } : { u0: d.c0 - M, u1: d.c1 + M, v0: d.at - D, v1: d.at + D });
    }
    /** Doors from `root` outwards until every room's reached: each room joins by the first kind in `order` it shares a wall with. Rooms that can't be reached are dropped. */
    connect(list, root, order = ['hall', 'lobby', 'living', 'kitchen', 'dining', 'floor', 'store', 'back']) {
        const done = new Set([root]);
        const rank = (r) => { const i = order.indexOf(r.kind); return i < 0 ? order.length : i; };
        for (let more = true; more;) {
            more = false;
            for (const r of list) {
                if (done.has(r) || r.stair) continue;
                const near = [...done].filter((o) => !o.stair && o.f === r.f && o.kind !== 'bath' && (this.shared(o, r) || { s1: 0, s0: 0 }).s1 - (this.shared(o, r) || { s1: 0, s0: 0 }).s0 >= INT.DOOR_W + 0.2).sort((p, q) => rank(p) - rank(q));
                if (!near.length) continue;
                this.door(near[0], r);
                done.add(r);
                more = true;
            }
        }
        this.rooms = this.rooms.filter((r) => !list.includes(r) || r.stair || done.has(r));
        return done;
    }
    // ---------- stairs: a closed room two floors high with a door at each end of its hall-side wall
    stairs(f, u0, u1, v0, v1, axis, dir) {
        const rise = this.H, flight = rise * 1.15, land = 1.25, a0 = axis === 'u' ? u0 : v0, a1 = axis === 'u' ? u1 : v1;
        const start = dir > 0 ? a0 + land : a1 - land;
        const r = this.room('stair', f, u0, u1, v0, v1, { h: rise * 2 - 0.32, floor: 'carpet', floorCol: '#5d5450', stair: { axis, dir, start, flight, rise }, noWin: true });
        if (!r) return null;
        const n = Math.round(rise / 0.19), run = flight / n, col = '#6a5d55', y0 = r.y;
        const b0 = axis === 'u' ? v0 : u0, b1 = axis === 'u' ? v1 : u1;
        for (let i = 1; i <= n; i++) {
            const c0 = start + dir * (i - 1) * run, c1 = start + dir * i * run;
            this._stairBox(axis, Math.min(c0, c1), Math.max(c0, c1), b0 + INT.WALL, b1 - INT.WALL, y0, y0 + rise * (i - 0.5) / n, col);
        }
        const end = start + dir * flight;
        this._stairBox(axis, Math.min(end, dir > 0 ? a1 : a0), Math.max(end, dir > 0 ? a1 : a0), b0 + INT.WALL, b1 - INT.WALL, y0, y0 + rise, col);
        return r;
    }
    _stairBox(axis, a0, a1, b0, b1, y0, y1, col) {
        this.boxes.push(axis === 'u' ? { u0: a0, u1: a1, v0: b0, v1: b1, y0, y1, col, mat: 'carpet' } : { u0: b0, u1: b1, v0: a0, v1: a1, y0, y1, col, mat: 'carpet' });
    }
    /** The stairs' doors onto the hall below (at the foot) and the hall above (at the head). */
    stairDoors(s, below, above) {
        const st = s.stair, foot = st.start - st.dir * 0.65, head = st.start + st.dir * (st.flight + 0.65);
        if (below) this.door(below, s, { at: foot, y: s.y });
        if (above) this.door(above, s, { at: head, y: s.y + st.rise });
    }
    // ---------- after the rooms and doors
    finish(entry) {
        this._windows();
        this._entry(entry);
        // the room an office, a surgery or a school lets you into is its reception, not somebody's office
        const P = this.profile, first = (this.portals.find((o) => o.out) || {}).room;
        if (first && (P === 'office' || P === 'clinic' || P === 'school') && ['office', 'exam', 'classroom', 'meeting'].includes(first.kind)) {
            first.kind = 'reception'; first.floor = 'tile'; first.floorCol = '#8f8d84';
        }
        for (const r of this.rooms) furnish(this, r);
        // a shop too small for a till: you pay by the door
        const main = this.rooms.find((r) => r.kind === 'floor');
        if (main && this.entry && ((P === 'retail' && !(this.counters || []).some((k) => k.kind === 'till')) || ((P === 'bar' || P === 'restaurant') && !(this.counters || []).length))) (this.counters || (this.counters = [])).push({ kind: P === 'retail' ? 'till' : 'order', u: this.entry.u, v: this.entry.v, y: this.entry.y, du: this.entry.du, dv: this.entry.dv, any: true });
        this._lamps();
        this._walls();
        this._leaves();
        return this;
    }
    _outside(u, v, nu, nv) {   // the wall at (u, v) facing (nu, nv) has the open air behind it
        if (inPoly(this.poly, u + nu * 1.2, v + nv * 1.2)) return false;
        const P = this.party, n = this.poly.length;
        if (P && P.size) {
            let bi = -1, bd = Infinity;
            for (let i = 0; i < n; i++) {
                const [ax, ay] = this.poly[i], [bx, by] = this.poly[(i + 1) % n], ex = bx - ax, ey = by - ay;
                const t = clamp(((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1), d = Math.hypot(u - ax - ex * t, v - ay - ey * t);
                if (d < bd) { bd = d; bi = i; }
            }
            if (P.has(bi)) return false;
        }
        return true;
    }
    _sides(r) {
        return [['u0', r.v0, r.v1, r.u0, -1, 0], ['u1', r.v0, r.v1, r.u1, 1, 0], ['v0', r.u0, r.u1, r.v0, 0, -1], ['v1', r.u0, r.u1, r.v1, 0, 1]];
    }
    _windows() {
        const P = this.profile, shopFront = P === 'retail' || P === 'bar' || P === 'restaurant' || P === 'service' || P === 'library';
        const blind = P === 'industrial' || P === 'garage' || P === 'shed';
        for (const r of this.rooms) {
            if (r.noWin) continue;
            const small = r.kind === 'bath' || r.kind === 'laundry' || r.kind === 'closet';
            for (const [side, s0, s1, at, nu, nv] of this._sides(r)) {
                if (this.rooms.some((o) => o !== r && o.f === r.f && !o.stair && this.shared(o, r) && this.shared(o, r).at === at && (side[0] === this.shared(o, r).wall))) continue;
                const L = s1 - s0;
                if (L < 1.4) continue;
                const big = shopFront && r.f === 0 && side === 'v0';
                const step = big ? 3.4 : small ? L + 1 : r.h > 4 ? 6 : 3.1, w = big ? 2.8 : small ? 0.6 : r.h > 4 ? 2 : 1.2;
                const n = Math.max(1, Math.floor(L / step));
                for (let i = 0; i < n; i++) {
                    const c = s0 + (i + 0.5) * L / n, ou = nu ? at : c, ov = nu ? c : at;
                    if (!this._outside(ou, ov, nu, nv)) continue;
                    const c0 = c - w / 2, c1 = c + w / 2;
                    if (c0 < s0 + 0.25 || c1 > s1 - 0.25) continue;
                    const y0 = r.y + (big ? 0.45 : small ? 1.5 : blind || r.h > 4 ? r.h - 1.6 : 0.85), y1 = y0 + (big ? 2.25 : small ? 0.6 : 1.25);
                    if (this.doors.some((d) => (d.a === r || d.b === r) && d.wall === side[0] && Math.abs(d.at - at) < 0.2 && d.c0 < c1 + 0.15 && d.c1 > c0 - 0.15)) continue;
                    this.windows.push({ room: r, side, at, c0, c1, y0, y1, nu, nv });
                }
            }
        }
    }
    /**
     * The way in, right where the building's door is: straight in from it onto the first room behind it, down a short passage
     * if that room's further in. (Flats the passage goes through give way to it.) False if there's no way to.
     */
    _entryAtDoor([eu, ev]) {
        const W = 1.5, inFoot = (u, v) => inPoly(this.poly, u, v);
        let r = null;
        for (const o of this.rooms) {
            if (o.y !== 0 || o.stair || o.u0 > eu + 0.5 || o.u1 < eu - 0.5 || o.v1 < ev + 0.3) continue;
            // (the nearest in; of a row at the same depth, the one the door's most in front of)
            const over = (q) => Math.min(q.u1, eu + 0.75) - Math.max(q.u0, eu - 0.75);
            if (!r || o.v0 < r.v0 - 0.05 || (Math.abs(o.v0 - r.v0) <= 0.05 && over(o) > over(r))) r = o;
        }
        if (!r) return this._entrySideways(eu, ev, W);
        if (r.u1 - r.u0 < W) return false;
        const drop = (x0, x1) => { this.windows = this.windows.filter((w) => !(w.room === r && w.side === 'v0' && w.c0 < x1 && w.c1 > x0)); };
        const put = (room, c) => {
            const o = { room, side: 'v0', at: room.v0, c, nu: 0, nv: -1, y: 0, out: true, text: 'Go outside' };
            this._zone(room, { wall: 'v', at: room.v0, c0: c - 0.55, c1: c + 0.55 });
            this.portals.push(o);
            this.entry = this.spotAt(o, 0);
        };
        if (r.v0 - ev < 0.7) {
            // (nothing else against that stretch of its wall?)
            const c = clamp(eu, r.u0 + 0.62, r.u1 - 0.62);
            if (this.rooms.some((o) => o !== r && o.f === 0 && !o.stair && Math.abs(o.v1 - r.v0) < 0.13 && o.u0 < c + 0.6 && o.u1 > c - 0.6)) return false;
            drop(c - 0.8, c + 0.8);
            put(r, c);
            return true;
        }
        const uc = clamp(eu, r.u0 + W / 2, r.u1 - W / 2), v0 = ev + 0.08, v1 = r.v0;
        const rect = { u0: uc - W / 2, u1: uc + W / 2, v0, v1 };
        for (let k = 0; k <= 8; k++) {
            const v = v0 + (v1 - v0) * k / 8;
            if (!inFoot(rect.u0 + 0.1, v) || !inFoot(rect.u1 - 0.1, v)) return false;
        }
        if (this.rooms.some((o) => o.f === 0 && o.u0 < rect.u1 && o.u1 > rect.u0 && o.v0 < rect.v1 - 0.01 && o.v1 > rect.v0 + 0.01)) return false;
        const hit = (rc) => rc[0] < rect.u1 && rc[1] > rect.u0 && rc[2] < rect.v1 && rc[3] > rect.v0;
        this.portals = this.portals.filter((o) => !(o.unit && o.unit.f === 0 && hit(o.unit.rc)));
        const vest = this.room('vest', 0, rect.u0, rect.u1, rect.v0, rect.v1, { floor: 'tile', floorCol: '#8f8d84', noWin: true });
        if (!vest) return false;
        drop(rect.u0 - 0.2, rect.u1 + 0.2);
        this.door(vest, r, { at: uc });
        put(vest, clamp(eu, rect.u0 + 0.5, rect.u1 - 0.5));
        // (a long passage you come into; a short one you come through, onto the clear floor in front of its inner door)
        if (rect.v1 - rect.v0 < 1.7) this.entry = { u: uc, v: r.v0 + 0.72, y: 0, du: 0, dv: 1 };
        return true;
    }

    /** No room straight in from the door (it's off to one side of the corridor's end): a passage along the wall to the nearest. */
    _entrySideways(eu, ev, W) {
        let r = null, gap = 8;
        for (const o of this.rooms) {
            if (o.y !== 0 || o.stair || o.v0 > ev + 0.6 || o.v1 < ev + W + 0.1) continue;
            const g = eu < o.u0 ? o.u0 - eu : eu > o.u1 ? eu - o.u1 : Infinity;
            if (g < gap) { gap = g; r = o; }
        }
        if (!r) return false;
        const left = eu < r.u0, rect = left ? { u0: eu - 0.75, u1: r.u0, v0: ev + 0.08, v1: ev + 0.08 + W } : { u0: r.u1, u1: eu + 0.75, v0: ev + 0.08, v1: ev + 0.08 + W };
        for (const [u, v] of [[rect.u0 + 0.1, rect.v0 + 0.1], [rect.u1 - 0.1, rect.v0 + 0.1], [rect.u0 + 0.1, rect.v1 - 0.1], [rect.u1 - 0.1, rect.v1 - 0.1]]) if (!inPoly(this.poly, u, v)) return false;
        if (Math.min(rect.v1, r.v1) - Math.max(rect.v0, r.v0) < INT.DOOR_W + 0.25) return false;
        if (this.rooms.some((o) => o.f === 0 && o !== r && o.u0 < rect.u1 && o.u1 > rect.u0 && o.v0 < rect.v1 && o.v1 > rect.v0)) return false;
        const hit = (rc) => rc[0] < rect.u1 && rc[1] > rect.u0 && rc[2] < rect.v1 && rc[3] > rect.v0;
        this.portals = this.portals.filter((o) => !(o.unit && o.unit.f === 0 && hit(o.unit.rc)));
        const vest = this.room('vest', 0, rect.u0, rect.u1, rect.v0, rect.v1, { floor: 'tile', floorCol: '#8f8d84', noWin: true });
        if (!vest) return false;
        this.door(vest, r, { at: (rect.v0 + rect.v1) / 2 });
        const c = clamp(eu, rect.u0 + 0.5, rect.u1 - 0.5), o = { room: vest, side: 'v0', at: vest.v0, c, nu: 0, nv: -1, y: 0, out: true, text: 'Go outside' };
        this._zone(vest, { wall: 'v', at: vest.v0, c0: c - 0.55, c1: c + 0.55 });
        this.portals.push(o);
        this.entry = this.spotAt(o, 0);
        return true;
    }

    /** The door you came in by: on the outer wall nearest the real door (of a room you'd expect to walk into). */
    _entry(entry) {
        if (this._entryAtDoor(entry)) return;
        let best = null, score = Infinity;
        for (const r of this.rooms) {
            if (r.y !== 0 || r.stair) continue;
            const pen = r.kind === 'bath' || r.kind === 'bedroom' || r.kind === 'closet' ? 40 : r.kind === 'kitchen' || r.kind === 'back' ? 12 : 0;
            for (const [side, s0, s1, at, nu, nv] of this._sides(r)) {
                if (s1 - s0 < 1.4 || (this.rooms.length > 1 && (nu ? r.u1 - r.u0 : r.v1 - r.v0) < 1.75)) continue;
                const taken = [];
                for (const o of this.rooms) {
                    if (o === r || o.f !== r.f) continue;
                    const sh = this.shared(o, r);
                    if (sh && sh.wall === side[0] && Math.abs(sh.at - at) < 0.13) taken.push([sh.s0 - 0.7, sh.s1 + 0.7]);
                }
                let c = clamp(nu ? entry[1] : entry[0], s0 + 0.7, s1 - 0.7);
                // (slid along the wall out of whatever stands against it; if that's all of it, no door here)
                for (let k = 0; k < 4; k++) {
                    const t = taken.find((q) => c > q[0] && c < q[1]);
                    if (!t) break;
                    const lo = t[0] >= s0 + 0.7 ? t[0] : -Infinity, hi = t[1] <= s1 - 0.7 ? t[1] : Infinity;
                    c = c - lo < hi - c ? lo : hi;
                }
                if (!Number.isFinite(c) || taken.some((q) => c > q[0] && c < q[1])) continue;
                const ou = nu ? at : c, ov = nu ? c : at;
                const free = !this.doors.some((d) => (d.a === r || d.b === r) && d.wall === side[0] && Math.abs(d.at - at) < 0.2 && d.c0 < c + 0.75 && d.c1 > c - 0.75);
                const sc = Math.hypot(ou - entry[0], ov - entry[1]) + pen + (free ? 0 : 30) + (inPoly(this.poly, ou + nu * 1.2, ov + nv * 1.2) ? 8 : 0);
                if (sc < score) { score = sc; best = { room: r, side, at, c, nu, nv }; }
            }
        }
        if (!best) throw new Error('no wall for the door');
        const e = best, r = e.room;
        this.windows = this.windows.filter((w) => !(w.room === r && w.side === e.side && w.c0 < e.c + 0.8 && w.c1 > e.c - 0.8));
        const fake = { wall: e.side[0], at: e.at, c0: e.c - 0.55, c1: e.c + 0.55 };
        this._zone(r, fake);
        this.portals.push({ room: r, side: e.side, at: e.at, c: e.c, nu: e.nu, nv: e.nv, y: 0, out: true, text: 'Go outside' });
        this.entry = this.spotAt(e, 0);
    }
    /** Where you stand coming in through a door on a wall: 0.75 m in, facing into the room. */
    spotAt(e, y) {
        const u = e.nu ? e.at - e.nu * 0.75 : e.c, v = e.nu ? e.c : e.at - e.nv * 0.75;
        return { u, v, y, du: -e.nu, dv: -e.nv };
    }
    _lamps() {
        for (const r of this.rooms) {
            if (r.stair) { this.lamps.push({ u: (r.u0 + r.u1) / 2, v: (r.v0 + r.v1) / 2, y: r.y + r.h, s: 0.5 }); continue; }
            const L = r.u1 - r.u0, D = r.v1 - r.v0, step = r.h > 4 ? 8 : 5;
            const nu = clamp(Math.round(L / step), 1, 30), nv = clamp(Math.round(D / step), 1, 12);
            for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) this.lamps.push({ u: r.u0 + (i + 0.5) * L / nu, v: r.v0 + (j + 0.5) * D / nv, y: r.y + r.h, s: r.h > 4 ? 1.2 : 0.42 });
        }
    }
    /** Each room's solid wall pieces round its doors and windows: { room, side, c0, c1, y0, y1 }; `solids` are the same as boxes for shots. */
    _walls() {
        this.pieces = [];
        this.solids = [];
        const W = INT.WALL;
        for (const r of this.rooms) {
            for (const [side, s0, s1, at] of this._sides(r)) {
                const gaps = [];
                for (const d of this.doors) if ((d.a === r || d.b === r) && d.wall === side[0] && Math.abs(d.at - at) < 0.13) gaps.push({ c0: d.c0, c1: d.c1, y0: d.y, y1: d.y + d.h });
                for (const w of this.windows) if (w.room === r && w.side === side) gaps.push({ c0: w.c0, c1: w.c1, y0: w.y0, y1: w.y1 });
                for (const o of this.portals) if (o.room === r && o.side === side) gaps.push({ c0: o.c - INT.PORTAL_W / 2, c1: o.c + INT.PORTAL_W / 2, y0: o.y, y1: o.y + INT.DOOR_H + 0.06 });
                const cuts = [s0, s1];
                for (const g of gaps) { if (g.c0 > s0 && g.c0 < s1) cuts.push(g.c0); if (g.c1 > s0 && g.c1 < s1) cuts.push(g.c1); }
                cuts.sort((a, b) => a - b);
                for (let i = 0; i + 1 < cuts.length; i++) {
                    const c0 = cuts[i], c1 = cuts[i + 1];
                    if (c1 - c0 < 1e-3) continue;
                    const over = gaps.filter((g) => g.c0 < c1 - 1e-3 && g.c1 > c0 + 1e-3).sort((a, b) => a.y0 - b.y0);
                    let y = r.y;
                    const top = r.y + r.h;
                    for (const g of over) {
                        if (g.y0 > y + 1e-3) this.pieces.push({ room: r, side, at, c0, c1, y0: y, y1: Math.min(g.y0, top) });
                        y = Math.max(y, g.y1);
                    }
                    if (top > y + 1e-3) this.pieces.push({ room: r, side, at, c0, c1, y0: y, y1: top });
                }
            }
            this.solids.push({ u0: r.u0, u1: r.u1, v0: r.v0, v1: r.v1, y0: r.y - 0.1, y1: r.y, floor: true });
            this.solids.push({ u0: r.u0, u1: r.u1, v0: r.v0, v1: r.v1, y0: r.y + r.h, y1: r.y + r.h + 0.1, floor: true });
        }
        for (const p of this.pieces) {
            const a = p.side[0] === 'u' ? { u0: p.at - W, u1: p.at + W, v0: p.c0, v1: p.c1 } : { u0: p.c0, u1: p.c1, v0: p.at - W, v1: p.at + W };
            this.solids.push({ ...a, y0: p.y0, y1: p.y1 });
        }
        for (const c of this.cols) this.solids.push(c);
    }
    /**
     * The doors that hang on hinges: every door you use from outside a room (street, flats), and the ordinary ones between
     * rooms (not archways between living spaces, stairs or wide openings). Hinge (hu, hv), shut along (cu, cv), swinging to (su, sv).
     */
    _leaves() {
        const open = new Set(['living', 'kitchen', 'dining', 'hall', 'lobby', 'vest', 'floor', 'workfloor']);
        this.leaves = [];
        for (const d of this.doors) {
            const w = d.c1 - d.c0;
            if (w > 1.25 || d.a.stair || d.b.stair || (open.has(d.a.kind) && open.has(d.b.kind))) continue;
            const inU = d.wall === 'u', mid = inU ? (d.b.u0 + d.b.u1) / 2 : (d.b.v0 + d.b.v1) / 2, s = mid > d.at ? 1 : -1, low = this.r() < 0.5;
            const c = low ? d.c0 : d.c1, dir = low ? 1 : -1;
            // (most stand open; some people shut their doors)
            const angle = this.r() < 0.3 ? 0 : 1.25 + this.r() * 0.45;
            this.leaves.push(inU ? { hu: d.at, hv: c, cu: 0, cv: dir, su: s, sv: 0, w, y: d.y, angle, room: d.b } : { hu: c, hv: d.at, cu: dir, cv: 0, su: 0, sv: s, w, y: d.y, angle, room: d.b });
        }
        for (const o of this.portals) {
            if (o.toHall) continue;
            const inU = o.side[0] === 'u', n = inU ? o.nu : o.nv, s = o.out ? -n : n, low = this.r() < 0.5, W = INT.PORTAL_W - 0.1;
            const c = o.c + (low ? -W / 2 : W / 2), dir = low ? 1 : -1;
            const leaf = inU ? { hu: o.at, hv: c, cu: 0, cv: dir, su: s, sv: 0, w: W, y: o.y, angle: 0, portal: o } : { hu: c, hv: o.at, cu: dir, cv: 0, su: 0, sv: s, w: W, y: o.y, angle: 0, portal: o };
            this.leaves.push(leaf);
        }
    }
    // ---------- standing, walking
    _ramp(r, u, v) {
        const s = r.stair, c = s.axis === 'u' ? u : v;
        return r.y + s.rise * clamp((c - s.start) * s.dir / s.flight, 0, 1);
    }
    /** What you stand on at (u, v) coming from height y, or null outside every room. */
    floorAt(u, v, y) {
        const T = 0.14;
        let best = null;
        for (const r of this.rooms) {
            if (u < r.u0 - T || u > r.u1 + T || v < r.v0 - T || v > r.v1 + T) continue;
            if (r.stair) {
                if (y < r.y - 0.7 || y > r.y + r.stair.rise + 0.7) continue;
                return this._ramp(r, u, v);
            }
            if (r.y <= y + 0.7 && (best === null || r.y > best)) best = r.y;
        }
        return best;
    }
    /** Would someone `R` m round (at u, v, feet at y) be in a wall or the furniture? */
    blocked(u, v, y, R = INT.R) {
        const E = R + INT.WALL;
        let free = false;
        for (const r of this.rooms) {
            if (y < r.y - 0.4 || y > r.y + r.h - 1) continue;
            if (u >= r.u0 + E && u <= r.u1 - E && v >= r.v0 + E && v <= r.v1 - E) { free = true; break; }
        }
        if (!free) for (const d of this.doors) {
            if (Math.abs(y - d.y) > 0.4) continue;
            const c = d.wall === 'u' ? v : u, a = d.wall === 'u' ? u : v;
            if (c >= d.c0 + R && c <= d.c1 - R && Math.abs(a - d.at) <= E + 0.1) { free = true; break; }
        }
        if (!free) return true;
        for (const k of this.cols) {
            if (y + 1.7 < k.y0 || y + 0.25 > k.y1) continue;
            if (u + R > k.u0 && u - R < k.u1 && v + R > k.v0 && v - R < k.v1) return true;
        }
        return false;
    }
    /** A walking route for a person from one spot to another on a floor: [[u, v], ...], or null. */
    route(a, b, y) {
        if (!this._navs) this._navs = new Map();
        let g = this._navs.get(y);
        if (!g) {
            const C = 0.4, u0 = Math.min(...this.rooms.map((r) => r.u0)), u1 = Math.max(...this.rooms.map((r) => r.u1)), v0 = Math.min(...this.rooms.map((r) => r.v0)), v1 = Math.max(...this.rooms.map((r) => r.v1));
            const W = Math.ceil((u1 - u0) / C), H = Math.ceil((v1 - v0) / C), pass = new Uint8Array(W * H);
            for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (!this.blocked(u0 + (i + 0.5) * C, v0 + (j + 0.5) * C, y, 0.2)) pass[j * W + i] = 1;
            this._navs.set(y, g = { C, u0, v0, W, H, pass });
        }
        const { C, u0, v0, W, H, pass } = g;
        const cell = (p) => {
            const i0 = Math.floor((p[0] - u0) / C), j0 = Math.floor((p[1] - v0) / C);
            for (let d = 0; d < 7; d++) for (let j = j0 - d; j <= j0 + d; j++) for (let i = i0 - d; i <= i0 + d; i++) {
                if (i >= 0 && j >= 0 && i < W && j < H && pass[j * W + i]) return j * W + i;
            }
            return -1;
        };
        const s = cell(a), t = cell(b);
        if (s < 0 || t < 0) return null;
        const from = new Int32Array(W * H).fill(-1), q = [s];
        from[s] = s;
        for (let h = 0; h < q.length && from[t] < 0; h++) {
            const c = q[h], i = c % W;
            for (const n of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) if (n >= 0 && n < W * H && pass[n] && from[n] < 0) { from[n] = c; q.push(n); }
        }
        if (from[t] < 0) return null;
        const cells = [];
        for (let c = t; ; c = from[c]) { cells.push(c); if (c === s) break; }
        cells.reverse();
        const pts = cells.map((c) => [u0 + ((c % W) + 0.5) * C, v0 + (Math.floor(c / W) + 0.5) * C]);
        const clear = (p, r) => { const n = Math.ceil(Math.hypot(r[0] - p[0], r[1] - p[1]) / 0.2); for (let k = 0; k <= n; k++) if (this.blocked(p[0] + (r[0] - p[0]) * k / (n || 1), p[1] + (r[1] - p[1]) * k / (n || 1), y, 0.2)) return false; return true; };
        const out = [pts[0]];
        for (let k = 0; k < pts.length - 1;) {
            let n = pts.length - 1;
            while (n > k + 1 && !clear(pts[k], pts[n])) n--;
            out.push(pts[n]);
            k = n;
        }
        out.push(b);
        return out;
    }
}

// ---------------------------------------------------------------- layouts ----------
/** A long strip split into rooms of about `each` m, none under `min`. */
function slots(a0, a1, each, min) {
    const L = a1 - a0;
    if (L < min) return [];
    const n = Math.max(1, Math.floor(L / Math.max(each, min)));
    return Array.from({ length: n }, (_, i) => [a0 + i * L / n, a0 + (i + 1) * L / n]);
}

/** Rectangles addressed along the long axis (a) and across (b), so a layout doesn't care which way round the building lies. */
function axes(m) {
    const alongU = m.u1 - m.u0 >= m.v1 - m.v0;
    return {
        alongU,
        a0: alongU ? m.u0 : m.v0, a1: alongU ? m.u1 : m.v1, b0: alongU ? m.v0 : m.u0, b1: alongU ? m.v1 : m.u1,
        rect: (a0, a1, b0, b1) => (alongU ? [a0, a1, b0, b1] : [b0, b1, a0, a1]),
        axis: alongU ? 'u' : 'v'
    };
}

function layoutHouse(P, rects, floors, entry) {
    const m = rects[0], X = axes(m), r = P.r, L = X.a1 - X.a0, S = X.b1 - X.b0, A = L * S;
    const carpet = pick(r, ['#8b7a68', '#7c7f84', '#8a8272', '#6f7a70']);
    const add = (k, f, a0, a1, b0, b1, o = {}) => {
        const q = X.rect(a0, a1, b0, b1);
        const opts = k === 'bedroom' ? { floor: 'carpet', floorCol: carpet, ...o } : k === 'bath' || k === 'laundry' ? { floor: 'tile', floorCol: '#a8a69c', ...o } : k === 'kitchen' ? { floor: 'tile', floorCol: pick(r, ['#a59d8c', '#8d8f8e', '#b0a68f']), ...o } : o;
        return P.room(k, f, q[0], q[1], q[2], q[3], opts);
    };
    const eA = X.alongU ? entry[0] : entry[1];
    const flip = eA - X.a0 > L / 2;           // the living room at the door's end
    const A0 = (a) => (flip ? X.a1 - (a - X.a0) : a);
    const span = (a0, a1) => (flip ? [A0(a1), A0(a0)] : [a0, a1]);
    const ga = (k, f, a0, a1, b0, b1, o) => { const [p, q] = span(a0, a1); return add(k, f, p, q, b0, b1, o); };
    const below = [];

    // tiny: one room and a bathroom (small mobile homes, cabins)
    if (A < 34 || S < 3.2 || L < 6) {
        const bl = Math.min(2.2, L * 0.34);
        const main = ga('living', 0, X.a0, X.a1 - bl, X.b0, X.b1);
        main.kitchenette = true;
        const bth = S > 2.6 ? ga('bath', 0, X.a1 - bl, X.a1, X.b0, X.b1) : null;
        const list = [main, bth].filter(Boolean);
        P.connect(list, main);
        return main;
    }
    const two = floors > 1 && L >= 10 && S >= 4.4;
    const stairLen = 2.5 + P.H * 1.15;
    const hubLen = clamp(L * 0.42, 3.4, two ? Math.max(3.4, L - stairLen) : L - 2.6);
    const hw = INT.HALL, center = S >= 8.4;
    // the hall runs behind the front rooms' row: down the middle in a deep house, else along the door's side
    const hb0 = center ? (X.b0 + X.b1) / 2 - hw / 2 : X.b0, hb1 = hb0 + hw;
    const rows = center ? [[X.b0, hb0], [hb1, X.b1]] : [[hb1, X.b1]];

    // ---- the ground floor: living room + kitchen at the door's end, the hall on to the rest
    const hub = [];
    let living;
    if (S >= 5.4 && hubLen >= 3.4) {
        // (in a deep house the living room reaches the far side of the middle hall, so the hall opens off it)
        const cut = center ? hb1 : X.b0 + S * clamp(0.56 + r() * 0.1, 0.5, 0.68);
        living = ga('living', 0, X.a0, X.a0 + hubLen, X.b0, cut);
        hub.push(living, ga('kitchen', 0, X.a0, X.a0 + hubLen, cut, X.b1));
    } else if (hubLen >= 5.2) {
        const k = clamp(hubLen * 0.42, 2.2, 3.2);
        hub.push(living = ga('living', 0, X.a0, X.a0 + hubLen - k, X.b0, X.b1));
        hub.push(ga('kitchen', 0, X.a0 + hubLen - k, X.a0 + hubLen, X.b0, X.b1));
    } else {
        hub.push(living = ga('living', 0, X.a0, X.a0 + hubLen, X.b0, X.b1));   // (one room, cooking included)
        living.kitchenette = true;
    }
    const hall = ga('hall', 0, X.a0 + hubLen, X.a1, hb0, hb1, { floorCol: living.floorCol });
    const rest = [];
    const stairRow = rows[rows.length - 1];
    let stair = null;
    if (two) {
        const sw = Math.min(1.5, stairRow[1] - stairRow[0]);
        const [p, q] = span(X.a0 + hubLen, X.a0 + hubLen + stairLen);
        const rc = X.rect(p, q, stairRow[0], stairRow[0] + sw);
        stair = P.stairs(0, rc[0], rc[1], rc[2], rc[3], X.axis, flip ? -1 : 1);
    }
    let baths = 0, beds = 0;
    /** A stretch beside the hall: the bathroom if there isn't one yet, then rooms of `kind` (bedrooms up to `most`, `then` after). */
    let extras = 0;
    const pack = (out, f, s0, s1, b0, b1, kind, most, then) => {
        let a = s0;
        if (!(f ? baths > 1 : baths > 0) && s1 - s0 >= 4.6) {
            // (a bathroom is never a corridor: in a deep house it takes the hall's end of the strip, a closet the rest)
            const deep = b1 - b0, cap = 3, atLow = Math.abs(b0 - hb1) < 0.05 || !center;
            if (deep > cap + 1.6) {
                out.push(ga('bath', f, a, a + 2.3, atLow ? b0 : b1 - cap, atLow ? b0 + cap : b1));
                out.push(ga('closet', f, a, a + 2.3, atLow ? b0 + cap : b0, atLow ? b1 : b1 - cap, { floor: 'carpet', floorCol: carpet }));
            } else out.push(ga('bath', f, a, a + 2.3, b0, b1));
            baths++; a += 2.3;
        }
        const list = slots(a, s1, 3.6, 2.4);
        list.forEach(([p, q]) => {
            const k = beds < most ? kind : Array.isArray(then) ? then[extras++ % then.length] : then;
            if (k === 'bedroom') beds++;
            out.push(ga(k, f, p, q, b0, b1));
        });
    };
    const wantBeds = two ? 0 : A < 60 ? 1 : A < 95 ? 2 : 3;
    rows.forEach(([b0, b1], ri) => {
        const last = ri === rows.length - 1 && stair;
        pack(rest, 0, X.a0 + hubLen + (last ? stairLen : 0), X.a1, b0, b1, 'bedroom', wantBeds, two ? ['dining', 'den', 'study'] : ['den', 'study', 'dining']);
        if (last && b1 - b0 - 1.5 >= 2.2) pack(rest, 0, X.a0 + hubLen, X.a0 + hubLen + stairLen, b0 + 1.5, b1, 'laundry', 0, 'den');
    });
    if (!baths) {   // (no stretch was long enough: a bathroom off the kitchen)
        const k = hub[hub.length - 1];
        if (k && k.kind === 'kitchen') {
            const horizontal = k.u1 - k.u0 >= k.v1 - k.v0, wide = horizontal ? k.u1 - k.u0 : k.v1 - k.v0;
            if (wide >= 4.4) {
                const cutAt = (horizontal ? k.u1 : k.v1) - 2;
                const q = horizontal ? P.room('bath', 0, cutAt, k.u1, k.v0, k.v1, { floor: 'tile', floorCol: '#a8a69c' }) : P.room('bath', 0, k.u0, k.u1, cutAt, k.v1, { floor: 'tile', floorCol: '#a8a69c' });
                if (horizontal) k.u1 = cutAt; else k.v1 = cutAt;
                if (q) { rest.push(q); baths++; }
            }
        }
    }
    // wings: a garage on a big one at the front, else more rooms
    const wingKinds = two ? ['den', 'laundry', 'dining'] : beds ? ['bedroom', 'laundry', 'den'] : ['bedroom', 'den', 'laundry'];
    const wings = [];
    rects.slice(1).forEach((w, i) => {
        const a = (w.u1 - w.u0) * (w.v1 - w.v0);
        const k = a > 24 && Math.min(w.u1 - w.u0, w.v1 - w.v0) > 3 && i === 0 ? 'garage' : wingKinds[i % wingKinds.length];
        const q = k === 'garage' ? P.room(k, 0, w.u0, w.u1, w.v0, w.v1, { floor: 'concrete', floorCol: '#7f7e78', wall: '#a9a79e' }) : add(k, 0, ...(X.alongU ? [w.u0, w.u1, w.v0, w.v1] : [w.v0, w.v1, w.u0, w.u1]));
        if (q) wings.push(q);
    });
    const list0 = [...hub, hall, ...rest, ...wings].filter(Boolean);
    P.connect(list0, living);
    below.push(hall);

    // ---- upstairs: the hall along the same line, bedrooms and a bathroom either side
    if (stair) {
        const h1 = ga('hall', 1, X.a0, X.a1, hb0, hb1, { floorCol: carpet, floor: 'carpet' });
        const ups = [];
        baths = 1;
        rows.forEach(([b0, b1], ri) => {
            const last = ri === rows.length - 1;
            if (last && b1 - b0 - 1.5 >= 2.2) pack(ups, 1, X.a0 + hubLen, X.a0 + hubLen + stairLen, b0 + 1.5, b1, 'bedroom', 4, 'den');
            pack(ups, 1, X.a0, X.a0 + (last ? hubLen : L), b0, b1, 'bedroom', 4, 'den');
            if (last) pack(ups, 1, X.a0 + hubLen + stairLen, X.a1, b0, b1, 'bedroom', 4, 'den');
        });
        const needBath = baths < 2 && ups.find((q) => q && q.kind === 'bedroom' && ups.filter(Boolean).length > 1);
        if (needBath) { needBath.kind = 'bath'; needBath.floor = 'tile'; needBath.floorCol = '#a8a69c'; }
        P.connect([h1, ...ups.filter(Boolean)], h1);
        P.stairDoors(stair, hall, h1);
    }
    return living;
}

/**
 * Floors along corridors: one down the biggest block, and one down each wing big enough, joined across the wall they share.
 * `rooms(f, row, s0, s1, b0, b1, X, hall)` fills the strips either side. The stairs up from floor f stand in the main block's far
 * row, at one end on even floors and the other on odd ones, so nothing is stacked and each hall meets both flights it needs.
 */
function corridor(P, rects, floors, entry, o) {
    const hw = o.hall || 1.9, sl = 2.5 + P.H * 1.15, wingMin = o.wingMin || 5.2;
    // a block too deep for one corridor's rooms is cut into bands, each with its own corridor (joined like wings)
    if (o.maxDepth) {
        const lim = 2 * o.maxDepth + hw, out = [];
        for (const m of rects) {
            const inV = m.u1 - m.u0 >= m.v1 - m.v0, S = inV ? m.v1 - m.v0 : m.u1 - m.u0, n = S > lim ? Math.ceil(S / lim) : 1;
            for (let i = 0; i < n; i++) out.push(inV ? { u0: m.u0, u1: m.u1, v0: m.v0 + S * i / n, v1: m.v0 + S * (i + 1) / n } : { u0: m.u0 + S * i / n, u1: m.u0 + S * (i + 1) / n, v0: m.v0, v1: m.v1 });
        }
        rects = out;
    }
    const block = (m) => {
        const X = axes(m), dbl = X.b1 - X.b0 >= 8.5, hb0 = dbl ? (X.b0 + X.b1) / 2 - hw / 2 : X.b0, hb1 = hb0 + hw;
        return { m, X, hb0, hb1, rows: dbl ? [[X.b0, hb0], [hb1, X.b1]] : [[hb1, X.b1]], cuts: [], halls: [] };
    };
    const main = block(rects[0]), MX = main.X, L = MX.a1 - MX.a0, last = main.rows.length - 1;
    const stairRow = main.rows[last], sw = Math.min(1.6, stairRow[1] - stairRow[0]);
    const nF = L >= sl * (floors > 2 ? 2 : 1) + 2 ? floors : 1;
    const hasStair = (at) => (at === 0 ? nF > 1 : nF > 2);   // the flights at the block's start (even floors) and end (odd)
    const stairHit = (c0, c1) => (hasStair(0) && c0 < MX.a0 + sl + 0.1) || (hasStair(1) && c1 > MX.a1 - sl - 0.1);

    /**
     * How a corridor reaches the wall two blocks share. Along that wall's normal it either runs into the wall (only that stretch
     * of wall will do), lies against it, or needs a short passage across the row of rooms between.
     */
    const reach = (K, n, e, c0, c1) => {
        if (K.X.axis === n) return { c0: K.hb0, c1: K.hb1, ok: c0 < K.hb1 - 1.3 && c1 > K.hb0 + 1.3 };
        const toLow = Math.abs(e - K.X.b0) < Math.abs(e - K.X.b1), face = toLow ? K.hb0 : K.hb1;
        if (Math.abs(e - face) < 0.2) return { ok: true };
        const ri = toLow ? 0 : K.rows.length - 1;
        if (K === main && ri === last && stairHit(c0, c1)) return { ok: false };
        return { ok: true, ri, from: e, to: face };
    };
    /** The join between a placed block and a new one, or null if they don't share enough wall for one. */
    const joinOf = (A, B) => {
        const a = A.m, b = B.m, T = 0.15, W = hw + 0.6;
        let n, e, s0, s1;
        if (Math.abs(a.u1 - b.u0) < T || Math.abs(b.u1 - a.u0) < T) { n = 'u'; e = Math.abs(a.u1 - b.u0) < T ? (a.u1 + b.u0) / 2 : (b.u1 + a.u0) / 2; s0 = Math.max(a.v0, b.v0); s1 = Math.min(a.v1, b.v1); }
        else if (Math.abs(a.v1 - b.v0) < T || Math.abs(b.v1 - a.v0) < T) { n = 'v'; e = Math.abs(a.v1 - b.v0) < T ? (a.v1 + b.v0) / 2 : (b.v1 + a.v0) / 2; s0 = Math.max(a.u0, b.u0); s1 = Math.min(a.u1, b.u1); }
        else return null;
        if (s1 - s0 < W) return null;
        // the middle of the shared wall if it can be, else along it; a corridor running into the wall decides
        const tries = [];
        for (const K of [A, B]) if (K.X.axis === n) tries.push((K.hb0 + K.hb1) / 2);
        for (const k of [0.5, 0.25, 0.75, 0.1, 0.9, 0.35, 0.65, 0, 1]) tries.push(s0 + W / 2 + (s1 - s0 - W) * k);
        for (const c of tries) {
            const c0 = c - hw / 2, c1 = c + hw / 2;
            if (c0 < s0 + 0.2 || c1 > s1 - 0.2) continue;
            const ra = reach(A, n, e, c0, c1), rb = reach(B, n, e, c0, c1);
            if (ra.ok && rb.ok && !(ra.c0 !== undefined && rb.c0 !== undefined && (Math.min(ra.c1, rb.c1) - Math.max(ra.c0, rb.c0) < 1.3))) return { A, B, n, c0, c1, ra, rb };
        }
        return null;
    };
    const blocks = [main], joins = [];
    const fits = (m) => Math.min(m.u1 - m.u0, m.v1 - m.v0) >= wingMin && Math.max(m.u1 - m.u0, m.v1 - m.v0) >= wingMin + 2;
    let waiting = rects.slice(1).filter(fits).map(block);
    for (let more = true; more;) {
        more = false;
        for (const w of waiting.slice()) {
            for (const A of blocks) {
                const J = joinOf(A, w);
                if (!J) continue;
                joins.push(J);
                for (const [K, r] of [[A, J.ra], [w, J.rb]]) if (r.ri !== undefined) K.cuts.push({ ri: r.ri, a0: J.c0, a1: J.c1 });
                blocks.push(w);
                waiting = waiting.filter((q) => q !== w);
                more = true;
                break;
            }
        }
    }
    const hallOpts = { floor: o.hallFloor || 'carpet', floorCol: o.hallCol || '#6d6a62', wall: o.hallWall };
    const stairs = [];
    for (let f = 0; f + 1 < nF; f++) {
        const atStart = f % 2 === 0, a0 = atStart ? MX.a0 : MX.a1 - sl, a1 = a0 + sl;
        const rc = MX.rect(a0, a1, stairRow[0], stairRow[0] + sw);
        stairs.push(P.stairs(f, rc[0], rc[1], rc[2], rc[3], MX.axis, atStart ? 1 : -1));
    }
    for (const B of blocks) for (let f = 0; f < nF; f++) {
        const rh = B.X.rect(B.X.a0, B.X.a1, B.hb0, B.hb1);
        B.halls.push(P.room('hall', f, rh[0], rh[1], rh[2], rh[3], hallOpts));
    }
    for (let f = 0; f + 1 < nF; f++) P.stairDoors(stairs[f], main.halls[f], main.halls[f + 1]);
    // the joins, floor by floor: hall, a passage if it needs one, the wall, a passage, hall
    const leg = (J, r, f) => {
        if (r.ri === undefined) return null;
        const p = Math.min(r.from, r.to), q = Math.max(r.from, r.to);
        return J.n === 'u' ? P.room('hall', f, p, q, J.c0, J.c1, hallOpts) : P.room('hall', f, J.c0, J.c1, p, q, hallOpts);
    };
    for (const J of joins) for (let f = 0; f < nF; f++) {
        const chain = [J.A.halls[f], leg(J, J.ra, f), leg(J, J.rb, f), J.B.halls[f]].filter(Boolean);
        const lo = Math.max(J.c0, J.ra.c0 === undefined ? J.c0 : J.ra.c0, J.rb.c0 === undefined ? J.c0 : J.rb.c0);
        const hi = Math.min(J.c1, J.ra.c1 === undefined ? J.c1 : J.ra.c1, J.rb.c1 === undefined ? J.c1 : J.rb.c1);
        for (let i = 0; i + 1 < chain.length; i++) P.door(chain[i], chain[i + 1], { at: (lo + hi) / 2, y: f * P.H });
    }
    // the strips that are left on a floor, once the stairs and the passages have theirs
    for (const B of blocks) for (let f = 0; f < nF; f++) {
        B.rows.forEach(([b0, b1], ri) => {
            let s0 = B.X.a0, s1 = B.X.a1;
            if (B === main && ri === last) {
                // (a flight going up from this floor, and the one that came up to it)
                for (const g of [f, f - 1]) if (g >= 0 && g + 1 < nF) { if (g % 2 === 0) s0 = Math.max(s0, B.X.a0 + sl); else s1 = Math.min(s1, B.X.a1 - sl); }
            }
            let at = s0;
            for (const c of B.cuts.filter((k) => k.ri === ri).sort((x, y) => x.a0 - y.a0)) {
                if (c.a0 - at >= 2) o.rooms(f, ri, at, Math.min(c.a0, s1), b0, b1, B.X, B.halls[f]);
                at = Math.max(at, c.a1);
            }
            if (s1 - at >= 2) o.rooms(f, ri, at, s1, b0, b1, B.X, B.halls[f]);
        });
    }
    return { first: main.halls[0], halls: main.halls, X: MX, nF };
}

/**
 * Flats laid out by hand (the inside is built by imogenApartment.js FLAT_BUILDERS[id]), by building id: the floor, which
 * side of the corridor (`hallSide`, as layoutApartments names it), at which end of the row ('hi': the high-u end), how
 * wide, where its front door is (m from its low end) and its number. Generated flats keep to the rest of the row (a
 * strip under 4 m left over is just wall).
 */
export const FIXED_FLATS = {
    '191041596': [{ id: 'imogen', f: 0, hallSide: 'v0', end: 'hi', width: 15.65, door: 7.05, label: 103 }]    // Imogen's, at The Edge
};

function layoutApartments(P, rects, floors, entry) {
    let number = 0;
    const fixedFlats = FIXED_FLATS[String(P.b && P.b.id)] || [];
    const { first } = corridor(P, rects, floors, entry, {
        hall: 1.9, maxDepth: 11, hallFloor: 'carpet', hallCol: pick(P.r, ['#5f6468', '#6a6158', '#5a5f58']), hallWall: pick(P.r, ['#a8a596', '#a3a7a8', '#a9a092']),
        rooms(f, ri, s0, s1, b0, b1, X, hall) {
            let spans = slots(s0, s1, 6.4, 4.2);
            // a lobby off the corridor at the street door (ground floor, the row between it and the corridor)
            const ea = entry[0];
            if (f === 0 && ri === 0 && X.alongU && P.lobby === undefined && b1 <= hall.v0 + 0.01 && Math.abs(b0 - entry[1]) < 3 && ea > s0 + 1.8 && ea < s1 - 1.8) {
                const a0 = ea - 1.5, a1 = ea + 1.5, rc = X.rect(a0, a1, b0, b1);
                const lobby = P.room('lobby', 0, rc[0], rc[1], rc[2], rc[3], { floor: 'tile', floorCol: '#8f8d84' });
                if (lobby) { P.lobby = lobby; P.door(lobby, hall, { w: 1.6 }); spans = [...slots(s0, a0, 6.4, 4.2), ...slots(a1, s1, 6.4, 4.2)]; }
            }
            // a flat laid out by hand at one end of this row: the generated ones give way to it
            const rowSide = b1 <= hall[X.alongU ? 'v0' : 'u0'] + 0.01 ? (X.alongU ? 'v0' : 'u0') : (X.alongU ? 'v1' : 'u1');
            const fixed = X.alongU ? fixedFlats.find((k) => k.f === f && k.hallSide === rowSide && s1 - s0 >= k.width) : null;
            let fixedSpan = null;
            if (fixed) {
                fixedSpan = fixed.end === 'hi' ? [s1 - fixed.width, s1] : [s0, s0 + fixed.width];
                const [x0, x1] = fixedSpan;
                spans = spans.flatMap(([p, q]) => (q <= x0 || p >= x1 ? [[p, q]] : [[p, Math.min(q, x0)], [Math.max(p, x1), q]]))
                    .filter(([p, q]) => q - p >= 4);
            }
            for (const [p, q] of spans) {
                number++;
                const hallSide = b1 <= hall[X.alongU ? 'v0' : 'u0'] + 0.01 ? (X.alongU ? 'v0' : 'u0') : (X.alongU ? 'v1' : 'u1');
                const rc = X.rect(p, q, b0, b1);
                const mid = (p + q) / 2;
                // on the corridor's wall: a door, a brass number, the flat behind it built when you go in
                const wall = hallSide === 'v0' ? hall.v0 : hallSide === 'v1' ? hall.v1 : hallSide === 'u0' ? hall.u0 : hall.u1;
                const nu = hallSide[0] === 'u' ? (hallSide === 'u0' ? -1 : 1) : 0, nv = hallSide[0] === 'v' ? (hallSide === 'v0' ? -1 : 1) : 0;
                const label = (f + 1) * 100 + (number % 100);
                P.portals.push({ room: hall, side: hallSide, at: wall, c: mid, nu, nv, y: f * P.H, unit: { rc, f, label, hallDir: [nu, nv] }, text: `Go into apartment ${label}` });
                P._zone(hall, { wall: hallSide[0], at: wall, c0: mid - 0.55, c1: mid + 0.55 });
            }
            if (fixedSpan) {
                const [x0, x1] = fixedSpan, rc = X.rect(x0, x1, b0, b1), mid = x0 + fixed.door;
                const wall = rowSide === 'v0' ? hall.v0 : hall.v1, nv = rowSide === 'v0' ? -1 : 1;
                number = Math.max(number, fixed.label % 100);
                P.portals.push({ room: hall, side: rowSide, at: wall, c: mid, nu: 0, nv, y: f * P.H, unit: { rc, f, label: fixed.label, hallDir: [0, nv], fixed }, text: `Go into apartment ${fixed.label}` });
                P._zone(hall, { wall: 'v', at: wall, c0: mid - 0.55, c1: mid + 0.55 });
            }
        }
    });
    return P.lobby || first;
}

/** A flat behind a corridor door: the living room you walk into (the larger room, with the kitchen in it), a bedroom and a bathroom behind. */
export function buildUnit(hallPlan, portal) {
    const { rc, f, label } = portal.unit;
    // (the corridor's door gives the way from the corridor into the flat: from in here the corridor's the other way)
    const hallDir = [-portal.unit.hallDir[0], -portal.unit.hallDir[1]];
    const P = new Plan(hallPlan.b, hallPlan.frame, hallPlan.poly, hallPlan.seed * 31 + label, { H: hallPlan.H, profile: 'apartment', party: hallPlan.party });
    const [u0, u1, v0, v1] = rc;
    // a / b: a along the corridor, b in from it
    const inU = hallDir[0] !== 0;                                   // the corridor's on a u side
    const W = inU ? v1 - v0 : u1 - u0, D = inU ? u1 - u0 : v1 - v0;
    const A0 = inU ? v0 : u0;
    const hallLow = inU ? hallDir[0] > 0 : hallDir[1] > 0;          // the corridor's on the high side: depth counts down
    const B = (b0, b1) => {   // depth from the corridor -> coordinates
        const lo = inU ? u0 : v0, hi = inU ? u1 : v1;
        return hallLow ? [hi - b1, hi - b0] : [lo + b0, lo + b1];
    };
    const add = (k, a0, a1, b0, b1, o) => {
        const [p, q] = B(b0, b1);
        return inU ? P.room(k, f, p, q, A0 + a0, A0 + a1, o) : P.room(k, f, A0 + a0, A0 + a1, p, q, o);
    };
    const tile = { floor: 'tile', floorCol: '#a8a69c' }, carpet = { floor: 'carpet', floorCol: pick(P.r, ['#8b7a68', '#7c7f84', '#8a8272']) };
    const rooms = [];
    let living;
    if (D >= 6) {
        // deep: the living room across the corridor end, bedroom and bath along the window wall
        const cut = D * 0.58, bw = Math.min(2.2, W * 0.35);
        living = add('living', 0, W, 0, cut);
        rooms.push(living, add('bedroom', 0, W - bw, cut, D, carpet), add('bath', W - bw, W, cut, D, tile));
    } else {
        const bw = Math.max(2.6, W * 0.36), bath = clamp(D - 2.4, 1.45, 2);   // (the bedroom keeps the depth a bed needs)
        living = add('living', 0, W - bw, 0, D);
        rooms.push(living, add('bedroom', W - bw, W, bath, D, carpet), add('bath', W - bw, W, 0, bath, tile));
    }
    P.connect(rooms.filter(Boolean), living);
    // the door back to the corridor
    P._windows();
    const at = hallDir[0] > 0 ? living.u1 : hallDir[0] < 0 ? living.u0 : hallDir[1] > 0 ? living.v1 : living.v0;
    const c = clamp(portal.c, (inU ? living.v0 : living.u0) + 0.7, (inU ? living.v1 : living.u1) - 0.7);
    const side = hallDir[0] > 0 ? 'u1' : hallDir[0] < 0 ? 'u0' : hallDir[1] > 0 ? 'v1' : 'v0';
    P._zone(living, { wall: side[0], at, c0: c - 0.55, c1: c + 0.55 });
    P.portals.push({ room: living, side, at, c, nu: hallDir[0], nv: hallDir[1], y: f * P.H, out: true, toHall: true, text: 'Go out to the corridor' });
    P.entry = P.spotAt({ nu: hallDir[0], nv: hallDir[1], at, c }, f * P.H);
    // a kitchenette along the living room's far wall: the room is the larger living space, cooking included
    kitchenette(P, living, side);
    for (const r of P.rooms) furnish(P, r);
    P._lamps();
    P._walls();
    P._leaves();
    P.label = label;
    return P;
}
function layoutOffices(P, rects, floors, entry, kind) {
    const inner = kind === 'school' ? 'classroom' : kind === 'clinic' ? 'exam' : 'office';
    const { first } = corridor(P, rects, floors, entry, {
        hall: 2.2, maxDepth: inner === 'classroom' ? 9 : inner === 'exam' ? 5.5 : 6.5, hallFloor: 'tile', hallCol: '#8f8d84', wingMin: 6,
        rooms(f, ri, s0, s1, b0, b1, X, hall) {
            for (const [p, q] of slots(s0, s1, inner === 'classroom' ? 7.5 : 4.5, 3)) {
                const rc = X.rect(p, q, b0, b1);
                const k = inner === 'office' && q - p > 4.2 && P.r() < 0.25 ? 'meeting' : inner;
                const room = P.room(k, f, rc[0], rc[1], rc[2], rc[3], { floor: inner === 'office' ? 'carpet' : 'tile', floorCol: inner === 'office' ? '#60646a' : '#8f8d84' });
                if (room) P.door(hall, room);
            }
        }
    });
    return first;
}

/** One big room for the customers or the work, a back room behind it; upper floors are offices along a corridor. */
function layoutOpen(P, rects, floors, entry, floorRoom) {
    const m = rects[0], D = m.v1 - m.v0, L = m.u1 - m.u0, r = P.r;
    const hasUp = floors > 1 && D >= 8 && L >= 8.5;
    const stockFloor = { floor: floorRoom.floor, floorCol: floorRoom.floorCol, h: floorRoom.h, wall: floorRoom.wall, ceil: floorRoom.ceil };
    let main, back = null;
    if (hasUp) {
        // the stairs need a corridor line upstairs, so the ground floor's back room lies where the upstairs hall will
        const hw = 2.2, sw = 1.6, sl = 2.5 + P.H * 1.15;
        const hb1 = m.v1 - sw, hb0 = hb1 - hw;
        main = P.room('floor', 0, m.u0, m.u1, m.v0, hb0, stockFloor);
        back = P.room('back', 0, m.u0, m.u1, hb0, hb1, { floor: 'concrete', floorCol: '#7f7e78' });
        const nF = L >= sl * (floors > 2 ? 2 : 1) + 2 ? floors : 1;
        const stairs = [];
        for (let f = 0; f + 1 < nF; f++) stairs.push(P.stairs(f, f % 2 ? m.u1 - sl : m.u0, f % 2 ? m.u1 : m.u0 + sl, hb1, hb1 + sw, 'u', f % 2 ? -1 : 1));
        const halls = [back];
        for (let f = 1; f < nF; f++) halls.push(P.room('hall', f, m.u0, m.u1, hb0, hb1, { floor: 'carpet', floorCol: '#60646a' }));
        for (let f = 0; f + 1 < nF; f++) P.stairDoors(stairs[f], halls[f], halls[f + 1]);
        P.door(main, back, { at: (m.u0 + m.u1) / 2 });
        if (nF > 1) {
            const rest = m.u0 + sl < m.u1 - 2 ? P.room('office', 0, m.u0 + sl, m.u1, hb1, hb1 + sw + 0.01) : null;
            if (rest && rest.v1 - rest.v0 >= 1.5) P.door(back, rest); else if (rest) P.rooms.splice(P.rooms.indexOf(rest), 1);
        }
        for (let f = 1; f < nF; f++) {
            for (const [p, q] of slots(m.u0, m.u1, 4.5, 3)) {
                const room = P.room(r() < 0.2 && q - p > 4 ? 'meeting' : 'office', f, p, q, m.v0, hb0, { floor: 'carpet', floorCol: '#60646a' });
                if (room) P.door(halls[f], room);
            }
        }
    } else if (D >= 7.5 && floorRoom.back !== false) {
        const bd = clamp(D * 0.24, 2.6, 7), ow = L >= 8 ? Math.min(3, L * 0.3) : 0;
        main = P.room('floor', 0, m.u0, m.u1, m.v0, m.v1 - bd, stockFloor);
        back = P.room('back', 0, m.u0, m.u1 - ow, m.v1 - bd, m.v1, { floor: 'concrete', floorCol: '#7f7e78' });
        const off = ow ? P.room('office', 0, m.u1 - ow, m.u1, m.v1 - bd, m.v1, { floor: 'carpet', floorCol: '#60646a' }) : null;
        P.door(main, back);
        if (off) P.door(main, off);
    } else {
        main = P.room('floor', 0, m.u0, m.u1, m.v0, m.v1, stockFloor);
    }
    const wings = rects.slice(1).map((w) => P.room('store', 0, w.u0, w.u1, w.v0, w.v1, { floor: 'concrete', floorCol: '#7f7e78' })).filter(Boolean);
    P.connect([main, ...wings], main);
    return main;
}

// ---------------------------------------------------------------- the whole building ----------
/**
 * The plan of a building's inside. `c` is realBuildings' classify(b) (kind, h, floors), door { x, z, nx, nz } its street door.
 * Returns null if there's no usable room in the footprint.
 */
export function buildPlan(b, c, door, profile = interiorProfile(b, c.kind)) {
    if (!profile) return null;
    const frame = frameOf(b.ring, door);
    const poly = b.ring.map(([x, z]) => toLocal(frame, x, z));
    let rects = decompose(poly);
    if (!rects.length) rects = decompose(poly, 0.08, 1, 1.25);   // (a shed barely 2 m wide)
    if (!rects.length) return null;
    const entry = toLocal(frame, door.x, door.z);
    const seed = parseInt(b.id, 10) || 7;
    const shop = ['retail', 'bar', 'restaurant', 'service', 'library', 'office'].includes(profile);
    const tall = ['industrial', 'garage', 'church'].includes(profile);
    const H = profile === 'apartment' ? INT.HOUSE_H + 0.1 : profile === 'retail' && b.area > 1500 ? 6 : shop || profile === 'school' || profile === 'clinic' ? INT.SHOP_H : tall ? clamp(c.h, 4.6, profile === 'church' ? 9 : 9) : INT.HOUSE_H;
    const P = new Plan(b, frame, poly, seed, { H, profile, party: b.party });
    const floors = Math.max(1, Math.min(c.floors, 12));
    const A = b.area;
    P.floors = floors;
    if (profile === 'house') {
        layoutHouse(P, rects, Math.min(2, floors), entry);
    } else if (profile === 'apartment') {
        const m = rects[0];
        if (Math.min(m.u1 - m.u0, m.v1 - m.v0) < 5.2 || Math.max(m.u1 - m.u0, m.v1 - m.v0) < 9 || A < 90) {
            P.profile = 'house';
            layoutHouse(P, rects, Math.min(2, floors), entry);
        } else layoutApartments(P, rects, floors, entry);
    } else if ((profile === 'school' || profile === 'clinic' || (profile === 'office' && A > 220)) && Math.min(rects[0].u1 - rects[0].u0, rects[0].v1 - rects[0].v0) >= 7 && Math.max(rects[0].u1 - rects[0].u0, rects[0].v1 - rects[0].v0) >= 11) {
        layoutOffices(P, rects, floors, entry, profile);
    } else {
        const f = {
            retail: { floor: 'tile', floorCol: '#a8a69c' }, library: { floor: 'carpet', floorCol: '#6a6f62' }, restaurant: { floor: 'wood', floorCol: pick(P.r, WOOD) }, bar: { floor: 'wood', floorCol: pick(P.r, ['#4a3322', '#3e2c20', '#54402e']), wall: pick(P.r, ['#5a3f3a', '#3f4a44', '#4a4038', '#5b4a34']), ceil: '#3a3632' }, service: { floor: 'tile', floorCol: '#9d9b92' },
            office: { floor: 'carpet', floorCol: '#60646a' }, school: { floor: 'tile', floorCol: '#8f8d84' }, clinic: { floor: 'tile', floorCol: '#a9aca8' }, church: { floor: 'wood', floorCol: '#5a3d27', back: false },
            industrial: { floor: 'concrete', floorCol: '#7f7e78', wall: '#8d8e8a', back: false }, garage: { floor: 'concrete', floorCol: '#74736d', wall: '#8d8e8a', back: false }, shed: { floor: 'concrete', floorCol: '#74736d', wall: '#7d6f5c', back: false }
        }[profile];
        layoutOpen(P, rects, tall || profile === 'shed' || profile === 'church' ? 1 : floors, entry, { ...f, h: tall ? H - 0.2 : profile === 'shed' ? H - 0.4 : H - 0.5 });
    }
    return P.finish(entry);
}
