/**
 * js/game/bodyRagdoll.js
 *
 * A jointed body gone limp: 15 points (hips, chest, head, shoulders, elbows, hands, knees, ankles) held together by
 * their bones, thrown by a blow and left to gravity, the ground and the walls. Used for people knocked down or out by
 * fists, feet and shoves (pedestrians.js `_startRag`): it starts from the pose they were in, each part keeps the
 * speed the blow gave it (the head snaps round, the feet get left behind), and `pose()` puts the result back on the
 * person's rig (their mesh and joints).
 *
 *   const rag = new BodyRagdoll(mesh, { dirX, dirZ, move, power, dead });
 *   rag.step(dt, groundAt);  rag.pose();  rag.settled
 *
 * Position-based dynamics: move, satisfy the bones and limits, take the speed from how far each point really went.
 */
import * as THREE from 'three';

// Points
export const P = { HIPS: 0, NECK: 1, HEAD: 2, SH_L: 3, SH_R: 4, EL_L: 5, EL_R: 6, HA_L: 7, HA_R: 8, HIP_L: 9, HIP_R: 10, KN_L: 11, KN_R: 12, FT_L: 13, FT_R: 14 };
const N = 15;
//                HIPS  NECK  HEAD  shoulders   elbows      hands       hips        knees       feet
const RADIUS =   [0.13, 0.11, 0.13, 0.10, 0.10, 0.06, 0.06, 0.05, 0.05, 0.10, 0.10, 0.07, 0.07, 0.07, 0.07];
const INV_MASS = [0.45, 0.55, 1.00, 0.70, 0.70, 1.30, 1.30, 1.60, 1.60, 0.60, 0.60, 1.00, 1.00, 1.40, 1.40];
const GRAVITY = 13;          // (a touch over the real thing: bodies fall heavily)
const SUBSTEP = 1 / 120, ITERATIONS = 7;
const MAX_TIME = 4;          // seconds before it's called settled whatever it's doing

/**
 * What each blow does to a body, in m/s: `core` along the blow, `up`, `head` extra on the head (and half on the
 * shoulders), `spin` rad/s about the spine, `at` the part it goes in at ('head' | 'chest' | 'hips').
 */
export const BLOWS = {
    jab:      { core: 1.9, up: 0.5, head: 3.2, spin: 0 },
    cross:    { core: 2.6, up: 0.9, head: 4.2, spin: 2 },
    hook:     { core: 2.3, up: 0.8, head: 4.4, spin: 6 },
    slap:     { core: 2.1, up: 0.5, head: 4.2, spin: 6 },
    uppercut: { core: 2.2, up: 3.0, head: 3.4, spin: 0 },
    shove:    { core: 3.5, up: 0.7, head: 0.4, spin: 0 },
    kick:     { core: 4.4, up: 1.2, head: -0.8, spin: 0 },
    stomp:    { core: 0.4, up: 0.0, head: 0.0, spin: 0 },
    fall:     { core: 2.8, up: 0.7, head: 1.6, spin: 0 }
};
// How much of the blow each point starts with: the feet stay where they were, the arms trail
const SHARE = [1, 1, 1, 1, 1, 0.5, 0.5, 0.3, 0.3, 0.95, 0.95, 0.5, 0.5, 0.1, 0.1];

const _m = new THREE.Matrix4(), _v = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _qBody = new THREE.Quaternion(), _qTorso = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _q = new THREE.Quaternion();

/** The rotation with Y along `y` and X as near `x` as it can be. */
function basis(out, x, y) {
    y.normalize();
    x.addScaledVector(y, -x.dot(y));
    if (x.lengthSq() < 1e-8) x.set(Math.abs(y.x) < 0.9 ? 1 : 0, 0, Math.abs(y.x) < 0.9 ? 0 : 1).addScaledVector(y, -(Math.abs(y.x) < 0.9 ? y.x : y.z));
    x.normalize();
    _z.crossVectors(x, y);
    return out.setFromRotationMatrix(_m.makeBasis(x, y, _z));
}

