/**
 * js/game/wildlife.js
 *
 * White-tailed deer out in the country and birds on the ground anywhere.
 *   Deer graze in twos to fives in the fields, mostly from dusk till morning; come near and their heads go up, nearer and
 *   they're off, tails up, bounding. Driving a country road in the dark one may come out in front of you, and they don't come alone;
 *   or be stood in the lane already, staring into your lights till you're nearly on it (or lean on the horn: `honk`).
 *   Bucks carry antlers from May to December, and there are fawns from June.
 *   Birds (pigeons, sparrows, crows, geese) peck about on pavements, car parks and grass by day and go up all at once when
 *   you, a car or a bang gets too close.
 * A few instanced draws each; nothing is out when nothing's near. Local only.
 *
 *   const wild = new Wildlife(scene, { ground(x, z), field(x, z) -> ok for deer, open(x, z) -> ok for birds, soft(x, z) });
 *   wild.update(dt, { you: { x, z, speed, yaw, car }, hour, rain, snow, movers: [{ x, z, speed }], ctx, hits: [cars] })
 *   wild.bang(x, z, far)   wild.shot(origin, dir, max) -> { deer, dist } | null
 *   wild.onHit = (v, deer, speed)
 */
import * as THREE from 'three';
import { mergeGeometries } from './carModels.js';

export const WILD = {
    DEER: 18, HERDS: 2, HERD_IN: [50, 140], HERD_OUT: 300, ALERT: 48, FLEE: 24, FLEE_CAR: 34, RUN: 11,
    CROSS_EVERY: [45, 130], CROSS_SPEED: 11, STAND: 0.45,        // s of country driving between deer in the road; m/s you have to be doing
    BIRDS: 60, FLOCKS: 3, FLOCK_IN: [24, 60], FLOCK_OUT: 95, SPOOK: 6.5, SPOOK_CAR: 13
};
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), R = (a, b) => a + Math.random() * (b - a);
/** How many deer are about at this hour, 0..1: most at dawn and dusk. */
export function deerHours(h) {
    const bump = (c, w) => Math.exp(-(((h - c + 36) % 24 - 12) ** 2) / (2 * w * w));
    return clamp(Math.max(bump(6.3, 1.6), bump(19.3, 2), h > 20 || h < 6 ? 0.55 : 0.12));
}
export const birdHours = (h) => clamp((h - 6) / 1) * clamp((19.5 - h) / 1);

/** One deer: 'graze' | 'alert' | 'run' | 'dead'. Pure state, no three.js. */
export class Deer {
    constructor(x, z, yaw, size = 1) { Object.assign(this, { x, z, y: 0, yaw, size, state: 'graze', t: R(0, 5), speed: 0, phase: Math.random(), neck: 1, tail: 0, vx: 0, vy: 0, vz: 0, roll: 0, spin: 0, heading: yaw, next: R(2, 9), lift: 0 }); }

    /** Off: away from (fx, fz), or along `heading` if given. */
    run(fx, fz, heading = null, delay = 0) {
        if (this.state === 'dead') return;
        this.state = 'run'; this.t = -delay;
        this.heading = heading !== null ? heading : Math.atan2(-(this.x - fx), -(this.z - fz)) + R(-0.5, 0.5);
        this.top = WILD.RUN * R(0.85, 1.12);
    }

    hit(vx, vz, up = 3) {
        this.state = 'dead'; this.t = 0;
        this.vx = vx; this.vz = vz; this.vy = up; this.spin = R(3, 7) * (Math.random() < 0.5 ? -1 : 1);
    }

