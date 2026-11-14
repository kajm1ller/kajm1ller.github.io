/**
 * js/game/fishFight.js
 *
 * Playing a hooked fish (fishing.js runs it, fishingUI.js shows it; no three.js or DOM, tested in
 * test/unit/fishFight.test.js).
 *
 * One number matters: the line's tension, 0..100+. Reeling adds to it, the fish's pulling adds to it, and it's kept in the
 * green band: there the fish tires and line comes in quickest. Over 100 the line strains and after about a second snaps;
 * slack for too long and the hook comes out; let it take all the line and it's gone.
 *
 * The fish does one thing at a time, and each asks for something (`cue`):
 *   run     it heads off to one side: lean the rod against it (A / D), which also stops it taking line   'steerL' | 'steerR'
 *   surge   a hard pull, warned of half a second before: stop reeling and let it go                      'ease'
 *   jump    it comes out of the water, also warned of: give it line or the hook tears out               'ease'
 *   dive / thrash / hold    it leans on the line: keep it in the green                                    'tight'
 *   rest    it's getting its breath back: reel                                                            'reel'
 * Bigger and rarer fish pull harder, so the band is narrower and they can't be reeled against until they've tired.
 */
export const FIGHT = Object.freeze({
    BASE: 55,           // tension from a fish of pull 1 running, fresh
    REEL: 38,           // tension from reeling
    MID: 60,            // the band's middle
    FREE_MAX: 96,       // the most the fish alone puts on the line (a surge never snaps a line nobody's reeling)
    SNAP: 1,            // s of strain at just over 100 before the line goes
    SLACK_AT: 12,       // under this the line's slack
    SLACK_AFTER: 3,     // s of slack and the hook's out
    REEL_SPEED: 2.6,    // m/s in the band
    MAX_LINE: 46,       // m on the spool
    LAND_AT: 1.6,       // m: close enough to lift out
    WARN: 0.5           // s of warning before a surge or a jump
});

const MODES = {
    //          pull  takes line  reeling works
    run:    { k: 1,    take: 1.6, reel: 1 },
    surge:  { k: 1.7,  take: 3.2, reel: 0.2 },
    jump:   { k: 0.5,  take: 0.3, reel: 0.6 },
    dive:   { k: 1.2,  take: 1.0, reel: 0.5 },
    thrash: { k: 0.8,  take: 0.5, reel: 0.8 },
    hold:   { k: 1,    take: 0,   reel: 0.1 },
    warn:   { k: 0.35, take: 0,   reel: 1 },
    rest:   { k: 0.3,  take: 0,   reel: 1 },
    spent:  { k: 0.12, take: 0,   reel: 1.25 }
};
// what each kind of fighter does, as [mode, weight]
const HABITS = {
    runner:   [['run', 50], ['surge', 25], ['rest', 25]],
    diver:    [['dive', 45], ['run', 20], ['surge', 10], ['rest', 25]],
    jumper:   [['jump', 35], ['run', 30], ['surge', 10], ['rest', 25]],
    stubborn: [['hold', 45], ['run', 20], ['surge', 15], ['rest', 20]],
    thrasher: [['thrash', 45], ['run', 25], ['surge', 10], ['rest', 20]]
};
const TIME = { run: [1.4, 3], surge: [0.9, 1.5], jump: [0.9, 0.9], dive: [1.5, 2.5], thrash: [1, 2], hold: [1.5, 3], rest: [1.2, 2.2] };

/** How hard a fish of this species and size pulls, 0.1..1.25. */
export function pullOf(sp, roll) {
    const big = (roll.cm - sp.cm[0]) / Math.max(1, sp.cm[1] - sp.cm[0]);
    return Math.max(0.1, Math.min(1.25, sp.fight.strength * (0.75 + 0.5 * big) + (roll.kg > 5 ? 0.15 : 0)));
}
/** What it feels like on the line before you've seen it. */
export function feelOf(pull) {
    return pull < 0.3 ? 'Something small' : pull < 0.55 ? 'A decent fish' : pull < 0.8 ? 'A strong fish' : pull < 1.05 ? 'Something heavy' : 'A monster';
}

export class FishFight {
    /**
     * @param {Object} sp the species (fishSpecies.js)
     * @param {Object} roll its measurements (rollCatch)
     * @param {number} dist m of line out when it was hooked
     * @param {Object} [o] { perfect: a well-timed strike (a wider band, a fish already a little tired), rand }
     */
    constructor(sp, roll, dist, o = {}) {
        this.sp = sp; this.roll = roll;
        this.rand = o.rand || Math.random;
        this.perfect = !!o.perfect;
        this.pull = pullOf(sp, roll);
        this.dist = Math.max(FIGHT.LAND_AT + 1, dist);
        this.start = this.dist;
        this.tension = 30;
        this.stamina = this.perfect ? 0.85 : 1;
        this.strain = 0; this.slack = 0; this.t = 0;
        this.mode = 'run'; this.modeT = 1 + this.rand(); this.next = null;
        this.dir = this.rand() < 0.5 ? -1 : 1;
        this.side = 0;              // where it is off to the side of straight out, -1..1 (eased)
        this.steerOK = false; this.inBand = false; this.reeling = false;
        this.jumped = 0;            // counts its jumps (fishing.js shows each)
        this.result = null;         // 'landed' | 'snap' | 'slack' | 'spooled'
        this._band();
    }

