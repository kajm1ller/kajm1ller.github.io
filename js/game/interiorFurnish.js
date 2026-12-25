/**
 * js/game/interiorFurnish.js
 *
 * What stands in each room of a generated building (interiorPlan.js makes the rooms, doors and windows; this fills them).
 * No three.js: everything is boxes in the plan's frame, plus the places people sit and stand.
 *
 * Furniture goes in as arrangements rather than piece by piece: the couch faces the TV with the coffee table between them,
 * the fridge ends the kitchen counter, the bed's head is on a wall the door isn't in with a nightstand either side, a
 * restaurant has a bar along the back, booths down the sides and tables between. Tall pieces keep off the windows, nothing
 * stands in front of a door, and a room is only as full as leaves a way between its doors (`furnish` takes pieces back
 * until there is one).
 */
import { INT } from './interiorPlan.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pick = (r, list) => list[Math.floor(r() * list.length)];

const FABRIC = ['#54606e', '#6d4f45', '#4d5f4f', '#7a6a52', '#5a4d63', '#6f3f3f', '#3f4c5c'];
const WOOD = ['#6e4a2e', '#7f5a38', '#5a3d27', '#8a6a45', '#4a3322'];
const STOCK = ['#a8473d', '#c28a35', '#4d7fa3', '#5f8a4f', '#8a5a94', '#c4b45a', '#3f7f7a', '#b56a3f', '#d0d0c8'];
const BOOKS = ['#6e2f2a', '#2f4a63', '#3e5a3c', '#7a6a3f', '#4a3a55', '#8a8478', '#23262b', '#9a5a2e', '#5f2438', '#b4ad98'];
const BOTTLES = ['#3f6b3a', '#7a4a22', '#b9c4c8', '#2f3f5a', '#8a2f2a', '#c9a95c', '#d8d4c8'];
const STEEL = '#8d9195', DARK = '#26272a', BLACK = '#17181a', CHROME = '#b3b7ba', CHINA = '#d6d4cd';

const SIDES = ['u0', 'u1', 'v0', 'v1'];
const FARTHER = { u0: 'u1', u1: 'u0', v0: 'v1', v1: 'v0' };
const PERP = { u0: ['v0', 'v1'], u1: ['v0', 'v1'], v0: ['u0', 'u1'], v1: ['u0', 'u1'] };
const DIRS = { u0: [1, 0], u1: [-1, 0], v0: [0, 1], v1: [0, -1], free: [0, 1] };

// ---------------------------------------------------------------- where things can go ----------
const alongOf = (room, side) => (side[0] === 'u' ? [room.v0, room.v1] : [room.u0, room.u1]);
/** Wall face to wall face, across the room from `side`. */
const depthOf = (room, side) => (side[0] === 'u' ? room.u1 - room.u0 : room.v1 - room.v0) - 2 * INT.WALL;
const hit = (a, b, m = 0) => a.u0 < b.u1 + m && a.u1 > b.u0 - m && a.v0 < b.v1 + m && a.v1 > b.v0 - m;

/** The floor a piece covers: `s`..`s + w` along the wall `side`, from `d0` to `d1` out from its face. */
function rectOn(room, side, s, w, d0, d1) {
    const W = INT.WALL;
    switch (side) {
        case 'u0': return { u0: room.u0 + W + d0, u1: room.u0 + W + d1, v0: s, v1: s + w };
        case 'u1': return { u0: room.u1 - W - d1, u1: room.u1 - W - d0, v0: s, v1: s + w };
        case 'v0': return { u0: s, u1: s + w, v0: room.v0 + W + d0, v1: room.v0 + W + d1 };
        default: return { u0: s, u1: s + w, v0: room.v1 - W - d1, v1: room.v1 - W - d0 };
    }
}
const inRoom = (room, r) => r.u0 >= room.u0 + INT.WALL - 1e-6 && r.u1 <= room.u1 - INT.WALL + 1e-6 && r.v0 >= room.v0 + INT.WALL - 1e-6 && r.v1 <= room.v1 - INT.WALL + 1e-6;
const isFree = (room, r, m = 0) => inRoom(room, r) && !room.occ.some((o) => hit(r, o, m));
/** Is there a window in this stretch of wall that something `h` high would stand in front of? */
function winHit(P, room, side, c0, c1, h) {
    return P.windows.some((w) => w.room === room && w.side === side && w.y0 - room.y < h - 0.02 && w.c0 < c1 + 0.05 && w.c1 > c0 - 0.05);
}
const sideOfDoor = (room, d) => (d.wall === 'u' ? (Math.abs(d.at - room.u0) < Math.abs(d.at - room.u1) ? 'u0' : 'u1') : (Math.abs(d.at - room.v0) < Math.abs(d.at - room.v1) ? 'v0' : 'v1'));
/** Each wall of a room: how long, how many doors and windows are in it. */
function sideInfo(P, room) {
    const info = {};
    for (const s of SIDES) { const [a0, a1] = alongOf(room, s); info[s] = { side: s, len: a1 - a0, doors: 0, wins: 0 }; }
    for (const d of P.doors) if (d.a === room || d.b === room) info[sideOfDoor(room, d)].doors++;
    for (const o of P.portals) if (o.room === room) info[o.side].doors++;
    for (const w of P.windows) if (w.room === room) info[w.side].wins++;
    return info;
}
/** The wall you come into a room through. */
function mainDoorSide(P, room) {
    const o = P.portals.find((q) => q.room === room && q.out) || P.portals.find((q) => q.room === room && !q.unit);
    if (o) return o.side;
    const d = P.doors.find((q) => q.a === room || q.b === room);
    return d ? sideOfDoor(room, d) : null;
}
const sidesBy = (room) => (room.u1 - room.u0 > room.v1 - room.v0 ? ['v1', 'v0', 'u0', 'u1'] : ['u1', 'u0', 'v1', 'v0']);
/** The walls best first by `score(info)`. */
const ranked = (P, room, score) => { const info = sideInfo(P, room); return SIDES.slice().sort((a, b) => score(info[b]) - score(info[a])); };

/**
 * A piece of furniture's own frame: x along the wall `side` from `s`, d out from the wall (plus `off`, for things that stand
 * out in the room with their back to that wall). `side` 'free': x along u, d along v from (s, t).
 */
function item(P, room, side, s, t, off = 0) {
    const W = INT.WALL, y = room.y;
    let g = P._g = (P._g || 0) + 1;
    const map = (x0, x1, d0, d1) => {
        switch (side) {
            case 'u0': return { u0: room.u0 + W + off + d0, u1: room.u0 + W + off + d1, v0: s + x0, v1: s + x1 };
            case 'u1': return { u0: room.u1 - W - off - d1, u1: room.u1 - W - off - d0, v0: s + x0, v1: s + x1 };
            case 'v0': return { u0: s + x0, u1: s + x1, v0: room.v0 + W + off + d0, v1: room.v0 + W + off + d1 };
            case 'v1': return { u0: s + x0, u1: s + x1, v0: room.v1 - W - off - d1, v1: room.v1 - W - off - d0 };
            default: return { u0: s + x0, u1: s + x1, v0: t + d0, v1: t + d1 };
        }
    };
    const dir = DIRS[side], ax = side[0] === 'u' ? [0, 1] : [1, 0];
    const it = {
        dir, ax, room, map,
        /** The next pieces are a separate piece of furniture (a row of shelves, one desk of many). */
        next() { g = P._g = P._g + 1; },
        box(x0, x1, d0, d1, y0, y1, col, mat = 'plain') { P.boxes.push({ ...map(x0, x1, d0, d1), y0: y + y0, y1: y + y1, col, mat, g }); },
        solid(x0, x1, d0, d1, y1 = 1.8) { P.cols.push({ ...map(x0, x1, d0, d1), y0: y, y1: y + y1, g, room }); },
        at(x, d) { const m = map(x, x, d, d); return [side === 'u1' ? m.u1 : m.u0, side === 'v1' ? m.v1 : m.v0]; },
        /** Somewhere to sit at (x, d), facing (fx, fd) in this frame; you get up in front of it, or behind it (`back`: a chair at a table). */
        seatTo(x, d, seatH, kind, role, fx, fd, back = false) {
            const [u, v] = it.at(x, d), du = ax[0] * fx + dir[0] * fd, dv = ax[1] * fx + dir[1] * fd, k = back ? -0.6 : 0.75;
            P.spots.push({ u, v, y, kind, seatH, role, room, g, du, dv, off: [u + du * k, v + dv * k] });
        },
        seat(x, d, seatH, kind = 'sit', role = 'any', flip = false) { it.seatTo(x, d, seatH, kind, role, 0, flip ? -1 : 1); },
        /** A top things can be left on (looseThings.js): x0..x1 along, d0..d1 out, h up; kind 'desk' | 'table' | 'counter' | 'kitchen' | 'coffee' | 'side' | 'bar' | 'workbench'. */
        top(x0, x1, d0, d1, h, kind) { (P.tops || (P.tops = [])).push({ ...map(x0, x1, d0, d1), y: y + h, kind, room, g }); },
        /** Where you stand to be served, facing back to the wall: kind 'till' (pay) | 'order' | 'jukebox'. */
        counter(x, d, kind) { const [u, v] = it.at(x, d); (P.counters || (P.counters = [])).push({ kind, u, v, y, room, g, du: -dir[0], dv: -dir[1] }); },
        stand(x, d, role = 'any', kind = 'stand', flip = false) {
            const [u, v] = it.at(x, d), f = flip ? -1 : 1;
            P.spots.push({ u, v, y, kind, role, room, g, du: dir[0] * f, dv: dir[1] * f });
        }
    };
    return it;
}

/**
 * Somewhere along a wall for a piece w wide, d deep, as near `pref` (0..1 along it) as it fits: { it, s, w, side }, or null.
 * `o.h`: its height (it keeps off windows it would stand in front of); `o.off`: how far out from the wall its back is.
 */
function onWall(P, room, side, w, d, pref = 0.5, o = {}) {
    const [a0, a1] = alongOf(room, side), W = INT.WALL + 0.04, off = o.off || 0;
    const span = a1 - a0 - w - 2 * W;
    // (it has to leave room to walk past, and it mustn't come out through the far wall)
    if (w <= 0 || span < 0 || off + d + 0.04 > depthOf(room, side)) return null;
    const mid = a0 + W + span * pref;
    for (let k = 0; k <= span / 0.2 + 1; k++) {
        const s = mid + ((k % 2 ? 1 : -1) * Math.ceil(k / 2)) * 0.2;
        if (s < a0 + W - 1e-6 || s + w > a1 - W + 1e-6) continue;
        const r = rectOn(room, side, s, w, off, off + d + 0.04);
        if (room.occ.some((q) => hit(r, q))) continue;
        if (o.h && winHit(P, room, side, s, s + w, o.h)) continue;
        room.occ.push(r);
        return { it: item(P, room, side, s, undefined, off), s, w, side };
    }
    return null;
}
function wallAny(P, room, w, d, order = sidesBy(room), pref = 0.5, o = {}) {
    for (const s of order) { const q = onWall(P, room, s, w, d, pref, o); if (q) return q; }
    return null;
}
/** Somewhere on the floor round (cu, cv) with `m` metres clear about it; `rot`: its x runs along v. */
function onFloor(P, room, w, d, cu, cv, m = 0.9, rot = false) {
    const eu = rot ? d : w, ev = rot ? w : d;
    for (let k = 0; k < 16; k++) for (let a = 0; a < (k ? 8 : 1); a++) {
        const u = cu + Math.cos(a * Math.PI / 4) * k * 0.3 - eu / 2, v = cv + Math.sin(a * Math.PI / 4) * k * 0.3 - ev / 2;
        const r = { u0: u, u1: u + eu, v0: v, v1: v + ev };
        if (u < room.u0 + m || u + eu > room.u1 - m || v < room.v0 + m || v + ev > room.v1 - m) continue;
        if (room.occ.some((o) => hit(r, o, m * 0.8))) continue;
        room.occ.push(r);
        return rot ? item(P, room, 'u0', v, undefined, u - room.u0 - INT.WALL) : item(P, room, 'free', u, v);
    }
    return null;
}
/** A whole room seen from one of its walls: x 0..L along it, d 0..D in from it. */
function frameOn(P, room, side) {
    const [a0, a1] = alongOf(room, side);
    return { it: item(P, room, side, a0 + INT.WALL), side, L: a1 - a0 - 2 * INT.WALL, D: depthOf(room, side), x0: a0 + INT.WALL };
}
/** Claims a patch of floor in a frame if it's clear. */
function take(F, room, x0, x1, d0, d1, m = 0) {
    if (x0 < -1e-6 || x1 > F.L + 1e-6 || d0 < -1e-6 || d1 > F.D + 1e-6) return false;
    const r = F.it.map(x0, x1, d0, d1);
    if (room.occ.some((o) => hit(r, o, m))) return false;
    room.occ.push(r);
    return true;
}
/** The wall the public comes in by, and where along it. */
function frontOf(P, room) {
    const o = P.portals.find((q) => q.out && q.room === room);
    if (o) return { side: o.side, c: o.c };
    const d = P.doors.find((q) => (q.a === room && q.b.kind === 'vest') || (q.b === room && q.a.kind === 'vest'));
    if (d) return { side: sideOfDoor(room, d), c: (d.c0 + d.c1) / 2 };
    return { side: 'v0', c: (room.u0 + room.u1) / 2 };
}
function floorSpots(P, room, n, role) {
    if (room.u1 - room.u0 < 1.4 || room.v1 - room.v0 < 1.4) return;
    for (let k = 0; k < n; k++) {
        const mu = Math.min(0.8, (room.u1 - room.u0) / 2), mv = Math.min(0.8, (room.v1 - room.v0) / 2);
        const u = room.u0 + mu + P.r() * (room.u1 - room.u0 - 2 * mu), v = room.v0 + mv + P.r() * (room.v1 - room.v0 - 2 * mv);
        if (!P.blocked(u, v, room.y, 0.3)) P.spots.push({ u, v, y: room.y, kind: 'stand', role, room, du: Math.cos(k), dv: Math.sin(k) });
    }
}

