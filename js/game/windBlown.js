/**
 * js/game/windBlown.js
 *
 * What the air carries: leaves coming down in autumn and lying till a car goes by, litter bowling along in a wind, snow
 * smoking across an open road, dust devils on a hot dry afternoon, steam off a road the sun's come out on, hail.
 *
 *   const air = new WindBlown(scene, sounds, { ground(x, z), soft(x, z), open(x, z) (nothing built there), trees(x, z, r) -> [{ x, y, z, h, r }] });
 *   air.update(dt, { eye, month, hour, temp, clear, light, rain, snowing, snow (lying), wet, storm (0..1), wind (0..1), windAt: { x, z }, cars, you, open (country), inside, roof: in a car })
 */
import * as THREE from 'three';
import { Sprites, Copies, clamp, R, ease, hash, treeSeason, dayOfYear } from './lifeKit.js';
import { mergeGeometries } from './carModels.js';

export const AIRBORNE = { LEAVES: 260, RANGE: 42, LITTER: 7, HAIL: 420 };
/** How hard it's hailing (0..1) `t` s into a thunderstorm of this strength: one burst or two, in the warm half of the year. */
export function hailNow(storm, month, t, seed) {
    if (storm < 0.8 || month < 2 || month > 8 || hash(seed * 1.9) > 0.5) return 0;
    const at = 25 + hash(seed * 3.3) * 60, len = 35 + hash(seed * 5.1) * 45;
    return t > at && t < at + len ? Math.sin(Math.PI * (t - at) / len) : 0;
}
/** How much dry snow the wind lifts off the ground. */
export const driftNow = (snow, wind, temp) => clamp((snow - 0.15) * 2) * ease(0.28, 0.6, wind) * (temp < 33 ? 1 : 0.15);

const TURNED = [0xc8641e, 0xd98a24, 0xb5341c, 0xe0b030, 0x8f5a2a, 0x9c2a1c, 0xcaa03a].map((h) => new THREE.Color(h)), TRASH = [0xe9e6dd, 0xd9d4c8, 0xc8402f, 0xf0efe9, 0xb9a27c].map((h) => new THREE.Color(h));
const RUSTLE = [['n', 0, 3800, 2600, 0.22, 0.25, 0.8]], STONE = [['n', 0, 3200, 2200, 0.03, 0.5, 2], ['sine', 0, 1900, 1400, 0.02, 0.06]];

