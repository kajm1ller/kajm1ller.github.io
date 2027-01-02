/**
 * js/game/homes.js
 *
 * Signs of life round people's houses: smoke from the chimney on a cold evening, icicles along the eaves, strings of lights
 * from Thanksgiving till after New Year, snowmen once there's snow enough, a television going behind the curtains, a porch
 * light that comes on as you walk up (and the dog that hears you), sprinklers on summer mornings.
 *   Which house does what comes from where it stands, so it's the same every time. Works on Bowling Green's buildings and the
 *   ones streamed in the rest of Ohio (realBuildings.js buildBuilding leaves each its eaves, floors and front).
 *
 *   const homes = new Homes(scene, sounds, { near(x, z, r, fn(building, metres)), ground(x, z), soft(x, z), power(x, z) -> 0..1, lamps: lampField });
 *   homes.update(dt, { eye, you: { x, z, speed }, hour, month, date, temp, darkness, light, rain, snow (lying), wind: { x, z }, siren: {x, z} | null, cars, inside })
 */
import * as THREE from 'three';
import { Sprites, Copies, clamp, R, ease, hash, hash2, hours } from './lifeKit.js';
import { mergeGeometries } from './carModels.js';

export const HOMES = { RANGE: 150, NEAR: 75, PORCH: 10, PORCH_FOR: 14, BARK: 15 };
/** Do people have their Christmas lights up? */
export const lightsUp = (month, date) => (month === 10 && date >= 24) || month === 11 || (month === 0 && date <= 9);
/** What a house at (x, z) goes in for. */
export function household(x, z) {
    const h = (k) => hash(hash2(x, z) * 977 + k * 13.7);
    return { fire: h(1) < 0.42, xmas: h(2) < 0.5, palette: Math.floor(h(3) * 4), snowman: h(4) < 0.16, tv: h(5) < 0.55, tvAt: h(6), late: 21.5 + h(7) * 3.5, sensor: h(8) < 0.6, dog: h(9) < 0.38, bark: 0.75 + h(10) * 0.6, sprinkler: h(11) < 0.28, seed: h(12) };
}
/** Icicles growing (0..1): they need snow to melt on a roof and air cold enough to freeze the drip. */
export function icicleStep(k, dt, temp, snow) {
    if (temp > 36) return Math.max(0, k - dt * (temp - 36) / 900);
    return snow > 0.08 && temp > 8 ? Math.min(1, k + dt / 420) : k;
}

const SETS = [[[1, 0.72, 0.36]], [[1, 0.16, 0.1], [0.15, 0.9, 0.25], [0.2, 0.4, 1], [1, 0.65, 0.12]], [[0.35, 0.6, 1], [0.85, 0.93, 1]], [[1, 0.14, 0.1], [0.12, 0.85, 0.22]]];
const BARK = (k) => [['sawtooth', 0, 420 * k, 240 * k, 0.11, 0.32], ['n', 0, 900 * k, 480 * k, 0.13, 0.9, 1.6], ['square', 0.01, 210 * k, 150 * k, 0.1, 0.12]];
const HOWL = (k) => [['triangle', 0, 330 * k, 640 * k, 0.9, 0.16], ['triangle', 0.8, 640 * k, 560 * k, 1.5, 0.16], ['triangle', 2.1, 560 * k, 290 * k, 0.9, 0.1]];
const TICK = [['n', 0, 3600, 2600, 0.035, 0.35, 1.2], ['n', 0.012, 7000, 6000, 0.07, 0.12, 0.8]], THUD = [['n', 0, 320, 130, 0.16, 0.9, 0.8]];
const _c = new THREE.Color(), _brick = [0x7d4438, 0x8a5141, 0x6f6a66].map((h) => new THREE.Color(h));

