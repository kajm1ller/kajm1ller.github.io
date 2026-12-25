/**
 * js/game/witnesses.js
 *
 * Crimes get called in by the people who saw them (no three.js, no DOM; test test/unit/witnesses.test.js).
 *
 * A crime the police didn't see (police.js triggerCrime with no wanted level) is an incident here: everyone who could
 * see it (or hear it, for gunfire) where it happened is a witness, so the more people about, the more witnesses. After a
 * few seconds one of them gets their phone out and rings 911, and the call is heard as it happens, wherever you are:
 * the dial tone, the operator ("911, what's the address of your emergency?"), the caller saying what you did, where
 * (the street), whether you're in a car (which) or on foot (what you look like, what you're carrying), whether anyone's
 * hurt, until the operator sends officers: only then are you wanted. Like RDR2's witnesses: get to the caller first
 * (hurt them, kill them, grab them, or point a gun at them till they hang up) and the call's cut off; another witness
 * may try, and with nobody left to call it's never reported. Another crime nearby while it's being called in goes onto
 * the same call ("oh my god, he just did it again") and raises the stars.
 *
 *   const w = new Witnesses(hooks)
 *   w.crime(type, x, z, { victim })    -> true if anybody saw it
 *   w.update(dt)                       every frame
 *   w.flush() / w.clear()              dispatch / forget everything
 *
 * hooks: peds() (people), sees(ped, x, z, heard) (can that person see / hear it), at(ped) -> {x, z}, able(ped, w) (still
 * able to call: alive, not hurt, held, knocked down...), player() -> {x, z}, describe() -> { street, inCar, car, weapon,
 * look }, phone(ped, on, x, z) (the phone to their ear / away), aimed(ped) (a gun's on them), speak(line, who, ped) ->
 * started, speaking(), ring(kind) ('ring' | 'pickup' | 'hangup'), report(type, x, z, level), wanted() (stars now),
 * off() (the police are turned off: nobody sees, calls or reports anything),
 * onChange(state) (the HUD: null or { caller, line, who, cut, witnesses }), rand()
 */

export const WITNESS = {
    SEE: 34,              // m: seeing a crime done
    HEAR: 75,             // m: hearing shots (gunfire carries)
    MAX: 10,              // witnesses kept per incident
    CALL_DELAY: [2.5, 6], // s before the first one gets their phone out
    RETRY: [3, 7],        // s before another tries after a call's cut off
    DIAL: 2.6,            // s of ringing before the operator picks up
    GAP: 0.35,            // s between lines
    PER_CHAR: 0.062,      // s a line takes at least (when the voice can't say how long)
    MAX_LINE: 12,         // s a line can take at most
    MERGE: 90,            // m: a crime this close to an incident goes onto it
    AIM_DROP: 0.8,        // s with a gun on the caller before they hang up
    STARS_MAX: 5
};

const GUN = new Set(['shooting', 'officer_killed']);

/** What the caller says happened (`t` the crime, `s` someone's hurt / dead, `n` how many crimes on this call). */
const WHAT = {
    shooting: ['Some guy just started shooting!', 'There\'s a guy shooting at people, oh my god!', 'Somebody\'s firing a gun out here!'],
    assault: ['A guy just attacked someone, he\'s beating them up!', 'Some man just punched a guy in the face, there\'s a fight!', 'This guy is assaulting someone right in front of me!'],
    armed_robbery: ['A guy is robbing someone at gunpoint!', 'There\'s an armed robbery, he pulled a gun on them!'],
    stolen_vehicle: ['Somebody just stole a car! He threw the driver out!', 'A guy just jacked a car right in front of me!', 'This guy is stealing a car!'],
    vehicular_homicide: ['A car just ran somebody over! I think he did it on purpose!', 'Some maniac just plowed into a person with his car!'],
    trespassing: ['There\'s a man trespassing, he just walked into somebody\'s house!'],
    burglary: ['Someone is breaking into a house!', 'There\'s a guy breaking in next door!'],
    drug_use: ['There\'s a guy doing drugs right out in the open!', 'This man is getting high in the middle of the street!'],
    public_masturbation: ['There\'s a man, um, exposing himself, he\'s touching himself in public!', 'A guy has his pants down and he\'s, oh god, he\'s pleasuring himself out here!'],
    shoplifting: ['A guy just stole stuff from the store and ran!'],
    vandalism: ['Somebody\'s smashing things up out here!']
};
const AGAIN = {
    shooting: 'Oh my god, he\'s shooting again!',
    assault: 'He just hit somebody else!',
    vehicular_homicide: 'He just ran someone else over!',
    stolen_vehicle: 'He\'s taking another car!',
    armed_robbery: 'Now he\'s robbing someone else!'
};
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

