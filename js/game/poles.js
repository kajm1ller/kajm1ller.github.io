/**
 * js/game/poles.js
 *
 * What street lamps (streetLamps.js) and power poles (powerLines.js) share: a set of poles that a car can run
 * into and, going fast enough, knock over.
 *   PoleSet       positions, a lookup grid, colliders in the spatial grid (people on foot walk into them; cars
 *                 skip them, `userData.knock`, and are handled by collidePoles instead), and each knocked pole as a
 *                 rigid body (`bodies`): a rod snapped off at its base, thrown by the car's impulse at bumper height
 *                 (so the base is kicked out and the pole whips round, as a real one does), then gravity, sliding,
 *                 bouncing and tumbling on the ground until it settles. A power pole left hanging (`lean`) is held
 *                 by its wires: its top is tethered to where it was, and it swings there.
 *   collidePoles  a car's three footprint circles (carCrash.js _circles) against the standing poles near it: under
 *                 the set's `breakSpeed` the pole stands and the car stops dead against it; over it the pole goes
 *                 and the car carries on, slowed by `slow`. Knocked poles (falling or lying) are pushed by the car's
 *                 box: a pole coming down on the roof slides over it, one lying in the road is shoved along.
 *
 * The rod is two particles at the centre of mass +- L / (2 sqrt 3), which gives it a uniform rod's moment of
 * inertia exactly; its ends and any point along it are fixed linear combinations of the two (`_w`), and contacts
 * there are solved by spreading the correction over both (position-based dynamics, substeps of SUB s).
 *
 * No three.js beyond the maths, so it's unit tested (test/unit/poles.test.js).
 */

import * as THREE from 'three';

const CELL = 32;
const G = 9.8;
const SUB = 1 / 120;           // s per physics substep
const ITER = 4;                // constraint passes per substep
const SQ3 = Math.sqrt(3);
const SAMPLES = [0, 0.25, 0.5, 0.75, 1];     // where along the rod the ground is checked
const CAR_SAMPLES = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _u = new THREE.Vector3();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

/** Weights (w1, w2) of the two particles for the point a fraction s up the rod from its base. */
function wOf(s) { const k = (s - 0.5) * SQ3; return [0.5 - k, 0.5 + k]; }
const W = new Map();
for (const s of SAMPLES.concat(CAR_SAMPLES)) W.set(s, wOf(s));

export class PoleSet {
    /**
     * @param {ArrayLike<number>} xs base x of each pole
     * @param {ArrayLike<number>} zs base z
     * @param {object} o { radius (m), height (m), breakSpeed (m/s closing speed that knocks one over),
     *                   slow (0..1 of the car's speed lost knocking one over), lean (i => max angle a pole's wires let
     *                   it lean to; about pi / 2 for none), mass (kg; default by height) }
     */
    constructor(xs, zs, o) {
        const n = xs.length;
        this.n = n;
        this.x = Float32Array.from(xs);         // where each pole stood (the grid, wires' far ends)
        this.z = Float32Array.from(zs);
        this.y = new Float32Array(n);
        this.radius = o.radius;
        this.height = o.height;
        this.mass = o.mass || (o.height > 9 ? 650 : 140);
        this.breakSpeed = o.breakSpeed;
        this.slow = o.slow;
        this.leanOf = o.lean || (() => Math.PI / 2);
        this.angle = new Float32Array(n);       // tilt from upright (kept up to date for anyone reading it)
        this.dirX = new Float32Array(n);        // which way it leans (horizontal unit vector)
        this.dirZ = new Float32Array(n);
        this.state = new Uint8Array(n);         // 0 standing, 1 moving, 2 lying still, 3 never (removed)
        this.moving = new Set();
        this.bodies = new Map();                // i -> rigid body of a knocked pole
        this.entries = null;
        this.onKnock = null;                    // (i, speed) => void
        this.onLand = null;                     // (i, impactSpeed) => void
        this.groundFn = null;
        this.grid = new Map();
        for (let i = 0; i < n; i++) {
            const k = this._key(Math.floor(this.x[i] / CELL), Math.floor(this.z[i] / CELL));
            let a = this.grid.get(k);
            if (!a) this.grid.set(k, (a = []));
            a.push(i);
        }
    }

