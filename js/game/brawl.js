/**
 * js/game/brawl.js
 *
 * The player's side of a fight with bare hands (out of view until they're used) (game.html wires it to input, the viewmodel and pedestrians.js):
 *   - PUNCH_MOVES: the slap, the two-handed shove, the jab, cross, hook and uppercut, and the stomp. Each move
 *     winds up, strikes and recovers; the blow lands partway through the strike.
 *   - Brawler: picks the next move (a fresh click slaps, the next shoves, clicking on throws punches: jab, cross,
 *     hook, uppercut, with some variety; holding someone it's jab, hook from the free hand), buffers a click made during the
 *     recovery, steps the move, and poses the two hands (hanging at your sides, swinging with the stride, trailing
 *     the mouse) and the stomping leg, plus a camera kick.
 *   - The swing: there's no charging. Weight goes into a blow the way it does for real: flick the mouse the way
 *     a slap or a hook travels (as you click, or while it winds up) and it whips out sooner and lands harder; walk
 *     or run into a blow and your momentum goes into it too. `act.power` (0..1) says how much.
 *   - findWallAhead: the nearest solid wall along a direction (spatial grid static boxes), for pinning
 *     someone against it.
 *
 * Hand poses are absolute [x, y, z, rx, ry, rz] for each hand's group in the hands viewmodel's own space (built
 * with the lead hand on +X; game.html mirrors the whole viewmodel for left-handed Kaj, so the lead is his left).
 * The group's origin is the wrist; in the hand's own frame the palm faces -Y, the fingers -Z. Poses below are
 * written for a hand on +X and mirrored for the other one (`mirror`). The grips (holding someone) keep the old
 * fist-frame poses: those hands are flagged `legacy` and game.html turns the arm inside the group to match.
 */

export const PUNCH_MOVES = {
    //            hand    windup strike recover  damage   reach  knockdown  hit (fraction of the strike)
    slap: { hand: 'lead', w: 0.17, s: 0.10, r: 0.32, dmg: [9, 14], reach: 1.75, knock: 0.03, at: 0.5 },
    shove: { hand: 'both', w: 0.12, s: 0.11, r: 0.30, dmg: [2, 4], reach: 1.6, knock: 0.07, at: 0.55 },
    jab: { hand: 'lead', w: 0.06, s: 0.08, r: 0.16, dmg: [13, 17], reach: 1.8, knock: 0.02, at: 0.7 },
    cross: { hand: 'rear', w: 0.10, s: 0.09, r: 0.20, dmg: [21, 27], reach: 1.75, knock: 0.07, at: 0.7 },
    hook: { hand: 'lead', w: 0.14, s: 0.11, r: 0.24, dmg: [25, 31], reach: 1.6, knock: 0.18, at: 0.6 },
    uppercut: { hand: 'rear', w: 0.16, s: 0.11, r: 0.26, dmg: [29, 37], reach: 1.55, knock: 0.3, at: 0.65 },
    stomp: { hand: 'leg', w: 0.22, s: 0.10, r: 0.30, dmg: [26, 34], reach: 1.6, knock: 0, at: 0.6 },
    // (thrown and timed by kick.js; here for what it does)
    kick: { hand: 'leg', w: 0.17, s: 0.085, r: 0.36, dmg: [22, 30], reach: 1.95, knock: 0.45, at: 0.85 }
};

/** Mouse travel (pixels) the way a slap or hook goes for a full-weight swing; how quickly a flick before the click fades. */
export const SWING_FULL = 240, FLICK_TAU = 0.12;
/** Walking pace into the blow (m/s) that alone gives a full-weight one. */
export const MOMENTUM_FULL = 7;
const COMBO_WINDOW = 0.8;   // seconds after a move ends that a click still goes on with the punches
const COMBO = ['jab', 'cross', 'hook', 'uppercut'];

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** How much weight is behind a blow (0..1): mouse swing in a slap's or hook's direction (px) and forward speed (m/s). */
export function swingPower(swingPx = 0, momentum = 0) {
    return clamp01(Math.max(0, swingPx) / SWING_FULL + Math.max(0, momentum) / MOMENTUM_FULL);
}

