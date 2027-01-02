/**
 * js/game/outdoors.js
 *
 * By the water and in the air: ducks (and ducklings in May) that paddle off from you, a heron that won't let you near,
 * fish rising, dragonflies, mist coming off the water on a cold morning, frogs; butterflies, gnats, bats at dusk, petals in
 * April, maple keys in May, cottonwood fluff in June, cicadas, crickets that keep time with the heat, the odd mosquito.
 *
 *   const out = new Outdoors(scene, sounds, { ground(x, z), soft(x, z), water(x, z) -> height | null, shore(x, z) -> m from the bank, trees(x, z, r), lamps: [StreetLamps, ...] });
 *   out.update(dt, { eye, you: { x, z, speed, car, foot }, hour, month, date, temp, darkness, light, rain, snow, wind, windK, inside, fog })
 */
import * as THREE from 'three';
import { Sprites, Copies, Birds, clamp, R, ease, hash, hours } from './lifeKit.js';
import { Bits, ball, rod, tube, model, paint } from './clutter.js';

export const OUTDOORS = { WATER: 95, DUCKS: 14, FLUSH: 7 };
/** Who's about, 0..1 each: o = { hour, month, date, temp, rain, windK, darkness }. */
export function season(o) {
    const fair = 1 - clamp(o.rain * 3), calm = clamp(1.4 - o.windK * 2), day = hours(o.hour, 7, 19), dusk = hours(o.hour, 19.3, 21.6), m = o.month;
    return {
        ducks: o.temp > 25 ? 1 : 0, ducklings: m === 4 || m === 5 ? 1 : 0, heron: m >= 2 && m <= 10 ? hours(o.hour, 5.5, 20.5) : 0, rises: o.temp > 48 ? Math.max(0.25, hours(o.hour, 5.5, 9), hours(o.hour, 18, 21.5)) : 0, dragonflies: m >= 5 && m <= 8 && o.temp > 64 ? day * fair : 0,
        mist: o.temp < 52 && o.temp > 24 ? hours(o.hour, 4.8, 8.6) * calm : 0, frogs: m >= 2 && m <= 6 && o.temp > 46 ? ease(0.4, 0.8, o.darkness) : 0,
        butterflies: m >= 4 && m <= 8 && o.temp > 60 ? hours(o.hour, 9, 17.5) * fair * calm : 0, gnats: m >= 4 && m <= 9 && o.temp > 58 ? Math.max(hours(o.hour, 18, 20.8), hours(o.hour, 6, 8)) * fair * calm : 0, bats: m >= 4 && m <= 9 && o.temp > 52 ? dusk * fair : 0,
        petals: m === 3 || (m === 4 && o.date < 12) ? 1 : 0, keys: m === 4 || (m === 5 && o.date < 10) ? 1 : 0, fluff: m === 5 || (m === 4 && o.date > 22) ? fair : 0,
        cicadas: m >= 6 && m <= 8 && o.temp > 74 ? hours(o.hour, 11, 20) * fair : 0, crickets: m >= 6 && m <= 9 && o.temp > 52 ? ease(0.5, 0.85, o.darkness) * fair : 0, mosquito: m >= 5 && m <= 8 && o.temp > 62 ? dusk * calm * fair : 0
    };
}
/** Chirps a second at this temperature (Dolbear's law: 50 F and a quarter of the chirps over 40 in a minute). */
export const chirps = (f) => Math.max(0.2, ((f - 50) * 4 + 40) / 60);

