/**
 * js/game/doors.js
 *
 * A door on a hinge: an angle, a swing speed, stops at each end and a latch. No three.js (interiors.js draws them).
 * All in a 2D plan (u, v): a hinge point, the way the leaf lies when shut (cu, cv) and the side it swings to (su, sv).
 *
 * Hold it (click) and the hand is a spring on the handle: the mouse moves where the hand wants to be, so how far and how
 * fast you drag is how it swings, and let go it carries on until friction or a stop takes it. Walking into a door that's
 * ajar pushes it out of your way; one that's latched shuts you out until you take the handle. It can't close through you.
 */
export const DOOR = Object.freeze({
    MAX: 1.8,           // rad: fully open (against its stop)
    FRICTION: 1.7,      // /s: how fast a free swing dies away
    HAND_K: 130,        // the hand's spring on the handle
    HAND_D: 15,
    DRAG: 0.0048,       // m the hand moves per pixel of mouse
    HAND_MAX: 0.55,     // m: how far the hand can get from the handle
    BOUNCE: 0.28,       // kept off a stop
    LATCH: 0.04,        // rad: this near shut (and going that way), it latches
    KNOB_IN: 0.07,      // m: the handle from the leaf's free edge
    THICK: 0.022,       // half the leaf's thickness
    SLAM: 1.6,          // rad/s into the frame that makes a bang
    REACH: 1.9,         // m: how far you can reach to take a handle
    KICKED: 9,          // rad/s: how fast a kick sends it round
    LET_GO: 2.3         // m: walk this far from the handle and it pulls out of your hand
});

export class SwingDoor {
    /** @param {Object} o { hu, hv, cu, cv, su, sv, w, y, h, angle, key, locked } */
    constructor(o) {
        this.hu = o.hu; this.hv = o.hv;
        this.cu = o.cu; this.cv = o.cv;
        this.su = o.su; this.sv = o.sv;
        this.w = o.w || 1;
        this.y = o.y || 0;
        this.h = o.h || 2.05;
        this.key = o.key || null;
        this.max = o.max || DOOR.MAX;
        this.angle = o.angle || 0;
        this.vel = 0;
        this.latched = this.angle <= 0;
        this.locked = !!o.locked;
        this.strain = 0;         // 0..1: how near a locked one is to giving way (kick)
        this.broken = false;     // the frame's split: it never latches or locks again
        this.held = false;
        this.hand = [0, 0];
        this.goal = null;        // swinging by itself to this angle (a person opening it, E)
        this.goalT = 0;
        this.moved = true;       // (the drawing's out of date)
        this.onEvent = o.onEvent || null;
    }

    /** A point k (0 hinge .. 1 free edge) along the leaf, at angle `a`. */
    at(k = 1, a = this.angle) {
        const c = Math.cos(a), s = Math.sin(a), L = this.w * k;
        return [this.hu + (this.cu * c + this.su * s) * L, this.hv + (this.cv * c + this.sv * s) * L];
    }

    knob() { return this.at((this.w - DOOR.KNOB_IN) / this.w); }

    /** How far (u, v) is from the leaf. */
    dist(u, v, a = this.angle) {
        const [tu, tv] = this.at(1, a), ex = tu - this.hu, ey = tv - this.hv;
        const t = Math.max(0, Math.min(1, ((u - this.hu) * ex + (v - this.hv) * ey) / (ex * ex + ey * ey || 1)));
        return Math.hypot(u - this.hu - ex * t, v - this.hv - ey * t);
    }

    /** Would someone `r` m round, feet at y, be in the leaf? */
    hits(u, v, r, y = this.y) {
        return y > this.y - 1.4 && y < this.y + this.h && this.dist(u, v) < r + DOOR.THICK;
    }

    get shut() { return this.latched && this.angle <= 0; }
    get isOpen() { return this.angle > 0.7; }

    _emit(kind, speed = 0) { if (this.onEvent) this.onEvent(kind, this, speed); }

    /** Takes the handle. A locked door doesn't give: false (and it rattles). */
    grab() {
        if (this.locked && this.shut) { this._emit('rattle'); return false; }
        if (this.latched) this._emit('unlatch');
        this.latched = false;
        this.held = true;
        this.goal = null;
        this.hand = this.knob();
        return true;
    }

