/**
 * js/game/steeringHands.js
 *
 * Where the driver's hands are on the steering wheel, frame by frame: carInterior.js puts the hand meshes there
 * and bends the arms to them. No three.js; angles only, so it's unit tested (test/unit/steeringHands.test.js).
 *
 * Angles (`phi`) are round the wheel's face from 12 o'clock, positive towards the driver's left
 * (10 o'clock = +1, 2 o'clock = -1), the same way as the wheel's own rotation (left turn = positive).
 *
 * What the hands do, as a driver does:
 *   - hold: a hand rides the rim (its grip is fixed to the wheel) while the wheel turns
 *   - hand over hand: a hand runs out of reach (its wrist / arm can't follow the rim any further) and, if the other
 *     hand is holding, lets go, crosses over the other arm and takes a fresh grip further round towards the top
 *     on the far side, ready to pull again; only one hand is ever off the wheel
 *   - feeding back: with the other hand already off, a hand at its limit lets the rim slide through it instead
 *   - unwinding: when the wheel spins back on its own faster than a hand would turn it, the hands loosen and
 *     the rim slides through them while they drift home
 *   - home: once the wheel's about straight and steady, a hand that's off its spot (9-and-3, a little high:
 *     HOME) shuffles back, one at a time
 *   - off: a hand that's busy (the gun, the horn, the screen, the belt) comes back to the nearest sensible grip
 *   - relaxed (from references/DrivingReference.mp4): driving along calmly (`calm`, the wheel about straight and
 *     still) for RELAX_AFTER, the hands' spots drop to about twenty to four (RELAX_HOME), hanging under the rim; after
 *     REST_AFTER the right hand leaves the wheel to rest on the thigh ('rest') and the left drives alone at its usual
 *     spot. Any steering, braking or speeding up brings the hands back up (calmTime starts again).
 */

export const HANDS = Object.freeze({
    HOME: 1.3,                  // rest at about twenty-five to three
    REACH_OUT: 2.35,            // furthest down its own side a hand follows the rim (rad from 12)
    REACH_OVER: 1.55,           // furthest round onto the far side (a hand that's crossed over)
    REGRIP: 0.55,               // a fresh grip, over the top on the far side
    MIN_GAP: 0.55,              // hands never grip closer than this
    MOVE_TIME: 0.16,            // s for a transfer, plus MOVE_PER_RAD per radian of travel
    MOVE_PER_RAD: 0.07,
    UNWIND_RATE: 2.6,           // rad/s: the wheel spinning back faster than this slides through the hands
    HOME_ANGLE: 0.35,           // the wheel within this of straight...
    HOME_STILL: 0.9,            // ...and turning slower than this (rad/s) sends the hands home
    HOME_AWAY: 0.45,            // a hand further than this from its spot goes home
    RELAX_HOME: 1.95,           // the relaxed spots, low on the wheel (about twenty to four)
    RELAX_AFTER: 2.5,           // s of calm driving before the hands relax...
    REST_AFTER: 7,              // ...and before the right hand comes off to rest on the thigh
    QUIET_ANGLE: 0.3,           // calm means the wheel within this of straight...
    QUIET_RATE: 0.5             // ...and turning slower than this (rad/s)
});

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const onWheel = (h) => h.mode !== 'off' && h.mode !== 'rest';
const ease = (t) => t * t * (3 - 2 * t);

function makeHand(side) {
    // side -1 = left hand (home at +HOME), +1 = right hand (home at -HOME)
    const home = -side * HANDS.HOME;
    return {
        side, home,
        mode: 'hold',      // 'hold' | 'move' | 'off' | 'rest' (on the thigh)
        offset: home,      // holding: phi = wheel + offset
        phi: home,         // where the hand is now
        lift: 0,           // 0..1 off the rim (moving)
        cross: 0,          // 0..1 crossing over the other arm (reaches across closer to the driver)
        open: 0,           // 0 gripping .. 1 open palm
        loose: 0,          // 0 firm .. 1 loose (the rim sliding through)
        from: home, to: home, t: 0, dur: 0, toWheel: false
    };
}