// ---------------------------------------------------------------- pieces ----------
/** A chair at (x, d) facing (fx, fd). `o.role` null: nobody sits in it. */
function chair(it, x, d, fx, fd, o = {}) {
    const c = o.col || '#4a3a2c', s = 0.21;
    it.box(x - s, x + s, d - s, d + s, 0.41, 0.46, c);
    if (fd) {
        it.box(x - s, x - s + 0.03, d - s, d + s, 0, 0.41, c); it.box(x + s - 0.03, x + s, d - s, d + s, 0, 0.41, c);
        const b = d - fd * s;
        it.box(x - s, x + s, Math.min(b, b + fd * 0.04), Math.max(b, b + fd * 0.04), 0.46, 0.9, c);
    } else {
        it.box(x - s, x + s, d - s, d - s + 0.03, 0, 0.41, c); it.box(x - s, x + s, d + s - 0.03, d + s, 0, 0.41, c);
        const b = x - fx * s;
        it.box(Math.min(b, b + fx * 0.04), Math.max(b, b + fx * 0.04), d - s, d + s, 0.46, 0.9, c);
    }
    it.solid(x - s, x + s, d - s, d + s, 0.5);
    if (o.role !== null) it.seatTo(x, d, 0.46, o.kind || 'sit', o.role || 'any', fx, fd, !!o.back);
}
/** A table with its top from (x, d), w by dd, and chairs down both long sides (and the ends). */
function tableAt(it, x, d, w, dd, o = {}) {
    const mat = o.mat || '#6e4a2e';
    it.solid(x, x + w, d, d + dd, 0.76);
    it.box(x, x + w, d, d + dd, 0.71, 0.76, mat, 'wood');
    it.top(x, x + w, d, d + dd, 0.76, 'table');
    if (o.pedestal) { it.box(x + w / 2 - 0.06, x + w / 2 + 0.06, d + dd / 2 - 0.06, d + dd / 2 + 0.06, 0.03, 0.71, DARK); it.box(x + w / 2 - 0.25, x + w / 2 + 0.25, d + dd / 2 - 0.25, d + dd / 2 + 0.25, 0, 0.03, DARK); }
    else for (const [a, b] of [[x + 0.05, d + 0.05], [x + w - 0.05, d + 0.05], [x + 0.05, d + dd - 0.05], [x + w - 0.05, d + dd - 0.05]]) it.box(a - 0.03, a + 0.03, b - 0.03, b + 0.03, 0, 0.71, mat, 'wood');
    const c = { role: o.role || 'any', kind: o.kind || 'sit', back: true, col: o.chairCol };
    const n = Math.max(1, Math.round(w / 0.75));
    for (let i = 0; i < n; i++) { const cx = x + (i + 0.5) * w / n; chair(it, cx, d - 0.22, 0, 1, c); chair(it, cx, d + dd + 0.22, 0, -1, c); }
    if (o.ends) { chair(it, x - 0.22, d + dd / 2, 1, 0, c); chair(it, x + w + 0.22, d + dd / 2, -1, 0, c); }
}
/** A table and chairs on the floor round (cu, cv); `o.rot`: its length runs along v. */
function tableSet(P, room, cu, cv, w, d, o = {}) {
    const e = o.ends ? 0.5 : 0.05, it = onFloor(P, room, w + 2 * e, d + 1, cu, cv, o.m === undefined ? 0.5 : o.m, !!o.rot);
    if (!it) return null;
    tableAt(it, e, 0.5, w, d, o);
    return it;
}
/** A couch with its back along d = 0, facing out. */
function sofa(P, it, x, w, col, role = 'resident') {
    it.solid(x, x + w, 0, 0.9, 0.85);
    it.box(x + 0.04, x + w - 0.04, 0.06, 0.84, 0, 0.1, DARK);
    it.box(x, x + w, 0.02, 0.86, 0.1, 0.4, col);
    it.box(x, x + w, 0.02, 0.25, 0.4, 0.82, col);
    it.box(x, x + 0.2, 0.02, 0.88, 0.4, 0.6, col);
    it.box(x + w - 0.2, x + w, 0.02, 0.88, 0.4, 0.6, col);
    const n = w > 2 ? 3 : 2, cw = (w - 0.4) / n;
    for (let i = 0; i < n; i++) {
        it.box(x + 0.2 + i * cw + 0.02, x + 0.2 + (i + 1) * cw - 0.02, 0.25, 0.88, 0.4, 0.48, col);
        it.seat(x + 0.2 + (i + 0.5) * cw, 0.5, 0.46, 'sit', role);
    }
}
/** An armchair filling x0..x0 + 0.85, d0..d0 + 0.9, facing along x (fx 1 or -1). */
function armchairX(it, x0, d0, fx, col, role = 'resident') {
    const x1 = x0 + 0.85, d1 = d0 + 0.9, bx = fx > 0 ? x0 : x1 - 0.22;
    it.solid(x0, x1, d0, d1, 0.85);
    it.box(x0, x1, d0, d1, 0.1, 0.42, col);
    it.box(bx, bx + 0.22, d0, d1, 0.42, 0.85, col);
    it.box(x0, x1, d0, d0 + 0.15, 0.42, 0.6, col); it.box(x0, x1, d1 - 0.15, d1, 0.42, 0.6, col);
    it.seatTo((x0 + x1) / 2 + fx * 0.05, (d0 + d1) / 2, 0.46, 'sit', role, fx, 0);
}
/** An armchair with its back to a wall. */
function armchair(P, room, order, pref = 0.5) {
    const o = wallAny(P, room, 0.9, 0.85, order, pref);
    if (!o) return null;
    const c = pick(P.r, FABRIC), it = o.it;
    it.solid(0, 0.9, 0, 0.85, 0.85);
    it.box(0, 0.9, 0.02, 0.82, 0.1, 0.42, c); it.box(0, 0.9, 0.02, 0.22, 0.42, 0.85, c);
    it.box(0, 0.15, 0.02, 0.82, 0.42, 0.6, c); it.box(0.75, 0.9, 0.02, 0.82, 0.42, 0.6, c);
    it.seat(0.45, 0.45, 0.46, 'sit', 'resident');
    return o;
}
function tvStand(P, it) {
    it.solid(0, 1.5, 0, 0.45, 0.5);
    it.box(0, 1.5, 0, 0.42, 0, 0.5, pick(P.r, WOOD), 'wood');
    it.box(0.6, 0.9, 0.12, 0.3, 0.5, 0.56, BLACK);
    it.box(0.15, 1.35, 0.18, 0.23, 0.56, 1.25, BLACK);
    it.box(0.19, 1.31, 0.23, 0.24, 0.6, 1.21, '#5f7f9f', 'lamp');
}
function plant(P, room, order = SIDES, pref = 0) {
    const o = wallAny(P, room, 0.45, 0.45, order, pref);
    if (!o) return;
    o.it.solid(0.05, 0.4, 0.05, 0.4, 1.1);
    o.it.box(0.1, 0.35, 0.1, 0.35, 0, 0.35, '#8a5a3c');
    o.it.box(0.03, 0.42, 0.03, 0.42, 0.35, 0.85, '#3f6b3a');
    o.it.box(0.12, 0.33, 0.12, 0.33, 0.85, 1.15, '#4a7a42');
}
function rug(P, it, x0, x1, d0, d1, col) {
    const r = it.map(x0, x1, d0, d1);
    if (inRoom(it.room, { u0: r.u0 - 0.05, u1: r.u1 + 0.05, v0: r.v0 - 0.05, v1: r.v1 + 0.05 })) it.box(x0, x1, d0, d1, 0, 0.012, col || pick(P.r, FABRIC), 'carpet');
}
function shelfRow(P, it, x0, x1, d0, d1, h, r, palette) {
    it.solid(x0, x1, d0, d1, h + 0.05);
    it.box(x0, x1, d0, d1, 0, 0.1, DARK);
    const back = (d0 + d1) / 2, books = d1 - d0 < 0.4, frame = books ? pick(r, WOOD) : '#6d6f72', tiers = Math.round(h / 0.4), cols = palette || (books ? BOOKS : STOCK);
    if (books) it.box(x0, x1, d0, d0 + 0.02, 0.1, h, frame); else it.box(x0 + 0.02, x1 - 0.02, back - 0.02, back + 0.02, 0.1, h, frame);
    it.box(x0, x0 + 0.03, d0, d1, 0.1, h, frame); it.box(x1 - 0.03, x1, d0, d1, 0.1, h, frame);
    for (let t = 0; t <= tiers; t++) { const y = 0.1 + t * (h - 0.1) / tiers; it.box(x0, x1, d0, d1, y - 0.015, y + 0.015, frame); }
    const row = (y, z0, z1) => { for (let x = x0 + 0.05; x < x1 - 0.06;) { const w = books ? 0.02 + r() * 0.035 : 0.09 + r() * 0.17, end = Math.min(x + w, x1 - 0.05); if (r() < (books ? 0.93 : 0.88)) it.box(x, end - 0.004, z0, z1, y, y + (books ? 0.17 + r() * 0.1 : 0.14 + r() * 0.17), pick(r, cols)); x = end; } };
    for (let t = 0; t < tiers; t++) {
        const y = 0.115 + t * (h - 0.1) / tiers;
        if (palette && palette === BOTTLES) {   // bottles: a body, a neck, a bit of a gap
            for (let x = x0 + 0.06; x < x1 - 0.1;) {
                const w = 0.06 + r() * 0.025, h1 = 0.13 + r() * 0.05, c = pick(r, cols), z = d0 + 0.09 + r() * 0.04, m = x + w / 2;
                if (r() < 0.92) { it.box(x, x + w, z, z + w, y, y + h1, c); it.box(m - 0.013, m + 0.013, z + w / 2 - 0.013, z + w / 2 + 0.013, y + h1, y + h1 + 0.08, c); it.box(m - 0.016, m + 0.016, z + w / 2 - 0.016, z + w / 2 + 0.016, y + h1 + 0.08, y + h1 + 0.1, DARK); }
                x += w + 0.018 + r() * 0.03;
            }
        } else if (books) row(y, d0 + 0.04, d1 - 0.05);
        else { row(y, d0 + 0.02, back - 0.03); row(y, back + 0.03, d1 - 0.02); }
    }
}
/** A bookcase against a wall with no window behind it. */
function bookcase(P, room, order, pref = 0.2, w = 0.9) {
    const o = wallAny(P, room, w, 0.34, order, pref, { h: 1.9 });
    if (o) shelfRow(P, o.it, 0, w, 0, 0.34, 1.8, P.r);
    return o;
}
/** Shelving units side by side along walls, wherever there's no door or window. */
function wallShelves(P, room, sides, h = 1.9, step = 1.6) {
    for (const s of sides) {
        const [a0, a1] = alongOf(room, s), n = Math.min(14, Math.floor((a1 - a0) / step));
        for (let k = 0; k < n; k++) {
            const o = onWall(P, room, s, step - 0.1, 0.5, (k + 0.5) / Math.max(1, n), { h });
            if (o) shelfRow(P, o.it, 0, step - 0.1, 0, 0.5, h, P.r);
        }
    }
}
/** A row of chairs with their backs to a wall. */
function chairRow(P, room, order, n, pref, role = 'customer', col = FABRIC[1]) {
    for (let k = n; k >= 1; k--) {
        const o = wallAny(P, room, k * 0.6, 0.62, order, pref);
        if (!o) continue;
        for (let i = 0; i < k; i++) chair(o.it, 0.3 + i * 0.6, 0.3, 0, 1, { role, col });
        return o;
    }
    return null;
}
/** A desk against a wall, the chair on the room's side of it (how a desk stands at home). */
function wallDesk(P, room, order, role = 'resident', pref = 0.5) {
    const o = wallAny(P, room, 1.3, 1.2, order, pref);
    if (!o) return null;
    const it = o.it, c = pick(P.r, WOOD);
    it.solid(0, 1.3, 0, 0.6, 0.76);
    it.box(0, 1.3, 0, 0.6, 0.72, 0.76, c, 'wood');
    it.box(0, 0.04, 0, 0.58, 0, 0.72, c, 'wood'); it.box(1.26, 1.3, 0, 0.58, 0, 0.72, c, 'wood');
    it.box(0.85, 1.26, 0.02, 0.56, 0.2, 0.72, c, 'wood');
    it.top(0.05, 1.25, 0.28, 0.58, 0.76, 'desk');
    it.box(0.57, 0.73, 0.12, 0.24, 0.76, 0.8, BLACK);
    it.box(0.35, 0.95, 0.15, 0.19, 0.8, 1.15, BLACK);
    it.box(0.38, 0.92, 0.19, 0.2, 0.83, 1.12, '#6d8fb0', 'lamp');
    chair(it, 0.55, 0.9, 0, -1, { role, kind: 'work', col: DARK });
    return o;
}
/** An office desk standing out from a wall, whoever works at it with their back to the wall, facing into the room. */
function execDesk(P, room, order, role = 'staff') {
    for (const s of order) {
        const o = onWall(P, room, s, 1.6, 1.8, 0.5);
        if (!o) continue;
        const it = o.it, c = pick(P.r, ['#8a7b65', '#6e6a62', '#5a3d27']);
        chair(it, 0.8, 0.5, 0, 1, { role, kind: 'work', col: DARK });
        it.solid(0.05, 1.55, 0.95, 1.7, 0.76);
        it.box(0.05, 1.55, 0.95, 1.7, 0.71, 0.75, c, 'wood');
        it.box(0.07, 0.11, 0.97, 1.68, 0, 0.71, c, 'wood'); it.box(1.49, 1.53, 0.97, 1.68, 0, 0.71, c, 'wood');
        it.box(0.11, 1.49, 1.62, 1.66, 0.15, 0.71, c, 'wood');
        it.top(0.1, 1.5, 0.98, 1.26, 0.75, 'desk');
        it.box(0.72, 0.88, 1.3, 1.42, 0.75, 0.79, BLACK);
        it.box(0.5, 1.1, 1.36, 1.4, 0.79, 1.12, BLACK);
        it.box(0.53, 1.07, 1.35, 1.36, 0.82, 1.09, '#6d8fb0', 'lamp');
        // somewhere for a visitor, if the room goes back far enough
        if (depthOf(room, s) >= 3.5) {
            const r = it.map(0.15, 1.45, 2.05, 2.75);
            if (isFree(room, r)) { room.occ.push(r); chair(it, 0.45, 2.4, 0, -1, { role: 'customer', col: FABRIC[6] }); chair(it, 1.15, 2.4, 0, -1, { role: 'customer', col: FABRIC[6] }); }
        }
        return o;
    }
    return null;
}
/** A work desk in an open office: the top from d, the chair on the low side of it. */
function benchDesk(P, it, x, d) {
    const c = pick(P.r, ['#8a7b65', '#6e6a62', '#9d9a8f']);
    it.solid(x, x + 1.4, d, d + 0.75, 0.76);
    it.box(x, x + 1.4, d, d + 0.75, 0.7, 0.74, c);
    it.top(x + 0.05, x + 1.35, d + 0.04, d + 0.4, 0.74, 'desk');
    it.box(x + 0.02, x + 0.06, d + 0.02, d + 0.73, 0, 0.7, STEEL);
    it.box(x + 1.34, x + 1.38, d + 0.02, d + 0.73, 0, 0.7, STEEL);
    it.box(x, x + 1.4, d + 0.72, d + 0.75, 0.74, 1.15, '#7d8288');
    it.box(x + 0.45, x + 0.95, d + 0.45, d + 0.5, 0.78, 1.1, BLACK);
    it.box(x + 0.48, x + 0.92, d + 0.44, d + 0.45, 0.8, 1.08, '#6d8fb0', 'lamp');
    chair(it, x + 0.7, d - 0.4, 0, 1, { role: 'staff', kind: 'work', col: DARK });
}
function counterAt(P, it, x, d, w, o = {}) {
    it.solid(x, x + w, d, d + 0.7, 1.05);
    it.box(x, x + w, d, d + 0.7, 0, 1, o.col || pick(P.r, WOOD), 'wood');
    it.box(x - 0.03, x + w + 0.03, d - 0.03, d + 0.73, 1, 1.04, '#3a3b3e');
    it.top(x + w * 0.45, x + w, d + 0.05, d + 0.65, 1.04, 'counter');
    if (o.till !== false) { it.box(x + w * 0.2, x + w * 0.2 + 0.4, d + 0.15, d + 0.5, 1.04, 1.3, DARK); it.box(x + w * 0.2 + 0.05, x + w * 0.2 + 0.35, d + 0.5, d + 0.51, 1.1, 1.27, '#6d8fb0', 'lamp'); }
}