const PI2 = Math.PI / 2;
function duck(hen) {
    const b = hen ? 0x7a5f42 : 0xa7a49c, br = hen ? 0x6a5038 : 0x4a2c1e, hd = hen ? 0x6f563c : 0x12512e;
    return model([ball(0.13, 0, 0.06, 0.02, b, 0.85, 0.72, 1.5, 10), ball(0.1, 0, 0.07, -0.11, br, 0.9, 0.85, 1, 8), rod([0, 0.08, -0.13], [0, 0.2, -0.17], 0.033, hd, 7), ball(0.05, 0, 0.23, -0.19, hd, 0.9, 0.95, 1.15, 8), ...(hen ? [] : [tube(0.037, 0.039, 0.014, 0, 0.145, -0.153, 0xf0eee8, 8)]), ball(0.02, 0, 0.215, -0.255, hen ? 0xb07a30 : 0xd8b52a, 1, 0.45, 1.8, 6), ball(0.05, 0, 0.1, 0.2, hen ? 0x5a4632 : 0x1c1c1e, 0.7, 0.5, 1.5, 7)]);
}
const duckling = () => model([ball(0.045, 0, 0.03, 0.01, 0xd8b648, 0.9, 0.85, 1.35, 7), ball(0.028, 0, 0.08, -0.05, 0xd8b648, 1, 1, 1, 6), ball(0.01, 0, 0.075, -0.08, 0x3a3026, 1, 0.5, 1.5, 5)]);
const heron = () => model([rod([0.05, 0, 0.02], [0.05, 0.55, 0.03], 0.011, 0x4a4438, 5), rod([-0.05, 0, 0.02], [-0.05, 0.55, 0.03], 0.011, 0x4a4438, 5), ball(0.14, 0, 0.66, 0.06, 0x7d8a98, 0.8, 0.85, 1.75, 10), rod([0, 0.72, -0.12], [0, 0.92, -0.22], 0.035, 0xa7adb2, 7), rod([0, 0.92, -0.22], [0, 1.08, -0.12], 0.028, 0xa7adb2, 7), ball(0.042, 0, 1.12, -0.15, 0xe6e6e2, 0.85, 0.8, 1.5, 8), rod([0, 1.11, -0.2], [0, 1.085, -0.38], 0.011, 0xc8902c, 5), rod([0, 1.14, -0.13], [0, 1.12, 0.05], 0.009, 0x1c1e24, 4), ball(0.07, 0, 0.64, 0.3, 0x4c5663, 0.7, 0.5, 1.6, 7)]);
function ringTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.lineWidth = 3;
    for (const [r, a] of [[58, 0.9], [44, 0.5], [30, 0.3]]) { g.strokeStyle = `rgba(255,255,255,${a})`; g.beginPath(); g.arc(64, 64, r, 0, 7); g.stroke(); }
    return new THREE.CanvasTexture(c);
}
const QUACK = (k) => [['sawtooth', 0, 620 * k, 420 * k, 0.11, 0.1], ['n', 0, 1500 * k, 1000 * k, 0.11, 0.18, 2.5], ['sawtooth', 0.19, 600 * k, 400 * k, 0.1, 0.08], ['n', 0.19, 1450 * k, 950 * k, 0.1, 0.14, 2.5]], PLOP = [['sine', 0, 260, 620, 0.06, 0.2], ['n', 0.01, 900, 500, 0.12, 0.2, 1]], CROAK = [['sawtooth', 0, 92, 70, 0.34, 0.3], ['n', 0, 210, 160, 0.3, 0.5, 3], ['sine', 0, 150, 120, 0.3, 0.12]], FRAANK = [['sawtooth', 0, 210, 150, 0.45, 0.16], ['n', 0, 700, 420, 0.45, 0.4, 1.5]];
const WINGS = Array.from({ length: 10 }, (_, i) => ['n', i * 0.085, 700, 420, 0.06, 0.3, 0.8]);
const BUTTER = [[0.95, 0.55, 0.12], [0.95, 0.92, 0.75], [0.95, 0.85, 0.2], [0.35, 0.5, 0.95], [0.16, 0.14, 0.2]], ORANGE = [0.97, 0.9, 0.95];