/** The range of phi a hand can hold on the rim: down its own side to REACH_OUT, round the far side to REACH_OVER. */
export function reachOf(hand) {
    // left hand (side -1): own side is +phi
    return hand.side < 0 ? [-HANDS.REACH_OVER, HANDS.REACH_OUT] : [-HANDS.REACH_OUT, HANDS.REACH_OVER];
}

export class SteeringHands {
    constructor() {
        this.left = makeHand(-1);
        this.right = makeHand(1);
        this.hands = [this.left, this.right];
        this._wheel = 0;
        this._wheelVel = 0;
        this.transfers = 0;        // hand-over-hand grips taken (tests, debugging)
        this.calmTime = 0;         // s of calm driving (relaxing the hands)
        this.relaxed = false;
    }

    _other(h) { return h === this.left ? this.right : this.left; }

    /** Starts a hand moving to absolute angle `to` (a grip on the rim when it gets there). */
    _move(h, to) {
        h.mode = 'move';
        h.from = h.phi;
        h.to = to;
        h.t = 0;
        h.dur = HANDS.MOVE_TIME + HANDS.MOVE_PER_RAD * Math.abs(to - h.phi);
        // to or from the far side of the wheel (the other hand's): it goes over the top of the other arm
        const far = (p) => Math.sign(p) === h.side && Math.abs(p) > 0.15;
        h.crossing = far(to) || far(h.from) ? 1 : 0;
    }

    /** A fresh grip for a hand that ran out of reach turning the wheel in direction `dir` (+1 left / CCW). */
    _regripAngle(h, dir) {
        const other = this._other(h);
        // over the top onto the side the wheel is coming from
        let to = -dir * HANDS.REGRIP;
        // not on top of the other hand
        if (onWheel(other) && Math.abs(other.phi - to) < HANDS.MIN_GAP) to = other.phi - dir * HANDS.MIN_GAP;
        const [lo, hi] = reachOf(h);
        return clamp(to, lo + 0.05, hi - 0.05);
    }

