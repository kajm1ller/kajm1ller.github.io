/**
 * js/game/realBuildings.js
 *
 * Draws Bowling Green's buildings from real data instead of the OSM2World export's generic boxes.
 * data/buildings.json (baked by tools/buildBuildingAttrs.py) has every OSM footprint with its real height
 * (Overture Maps / OSM), floors, roof shape, wall and roof colours and materials, and use. Each building
 * becomes extruded walls (a window texture per floor and bay, a shop front on the ground floor of shops) and
 * a roof (gabled / hipped / pyramidal on near-rectangular footprints, otherwise flat). data/buildingLooks.json
 * holds hand corrections read off Mapillary street photos (colour, floors, roof, storefront, per OSM id).
 * Everything is merged into one mesh per 250 m cell and material. carve() takes the old buildings out of the
 * map's tile meshes (colliders stay as they were).
 */
import * as THREE from 'three';
import { WET } from './wetGround.js';
import { logoFor, drawLogo } from './signLogos.js';
import { MODELS } from './buildingModels.js';
import { interiorProfile } from './interiorPlan.js';
const IDENTITY = new THREE.Matrix4();

/** How far past the fog distance something can still show: 1 with game.html's range fog, 1.75 with three.js's depth fog. */
const fogSpread = () => (globalThis.__RANGE_FOG__ === false ? 1.75 : 1);

export const RB_CONFIG = {
    CELL: 600,              // m: merge cell (bigger cells = far fewer draw calls for the same triangles; was 250)
    SHOW_DIST: 1600,        // m: cells further than this aren't drawn
    BASE_Y: -0.2,           // walls start a little below ground so slopes never show a gap
    FLOOR_H: 3.2,
    OVERHANG: 0.3,          // m: roof eaves
    NIGHT_LIGHT: 0.55,      // emissive window strength at full night
    CARVE_MARGIN: 0.5       // m: old wall / roof triangles this close to a footprint go with it
};

const HOUSE = new Set(['house', 'residential', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'farm', 'cabin', 'static_caravan']);
const APART = new Set(['apartments', 'dormitory', 'hotel', 'fraternity', 'sorority']);
const SMALL = new Set(['garage', 'garages', 'shed', 'carport', 'roof', 'hut', 'barn', 'greenhouse', 'service', 'stable', 'cowshed', 'sty', 'container', 'kiosk']);
const FACTORY = new Set(['industrial', 'warehouse', 'factory', 'manufacture', 'hangar', 'storage_tank', 'silo']);
const CIVIC = new Set(['church', 'chapel', 'cathedral', 'school', 'university', 'college', 'public', 'civic', 'government', 'hospital', 'kindergarten', 'train_station', 'synagogue', 'mosque']);

const PALETTE = {
    siding: [0xe8e4d8, 0xd9d2c0, 0xc9d3d8, 0xb8c4b0, 0xd8c8a8, 0xf0efe8, 0x9aa4ad, 0xc4b59a, 0xa9b8c4],
    brick: [0xa5503a, 0x93442f, 0xb8684a, 0x8a3f33, 0xc09070, 0x9c5a45, 0xb07a55],
    concrete: [0xb5b5b0, 0xa8a8a4, 0xc2beb4, 0xd0cbbd],
    glass: [0x7f9bb0, 0x6c8aa0, 0x93a8b5],
    metal: [0xb9bec2, 0x9fa6ab, 0xc8c2b4]
};
const ROOFS = [0x4a4d52, 0x5a5550, 0x3f4247, 0x6b625a, 0x57595c];
const FLAT_ROOF = [0x55575a, 0x6a6a68, 0x4c4e50];

// wall style -> { bay: metres per window bay, floors have a window? }
const STYLES = {
    brick: { bay: 3.6 }, siding: { bay: 4.2 }, concrete: { bay: 4.2 }, glass: { bay: 3 }, metal: { bay: 6 }, blank: { bay: 6 }, store: { bay: 4.5 },
    // plain walls (no windows) for hand-modelled fronts, where the windows are real geometry
    brick_p: { bay: 3.6 }, siding_p: { bay: 4.2 }, concrete_p: { bay: 4.2 }
};

function rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function ringArea(r) {
    let a = 0;
    for (let i = 0; i < r.length; i++) {
        const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length];
        a += x0 * z1 - x1 * z0;
    }
    return a / 2;
}

/** Turns a baked record into a building: ring, box and look. */
export function prepare(id, rec, look) {
    const p = rec.p;
    let ring = [];
    for (let i = 0; i + 1 < p.length; i += 2) {
        const last = ring[ring.length - 1];
        if (!last || Math.hypot(last[0] - p[i], last[1] - p[i + 1]) > 0.05) ring.push([p[i], p[i + 1]]);
    }
    if (ring.length > 2 && Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 0.05) ring.pop();
    // look.grow: the footprint scaled about its middle (the spawn house: its modelled rooms need a little more room than OSM gives)
    if (look && look.grow > 0 && look.grow !== 1) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, g = look.grow;
        ring = ring.map(([x, z]) => [cx + (x - cx) * g, cz + (z - cz) * g]);
    }
    // a vertex where the wall carries straight on (within 3 degrees: the footprints are rounded to 0.1 m, worth ~2 degrees on a 3 m wall) splits one wall into two short ones: too short for
    // a garage door or a shop front each, so they're joined back up
    for (let i = 0; ring.length > 3 && i < ring.length;) {
        const [ax, az] = ring[(i + ring.length - 1) % ring.length], [bx, bz] = ring[i], [cx, cz] = ring[(i + 1) % ring.length];
        const ux = bx - ax, uz = bz - az, vx = cx - bx, vz = cz - bz, l = Math.hypot(ux, uz) * Math.hypot(vx, vz);
        if (l > 0 && ux * vx + uz * vz > 0 && Math.abs(ux * vz - uz * vx) / l < 0.052) ring.splice(i, 1); else i++;
    }
    if (ring.length < 3) return null;
    const area = ringArea(ring);
    if (Math.abs(area) < 4) return null;
    if (area > 0) ring = ring.reverse();   // clockwise in (x, z): the wall quads' normals then point outwards
    const b = { id, ring, area: Math.abs(area), a: Object.assign({}, rec, look || {}, look ? { looked: true } : {}) };
    b.minX = Infinity; b.maxX = -Infinity; b.minZ = Infinity; b.maxZ = -Infinity;
    for (const [x, z] of ring) {
        b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x);
        b.minZ = Math.min(b.minZ, z); b.maxZ = Math.max(b.maxZ, z);
    }
    b.cx = (b.minX + b.maxX) / 2; b.cz = (b.minZ + b.maxZ) / 2;
    return b;
}

const EXTRA_COLORS = { cream: 0xfffdd0, lightgray: 0xd3d3d3, lightgrey: 0xd3d3d3, lightblue: 0xadd8e6, lightgreen: 0x90ee90, lightyellow: 0xffffe0, lightpurple: 0xb19cd9, babyblue: 0x89cff0, bown: 0x8b4513, beige: 0xf5f5dc, tan: 0xd2b48c, navyblue: 0x000080 };

function pickColor(spec, fallbackList, rand, lo = 0.3, hi = 0.88) {
    if (spec) {
        try {
            const c = new THREE.Color();
            const s = String(spec).trim();
            if (/^#?[0-9a-f]{3}$|^#?[0-9a-f]{6}$/i.test(s)) c.set(s.startsWith('#') ? s : '#' + s);
            else {
                const key = s.toLowerCase().replace(/[\s_-]+/g, '');
                const hex = EXTRA_COLORS[key] ?? THREE.Color.NAMES[key];
                if (hex === undefined) throw new Error('unknown colour');
                c.setHex(hex);
            }
            // OSM colours are often pure primaries or black; keep them readable as paint on a real wall
            const hsl = {};
            c.getHSL(hsl);
            return c.setHSL(hsl.h, Math.min(hsl.s, 0.6), Math.max(lo, Math.min(hi, hsl.l)));
        } catch (e) { /* fall through to the palette */ }
    }
    return new THREE.Color(fallbackList[Math.floor(rand() * fallbackList.length)]);
}

/** What kind of building it is and how it should look, from its tags and size. */
export function classify(b) {
    const a = b.a;
    const bt = a.bt || '';
    const rand = rng(parseInt(b.id, 10) || 7);
    let kind = 'other';
    if (a.shop || a.amenity === 'restaurant' || a.amenity === 'cafe' || a.amenity === 'fast_food' || a.amenity === 'bar' || a.amenity === 'pub' || a.amenity === 'nightclub' || a.amenity === 'ice_cream' || a.amenity === 'bank' || a.office || bt === 'commercial' || bt === 'retail' || bt === 'supermarket') kind = 'shop';
    else if (HOUSE.has(bt)) kind = 'house';
    else if (APART.has(bt)) kind = 'apt';
    else if (SMALL.has(bt)) kind = 'small';
    else if (FACTORY.has(bt)) kind = 'factory';
    else if (CIVIC.has(bt) || a.amenity === 'place_of_worship' || a.amenity === 'school' || a.amenity === 'townhall' || a.amenity === 'library') kind = 'civic';
    else if (b.area < 45) kind = 'small';
    else if (b.area < 330 && !(a.fl > 2)) kind = 'house';
    if (a.kind) kind = a.kind;                  // buildingLooks override (an office in an old house is still a house)

    let h = a.h;
    if (!h) h = kind === 'small' ? 3.2 : kind === 'house' ? 6.4 : kind === 'factory' ? 7 : 7.5;
    h = Math.max(2.4, Math.min(h, 90));
    const floorH = kind === 'shop' || kind === 'civic' ? 3.6 : kind === 'factory' ? 6 : RB_CONFIG.FLOOR_H;
    // the data's heights for old town storeys run short (a two-storey Main Street block is ~9 m, not 6.4)
    if (a.fl && (kind === 'shop' || kind === 'civic') && !a.looked) h = Math.max(h, a.fl * 3.9);
    let floors = a.fl || Math.max(1, Math.round(h / floorH));
    if (kind === 'small') floors = 1;
    floors = Math.max(1, Math.min(floors, 40));

    const m = `${a.wm || ''}`.toLowerCase();
    let style;
    if (/brick/.test(m)) style = 'brick';
    else if (/wood|siding|vinyl|plank|timber|clapboard/.test(m)) style = 'siding';
    else if (/concrete|stone|plaster|stucco|cement|masonry|block/.test(m)) style = 'concrete';
    else if (/glass/.test(m)) style = 'glass';
    else if (/metal|steel|aluminium|aluminum|tin/.test(m)) style = 'metal';
    else if (kind === 'house') style = 'siding';
    else if (kind === 'shop' || kind === 'civic' || kind === 'apt') style = h > 28 ? 'glass' : 'brick';
    else if (kind === 'factory') style = 'metal';
    else style = 'concrete';
    if (kind === 'small') style = style === 'brick' ? 'brick' : 'blank';
    if (a.style) style = a.style;

    const wall = pickColor(a.wc, PALETTE[style] || PALETTE.concrete, rand);
    const roofShape = a.roof || null;
    return { kind, h, floors, style, wall, roofColor: a.rc, roofShape, rand };
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------------------------

/** Mesh pieces under construction, one per material key. */
export class Acc {
    constructor() { this.m = new Map(); }
    get(key) {
        let o = this.m.get(key);
        if (!o) { o = { pos: [], nor: [], uv: [], col: [], idx: [] }; this.m.set(key, o); }
        return o;
    }
    /** Adds a triangle fan / polygon (array of {x,y,z,u,v}) with a flat normal and one colour. */
    poly(key, pts, color, up) {
        const o = this.get(key);
        let [p0, p1, p2] = pts;
        const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z, vx = p2.x - p0.x, vy = p2.y - p0.y, vz = p2.z - p0.z;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        if (up && ny < 0) { nx = -nx; ny = -ny; nz = -nz; pts = pts.slice().reverse(); }   // wind it so the top faces up
        const base = o.pos.length / 3;
        for (const p of pts) {
            o.pos.push(p.x, p.y, p.z);
            o.nor.push(nx, ny, nz);
            o.uv.push(p.u || 0, p.v || 0);
            o.col.push(color.r, color.g, color.b);
        }
        for (let i = 1; i < pts.length - 1; i++) o.idx.push(base, base + i, base + i + 1);
    }
}

const P = (x, y, z, u, v) => ({ x, y, z, u, v });

/** Adds one building's walls and roof to the accumulator. */
export function buildBuilding(acc, b) {
    const c = classify(b);
    const { ring } = b;
    const y0 = RB_CONFIG.BASE_Y;
    const rand = c.rand;

    // a hand-built model (buildingModels.js) in place of the generic walls, roof and signs
    if (b.a.model && MODELS[b.a.model]) {
        const W = new THREE.Color(0xffffff);
        MODELS[b.a.model](acc, b, {
            y0,
            front: b.a.face ? frontEdge(ring, b.a.face) : autoFront(ring, b.a.fp),
            triangulate,
            // a sign face on the quad [bottom left, bottom right, top right, top left] as seen from in front of it
            sign(text, over, q) {
                const w = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y, q[1].z - q[0].z), h = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y, q[3].z - q[0].z);
                const cell = ATLAS.get(text, styleFor(text, false, c.wall, over), w / h);
                if (!cell) return;
                acc.poly('sign', [{ ...q[0], u: cell.u0, v: cell.v0 }, { ...q[1], u: cell.u1, v: cell.v0 }, { ...q[2], u: cell.u1, v: cell.v1 }, { ...q[3], u: cell.u0, v: cell.v1 }], W);
            }
        });
        if (b.a.lot) buildLot(acc, b, c);
        return;
    }

    // roof first: it decides how high the walls go
    const roof = planRoof(b, c);
    const wallTop = roof.wallTop;
    const nF = Math.max(1, Math.min(c.floors, Math.round((wallTop - y0) / 2.6)));
    const fh = (wallTop - y0) / nF;
    const shopFront = (c.kind === 'shop' || b.a.store) && nF >= 1 && b.area > 40;
    const upper = shopFront ? nF - 1 : nF;
    const wallKey = c.style;
    const bay = STYLES[c.style].bay;
    const tint = c.wall.clone().multiplyScalar(0.94 + rand() * 0.1);
    c.nF = nF;
    // (for what goes on round it: homes.js)
    Object.assign(b, { wallTop, kind: c.kind, style: c.style, bay, floorH: fh, topH: c.h, front: -1, modelled: null });
    const modelled = (c.kind === 'shop' || c.kind === 'house' || c.kind === 'apt' || c.kind === 'civic') && b.area >= 40;
    const front = b.a.face ? frontEdge(ring, b.a.face) : modelled ? autoFront(ring, b.a.fp) : -1;
    const fronts = frontParts(ring, front, true);
    b.front = front; b.modelled = new Set(fronts.keys());

    let hasForwardWing = false;
    for (const pt of fronts.values()) if (!pt.primary && pt.forward && pt.fwd > 0.3) {
        const [x0, z0] = ring[[...fronts.entries()].find(([, v]) => v === pt)[0]];
        hasForwardWing = true;
    }
    if (b.a.drive && b.a.drive.length >= 4) {
        // the garage goes on the street front the driveway (a line from the house out to the street) passes closest to,
        // centred where it does (pt.drive = metres along that wall)
        const dl = b.a.drive, samples = [];
        for (let k = 0; k + 3 < dl.length; k += 2) {
            const n = Math.max(1, Math.ceil(Math.hypot(dl[k + 2] - dl[k], dl[k + 3] - dl[k + 1]) / 0.5));
            for (let q = 0; q < n; q++) samples.push(dl[k] + (dl[k + 2] - dl[k]) * q / n, dl[k + 1] + (dl[k + 3] - dl[k + 1]) * q / n);
        }
        samples.push(dl[dl.length - 2], dl[dl.length - 1]);
        let best = null, bd = Infinity;
        for (const [idx, pt] of fronts) {
            const [ax, az] = ring[idx], [bx, bz] = ring[(idx + 1) % ring.length];
            const L = Math.hypot(bx - ax, bz - az) || 1;
            for (let q = 0; q < samples.length; q += 2) {
                const px = samples[q], pz = samples[q + 1];
                const s = Math.max(0, Math.min(L, ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / L));
                const d = Math.hypot(px - ax - (s / L) * (bx - ax), pz - az - (s / L) * (bz - az));
                if (d < bd - 1e-6) { bd = d; best = [pt, s]; }
            }
        }
        if (best) best[0].drive = best[1];
    }
    for (const pt of fronts.values()) pt.hasForwardWing =hasForwardWing && [...fronts.values()].some((q) => !q.primary && q.forward && q.fwd > 0.3 && (() => { const idx = [...fronts.entries()].find(([, v]) => v === q)[0]; const [ax, az] = ring[idx], [bx, bz] = ring[(idx + 1) % ring.length]; return Math.hypot(bx - ax, bz - az) >= 5.6; })());
    for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
        const L = Math.hypot(x1 - x0, z1 - z0);
        if (L < 0.25) continue;
        const part = fronts.get(i);
        if (part) { modelFront(acc, b, c, i, wallTop, fh, tint, part); continue; }
        const nb = Math.max(1, Math.round(L / bay));
        const sf = STYLES.store.bay;
        const nbS = Math.max(1, Math.round(L / sf));
        if (b.party && b.party.has(i)) {
            // built up against the neighbour: blank masonry (it only shows where the neighbour is lower)
            const plainKey = STYLES[wallKey + '_p'] ? wallKey + '_p' : 'blank';
            acc.poly(plainKey, [P(x0, y0, z0, 0, 0), P(x1, y0, z1, L / STYLES[plainKey].bay, 0), P(x1, wallTop, z1, L / STYLES[plainKey].bay, (wallTop - y0) / 3.2), P(x0, wallTop, z0, 0, (wallTop - y0) / 3.2)], tint);
            continue;
        }
        if (shopFront) {
            const yS = y0 + fh;
            acc.poly('store', [P(x0, y0, z0, 0, 0), P(x1, y0, z1, nbS, 0), P(x1, yS, z1, nbS, 1), P(x0, yS, z0, 0, 1)], tint.clone().lerp(new THREE.Color(0xffffff), 0.5));
            if (upper > 0) acc.poly(wallKey, [P(x0, yS, z0, 0, 0), P(x1, yS, z1, nb, 0), P(x1, wallTop, z1, nb, upper), P(x0, wallTop, z0, 0, upper)], tint);
        } else {
            acc.poly(wallKey, [P(x0, y0, z0, 0, 0), P(x1, y0, z1, nb, 0), P(x1, wallTop, z1, nb, nF), P(x0, wallTop, z0, 0, nF)], tint);
        }
    }
    if (b.door && !doorClear(b, b.door)) b.door = null;
    if (!b.door && interiorProfile(b, c.kind)) plainDoor(acc, b, front);
    roof.emit(acc, wallKey, tint);
    if (b.a.pylons) for (const py of b.a.pylons) buildPylon(acc, b, c, py, tint);
    if (b.a.lot) buildLot(acc, b, c);
}