// ---------------------------------------------------------------- homes ----------
/**
 * The couch facing the TV, the coffee table and a rug between them, an armchair at the side: on whichever pair of facing
 * walls suits (a TV wall without a window, a comfortable distance apart; in a deep room the couch stands out in the floor).
 */
function lounge(P, room, role = 'resident') {
    const info = sideInfo(P, room);
    let best = null;
    for (const strict of [true, false]) {
        for (const T of SIDES) {
            const S = FARTHER[T], depth = depthOf(room, T), [a0, a1] = alongOf(room, T), len = a1 - a0;
            const cw = len >= 4.2 && depth >= 3.4 ? 2.2 : 1.7;
            let gap = depth - 0.5 - 0.94, coff = 0;
            if (gap < 1.3 || len < cw + 0.4) continue;
            if (gap > 3.2 + 1) { coff = gap - 3.2; gap = 3.2; }
            for (let k = 0; k <= (len - cw) / 0.25 + 1; k++) {
                const c = (a0 + a1) / 2 + ((k % 2 ? 1 : -1) * Math.ceil(k / 2)) * 0.25;
                if (c - cw / 2 < a0 + 0.15 || c + cw / 2 > a1 - 0.15) continue;
                const tvR = rectOn(room, T, c - 0.75, 1.5, 0, 0.5);
                if (!isFree(room, tvR) || (strict && winHit(P, room, T, c - 0.75, c + 0.75, 1.3))) continue;
                // (the couch square on to it, or a little to one side if a door's in the way)
                let coR = null, cc = c;
                for (const dc of [0, 0.4, -0.4, 0.8, -0.8]) {
                    if (c + dc - cw / 2 < a0 + 0.15 || c + dc + cw / 2 > a1 - 0.15) continue;
                    const q = rectOn(room, S, c + dc - cw / 2, cw, coff, coff + 0.94);
                    if (isFree(room, q)) { coR = q; cc = c + dc; break; }
                }
                if (!coR) continue;
                const sc = (info[T].wins ? 0 : 2) + (info[T].doors ? 0 : 1) + (info[S].doors ? 0 : 0.6) + (gap >= 2.2 ? 1.5 : 0) - Math.abs(c - (a0 + a1) / 2) * 0.5 - (coff ? 0.4 : 0);
                if (!best || sc > best.sc) best = { T, S, c, cc, cw, gap, coff, sc, tvR, coR };
                break;
            }
        }
        if (best) break;
    }
    if (!best) return null;
    const { T, S, c, cc, cw, gap, coff } = best, r = P.r, fab = pick(r, FABRIC);
    room.occ.push(best.tvR, best.coR);
    tvStand(P, item(P, room, T, c - 0.75));
    const it = item(P, room, S, cc - cw / 2, undefined, coff);
    sofa(P, it, 0, cw, fab, role);
    const reach = 0.94 + gap;                                  // (couch back to the TV's front)
    rug(P, it, -0.3, cw + 0.3, 0.7, Math.min(reach - 0.25, 3.1));
    if (gap >= 1.75) {
        const q = it.map(cw / 2 - 0.5, cw / 2 + 0.5, 1.32, 1.87);
        if (isFree(room, q)) {
            room.occ.push(q);
            it.next();
            it.solid(cw / 2 - 0.5, cw / 2 + 0.5, 1.32, 1.87, 0.42);
            it.box(cw / 2 - 0.5, cw / 2 + 0.5, 1.32, 1.87, 0.36, 0.41, pick(r, WOOD), 'wood');
            it.box(cw / 2 - 0.44, cw / 2 + 0.44, 1.38, 1.81, 0, 0.36, '#3a2a1f');
            it.top(cw / 2 + 0.08, cw / 2 + 0.48, 1.36, 1.83, 0.41, 'coffee');
            it.box(cw / 2 - 0.2, cw / 2 + 0.05, 1.5, 1.68, 0.41, 0.44, pick(r, BOOKS));
        }
    }
    // an armchair at one end of the table, turned to it (and one at the other in a big room)
    if (gap >= 2) {
        let chairs = (room.u1 - room.u0) * (room.v1 - room.v0) > 26 ? 2 : 1;
        for (const [x0, fx] of [[cw + 0.35, -1], [-1.2, 1]]) {
            if (!chairs) break;
            const q = it.map(x0, x0 + 0.85, 1.1, 2.0);
            if (!isFree(room, q, 0.05)) continue;
            room.occ.push(q);
            it.next();
            armchairX(it, x0, 1.1, fx, pick(r, FABRIC), role);
            chairs--;
        }
    }
    // a side table and a lamp at the couch's end
    for (const x0 of [cw + 0.06, -0.51]) {
        const q = it.map(x0, x0 + 0.45, 0.2, 0.65);
        if (!isFree(room, q)) continue;
        room.occ.push(q);
        it.next();
        it.solid(x0, x0 + 0.45, 0.2, 0.65, 0.55);
        it.box(x0, x0 + 0.45, 0.2, 0.65, 0.5, 0.54, pick(r, WOOD), 'wood');
        it.box(x0 + 0.04, x0 + 0.41, 0.24, 0.61, 0, 0.5, '#3a2a1f');
        it.box(x0 + 0.19, x0 + 0.26, 0.39, 0.46, 0.54, 0.8, DARK);
        it.box(x0 + 0.1, x0 + 0.35, 0.3, 0.55, 0.8, 1.02, '#d6cda6', 'lamp');
        break;
    }
    return best;
}

/**
 * A kitchen counter along a wall: the fridge at one end, the range under its hood, the sink (under the window if there is
 * one), wall cupboards wherever there's no window.
 */
