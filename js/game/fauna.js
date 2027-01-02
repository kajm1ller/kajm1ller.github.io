/**
 * js/game/fauna.js
 *
 * The rest of Ohio's wildlife (deer, geese and flocks are wildlife.js; squirrels, rabbits and birds on wires critters.js):
 * red foxes, coyotes, raccoons, opossums that play dead, skunks that don't, groundhogs by their holes, wild turkeys, box
 * turtles crossing the road, and once in a long while, out east, a black bear.
 *   Where: farmland and woods any time; the edges of a town (houses, parks) a few, at night; the middle of one never (`wildness`).
 *
 *   const fauna = new Fauna(scene, sounds, { ground(x, z), wild(x, z) -> 0..1, clear(x, z, r), lane(x, z) -> { x, z, yaw } | null, water(x, z) -> bool, cover(x, z) (vegetation.js GROUND class) });
 *   fauna.update(dt, { eye, you: { x, z, speed, yaw, car, foot }, cars, hour, month, temp, darkness, light, rain, snow, wind, inside, fog })
 *   fauna.scare(x, z, far)   fauna.shot(origin, dir, max) -> { beast, dist } | null   fauna.list (x, y, z, yaw, size, eye...: for eyeshine)
 *   fauna.onHit = (car, beast, speed)   fauna.onSprayed = () => ...
 */
import * as THREE from 'three';
import { Copies, Birds, clamp, R, hours } from './lifeKit.js';
import { Bits, box, tube, ball, rod, model, paint } from './clutter.js';

export const FAUNA = { MOST: 12, IN: [32, 105], OUT: 210, TOWN_MOST: 3 };
/** How wild a kind of neighbourhood is (districts.js types). */
const WILDNESS = { OUTSKIRTS: 1, PARK: 0.45, SUBURB: 0.3, TRAILER: 0.35, OLDER: 0.22, AIRPORT: 0.3 };
export const wildness = (type) => WILDNESS[type] || 0;

/** The kinds: how big, how fast, when they're about, how near they let you come, whether they'll come to the edge of town. */
export const KINDS = {
    fox: { leg: 0.3, hip: [0.07, 0.2], coat: 0x1e1612, walk: 1.5, run: 9.5, flee: 24, town: 0.5, n: [1, 1], eye: [0.6, 1, 0.5], w: (o) => Math.max(hours(o.hour, 18.5, 31, 1), 0.12) },
    coyote: { leg: 0.44, hip: [0.09, 0.28], coat: 0x8f7c62, walk: 1.5, run: 11, flee: 34, town: 0, n: [1, 3], eye: [0.9, 1, 0.55], w: (o) => Math.max(hours(o.hour, 19, 31, 1) * 0.9, 0.06) },
    raccoon: { leg: 0.17, hip: [0.08, 0.15], coat: 0x2b2724, walk: 0.8, run: 4.6, flee: 9, town: 1, n: [1, 3], eye: [1, 0.95, 0.45], w: (o) => hours(o.hour, 20, 29.5, 1) * 1.4 },
    opossum: { leg: 0.12, hip: [0.06, 0.13], coat: 0x2a2422, walk: 0.5, run: 2.2, flee: 5, town: 1, n: [1, 1], eye: [1, 0.55, 0.4], w: (o) => hours(o.hour, 20.5, 29, 1) * (o.temp < 22 ? 0.2 : 1) },
    skunk: { leg: 0.1, hip: [0.055, 0.12], coat: 0x141214, walk: 0.6, run: 2.6, flee: 0, town: 0.8, n: [1, 1], eye: [1, 0.7, 0.3], w: (o) => hours(o.hour, 19.5, 30, 1) * (o.month < 1 || o.month > 10 ? 0.15 : 0.8) },
    groundhog: { leg: 0.1, hip: [0.07, 0.14], coat: 0x3a2c20, walk: 0.6, run: 4, flee: 17, town: 0.4, n: [1, 1], eye: null, w: (o) => (o.month >= 1 && o.month <= 9 ? hours(o.hour, 7, 19.5) * 1.1 : 0) },
    turkey: { leg: 0.36, hip: [0.07, 0.02], coat: 0xa8705a, walk: 0.7, run: 6.5, flee: 20, town: 0, n: [4, 9], eye: null, w: (o) => hours(o.hour, 6.5, 19) * 0.9 },
    turtle: { leg: 0.04, hip: [0.07, 0.06], coat: 0x6a5a30, walk: 0.11, run: 0.11, flee: 0, town: 0, n: [1, 1], eye: null, w: (o) => (o.month >= 3 && o.month <= 8 && o.temp > 58 ? hours(o.hour, 8, 19) * 0.5 : 0) },
    bear: { leg: 0.5, hip: [0.2, 0.42], coat: 0x15120f, walk: 1, run: 9, flee: 40, town: 0, n: [1, 1], eye: [1, 0.6, 0.35], w: (o) => (o.bears && o.month >= 3 && o.month <= 10 ? 0.06 : 0) }
};
/** Which kind turns up here and now (rnd 0..1), or null. `wild` under 1 is the edge of a town. */
export function whoComes(o, wild, rnd) {
    const l = Object.entries(KINDS).map(([k, K]) => [k, K.w(o) * (1 - clamp((o.rain || 0) * 0.7)) * (wild >= 1 ? 1 : K.town * (o.darkness > 0.6 ? 1 : 0.25))]).filter((a) => a[1] > 0.001), sum = l.reduce((s, a) => s + a[1], 0);
    let t = rnd * Math.max(sum, 1.5);
    for (const [k, w] of l) if ((t -= w) < 0) return k;
    return null;
}
/** Black bears only live in the east and southeast of the state. */
export const bearCountry = (x, z) => x > 205000 || (x > 110000 && z > 120000);

