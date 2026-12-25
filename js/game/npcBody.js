/**
 * js/game/npcBody.js
 *
 * How people hold themselves and move (pedestrians.js poses the town with it, bars.js its guests, avatarPose.js everyone
 * else who walks):
 *   - gait(): a walk or run with the feet on the ground. Each foot lands heel first, stays where it landed while the body
 *     goes over it, rolls off the toe and swings through; the legs are bent to reach (two bones), the hips drop, sway and
 *     turn over them, the shoulders turn against them and the head stays level. The phase must go round once per
 *     cycleLength(speed) metres, or the feet slide.
 *   - stand(): weight on one leg or the other, never still, feet planted; steps round when they turn on the spot
 *   - arms(): what the hands do standing: hanging, in pockets, folded, on the hips...; gestures while they talk, one after
 *     another with the beats of speech in them, nods while they listen
 *   - spring(), settle(): every joint follows its pose through a spring, so nothing snaps from one to the next
 *   - head(): looks about in glances (quick, then held), not like a fan
 * A body's state is one plain object, newBody(seed), kept per person. No three.js: the rig's joints only need .rotation and
 * .position. Lengths are in the rig's own units (hips 0.92 up). Test: test/unit/npcBody.test.js.
 */
export const BODY = { HIP: 0.92, THIGH: 0.46, SHIN: 0.4, ANKLE: 0.06 };
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, k) => a + (b - a) * k;
const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
/** 0..1 from two numbers, always the same. */
export const hash = (a, b = 0) => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);

/** One spring, stable however long the step: s[i] is where, s[i + 1] how fast. `w` rad/s, `z` 1: no overshoot. */
export function spring(s, i, to, w, z, dt) {
    const v = (s[i + 1] + w * w * dt * (to - s[i])) / (1 + 2 * z * w * dt + w * w * dt * dt);
    s[i + 1] = v;
    return (s[i] += v * dt);
}

/** Metres covered by two steps at `v` m/s: short steps slow, long ones fast. */
export function cycleLength(v) { return mix(0.55 + 0.5 * v, 0.9 + 0.52 * v, runs(v)); }
/** 0 walking .. 1 running. */
export const runs = (v) => step(1.9, 2.9, v);

/** Bends a leg to put its ankle `f` ahead of the hip and `h` under it; the foot tipped `pitch` (toes up +) to the ground. */
function reach(leg, knee, ankle, f, h, pitch, lean) {
    const A = BODY.THIGH, B = BODY.SHIN, D = clamp(Math.hypot(f, h), 0.25, A + B - 0.002);
    const bend = Math.PI - Math.acos(clamp((A * A + B * B - D * D) / (2 * A * B), -1, 1));
    const fore = Math.acos(clamp((A * A + D * D - B * B) / (2 * A * D), -1, 1));
    leg.rotation.x = -(Math.atan2(f, h) + fore) - lean;
    knee.rotation.x = bend;
    if (ankle) ankle.rotation.x = clamp(-pitch - (leg.rotation.x + bend + lean), -0.9, 0.9);
}

const _foot = { f: 0, lift: 0, pitch: 0 };
/** Where a foot is at `u` (0: it lands .. `d`: it leaves the ground .. 1), over a stance of length T. */
export function footAt(u, d, T, r, k) {
    const off = -(0.5 + 0.25 * r) * k, on = 0.3 * (1 - 0.75 * r) * k, front = mix(0.45, 0.4, r);
    if (u < d) {
        const q = u / d, heel = step(0.6, 1, q);
        _foot.f = T * (front - q);
        _foot.lift = 0.085 * heel * k;
        _foot.pitch = on * (1 - step(0, 0.18, q)) + off * heel;
    } else {
        const s = (u - d) / (1 - d);
        _foot.f = T * (front - 1 + s - Math.sin(TAU * s) / TAU * 0.85);
        _foot.lift = (0.085 * (1 - s) * (1 - s) + Math.sin(Math.PI * Math.pow(s, 0.8)) * mix(0.045, 0.3, r)) * k;
        _foot.pitch = mix(off, on, step(0, 0.8, s));
    }
    return _foot;
}

