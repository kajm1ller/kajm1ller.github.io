/**
 * js/game/kick.js
 *
 * Your leg, in first person: a front kick (K or the middle mouse button, whatever you're holding) and the stomp.
 *   - Kicker: the timing. The knee comes up (chamber), the foot drives out from the hip, hangs a beat, comes back down.
 *   - legPose: where the hip, the sole and the toes are through it, in your body's own space (eye at the origin, y up,
 *     -z ahead, level with the ground whatever way you're looking; x to the right: it's your right leg).
 *   - KickLeg: the leg itself (jeans, sneaker), its knee solved from the hip and the foot, so it's always one leg of one
 *     length hanging off your hip, never something that slides out of the middle of the view.
 * game.html draws it with the viewmodel and decides what the foot meets (people, doors, cars, things, walls).
 */
import * as THREE from 'three';

export const KICKS = {
    //        chamber strike hold  back    hit (share of the strike)
    kick: { w: 0.17, s: 0.085, h: 0.06, r: 0.3, at: 0.85 },
    stomp: { w: 0.2, s: 0.09, h: 0.07, r: 0.28, at: 0.85 }
};
export const LEG = { THIGH: 0.45, SHIN: 0.45, ANKLE: 0.085, HEEL: 0.055 };

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

// { hip, sole (the middle of the shoe's sole), n (which way the sole faces), t (which way the toes point) }
const STAND = { hip: [0.15, -0.72, 0.06], sole: [0.18, -1.62, 0.02], n: [0, -1, 0], t: [0.08, 0, -1] };
const KEYS = {
    kick: {
        up: { hip: [0.19, -0.63, 0.0], sole: [0.24, -0.6, -0.42], n: [0, -0.62, -0.78], t: [0.1, 0.78, -0.62] },
        out: { hip: [0.17, -0.62, -0.1], sole: [0.09, -0.33, -0.98], n: [0, 0.1, -1], t: [0.16, 1, 0.08] }
    },
    // someone on the ground in front of you, or something low
    low: {
        up: { hip: [0.18, -0.68, 0.0], sole: [0.22, -0.95, -0.3], n: [0, -0.9, -0.43], t: [0.08, 0.43, -0.9] },
        out: { hip: [0.16, -0.72, -0.08], sole: [0.1, -1.2, -0.8], n: [0, -0.55, -0.83], t: [0.12, 0.83, -0.55] }
    },
    stomp: {
        up: { hip: [0.18, -0.64, -0.02], sole: [0.17, -0.86, -0.46], n: [0, -0.98, -0.2], t: [0.06, 0.2, -0.98] },
        out: { hip: [0.15, -0.8, -0.08], sole: [0.1, -1.56, -0.5], n: [0, -1, 0], t: [0.06, 0, -1] }
    }
};
const blend = (A, B, k) => ({ hip: mix(A.hip, B.hip, k), sole: mix(A.sole, B.sole, k), n: mix(A.n, B.n, k), t: mix(A.t, B.t, k) });

/** The leg `t` seconds into a move: { hip, sole, n, t }, or null when it's over. */
export function legPose(move, t, low = false) {
    const M = KICKS[move], K = KEYS[move === 'kick' && low ? 'low' : move];
    if (!M || t < 0 || t >= M.w + M.s + M.h + M.r) return null;
    if (t < M.w) return blend(STAND, K.up, ease(t / M.w));
    t -= M.w;
    if (t < M.s) { const u = t / M.s; return blend(K.up, K.out, u * (0.35 + 0.65 * u)); }     // (faster and faster until it lands)
    t -= M.s;
    if (t < M.h) return K.out;
    // back the way it came: the knee folds first, then the foot goes down
    const u = (t - M.h) / M.r, fold = blend(K.out, K.up, 0.75);
    return u < 0.4 ? blend(K.out, fold, ease(u / 0.4)) : blend(fold, STAND, ease((u - 0.4) / 0.6));
}

/** The timing of your kicks. */
export class Kicker {
    constructor() { this.act = null; this.queued = null; this.lunge = 0; this.jolt = [0, 0, 0]; this.hang = 0; }

    /**
     * move 'kick' | 'stomp'; o: { low, power (0..1, the weight you're carrying into it) }. A press late in one kick is
     * remembered for the next. Returns the move started, 'queued' or null.
     */
    request(move, o = {}) {
        if (this.act) {
            if (this.act.hit) { this.queued = [move, o]; return 'queued'; }
            return null;
        }
        const M = KICKS[move];
        this.act = { move, low: !!o.low, power: clamp01(o.power || 0), t: 0, hit: false, stepped: false, sx: 1, hitAt: M.w + M.s * M.at, dur: M.w + M.s + M.h + M.r };
        this.jolt[1] -= 0.18;                 // the head goes down over the knee
        return move;
    }