    release() { this.held = false; }

    /**
     * A kick from someone at (u, v), `power` about 0.35..0.6 of what a lock can take. A locked door holds ('thud') until it's
     * had enough and the frame splits ('burst'); one that's only shut flies open ('open'); one that's ajar is sent round.
     */
    kick(u, v, power = 0.4) {
        this.goal = null;
        this.held = false;
        if (this.shut) {
            let kind = 'open';
            if (this.locked) {
                this.strain += power;
                if (this.strain < 1) { this._emit('thud', this.strain); return 'thud'; }
                this.locked = false;
                this.broken = true;
                kind = 'burst';
            }
            // it goes away from the foot, even if it's hung the other way: the stop goes with the frame
            if ((u - this.hu) * this.su + (v - this.hv) * this.sv > 0) { this.su = -this.su; this.sv = -this.sv; this.broken = true; }
            this.latched = false;
            this.angle = 0.06;
            this.vel = DOOR.KICKED;
            this.moved = true;
            this._emit(kind === 'burst' || this.broken ? 'burst' : 'kicked');
            return kind;
        }
        const [tu, tv] = this.at(), ex = tu - this.hu, ey = tv - this.hv;
        const side = (ex * (v - this.hv) - ey * (u - this.hu)) * (this.cu * this.sv - this.cv * this.su);
        this.latched = false;
        this.vel = (side > 0 ? -1 : 1) * DOOR.KICKED;
        this._emit('kicked');
        return 'swing';
    }

    /** Moves the hand: (du, dv) in the plan. */
    drag(du, dv) {
        if (!this.held) return;
        const [ku, kv] = this.knob();
        let x = this.hand[0] + du - ku, y = this.hand[1] + dv - kv;
        const d = Math.hypot(x, y);
        if (d > DOOR.HAND_MAX) { x *= DOOR.HAND_MAX / d; y *= DOOR.HAND_MAX / d; }
        this.hand[0] = ku + x; this.hand[1] = kv + y;
    }

    /** Swings by itself to `angle` over about `secs` (someone's opening it, or E). False if it's locked. */
    swingTo(angle, secs = 0.9) {
        if (this.locked && this.shut && angle > 0) { this._emit('rattle'); return false; }
        if (this.latched && angle > 0) this._emit('unlatch');
        if (angle > 0) this.latched = false;
        this.goal = Math.max(0, Math.min(this.max, angle));
        this.goalT = Math.max(0.1, secs);
        return true;
    }

    /** Someone at (u, v) has walked into it: turns it clear of them. False if it can't go that way (or it's latched). */
    push(u, v, r) {
        if (this.latched) return false;
        // which way: away from the side they're on
        const [tu, tv] = this.at();
        const ex = tu - this.hu, ey = tv - this.hv, nx = -this.cv * Math.sin(this.angle) * 0;
        void nx;
        const cross = ex * (v - this.hv) - ey * (u - this.hu);
        const up = this.cu * this.sv - this.cv * this.su;   // which turn of the plan is "more open"
        const dir = cross * up > 0 ? -1 : 1;
        const from = this.angle;
        for (let i = 0; i < 40; i++) {
            const a = this.angle + dir * 0.03;
            if (a < 0 || a > this.max) break;
            this.angle = a;
            this.moved = true;
            if (this.dist(u, v) >= r + DOOR.THICK) {
                this.vel = dir * Math.max(Math.abs(this.vel), 0.5);
                this.goal = null;
                return true;
            }
        }
        this.angle = from;
        return false;
    }

    /** @param {?{u, v, y, r}} body someone it can't swing through */
    step(dt, body = null) {
        if (this.latched && !this.held && this.goal === null) return;
        const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
        for (let i = 0; i < n; i++) this._sub(h, body);
    }