const CORN = new Set([4]), TALL = new Set([3, 4, 5, 6, 7, 8, 11]);      // (vegetation.js GROUND)
const PI2 = Math.PI / 2;
/** Each stands with its feet at y = 0, nose at -z. Legs are drawn apart (they walk). */
function bodies() {
    const ears = (x, y, z, h, r, c) => [tube(0.002, r, h, x, y, z, c, 5), tube(0.002, r, h, -x, y, z, c, 5)], eyes = (x, y, z, r = 0.01) => [ball(r, x, y, z, 0x0b0907, 1, 1, 1, 5), ball(r, -x, y, z, 0x0b0907, 1, 1, 1, 5)];
    const F = 0x9e5c38, W = 0xe6e0d4, C = 0x867866, G = 0x6a645c, B = 0x24201e, M = 0x6e543a;
    return {
        fox: model([ball(0.1, 0, 0.36, 0, F, 0.85, 0.95, 2.5, 11), ball(0.08, 0, 0.36, -0.2, F, 0.95, 1.1, 1.1, 9), ball(0.07, 0, 0.33, -0.24, W, 0.85, 1, 0.8, 8), ball(0.068, 0, 0.46, -0.34, F, 1, 0.9, 1.05, 9), tube(0.012, 0.038, 0.13, 0, 0.44, -0.44, F, 7, -PI2), ball(0.03, 0, 0.425, -0.41, W, 1, 0.7, 1.7, 7), ball(0.013, 0, 0.44, -0.508, B, 1, 1, 1, 5), ...ears(0.042, 0.55, -0.32, 0.1, 0.03, 0x2a1a12), ...eyes(0.034, 0.475, -0.395), tube(0.045, 0.02, 0.1, 0, 0.34, 0.28, F, 7, PI2 + 0.25), ball(0.062, 0, 0.29, 0.43, F, 0.9, 0.9, 2.2, 9), ball(0.045, 0, 0.265, 0.57, W, 0.85, 0.85, 1.4, 8)]),
        coyote: model([ball(0.13, 0, 0.53, 0, C, 0.85, 1, 2.55, 11), ball(0.115, 0, 0.53, -0.27, C, 0.9, 1.15, 1.1, 9), ball(0.1, 0, 0.47, 0, 0xcfc2aa, 0.8, 0.8, 2.3, 9), ball(0.08, 0, 0.59, 0.05, 0x5a4e40, 0.9, 0.9, 2.9, 9), rod([0, 0.56, -0.3], [0, 0.69, -0.43], 0.065, C, 8), ball(0.08, 0, 0.71, -0.46, C, 0.95, 0.9, 1.1, 9), tube(0.016, 0.046, 0.17, 0, 0.68, -0.58, 0xa08a6a, 7, -PI2), ball(0.016, 0, 0.685, -0.668, B, 1, 1, 1, 5), ...ears(0.05, 0.82, -0.44, 0.12, 0.036, 0x8a6f50), ...eyes(0.04, 0.73, -0.53, 0.011), rod([0, 0.53, 0.3], [0, 0.3, 0.5], 0.05, 0x7a6a54, 8), ball(0.045, 0, 0.26, 0.53, 0x1d1916, 0.9, 1.4, 0.9, 7)]),
        raccoon: model([ball(0.14, 0, 0.27, 0.03, G, 0.95, 0.92, 1.5, 11), ball(0.1, 0, 0.24, -0.14, G, 1, 1, 1, 9), ball(0.075, 0, 0.3, -0.25, 0x8a847a, 1.1, 0.9, 0.95, 9), box(0.15, 0.035, 0.06, 0, 0.305, -0.3, B), ball(0.03, 0, 0.275, -0.325, W, 1, 0.8, 1.2, 7), ball(0.013, 0, 0.285, -0.37, B, 1, 1, 1, 5), box(0.12, 0.014, 0.03, 0, 0.335, -0.312, W), ball(0.026, 0.06, 0.365, -0.24, 0xd8d2c6, 0.9, 1, 0.5, 6), ball(0.026, -0.06, 0.365, -0.24, 0xd8d2c6, 0.9, 1, 0.5, 6), ...[0, 1, 2, 3, 4, 5].map((i) => ball(0.05 - i * 0.003, 0, 0.23 - i * 0.022, 0.26 + i * 0.055, i % 2 ? B : 0x8a847a, 1, 1, 0.75, 8))]),
        opossum: model([ball(0.1, 0, 0.19, 0.02, 0xa8a49c, 0.95, 0.95, 1.7, 10), ball(0.1, 0, 0.21, 0.05, 0x77726a, 0.85, 0.85, 1.5, 9), ball(0.056, 0, 0.2, -0.19, 0xf0ece2, 0.95, 0.95, 1.1, 8), tube(0.01, 0.038, 0.13, 0, 0.185, -0.27, 0xf0ece2, 7, -PI2), ball(0.013, 0, 0.185, -0.335, 0xd88a90, 1, 1, 1, 5), ball(0.022, 0.045, 0.25, -0.17, 0x1a1616, 1, 1, 0.4, 6), ball(0.022, -0.045, 0.25, -0.17, 0x1a1616, 1, 1, 0.4, 6), ...eyes(0.03, 0.213, -0.235), rod([0, 0.16, 0.17], [0, 0.07, 0.34], 0.014, 0xd8b0a8, 6), rod([0, 0.07, 0.34], [0.05, 0.05, 0.5], 0.01, 0xd8b0a8, 6)]),
        skunk: model([ball(0.085, 0, 0.17, 0.02, B, 0.95, 0.95, 1.75, 10), ball(0.03, 0.035, 0.232, 0.03, W, 0.8, 0.5, 4.3, 8), ball(0.03, -0.035, 0.232, 0.03, W, 0.8, 0.5, 4.3, 8), ball(0.045, 0, 0.17, -0.17, B, 0.95, 0.95, 1.2, 8), box(0.012, 0.01, 0.1, 0, 0.212, -0.18, W), ball(0.011, 0, 0.16, -0.228, 0x2a2224, 1, 1, 1, 5), ball(0.045, 0, 0.24, 0.2, B, 1, 1.7, 1, 8), ball(0.055, 0, 0.35, 0.25, W, 0.9, 1.5, 0.9, 8), ball(0.05, 0, 0.41, 0.21, B, 0.9, 1, 1, 8)]),
        groundhog: model([ball(0.13, 0, 0.17, 0.02, M, 1, 0.9, 1.5, 11), ball(0.1, 0, 0.16, -0.14, 0x7d6246, 1, 1, 1, 9), ball(0.066, 0, 0.21, -0.24, M, 1, 0.9, 1.15, 9), ball(0.032, 0, 0.19, -0.3, 0x9a8468, 1, 0.9, 1, 7), ball(0.014, 0, 0.2, -0.332, B, 1, 1, 1, 5), ball(0.018, 0.05, 0.265, -0.21, 0x4a3828, 1, 1, 0.5, 5), ball(0.018, -0.05, 0.265, -0.21, 0x4a3828, 1, 1, 0.5, 5), ...eyes(0.045, 0.23, -0.275, 0.009), ball(0.035, 0, 0.14, 0.24, 0x3a2c20, 1, 0.7, 2, 7)]),
        turkey: model([ball(0.17, 0, 0.52, 0.03, 0x3a2a1e, 0.95, 1, 1.45, 12), ball(0.13, 0, 0.5, -0.12, 0x4a3320, 0.95, 1.1, 1, 9), ball(0.13, 0.06, 0.55, 0.08, 0x5c4530, 0.8, 0.75, 1.7, 8), ball(0.13, -0.06, 0.55, 0.08, 0x5c4530, 0.8, 0.75, 1.7, 8), box(0.22, 0.025, 0.36, 0, 0.5, 0.38, 0x6a4a30, 0.25), box(0.23, 0.026, 0.05, 0, 0.455, 0.53, 0xc8a878, 0.25), rod([0, 0.6, -0.17], [0, 0.86, -0.25], 0.032, 0x8a7a80, 7), ball(0.035, 0, 0.89, -0.27, 0x7a8fa8, 0.85, 1, 1.15, 7), ball(0.02, 0, 0.81, -0.285, 0xb02a24, 0.8, 1.9, 0.8, 6), tube(0.003, 0.012, 0.05, 0, 0.885, -0.325, 0xc8b070, 5, -PI2), rod([0, 0.47, -0.24], [0, 0.34, -0.26], 0.01, 0x17120e, 5)]),
        turtle: model([ball(0.085, 0, 0.065, 0, 0x4a3a1c, 0.95, 0.8, 1.2, 12), ...Array.from({ length: 16 }, (_, i) => { const a = i * 2.4, r = 0.02 + (i / 16) * 0.055; return ball(0.011, Math.cos(a) * r, 0.068 + 0.062 * Math.sqrt(Math.max(0, 1 - (r / 0.083) ** 2)), Math.sin(a) * r * 1.2, 0xd8a02c, 1.4, 0.35, 0.8, 5); }), ball(0.083, 0, 0.045, 0, 0x6a5426, 1, 0.25, 1.24, 12), ball(0.022, 0, 0.055, -0.125, 0x8a7030, 0.9, 0.85, 1.3, 7)]),
        bear: model([ball(0.36, 0, 0.8, 0.06, B, 0.9, 0.95, 1.75, 13), ball(0.31, 0, 0.84, -0.34, B, 0.95, 1, 1.05, 10), ball(0.32, 0, 0.8, 0.42, B, 0.95, 1.02, 1, 10), rod([0, 0.88, -0.5], [0, 0.95, -0.74], 0.19, B, 9), ball(0.17, 0, 0.98, -0.82, B, 1, 0.95, 1.1, 10), tube(0.05, 0.085, 0.2, 0, 0.93, -1.02, 0x7a5a3a, 9, -PI2), ball(0.03, 0, 0.95, -1.125, B, 1.2, 0.9, 0.8, 6), ball(0.05, 0.12, 1.12, -0.77, B, 1, 1, 0.5, 7), ball(0.05, -0.12, 1.12, -0.77, B, 1, 1, 0.5, 7), ...eyes(0.07, 1.0, -0.975, 0.014)])
    };
}
const HIDE = { fox: 0x1e1612, coyote: 0x9a8668, raccoon: 0x35302c, opossum: 0x3a3230, skunk: 0x141214, groundhog: 0x46352a, turkey: 0xa8705a, turtle: 0x7a6432, bear: 0x171310 };
const EYES = { fox: [0.33, 0.47, 0.034], coyote: [0.5, 0.73, 0.04], raccoon: [0.3, 0.31, 0.04], opossum: [0.24, 0.21, 0.03], skunk: [0.2, 0.18, 0.025], bear: [0.97, 1, 0.07] };
const SCREAM = [['sawtooth', 0, 780, 1050, 0.3, 0.07], ['sawtooth', 0.28, 1050, 620, 0.5, 0.07], ['n', 0, 1600, 1100, 0.75, 0.16, 2]], CHITTER = [0, 1, 2, 3, 4, 5, 6].flatMap((i) => [['sawtooth', i * 0.07, 620 + (i % 3) * 120, 540, 0.05, 0.06], ['n', i * 0.07, 1700, 1300, 0.05, 0.1, 2]]), WHISTLE = [['sine', 0, 2600, 3300, 0.16, 0.1], ['sine', 0.16, 3300, 2500, 0.35, 0.08]], GOBBLE = [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => [['sawtooth', i * 0.075, 720 - i * 32, 560 - i * 26, 0.055, 0.12], ['n', i * 0.075, 1300 - i * 50, 900, 0.05, 0.1, 2]]), HISS = [['n', 0, 4600, 5600, 0.7, 0.35, 0.8]], HUFF = [['n', 0, 320, 190, 0.35, 1, 1.1], ['sawtooth', 0.02, 95, 62, 0.4, 0.16], ['n', 0.6, 300, 180, 0.3, 0.8, 1.1]], THUMP = [['n', 0, 190, 80, 0.16, 1, 0.8], ['sine', 0, 90, 45, 0.13, 0.4]];
const _c = new THREE.Color(), turn = (a, to, k) => a + (((to - a + Math.PI * 5) % (Math.PI * 2)) - Math.PI) * k;