    /** Steps it; returns the act whose foot lands this frame, or null. */
    update(dt) {
        const a = this.act;
        if (!a) return null;
        if (this.hang > 0) { this.hang -= dt; dt *= 0.12; }
        a.t += dt;
        const M = KICKS[a.move];
        if (!a.stepped && a.t >= M.w) {
            a.stepped = true;
            if (a.move === 'kick') { this.lunge += 0.16 + 0.12 * a.power; this.jolt[1] += 0.55; this.jolt[2] += 0.12; }    // (you lean back from it)
            else this.jolt[1] -= 0.4;
        }
        let landed = null;
        if (!a.hit && a.t >= a.hitAt) { a.hit = true; landed = a; }
        if (a.t >= a.dur) {
            this.act = null;
            this.hang = 0;
            if (this.queued) { const [m, o] = this.queued; this.queued = null; this.request(m, o); }
        }
        return landed;
    }

    /** It met something: the foot stops there a moment and it comes back up your leg. */
    impact(k = 1) { this.hang = 0.05 + 0.03 * k; this.jolt[1] += 0.3 * k; this.jolt[0] -= 0.15 * k; }

    /** Turns to add to the head's springs since last asked [yaw, pitch, roll]. */
    takeJolt() { const j = this.jolt; this.jolt = [0, 0, 0]; return j; }
    takeLunge() { const l = this.lunge; this.lunge = 0; return l; }
    pose() { return this.act ? legPose(this.act.move, this.act.t, this.act.low) : null; }
}

const _h = new THREE.Vector3(), _a = new THREE.Vector3(), _k = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3(),
    _t = new THREE.Vector3(), _x = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4();

/** The knee between a hip and an ankle (Vector3s), bending forward and a little out; the ankle's pulled in if it's out of reach. */
export function solveKnee(hip, ankle, out = new THREE.Vector3()) {
    const { THIGH: A, SHIN: B } = LEG;
    _d.copy(ankle).sub(hip);
    let L = _d.length();
    const most = (A + B) * 0.995;
    if (L > most) { ankle.copy(hip).addScaledVector(_d, most / L); L = most; _d.copy(ankle).sub(hip); }
    _d.normalize();
    _p.set(0.22, 0.75, -1);                     // the way knees go
    _p.addScaledVector(_d, -_p.dot(_d)).normalize();
    const c = Math.max(-1, Math.min(1, (A * A + L * L - B * B) / (2 * A * L)));
    return out.copy(hip).addScaledVector(_d, A * c).addScaledVector(_p, A * Math.sqrt(1 - c * c));
}

/** A tapered tube from the origin along +y, rounded over at both ends. */
function limb(r0, r1, len, mat) {
    const pts = [];
    for (let i = 0; i <= 4; i++) { const a = -Math.PI / 2 + i / 4 * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a) * r0), Math.sin(a) * r0 * 0.8)); }
    for (let i = 1; i < 6; i++) { const k = i / 6; pts.push(new THREE.Vector2(r0 + (r1 - r0) * k + Math.sin(k * Math.PI) * 0.006, len * k)); }
    for (let i = 0; i <= 4; i++) { const a = i / 4 * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a) * r1), len + Math.sin(a) * r1 * 0.8)); }
    return new THREE.Mesh(new THREE.LatheGeometry(pts, 18), mat);
}

/**
 * A skin over cross-sections along -z: each [z ahead, half width, bottom y, top y, how square (2 an ellipse, more boxier)].
 */
function loft(rows, mat, n = 20) {
    const pos = [], idx = [];
    for (const [z, w, y0, y1, e = 2.6] of rows) for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), f = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
        pos.push(f(c) * w, (y0 + y1) / 2 + f(q) * (y1 - y0) / 2, -z);
    }
    for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < n; i++) {
        const a = r * n + i, b = r * n + (i + 1) % n;
        idx.push(a, b, a + n, b, b + n, a + n);
    }
    for (const [r, flip] of [[0, true], [rows.length - 1, false]]) {
        const [z, , y0, y1] = rows[r], c = pos.length / 3;
        pos.push(0, (y0 + y1) / 2, -z);
        for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
}

