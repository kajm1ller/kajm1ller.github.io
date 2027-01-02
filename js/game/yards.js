/**
 * js/game/yards.js
 *
 * What people keep round their houses, by the time of year, the day of the week and the weather: forty kinds of thing, each
 * house with its own few (models: yardModels.js). Still things are one draw (clutter.js); what moves, glows, smokes or makes
 * a noise is done here.
 *   Which house has what comes from where it stands (`yardOf`), when it's out from the calendar (`OUT`).
 *
 *   const yards = new Yards(scene, sounds, { homes: () => homes.list, ground, soft(x, z), clear(x, z, r), lane(x, z), town(x, z) (in Bowling Green), trees(x, z, r), power(x, z), lamps: lampField, solid(id, x, z, r, h) });
 *   yards.update(dt, { eye, you: { x, z, speed, car }, hour, day, month, date, temp, darkness, light, rain, snow, wind: { x, z }, windK (0..1), cars, inside, fog })
 */
import * as THREE from 'three';
import { Sprites, Copies, Birds, clamp, R, ease, hash, hash2, hours } from './lifeKit.js';
import { Clutter, Cloth, Bits, usFlag, lettering, boards, paint } from './clutter.js';
import { yardModels, rocker, swingSeat, tyreRope, tyreRing, chime, robotMower, ghost, santa, catGeometry } from './yardModels.js';
import { perched } from './critters.js';

export const YARDS = { RANGE: 120, BIN_DAY: 2, SALE_DAY: 6, CAT: 5 };
const summer = (o) => o.month >= 5 && o.month <= 8, warm = (o) => o.month >= 3 && o.month <= 9;
const halloween = (o) => (o.month === 9 && o.date >= 5) || (o.month === 10 && o.date <= 3), xmas = (o) => o.month === 11 || (o.month === 0 && o.date <= 6);
/** When each thing's out: o = { month, date, hour, day (whole game days), temp, rain, snow, darkness, windK }. */
export const OUT = {
    bins: (o) => (o.day % 7 === YARDS.BIN_DAY && o.hour < 18) || (o.day % 7 === YARDS.BIN_DAY - 1 && o.hour >= 18),
    binsHome: (o) => !OUT.bins(o),
    emptied: (o) => o.day % 7 === YARDS.BIN_DAY && o.hour >= 9.5 && o.hour < 18,
    paper: (o) => o.hour > 5 && o.hour < 10.5, parcel: (o) => o.hour > 11 && o.hour < 21 && o.rain < 0.3,
    washing: (o) => o.temp > 52 && o.rain < 0.02 && o.snow < 0.05 && o.hour > 8.5 && o.hour < 19,
    grill: () => true, cooking: (o) => o.temp > 58 && o.rain < 0.03 && o.hour > 17 && o.hour < 20.4,
    pumpkin: halloween, ghost: halloween, wreath: xmas, inflatable: xmas,
    sale: (o) => o.day % 7 === YARDS.SALE_DAY && o.month >= 4 && o.month <= 8 && o.hour > 8 && o.hour < 16 && o.rain < 0.05,
    veg: (o) => o.month >= 4 && o.month <= 9, tulips: (o) => o.month === 3 || o.month === 4, blooms: summer, leaves: (o) => o.month === 9 || (o.month === 10 && o.date < 28),
    mower: (o) => warm(o) && o.rain < 0.03 && o.temp > 50 && o.hour > 9 && o.hour < 18,
    zapper: (o) => summer(o) && o.darkness > 0.5, patio: (o) => o.month >= 4 && o.month <= 9 && o.darkness > 0.45 && o.hour > 17 && o.hour < 23.6,
    fire: (o) => o.temp > 34 && o.temp < 72 && o.rain < 0.02 && o.windK < 0.5 && o.hour > 19 && o.hour < 23.5,
    pool: (o) => summer(o) && o.temp > 70, toys: (o) => warm(o) && o.snow < 0.05, shovel: (o) => o.snow > 0.12, rocker: (o) => o.snow < 0.3, cat: (o) => o.rain < 0.1 && o.temp > 25,
    gnome: (o) => o.snow < 0.5, flamingo: (o) => warm(o) && o.snow < 0.1
};
/** How likely a house is to have each. */
export const ODDS = {
    mailbox: 0.85, bins: 0.8, hoop: 0.16, flag: 0.3, rocker: 0.32, chimes: 0.24, gnome: 0.14, flamingo: 0.09, feeder: 0.34, trampoline: 0.11, swings: 0.13, toys: 0.24, grill: 0.5, washing: 0.14, dish: 0.28, ac: 0.72, pumpkin: 0.5, ghost: 0.14,
    inflatable: 0.13, wreath: 0.4, sign: 0.05, sale: 0.05, wood: 0.5, kennel: 0.35, veg: 0.22, beds: 0.45, leaves: 0.3, mower: 0.05, zapper: 0.16, path: 0.24, parcel: 0.16, paper: 0.22, patio: 0.17, fire: 0.16, pool: 0.1, bell: 0.34, cat: 0.15, spout: 0.8, shovel: 0.6, tyre: 0.25
};
/** What the house at (x, z) goes in for. */
export function yardOf(x, z) {
    const s = hash2(x, z) * 613, out = {};
    Object.keys(ODDS).forEach((k, i) => { out[k] = hash(s + i * 17.31) < ODDS[k]; });
    return out;
}
/** A flag, a swing, a chime: how hard the wind has hold of it (0..1). */
export const stir = (w) => ease(0.05, 0.7, w);

