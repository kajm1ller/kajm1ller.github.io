/**
 * js/game/critters.js
 *
 * The small ones: squirrels that keep a tree between you and them, rabbits out on the lawns at dusk, crows and starlings in
 * rows along the power lines, fireflies on June evenings, moths round the street lamps, and eyes shining back at your
 * headlights from the verge.
 *
 *   const critters = new Critters(scene, sounds, { ground(x, z), soft(x, z), open(x, z), trees(x, z, r), lines: [PowerLines, ...], lamps: [StreetLamps, ...] });
 *   critters.update(dt, { eye, you: { x, z, speed, yaw, car }, hour, month, temp, darkness, light, rain, snow, wind, town (not country), fog, deer, cars, inside, beams (headlights on) })
 *   critters.bang(x, z, far)
 */
import * as THREE from 'three';
import { Sprites, Copies, Birds, clamp, R, ease, hash, hours } from './lifeKit.js';
import { mergeGeometries } from './carModels.js';

export const CRITTERS = { SQUIRRELS: 7, RABBITS: 5, FLIES: 90, PERCHED: 90, SHINE: 75 };
/** Who's about: 0..1 each. */
export function about(o) {
    const fair = 1 - clamp(o.rain * 3);
    return {
        squirrels: hours(o.hour, 6.5, 18.8) * fair * (o.temp < 18 ? 0.3 : 1), rabbits: Math.max(hours(o.hour, 4.5, 8), hours(o.hour, 18, 29), 0.1) * fair,
        flies: o.month >= 5 && o.month <= 7 && o.temp > 57 ? hours(o.hour, 20.3, 24) * fair * clamp(1.4 - o.wind * 2) : 0,
        moths: o.month >= 4 && o.month <= 9 && o.temp > 52 ? ease(0.5, 0.9, o.darkness) * fair : 0, perched: hours(o.hour, 6, 19.5) * clamp(1.5 - o.wind * 1.6)
    };
}
/** What a squirrel or a rabbit does about something `d` m away coming at `speed`. */
export const spooked = (d, speed, car) => d < (car ? 15 : speed > 3.5 ? 13 : speed > 0.4 ? 7 : 3.2);

const ball = (x, y, z, sx, sy, sz, rx = 0) => new THREE.SphereGeometry(1, 9, 7).scale(sx, sy, sz).rotateX(rx).translate(x, y, z);
const merge = (l) => mergeGeometries(l.map((a) => a[0]), l.map((a) => a[1]));
// (nose at -z; white where the coat's own colour goes)
const squirrel = () => merge([[ball(0, 0.085, 0, 0.055, 0.06, 0.1, 0.2), 0xffffff], [ball(0, 0.07, -0.02, 0.045, 0.045, 0.08), 0xd8cdbb], [ball(0, 0.14, -0.115, 0.037, 0.037, 0.05, 0.2), 0xffffff], [ball(0.024, 0.18, -0.1, 0.011, 0.02, 0.008), 0xffffff], [ball(-0.024, 0.18, -0.1, 0.011, 0.02, 0.008), 0xffffff],
    [ball(0.03, 0.15, -0.135, 0.008, 0.008, 0.008), 0x0c0a08], [ball(-0.03, 0.15, -0.135, 0.008, 0.008, 0.008), 0x0c0a08], [ball(0, 0.145, 0.13, 0.045, 0.05, 0.085, -0.7), 0xe4dccf], [ball(0, 0.235, 0.165, 0.045, 0.075, 0.045, -0.2), 0xe4dccf], [ball(0, 0.3, 0.13, 0.035, 0.045, 0.045), 0xe4dccf],
    [ball(0.035, 0.03, 0.05, 0.02, 0.03, 0.045), 0xffffff], [ball(-0.035, 0.03, 0.05, 0.02, 0.03, 0.045), 0xffffff], [ball(0.025, 0.035, -0.08, 0.012, 0.035, 0.014), 0xffffff], [ball(-0.025, 0.035, -0.08, 0.012, 0.035, 0.014), 0xffffff]]);