function kitchenRun(P, room, side, len, pref = 0.5, o = {}) {
    const q = onWall(P, room, side, len, 0.7, pref);
    if (!q) return null;
    const it = q.it, w = q.w, r = P.r;
    const winAt = (x0, x1, h) => winHit(P, room, side, q.s + x0, q.s + x1, h);
    const cab = o.cab || pick(r, ['#d9d4c7', '#6b7a6a', '#8a6a45', '#51596a', '#c9c4b4']), top = o.top || pick(r, ['#35373a', '#b9b5aa', '#8a7a62']);
    let fr = null;
    if (w >= 2.5 && o.fridge !== false) fr = !winAt(0, 0.8, 2) ? [0, 0.8] : !winAt(w - 0.8, w, 2) ? [w - 0.8, w] : [0, 0.8];
    const b0 = fr && fr[0] === 0 ? 0.8 : 0, b1 = fr && fr[0] > 0 ? w - 0.8 : w;
    it.solid(b0, b1, 0, 0.64, 0.95);
    it.box(b0 + 0.02, b1 - 0.02, 0.04, 0.56, 0, 0.1, DARK);
    it.box(b0, b1, 0, 0.6, 0.1, 0.88, cab);
    it.box(b0, b1, 0, 0.63, 0.88, 0.92, top);
    it.top(b0 + 0.05, b1 - 0.05, 0.08, 0.55, 0.92, 'kitchen');
    for (let x = b0 + 0.6; x < b1 - 0.3; x += 0.6) it.box(x - 0.006, x + 0.006, 0.6, 0.605, 0.14, 0.84, DARK);
    // the range, away from the windows; the sink under one
    let stove = null, sink = null;
    if (b1 - b0 >= 1.5) {
        const from = fr && fr[0] === 0 ? b0 + 0.45 : b1 - 0.45 - 0.76, step = fr && fr[0] === 0 ? 0.3 : -0.3;
        for (let x = from; x >= b0 + 0.05 && x + 0.76 <= b1 - 0.05; x += step) if (!winAt(x, x + 0.76, 2)) { stove = x; break; }
        if (stove === null) stove = clamp(from, b0, b1 - 0.76);
    }
    const win = P.windows.find((k) => k.room === room && k.side === side && k.c0 < q.s + b1 && k.c1 > q.s + b0);
    if (b1 - b0 >= 2.2 || (stove === null && b1 - b0 >= 0.9)) {
        let x = win ? (win.c0 + win.c1) / 2 - q.s - 0.3 : stove !== null && stove - b0 > b1 - stove - 0.76 ? b0 + 0.25 : b1 - 0.85;
        x = clamp(x, b0 + 0.08, b1 - 0.68);
        if (stove !== null && x < stove + 0.82 && x + 0.6 > stove - 0.06) x = stove - b0 > b1 - stove - 0.76 ? stove - 0.75 : stove + 0.9;
        if (x >= b0 + 0.05 && x + 0.6 <= b1 - 0.05) sink = x;
    }
    if (stove !== null) {
        it.box(stove, stove + 0.76, 0.01, 0.635, 0, 0.93, STEEL);
        for (const x of [0.2, 0.56]) for (const z of [0.18, 0.44]) it.box(stove + x - 0.08, stove + x + 0.08, z - 0.08, z + 0.08, 0.93, 0.94, BLACK);
        it.box(stove + 0.07, stove + 0.69, 0.635, 0.645, 0.2, 0.72, BLACK);
        it.box(stove + 0.1, stove + 0.66, 0.645, 0.67, 0.76, 0.79, CHROME);
        it.box(stove, stove + 0.76, 0, 0.45, 1.55, 1.72, STEEL);
        it.box(stove + 0.2, stove + 0.56, 0, 0.3, 1.72, 2.2, STEEL);
    }
    if (sink !== null) {
        it.box(sink, sink + 0.6, 0.12, 0.52, 0.905, 0.925, CHROME);
        it.box(sink + 0.04, sink + 0.56, 0.16, 0.48, 0.925, 0.928, '#6f7377');
        it.box(sink + 0.27, sink + 0.33, 0.04, 0.1, 0.92, 1.14, CHROME);
        it.box(sink + 0.27, sink + 0.33, 0.04, 0.26, 1.11, 1.14, CHROME);
    }
    // wall cupboards over what's left
    let run = null;
    const flush = (x) => { if (run !== null && x - run >= 0.4) { it.box(run, x, 0, 0.33, 1.45, 2.15, cab); for (let k = run + 0.5; k < x - 0.25; k += 0.5) it.box(k - 0.005, k + 0.005, 0.33, 0.335, 1.5, 2.1, DARK); } run = null; };
    for (let x = b0; x < b1 - 1e-6; x += 0.1) {
        const open = winAt(x, x + 0.1, 2.3) || (stove !== null && x + 0.1 > stove && x < stove + 0.76);
        if (open) flush(x); else if (run === null) run = x;
    }
    flush(b1);
    if (fr) {
        it.solid(fr[0], fr[1], 0, 0.7, 1.85);
        it.box(fr[0] + 0.03, fr[1] - 0.03, 0, 0.68, 0, 1.8, CHROME);
        it.box(fr[0] + 0.03, fr[1] - 0.03, 0.68, 0.685, 1.2, 1.22, DARK);
        const hx = fr[0] === 0 ? fr[1] - 0.12 : fr[0] + 0.09;
        it.box(hx, hx + 0.03, 0.68, 0.71, 0.5, 1.12, DARK); it.box(hx, hx + 0.03, 0.68, 0.71, 1.3, 1.65, DARK);
    }
    it.stand(stove !== null ? stove + 0.38 : (b0 + b1) / 2, 1.05, o.role || 'resident', 'work', true);
    return q;
}
/** The kitchen corner of a one-room home or a flat: on the wall across from the door if it can be. */
export function kitchenette(P, room, doorSide) {
    const far = FARTHER[doorSide] || sidesBy(room)[0], [a0, a1] = alongOf(room, far);
    const q = kitchenRun(P, room, far, clamp(a1 - a0 - 1.4, 1.6, 3), 0.92, { cab: '#b9b5aa', top: '#3a3b3e' })
        || [3, 2.5, 1.6].reduce((got, len) => got || SIDES.reduce((g2, s) => g2 || kitchenRun(P, room, s, len, 0.92, { cab: '#b9b5aa', top: '#3a3b3e' }), null), null);
    room.kitchenRun = q;
    return q;
}
/** A small table for two against a wall, a chair at each end. */
function wallTable(P, room, order, pref = 0.5, role = 'resident') {
    const o = wallAny(P, room, 1.8, 0.7, order, pref);
    if (!o) return null;
    const it = o.it, c = pick(P.r, WOOD);
    it.solid(0.5, 1.3, 0, 0.65, 0.76);
    it.box(0.5, 1.3, 0, 0.65, 0.71, 0.75, c, 'wood');
    it.top(0.55, 1.25, 0.05, 0.6, 0.75, 'table');
    it.box(0.84, 0.96, 0.26, 0.38, 0.03, 0.71, DARK); it.box(0.7, 1.1, 0.12, 0.52, 0, 0.03, DARK);
    chair(it, 0.27, 0.33, 1, 0, { role, back: true }); chair(it, 1.53, 0.33, -1, 0, { role, back: true });
    return o;
}
function kitchen(P, room) {
    const info = sideInfo(P, room);
    const order = ranked(P, room, (s) => Math.min(s.len, 6) - s.doors * 1.6 + (s.wins ? 0.4 : 0));
    let q = null;
    for (const s of order) {
        for (const len of [clamp(info[s].len - 1.2, 1.8, 5.2), 3.2, 2.4, 1.8]) { if (len <= info[s].len - 0.3 && (q = kitchenRun(P, room, s, len, 0.5))) break; }
        if (q) break;
    }
    if (!q) return;
    // somewhere to eat: a table in the middle of what floor's left, or one for two against the far wall
    const side = q.side, depth = depthOf(room, side), [a0, a1] = alongOf(room, side);
    const [cu, cv] = q.it.at((a0 + a1) / 2 - q.s, 0.7 + (depth - 0.7) / 2);
    const big = depth - 0.7 >= 3.1 && a1 - a0 >= 3;
    const set = big ? tableSet(P, room, cu, cv, clamp(a1 - a0 - 2.4, 1.2, 1.8), 0.85, { role: 'resident', rot: side[0] === 'u', m: 0.45, mat: pick(P.r, WOOD) }) : null;
    if (!set && depth >= 2.5) wallTable(P, room, [FARTHER[side], ...PERP[side]]);
    // a long kitchen: a second stretch of counter on the wall across
    if (!set && depth >= 3 && a1 - a0 >= 5) kitchenRun(P, room, FARTHER[side], 2, 0.15, { fridge: false });
    floorSpots(P, room, 1, 'resident');
}
function bed(P, room, big) {
    const w = big ? 1.55 : 1.0, ds = mainDoorSide(P, room), r = P.r;
    const order = ranked(P, room, (s) => (s.side === ds ? -3 : 0) + (ds && s.side === FARTHER[ds] ? 1 : 0) + (s.wins ? -1 : 0.5) - s.doors + (depthOf(room, s.side) >= 3 ? 1 : -2) + Math.min(s.len, 4) * 0.1);
    for (const strict of [true, false]) for (const s of order) for (const [extra, tables] of big ? [[1.1, 2], [0.55, 1], [0, 0]] : [[0.55, 1], [0, 0]]) {
        const o = onWall(P, room, s, w + extra, 2.08, 0.5, { h: strict ? 1.05 : 0 });
        if (!o) continue;
        const it = o.it, c = pick(r, FABRIC), wood = pick(r, WOOD), x = tables === 2 ? 0.55 : 0;
        it.solid(x, x + w, 0, 2.05, 0.6);
        it.box(x, x + w, 0, 0.08, 0, 1.05, wood, 'wood');
        it.box(x, x + w, 0.08, 2.05, 0.05, 0.3, wood, 'wood');
        it.box(x + 0.02, x + w - 0.02, 0.08, 2.03, 0.3, 0.48, '#c5c1b8');
        it.box(x, x + w, 0.6, 2.05, 0.3, 0.52, c);
        for (let i = 0; i < (big ? 2 : 1); i++) { const pw = (w - 0.2) / (big ? 2 : 1); it.box(x + 0.1 + i * pw + 0.03, x + 0.1 + (i + 1) * pw - 0.03, 0.14, 0.52, 0.48, 0.58, '#d8d5cc'); }
        it.seatTo(x + w - 0.12, 1.2, 0.5, 'sit', 'resident', 1, 0);
        const stand = (nx) => {
            it.solid(nx, nx + 0.45, 0, 0.42, 0.55);
            it.box(nx, nx + 0.45, 0, 0.42, 0, 0.5, wood, 'wood');
            it.box(nx + 0.03, nx + 0.42, 0.42, 0.425, 0.28, 0.46, DARK);
            it.box(nx + 0.19, nx + 0.26, 0.17, 0.24, 0.5, 0.72, DARK);
            it.box(nx + 0.11, nx + 0.34, 0.09, 0.32, 0.72, 0.92, '#d6cda6', 'lamp');
        };
        if (tables) stand(x + w + 0.07);
        if (tables === 2) stand(0.03);
        rug(P, it, x - 0.5, x + w + 0.5, 1.1, 2.7, pick(r, FABRIC));
        return o;
    }
    // (a box room: a single bed with its side to the wall)
    for (const s of order) {
        const o = onWall(P, room, s, 2.08, 1.04, 0);
        if (!o) continue;
        const it = o.it, c = pick(r, FABRIC), wood = pick(r, WOOD);
        it.solid(0, 2.05, 0, 1, 0.6);
        it.box(0, 0.08, 0, 1, 0, 1.0, wood, 'wood');
        it.box(0.08, 2.05, 0, 1, 0.05, 0.3, wood, 'wood');
        it.box(0.08, 2.03, 0.02, 0.98, 0.3, 0.48, '#c5c1b8');
        it.box(0.6, 2.05, 0, 1, 0.3, 0.52, c);
        it.box(0.14, 0.52, 0.13, 0.87, 0.48, 0.58, '#d8d5cc');
        it.seatTo(1.2, 0.88, 0.5, 'sit', 'resident', 0, 1);
        return o;
    }
    return null;
}
function dresser(P, room, order) {
    const o = wallAny(P, room, 1.2, 0.5, order, 0.5, { h: 1.1 }) || wallAny(P, room, 1.2, 0.5, order, 0.5);
    if (!o) return;
    const it = o.it, c = pick(P.r, WOOD);
    it.solid(0, 1.2, 0, 0.5, 1.1);
    it.box(0, 1.2, 0, 0.48, 0, 1.05, c, 'wood');
    for (let i = 0; i < 3; i++) { it.box(0.06, 1.14, 0.48, 0.5, 0.1 + i * 0.32, 0.36 + i * 0.32, '#8a6a45', 'wood'); it.box(0.5, 0.7, 0.5, 0.515, 0.21 + i * 0.32, 0.24 + i * 0.32, CHROME); }
    it.box(0.15, 0.4, 0.1, 0.3, 1.05, 1.2, pick(P.r, STOCK));
    it.stand(0.6, 1, 'resident');
}
function wardrobe(P, room, order) {
    const o = wallAny(P, room, 1.2, 0.6, order, 0.1, { h: 2 });
    if (!o) return;
    const it = o.it, c = pick(P.r, WOOD);
    it.solid(0, 1.2, 0, 0.6, 2);
    it.box(0, 1.2, 0, 0.58, 0, 2, c, 'wood');
    it.box(0.595, 0.605, 0.58, 0.585, 0.1, 1.9, DARK);
    it.box(0.52, 0.55, 0.58, 0.6, 0.9, 1.15, CHROME); it.box(0.65, 0.68, 0.58, 0.6, 0.9, 1.15, CHROME);
}
function bedroom(P, room) {
    const A = (room.u1 - room.u0) * (room.v1 - room.v0), r = P.r, ds = mainDoorSide(P, room);
    const b = bed(P, room, A > 10.5 && r() < 0.8);
    const noWin = ranked(P, room, (s) => (b && s.side === FARTHER[b.side] ? 2 : 0) - s.wins - (b && s.side === b.side ? 3 : 0));
    if (A > 8.5) dresser(P, room, noWin);
    if (A > 12) wardrobe(P, room, ranked(P, room, (s) => (s.side === ds ? 1 : 0) - s.wins - (b && s.side === b.side ? 2 : 0)));
    if (A > 15) wallDesk(P, room, ranked(P, room, (s) => s.wins - (b && s.side === b.side ? 3 : 0)), 'resident', 0.7);
    if (A > 20) { armchair(P, room, noWin, 0.9); plant(P, room); }
    if (A > 12) floorSpots(P, room, 1, 'resident');
}
function bath(P, room) {
    const ds = mainDoorSide(P, room) || sidesBy(room)[3], far = FARTHER[ds], info = sideInfo(P, room);
    const sides = PERP[ds].slice().sort((a, b) => info[a].doors - info[b].doors);
    // the tub across the far end if the room's narrow enough to take it wall to wall, else along a side wall at the far end
    const near = ds[1] === '0' ? 0.12 : 0.88, deep = 1 - near;
    const farLen = info[far].len - 2 * INT.WALL - 0.1;
    const tubL = farLen >= 1.4 && farLen <= 1.95 ? farLen : 1.6;
    const t = onWall(P, room, far, tubL, 0.78, 0) || onWall(P, room, sides[0], 1.6, 0.78, deep) || onWall(P, room, sides[1], 1.6, 0.78, deep);
    if (t) {
        const it = t.it, w = t.w;
        it.solid(0, w, 0, 0.75, 0.55);
        it.box(0, w, 0, 0.75, 0, 0.55, CHINA);
        it.box(0.08, w - 0.08, 0.08, 0.67, 0.5, 0.551, '#a9adb0');
        it.box(0.1, 0.16, 0.34, 0.4, 0.55, 0.75, CHROME);
        if (!winHit(P, room, t.side, t.s, t.s + w, 2.1)) { it.box(0.12, 0.16, 0.02, 0.06, 0.55, 2.0, CHROME); it.box(0.08, 0.24, 0.02, 0.18, 1.96, 2.0, CHROME); }
    }
    // the basin by the door, the toilet beyond it
    const order = [...sides, far, ds];
    const s = wallAny(P, room, 0.8, 0.5, order, near, { h: 1.9 }) || wallAny(P, room, 0.8, 0.5, order, near);
    if (s) {
        s.it.solid(0, 0.8, 0, 0.48, 0.87);
        s.it.box(0, 0.8, 0, 0.46, 0, 0.82, pick(P.r, WOOD), 'wood');
        s.it.box(-0.01, 0.81, 0, 0.48, 0.82, 0.86, CHINA);
        s.it.box(0.2, 0.6, 0.1, 0.4, 0.862, 0.866, '#a9adb0');
        s.it.box(0.38, 0.42, 0.03, 0.09, 0.86, 1.0, CHROME);
        if (!winHit(P, room, s.side, s.s, s.s + 0.8, 1.9)) s.it.box(0.08, 0.72, 0, 0.02, 1.1, 1.8, '#9fb0b8', 'lamp');
        s.it.stand(0.4, 0.95, 'resident', 'work', true);
    }
    const order2 = s ? [s.side, ...order.filter((k) => k !== s.side)] : order;
    const c = wallAny(P, room, 0.55, 0.72, order2, s ? (near < 0.5 ? 0.5 : 0.5) : near);
    if (c) {
        c.it.solid(0.05, 0.5, 0, 0.7, 0.5);
        c.it.box(0.07, 0.48, 0, 0.2, 0, 0.78, CHINA);
        c.it.box(0.09, 0.46, 0.2, 0.68, 0.12, 0.4, CHINA);
        c.it.box(0.08, 0.47, 0.19, 0.69, 0.4, 0.43, '#c9c7c0');
    }
    if (t) rug(P, t.it, 0.2, Math.min(t.w, 1.1), 0.82, 1.3, pick(P.r, FABRIC));
}
function laundry(P, room) {
    const o = wallAny(P, room, 1.45, 0.72, ranked(P, room, (s) => -s.doors - s.wins * 0.5), 0.2) || wallAny(P, room, 0.72, 0.72);
    if (o) {
        const it = o.it;
        for (let i = 0; i < (o.w > 1 ? 2 : 1); i++) {
            const x = i * 0.73;
            it.solid(x, x + 0.7, 0, 0.7, 0.95);
            it.box(x, x + 0.7, 0, 0.68, 0, 0.92, '#c9c7c0');
            if (i === 0) { it.box(x + 0.15, x + 0.55, 0.68, 0.69, 0.3, 0.7, '#6a7176'); it.box(x + 0.22, x + 0.48, 0.69, 0.695, 0.37, 0.63, '#30363b'); } else it.box(x + 0.08, x + 0.62, 0.1, 0.6, 0.92, 0.94, '#a9adb0');
            it.box(x + 0.05, x + 0.65, 0.6, 0.68, 0.92, 1.02, '#b4b2ab');
        }
        if (!winHit(P, room, o.side, o.s, o.s + o.w, 2)) { it.box(0, o.w, 0, 0.3, 1.5, 1.54, pick(P.r, WOOD), 'wood'); for (let x = 0.08; x < o.w - 0.25; x += 0.3) if (P.r() < 0.8) it.box(x, x + 0.2, 0.05, 0.25, 1.54, 1.75, pick(P.r, STOCK)); }
        it.stand(o.w / 2, 1.1, 'resident', 'work', true);
    }
    const b = wallAny(P, room, 0.5, 0.42, SIDES, 0.9);
    if (b) { b.it.solid(0, 0.5, 0, 0.42, 0.6); b.it.box(0.02, 0.48, 0.02, 0.4, 0, 0.55, '#d8d0bb'); b.it.box(0.05, 0.45, 0.05, 0.37, 0.55, 0.6, pick(P.r, FABRIC)); }
    if ((room.u1 - room.u0) * (room.v1 - room.v0) > 9) wallShelves(P, room, ranked(P, room, (s) => -s.wins - s.doors).slice(0, 1), 1.9, 1.6);
}
function boxesPile(P, room, order = SIDES, pref = 0.95) {
    const o = wallAny(P, room, 1.1, 0.6, order, pref);
    if (!o) return;
    const it = o.it, card = ['#a8875c', '#b89a6a', '#8f7248'];
    it.solid(0, 1.1, 0, 0.6, 0.9);
    it.box(0, 0.55, 0.02, 0.55, 0, 0.45, pick(P.r, card)); it.box(0.57, 1.1, 0.05, 0.58, 0, 0.5, pick(P.r, card));
    it.box(0.1, 0.6, 0.06, 0.5, 0.45, 0.85, pick(P.r, card));
}
function homeGarage(P, room) {
    const ds = mainDoorSide(P, room), far = ds ? FARTHER[ds] : sidesBy(room)[0];
    const o = wallAny(P, room, 2.4, 0.65, [far, ...PERP[far]], 0.5, { h: 1.2 }) || wallAny(P, room, 2.4, 0.65);
    if (o) {
        const it = o.it;
        it.solid(0, 2.4, 0, 0.65, 0.95);
        it.box(0, 2.4, 0, 0.63, 0.84, 0.9, '#7a6a52', 'wood');
        it.top(0.75, 2.35, 0.05, 0.6, 0.9, 'workbench');
        for (const x of [0.02, 2.3]) for (const z of [0.02, 0.53]) it.box(x, x + 0.08, z, z + 0.08, 0, 0.84, '#5a4d3c', 'wood');
        it.box(0.1, 2.3, 0.05, 0.58, 0.2, 0.24, '#5a4d3c', 'wood');
        it.box(0.1, 0.7, 0.05, 0.5, 0.9, 1.1, '#a8473d');
        it.box(1.5, 1.8, 0.2, 0.45, 0.9, 1.0, STEEL);
        if (!winHit(P, room, o.side, o.s, o.s + 2.4, 2)) { it.box(0.1, 2.3, 0, 0.03, 1.2, 1.9, '#8a7a62', 'wood'); for (let x = 0.25; x < 2.2; x += 0.3) it.box(x, x + 0.05, 0.03, 0.06, 1.3, 1.3 + 0.2 + P.r() * 0.3, pick(P.r, [STEEL, '#a8473d', DARK, '#c28a35'])); }
        it.stand(1.2, 1, 'resident', 'work', true);
    }
    wallShelves(P, room, PERP[far].slice(0, 1), 1.9, 1.6);
    boxesPile(P, room, [FARTHER[PERP[far][0]], far]);
    // where the car stands
    const it = item(P, room, 'free', (room.u0 + room.u1) / 2 - 0.5, (room.v0 + room.v1) / 2 - 0.7);
    if (room.u1 - room.u0 > 3 && room.v1 - room.v0 > 3) it.box(0, 1, 0, 1.4, 0, 0.006, '#4b4a46');
}
function den(P, room, study = false) {
    const A = (room.u1 - room.u0) * (room.v1 - room.v0);
    const g = !study && A > 13 ? lounge(P, room) : null;
    const quiet = ranked(P, room, (s) => s.wins * 0.5 - s.doors - (g && (s.side === g.T || s.side === g.S) ? 2 : 0));
    if (study || A > 16 || !g) wallDesk(P, room, quiet, 'resident', 0.5);
    const blank = ranked(P, room, (s) => -s.wins - s.doors);
    bookcase(P, room, blank, 0.15, A > 18 ? 1.8 : 0.9);
    if (!g) armchair(P, room, blank, 0.85);
    if (A > 14) plant(P, room);
    floorSpots(P, room, 1, 'resident');
}
function dining(P, room) {
    const L = room.u1 - room.u0, D = room.v1 - room.v0, rot = D > L, long = Math.max(L, D), short = Math.min(L, D);
    const dd = short >= 4 ? 1 : 0.85, spare = short - 2 * INT.WALL - dd - 0.9, info = sideInfo(P, room);
    // (less than a way past on both sides: over to the side with no door in it)
    const sides = rot ? ['u0', 'u1'] : ['v0', 'v1'], to = info[sides[0]].doors <= info[sides[1]].doors ? -1 : 1;
    const shift = spare < 1.9 ? to * Math.max(0, spare / 2 - 0.2) : 0, mat = pick(P.r, WOOD);
    let it = null, w = clamp(long - 2.6, 1.3, 2.6), ends = spare >= 1.9 && long - w >= 2.4;
    for (; !it && w >= 1.2; w -= 0.4) it = tableSet(P, room, (room.u0 + room.u1) / 2 + (rot ? shift : 0), (room.v0 + room.v1) / 2 + (rot ? 0 : shift), w, dd, { role: 'resident', rot, ends, m: shift ? 0.12 : 0.45, mat });
    if (it) rug(P, it, -0.3, w + 0.4 + (ends ? 1.3 : 0.4), -0.05, dd + 1.05);
    const blank = ranked(P, room, (s) => -s.wins * 2 - s.doors + Math.min(s.len, 4) * 0.2);
    const o = wallAny(P, room, 1.5, 0.45, blank, 0.5, { h: 1 });
    if (o) {
        const c = pick(P.r, WOOD);
        o.it.solid(0, 1.5, 0, 0.45, 0.9);
        o.it.box(0, 1.5, 0, 0.43, 0.08, 0.86, c, 'wood');
        o.it.box(0.745, 0.755, 0.43, 0.435, 0.12, 0.82, DARK);
        o.it.box(0.3, 0.5, 0.1, 0.3, 0.86, 1.1, '#b9c4c8'); o.it.box(1.0, 1.25, 0.12, 0.3, 0.86, 0.95, pick(P.r, STOCK));
    }
    plant(P, room);
}
function living(P, room) {
    const A = (room.u1 - room.u0) * (room.v1 - room.v0), r = P.r, ds = mainDoorSide(P, room);
    const g = lounge(P, room);
    const blank = ranked(P, room, (s) => -s.wins * 2 - s.doors - (g && s.side === g.T ? 1 : 0));
    if (room.kitchenette && !room.kitchenRun) kitchenette(P, room, ds || 'v0');
    // a one-room home or a flat eats by its kitchen corner; a big living room with space to spare gets a table at its empty end
    if (room.kitchenRun) {
        const q = room.kitchenRun, [cu, cv] = q.it.at(q.w / 2, 1.9);
        if (!tableSet(P, room, cu, cv, 0.85, 0.85, { role: 'resident', m: 0.4, rot: q.side[0] === 'u', pedestal: true, mat: pick(r, WOOD) })) wallTable(P, room, [q.side, ...PERP[q.side]], 0.1);
    } else if (g && g.coff >= 2.7) {
        const it = item(P, room, g.S, g.cc - 0.75, undefined, 0), [cu, cv] = it.at(0.75, g.coff / 2 - 0.1);
        tableSet(P, room, cu, cv, 1.5, 0.9, { role: 'resident', m: 0.4, rot: g.S[0] === 'u', mat: pick(r, WOOD) });
    } else if (g && A > 30) {
        const [a0, a1] = alongOf(room, g.T), lo = g.c - a0, hi = a1 - g.c;
        if (Math.max(lo, hi) >= 4.2) {
            const ca = lo > hi ? a0 + (lo - g.cw / 2 - 1.4) / 2 : a1 - (hi - g.cw / 2 - 1.4) / 2, inU = g.T[0] === 'v';
            const cu = inU ? ca : (room.u0 + room.u1) / 2, cv = inU ? (room.v0 + room.v1) / 2 : ca;
            tableSet(P, room, cu, cv, 1.5, 0.9, { role: 'resident', m: 0.5, rot: inU, ends: false, mat: pick(r, WOOD) });
        }
    }
    if (A > 11) bookcase(P, room, blank, 0.12, A > 24 ? 1.8 : 0.9);
    if (!g) { const c = wallAny(P, room, 1.7, 0.94, blank); if (c) sofa(P, c.it, 0, 1.7, pick(r, FABRIC)); }
    if (A > 15) plant(P, room, blank, 1);
    if (A > 34) { const o = wallAny(P, room, 1.3, 0.4, blank, 0.6, { h: 1 }); if (o) { o.it.solid(0, 1.3, 0, 0.4, 0.8); o.it.box(0, 1.3, 0, 0.38, 0.1, 0.78, pick(r, WOOD), 'wood'); o.it.box(0.5, 0.72, 0.1, 0.28, 0.78, 1.0, '#d6cda6', 'lamp'); } }
    floorSpots(P, room, 2, 'resident');
}
function closet(P, room) {
    wallShelves(P, room, ranked(P, room, (s) => s.len - s.doors * 3).slice(0, 2), 1.9, 1.3);
    boxesPile(P, room);
}