/** A landed move's damage (r in [0, 1) picks within its range). */
export function blowDamage(M, act, r = Math.random()) {
    const p = act.power || 0;
    const base = M.dmg[0] + r * (M.dmg[1] - M.dmg[0]);
    const weight = act.move === 'shove' ? 1 + 0.5 * p : act.move === 'stomp' ? 1 : 1 + 1.3 * p;
    return base * (act.pinned ? 1.25 : 1) * weight;
}

/** A landed move's chance to put them on the ground: a full swing can drop someone, and shove after shove they lose their feet. */
export function blowKnock(M, act) {
    const p = act.power || 0;
    if (act.move === 'shove') return Math.min(0.85, M.knock + 0.12 * Math.max(0, (act.chain || 1) - 1) + 0.5 * p);
    if (act.move === 'stomp') return 0;
    if (act.move === 'kick') return Math.min(0.95, M.knock + 0.5 * p);
    return Math.min(0.7, M.knock + 0.35 * p * p);
}

/**
 * The next move after `prev` (null = fresh), `sinceEnd` seconds after it finished. A fresh click slaps, the next
 * one shoves them; clicking on, the punches: jab, cross, hook, uppercut round again (now and then a double jab, or
 * the cross straight into the uppercut). With one hand holding someone (`rearBusy`) it's jab, hook, jab...
 * `rand` in [0, 1).
 */
export function comboNext(prev, sinceEnd, opts = {}, rand = Math.random()) {
    const going = prev && prev !== 'stomp' && prev !== 'kick' && sinceEnd <= COMBO_WINDOW;
    if (opts.rearBusy) return going && prev === 'jab' ? 'hook' : 'jab';
    if (!going) return 'slap';
    if (prev === 'slap') return 'shove';
    if (prev === 'jab' && rand < 0.2) return 'jab';
    if (prev === 'cross' && rand < 0.2) return 'uppercut';
    return COMBO[(COMBO.indexOf(prev) + 1) % COMBO.length];   // (after the shove: -1 + 1, the jab)
}

// ---- poses (for a hand on +X; [x, y, z, rx, ry, rz], origin at the wrist)
/**
 * A pose from where the wrist is, which way the fingers point and which way the palm faces (+X hand; the forearm runs
 * straight back from the fingers, so aim them away from the elbow). Euler XYZ, as three.js reads it.
 */
export function aim(pos, fingers, palm) {
    const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const Z = norm(fingers.map((v) => -v));                       // local +Z: the forearm
    const pd = palm[0] * Z[0] + palm[1] * Z[1] + palm[2] * Z[2];
    const Y = norm([-(palm[0] - pd * Z[0]), -(palm[1] - pd * Z[1]), -(palm[2] - pd * Z[2])]);   // local +Y: the back of the hand
    const X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
    // rotation matrix columns X, Y, Z -> Euler XYZ
    const ry = Math.asin(Math.max(-1, Math.min(1, Z[0])));
    let rx, rz;
    if (Math.abs(Z[0]) < 0.9999999) { rx = Math.atan2(-Z[1], Z[2]); rz = Math.atan2(-Y[0], X[0]); } else { rx = Math.atan2(Y[2], Y[1]); rz = 0; }
    return [pos[0], pos[1], pos[2], rx, ry, rz];
}
// Hanging loose at your side (where moves start from and go back to); idle hands sit LOWERED (m) below that,
// out of view, so they only come up into it to hit, shove, cover up or hold someone
export const REST = [0.25, -0.245, -0.25, 0.3, 0.12, -1.2];
export const LOWERED = 0.32;
// Right mouse: both hands up in front of the face, palms out
const BLOCK = [0.1, -0.1, -0.2, 1.4, -0.2, 0.25];
// The slap (the lead hand travels to -X, palm first): cocked up beside the head with the back of the hand to you,
// across in front of you at face height, and on through past the middle; the forearm always runs back towards the
// shoulder, low and out to the side
const SLAP = {
    W: aim([0.3, -0.01, -0.3], [-0.1, 0.85, -0.5], [-0.5, 0, -0.85]),
    H: aim([0.03, -0.05, -0.44], [-0.35, 0.7, -0.6], [-0.6, -0.1, -0.8]),
    F: aim([-0.2, -0.16, -0.36], [-0.75, 0.25, -0.6], [-0.3, -0.8, -0.5])
};
/**
 * Keys that blend into each other one angle at a time: each written with the Euler angles (of the two that give the
 * same turn, and give or take a full turn) nearest the one before it, starting from REST, so no blend spins the hand.
 */