const PLAIN = { amp: 1, swing: 1, sway: 0.03, hunch: 0, bounce: 1 };
const _head = { yaw: 0, pitch: 0, roll: 0 };
/**
 * Walking or running at `v` m/s, `phase` radians round the cycle (the left heel lands at PI / 2). Sets the whole body bar the
 * neck, over a rig already at rest. `o`: { style (a gait), limp 0..1, lean (rad, speeding up), pocket: 'L' | 'R' }.
 * @returns what the head must do to stay level: { yaw, pitch, roll }
 */
export function gait(rig, phase, v, o = {}) {
    const G = o.style || PLAIN, r = runs(v), k = Math.min(1, v / 0.8), limp = o.limp || 0;
    const C = cycleLength(v) * G.amp, d = Math.min(mix(0.62, 0.36, r), 0.95 / C), T = C * d;
    const uL = frac(phase / TAU - 0.25), uR = frac(uL + 0.5);
    // the hips: lowest with both feet down (walking), or as the leg takes the weight (running)
    const deep = 0.86 - Math.sqrt(Math.max(0.3, 0.7362 - (0.45 * T) ** 2));
    const drop = mix(deep * (0.4 + 0.32 * Math.cos(2 * TAU * uL) * G.bounce), 0.06 + 0.04 * Math.cos(2 * TAU * (uL - d / 2)) * G.bounce, r) + 0.012;
    const over = Math.cos(TAU * (uL - 0.3)), s = Math.sin(phase), lean = o.lean || 0;
    rig.body.position.y = -drop - limp * 0.03 * Math.max(0, -over);
    rig.body.position.x = 0.022 * over * k * (1 - 0.6 * r);
    rig.body.rotation.z = over * G.sway * k + limp * over * 0.07;
    rig.body.rotation.y = -s * mix(0.07, 0.1, r) * k;
    let ft = footAt(uL, d, T, r, k);
    reach(rig.legL, rig.kneeL, rig.ankleL, ft.f, BODY.HIP - drop - BODY.ANKLE - ft.lift, ft.pitch, 0);
    ft = footAt(uR, d * (1 - 0.2 * limp), T * (1 - 0.35 * limp), r, k);
    reach(rig.legR, rig.kneeR, rig.ankleR, ft.f, BODY.HIP - drop - BODY.ANKLE - ft.lift * (1 - 0.6 * limp), ft.pitch, 0);
    // (feet under them, not on a tightrope: undo the sway)
    rig.legL.rotation.z = rig.legR.rotation.z = -rig.body.position.x / 0.88 - rig.body.rotation.z;
    // the shoulders against the hips
    rig.torso.rotation.y = s * mix(0.13, 0.26, r) * k;
    rig.torso.rotation.x = mix(0.02 + 0.02 * v, 0.17, r) + G.hunch + lean;
    rig.torso.rotation.z = -rig.body.rotation.z * 0.9;
    // arms: each with the other leg, a little behind it; the elbow gives as it comes forward
    const A = mix((0.12 + 0.24 * Math.min(v, 1.6)) * G.swing, 0.72, r) * k, a = Math.sin(phase - 0.3), fL = Math.max(0, -a), fR = Math.max(0, a);
    rig.shoulderL.rotation.set(a * A - 0.03, 0, 0.07 - fL * mix(0.05, 0.28, r));
    rig.shoulderR.rotation.set(-a * A - 0.03, 0, -0.07 + fR * mix(0.05, 0.28, r));
    rig.elbowL.rotation.x = mix(-0.16 - fL * 0.42 * G.swing, -1.42 - 0.25 * fL, r);
    rig.elbowR.rotation.x = mix(-0.16 - fR * 0.42 * G.swing, -1.42 - 0.25 * fR, r);
    if (o.pocket && r < 0.3) {
        const [sh, el, w] = o.pocket === 'L' ? [rig.shoulderL, rig.elbowL, 1] : [rig.shoulderR, rig.elbowR, -1];
        sh.rotation.set(0.12 + sh.rotation.x * 0.15, 0, 0.17 * w);
        el.rotation.x = -0.5;
    }
    _head.yaw = -(rig.torso.rotation.y + rig.body.rotation.y) * 0.9;
    _head.pitch = -(rig.torso.rotation.x - 0.03) * 0.7 + Math.cos(2 * TAU * uL) * 0.012 * k;
    _head.roll = -(rig.torso.rotation.z + rig.body.rotation.z);
    return _head;
}