/** Can you stand outside this door? (A row of houses can have a neighbour's garage right up against it.) */
function doorClear(b, d) {
    return !b.blockedAt || !(b.blockedAt(b, d.x + d.nx * 0.9, d.z + d.nz * 0.9) || b.blockedAt(b, d.x + d.nx * 0.3, d.z + d.nz * 0.3));
}
/** Which wall a building with no modelled front gets its door on: the one facing the street, else the longest that isn't against a neighbour. */
export function plainDoorSpot(b, front = autoFront(b.ring, b.a.fp)) {
    const { ring } = b;
    const spot = (i) => {
        const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length], L = Math.hypot(x1 - x0, z1 - z0) || 1;
        return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, nx: -(z1 - z0) / L, nz: (x1 - x0) / L, L };
    };
    const open = (i) => !(b.party && b.party.has(i)) && doorClear(b, spot(i));
    let e = front;
    if (e < 0 || !open(e)) {
        let best = 0;
        e = -1;
        for (let i = 0; i < ring.length; i++) {
            const L = spot(i).L;
            if (L > best && open(i)) { best = L; e = i; }
        }
        if (e < 0) e = front < 0 ? 0 : front;
    }
    const [x0, z0] = ring[e], [x1, z1] = ring[(e + 1) % ring.length], L = Math.hypot(x1 - x0, z1 - z0) || 1;
    const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, nx: -uz, nz: ux, ux, uz };
}
/** A door on a wall that has none (sheds, works, a front whose door column the garage took). */
function plainDoor(acc, b, front) {
    const d = plainDoorSpot(b, front), y0 = RB_CONFIG.BASE_Y, O = 0.05;
    const q = (s0, s1, ya, yb, off, col) => {
        const P_ = (s, y) => ({ x: d.x + d.ux * s + d.nx * off, y, z: d.z + d.uz * s + d.nz * off, u: 0, v: 0 });
        acc.poly('trim', [P_(s0, ya), P_(s1, ya), P_(s1, yb), P_(s0, yb)], col);
    };
    q(-0.62, 0.62, y0, y0 + 2.42, O, new THREE.Color(0xd2cec2));
    q(-0.5, 0.5, y0, y0 + 2.3, O + 0.02, new THREE.Color(0x4a4a4c));
    b.door = { x: d.x, z: d.z, nx: d.nx, nz: d.nz, col: '#4a4a4c' };
}

/**
 * A parking lot in front of (and beside) a roadside business: sp.lot = { out: metres from the front to the far edge (to the
 * kerb), side: extra width past each end of the front, back: metres behind the building too, rows: bays of stalls painted
 * across it }. Asphalt a few centimetres up (over the grass), stall lines, a kerb along the road edge. The rectangle is
 * reported in b.lot for the grass to keep off.
 */
function buildLot(acc, b, c) {
    const lot = b.a.lot;
    const front = b.a.face ? frontEdge(b.ring, b.a.face) : autoFront(b.ring, b.a.fp);
    if (front < 0) return;
    const [x0, z0] = b.ring[front], [x1, z1] = b.ring[(front + 1) % b.ring.length];
    const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = -uz, nz = ux;
    const out = lot.out || 20, side = lot.side !== undefined ? lot.side : 6, back = lot.back || 0;
    const s0 = -side, s1 = L + side, d0 = -back - (back ? 0 : 0.2), d1 = out;
    const at = (sv, dv, y) => P(x0 + ux * sv + nx * dv, y, z0 + uz * sv + nz * dv);
    const y = RB_CONFIG.BASE_Y + 0.26;
    const asphalt = new THREE.Color(lot.color || 0x3b3c40), line = new THREE.Color(0xd8d8d2), kerb = new THREE.Color(0xb9b7b0);
    // (in squares of at most 6 m: out in Ohio each corner is set on the ground, streamBuildings.js _stand)
    const slab = (sa, sb, da, db, yy, col) => {
        const ns = Math.max(1, Math.ceil((sb - sa) / 6)), nd = Math.max(1, Math.ceil((db - da) / 6));
        for (let i = 0; i < ns; i++) for (let j = 0; j < nd; j++) {
            const a0 = sa + ((sb - sa) * i) / ns, a1 = sa + ((sb - sa) * (i + 1)) / ns, b0 = da + ((db - da) * j) / nd, b1 = da + ((db - da) * (j + 1)) / nd;
            acc.poly('trim', [at(a0, b0, yy), at(a1, b0, yy), at(a1, b1, yy), at(a0, b1, yy)], col, true);
        }
    };
    if (back) slab(s0, s1, d0, 0, y, asphalt);   // (behind the front too, round the building)
    slab(s0, s1, 0, d1, y, asphalt);
    // kerb along the road edge
    slab(s0, s1, d1 - 0.3, d1, y + 0.08, kerb);
    // stall lines: rows of bays 5.5 m deep across the lot, a drive lane between, the row nearest the road left open for the entrance
    const rows = lot.rows !== undefined ? lot.rows : Math.max(1, Math.floor((out - 7) / 12));
    for (let r = 0; r < rows; r++) {
        const da = 7 + r * 12, db = da + 5.5;
        if (db > out - 3) break;
        for (let sv = s0 + 1; sv <= s1 - 1; sv += 2.7) acc.poly('trim', [at(sv - 0.06, da, y + 0.02), at(sv + 0.06, da, y + 0.02), at(sv + 0.06, db, y + 0.02), at(sv - 0.06, db, y + 0.02)], line, true);
    }
    const xs = [at(s0, d0, 0), at(s1, d0, 0), at(s1, d1, 0), at(s0, d1, 0)];
    b.lot = [Math.min(...xs.map((q) => q.x)), Math.min(...xs.map((q) => q.z)), Math.max(...xs.map((q) => q.x)), Math.max(...xs.map((q) => q.z))];
}

/**
 * A sign on a pole by the road: sp.pylons = [{ text (or texts: a stack of panels, the business's over the price board...),
 * x, z (world) or at / out (along the street front and metres out from it), h: the pole's height to the panel's bottom,
 * w, ph: panel size, yaw (radians; default: facing along the street), poleColor, bg, fg, bare }]
 */