const rabbit = () => merge([[ball(0, 0.11, 0.02, 0.075, 0.095, 0.13, 0.15), 0xffffff], [ball(0, 0.12, 0.08, 0.08, 0.09, 0.085), 0xffffff], [ball(0, 0.19, -0.12, 0.045, 0.047, 0.062), 0xffffff], [ball(0.022, 0.285, -0.09, 0.014, 0.065, 0.009, 0.25), 0xe6d2c0], [ball(-0.022, 0.285, -0.09, 0.014, 0.065, 0.009, 0.25), 0xe6d2c0],
    [ball(0.037, 0.2, -0.14, 0.01, 0.012, 0.012), 0x0d0a07], [ball(-0.037, 0.2, -0.14, 0.01, 0.012, 0.012), 0x0d0a07], [ball(0, 0.11, 0.165, 0.032, 0.035, 0.028), 0xffffff], [ball(0.05, 0.03, 0.07, 0.024, 0.025, 0.075), 0xd6c6b4], [ball(-0.05, 0.03, 0.07, 0.024, 0.025, 0.075), 0xd6c6b4], [ball(0.028, 0.035, -0.08, 0.014, 0.035, 0.022), 0xd6c6b4], [ball(-0.028, 0.035, -0.08, 0.014, 0.035, 0.022), 0xd6c6b4]]);