const CATS = [0x1b1a1a, 0xb8703a, 0x77726c, 0xe6e2da, 0x59483a].map((h) => new THREE.Color(h)), WASH = [0xf0eee8, 0x3e68a8, 0xc24a3a, 0xe2c65a, 0x6a8a5a, 0xe9e6f0, 0x35363c].map((h) => new THREE.Color(h)), ORANGE = new THREE.Color(0xe0581c), PLAIN = new THREE.Color(0xffffff);
const FINCH = [0xc2a13a, 0x6b6660, 0x9a3a30, 0x3a4a5c].map((h) => new THREE.Color(h)), LEAF = [[0.72, 0.32, 0.08], [0.8, 0.5, 0.12], [0.62, 0.16, 0.08], [0.78, 0.6, 0.15]];
const NOTES = [784, 880, 1046.5, 1174.7, 1318.5], TRILL = [['sine', 0, 4300, 3500, 0.06, 0.06], ['sine', 0.09, 4600, 3700, 0.06, 0.06], ['sine', 0.18, 4200, 3300, 0.09, 0.05]], ZAP = [['n', 0, 4200, 2600, 0.09, 0.6, 0.8], ['sawtooth', 0, 120, 120, 0.1, 0.16]];
const FLIT = Array.from({ length: 5 }, (_, i) => ['n', i * 0.045, 1500, 900, 0.035, 0.2, 1]), HISS = [['n', 0, 5200, 4200, 0.5, 0.16, 0.7]], CRUNCH = [['n', 0, 3600, 1600, 0.4, 0.6, 0.6], ['n', 0.1, 2600, 1800, 0.4, 0.35, 0.7]], MEOW = [['sawtooth', 0, 520, 760, 0.18, 0.05], ['sawtooth', 0.16, 760, 430, 0.34, 0.05]];
const DRIP = [['sine', 0, 1500, 900, 0.03, 0.05], ['n', 0, 2600, 1800, 0.02, 0.1, 2]], POP = [['n', 0, 2200, 1200, 0.02, 0.5, 1.5]];