    _key(gx, gz) { return gx * 100003 + gz; }

    setGround(ground) {
        this.groundFn = ground;
        for (let i = 0; i < this.n; i++) this.y[i] = ground(this.x[i], this.z[i]);
    }

    _ground(i, x, z) { return this.groundFn ? this.groundFn(x, z) : this.y[i]; }

    /** Static boxes for people on foot (and bullets' / wrecks' building tests); cars skip them (userData.knock). */
    addColliders(spatialGrid, idPrefix) {
        if (!spatialGrid || typeof spatialGrid.insertStatic !== 'function') return;
        this.entries = new Array(this.n);
        const r = this.radius;
        for (let i = 0; i < this.n; i++) {
            if (this.state[i] === 3) continue;
            const box = new THREE.Box3(new THREE.Vector3(this.x[i] - r, this.y[i] - 0.5, this.z[i] - r), new THREE.Vector3(this.x[i] + r, this.y[i] + this.height, this.z[i] + r));
            this.entries[i] = spatialGrid.insertStatic(idPrefix + i, box, { worldBox: box, knock: true });
        }
    }

    /** Indices of standing poles' spots within r of (x, z), into out. */
    near(x, z, r, out) {
        out.length = 0;
        const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
        const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
        for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
            const a = this.grid.get(this._key(gx, gz));
            if (!a) continue;
            for (const i of a) if ((this.x[i] - x) ** 2 + (this.z[i] - z) ** 2 <= r * r) out.push(i);
        }
        return out;
    }

    standing(i) { return this.state[i] === 0; }

    /**
     * Knocks pole i over: hit towards (dx, dz) at `speed` m/s, `hitY` m up the pole (a bumper's height). The pole
     * snaps at its base and the point hit is given the car's speed (a car outweighs the bit of pole it hits), so
     * the base is thrown out and the top whips back.
     */
    knock(i, dx, dz, speed, hitY = 0.55) {
        if (this.state[i] !== 0) return;
        const l = Math.hypot(dx, dz) || 1;
        const nx = dx / l, nz = dz / l;
        const L = this.height, d = L / (2 * SQ3);
        const bx = this.x[i], by = this.y[i] + this.radius, bz = this.z[i];   // (its side resting on the ground)
        const b = {
            p: new Float32Array([bx, by + L / 2 - d, bz, bx, by + L / 2 + d, bz]),
            v: new Float32Array(6),
            still: 0, landCd: 0, bumpCd: 0, touched: false,
            tether: null
        };
        // The bit hit is kicked out with the car (a share of its speed: less for a heavy pole, the rest goes into
        // snapping it), lifted a little by the bumper; the top hardly moves at first, so the pole whips over.
        const kb = Math.max(0.35, Math.min(0.8, 1 - this.mass / 1400)) * (1 - 0.15 * Math.min(1, hitY / L * 4));
        const eb = speed * kb, et = speed * 0.12;
        const side = ((i * 2654435761) >>> 0) / 4294967296 - 0.5;     // so no two go down the same way
        const ebx = nx * eb, ebz = nz * eb, eby = Math.min(2.5, speed * 0.06);
        const etx = nx * et - nz * side * 1.2, etz = nz * et + nx * side * 1.2;
        // end velocities -> particle velocities (the ends are fixed combinations of the two particles)
        const a = (0.5 + SQ3 / 2) / SQ3;            // = 1.366 / 1.732 (w1 at the base over the determinant)
        const c2 = (SQ3 / 2 - 0.5) / SQ3;           // = 0.366 / 1.732
        b.v[0] = a * ebx + c2 * etx; b.v[1] = a * eby; b.v[2] = a * ebz + c2 * etz;
        b.v[3] = c2 * ebx + a * etx; b.v[4] = c2 * eby; b.v[5] = c2 * ebz + a * etz;
        // held by its wires: the top can't get further than this from where it was
        const lean = this.leanOf(i);
        if (lean < 1.45) b.tether = { x: bx, y: by + L, z: bz, len: 2 * L * Math.sin(lean / 2) };
        this.bodies.set(i, b);
        this.dirX[i] = nx; this.dirZ[i] = nz;
        this.state[i] = 1;
        this.moving.add(i);
        this._noCollider(i);
        if (this.onKnock) this.onKnock(i, speed);
    }

    /** Takes pole i out altogether: never hit, no collider (state 3). */
    remove(i) {
        this.state[i] = 3;
        this.moving.delete(i);
        this.bodies.delete(i);
        this._noCollider(i);
    }

    _noCollider(i) {
        const e = this.entries && this.entries[i];
        if (!e) return;
        e.box.makeEmpty();
        e.minX = e.minZ = Infinity;
        e.maxX = e.maxZ = -Infinity;
    }

    /** Wakes a lying pole (a car pushed it). */
    _wake(i) {
        const b = this.bodies.get(i);
        if (!b) return;
        b.still = 0;
        if (this.state[i] === 2) { this.state[i] = 1; this.moving.add(i); }
    }

    /** Steps every moving pole; calls fn(i) for each one that moved. */
    step(dt, fn) {
        if (!this.moving.size) return;
        dt = Math.min(dt, 0.1);
        const n = Math.max(1, Math.ceil(dt / SUB)), h = dt / n;
        for (const i of this.moving) {
            const b = this.bodies.get(i);
            if (!b) { this.moving.delete(i); continue; }
            for (let k = 0; k < n; k++) this._sub(i, b, h);
            this._pose(i, b);
            // settled: lying still for a moment
            const sp = Math.max(Math.abs(b.v[0]), Math.abs(b.v[1]), Math.abs(b.v[2]), Math.abs(b.v[3]), Math.abs(b.v[4]), Math.abs(b.v[5]));
            b.still = sp < 0.12 && b.touched ? b.still + dt : 0;
            if (b.still > 0.4) { b.v.fill(0); this.state[i] = 2; this.moving.delete(i); }
            if (fn) fn(i);
        }
    }

    _sub(i, b, h) {
        const p = b.p, v = b.v, L = this.height, d2 = L / SQ3, R = this.radius;
        b.landCd -= h; b.bumpCd -= h;
        v[1] -= G * h; v[4] -= G * h;
        // light air drag; hanging off its wires, the swing dies away
        const drag = 1 - (b.tether && b.touched ? 0.8 : 0.02) * h;
        for (let j = 0; j < 6; j++) v[j] *= drag;
        const p0 = _prev; for (let j = 0; j < 6; j++) { p0[j] = p[j]; p[j] += v[j] * h; }
        let touched = false, hardest = 0;
        const contact = _contact; contact.fill(0);
        for (let it = 0; it < ITER; it++) {
            // the rod's length
            let dx = p[3] - p[0], dy = p[4] - p[1], dz = p[5] - p[2];
            let l = Math.hypot(dx, dy, dz) || 1e-6;
            const c = (l - d2) / l * 0.5;
            p[0] += dx * c; p[1] += dy * c; p[2] += dz * c;
            p[3] -= dx * c; p[4] -= dy * c; p[5] -= dz * c;
            // the ground, under several points along it
            for (const s of SAMPLES) {
                const [w1, w2] = W.get(s);
                const x = w1 * p[0] + w2 * p[3], y = w1 * p[1] + w2 * p[4], z = w1 * p[2] + w2 * p[5];
                const gy = this._ground(i, x, z) + R;
                if (y >= gy) continue;
                touched = true;
                contact[SAMPLES.indexOf(s)] = 1;
                if (it === 0) {
                    const py = w1 * p0[1] + w2 * p0[4];
                    hardest = Math.max(hardest, (py - y) / h);
                }
                const k = (gy - y) / (w1 * w1 + w2 * w2);
                p[1] += w1 * k; p[4] += w2 * k;
                // overlap it already had before this substep (a slope, a push) is resolved without becoming speed
                const pre = gy - (w1 * p0[1] + w2 * p0[4]);
                if (pre > 0) { const k0 = Math.min(pre, gy - y) / (w1 * w1 + w2 * w2); p0[1] += w1 * k0; p0[4] += w2 * k0; }
            }
            // the wires holding its top
            const t = b.tether;
            if (t) {
                const [w1, w2] = W.get(1);
                const x = w1 * p[0] + w2 * p[3], y = w1 * p[1] + w2 * p[4], z = w1 * p[2] + w2 * p[5];
                const ex = x - t.x, ey = y - t.y, ez = z - t.z, el = Math.hypot(ex, ey, ez);
                if (el > t.len) {
                    const k = (t.len - el) / el / (w1 * w1 + w2 * w2);
                    p[0] += w1 * ex * k; p[1] += w1 * ey * k; p[2] += w1 * ez * k;
                    p[3] += w2 * ex * k; p[4] += w2 * ey * k; p[5] += w2 * ez * k;
                }
            }
        }
        for (let j = 0; j < 6; j++) v[j] = (p[j] - p0[j]) / h;
        // friction (Coulomb, at the velocity level, so it only ever takes energy out): each point on the ground
        // loses up to mu g h of its sliding speed, its share of the pole's weight
        let nc = 0;
        for (let c = 0; c < SAMPLES.length; c++) nc += contact[c];
        for (let c = 0; c < SAMPLES.length; c++) {
            if (!contact[c]) continue;
            const [w1, w2] = W.get(SAMPLES[c]);
            const vx = w1 * v[0] + w2 * v[3], vz = w1 * v[2] + w2 * v[5];
            const sp = Math.hypot(vx, vz);
            if (sp < 1e-5) continue;
            const cut = Math.min(sp, FRICTION * G * h * 2 / nc) / sp / (w1 * w1 + w2 * w2);
            v[0] -= w1 * vx * cut; v[2] -= w1 * vz * cut;
            v[3] -= w2 * vx * cut; v[5] -= w2 * vz * cut;
        }
        if (touched) {
            b.touched = true;
            if (hardest > 2.5) {
                // a bounce, and the crash of it landing
                const e = 0.22;
                v[1] += hardest * e * 0.5; v[4] += hardest * e * 0.5;
                if (b.landCd <= 0 && this.onLand) { b.landCd = 0.35; this.onLand(i, hardest); }
            }
        }
    }

    /** Derives angle / dir (and nothing else) from the body. */
    _pose(i, b) {
        const p = b.p;
        _u.set(p[3] - p[0], p[4] - p[1], p[5] - p[2]).normalize();
        this.angle[i] = Math.acos(Math.max(-1, Math.min(1, _u.y)));
        const hl = Math.hypot(_u.x, _u.z);
        if (hl > 1e-4) { this.dirX[i] = _u.x / hl; this.dirZ[i] = _u.z / hl; }
    }

    /** Where pole i's base is now, into out. */
    base(i, out) {
        const b = this.bodies.get(i);
        if (!b) return out.set(this.x[i], this.y[i], this.z[i]);
        const [w1, w2] = W.get(0), p = b.p;
        return out.set(w1 * p[0] + w2 * p[3], w1 * p[1] + w2 * p[4], w1 * p[2] + w2 * p[5]);
    }

    /** Pole i's orientation (as a quaternion, applied after its own `yaw` about the vertical) into q. */
    tilt(i, yaw, q) {
        _qy.setFromAxisAngle(_up, yaw);
        const b = this.bodies.get(i);
        if (!b) return q.copy(_qy);
        const p = b.p;
        _u.set(p[3] - p[0], p[4] - p[1], p[5] - p[2]).normalize();
        _q.setFromUnitVectors(_up, _u);
        return q.multiplyQuaternions(_q, _qy);
    }

    /** The instance matrix of pole i: its base where it is, turned by yaw and tilted as it lies (scaleY stretches it). */
    matrix(i, yaw, m, scaleY = 1) {
        this.tilt(i, yaw, _qTmp);
        this.base(i, _p);
        _s.set(1, scaleY, 1);
        return m.compose(_p, _qTmp, _s);
    }

    /** World position of a point (lx, ly, lz) in pole i's own frame (turned by yaw, tilted), into out. */
    point(i, yaw, lx, ly, lz, out) {
        this.tilt(i, yaw, _qTmp);
        this.base(i, _p);
        return out.set(lx, ly, lz).applyQuaternion(_qTmp).add(_p);
    }
}
const _qTmp = new THREE.Quaternion();
const _prev = new Float32Array(6);
const _contact = new Uint8Array(SAMPLES.length);
const FRICTION = 0.55;         // pole on tarmac / grass