function chain(keys) {
    const wrap = (v, r) => v + 2 * Math.PI * Math.round((r - v) / (2 * Math.PI));
    let ref = REST;
    const out = {};
    for (const k of ['W', 'H', 'F']) {
        const p = keys[k];
        const alt = [p[3] + Math.PI, Math.PI - p[4], p[5] + Math.PI];
        const best = [[p[3], p[4], p[5]], alt].map((e) => e.map((v, i) => wrap(v, ref[3 + i])))
            .sort((a, b) => a.reduce((t, v, i) => t + Math.abs(v - ref[3 + i]), 0) - b.reduce((t, v, i) => t + Math.abs(v - ref[3 + i]), 0))[0];
        out[k] = ref = [p[0], p[1], p[2], ...best];
    }
    return out;
}
// The punches (a fist: its knuckles where the fingers would point). W: drawn back by the cheek; H: where it lands;
// F: carried on through. Written for the lead hand (+X); the rear hand's are mirrored. A straight punch's forearm
// runs back towards the shoulder, low and out to the side (SHOULDER), so the arm comes in from the corner of the view
// rather than filling the middle of it.
const SHOULDER = [0.24, -0.42, 0.08];
const fist = (pos, palm) => aim(pos, pos.map((v, i) => v - SHOULDER[i]), palm);
// The jab: straight out from the cheek, the fist turning palm down as it goes
const JAB = {
    W: fist([0.16, -0.15, -0.36], [-0.6, -0.5, 0]),
    H: fist([0.05, -0.07, -0.6], [0, -1, 0.2]),
    F: fist([0.04, -0.07, -0.64], [0, -1, 0.2])
};
// The cross: from further back, across to the middle, the shoulder turned into it
const CROSS = {
    W: fist([0.15, -0.18, -0.3], [-0.6, -0.6, 0]),
    H: fist([-0.01, -0.06, -0.64], [0, -1, 0.2]),
    F: fist([-0.05, -0.07, -0.67], [0, -1, 0.2])
};
// The hook: out wide, then round in front of you level with the face, knuckles leading across
const HOOK = {
    W: fist([0.3, -0.1, -0.36], [-1, -0.2, 0]),
    H: aim([0.02, -0.05, -0.5], [-1, 0.05, -0.35], [0, -1, 0]),
    F: aim([-0.16, -0.07, -0.43], [-1, 0, 0.1], [0, -1, 0])
};
// The uppercut: dropped low, then driven up under the chin, the palm to you and turned in
const UPPERCUT = {
    W: aim([0.12, -0.3, -0.28], [-0.1, 0.5, -1], [-0.7, 0.1, 0.7]),
    H: aim([0.03, 0.0, -0.5], [-0.1, 1, -0.3], [-0.7, 0.1, 0.7]),
    F: aim([0.03, 0.06, -0.47], [-0.1, 1, -0.1], [-0.7, 0.05, 0.7])
};
const PUNCH_KEYS = { jab: chain(JAB), cross: chain(CROSS), hook: chain(HOOK), uppercut: chain(UPPERCUT) };
// The shove (each hand): pulled in to the chest with the palms out, then both arms driven out straight
const SHOVE = {
    W: [0.15, -0.2, -0.27, 1.45, 0.1, 0.12],
    H: [0.14, -0.09, -0.47, 1.3, 0.04, 0.1],
    F: [0.14, -0.1, -0.51, 1.25, 0.04, 0.1]
};
// The old guard the grips were posed against (built-space, not mirrored), and what each grip does with it
const OLD_LEAD = [0.16, -0.15, -0.40, 0.25, 0, -0.2], OLD_REAR = [-0.15, -0.16, -0.33, 0.25, 0, 0.2];
const GRIPS = {
    pin: { rear: [0.1, -0.04, -0.15, 0.45, 0, -0.3] },        // a hand in their collar against the wall, arm angled down and away
    neck: { rear: [0.13, 0.1, -0.34, -0.25, 0, -0.15] },      // arm out straight, round their throat
    drag: { rear: [-0.12, -0.2, 0.18, 0.9, 0, 0] },
    mount: { rear: [0.07, -0.08, -0.06, 0.6, 0, -0.15] },     // on top of them: one hand keeps hold of the collar
    reach: { lead: [-0.03, 0.07, -0.22, -0.45, 0, 0.35], rear: [0.03, 0.07, -0.22, -0.45, 0, -0.35] },   // diving at them
    collar: { lead: [-0.08, -0.07, -0.14, 0.55, 0, 0.15], rear: [0.08, -0.07, -0.07, 0.55, 0, -0.15] }   // riding them down
};