// ---------------------------------------------------------------- work ----------
function office(P, room) {
    const A = (room.u1 - room.u0) * (room.v1 - room.v0), ds = mainDoorSide(P, room), back = ds ? FARTHER[ds] : sidesBy(room)[0];
    execDesk(P, room, [back, ...PERP[back], ...(ds ? [ds] : [])]);
    const blank = ranked(P, room, (s) => -s.wins * 2 - s.doors + (s.side === back ? -0.5 : 0));
    if (A > 9) bookcase(P, room, blank, 0.2);
    const f = wallAny(P, room, 0.5, 0.6, blank, 0.85, { h: 1.3 });
    if (f) { f.it.solid(0, 0.5, 0, 0.6, 1.3); f.it.box(0, 0.5, 0, 0.58, 0, 1.3, STEEL); for (let i = 0; i < 4; i++) { f.it.box(0.03, 0.47, 0.58, 0.585, 0.05 + i * 0.31, 0.33 + i * 0.31, '#7d8185'); f.it.box(0.2, 0.3, 0.585, 0.6, 0.2 + i * 0.31, 0.22 + i * 0.31, DARK); } }
    if (A > 14) plant(P, room);
    if (A > 24) { const g = chairRow(P, room, blank, 3, 0.5, 'customer', FABRIC[0]); if (!g) armchair(P, room, blank); }
}
function meeting(P, room) {
    const L = room.u1 - room.u0, D = room.v1 - room.v0, rot = D > L, long = Math.max(L, D), short = Math.min(L, D);
    const w = clamp(long - 3, 1.5, 5), dd = short >= 3.6 ? 1.2 : 0.95;
    for (let ww = w; ww >= 1.2; ww -= 0.5) if (tableSet(P, room, (room.u0 + room.u1) / 2, (room.v0 + room.v1) / 2, ww, dd, { role: 'staff', rot, ends: long - ww >= 2.6, m: 0.45, mat: '#4a3a2c', chairCol: DARK, kind: 'work' })) break;
    // the screen on an end wall
    const ends = rot ? ['v1', 'v0'] : ['u1', 'u0'];
    const o = wallAny(P, room, 1.5, 0.1, ranked(P, room, (s) => (ends.includes(s.side) ? 3 : 0) - s.doors - s.wins), 0.5, { h: 2 });
    if (o) { o.it.box(0, 1.5, 0, 0.05, 1.0, 1.85, BLACK); o.it.box(0.04, 1.46, 0.05, 0.06, 1.04, 1.81, '#5f7f9f', 'lamp'); }
    plant(P, room);
}
function exam(P, room) {
    const ds = mainDoorSide(P, room) || sidesBy(room)[3], far = FARTHER[ds], sides = PERP[ds];
    const deep = ds[1] === '0' ? 0.85 : 0.15, near = 1 - deep;
    const o = onWall(P, room, sides[0], 2, 0.85, deep) || onWall(P, room, sides[1], 2, 0.85, deep) || wallAny(P, room, 2, 0.85);
    if (o) {
        o.it.solid(0, 2, 0, 0.8, 0.9);
        o.it.box(0.05, 1.95, 0.05, 0.75, 0, 0.7, '#b9b5aa');
        o.it.box(0, 2, 0.02, 0.78, 0.7, 0.84, '#4d7fa3');
        o.it.box(0.02, 0.5, 0.06, 0.74, 0.84, 0.92, '#d8d5cc');
        o.it.seatTo(1.1, 0.5, 0.86, 'sit', 'customer', 0, 1);
    }
    const other = o && o.side === sides[0] ? sides[1] : sides[0];
    const c = onWall(P, room, other, 1.6, 0.62, deep) || wallAny(P, room, 1.6, 0.62, [far, other]);
    if (c) {
        const it = c.it;
        it.solid(0, 1.6, 0, 0.62, 0.95);
        it.box(0, 1.6, 0, 0.6, 0, 0.88, '#c9c7c0');
        it.box(0, 1.6, 0, 0.62, 0.88, 0.92, '#6f7377');
        it.box(0.15, 0.6, 0.12, 0.5, 0.905, 0.925, CHROME); it.box(0.35, 0.4, 0.04, 0.1, 0.92, 1.1, CHROME);
        if (!winHit(P, room, c.side, c.s, c.s + 1.6, 2.2)) it.box(0, 1.6, 0, 0.33, 1.45, 2.1, '#c9c7c0');
        it.box(0.95, 1.4, 0.18, 0.22, 0.92, 1.25, BLACK); it.box(0.97, 1.38, 0.22, 0.23, 0.94, 1.23, '#6d8fb0', 'lamp');
        const q = it.map(0.9, 1.4, 0.75, 1.25);
        if (isFree(room, q)) { room.occ.push(q); it.box(1.0, 1.3, 0.85, 1.15, 0.5, 0.56, DARK); it.box(1.12, 1.18, 0.97, 1.03, 0, 0.5, CHROME); it.solid(1.0, 1.3, 0.85, 1.15, 0.56); it.seatTo(1.15, 1.0, 0.56, 'work', 'staff', 0, -1); }
    }
    chairRow(P, room, [c ? c.side : other, o ? o.side : sides[0], ds], 2, near, 'customer', FABRIC[6]);
}
function classroom(P, room) {
    const info = sideInfo(P, room), ds = mainDoorSide(P, room);
    // the board on an end wall with no door or window in it; the desks face it
    const Fs = ranked(P, room, (s) => -s.doors * 3 - s.wins * 2 - (s.side === ds ? 2 : 0) - s.len * 0.05)[0];
    const F = frameOn(P, room, Fs), it = F.it, { L, D } = F;
    const bw = Math.min(3.6, L - 1);
    if (bw > 1) { it.box(L / 2 - bw / 2, L / 2 + bw / 2, 0, 0.03, 0.9, 2.1, '#2f4a3a'); it.box(L / 2 - bw / 2, L / 2 + bw / 2, 0.03, 0.09, 0.86, 0.9, '#b9b5aa'); }
    if (take(F, room, L * 0.68, L * 0.68 + 1.4, 0.5, 1.7)) {
        it.next();
        it.solid(L * 0.68, L * 0.68 + 1.4, 1.0, 1.65, 0.76);
        it.box(L * 0.68, L * 0.68 + 1.4, 1.0, 1.65, 0, 0.74, '#8a7b65', 'wood');
        chair(it, L * 0.68 + 0.7, 0.72, 0, 1, { role: 'staff', kind: 'work', col: DARK });
    }
    it.stand(L * 0.4, 0.9, 'staff', 'work', false);
    const cols = clamp(Math.floor((L - 1) / 1.5), 1, 7), rows = clamp(Math.floor((D - 3.3) / 1.45), 1, 7), gx = (L - cols * 0.9) / (cols + 1);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const x = gx + i * (0.9 + gx), z = 2.5 + j * 1.45;
        if (!take(F, room, x - 0.05, x + 0.95, z - 0.05, z + 1.05)) continue;
        it.next();
        it.solid(x, x + 0.9, z, z + 0.5, 0.74);
        it.box(x, x + 0.9, z, z + 0.5, 0.68, 0.72, '#b89a6a');
        it.box(x + 0.05, x + 0.1, z + 0.05, z + 0.45, 0, 0.68, STEEL);
        it.box(x + 0.8, x + 0.85, z + 0.05, z + 0.45, 0, 0.68, STEEL);
        chair(it, x + 0.45, z + 0.76, 0, -1, { role: 'customer', kind: 'work', col: '#4a5a6a' });
    }
    wallShelves(P, room, [FARTHER[Fs]].filter((s) => !info[s].wins), 1.3, 1.6);
}
function lobby(P, room) {
    const blank = ranked(P, room, (s) => -s.doors * 2 - s.wins);
    if (P.profile === 'apartment' || P.profile === 'house') {
        // the letterboxes
        const o = wallAny(P, room, 1.4, 0.16, blank, 0.5, { h: 1.7 });
        if (o) { o.it.box(0, 1.4, 0, 0.14, 0.95, 1.65, STEEL); for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) o.it.box(0.04 + i * 0.225, 0.22 + i * 0.225, 0.14, 0.145, 1.0 + j * 0.21, 1.18 + j * 0.21, '#6f7377'); }
    }
    chairRow(P, room, blank, 2, 0.5, P.profile === 'apartment' ? 'resident' : 'customer');
    plant(P, room);
}
/** The room you walk into at an office, a surgery or a school: the desk facing the door, chairs to wait on. */
function reception(P, room) {
    const E = frontOf(P, room), B = FARTHER[E.side], [a0, a1] = alongOf(room, B), L = a1 - a0, D = depthOf(room, B);
    const cw = clamp(L - 2.6, 1.6, 3.2);
    const o = D >= 4 ? onWall(P, room, B, cw, 2.5, clamp((E.c - cw / 2 - a0) / Math.max(0.1, L - cw), 0, 1)) : null;
    if (o) {
        const it = o.it;
        counterAt(P, it, 0, 1.1, cw, { col: '#6e6a62' });
        chair(it, cw / 2, 0.55, 0, 1, { role: 'staff', kind: 'work', col: DARK });
        if (!winHit(P, room, B, o.s, o.s + cw, 2)) { it.box(cw / 2 - 0.6, cw / 2 + 0.6, 0, 0.03, 1.5, 1.9, '#3f5f8a'); }
        it.stand(cw / 2, 2.4, 'customer', 'stand', true);
    } else execDesk(P, room, [B, ...PERP[B]]);
    const sides = ranked(P, room, (s) => (PERP[B].includes(s.side) ? 2 : 0) - s.doors + Math.min(s.len, 5) * 0.2);
    const n = clamp(Math.floor(Math.min(L, D)), 2, 5);
    const near = E.side[1] === '0' ? 0.25 : 0.75;
    const row = chairRow(P, room, sides, n, near, 'customer', P.profile === 'clinic' ? FABRIC[2] : FABRIC[0]);
    if (row && L * D > 24) chairRow(P, room, sides.filter((s) => s !== row.side), n, near, 'customer', P.profile === 'clinic' ? FABRIC[2] : FABRIC[0]);
    plant(P, room, SIDES, 0);
    if (L * D > 20) plant(P, room, SIDES, 1);
    floorSpots(P, room, 1, 'customer');
}
const SELL = 26;
/** Shelving runs across a shop floor, end on to the front: in the frame's x from side to side, d0..d1 back from the front. */
function aisles(P, room, F, d0, d1, palette = STOCK, sell = false) {
    const r = P.r, it = F.it, L = F.L;
    if (d1 - d0 < 1.5) return;
    const n = clamp(Math.floor((L - 1.6) / 2.4), 1, 24), gap = (L - n * 0.9) / (n + 1);
    // (what's for sale one by one is at the ends you come to first, as many as keeps it to ~SELL shelves; the rest is packets)
    const deep = sell ? Math.max(1, Math.ceil(SELL / (n * 2))) : 0;
    for (let i = 0; i < n; i++) {
        const x = gap + i * (0.9 + gap);
        if (!take(F, room, x, x + 0.9, d0, d1)) continue;
        it.next();
        const parts = clamp(Math.round((d1 - d0) / 1.2), 1, 12), seg = (d1 - d0) / parts;
        for (let k = 0; k < parts; k++) {
            const z0 = d0 + k * seg, z1 = d0 + (k + 1) * seg;
            it.solid(x, x + 0.9, z0, z1, 1.7);
            it.box(x, x + 0.9, z0, z1, 0, 0.1, DARK);
            it.box(x + 0.43, x + 0.47, z0, z1, 0.1, 1.65, '#6d6f72');
            it.box(x + 0.02, x + 0.88, z0, z0 + 0.03, 0.1, 1.65, '#5c5e61');
            for (let t = 0; t < 4; t++) {
                const y = 0.12 + t * 0.4;
                it.box(x + 0.02, x + 0.88, z0, z1, y - 0.015, y + 0.012, '#7c7e81');
                // (the shelf at hand height is what's for sale, one by one: looseThings.js puts it there from these)
                if (k < deep && t === 2) { it.top(x + 0.04, x + 0.41, z0 + 0.05, z1 - 0.05, y + 0.013, 'stock'); it.top(x + 0.49, x + 0.86, z0 + 0.05, z1 - 0.05, y + 0.013, 'stock'); continue; }
                // packets side by side down each face: little ones in a big shop would be thousands, so they get wider with the shop
                const pack = Math.max(0.1, seg * n / 60);
                for (const [a, b] of [[x + 0.04, x + 0.41], [x + 0.49, x + 0.86]]) for (let z = z0 + 0.04; z < z1 - 0.05;) {
                    const w = pack * (0.8 + r() * 1.3), end = Math.min(z + w, z1 - 0.04);
                    if (r() < 0.9) it.box(a, b, z, end - 0.006, y + 0.012, y + 0.14 + r() * 0.2, pick(r, palette));
                    z = end;
                }
            }
        }
        if (i < n - 1) {
            const [u, v] = it.at(x + 0.9 + gap / 2, (d0 + d1) / 2 + (r() - 0.5) * (d1 - d0) * 0.6), s = r() < 0.5 ? 1 : -1;
            P.spots.push({ u, v, y: room.y, kind: 'stand', role: 'customer', room, du: it.ax[0] * s, dv: it.ax[1] * s });
        }
    }
}
/** Desks in facing pairs across an open office, from `d0` back. */
function deskRows(P, room, F, d0 = 0.6) {
    const it = F.it, { L, D } = F;
    const cols = clamp(Math.floor((L - 1.2) / 2.3), 1, 12), gx = (L - cols * 1.4) / (cols + 1);
    // (a pair: chair, desk, screen, screen, desk, chair = 2.9 m, then an aisle)
    for (let z = d0 + 0.2; z + 1.4 <= D - 0.5; z += 3.9) for (let i = 0; i < cols; i++) {
        const x = gx + i * (1.4 + gx);
        if (take(F, room, x - 0.1, x + 1.5, z, z + 1.45)) { it.next(); benchDesk(P, it, x, z + 0.65); }
        if (z + 2.9 <= D - 0.4 && take(F, room, x - 0.1, x + 1.5, z + 1.45, z + 2.9)) {
            // (the one facing back the other way, built from the wall behind it)
            it.next();
            const c = pick(P.r, ['#8a7b65', '#6e6a62', '#9d9a8f']), d = z + 1.45;
            it.solid(x, x + 1.4, d, d + 0.75, 0.76);
            it.box(x, x + 1.4, d, d + 0.75, 0.7, 0.74, c);
            it.top(x + 0.05, x + 1.35, d + 0.36, d + 0.71, 0.74, 'desk');
            it.box(x + 0.02, x + 0.06, d + 0.02, d + 0.73, 0, 0.7, STEEL); it.box(x + 1.34, x + 1.38, d + 0.02, d + 0.73, 0, 0.7, STEEL);
            it.box(x + 0.45, x + 0.95, d + 0.25, d + 0.3, 0.78, 1.1, BLACK);
            it.box(x + 0.48, x + 0.92, d + 0.3, d + 0.31, 0.8, 1.08, '#6d8fb0', 'lamp');
            chair(it, x + 0.7, d + 1.15, 0, -1, { role: 'staff', kind: 'work', col: DARK });
        }
    }
}
function machine(P, room, cu, cv, role = 'staff') {
    const w = 1.6 + P.r() * 1.6, d = 1.2 + P.r() * 1.2, h = 1.4 + P.r() * 1;
    const it = onFloor(P, room, w, d, cu, cv, 0.8);
    if (!it) return;
    const c = pick(P.r, ['#55677a', '#7a6a3f', '#5f7560', '#7a4f45', '#6a6d70']);
    it.solid(0, w, 0, d, h);
    it.box(0, w, 0, d, 0, h, c);
    it.box(w * 0.15, w * 0.85, d * 0.2, d * 0.8, h, h + 0.3, '#44464a');
    it.box(w * 0.1, w * 0.4, d, d + 0.03, h * 0.5, h * 0.85, '#7fa08a', 'lamp');
    it.stand(w * 0.25, d + 0.65, role, 'work', true);
}
function rack(P, room, cu, cv, len, axis) {
    const w = axis ? len : 1.1, d = axis ? 1.1 : len;
    const it = onFloor(P, room, w, d, cu, cv, 0.7);
    if (!it) return;
    it.solid(0, w, 0, d, 3.4);
    for (let t = 0; t < 3; t++) {
        it.box(0, w, 0, d, 1.1 * t + 0.95, 1.1 * t + 1.03, '#3f5f8a');
        for (let i = 0; i < Math.max(1, Math.round(Math.max(w, d) / 1.3)); i++) {
            const n = Math.max(1, Math.round(Math.max(w, d) / 1.3)), a = i / n, b = (i + 1) / n;
            if (P.r() < 0.8) it.box(axis ? a * w + 0.08 : 0.1, axis ? b * w - 0.08 : w - 0.1, axis ? 0.1 : a * d + 0.08, axis ? d - 0.1 : b * d - 0.08, t ? 1.1 * t + 1.03 : 0.1, 1.1 * t + 0.95, pick(P.r, ['#a8875c', '#b89a6a', '#8f7248', '#c4c0b0']));
        }
    }
    for (const x of [0, w - 0.08]) for (const z of [0, d - 0.08]) it.box(x, x + 0.08, z, z + 0.08, 0, 3.3, '#c26a2e');
}