function buildPylon(acc, b, c, py, tint) {
    const y0 = RB_CONFIG.BASE_Y;
    let x, z, yaw;
    const front = b.a.face ? frontEdge(b.ring, b.a.face) : autoFront(b.ring, b.a.fp);
    if (py.x !== undefined) { x = py.x; z = py.z; yaw = py.yaw || 0; }
    else {
        if (front < 0) return;
        const [x0, z0] = b.ring[front], [x1, z1] = b.ring[(front + 1) % b.ring.length];
        const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = -uz, nz = ux;
        const s = (py.at !== undefined ? py.at : 0.5) * L, out = py.out !== undefined ? py.out : 12;
        x = x0 + ux * s + nx * out; z = z0 + uz * s + nz * out;
        yaw = py.yaw !== undefined ? py.yaw : Math.atan2(ux, uz);          // the panel's face runs along the street
    }
    const h = py.h || 6, w = py.w || 3, ph = py.ph || 1.6;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);                        // along the panel
    const ox = -fz, oz = fx;                                               // the panel's thickness
    const col = (v) => new THREE.Color(v);
    const pole = col(py.poleColor || 0x55575a);
    const boxW = (cx, cz, hx, hz, ya, yb, t, color) => {
        // a box centred on (cx, cz): half extent hx along the panel, t thick, from ya to yb
        const corners = [[-hx, -t], [hx, -t], [hx, t], [-hx, t]].map(([a, bb]) => [cx + fx * a + ox * bb, cz + fz * a + oz * bb]);
        for (let i = 0; i < 4; i++) {
            const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
            acc.poly('trim', [P(bx, ya, bz), P(ax, ya, az), P(ax, yb, az), P(bx, yb, bz)], color);
        }
        acc.poly('trim', corners.map(([a, bb]) => P(a, yb, bb)), color, true);
    };
    const poles = py.poles || (w > 2.6 ? 2 : 1);
    for (let k = 0; k < poles; k++) {
        const off = poles === 1 ? 0 : (k - 0.5) * (w * 0.55);
        boxW(x + fx * off, z + fz * off, py.poleR || 0.14, 0, y0, y0 + h + 0.2, py.poleR || 0.14, pole);
    }
    const panels = py.texts ? py.texts : [{ text: py.text, bg: py.bg, fg: py.fg, bare: py.bare, boxColor: py.boxColor, ph }];
    let yb = y0 + h;
    for (const pn of panels) {
        const hh = pn.ph || ph, ww = pn.w || w;
        const sg = { text: pn.text, st: styleFor(pn.text, false, tint, pn) };
        const cell = ATLAS.get(sg.text, sg.st, ww / hh);
        boxW(x, z, ww / 2 + 0.06, 0, yb - 0.05, yb + hh + 0.05, 0.14, col(pn.boxColor || 0x2a2a2e));
        if (cell) {
            const W = new THREE.Color(0xffffff);
            for (const side of [1, -1]) {
                const d = 0.15 * side;
                const a = [x + fx * (-ww / 2) * side + ox * d, z + fz * (-ww / 2) * side + oz * d], bb = [x + fx * (ww / 2) * side + ox * d, z + fz * (ww / 2) * side + oz * d];
                acc.poly('sign', [{ ...P(a[0], yb, a[1]), u: cell.u0, v: cell.v0 }, { ...P(bb[0], yb, bb[1]), u: cell.u1, v: cell.v0 }, { ...P(bb[0], yb + hh, bb[1]), u: cell.u1, v: cell.v1 }, { ...P(a[0], yb + hh, a[1]), u: cell.u0, v: cell.v1 }], W);
            }
        }
        yb += hh + 0.15;
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Signs: shop names over the storefront and carved building names on the parapet, drawn into one canvas atlas
// ---------------------------------------------------------------------------------------------------------------
// Signs are drawn into one atlas as cells 512 px wide and as tall as their shape needs (a fascia band is 512 x 96, a square
// logo 512 x 512, a tall blade 192 x 512 turned on its side...). Cells of one height share a shelf.
const SIGN = { W: 512, H: 96, SW: 4096, SH: 4096 };

// Business colours (wordmarks in the chain's colours; these are not the real logos)
const BRANDS = {
    walgreens: { bg: '#e31837', fg: '#ffffff', font: 'italic 700 {s}px Georgia, serif' },
    cvs: { bg: '#ffffff', fg: '#cc0000', font: '800 {s}px Arial, sans-serif', logo: '#cc0000' },
    arbys: { bg: '#d71920', fg: '#ffffff', font: '800 {s}px Arial, sans-serif', logo: '#8a1014' },
    'circle k': { bg: '#e1251b', fg: '#ffffff', font: '800 {s}px Arial, sans-serif', logo: '#f58220' },
    marathon: { bg: '#0b3d91', fg: '#ffffff', font: '800 {s}px Arial, sans-serif', logo: '#e31837' },
    rallys: { bg: '#e31837', fg: '#ffffff', font: 'italic 800 {s}px Arial, sans-serif' },
    'big boy': { bg: '#d7262d', fg: '#ffffff', font: '800 {s}px Arial, sans-serif', logo: '#ffffff' },
    civista: { bg: '#0d5e3a', fg: '#ffffff', font: '700 {s}px Arial, sans-serif', logo: '#8bc34a' },
    guajillo: { bg: '#2e6b2e', fg: '#ffe9a8', font: 'italic 700 {s}px Georgia, serif', logo: '#c8452c' }
};
const SIGN_BG = ['#1f2a44', '#5a1f24', '#1f4a36', '#2b2b2e', '#f1e8d2', '#3a2a1c', '#143a5a', '#6b4a20'];
const BUILDING_WORDS = /\b(building|block|hotel|place|center|house|arcade|exchange|hall)\b/i;
const SERIF_WORDS = /\b(law|attorney|insurance|bank|salon|gallery|agency|offices?)\b/i;

export class SignAtlas {
    /**
     * SW x SH: its size as laid out (the town's is 4096 square; a streamed cell's (streamBuildings.js) is its own, sized
     * to its signs, freed with it). scale: the canvas's pixels per laid-out one (a streamed cell's draws at half: the
     * same signs, a quarter of the memory).
     */
    constructor(SW = SIGN.SW, SH = SIGN.SH, scale = 1, { uvH = 0, maxH = 0 } = {}) {
        this.SW = SW; this.SH = SH; this.scale = scale; this.cells = new Map(); this.shelves = []; this.nextY = 0; this.canvas = null; this.tex = null;
        // growable (a streamed cell's): starts SH tall, doubles up to maxH when full; texture coordinates are laid out
        // over uvH (fixed), and the user crops the sheet to what's used (streamBuildings.js)
        this.uvH = uvH || SH; this.maxH = maxH || SH;
    }

    ensure() {
        if (typeof document === 'undefined') return false;
        if (!this.canvas) {
            this.canvas = document.createElement('canvas');
            this.canvas.width = Math.ceil(this.SW * this.scale); this.canvas.height = Math.ceil(this.SH * this.scale);
            this.ctx = this.canvas.getContext('2d');
            if (this.scale !== 1) this.ctx.scale(this.scale, this.scale);
            this.tex = new THREE.CanvasTexture(this.canvas);
            this.tex.colorSpace = THREE.SRGBColorSpace;
            this.tex.anisotropy = 4;
        }
        return true;
    }

    /**
     * The atlas cell (uv box) for a sign of the given aspect (width / height, 5.33 is the old fascia band), drawing it the
     * first time. Null when the atlas is full.
     */
    /** Twice as tall, what's drawn kept. */
    _grow() {
        this.SH *= 2;
        if (!this.canvas) return;
        const old = this.canvas;
        this.canvas = document.createElement('canvas');
        this.canvas.width = old.width; this.canvas.height = Math.ceil(this.SH * this.scale);
        this.ctx = this.canvas.getContext('2d');
        this.ctx.drawImage(old, 0, 0);
        if (this.scale !== 1) this.ctx.scale(this.scale, this.scale);
        old.width = old.height = 0;
        if (this.tex) { this.tex.dispose(); this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; }
    }

    get(text, st, aspect = SIGN.W / SIGN.H) {
        // four shapes: a band (96 tall), a cabinet (192), a square-ish logo and a tall sign (320 / 512, half as wide)
        const a = Math.max(0.3, aspect);
        const H = a >= 3.5 ? 96 : a >= 1.6 ? 192 : a >= 0.8 ? 320 : 512;
        const W = H >= 320 ? SIGN.W / 2 : SIGN.W;
        const key = `${text}|${st.bg}|${st.fg}|${st.plate ? 1 : 0}|${st.logoId || ''}|${st.bare ? 1 : 0}|${H}|${st.stack ? 1 : 0}`;
        let c = this.cells.get(key);
        if (c) return c;
        let shelf = this.shelves.find((sh) => sh.h === H && sh.x + W <= this.SW);
        if (!shelf) {
            while (this.nextY + H > this.SH && this.SH * 2 <= this.maxH) this._grow();
            if (this.nextY + H > this.SH) { if (!this._warned) { this._warned = true; console.warn('[Buildings] sign atlas full'); } return null; }
            shelf = { h: H, y: this.nextY, x: 0 };
            this.nextY += H;
            this.shelves.push(shelf);
        }
        const x = shelf.x, y = shelf.y;
        shelf.x += W;
        c = { u0: x / this.SW, u1: (x + W) / this.SW, v0: 1 - (y + H) / this.uvH, v1: 1 - y / this.uvH, aspect: W / H };
        this.cells.set(key, c);
        if (this.ensure()) this._draw(text, st, x, y, H, W);
        return c;
    }

    _draw(text, st, x, y, H = SIGN.H, W = SIGN.W) {
        const g = this.ctx;
        g.save();
        g.translate(x, y);
        if (st.art) {
            g.beginPath(); g.rect(0, 0, W, H); g.clip();
            // the logos are drawn for a 512 px wide cell; a narrow cell gets the same drawing scaled down
            const k = W / SIGN.W;
            g.scale(k, k);
            drawLogo(st.art, g, SIGN.W, H / k, text, st.bare ? 'transparent' : null);
            g.restore();
            if (this.tex) this.tex.needsUpdate = true;
            return;
        }
        if (st.stack || H >= 2 * SIGN.H) {
            // a tall sign: the words stacked, each as big as the cell lets it be
            if (!st.bare) { g.fillStyle = st.bg; g.fillRect(0, 0, W, H); }
            const words = st.stack === 'letters' ? text.replace(/\s+/g, '').split('') : text.split(/\s+/);
            const lineH = Math.min(H / words.length, 150), fontOf = (px) => (st.font || '800 {s}px Arial, Helvetica, sans-serif').replace('{s}', px);
            g.fillStyle = st.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
            words.forEach((wd, i) => {
                let size = lineH * 0.78;
                g.font = fontOf(size);
                while (g.measureText(wd).width > W - 40 && size > 12) g.font = fontOf(--size);
                g.fillText(wd, W / 2, (H - lineH * words.length) / 2 + lineH * (i + 0.5) + 2);
            });
            g.restore();
            if (this.tex) this.tex.needsUpdate = true;
            return;
        }
        if (!st.bare) {
            g.fillStyle = st.bg;
            g.fillRect(0, 0, W, H);
            g.strokeStyle = st.fg;
            g.globalAlpha = 0.85;
            g.lineWidth = st.plate ? 4 : 5;
            g.strokeRect(6, 6, W - 12, H - 12);
            if (st.plate) g.strokeRect(12, 12, W - 24, H - 24);
            g.globalAlpha = 1;
        }
        let left = 0;
        if (st.logo) {
            // a round badge with the initial, where a chain would have its mark
            g.fillStyle = st.logo;
            g.beginPath(); g.arc(52, H / 2, 30, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#fff';
            g.font = '800 38px Arial, sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(text.trim()[0].toUpperCase(), 52, H / 2 + 2);
            left = 88;
        }
        const label = st.plate ? text.toUpperCase() : text;
        const area = W - 30 - left;
        let size = Math.min(H * 0.62, st.plate ? 52 : 60);
        const fontOf = (px) => (st.font || (st.plate ? '700 {s}px Georgia, "Times New Roman", serif' : '800 {s}px Arial, Helvetica, sans-serif')).replace('{s}', px);
        g.font = fontOf(size);
        while (g.measureText(label).width > area && size > 14) g.font = fontOf(--size);
        g.fillStyle = st.fg;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(label, left + 15 + area / 2, H / 2 + 3);
        g.restore();
        if (this.tex) this.tex.needsUpdate = true;
    }
}
export const SIGN_ATLAS = new SignAtlas();
// the atlas signs are drawn into: the town's, or a streamed cell's while it's being built (useSignAtlas)
let ATLAS = SIGN_ATLAS;
/** Signs go into `atlas` (null: back to the town's) until called again; returns the one before. */
export function useSignAtlas(atlas) { const prev = ATLAS; ATLAS = atlas || SIGN_ATLAS; return prev; }

function hashStr(t) {
    let h = 2166136261;
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
    return h >>> 0;
}

function styleFor(text, plate, tint, over = {}) {
    if (plate) {
        const stone = tint.clone().lerp(new THREE.Color(0xf4efe2), 0.7);
        return { plate: true, bg: over.bg || '#' + stone.getHexString(), fg: over.fg || '#3b3326' };
    }
    const lg = logoFor(text);
    const bare = !!(over.bare || over.kind === 'bare');
    if (lg) return { art: lg, logoId: lg.match, bg: bare ? 'transparent' : '#000000', fg: '#ffffff', bare };
    const key = text.toLowerCase().replace(/[^a-z' ]/g, '').replace(/'/g, '');
    for (const k of Object.keys(BRANDS)) if (key.includes(k)) return { ...BRANDS[k], ...over };
    const bg = over.bg || SIGN_BG[hashStr(text) % SIGN_BG.length];
    const light = new THREE.Color(bg).getHSL({}).l > 0.6;
    const st = { bg: bare ? 'transparent' : bg, fg: over.fg || (light ? '#2a1f18' : '#f4ead0'), bare };
    if (SERIF_WORDS.test(text)) st.font = '700 {s}px Georgia, "Times New Roman", serif';
    if (over.logo) st.logo = over.logo;
    return st;
}

/** The signs a building gets: { shop, plate } each { text, st } or null. From buildingLooks (sign / plate) or the OSM name. */
export function signsFor(b, tint) {
    const a = b.a;
    const out = { shop: null, plate: null };
    const spec = (v) => (typeof v === 'string' ? { text: v } : v);
    if (a.sign === false) return out;
    const shopName = a.sign ? spec(a.sign) : null;
    if (shopName) out.shop = { text: shopName.text, st: styleFor(shopName.text, false, tint, shopName) };
    const plateSpec = a.plate ? spec(a.plate) : null;
    if (plateSpec) out.plate = { text: plateSpec.text, st: styleFor(plateSpec.text, true, tint, plateSpec) };
    if (a.nm && a.bt !== 'house' && a.bt !== 'roof') {
        const business = a.shop || a.amenity || a.office;
        if (!out.shop && business && !/^(fuel|parking)$/.test(business)) out.shop = { text: a.nm, st: styleFor(a.nm, false, tint, a.brandLogo ? { logo: a.brandLogo } : {}) };
        else if (!out.plate && !business && BUILDING_WORDS.test(a.nm)) out.plate = { text: a.nm, st: styleFor(a.nm, true, tint) };
    }
    return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Hand-modelled fronts: real relief (storefront bays, awnings, window frames and lintels, cornice) built from boxes
// ---------------------------------------------------------------------------------------------------------------
// a box on a wall: its front, top and sides (the back sits against the wall); `under` adds the bottom
const FACES = [[4, 5, 6, 7], [2, 3, 7, 6], [0, 3, 7, 4], [1, 2, 6, 5]];
const FACE_UNDER = [0, 1, 5, 4];

/** Which edge is the street front: the longest one whose outward normal best matches `face` (N / E / S / W). */
function frontEdge(ring, face) {
    const want = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[face];
    if (!want) return -1;
    let best = -1, score = -Infinity;
    for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
        const L = Math.hypot(x1 - x0, z1 - z0);
        if (L < 3) continue;
        const nx = -(z1 - z0) / L, nz = (x1 - x0) / L;
        const sc = (nx * want[0] + nz * want[1]) * 2 + Math.min(L, 40) / 40;
        if (sc > score) { score = sc; best = i; }
    }
    return best;
}

/** The edge nearest the street point `fp` (that faces it): where a building's front is when nobody said. */
function autoFront(ring, fp) {
    if (!fp) return -1;
    let best = -1, bd = Infinity;
    for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
        const ex = x1 - x0, ez = z1 - z0, L2 = ex * ex + ez * ez;
        if (L2 < 9) continue;
        const L = Math.sqrt(L2);
        if ((-ez / L) * (fp[0] - x0) + (ex / L) * (fp[1] - z0) <= 0) continue;          // faces away from the street
        const t = Math.max(0, Math.min(1, ((fp[0] - x0) * ex + (fp[1] - z0) * ez) / L2));
        const d = Math.hypot(fp[0] - (x0 + ex * t), fp[1] - (z0 + ez * t)) - Math.min(L, 30) * 0.05;
        if (d < bd) { bd = d; best = i; }
    }
    return best;
}

const AWNINGS = ['#1f5a3a', '#8a2b2b', '#1d3a7a', '#2a2a2d', '#7a5a2a', '#5a2a5a'];
const TRIMS = ['#e9e2d0', '#f2efe6', '#d7cfbb', '#cfd6d9'];

/**
 * The street front can step in and out (a strip whose middle comes forward, a corner shop): every long edge facing the same
 * way within a few metres of the main front gets a modelled front too. Returns edge index -> { primary, f0, total }, with f0 the
 * edge's start along the whole facade, so signs placed by `at` (0..1 of the facade) land on whichever part they fall on.
 */
export function frontParts(ring, front, multi) {
    const out = new Map();
    if (front < 0) return out;
    const n = ring.length;
    const [ax, az] = ring[front], [bx, bz] = ring[(front + 1) % n];
    const L0 = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L0, uz = (bz - az) / L0, nx = -uz, nz = ux;
    const off0 = ax * nx + az * nz;
    const parts = [];
    for (let j = 0; j < n; j++) {
        const [x0, z0] = ring[j], [x1, z1] = ring[(j + 1) % n];
        const L = Math.hypot(x1 - x0, z1 - z0);
        if (j !== front && (!multi || L < 3.5)) continue;
        if (j !== front && ((-(z1 - z0) / L) * nx + ((x1 - x0) / L) * nz < 0.94 || Math.abs((x0 + x1) / 2 * nx + (z0 + z1) / 2 * nz - off0) > 8)) continue;
        parts.push({ j, a: x0 * ux + z0 * uz, L, fwd: (x0 + x1) / 2 * nx + (z0 + z1) / 2 * nz - off0 });
    }
    const min = Math.min(...parts.map((p) => p.a)), max = Math.max(...parts.map((p) => p.a + p.L));
    const maxFwd = Math.max(...parts.map((p) => p.fwd));
    for (const p of parts) out.set(p.j, { primary: p.j === front, f0: p.a - min, total: max - min, fwd: p.fwd, forward: p.fwd > maxFwd - 0.3, n: parts.length });
    return out;
}

function modelFront(acc, b, c, i, wallTop, fh, tint, part = { primary: true, f0: 0, total: 0 }) {
    const sp = b.a;
    const { ring } = b;
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
    const L = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / L, uz = (z1 - z0) / L, nx = -uz, nz = ux;
    const y0 = RB_CONFIG.BASE_Y;
    const at = (s, y, d) => ({ x: x0 + ux * s + nx * d, y, z: z0 + uz * s + nz * d });
    const col = (v, f = 1) => (v ? new THREE.Color(v) : tint.clone()).multiplyScalar(f);
    const trim = sp.trim ? new THREE.Color(sp.trim) : new THREE.Color(TRIMS[Math.floor(c.rand() * TRIMS.length)]).lerp(tint, 0.15);
    const dark = new THREE.Color(0x3f5870);   // glass reads as sky-lit blue, not a black hole
    const nF = c.nF;
    const gh = nF > 1 ? Math.min(fh * 1.15, 4.4) : (wallTop - y0);
    const quad = (key, color, a, b2, c2, d2, uv = [0, 0, 1, 1]) => {
        acc.poly(key, [{ ...a, u: uv[0], v: uv[1] }, { ...b2, u: uv[2], v: uv[1] }, { ...c2, u: uv[2], v: uv[3] }, { ...d2, u: uv[0], v: uv[3] }], color);
    };
    const box = (key, color, s0, s1, ya, yb, d0, d1, under = false) => {
        const pts = [at(s0, ya, d0), at(s1, ya, d0), at(s1, yb, d0), at(s0, yb, d0), at(s0, ya, d1), at(s1, ya, d1), at(s1, yb, d1), at(s0, yb, d1)];
        const ctr = at((s0 + s1) / 2, (ya + yb) / 2, (d0 + d1) / 2);
        for (const f of under ? [...FACES, FACE_UNDER] : FACES) {
            const q = f.map((k) => pts[k]);
            const mx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4 - ctr.x, my = (q[0].y + q[1].y + q[2].y + q[3].y) / 4 - ctr.y, mz = (q[0].z + q[1].z + q[2].z + q[3].z) / 4 - ctr.z;
            const e1 = [q[1].x - q[0].x, q[1].y - q[0].y, q[1].z - q[0].z], e2 = [q[2].x - q[0].x, q[2].y - q[0].y, q[2].z - q[0].z];
            const nrm = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
            acc.poly(key, nrm[0] * mx + nrm[1] * my + nrm[2] * mz < 0 ? q.reverse() : q, color);
        }
    };
    const wallStyle = c.style === 'siding' ? 'siding_p' : c.style === 'concrete' ? 'concrete_p' : 'brick_p';
    const bay = STYLES[wallStyle].bay;
    const r = c.rand;
    const wall = (ya, yb, s0 = 0, s1 = L) => quad(wallStyle, tint, at(s0, ya, 0), at(s1, ya, 0), at(s1, yb, 0), at(s0, yb, 0), [s0 / bay, (ya - y0) / 3.2, s1 / bay, (yb - y0) / 3.2]);
    // a double-hung window: the sky reflected in the top of the glass, the room dark below it, the meeting rail between the
    // sashes, and the muntins of an older house (sp.grid = lights across each sash: 2 for 2-over-2, 3 for 6-over-6)
    const sky = new THREE.Color(0x8ea6bb);
    const grid = sp.grid || 0;
    const sashWindow = (w0, w1, wy0, wy1) => {
        const wm = wy0 + (wy1 - wy0) * 0.56;
        quad('glass', dark, at(w0, wy0, 0.03), at(w1, wy0, 0.03), at(w1, wm, 0.03), at(w0, wm, 0.03));
        quad('glass', sky, at(w0, wm, 0.03), at(w1, wm, 0.03), at(w1, wy1, 0.03), at(w0, wy1, 0.03));
        const mr = (wy0 + wy1) / 2;
        box('trim', trim, w0, w1, mr - 0.035, mr + 0.035, 0, 0.07);
        if (grid > 1) {
            for (let k = 1; k < grid; k++) { const x = w0 + ((w1 - w0) * k) / grid; box('trim', trim, x - 0.015, x + 0.015, wy0, wy1, 0, 0.05); }
            if (grid > 2) for (const f of [0.25, 0.75]) { const y = wy0 + (wy1 - wy0) * f; box('trim', trim, w0, w1, y - 0.015, y + 0.015, 0, 0.05); }
        }
    };

    if (c.kind === 'house' || c.kind === 'apt' && !sp.store) {
        // ---- a house or flats: plain wall, a door with a step and a porch roof, window pairs with sills and lintels
        wall(y0, wallTop);
        const fl = Math.max(1, nF);
        const hh = (wallTop - y0) / fl;
        const cols = Math.max(2, Math.round(L / 3.3));
        const cw = L / cols;
        // an attached garage (sp.garage = car bays, sp.garageSide 'L' / 'R' along the front): a panelled door
        // which part gets the garage: the one that projects furthest towards the street if it's wide enough, else the primary
        // (with sp.drive, the wall the driveway reaches: see buildBuilding)
        const garagePart = sp.drive ? part.drive !== undefined : part.n > 1 && part.forward && !part.primary ? L >= 5.6 : part.primary && !(part.n > 1 && !part.forward && L < 5.6) && !part.hasForwardWing;
        // (on the wall a real driveway reaches, a narrow wing still takes a one-car door)
        const minL = part.drive !== undefined ? 4.2 : 5.6;
        const bays = sp.garage && garagePart ? (L > 11.5 ? sp.garage : L > minL ? Math.min(sp.garage, L > 8.4 ? 2 : 1) : 0) : 0;
        const gw = bays ? bays * 2.75 + 0.5 : 0;
        let side = sp.garageSide || 'R';
        if (part.drive !== undefined) side = part.drive < L / 2 ? 'L' : 'R';
        else if (sp.garageAt) {
            // 'E' / 'W' / 'N' / 'S': the garage at the end of this wall that lies that way
            const [ex0, ez0] = ring[i], [ex1, ez1] = ring[(i + 1) % ring.length];
            const endIsThatWay = { E: ex1 > ex0, W: ex1 < ex0, S: ez1 > ez0, N: ez1 < ez0 }[sp.garageAt];
            side = endIsThatWay ? 'R' : 'L';
        }
        const gs0 = part.drive !== undefined ? Math.max(0.4, Math.min(L - gw - 0.4, part.drive - gw / 2)) : side === 'L' ? 0.4 : L - gw - 0.4, gs1 = gs0 + gw;
        const doorCol = bays ? (side === 'L' ? cols - 1 : 0) : sp.door !== undefined ? sp.door : Math.floor(r() * cols);
        const wantDoor = part.primary || part.n === 1;
        if (gw && L > gw + (part.drive !== undefined ? 0.8 : 2.2)) {
            const gcol = col(sp.garageColor || '#dcd9d0', 0.97);
            box('trim', trim, gs0 - 0.14, gs1 + 0.14, y0, y0 + 2.6, 0, 0.06);                                        // the opening's trim
            box('trim', gcol, gs0, gs1, y0 + 0.05, y0 + 2.45, 0, 0.05);                                              // door
            for (let q = 1; q < 4; q++) box('trim', gcol.clone().multiplyScalar(0.78), gs0 + 0.05, gs1 - 0.05, y0 + 0.05 + q * 0.6, y0 + 0.1 + q * 0.6, 0.04, 0.1);
            for (let q = 0; q <= bays; q++) { const gx = gs0 + q * (gw / bays); box('trim', gcol.clone().multiplyScalar(0.7), gx - 0.05, gx + 0.05, y0 + 0.05, y0 + 2.45, 0.04, 0.12); }
            for (let q = 0; q < bays * 4; q++) { const gx = gs0 + 0.3 + q * (gw / bays / 4); box('glass', dark, gx + 0.05, gx + gw / bays / 4 - 0.15, y0 + 1.95, y0 + 2.3, 0.05, 0.07); }   // the top row of lights
            box('trim', trim, gs0 - 0.14, gs1 + 0.14, y0 + 2.45, y0 + 2.62, 0, 0.14);                                // header
        }
        const shut = r() < 0.4 ? new THREE.Color(AWNINGS[Math.floor(r() * AWNINGS.length)]) : null;
        for (let f = 0; f < fl; f++) {
            const fy = y0 + f * hh;
            for (let k = 0; k < cols; k++) {
                const cs = (k + 0.5) * cw;
                if (f === 0 && gw && cs > gs0 - 0.4 && cs < gs1 + 0.4) continue;                    // that's the garage
                if (f === 0 && k === doorCol && wantDoor) {
                    const dw = 0.5;
                    const doorPaint = col(sp.doorColor || (r() < 0.5 ? 0x4a3020 : 0x2f4a38));
                    b.door = { x: at(cs, 0, 0).x, z: at(cs, 0, 0).z, nx, nz, col: `#${doorPaint.getHexString()}` };
                    quad('trim', doorPaint, at(cs - dw, y0, 0.04), at(cs + dw, y0, 0.04), at(cs + dw, y0 + 2.15, 0.04), at(cs - dw, y0 + 2.15, 0.04));
                    box('trim', trim, cs - dw - 0.1, cs + dw + 0.1, y0 + 2.15, y0 + 2.3, 0, 0.12);
                    box('trim', trim, cs - 1.3, cs + 1.3, y0, y0 + 0.25, 0.1, 1.5);                      // step / porch floor
                    box('trim', trim, cs - 1.3, cs + 1.3, y0 + 2.75, y0 + 2.9, 0.1, 1.6, true);                // porch roof
                    box('trim', trim, cs - 1.25, cs - 1.15, y0 + 0.25, y0 + 2.75, 1.4, 1.5);
                    box('trim', trim, cs + 1.15, cs + 1.25, y0 + 0.25, y0 + 2.75, 1.4, 1.5);
                    continue;
                }
                const ww = Math.min(1.0, cw * 0.4), wh = Math.min(1.45, hh * 0.46);
                const wy0 = fy + (f === 0 ? 0.95 : 0.8), wy1 = wy0 + wh;
                sashWindow(cs - ww / 2, cs + ww / 2, wy0, wy1);
                box('trim', trim, cs - ww / 2 - 0.08, cs + ww / 2 + 0.08, wy0 - 0.1, wy0, 0, 0.16);
                box('trim', trim, cs - ww / 2 - 0.1, cs + ww / 2 + 0.1, wy1, wy1 + 0.14, 0, 0.1);
                if (shut) {
                    box('awning', shut, cs - ww / 2 - 0.42, cs - ww / 2 - 0.08, wy0, wy1 + 0.1, 0, 0.05);
                    box('awning', shut, cs + ww / 2 + 0.08, cs + ww / 2 + 0.42, wy0, wy1 + 0.1, 0, 0.05);
                }
            }
        }
        box('trim', trim, -0.05, L + 0.05, wallTop - 0.25, wallTop, 0, 0.14);                          // fascia
        box('trim', col(sp.foundation || '#a9a8a2'), -0.02, L + 0.02, y0, y0 + 0.42, 0, 0.05);       // concrete foundation course
        if (sp.crossGable === true && L > 10 && c.roofShape !== 'flat') {      // only where a look asks: the roof blocks make the real gables now
            // a front-facing gable over the garage (or the door): the cross-gable every newer house has
            const rcol = pickColor(sp.rc, ROOFS, c.rand, 0.2, 0.62);
            const g0 = (bays ? gs0 : (doorCol + 0.5) * cw - 2) - 0.3, g1 = (bays ? gs1 : (doorCol + 0.5) * cw + 2) + 0.3;
            const gm = (g0 + g1) / 2, yb = wallTop - 0.1, yr = yb + (g1 - g0) * 0.27, dd = -3.6;
            acc.poly(wallStyle, [{ ...at(g0, yb, 0.03), u: 0, v: 0 }, { ...at(g1, yb, 0.03), u: 1, v: 0 }, { ...at(gm, yr, 0.03), u: 0.5, v: 1 }], tint);
            acc.poly('roof', [at(g0 - 0.25, yb - 0.05, 0.45), at(g0 - 0.25, yb - 0.05, dd), at(gm, yr + 0.08, dd), at(gm, yr + 0.08, 0.45)], rcol, true);
            acc.poly('roof', [at(g1 + 0.25, yb - 0.05, 0.45), at(gm, yr + 0.08, 0.45), at(gm, yr + 0.08, dd), at(g1 + 0.25, yb - 0.05, dd)], rcol, true);
            acc.poly('trim', [at(g0 - 0.25, yb - 0.05, 0.45), at(gm, yr + 0.08, 0.45), at(gm, yr + 0.02, 0.45), at(g0 - 0.25, yb - 0.1, 0.45)], trim);   // barge board
            if (!bays) box('trim', trim, gm - 0.35, gm + 0.35, yb + 0.35, yb + 0.95, 0.03, 0.08);             // little attic window
        }
        if (sp.chimney) {
            const cs2 = L * sp.chimney, top = Math.max(wallTop + 1.2, y0 + c.h + 0.8);   // clears the ridge (the data height includes the roof)
            box('trim', col('#8a4a3a'), cs2 - 0.4, cs2 + 0.4, wallTop - 0.2, top, -3.4, -2.6);
            box('trim', col('#6a6a68'), cs2 - 0.5, cs2 + 0.5, top, top + 0.12, -3.5, -2.5);
        }
        return;
    }

    // ---- ground floor: piers, kneewall, shop glass, transom / sign band, doors, awnings
    const signs = signsFor(b, tint);
    const nb = Math.max(1, (part.primary && sp.bays) || Math.round(L / 4.4));
    const bw = L / nb;
    const doorBay = sp.door === undefined ? Math.min(1, nb - 1) : sp.door;
    const pier = Math.min(0.5, bw * 0.14);
    const ya = y0 + 0.02, kneeTop = y0 + 0.75, glassTop = y0 + gh - 1.15;
    for (let k = 0; k < nb; k++) {
        const s0 = k * bw, s1 = (k + 1) * bw;
        wall(y0, y0 + gh, s0, s0 + pier);
        wall(y0, y0 + gh, s1 - pier, s1);
        const g0 = s0 + pier, g1 = s1 - pier;
        const isDoor = k === doorBay;
        if (isDoor && part.primary) b.door = { x: at((g0 + g1) / 2, 0, 0).x, z: at((g0 + g1) / 2, 0, 0).z, nx, nz, col: `#${col(sp.doorColor || 0x2a2a2a).getHexString()}` };
        if (!isDoor) wall(ya, kneeTop, g0, g1);
        quad('glass', dark, at(g0, isDoor ? ya : kneeTop, 0.03), at(g1, isDoor ? ya : kneeTop, 0.03), at(g1, glassTop, 0.03), at(g0, glassTop, 0.03));
        box('trim', trim, g0 - 0.05, g1 + 0.05, glassTop, glassTop + 0.1, 0, 0.1);
        if (!isDoor) box('trim', trim, g0 - 0.05, g1 + 0.05, kneeTop - 0.08, kneeTop + 0.04, 0, 0.1);
        else box('trim', col(sp.doorColor || 0x2a2a2a), (g0 + g1) / 2 - 0.04, (g0 + g1) / 2 + 0.04, ya, glassTop, 0, 0.08);
        wall(glassTop + 0.1, y0 + gh, g0, g1);                                                  // transom band
        if (sp.signColor) box('trim', col(sp.signColor), g0 + 0.2, g1 - 0.2, glassTop + 0.18, y0 + gh - 0.12, 0, 0.06);
    }
    const aw = sp.awning === undefined ? (r() < 0.55 ? AWNINGS[Math.floor(r() * AWNINGS.length)] : null) : sp.awning;
    if (aw) {
        const ac = new THREE.Color(aw.color || aw);
        const ranges = aw.bays ? aw.bays.map((k) => [k * bw + 0.1, (k + 1) * bw - 0.1]) : [[0.3, L - 0.3]];
        for (const [s0, s1] of ranges) {
            const topY = glassTop + 0.02, lowY = topY - 0.7, out = 1.3;   // hangs under the sign band, never in front of it
            acc.poly('awning', [at(s0, topY, 0.02), at(s1, topY, 0.02), at(s1, lowY, out), at(s0, lowY, out)], ac, true);
            acc.poly('awning', [at(s0, lowY, out), at(s1, lowY, out), at(s1, lowY - 0.22, out), at(s0, lowY - 0.22, out)], ac.clone().multiplyScalar(0.85));
        }
    }
    box('trim', trim, -0.05, L + 0.05, y0 + gh - 0.1, y0 + gh + 0.12, 0, 0.2, true);                  // storefront cornice
    const signQuad = (sg, s0, s1, ya, yb, d, aspect = (s1 - s0) / Math.max(0.05, yb - ya)) => {
        const cell = ATLAS.get(sg.text, sg.st, aspect);
        if (!cell) return;
        const W = new THREE.Color(0xffffff);
        acc.poly('sign', [{ ...at(s0, ya, d), u: cell.u0, v: cell.v0 }, { ...at(s1, ya, d), u: cell.u1, v: cell.v0 }, { ...at(s1, yb, d), u: cell.u1, v: cell.v1 }, { ...at(s0, yb, d), u: cell.u0, v: cell.v1 }], W);
    };
    /**
     * One sign on this front, sized and placed for the building rather than a stock band. Spec fields (metres):
     *   text, bg, fg, bare      the sign itself (bare = letters on the wall, no backing box)
     *   kind                    'box' (default): a cabinet; 'band': a fascia the whole width of the front between the
     *                           glass and the cornice; 'plaque': a small plate by the door; 'blade': hangs out from the
     *                           wall, read along the street, two-sided; 'vertical': a tall sign, words stacked
     *   w, h                    size (h defaults from the kind's usual proportions)
     *   at / bay (+ span)       where along the front (0..1 of the whole facade, or a bay number)
     *   y                       height of the sign's bottom above the ground (default: the band over the glass)
     *   out                     a blade's reach from the wall
     */
    const placeSign = (t, sg, where) => {
        const kind = t.kind || (t.bare ? 'bare' : 'box');
        let cx = where;
        if (kind === 'band') {
            const ya = glassTop + 0.12, yb = y0 + gh - 0.14;
            const s0 = t.at !== undefined ? Math.max(0, t.at * (part.total || L) - part.f0) : 0, s1 = t.w ? Math.min(L, s0 + t.w) : L;
            if (s1 - s0 < 1) return;
            if (!t.bare) box('trim', col(t.boxColor || 0x1a1a1a), s0, s1, ya - 0.03, yb + 0.03, 0, 0.1);
            signQuad(sg, s0, s1, ya, yb, 0.12);
            return;
        }
        const defaults = { box: [Math.min(L - 0.6, 5.2), null], bare: [Math.min(L - 0.6, 5.2), null], plaque: [0.8, 0.5], blade: [1.4, 0.9], vertical: [0.9, 3.6] }[kind] || [4, null];
        const w = t.w || defaults[0];
        const h = t.h || defaults[1] || Math.max(0.5, Math.min(w * (SIGN.H / SIGN.W), 1.2));
        if (kind === 'blade') {
            // out from the wall, both faces readable along the street
            const reach = t.out || 1.1, yb = t.y !== undefined ? y0 + t.y : y0 + gh + 0.3;
            cx = Math.max(0.4, Math.min(L - 0.4, cx));
            box('trim', trim, cx - 0.05, cx + 0.05, yb - 0.1, yb + h + 0.2, 0, reach + 0.1);                  // the bracket
            const cell = ATLAS.get(sg.text, sg.st, w / h);
            if (!cell) return;
            const W = new THREE.Color(0xffffff);
            const q = (dA, dB, flip) => acc.poly('sign', flip
                ? [{ ...at(cx + 0.03, yb, dB), u: cell.u0, v: cell.v0 }, { ...at(cx + 0.03, yb, dA), u: cell.u1, v: cell.v0 }, { ...at(cx + 0.03, yb + h, dA), u: cell.u1, v: cell.v1 }, { ...at(cx + 0.03, yb + h, dB), u: cell.u0, v: cell.v1 }]
                : [{ ...at(cx - 0.03, yb, dA), u: cell.u0, v: cell.v0 }, { ...at(cx - 0.03, yb, dB), u: cell.u1, v: cell.v0 }, { ...at(cx - 0.03, yb + h, dB), u: cell.u1, v: cell.v1 }, { ...at(cx - 0.03, yb + h, dA), u: cell.u0, v: cell.v1 }], W);
            box('trim', col(t.boxColor || 0x1a1a1a), cx - 0.03, cx + 0.03, yb, yb + h, reach - w + 0.1, reach + 0.1);
            q(reach - w + 0.1, reach + 0.1, false);
            q(reach - w + 0.1, reach + 0.1, true);
            return;
        }
        cx = Math.max(w / 2 + 0.15, Math.min(L - w / 2 - 0.15, cx));
        let yb;
        if (t.y !== undefined) yb = y0 + t.y;
        else if (kind === 'plaque') yb = y0 + 1.5;
        else if (kind === 'vertical') yb = y0 + gh - 0.3;
        else yb = glassTop + 0.1 + Math.max(0, (y0 + gh - 0.2 - glassTop - 0.1 - h) / 2);
        if (kind === 'vertical') sg.st = { ...sg.st, stack: t.stack || true };
        if (kind !== 'bare' && !t.bare) box('trim', col(t.boxColor || (kind === 'plaque' ? 0x3a3a3e : 0x1a1a1a)), cx - w / 2 - 0.05, cx + w / 2 + 0.05, yb - 0.04, yb + h + 0.04, 0, kind === 'vertical' ? 0.25 : 0.1);
        signQuad(sg, cx - w / 2, cx + w / 2, yb, yb + h, kind === 'vertical' ? 0.27 : 0.12);
    };
    if (sp.signs) {
        // several signs on one front (a strip's tenants, a name over the door plus a blade by the corner)
        for (const t of sp.signs) {
            const sg = { text: t.text, st: styleFor(t.text, false, tint, t) };
            let cx;
            if (t.at !== undefined) {                                   // placed along the whole facade
                const F = t.at * (part.total || L) - part.f0;
                if (t.kind !== 'band' && (F < 0 || F > L)) continue;
                cx = F;
            } else {
                if (!part.primary) continue;
                cx = t.bay !== undefined ? t.bay * bw + (bw * (t.span || 1)) / 2 : L / 2;
            }
            placeSign({ w: t.bay !== undefined && !t.w ? bw * (t.span || 1) - 0.4 : t.w, ...t }, sg, cx);
        }
    } else if (signs.shop && !sp.noSign && part.primary) {
        // the business's own sign over the shop window: a band across a plain commercial front, a cabinet centred on the door
        // bay of a narrow storefront; sp.sign may carry kind / w / h / y / at like an entry of sp.signs
        const spec = typeof sp.sign === 'object' && sp.sign ? sp.sign : {};
        const kind = spec.kind || (spec.bare || signs.shop.st.bare ? 'bare' : L > 9 && !spec.w ? 'band' : 'box');
        placeSign({ ...spec, kind, bare: spec.bare || signs.shop.st.bare }, signs.shop, spec.at !== undefined ? spec.at * (part.total || L) - part.f0 : (doorBay + 0.5) * bw);
    }

    // ---- upper floors
    if (nF > 1) {
        const top = wallTop;
        wall(y0 + gh, top);
        const uh = (top - y0 - gh) / (nF - 1);
        const cols = Math.max(1, sp.cols || Math.round(L / 2.7));
        const cw = L / cols;
        const ww = Math.min(1.15, cw * 0.46), wh = Math.min(1.9, uh * 0.55);
        for (let f = 0; f < nF - 1; f++) {
            const fy = y0 + gh + f * uh;
            for (let k = 0; k < cols; k++) {
                if (sp.skipCols && sp.skipCols.includes(k)) continue;
                const cs = (k + 0.5) * cw, w0 = cs - ww / 2, w1 = cs + ww / 2;
                const wy0 = fy + (uh - wh) / 2 - 0.1, wy1 = wy0 + wh;
                sashWindow(w0, w1, wy0, wy1);
                box('trim', trim, w0 - 0.1, w1 + 0.1, wy0 - 0.12, wy0, 0, 0.2);                   // sill
                box('trim', trim, w0 - 0.12, w1 + 0.12, wy1, wy1 + (sp.win === 'arch' ? 0.34 : 0.2), 0, 0.14);   // lintel / hood
            }
            if (f < nF - 2) box('trim', trim, 0, L, fy + uh - 0.06, fy + uh + 0.06, 0, 0.07);   // string course
        }
        box('trim', trim, -0.1, L + 0.1, top - 0.45, top - 0.05, 0, 0.5, true);                       // cornice
        const hasPlate = signs.plate && !sp.noPlate && part.primary;
        box('trim', trim, -0.1, L + 0.1, top - 0.05, top + (hasPlate ? 1.0 : 0.45), 0, 0.18);   // parapet cap (taller with a nameplate)
        if (hasPlate) {
            const w = Math.min(L - 0.8, 4.2), h = w * (SIGN.H / SIGN.W);
            signQuad(signs.plate, (L - w) / 2, (L + w) / 2, top + 0.45 - h / 2 + 0.05, top + 0.45 + h / 2 + 0.05, 0.2, w / h);
        }
    } else {
        box('trim', trim, -0.1, L + 0.1, wallTop - 0.1, wallTop + 0.35, 0, 0.2);
        if (signs.plate && !sp.noPlate && !signs.shop && part.primary) {
            const w = Math.min(L - 0.8, 3.4), h = w * (SIGN.H / SIGN.W);
            box('trim', trim, (L - w) / 2 - 0.05, (L + w) / 2 + 0.05, wallTop + 0.3, wallTop + 0.3 + h + 0.1, 0, 0.18);
            signQuad(signs.plate, (L - w) / 2, (L + w) / 2, wallTop + 0.35, wallTop + 0.35 + h, 0.19, w / h);
        }
    }
    // a shingled mansard band across the top of the front (Campus Pollyeyes, the strip by the tracks, older fast food)
    if (sp.mansard) {
        const mc = col(sp.mansard);
        acc.poly('roof', [at(-0.3, wallTop - 0.25, 1.0), at(L + 0.3, wallTop - 0.25, 1.0), at(L + 0.3, wallTop + 1.1, 0.05), at(-0.3, wallTop + 1.1, 0.05)], mc, true);
        box('trim', mc.clone().multiplyScalar(0.7), -0.3, L + 0.3, wallTop - 0.35, wallTop - 0.25, 0.05, 1.05, true);
    }
    // a raised entry tower over one bay (Market Square's arch, Taco Bell's bell tower, CVS's corner): sp.tower = { bay, h, w, color, sign }
    if (sp.tower && part.primary) {
        const t = sp.tower, tc = col(t.color || sp.wc), nbT = Math.max(1, sp.bays || Math.round(L / 4.4));
        const cx = t.at !== undefined ? t.at * L : ((t.bay ?? Math.min(1, nbT - 1)) + 0.5) * (L / nbT);
        const tw = t.w || 5, th = wallTop + (t.h || 2.2);
        box('trim', tc, cx - tw / 2, cx + tw / 2, t.full ? y0 + 0.02 : wallTop - 0.7, th, 0, 0.35);   // only rises above the roof unless `full`
        box('trim', trim, cx - tw / 2 - 0.15, cx + tw / 2 + 0.15, th, th + 0.3, 0, 0.5, true);
        if (t.arch) box('glass', dark, cx - tw * 0.3, cx + tw * 0.3, wallTop - 0.4, th - 0.6, 0.35, 0.37);
        if (t.sign) {
            const sg = { text: t.sign, st: styleFor(t.sign, true, tint, t.signStyle || {}) };
            const w = Math.min(tw - 0.4, 4), h = w * (SIGN.H / SIGN.W);
            signQuad(sg, cx - w / 2, cx + w / 2, th - h - 0.3, th - 0.3, 0.37, w / h);
        }
    }
}

function obb(ring) {
    let best = 0, dx = 1, dz = 0;
    for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
        const L = Math.hypot(x1 - x0, z1 - z0);
        if (L > best) { best = L; dx = (x1 - x0) / L; dz = (z1 - z0) / L; }
    }
    let minD = Infinity, maxD = -Infinity, minN = Infinity, maxN = -Infinity;
    for (const [x, z] of ring) {
        const d = x * dx + z * dz, n = -x * dz + z * dx;
        minD = Math.min(minD, d); maxD = Math.max(maxD, d); minN = Math.min(minN, n); maxN = Math.max(maxN, n);
    }
    return { dx, dz, minD, maxD, minN, maxN };
}

/**
 * Walls that stand against a neighbour's wall (a row of downtown fronts, a strip of shops): b.party = set of edge indices.
 * An edge counts when most of it lies within half a metre of some other building's wall running the same way.
 */
export function markPartyWalls(buildings) {
    const G = 20, grid = new Map();
    const key = (gx, gz) => gx * 100003 + gz;
    for (const b of buildings) {
        for (let i = 0; i < b.ring.length; i++) {
            const [x0, z0] = b.ring[i], [x1, z1] = b.ring[(i + 1) % b.ring.length];
            const seg = { b, x0, z0, x1, z1 };
            for (let gx = Math.floor(Math.min(x0, x1) / G); gx <= Math.floor(Math.max(x0, x1) / G); gx++) {
                for (let gz = Math.floor(Math.min(z0, z1) / G); gz <= Math.floor(Math.max(z0, z1) / G); gz++) {
                    const k = key(gx, gz);
                    if (!grid.has(k)) grid.set(k, []);
                    grid.get(k).push(seg);
                }
            }
        }
    }
    const near = (px, pz, b, ux, uz) => {
        const list = grid.get(key(Math.floor(px / G), Math.floor(pz / G)));
        if (!list) return false;
        for (const q of list) {
            if (q.b === b) continue;
            const ex = q.x1 - q.x0, ez = q.z1 - q.z0, L2 = ex * ex + ez * ez;
            if (L2 < 1) continue;
            const L = Math.sqrt(L2);
            if (Math.abs((ex / L) * ux + (ez / L) * uz) < 0.94) continue;          // not running the same way
            const t = ((px - q.x0) * ex + (pz - q.z0) * ez) / L2;
            if (t < -0.02 || t > 1.02) continue;
            if (Math.hypot(px - (q.x0 + ex * t), pz - (q.z0 + ez * t)) < 0.5) return true;
        }
        return false;
    };
    for (const b of buildings) {
        for (let i = 0; i < b.ring.length; i++) {
            const [x0, z0] = b.ring[i], [x1, z1] = b.ring[(i + 1) % b.ring.length];
            const L = Math.hypot(x1 - x0, z1 - z0);
            if (L < 2) continue;
            const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
            let hits = 0;
            for (const f of [0.2, 0.4, 0.6, 0.8]) if (near(x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, b, ux, uz)) hits++;
            if (hits >= 3) (b.party || (b.party = new Set())).add(i);
        }
    }
    // (for doors: is this point just outside a wall inside some other building?)
    const C = 40, cells = new Map();
    for (const b of buildings) for (let gx = Math.floor(b.minX / C); gx <= Math.floor(b.maxX / C); gx++) for (let gz = Math.floor(b.minZ / C); gz <= Math.floor(b.maxZ / C); gz++) {
        const k = key(gx, gz);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(b);
    }
    const inOther = (self, x, z) => (cells.get(key(Math.floor(x / C), Math.floor(z / C))) || []).some((o) => o !== self && insidePoly(o.ring, x, z));
    for (const b of buildings) b.blockedAt = inOther;
}

/** Point in polygon (even-odd), polygon as [[a, b], ...]. */
function insidePoly(pts, a, b) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ai, bi] = pts[i], [aj, bj] = pts[j];
        if ((bi > b) !== (bj > b) && a < ((aj - ai) * (b - bi)) / (bj - bi) + ai) inside = !inside;
    }
    return inside;
}