const _circ = [{ x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }];
const _near = [];

/**
 * Runs car `v` into the poles of every set in `sets`. The car's velocity is v.wreck {vx, vz} (a wreck / runaway,
 * carCrash.js) or v.velocity {x, y}. hooks.onHit(v, set, i, closing, broke, x, z, nx, nz) for every real hit on a
 * standing pole (n points from the pole to the car); hooks.onBump(v, set, i, speed, x, y, z) when a knocked pole
 * hits the car hard (on the roof, the bonnet). Returns the number of hits.
 */
export function collidePoles(v, sets, hooks = {}) {
    if (!v || !v.position || v.isPlane) return 0;
    const w = v.wreck;
    let vx = w ? w.vx : v.velocity ? v.velocity.x : 0;
    let vz = w ? w.vz : v.velocity ? v.velocity.y : 0;
    const hw = (v.width || 1.9) / 2, L = (v.length || 4.5) / 2;
    const off = L - hw + 0.2;
    const fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0);
    for (let c = 0; c < 3; c++) {
        _circ[c].x = v.position.x + fx * (1 - c) * off;
        _circ[c].z = v.position.z + fz * (1 - c) * off;
        _circ[c].r = hw;
    }
    let hits = 0, changed = false;
    for (const set of sets) {
        if (!set) continue;
        set.near(v.position.x, v.position.z, L + set.radius + 0.5, _near);
        for (const i of _near) {
            if (!set.standing(i)) continue;
            if (Math.abs((v.position.y || 0) - set.y[i]) > 2.5) continue;    // (a bridge over it, or flying)
            for (const c of _circ) {
                const dx = c.x - set.x[i], dz = c.z - set.z[i];
                const d = Math.hypot(dx, dz);
                const pen = c.r + set.radius - d;
                if (pen <= 0) continue;
                const nx = d > 1e-4 ? dx / d : -fx, nz = d > 1e-4 ? dz / d : -fz;
                const closing = -(vx * nx + vz * nz);
                const px = set.x[i] + nx * set.radius, pz = set.z[i] + nz * set.radius;
                if (closing >= set.breakSpeed) {
                    const sp = Math.hypot(vx, vz) || 1;
                    set.knock(i, vx / sp * 0.8 - nx * 0.2, vz / sp * 0.8 - nz * 0.2, sp);
                    const k = 1 - set.slow * Math.min(1, set.breakSpeed / closing + 0.3);
                    vx *= k; vz *= k;
                    hits++; changed = true;
                    if (hooks.onHit) hooks.onHit(v, set, i, closing, true, px, pz, nx, nz);
                } else {
                    // it stands: out of it, and the car stops against it (a little bounce, a scrape along it)
                    v.position.x += nx * pen;
                    v.position.z += nz * pen;
                    if (closing > 0) {
                        const tx = vx + closing * nx, tz = vz + closing * nz;     // tangential part
                        vx = tx * 0.55 + nx * closing * 0.15;
                        vz = tz * 0.55 + nz * closing * 0.15;
                        changed = true;
                        // off-centre: the car spins round it
                        const rx = px - v.position.x, rz = pz - v.position.z;
                        if (Number.isFinite(v.yawVel)) v.yawVel += (rx * nz - rz * nx) * closing * 0.08;
                        if (closing > 1) { hits++; if (hooks.onHit) hooks.onHit(v, set, i, closing, false, px, pz, nx, nz); }
                    }
                    for (const cc of _circ) { cc.x += nx * pen; cc.z += nz * pen; }
                }
                break;
            }
        }
        // knocked poles in the car's way: falling onto it, or lying in the road
        if (set.bodies && set.bodies.size) {
            const k = pushBodies(v, set, vx, vz, fx, fz, hw + 0.05, L + 0.05, hooks);
            if (k !== 1) { vx *= k; vz *= k; changed = true; }
        }
    }
    if (changed) {
        if (w) { w.vx = vx; w.vz = vz; }
        else if (v.velocity) { v.velocity.x = vx; v.velocity.y = vz; }
        v.speed = vx * fx + vz * fz;
    }
    return hits;
}