    step(dt, threat, ground) {
        this.t += dt;
        if (this.state === 'dead') {
            const g = ground(this.x, this.z);
            if (this.y > g || this.vy > 0) {
                this.vy -= 9.81 * dt;
                this.roll += this.spin * dt;
                this.x += this.vx * dt; this.z += this.vz * dt; this.y += this.vy * dt;
                if (this.y <= g) { this.y = g; this.vy = this.vy < -3 ? -this.vy * 0.2 : 0; this.vx *= 0.6; this.vz *= 0.6; }
            } else {
                // sliding to a stop on its side
                const k = Math.exp(-dt * 2.6);
                this.vx *= k; this.vz *= k; this.x += this.vx * dt; this.z += this.vz * dt; this.y = ground(this.x, this.z);
                const flat = (Math.round((this.roll - Math.PI / 2) / Math.PI) * Math.PI) + Math.PI / 2;
                this.roll += (flat - this.roll) * Math.min(1, dt * 9);
            }
            return;
        }
        const d = threat ? Math.hypot(threat.x - this.x, threat.z - this.z) : 1e9, car = threat && threat.car && threat.speed > 3;
        if (this.state === 'freeze') {
            // (in the lights: it looks straight at you, and goes late or not at all)
            this.neck += (0 - this.neck) * Math.min(1, dt * 5); this.speed = 0; this.y = ground(this.x, this.z);
            if (threat && d < 90) { const a = Math.atan2(this.x - threat.x, this.z - threat.z), t = ((a - this.yaw + Math.PI * 5) % (Math.PI * 2)) - Math.PI; this.look = clamp(t, -1.2, 1.2); }
            if (d < this.nerve || this.t > 45) { this.look = 0; this.run(threat ? threat.x : 0, threat ? threat.z : 0, this.yaw + R(-0.3, 0.3)); }
            return;
        }
        if (this.state !== 'run') {
            if (d < (car ? WILD.FLEE_CAR : WILD.FLEE * (threat && threat.speed < 1.9 ? 0.6 : 1))) this.run(threat.x, threat.z);
            else if (d < WILD.ALERT * (car ? 1.4 : 1)) { this.state = 'alert'; this.next = R(3, 7); }
            else if (this.state === 'alert' && (this.next -= dt) < 0) this.state = 'graze';
        } else if (this.t > 5 && d > 110) { this.state = 'alert'; this.next = 4; }
        let want = 0;
        if (this.state === 'run') want = this.t < 0 ? 0 : this.top;
        else if (this.state === 'graze') {
            // a step or two, head down
            if ((this.next -= dt) < 0) { this.next = R(3, 10); this.stroll = Math.random() < 0.6 ? R(1, 2.6) : 0; this.heading = this.yaw + R(-1, 1); }
            if (this.stroll > 0) { this.stroll -= dt; want = 0.5; }
        }
        this.speed += (want - this.speed) * Math.min(1, dt * (want > this.speed ? 3.4 : 2));
        const turn = ((this.heading - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        this.yaw += clamp(turn, -1, 1) * Math.min(1, dt * (this.state === 'run' ? 5 : 1.4)) * (this.state === 'alert' ? 0 : 1);
        this.x -= Math.sin(this.yaw) * this.speed * dt; this.z -= Math.cos(this.yaw) * this.speed * dt;
        const run = clamp((this.speed - 2) / 5);
        this.phase = (this.phase + dt * (run > 0.1 ? 2.1 : this.speed * 1.3)) % 1;
        // (a bound: off the ground for half of it)
        this.lift = run * Math.max(0, Math.sin(this.phase * Math.PI * 2)) * 0.5;
        this.pitch = run * Math.cos(this.phase * Math.PI * 2) * 0.17;
        this.y = ground(this.x, this.z) + this.lift;
        this.neck += ((this.state === 'graze' && this.speed < 1 ? 1 : 0) - this.neck) * Math.min(1, dt * (this.state === 'graze' ? 1.6 : 7));
        this.tail += ((this.state === 'run' ? 1 : 0) - this.tail) * Math.min(1, dt * 8);
    }
}

// ---- what they look like (nose at -z) ----
const COAT = 0x77655a, BELLY = 0xc4b8a6, DARK = 0x2c2119, WHITE = 0xf1ede4, BONE = 0xb7a486;
const ball = (x, y, z, sx, sy, sz, rx = 0) => new THREE.SphereGeometry(1, 12, 9).scale(sx, sy, sz).rotateX(rx).translate(x, y, z);
const rod = (a, b, r0, r1, seg = 7) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), g = new THREE.CylinderGeometry(r1, r0, L, seg);
    return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
};
const merge = (list) => mergeGeometries(list.map((l) => l[0]), list.map((l) => l[1]));
const ear = (s) => new THREE.SphereGeometry(1, 8, 6).scale(0.036, 0.085, 0.014).rotateZ(-s * 0.85).translate(s * 0.115, 0.585, -0.285);
function deerGeometry() {
    const trunk = merge([
        [ball(0, 0.02, 0.04, 0.188, 0.222, 0.52), COAT], [ball(0, 0.035, -0.31, 0.168, 0.215, 0.27), COAT], [ball(0, 0.045, 0.37, 0.172, 0.2, 0.25), COAT],
        [ball(0, -0.1, 0.06, 0.145, 0.14, 0.4), BELLY], [ball(0, 0.0, 0.57, 0.11, 0.14, 0.06), WHITE]]);
    // the neck swings from the shoulders (its own origin), head at the end of it
    const neck = merge([
        [rod([0, -0.06, 0.06], [0, 0.44, -0.27], 0.135, 0.075, 10), COAT], [rod([0, -0.02, -0.06], [0, 0.36, -0.3], 0.07, 0.045), WHITE],
        [ball(0, 0.5, -0.34, 0.075, 0.085, 0.115), COAT], [ball(0, 0.455, -0.47, 0.046, 0.05, 0.11, 0.24), COAT], [ball(0, 0.437, -0.57, 0.032, 0.03, 0.025), DARK],
        [ball(0.064, 0.525, -0.38, 0.014, 0.017, 0.02), DARK], [ball(-0.064, 0.525, -0.38, 0.014, 0.017, 0.02), DARK],
        [ear(1), COAT], [ear(-1), COAT]]);
    const horns = [];
    for (const s of [-1, 1]) {
        horns.push([rod([s * 0.04, 0.57, -0.31], [s * 0.15, 0.78, -0.22], 0.014, 0.011), BONE], [rod([s * 0.15, 0.78, -0.22], [s * 0.2, 0.93, -0.4], 0.011, 0.006), BONE],
            [rod([s * 0.12, 0.73, -0.25], [s * 0.1, 0.86, -0.36], 0.009, 0.004), BONE], [rod([s * 0.17, 0.84, -0.3], [s * 0.15, 0.98, -0.34], 0.008, 0.004), BONE]);
    }
    const leg = merge([[rod([0, 0.04, 0], [0, -0.36, 0.02], 0.075, 0.034), COAT], [rod([0, -0.36, 0.02], [0, -0.7, 0], 0.028, 0.019), 0x66564b], [rod([0, -0.7, 0], [0, -0.77, -0.02], 0.024, 0.03), DARK]]);
    const tail = merge([[ball(0, -0.1, 0.02, 0.05, 0.13, 0.025), WHITE], [ball(0, -0.09, 0.045, 0.045, 0.12, 0.015), COAT]]);
    return { trunk, neck, horns: merge(horns), leg, tail };
}
const BIRDS = [
    { name: 'pigeon', size: 0.17, colors: [0x6d7480, 0x59616d, 0x8b8f96, 0x4b4f58], soft: false, n: [5, 12], flap: 7, speed: 9 },
    { name: 'sparrow', size: 0.085, colors: [0x7a5c3f, 0x8c7050, 0x64503b], soft: null, n: [6, 14], flap: 13, speed: 8 },
    { name: 'crow', size: 0.24, colors: [0x141518, 0x1b1c21], soft: true, n: [2, 6], flap: 4.2, speed: 8 },
    { name: 'goose', size: 0.52, colors: [0x8a7c68, 0x7a6c5a], soft: true, n: [5, 11], flap: 3.3, speed: 10 }
];
function birdGeometry() {
    const body = merge([[ball(0, 0.62, 0.05, 0.3, 0.3, 0.55, 0.25), 0xffffff], [ball(0, 0.98, -0.42, 0.17, 0.17, 0.19), 0xb8b8b8], [rod([0, 0.95, -0.56], [0, 0.92, -0.76], 0.05, 0.012, 5), 0x6b5a30],
        [new THREE.BoxGeometry(0.24, 0.04, 0.55).rotateX(-0.15).translate(0, 0.52, 0.72), 0x8a8a8a], [rod([0.1, 0, 0], [0.09, 0.4, 0.05], 0.025, 0.02, 4), 0xa05540], [rod([-0.1, 0, 0], [-0.09, 0.4, 0.05], 0.025, 0.02, 4), 0xa05540]]);
    const g = new THREE.BufferGeometry();       // one wing, out along +x from the shoulder
    const p = [0, 0, -0.28, 0.75, 0.03, -0.34, 0, 0, 0.3, 0.75, 0.03, -0.34, 0.72, 0.02, 0.24, 0, 0, 0.3, 0.75, 0.03, -0.34, 1.5, 0, 0.1, 0.72, 0.02, 0.24];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    // a Canada goose is another shape altogether: a barrel on legs with a long black neck and a white chin
    const goose = merge([[ball(0, 0.72, 0.1, 0.29, 0.27, 0.58, 0.06), 0xffffff], [ball(0, 0.64, -0.2, 0.22, 0.2, 0.3), 0xe6dccb], [ball(0, 0.68, 0.62, 0.15, 0.13, 0.16), 0xffffff], [new THREE.BoxGeometry(0.2, 0.05, 0.26).translate(0, 0.74, 0.8), 0x1a1a1c],
        [rod([0, 0.74, -0.34], [0, 1.36, -0.5], 0.1, 0.055, 9), 0x131316], [ball(0, 1.42, -0.56, 0.075, 0.08, 0.12), 0x131316], [ball(0, 1.385, -0.53, 0.079, 0.045, 0.05), 0xf0efe9],
        [rod([0, 1.41, -0.65], [0, 1.38, -0.8], 0.036, 0.018, 6), 0x0d0d0f], [rod([0.11, 0, -0.02], [0.1, 0.52, 0.04], 0.03, 0.026, 5), 0x151517], [rod([-0.11, 0, -0.02], [-0.1, 0.52, 0.04], 0.03, 0.026, 5), 0x151517]]);
    return { body, goose, wing: g };
}