/**
 * A square-cornered footprint (an L, a T, a house with a wing) split into the blocks a roofer would frame: the biggest
 * first, then the wings. In the footprint's own frame (d along its longest edge, n across). Null when the walls aren't
 * square to each other (the caller then hips the roof up to a centre point, or keeps it flat).
 */
export function roofRects(ring, o) {
    const pts = ring.map(([x, z]) => [x * o.dx + z * o.dz, -x * o.dz + z * o.dx]);
    // walls more than ~12° off square: a few short ones (a bay window, a clipped corner) are fine, the blocks just square them
    // off under the eaves; a plan that's mostly angled isn't made of rectangles
    let off = 0, perim = 0;
    for (let i = 0; i < pts.length; i++) {
        const [a0, b0] = pts[i], [a1, b1] = pts[(i + 1) % pts.length];
        const ea = Math.abs(a1 - a0), eb = Math.abs(b1 - b0), L = Math.hypot(ea, eb);
        perim += L;
        if (L > 1 && Math.min(ea, eb) / L > 0.21) { off += L; if (L > 4.5) return null; }
    }
    if (off > perim * 0.3) return null;
    const cluster = (vals) => {
        vals.sort((p, q) => p - q);
        const out = [];
        for (const v of vals) {
            const c = out[out.length - 1];
            if (!c || v - c.last > 0.7) out.push({ sum: v, n: 1, last: v });
            else { c.sum += v; c.n++; c.last = v; }
        }
        return out.map((c) => c.sum / c.n);
    };
    const ds = cluster(pts.map((p) => p[0])), ns = cluster(pts.map((p) => p[1]));
    if (ds.length < 2 || ns.length < 2 || ds.length > 10 || ns.length > 10) return null;
    const I = ds.length - 1, J = ns.length - 1;
    const cell = [];
    for (let i = 0; i < I; i++) for (let j = 0; j < J; j++) cell[i * J + j] = insidePoly(pts, (ds[i] + ds[i + 1]) / 2, (ns[j] + ns[j + 1]) / 2) ? 1 : 0;
    const rects = [];
    for (;;) {
        let best = null, bestA = 0;
        for (let i0 = 0; i0 < I; i0++) for (let j0 = 0; j0 < J; j0++) {
            if (cell[i0 * J + j0] !== 1) continue;
            for (let i1 = i0; i1 < I && cell[i1 * J + j0] === 1; i1++) {
                for (let j1 = j0; j1 < J; j1++) {
                    let ok = true;
                    for (let i = i0; i <= i1 && ok; i++) if (cell[i * J + j1] !== 1) ok = false;
                    if (!ok) break;
                    const a = (ds[i1 + 1] - ds[i0]) * (ns[j1 + 1] - ns[j0]);
                    if (a > bestA) { bestA = a; best = [i0, j0, i1, j1]; }
                }
            }
        }
        if (!best) break;
        const [i0, j0, i1, j1] = best;
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) cell[i * J + j] = 2;
        rects.push({ d0: ds[i0], d1: ds[i1 + 1], n0: ns[j0], n1: ns[j1 + 1] });
        if (rects.length > 6) return null;
    }
    // drop slivers (snapping leftovers, under the eaves anyway)
    return rects.filter((r) => (r.d1 - r.d0) > 0.9 && (r.n1 - r.n0) > 0.9);
}