// ---- A person's own state ----

const ARM = 22, HEAD = 6;
/** Everything about how one person is moving just now. */
export function newBody(seed = Math.random() * 100) {
    return {
        seed, s: new Float32Array(ARM), h: new Float32Array(HEAD), fresh: true,
        weight: seed % 1 < 0.5 ? 1 : -1, w: new Float32Array(2), weightT: 1 + (seed * 7) % 5,
        turn: 0, stepAt: 0, lastYaw: null,
        stance: 'hang', stanceT: (seed * 3) % 6,
        beat: null, beatT: 0, pulseT: 0, side: 1,
        glance: 0, glanceP: 0, glanceT: (seed * 5) % 4
    };
}

/** Standing: the weight on one leg, the other eased; feet planted, stepping round as they turn. */
export function stand(rig, B, t, dt, yaw) {
    if ((B.weightT -= dt) <= 0) { B.weightT = 3 + Math.random() * 8; B.weight = Math.random() < 0.2 ? 0 : B.weight > 0 ? -1 : 1; }
    const w = spring(B.w, 0, B.weight, 3.2, 1, dt) * 0.9 + Math.sin(t * 0.53) * 0.08 + Math.sin(t * 0.21 + 2) * 0.05;
    let dy = 0;
    if (B.lastYaw !== null && yaw !== undefined) { dy = yaw - B.lastYaw; dy = Math.abs(Math.atan2(Math.sin(dy), Math.cos(dy))); }
    if (yaw !== undefined) B.lastYaw = yaw;
    if (dt > 0) B.turn += (Math.min(1, dy / dt / 0.9) - B.turn) * Math.min(1, dt * 9);
    B.stepAt += dy / 0.55 * Math.PI;
    const breath = Math.sin(t * 1.55 + B.seed), free = Math.abs(w), st = Math.sin(B.stepAt) * B.turn;
    const drop = 0.003 + free * 0.003 + B.turn * 0.02;
    rig.body.position.y = -drop;
    rig.body.position.x = w * 0.04;
    rig.body.rotation.z = w * 0.035;
    rig.torso.rotation.z = -w * 0.055;
    rig.torso.rotation.x = 0.015 + breath * 0.012;
    rig.torso.rotation.y = -w * 0.04;
    for (const [leg, knee, ankle, side] of [[rig.legL, rig.kneeL, rig.ankleL, 1], [rig.legR, rig.kneeR, rig.ankleR, -1]]) {
        const ease = Math.max(0, -w * side), up = Math.max(0, st * side) * 0.07;
        reach(leg, knee, ankle, ease * 0.07 + 0.01, BODY.HIP - drop - BODY.ANKLE - up - ease * 0.006, 0, 0);
        leg.rotation.y = side * (0.1 + ease * 0.16);
        leg.rotation.z = -rig.body.position.x / 0.88 - rig.body.rotation.z + side * (0.025 + ease * 0.03);
    }
    _head.yaw = -rig.torso.rotation.y;
    _head.pitch = -breath * 0.006;
    _head.roll = -(rig.torso.rotation.z + rig.body.rotation.z) * 0.7;
    return _head;
}

// [shoulder x, shoulder out, elbow] for the left arm and the right
const STANCES = {
    hang: [[0.02, 0.07, -0.14], [0.02, 0.07, -0.16]],
    pockets: [[0.14, 0.17, -0.52], [0.14, 0.17, -0.52]],
    pocket: [[0.14, 0.17, -0.52], [0.02, 0.08, -0.18]],
    folded: [[-0.46, -0.3, -1.6], [-0.42, -0.32, -1.5]],
    hips: [[0.3, 0.62, -1.35], [0.3, 0.62, -1.35]],
    hip: [[0.3, 0.62, -1.35], [0.02, 0.08, -0.2]],
    clasped: [[-0.34, -0.24, -0.72], [-0.34, -0.24, -0.72]],
    behind: [[0.5, 0.02, -0.42], [0.5, 0.02, -0.42]],
    holdArm: [[0.02, 0.05, -0.18], [-0.22, -0.42, -1.2]],
    chin: [[-0.5, -0.3, -1.45], [-0.8, -0.12, -2.25]]
};
const NAMES = Object.keys(STANCES);
// what the hands say: [arm x, out, elbow] of the hand that does it, then the other's (null: stays as it was)
const GESTURES = [
    [[-0.62, 0.2, -1.25], null], [[-0.6, 0.12, -1.2], [-0.6, 0.12, -1.2]], [[-0.8, 0.02, -1.0], null], [[-0.35, 0.42, -1.45], [-0.35, 0.42, -1.45]],
    [[-0.78, -0.4, -1.85], null], [[-1.1, 0.06, -0.55], null], [[-0.7, 0.55, -0.75], [-0.7, 0.55, -0.75]], [[-0.45, 0.1, -1.55], [-0.4, 0.05, -1.3]],
    [[-0.95, -0.15, -1.35], null], [[-0.25, 0.3, -1.1], null], [[-1.0, 0.35, -1.5], null], [[-0.5, -0.1, -1.1], [-0.5, -0.1, -1.1]]
];