const _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _c = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _col = new THREE.Color();
const LEGS = [[-0.1, -0.3, 0], [0.1, -0.3, 0.08], [-0.1, 0.38, 0.5], [0.1, 0.38, 0.58]];     // x, z, when in the stride

export class Wildlife {
    constructor(scene, env) {
        this.env = env;
        this.deer = []; this.flocks = [];
        this.onHit = null;
        this.crossT = R(40, 160);
        this.spawnT = 2; this.flockT = 1;
        this.count = { herds: 0, crossings: 0, flocks: 0, flights: 0, hits: 0 };
        const G = deerGeometry(), B = birdGeometry(), coat = new THREE.MeshLambertMaterial({ vertexColors: true }), wing = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
        const make = (name, g, mat, n, color = false) => {
            const m = new THREE.InstancedMesh(g, mat, n);
            m.name = 'wild_' + name; m.frustumCulled = false; m.count = 0; m.castShadow = name !== 'bird_wings'; m.matrixAutoUpdate = false;
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            if (color) m.setColorAt(0, _col.set(0xffffff));
            scene.add(m);
            return m;
        };
        const D = WILD.DEER + 4;
        this.parts = { trunk: make('trunk', G.trunk, coat, D), neck: make('neck', G.neck, coat, D), horns: make('horns', G.horns, coat, D), leg: make('legs', G.leg, coat, D * 4), tail: make('tail', G.tail, coat, D) };
        this.birds = { body: make('birds', B.body, coat, WILD.BIRDS, true), goose: make('geese', B.goose, coat, 24, true), wings: make('bird_wings', B.wing, wing, WILD.BIRDS * 2, true) };
        // (drawn as specks until something's out, so their shaders are compiled with the rest at load)
        _a.makeScale(1e-4, 1e-4, 1e-4);
        for (const m of [...Object.values(this.parts), ...Object.values(this.birds)]) { m.setMatrixAt(0, _a); m.count = 1; }
    }