/** A +X pose for the hand on side s (1 or -1). */
export function mirror(p, s) {
    return s > 0 ? p.slice() : [-p[0], p[1], p[2], p[3], -p[4], -p[5]];
}
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const ease = (t) => t * t * (3 - 2 * t);
const easeOut = (t) => 1 - (1 - t) * (1 - t);

export class Brawler {
    constructor() {
        this.act = null;          // { move, hand, sx, t, dur, hitAt, hit, speed, swing, power, chain, ... }
        this.last = null;         // last move name
        this.sinceEnd = 99;
        this.queued = null;       // a click made during the recovery: { opts }
        this.time = 0;
        this.kick = [0, 0, 0];    // camera kick (decays)
        this._kickVel = [0, 0, 0];
        this.lagX = 0;            // hands trail the mouse
        this.lagY = 0;
        this.flick = 0;           // recent sideways mouse travel (px), fading over FLICK_TAU
        this.shoves = 0;          // shoves in a row (each one makes the next likelier to put them down)
        this.rand = Math.random;  // (tests pin it)
        this.hitStop = 0;         // seconds the swing hangs at the moment of contact
        this.lunge = 0;           // metres to step in (game.html takes it with takeLunge)
        // The hands follow their poses on springs (a touch under-damped): they whip past and settle
        this._sp = new Float32Array(14);
        this._sv = new Float32Array(14);
        this._spInit = false;
    }

    /** Knocks the head round on its springs [yaw, pitch, roll] (kick.js). */
    jolt(j) { for (let i = 0; i < 3; i++) this._kickVel[i] += j[i]; }

    /** Distance to step forward into the blow since last asked. */
    takeLunge() {
        const l = this.lunge;
        this.lunge = 0;
        return l;
    }

    /** Called when a swing finds nothing: it over-swings and takes longer to pull back. */
    whiff() {
        const a = this.act;
        if (!a || a.whiff || a.move === 'stomp') return;
        a.whiff = true;
        a.dur += (PUNCH_MOVES[a.move].r * 0.45) / a.speed;
    }

    get busy() {
        return !!this.act;
    }

    /** Which way (mouse x sign) a move travels on screen: a slap or a hook goes across (the lead hand's to the right). */
    static swingDir(move, sx) {
        return move === 'slap' || move === 'hook' ? sx : 0;
    }

    /** Weight behind the move so far (0..1). */
    get power() {
        const a = this.act;
        return a ? (a.hit ? a.power : swingPower(a.swing, a.momentum)) : 0;
    }

    /** Mouse movement this frame (pixels): the hands' lag, and the swing of a slap or a hook. */
    look(dx, dy) {
        this.lagX = Math.max(-1, Math.min(1, this.lagX + dx * 0.004));
        this.lagY = Math.max(-1, Math.min(1, this.lagY + dy * 0.004));
        this.flick += dx;
        const a = this.act;
        if (a && !a.hit && a.mdir) a.swing += dx * a.mdir;
    }

