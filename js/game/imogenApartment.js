import { Plan, INT, FIXED_FLATS } from './interiorPlan.js';
import { furnish } from './interiorFurnish.js';

/*
 * Imogen's apartment: 103 at The Edge (OSM 191041596, the east end of the ground floor's north row), laid out after
 * the leasing office's Matterport tour of their model unit (my.matterport.com/show/?m=efnvHkRUDNC: a 4 bed / 2 bath,
 * 51'4" across), mirrored, as it's on the other side of the building. Only the shell and the fittings: rooms, doors,
 * windows, the patio door, the kitchen (fridge, range with the microwave over it, sink and dishwasher in the
 * peninsula, cupboards), both bathrooms, the washer and dryer closet, closets, ceiling fans and the track light. No
 * loose furniture.
 *
 * The tour's plan, corridor side up, metres from its top left (x across, y in from the corridor), as traced:
 *   bedroom 1 | bath 1 | foyer (front door) | laundry over linen | bath 2 | bedroom 2      (y 0 .. 3.47, closets on the corridor wall)
 *   ------------------------------- hall (y 2.25 .. 3.47) ---------------------------------
 *   bedroom 3 (+ closet) | living (patio door, sticks out) | galley kitchen + peninsula | bedroom 4 (+ closet)
 * Mirroring it with the corridor kept on the same side puts the tour's left at the flat's west end: u = a0 + x.
 */

// (its slot in the corridor: interiorPlan.js FIXED_FLATS)
export const IMOGEN_FLAT = FIXED_FLATS['191041596'].find((k) => k.id === 'imogen');

/** Flats built by hand, by FIXED_FLATS id. */
export const FLAT_BUILDERS = { imogen: (hallPlan, portal) => buildImogenUnit(hallPlan, portal) };

const COL = {
    wall: '#cfc8ba', ceil: '#e2ded5', accent: '#c4652f',
    wood: '#7a4f30', carpetLiving: '#b9a596', carpetBed: '#b49c92', tile: '#a59f94',
    cab: '#e9e6df', top: '#8d867b', steel: '#9a9ea2', white: '#ecebe6', black: '#1c1d1f', chrome: '#b3b7ba', fan: '#5a4634'
};