/**
 * The arms of someone standing or sitting: `speaking` gestures, else a stance they keep a while. `free`: false leaves a stance
 * out (their hands are full, or it's a seat). Sets the shoulders and elbows; settle() is what makes it smooth.
 * @returns head pitch (nods)
 */
export function arms(rig, B, t, dt, speaking, { folded = false, listen = false, seated = false } = {}) {
    let L = null, R = null, nod = 0;
    if (speaking) {
        if ((B.beatT -= dt) <= 0) {
            // on to the next, or the hands drop for a moment
            B.beat = B.beat && Math.random() < 0.4 ? null : GESTURES[Math.floor(Math.random() * GESTURES.length)];
            B.beatT = B.beat ? 0.55 + Math.random() * 1.3 : 0.3 + Math.random() * 1.1;
            if (Math.random() < 0.4) B.side = -B.side;
        }
        if (B.beat) { const [a, b] = B.beat; if (B.side > 0) { R = a; L = b; } else { L = a; R = b; } }
        // the stress in what they're saying: a knock of the hand and the head with it
        if ((B.pulseT -= dt) <= 0) {
            B.pulseT = 0.22 + Math.random() * 0.75;
            const hit = 0.8 + Math.random() * 1.8;
            if (R) { B.s[15] += hit; B.s[9] -= hit * 0.35; }
            if (L) { B.s[7] += hit; B.s[1] -= hit * 0.35; }
            B.h[3] += (0.25 + Math.random() * 0.6) * (Math.random() < 0.8 ? 1 : -1);
            B.h[1] += (Math.random() - 0.5) * 0.9;
        }
    } else {
        B.beat = null;
        if ((B.stanceT -= dt) <= 0) {
            B.stanceT = 5 + Math.random() * 14;
            B.stance = folded && Math.random() < 0.55 ? 'folded' : Math.random() < 0.34 ? 'hang' : NAMES[Math.floor(Math.random() * NAMES.length)];
            if (Math.random() < 0.3) B.side = -B.side;
        }
        if (listen && (B.pulseT -= dt) <= 0) { B.pulseT = 0.9 + Math.random() * 3.6; B.h[3] += 1.1 + Math.random() * 0.9; if (Math.random() < 0.4) B.pulseT = 0.32; }
    }
    const S = STANCES[seated ? 'hang' : B.stance] || STANCES.hang, flip = B.side < 0;
    if (!L) L = seated ? null : S[flip ? 1 : 0];
    if (!R) R = seated ? null : S[flip ? 0 : 1];
    const breathe = Math.sin(t * 1.55 + B.seed) * 0.012;
    if (L) { rig.shoulderL.rotation.set(L[0] + breathe, 0, L[1]); rig.elbowL.rotation.x = L[2]; }
    if (R) { rig.shoulderR.rotation.set(R[0] + breathe, 0, -R[1]); rig.elbowR.rotation.x = R[2]; }
    if (speaking) { rig.torso.rotation.x += 0.02; rig.torso.rotation.y += Math.sin(t * 0.8 + B.seed) * 0.05; }
    return nod;
}