export class Fauna {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        const P = paint({ name: 'Fauna' }), B = bodies();
        this.draw = {};
        for (const k in B) this.draw[k] = new Copies(scene, B[k], P, k === 'turkey' ? 24 : 12, `fauna_${k}`, { shadow: true });
        this.legs = new Copies(scene, model([tube(1, 0.62, 1, 0, -0.5, 0, 0xffffff, 7)]), P, 160, 'fauna_legs', { color: true, shadow: true });
        this.holes = new Copies(scene, model([ball(0.5, 0, 0, 0, 0x5a4430, 1, 0.3, 1, 11), tube(0.16, 0.16, 0.02, 0, 0.14, -0.14, 0x0c0907, 12, -0.5)]), P, 6, 'burrows');
        this.up = new Birds(scene, 24, 'turkeys_up'); this.spray = new Bits(scene, 'skunk_spray', { capacity: 120, puff: true });
        this.list = []; this.T = 1.5; this.t = 0; this.stink = 0;
        this.count = { came: 0, hits: 0, sprays: 0, road: 0, kinds: {} };
    }

    /** Puts one (or a family, or a flock) of a kind at (x, z). */
    add(kind, x, z, o = {}) {
        const K = KINDS[kind], n = o.n || Math.round(R(...K.n)), family = Math.random() * 1e9;
        this.count.came++; this.count.kinds[kind] = (this.count.kinds[kind] || 0) + 1;
        for (let i = 0; i < n; i++) {
            const a = R(0, 6.28), r = i ? R(0.8, 1.2 + n * 0.5) : 0, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, y = this.env.ground(px, pz);
            if (Number.isFinite(y)) this.list.push({ kind, K, x: px, y, z: pz, yaw: o.yaw ?? R(0, 6.28), way: o.yaw ?? R(0, 6.28), size: (i && kind !== 'turkey' ? 0.72 : 1) * R(0.92, 1.1), state: 'idle', t: R(0.5, 4), sp: 0, step: R(0, 6), dip: 0, family, roll: 0, vx: 0, vz: 0, vy: 0, stand: 0, call: R(4, 30), hole: kind === 'groundhog' ? { x: px + 1.2, y, z: pz + 0.4 } : null, road: !!o.road, rear: 0 });
        }
    }
    _come(o) {
        const E = o.eye, here = this.env.wild(E.x, E.z), most = here >= 1 ? FAUNA.MOST : here > 0 ? FAUNA.TOWN_MOST : 0;
        if (this.list.filter((b) => b.state !== 'dead').length >= most) return;
        for (let i = 0; i < 16; i++) {
            const a = R(0, 6.28), d = R(...FAUNA.IN), x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d, w = this.env.wild(x, z);
            if (w <= 0 || (w < 1 && Math.random() > w * 2)) continue;
            o.bears = bearCountry(x, z);
            const kind = this.only || whoComes(o, w, Math.random());
            if (!kind) return;
            // (turtles, and now and then whatever else is out at night, on their way over the road)
            const q = this.env.lane(x, z), cross = q && (kind === 'turtle' || (kind !== 'turkey' && kind !== 'groundhog' && Math.random() < 0.4));
            if (cross) { const s = Math.random() < 0.5 ? 1 : -1, px = q.x + Math.cos(q.yaw) * 4.5 * s, pz = q.z - Math.sin(q.yaw) * 4.5 * s; if (Math.hypot(px - E.x, pz - E.z) < 26) return; this.count.road++; this.add(kind, px, pz, { yaw: Math.atan2(Math.cos(q.yaw) * s, -Math.sin(q.yaw) * s), road: true }); return; }
            if (this.env.water(x, z) || !this.env.clear(x, z, 1.2) || (q && Math.hypot(q.x - x, q.z - z) < 5)) continue;
            // (nothing small out in the middle of a hayfield or the corn: you'd never see it; the big ones keep out of the corn)
            if ((KINDS[kind].leg < 0.25 ? TALL : CORN).has(this.env.cover(x, z))) continue;
            this.add(kind, x, z);
            return;
        }
    }

    /** Something loud, or a horn: they're off. */
    scare(x, z, far) { for (const b of this.list) if (b.state !== 'dead' && Math.hypot(b.x - x, b.z - z) < far) this._flee(b, x, z); }
    _flee(b, x, z) {
        if (b.state === 'dead' || b.state === 'gone' || b.state === 'fly' || b.kind === 'turtle') return;
        if (b.kind === 'groundhog') { if (b.state !== 'home') { b.state = 'home'; b.stand = 0; this._say(b, WHISTLE, 90, 0.5); } return; }
        if (b.state !== 'flee') { if (b.kind === 'turkey') this._say(b, GOBBLE, 130, 0.5); else if (b.kind === 'raccoon') this._say(b, CHITTER, 45, 0.45); else if (b.kind === 'bear') this._say(b, HUFF, 80, 0.9); }
        b.state = 'flee'; b.t = R(4, 8); b.way = Math.atan2(x - b.x, z - b.z) + R(-0.5, 0.5);
    }
    _say(b, spec, range, level) { this.sounds.play(b.kind, spec, { x: b.x, z: b.z, range, level, rate: R(0.92, 1.08) }); }
    hurt(b, vx, vz, vy = 2) { if (b.state === 'dead') return; b.state = 'dead'; b.t = 0; b.vx = vx; b.vz = vz; b.vy = vy; b.spin = R(4, 9) * (Math.random() < 0.5 ? -1 : 1); b.stand = 0; this.count.hits++; }
    shot(o, dir, max) {
        let best = null;
        for (const b of this.list) {
            if (b.state === 'dead' || b.hidden) continue;
            const h = (b.K.leg + 0.12) * b.size, r = (b.kind === 'bear' ? 0.5 : b.kind === 'turtle' ? 0.12 : 0.22) * b.size + 0.05, dx = b.x - o.x, dy = b.y + h - o.y, dz = b.z - o.z, t = dx * dir.x + dy * dir.y + dz * dir.z;
            if (t < 0 || t > max || (best && t > best.dist)) continue;
            if (Math.hypot(dx - dir.x * t, dy - dir.y * t, dz - dir.z * t) < r) best = { beast: b, dist: t };
        }
        return best;
    }

    update(dt, o) {
        this.t += dt;
        const E = o.eye, Y = o.you;
        if ((this.T -= dt) < 0) { this.T = R(3, 7); if (!o.inside) this._come(o); }
        const D = this.draw;
        for (const k in D) D[k].begin(E);
        this.legs.begin(E); this.holes.begin(E); this.up.begin(E, 0.25 + 0.75 * o.light, o.fog);
        for (let i = this.list.length - 1; i >= 0; i--) {
            const b = this.list[i], d = Math.hypot(b.x - Y.x, b.z - Y.z);
            if (d > FAUNA.OUT || b.state === 'gone' || (b.state === 'dead' && b.t > 300 && d > 50)) { this.list.splice(i, 1); continue; }
            this._live(b, dt, o, d);
            this._car(b, o);
            if (!b.hidden && d < 190) this._show(b);
            if (b.hole && d < 120) this.holes.put(b.hole.x, b.hole.y - 0.03, b.hole.z, b.size * 1.3);
        }
        for (const k in D) D[k].end();
        this.legs.end(); this.holes.end(); this.up.end();
        this.spray.update(dt, o);
        this.stink = Math.max(0, this.stink - dt);
    }

    _live(b, dt, o, d) {
        const K = b.K, Y = o.you, G = this.env.ground;
        b.t -= b.state === 'dead' ? -dt : dt;
        if (b.state === 'dead') {
            const g = G(b.x, b.z);
            if (!Number.isFinite(g)) return;
            b.vy -= 9.8 * dt; b.y += b.vy * dt; b.x += b.vx * dt; b.z += b.vz * dt;
            if (b.y <= g) { b.y = g; b.vy = b.vy < -3 ? -b.vy * 0.2 : 0; const k = Math.exp(-dt * 4); b.vx *= k; b.vz *= k; b.roll += (Math.round((b.roll - PI2) / Math.PI) * Math.PI + PI2 - b.roll) * Math.min(1, dt * 9); } else b.roll += b.spin * dt;
            return;
        }
        if (b.state === 'fly') { b.y += b.vy * dt; b.x -= Math.sin(b.way) * 11 * dt; b.z -= Math.cos(b.way) * 11 * dt; b.vy = b.t > 2 ? 2.4 : -0.3; if (b.t < 0) b.state = 'gone'; return; }
        // ---- what it makes of you ----
        const quiet = Y.speed < 0.3 ? 0.35 : Y.speed < 1.9 ? 0.6 : Y.speed < 4 ? 1 : 1.15;
        if (b.kind === 'opossum') {
            // over it goes, tongue out, till you've gone
            if (b.state !== 'sham' && d < 3.4 * quiet + 0.6 && !Y.car) { b.state = 'sham'; b.t = R(12, 25); this._say(b, HISS, 15, 0.35); }
            if (b.state === 'sham') { b.roll += (1.45 - b.roll) * Math.min(1, dt * 5); b.sp = 0; if (d < 8) b.t = Math.max(b.t, 5); if (b.t < 0) { b.state = 'idle'; b.t = 2; } return; }
            b.roll += (0 - b.roll) * Math.min(1, dt * 3);
        } else if (b.kind === 'skunk') {
            // a stamp and the tail up; and then you were warned
            if (b.state !== 'spray' && d < 7 && Y.speed > 0.2 && !Y.car) { b.yaw = turn(b.yaw, Math.atan2(Y.x - b.x, Y.z - b.z), Math.min(1, dt * 4)); b.rear = Math.min(1, b.rear + dt * 3); b.sp = 0; if ((b.stamp = (b.stamp || 0) - dt) < 0) { b.stamp = 0.45; this._say(b, THUMP, 12, 0.25); } if (d < 3 && this.stink <= 0) this._spray(b, Y); b.step += 0; this._ground(b); return; }
            b.rear = Math.max(0, b.rear - dt);
        } else if (b.kind === 'turtle') { b.stand += ((d < 1.6 ? 1 : 0) - b.stand) * Math.min(1, dt * 6); }
        else if (b.state !== 'flee' && b.state !== 'home' && d < K.flee * quiet * (Y.car ? 1.2 : 1) * (b.road ? 0.55 : 1)) { this._flee(b, Y.x, Y.z); for (const c of this.list) if (c.family === b.family && c !== b && c.state === 'idle') { c.state = 'idle'; c.t = Math.min(c.t, 0.3); this._flee(c, Y.x, Y.z); } }
        // ---- what it does next ----
        let want = 0;
        if (b.state === 'home') {
            const H = b.hole, dx = H.x - b.x, dz = H.z - b.z, l = Math.hypot(dx, dz);
            if (b.hidden) { if (b.t < 0 && d > K.flee * 1.3) { b.hidden = false; b.state = 'idle'; b.t = 3; b.stand = 1; } else if (b.t < 0) b.t = 3; return; }
            b.way = Math.atan2(-dx, -dz); want = K.run; if (l < 0.25) { b.hidden = true; b.t = R(8, 25); return; }
        } else if (b.state === 'flee') {
            want = K.run;
            // (turkeys run, and if that won't do, they get up)
            if (b.kind === 'turkey' && d < 11 && Math.random() < dt * 2) { b.state = 'fly'; b.t = R(4, 6); b.vy = 2.4; return; }
            if (b.t < 0) { b.state = 'idle'; b.t = R(2, 6); b.road = false; }
        } else if (b.road) { want = K.walk; b.way = turn(b.way, b.way, 1); if (b.kind === 'turtle' && b.stand > 0.3) want = 0; if ((b.crossed = (b.crossed || 0) + b.sp * dt) > 11) { b.road = false; b.t = 1; } }
        else if (b.walk > 0) { b.walk -= dt; want = K.walk; if (b.walk <= 0) b.t = R(1.5, 6); } else if (b.t < 0) {
            b.stand = b.kind === 'groundhog' && Math.random() < 0.45 ? 1 : 0;
            if (!b.stand) { b.walk = R(1.5, 6); b.way = b.hole ? Math.atan2(-(b.hole.x + R(-5, 5) - b.x), -(b.hole.z + R(-5, 5) - b.z)) : b.way + R(-1.3, 1.3); const mate = this.list.find((c) => c.family === b.family && c !== b && c.state !== 'dead'); if (mate && Math.hypot(mate.x - b.x, mate.z - b.z) > 6) b.way = Math.atan2(b.x - mate.x, b.z - mate.z); } else b.t = R(3, 7);
        }
        if ((b.call -= dt) < 0) { b.call = R(25, 90); if (b.kind === 'turkey' && o.month >= 2 && o.month <= 4) this._say(b, GOBBLE, 200, 0.5); else if (b.kind === 'fox' && o.darkness > 0.7) this._say(b, SCREAM, 220, 0.4); else if (b.kind === 'raccoon' && Math.random() < 0.5) this._say(b, CHITTER, 50, 0.3); }
        b.sp += (want - b.sp) * Math.min(1, dt * (want > b.sp ? 4 : 5));
        b.yaw = turn(b.yaw, b.way, Math.min(1, dt * (b.state === 'flee' ? 7 : 2.2)));
        const look = 0.5 + b.sp * 0.12, x = b.x - Math.sin(b.yaw) * look, z = b.z - Math.cos(b.yaw) * look;
        if (b.sp > 0.05) {
            if (!this.env.clear(x, z, 0.25) || this.env.water(x, z) || (b.state !== 'flee' && !b.road && this.env.wild(x, z) <= 0)) { b.way += dt * 6 * (b.size > 1 ? 1 : -1); b.sp *= 0.9; } else { b.x -= Math.sin(b.yaw) * b.sp * dt; b.z -= Math.cos(b.yaw) * b.sp * dt; }
            b.step += dt * (3 + b.sp * 5.5 / (0.4 + K.leg * 2));
        }
        const eat = b.state === 'idle' && b.sp < 0.3 && !b.stand && b.kind !== 'turtle' ? 1 : 0;
        b.dip += (eat * (0.75 + 0.25 * Math.sin(this.t * 2.3 + b.step)) - b.dip) * Math.min(1, dt * 3);
        this._ground(b);
    }
    _ground(b) { const y = this.env.ground(b.x, b.z); if (Number.isFinite(y)) b.y = y; }
    _spray(b, Y) {
        this.stink = 45; this.count.sprays++; this._say(b, HISS, 25, 0.6);
        const dx = Y.x - b.x, dz = Y.z - b.z, l = Math.hypot(dx, dz) || 1;
        for (let i = 0; i < 40; i++) this.spray.spawn({ x: b.x, y: b.y + 0.3, z: b.z, vx: dx / l * R(1.5, 4) + R(-0.6, 0.6), vy: R(0.3, 1.4), vz: dz / l * R(1.5, 4) + R(-0.6, 0.6), T: R(1.5, 3.5), s: R(0.15, 0.3), grow: 0.5, drag: 1.4, g: 0.3, c: [0.78, 0.82, 0.42], a: 0.28 });
        b.state = 'flee'; b.t = 8; b.way = Math.atan2(dx, dz);
        if (this.onSprayed) this.onSprayed();
    }
    _car(b, o) {
        if (b.state === 'dead' || b.hidden || b.state === 'fly') return;
        for (const v of o.cars) {
            const sp = Math.abs(v.speed || 0), dx = b.x - v.position.x, dz = b.z - v.position.z;
            if (sp < 2.5 || Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
            const s = Math.sin(v.yaw), c = Math.cos(v.yaw), big = b.kind === 'bear' ? 0.35 : 0;
            if (Math.abs(dx * c - dz * s) > (v.width || 2) / 2 * 0.86 + big || Math.abs(dx * s + dz * c) > (v.length || 4.5) / 2 + big || Math.abs(b.y - (v.position.y || 0)) > 1.3) continue;
            const k = b.kind === 'bear' ? 0.4 : 0.55, dir = Math.sign(v.speed);
            this.hurt(b, -s * sp * dir * k, -c * sp * dir * k, 0.6 + sp * 0.07);
            this._say(b, THUMP, 90, b.kind === 'turtle' ? 0.3 : 0.8);
            if (this.onHit) this.onHit(v, b, sp);
            return;
        }
    }

    _show(b) {
        const K = b.K, S = b.size, dead = b.state === 'dead', gallop = clamp((b.sp - K.walk * 1.5) / 2), flat = dead || b.state === 'sham', sink = flat ? Math.abs(Math.sin(b.roll)) * (K.leg * 0.75) * S : 0;
        if (b.state === 'fly') { this.up.put(b.x, b.y + 0.5, b.z, b.way, 0.1, 0, 1.35, this.t * 26 + b.step, 0.1, 0.75, 0.24, 0.17, 0.12); return; }
        const bound = gallop * Math.abs(Math.sin(b.step * 0.5)) * 0.35 * K.leg, pitch = b.kind === 'turtle' ? 0 : -b.dip * (K.leg > 0.25 ? 0.22 : 0.14) + b.stand * (b.kind === 'groundhog' ? 1.15 : 0) + gallop * Math.cos(b.step * 0.5) * 0.14 - b.rear * 0.25, y = b.y - sink + bound;
        const lift = b.kind === 'groundhog' ? b.stand * 0.1 : 0, draw = this.draw[b.kind];
        draw.put(b.x, y + lift * S, b.z, b.yaw, pitch, b.roll, S, S * (b.kind === 'turtle' ? 1 - b.stand * 0.12 : 1), S);
        if (b.kind === 'turtle' && b.stand > 0.5) return;
        _c.setHex(HIDE[b.kind]);
        const s = Math.sin(b.yaw), c = Math.cos(b.yaw), two = b.kind === 'turkey', r = K.leg * (b.kind === 'bear' ? 0.17 : two ? 0.035 : 0.11) + 0.006;
        for (let i = 0; i < (two ? 2 : 4); i++) {
            const lx = (i & 1 ? 1 : -1) * K.hip[0], lz = two ? K.hip[1] : (i < 2 ? -1 : 1) * K.hip[1], ph = b.step + (gallop > 0.3 ? (i < 2 ? 0 : 2.4) + (i & 1) * 0.5 : (i === 0 || i === 3 ? 0 : Math.PI)), a = dead ? (i < 2 ? 0.5 : -0.5) : Math.sin(ph) * (b.sp > 0.03 ? 0.4 + gallop * 0.45 : 0);
            // (from the hip, which goes over with the body)
            let hy = K.leg * 1.08, hx = lx, hz = lz;
            if (pitch) { const q = hy * Math.cos(pitch) - hz * Math.sin(pitch); hz = hy * Math.sin(pitch) + hz * Math.cos(pitch); hy = q; }
            if (b.roll) { const q = hy * Math.cos(b.roll) + hx * Math.sin(b.roll); hx = hx * Math.cos(b.roll) - hy * Math.sin(b.roll); hy = q; }
            this.legs.put(b.x + (hx * c + hz * s) * S, y + (hy + lift) * S, b.z + (-hx * s + hz * c) * S, b.yaw, a + (b.stand && b.kind === 'groundhog' ? (i < 2 ? 0.9 : 0) : 0), b.roll, r * S, K.leg * 1.1 * S, r * S, _c);
        }
    }
    /** For the headlights (critters.js): where each one's eyes are. */
    eyes() { const out = []; for (const b of this.list) { const e = EYES[b.kind]; if (e && b.state !== 'dead' && b.state !== 'sham' && !b.hidden) out.push({ x: b.x - Math.sin(b.yaw) * e[0] * b.size, y: b.y + e[1] * b.size, z: b.z - Math.cos(b.yaw) * e[0] * b.size, gap: e[2] * b.size, c: b.K.eye }); } return out; }
}