const PITCH = 0.52;             // rise per metre in from the eave (6/12, about 27°): newer houses; every roof plane on a building shares one pitch
const OLD_PITCH = 0.9;          // 9/12 to 10/12, about 42°: the old houses with divided-light sashes (grid) unless a look sets pitch

/** Decides the roof (shape, colour, rise) and returns where the walls stop and how to draw it. */
function planRoof(b, c) {
    const { ring } = b;
    const y0 = RB_CONFIG.BASE_Y;
    const rand = c.rand;
    const o = obb(ring);
    const lenD = o.maxD - o.minD, lenN = o.maxN - o.minN;
    let shape = c.roofShape;
    if (shape === 'gambrel' || shape === 'saltbox' || shape === 'half-hipped' || shape === 'hip') shape = shape === 'gambrel' || shape === 'saltbox' ? 'gabled' : 'hipped';
    if (shape === 'pyramid') shape = 'pyramidal';
    if (!shape) shape = c.kind === 'house' ? (rand() < 0.65 ? 'gabled' : 'hipped') : c.kind === 'small' ? (rand() < 0.5 ? 'gabled' : 'flat') : 'flat';
    const wantPitch = (shape === 'gabled' || shape === 'hipped' || shape === 'pyramidal' || shape === 'skillion') && Math.min(lenD, lenN) > 3 && c.h < 40;
    // the footprint as roof blocks: rectangles for square-cornered plans, else a hip to the middle of a convex plan
    let rects = wantPitch ? roofRects(ring, o) : null;
    if (rects && !rects.length) rects = null;
    let tent = false;
    if (wantPitch && !rects) {
        let convex = true;
        for (let i = 0; i < ring.length && convex; i++) {
            const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length], [x2, z2] = ring[(i + 2) % ring.length];
            if ((x1 - x0) * (z2 - z1) - (z1 - z0) * (x2 - x1) > 0.5) convex = false;    // the ring is clockwise: a left turn is a dent
        }
        // a house with a dent (an L with a stubby wing, a porch notch) still hips to the middle when every wall faces
        // the middle (star-shaped): the fan from the middle covers it as it covers a convex plan
        if (!convex && (c.kind === 'house' || c.kind === 'small') && b.area < 400) {
            let cx = 0, cz = 0;
            for (const [x, z] of ring) { cx += x; cz += z; }
            cx /= ring.length; cz /= ring.length;
            convex = ring.every(([x0, z0], i) => { const [x1, z1] = ring[(i + 1) % ring.length]; return (x1 - x0) * (cz - z0) - (z1 - z0) * (cx - x0) < -0.5; });
        }
        tent = convex;
    }
    const pitched = wantPitch && (!!rects || tent);
    if (pitched && rects && shape === 'skillion' && rects.length > 1) shape = 'gabled';
    const short = (r) => Math.min(r.d1 - r.d0, r.n1 - r.n0);
    const pitch = b.a.pitch || (b.a.grid ? OLD_PITCH : PITCH);
    const riseOf = (w) => Math.max(0.6, Math.min(6, (w / 2) * (shape === 'skillion' ? pitch * 0.7 : pitch)));
    // (the widest block's: rects[0] can be an L's thin wing, which left the walls nearly the whole height under the main roof)
    const rise = !pitched ? 0 : rects ? riseOf(Math.max(...rects.map(short))) : riseOf(Math.min(lenD, lenN));
    // heights in the data include the roof, so the walls stop where the roof starts
    const wallTop = y0 + Math.max(2.2, c.h - rise) + 0.2;
    const color = pickColor(c.roofColor, pitched ? ROOFS : FLAT_ROOF, rand, 0.2, 0.62).multiplyScalar(0.95 + rand() * 0.1);

    const emit = (acc, wallKey = 'blank', tint = color) => {
        if (!pitched) {
            const tris = triangulate(ring);
            for (const [i, j, k] of tris) {
                acc.poly('roof', [P(ring[i][0], wallTop, ring[i][1]), P(ring[j][0], wallTop, ring[j][1]), P(ring[k][0], wallTop, ring[k][1])], color, true);
            }
            return;
        }
        const ov = RB_CONFIG.OVERHANG;
        const W = (d, n, y) => P(d * o.dx - n * o.dz, y, d * o.dz + n * o.dx);
        const ye = wallTop - 0.1;
        const roofPoly = (pts) => acc.poly('roof', pts, color, true);
        const gableKey = STYLES[wallKey + '_p'] ? wallKey + '_p' : wallKey;
        const bay = STYLES[gableKey] ? STYLES[gableKey].bay : 4;
        // a gable end: wall-coloured, in the wall's own plane (the roof overhangs it)
        const gable = (pa, pb, pr, len, mid) => {
            const ux = pb.x - pa.x, uz = pb.z - pa.z, vx = pr.x - pa.x, vy = pr.y - pa.y, vz = pr.z - pa.z;
            const nx = -uz * vy, nz = ux * vy;                                 // (u x v) without the y part: the face's outward hint
            if (nx * (pa.x - mid.x) + nz * (pa.z - mid.z) < 0) [pa, pb] = [pb, pa];
            acc.poly(gableKey, [{ ...pa, u: 0, v: 0 }, { ...pb, u: len / bay, v: 0 }, { ...pr, u: len / 2 / bay, v: (pr.y - pa.y) / 3.2 }], tint);
        };

        if (tent) {
            // hip every wall up to one apex over the middle (an octagonal gazebo, a house with angled walls)
            let cx = 0, cz = 0;
            for (const [x, z] of ring) { cx += x; cz += z; }
            cx /= ring.length; cz /= ring.length;
            let inr = Infinity;
            for (let i = 0; i < ring.length; i++) {
                const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
                const L = Math.hypot(x1 - x0, z1 - z0) || 1;
                inr = Math.min(inr, Math.abs((cx - x0) * (z1 - z0) - (cz - z0) * (x1 - x0)) / L);
            }
            const apex = P(cx, ye + Math.min(rise, inr * pitch), cz);
            const grow = ov / Math.max(1, inr);
            for (let i = 0; i < ring.length; i++) {
                const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
                roofPoly([P(x0 + (x0 - cx) * grow, ye, z0 + (z0 - cz) * grow), P(x1 + (x1 - cx) * grow, ye, z1 + (z1 - cz) * grow), apex]);
            }
            return;
        }

        // each block's ridge runs along its longer side; a wing's ridge runs on into the bigger block it joins until it meets
        // that block's slope (same pitch, so at the wing's own ridge height), and the wing's gable end there is left out
        const blocks = rects.map((r) => ({ ...r, along: (r.d1 - r.d0) >= (r.n1 - r.n0) }));
        const touches = (a, other, side) => {
            const e = 0.3;
            if (a.along) {
                const d = side === 'lo' ? a.d0 : a.d1;
                return (side === 'lo' ? Math.abs(d - other.d1) < e : Math.abs(d - other.d0) < e) && a.n0 > other.n0 - e && a.n1 < other.n1 + e;
            }
            const n = side === 'lo' ? a.n0 : a.n1;
            return (side === 'lo' ? Math.abs(n - other.n1) < e : Math.abs(n - other.n0) < e) && a.d0 > other.d0 - e && a.d1 < other.d1 + e;
        };
        for (let bi = 0; bi < blocks.length; bi++) {
            const r = blocks[bi];
            const w = short(r), rr = riseOf(w);
            const ends = { lo: null, hi: null };
            for (let bj = 0; bj < blocks.length; bj++) {
                if (bj === bi || short(blocks[bj]) < w - 0.05) continue;
                for (const side of ['lo', 'hi']) if (!ends[side] && touches(r, blocks[bj], side)) ends[side] = blocks[bj];
            }
            let { d0, d1, n0, n1 } = r;
            const ext = w / 2;
            if (r.along) { if (ends.lo) d0 -= ext; if (ends.hi) d1 += ext; } else { if (ends.lo) n0 -= ext; if (ends.hi) n1 += ext; }
            const yr = ye + rr;
            // eaves overhang the open sides only
            const D0 = d0 - (r.along && ends.lo ? 0 : ov), D1 = d1 + (r.along && ends.hi ? 0 : ov);
            const N0 = n0 - (!r.along && ends.lo ? 0 : ov), N1 = n1 + (!r.along && ends.hi ? 0 : ov);
            const A = W(D0, N0, ye), B = W(D1, N0, ye), C = W(D1, N1, ye), D = W(D0, N1, ye);
            const mid = W((d0 + d1) / 2, (n0 + n1) / 2, ye);
            if (shape === 'skillion') {
                const hi = W(D0, N0, yr), hi2 = W(D1, N0, yr);
                roofPoly([hi, hi2, C, D]);
                roofPoly([A, B, hi2, hi]);
                continue;
            }
            const hipIn = shape === 'hipped' || shape === 'pyramidal' ? w / 2 + ov : 0;
            if (r.along) {
                const m = (N0 + N1) / 2;
                const a0 = ends.lo ? D0 : Math.min(D0 + hipIn, (D0 + D1) / 2), a1 = ends.hi ? D1 : Math.max(D1 - hipIn, (D0 + D1) / 2);
                const r1 = W(a0, m, yr), r2 = W(a1, m, yr);
                roofPoly([A, B, r2, r1]);
                roofPoly([C, D, r1, r2]);
                if (!ends.lo) { if (hipIn) roofPoly([D, A, r1]); else gable(W(d0, n1, ye + 0.1), W(d0, n0, ye + 0.1), W(d0, m, yr - 0.02), n1 - n0, mid); }
                if (!ends.hi) { if (hipIn) roofPoly([B, C, r2]); else gable(W(d1, n0, ye + 0.1), W(d1, n1, ye + 0.1), W(d1, m, yr - 0.02), n1 - n0, mid); }
            } else {
                const m = (D0 + D1) / 2;
                const a0 = ends.lo ? N0 : Math.min(N0 + hipIn, (N0 + N1) / 2), a1 = ends.hi ? N1 : Math.max(N1 - hipIn, (N0 + N1) / 2);
                const r1 = W(m, a0, yr), r2 = W(m, a1, yr);
                roofPoly([A, D, r2, r1]);
                roofPoly([C, B, r1, r2]);
                if (!ends.lo) { if (hipIn) roofPoly([A, B, r1]); else gable(W(d0, n0, ye + 0.1), W(d1, n0, ye + 0.1), W(m, n0, yr - 0.02), d1 - d0, mid); }
                if (!ends.hi) { if (hipIn) roofPoly([D, C, r2]); else gable(W(d1, n1, ye + 0.1), W(d0, n1, ye + 0.1), W(m, n1, yr - 0.02), d1 - d0, mid); }
            }
        }
    };
    return { wallTop, emit, pitched };
}