    _herd(you, hour) {
        if (Math.random() > Math.max(0.35, deerHours(hour)) || this.deer.filter((d) => d.herd).length > WILD.DEER - 4) return;
        for (let i = 0; i < 8; i++) {
            const a = R(0, 6.283), r = R(...WILD.HERD_IN), x = you.x + Math.cos(a) * r, z = you.z + Math.sin(a) * r;
            if (!this.env.field(x, z)) continue;
            const n = 2 + Math.floor(Math.random() * 5), yaw = R(0, 6.283);
            this.count.herds++;
            for (let k = 0; k < n; k++) this._deer(x + R(-7, 7), z + R(-7, 7), yaw + R(-1, 1), k === 0 && Math.random() < 0.5, 'herd', k > 1 && this.month >= 5 && this.month <= 8 && Math.random() < 0.5);
            return;
        }
    }
    _deer(x, z, yaw, buck, kind, fawn = false) {
        const d = new Deer(x, z, yaw, fawn ? 0.58 : buck ? 1.12 : R(0.86, 1.02));
        d.buck = buck && !(this.month < 4); d.herd = kind === 'herd'; d.y = this.env.ground(x, z);
        this.deer.push(d);
        return d;
    }

    /** Deer out of the verge, across the road ahead of you. */
    cross(you) {
        const fx = -Math.sin(you.yaw), fz = -Math.cos(you.yaw), side = Math.random() < 0.5 ? 1 : -1, ahead = Math.min(112, Math.max(55, you.speed * 3.6)), n = 1 + Math.floor(Math.random() * 3);
        const x = you.x + fx * ahead - fz * side * 13, z = you.z + fz * ahead + fx * side * 13;
        if (!this.env.field(x, z)) return false;
        this.count.crossings++;
        // (across: from its side to the other, a little towards or away)
        const heading = Math.atan2(-(fz * side), -(-fx * side)) + R(-0.25, 0.25);
        for (let k = 0; k < n; k++) this._deer(x - fx * k * 2.5 - fz * side * k * 2, z - fz * k * 2.5 + fx * side * k * 2, heading, k === 0 && Math.random() < 0.4, 'cross').run(0, 0, heading, 0.5 + k * R(0.5, 1.1));
        return true;
    }