function snowmanGeometry() {
    const ball = (r, y, c, x = 0, z = 0, sx = 1, sy = 1, sz = 1) => [new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz).translate(x, y, z), c], parts = [
        ball(0.5, 0.42, 0xf2f5fa, 0, 0, 1, 0.9), ball(0.36, 1.08, 0xf4f7fb), ball(0.25, 1.6, 0xf6f9fd),
        [new THREE.ConeGeometry(0.035, 0.24, 7).rotateX(-Math.PI / 2).translate(0, 1.6, -0.35), 0xe0701c],
        ball(0.028, 1.68, 0x141414, 0.085, -0.225), ball(0.028, 1.68, 0x141414, -0.085, -0.225), ball(0.026, 1.2, 0x141414, 0, -0.345), ball(0.026, 1.06, 0x141414, 0, -0.36), ball(0.026, 0.92, 0x141414, 0, -0.34),
        [new THREE.CylinderGeometry(0.26, 0.26, 0.025, 14).translate(0, 1.8, 0), 0x1a1a1e], [new THREE.CylinderGeometry(0.16, 0.17, 0.25, 14).translate(0, 1.93, 0), 0x1a1a1e], [new THREE.CylinderGeometry(0.172, 0.172, 0.05, 14).translate(0, 1.84, 0), 0xa02020],
        [new THREE.TorusGeometry(0.22, 0.055, 7, 16).rotateX(Math.PI / 2).translate(0, 1.37, 0), 0xb02828], [new THREE.BoxGeometry(0.1, 0.34, 0.04).rotateZ(0.15).translate(0.12, 1.2, -0.33), 0xb02828]];
    for (const s of [-1, 1]) parts.push([new THREE.CylinderGeometry(0.014, 0.022, 0.75, 5).rotateZ(-s * 1.05).translate(s * 0.6, 1.3, 0), 0x4a3520], [new THREE.CylinderGeometry(0.009, 0.012, 0.2, 4).rotateZ(-s * 0.3).translate(s * 0.86, 1.55, 0), 0x4a3520]);
    return mergeGeometries(parts.map((p) => p[0]), parts.map((p) => p[1]));
}