/** The till to one side of the door, facing whoever comes in. Returns how far back it reaches. */
function till(P, room, F, c, cw) {
    const { it, L, D } = F;
    if (D < 4.2 || cw < 1.2) return 0;
    for (const x of [c + 1.3, c - 1.3 - cw, L - cw - 0.8, 0.8]) {
        if (x < 0.5 || x + cw > L - 0.5 || !take(F, room, x - 0.1, x + cw + 0.1, 1.3, 3.3)) continue;
        it.next();
        counterAt(P, it, x, 1.7, cw);
        it.stand(x + cw * 0.5, 2.85, 'staff', 'work', true);
        it.stand(x + cw * 0.5, 1.1, 'customer', 'stand', false);
        it.counter(x + cw * 0.5, 1.25, 'till');
        return 3.3;
    }
    return 0;
}
/** Tables of things for sale between the door and the shelves. */
function displays(P, room, F, back) {
    const n = clamp(Math.floor(F.L / 3.4), 1, 4), cloth = pick(P.r, ['#7f5a38', '#3f4c5c', '#6d4f45', '#4d5f4f']);
    for (let k = 0; k < n; k++) {
        const [u, v] = F.it.at((k + 0.5) * F.L / n, Math.min(F.D * 0.4, Math.max(back, 2.6) + 0.4)), rot = F.side[0] === 'u';
        const it = onFloor(P, room, 1.4, 0.8, u, v, 0.8, rot);
        if (!it) continue;
        it.solid(0, 1.4, 0, 0.8, 0.8);
        it.box(0, 1.4, 0, 0.8, 0.74, 0.8, cloth, 'wood');
        for (const [a, b] of [[0.03, 0.03], [1.31, 0.03], [0.03, 0.71], [1.31, 0.71]]) it.box(a, a + 0.06, b, b + 0.06, 0, 0.74, DARK);
        it.box(0.06, 1.34, 0.06, 0.74, 0.22, 0.25, cloth, 'wood');
        it.top(0.05, 1.35, 0.04, 0.38, 0.8, 'stock');
        it.top(0.05, 1.35, 0.42, 0.76, 0.8, 'stock');
    }
}
function shop(P, room, F, c, library) {
    const { it, L, D } = F, B = FARTHER[F.side];
    const back = till(P, room, F, c, Math.min(3, L * 0.3));
    if (library) {
        // somewhere to read at the front, the stacks behind
        const n = clamp(Math.floor((L - 2) / 4), 0, 4);
        for (let i = 0; i < n; i++) { const x = (i + 0.5) * L / n - 0.8; if (take(F, room, x - 0.1, x + 1.7, 1.3, 3.3)) { it.next(); tableAt(it, x, 1.85, 1.6, 0.9, { role: 'customer', mat: '#7f5a38' }); } }
    }
    aisles(P, room, F, Math.max(back + 0.9, Math.min(4.2, D * 0.42)), D - 1.6, library ? BOOKS : STOCK, !library);
    if (!library) displays(P, room, F, back);
    wallShelves(P, room, [B, ...PERP[F.side]], 1.9, 1.6);
    floorSpots(P, room, 3, 'customer');
}
function restaurant(P, room, F, c, pub = false) {
    const { it, L, D } = F, B = FARTHER[F.side], r = P.r, wood = pick(r, WOOD), seatCol = pick(r, ['#6f3f3f', '#3f4c5c', '#4d5f4f', '#54606e']);
    // the bar along the back: bottles on the wall, the counter, stools
    let barD = 0;
    const [a0, a1] = alongOf(room, B);
    if (D >= 6.5 && L >= 4.5) for (const bw of [clamp(L - 3.4, 2.4, pub ? 10 : 6.5), 3, 2.4]) {
        const o = bw <= a1 - a0 - 0.6 ? onWall(P, room, B, bw, 2.5, 0.5) : null;
        if (!o) continue;
        const b = o.it;
        if (!winHit(P, room, B, o.s, o.s + bw, 2)) shelfRow(P, b, 0.1, bw - 0.1, 0, 0.34, 1.9, r, BOTTLES);
        b.solid(0, bw, 1.05, 1.7, 1.15);
        b.box(0, bw, 1.08, 1.68, 0, 1.08, wood, 'wood');
        b.box(-0.04, bw + 0.04, 1.02, 1.74, 1.08, 1.13, '#2c2a28');
        b.top(0.1, bw - 0.1, 1.3, 1.68, 1.13, 'bar');
        b.box(0, bw, 1.66, 1.7, 0.18, 0.22, CHROME);
        for (let x = 0.5; x <= bw - 0.4; x += 0.75) {
            b.box(x - 0.17, x + 0.17, 1.9, 2.24, 0.72, 0.78, seatCol);
            b.box(x - 0.03, x + 0.03, 2.04, 2.1, 0.03, 0.72, CHROME); b.box(x - 0.15, x + 0.15, 1.92, 2.22, 0, 0.03, CHROME);
            b.solid(x - 0.17, x + 0.17, 1.9, 2.24, 0.78);
            b.seatTo(x, 2.07, 0.78, 'sit', 'customer', 0, -1);
        }
        b.box(bw * 0.7, bw * 0.7 + 0.35, 1.2, 1.5, 1.13, 1.38, DARK);
        b.stand(bw * 0.35, 0.68, 'staff', 'work', false);
        if (bw > 4) b.stand(bw * 0.75, 0.68, 'staff', 'work', false);
        for (let x = 0.5; x <= bw - 0.4; x += 0.75) b.counter(x, 2.3, 'order');
        barD = 2.5;
        break;
    }
    if (!barD && D >= 4.5) {
        // (too small for a bar: a counter to order at, near the back)
        const cw = Math.min(3, L * 0.5), x = clamp(c - cw / 2, 0.5, L - cw - 0.5);
        if (take(F, room, x, x + cw, D - 2.5, D - 0.6)) { it.next(); counterAt(P, it, x, D - 2, cw); it.stand(x + cw / 2, D - 0.9, 'staff', 'work', true); it.stand(x + cw / 2, D - 2.6, 'customer', 'stand', false); (P.counters || (P.counters = [])).push({ kind: 'order', y: room.y, room, g: P._g, ...(([u, v]) => ({ u, v }))(it.at(x + cw / 2, D - 2.5)), du: it.dir[0], dv: it.dir[1] }); barD = 2.6; }
    }
    const dEnd = D - barD - 0.9;
    if (pub) nightlife(P, room, F, dEnd);
    // booths down both side walls
    const booths = L >= 6.5;
    if (booths) for (const left of pub ? [P.r() < 0.5] : [true, false]) for (let d = 1.5; d + 1.9 <= dEnd; d += 1.98) {
        const x0 = left ? 0 : L - 1.25;
        if (!take(F, room, x0, x0 + 1.25, d, d + 1.9)) continue;
        it.next();
        const bench = (z, fd) => {
            it.solid(x0, x0 + 1.25, z, z + 0.5, 1.1);
            it.box(x0 + 0.02, x0 + 1.23, z, z + 0.5, 0, 0.44, seatCol);
            const b = fd > 0 ? z : z + 0.42;
            it.box(x0 + 0.02, x0 + 1.23, b, b + 0.08, 0.44, 1.1, seatCol);
            for (const sx of [0.35, 0.9]) it.seatTo(x0 + sx, z + 0.27 + fd * 0.03, 0.44, 'sit', 'customer', 0, fd);
        };
        bench(d, 1); bench(d + 1.4, -1);
        it.solid(x0 + 0.08, x0 + 1.17, d + 0.6, d + 1.3, 0.76);
        it.box(x0 + 0.08, x0 + 1.17, d + 0.6, d + 1.3, 0.71, 0.76, wood, 'wood');
        it.top(x0 + 0.12, x0 + 1.13, d + 0.64, d + 1.26, 0.76, 'table');
        it.box(x0 + 0.56, x0 + 0.68, d + 0.89, d + 1.01, 0, 0.71, DARK);
    }
    // tables between
    const xl = booths ? 2.15 : 0.7, xr = L - xl, cell = 2.3;
    const nx = Math.floor((xr - xl) / cell), nd = Math.floor((dEnd - 1.7) / cell);
    for (let j = 0; j < nd; j++) for (let i = 0; i < nx; i++) {
        const x = xl + (xr - xl - nx * cell) / 2 + i * cell + (cell - 0.9) / 2, d = 1.7 + (dEnd - 1.7 - nd * cell) / 2 + j * cell + (cell - 0.9) / 2;
        if (pub && (i + j) % 2) continue;     // (a bar has room to stand about in)
        if (!take(F, room, x - 0.5, x + 1.4, d - 0.5, d + 1.4)) continue;
        it.next();
        tableAt(it, x, d, 0.9, 0.9, { role: 'customer', mat: wood, ends: true, pedestal: true });
    }
    if (!nx && xr - xl >= 0.9) for (let d = 1.9; d + 1.8 <= dEnd; d += 2.2) {
        const x = (L - 0.75) / 2;
        if (take(F, room, x - 0.1, x + 0.85, d - 0.5, d + 1.25)) { it.next(); tableAt(it, x, d, 0.75, 0.75, { role: 'customer', mat: wood, pedestal: true }); }
    }
    floorSpots(P, room, 1, 'staff');
    if (pub) floorSpots(P, room, Math.min(10, Math.floor(L * dEnd / 14)), 'customer');
}
function serviceFloor(P, room, F, c) {
    const { it, L, D } = F, B = FARTHER[F.side];
    const cw = clamp(L * 0.6, 1.6, 5), x = clamp(c - cw / 2, 0.6, Math.max(0.6, L - cw - 0.6)), d = clamp(D * 0.55, 2.6, 6);
    if (D >= 4.5 && take(F, room, x - 0.1, x + cw + 0.1, d - 0.2, d + 1.6)) {
        it.next();
        counterAt(P, it, x, d, cw);
        if (cw > 3) { it.box(x + cw * 0.65, x + cw * 0.65 + 0.4, d + 0.15, d + 0.5, 1.04, 1.3, DARK); it.stand(x + cw * 0.72, d + 1.15, 'staff', 'work', true); it.stand(x + cw * 0.72, d - 0.6, 'customer', 'stand', false); }
        it.stand(x + cw * 0.27, d + 1.15, 'staff', 'work', true);
        it.stand(x + cw * 0.27, d - 0.6, 'customer', 'stand', false);
    }
    const near = F.side[1] === '0' ? 0.2 : 0.8, n = clamp(Math.floor(D / 2), 2, 5);
    const row = chairRow(P, room, PERP[F.side], n, near, 'customer', FABRIC[2]);
    if (row && L > 7) chairRow(P, room, [FARTHER[row.side]], n, near, 'customer', FABRIC[2]);
    wallShelves(P, room, [B], 1.9, 1.6);
    plant(P, room, PERP[F.side], near < 0.5 ? 0 : 1);
    floorSpots(P, room, 2, 'customer');
}
function church(P, room, F) {
    const { it, L, D } = F, B = FARTHER[F.side], aisle = 1.5, rows = clamp(Math.floor((D - 5.5) / 1.1), 1, 24), pw = (L - aisle - 1.2) / 2;
    const [a0, a1] = alongOf(room, B);
    const altar = onWall(P, room, B, Math.min(a1 - a0 - 1.5, 4), 1.5, 0.5);
    if (altar) {
        const a = altar.it, m = altar.w / 2;
        a.box(0, altar.w, 0, 1.5, 0, 0.3, '#6e4a2e', 'wood');
        a.solid(m - 0.5, m + 0.5, 0.2, 0.9, 1.1);
        a.box(m - 0.5, m + 0.5, 0.2, 0.9, 0.3, 1.1, '#d5cfbf');
        a.box(m - 0.05, m + 0.05, 0, 0.05, 1.3, 2.8, '#6e4a2e', 'wood'); a.box(m - 0.45, m + 0.45, 0, 0.05, 2.1, 2.2, '#6e4a2e', 'wood');
        a.stand(m, 1.3, 'staff', 'work', false);
    }
    if (pw > 0.8) for (let j = 0; j < rows; j++) for (const x of [0.6, 0.6 + pw + aisle]) {
        const z = 1.8 + j * 1.1;
        if (!take(F, room, x, x + pw, z, z + 0.7)) continue;
        it.next();
        it.solid(x, x + pw, z - 0.05, z + 0.5, 0.95);
        it.box(x, x + pw, z, z + 0.45, 0.4, 0.46, '#5a3d27', 'wood');
        it.box(x, x + pw, z - 0.05, z, 0, 0.92, '#5a3d27', 'wood');
        it.box(x, x + 0.05, z, z + 0.45, 0, 0.6, '#5a3d27', 'wood'); it.box(x + pw - 0.05, x + pw, z, z + 0.45, 0, 0.6, '#5a3d27', 'wood');
        const n = Math.min(3, Math.floor(pw / 1.2));
        for (let k = 0; k < n; k++) it.seat(x + (k + 0.5) * pw / n, z + 0.22, 0.46, 'sit', 'customer');
    }
    rug(P, it, 0.6 + pw + 0.2, 0.6 + pw + aisle - 0.2, 1, D - 2, '#6f3f3f');
}
function workshop(P, room) {
    const L = room.u1 - room.u0, D = room.v1 - room.v0;
    for (let i = 0; i < Math.min(6, Math.max(1, Math.floor(L / 7))); i++) {
        const x = room.u0 + (i + 0.5) * L / Math.max(1, Math.min(6, Math.floor(L / 7)));
        const lift = onFloor(P, room, 2.2, Math.min(4.6, D - 2.4), x, (room.v0 + room.v1) / 2, 0.75);
        if (lift) {
            lift.solid(0, 0.25, 0.3, 0.6, 2); lift.solid(1.95, 2.2, 0.3, 0.6, 2);
            lift.box(0, 0.25, 0.3, 0.6, 0, 2, '#c26a2e'); lift.box(1.95, 2.2, 0.3, 0.6, 0, 2, '#c26a2e');
            lift.stand(1.1, -0.5, 'staff', 'work', false);
        }
    }
    const blank = ranked(P, room, (s) => -s.doors - s.wins * 0.3);
    const o = wallAny(P, room, 1.8, 0.6, blank, 0.3);
    if (o) { o.it.solid(0, 1.8, 0, 0.6, 1.1); o.it.box(0, 1.8, 0, 0.58, 0, 1.05, '#a03a30'); o.it.top(0.05, 1.75, 0.05, 0.55, 1.05, 'workbench'); for (let i = 0; i < 4; i++) o.it.box(0.05, 1.75, 0.58, 0.6, 0.1 + i * 0.24, 0.3 + i * 0.24, '#7a2b24'); }
    wallShelves(P, room, blank.slice(0, 1), 1.9, 1.6);
    floorSpots(P, room, 2, 'staff');
}
function salesFloor(P, room) {
    const D0 = room.v1 - room.v0, L0 = room.u1 - room.u0, p = P.profile;
    const E = frontOf(P, room), F = frameOn(P, room, E.side), c = E.c - F.x0;
    if (p === 'retail' || p === 'library') shop(P, room, F, c, p === 'library');
    else if (p === 'restaurant') restaurant(P, room, F, c);
    else if (p === 'bar') restaurant(P, room, F, c, true);
    else if (p === 'service') serviceFloor(P, room, F, c);
    else if (p === 'church') church(P, room, F);
    else if (p === 'garage') workshop(P, room);
    else if (p === 'industrial') {
        const cols = clamp(Math.floor(L0 / 8), 1, 6), rows = clamp(Math.floor(D0 / 8), 1, 6);
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
            const x = room.u0 + (i + 0.5) * L0 / cols, z = room.v0 + (j + 0.5) * D0 / rows;
            if ((i + j) % 2) rack(P, room, x, z, clamp(L0 / cols - 2.5, 2, 6), true); else machine(P, room, x, z);
        }
        floorSpots(P, room, 4, 'staff');
    } else if (p === 'shed') {
        const blank = ranked(P, room, (s) => s.len - s.doors * 3);
        const o = wallAny(P, room, Math.min(2, L0 - 0.5), 0.55, blank);
        if (o) { o.it.solid(0, o.w, 0, 0.55, 0.92); o.it.box(0, o.w, 0, 0.53, 0, 0.88, '#7a6a52', 'wood'); o.it.box(0.1, 0.5, 0.05, 0.45, 0.88, 1.05, '#a8473d'); }
        if (D0 > 3 && L0 > 3) { wallShelves(P, room, blank.slice(1, 2), 1.7, 1.4); boxesPile(P, room); }
    } else {
        // an open office: someone at a desk by the door, chairs to wait on, then the desks
        let d0 = 0.6;
        if (F.D >= 7 && F.L >= 5) {
            const cw = Math.min(2.4, F.L * 0.35);
            for (const x of [c + 1.2, c - 1.2 - cw]) {
                if (x < 0.5 || x + cw > F.L - 0.5 || !take(F, room, x - 0.1, x + cw + 0.1, 1.2, 3.4)) continue;
                F.it.next();
                counterAt(P, F.it, x, 1.6, cw, { col: '#6e6a62' });
                chair(F.it, x + cw / 2, 2.75, 0, -1, { role: 'staff', kind: 'work', col: DARK });
                F.it.stand(x + cw / 2, 1.05, 'customer', 'stand', false);
                d0 = 4;
                break;
            }
            if (d0 > 1) chairRow(P, room, PERP[F.side], 3, F.side[1] === '0' ? 0.1 : 0.9, 'customer', FABRIC[0]);
        }
        deskRows(P, room, F, d0);
        plant(P, room);
        floorSpots(P, room, 2, 'staff');
    }
}
function backRoom(P, room) {
    const blank = ranked(P, room, (s) => s.len * 0.2 - s.doors - s.wins * 0.5);
    if (P.profile === 'restaurant' || P.profile === 'bar') {
        // the kitchen: the line along one wall, a steel table to prep on, shelves
        const info = sideInfo(P, room), s = blank[0];
        kitchenRun(P, room, s, clamp(info[s].len - 1.5, 2, 6), 0.5, { cab: STEEL, top: '#a9adb0', role: 'staff' });
        const t = onFloor(P, room, 1.8, 0.8, (room.u0 + room.u1) / 2, (room.v0 + room.v1) / 2, 0.8, room.v1 - room.v0 > room.u1 - room.u0);
        if (t) { t.solid(0, 1.8, 0, 0.8, 0.92); t.box(0, 1.8, 0, 0.8, 0.86, 0.9, '#a9adb0'); t.box(0.05, 1.75, 0.05, 0.75, 0.2, 0.23, STEEL); for (const [a, b] of [[0.03, 0.03], [1.71, 0.03], [0.03, 0.71], [1.71, 0.71]]) t.box(a, a + 0.06, b, b + 0.06, 0, 0.86, STEEL); t.stand(0.9, -0.5, 'staff', 'work', false); }
        wallShelves(P, room, blank.slice(1, 2), 1.9, 1.6);
        floorSpots(P, room, 1, 'staff');
        return;
    }
    wallShelves(P, room, blank.slice(0, 2), 1.9, 1.6);
    boxesPile(P, room, blank.slice(2));
    if ((room.u1 - room.u0) * (room.v1 - room.v0) > 30) wallTable(P, room, blank.slice(2), 0.5, 'staff');
    floorSpots(P, room, 2, 'staff');
}