    _band() {
        const half = Math.max(9, Math.min(20, 21 - this.pull * 9)) + (this.perfect ? 4 : 0) + (this.steerOK ? 5 : 0);
        this.lo = FIGHT.MID - half; this.hi = FIGHT.MID + half;
    }

    /** What the angler should be doing right now. */
    get cue() {
        switch (this.mode) {
            case 'warn': case 'surge': case 'jump': return 'ease';
            case 'run': return this.dir > 0 ? 'steerL' : 'steerR';
            case 'rest': case 'spent': return 'reel';
            default: return 'tight';
        }
    }
    /** 0..1: how much of the way in it's been brought. */
    get progress() { return Math.max(0, Math.min(1, 1 - (this.dist - FIGHT.LAND_AT) / Math.max(1, this.start - FIGHT.LAND_AT))); }

    _pick() {
        const r = this.rand, was = this.mode;
        if (this.stamina <= 0) { this.mode = 'spent'; this.modeT = 99; return; }
        // (after a surge or a jump it always rests: the angler's chance to reel)
        let mode = 'rest';
        if (was !== 'surge' && was !== 'jump') {
            if (this.stamina < 0.2 && r() < 0.6) mode = 'rest';
            else {
                const list = (HABITS[this.sp.fight.style] || HABITS.runner).filter(([m]) => m === 'run' || m !== was);
                let x = r() * list.reduce((s, [, w]) => s + w, 0);
                for (const [m, w] of list) { x -= w; if (x <= 0) { mode = m; break; } }
            }
        }
        if (mode === 'surge' || mode === 'jump') { this.next = mode; this.mode = 'warn'; this.modeT = FIGHT.WARN; return; }
        this._enter(mode);
    }
    _enter(mode) {
        const [a, b] = TIME[mode], r = this.rand;
        this.mode = mode;
        this.modeT = (a + r() * (b - a)) * (mode === 'rest' ? 1.5 - 0.5 * this.stamina : 1);
        if (mode === 'run') this.dir = r() < 0.5 ? -1 : 1;
        if (mode === 'jump') this.jumped++;
    }

    /**
     * One step. `input`: { reel: the reel's being wound, steer: -1 the rod leant left (A), 1 right (D), 0 }.
     * Returns the result once it's over, else null.
     */
    step(dt, input = {}) {
        if (this.result) return this.result;
        const F = FIGHT, reel = !!input.reel, steer = input.steer || 0;
        this.t += dt;
        this.reeling = reel;
        this.modeT -= dt;
        if (this.stamina <= 0 && this.mode !== 'spent') { this.mode = 'spent'; this.modeT = 99; this.next = null; }
        else if (this.modeT <= 0) {
            if (this.mode === 'warn' && this.next) { const n = this.next; this.next = null; this._enter(n); } else this._pick();
        }
        const M = MODES[this.mode], fresh = 0.4 + 0.6 * this.stamina;
        // against the run: the rod leant the other way to where it's going
        this.steerOK = this.mode === 'run' && steer !== 0 && steer === -this.dir;
        const wrong = this.mode === 'run' && steer !== 0 && steer === this.dir;
        this._band();
        const wave = this.mode === 'thrash' ? 0.35 * Math.sin(this.t * 14) : 0;
        let target = Math.min(F.FREE_MAX, this.pull * F.BASE * (M.k + wave) * fresh);
        if (reel) target += F.REEL + (this.mode === 'jump' ? 30 : 0);
        target += wrong ? 10 : this.steerOK ? -8 : 0;
        this.tension += (target - this.tension) * Math.min(1, dt * 4.5);
        this.tension = Math.max(0, this.tension);
        const T = this.tension;
        this.inBand = T >= this.lo && T <= this.hi;
        // line in and out
        const take = this.steerOK ? 0 : this.pull * fresh * M.take;
        if (reel) this.dist -= (F.REEL_SPEED * (this.inBand ? 1 : T > this.hi ? 0.5 : 0.35) * M.reel - take * (this.inBand ? 0 : 0.5)) * dt;
        else this.dist += take * dt;
        // it tires against a tight line, most of all in the band and with the rod against it
        if (this.mode !== 'spent') {
            const rate = (this.inBand ? 0.11 : T > this.hi ? 0.06 : 0.015) * (this.steerOK ? 1.8 : 1) / Math.max(0.3, this.sp.fight.stamina);
            this.stamina = Math.max(0, Math.min(1, this.stamina - rate * dt + (T < F.SLACK_AT ? 0.02 * dt : 0)));
        }
        // where it's swum to
        this.side += ((this.mode === 'run' ? this.dir * 0.45 : this.mode === 'surge' ? this.side * 1.2 : 0) - this.side) * Math.min(1, dt * 1.2);
        // the ways it ends
        if (T > 100) this.strain += dt * (0.9 + (T - 100) / 25) / F.SNAP; else this.strain = Math.max(0, this.strain - dt * 0.6);
        const lively = this.mode !== 'rest' && this.mode !== 'hold' && this.mode !== 'warn';   // (a played-out fish left on a slack line shakes the hook too)
        if (T < F.SLACK_AT) { if (lively) this.slack += dt; } else this.slack = Math.max(0, this.slack - dt * 2);
        if (this.strain >= 1) this.result = 'snap';
        else if (this.slack >= F.SLACK_AFTER) this.result = 'slack';
        else if (this.dist >= F.MAX_LINE) this.result = 'spooled';
        else if (this.dist <= F.LAND_AT) this.result = 'landed';
        return this.result;
    }
}
