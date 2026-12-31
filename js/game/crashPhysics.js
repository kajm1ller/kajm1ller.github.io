/**
 * js/game/crashPhysics.js
 *
 * The maths of a car crash, no three.js (test: test/unit/crash.test.js):
 *   resolveHit(A, B, hit)   two bodies (or one and a wall) meeting at a point: an impulse along the contact with the little
 *                           bounce crumpling metal has, friction across it, and the spin both give each car. Says how much
 *                           each car's speed and yaw rate change.
 *   crushDepth(dv, dirZ)    how far a car's metal folds in for that change of speed (metres)
 *   stepWreck(w, car, dt)   a car nobody's steering: four tyres dragging on the road, each against the way it's sliding, so
 *                           it scrubs round and rolls out as a real one does
 *   Rock                    the body on its springs after a hit
 *
 * Car frame as vehicle.js: forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw); a yaw rate w moves a point r
 * from the middle at (w rz, -w rx).
 */

const G = 9.81;

export const PHYS = Object.freeze({
    FRICTION: 0.45,          // metal on metal, wall on metal
    LOCKED: 0.68,            // a tyre dragged with its wheel jammed or braked
    ROLLING: 0.05,           // one still rolling freely
    SIDE: 0.8,               // any tyre dragged sideways
    CRUSH: 0.05,             // metres folded in per m/s lost (15 m/s into a wall: ~0.65 m, as in a real crash test)
    CRUSH_FROM: 1.6,         // m/s the bumper takes without a mark
    MAX_SPIN: 7
});

/** Bounce: a tap springs back a bit, a real crash hardly at all. */
export const bounce = (closing) => 0.32 * Math.exp(-closing * 0.13);

/** Per unit mass, how hard a car is to spin (radius of gyration squared). */
export const gyr2 = (L, W) => (L * L + W * W) / 12;

/**
 * @param {object} A { m, x, z, vx, vz, w, L, W }  (w: yaw rate)
 * @param {object|null} B the same, or null for a wall
 * @param {{x, z, nx, nz}} hit contact point and normal (from B to A)
 * @returns {{closing, slide, a: {x, z, w, dv}, b: {x, z, w, dv}, jn}} the changes; closing <= 0: they're parting, no change
 */
export function resolveHit(A, B, hit) {
    const { nx, nz } = hit;
    const tx = -nz, tz = nx;
    const side = (o) => {
        if (!o) return null;
        const rx = hit.x - o.x, rz = hit.z - o.z, I = o.m * gyr2(o.L, o.W);
        return { rx, rz, I, vx: o.vx + (o.w || 0) * rz, vz: o.vz - (o.w || 0) * rx, turn: (jx, jz) => (rz * jx - rx * jz) / I };
    };
    const a = side(A), b = side(B);
    const zero = () => ({ x: 0, z: 0, w: 0, dv: 0 });
    const rvx = a.vx - (b ? b.vx : 0), rvz = a.vz - (b ? b.vz : 0);
    const vn = rvx * nx + rvz * nz, vt = rvx * tx + rvz * tz;
    const out = { closing: -vn, slide: vt, a: zero(), b: zero(), jn: 0 };
    if (vn >= 0) return out;
    // how much each gives along a direction: its own mass and how easily it turns out of the way
    const give = (o, s, dx, dz) => { if (!o) return 0; const t = s.rz * dx - s.rx * dz; return 1 / o.m + t * t / s.I; };
    const jn = -(1 + bounce(-vn)) * vn / (give(A, a, nx, nz) + give(B, b, nx, nz));
    let jt = -vt / (give(A, a, tx, tz) + give(B, b, tx, tz));
    const lim = PHYS.FRICTION * jn;
    jt = Math.max(-lim, Math.min(lim, jt));
    const jx = nx * jn + tx * jt, jz = nz * jn + tz * jt;
    out.jn = jn;
    out.a = { x: jx / A.m, z: jz / A.m, w: a.turn(jx, jz), dv: Math.hypot(jx, jz) / A.m };
    if (B) out.b = { x: -jx / B.m, z: -jz / B.m, w: b.turn(-jx, -jz), dv: Math.hypot(jx, jz) / B.m };
    return out;
}