/** What each kind of room gets. */
function fill(P, room) {
    const A = (room.u1 - room.u0) * (room.v1 - room.v0);
    switch (room.kind) {
        case 'living': living(P, room); break;
        case 'kitchen': kitchen(P, room); break;
        case 'dining': dining(P, room); break;
        case 'bedroom': bedroom(P, room); break;
        case 'bath': bath(P, room); break;
        case 'laundry': laundry(P, room); break;
        case 'garage': homeGarage(P, room); break;
        case 'den': den(P, room); break;
        case 'study': den(P, room, true); break;
        case 'closet': closet(P, room); break;
        case 'floor': salesFloor(P, room); break;
        case 'back': backRoom(P, room); break;
        case 'office': office(P, room); break;
        case 'workfloor': deskRows(P, room, frameOn(P, room, mainDoorSide(P, room) || 'v0')); floorSpots(P, room, 3, 'staff'); break;
        case 'meeting': meeting(P, room); break;
        case 'classroom': classroom(P, room); break;
        case 'exam': exam(P, room); break;
        case 'lobby': lobby(P, room); break;
        case 'reception': reception(P, room); break;
        case 'hall': {
            // a runner down a house's hall; people pass in a corridor
            const L = room.u1 - room.u0, D = room.v1 - room.v0;
            if (P.profile === 'house' && Math.max(L, D) > 3 && Math.min(L, D) >= 1.2) { const it = item(P, room, 'free', room.u0, room.v0), inU = L > D; rug(P, it, inU ? 0.6 : L / 2 - 0.35, inU ? L - 0.6 : L / 2 + 0.35, inU ? D / 2 - 0.35 : 0.6, inU ? D / 2 + 0.35 : D - 0.6, FABRIC[(P.seed || 0) % FABRIC.length]); }
            if (A > 8) floorSpots(P, room, Math.min(4, Math.ceil(A / 12)), 'any');
            break;
        }
        case 'store': wallShelves(P, room, ranked(P, room, (s) => s.len * 0.2 - s.doors - s.wins * 0.5).slice(0, 2), 1.9, 1.6); boxesPile(P, room); break;
        default: break;
    }
}