    /** One standing in your lane, round about as far off as your lights reach. */
    stand(you) {
        const q = this.env.lane && this.env.lane(you.x - Math.sin(you.yaw) * 105, you.z - Math.cos(you.yaw) * 105, you.yaw);
        if (!q || Math.cos(q.yaw - you.yaw) < 0.75) return false;
        const side = Math.random() < 0.5 ? 1 : -1, off = R(-0.9, 1.4), x = q.x + Math.cos(q.yaw) * off, z = q.z - Math.sin(q.yaw) * off, vx = x + Math.cos(q.yaw) * side * 14, vz = z - Math.sin(q.yaw) * side * 14;
        if (!this.env.field(vx, vz)) return false;
        this.count.crossings++; this.count.stood = (this.count.stood || 0) + 1;
        const yaw = q.yaw - side * Math.PI / 2 + R(-0.3, 0.3), d = this._deer(x, z, yaw, Math.random() < 0.35, 'cross');
        d.state = 'freeze'; d.t = 0; d.nerve = Math.random() < 0.2 ? 0 : R(13, 34);
        // (and the rest of them on the verge, thinking about it)
        for (let k = 0, n = Math.floor(Math.random() * 3); k < n; k++) this._deer(vx + R(-4, 4), vz + R(-4, 4), yaw + R(-0.6, 0.6), false, 'herd');
        return true;
    }
    honk(x, z, far = 75) { for (const d of this.deer) if (d.state !== 'dead' && d.state !== 'run' && Math.hypot(d.x - x, d.z - z) < far) { d.look = 0; d.run(x, z, d.state === 'freeze' ? d.yaw + R(-0.3, 0.3) : null, R(0, 0.35)); } }

    bang(x, z, far = 120) {
        for (const d of this.deer) if (Math.hypot(d.x - x, d.z - z) < far * 1.3) d.run(x, z, null, R(0, 0.3));
        for (const f of this.flocks) if (!f.up && Math.hypot(f.x - x, f.z - z) < far) this._up(f, x, z);
    }

    /** The first deer a ray hits within `max` m. */
    shot(o, dir, max) {
        let best = null;
        for (const d of this.deer) {
            if (d.state === 'dead') continue;
            const dx = d.x - o.x, dy = d.y + 0.95 * d.size - o.y, dz = d.z - o.z, t = dx * dir.x + dy * dir.y + dz * dir.z;
            if (t < 0 || t > max || (best && t > best.dist)) continue;
            if (Math.hypot(dx - dir.x * t, (dy - dir.y * t) * 1.3, dz - dir.z * t) < 0.5 * d.size) best = { deer: d, dist: t };
        }
        return best;
    }