/** The arms and trunk follow the pose just set through springs: `quick` rad/s (a walk needs ~18, a gesture ~10). */
export function settle(rig, B, dt, quick = 11) {
    const s = B.s, J = [rig.shoulderL.rotation, rig.elbowL.rotation, rig.shoulderR.rotation, rig.elbowR.rotation, rig.torso.rotation];
    if (B.fresh) {
        B.fresh = false;
        let i = 0;
        for (const [j, r] of J.entries()) for (const a of j === 1 || j === 3 ? ['x'] : ['x', 'y', 'z']) { s[i] = r[a]; s[i + 1] = 0; i += 2; }
        return;
    }
    // (order: left shoulder x y z, elbow | right shoulder, elbow | torso: two numbers each)
    const [a, b, c, d, e] = J;
    a.set(spring(s, 0, a.x, quick, 0.8, dt), spring(s, 2, a.y, quick, 1, dt), spring(s, 4, a.z, quick, 0.85, dt));
    b.x = Math.min(0, spring(s, 6, b.x, quick * 1.1, 0.75, dt));
    c.set(spring(s, 8, c.x, quick, 0.8, dt), spring(s, 10, c.y, quick, 1, dt), spring(s, 12, c.z, quick, 0.85, dt));
    d.x = Math.min(0, spring(s, 14, d.x, quick * 1.1, 0.75, dt));
    e.set(spring(s, 16, e.x, quick, 0.9, dt), spring(s, 18, e.y, quick, 0.9, dt), spring(s, 20, e.z, quick, 0.9, dt));
}

const LEGS = ['legL', 'legR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
/** All of a body following its pose through springs: for poses worked out from scratch each step (bars.js). */
export function settleAll(rig, B, dt, quick = 12) {
    const fresh = B.fresh, L = B.legs || (B.legs = new Float32Array(26)), body = rig.body;
    settle(rig, B, dt, quick);
    if (fresh) {
        LEGS.forEach((k, i) => { const r = rig[k].rotation; L[i * 4] = r.x; L[i * 4 + 2] = r.z; L[i * 4 + 1] = L[i * 4 + 3] = 0; });
        L[24] = body.position.y; L[25] = 0;
        B.h.set([rig.neck.rotation.y, 0, rig.neck.rotation.x, 0, rig.neck.rotation.z, 0]);
        return;
    }
    for (let i = 0; i < 6; i++) { const r = rig[LEGS[i]].rotation; r.x = spring(L, i * 4, r.x, quick, 1, dt); r.z = spring(L, i * 4 + 2, r.z, quick, 1, dt); }
    body.position.y = spring(L, 24, body.position.y, quick, 1, dt);
    const n = rig.neck.rotation;
    spring(B.h, 0, n.y, 9, 0.9, dt); spring(B.h, 2, n.x, 11, 0.8, dt); spring(B.h, 4, n.z, 7, 1, dt);
    n.set(B.h[2], B.h[0], B.h[4]);
}

/** Where they're looking when nothing has their eye: { yaw, pitch }, mostly ahead, now and then a glance held a moment. */
export function lookAbout(B, dt, wide = 0.8) {
    if ((B.glanceT -= dt) <= 0) {
        if (B.glance || Math.random() < 0.35) { B.glance = 0; B.glanceP = Math.random() < 0.25 ? 0.14 : 0; B.glanceT = 1.4 + Math.random() * 4.5; }
        else { B.glance = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.7) * wide; B.glanceP = (Math.random() - 0.6) * 0.2; B.glanceT = 0.6 + Math.random() * 1.6; }
    }
    return B;
}

/** The head goes to (yaw, pitch, roll) quickly and settles. @returns B.h: [yaw, , pitch, , roll, ] */
export function head(B, yaw, pitch, roll, dt) {
    spring(B.h, 0, yaw, 9, 0.9, dt);
    spring(B.h, 2, pitch, 11, 0.8, dt);
    spring(B.h, 4, roll, 7, 1, dt);
    return B.h;
}

/** Looking about for something with only a clock to go by: steps from one place to the next, held; -1..1, 0 a third of the time. */
export function glanceAt(t, seed = 0, every = 2.2) {
    const x = t / every + seed, n = Math.floor(x), at = (i) => { const h = hash(i, seed); return h < 0.35 ? 0 : (h - 0.675) / 0.325; };
    return mix(at(n - 1), at(n), step(0, 0.14, x - n));
}