export class BodyRagdoll {
    /**
     * @param {THREE.Object3D} mesh a person (userData.rig, pedestrians.js buildRig), posed
     * @param {Object} blow { dirX, dirZ, move, power 0..1, side, dead, walls: [{ x, y, z, nx, nz }] }
     */
    constructor(mesh, blow = {}) {
        this.mesh = mesh;
        this.rig = mesh.userData.rig;
        this.dead = !!blow.dead;
        this.w = mesh.scale.x || 1;
        this.h = mesh.scale.y || 1;
        this.time = 0;
        this.still = 0;
        this.settled = false;
        this.walls = blow.walls || [];
        this.floor = 0;
        this.thud = null;            // the hardest knock on the ground or a wall this step: { v, x, y, z, head, wall }
        this.hits = 0;
        // (their own origin: out in Ohio the world's numbers are tens of kilometres)
        this.ox = mesh.position.x; this.oy = mesh.position.y; this.oz = mesh.position.z;
        this.p = new Float64Array(N * 3);
        this.q = new Float64Array(N * 3);
        this.v = new Float64Array(N * 3);
        this.ground = new Float64Array(N);
        this._bones();
        this._read();
        for (let i = 0; i < 12; i++) this._solve();
        this.hit(blow);
    }

    _bones() {
        const w = this.w, h = this.h, C = [];
        const eq = (a, b, l) => C.push([a, b, l, l]);
        const lim = (a, b, lo, hi) => C.push([a, b, lo, hi]);
        const D = (dx, dy) => Math.hypot(dx * w, dy * h);
        const { HIPS, NECK, HEAD, SH_L, SH_R, EL_L, EL_R, HA_L, HA_R, HIP_L, HIP_R, KN_L, KN_R, FT_L, FT_R } = P;
        // the chest: one stiff piece from the waist up
        eq(HIPS, NECK, 0.56 * h); eq(NECK, SH_L, D(0.27, 0.06)); eq(NECK, SH_R, D(0.27, 0.06));
        eq(SH_L, SH_R, 0.54 * w); eq(HIPS, SH_L, D(0.27, 0.5)); eq(HIPS, SH_R, D(0.27, 0.5));
        // the pelvis, which can twist and tip some against it
        eq(HIPS, HIP_L, 0.1 * w); eq(HIPS, HIP_R, 0.1 * w); eq(HIP_L, HIP_R, 0.2 * w);
        const near = D(0.17, 0.5), far = D(0.37, 0.5);
        lim(HIP_L, SH_L, near * 0.9, near * 1.08); lim(HIP_R, SH_R, near * 0.9, near * 1.08);
        lim(HIP_L, SH_R, far * 0.88, far * 1.05); lim(HIP_R, SH_L, far * 0.88, far * 1.05);
        // the head on its neck
        eq(NECK, HEAD, 0.2 * h); lim(HEAD, HIPS, 0.67 * h, 9); lim(HEAD, SH_L, 0.25, 9); lim(HEAD, SH_R, 0.25, 9);
        // limbs, folding only so far and never through the body
        for (const [s, e, k, o] of [[SH_L, EL_L, HA_L, HIP_L], [SH_R, EL_R, HA_R, HIP_R]]) {
            eq(s, e, 0.29 * h); eq(e, k, 0.26 * h);
            lim(s, k, 0.2 * h, 9); lim(k, HIPS, 0.2, 9); lim(k, NECK, 0.2, 9); lim(e, HIPS, 0.3 * h, 9); lim(k, HEAD, 0.17, 9);
        }
        for (const [a, k, f] of [[HIP_L, KN_L, FT_L], [HIP_R, KN_R, FT_R]]) {
            eq(a, k, 0.46 * h); eq(k, f, 0.4 * h);
            lim(a, f, 0.36 * h, 9); lim(k, NECK, 0.45 * h, 9);
        }
        lim(KN_L, KN_R, 0.15, 0.5 * h); lim(FT_L, FT_R, 0.13, 0.8 * h);
        this.C = C;
    }