/** The car's box (hw x hl, as tall as `v.height`) shoves every knocked pole of `set` it overlaps. Returns the car's speed factor. */
function pushBodies(v, set, vx, vz, fx, fz, hw, hl, hooks) {
    const cy = v.position.y || 0, roof = cy + (v.height || 1.45);
    const rx = -fz, rz = fx;                 // the car's right
    const R = set.radius;
    let keep = 1;
    for (const [i, b] of set.bodies) {
        const p = b.p;
        const mx = (p[0] + p[3]) / 2, mz = (p[2] + p[5]) / 2;
        const reach = set.height / 2 + hl + 1;
        if ((mx - v.position.x) ** 2 + (mz - v.position.z) ** 2 > reach * reach) continue;
        let pushed = false;
        for (const s of CAR_SAMPLES) {
            const [w1, w2] = W.get(s);
            const x = w1 * p[0] + w2 * p[3], y = w1 * p[1] + w2 * p[4], z = w1 * p[2] + w2 * p[5];
            if (y - R > roof || y + R < cy + 0.15) continue;
            const ox = x - v.position.x, oz = z - v.position.z;
            const lf = ox * fx + oz * fz, lr = ox * rx + oz * rz;
            const inF = hl + R - Math.abs(lf), inR = hw + R - Math.abs(lr);
            if (inF <= 0 || inR <= 0) continue;
            // the cheapest way out: up over the roof, or out of a side / the front or back
            const up = roof + R - y;
            let nx = 0, ny = 0, nz = 0, depth;
            if (up < Math.min(inF, inR) * 1.6 || up < 0.35) { ny = 1; depth = up; }
            else if (inR < inF) { const sg = Math.sign(lr) || 1; nx = rx * sg; nz = rz * sg; depth = inR; }
            else { const sg = Math.sign(lf) || 1; nx = fx * sg; nz = fz * sg; depth = inF; }
            const ww = w1 * w1 + w2 * w2;
            const k = depth / ww;
            p[0] += w1 * nx * k; p[1] += w1 * ny * k; p[2] += w1 * nz * k;
            p[3] += w2 * nx * k; p[4] += w2 * ny * k; p[5] += w2 * nz * k;
            // the point goes at least as fast as the car along n
            const pvx = w1 * b.v[0] + w2 * b.v[3], pvy = w1 * b.v[1] + w2 * b.v[4], pvz = w1 * b.v[2] + w2 * b.v[5];
            const rel = (pvx - vx) * nx + pvy * ny + (pvz - vz) * nz;
            if (rel < 0) {
                const dv = -rel * (ny ? 1.1 : 1.05) / ww;
                b.v[0] += w1 * nx * dv; b.v[1] += w1 * ny * dv; b.v[2] += w1 * nz * dv;
                b.v[3] += w2 * nx * dv; b.v[4] += w2 * ny * dv; b.v[5] += w2 * nz * dv;
                // shoving it costs the car a little (the pole's share of the momentum)
                if (!ny) keep = Math.min(keep, 1 - Math.min(0.25, set.mass / 1500 * 0.04 * Math.min(1, -rel / 8)));
                if (-rel > 3 && b.bumpCd <= 0) {
                    b.bumpCd = 0.3;
                    if (hooks.onBump) hooks.onBump(v, set, i, -rel, x, y, z);
                }
            }
            pushed = true;
        }
        if (pushed) set._wake(i);
    }
    return keep;
}
