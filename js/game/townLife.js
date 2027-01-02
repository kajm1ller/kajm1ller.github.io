/**
 * js/game/townLife.js
 *
 * Small things that happen in the street: snowballs (and getting one back), an ice-cream van and its tune on a summer
 * afternoon, somebody broken down on the shoulder with the hazards going and a triangle out, people soaked by a car through
 * a puddle, people going over on the ice.
 *
 *   const life = new TownLife(scene, sounds, { ground(x, z, y), wall(from, dir, far) -> metres | null, lane(x, z), ice(x, z) 0..1, pool(x, z) 0..1,
 *       say(ped, line, loud), emote(ped, what, s), fall(ped), takeCar(seed), showCar(v, x, z, yaw), dropCar(v), bystander(x, z, yaw), steam(at, heavy) });
 *   life.update(dt, { eye, you: { x, y, z, yaw, foot }, people, cars, mine, hour, month, temp, rain, snow, wet, darkness, open, inside })
 *   life.throwBall(from, dir)   life.onYouHit = (from) => ...
 */
import * as THREE from 'three';
import { Sprites, Copies, clamp, R, hours } from './lifeKit.js';
import { mergeGeometries } from './carModels.js';

export const TOWN_LIFE = { BALL_SPEED: 19, DRENCH: 3.1, DRENCH_FROM: 6.5, TUNE_RANGE: 150, BROKE_EVERY: [60, 200], HURRY: 1.1 };
/** Does a car going `speed` through a puddle wet someone `d` m to its side? */
export const drenches = (speed, pool, d) => speed > TOWN_LIFE.DRENCH_FROM && pool > 0.35 && d < TOWN_LIFE.DRENCH * Math.min(1, speed / 13);

// Pop Goes the Weasel, as [semitones from C, eighths]
const TUNE = [[0, 2], [0, 1], [2, 2], [2, 1], [4, 1], [7, 1], [4, 1], [0, 2], [-5, 1], [0, 2], [0, 1], [2, 2], [2, 1], [4, 3], [0, 2], [-5, 1], [0, 2], [0, 1], [2, 2], [2, 1], [4, 1], [7, 1], [4, 1], [0, 3], [9, 3], [2, 2], [5, 1], [4, 3], [0, 3], [null, 9]];
const LINES = {
    soaked: ['Are you kidding me?!', 'I am SOAKED!', 'Hey! Slow down!', 'These were clean!', 'Oh, come ON!', 'There is a puddle there, genius!'],
    ball: ['Hey!', 'Oh, it is ON.', 'Right down my neck!', 'Who threw that?', 'Ow! Cold, cold, cold!', 'You are so dead.'],
    back: ['Ha! Got you!', 'How do YOU like it?', 'Eat snow!'],
    slip: ['Whoa!', 'Ow! Ice!', 'Nobody saw that.', 'Would it kill them to salt this?'],
    stuck: ['It just died on me.', 'They said forty minutes. That was an hour ago.', 'I know, I know, I should have had it looked at.', 'You wouldn\'t happen to know anything about radiators?']
};
const pick = (l) => l[Math.floor(Math.random() * l.length)];
const SPLAT = [['n', 0, 900, 260, 0.13, 0.9, 0.8], ['n', 0.02, 2600, 1600, 0.07, 0.25, 0.8]], SCOOP = [['n', 0, 2400, 1500, 0.18, 0.28, 0.9], ['n', 0.16, 1700, 2500, 0.14, 0.25, 0.9]], WHIP = [['n', 0, 500, 1300, 0.16, 0.3, 0.8]], DRENCH = [['n', 0, 900, 2600, 0.55, 0.9, 0.5]];