/** A sneaker: origin at the ankle, sole down (-y), toes ahead (-z). */
function sneaker(M) {
    const g = new THREE.Group(), y = -LEG.ANKLE;
    // the rubber: narrow at the heel and the waist, wide at the ball of the foot, turned up a little at the toe
    g.add(loft([[-0.092, 0.022, y + 0.012, y + 0.036], [-0.084, 0.038, y + 0.003, y + 0.038], [-0.04, 0.043, y, y + 0.037], [0.03, 0.041, y, y + 0.034], [0.11, 0.053, y, y + 0.034],
        [0.165, 0.047, y + 0.003, y + 0.036], [0.195, 0.031, y + 0.009, y + 0.038], [0.206, 0.012, y + 0.017, y + 0.036]], M.sole));
    // the upper: a heel counter, the collar round the ankle, down over the instep to a rounded toe box
    g.add(loft([[-0.082, 0.018, y + 0.03, y + 0.1], [-0.074, 0.034, y + 0.03, y + 0.128], [-0.04, 0.041, y + 0.03, y + 0.138], [0.0, 0.042, y + 0.03, y + 0.132], [0.045, 0.043, y + 0.03, y + 0.11],
        [0.09, 0.047, y + 0.03, y + 0.09], [0.13, 0.047, y + 0.03, y + 0.076], [0.165, 0.04, y + 0.03, y + 0.066], [0.187, 0.026, y + 0.032, y + 0.056], [0.197, 0.008, y + 0.036, y + 0.046]], M.shoe));
    // the toe cap, the tongue standing up out of the collar, laces across it, a stripe down each side
    g.add(loft([[0.128, 0.0475, y + 0.034, y + 0.0785], [0.166, 0.0405, y + 0.034, y + 0.0685], [0.189, 0.0265, y + 0.034, y + 0.0585], [0.2, 0.008, y + 0.036, y + 0.047]], M.cap));
    const tongue = loft([[-0.075, 0.019, -0.006, 0.006], [0.0, 0.022, -0.006, 0.006], [0.07, 0.02, -0.005, 0.005]], M.shoe, 12);
    tongue.position.set(0, y + 0.122, -0.035);
    tongue.rotation.x = -0.42;
    g.add(tongue);
    for (let i = 0; i < 5; i++) {
        const k = i / 4, z = 0.026 + k * 0.085, lace = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.056, 6), M.sole);
        lace.position.set(0, y + 0.127 - k * 0.043, -z);
        lace.rotation.set(0, i % 2 ? 0.16 : -0.16, Math.PI / 2);
        g.add(lace);
    }
    for (const side of [-1, 1]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.05, 0.016), M.cap);
        stripe.position.set(side * 0.0435, y + 0.068, -0.045);
        stripe.rotation.x = 0.5;
        const s2 = stripe.clone();
        s2.position.z = -0.072; s2.position.y -= 0.006;
        g.add(stripe, s2);
    }
    g.scale.setScalar(1.08);
    return g;
}

export class KickLeg {
    constructor() {
        const L = (c) => new THREE.MeshLambertMaterial({ color: c });
        const M = { jeans: L(0x3a5078), hem: L(0x2c3d5c), shoe: L(0x2b2e36), sole: L(0xefece4), cap: L(0xe4e1d8), sock: L(0xe9e9e6) };
        this.root = new THREE.Group();
        this.root.name = 'viewmodel_leg';
        this.thigh = limb(0.098, 0.07, LEG.THIGH, M.jeans);
        this.shin = limb(0.07, 0.053, LEG.SHIN - 0.07, M.jeans);
        const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.058, 0.04, 18), M.hem);
        hem.position.y = LEG.SHIN - 0.075;
        const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.09, 14), M.sock);
        sock.position.y = LEG.SHIN - 0.03;
        this.shin.add(hem, sock);
        this.foot = sneaker(M);
        this.root.add(this.thigh, this.shin, this.foot);
        this.root.visible = false;
    }

    /** `pose` from Kicker.pose() (null: put away); `pitch` the way you're looking (rad, up positive). */
    update(pose, pitch = 0) {
        this.root.visible = !!pose;
        if (!pose) return;
        // The leg hangs off your body, not off your view: look down and there it is under you. (Looking up, a little of it
        // still comes into view, or a kick would be a thing you only hear.)
        this.root.rotation.x = -Math.max(-1.35, Math.min(0.12, pitch));
        this.root.position.y = 0.1;
        _h.fromArray(pose.hip);
        _n.fromArray(pose.n).normalize();
        _t.fromArray(pose.t);
        _t.addScaledVector(_n, -_t.dot(_n)).normalize();
        _a.fromArray(pose.sole).addScaledVector(_n, -LEG.ANKLE).addScaledVector(_t, -LEG.HEEL);
        solveKnee(_h, _a, _k);
        this.thigh.position.copy(_h);
        this.thigh.quaternion.setFromUnitVectors(_up, _d.copy(_k).sub(_h).normalize());
        this.shin.position.copy(_k);
        this.shin.quaternion.setFromUnitVectors(_up, _d.copy(_a).sub(_k).normalize());
        this.foot.position.copy(_a);
        _n.negate();                              // (the shoe's up)
        _t.negate();                              // (and its heel)
        _x.crossVectors(_n, _t);
        this.foot.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _n, _t));
    }
}