    _sub(h, body) {
        let acc = -this.vel * DOOR.FRICTION;
        if (this.held) {
            const [ku, kv] = this.knob(), a = this.angle, c = Math.cos(a), s = Math.sin(a);
            const tu = -this.cu * s + this.su * c, tv = -this.cv * s + this.sv * c;   // the way the handle moves as it opens
            const f = (this.hand[0] - ku) * tu + (this.hand[1] - kv) * tv;
            acc += f * DOOR.HAND_K - this.vel * DOOR.HAND_D;
        } else if (this.goal !== null) {
            const K = 16 / (this.goalT * this.goalT);
            acc = (this.goal - this.angle) * K - this.vel * 8 / this.goalT;
            if (Math.abs(this.goal - this.angle) < 0.015 && Math.abs(this.vel) < 0.1) {
                if (this.goal > 0) { this.goal = null; this.vel = 0; return; }
            }
        }
        const prev = this.angle;
        this.vel += acc * h;
        let a = this.angle + this.vel * h;
        if (a > this.max) {
            a = this.max;
            if (this.vel > 1.2) this._emit('stop', this.vel);
            this.vel = -this.vel * DOOR.BOUNCE;
        } else if (a <= DOOR.LATCH && this.vel <= 0 && !this.held) {
            // into the frame: it latches, or at speed bangs and latches
            if (this.broken) {      // (nothing left to latch to: it knocks against what's left of the frame)
                if (this.vel < -0.6) this._emit('stop', -this.vel);
                this.angle = 0; this.vel = this.vel < -0.6 ? -this.vel * DOOR.BOUNCE : 0; this.goal = null; this.moved = true;
                return;
            }
            if (Math.abs(this.vel) > DOOR.SLAM) this._emit('slam', -this.vel);
            else if (prev > 0) this._emit('latch');
            this.angle = 0; this.vel = 0; this.latched = true; this.goal = null; this.moved = true;
            return;
        } else if (a < 0) {
            a = 0;
            this.vel = 0;
        }
        if (body && body.y > this.y - 1.4 && body.y < this.y + this.h && this.dist(body.u, body.v, a) < body.r + DOOR.THICK && this.dist(body.u, body.v, a) < this.dist(body.u, body.v, prev)) {
            // it's run into someone: it stops there, with a little give
            this.vel *= -0.2;
            this.goal = this.goal === 0 ? null : this.goal;
            return;
        }
        if (a !== this.angle) this.moved = true;
        this.angle = a;
        if (Math.abs(this.vel) < 0.015 && !this.held && this.goal === null) this.vel = 0;
    }
}

// ---------------------------------------------------------------- sound (synthesized) ----------
/** Knocks, latches, slams, creaks and a lock's clicks, each a short burst of filtered noise and thuds. */
export class DoorAudio {
    /** @param {() => ?AudioContext} getCtx */
    constructor(getCtx) { this.getCtx = getCtx; this._noise = null; this._creakAt = 0; }

    _buf(ctx) {
        if (!this._noise || this._noise.sampleRate !== ctx.sampleRate) {
            const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
            this._noise = b;
        }
        return this._noise;
    }

    /** A burst of band-passed noise. */
    _hit(t, { f = 400, q = 1.2, gain = 0.4, dur = 0.08, type = 'bandpass' } = {}) {
        const ctx = this.getCtx && this.getCtx();
        if (!ctx) return;
        const when = ctx.currentTime + t, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = this._buf(ctx);
        fl.type = type; fl.frequency.value = f; fl.Q.value = q;
        g.gain.setValueAtTime(gain, when);
        g.gain.exponentialRampToValueAtTime(0.0008, when + dur);
        s.connect(fl); fl.connect(g); g.connect(ctx.destination);
        s.start(when, Math.random() * 0.8, dur + 0.02);
    }