    /**
     * A click. opts: { stomp: bool (a downed person at your feet), pinned: bool (faster, harder),
     * rearBusy: bool (one hand holds someone: everything comes from the lead), momentum: m/s you're moving
     * towards where you're looking }. Returns the move started, 'queued', or null.
     */
    request(opts = {}) {
        if (this.act) {
            const a = this.act;
            // Late in the swing a click is remembered and thrown as soon as this one finishes
            if (a.t > a.hitAt) {
                this.queued = opts;
                return 'queued';
            }
            return null;
        }
        return this._start(opts);
    }

    _start(opts) {
        const name = opts.stomp ? 'stomp' : comboNext(this.last, this.sinceEnd, opts, this.rand());
        const M = PUNCH_MOVES[name];
        const hand = M.hand === 'rear' && opts.rearBusy ? 'lead' : M.hand;
        const sx = hand === 'rear' ? -1 : 1;
        // No two alike: a little higher or lower, a different angle, quicker or lazier
        const r = this.rand;
        const vary = { dx: (r() - 0.5) * 0.03, dy: (r() - 0.5) * 0.05, rz: (r() - 0.5) * 0.3, sp: 0.9 + r() * 0.2 };
        const speed = (opts.pinned ? 1.25 : 1) * (name === 'stomp' ? 1 : vary.sp);
        const mdir = Brawler.swingDir(name, sx);
        this.shoves = name === 'shove' ? this.shoves + 1 : 0;
        this.act = {
            move: name, hand, sx, t: 0, speed, dur: (M.w + M.s + M.r) / speed, vary,
            hitAt: (M.w + M.s * M.at) / speed, hit: false, pinned: !!opts.pinned, opts, stepped: false,
            mdir,
            // a flick already under way as you click counts (most of it)
            swing: mdir ? Math.max(0, this.flick * mdir) * 0.7 : 0,
            momentum: name === 'stomp' ? 0 : Math.max(0, opts.momentum || 0),
            power: 0,
            chain: name === 'shove' ? this.shoves : 0
        };
        // Anticipation: the head turns away a touch as the hand draws back (and sinks a little for a shove)
        if (mdir) this._kickVel[0] += mdir * 0.12;
        else if (name === 'shove') this._kickVel[1] += 0.12;
        this.last = name;
        return name;
    }

    /** Steps time; returns the move whose blow lands this frame (or null). */
    update(dt) {
        this.time += dt;
        this.lagX *= Math.exp(-dt * 7);
        this.lagY *= Math.exp(-dt * 7);
        this.flick *= Math.exp(-dt / FLICK_TAU);
        // camera kick: a stiff spring back to rest
        for (let i = 0; i < 3; i++) {
            this._kickVel[i] += (-160 * this.kick[i] - 18 * this._kickVel[i]) * Math.min(dt, 1 / 30);
            this.kick[i] += this._kickVel[i] * Math.min(dt, 1 / 30);
        }
        let landed = null;
        const a = this.act;
        if (!a) {
            this.sinceEnd += dt;
            if (this.sinceEnd > COMBO_WINDOW) this.shoves = 0;
            return null;
        }
        const M = PUNCH_MOVES[a.move];
        // Hit-stop: the swing hangs for a beat when it lands
        let adt = dt;
        if (this.hitStop > 0) {
            this.hitStop -= dt;
            adt = dt * 0.1;
        }
        // Put your weight into it and the wind-up is over sooner: the hand is already on its way
        if (!a.hit && a.t * a.speed < M.w) adt *= 1 + 1.3 * this.power;
        a.t += adt;
        // Weight goes in as the strike starts: a half step in (not while holding someone)
        if (!a.stepped && a.t * a.speed >= M.w) {
            a.stepped = true;
            const p = this.power;
            const step = a.move === 'shove' ? 0.22 + 0.15 * p : a.move === 'stomp' ? 0 : 0.05 + 0.12 * p;
            if (!a.opts.rearBusy) this.lunge += step;
        }
        if (!a.hit && a.t >= a.hitAt) {
            a.power = swingPower(a.swing, a.momentum);
            a.hit = true;
            landed = a;
            const k = 0.6 + 0.8 * a.power;
            if (a.mdir) {
                // the head goes with the swing, rolling into it
                this._kickVel[0] -= a.mdir * 0.75 * k;
                this._kickVel[2] += a.mdir * 0.55 * k;
                this._kickVel[1] += 0.08;
            } else if (a.move === 'shove') {
                this._kickVel[1] -= 0.35 * k;
            } else if (a.move === 'stomp') {
                this._kickVel[1] -= 0.9;
            } else {
                // a straight punch or an uppercut: a small nod into it, rolling with the hand
                this._kickVel[1] += (a.move === 'uppercut' ? 0.3 : -0.15) * k;
                this._kickVel[2] += a.sx * 0.2 * k;
            }
        }
        if (a.t >= a.dur) {
            this.act = null;
            this.sinceEnd = 0;
            if (this.queued) {
                const q = this.queued;
                this.queued = null;
                this._start(q);
            }
        }
        return landed;
    }