/** Ear-clipping through THREE's earcut. */
function triangulate(ring) {
    const pts = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    return tris;
}

/** One BufferGeometry from an accumulator entry. */
export function toGeometry(o) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
    g.setIndex(o.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(o.idx, 1) : new THREE.Uint16BufferAttribute(o.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Textures: one floor x one bay per tile, light so the wall colour (vertex colour) tints it
// ---------------------------------------------------------------------------------------------------------------
// One wall tile = one bay x one floor. Each style's texture holds 2 x 2 tiles (the material repeats it at half scale), so
// neighbouring windows differ: blinds at different heights, curtains, a dark room, and at night only some rooms are lit.
const CELL_PX = 128;

/**
 * Marks a patch of a wall's texture as glass: slightly see-through, which the material (it's opaque) ignores, except on
 * Photorealistic, where photoFx.js makes a mirror of it.
 */
function markGlass(ctx, x, y, w, h) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, y, w, h);
    ctx.restore();
}

/** One window: frame, sashes, glass with the sky in its top half, what's behind it (blinds / curtains / dark). */
function drawWindow(ctx, x, y, w, h, o) {
    const { lit, variant, frame = '#f3f1ea', sash = true, grid = 0, sill = null, lintel = null, warm = '#ffd7a0' } = o;
    if (lit) {
        // lit rooms only in some windows, each its own warmth; blinds still show as darker bands
        const on = [1, 1, 0, 1][variant];
        if (!on) return;
        ctx.fillStyle = ['#ffd7a0', '#ffe4b8', '#ffd090', '#fff0d0'][variant];
        ctx.fillRect(x, y, w, h);
        if (variant === 1) { ctx.fillStyle = 'rgba(120,80,40,0.55)'; ctx.fillRect(x, y, w, h * 0.35); }
        if (variant === 3) { ctx.fillStyle = 'rgba(150,60,40,0.5)'; ctx.fillRect(x, y, w * 0.22, h); ctx.fillRect(x + w * 0.78, y, w * 0.22, h); }
        return;
    }
    if (lintel) { ctx.fillStyle = lintel; ctx.fillRect(x - 6, y - 10, w + 12, 8); }
    ctx.fillStyle = frame;
    ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
    // glass: deep blue-grey inside, the sky reflected across the upper part
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#8fa8bf'); g.addColorStop(0.42, '#5d7690'); g.addColorStop(0.45, '#2c3a49'); g.addColorStop(1, '#22303d');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    // what's behind the glass
    if (variant === 1) { ctx.fillStyle = 'rgba(230,226,214,0.85)'; ctx.fillRect(x, y, w, h * 0.38); for (let k = y + 3; k < y + h * 0.38; k += 4) { ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(x, k, w, 1); } }
    if (variant === 2) { ctx.fillStyle = 'rgba(15,20,26,0.55)'; ctx.fillRect(x, y + h * 0.45, w, h * 0.55); }
    if (variant === 3) { ctx.fillStyle = 'rgba(176,150,120,0.8)'; ctx.fillRect(x, y, w * 0.24, h); ctx.fillRect(x + w * 0.76, y, w * 0.24, h); }
    markGlass(ctx, x, y, w, h);
    // sashes: the meeting rail, then the muntins of each sash (grid = lights per sash across)
    ctx.fillStyle = frame;
    if (sash) ctx.fillRect(x, y + h / 2 - 2, w, 4);
    if (grid > 1) {
        for (let k = 1; k < grid; k++) ctx.fillRect(x + (w * k) / grid - 1, y, 2, h);
        if (grid > 2) { ctx.fillRect(x, y + h / 4 - 1, w, 2); ctx.fillRect(x, y + (3 * h) / 4 - 1, w, 2); }
    }
    if (sill) { ctx.fillStyle = sill; ctx.fillRect(x - 6, y + h + 3, w + 12, 6); ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x - 6, y + h + 9, w + 12, 2); }
}