export class Yards {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        this.M = yardModels();
        this.still = new Clutter(scene, 'yard_things');
        const P = paint({ name: 'YardMoving' }), C = (g, n, name, o = {}) => new Copies(scene, g, P, n, name, { shadow: true, ...o });
        this.rockers = C(rocker(), 30, 'rocking_chairs'); this.seats = C(swingSeat(), 40, 'swing_seats'); this.ropes = C(tyreRope(), 12, 'tyre_swing_ropes'); this.rings = C(tyreRing(), 12, 'tyre_swings'); this.chimes = C(chime(), 24, 'wind_chimes');
        this.mowers = C(robotMower(), 8, 'robot_mowers'); this.ghosts = C(ghost(), 40, 'ghosts'); this.santas = new Copies(scene, santa(), paint({ name: 'Inflatable', emissive: 0x3a1410 }), 14, 'inflatables', { shadow: true });
        this.cats = C(catGeometry(false), 14, 'cats', { color: true }); this.catRun = C(catGeometry(true), 14, 'cats_running', { color: true }); this.finches = C(perched(), 40, 'feeder_birds', { color: true }); this.finchUp = new Birds(scene, 40, 'feeder_birds_up');
        this.flags = new Cloth(scene, 40, 'porch_flags', { map: usFlag() }); this.pennants = new Cloth(scene, 30, 'porch_pennants'); this.sheets = new Cloth(scene, 90, 'washing', { hung: true });
        this.boards = boards(scene, lettering([['FOR SALE', 0.28, 50, '#b3201c'], ['By Owner', 0.55, 34], ['419-555-0142', 0.8, 32]], { edge: '#b3201c' }), 0.85, 0.55, 10, 'for_sale');
        this.sales = boards(scene, lettering([['GARAGE', 0.3, 56], ['SALE', 0.68, 64, '#c02418']], { back: '#f3e04a' }), 0.9, 0.56, 6, 'garage_sale');
        this.sets = [this.rockers, this.seats, this.ropes, this.rings, this.chimes, this.mowers, this.ghosts, this.santas, this.cats, this.catRun, this.finches, this.flags, this.pennants, this.sheets, this.boards, this.sales];
        this.glow = new Sprites(scene, { capacity: 1400, name: 'yard_lights', far: 200 });
        this.smoke = new Bits(scene, 'yard_smoke', { capacity: 260, puff: true }); this.water = new Bits(scene, 'yard_water', { capacity: 900, far: 90 }); this.embers = new Bits(scene, 'yard_embers', { capacity: 120, additive: true }); this.chaff = new Bits(scene, 'yard_leaves', { capacity: 260, far: 120 });
        this.was = ''; this.t = 0; this.checkT = 0; this.redo = 0; this.list = []; this.wetEaves = 0; this.stood = new Set();
        this.count = { homes: 0, things: 0, chimes: 0, zaps: 0, cats: 0, piles: 0, birds: 0 };
    }

    // ---- where things go round a house ----
    _yard(H) {
        const b = H.b, D = b.door, E = this.env, has = yardOf(b.cx, b.cz), still = [], L = {}, Y = { has, still, live: L };
        if (!D) return Y;
        const nx = D.nx, nz = D.nz, tx = -nz, tz = nx, seed = H.k.seed, sgn = seed < 0.5 ? -1 : 1, taken = [];
        let back = 0, lo = 0, hi = 0;
        for (const [x, z] of b.ring) { const s = (x - D.x) * tx + (z - D.z) * tz; back = Math.min(back, (x - D.x) * nx + (z - D.z) * nz); lo = Math.min(lo, s); hi = Math.max(hi, s); }
        // (out: facing the street, a model's front being its -z; toHouse: the other way)
        const mid = (lo + hi) / 2, out = Math.atan2(-nx, -nz), toHouse = out + Math.PI;
        // (o: metres in front of the door, or behind the house if negative; s: along the front)
        const P = (o, s) => { const k = o < 0 ? back + o : o; return { x: D.x + nx * k + tx * s, z: D.z + nz * k + tz * s }; };
        const fits = (q, r, soft = true) => {
            if (taken.some((t) => Math.hypot(t.x - q.x, t.z - q.z) < t.r + r)) return null;
            if (soft) for (const [a, c] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) if (!E.soft(q.x + a * 0.8, q.z + c * 0.8)) return null;
            if (!E.clear(q.x, q.z, r)) return null;
            const y = E.ground(q.x, q.z);
            return Number.isFinite(y) ? { x: q.x, z: q.z, y, r } : null;
        };
        const find = (r, spots, soft) => { for (const [o, s] of spots) { const q = fits(P(o, s), r, soft); if (q) { taken.push(q); return q; } } return null; };
        const front = (k) => [[3.2 + k, hi - 1], [3.2 + k, lo + 1], [5 + k, hi * 0.6], [5 + k, lo * 0.6], [2.4, hi * 0.8], [2.4, lo * 0.8]], rear = (k) => [[-k, mid], [-k, mid + 3.5], [-k, mid - 3.5], [-k - 3.5, mid], [-k - 3.5, hi - 1], [-k - 3.5, lo + 1], [-k - 6, mid]];
        const put = (k, m, q, yaw = 0, o = {}) => { if (q) still.push({ k, geo: this.M[m], x: q.x, y: q.y, z: q.z, yaw, ...o }); return q; };
        const near = (o, s, dy = 0) => ({ ...P(o, s), y: H.y + dy }), solid = (q, r, h) => { if (q) (L.solid || (L.solid = [])).push([q.x, q.z, r, h]); };
        const co = Math.cos(out), so = Math.sin(out), turned = (q, x, z) => ({ x: q.x + x * co + z * so, z: q.z - x * so + z * co });
        // ---- the big things first, behind the house ----
        if (has.trampoline) solid(put('trampoline', 'trampoline', find(2, rear(4))), 1.6, 1);
        if (has.swings) { const q = put('swings', 'swings', find(2, rear(4.5)), out); if (q) L.swings = [-0.75, 0.75].map((s) => ({ ...turned(q, s, 0), y: q.y + 2.22, yaw: out, p: seed * 9 + s })); }
        if (has.washing) {
            const q = put('line', 'line', find(2.7, rear(4)), out);
            if (q) {
                L.wash = [];
                for (const r of [-0.45, 0.45]) for (let s = -2.3, i = 0; s < 2; i++) {
                    const w = 0.45 + hash(seed * 31 + i + r) * 0.9;
                    if (s + w > 2.4) break;
                    if (hash(seed * 57 + i * 3 + r) < 0.8) L.wash.push({ ...turned(q, s + w / 2, r), y: q.y + 2.05, yaw: out, w, h: 0.5 + hash(seed + i * 7) * 0.8, c: WASH[Math.floor(hash(seed * 91 + i) * 7)] });
                    s += w + 0.12;
                }
            }
        }
        if (has.patio) {
            const q = put('patio', 'patio', find(1.8, [[-1.9, mid], [-1.9, mid + 3], [-1.9, mid - 3], [-3.5, mid]], false), toHouse + Math.PI);
            if (q) {
                L.patio = []; L.patioAt = { x: q.x, y: q.y, z: q.z };
                for (const [ax, az, bx, bz] of [[-2, -1.6, 2, -1.6], [-2, -1.6, -1.5, 1.4], [2, -1.6, 1.5, 1.4]]) for (let i = 0; i <= 12; i++) { const u = i / 12, p = turned(q, ax + (bx - ax) * u, az + (bz - az) * u); L.patio.push([p.x, q.y + 2.45 - u * (1 - u), p.z]); }
            }
        }
        if (has.fire) { const q = put('pit', 'fire', find(1.9, rear(5.5))); if (q) L.fire = q; }
        if (has.veg) put('veg', 'veg', find(1.3, rear(3.5)), out);
        if (has.kennel && H.k.dog) put('kennel', 'kennel', find(0.7, rear(2.2)), toHouse + sgn * 0.3);
        if (has.pool) put('pool', 'pool', find(1, rear(3.2)));
        if (has.zapper) { const q = put('zapperPole', 'zapper', find(0.4, rear(2.6))); if (q) L.zapper = { x: q.x + 0.25, y: q.y + 1.66, z: q.z, t: R(2, 9), on: 0 }; }
        if (has.grill) { const q = find(0.5, [[-1.1, mid + sgn * 2.4], [-1.1, mid - sgn * 2.4], [-1.6, mid]], false); if (q) { put('grill', 'grill', q, toHouse); put('cooking', 'grillOpen', q, toHouse); L.grill = { ...q, w: 0 }; } }
        // ---- against the walls ----
        const walls = H.walls.filter((w) => !w.front && w.L > 2.2), at = (w, u, off) => ({ x: w.x0 + w.ux * w.L * u + w.nx * off, z: w.z0 + w.uz * w.L * u + w.nz * off }), yawOf = (w) => Math.atan2(-w.nx, -w.nz);
        const beside = (i, u, off, r) => { for (let k = 0; k < 4 && walls.length; k++) { const w = walls[Math.floor(hash(seed * 13 + i + k * 5) * walls.length)], q = fits(at(w, u, off), r, false); if (q) { taken.push(q); return { ...q, yaw: yawOf(w) }; } } return null; };
        if (has.ac) { const q = beside(1, 0.35, 0.75, 0.3); if (q) { put('ac', 'ac', q, q.yaw); L.ac = q; } }
        if (has.wood && H.k.fire) { const q = beside(2, 0.6, 0.42, 0.2); if (q) put('wood', 'wood', q, q.yaw); }
        if (has.dish && walls.length) { const w = walls[Math.floor(hash(seed * 13 + 3) * walls.length)]; put('dish', 'dish', { ...at(w, 0.15, 0.06), y: H.eave - 0.25 }, yawOf(w)); }
        if (has.spout) {
            L.spouts = [];
            for (const w of H.walls.filter((q) => q.L > 3).slice(0, 4)) {
                const q = at(w, 0.2 / w.L, 0.05), h = H.eave - 0.15 - H.y;
                if (h < 1.5) continue;
                // (a metre of pipe, as many as it takes)
                for (let y = 0.1; y < h; y++) put('spout', 'spout', { ...q, y: H.y + Math.min(y, h - 1) }, yawOf(w));
                put('spout', 'spoutFoot', { ...q, y: H.y }, yawOf(w));
                L.spouts.push({ x: q.x + w.nx * 0.34, y: H.y + 0.08, z: q.z + w.nz * 0.34, nx: w.nx, nz: w.nz, n: 0 });
            }
        }
        // ---- by the door ----
        if (has.beds) { const q = find(0.9, [[0.9, sgn * 2.7], [0.9, -sgn * 2.7], [0.9, sgn * 4]]); put('tulips', 'tulips', q, out); put('blooms', 'blooms', q, out); }
        if (has.pumpkin) {
            put('pumpkin', 'face', near(0.75, sgn * 0.95), out + sgn * 0.15, { s: 1.15 });
            if (seed > 0.3) put('pumpkin', 'pumpkin', near(0.7, sgn * 1.4), 1, { s: 0.9 });
            if (seed > 0.6) put('pumpkin', 'face', near(0.7, -sgn), out, { s: 0.85 });
            L.jack = [near(0.96, sgn * 0.95, 0.17), ...(seed > 0.6 ? [near(0.88, -sgn, 0.13)] : [])];
        }
        if (has.wreath) put('wreath', 'wreath', near(0.13, 0, 1.55), out);
        if (has.parcel) put('parcel', 'parcel', near(0.6, -sgn * 0.55), out + 0.3);
        if (has.bell) { put('bell', 'bell', near(0.05, sgn * 0.72, 1.2), out); L.bell = near(0.08, sgn * 0.72, 1.235); }
        if (has.shovel) put('shovel', 'shovel', near(0.32, sgn * 0.98), out);
        if (has.rocker) { const q = fits(P(1.0, -sgn * 1.9), 0.3, false); if (q) { taken.push(q); L.rocker = { ...q, yaw: out + sgn * 0.12 }; } }
        if (has.flag) { const q = near(0.1, -sgn * 1.75); put('pole', 'pole', q, out); L.flag = { ...near(0.95, -sgn * 1.75, 2.72), us: seed < 0.72, yaw: out }; }
        if (has.chimes) L.chime = { ...near(0.45, sgn * 1.35, 2.25), t: R(0, 2) };
        if (has.cat) { const h = near(0.9, -sgn * 1.35); L.cat = { ...h, home: h, yaw: out, c: CATS[Math.floor(seed * 5)], run: 0 }; }
        // ---- out on the front lawn ----
        if (has.leaves) { const q = put('leaves', 'leaves', find(1.2, front(2)), seed * 6); if (q) L.pile = { ...q, e: still[still.length - 1] }; }
        if (has.inflatable) { const q = find(0.9, front(1.5)); if (q) L.santa = { ...q, yaw: out, k: 0 }; }
        if (has.toys) { put('toys', 'toys', find(1, front(0.5)), seed * 6); const q = find(0.5, front(3)); if (q) put('toys', seed < 0.5 ? 'bikeRed' : 'bikeBlue', { ...q, y: q.y + 0.05 }, seed * 6, { roll: 1.45 }); }
        if (has.gnome) put('gnome', 'gnome', find(0.2, [[1.3, sgn * 2], [1.6, sgn * 3]]), out);
        if (has.flamingo) for (let i = 0; i < 2 + seed * 3; i++) put('flamingo', 'flamingo', find(0.25, [[3 + i * 0.5, sgn * (2 + i * 0.8)], [2.2, sgn * (2 + i)]]), out + (hash(seed + i) - 0.5) * 2);
        if (has.feeder) { const q = put('feeder', 'feeder', find(0.4, [...front(1), ...rear(3)])); if (q) L.feeder = { x: q.x + 0.32, y: q.y + 1.55, z: q.z, list: [] }; }
        if (has.sale) { const q = put('sale', 'saleTables', find(1.7, [[3.5, sgn * 2], [3.5, 0], [5, sgn * 2]], false), out); if (q) L.sale = q; }
        if (has.path) { L.path = []; for (let i = 0; i < 5; i++) for (const s of [-0.95, 0.95]) { const q = P(1.4 + i * 1.5, s), y = E.soft(q.x, q.z) ? E.ground(q.x, q.z) : NaN; if (Number.isFinite(y)) { put('path', 'path', { ...q, y }); L.path.push([q.x, y + 0.32, q.z]); } } }
        if (has.paper) { const q = P(3 + seed * 3, sgn * 0.6), y = E.ground(q.x, q.z); if (Number.isFinite(y)) put('paper', 'paper', { ...q, y }, seed * 6); }
        if (has.mower) { const q = put('dock', 'dock', find(0.4, [[1.2, sgn * 3.4], [1.2, -sgn * 3.4]]), out); if (q) L.mower = { x: q.x, y: q.y, z: q.z, yaw: out, turn: 0, way: 1, hx: q.x, hz: q.z }; }
        if (has.ghost) L.ghosts = E.trees(b.cx, b.cz, 22).filter((t) => t.h > 5).slice(0, 2).flatMap((t) => [0, 1, 2].map((i) => { const a = i * 2.1 + seed * 6, r = Math.min(2.4, t.r * 0.6 + 0.6); return { x: t.x + Math.cos(a) * r, y: t.y + 2.5 + hash(i + seed) * 0.8, z: t.z + Math.sin(a) * r, p: a }; }));
        if (has.tyre) { const t = E.trees(b.cx, b.cz, 20).find((q) => q.h > 9); if (t) { const a = seed * 6.28, x = t.x + Math.cos(a) * 1.5, z = t.z + Math.sin(a) * 1.5, y = E.ground(x, z); if (Number.isFinite(y) && E.clear(x, z, 0.4)) L.tyre = { x, y: y + 3.6, z, len: 2.7, yaw: a }; } }
        // ---- out by the road: the first grass back from it ----
        const lane = E.lane(D.x + nx * 8, D.z + nz * 8);
        if (!lane) return Y;
        const verge = (side, inset) => {
            const q0 = P(3, side), dx = q0.x - lane.x, dz = q0.z - lane.z, fx = -Math.sin(lane.yaw), fz = -Math.cos(lane.yaw), al = dx * fx + dz * fz, lx = lane.x + fx * al, lz = lane.z + fz * al, vx = q0.x - lx, vz = q0.z - lz, d = Math.hypot(vx, vz);
            if (d < 4 || d > 40) return null;
            for (let s = 1.6; s < d; s += 0.25) {
                if (!E.soft(lx + vx / d * s, lz + vz / d * s)) continue;
                const x = lx + vx / d * (s + inset), z = lz + vz / d * (s + inset), y = E.ground(x, z);
                return Number.isFinite(y) && E.soft(x, z) && E.clear(x, z, 0.3) ? { x, z, y, yaw: Math.atan2(vx, vz) } : null;
            }
            return null;
        };
        if (E.town(b.cx, b.cz)) {
            if (has.mailbox) { const q = verge(lo * 0.5 + sgn * 1.2, 0.35); if (q) { put(seed > 0.7 ? 'mailDown' : 'mailbox', 'mailbox', q, q.yaw); if (seed > 0.7) put('mailFlag', 'mailboxUp', q, q.yaw); } }
            if (has.bins) for (const [i, m] of [[0, 'bin'], [1, 'binBlue']]) {
                const q = verge(hi * 0.7 + i * 0.85, 0.45), h = beside(6 + i, 0.8, 0.5, 0.25);
                if (q) { put('bins', m, q, q.yaw + (hash(seed + i) - 0.5) * 0.3); put('emptied', m + 'Open', q, q.yaw + (hash(seed * 3 + i) - 0.5) * 2.2); }
                if (h) put('binsHome', m, h, h.yaw);
            }
        }
        if (has.sign) { const q = verge(mid, 1.1); if (q) { put('sign', 'saleSign', q, q.yaw); L.sign = q; } }
        if (L.sale) { const q = verge(sgn * 2, 0.8); if (q) L.saleSign = q; }
        if (has.hoop) put('hoop', 'hoop', find(0.6, [[4.5, hi + 2], [4.5, lo - 2], [5, hi * 0.9], [5, lo * 0.9]], false), out);
        return Y;
    }

    update(dt, o) {
        this.t += dt;
        if ((this.checkT -= dt) < 0) {
            this.checkT = 0.5;
            this.list = this.env.homes().filter((H) => H.d < YARDS.RANGE);
            let made = 0;
            for (const H of this.list) {
                // (a few at a time, and only once the ground and the grass are in: Homes has found its lawn)
                if (H.yard || made > 3 || !(H.lawn || (H.tries || 0) > 5)) continue;
                H.yard = this._yard(H); made++;
                for (const [x, z, r, h] of H.yard.live.solid || []) { const id = `yard_${Math.round(x)}_${Math.round(z)}`; if (!this.stood.has(id)) { this.stood.add(id); this.env.solid(id, x, z, r, h); } }
            }
            const now = this.now = {}, post = o.hour > 7 && o.hour < 13;
            for (const k of Object.keys(OUT)) now[k] = !!(this.all || OUT[k](o));
            const shown = this.all ? { emptied: false, binsHome: false, grill: false, mailDown: false } : { ...now, grill: !now.cooking, bins: now.bins && !now.emptied, mailDown: !post, mailFlag: post };
            const key = this.list.map((H) => `${Math.round(H.x)}${H.yard ? 1 : 0}`).join() + Object.values(shown).map((v) => (v ? 1 : 0)).join('') + this.redo;
            if (key !== this.was && !this.still.todo) {
                this.was = key;
                const out = [];
                for (const H of this.list) if (H.yard) for (const e of H.yard.still) if (!e.gone && (shown[e.k] ?? true)) out.push(e);
                this.still.fill(out, o.eye);
                this.count.homes = this.list.length; this.count.things = out.length;
            }
        }
        this.still.step();
        this._moving(dt, o);
        this._lights(dt, o);
        this._waters(dt, o);
        this._noises(dt, o);
        for (const b of [this.smoke, this.water, this.embers, this.chaff]) b.update(dt, o);
    }

    _moving(dt, o) {
        const E = o.eye, N = this.now, t = this.t, w = stir(o.windK), aim = Math.atan2(-o.wind.z, o.wind.x);      // (a flag's +x, downwind)
        for (const s of this.sets) s.begin(E);
        this.finchUp.begin(E, 0.25 + 0.75 * o.light, o.fog);
        for (const c of [this.flags, this.pennants, this.sheets]) c.blow(t, o.windK);
        let mower = null, md = 45;
        for (const H of this.list) {
            const L = H.yard && H.yard.live, seed = H.k.seed;
            if (!L) continue;
            if (L.rocker && N.rocker) this.rockers.put(L.rocker.x, L.rocker.y, L.rocker.z, L.rocker.yaw, Math.sin(t * 2.1 + seed * 9) * (0.015 + 0.11 * w));
            if (L.swings) for (const s of L.swings) this.seats.put(s.x, s.y, s.z, s.yaw, Math.sin(t * 2.3 + s.p) * (0.02 + 0.22 * w));
            if (L.tyre) {
                const T = L.tyre, a = Math.sin(t * 1.75 + seed * 7) * (0.02 + 0.16 * w), k = Math.sin(a) * T.len;
                this.ropes.put(T.x, T.y, T.z, T.yaw, -a, 0, 1, T.len); this.rings.put(T.x + k * Math.sin(T.yaw), T.y - T.len * Math.cos(a), T.z + k * Math.cos(T.yaw), T.yaw, -a);
            }
            if (L.chime) this.chimes.put(L.chime.x, L.chime.y, L.chime.z, t * 0.2, Math.sin(t * 3.1 + seed * 5) * 0.22 * w, Math.sin(t * 2.7) * 0.2 * w);
            if (L.flag) { const F = L.flag; (F.us ? this.flags : this.pennants).put(F.x, F.y, F.z, w < 0.12 ? F.yaw + 1.57 : aim, 0, 0, F.us ? 1.25 : 0.8, F.us ? 0.72 : 1.05, 1, F.us ? PLAIN : ORANGE); }
            if (L.wash && N.washing) for (const s of L.wash) this.sheets.put(s.x, s.y, s.z, s.yaw, 0, 0, s.w, s.h, 1, s.c);
            if (L.ghosts && N.ghost) for (const g of L.ghosts) this.ghosts.put(g.x, g.y, g.z, Math.sin(t * 0.5 + g.p) * 1.2, Math.sin(t * 1.9 + g.p) * (0.05 + 0.4 * w), Math.sin(t * 1.3 + g.p) * (0.04 + 0.3 * w));
            if (L.sign) this.boards.put(L.sign.x, L.sign.y + 1.28, L.sign.z, L.sign.yaw, Math.sin(t * 2.4) * 0.12 * w);
            if (L.saleSign && N.sale) this.sales.put(L.saleSign.x, L.saleSign.y + 0.55, L.saleSign.z, L.saleSign.yaw);
            if (L.santa && (N.inflatable || L.santa.k > 0.02)) {
                // (blown up at dusk; a puddle of nylon on the lawn by day)
                const S = L.santa, up = N.inflatable && (this.all || o.hour > 16.5 || o.hour < 0.5) && this.env.power(S.x, S.z) > 0.5 ? 1 : 0, k = S.k += (up - S.k) * Math.min(1, dt * 0.25), f = 1 + (1 - k) * 0.35;
                this.santas.put(S.x, S.y, S.z, S.yaw, (1 - k) * 0.5 + Math.sin(t * 1.7) * 0.05 * (0.3 + w), Math.sin(t * 1.3 + 1) * 0.07 * (0.3 + 2 * w), f, 0.07 + 0.93 * k, f);
            }
            if (L.mower) {
                const Q = L.mower;
                if (N.mower) { this._mow(dt, o, Q); const d = Math.hypot(Q.x - E.x, Q.z - E.z); if (d < md) { md = d; mower = Q; } }
                this.mowers.put(Q.x, Q.y, Q.z, Q.yaw);
            }
            if (L.cat && (N.cat || L.cat.run > 0)) this._cat(dt, o, L.cat);
            if (L.feeder) this._feeder(dt, o, H, L.feeder);
            // wading through a pile of leaves, or driving through it
            if (L.pile && N.leaves && !L.pile.e.gone) {
                const hit = (x, z, v, r) => v > 2.2 && Math.hypot(x - L.pile.x, z - L.pile.z) < r;
                if (hit(o.you.x, o.you.z, o.you.speed, 1.1) || o.cars.some((c) => hit(c.position.x, c.position.z, Math.abs(c.speed || 0), 1.8))) this._burst(L.pile);
            }
        }
        for (const s of this.sets) s.end();
        this.finchUp.end();
        const P = mower && !o.inside ? this.sounds.place(mower.x, mower.z, 45) : null;
        this.sounds.loop('mower', { f: 420, q: 3 }).set(P ? P.gain * 0.07 : 0, P ? P.pan : 0);
    }
    /** Straight on till the grass ends, then off another way. */
    _mow(dt, o, Q) {
        if (Q.turn > 0) { Q.turn -= dt; Q.yaw += Q.way * dt * 1.5; return; }
        const s = Math.sin(Q.yaw), c = Math.cos(Q.yaw), x = Q.x - s * 0.55, z = Q.z - c * 0.55;
        if (!this.env.soft(x, z) || Math.hypot(x - Q.hx, z - Q.hz) > 15 || !this.env.clear(x, z, 0.3) || Math.hypot(x - o.you.x, z - o.you.z) < 0.7) { Q.turn = R(0.7, 1.8); Q.way = Math.random() < 0.5 ? 1 : -1; return; }
        Q.x -= s * 0.42 * dt; Q.z -= c * 0.42 * dt;
        const y = this.env.ground(Q.x, Q.z);
        if (Number.isFinite(y)) Q.y = y;
    }
    _burst(Q) {
        Q.e.gone = true; this.redo++; this.count.piles++;
        for (let i = 0; i < 130; i++) this.chaff.spawn({ x: Q.x + R(-0.9, 0.9), y: Q.y + R(0.05, 0.5), z: Q.z + R(-0.9, 0.9), vx: R(-2.4, 2.4), vy: R(1, 4.4), vz: R(-2.4, 2.4), T: R(1.6, 3.4), s: R(0.07, 0.13), g: 3.4, drag: 1.3, c: LEAF[i % 4], a: 1, floor: Q.y });
        this.sounds.play('leafpile', CRUNCH, { x: Q.x, z: Q.z, range: 40, level: 0.6 });
    }
    _cat(dt, o, c) {
        const Y = o.you, d = Math.hypot(Y.x - c.x, Y.z - c.z), near = Y.speed < 0.5 ? 1.2 : Y.speed < 1.7 ? YARDS.CAT * 0.5 : Y.speed < 3.4 ? YARDS.CAT : YARDS.CAT * 2.2;
        if (c.run <= 0 && d < near) {
            c.run = R(1.6, 2.4); c.way = Math.atan2(Y.x - c.x, Y.z - c.z) + R(-0.5, 0.5); this.count.cats++;
            if (Math.random() < 0.3) this.sounds.play('meow', MEOW, { x: c.x, z: c.z, range: 25, level: 0.5 });
        }
        if (c.run > 0) {
            c.run -= dt;
            const x = c.x - Math.sin(c.way) * 6.5 * dt, z = c.z - Math.cos(c.way) * 6.5 * dt, y = this.env.ground(x, z);
            if (this.env.clear(x, z, 0.25) && Number.isFinite(y)) { c.x = x; c.z = z; c.y = y; } else c.way += dt * 9;
            c.yaw = c.way;
            this.catRun.put(c.x, c.y + Math.abs(Math.sin(this.t * 17)) * 0.07, c.z, c.yaw, Math.sin(this.t * 17) * 0.14, 0, 1, 1, 1, c.c);
            return;
        }
        // (back home when you've gone; till then it sits and watches you)
        if (d > 45) { c.x = c.home.x; c.y = c.home.y; c.z = c.home.z; }
        if (d < 14) { const a = Math.atan2(c.x - Y.x, c.z - Y.z); c.yaw += (((a - c.yaw + Math.PI * 5) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 2.5); }
        this.cats.put(c.x, c.y, c.z, c.yaw, 0, 0, 1, 1, 1, c.c);
    }
    _feeder(dt, o, H, F) {
        const d = Math.hypot(F.x - o.you.x, F.z - o.you.z), scared = d < (o.you.speed > 3 ? 11 : 5.5), day = hours(o.hour, 6.5, 19) > 0.5 && o.rain < 0.2;
        if (H.d < 70 && day && !scared && F.list.length < 3 && Math.random() < dt * 0.35) F.list.push({ a: R(0, 6.28), t: 1, way: R(0, 6.28), c: FINCH[Math.floor(Math.random() * 4)], stay: R(5, 18) });
        for (let i = F.list.length - 1; i >= 0; i--) {
            const b = F.list[i], px = F.x + Math.cos(b.a) * 0.11, pz = F.z + Math.sin(b.a) * 0.11;
            if (b.off) { if ((b.t += dt / 1.3) > 1) { F.list.splice(i, 1); continue; } } else if (b.t > 0) b.t = Math.max(0, b.t - dt / 1.1);
            else if ((b.stay -= dt) < 0 || scared || !day) { b.off = true; b.t = 0.001; this.count.birds++; this.sounds.play('flit', FLIT, { x: F.x, z: F.z, range: 22, level: 0.3 }); }
            if (b.t <= 0) { this.finches.put(px, F.y, pz, Math.atan2(Math.cos(b.a), Math.sin(b.a)), Math.max(0, Math.sin(this.t * 7 + b.a * 5) - 0.6) * 1.3, 0, 0.62, 0.62, 0.62, b.c); continue; }
            const u = b.t * b.t * 11;
            this.finchUp.put(px + Math.cos(b.way) * u, F.y + u * 0.45 + 0.1, pz + Math.sin(b.way) * u, Math.atan2(-Math.cos(b.way), -Math.sin(b.way)) + (b.off ? 0 : Math.PI), 0, 0, 0.24, this.t * 60 + b.a, 0, 0.9, b.c.r, b.c.g, b.c.b);
        }
        if (F.list.length && d < 30 && Math.random() < dt * 0.12) this.sounds.play('trill', TRILL, { x: F.x, z: F.z, range: 34, level: 0.35, rate: R(0.85, 1.15) });
    }

    _lights(dt, o) {
        const S = this.glow, N = this.now, t = this.t, dark = ease(0.35, 0.7, o.darkness);
        // what lights the grass and the walls round it, in the field the shaders read
        const field = [], light = (q, y, range, r, g, b) => { if (field.length < 24) { const l = q.lamp || (q.lamp = { x: q.x, y: q.y + y, z: q.z, range, decay: 1.6, dx: 0, dz: 0, cone: -1, soft: 0.5, flat: 9, r, g, b }); field.push(l); } };
        S.begin(o.eye);
        for (const H of this.list) {
            const L = H.yard && H.yard.live;
            if (!L) continue;
            if (dark > 0.4 && H.d < 90) {
                if (L.fire && N.fire) light(L.fire, 0.7, 9, 7, 3, 0.9);
                if (L.patio && N.patio && this.env.power(H.x, H.z) > 0.5) light(L.patioAt, 2.2, 7, 3.4, 2.4, 1.2);
                if (L.jack && N.pumpkin && H.d < 50) light(L.jack[0], 0.15, 3.2, 2.2, 0.9, 0.16);
                if (L.santa && L.santa.k > 0.8) light(L.santa, 1.4, 6, 2.4, 0.9, 0.7);
            }
            const power = this.env.power(H.x, H.z) > 0.5;
            if (L.path && dark > 0 && o.snow < 0.5) for (const [x, y, z] of L.path) { S.add(x, y, z, 0.5, 1, 0.86, 0.6, 0.16 * dark); S.add(x, y, z, 0.09, 1, 0.95, 0.8, dark); }
            if (L.jack && N.pumpkin && dark > 0) for (const q of L.jack) { const f = (0.75 + 0.25 * Math.sin(t * 11 + q.x) * Math.sin(t * 7.3)) * dark; S.add(q.x, q.y, q.z, 0.8, 1, 0.42, 0.08, 0.6 * f); S.add(q.x, q.y, q.z, 0.26, 1, 0.66, 0.2, f); }
            if (L.patio && power && N.patio) for (const [x, y, z] of L.patio) { S.add(x, y, z, 0.3, 1, 0.7, 0.35, 0.3); S.add(x, y, z, 0.085, 1, 0.9, 0.68, 1); }
            if (L.santa && L.santa.k > 0.6 && dark > 0) S.add(L.santa.x, L.santa.y + 1, L.santa.z, 2.3, 1, 0.4, 0.3, 0.16 * dark);
            if (L.bell && power) { const d = Math.hypot(L.bell.x - o.you.x, L.bell.z - o.you.z), k = d < 3.2 ? 1 : d < 7 ? 0.35 : 0; if (k) S.add(L.bell.x, L.bell.y, L.bell.z, 0.075, 0.2, 0.5, 1, k); }
            if (L.zapper && power && N.zapper) {
                const Z = L.zapper;
                S.add(Z.x, Z.y, Z.z, 0.9, 0.3, 0.25, 1, 0.35); S.add(Z.x, Z.y, Z.z, 0.22, 0.62, 0.55, 1, 0.95);
                if ((Z.t -= dt) < 0) { Z.t = R(1.5, 14); Z.on = 0.1; if (H.d < 40) { this.count.zaps++; this.sounds.play('zap', ZAP, { x: Z.x, z: Z.z, range: 40, level: 0.5 }); } }
                if (Z.on > 0) { Z.on -= dt; S.add(Z.x, Z.y, Z.z, 1.1, 0.8, 0.85, 1, 0.9); }
            }
            if (L.fire && N.fire) {
                const F = L.fire;
                for (let i = 0; i < 14; i++) { const u = (t * (1.1 + hash(i) * 0.7) + hash(i * 3)) % 1, r = (1 - u) * 0.18; S.add(F.x + Math.sin(t * 5 + i * 2.1) * r, F.y + 0.16 + u * 0.8, F.z + Math.cos(t * 4.3 + i * 1.7) * r, 0.62 * (1 - u * 0.75), 1, 0.55 - 0.33 * u, 0.12 * (1 - u), 0.75 * (1 - u)); }
                S.add(F.x, F.y + 0.3, F.z, 4.2, 1, 0.45, 0.14, 0.16 + 0.03 * Math.sin(t * 13));
                if (H.d < 90 && (F.w = (F.w || 0) - dt) < 0) {
                    F.w = R(0.15, 0.5);
                    this.embers.spawn({ x: F.x, y: F.y + 0.4, z: F.z, vx: R(-0.3, 0.3), vy: R(1, 2.2), vz: R(-0.3, 0.3), T: R(1, 2.4), s: 0.035, drag: 0.5, c: [1, 0.5, 0.12], a: 1, glow: 1 });
                    if (Math.random() < 0.5) this.smoke.spawn({ x: F.x, y: F.y + 0.8, z: F.z, vx: 0, vy: 1.1, vz: 0, T: 5, s: 0.4, grow: 0.35, drag: 0.6, c: [0.6, 0.6, 0.62], a: 0.22 });
                }
            }
            if (L.grill && N.cooking && H.d < 90 && (L.grill.w -= dt) < 0) { L.grill.w = R(0.25, 0.5); this.smoke.spawn({ x: L.grill.x, y: L.grill.y + 1, z: L.grill.z, vx: 0, vy: 0.9, vz: 0, T: 4, s: 0.22, grow: 0.35, drag: 0.7, c: [0.78, 0.8, 0.84], a: 0.34 }); }
        }
        S.end();
        const key = field.map((l) => `${Math.round(l.x)}:${Math.round(l.z)}`).join();
        if (this.env.lamps && key !== this.lampKey) { this.lampKey = key; this.env.lamps.setLamps(this, field, o.eye); }
    }

    /** Gutters: running while it rains, then dripping off the eaves; and dripping in a thaw. */
    _waters(dt, o) {
        this.wetEaves = o.rain > 0.1 ? 1 : Math.max(0, this.wetEaves - dt / 90);
        const thaw = o.snow > 0.1 && o.temp > 33.5 ? clamp((o.temp - 33) / 8) : 0, drip = o.temp < 32 ? 0 : Math.max(this.wetEaves * 0.7, thaw), sound = this.sounds.loop('gutter', { f: 1500, q: 0.6 });
        if (o.inside) { sound.set(0); return; }
        let at = null, near = 26;
        for (const H of this.list) {
            const L = H.yard && H.yard.live;
            if (!L || H.d > 48) continue;
            if (L.spouts && o.rain > 0.15 && o.temp > 32) for (const s of L.spouts) {
                const d = Math.hypot(s.x - o.eye.x, s.z - o.eye.z);
                if (d > 40) continue;
                if (d < near) { near = d; at = s; }
                for (s.n += dt * 55 * o.rain; s.n > 1; s.n--) { const v = R(0.8, 1.5); this.water.spawn({ x: s.x + R(-0.03, 0.03), y: s.y + R(-0.01, 0.03), z: s.z + R(-0.03, 0.03), vx: s.nx * v + R(-0.15, 0.15), vy: R(0, 0.5), vz: s.nz * v + R(-0.15, 0.15), T: 0.5, s: R(0.03, 0.07), g: 6, c: [0.72, 0.8, 0.86], a: 0.6, floor: s.y - 0.06 }); }
            }
            if (drip > 0.05 && Math.random() < dt * 26 * drip * (1 - H.d / 60)) {
                const w = H.walls[Math.floor(Math.random() * H.walls.length)], s = Math.round(R(0, w.L) * 2.5) / 2.5;
                this.water.spawn({ x: w.x0 + w.ux * s + w.nx * 0.34, y: H.eave - 0.25, z: w.z0 + w.uz * s + w.nz * 0.34, vx: 0, vy: 0, vz: 0, T: 2, s: 0.035, g: 9.8, c: [0.8, 0.88, 0.95], a: 1.6, floor: H.y + 0.02,
                    land: H.d < 14 && Math.random() < 0.3 ? (b) => this.sounds.play('drip', DRIP, { x: b.x, z: b.z, range: 14, level: 0.4, rate: R(0.8, 1.3) }) : null });
            }
        }
        const P = at ? this.sounds.place(at.x, at.z, 26) : null;
        sound.set(P ? P.gain * 0.16 * o.rain : 0, P ? P.pan : 0);
    }

    _noises(dt, o) {
        const N = this.now, k = stir(o.windK); let ac = null, ad = 24;
        for (const H of this.list) {
            const L = H.yard && H.yard.live;
            if (!L || H.d > 60) continue;
            if (L.chime && o.windK > 0.12 && (L.chime.t -= dt) < 0) {
                L.chime.t = R(0.15, 1.1) / (0.3 + k * 1.6); this.count.chimes++;
                const f = NOTES[Math.floor(Math.random() * 5)] * (1 + H.k.seed * 0.2);
                this.sounds.play('chime', [['sine', 0, f, f, 1.6, 0.09], ['sine', 0, f * 2.76, f * 2.75, 0.7, 0.035], ['n', 0, 5200, 4600, 0.01, 0.06, 2]], { x: L.chime.x, z: L.chime.z, range: 34, level: 0.28 + 0.3 * k });
            }
            if (L.ac && o.temp > 74) { const d = Math.hypot(L.ac.x - o.eye.x, L.ac.z - o.eye.z); if (d < ad && (this.t / 70 + H.k.seed) % 1 < 0.75) { ad = d; ac = L.ac; } }
            if (L.grill && N.cooking && H.d < 30 && Math.random() < dt * 0.9) this.sounds.play('sizzle', HISS, { x: L.grill.x, z: L.grill.z, range: 18, level: 0.35 });
            if (L.fire && N.fire && H.d < 40 && Math.random() < dt * 3) this.sounds.play('pop', POP, { x: L.fire.x, z: L.fire.z, range: 25, level: R(0.1, 0.4), rate: R(0.7, 1.4) });
        }
        const P = ac && !o.inside ? this.sounds.place(ac.x, ac.z, 24) : null;
        this.sounds.loop('aircon', { f: 130, q: 1.2 }).set(P ? P.gain * 0.5 : 0, P ? P.pan : 0);
    }
}