export class Homes {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        this.bulbs = new Sprites(scene, { capacity: 7000, name: 'christmas_lights', far: 260 });
        this.glow = new Sprites(scene, { capacity: 80, name: 'porch_lights', far: 220 });
        this.smoke = new Sprites(scene, { capacity: 420, name: 'chimney_smoke', additive: false, puff: true, far: 420, order: 2 });
        this.water = new Sprites(scene, { capacity: 900, name: 'sprinklers', additive: false, far: 110 });
        const ice = new THREE.MeshLambertMaterial({ name: 'Icicles', color: 0xdcebf7, transparent: true, opacity: 0.72, emissive: 0x1c2630 });
        this.ice = new Copies(scene, new THREE.ConeGeometry(0.032, 1, 5).rotateX(Math.PI).translate(0, -0.5, 0), ice, 2600, 'icicles');
        this.tv = new Copies(scene, new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ name: 'TvGlow', transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }), 40, 'tv_windows', { color: true, order: 2 });
        const coat = new THREE.MeshLambertMaterial({ vertexColors: true });
        this.men = new Copies(scene, snowmanGeometry(), coat, 24, 'snowmen', { shadow: true });
        this.stacks = new Copies(scene, mergeGeometries([new THREE.BoxGeometry(0.75, 1, 0.55).translate(0, 0.5, 0), new THREE.BoxGeometry(0.87, 0.07, 0.67).translate(0, 1, 0), new THREE.CylinderGeometry(0.13, 0.15, 0.14, 8).translate(0, 1.1, 0)], [0xffffff, 0xb9b2a8, 0x6a3a2c]), coat, 120, 'chimneys', { color: true, shadow: true });
        this.list = []; this.at = { x: 1e9, z: 1e9 }; this.scanT = 0; this.icicle = null; this.t = 0;
        this.puffs = []; this.drops = []; this.porch = new Map(); this.gone = new Set(); this.barks = []; this.howlT = 0; this.tickT = 0;
        this.was = ''; this.count = { porch: 0, barks: 0, homes: 0, knocked: 0 };
    }

    /** The houses round you, and where on each things go. */
    _scan(E) {
        this.at.x = E.x; this.at.z = E.z;
        const out = [];
        this.env.near(E.x, E.z, HOMES.RANGE, (b, d) => {
            if (!b.wallTop || b.kind !== 'house' || b.area > 420) return;
            const H = b._home || (b._home = this._house(b));
            // (the grass and the ground there may not have been in yet)
            if (H && !H.lawn && (H.tries = (H.tries || 0) + 1) < 12) this._lawn(H);
            if (H) { H.d = d; out.push(H); }
        });
        out.sort((a, b) => a.d - b.d);
        this.list = out.slice(0, 90);
        this.count.homes = this.list.length;
        this.fresh = true;
    }
    _house(b) {
        const base = b.groundY !== undefined ? b.groundY : this.env.ground(b.cx, b.cz);
        if (!Number.isFinite(base)) return null;
        const k = household(b.cx, b.cz), H = { b, k, x: b.cx, z: b.cz, y: base, eave: base + b.wallTop, walls: [] }, n = b.ring.length;
        for (let i = 0; i < n; i++) {
            const [x0, z0] = b.ring[i], [x1, z1] = b.ring[(i + 1) % n], L = Math.hypot(x1 - x0, z1 - z0);
            if (L < 1.2 || (b.party && b.party.has(i))) continue;
            const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
            H.walls.push({ x0, z0, ux, uz, nx: -uz, nz: ux, L, front: i === b.front, cells: !(b.modelled && b.modelled.has(i)) });
        }
        if (!H.walls.length) return null;
        // the stack: by the ridge (towards the back of the house), up past it
        const w = H.walls.find((q) => q.front) || H.walls[0], depth = Math.min(3, Math.sqrt(b.area) * 0.2);
        H.stack = { x: b.cx - w.nx * depth * 0.4 + w.ux * depth * 0.6, z: b.cz - w.nz * depth * 0.4 + w.uz * depth * 0.6, yaw: Math.atan2(-w.uz, w.ux), y0: H.eave - 0.3, y1: base + Math.max(b.topH || 0, b.wallTop + 0.9) + 0.75 };
        // the television: a ground floor window that isn't on the modelled front
        const tvw = H.walls.filter((q) => q.cells && q.L > 3)[Math.floor(k.tvAt * 7) % Math.max(1, H.walls.filter((q) => q.cells && q.L > 3).length)];
        if (tvw && b.bay && b.style !== 'metal' && b.style !== 'blank' && b.style !== 'store' && b.style !== 'glass') {
            const nb = Math.max(1, Math.round(tvw.L / b.bay)), cell = tvw.L / nb, s = (Math.floor(k.seed * nb) + 0.5) * cell, fh = b.floorH, big = b.style === 'concrete';
            H.tv = { x: tvw.x0 + tvw.ux * s + tvw.nx * 0.04, z: tvw.z0 + tvw.uz * s + tvw.nz * 0.04, y: base - 0.2 + fh * (b.style === 'brick' ? 0.525 : 0.54), yaw: Math.atan2(tvw.nx, tvw.nz), w: cell * (big ? 0.85 : b.style === 'brick' ? 0.38 : 0.32), h: fh * (big ? 0.28 : b.style === 'brick' ? 0.5 : 0.42) };
        }
        const D = b.door;
        if (D) {
            H.door = { x: D.x + D.nx * 0.32 - D.nz * 0.85, z: D.z + D.nz * 0.32 + D.nx * 0.85, y: base + 1.95, dx: D.x + D.nx, dz: D.z + D.nz };
        }
        return H;
    }
    /** Where the snowman and the sprinkler go: on the grass out in front, to one side of the door or the other. */
    _lawn(H) {
        const D = H.b.door, k = H.k;
        if (!D) return;
        for (const side of k.seed < 0.5 ? [-1, 1] : [1, -1]) for (const out of [4.2 + k.seed * 2, 3, 8]) {
            const x = D.x + D.nx * out - D.nz * side * 3.6, z = D.z + D.nz * out + D.nx * side * 3.6, y = this.env.soft(x, z) ? this.env.ground(x, z) : NaN;
            if (Number.isFinite(y)) { H.lawn = { x, z, y, yaw: Math.atan2(-D.nx, -D.nz) }; return; }
        }
    }

    update(dt, o) {
        this.t += dt;
        const E = o.eye;
        this.scanT -= dt;
        if (Math.hypot(E.x - this.at.x, E.z - this.at.z) > 28 || this.scanT <= 0) { this.scanT = 6; this._scan(E); }
        if (this.icicle === null) this.icicle = o.snow > 0.25 && o.temp < 34 ? 0.8 : 0;
        this.icicle = icicleStep(this.icicle, dt, o.temp, o.snow);
        const fires = o.temp < 46 ? clamp(Math.max(hours(o.hour, 5.5, 9), hours(o.hour, 15.5, 24.5), o.temp < 30 ? 0.8 : 0)) : 0;
        const lit = lightsUp(o.month, o.date) || this.xmas ? clamp(Math.max(hours(o.hour, 16.6, 23.6, 0.2), hours(o.hour, 5.8, 7.4, 0.2)) * ease(0.3, 0.6, o.darkness)) : 0;
        // what stands still is only written again when it changes or you've moved on
        const key = `${Math.round(this.icicle * 20)}|${lit > 0.5}|${o.snow > 0.68}|${o.snow > 0.3}|${this.gone.size}`;
        if (this.fresh || key !== this.was) { this.fresh = false; this.was = key; this._still(o, lit > 0.5); }
        this._smoke(dt, o, fires);
        this._tvs(o);
        this._porches(dt, o);
        this._sprinklers(dt, o);
        // running one down, or kicking it over
        if (this.men.n) for (const H of this.list) {
            if (H.d > 90 || !H.man) continue;
            const hit = (x, z, r) => Math.hypot(H.man.x - x, H.man.z - z) < r;
            if ((o.you.speed > 3 && hit(o.you.x, o.you.z, 0.75)) || (o.cars || []).some((v) => Math.abs(v.speed || 0) > 1 && hit(v.position.x, v.position.z, 1.7))) this.knock(H);
        }
    }
    knock(H) {
        this.gone.add(H.b); this.count.knocked++;
        this.sounds.play('snowman', THUD, { x: H.man.x, z: H.man.z, range: 50, level: 0.9 });
        if (this.onKnock) this.onKnock(H.man);
    }

    _still(o, lit) {
        const E = o.eye;
        // ---- strings of lights along the eaves, and round the door ----
        this.bulbs.begin(E);
        if (lit) for (const H of this.list) {
            if (!H.k.xmas || this.env.power(H.x, H.z) < 0.5) continue;
            const set = SETS[H.k.palette], blink = H.k.seed > 0.7;
            let n = 0;
            for (const w of H.walls) for (let s = 0.1; s < w.L; s += 0.42, n++) {
                const c = set[n % set.length], sag = 0.06 * Math.abs(Math.sin(s * 2.1));
                this.bulbs.add(w.x0 + w.ux * s + w.nx * 0.37, H.eave - 0.2 - sag, w.z0 + w.uz * s + w.nz * 0.37, 0.24, c[0], c[1], c[2], 1, blink ? 0.01 + (n % 4) * 0.25 : 0);
            }
            if (H.door && H.b.door) for (let i = 0; i < 26; i++, n++) {
                const c = set[n % set.length], D = H.b.door, a = i < 10 ? [-0.72, i * 0.24] : i < 16 ? [-0.72 + (i - 9.5) * 0.24, 2.4] : [0.72, 2.4 - (i - 16) * 0.24];
                this.bulbs.add(D.x - D.nz * a[0] + D.nx * 0.16, H.y + 0.1 + a[1], D.z + D.nx * a[0] + D.nz * 0.16, 0.19, c[0], c[1], c[2], 1, blink ? 0.01 + (n % 4) * 0.25 : 0);
            }
        }
        this.bulbs.end();
        // ---- icicles ----
        this.ice.begin(E);
        if (this.icicle > 0.04) for (const H of this.list) {
            if (H.d > HOMES.NEAR) continue;
            for (const w of H.walls) for (let s = 0.15; s < w.L; s += 0.2 + hash(s * 31 + H.k.seed) * 0.35) {
                const r = hash(s * 77 + H.k.seed * 9), len = (0.06 + 0.62 * r ** 3) * this.icicle;
                if (r < 0.25) continue;
                this.ice.put(w.x0 + w.ux * s + w.nx * 0.29, H.eave - 0.24, w.z0 + w.uz * s + w.nz * 0.29, s, 0, 0, 0.6 + len * 1.3, len, 0.6 + len * 1.3);
            }
        }
        this.ice.end();
        // ---- snowmen, and the chimneys of those with a fire ----
        this.men.begin(E); this.stacks.begin(E);
        for (const H of this.list) {
            H.man = null;
            if (H.k.snowman && H.lawn && !this.gone.has(H.b) && (o.snow > 0.68 || (o.snow > 0.3 && H.built))) {
                H.built = true; H.man = H.lawn;
                const s = (0.8 + H.k.seed * 0.3) * clamp(0.55 + o.snow * 0.5, 0.5, 1);
                this.men.put(H.lawn.x, H.lawn.y - 0.05, H.lawn.z, H.lawn.yaw + (H.k.seed - 0.5), 0.03, (H.k.seed - 0.5) * 0.14, s);
            } else if (o.snow < 0.3) H.built = false;
            if (H.k.fire) { const S = H.stack; this.stacks.put(S.x, S.y0, S.z, S.yaw, 0, 0, 1, S.y1 - S.y0, 1, _brick[Math.floor(H.k.seed * 3)]); }
        }
        this.men.end(); this.stacks.end();
        if (o.snow < 0.2) this.gone.clear();
    }

    _smoke(dt, o, fires) {
        const l = 0.1 + 0.78 * o.light;
        if (fires > 0.1) for (const H of this.list) {
            if (!H.k.fire || H.d > 140) continue;
            H.puff = (H.puff || 0) - dt;
            if (H.puff > 0) continue;
            H.puff = R(0.28, 0.5) / fires;
            this.puffs.push({ x: H.stack.x, y: H.stack.y1 + 0.3, z: H.stack.z, vx: R(-0.15, 0.15), vy: R(0.9, 1.4), vz: R(-0.15, 0.15), t: 0, T: R(5, 8), s: R(0.35, 0.5) });
        }
        if (!this.puffs.length && !this.smoke.n) return;
        this.smoke.begin(o.eye);
        for (let i = this.puffs.length - 1; i >= 0; i--) {
            const p = this.puffs[i];
            if ((p.t += dt) > p.T) { this.puffs[i] = this.puffs[this.puffs.length - 1]; this.puffs.pop(); continue; }
            // (up, then along with the wind, spreading)
            const k = Math.min(1, dt * 0.7);
            p.vx += (o.wind.x * 0.45 + 0.35 - p.vx) * k; p.vz += (o.wind.z * 0.45 - p.vz) * k; p.vy += (0.35 - p.vy) * k * 0.7;
            p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.s += dt * 0.42;
            const u = p.t / p.T;
            this.smoke.add(p.x, p.y, p.z, p.s, l * 0.86, l * 0.88, l * 0.92, 0.4 * Math.min(1, u * 8) * (1 - u));
        }
        this.smoke.end();
    }

    _tvs(o) {
        this.tv.begin(o.eye);
        if (o.darkness > 0.35) for (const H of this.list) {
            if (!H.tv || !H.k.tv || H.d > 120 || o.hour < 17 && o.hour > 2 || (o.hour >= 17 ? o.hour : o.hour + 24) > H.k.late || this.env.power(H.x, H.z) < 0.5) continue;
            // (a shot every few seconds, and the light moving in it)
            const shot = Math.floor(this.t / (1.7 + H.k.seed * 2.6) + H.k.seed * 50), a = hash(shot * 3.7 + H.k.seed), b = hash(shot * 9.1), v = (0.22 + 0.6 * a) * (0.92 + 0.08 * Math.sin(this.t * 17 + shot));
            _c.setRGB(v * (0.45 + 0.35 * b), v * (0.62 + 0.15 * a), v * 1.05);
            this.tv.put(H.tv.x, H.tv.y, H.tv.z, H.tv.yaw, 0, 0, H.tv.w, H.tv.h, 1, _c);
        }
        this.tv.end();
    }

    _porches(dt, o) {
        const E = o.eye, night = o.darkness > 0.45, list = [];
        this.glow.begin(E);
        for (const H of this.list) {
            if (!H.door) continue;
            const d = Math.hypot(H.door.dx - o.you.x, H.door.dz - o.you.z), P = this.porch.get(H.b);
            if (!o.inside && d < HOMES.PORCH && o.you.speed > 0.4 && !P) {
                // (you've been seen)
                this.porch.set(H.b, { left: HOMES.PORCH_FOR, k: 0, dog: H.k.dog && Math.random() < 0.85 ? R(0.3, 1.1) : 1e9, n: 4 + Math.floor(R(0, 7)) });
                if (H.k.sensor && night) this.count.porch++;
            } else if (P && d < HOMES.PORCH) P.left = Math.max(P.left, 4);
            if (P) {
                P.left -= dt;
                if (P.n > 0 && (P.dog -= dt) < 0) { P.n--; P.dog = Math.random() < 0.3 ? R(0.7, 1.6) : R(0.24, 0.42); this.count.barks++; this.sounds.play('bark', BARK(H.k.bark), { x: H.x, z: H.z, range: 46, level: 0.75, inside: 1 }); }
                if (P.left < -25) this.porch.delete(H.b);
            }
            // those without a sensor leave it on till bedtime
            const on = night && this.env.power(H.x, H.z) > 0.5 && (H.k.sensor ? P && P.left > 0 : (o.hour > 16 ? o.hour : o.hour + 24) < H.k.late + 0.4) ? 1 : 0;
            H.on = (H.on || 0) + (on - (H.on || 0)) * Math.min(1, dt * 9);
            if (H.on > 0.03 && list.length < 40 && H.d < 120) {
                this.glow.add(H.door.x, H.door.y, H.door.z, 0.75, 1, 0.78, 0.48, 0.85 * H.on); this.glow.add(H.door.x, H.door.y, H.door.z, 0.16, 1, 0.95, 0.8, H.on);
                const L = H.lamp || (H.lamp = { x: H.door.x, y: H.door.y, z: H.door.z, range: 11, decay: 1.6, dx: 0, dz: 0, cone: -0.3, soft: 0.5, flat: 9, r: 0, g: 0, b: 0 });
                L.r = 7 * H.on; L.g = 5.1 * H.on; L.b = 2.9 * H.on;
                list.push(L);
            }
        }
        this.glow.end();
        // (into the field the shaders read when one's come on or gone off)
        const key = list.map((l) => Math.round(l.x) + ':' + Math.round(l.r)).join();
        if (this.env.lamps && key !== this.lampKey) { this.lampKey = key; this.env.lamps.setLamps(this, list, E); }
        // ---- a siren sets a dog howling, and then the next ----
        this.howlT -= dt;
        if (o.siren && this.howlT < 0) {
            this.howlT = R(2.5, 6);
            const dogs = this.list.filter((H) => H.k.dog);
            if (dogs.length) { const H = dogs[Math.floor(Math.random() * dogs.length)]; this.count.howls = (this.count.howls || 0) + 1; this.sounds.play('howl', HOWL(H.k.bark), { x: H.x, z: H.z, range: 170, level: 0.5, inside: 0 }); }
        }
    }

    _sprinklers(dt, o) {
        const on = o.month >= 4 && o.month <= 8 && o.temp > 54 && o.rain < 0.03 ? Math.max(hours(o.hour, 5.6, 8.8), hours(o.hour, 19, 20.6)) : this.sprinkle || 0;
        if (on < 0.5 && !this.drops.length) { if (this.water.n) { this.water.begin(o.eye); this.water.end(); } return; }
        let near = 1e9, at = null;
        if (on >= 0.5) for (const H of this.list) {
            if (!H.k.sprinkler || !H.lawn || H.d > 65) continue;
            // (round in jerks one way, and quickly back)
            const u = (this.t * 0.075 + H.k.seed) % 1, a = H.lawn.yaw + (u < 0.85 ? u / 0.85 : (1 - u) / 0.15) * 4.2;
            H.drip = (H.drip || 0) + dt * 75;
            while (H.drip >= 1 && this.drops.length < 850) {
                H.drip--;
                const q = a + R(-0.05, 0.05), s = R(4.5, 8.4), up = R(4.6, 5.6);
                this.drops.push({ x: H.lawn.x, y: H.lawn.y + 0.3, z: H.lawn.z, vx: Math.cos(q) * s, vy: up, vz: Math.sin(q) * s, y0: H.lawn.y });
            }
            const d = Math.hypot(H.lawn.x - o.eye.x, H.lawn.z - o.eye.z);
            if (d < near) { near = d; at = H.lawn; }
        }
        this.water.begin(o.eye);
        const l = 0.3 + 0.7 * o.light;
        for (let i = this.drops.length - 1; i >= 0; i--) {
            const p = this.drops[i];
            p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
            if (p.y < p.y0) { this.drops[i] = this.drops[this.drops.length - 1]; this.drops.pop(); continue; }
            this.water.add(p.x, p.y, p.z, 0.07, l * 0.86, l * 0.93, l, 0.6);
        }
        this.water.end();
        if (near < 40 && (this.tickT -= dt) < 0) { this.tickT = (this.t * 0.075) % 1 < 0.85 ? 0.3 : 0.07; this.sounds.play('sprinkler', TICK, { x: at.x, z: at.z, range: 40, level: 0.3 }); }
    }
}