    _flock(you, o) {
        for (let i = 0; i < 6; i++) {
            const a = R(0, 6.283), r = R(...WILD.FLOCK_IN), x = you.x + Math.cos(a) * r, z = you.z + Math.sin(a) * r;
            if (!this.env.open(x, z)) continue;
            const soft = this.env.soft(x, z), kinds = BIRDS.filter((b) => b.soft === null || b.soft === soft), K = kinds[Math.floor(Math.random() * kinds.length)];
            const n = Math.round(R(...K.n)), F = { x, z, K, up: false, t: 0, list: [] }, wide = K.size * 14;
            if (this.flocks.reduce((s, f) => s + f.list.length, 0) + n > WILD.BIRDS) return;
            for (let k = 0; k < n; k++) {
                const bx = x + R(-wide, wide) * Math.random(), bz = z + R(-wide, wide) * Math.random();
                F.list.push({ x: bx, z: bz, y: this.env.ground(bx, bz), yaw: R(0, 6.283), vx: 0, vy: 0, vz: 0, t: R(0, 3), peck: 0, hop: 0, wait: 0, s: K.size * R(0.9, 1.1), c: K.colors[Math.floor(Math.random() * K.colors.length)] });
            }
            this.flocks.push(F);
            this.count.flocks++;
            return;
        }
        void o;
    }
    _up(F, x, z) {
        F.up = true; F.t = 0;
        this.count.flights++;
        const a = Math.atan2(F.z - z, F.x - x) + R(-0.5, 0.5);
        F.ax = Math.cos(a); F.az = Math.sin(a); F.turn = R(-0.35, 0.35);
        for (const b of F.list) { b.wait = Math.hypot(b.x - x, b.z - z) * 0.02 + R(0, 0.22); b.vx = b.vz = 0; b.vy = 0; b.j = R(-0.5, 0.5); b.t = 0; }
        this.flap = { x: F.x, z: F.z, n: F.list.length, K: F.K };
    }