function drawCell(ctx, style, lit, variant = 0) {
    const S = CELL_PX;
    const plain = style.endsWith('_p');
    if (plain) style = style.slice(0, -2);
    if (lit) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S); }
    if (!lit) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, S, S);
        if (style === 'brick') {
            ctx.fillStyle = 'rgba(0,0,0,0.13)';
            for (let y = 0; y < S; y += 8) {
                ctx.fillRect(0, y, S, 1.5);
                for (let x = (y / 8) % 2 ? 0 : 16; x < S; x += 32) ctx.fillRect(x, y, 1.5, 8);
            }
            ctx.fillStyle = 'rgba(0,0,0,0.04)';
            for (let i = 0; i < 18; i++) ctx.fillRect(((i * 53 + variant * 31) % 8) * 16, ((i * 29) % 16) * 8, 15, 6);   // a few darker bricks
        } else if (style === 'siding' || style === 'metal') {
            const step = style === 'metal' ? 6 : 10;
            for (let y = 0; y < S; y += step) {
                ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, y, S, 1.5);
                ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(0, y + 2, S, 1);
            }
        } else if (style === 'concrete') {
            ctx.fillStyle = 'rgba(0,0,0,0.05)';
            ctx.fillRect(0, S - 6, S, 6);
            ctx.fillStyle = 'rgba(0,0,0,0.06)';
            ctx.fillRect(0, 0, 1.5, S);                                        // panel joint
        }
    }
    if (plain) return;
    switch (style) {
        case 'brick':
            // a tall double-hung window: stone sill, soldier-course lintel, 2-over-2 in older brick
            drawWindow(ctx, 38, 26, 52, 70, { lit, variant, grid: 2, sill: '#d8d0bf', lintel: 'rgba(0,0,0,0.18)' });
            break;
        case 'siding':
            // a 1-over-1 sash in a plain trim board surround (some with shutters)
            drawWindow(ctx, 42, 30, 44, 58, { lit, variant, frame: '#f6f5f0', sill: '#f6f5f0' });
            if (!lit && variant === 2) { ctx.fillStyle = 'rgba(40,52,64,0.7)'; ctx.fillRect(26, 26, 12, 66); ctx.fillRect(90, 26, 12, 66); }
            break;
        case 'concrete':
            // an office ribbon: a band of glass with mullions every quarter
            drawWindow(ctx, 6, 40, 116, 40, { lit, variant, sash: false, frame: '#cfd2d4' });
            if (!lit) { ctx.fillStyle = '#cfd2d4'; for (const x of [34, 63, 92]) ctx.fillRect(x, 40, 3, 40); }
            break;
        case 'glass':
            // curtain wall: full-height glass, mullions, a spandrel band at the floor line
            if (lit) { drawWindow(ctx, 2, 8, 124, 100, { lit, variant }); break; }
            {
                const g = ctx.createLinearGradient(0, 0, S, S);
                g.addColorStop(0, '#9db4c6'); g.addColorStop(0.5, '#56708a'); g.addColorStop(1, '#3a5068');
                ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
                markGlass(ctx, 0, 0, S, S);
                ctx.fillStyle = '#7a8a96'; ctx.fillRect(0, 108, S, 20);       // spandrel
                ctx.fillStyle = '#d8dde0';
                for (const x of [0, 42, 85]) ctx.fillRect(x, 0, 3, S);
                ctx.fillRect(0, 106, S, 3);
            }
            break;
        case 'store':
            if (!lit) {
                ctx.fillStyle = '#c8c8c4'; ctx.fillRect(0, 0, S, 30);      // sign band
                ctx.fillStyle = '#8f8f8a'; ctx.fillRect(0, S - 10, S, 10); // base
            }
            drawWindow(ctx, 8, 36, 112, 74, { lit, variant: variant === 2 ? 0 : variant, sash: false, frame: '#e8e8e4' });
            if (!lit) { ctx.fillStyle = '#e8e8e4'; ctx.fillRect(62, 36, 4, 74); }
            break;
        default: break;   // metal / blank: no windows
    }
}

/**
 * While you're inside a building its own roof and chimneys aren't drawn over the rooms (a roof is double-sided, and rooms go up
 * under the ridge): those fragments are dropped inside a box in the building's frame. s = (u0, u1, v0, v1); u1 < u0 is off.
 */
const SHELL_CUT = (() => {
    const shared = { uCutO: { value: new THREE.Vector2() }, uCutU: { value: new THREE.Vector2(1, 0) }, uCutV: { value: new THREE.Vector2(0, 1) },
        uDoorC: { value: new THREE.Vector4(0, 0, -1, 0) }, uDoorU: { value: new THREE.Vector2(1, 0) }, uDoorY: { value: new THREE.Vector2(0, 0) },
        // a second, standing hole (the spawn house's garage door, garage.js), so a door you go through elsewhere doesn't close it
        uDoorC2: { value: new THREE.Vector4(0, 0, -1, 0) }, uDoorU2: { value: new THREE.Vector2(1, 0) }, uDoorY2: { value: new THREE.Vector2(0, 0) },
        uDark: { value: new THREE.Vector4(0, 0, 0, 0) } };      // a power cut (powerCuts.js): x, z, how far, how dark
    const off = () => ({ ...shared, uCutS: { value: new THREE.Vector4(0, -1, 0, -1) } });
    return { shared, roof: off(), trim: off(), wall: off() };
})();
function cutAway(mat, uniforms, snow = false) {
    mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, uniforms);
        // snow lying on it (snowCover.js)
        if (snow) {
            s.uniforms.uSnow = WET.uSnow;
            s.fragmentShader = 'uniform float uSnow;\n' + s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.88, 0.95), smoothstep(0.25, 0.7, (vec4(normal, 0.0) * viewMatrix).y) * smoothstep(0.08, 0.6, uSnow));');
        }
        s.vertexShader = s.vertexShader.replace('#include <common>', 'varying vec3 vCutP;\n#include <common>')
            .replace('#include <project_vertex>', '#include <project_vertex>\n    vCutP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', 'varying vec3 vCutP;\nuniform vec2 uCutO, uCutU, uCutV, uDoorU, uDoorY, uDoorU2, uDoorY2;\nuniform vec4 uCutS, uDoorC, uDoorC2, uDark;\n#include <common>')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n    if (uDark.w > 0.0 && distance(vCutP.xz, uDark.xy) < uDark.z) totalEmissiveRadiance *= 1.0 - 0.97 * uDark.w;')
            .replace('void main() {', 'void main() {\n    vec2 cutD = vCutP.xz - uCutO;\n    float cutA = dot(cutD, uCutU), cutB = dot(cutD, uCutV);\n    if (cutA > uCutS.x && cutA < uCutS.y && cutB > uCutS.z && cutB < uCutS.w) discard;\n    vec2 doorD = vCutP.xz - uDoorC.xy;\n    if (abs(dot(doorD, uDoorU)) < uDoorC.z && abs(dot(doorD, vec2(-uDoorU.y, uDoorU.x))) < uDoorC.w && vCutP.y > uDoorY.x && vCutP.y < uDoorY.y) discard;\n    vec2 door2D = vCutP.xz - uDoorC2.xy;\n    if (abs(dot(door2D, uDoorU2)) < uDoorC2.z && abs(dot(door2D, vec2(-uDoorU2.y, uDoorU2.x))) < uDoorC2.w && vCutP.y > uDoorY2.x && vCutP.y < uDoorY2.y) discard;');
    };
    mat.customProgramCacheKey = () => (snow ? 'shellcut3snow' : 'shellcut3');
    return mat;
}
/** No light in the windows round (x, z): `k` 0..1 how dark. */
export function setDarkened(x, z, r, k) { SHELL_CUT.shared.uDark.value.set(x, z, r, k); }
/** Which box of the shell to leave out: a local frame { ox, oz, ux, uz, vx, vz } and its extents (roof), or nothing. */
export function setShellCut(f, u0, u1, v0, v1) {
    const S = SHELL_CUT;
    if (!f) { S.roof.uCutS.value.set(0, -1, 0, -1); S.trim.uCutS.value.set(0, -1, 0, -1); return; }
    S.shared.uCutO.value.set(f.ox, f.oz); S.shared.uCutU.value.set(f.ux, f.uz); S.shared.uCutV.value.set(f.vx, f.vz);
    S.roof.uCutS.value.set(u0 - 0.5, u1 + 0.5, v0 - 0.5, v1 + 0.5);
    S.trim.uCutS.value.set(u0 + 0.3, u1 - 0.3, v0 + 0.3, v1 - 0.3);   // (the fascias and porches round the outside stay)
}
/** The hole for a building's door, so an open door shows its rooms: centre (x, z), wall direction (ux, uz), half sizes, heights; or nothing. */
export function setDoorCut(x, z, ux, uz, halfW, halfD, y0, y1) {
    const S = SHELL_CUT.shared;
    if (x === null || x === undefined) { S.uDoorC.value.set(0, 0, -1, 0); return; }
    S.uDoorC.value.set(x, z, halfW, halfD);
    S.uDoorU.value.set(ux, uz);
    S.uDoorY.value.set(y0, y1);
}
/** A standing second hole in the shells (the garage door): as setDoorCut. */
export function setDoorCut2(x, z, ux, uz, halfW, halfD, y0, y1) {
    const S = SHELL_CUT.shared;
    if (x === null || x === undefined) { S.uDoorC2.value.set(0, 0, -1, 0); return; }
    S.uDoorC2.value.set(x, z, halfW, halfD);
    S.uDoorU2.value.set(ux, uz);
    S.uDoorY2.value.set(y0, y1);
}
function makeMaterials() {
    const mats = {};
    const lights = [];
    for (const style of Object.keys(STYLES)) {
        const make = (lit) => {
            const cv = document.createElement('canvas');
            cv.width = cv.height = CELL_PX * 2;
            const g = cv.getContext('2d');
            for (let v = 0; v < 4; v++) {
                g.save();
                g.translate((v % 2) * CELL_PX, (v >> 1) * CELL_PX);
                g.beginPath(); g.rect(0, 0, CELL_PX, CELL_PX); g.clip();
                drawCell(g, style, lit, v);
                g.restore();
            }
            const t = new THREE.CanvasTexture(cv);
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(0.5, 0.5);                 // one UV unit (a bay x a floor) = one of the four tiles
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = 4;
            return t;
        };

        const m = new THREE.MeshLambertMaterial({ map: make(false), vertexColors: true, emissive: 0xffffff, emissiveMap: make(true), emissiveIntensity: 0 });
        m.defines = { PHOTO_GLASS: '( 1.0 - smoothstep( 0.9, 0.97, sampledDiffuseColor.a ) )' };      // (markGlass; only photoFx.js reads it)
        mats[style] = m;
        lights.push(m);
    }
    // (a little self-light so the undersides of roofs and awnings seen from the street aren't black)
    mats.roof = cutAway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x2a2a2a }), SHELL_CUT.roof, true);
    mats.trim = cutAway(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1a1a1a }), SHELL_CUT.trim);
    mats.awning = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x2a2a2a });
    // shop and window glass: dark by day, warm at night
    mats.glass = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffd7a0, emissiveIntensity: 0 });
    mats.glass.defines = { PHOTO_GLASS: '1.0' };
    lights.push(mats.glass);
    // signs: lit from within at night
    SIGN_ATLAS.ensure();
    mats.sign = new THREE.MeshLambertMaterial({ map: SIGN_ATLAS.tex, vertexColors: true, emissive: 0xffffff, emissiveMap: SIGN_ATLAS.tex, emissiveIntensity: 0.15, alphaTest: 0.5 });   // bare letters leave the wall showing
    for (const k of Object.keys(mats)) if (k !== 'roof' && k !== 'trim') cutAway(mats[k], SHELL_CUT.wall);
    return { mats, lights };
}

// ---------------------------------------------------------------------------------------------------------------
// The system
// ---------------------------------------------------------------------------------------------------------------
export class RealBuildings {
    constructor() {
        this.buildings = [];
        this.root = new THREE.Group();
        this.root.name = 'real_buildings';
        this.cells = [];
        this.loose = [];        // skipped buildings whose pole signs are still ours to draw
        this.own = new Map();   // building id -> its own group (look.own)
        this.lots = [];         // parking lots laid down: [minX, minZ, maxX, maxZ] for the grass to keep off
        this._built = false;
        this._carved = false;
        this._lights = [];
        this._visT = 0;
        this.stats = { buildings: 0, cells: 0, triangles: 0 };
    }