    /** The points from the pose the rig is in. */
    _read() {
        const r = this.rig;
        this.mesh.updateMatrixWorld(true);
        const set = (i, j, y = 0) => {
            _v.set(0, y, 0).applyMatrix4(j.matrixWorld);
            this.p[i * 3] = _v.x - this.ox; this.p[i * 3 + 1] = _v.y - this.oy; this.p[i * 3 + 2] = _v.z - this.oz;
        };
        set(P.HIPS, r.torso); set(P.NECK, r.neck); set(P.HEAD, r.neck, 0.2);
        set(P.SH_L, r.shoulderL); set(P.SH_R, r.shoulderR); set(P.EL_L, r.elbowL); set(P.EL_R, r.elbowR);
        set(P.HA_L, r.elbowL, -0.26); set(P.HA_R, r.elbowR, -0.26);
        set(P.HIP_L, r.legL); set(P.HIP_R, r.legR); set(P.KN_L, r.kneeL); set(P.KN_R, r.kneeR);
        set(P.FT_L, r.ankleL); set(P.FT_R, r.ankleR);
    }

    /** A blow, now: at the start, or to someone still falling or lying there. */
    hit(o = {}) {
        const B = BLOWS[o.move] || BLOWS.fall, v = this.v, p = this.p;
        const len = Math.hypot(o.dirX || 0, o.dirZ || 0), dx = len ? o.dirX / len : 0, dz = len ? o.dirZ / len : 0;
        const k = (1 + 0.5 * (o.power || 0)) * (o.dead ? 1.12 : 1) * (0.92 + Math.random() * 0.16) * Math.min(1, len || 0);
        const side = o.side || (Math.random() < 0.5 ? 1 : -1), spin = B.spin * side * k;
        for (let i = 0; i < N; i++) {
            const a = i * 3, s = SHARE[i] * k;
            const top = i === P.HEAD ? 1 : i === P.NECK ? 0.6 : i === P.SH_L || i === P.SH_R ? 0.5 : 0;
            const f = B.core * s + B.head * top * k;
            v[a] += dx * f + spin * (p[a + 2] - p[2]) * SHARE[i];
            v[a + 1] += B.up * (i >= P.KN_L ? 0.45 : 1) * k;
            v[a + 2] += dz * f - spin * (p[a] - p[0]) * SHARE[i];
        }
        this.time = 0;
        this.still = 0;
        this.settled = false;
    }

    /** The same change of speed for all of it (a car, a push). */
    push(x, y, z) {
        for (let i = 0; i < N; i++) { this.v[i * 3] += x; this.v[i * 3 + 1] += y; this.v[i * 3 + 2] += z; }
        this.time = 0;
        this.still = 0;
        this.settled = false;
    }