const pick = (a, r) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];

/**
 * The call, line by line: [{ who: 'op' | 'caller', text }]. `inc` { types, hurt, dead }, `d` describe() at the time.
 * (Pure: the test reads it.)
 */
export function callScript(inc, d, r = Math.random) {
    const L = [];
    const op = (text) => L.push({ who: 'op', text });
    const me = (text) => L.push({ who: 'caller', text });
    const type = inc.types[0];
    const street = d.street ? d.street : 'I don\'t know the street';
    op(pick(['9 1 1, what\'s the address of your emergency?', '9 1 1, what is your emergency?', '9 1 1, where are you calling from?'], r));
    me(`${d.street ? `I'm on ${street}!` : `I, I don't know the street!`} ${pick(WHAT[type] || ['Somebody\'s committing a crime out here!'], r)}`);
    for (const t of inc.types.slice(1, 3)) if (t !== type) me(pick(WHAT[t] || ['And he did something else!'], r).replace(/^Some/, 'And some'));
    op(pick(['Okay, stay calm. Can you describe the suspect?', 'Alright. What does he look like?', 'Okay. Can you tell me what the suspect looks like?'], r));
    if (d.inCar) {
        me(`He's in a car, a ${d.car || 'car'}${d.heading ? `, heading ${d.heading}` : ''}!${d.look ? ` ${d.look}` : ''}`);
    } else {
        me(`He's on foot! ${d.look || 'A white guy.'}${d.weapon ? ` He's got a ${d.weapon}!` : ''}${d.heading && d.moving ? ` He's going ${d.heading}.` : ''}`);
    }
    op(pick(['Is anyone hurt?', 'Is anybody injured?', 'Are there any injuries?'], r));
    if (inc.dead) me(pick(['Yes! Somebody\'s on the ground, I think they\'re dead!', 'Someone\'s not moving, oh god, I think he killed them!'], r));
    else if (inc.hurt) me(pick(['Yeah, someone\'s hurt, they need help!', 'Somebody got hurt, I think they\'re okay, I don\'t know!'], r));
    else me(pick(['I, I don\'t think so? I don\'t know!', 'No, I don\'t think so.'], r));
    op(pick(['Okay. Officers are on their way. Get somewhere safe.', 'Units are being dispatched now. Stay away from him.', 'Help is on the way. Get to safety and stay on the line.'], r));
    me(pick(['Please hurry!', 'Okay, okay. Please hurry.', 'Thank you, please hurry!'], r));
    return L;
}