/** What a bar has that a restaurant doesn't: a dance floor lit from under, a pool table, darts, a jukebox, neon on the walls. */
function nightlife(P, room, F, dEnd) {
    const { it, L } = F, r = P.r, glow = ['#e0457a', '#3fa9d8', '#e8b23a', '#6fce6a', '#a45fd6'];
    // the dance floor, in the open middle
    const n = clamp(Math.floor((Math.min(L - 2.4, dEnd - 1.9)) / 0.8), 0, 6), w = n * 0.8;
    let danced = false;
    if (n >= 3) for (const x0 of [(L - w) / 2, L - w - 1.0, 1.0]) {
        const d0 = clamp((dEnd - w) / 2 + 0.6, 1.5, Math.max(1.5, dEnd - w));
        if (!take(F, room, x0, x0 + w, d0, d0 + w)) continue;
        it.next();
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) it.box(x0 + i * 0.8 + 0.015, x0 + (i + 1) * 0.8 - 0.015, d0 + j * 0.8 + 0.015, d0 + (j + 1) * 0.8 - 0.015, 0, 0.018, glow[(i * 2 + j * 3 + (P.seed % 5)) % 5], 'lamp');
        for (let k = 0; k < n * 2; k++) { const [u, v] = it.at(x0 + 0.4 + r() * (w - 0.8), d0 + 0.4 + r() * (w - 0.8)), a = r() * 6.28; P.spots.push({ u, v, y: room.y, kind: 'dance', role: 'customer', room, du: Math.sin(a), dv: Math.cos(a) }); }
        danced = true;
        break;
    }
    // a pool table under its lamp
    const area = L * dEnd;
    if (area > (danced ? 60 : 26)) for (const [fx, fd] of [[0.24, 0.7], [0.76, 0.7], [0.24, 0.35], [0.76, 0.35], [0.5, 0.5]]) {
        const [u, v] = it.at(L * fx, 1.2 + (dEnd - 1.2) * fd), t = onFloor(P, room, 2.2, 1.2, u, v, 1.0);
        if (!t) continue;
        t.solid(0, 2.2, 0, 1.2, 0.86);
        t.box(0, 2.2, 0, 1.2, 0.62, 0.84, '#5a3a22', 'wood');
        t.box(0.1, 2.1, 0.1, 1.1, 0.84, 0.845, '#1f6b46');
        for (const [a, b, c2, d2] of [[0, 2.2, 0, 0.1], [0, 2.2, 1.1, 1.2], [0, 0.1, 0.1, 1.1], [2.1, 2.2, 0.1, 1.1]]) t.box(a, b, c2, d2, 0.84, 0.89, '#6e4a2e', 'wood');
        for (const [a, b] of [[0.15, 0.15], [1.95, 0.15], [0.15, 0.95], [1.95, 0.95]]) t.box(a, a + 0.1, b, b + 0.1, 0, 0.62, '#4a2f1b', 'wood');
        const cols = ['#f4f1e6', '#d13b2e', '#2b4fa3', '#e8b23a', '#6a2f7a', '#1c1c1c', '#c86a1e'];
        for (let k = 0; k < 7; k++) { const x = 0.35 + r() * 1.5, d = 0.25 + r() * 0.7; t.box(x, x + 0.05, d, d + 0.05, 0.845, 0.895, cols[k]); }
        t.box(0.6, 1.6, 0.4, 0.8, 1.95, 2.1, '#1f5a3e'); t.box(0.64, 1.56, 0.44, 0.76, 1.93, 1.95, '#ffedb5', 'lamp');
        t.stand(0.5, -0.45, 'customer', 'pool', false); t.stand(1.7, 1.65, 'customer', 'pool', true);
        break;
    }
    // darts on a wall, somebody at the line
    const walls = [...PERP[F.side], FARTHER[F.side]];
    for (const s of walls) {
        const o = onWall(P, room, s, 0.9, 2.5, 0.75, { h: 2 });
        if (!o) continue;
        const q = o.it;
        q.box(0.15, 0.75, 0, 0.04, 1.35, 1.95, '#2a2420'); q.box(0.24, 0.66, 0.04, 0.06, 1.44, 1.86, '#d8cba8'); q.box(0.3, 0.6, 0.06, 0.066, 1.5, 1.8, '#b3312c'); q.box(0.36, 0.54, 0.066, 0.072, 1.56, 1.74, '#1f6b46'); q.box(0.43, 0.47, 0.072, 0.078, 1.63, 1.67, '#d13b2e');
        q.box(0.1, 0.8, 2.3, 2.36, 0, 0.012, '#d8d4c8');
        q.stand(0.45, 2.42, 'customer', 'darts', true);
        break;
    }
    // the jukebox
    for (const s of walls) {
        const o = onWall(P, room, s, 0.85, 0.55, 0.3, { h: 1.5 });
        if (!o) continue;
        const q = o.it;
        q.solid(0, 0.85, 0, 0.5, 1.5);
        q.box(0, 0.85, 0, 0.48, 0, 1.45, '#4a2430'); q.box(0.08, 0.77, 0.48, 0.5, 0.15, 0.62, '#c9a95c');
        for (const [a, b] of [[0.02, 0.08], [0.77, 0.83]]) q.box(a, b, 0.48, 0.51, 0.1, 1.38, '#e8b23a', 'lamp');
        q.box(0.02, 0.83, 0.48, 0.51, 1.38, 1.44, '#e0457a', 'lamp'); q.box(0.14, 0.71, 0.48, 0.505, 0.74, 1.26, '#5fb7d8', 'lamp');
        for (let k = 0; k < 4; k++) q.box(0.18, 0.67, 0.505, 0.51, 0.8 + k * 0.11, 0.86 + k * 0.11, '#f3ecd8', 'lamp');
        q.counter(0.42, 1.05, 'jukebox');
        break;
    }
    // neon
    for (const s of walls) for (const f of [0.18, 0.5, 0.86]) {
        const [a0, a1] = alongOf(room, s), x = a0 + (a1 - a0) * f - 0.45;
        if (x < a0 + 0.2 || x + 0.9 > a1 - 0.2 || winHit(P, room, s, x, x + 0.9, 2.4) || r() < 0.35) continue;
        const q = item(P, room, s, x), c1 = pick(r, glow), c2 = pick(r, glow), y = 2.05;
        for (const [a, b, p, t] of [[0, 0.9, 0, 0.025], [0, 0.9, 0.42, 0.445], [0, 0.025, 0, 0.445], [0.875, 0.9, 0, 0.445]]) q.box(a, b, 0.02, 0.04, y + p, y + t, c1, 'lamp');
        // (a glass on its side of the frame, a zigzag beside it)
        q.box(0.13, 0.16, 0.02, 0.04, y + 0.1, y + 0.34, c2, 'lamp'); q.box(0.31, 0.34, 0.02, 0.04, y + 0.1, y + 0.34, c2, 'lamp'); q.box(0.13, 0.34, 0.02, 0.04, y + 0.08, y + 0.105, c2, 'lamp'); q.box(0.15, 0.32, 0.02, 0.04, y + 0.28, y + 0.3, c2, 'lamp');
        for (let k = 0; k < 4; k++) q.box(0.46 + k * 0.09, 0.52 + k * 0.09, 0.02, 0.04, y + (k % 2 ? 0.12 : 0.26), y + (k % 2 ? 0.15 : 0.29), c2, 'lamp');
    }
}

/** Can a 0.8 m wide body walk between every door of this room? */
function settled(P, room) {
    const pts = [];
    const E = INT.WALL + INT.R;
    for (const d of P.doors) {
        if (d.a !== room && d.b !== room) continue;
        const c = (d.c0 + d.c1) / 2, mid = d.wall === 'u' ? (room.u0 + room.u1) / 2 : (room.v0 + room.v1) / 2, n = mid > d.at ? 1 : -1;
        pts.push(d.wall === 'u' ? [d.at + n * (E + 0.1), c] : [c, d.at + n * (E + 0.1)]);
    }
    for (const o of P.portals) if (o.room === room) pts.push(o.nu ? [o.at - o.nu * (E + 0.1), o.c] : [o.c, o.at - o.nv * (E + 0.1)]);
    if (pts.length < 2) return true;
    const cols = P.cols.filter((k) => k.room === room);
    const u0 = room.u0 + E, v0 = room.v0 + E, S = Math.max(0.15, Math.max(room.u1 - room.u0, room.v1 - room.v0) / 200);
    const W = Math.max(1, Math.ceil((room.u1 - E - u0) / S)), H = Math.max(1, Math.ceil((room.v1 - E - v0) / S));
    const pass = new Uint8Array(W * H).fill(1);
    for (const k of cols) {
        const i0 = Math.max(0, Math.floor((k.u0 - INT.R - u0) / S)), i1 = Math.min(W - 1, Math.ceil((k.u1 + INT.R - u0) / S));
        const j0 = Math.max(0, Math.floor((k.v0 - INT.R - v0) / S)), j1 = Math.min(H - 1, Math.ceil((k.v1 + INT.R - v0) / S));
        for (let j = j0; j <= j1; j++) pass.fill(0, j * W + i0, j * W + i1 + 1);
    }
    const start = (q) => {
        const i0 = clamp(Math.floor((q[0] - u0) / S), 0, W - 1), j0 = clamp(Math.floor((q[1] - v0) / S), 0, H - 1);
        for (let d = 0; d < 4; d++) for (let j = Math.max(0, j0 - d); j <= Math.min(H - 1, j0 + d); j++) for (let i = Math.max(0, i0 - d); i <= Math.min(W - 1, i0 + d); i++) if (pass[j * W + i]) return j * W + i;
        return -1;
    };
    const a = start(pts[0]);
    if (a < 0) return false;
    const seen = new Uint8Array(W * H), q = [a];
    seen[a] = 1;
    for (let h = 0; h < q.length; h++) {
        const c = q[h], i = c % W;
        for (const n of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) if (n >= 0 && n < W * H && pass[n] && !seen[n]) { seen[n] = 1; q.push(n); }
    }
    return pts.every((o) => { const c = start(o); return c >= 0 && seen[c]; });
}

/** Furnishes a room, then takes back the newest pieces until all its doors can be walked between. */
export function furnish(P, room) {
    fill(P, room);
    while (!settled(P, room)) {
        const mine = P.cols.filter((k) => k.room === room);
        if (!mine.length) break;
        const g = Math.max(...mine.map((k) => k.g));
        P.cols = P.cols.filter((k) => k.g !== g);
        P.boxes = P.boxes.filter((k) => k.g !== g);
        P.spots = P.spots.filter((k) => k.g !== g);
        if (P.tops) P.tops = P.tops.filter((k) => k.g !== g);
        if (P.counters) P.counters = P.counters.filter((k) => k.g !== g);
    }
    P.spots = P.spots.filter((k) => k.room !== room || k.seatH || !P.blocked(k.u, k.v, k.y, 0.3));
}