    /** The moment the blow connects: the swing hangs (longer for a heavier one) and the head takes the jolt. */
    impact(strength = 1) {
        const a = this.act;
        if (a && a.mdir) this._kickVel[0] += a.mdir * 0.25 * strength;   // the face stops the hand: a jolt back
        else this._kickVel[1] -= 0.25 * strength;
        this.hitStop = Math.max(this.hitStop, 0.045 + 0.03 * strength);
    }

    /** Where in the move: { seg: 'wind'|'strike'|'follow'|'back', u: 0..1 }. */
    _seg(a) {
        const M = PUNCH_MOVES[a.move];
        const t = a.t * a.speed, tHit = M.w + M.s * M.at;
        if (t < M.w) return { seg: 'wind', u: t / M.w };
        if (t < tHit) return { seg: 'strike', u: (t - M.w) / (tHit - M.w) };
        if (t < M.w + M.s) return { seg: 'follow', u: (t - tHit) / (M.w + M.s - tHit) };
        // (a whiff's recovery is stretched: whiff() lengthened dur)
        return { seg: 'back', u: Math.min(1, (a.t - (M.w + M.s) / a.speed) / (a.dur - (M.w + M.s) / a.speed)) };
    }

    /** A move's pose for the hand on +X (rest = where it comes from and goes back to). Returns { p, shape }. */
    _movePose(a, keys, rest, shapeHit) {
        const { seg, u } = this._seg(a);
        const pw = this.power;
        // more weight: drawn back further, carried on further through
        const W = mix(rest, keys.W, 1 + 0.3 * pw);
        const F = mix(keys.H, keys.F, 1 + 0.35 * pw + (a.whiff ? 0.45 : 0));
        if (seg === 'wind') return { p: mix(rest, W, ease(u)), shape: ['relaxed', shapeHit, ease(u)] };
        if (seg === 'strike') {
            // speeding up all the way in: fastest as it lands; the hand swings out in an arc rather than a line
            const p = mix(W, keys.H, u * u);
            p[2] -= 0.06 * Math.sin(Math.PI * u) * (a.mdir ? 1 : 0.3);
            p[1] += 0.02 * Math.sin(Math.PI * u);
            return { p, shape: [shapeHit, shapeHit, 1] };
        }
        if (seg === 'follow') return { p: mix(keys.H, F, easeOut(u)), shape: [shapeHit, shapeHit, 1] };
        const p = mix(F, rest, ease(u));
        if (a.whiff) p[1] -= 0.05 * Math.sin(Math.PI * u);   // a miss drags the arm down after it
        return { p, shape: [shapeHit, 'relaxed', ease(u)] };
    }