    update(dt, o) {
        const you = o.you, env = this.env, away = (x, z) => Math.hypot(x - you.x, z - you.z);
        const threat = o.movers;
        // ---- deer ----
        this.spawnT -= dt; this.month = o.month ?? 9;
        if (this.spawnT <= 0) { this.spawnT = 5; this._herd(you, o.hour); }
        if (you.car && you.speed > WILD.CROSS_SPEED && env.field(you.x + 14 * Math.cos(you.yaw), you.z - 14 * Math.sin(you.yaw))) {
            this.crossT -= dt * (0.25 + deerHours(o.hour));
            if (this.crossT <= 0) this.crossT = (o.darkness > 0.6 && Math.random() < WILD.STAND ? this.stand(you) : this.cross(you)) ? R(...WILD.CROSS_EVERY) * (this.month === 10 ? 0.6 : 1) : 3;
        }
        for (let i = this.deer.length - 1; i >= 0; i--) {
            const d = this.deer[i], far = away(d.x, d.z);
            if (far > WILD.HERD_OUT || (d.state === 'dead' && d.t > 240 && far > 60) || (!d.herd && d.state !== 'freeze' && d.t > 16 && far > 60)) { this.deer.splice(i, 1); continue; }
            d.step(dt, you, env.ground);
            if (d.state === 'run' && d.herd) for (const e of this.deer) if (e.herd && e.state !== 'run' && Math.hypot(e.x - d.x, e.z - d.z) < 16) e.run(0, 0, d.heading + R(-0.3, 0.3), R(0.05, 0.4));
            if (d.state === 'dead') continue;
            for (const v of o.hits || []) {
                const sp = Math.abs(v.speed || 0);
                if (sp < 3) continue;
                const s = Math.sin(v.yaw), c = Math.cos(v.yaw), dx = d.x - v.position.x, dz = d.z - v.position.z;
                if (Math.abs(dx * c - dz * s) > (v.width || 2) / 2 + 0.3 || Math.abs(dx * s + dz * c) > (v.length || 4.5) / 2 + 0.35 || Math.abs(d.y - (v.position.y || 0)) > 1.6) continue;
                const dir = Math.sign(v.speed);
                d.hit(-s * sp * dir * 0.9 + R(-1, 1), -c * sp * dir * 0.9 + R(-1, 1), 1.5 + sp * 0.14);
                this.count.hits++;
                if (this.onHit) this.onHit(v, d, sp);
                break;
            }
        }
        this._drawDeer(o.eye || you);
        // ---- birds ----
        this.flockT -= dt;
        if (this.flockT <= 0) {
            this.flockT = R(4, 9);
            if (this.flocks.length < WILD.FLOCKS && Math.random() < birdHours(o.hour) * (1 - clamp((o.rain || 0) * 2)) * (1 - 0.5 * clamp(o.snow || 0))) this._flock(you, o);
        }
        for (let i = this.flocks.length - 1; i >= 0; i--) {
            const F = this.flocks[i];
            F.t += dt;
            if (away(F.x, F.z) > WILD.FLOCK_OUT && !F.up || (F.up && F.t > 11)) { this.flocks.splice(i, 1); continue; }
            if (!F.up) for (const m of threat) {
                const d = Math.hypot(m.x - F.x, m.z - F.z), near = m.speed > 7 ? WILD.SPOOK_CAR : m.speed > 3.2 ? WILD.SPOOK * 1.5 : m.speed > 0.4 ? WILD.SPOOK : WILD.SPOOK * 0.55;
                if (d < near + F.K.size * 5) { this._up(F, m.x, m.z); break; }
            }
            for (const b of F.list) {
                b.t += dt;
                if (F.up) {
                    if ((b.wait -= dt) > 0) continue;
                    // up hard, then away together, turning
                    const a = Math.atan2(F.az, F.ax) + F.turn * F.t + b.j * 0.35, sp = F.K.speed * Math.min(1, 0.3 + b.t * 0.6);
                    const kk = Math.min(1, dt * 3);
                    b.vx += (Math.cos(a) * sp - b.vx) * kk; b.vz += (Math.sin(a) * sp - b.vz) * kk;
                    b.vy += ((F.t < 3.5 ? 3.4 : 1.1) + b.j - b.vy) * kk;
                    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
                    b.yaw = Math.atan2(-b.vx, -b.vz);
                } else if (b.t > 0) {
                    // a peck, a look, a step
                    const k = (b.t * 1.7) % 1;
                    b.peck = b.mode === 0 ? Math.max(0, Math.sin(k * Math.PI * 2)) : 0;
                    b.hop = 0;
                    if (b.mode === 1) { b.x -= Math.sin(b.yaw) * 0.35 * dt * (1 + F.K.size); b.z -= Math.cos(b.yaw) * 0.35 * dt * (1 + F.K.size); b.hop = F.K.size < 0.1 ? Math.abs(Math.sin(b.t * 14)) * 0.03 : 0; }
                    if (b.t > (b.T || 1)) { b.t = 0; b.T = R(0.6, 2.4); b.mode = Math.floor(Math.random() * 3); if (b.mode === 1) b.yaw += R(-1.3, 1.3); b.y = env.ground(b.x, b.z); }
                }
            }
        }
        this._drawBirds(o.eye || you);
        if (this.flap) { this._wingSound(o.ctx, this.flap, away(this.flap.x, this.flap.z)); this.flap = null; }
    }

    _drawDeer(eye) {
        const P = this.parts, A = P.trunk.position.set(Math.round(eye.x), 0, Math.round(eye.z));
        let n = 0, h = 0;
        for (const d of this.deer) {
            if (n >= WILD.DEER + 4) break;
            const k = d.size;
            _e.set(d.pitch || 0, d.yaw, d.roll);
            // (on its side it's a body's half width off the ground, not a leg's length)
            const up = d.state === 'dead' ? 0.2 + 0.6 * Math.max(0, Math.cos(d.roll)) : 0.77;
            _a.compose(_p.set(d.x - A.x, d.y + up * k, d.z - A.z), _q.setFromEuler(_e), _s.set(k, k, k));
            P.trunk.setMatrixAt(n, _a);
            _b.makeRotationX(-(d.state === 'dead' ? 0.5 : d.neck * 1.85 + 0.1 + (d.pitch || 0)));
            if (d.look) _b.premultiply(_c.makeRotationY(d.look));
            _b.setPosition(0, 0.12, -0.42);
            _c.multiplyMatrices(_a, _b);
            P.neck.setMatrixAt(n, _c);
            if (d.buck) P.horns.setMatrixAt(h++, _c);
            _b.makeRotationX(-d.tail * 2.5 - 0.15).setPosition(0, 0.16, 0.6);
            P.tail.setMatrixAt(n, _c.multiplyMatrices(_a, _b));
            const run = clamp((d.speed - 2) / 5), walk = clamp(d.speed * 2) * (1 - run);
            for (let i = 0; i < 4; i++) {
                const [x, z, off] = LEGS[i], t = (d.phase + (walk > 0.1 ? (i === 0 || i === 3 ? 0 : 0.5) : off)) * Math.PI * 2;
                const a = d.state === 'dead' ? (i < 2 ? 0.5 : -0.4) : Math.sin(t) * (walk * 0.32 + run * 0.95);
                _b.makeRotationX(a).setPosition(x, -0.02, z);
                P.leg.setMatrixAt(n * 4 + i, _c.multiplyMatrices(_a, _b));
            }
            n++;
        }
        this._show(P.trunk, n, A); this._show(P.neck, n, A); this._show(P.tail, n, A); this._show(P.horns, h, A); this._show(P.leg, n * 4, A);
    }