    _pair(a, b, lo, hi) {
        const p = this.p, i = a * 3, j = b * 3;
        const x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2];
        const d = Math.sqrt(x * x + y * y + z * z) || 1e-6;
        const want = d < lo ? lo : d > hi ? hi : d;
        if (want === d) return;
        const wa = INV_MASS[a], wb = INV_MASS[b], k = (d - want) / d / (wa + wb);
        p[i] += x * k * wa; p[i + 1] += y * k * wa; p[i + 2] += z * k * wa;
        p[j] -= x * k * wb; p[j + 1] -= y * k * wb; p[j + 2] -= z * k * wb;
    }

    /** Which way the body faces (across its shoulders x up its spine), into (fx, fy, fz). */
    _front() {
        const p = this.p;
        const ax = p[9] - p[12], ay = p[10] - p[13], az = p[11] - p[14];          // right shoulder to left
        const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2];
        let x = ay * uz - az * uy, y = az * ux - ax * uz, z = ax * uy - ay * ux;
        const l = Math.sqrt(x * x + y * y + z * z) || 1;
        this.fx = x / l; this.fy = y / l; this.fz = z / l;
    }

    /** Knees fold back and elbows forward, never the other way: the middle joint is kept on its side of the limb. */
    _hinge(a, m, b, sign) {
        const p = this.p, i = a * 3, j = m * 3, k = b * 3;
        const mx = p[j] - (p[i] + p[k]) / 2, my = p[j + 1] - (p[i + 1] + p[k + 1]) / 2, mz = p[j + 2] - (p[i + 2] + p[k + 2]) / 2;
        const d = (mx * this.fx + my * this.fy + mz * this.fz) * sign;
        if (d >= 0) return;
        const c = -d * sign * 0.5;
        p[j] += this.fx * c; p[j + 1] += this.fy * c; p[j + 2] += this.fz * c;
        for (const e of [i, k]) { p[e] -= this.fx * c * 0.5; p[e + 1] -= this.fy * c * 0.5; p[e + 2] -= this.fz * c * 0.5; }
    }

    _solve() {
        for (const c of this.C) this._pair(c[0], c[1], c[2], c[3]);
        this._front();
        this._hinge(P.HIP_L, P.KN_L, P.FT_L, 1); this._hinge(P.HIP_R, P.KN_R, P.FT_R, 1);
        this._hinge(P.SH_L, P.EL_L, P.HA_L, -1); this._hinge(P.SH_R, P.EL_R, P.HA_R, -1);
        // a thigh only goes a little way behind the body
        for (const [a, m] of [[P.HIP_L, P.KN_L], [P.HIP_R, P.KN_R]]) {
            const p = this.p, i = a * 3, j = m * 3;
            const back = (p[j] - p[i]) * this.fx + (p[j + 1] - p[i + 1]) * this.fy + (p[j + 2] - p[i + 2]) * this.fz + 0.16 * this.h;
            if (back < 0) for (let t = 0; t < 3; t++) {
                const f = (t === 0 ? this.fx : t === 1 ? this.fy : this.fz) * back * 0.5;
                p[j + t] -= f; p[i + t] += f * 0.5; p[t] += f * 0.25;
            }
        }
    }

    _touch(i, vn, wall) {
        if (vn < 1.6 || i >= P.EL_L && i <= P.HA_R || i >= P.KN_L) return;      // (hands and feet pat; the body thuds)
        if (this.thud && this.thud.v >= vn) return;
        this.thud = { v: vn, x: this.ox + this.p[i * 3], y: this.oy + this.p[i * 3 + 1], z: this.oz + this.p[i * 3 + 2], head: i === P.HEAD, wall };
    }

    /** `groundAt(x, z)`: the height of what they fall on. */
    step(dt, groundAt) {
        this.thud = null;
        if (this.settled || !(dt > 0)) return;
        dt = Math.min(dt, 1 / 15);
        this.time += dt;
        const { p, q, v, ground } = this;
        for (let i = 0; i < N; i++) ground[i] = groundAt(this.ox + p[i * 3], this.oz + p[i * 3 + 2]) - this.oy + RADIUS[i];
        const n = Math.max(1, Math.ceil(dt / SUBSTEP - 0.01)), h = dt / n;
        const air = Math.exp(-0.35 * h);
        for (let s = 0; s < n; s++) {
            q.set(p);
            for (let i = 0; i < N * 3; i += 3) {
                v[i + 1] -= GRAVITY * h;
                p[i] += v[i] * h; p[i + 1] += v[i + 1] * h; p[i + 2] += v[i + 2] * h;
            }
            for (let k = 0; k < ITERATIONS; k++) {
                this._solve();
                for (let i = 0; i < N; i++) if (p[i * 3 + 1] < ground[i]) p[i * 3 + 1] = ground[i];
                for (const W of this.walls) for (let i = 0; i < N; i++) {
                    const d = this._wallGap(W, i);
                    if (d < 0) { p[i * 3] -= W.nx * d; p[i * 3 + 2] -= W.nz * d; }
                }
            }
            for (let i = 0; i < N; i++) {
                const a = i * 3, was = v[a + 1], wx = v[a], wz = v[a + 2];
                v[a] = ((p[a] - q[a]) / h) * air; v[a + 1] = ((p[a + 1] - q[a + 1]) / h) * air; v[a + 2] = ((p[a + 2] - q[a + 2]) / h) * air;
                if (p[a + 1] <= ground[i] + 0.004) {
                    // dragging along the ground; the body gives a small bounce where it lands
                    const f = Math.exp(-(i >= P.KN_L ? 14 : 8) * h);
                    v[a] *= f; v[a + 2] *= f;
                    if (was < -1.6) { this._touch(i, -was, false); v[a + 1] = Math.max(v[a + 1], -was * 0.2); }
                }
                for (const W of this.walls) if (this._wallGap(W, i) < 0.004) {
                    const into = -(wx * W.nx + wz * W.nz);
                    if (into > 1.6) { this._touch(i, into, true); v[a] += W.nx * into * 0.25; v[a + 2] += W.nz * into * 0.25; }
                }
                // (nothing in a fist fight sends a part of anyone off faster than this)
                const sp = Math.hypot(v[a], v[a + 1], v[a + 2]);
                if (sp > 16) { const c = 16 / sp; v[a] *= c; v[a + 1] *= c; v[a + 2] *= c; }
            }
        }
        if (this.thud) this.hits++;
        // Lying there: every part all but still, and the hips down
        let fast = 0;
        for (let i = 0; i < N; i++) fast = Math.max(fast, Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]));
        this.speed = fast;
        this.still = fast < 0.55 && p[1] < ground[0] + 0.25 ? this.still + dt : 0;
        if (this.still > 0.18 || this.time > MAX_TIME) this.settled = true;
        else if (this.time > 1.4) for (let i = 0; i < v.length; i++) v[i] *= Math.exp(-3 * dt);     // (no endless twitching)
    }

    /** How far in front of a wall point i is (negative: in it); far off its end, or behind it already: clear. */
    _wallGap(W, i) {
        const a = i * 3, x = this.ox + this.p[a] - W.x, z = this.oz + this.p[a + 2] - W.z;
        if (Math.abs(x * W.nz - z * W.nx) > (W.half || 1.5)) return 1;
        if (W.top !== undefined && this.oy + this.p[a + 1] > W.top) return 1;
        const d = x * W.nx + z * W.nz - RADIUS[i];
        return d < -0.6 ? 1 : d;
    }

    /** Average speed of the trunk [x, y, z]. */
    velocity() {
        const v = this.v;
        return [(v[0] + v[3]) / 2, (v[1] + v[4]) / 2, (v[2] + v[5]) / 2];
    }

    _pt(i, out) { return out.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]); }

    /** Puts the points back on the mesh and its joints (the mesh lies the way the body does, its origin at the feet end). */
    pose() {
        const r = this.rig, m = this.mesh, pt = (i, o) => this._pt(i, o);
        // The body: across the hips, and up between the spine and the way the thighs come from
        const spine = pt(P.NECK, _y).sub(pt(P.HIPS, _v)).normalize();
        _d.copy(pt(P.HIP_L, _e)).add(pt(P.HIP_R, _x)).sub(pt(P.KN_L, _e)).sub(pt(P.KN_R, _x));
        if (_d.lengthSq() > 1e-6) spine.multiplyScalar(0.72).addScaledVector(_d.normalize(), 0.28);
        pt(P.HIP_L, _x).sub(pt(P.HIP_R, _e));
        // (the shoulders steady it: a pelvis is a short thing to take a heading from)
        _x.multiplyScalar(1.5).add(pt(P.SH_L, _e)).sub(pt(P.SH_R, _e));
        basis(_qBody, _x, spine);
        r.body.position.set(0, 0, 0);
        r.body.rotation.set(0, 0, 0);
        m.quaternion.copy(_qBody);
        _v.set(0, 0.92 * this.h, 0).applyQuaternion(_qBody);
        m.position.set(this.ox + this.p[0] - _v.x, this.oy + this.p[1] - _v.y, this.oz + this.p[2] - _v.z);
        // The chest and head
        pt(P.SH_L, _x).sub(pt(P.SH_R, _e));
        pt(P.NECK, _y).sub(pt(P.HIPS, _e));
        basis(_qTorso, _x, _y);
        _qi.copy(_qBody).invert();
        r.torso.quaternion.copy(_qi).multiply(_qTorso);
        pt(P.SH_L, _x).sub(pt(P.SH_R, _e));
        pt(P.HEAD, _y).sub(pt(P.NECK, _e));
        basis(_q, _x, _y);
        r.neck.quaternion.copy(_qi.copy(_qTorso).invert()).multiply(_q);
        // Arms and legs
        this._limb(r.shoulderL, r.elbowL, P.SH_L, P.EL_L, P.HA_L, _qTorso, -1);
        this._limb(r.shoulderR, r.elbowR, P.SH_R, P.EL_R, P.HA_R, _qTorso, -1);
        this._limb(r.legL, r.kneeL, P.HIP_L, P.KN_L, P.FT_L, _qBody, 1);
        this._limb(r.legR, r.kneeR, P.HIP_R, P.KN_R, P.FT_R, _qBody, 1);
        // (feet hang: toes pointing off a little)
        r.ankleL.rotation.set(0.45, 0, 0);
        r.ankleR.rotation.set(0.45, 0, 0);
    }

    /** A limb hanging down its own -Y with its middle joint bending about X: `bend` 1 a knee (back), -1 an elbow (forward). */
    _limb(root, mid, a, b, c, parent, bend) {
        const up = this._pt(a, _y).sub(this._pt(b, _e)).normalize();             // (up the limb: its +Y)
        const low = this._pt(c, _d).sub(this._pt(b, _e)).normalize();
        const cos = Math.max(-1, Math.min(1, -low.dot(up)));
        const angle = Math.acos(cos);
        // the way the lower half goes off to is -Z for a knee, +Z for an elbow
        _e.copy(low).addScaledVector(up, -low.dot(up));
        const l = _e.length();
        _x.set(0, 0, 1).applyQuaternion(parent).addScaledVector(up, -_x.dot(up));
        if (_x.lengthSq() < 0.01) _x.set(0, bend > 0 ? -1 : 1, 0).applyQuaternion(parent).addScaledVector(up, -_x.dot(up));
        _x.normalize();
        // (nearly straight: no telling from the bend, so it blends into the way the body faces)
        const k = Math.min(1, l / 0.25);
        if (l > 1e-5) _x.multiplyScalar(1 - k).addScaledVector(_e.multiplyScalar(-bend / l), k);
        const f = _x.addScaledVector(up, -_x.dot(up)).normalize();
        const side = _e.crossVectors(up, f);
        basis(_q, side, up);
        root.quaternion.copy(_qi.copy(parent).invert()).multiply(_q);
        mid.rotation.set(angle * bend, 0, 0);
    }

    /** How they've ended up: { pose: 'back' | 'front' | 'side', yaw, x, z (where their feet would be), hx, hz }, as the lying poses want it. */
    lie() {
        const p = this.p;
        this._front();
        let sx = p[3] - p[0], sz = p[5] - p[2];
        const l = Math.hypot(sx, sz) || 1;
        sx /= l; sz /= l;
        const leftUp = p[10] - p[13] > 0.3 * this.w;
        const pose = Math.abs(this.fy) < 0.55 && leftUp ? 'side' : this.fy >= 0 ? 'back' : 'front';
        const yaw = pose === 'back' ? Math.atan2(-sx, -sz) : pose === 'front' ? Math.atan2(sx, sz) : Math.atan2(sz, -sx);
        const d = 0.92 * this.h;
        const out = { pose, yaw, x: this.ox + p[0] - sx * d, z: this.oz + p[2] - sz * d };
        // (folded up against a wall: laid out straight, their feet would be in it)
        for (const W of this.walls) {
            const x = out.x - W.x, z = out.z - W.z, gap = x * W.nx + z * W.nz - 0.12;
            if (gap < 0 && gap > -1.5 && Math.abs(x * W.nz - z * W.nx) < (W.half || 1.5)) { out.x -= W.nx * gap; out.z -= W.nz * gap; }
        }
        return out;
    }
}