    /**
     * Pose of both hands and the leg. state: { moving (0..1), walkPhase, blocking (0..1), dt,
     * grip ('none'|'drag'|'pin'|'neck'|'reach'|'collar'|'mount') }.
     * Returns { lead, rear: [x,y,z,rx,ry,rz] (absolute), twist, leg: null | { y, z, rx },
     *   shape: { lead, rear: [poseA, poseB, k] (vmArms HAND_POSES names) }, legacy: { lead, rear } (fist frame) }.
     */
    pose(state = {}) {
        const t = this.time;
        const mv = state.moving || 0, b = state.blocking || 0;
        const hand = (s, phase) => {
            let p = mirror(REST, s);
            // breathing, a slow loose sway
            p[1] += Math.sin(t * 1.6 + phase) * 0.004;
            p[0] += Math.sin(t * 0.9 + phase) * 0.003 * s;
            // walking: the arms swing with the stride, opposite to each other
            if (mv > 0) {
                const ph = (state.walkPhase || 0) + (s > 0 ? 0 : Math.PI);
                p[2] += Math.sin(ph) * 0.05 * mv;
                p[1] += Math.abs(Math.cos(ph)) * 0.012 * mv;
                p[3] += Math.sin(ph) * 0.25 * mv;
            }
            // trailing the mouse
            p[0] += -this.lagX * 0.03;
            p[1] += this.lagY * 0.02;
            p[4] += this.lagX * 0.1;
            // down out of sight while they've nothing to do
            p[1] -= LOWERED * (1 - b);
            p[2] += 0.06 * (1 - b);
            if (b > 0) p = mix(p, mirror(BLOCK, s), b);
            return p;
        };
        let lead = hand(1, 0), rear = hand(-1, 2.2);
        const shape = { lead: ['relaxed', 'open', b], rear: ['relaxed', 'open', b] };
        let twist = Math.sin(t * 1.1) * 0.01;
        let leg = null;
        const a = this.act;
        if (a && a.move === 'stomp') {
            const { seg, u } = this._seg(a);
            const wind = seg === 'wind' ? ease(u) : seg === 'strike' ? 1 - u : 0;
            const hit = seg === 'strike' ? u : seg === 'follow' ? 1 : seg === 'back' ? 1 - ease(u) : 0;
            // the leg rises into view, then drives down and away into the ground; the arms come out for balance
            leg = { y: -0.95 + wind * 0.68 + hit * 0.45, z: -0.3 - wind * 0.2 - hit * 0.65, rx: 0.15 * wind - 0.2 * hit };
            const k = Math.max(wind, hit);
            lead = mix(lead, [lead[0] + 0.05, lead[1] + 0.07, lead[2] - 0.03, lead[3] + 0.4, lead[4], lead[5]], k);
            rear = mix(rear, [rear[0] - 0.05, rear[1] + 0.07, rear[2] - 0.03, rear[3] + 0.4, rear[4], rear[5]], k);
        } else if (a && a.move === 'shove') {
            for (const s of [1, -1]) {
                const r = this._movePose(a, SHOVE, REST, 'push');
                const p = mirror(r.p, s);
                if (s > 0) { lead = p; shape.lead = r.shape; } else { rear = p; shape.rear = r.shape; }
            }
        } else if (a) {
            const r = a.move === 'slap' ? this._movePose(a, SLAP, REST, 'flat') : this._movePose(a, PUNCH_KEYS[a.move], REST, 'fist');
            const p = mirror(r.p, a.sx);
            const v = a.vary;
            const { seg, u } = this._seg(a);
            const live = seg === 'strike' ? u : seg === 'follow' ? 1 : seg === 'back' ? 1 - u : 0;
            p[0] += v.dx * live;
            p[1] += v.dy * live;
            p[5] += v.rz * live;
            if (a.sx > 0) { lead = p; shape.lead = r.shape; } else { rear = p; shape.rear = r.shape; }
            // the shoulders turn away as it winds up and whip round into it (more with weight behind it)
            const wind = seg === 'wind' ? ease(u) : seg === 'strike' ? 1 - u * u : 0;
            const into = seg === 'strike' ? u * u : seg === 'follow' ? 1 : seg === 'back' ? 1 - ease(u) : 0;
            const tw = (0.1 + 0.12 * this.power) * (a.whiff ? 1.4 : 1);
            twist += tw * a.sx * (into - wind * 0.6);
            // the other hand drops back out of the way
            const o = a.sx > 0 ? rear : lead;
            o[1] -= 0.03 * Math.max(wind, into);
            o[2] += 0.04 * Math.max(wind, into);
        }
        // Holding someone: those hands go to the old fist-frame grip poses
        const legacy = { lead: false, rear: false };
        const g = GRIPS[state.grip];
        if (g) {
            const hold = state.grip === 'reach' ? 'grab' : 'hold';
            if (g.rear) {
                rear = OLD_REAR.map((v, i) => v + g.rear[i]);
                legacy.rear = true;
                shape.rear = [hold, hold, 1];
            }
            if (g.lead) {
                lead = OLD_LEAD.map((v, i) => v + g.lead[i]);
                legacy.lead = true;
                shape.lead = [hold, hold, 1];
            }
        }
        const out = this._spring({ lead, rear, twist, leg }, state.dt || 1 / 60);
        out.shape = shape;
        out.legacy = legacy;
        return out;
    }