/** The flat behind the corridor door `portal` (its `unit.rc` is the slot the corridor plan gave it). */
export function buildImogenUnit(hallPlan, portal) {
    const { rc, f, label } = portal.unit;
    const P = new Plan(hallPlan.b, hallPlan.frame, hallPlan.poly, hallPlan.seed * 31 + label, { H: hallPlan.H, profile: 'apartment', party: hallPlan.party });
    P.paint = COL.wall;
    const [U0, , , V1] = rc;                       // the west end, and the corridor wall
    const a0 = U0, vc = V1;
    const y0 = f * P.H;
    const hy = (y) => vc - y;                      // top row: straight in from the corridor
    const vOut = rc[2];                            // the outside wall
    const lo = (y) => vc - 3.47 - (y - 3.47) * ((vc - 3.47 - vOut) / (6.56 - 3.47));   // bottom row, stretched to the wall
    const R = (kind, x0, x1, v0, v1, o = {}) => P.room(kind, f, a0 + x0, a0 + x1, v0, v1, { ceil: COL.ceil, ...o });
    const wood = { floor: 'wood', floorCol: COL.wood }, bed = { floor: 'carpet', floorCol: COL.carpetBed }, tile = { floor: 'tile', floorCol: COL.tile };

    // ---- the rooms
    const br1 = R('bedroom', 0, 3.36, hy(3.47), hy(0.95), bed);
    const cl1 = R('closet', 0, 2.3, hy(0.95), hy(0), { ...bed, noWin: true });
    const bath1 = R('bath', 3.43, 6.14, hy(2.2), hy(0), { ...tile, noWin: true });
    const foyer = R('vest', 6.36, 7.75, hy(2.25), hy(0), { ...wood, noWin: true });
    const laundry = R('laundry', 7.82, 9.29, hy(1.3), hy(0), { ...wood, noWin: true });
    const linen = R('closet', 7.82, 9.29, hy(2.25), hy(1.3), { ...wood, noWin: true });
    const bath2 = R('bath', 9.37, 12.07, hy(2.2), hy(0), { ...tile, noWin: true });
    const br2 = R('bedroom', 12.3, 15.65, hy(3.47), hy(0.95), bed);
    const cl2 = R('closet', 13.35, 15.65, hy(0.95), hy(0), { ...bed, noWin: true });
    const hall = R('hall', 3.36, 12.3, hy(3.47), hy(2.25), { ...wood, noWin: true });
    // (the living room runs out into the building's bump, where the patio is: its west wall is the bump's, so nothing of
    // it sticks out of the building; with no bump it stops at the outside wall like the bedrooms)
    const bumpU = hallPlan.poly.filter(([u, v]) => v < vOut - 1 && u > a0 + 3 && u < a0 + 9).map(([u]) => u);
    const lx0 = bumpU.length ? Math.max(4.5, Math.min(...bumpU) - a0 + 0.05) : 4.5;
    const bump = bumpU.length ? Math.max(vOut - 1.7, polyMinV(hallPlan.poly, a0 + lx0, a0 + 8.6) + 0.15) : lo(6.56);
    const cl3 = R('closet', 0, 0.95, lo(6.56), lo(3.47), { ...bed, noWin: true });
    const br3 = R('bedroom', 0.95, lx0, lo(6.56), lo(3.47), bed);
    const living = R('living', lx0, 8.6, bump, lo(3.47), { floor: 'carpet', floorCol: COL.carpetLiving, noWin: true });
    const kitchen = R('kitchen', 8.6, 11.1, lo(6.56), lo(3.47), { ...wood, noWin: true });
    const br4 = R('bedroom', 11.1, 14.5, lo(6.56), lo(3.47), bed);
    const cl4 = R('closet', 14.5, 15.65, lo(6.56), lo(3.47), { ...bed, noWin: true });

    // ---- doors: hinged ones to the bedrooms, baths and closets; open archways between the living spaces
    const D = (a, b, x, w) => P.door(a, b, { at: x, w });
    const c = (x) => a0 + x;
    D(foyer, hall, c(7.05), 1.15);
    P.door(hall, living, { at: (living.u0 + living.u1) / 2, w: living.u1 - living.u0 - 0.4 });
    D(hall, kitchen, c(9.9), 1.0);
    P.door(living, kitchen, { at: (kitchen.v0 + kitchen.v1) / 2, w: 2.4 });
    D(hall, bath1, c(5.2), 0.95);
    D(hall, bath2, c(10.15), 0.95);
    D(hall, linen, c(8.55), 0.95);
    P.door(foyer, laundry, { at: (laundry.v0 + laundry.v1) / 2, w: 1.0 });
    P.door(hall, br1, { at: (hall.v0 + hall.v1) / 2, w: 0.9 });
    P.door(hall, br2, { at: (hall.v0 + hall.v1) / 2, w: 0.9 });
    D(hall, br3, c(3.93), 0.9);
    D(hall, br4, c(11.7), 0.95);
    D(br1, cl1, c(1.15), 1.2);
    D(br2, cl2, c(14.5), 1.2);
    P.door(br3, cl3, { at: (br3.v0 + br3.v1) / 2, w: 1.2 });
    P.door(br4, cl4, { at: (br4.v0 + br4.v1) / 2, w: 1.2 });

    // ---- windows: the bedrooms' outside walls (found), the end bedroom's east wall, the patio door and its window
    P._windows();
    const win = (room, side, s0, s1, ya, yb) => {
        const at = side === 'u0' ? room.u0 : side === 'u1' ? room.u1 : side === 'v0' ? room.v0 : room.v1;
        const nu = side === 'u0' ? -1 : side === 'u1' ? 1 : 0, nv = side === 'v0' ? -1 : side === 'v1' ? 1 : 0;
        P.windows.push({ room, side, at, c0: s0, c1: s1, y0: room.y + ya, y1: room.y + yb, nu, nv });
    };
    if (!P.windows.some((w) => w.room === br2)) win(br2, 'u1', (br2.v0 + br2.v1) / 2 - 0.6, (br2.v0 + br2.v1) / 2 + 0.6, 0.85, 2.1);
    win(living, 'v0', living.u0 + 0.45, living.u0 + 2.25, 0.02, 2.1);          // the sliding patio door
    win(living, 'v0', Math.max(living.u0 + 2.45, living.u1 - 1.3), living.u1 - 0.3, 0.85, 2.1);

    // ---- the way back out to the corridor
    const side = 'v1', at = foyer.v1, cc = c(IMOGEN_FLAT.door);
    P._zone(foyer, { wall: 'v', at, c0: cc - 0.55, c1: cc + 0.55 });
    P.portals.push({ room: foyer, side, at, c: cc, nu: 0, nv: 1, y: y0, out: true, toHall: true, text: 'Go out to the corridor' });
    P.entry = P.spotAt({ nu: 0, nv: 1, at, c: cc }, y0);

    // ---- fittings
    fitKitchen(P, kitchen, living);
    for (const r of [bath1, bath2, laundry, linen, cl1, cl2, cl3, cl4]) furnish(P, r);
    for (const r of [br1, br2, br3, br4, living]) ceilingFan(P, r);
    trackLight(P, kitchen);
    accentWall(P, living);

    P._lamps();
    P._walls();
    P._leaves();
    P.label = label;
    P.owner = 'Imogen';
    return P;
}