/** Which way, as people say it, from a heading (radians, 0 = +z = south on the map: north is -z). */
export function compass(dx, dz) {
    const a = Math.atan2(dx, -dz);                       // 0 north, clockwise
    return DIRS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

export class Witnesses {
    constructor(hooks = {}) {
        this.h = hooks;
        this.rand = hooks.rand || Math.random;
        this.incidents = [];
        this.calls = 0;          // calls finished (police sent)
        this.cut = 0;            // calls cut off
    }

    /** A crime at (x, z): its witnesses, onto an incident. @returns {boolean} anyone saw it */
    crime(type, x, z, o = {}) {
        if (this.h.off && this.h.off()) return false;
        const h = this.h, heard = GUN.has(type);
        const near = [];
        for (const ped of h.peds ? h.peds() : []) {
            if (!ped || ped === o.victim && !o.victimSees) continue;
            const p = h.at(ped);
            if (!p) continue;
            const d = Math.hypot(p.x - x, p.z - z);
            if (d > (heard ? WITNESS.HEAR : WITNESS.SEE)) continue;
            if (h.able && !h.able(ped, null)) continue;
            near.push([d, ped]);
        }
        near.sort((a, b) => a[0] - b[0]);
        const seen = [];
        for (const [d, ped] of near) {
            if (seen.length >= WITNESS.MAX + 6) break;
            if (!h.sees || h.sees(ped, x, z, heard && d > WITNESS.SEE)) seen.push(ped);
        }
        let inc = this.incidents.find((i) => Math.hypot(i.x - x, i.z - z) < WITNESS.MERGE);
        if (!seen.length) return !!(inc && inc.call);     // (nobody saw this one; the call already going has it anyway)
        if (!inc) {
            inc = { x, z, types: [], level: 0, wit: [], caller: null, call: null, wait: lerp(WITNESS.CALL_DELAY, this.rand()), hurt: false, dead: false, t: 0 };
            this.incidents.push(inc);
        }
        if (!inc.types.includes(type)) inc.types.push(type);
        inc.level = Math.min(WITNESS.STARS_MAX, inc.level + 1);
        if (o.hurt) inc.hurt = true;
        if (o.dead) inc.dead = true;
        for (const ped of seen) if (!inc.wit.includes(ped) && inc.wit.length < WITNESS.MAX) inc.wit.push(ped);
        // on the phone already: the caller tells them
        if (inc.call && inc.call.state === 'talk' && inc.types.length > 1 && AGAIN[type] && !inc.call.again) {
            inc.call.again = true;
            inc.call.lines.splice(inc.call.i, 0, { who: 'caller', text: AGAIN[type] });
        }
        return true;
    }

    /** Anything being called in? (police.js's pendingReport mirrors it.) */
    get pending() { return this.incidents.length > 0; }
    /** The call being heard, for the HUD. */
    get active() { return this.incidents.find((i) => i.call) || null; }

    clear() {
        for (const inc of this.incidents) this._hangUp(inc, false);
        this.incidents = [];
        this._state(null);
    }

    /** Skip the calls: police straight out to all of it. */
    flush() {
        const list = this.incidents.slice();
        this.clear();
        for (const inc of list) this._report(inc);
        return list.length > 0;
    }

    update(dt) {
        const h = this.h;
        if (!this.incidents.length) return;
        if (h.off && h.off()) { this.clear(); return; }
        // the police are already after you: they know
        if (h.wanted && h.wanted() > 0) { this.clear(); return; }
        for (const inc of this.incidents.slice()) {
            inc.t += dt;
            inc.wit = inc.wit.filter((p) => !h.able || h.able(p, inc));
            const c = inc.call;
            if (c) this._stepCall(inc, dt);
            else {
                inc.wait -= dt;
                if (inc.wait <= 0) {
                    const who = this._caller(inc);
                    if (who) this._dial(inc, who);
                    else if (!inc.wit.length) this._drop(inc);
                    else inc.wait = 1;
                }
            }
        }
        // the HUD follows the call being heard
        const a = this.active;
        this._state(a ? { caller: a.caller, who: a.call.who, line: a.call.text, cut: a.call.state === 'cut', ringing: a.call.state === 'dial', witnesses: a.wit.length, types: a.types } : this.incidents.length ? { witnesses: this.incidents.reduce((s, i) => s + i.wit.length, 0), waiting: true } : null);
    }

    /** Who rings: someone a way off from you (the ones right by you are busy running), a bit at random. */
    _caller(inc) {
        const me = this.h.player ? this.h.player() : null;
        const ok = inc.wit.filter((p) => { const q = this.h.at(p); return q && (!me || Math.hypot(q.x - me.x, q.z - me.z) > 7); });
        if (!ok.length) return null;
        ok.sort(() => this.rand() - 0.5);
        return ok[0];
    }

    _dial(inc, ped) {
        const h = this.h;
        inc.caller = ped;
        const d = h.describe ? h.describe() : {};
        inc.call = { state: 'dial', t: 0, i: 0, lines: callScript(inc, d, this.rand), who: null, text: '', next: 0, aim: 0, again: false, line: null };
        const q = h.at(ped);
        if (h.phone) h.phone(ped, true, inc.x, inc.z);
        if (h.ring) h.ring('ring');
        void q;
    }

    _stepCall(inc, dt) {
        const h = this.h, c = inc.call;
        c.t += dt;
        // the caller can't go on: dead, hurt, grabbed, knocked down, or a gun on them long enough
        if (c.state !== 'cut' && c.state !== 'done') {
            const able = inc.wit.includes(inc.caller) && (!h.able || h.able(inc.caller, inc));
            c.aim = h.aimed && able && h.aimed(inc.caller) ? c.aim + dt : 0;
            if (!able || c.aim >= WITNESS.AIM_DROP) { this._cutOff(inc, c.aim >= WITNESS.AIM_DROP ? 'scared' : 'hurt'); return; }
        }
        if (c.state === 'dial') {
            if (c.t >= WITNESS.DIAL) { c.state = 'talk'; c.next = 0; if (h.ring) h.ring('pickup'); }
            return;
        }
        if (c.state === 'cut' || c.state === 'done') {
            // the last words (the operator to a dead line), then it's over
            if (c.line && (c.t < c.line.min || (h.speaking && h.speaking() && c.t < c.line.max))) return;
            if (!c.endT) { c.endT = c.t; if (h.ring) h.ring('hangup'); }
            if (c.t - c.endT < 0.8) return;
            if (c.state === 'done') { this._report(inc); this._remove(inc); return; }
            // someone else may try
            if (h.phone && inc.caller) h.phone(inc.caller, false);
            inc.wit = inc.wit.filter((p) => p !== inc.caller);
            inc.caller = null; inc.call = null;
            inc.wait = lerp(WITNESS.RETRY, this.rand());
            if (!inc.wit.length) this._drop(inc);
            return;
        }
        // talking: the next line once the last is said
        if (c.line && (c.t < c.line.min || (h.speaking && h.speaking() && c.t < c.line.max))) return;
        if (c.line) { c.line = null; c.next = c.t + WITNESS.GAP; }
        if (c.t < c.next) return;
        if (c.i >= c.lines.length) { c.state = 'done'; c.line = null; return; }
        const L = c.lines[c.i++];
        this._say(c, L, inc);
    }

    _say(c, L, inc) {
        const h = this.h;
        c.who = L.who; c.text = L.text;
        const ok = h.speak ? h.speak(L.text, L.who, inc.caller) : false;
        c.line = { min: c.t + Math.min(WITNESS.MAX_LINE, L.text.length * WITNESS.PER_CHAR * (ok ? 0.45 : 1)), max: c.t + WITNESS.MAX_LINE };
    }

    _cutOff(inc, why) {
        const c = inc.call, ringing = c.state === 'dial';
        this.cut++;
        c.state = 'cut';
        if (ringing && why !== 'scared') { c.line = null; c.endT = 0; return; }
        if (why === 'scared') this._say(c, { who: 'caller', text: pick(['Okay! Okay! I\'m hanging up!', 'No no no, please, I\'m hanging up!', 'Don\'t shoot! I didn\'t call anyone!'], this.rand) }, inc);
        else this._say(c, { who: 'op', text: pick(['Hello? Hello, are you still there?', 'Ma\'am? Sir? Can you hear me?', 'Hello? I\'m losing you. Hello?'], this.rand) }, inc);
        c.endT = 0;
    }

    _hangUp(inc, sound) {
        if (inc.caller && this.h.phone) this.h.phone(inc.caller, false);
        if (sound && this.h.ring) this.h.ring('hangup');
    }

    _report(inc) {
        this.calls++;
        if (this.h.report) this.h.report(inc.types[0], inc.x, inc.z, Math.max(1, inc.level));
    }

    _drop(inc) {
        // nobody left to call it in: it goes unreported
        this._hangUp(inc, false);
        this._remove(inc);
        if (this.h.unreported) this.h.unreported(inc);
    }

    _remove(inc) {
        const i = this.incidents.indexOf(inc);
        if (i >= 0) this.incidents.splice(i, 1);
        if (inc.caller && this.h.phone) this.h.phone(inc.caller, false);
        if (!this.incidents.length) this._state(null);
    }

    _state(s) {
        const key = s ? JSON.stringify([s.who, s.line, s.cut, s.ringing, s.witnesses, s.waiting]) : '';
        if (key === this._key) return;
        this._key = key;
        if (this.h.onChange) this.h.onChange(s);
    }
}

function lerp([a, b], k) { return a + (b - a) * k; }