    _thud(t, f, gain, dur) {
        const ctx = this.getCtx && this.getCtx();
        if (!ctx) return;
        const when = ctx.currentTime + t, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(f * 1.5, when);
        o.frequency.exponentialRampToValueAtTime(f, when + dur * 0.6);
        g.gain.setValueAtTime(gain, when);
        g.gain.exponentialRampToValueAtTime(0.0008, when + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(when); o.stop(when + dur + 0.02);
    }

    knock() {
        for (const [t, k] of [[0, 1], [0.19, 0.85], [0.38, 1.05]]) {
            this._thud(t, 150, 0.5 * k, 0.1);
            this._hit(t, { f: 900, q: 0.8, gain: 0.3 * k, dur: 0.05 });
        }
    }

    rattle() {
        for (const t of [0, 0.09, 0.2]) { this._hit(t, { f: 2600, q: 3, gain: 0.2, dur: 0.05 }); this._thud(t, 210, 0.16, 0.05); }
    }

    unlatch() { this._hit(0, { f: 3200, q: 4, gain: 0.2, dur: 0.035 }); this._hit(0.05, { f: 1800, q: 3, gain: 0.14, dur: 0.04 }); }
    latch() { this._hit(0, { f: 2400, q: 3, gain: 0.24, dur: 0.05 }); this._thud(0, 170, 0.28, 0.08); }
    slam(v = 2) { const k = Math.min(1.4, v / 3); this._thud(0, 90, 0.8 * k, 0.24); this._hit(0, { f: 700, q: 0.7, gain: 0.5 * k, dur: 0.12 }); this._hit(0.02, { f: 3000, q: 2, gain: 0.14 * k, dur: 0.06 }); }
    /** A foot on a door that holds: a boom, the frame creaking more the nearer it is to going. */
    kickThud(k = 0.5) { this._thud(0, 68, 1.0, 0.28); this._hit(0, { f: 420, q: 0.7, gain: 0.7, dur: 0.1 }); this._hit(0.03, { f: 2400, q: 3, gain: 0.14, dur: 0.06 }); if (k > 0.45) for (const t of [0.05, 0.09]) this._hit(t, { f: 1700, q: 5, gain: 0.3 * k, dur: 0.05 }); }
    /** ...and one that doesn't: the frame splitting, the lock tearing out. */
    burst() { this._thud(0, 58, 1.1, 0.35); this._hit(0, { f: 600, q: 0.5, gain: 0.9, dur: 0.16 }); for (let i = 0; i < 7; i++) this._hit(0.005 + i * 0.018 + Math.random() * 0.012, { f: 1300 + Math.random() * 2600, q: 3, gain: 0.45 - i * 0.045, dur: 0.045 }); this._hit(0.12, { f: 4200, q: 6, gain: 0.16, dur: 0.09 }); }
    kicked() { this._thud(0, 78, 0.9, 0.22); this._hit(0, { f: 800, q: 0.7, gain: 0.55, dur: 0.09 }); this._hit(0.01, { f: 2600, q: 3, gain: 0.22, dur: 0.05 }); }
    stop(v = 2) { const k = Math.min(1, v / 3); this._thud(0, 120, 0.4 * k, 0.12); }

    /** Called as a door moves: a hinge's creak now and then, louder the faster it's going. */
    creak(speed, now) {
        if (speed < 0.25 || now < this._creakAt) return;
        this._creakAt = now + 0.09 + Math.random() * 0.1;
        this._hit(0, { f: 700 + Math.random() * 900, q: 14, gain: Math.min(0.09, 0.03 * speed), dur: 0.1 });
    }

    pinTick(k = 0.5) { this._hit(0, { f: 3400 + k * 1600, q: 7, gain: 0.05 + k * 0.08, dur: 0.018 }); }
    pinSet() { this._hit(0, { f: 2300, q: 5, gain: 0.3, dur: 0.03 }); this._thud(0, 300, 0.12, 0.04); }
    slip() { this._hit(0, { f: 1500, q: 2, gain: 0.3, dur: 0.1 }); for (const t of [0.05, 0.1, 0.15]) this._hit(t, { f: 3000, q: 5, gain: 0.1, dur: 0.02 }); }
    open() { this._hit(0, { f: 2000, q: 3, gain: 0.35, dur: 0.05 }); this._thud(0.02, 200, 0.3, 0.1); }
    trunk(opening) { this._hit(0, { f: 1500, q: 2, gain: 0.22, dur: 0.05 }); this._thud(opening ? 0 : 0.02, opening ? 150 : 95, opening ? 0.22 : 0.6, opening ? 0.1 : 0.18); }
}