export class TownLife {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        const snow = new THREE.IcosahedronGeometry(0.045, 3), P = snow.attributes.position;
        for (let i = 0; i < P.count; i++) { const k = 0.95 + 0.07 * Math.sin(P.getX(i) * 95 + 1) * Math.sin(P.getY(i) * 110) + 0.03 * Math.sin(P.getZ(i) * 240); P.setXYZ(i, P.getX(i) * k, P.getY(i) * k, P.getZ(i) * k); }
        snow.computeVertexNormals();
        this.ball = new Copies(scene, snow, new THREE.MeshLambertMaterial({ name: 'Snowball', color: 0xf2f6fb, emissive: 0x20242a }), 40, 'snowballs', { shadow: true });
        this.bits = new Sprites(scene, { capacity: 420, name: 'snow_splat', additive: false, far: 90 });
        // the van's big cone and its hatch, on whichever van it is
        const part = (g, c) => [g, c], V = [part(new THREE.ConeGeometry(0.3, 0.85, 14).rotateX(Math.PI).translate(0, 0.45, 0), 0xd9a25a), part(new THREE.SphereGeometry(0.34, 14, 10).translate(0, 0.98, 0), 0xf7e3ea), part(new THREE.SphereGeometry(0.25, 12, 9).translate(0, 1.28, 0), 0xf3c9d8), part(new THREE.SphereGeometry(0.07, 8, 6).translate(0, 1.55, 0), 0xc8202a)];
        for (let i = 0; i < 6; i++) V.push(part(new THREE.BoxGeometry(0.06, 0.04, 0.3).translate(1.02, -0.42, -0.75 + i * 0.3), i % 2 ? 0xffffff : 0xe0567c), part(new THREE.BoxGeometry(0.46, 0.03, 0.3).rotateZ(-0.35).translate(1.2, -0.5, -0.75 + i * 0.3), i % 2 ? 0xffffff : 0xe0567c));
        this.cone = new Copies(scene, mergeGeometries(V.map((v) => v[0]), V.map((v) => v[1])), new THREE.MeshLambertMaterial({ vertexColors: true }), 2, 'ice_cream_cone', { shadow: true });
        const tri = []; for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + i * 2.0944, b = a + 2.0944, x = (Math.cos(a) + Math.cos(b)) * 0.13, y = (Math.sin(a) + Math.sin(b)) * 0.13; tri.push(new THREE.BoxGeometry(0.47, 0.055, 0.02).rotateZ(Math.atan2(Math.sin(b) - Math.sin(a), Math.cos(b) - Math.cos(a))).translate(x, y + 0.16, 0)); }
        this.triangle = new Copies(scene, mergeGeometries([...tri, new THREE.BoxGeometry(0.4, 0.02, 0.16)], [0xff2a14, 0xff2a14, 0xff2a14, 0x222222]), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x551008 }), 2, 'warning_triangle', { shadow: true });
        this.balls = []; this.flakes = []; this.grudges = []; this.broke = null; this.brokeT = R(20, 60); this.van = null; this.vanT = 4; this.slipT = 3; this.wasPool = new WeakMap(); this.wet = new WeakMap();
        this.count = { thrown: 0, hits: 0, back: 0, soaked: 0, slips: 0, broke: 0, vans: 0 };
    }

    update(dt, o) {
        this._snowballs(dt, o);
        this._puddles(dt, o);
        this._ice(dt, o);
        this._van(dt, o);
        this._broken(dt, o);
    }

    // ---- snowballs ----
    throwBall(from, dir, by = null) {
        const v = TOWN_LIFE.BALL_SPEED * (by ? 0.86 : 1);
        this.balls.push({ x: from.x, y: from.y, z: from.z, vx: dir.x * v, vy: dir.y * v + (by ? 0 : 1.1), vz: dir.z * v, t: 0, by });
        this.sounds.play('whip', WHIP, { x: from.x, z: from.z, range: 20, level: 0.4 });
        if (!by) this.count.thrown++;
    }
    scoop() { this.sounds.play('scoop', SCOOP, { level: 0.5 }); }
    _splat(b, n = 16) {
        for (let i = 0; i < n; i++) this.flakes.push({ x: b.x, y: b.y, z: b.z, vx: -b.vx * 0.12 + R(-1.6, 1.6), vy: R(0, 2.4), vz: -b.vz * 0.12 + R(-1.6, 1.6), t: 0, s: R(0.02, 0.07) });
        this.sounds.play('splat', SPLAT, { x: b.x, z: b.z, range: 35, level: 0.7 });
    }
    _snowballs(dt, o) {
        const E = o.eye, Y = o.you;
        for (let i = this.balls.length - 1; i >= 0; i--) {
            const b = this.balls[i], sp = Math.hypot(b.vx, b.vy, b.vz), step = sp * dt, done = (n) => { this._splat(b, n); this.balls.splice(i, 1); };
            b.t += dt; b.vy -= 9.8 * dt;
            const dir = { x: b.vx / sp, y: b.vy / sp, z: b.vz / sp }, wall = this.env.wall(b, dir, step + 0.05);
            if (wall !== null && wall < step + 0.05) { done(); continue; }
            b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
            const g = this.env.ground(b.x, b.z, b.y + 0.3);
            if (b.y < g || b.t > 5) { b.y = Math.max(b.y, g); done(10); continue; }
            if (b.by && Y.foot && Math.hypot(b.x - Y.x, b.z - Y.z) < 0.42 && b.y > Y.y && b.y < Y.y + 1.85) { done(); this.count.back++; if (this.onYouHit) this.onYouHit(b); this.env.say(b.by, pick(LINES.back), false); this.env.emote(b.by, 'laugh', 1.8); continue; }
            let hit = null;
            for (const p of o.people) {
                if (p === b.by || p.isDead || !p.mesh) continue;
                const q = p.mesh.position, k = p.mesh.scale.y || 1;
                if (Math.hypot(q.x - b.x, q.z - b.z) < 0.4 && b.y > q.y && b.y < q.y + 1.85 * k) { hit = p; break; }
            }
            if (hit) { done(22); if (!b.by) this._hitPerson(hit); continue; }
            for (const v of o.cars) {
                const dx = b.x - v.position.x, dz = b.z - v.position.z, c = Math.cos(v.yaw), s = Math.sin(v.yaw), h = (v.position.y || 0);
                if (Math.abs(dx * c - dz * s) < (v.width || 1.9) / 2 && Math.abs(dx * s + dz * c) < (v.length || 4.5) / 2 && b.y > h + 0.2 && b.y < h + (v.height || 1.45)) { hit = v; break; }
            }
            if (hit) { done(); if (this.onCarHit && !b.by) this.onCarHit(hit, b); }
        }
        // ---- getting one back ----
        for (let i = this.grudges.length - 1; i >= 0; i--) {
            const G = this.grudges[i], p = G.p;
            if ((G.t -= dt) > 0) continue;
            this.grudges.splice(i, 1);
            if (p.isDead || !p.mesh || !Y.foot || p.state === 'fleeing' || p.state === 'downed') continue;
            const q = p.mesh.position, dx = Y.x - q.x, dz = Y.z - q.z, d = Math.hypot(dx, dz);
            if (d > 18 || d < 1) continue;
            const t = d / (TOWN_LIFE.BALL_SPEED * 0.86), from = { x: q.x + dx / d * 0.5, y: q.y + 1.5, z: q.z + dz / d * 0.5 }, up = (Y.y + 1.35 - from.y + 4.9 * t * t) / (t * TOWN_LIFE.BALL_SPEED * 0.86), off = R(-0.035, 0.035);
            this.env.emote(p, 'fist', 0.6);
            this.throwBall(from, { x: dx / d - dz / d * off, y: up, z: dz / d + dx / d * off }, p);
        }
        this.ball.begin(E);
        for (const b of this.balls) this.ball.put(b.x, b.y, b.z, b.t * 9, b.t * 13);
        if (o.held) this.ball.put(o.held.x, o.held.y, o.held.z, 0.4, 0.2, 0, o.held.k);
        this.ball.end();
        this._flakes(dt, o);
    }
    _flakes(dt, o) {
        if (!this.flakes.length && !this.bits.n) return;
        const l = 0.16 + 0.8 * o.light;
        this.bits.begin(o.eye);
        for (let i = this.flakes.length - 1; i >= 0; i--) {
            const f = this.flakes[i];
            if ((f.t += dt) > 0.9) { this.flakes[i] = this.flakes[this.flakes.length - 1]; this.flakes.pop(); continue; }
            f.vy -= (f.wet ? 9.8 : 7) * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
            if (f.wet) this.bits.add(f.x, f.y, f.z, f.s, l * 0.66, l * 0.72, l * 0.78, 0.75 * (1 - f.t / 0.9)); else this.bits.add(f.x, f.y, f.z, f.s, l * 0.95, l * 0.98, l, 1 - f.t / 0.9);
        }
        this.bits.end();
    }
    _hitPerson(p) {
        this.count.hits++;
        this.env.say(p, pick(LINES.ball), true);
        // most laugh it off and some throw one back; do it enough and they've had it
        p._snowed = (p._snowed || 0) + 1;
        if (p._snowed > 3) { this.env.emote(p, 'shake', 1.6); if (this.onFedUp) this.onFedUp(p); return; }
        this.env.emote(p, Math.random() < 0.5 ? 'swat' : 'laugh', 1.5);
        if (Math.random() < 0.6) this.grudges.push({ p, t: R(1.6, 3) });
    }

    // ---- a car through a puddle beside someone ----
    _puddles(dt, o) {
        void dt;
        if (o.wet < 0.2) return;
        for (const v of o.cars) {
            const sp = Math.abs(v.speed || 0);
            if (sp < TOWN_LIFE.DRENCH_FROM || Math.abs(v.position.x - o.eye.x) > 45 || Math.abs(v.position.z - o.eye.z) > 45) continue;
            const s = Math.sin(v.yaw), c = Math.cos(v.yaw), hw = (v.width || 1.9) * 0.42, W = this.wasPool.get(v) || [0, 0];
            for (const e of [0, 1]) {
                const side = e ? 1 : -1, x = v.position.x + side * hw * c - s * 1.3, z = v.position.z - side * hw * s - c * 1.3, pool = this.env.pool(x, z);
                if (pool > 0.35 && W[e] <= 0.35) {
                    const spray = (px, pz) => { const dx = px - x, dz = pz - z, lat = (dx * c - dz * s) * side, al = dx * s + dz * c; return lat > 0 && Math.abs(al) < 2.6 ? Math.hypot(lat, al * 0.5) : 1e9; };
                    let got = false;
                    for (const p of o.people) if (p.mesh && !p.isDead && drenches(sp, pool, spray(p.mesh.position.x, p.mesh.position.z))) { got = true; this._soak(p, v, o); }
                    if (o.you.foot && drenches(sp, pool, spray(o.you.x, o.you.z))) { got = true; if (this.onYouSoaked) this.onYouSoaked(v, sp); }
                    if (got) { for (let i = 0; i < 60; i++) this.flakes.push({ x: x + R(-0.6, 0.6), y: (v.position.y || 0) + 0.15, z: z + R(-0.6, 0.6), vx: c * side * R(1.5, 6), vy: R(1, 4.4), vz: -s * side * R(1.5, 6), t: 0, s: R(0.03, 0.11), wet: 1 }); this.sounds.play('drench', DRENCH, { x, z, range: 45, level: 0.8 }); }
                }
                W[e] = pool;
            }
            this.wasPool.set(v, W);
        }
    }
    _soak(p, v, o) {
        if ((this.wet.get(p) || 0) > performance.now()) return;
        this.wet.set(p, performance.now() + 15000);
        this.count.soaked++;
        this.env.emote(p, 'swat', 0.9);
        setTimeout(() => { this.env.say(p, pick(LINES.soaked), true); this.env.emote(p, v === o.mine ? 'fist' : 'shake', 1.8); }, 350);
    }

    // ---- ice underfoot ----
    _ice(dt, o) {
        if ((this.slipT -= dt) > 0) return;
        this.slipT = 0.5;
        if (o.temp > 33) return;
        for (const p of o.people) {
            if (!p.mesh || p.isDead || (p.state !== 'walking' && p.state !== 'fleeing') || Math.abs(p.mesh.position.x - o.eye.x) > 45 || Math.abs(p.mesh.position.z - o.eye.z) > 45) continue;
            const k = this.env.ice(p.mesh.position.x, p.mesh.position.z);
            if (k < 0.3 || Math.random() > k * (p.state === 'fleeing' ? 0.3 : 0.05)) continue;
            this.count.slips++;
            this.env.fall(p);
            setTimeout(() => this.env.say(p, pick(LINES.slip), false), 900);
            return;
        }
    }

    // ---- the ice-cream van ----
    _van(dt, o) {
        const on = this.vanHeld || (o.month >= 4 && o.month <= 8 && o.temp > 68 && o.rain < 0.03 && !o.open ? hours(o.hour, 12.5, 20) : 0);
        if (!this.van && (this.vanT -= dt) < 0) {
            this.vanT = 5;
            const v = on > 0.5 && o.cars.find((c) => c.modelId === 'van' && c !== o.mine && !c.isParked && !c.driverGone && !c.driverDead);
            if (v) { this.van = { v, note: 0, t: 0 }; this.count.vans++; }
        }
        const T = this.van;
        this.cone.begin(o.eye);
        if (T) {
            const v = T.v, d = Math.hypot(v.position.x - o.eye.x, v.position.z - o.eye.z);
            if (!o.cars.includes(v) && d > 60 || d > 260 || v.driverDead || v.driverGone || v === o.mine || v.burnt || (on < 0.1 && d > 60)) { this.van = null; this.vanT = 30; }
            else {
                _e.set(v.groundPitch || 0, v.yaw, v.groundRoll || 0);
                _p.set(0, (v.height || 2) - 0.04, 0.35).applyEuler(_e);
                this.cone.put(v.position.x + _p.x, (v.position.y || 0) + _p.y, v.position.z + _p.z, v.yaw, v.groundPitch || 0, v.groundRoll || 0);
                T.t -= dt;
                while (T.t <= 0) {
                    const [n, len] = TUNE[T.note];
                    T.note = (T.note + 1) % TUNE.length; T.t += len * 0.165;
                    if (n === null) continue;
                    // (a music box through a tired little horn)
                    const f = 1046.5 * Math.pow(2, n / 12);
                    this.sounds.play('chime', [['triangle', 0, f, f, 0.5, 0.2], ['sine', 0, f * 2.01, f * 2.01, 0.28, 0.09], ['square', 0, f, f, 0.12, 0.02], ['n', 0, 4200, 3600, 0.012, 0.1, 2]], { x: v.position.x, z: v.position.z, range: TOWN_LIFE.TUNE_RANGE, level: 0.5 });
                }
            }
        }
        this.cone.end();
    }

    // ---- broken down ----
    _broken(dt, o) {
        const E = o.eye;
        if (!this.broke) {
            if ((this.brokeT -= dt) < 0) {
                this.brokeT = 4;
                if ((o.open || this.brokeHeld) && o.you.car && o.you.speed > 8) {
                    const fx = -Math.sin(o.you.yaw), fz = -Math.cos(o.you.yaw), far = R(190, 260), q = this.env.lane(o.you.x + fx * far, o.you.z + fz * far, o.you.yaw);
                    // (ahead, going your way, pulled half off the road)
                    if (q && Math.cos(q.yaw - o.you.yaw) > 0.7) {
                        const x = q.x + Math.cos(q.yaw) * 2.5, z = q.z - Math.sin(q.yaw) * 2.5, v = Number.isFinite(this.env.ground(x, z)) ? this.env.takeCar(Math.floor(Math.random() * 1e6)) : null;
                        if (v) {
                            this.env.showCar(v, x, z, q.yaw + R(-0.03, 0.03)); v.hazards = true; this.count.broke++;
                            const b = (d, r) => ({ x: x + Math.sin(q.yaw) * d + Math.cos(q.yaw) * r, z: z + Math.cos(q.yaw) * d - Math.sin(q.yaw) * r });
                            this.broke = { v, x, z, yaw: q.yaw, tri: b(16, -0.5), who: this.env.bystander(b(-0.5, 2), q.yaw + Math.PI / 2), steam: 0, heavy: Math.random() < 0.6, said: 0, t: 0 };
                        }
                    }
                }
            }
        }
        const B = this.broke;
        this.triangle.begin(E);
        if (B) {
            B.t += dt;
            const d = Math.hypot(B.x - E.x, B.z - E.z), moved = Math.hypot(B.v.position.x - B.x, B.v.position.z - B.z) > 1.5;
            this.triangle.put(B.tri.x, this.env.ground(B.tri.x, B.tri.z) + 0.01, B.tri.z, B.yaw);
            if (B.heavy && !moved && !B.v.burnt && d < 160 && (B.steam -= dt) < 0) {
                B.steam = R(0.12, 0.3);
                const L = (B.v.length || 4.5) * 0.36;
                this.env.steam(_v.set(B.v.position.x - Math.sin(B.v.yaw) * L, (B.v.position.y || 0) + 0.95, B.v.position.z - Math.cos(B.v.yaw) * L));
            }
            if (B.who && !B.who.isDead && d < 11 && B.said < 2 && (B.talk = (B.talk ?? 1) - dt) < 0) { B.said++; B.talk = 9; this.env.say(B.who, pick(LINES.stuck), false); this.env.emote(B.who, 'shrug', 1.6); }
            if (moved && B.v.isPlayer) B.v.hazards = false;
            if (d > 420) { if (!moved && !B.v.isPlayer) { B.v.hazards = false; this.env.dropCar(B.v); } this.broke = null; this.brokeT = R(...TOWN_LIFE.BROKE_EVERY); }
        }
        this.triangle.end();
    }
}
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