    /**
     * @param {number} dt
     * @param {number} wheel steering wheel angle (rad, left positive)
     * @param {boolean} leftFree the left hand can be on the wheel
     * @param {boolean} rightFree the right hand can be on the wheel
     * @param {boolean} calm driving along steadily (no hard braking or speeding up): the hands may relax
     */
    update(dt, wheel, leftFree = true, rightFree = true, calm = false) {
        if (!(dt > 0)) return this;
        const w = Number.isFinite(wheel) ? wheel : 0;
        const vel = (w - this._wheel) / dt;
        this._wheelVel += (vel - this._wheelVel) * Math.min(1, dt * 20);
        this._wheel = w;
        const wv = this._wheelVel;
        const dir = Math.sign(wv);
        // the wheel unwinding faster than a hand turns it (self-centring, a slide catching itself)
        const unwinding = Math.abs(wv) > HANDS.UNWIND_RATE && Math.sign(wv) !== Math.sign(w) && Math.abs(w) > 0.15;
        // calm driving relaxes the hands: low on the wheel, then the right one on the thigh
        const quiet = calm && Math.abs(w) < HANDS.QUIET_ANGLE && Math.abs(wv) < HANDS.QUIET_RATE;
        this.calmTime = quiet ? this.calmTime + dt : 0;
        this.relaxed = this.calmTime > HANDS.RELAX_AFTER;
        const restWanted = this.calmTime > HANDS.REST_AFTER && leftFree && rightFree;
        const resting = this.hands.some((h) => h.mode === 'rest');
        for (const h of this.hands) h.home = -h.side * (this.relaxed && !resting ? HANDS.RELAX_HOME : HANDS.HOME);
        if (restWanted && this.right.mode === 'hold' && this.left.mode === 'hold') {
            this.right.mode = 'rest';
            this.right.lift = this.right.open = this.right.cross = this.right.loose = 0;
        }

        for (const h of this.hands) {
            const free = h === this.left ? leftFree : rightFree;
            const other = this._other(h);
            if (!free) {
                h.mode = 'off';
                h.lift = h.open = h.cross = h.loose = 0;
                continue;
            }
            if (h.mode === 'rest') {
                if (restWanted) continue;
                h.mode = 'off';            // (back onto the wheel, below)
            }
            if (h.mode === 'off') {
                // back on the wheel: the nearest grip in reach that isn't on the other hand
                const [lo, hi] = reachOf(h);
                let to = clamp(h.home, lo, hi);
                if (onWheel(other) && Math.abs(other.phi - to) < HANDS.MIN_GAP) to = other.phi - other.side * HANDS.MIN_GAP;
                h.phi = to + h.side * 0.5;   // comes in from the hand's own side
                this._move(h, to);
            }

            if (h.mode === 'hold') {
                const [lo, hi] = reachOf(h);
                if (unwinding) {
                    // the rim slides through loose hands that stay where they are
                    h.loose = Math.min(1, h.loose + dt * 8);
                    h.offset = h.phi - w;
                } else {
                    h.loose = Math.max(0, h.loose - dt * 6);
                    let phi = w + h.offset;
                    if (phi > hi || phi < lo) {
                        const turning = phi > hi ? 1 : -1;
                        if (other.mode === 'hold' || !onWheel(other)) {
                            // hand over hand (or, alone on the wheel, a quick shuffle)
                            h.phi = clamp(phi, lo, hi);
                            this._move(h, this._regripAngle(h, turning));
                            this.transfers++;
                        } else {
                            // the other hand's off: feed the rim through this one
                            phi = clamp(phi, lo, hi);
                            h.offset = phi - w;
                            h.phi = phi;
                            h.loose = 0.6;
                        }
                    } else {
                        h.phi = phi;
                        // straight-ish and steady: back to the usual spot, one hand at a time
                        if (Math.abs(w) < HANDS.HOME_ANGLE && Math.abs(wv) < HANDS.HOME_STILL &&
                            Math.abs(h.phi - h.home) > HANDS.HOME_AWAY && (other.mode === 'hold' || other.mode === 'rest')) {
                            // home, or if the other hand's on it, the nearest clear spot on the way (they untangle in turns)
                            const to = [h.home, h.home * 0.5, 0, -h.home * 0.3].find((p) =>
                                (!onWheel(other) || Math.abs(p - other.phi) > HANDS.MIN_GAP) && Math.abs(p - h.phi) > 0.2);
                            if (to !== undefined) this._move(h, to);
                        }
                    }
                }
                if (h.mode === 'hold') { h.lift = 0; h.open = Math.max(0, h.open - dt * 10); h.cross = Math.max(0, h.cross - dt * 8); }
            }

            if (h.mode === 'move') {
                h.t = Math.min(1, h.t + dt / Math.max(0.05, h.dur));
                const e = ease(h.t);
                // (the hand goes for a spot in front of it, not a point on the turning rim)
                h.phi = h.from + (h.to - h.from) * e;
                const arc = Math.sin(Math.PI * h.t);
                h.lift = arc;
                h.open = Math.min(1, arc * 1.6);
                h.cross = h.crossing ? arc : 0;
                h.loose = 0;
                if (h.t >= 1) {
                    h.mode = 'hold';
                    h.offset = h.phi - w;
                    h.lift = 0;
                }
            }
            if (!Number.isFinite(h.phi)) { h.phi = h.home; h.offset = h.home - w; h.mode = 'hold'; }
        }
        return this;
    }

    /** Puts both hands back at their spots on the wheel (getting in). */
    reset(wheel = 0) {
        for (const h of this.hands) {
            h.home = -h.side * HANDS.HOME;
            h.mode = 'hold'; h.offset = h.home - wheel; h.phi = h.home;
            h.lift = h.open = h.cross = h.loose = 0;
        }
        this.calmTime = 0;
        this.relaxed = false;
        this._wheel = wheel;
        this._wheelVel = 0;
    }
}