    _drawBirds(eye) {
        const { body, goose, wings } = this.birds, A = body.position.set(Math.round(eye.x), 0, Math.round(eye.z));
        let n = 0, k = 0, g = 0;       // (wings, the other birds, geese)
        for (const F of this.flocks) for (const b of F.list) {
            const big = F.K.name === 'goose';
            if (big && g >= 24) continue;
            if (n >= WILD.BIRDS) break;
            const fly = F.up && b.wait <= 0, flap = fly ? Math.sin(b.t * F.K.flap * 6.283) : 0;
            _e.set(fly ? clamp(b.vy * 0.06, -0.2, 0.5) : -b.peck * 0.75, b.yaw, 0);
            _a.compose(_p.set(b.x - A.x, b.y + (b.hop || 0), b.z - A.z), _q.setFromEuler(_e), _s.set(b.s, b.s, b.s));
            _col.set(b.c);
            if (big) { goose.setMatrixAt(g, _a); goose.setColorAt(g++, _col); } else { body.setMatrixAt(k, _a); body.setColorAt(k++, _col); }
            for (const s of [0, 1]) {
                // folded along its back on the ground
                if (fly) _b.makeRotationZ((s ? -1 : 1) * (0.15 + flap * 0.95)); else _b.makeRotationY(-1.35).multiply(_c.makeRotationZ(-0.5)).multiply(_c.makeScale(0.62, 1, 0.55));
                if (s) _b.premultiply(_c.makeScale(-1, 1, 1));
                _b.setPosition(s ? -0.16 : 0.16, 0.74, 0);
                wings.setMatrixAt(n * 2 + s, _c.multiplyMatrices(_a, _b)); wings.setColorAt(n * 2 + s, _col.set(b.c).multiplyScalar(0.8));
            }
            n++;
        }
        this._show(body, k, A); this._show(goose, g, A); this._show(wings, n * 2, A);
        for (const m of [body, goose, wings]) if (m.visible) m.instanceColor.needsUpdate = true;
    }

    _show(m, n, at) {
        m.visible = n > 0; m.count = n;
        if (!n) return;
        m.position.copy(at); m.updateMatrix(); m.updateMatrixWorld(true);
        m.instanceMatrix.needsUpdate = true;
    }

    /** All their wings at once. */
    _wingSound(ctx, f, d) {
        if (!ctx || ctx.state !== 'running' || d > 50) return;
        if (!this._noise) { const b = this._noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), a = b.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
        const t0 = ctx.currentTime + 0.02, out = ctx.createGain(), lp = ctx.createBiquadFilter();
        lp.type = 'bandpass'; lp.frequency.value = f.K.size > 0.2 ? 420 : 1100; lp.Q.value = 0.7;
        out.gain.value = 0.5 / (1 + d / 7);
        lp.connect(out).connect(ctx.destination);
        for (let i = 0, n = Math.min(26, f.n * 3); i < n; i++) {
            const t = t0 + Math.random() * 1.3, s = ctx.createBufferSource(), g = ctx.createGain(), L = 0.4 / f.K.flap + 0.02;
            s.buffer = this._noise;
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35 * (1 - (t - t0) / 1.7), t + L * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + L);
            s.connect(g).connect(lp); s.start(t, Math.random() * 0.8); s.stop(t + L + 0.02);
        }
    }
}