    /** Hands chase their target pose on stiff, slightly bouncy springs. */
    _spring(P, dt) {
        const tgt = [...P.lead, ...P.rear, P.twist, 0];
        const x = this._sp, v = this._sv;
        if (!this._spInit) {
            x.set(tgt);
            this._spInit = true;
        }
        const k = 1300, c = 40;   // about 5.7 Hz, damping ratio 0.55
        const n = Math.max(1, Math.ceil(Math.min(dt, 0.1) / (1 / 240)));
        const h = Math.min(dt, 0.1) / n;
        for (let s = 0; s < n; s++) {
            for (let i = 0; i < 13; i++) {
                v[i] += (k * (tgt[i] - x[i]) - c * v[i]) * h;
                x[i] += v[i] * h;
            }
        }
        return { lead: Array.from(x.subarray(0, 6)), rear: Array.from(x.subarray(6, 12)), twist: x[12], leg: P.leg };
    }
}

/**
 * The nearest solid wall from (x, z) along (fx, fz) within maxDist, at chest height y.
 * grid: SpatialGrid (static boxes). Returns { x, z, nx, nz, dist } (contact point on the wall face and
 * its outward normal) or null.
 */
export function findWallAhead(grid, x, z, fx, fz, y, maxDist = 2.5, out = []) {
    if (!grid) return null;
    const len = Math.hypot(fx, fz) || 1;
    fx /= len;
    fz /= len;
    grid.queryRadius(x + fx * maxDist * 0.5, z + fz * maxDist * 0.5, maxDist * 0.5 + 1, out, 'STATIC');
    let best = null;
    for (const it of out) {
        if (!it || it.minX === undefined) continue;
        const b = it.box;
        if (b && b.min && b.max && (b.max.y < y + 0.4 || b.min.y > y + 1.2)) continue; // a kerb, or overhead
        if (b && b.max && b.max.y - Math.max(b.min.y, y) < 1.0) continue;               // too low to pin someone to
        // Slab test of the ray against the box in XZ
        let t0 = 0, t1 = maxDist, nx = 0, nz = 0;
        let ok = true;
        for (const [o, d, lo, hi, ax] of [[x, fx, it.minX, it.maxX, 'x'], [z, fz, it.minZ, it.maxZ, 'z']]) {
            if (Math.abs(d) < 1e-8) {
                if (o < lo || o > hi) { ok = false; break; }
                continue;
            }
            let ta = (lo - o) / d, tb = (hi - o) / d;
            let n = -1;
            if (ta > tb) { const tt = ta; ta = tb; tb = tt; n = 1; }
            if (ta > t0) {
                t0 = ta;
                if (ax === 'x') { nx = n; nz = 0; } else { nz = n; nx = 0; }
            }
            if (tb < t1) t1 = tb;
            if (t0 > t1) { ok = false; break; }
        }
        if (!ok || (nx === 0 && nz === 0)) continue;   // starting inside a box: no face to hit
        if (!best || t0 < best.dist) best = { x: x + fx * t0, z: z + fz * t0, nx, nz, dist: t0 };
    }
    return best;
}