export class WindBlown {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        // a leaf: a folded diamond with a stalk; a paper cup and a crushed bag for the litter
        const leaf = new THREE.BufferGeometry();
        leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.055, -0.035, 0.012, 0, 0, 0, 0.05, 0, 0, -0.055, 0, 0, 0.05, 0.035, 0.012, 0, -0.002, 0, 0.05, 0.002, 0, 0.085, 0.002, 0, 0.05], 3));
        leaf.computeVertexNormals();
        this.leafMesh = new Copies(scene, leaf, new THREE.MeshLambertMaterial({ name: 'FallenLeaf', side: THREE.DoubleSide }), AIRBORNE.LEAVES, 'fallen_leaves', { color: true });
        const scrap = new THREE.IcosahedronGeometry(0.1, 1), P = scrap.attributes.position;
        for (let i = 0; i < P.count; i++) { const k = 0.62 + 0.5 * hash(Math.round(P.getX(i) * 900) + Math.round(P.getY(i) * 700) * 3 + Math.round(P.getZ(i) * 500) * 7); P.setXYZ(i, P.getX(i) * k * 1.3, P.getY(i) * k * 0.8, P.getZ(i) * k); }
        scrap.deleteAttribute('uv'); scrap.computeVertexNormals();
        const cup = mergeGeometries([new THREE.CylinderGeometry(0.045, 0.032, 0.13, 12), new THREE.CylinderGeometry(0.048, 0.048, 0.01, 12).translate(0, 0.067, 0)], [0xffffff, 0xf4f4f4]);
        this.scraps = new Copies(scene, scrap, new THREE.MeshLambertMaterial({ name: 'LitterBag' }), 12, 'litter_bags', { color: true, shadow: true });
        this.cups = new Copies(scene, cup, new THREE.MeshLambertMaterial({ name: 'LitterCup', vertexColors: true }), 12, 'litter_cups', { color: true, shadow: true });
        this.haze = new Sprites(scene, { capacity: 520, name: 'blown_snow_dust', additive: false, puff: true, far: 160, order: 2 });
        this.ice = new Sprites(scene, { capacity: AIRBORNE.HAIL + 700, name: 'hail', additive: false, far: 90 });
        this.leaves = []; this.litter = []; this.puffs = []; this.stones = []; this.lying = []; this.devil = null; this.devilT = 20;
        this.trees = []; this.treeAt = { x: 1e9, z: 1e9 }; this.owe = { leaf: 0, snow: 0, steam: 0, hail: 0 };
        this.stormT = 0; this.stormSeed = 0; this.t = 0; this.hail = 0; this.count = { leaves: 0, litter: 0, devils: 0, hail: 0 };
        this.leafSeason = undefined;      // (held by hand, for a look)
    }

    update(dt, o) {
        this.t += dt;
        const E = o.eye, W = o.windAt, G = this.env.ground;
        if (o.inside) { for (const c of [this.leafMesh, this.scraps, this.cups, this.haze, this.ice]) if (c.n) { c.begin(E); c.end(); } this._hailSound(0, o); return; }
        this._leaves(dt, o, W, G);
        this._litter(dt, o, W, G);
        this.haze.begin(E);
        this._puffs(dt, o, W, G);
        this.haze.end();
        this._hail(dt, o, W, G);
    }

    _leaves(dt, o, W, G) {
        const E = o.eye, day = dayOfYear(o.month, o.date || 15), S = treeSeason(day), falling = this.leafSeason ?? (day > 200 ? Math.min(1, S.autumn * 1.1) * (1 - ease(326, 345, day)) : 0);
        if (falling > 0.03 && Math.hypot(E.x - this.treeAt.x, E.z - this.treeAt.z) > 12) { this.treeAt = { x: E.x, z: E.z }; this.trees = this.env.trees(E.x, E.z, AIRBORNE.RANGE); }
        if (falling > 0.03 && this.trees.length) {
            this.owe.leaf = Math.min(30, this.owe.leaf + dt * falling * (1 - 0.8 * clamp(o.snow * 2)) * Math.min(26, 2 + this.trees.length * 1.1) * (0.5 + 1.6 * o.wind));
            while (this.owe.leaf >= 1 && this.leaves.length < AIRBORNE.LEAVES) {
                this.owe.leaf--;
                const T = this.trees[Math.floor(Math.random() * this.trees.length)], a = R(0, 6.283), r = Math.sqrt(Math.random()) * T.r, x = T.x + Math.cos(a) * r, z = T.z + Math.sin(a) * r, down = Math.random() < 0.5 && this.leaves.length < 120, g = G(x, z);
                if (!Number.isFinite(g)) continue;
                this.count.leaves++;
                this.leaves.push({ x, z, y: down && !this.env.soft(x, z) ? g + 0.02 : T.y + T.h * R(0.35, 0.85), g, vx: 0, vy: 0, vz: 0, a: R(0, 6.283), p: R(0, 6.283), w: R(2, 4.5), c: TURNED[Math.floor(Math.random() * TURNED.length)], s: R(0.8, 1.45), rest: down, t: 0, T: R(25, 70) });
            }
        }
        if (!this.leaves.length) { if (this.leafMesh.n) { this.leafMesh.begin(E); this.leafMesh.end(); } return; }
        const gust = o.wind > 0.35, kick = [];
        for (const v of o.cars) if (Math.abs(v.speed || 0) > 5) kick.push(v);
        this.leafMesh.begin(E);
        for (let i = this.leaves.length - 1; i >= 0; i--) {
            const f = this.leaves[i];
            f.t += dt;
            if (f.t > f.T || Math.abs(f.x - E.x) > AIRBORNE.RANGE * 1.4 || Math.abs(f.z - E.z) > AIRBORNE.RANGE * 1.4) { this.leaves[i] = this.leaves[this.leaves.length - 1]; this.leaves.pop(); continue; }
            if (f.rest) {
                // up again behind a car, or when it gusts
                for (const v of kick) {
                    const dx = f.x - v.position.x, dz = f.z - v.position.z, d = dx * dx + dz * dz;
                    if (d > 9) continue;
                    const k = Math.min(1, Math.abs(v.speed) / 18) * R(0.5, 1), l = Math.sqrt(d) || 1;
                    f.rest = false; f.vx = -Math.sin(v.yaw) * v.speed * 0.45 * k + dx / l * 2; f.vz = -Math.cos(v.yaw) * v.speed * 0.45 * k + dz / l * 2; f.vy = R(1.2, 3.8) * k;
                    if (v === o.mine || Math.random() < 0.05) this.sounds.play('leaves', RUSTLE, { x: f.x, z: f.z, range: 25, level: 0.12 });
                    break;
                }
                if (f.rest && gust && Math.random() < dt * o.wind * 0.35) { f.rest = false; f.vy = R(0.8, 2); f.vx = W.x * 0.5; f.vz = W.z * 0.5; }
            }
            if (!f.rest) {
                // (rocking down on the air, side to side)
                const k = Math.min(1, dt * 2.2), sw = Math.sin(f.p + f.t * f.w);
                f.vx += (W.x * 0.7 + Math.cos(f.a) * sw * 1.1 - f.vx) * k; f.vz += (W.z * 0.7 + Math.sin(f.a) * sw * 1.1 - f.vz) * k; f.vy += (-1.05 + Math.abs(sw) * 0.5 - f.vy) * k;
                f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.a += dt * 1.3;
                if (f.vy < 0 && f.y < f.g + 2.5) { const g = G(f.x, f.z); f.g = Number.isFinite(g) ? g : f.g; }
                if (f.y <= f.g + 0.02) { f.y = f.g + 0.02; f.rest = true; f.T = Math.max(f.T, f.t + 12); if (this.env.soft(f.x, f.z)) f.T = f.t + 6; }
            }
            const fl = f.rest ? 0.06 : 1;
            this.leafMesh.put(f.x, f.y + (f.rest ? 0.012 : 0), f.z, f.a, Math.sin(f.p + f.t * f.w) * 0.9 * fl, Math.cos(f.p + f.t * f.w * 0.8) * 0.9 * fl, f.s * Math.min(1, (f.T - f.t) * 0.7), undefined, undefined, f.c);
        }
        this.leafMesh.end();
    }

    _litter(dt, o, W, G) {
        const E = o.eye, sp = Math.hypot(W.x, W.z);
        // in town, and only when there's wind to bring it
        if (!o.open && o.wind > 0.3 && o.snow < 0.3 && this.litter.length < AIRBORNE.LITTER && Math.random() < dt * 0.25 * o.wind) {
            const back = R(18, 40), side = R(-18, 18), x = E.x - W.x / (sp || 1) * back - W.z / (sp || 1) * side, z = E.z - W.z / (sp || 1) * back + W.x / (sp || 1) * side, y = G(x, z);
            if (Number.isFinite(y) && this.env.open(x, z) && !this.env.soft(x, z)) { this.count.litter++; this.litter.push({ x, y: y + 0.1, z, vx: 0, vy: 0, vz: 0, r: 0, yaw: R(0, 6), cup: Math.random() < 0.4, c: TRASH[Math.floor(Math.random() * TRASH.length)], t: 0 }); }
        }
        if (!this.litter.length && !this.cups.n && !this.scraps.n) return;
        this.cups.begin(E); this.scraps.begin(E);
        for (let i = this.litter.length - 1; i >= 0; i--) {
            const l = this.litter[i], size = l.cup ? 0.045 : 0.09;
            l.t += dt;
            if (Math.hypot(l.x - E.x, l.z - E.z) > 60 || l.t > 90) { this.litter.splice(i, 1); continue; }
            const g = G(l.x, l.z), down = l.y <= g + size + 0.01, k = Math.min(1, dt * (down ? 0.9 : 1.6)), push = l.cup ? 0.55 : 0.8, calm = sp < 3.2;
            l.vx += ((calm && down ? 0 : W.x * push) - l.vx) * k; l.vz += ((calm && down ? 0 : W.z * push) - l.vz) * k;
            for (const v of o.cars) if (Math.abs(v.speed || 0) > 6 && (v.position.x - l.x) ** 2 + (v.position.z - l.z) ** 2 < 8) { l.vx += -Math.sin(v.yaw) * v.speed * 0.25; l.vz += -Math.cos(v.yaw) * v.speed * 0.25; l.vy = 2; }
            l.vy -= (l.cup ? 9 : 4.5) * dt;
            const nx = l.x + l.vx * dt, nz = l.z + l.vz * dt;
            // (caught against a wall)
            if (this.env.open(nx, nz)) { l.x = nx; l.z = nz; } else { l.vx *= -0.2; l.vz *= -0.2; }
            l.y += l.vy * dt;
            if (l.y < g + size) { l.y = g + size; l.vy = Math.hypot(l.vx, l.vz) > 1.5 && Math.random() < 0.3 ? R(0.4, l.cup ? 1.1 : 2) : 0; }
            l.r += Math.hypot(l.vx, l.vz) * dt / size * 0.7; if (Math.hypot(l.vx, l.vz) > 0.4) l.yaw = Math.atan2(-l.vx, -l.vz);
            (l.cup ? this.cups : this.scraps).put(l.x, l.y, l.z, l.yaw, -l.r, l.cup ? Math.PI / 2 : 0.3, 1, undefined, undefined, l.cup ? null : l.c);
        }
        this.cups.end(); this.scraps.end();
    }

    _puffs(dt, o, W, G) {
        const E = o.eye, sp = Math.hypot(W.x, W.z) || 1, L = 0.14 + 0.82 * o.light;
        const puff = (p) => { if (this.puffs.length < 500) this.puffs.push(Object.assign({ t: 0, vx: 0, vy: 0, vz: 0, grow: 1 }, p)); };
        // ---- snow running along the ground ----
        this.drift = this.driftHeld ?? driftNow(o.snow, o.wind, o.temp);
        this.owe.snow = Math.min(40, this.owe.snow + dt * this.drift * (o.open ? 130 : 55));
        while (this.owe.snow >= 1) {
            this.owe.snow--;
            // (in snakes: streaks across the wind that wander)
            const along = R(-42, 30), lane = Math.round(R(-6, 6)) * 5 + Math.sin(this.t * 0.4 + along * 0.1) * 2, x = E.x + W.x / sp * along - W.z / sp * lane + R(-0.7, 0.7), z = E.z + W.z / sp * along + W.x / sp * lane + R(-0.7, 0.7), y = G(x, z);
            if (!Number.isFinite(y) || Math.abs(y - E.y) > 12) continue;
            puff({ x, y: y + R(0.04, 0.3), z, vx: W.x * R(0.7, 1), vz: W.z * R(0.7, 1), vy: R(-0.02, 0.16), T: R(1, 2.1), s: R(0.5, 1.3), grow: 0.9, c: [L * 0.93, L * 0.96, L], a: 0.26 * this.drift });
        }
        // ---- a wet road drying in the sun ----
        const steam = this.steamHeld ?? (o.rain < 0.02 ? clamp((o.temp - 64) / 12) * ease(0.12, 0.5, o.wet) * o.clear * ease(0.35, 0.8, o.light) : 0);
        this.owe.steam = Math.min(12, this.owe.steam + dt * steam * 26);
        while (this.owe.steam >= 1) {
            this.owe.steam--;
            const a = R(0, 6.283), d = R(3, 46), x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d, y = G(x, z);
            if (!Number.isFinite(y) || this.env.soft(x, z) || Math.abs(y - E.y) > 8) continue;
            puff({ x, y: y + 0.1, z, vx: W.x * 0.15, vz: W.z * 0.15, vy: R(0.15, 0.4), T: R(2.5, 5), s: R(0.5, 1), grow: 0.55, c: [L * 0.95, L * 0.96, L * 0.97], a: 0.1 * steam });
        }
        // ---- a dust devil over a field ----
        this.devilT -= dt;
        const dry = this.devilHeld || (o.open && o.month >= 2 && o.month <= 9 && o.temp > 68 && o.wet < 0.05 && o.wind < 0.35 && o.hour > 11 && o.hour < 17.5 ? o.clear : 0);
        if (!this.devil && this.devilT < 0) {
            this.devilT = 8;
            if (Math.random() < dry) for (let i = 0; i < 8; i++) {
                const a = R(0, 6.283), d = R(35, 95), x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d;
                if (!this.env.soft(x, z) || !this.env.open(x, z)) continue;
                const h = R(0, 6.283);
                this.devil = { x, z, t: 0, T: R(18, 45), vx: Math.cos(h) * 2.6, vz: Math.sin(h) * 2.6, r: R(0.8, 1.7), h: R(8, 17), owe: 0 }; this.devilT = R(60, 200); this.count.devils++; this.devilHeld = 0;
                break;
            }
        }
        const D = this.devil;
        if (D) {
            D.t += dt; D.x += (D.vx + Math.sin(D.t * 0.7) * 1.5) * dt; D.z += (D.vz + Math.cos(D.t * 0.5) * 1.5) * dt;
            const k = Math.min(1, D.t / 4) * clamp((D.T - D.t) / 5);
            D.owe += dt * 120 * k;
            const y = G(D.x, D.z);
            while (D.owe >= 1) { D.owe--; if (Number.isFinite(y)) puff({ devil: D, a0: R(0, 6.283), lift: Math.random() ** 1.5, y: y + 0.1, x: D.x, z: D.z, T: R(1.6, 3.2), s: R(0.5, 1), grow: 0.8, c: [L * 0.72, L * 0.6, L * 0.43], a: 0.42 * k, base: y }); }
            if (D.t > D.T) this.devil = null;
            // it catches the leaves and gives you a shove
            const d = Math.hypot(D.x - o.you.x, D.z - o.you.z);
            this.shove = d < 5 ? { x: -(D.z - o.you.z) / (d + 0.5) * (1 - d / 5) * 2.2 * k, z: (D.x - o.you.x) / (d + 0.5) * (1 - d / 5) * 2.2 * k } : null;
        } else this.shove = null;
        for (let i = this.puffs.length - 1; i >= 0; i--) {
            const p = this.puffs[i];
            if ((p.t += dt) > p.T) { this.puffs[i] = this.puffs[this.puffs.length - 1]; this.puffs.pop(); continue; }
            const u = p.t / p.T;
            p.s += p.grow * dt;
            if (p.devil) {
                const Q = p.devil, h = Q.h * u * (0.35 + p.lift), r = Q.r * (0.45 + 0.13 * h), a = p.a0 + p.t * (7 - h * 0.25);
                p.x = Q.x + Math.cos(a) * r + Math.sin(this.t + h * 0.3) * h * 0.06; p.z = Q.z + Math.sin(a) * r; p.y = p.base + 0.15 + h;
            } else { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
            this.haze.add(p.x, p.y, p.z, p.s, p.c[0], p.c[1], p.c[2], p.a * Math.min(1, u * 6) * (1 - u) * 1.3);
        }
    }

    _hail(dt, o, W, G) {
        const E = o.eye, seed = o.stormSeed || 0;
        if (o.storm > 0.3) { if (seed !== this.stormSeed) { this.stormSeed = seed; this.stormT = 0; } this.stormT += dt; }
        const k = this.hail = this.hailHeld ?? hailNow(o.storm, o.month, this.stormT, seed);
        if (k < 0.01 && !this.stones.length && !this.lying.length) { if (this.ice.n) { this.ice.begin(E); this.ice.end(); } this._hailSound(0, o); return; }
        this.owe.hail = Math.min(60, this.owe.hail + dt * k * 330);
        while (this.owe.hail >= 1 && this.stones.length < AIRBORNE.HAIL) {
            this.owe.hail--;
            const a = R(0, 6.283), d = Math.sqrt(Math.random()) * 20, x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d, y = G(x, z);
            if (!Number.isFinite(y)) continue;
            this.stones.push({ x: x - W.x * 0.25, z: z - W.z * 0.25, y: E.y + R(7, 11), g: y, vx: W.x * 0.5, vz: W.z * 0.5, vy: -17, n: 0, s: R(0.016, 0.036) });
        }
        this.ice.begin(E);
        const L = 0.2 + 0.78 * o.light, draw = (x, y, z, s, a) => this.ice.add(x, y, z, s * 2.1, L * 0.93, L * 0.97, L, a);
        for (let i = this.stones.length - 1; i >= 0; i--) {
            const s = this.stones[i];
            s.vy -= 9.8 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
            // it bounces off the cars, and off whatever you're driving
            for (const v of s.n || s.vy > 0 ? [] : o.cars) {
                const top = (v.position.y || 0) + (v.height || 1.45);
                if (s.y > top || s.y < top - 0.7) continue;
                const dx = s.x - v.position.x, dz = s.z - v.position.z, c = Math.cos(v.yaw), q = Math.sin(v.yaw);
                if (Math.abs(dx * c - dz * q) < (v.width || 2) * 0.42 && Math.abs(dx * q + dz * c) < (v.length || 4.5) * 0.28) { s.y = top; s.vy = R(2, 4.5); s.vx = R(-2, 2); s.vz = R(-2, 2); s.n = 1; }
            }
            if (s.y < s.g + 0.02) {
                s.y = s.g + 0.02;
                if (++s.n > 2 || this.env.soft(s.x, s.z) && s.n > 1) { this.lying.push({ x: s.x, y: s.y, z: s.z, s: s.s, t: 0 }); if (this.lying.length > 650) this.lying.shift(); this.stones[i] = this.stones[this.stones.length - 1]; this.stones.pop(); this.count.hail++; continue; }
                s.vy = R(1.4, 3.6) / s.n; s.vx = R(-1.4, 1.4); s.vz = R(-1.4, 1.4);
            }
            draw(s.x, s.y, s.z, s.s, 0.95);
        }
        for (let i = this.lying.length - 1; i >= 0; i--) {
            const s = this.lying[i];
            if ((s.t += dt) > 75) { this.lying.splice(i, 1); continue; }
            draw(s.x, s.y, s.z, s.s, 0.95 * Math.min(1, (75 - s.t) / 20));
        }
        this.ice.end();
        this._hailSound(k, o);
        if (k > 0.05 && o.roof && Math.random() < dt * k * 30) this.sounds.play('hailRoof', STONE, { level: R(0.15, 0.6), rate: R(0.6, 1.3) });
    }
    _hailSound(k, o) { this.sounds.loop('hail', { f: 2600, q: 0.5 }).set(k * (o.roof ? 0.2 : o.inside ? 0.05 : 0.12), 0, o.roof ? 900 : 2600); }
}