/** The least v of the building's outline between u0 and u1 (how far out the bump goes). */
function polyMinV(poly, u0, u1) {
    let m = Infinity;
    for (let i = 0; i < poly.length; i++) {
        const [au, av] = poly[i], [bu, bv] = poly[(i + 1) % poly.length];
        if (Math.max(au, bu) < u0 || Math.min(au, bu) > u1) continue;
        m = Math.min(m, av, bv);
    }
    return m;
}

// Pieces in the flat's own coordinates (u, v, height above the floor).
function piece(P, room, u0, u1, v0, v1, y0, y1, col, mat = 'plain') {
    P.boxes.push({ u0, u1, v0, v1, y0: room.y + y0, y1: room.y + y1, col, mat, g: P._g });
}
function solid(P, room, u0, u1, v0, v1, y1) {
    P.cols.push({ u0, u1, v0, v1, y0: room.y, y1: room.y + y1, g: P._g, room });
    room.occ.push({ u0, u1, v0, v1 });
}
const group = (P) => { P._g = (P._g || 0) + 1; };

/**
 * The galley: the peninsula along the living room side (sink, dishwasher, the bar on the living room side), the
 * counter run down the far wall with the range and the microwave over it, the fridge at the hall end, cupboards.
 */
function fitKitchen(P, k, living) {
    const W = INT.WALL;
    const v0 = k.v0 + W, v1 = k.v1 - W;
    // the peninsula: from the outside wall towards the hall, leaving the way in from the hall
    group(P);
    const pu0 = k.u0 + W, pu1 = pu0 + 0.64, pv0 = v0, pv1 = v1 - 0.95;
    solid(P, k, pu0 - 0.32, pu1, pv0, pv1, 1.05);
    piece(P, k, pu0, pu1, pv0, pv1, 0, 0.1, COL.black);
    piece(P, k, pu0, pu1, pv0, pv1, 0.1, 0.88, COL.cab);
    piece(P, k, pu0 - 0.3, pu1, pv0, pv1, 0.88, 0.92, COL.top);                 // (overhangs the living room side: the bar)
    piece(P, k, pu0 - 0.3, pu0 - 0.26, pv0, pv1, 0.92, 1.06, COL.top);          // the raised bar edge
    for (let v = pv0 + 0.6; v < pv1 - 0.3; v += 0.6) piece(P, k, pu1, pu1 + 0.005, v - 0.006, v + 0.006, 0.14, 0.84, COL.black);
    // the sink in it, the dishwasher beside it
    const sv = (pv0 + pv1) / 2 - 0.3;
    piece(P, k, pu0 + 0.08, pu0 + 0.52, sv, sv + 0.6, 0.905, 0.925, COL.chrome);
    piece(P, k, pu0 + 0.12, pu0 + 0.48, sv + 0.04, sv + 0.56, 0.925, 0.928, '#6f7377');
    piece(P, k, pu0 + 0.05, pu0 + 0.1, sv + 0.27, sv + 0.33, 0.92, 1.18, COL.chrome);
    piece(P, k, pu1 - 0.005, pu1 + 0.01, sv + 0.62, sv + 1.22, 0.1, 0.86, COL.white);
    piece(P, k, pu1 + 0.01, pu1 + 0.025, sv + 0.7, sv + 1.14, 0.78, 0.81, COL.chrome);
    // the far wall's counter run, the range and the microwave over it
    group(P);
    const ru1 = k.u1 - W, ru0 = ru1 - 0.62, fridgeV0 = v1 - 0.92, run1 = fridgeV0 - 0.02;
    solid(P, k, ru0, ru1, v0, run1, 0.95);
    piece(P, k, ru0 + 0.04, ru1, v0, run1, 0, 0.1, COL.black);
    piece(P, k, ru0, ru1, v0, run1, 0.1, 0.88, COL.cab);
    piece(P, k, ru0 - 0.03, ru1, v0, run1, 0.88, 0.92, COL.top);
    for (let v = v0 + 0.6; v < run1 - 0.3; v += 0.6) piece(P, k, ru0 - 0.005, ru0, v - 0.006, v + 0.006, 0.14, 0.84, COL.black);
    const rg = (v0 + run1) / 2 - 0.38;
    piece(P, k, ru0 - 0.01, ru1, rg, rg + 0.76, 0, 0.93, COL.white);
    for (const a of [0.18, 0.44]) for (const b of [0.2, 0.56]) piece(P, k, ru0 + a - 0.08, ru0 + a + 0.08, rg + b - 0.08, rg + b + 0.08, 0.93, 0.94, COL.black);
    piece(P, k, ru0 - 0.02, ru0 - 0.01, rg + 0.07, rg + 0.69, 0.2, 0.72, COL.black);
    piece(P, k, ru0 - 0.05, ru0 - 0.02, rg + 0.1, rg + 0.66, 0.76, 0.79, COL.chrome);
    piece(P, k, ru1 - 0.4, ru1, rg, rg + 0.76, 1.5, 1.92, COL.steel);              // over-the-range microwave
    piece(P, k, ru1 - 0.41, ru1 - 0.4, rg + 0.05, rg + 0.5, 1.56, 1.86, COL.black);
    // wall cupboards either side of the microwave
    const upper = (a, b) => { if (b - a < 0.3) return; piece(P, k, ru1 - 0.33, ru1, a, b, 1.45, 2.15, COL.cab); for (let v = a + 0.45; v < b - 0.2; v += 0.45) piece(P, k, ru1 - 0.335, ru1 - 0.33, v - 0.005, v + 0.005, 1.5, 2.1, COL.black); };
    upper(v0, rg);
    upper(rg + 0.76, fridgeV0);
    // the fridge (white, freezer on top) at the hall end
    group(P);
    solid(P, k, ru1 - 0.74, ru1, fridgeV0, v1, 1.8);
    piece(P, k, ru1 - 0.72, ru1, fridgeV0 + 0.03, v1 - 0.03, 0, 1.76, COL.white);
    piece(P, k, ru1 - 0.725, ru1 - 0.72, fridgeV0 + 0.03, v1 - 0.03, 1.2, 1.22, COL.black);
    piece(P, k, ru1 - 0.75, ru1 - 0.725, fridgeV0 + 0.08, fridgeV0 + 0.11, 0.45, 1.1, '#cfcfca');
    piece(P, k, ru1 - 0.75, ru1 - 0.725, fridgeV0 + 0.08, fridgeV0 + 0.11, 1.3, 1.6, '#cfcfca');
    piece(P, k, ru1 - 0.33, ru1, fridgeV0, v1, 1.85, 2.15, COL.cab);
    // somewhere to stand and cook
    P.spots.push({ u: ru0 - 0.45, v: rg + 0.38, y: k.y, kind: 'work', role: 'resident', room: k, g: P._g, du: 1, dv: 0 });
}