export class Outdoors {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        const P = paint({ name: 'Waterfowl' }), C = (g, n, name, o = {}) => new Copies(scene, g, P, n, name, { shadow: false, ...o });
        this.drakes = C(duck(false), 20, 'drakes'); this.hens = C(duck(true), 20, 'hens'); this.small = C(duckling(), 30, 'ducklings'); this.herons = C(heron(), 3, 'herons');
        this.rings = new Copies(scene, new THREE.PlaneGeometry(2, 2).rotateX(-PI2), new THREE.MeshBasicMaterial({ name: 'WaterRing', map: ringTexture(), transparent: true, opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 40, 'water_rings', { color: true, order: 3 });
        this.birds = new Birds(scene, 90, 'outdoor_wings');
        this.dots = new Sprites(scene, { capacity: 420, name: 'gnats', additive: false, far: 60 });
        this.mist = new Bits(scene, 'water_mist', { capacity: 200, puff: true, far: 200 }); this.air = new Bits(scene, 'seeds_petals', { capacity: 380, far: 70 });
        this.sets = [this.drakes, this.hens, this.small, this.herons, this.rings];
        this.spots = []; this.bank = []; this.flocks = []; this.tall = null; this.ripples = []; this.flies = []; this.dfly = []; this.bat = []; this.swarms = []; this.trees = []; this.t = 0; this.look = 0; this.treeT = 0; this.chirp = 0; this.frog = 1; this.moz = 20; this.heronT = 4;
        this.count = { ducks: 0, flushed: 0, rises: 0, herons: 0, butterflies: 0, water: 0 };
    }

    /** Somewhere on the water round you, and along its edge (looked for a few points at a time). */
    _water(E) {
        const keep = (q) => Math.hypot(q.x - E.x, q.z - E.z) < OUTDOORS.WATER + 20;
        this.spots = this.spots.filter(keep); this.bank = this.bank.filter(keep);
        for (let i = 0; i < 14; i++) {
            const seed = this.spots.length && Math.random() < 0.6 ? this.spots[Math.floor(Math.random() * this.spots.length)] : E, r = seed === E ? OUTDOORS.WATER : 18, a = R(0, 6.28), d = Math.sqrt(Math.random()) * r, x = seed.x + Math.cos(a) * d, z = seed.z + Math.sin(a) * d, y = this.env.water(x, z);
            if (y === null) continue;
            const s = this.env.shore(x, z);
            if (s > 1.2 && this.spots.length < 60) this.spots.push({ x, z, y, s });
            else if (s <= 1.2 && this.bank.length < 40) this.bank.push({ x, z, y });
        }
        this.count.water = this.spots.length;
    }
    ripple(x, y, z, size = 1) { if (this.ripples.length < 40) this.ripples.push({ x, y, z, t: 0, size }); }

    update(dt, o) {
        this.t += dt;
        const E = o.eye, A = this.now = season(o), t = this.t;
        if (this.all) for (const k in A) A[k] = 1;
        for (const s of this.sets) s.begin(E);
        this.birds.begin(E, 0.25 + 0.75 * o.light, o.fog); this.dots.begin(E);
        if (!o.inside) {
            if ((this.look -= dt) < 0) { this.look = 0.35; this._water(E); }
            this._ducks(dt, o, A); this._heron(dt, o, A); this._surface(dt, o, A); this._flying(dt, o, A, t); this._falling(dt, o, A);
        }
        for (const s of this.sets) s.end();
        this.birds.end(); this.dots.end(); this.mist.update(dt, o); this.air.update(dt, o);
        this._sounds(dt, o, A);
    }

    _ducks(dt, o, A) {
        const n = this.flocks.reduce((m, f) => m + f.list.length, 0), E = o.eye;
        if (n < OUTDOORS.DUCKS * A.ducks && this.spots.length > 8 && Math.random() < dt * 0.5) {
            const q = this.spots[Math.floor(Math.random() * this.spots.length)];
            if (q.s > 2 && Math.hypot(q.x - E.x, q.z - E.z) > 24 && !this.flocks.some((f) => Math.hypot(f.list[0].x - q.x, f.list[0].z - q.z) < 14)) {
                const brood = A.ducklings && Math.random() < 0.5, m = brood ? 1 : 2 + Math.floor(R(0, 4));
                this.flocks.push({ brood, list: Array.from({ length: m + (brood ? 5 + Math.floor(R(0, 4)) : 0) }, (_, i) => ({ x: q.x + R(-1, 1), y: q.y, z: q.z + R(-1, 1), yaw: R(0, 6), hen: brood ? i === 0 : i % 2 === 1, kid: brood && i > 0, p: R(0, 6), tip: 0 })), way: R(0, 6.28), t: R(2, 8), fly: 0, quack: R(2, 12) });
            }
        }
        this.count.ducks = n;
        for (let i = this.flocks.length - 1; i >= 0; i--) {
            const F = this.flocks[i], L = F.list[0], d = Math.hypot(L.x - o.you.x, L.z - o.you.z);
            if (d > OUTDOORS.WATER + 45 || (!F.fly && A.ducks < 0.5)) { this.flocks.splice(i, 1); continue; }
            if (!F.fly && !F.brood && d < (o.you.speed > 3 ? OUTDOORS.FLUSH * 2 : OUTDOORS.FLUSH * 0.6) && o.you.speed > 0.3) { F.fly = 0.01; this.count.flushed++; const a = Math.atan2(L.z - o.you.z, L.x - o.you.x); F.list.forEach((b) => { b.way = a + R(-0.3, 0.3); b.vy = R(2.6, 3.6); this.ripple(b.x, b.y, b.z, 1.4); }); this.sounds.play('wingbeats', WINGS, { x: L.x, z: L.z, range: 70, level: 0.7 }); F.quack = 0; }
            if ((F.quack -= dt) < 0) { F.quack = F.fly ? 0.5 : R(5, 26); this.sounds.play('quack', QUACK(R(0.85, 1.15)), { x: L.x, z: L.z, range: 90, level: 0.5 }); }
            if (F.fly) {
                F.fly += dt;
                for (const b of F.list) { const sp = Math.min(15, 5 + F.fly * 6); b.x += Math.cos(b.way) * sp * dt; b.z += Math.sin(b.way) * sp * dt; b.y += b.vy * dt; const c = b.hen ? [0.45, 0.35, 0.24] : [0.5, 0.5, 0.48]; this.birds.put(b.x, b.y, b.z, Math.atan2(-Math.cos(b.way), -Math.sin(b.way)), 0.12, 0, 0.9, this.t * 46 + b.p, 0.05, 0.8, ...c); }
                if (F.fly > 14) this.flocks.splice(i, 1);
                continue;
            }
            // paddling about; away from anybody near
            const wary = d < 16 && o.you.speed > 0.2;
            if ((F.t -= dt) < 0) { F.t = R(3, 11); F.way += R(-1.3, 1.3); F.go = Math.random() < 0.65; }
            if (wary) { F.way = Math.atan2(L.z - o.you.z, L.x - o.you.x); F.go = true; }
            const sp = F.go ? (wary ? 0.95 : 0.35) : 0.03;
            F.list.forEach((b, k) => {
                // (the young in a line behind her, the rest loosely together)
                const to = F.brood && k ? F.list[k - 1] : null, off = k * 2.4, tx = to ? to.x : L.x + Math.cos(off) * (0.5 + k * 0.3), tz = to ? to.z : L.z + Math.sin(off) * (0.5 + k * 0.3), dx = tx - b.x, dz = tz - b.z, r = Math.hypot(dx, dz), a = k === 0 ? F.way : r > (to ? 0.22 : 0.9) ? Math.atan2(dz, dx) : F.way + Math.sin(this.t * 0.3 + b.p) * 0.6, v = k === 0 ? sp : r > (to ? 0.22 : 0.9) ? Math.min(1.3, sp + r * 0.5) : sp * 0.7;
                const nx = b.x + Math.cos(a) * v * dt, nz = b.z + Math.sin(a) * v * dt, y = this.env.water(b.x + Math.cos(a) * 0.5, b.z + Math.sin(a) * 0.5);
                if (y !== null) { b.x = nx; b.z = nz; b.y = y; } else if (k === 0) F.way += R(0.8, 2);
                const yaw = Math.atan2(-Math.cos(a), -Math.sin(a)); b.yaw += (((yaw - b.yaw + Math.PI * 5) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 2.5);
                // (tails up, now and then)
                if (!b.kid && !wary && b.tip <= 0 && Math.random() < dt / 30) b.tip = R(2, 4);
                b.tip = Math.max(0, b.tip - dt); b.tp = (b.tp || 0) + ((b.tip > 0 ? 1 : 0) - (b.tp || 0)) * Math.min(1, dt * 5);
                if (v > 0.25 && Math.random() < dt * 0.5) this.ripple(b.x, b.y, b.z, b.kid ? 0.25 : 0.5);
                (b.kid ? this.small : b.hen ? this.hens : this.drakes).put(b.x, b.y - 0.015 + Math.sin(this.t * 2.2 + b.p) * 0.008, b.z, b.yaw, -b.tp * 1.25, Math.sin(this.t * 1.7 + b.p) * 0.05);
            });
        }
    }

    _heron(dt, o, A) {
        const H = this.tall, E = o.eye;
        if (!H) {
            if ((this.heronT -= dt) > 0 || A.heron < 0.5 || this.bank.length < 3) return;
            this.heronT = R(4, 12);
            const q = this.bank[Math.floor(Math.random() * this.bank.length)];
            if (Math.hypot(q.x - E.x, q.z - E.z) < 32) return;
            this.tall = { x: q.x, y: q.y - 0.12, z: q.z, yaw: R(0, 6), fly: 0, jab: R(4, 15) }; this.count.herons++;
            return;
        }
        const d = Math.hypot(H.x - o.you.x, H.z - o.you.z);
        if (H.fly) {
            H.fly += dt; H.x += Math.cos(H.way) * 8.5 * dt; H.z += Math.sin(H.way) * 8.5 * dt; H.y += (H.fly < 5 ? 1.7 : 0.4) * dt;
            this.birds.put(H.x, H.y, H.z, Math.atan2(-Math.cos(H.way), -Math.sin(H.way)), 0.06, 0, 1.95, this.t * 12, 0.12, 0.6, 0.42, 0.48, 0.55);
            if (H.fly > 24) { this.tall = null; this.heronT = R(30, 80); }
            return;
        }
        if (d > 150 || A.heron < 0.2) { this.tall = null; return; }
        if (d < (o.you.car ? 30 : o.you.speed > 3 ? 26 : 15) && o.you.speed > 0.3) { H.fly = 0.01; H.way = Math.atan2(H.z - o.you.z, H.x - o.you.x) + R(-0.4, 0.4); this.sounds.play('heron', FRAANK, { x: H.x, z: H.z, range: 160, level: 0.6 }); return; }
        // stock still, then a stab
        H.jab -= dt;
        const k = H.jab < 0 ? Math.sin(Math.min(1, -H.jab / 0.5) * Math.PI) : 0;
        if (H.jab < -0.25 && !H.hit) { H.hit = true; this.ripple(H.x - Math.sin(H.yaw) * 0.6, H.y + 0.13, H.z - Math.cos(H.yaw) * 0.6, 0.7); this.sounds.play('plop', PLOP, { x: H.x, z: H.z, range: 30, level: 0.35 }); }
        if (H.jab < -0.5) { H.jab = R(6, 25); H.hit = false; if (Math.random() < 0.5) H.yaw += R(-0.8, 0.8); }
        this.herons.put(H.x, H.y, H.z, H.yaw, -0.75 * k, 0);
    }

    _surface(dt, o, A) {
        // ---- fish rising ----
        if (this.spots.length && Math.random() < dt * 0.55 * A.rises * Math.min(1, this.spots.length / 20) && o.rain < 0.3) { const q = this.spots[Math.floor(Math.random() * this.spots.length)]; this.count.rises++; this.ripple(q.x, q.y, q.z, R(0.8, 1.7)); this.sounds.play('plop', PLOP, { x: q.x, z: q.z, range: 38, level: R(0.2, 0.5), rate: R(0.8, 1.3) }); }
        const l = 0.15 + 0.85 * o.light;
        for (let i = this.ripples.length - 1; i >= 0; i--) { const r = this.ripples[i]; if ((r.t += dt) > 2.6) { this.ripples.splice(i, 1); continue; } const u = r.t / 2.6, k = l * (1 - u) * (1 - u); this.rings.put(r.x, r.y + 0.015, r.z, 0, 0, 0, r.size * (0.08 + u), 1, r.size * (0.08 + u), _c.setRGB(k, k, k)); }
        // ---- mist off the water, colder air over it ----
        if (A.mist > 0.1 && this.spots.length) for (let n = dt * 9 * A.mist; n > Math.random(); n--) { const q = this.spots[Math.floor(Math.random() * this.spots.length)]; this.mist.spawn({ x: q.x, y: q.y + 0.25, z: q.z, vx: 0, vy: 0.05, vz: 0, T: R(7, 12), s: R(1.6, 3), grow: 0.25, drag: 0.3, sail: 0.12, c: [0.84, 0.88, 0.93], a: 0.19 * A.mist }); }
        // ---- dragonflies: a dart, and a stop ----
        if (A.dragonflies > 0.4 && this.spots.length > 3 && this.dfly.length < 7 && Math.random() < dt * 0.7) { const q = this.spots[Math.floor(Math.random() * this.spots.length)]; this.dfly.push({ x: q.x, y: q.y + R(0.3, 1.2), z: q.z, hx: q.x, hy: q.y, hz: q.z, tx: q.x, ty: q.y + 0.6, tz: q.z, t: 0, yaw: 0, c: Math.random() < 0.5 ? [0.1, 0.55, 0.75] : [0.15, 0.6, 0.25] }); }
        for (let i = this.dfly.length - 1; i >= 0; i--) {
            const f = this.dfly[i];
            if (Math.hypot(f.x - o.eye.x, f.z - o.eye.z) > 80 || (A.dragonflies < 0.2)) { this.dfly.splice(i, 1); continue; }
            if ((f.t -= dt) < 0) { f.t = R(0.5, 2); f.tx = f.hx + R(-5, 5); f.ty = f.hy + R(0.25, 1.5); f.tz = f.hz + R(-5, 5); f.yaw = Math.atan2(f.x - f.tx, f.z - f.tz); }
            const k = Math.min(1, dt * 7); f.x += (f.tx - f.x) * k; f.y += (f.ty - f.y) * k; f.z += (f.tz - f.z) * k;
            this.birds.put(f.x, f.y, f.z, f.yaw, 0, 0, 0.1, this.t * 190, 0, 0.5, ...f.c);
        }
    }

    _flying(dt, o, A, t) {
        const E = o.eye;
        // ---- butterflies over the grass ----
        if (this.flies.length < 9 * A.butterflies && Math.random() < dt * 0.9) { const a = R(0, 6.28), d = R(8, 32), x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d; if (this.env.soft(x, z)) { const y = this.env.ground(x, z); if (Number.isFinite(y)) this.flies.push({ x, y: y + 0.6, z, g: y, way: R(0, 6), p: R(0, 9), c: BUTTER[Math.floor(R(0, 5))], sit: 0, s: R(0.055, 0.1) }); } }
        this.count.butterflies = this.flies.length;
        for (let i = this.flies.length - 1; i >= 0; i--) {
            const f = this.flies[i], d = Math.hypot(f.x - E.x, f.z - E.z);
            if (d > 42 || (A.butterflies < 0.1 && Math.random() < dt)) { this.flies.splice(i, 1); continue; }
            if (f.sit > 0) { f.sit -= dt; if (d < 2 && o.you.speed > 0.5) f.sit = 0; } else {
                f.way += Math.sin(t * 1.9 + f.p) * dt * 2.4 + R(-3, 3) * dt; const x = f.x + Math.cos(f.way) * 1.1 * dt + o.wind.x * 0.06 * dt, z = f.z + Math.sin(f.way) * 1.1 * dt + o.wind.z * 0.06 * dt;
                if (this.env.soft(x, z)) { f.x = x; f.z = z; const y = this.env.ground(x, z); if (Number.isFinite(y)) f.g = y; } else f.way += dt * 5;
                if (Math.random() < dt / 9) f.sit = R(2, 6);
            }
            const y = f.g + (f.sit > 0 ? 0.32 : 0.65 + Math.sin(t * 1.3 + f.p) * 0.35 + Math.sin(t * 7 + f.p) * 0.06); f.y += (y - f.y) * Math.min(1, dt * 3);
            this.birds.put(f.x, f.y, f.z, Math.atan2(-Math.cos(f.way), -Math.sin(f.way)), 0, 0, f.s, t * (f.sit > 0 ? 3 : 32) + f.p, 0.55, f.sit > 0 ? 0.5 : 0.95, ...f.c);
        }
        // ---- bats, round the street lamps and the tree tops ----
        if (this.bat.length < 5 * A.bats && Math.random() < dt * 0.5) this.bat.push({ a: R(0, 6.28), cx: E.x + R(-28, 28), cz: E.z + R(-28, 28), r: R(6, 15), h: R(5, 11), s: R(0.7, 1.2) * (Math.random() < 0.5 ? -1 : 1), p: R(0, 9) });
        for (let i = this.bat.length - 1; i >= 0; i--) {
            const b = this.bat[i];
            if (Math.hypot(b.cx - E.x, b.cz - E.z) > 75 || (A.bats < 0.1 && Math.random() < dt * 0.3)) { this.bat.splice(i, 1); continue; }
            b.a += b.s * dt * (1 + 0.5 * Math.sin(t * 2.3 + b.p));
            const w = 1 + 0.35 * Math.sin(t * 1.7 + b.p * 3), x = b.cx + Math.cos(b.a) * b.r * w, z = b.cz + Math.sin(b.a * 1.3) * b.r * w, dx = x - (b.x ?? x), dz = z - (b.z ?? z); b.x = x; b.z = z;
            if (dx || dz) b.yaw = Math.atan2(-dx, -dz);
            this.birds.put(x, (b.g ?? (b.g = this.env.ground(x, z) || 0)) + b.h + Math.sin(t * 3.1 + b.p) * 1.2, z, b.yaw || 0, 0, Math.sin(t * 2 + b.p) * 0.5, 0.3, t * 62 + b.p, 0.1, 0.9, 0.05, 0.045, 0.045);
        }
        // ---- gnats: a column of them over one spot, in the low sun ----
        if (this.swarms.length < 3 * A.gnats && Math.random() < dt * 0.5) { const a = R(0, 6.28), d = R(5, 22), x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d, y = this.env.ground(x, z); if (Number.isFinite(y)) this.swarms.push({ x, y: y + R(1.5, 2.3), z, p: R(0, 99) }); }
        const l = 0.1 + 0.25 * o.light;
        for (let i = this.swarms.length - 1; i >= 0; i--) {
            const s = this.swarms[i], d = Math.hypot(s.x - E.x, s.z - E.z);
            if (d > 32 || (A.gnats < 0.1 && Math.random() < dt)) { this.swarms.splice(i, 1); continue; }
            for (let k = 0; k < 46; k++) { const h = hash(k + s.p), q = t * (2 + h * 3) + k; this.dots.add(s.x + Math.sin(q) * 0.3 * (0.4 + h) + Math.sin(q * 2.7) * 0.07, s.y + Math.sin(t * (3 + h * 2.5) + k * 2) * 0.42, s.z + Math.cos(q * 1.13) * 0.3 * (0.4 + h), 0.012, l, l * 0.9, l * 0.75, 0.9); }
            if (d < 1 && o.you.foot && (this.swat = (this.swat || 0) - dt) < 0) { this.swat = 6; this.sounds.play('gnat', [['sawtooth', 0, 640, 700, 0.9, 0.012]], {}); }
        }
    }

    /** What comes down off the trees in spring: petals, the keys that spin, and the fluff that doesn't come down at all. */
    _falling(dt, o, A) {
        if (A.petals + A.keys + A.fluff < 0.1) return;
        if ((this.treeT -= dt) < 0) { this.treeT = 1.5; this.trees = this.env.trees(o.eye.x, o.eye.z, 32).slice(0, 24); }
        if (!this.trees.length) return;
        const k = 1 + o.windK * 4, from = (b) => { const t = this.trees[Math.floor(Math.random() * this.trees.length)], a = R(0, 6.28), r = Math.sqrt(Math.random()) * t.r; return { x: t.x + Math.cos(a) * r, y: t.y + t.h * R(0.35, 0.8), z: t.z + Math.sin(a) * r, floor: t.y + 0.02, a: 1, ...b }; };
        if (A.petals) for (let n = dt * 5 * k; n > Math.random(); n--) this.air.spawn(from({ vx: 0, vy: -0.7, vz: 0, T: 14, s: 0.035, drag: 1.2, sail: 0.35, c: Math.random() < 0.5 ? ORANGE : [0.96, 0.72, 0.8] }));
        if (A.keys) for (let n = dt * 2.2 * k; n > Math.random(); n--) this.air.spawn(from({ vx: 0, vy: -1.1, vz: 0, T: 12, s: 0.045, drag: 1, sail: 0.3, c: [0.66, 0.62, 0.3] }));
        if (A.fluff) for (let n = dt * 11 * A.fluff; n > Math.random(); n--) this.air.spawn({ x: o.eye.x + R(-22, 22), y: o.eye.y + R(-1.2, 5), z: o.eye.z + R(-22, 22), vx: R(-0.2, 0.2), vy: R(-0.16, 0.06), vz: R(-0.2, 0.2), T: R(6, 12), s: R(0.018, 0.04), drag: 0.8, sail: 0.3, c: [0.97, 0.97, 0.95], a: 0.9 });
    }

    _sounds(dt, o, A) {
        const S = this.sounds, t = this.t, out = o.inside ? 0.25 : 1;
        // cicadas: each tree's swells and dies away in its turn
        const sw = (0.45 + 0.55 * Math.sin(t * 0.32)) * (0.75 + 0.25 * Math.sin(t * 1.13));
        S.loop('cicadas', { f: 4300, q: 9 }).set(A.cicadas * Math.max(0, sw) * 0.05 * out, Math.sin(t * 0.07) * 0.4, 4200 + 260 * Math.sin(t * 0.5));
        if (A.crickets > 0.2 && !o.inside && (this.chirp -= dt) < 0) { this.chirp = 1 / chirps(o.temp); const f = 4450 + (o.temp - 60) * 22; S.play('cricket', [0, 0.028, 0.056].map((at) => ['sine', at, f, f * 0.99, 0.02, 0.05]), { x: o.eye.x + 6 * Math.cos(Math.floor(t / 9) * 2.4), z: o.eye.z + 6 * Math.sin(Math.floor(t / 9) * 2.4), range: 24, level: 0.3 * A.crickets }); }
        // (peepers and bullfrogs, where there's water)
        if (A.frogs > 0.2 && this.bank.length + this.spots.length > 4 && !o.inside && (this.frog -= dt) < 0) { this.frog = R(0.08, 0.42); const l = this.bank.length ? this.bank : this.spots, q = l[Math.floor(Math.random() * l.length)], big = o.month >= 4 && Math.random() < 0.16; S.play(big ? 'bullfrog' : 'peeper', big ? CROAK : [['sine', 0, 2650 + hash(q.x) * 500, 3050 + hash(q.x) * 500, 0.1, 0.1]], { x: q.x, z: q.z, range: 120, level: 0.4 * A.frogs, rate: R(0.96, 1.04) }); }
        if (A.mosquito > 0.4 && o.you.foot && !o.inside && o.you.speed < 0.5 && (this.moz -= dt) < 0) { this.moz = R(25, 80); S.play('mosquito', [['sawtooth', 0, 520, 610, 0.7, 0.008], ['sawtooth', 0.6, 610, 480, 0.9, 0.014], ['sawtooth', 1.4, 480, 560, 0.5, 0.006]], {}); }
    }
}
const _c = new THREE.Color();