export const perched = () => merge([[ball(0, 0.1, 0.01, 0.055, 0.1, 0.062, 0.35), 0xffffff], [ball(0, 0.205, -0.045, 0.036, 0.036, 0.04), 0xffffff], [new THREE.ConeGeometry(0.012, 0.055, 5).rotateX(-Math.PI / 2).translate(0, 0.2, -0.1), 0x6a604a], [new THREE.BoxGeometry(0.05, 0.012, 0.13).rotateX(0.9).translate(0, 0.005, 0.08), 0xffffff]]);
const FUR = [0x77695a, 0x7d6c58, 0x8d5a34, 0x2b2522, 0x80705e].map((c) => new THREE.Color(c)), HARE = [0x8a7459, 0x7c6850, 0x94805f].map((c) => new THREE.Color(c));
const SCOLD = [['square', 0, 1900, 1500, 0.06, 0.05], ['n', 0, 2600, 1800, 0.06, 0.2, 3]], CAW = [['sawtooth', 0, 620, 480, 0.24, 0.1], ['n', 0, 1500, 1100, 0.24, 0.25, 1.4]], FLUTTER = Array.from({ length: 9 }, (_, i) => ['n', i * 0.055, 900, 500, 0.05, 0.3, 0.9]);
const INK = new THREE.Color(0x17171b);
const turn = (a, to, k) => a + (((to - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;

export class Critters {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        const coat = () => new THREE.MeshLambertMaterial({ vertexColors: true });
        this.sq = new Copies(scene, squirrel(), coat(), CRITTERS.SQUIRRELS + 2, 'squirrels', { color: true, shadow: true });
        this.rb = new Copies(scene, rabbit(), coat(), CRITTERS.RABBITS + 2, 'rabbits', { color: true, shadow: true });
        this.sit = new Copies(scene, perched(), coat(), CRITTERS.PERCHED, 'wire_birds', { color: true });
        this.fly = new Birds(scene, CRITTERS.PERCHED, 'wire_birds_up');
        this.lights = new Sprites(scene, { capacity: 420, name: 'fireflies_moths_eyes', far: 170 });
        this.list = []; this.hares = []; this.rows = []; this.flies = []; this.spawnT = 1; this.rowT = 2; this.t = 0;
        this.count = { squirrels: 0, rabbits: 0, rows: 0, flights: 0, up: 0 };
    }
    bang(x, z, far = 130) {
        for (const r of this.rows) if (!r.up && Math.hypot(r.x - x, r.z - z) < far) this._off(r, x, z);
        for (const s of this.list) if (Math.hypot(s.x - x, s.z - z) < far * 0.5) s.scare = { x, z };
        for (const s of this.hares) if (Math.hypot(s.x - x, s.z - z) < far * 0.6) this._bolt(s, x, z);
    }

    update(dt, o) {
        this.t += dt;
        const A = this.now = about(o), E = o.eye, Y = o.you;
        if (this.all) for (const k in A) A[k] = 1;
        this.spawnT -= dt;
        if (this.spawnT < 0 && !o.inside) {
            this.spawnT = R(1.2, 3);
            if (this.list.length < CRITTERS.SQUIRRELS * A.squirrels && (o.town || Math.random() < 0.7)) this._squirrel(E);
            if (this.hares.length < CRITTERS.RABBITS * A.rabbits && Math.random() < 0.6) this._rabbit(E);
        }
        this._squirrels(dt, o, E, Y);
        this._rabbits(dt, o, E, Y);
        this._rows(dt, o, A, E);
        this.lights.begin(E);
        if (!o.inside) { this._flies(dt, o, A, E); this._moths(o, A, E); this._eyes(o, E, Y); }
        this.lights.end();
    }

    _squirrel(E) {
        const T = this.env.trees(E.x, E.z, 48).filter((t) => t.h > 5 && Math.hypot(t.x - E.x, t.z - E.z) > 11);
        if (!T.length) return;
        const t = T[Math.floor(Math.random() * T.length)], a = R(0, 6.283), d = R(1.5, 7), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
        if (!this.env.soft(x, z) || !this.env.open(x, z) || (this.env.wild && this.env.wild(x, z) <= 0)) return;
        this.count.squirrels++;
        this.list.push({ x, z, y: this.env.ground(x, z), yaw: R(0, 6.283), to: null, tree: t, state: 'look', t: R(0, 2), hop: 0, sp: 0, climb: 0, side: 0, c: FUR[Math.floor(Math.random() * FUR.length)], s: R(0.95, 1.15), scold: R(1, 3) });
    }
    _squirrels(dt, o, E, Y) {
        this.sq.begin(E);
        for (let i = this.list.length - 1; i >= 0; i--) {
            const s = this.list[i], T = s.tree, d = Math.hypot(s.x - Y.x, s.z - Y.z);
            if (Math.hypot(s.x - E.x, s.z - E.z) > 75) { this.list.splice(i, 1); continue; }
            s.t -= dt;
            const fright = s.scare || (spooked(d, Y.speed, Y.car) ? Y : null);
            if (fright && s.state !== 'tree' && s.state !== 'climb') { s.state = 'tree'; s.scare = null; }
            let want = 0;
            if (s.state === 'look') { if (s.t < 0) { s.state = 'hop'; const a = R(0, 6.283), r = R(1, 8); s.to = { x: T.x + Math.cos(a) * r, z: T.z + Math.sin(a) * r }; s.t = 6; } }
            else if (s.state === 'hop' || s.state === 'tree') {
                const to = s.state === 'tree' ? T : s.to, dx = to.x - s.x, dz = to.z - s.z, l = Math.hypot(dx, dz);
                s.yaw = turn(s.yaw, Math.atan2(-dx, -dz), Math.min(1, dt * 9)); want = s.state === 'tree' ? 5.5 : 1.7;
                if (s.state === 'tree' && l < 0.45) { s.state = 'climb'; s.climb = 0; s.stay = R(6, 16); }
                else if (s.state === 'hop' && (l < 0.3 || s.t < 0 || !this.env.soft(s.x + dx / l * 0.5, s.z + dz / l * 0.5))) { s.state = 'look'; s.t = R(1, 5); }
            }
            s.sp += (want - s.sp) * Math.min(1, dt * 12);
            if (s.state === 'climb') {
                // up the far side of the trunk from you, and round it as you go round
                const a = Math.atan2(T.z - Y.z, T.x - Y.x);
                s.side = s.climb === 0 ? a : turn(s.side, a, Math.min(1, dt * 1.6));
                const top = Math.min(T.h * 0.42, 5);
                s.stay -= dt; s.climb = s.stay > 0 ? Math.min(top, s.climb + dt * 3.2) : Math.max(0, s.climb - dt * 1.8);
                const r = Math.max(0.13, T.h * 0.016) + 0.05, going = s.climb < top && s.stay > 0;
                s.x = T.x + Math.cos(s.side) * r; s.z = T.z + Math.sin(s.side) * r;
                if (!going && (s.scold -= dt) < 0) { s.scold = R(0.12, 0.3) * (Math.random() < 0.2 ? 14 : 1); this.sounds.play('squirrel', SCOLD, { x: s.x, z: s.z, range: 26, level: 0.35, rate: R(0.9, 1.1) }); }
                if (s.stay < 0 && s.climb <= 0) { if (d < 16) s.stay = R(4, 9); else { s.state = 'look'; s.t = R(0.5, 2); } }
                this.sq.put(s.x, T.y + 0.1 + s.climb, s.z, Math.atan2(Math.cos(s.side), Math.sin(s.side)), (s.stay > 0 ? 1 : -1) * Math.PI / 2, 0, s.s, undefined, undefined, s.c);
                continue;
            }
            s.hop = (s.hop + dt * (s.sp > 3 ? 4.6 : 3)) % 1;
            s.x -= Math.sin(s.yaw) * s.sp * dt; s.z -= Math.cos(s.yaw) * s.sp * dt;
            const g = this.env.ground(s.x, s.z), m = clamp(s.sp / 1.2), lift = Math.abs(Math.sin(s.hop * Math.PI)) * 0.07 * m;
            if (Number.isFinite(g)) s.y = g;
            // (still: sat up over something it's found)
            this.sq.put(s.x, s.y + lift, s.z, s.yaw, m * Math.cos(s.hop * Math.PI * 2) * 0.35 + (1 - m) * (s.state === 'look' && s.t > 0.4 ? 0.75 : 0), 0, s.s, undefined, undefined, s.c);
        }
        this.sq.end();
    }

    _rabbit(E) {
        for (let i = 0; i < 6; i++) {
            const a = R(0, 6.283), d = R(14, 55), x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d;
            if (!this.env.soft(x, z) || !this.env.open(x, z)) continue;
            this.count.rabbits++;
            this.hares.push({ x, z, y: this.env.ground(x, z), yaw: R(0, 6.283), t: R(1, 6), run: 0, hop: 0, c: HARE[Math.floor(Math.random() * 3)], s: R(0.95, 1.2), sp: 0 });
            return;
        }
    }
    _bolt(s, x, z) { s.run = R(2.2, 4); s.way = Math.atan2(-(s.x - x), -(s.z - z)) + R(-0.5, 0.5); s.jink = 0.3; }
    _rabbits(dt, o, E, Y) {
        this.rb.begin(E);
        for (let i = this.hares.length - 1; i >= 0; i--) {
            const s = this.hares[i], d = Math.hypot(s.x - Y.x, s.z - Y.z);
            if (Math.hypot(s.x - E.x, s.z - E.z) > 90) { this.hares.splice(i, 1); continue; }
            // (it sits tight, then goes, this way and that)
            if (s.run <= 0 && d < (Y.car && Y.speed > 2 ? 11 : Y.speed > 3.5 ? 9 : Y.speed > 0.4 ? 5 : 2)) this._bolt(s, Y.x, Y.z);
            let want = 0;
            if (s.run > 0) { s.run -= dt; want = 8; if ((s.jink -= dt) < 0) { s.jink = R(0.25, 0.6); s.way += R(0.5, 1.1) * (Math.random() < 0.5 ? -1 : 1); } }
            else if ((s.t -= dt) < 0) { s.t = R(1.5, 7); s.nudge = R(0.25, 0.7); s.way = s.yaw + R(-1, 1); }
            if (s.nudge > 0) { s.nudge -= dt; want = Math.max(want, 1); }
            s.sp += (want - s.sp) * Math.min(1, dt * 9);
            if (s.way !== undefined) s.yaw = turn(s.yaw, s.way, Math.min(1, dt * 8));
            const nx = s.x - Math.sin(s.yaw) * s.sp * dt, nz = s.z - Math.cos(s.yaw) * s.sp * dt;
            if (this.env.open(nx, nz)) { s.x = nx; s.z = nz; } else if (s.way !== undefined) s.way += 1.5;
            const g = this.env.ground(s.x, s.z), m = clamp(s.sp / 1.5);
            if (Number.isFinite(g)) s.y = g;
            s.hop = (s.hop + dt * (s.sp > 3 ? 3.6 : 2.4)) % 1;
            this.rb.put(s.x, s.y + Math.abs(Math.sin(s.hop * Math.PI)) * 0.16 * m, s.z, s.yaw, m * Math.cos(s.hop * Math.PI * 2) * 0.3, 0, s.s, undefined, undefined, s.c);
        }
        this.rb.end();
    }

    // ---- birds in rows on the wires ----
    _row(E) {
        for (const L of this.env.lines) {
            if (!L || !L.built || !L.n) continue;
            const near = [];
            for (let i = 0; i < L.n; i++) if (L.poles.state[i] === 0 && L.spansOf[i].length && Math.abs(L.poles.x[i] - E.x) < 120 && Math.abs(L.poles.z[i] - E.z) < 120) near.push(i);
            for (let k = 0; k < 5 && near.length; k++) {
                const p = near[Math.floor(Math.random() * near.length)], s = L.spansOf[p][Math.floor(Math.random() * L.spansOf[p].length)], a = L.spanA[s], b = L.spanB[s];
                if (L.snapped.has(s) || L.poles.state[a] || L.poles.state[b] || this.rows.some((r) => r.L === L && r.s === s)) continue;
                const A = L._attach(s, a, 0, new THREE.Vector3()).clone(), B = L._attach(s, b, 0, new THREE.Vector3()).clone(), c = A.distanceTo(B);
                if (!(c > 15 && c < 140)) continue;
                const crow = Math.random() < 0.3, n = crow ? 1 + Math.floor(R(0, 4)) : 5 + Math.floor(R(0, 22)), sag = 0.12 + c * 0.022, at = R(0.15, 0.55), yaw = Math.atan2(-(B.z - A.z), B.x - A.x), list = [];
                let t = at;
                for (let j = 0; j < n; j++) {
                    t += (crow ? R(0.4, 2.5) : Math.random() < 0.12 ? R(0.5, 1.4) : R(0.15, 0.26)) / c;
                    if (t > 0.95) break;
                    list.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t - 4 * sag * t * (1 - t) + 0.01, z: A.z + (B.z - A.z) * t, yaw: yaw + (Math.random() < 0.85 ? 0 : Math.PI), q: R(0, 9), wait: 0, t: 0, vx: 0, vy: 0, vz: 0, s: crow ? R(1.9, 2.2) : R(0.85, 1.05) });
                }
                if (!list.length || this.rows.reduce((m, r) => m + r.list.length, 0) + list.length > CRITTERS.PERCHED) return;
                this.count.rows++;
                this.rows.push({ L, s, crow, list, x: (A.x + B.x) / 2, z: (A.z + B.z) / 2, y: A.y, up: false, t: 0, T: R(40, 160), caw: R(2, 9) });
                return;
            }
        }
    }
    _off(r, x, z) {
        r.up = true; r.t = 0; this.count.up++;
        r.way = Math.atan2(r.z - z, r.x - x) + R(-0.6, 0.6);
        for (const b of r.list) b.wait = Math.hypot(b.x - x, b.z - z) * 0.012 + R(0, 0.35);
        this.sounds.play('wings', FLUTTER, { x: r.x, z: r.z, range: 45, level: 0.35 });
        if (r.crow) this.sounds.play('caw', CAW, { x: r.x, z: r.z, range: 130, level: 0.5 });
    }
    _rows(dt, o, A, E) {
        if ((this.rowT -= dt) < 0) { this.rowT = R(3, 9); if (this.rows.length < 4 && Math.random() < A.perched && !o.inside) this._row(E); }
        this.sit.begin(E); this.fly.begin(E, 0.2 + 0.8 * o.light, o.fog);
        for (let i = this.rows.length - 1; i >= 0; i--) {
            const r = this.rows[i];
            r.t += dt;
            if (!r.up) {
                if (Math.hypot(r.x - E.x, r.z - E.z) > 190) { this.rows.splice(i, 1); continue; }
                if (r.t > r.T || r.L.snapped.has(r.s) || r.L.poles.state[r.L.spanA[r.s]] || r.L.poles.state[r.L.spanB[r.s]]) this._off(r, r.x + R(-5, 5), r.z + R(-5, 5));
                if (r.crow && (r.caw -= dt) < 0) { r.caw = R(6, 25); for (let k = 0; k < 2; k++) this.sounds.play('caw', CAW, { x: r.x, z: r.z, range: 130, level: 0.35, rate: R(0.9, 1.1) }); }
            } else if (r.t > 12) { this.rows.splice(i, 1); continue; }
            for (const b of r.list) {
                if (r.up && (b.wait -= dt) < 0) {
                    b.t += dt;
                    const k = Math.min(1, dt * 2.5), a = r.way + Math.sin(r.t * 0.8 + b.q) * 0.35, sp = 9;
                    b.vx += (Math.cos(a) * sp - b.vx) * k; b.vz += (Math.sin(a) * sp - b.vz) * k; b.vy += ((b.t < 0.5 ? -0.8 : b.t < 4 ? 2.4 : 0.6) - b.vy) * k;
                    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
                    this.fly.put(b.x, b.y, b.z, Math.atan2(-b.vx, -b.vz), 0, 0, r.crow ? 0.95 : 0.4, b.t * (r.crow ? 27 : 60) + b.q, 0.1, 0.8, 0.06, 0.06, 0.07);
                } else this.sit.put(b.x, b.y, b.z, b.yaw + Math.sin(this.t * 0.6 + b.q) * 0.25, Math.sin(this.t * 1.3 + b.q * 2) > 0.96 ? 0.5 : 0, 0, b.s, undefined, undefined, INK);
            }
        }
        this.sit.end(); this.fly.end();
    }

    _flies(dt, o, A, E) {
        const want = Math.round(CRITTERS.FLIES * A.flies * (o.town ? 0.6 : 1));
        for (let k = 0; k < 3 && this.flies.length < want; k++) {
            const a = R(0, 6.283), d = Math.sqrt(Math.random()) * 46, x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d;
            if (!this.env.soft(x, z)) continue;
            const y = this.env.ground(x, z);
            if (Number.isFinite(y)) this.flies.push({ x, z, y: y + R(0.25, 2), t: R(-5, 0), yaw: R(0, 6.283), every: R(4.5, 6.5), hi: R(0, 1) });
        }
        for (let i = this.flies.length - 1; i >= 0; i--) {
            const f = this.flies[i];
            f.t += dt;
            if (Math.hypot(f.x - E.x, f.z - E.z) > 55 || (i >= want && f.t < 0)) { this.flies.splice(i, 1); continue; }
            f.yaw += R(-1, 1) * dt * 2; f.x += Math.cos(f.yaw) * 0.35 * dt; f.z += Math.sin(f.yaw) * 0.35 * dt;
            if (f.t > f.every) f.t = 0;
            // (a slow flash as it swoops up)
            const u = f.t / 0.75;
            if (u < 0 || u > 1) continue;
            const k = Math.sin(Math.PI * u) ** 0.7, y = f.y + u * u * 0.45;
            this.lights.add(f.x, y, f.z, 0.34, 0.62, 1, 0.16, 0.3 * k); this.lights.add(f.x, y, f.z, 0.085, 0.85, 1, 0.4, k);
        }
    }
    _moths(o, A, E) {
        if (A.moths < 0.1) return;
        let n = 0;
        for (const L of this.env.lamps) {
            if (!L || !L.visible) continue;
            for (let k = 0; k < L.visibleCount && n < 14; k++) {
                const i = L.visible[k], dx = L.headX[i] - E.x, dz = L.headZ[i] - E.z;
                if (dx * dx + dz * dz > 1400 || L._isOn(i, o.darkness) < 0.5) continue;
                n++;
                for (let j = 0; j < 7; j++) {
                    const q = hash(i * 7 + j), t = this.t * (1.6 + q * 2.4) + q * 50, r = 0.3 + 0.55 * Math.abs(Math.sin(t * 0.63 + j));
                    this.lights.add(L.headX[i] + Math.cos(t + Math.sin(t * 2.3)) * r, L.headY[i] - 0.35 + Math.sin(t * 1.7 + j) * 0.38, L.headZ[i] + Math.sin(t * 1.13) * r, 0.05, 1, 0.9, 0.68, (0.35 + 0.35 * Math.sin(t * 19)) * A.moths);
                }
            }
        }
    }
    /** Eyes in the beams: green off a deer, red off a rabbit. */
    _eyes(o, E, Y) {
        this.shining = 0;
        if (!o.beams || o.darkness < 0.5 || !Y.car) return;
        const fx = -Math.sin(Y.yaw), fz = -Math.cos(Y.yaw);
        const shine = (x, y, z, yaw, gap, r, g, b, s) => {
            const dx = x - Y.x, dz = z - Y.z, d = Math.hypot(dx, dz);
            if (d < 9 || d > CRITTERS.SHINE || (dx * fx + dz * fz) / d < 0.88) return;
            this.shining++;
            const k = clamp((CRITTERS.SHINE - d) / 25) * (Math.sin(this.t * 0.9 + x) > 0.985 ? 0 : 1);
            for (const q of [-gap, gap]) this.lights.add(x + Math.cos(yaw) * q, y, z - Math.sin(yaw) * q, s, r, g, b, 0.9 * k);
        };
        for (const d of o.deer || []) {
            if (d.state === 'dead') continue;
            const up = 1 - 0.65 * (d.neck || 0), h = d.size || 1, a = d.yaw + (d.look || 0), hx = d.x - (Math.sin(d.yaw) * 0.42 + Math.sin(a) * 0.46) * h, hz = d.z - (Math.cos(d.yaw) * 0.42 + Math.cos(a) * 0.46) * h;
            // (they turn to look: seen from the car, both of them)
            shine(hx, d.y + (0.35 + 1.05 * up) * h, hz, Math.atan2(-(Y.x - hx), -(Y.z - hz)), 0.065, 0.75, 1, 0.6, 0.16);
        }
        for (const q of o.eyes || []) shine(q.x, q.y, q.z, Math.atan2(-(Y.x - q.x), -(Y.z - q.z)), q.gap, q.c[0], q.c[1], q.c[2], 0.06 + q.gap * 1.4);
        for (const r of this.hares) shine(r.x - Math.sin(r.yaw) * 0.13, r.y + 0.21 * r.s, r.z - Math.cos(r.yaw) * 0.13, Math.atan2(-(Y.x - r.x), -(Y.z - r.z)), 0.035, 1, 0.45, 0.3, 0.09);
    }
}