/** A ceiling fan with a light in the middle of the room. */
function ceilingFan(P, r) {
    group(P);
    const cu = (r.u0 + r.u1) / 2, cv = (r.v0 + r.v1) / 2, top = r.h, y = top - 0.32;
    piece(P, r, cu - 0.03, cu + 0.03, cv - 0.03, cv + 0.03, y + 0.06, top, COL.black);
    piece(P, r, cu - 0.11, cu + 0.11, cv - 0.11, cv + 0.11, y - 0.04, y + 0.08, '#2c2a28');
    piece(P, r, cu - 0.08, cu + 0.08, cv - 0.08, cv + 0.08, y - 0.13, y - 0.04, '#e8e2cf', 'lamp');
    for (const [du, dv] of [[1, 0.12], [-1, -0.12], [0.12, -1], [-0.12, 1]]) {
        const L = 0.62, w = 0.07;
        const u0 = cu + Math.min(0, du * L) - (Math.abs(du) < 0.5 ? w : 0), u1 = cu + Math.max(0, du * L) + (Math.abs(du) < 0.5 ? w : 0);
        const v0 = cv + Math.min(0, dv * L) - (Math.abs(dv) < 0.5 ? w : 0), v1 = cv + Math.max(0, dv * L) + (Math.abs(dv) < 0.5 ? w : 0);
        piece(P, r, u0, u1, v0, v1, y, y + 0.015, COL.fan, 'wood');
    }
}

/** The four-head track light over the kitchen's way in (it's in the tour). */
function trackLight(P, k) {
    group(P);
    const u = k.u0 + 0.9, top = k.h, v0 = k.v1 - 2.4, v1 = k.v1 - 0.7;
    piece(P, k, u - 0.02, u + 0.02, v0, v1, top - 0.05, top, COL.black);
    for (let i = 0; i < 4; i++) {
        const v = v0 + 0.2 + i * (v1 - v0 - 0.4) / 3;
        piece(P, k, u - 0.006, u + 0.006, v - 0.006, v + 0.006, top - 0.18, top - 0.05, COL.black);
        piece(P, k, u - 0.05, u + 0.05, v - 0.05, v + 0.05, top - 0.3, top - 0.18, '#d8d8d4', 'lamp');
    }
}

/** The burnt orange wall the TV's on. */
function accentWall(P, r) {
    group(P);
    const u = r.u0 + INT.WALL;
    piece(P, r, u, u + 0.012, r.v0 + INT.WALL, r.v1 - INT.WALL - 0.02, 0, r.h, COL.accent);
}