    /**
     * @param {Object} data baked buildings.json (id -> record)
     * @param {Object} looks hand corrections (id -> partial record)
     * @param {(b:Object)=>boolean} skip buildings something else already models (the bars, gas stations)
     */
    load(data, looks = {}, skip = null) {
        this.buildings = [];
        for (const id of Object.keys(data)) {
            const b = prepare(id, data[id], looks[id]);
            if (!b) continue;
            if (skip && skip(b)) { if (b.a.pylons) this.loose.push(b); continue; }
            this.buildings.push(b);
        }
        this.stats.buildings = this.buildings.length;
        markPartyWalls(this.buildings);
        const G = 40;
        this._G = G;
        this._grid = new Map();
        for (const b of this.buildings) {
            for (let gz = Math.floor(b.minZ / G); gz <= Math.floor(b.maxZ / G); gz++) {
                for (let gx = Math.floor(b.minX / G); gx <= Math.floor(b.maxX / G); gx++) {
                    const k = gx * 100003 + gz;
                    let l = this._grid.get(k);
                    if (!l) this._grid.set(k, (l = []));
                    l.push(b);
                }
            }
        }
    }

    /** The highest roof (world y) of a building at (x, z), within `m` of its walls; null if none stands there. */
    topAt(x, z, m = 1.5) {
        if (!this._grid) return null;
        const l = this._grid.get(Math.floor(x / this._G) * 100003 + Math.floor(z / this._G));
        if (!l) return null;
        let top = null;
        for (const b of l) {
            if (!this._inside(b, x, z, m)) continue;
            if (b._topH === undefined) b._topH = classify(b).h;
            const ground = b.groundY !== undefined ? b.groundY : this.ground ? this.ground(x, z) : 0;
            top = Math.max(top === null ? -Infinity : top, ground + b._topH);
        }
        return top;
    }

    /**
     * The first wall (or flat top) a ray meets, by the buildings' outlines: { point, normal, distance, object: null, building },
     * or null. From inside one, that one's walls don't count (interiors.js has its rooms); `skip`: another that doesn't.
     */
    raycast(o, d, far, skip = null) {
        if (!this._grid || !(far > 0)) return null;
        const G = this._G, flat = Math.hypot(d.x, d.z), seen = new Set();
        let best = Math.min(far, 600), hit = null;
        const test = (b) => {
            if (b === skip || seen.has(b)) return;
            seen.add(b);
            if (b._topH === undefined) b._topH = classify(b).h;
            const lo = b.groundY !== undefined ? b.groundY : this.ground ? this.ground(b.cx, b.cz) : 0, top = lo + b._topH;
            if (o.y > top && d.y >= 0) return;
            if (o.y < top && this._inside(b, o.x, o.z, 0)) return;
            const r = b.ring;
            for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
                const ex = r[i][0] - r[j][0], ez = r[i][1] - r[j][1], den = d.x * ez - d.z * ex;
                if (Math.abs(den) < 1e-9) continue;
                const ax = r[j][0] - o.x, az = r[j][1] - o.z, t = (ax * ez - az * ex) / den, s = (ax * d.z - az * d.x) / den;
                if (t < 0 || t >= best || s < 0 || s > 1) continue;
                const y = o.y + d.y * t;
                if (y > top || y < lo - 2) continue;
                const l = Math.hypot(ex, ez) || 1, side = ez * d.x - ex * d.z > 0 ? -1 : 1;
                best = t;
                hit = { n: [ez / l * side, 0, -ex / l * side], b };
            }
            if (d.y < -1e-6 && o.y > top) {
                const t = (top - o.y) / d.y;
                if (t < best && this._inside(b, o.x + d.x * t, o.z + d.z * t, 0)) { best = t; hit = { n: [0, 1, 0], b }; }
            }
        };
        // the grid's squares along the way, nearest first
        let cx = Math.floor(o.x / G), cz = Math.floor(o.z / G), t = 0;
        const sx = Math.sign(d.x), sz = Math.sign(d.z);
        for (let n = 0; n < 60 && t <= best; n++) {
            const l = this._grid.get(cx * 100003 + cz);
            if (l) for (const b of l) test(b);
            if (flat < 1e-9) break;
            const tx = sx ? ((cx + (sx > 0 ? 1 : 0)) * G - o.x) / d.x : Infinity, tz = sz ? ((cz + (sz > 0 ? 1 : 0)) * G - o.z) / d.z : Infinity;
            if (tx < tz) { t = tx; cx += sx; } else { t = tz; cz += sz; }
        }
        return hit && { point: new THREE.Vector3(o.x + d.x * best, o.y + d.y * best, o.z + d.z * best), normal: new THREE.Vector3(...hit.n), distance: best, object: null, building: hit.b };
    }

    _inside(b, x, z, m) {
        if (x < b.minX - m || x > b.maxX + m || z < b.minZ - m || z > b.maxZ + m) return false;
        const r = b.ring;
        let inside = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
            if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
        }
        if (inside) return true;
        // near an edge counts as in (walls sit right on the footprint line)
        const m2 = m * m;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const xi = r[i][0], zi = r[i][1], ex = r[j][0] - xi, ez = r[j][1] - zi, l2 = ex * ex + ez * ez || 1;
            const t = Math.max(0, Math.min(1, ((x - xi) * ex + (z - zi) * ez) / l2));
            const dx = x - (xi + ex * t), dz = z - (zi + ez * t);
            if (dx * dx + dz * dz < m2) return true;
        }
        return false;
    }

    /** Takes the old buildings out of the map's tile meshes: triangles above the ground that lie inside a footprint. */
    carve(tiles) {
        for (const _ of this.carveSteps(tiles)) { /* all at once */ }
    }

    /** carve(), a tile at a time: yields after each, so a loader can give the page back between them. */
    *carveSteps(tiles) {
        if (!Array.isArray(tiles) || !tiles.length || this._carved || !this.buildings.length) return;
        this._carved = true;
        const M = RB_CONFIG.CARVE_MARGIN, G = this._G;
        const v = new THREE.Vector3(), box = new THREE.Box3();
        const xs = [0, 0, 0], ys = [0, 0, 0], zs = [0, 0, 0];
        const near = (x, z) => this._grid.get(Math.floor(x / G) * 100003 + Math.floor(z / G));
        for (const mesh of tiles) {
            const geo = mesh.geometry;
            if (!geo || !geo.index || !geo.attributes.position) continue;
            const pos = geo.attributes.position, idx = geo.index.array;
            mesh.updateWorldMatrix(true, false);
            // (the map's tiles sit at the origin, or at their own anchor far out (mapLoader.js _buildTileMesh): read their
            // positions straight plus that offset, no matrix per vertex)
            const me = mesh.matrixWorld.elements;
            const moved = me[0] === 1 && me[5] === 1 && me[10] === 1 && !me[1] && !me[2] && !me[4] && !me[6] && !me[8] && !me[9];
            const plain = !pos.isInterleavedBufferAttribute && pos.itemSize === 3 && !pos.normalized && (moved || mesh.matrixWorld.equals(IDENTITY));
            const ox = plain ? me[12] : 0, oy = plain ? me[13] : 0, oz = plain ? me[14] : 0;
            const P = pos.array;
            const ranges = geo.groups.length ? geo.groups.map((gr) => ({ start: gr.start, count: gr.count, materialIndex: gr.materialIndex }))
                : [{ start: 0, count: idx.length, materialIndex: 0 }];
            const out = new idx.constructor(idx.length);
            let n = 0, changed = false;
            const groups = [];
            const mats = [].concat(mesh.material);
            for (const rg of ranges) {
                const from = n;
                // (OSM2World's own building faces go at any height: a flat roof cap left 0.4 m up showed through a floor)
                const mat = mats[rg.materialIndex], buildingFace = !!(mat && /^(ROOF|BUILDING)_/.test(mat.name || ''));
                for (let t = rg.start; t < rg.start + rg.count; t += 3) {
                    // (a dense downtown tile is ~700k triangles: a breath every few thousand, not only between tiles)
                    if ((t - rg.start) % 24000 === 23997) yield;
                    const a = idx[t], b2 = idx[t + 1], c = idx[t + 2];
                    if (plain) {
                        xs[0] = P[a * 3] + ox; ys[0] = P[a * 3 + 1] + oy; zs[0] = P[a * 3 + 2] + oz;
                        xs[1] = P[b2 * 3] + ox; ys[1] = P[b2 * 3 + 1] + oy; zs[1] = P[b2 * 3 + 2] + oz;
                        xs[2] = P[c * 3] + ox; ys[2] = P[c * 3 + 1] + oy; zs[2] = P[c * 3 + 2] + oz;
                    } else {
                        let i = 0;
                        for (const kk of [a, b2, c]) {
                            v.fromBufferAttribute(pos, kk).applyMatrix4(mesh.matrixWorld);
                            xs[i] = v.x; ys[i] = v.y; zs[i] = v.z; i++;
                        }
                    }
                    // inside a footprint first (cheap, and false for most of the map), then the ground under it: the
                    // ground lookup for every triangle of the map was seconds of the load on the main thread
                    let drop = false;
                    const cands = near((xs[0] + xs[1] + xs[2]) / 3, (zs[0] + zs[1] + zs[2]) / 3);
                    if (cands) {
                        for (const bb of cands) {
                            if (this._inside(bb, xs[0], zs[0], M) && this._inside(bb, xs[1], zs[1], M) && this._inside(bb, xs[2], zs[2], M)) { drop = true; break; }
                        }
                    }
                    if (drop && !buildingFace) {
                        let top = -Infinity;
                        for (let k = 0; k < 3; k++) top = Math.max(top, ys[k] - (this.ground ? this.ground(xs[k], zs[k]) : 0));   // (above the ground under it)
                        drop = top > 0.7;
                    }
                    if (drop) { changed = true; continue; }
                    out[n++] = a; out[n++] = b2; out[n++] = c;
                }
                groups.push({ start: from, count: n - from, materialIndex: rg.materialIndex });
            }
            void box;
            if (changed) {
                geo.boundsTree = null;
                geo.setIndex(new THREE.BufferAttribute(out.slice(0, n), 1));
                if (ranges.length > 1 || geo.groups.length) { geo.clearGroups(); for (const gr of groups) geo.addGroup(gr.start, gr.count, gr.materialIndex); }
            }
            yield;
        }
    }

    /** Builds the merged meshes (one per cell and material) into `scene`. */
    build(scene) {
        for (const _ of this.buildSteps(scene)) { /* all at once */ }
    }

    /** build(), a cell at a time: yields after each (the town is only added to the scene once it's all built). */
    *buildSteps(scene) {
        if (this._built || !this.buildings.length) return;
        this._built = true;
        const { mats, lights } = makeMaterials();
        this.mats = mats;          // (Chinese Mode recolours the roofs and trim)
        this._lights = lights;
        this._signMat = mats.sign;
        const C = RB_CONFIG.CELL;
        const byCell = new Map();
        for (const b of this.buildings) {
            // look.own: the building gets meshes of its own (the spawn house: its windows look out past it, so it's hidden for that)
            const k = b.a.own ? `own_${b.id}` : Math.floor(b.cx / C) * 100003 + Math.floor(b.cz / C);
            let l = byCell.get(k);
            if (!l) byCell.set(k, (l = { cx: (Math.floor(b.cx / C) + 0.5) * C, cz: (Math.floor(b.cz / C) + 0.5) * C, list: [], own: b.a.own ? String(b.id) : null }));
            l.list.push(b);
        }
        for (const cell of byCell.values()) {
            const acc = new Acc();
            for (const b of cell.list) {
                const mark = this._mark(acc);
                try { buildBuilding(acc, b); } catch (e) { console.warn('[Buildings] skipped', b.id, e); }   // one bad look must not take the whole town with it
                this._raise(acc, mark, b);
            }
            const group = new THREE.Group();
            group.name = 'rb_cell';
            for (const [key, o] of acc.m) {
                if (!o.idx.length) continue;
                const mesh = new THREE.Mesh(toGeometry(o), mats[key]);
                // walls, roofs, cornices and awnings throw the sun's shadow onto the street and each other (signs and glass sit on the walls)
                mesh.castShadow = key !== 'sign' && key !== 'glass';
                mesh.receiveShadow = true;
                mesh.matrixAutoUpdate = false;
                group.add(mesh);
                this.stats.triangles += o.idx.length / 3;
            }
            for (const b of cell.own ? [] : this.loose) {
                if (Math.floor(b.cx / C) * 100003 + Math.floor(b.cz / C) !== Math.floor(cell.cx / C) * 100003 + Math.floor(cell.cz / C)) continue;
                const cc = classify(b);
                const mark = this._mark(acc);
                for (const py of b.a.pylons) buildPylon(acc, b, cc, py, cc.wall);
                this._raise(acc, mark, b);
            }
            group.userData.cx = cell.cx;
            group.userData.cz = cell.cz;
            if (cell.own) this.own.set(cell.own, group);
            group.matrixAutoUpdate = false;
            this.cells.push(group);
            this.root.add(group);
            yield;
        }
        this.stats.cells = this.cells.length;
        this.lots = this.buildings.filter((b) => b.lot).map((b) => b.lot);
        this.root.matrixAutoUpdate = false;
        scene.add(this.root);
        this.root.updateMatrixWorld(true);
        this.root.matrixWorldAutoUpdate = false;   // nothing in it moves: the renderer's per-frame walk skips it
    }

    /** How far each material's vertex list has got (before a building is added). */
    _mark(acc) {
        const m = new Map();
        for (const [k, o] of acc.m) m.set(k, o.pos.length);
        return m;
    }

    /**
     * Raises what was added since `mark` onto the ground (this.ground, terrain.js): the whole building by the lowest
     * ground under its footprint, so walls stay plumb and the uphill side runs into the slope (walls start below ground).
     */
    _raise(acc, mark, b) {
        if (!this.ground) return;
        let lo = Infinity;
        for (const [x, z] of b.ring) lo = Math.min(lo, this.ground(x, z));
        if (!Number.isFinite(lo) || lo === 0) return;
        b.groundY = lo;
        for (const [k, o] of acc.m) for (let i = (mark.get(k) || 0) + 1; i < o.pos.length; i += 3) o.pos[i] += lo;
    }

    /** Lights the windows at night and hides cells that are far away. */
    update(camera, nightFactor = 0, dt = 1 / 60, viewDistance = Infinity) {
        if (!this._built) return;
        const e = nightFactor * RB_CONFIG.NIGHT_LIGHT;
        for (const m of this._lights) m.emissiveIntensity = e;
        if (this._signMat) this._signMat.emissiveIntensity = 0.15 + nightFactor * 0.6;
        this._visT -= dt;
        if (this._visT > 0) return;
        this._visT = 0.5;
        // past the fog's far plane everything is drawn in the fog colour, so cells wholly beyond it are skipped (no pixel changes).
        // game.html fogs by distance from the eye (its fog_vertex patch); with three.js's own depth fog the corners of a wide
        // view were only ~cos(55°) of the distance into it, hence 1.75 then. A cell is kept while any corner of it could still
        // be inside (centre distance minus half its diagonal)
        const far = Math.min(RB_CONFIG.SHOW_DIST, viewDistance * fogSpread()) + RB_CONFIG.CELL * 0.71;
        for (const g of this.cells) g.visible = Math.hypot(g.userData.cx - camera.position.x, g.userData.cz - camera.position.z) < far;
    }
}