/** Metres the body folds in for a change of speed `dv`; `ends` 1 = into the nose or tail (soft), 0 = into the side (doors, sill). */
export function crushDepth(dv, ends = 1) {
    return Math.min(0.95, Math.max(0, dv - PHYS.CRUSH_FROM) * PHYS.CRUSH * (0.62 + 0.38 * ends));
}

const _wheels = [[1, -1], [1, 1], [-1, -1], [-1, 1]];
/**
 * @param {{vx, vz, spin, lock}} w the wreck's motion (spin: yaw rate); lock 0..1: how jammed / braked its wheels are
 * @param {{yaw, length, width}} car
 * @returns {number} how hard its tyres are sliding, m/s (for the smoke, the marks and the noise)
 */
export function stepWreck(w, car, dt, mu = 1) {
    const L = car.length || 4.5, W = car.width || 1.9, k2 = gyr2(L, W);
    const s = Math.sin(car.yaw || 0), c = Math.cos(car.yaw || 0);
    const lock = w.lock === undefined ? 0.7 : w.lock;
    const muLong = (PHYS.ROLLING + (PHYS.LOCKED - PHYS.ROLLING) * lock) * mu, muSide = PHYS.SIDE * mu;
    const steps = 2, h = dt / steps;
    let slip = 0;
    for (let n = 0; n < steps; n++) {
        let ax = 0, az = 0, aw = 0;
        for (const [f, r] of _wheels) {
            // the wheel from the middle, in the world
            const lz = -f * L * 0.29, lx = r * W * 0.42;
            const rx = lx * c + lz * s, rz = -lx * s + lz * c;
            const vx = w.vx + w.spin * rz, vz = w.vz - w.spin * rx;
            const vf = -vx * s - vz * c, vr = vx * c - vz * s;          // along the wheel, across it
            const v = Math.hypot(vf, vr);
            if (v < 1e-4) continue;
            // the friction ellipse: across the tread it bites, along it only as far as the wheel's jammed; never more than stops it
            const g = Math.min(G, v / h * 0.9);
            const af = -vf / v * muLong * g, ar = -vr / v * muSide * g;
            const fx = -s * af + c * ar, fz = -c * af - s * ar;
            ax += fx / 4; az += fz / 4;
            aw += (rz * fx - rx * fz) / k2 / 4;
            slip = Math.max(slip, Math.hypot(vr, vf * lock));
        }
        w.vx += ax * h; w.vz += az * h; w.spin += aw * h;
    }
    w.spin = Math.max(-PHYS.MAX_SPIN, Math.min(PHYS.MAX_SPIN, w.spin));
    if (Math.hypot(w.vx, w.vz) < 0.12 && Math.abs(w.spin) < 0.06) { w.vx = w.vz = w.spin = 0; return 0; }
    return slip;
}

/** The body rocking on its springs: pitch (nose up +), roll (right side up +). `on` false once it's still. */
export class Rock {
    constructor() { this.pitch = 0; this.roll = 0; this.vp = 0; this.vr = 0; this.dy = 0; this.on = false; }

    /** A change of speed (along the nose, to the right): the nose dives when it's stopped, the body leans away from a side hit. */
    hit(fwd, right, lift = 0) {
        this.vp += Math.max(-3.2, Math.min(3.2, fwd * 0.13)) + lift;
        this.vr += Math.max(-3.2, Math.min(3.2, right * 0.17));
        this.on = true;
    }

    step(dt, wheelbase = 2.7, track = 1.6) {
        if (!this.on) return;
        const K = 74, D = 3.6;                       // ~1.4 Hz, rings a couple of times
        const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
        for (let i = 0; i < n; i++) {
            this.vp += (-K * this.pitch - D * this.vp) * h; this.pitch += this.vp * h;
            this.vr += (-K * this.roll - D * this.vr) * h; this.roll += this.vr * h;
        }
        const lim = 0.3;
        this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
        this.roll = Math.max(-lim, Math.min(lim, this.roll));
        // it rocks over its wheels: the low end stays on the road, the middle comes up
        this.dy = Math.max(0, Math.abs(this.pitch) - 0.03) * wheelbase * 0.5 + Math.max(0, Math.abs(this.roll) - 0.03) * track * 0.5;
        if (Math.abs(this.pitch) + Math.abs(this.roll) < 0.0008 && Math.abs(this.vp) + Math.abs(this.vr) < 0.006) {
            this.pitch = this.roll = this.vp = this.vr = this.dy = 0;
            this.on = false;
        }
    }
}
