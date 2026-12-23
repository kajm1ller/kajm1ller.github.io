/**
 * js/game/npcLife.js
 *
 * What makes people in town seem to notice things. Runs only round the player (people further off can't be heard anyway):
 *   - conversations between whoever's together: a group, a scene, a table, people walking together, two who ran into each other
 *   - barks: being hurt, seeing it happen, finding a body, a gun out or aimed at them, being bumped into, cheering
 *   - dying mid-sentence: a dying line is cut off where it stands, as is whatever they were saying (`died`)
 *
 * Moves nobody itself: poses go through sys.emote / sys.startle (pedestrians.js), speech through the callbacks game.html
 * passes in: say(ped, text, { shout, secs }), cut(ped) -> whether they were saying something, scream(ped, delay).
 * Test: test/unit/npcLife.test.js.
 */
import { BARKS, CONVERSATIONS } from './npcLines.js';
import { NOTICES, WALK_THROUGH, MOMENT_LINES } from './npcNotices.js';
import { PAIR_ACTS, SOLO_ACTS } from './npcActs.js';

const SNAG_LINE = ['Snag!'];   // all a Snag driver ever says, hit, shot or dying

export const LIFE_CFG = Object.freeze({
    SCAN: 0.4,
    CONVO_RANGE: 20,     // starts within this of the player
    CONVO_DROP: 32,      // and carries on until this far away
    CONVOS: 4,           // at once
    CONVO_GAP: [7, 20],  // before the same people start another
    BARK_RANGE: 26,
    BARK_GAP: 3.5,       // per person
    SHOUT_GAP: 0.5,      // anyone at all: a crowd panicking is a few voices, not all of them at once
    EVENT_GAP: { gunfire: 2.2, hit: 1.1, kill: 1.1, car: 1.2, crash: 2, blast: 2, fight: 3.5 },
    EVENT_RANGE: 30,
    GAZE_RANGE: 8,
    GUN_RANGE: 8,
    AIM_RANGE: 26,
    AIM_DOT: 0.985,      // ~10 degrees
    AIM_TIME: 0.35,
    BODY_RANGE: 9,
    MEET_RANGE: 2.4,
    MEET_CHANCE: 0.05,   // per scan, for two walkers passing
    SOLO_GAP: [3.5, 9],
    NOTICE_GAP: 3,       // between things you keep doing being remarked on
    MOMENT_GAP: [5, 13], // between the little things that happen to people
    MOMENT_RANGE: 16,
    SOLO_ACT: 0.6,       // of moments, the share from SOLO_ACTS
    PAIR_GAP: [6, 15],   // between two people doing something together (PAIR_ACTS)
    PAIR_RANGE: 18,
    STEP_GAP: 1.6,       // between the steps of one
    STARE_TIME: 2.4,
    STARE_DOT: 0.97,
    FILM_RANGE: 6,       // a phone filming someone this close and on them...
    FILM_CLOSE: 2.5,     // (in their face: it builds twice as fast)
    FILM_DOT: 0.9,
    FILM_STAGES: [4, 8, 12],   // ...seconds of it: "are you filming me?", angry, then they fight (or storm off)
    FOLLOW_TIME: 9,
    CRAWL_TIME: 2.5,
    CHEER_GAP: [5, 14]
});

const EVENT_LINES = { gunfire: 'witnessGunfire', hit: 'witnessShot', kill: 'witnessKill', car: 'witnessCar', crash: 'witnessCrash', blast: 'witnessBlast', fight: 'fightCrowd' };
const CHATTY = new Set(['hanging_out', 'sitting', 'activity', 'following', 'walking', 'crossing', 'waiting_to_cross', 'idle', 'bar']);
const between = (a, b, r) => a + r() * (b - a);

/** A bag per list: nothing comes round again until the rest have been said. */
class Decks {
    constructor(rand) { this.rand = rand; this.bags = new Map(); }
    deal(key, list) {
        let bag = this.bags.get(key);
        if (!bag || !bag.length) {
            bag = list.slice();
            for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
            this.bags.set(key, bag);
        }
        return bag.pop();
    }
}

/** A conversation for people with these tags; the ones that are about them come up more often than the general ones. */
export function pickConversation(tags, night, rand = Math.random) {
    const when = night > 0.5 ? 'night' : 'day';
    const fits = (c) => !c.w || c.w === when;
    const own = CONVERSATIONS.filter((c) => fits(c) && c.t.some((t) => tags.includes(t)));
    const list = own.length && rand() < 0.75 ? own : CONVERSATIONS.filter((c) => fits(c) && c.t.includes('any'));
    return list[Math.floor(rand() * list.length)] || CONVERSATIONS[0];
}

export class NpcLife {
    /** @param {Object} o { sys, say, cut, scream, rand } */
    constructor(o) {
        this.sys = o.sys;
        this.sayFn = o.say;
        this.cutFn = o.cut || (() => false);
        this.screamFn = o.scream || (() => {});
        this.rand = o.rand || Math.random;
        this.decks = new Decks(this.rand);
        this.time = 0;
        this.convos = new Set();
        this.nextTalk = new Map();    // party -> when they can start another
        this.pending = [];            // [when, fn]
        this.eventAt = {};
        this.scanT = 0;
        this.soloT = 2;
        this.cheerT = 4;
        this.shoutAt = 0;
        this.noticeAt = {};
        this.doingAt = 0;
        this.momentT = 4;
        this.pairT = 5;
        this.acted = 0;
        this.ctx = null;
        this.spoke = 0;
        this.ambulance = o.ambulance || null;   // ambulance.js Ambulances: covers(x, z), call(x, z)
    }

    // --------------------------------------------------------------------------------------------
    // Saying things
    // --------------------------------------------------------------------------------------------
    /** Says a line off the list `kind`, if they're near enough to hear and haven't only just spoken. */
    bark(ped, kind, o = {}) {
        const list = o.lines || BARKS[kind];
        if (!ped || !ped.mesh || !list) return false;
        const c = this.ctx;
        if (c && c.quiet) return false;
        if (c && !o.anyRange && Math.hypot(ped.mesh.position.x - c.player.x, ped.mesh.position.z - c.player.z) > (o.range || LIFE_CFG.BARK_RANGE)) return false;
        const ai = ped.ai;
        if (ai && !o.force && ai.barkAt > this.time) return false;
        if (ped.isDead && !o.dying) return false;
        if (o.shout !== false && !o.urgent) {
            if (this.shoutAt > this.time) return false;
            this.shoutAt = this.time + LIFE_CFG.SHOUT_GAP;
        }
        if (ai) ai.barkAt = this.time + LIFE_CFG.BARK_GAP + this.rand() * 2;
        const text = this.decks.deal(kind, list);
        this.sayFn(ped, text, { shout: o.shout !== false, urgent: !!o.urgent, secs: o.secs || Math.min(3.4, 1.1 + text.length * 0.05) });
        this.spoke++;
        return text;
    }

    _later(delay, fn) { this.pending.push([this.time + delay, fn]); }

    // --------------------------------------------------------------------------------------------
    // Things happening
    // --------------------------------------------------------------------------------------------
    /**
     * Something at (x, z) that people around it saw or heard. @param {string} kind a key of LIFE_CFG.EVENT_GAP.
     * @param {Object} o { victim, same(ped): can they see it (the same room), screams }
     */
    event(kind, x, z, o = {}) {
        if (this.eventAt[kind] > this.time) return;
        this.eventAt[kind] = this.time + LIFE_CFG.EVENT_GAP[kind];
        const near = [];
        for (const ped of this.sys.pedestrians) {
            if (!ped || !ped.mesh || !ped.ai || ped.isDead || ped === o.victim || ped.isPoliceOfficer || ped.state === 'ragdoll' || ped.state === 'dying' || ped.state === 'carjacked') continue;
            if (o.same && !o.same(ped)) continue;
            const d = Math.hypot(ped.mesh.position.x - x, ped.mesh.position.z - z);
            if (d < LIFE_CFG.EVENT_RANGE) near.push([d, ped]);
        }
        near.sort((a, b) => a[0] - b[0]);
        const shouts = Math.min(near.length, kind === 'fight' ? 1 : kind === 'gunfire' ? 2 : 3);
        for (let i = 0; i < shouts; i++) {
            const ped = near[i][1];
            this._later(0.12 + i * 0.5 + this.rand() * 0.4, () => this.bark(ped, EVENT_LINES[kind]));
        }
        if (kind === 'fight') {
            // People stop and watch; some get their phones out
            for (const [d, ped] of near) {
                if (d > 16 || ped.state === 'fleeing' || ped.state === 'fighting') continue;
                ped.ai.gazeT = 4 + this.rand() * 4;
                ped.ai.gazeAt = { x, z };
                const r = this.rand();
                this.sys.emote(ped, r < 0.25 ? 'film' : r < 0.5 ? 'handsHead' : r < 0.75 ? 'point' : 'crossArms', 3 + this.rand() * 3);
            }
            return;
        }
        const screams = o.screams !== undefined ? o.screams : (kind === 'crash' || kind === 'gunfire' ? 1 : 2);
        for (let i = 0; i < Math.min(screams, near.length); i++) this.screamFn(near[i][1], 0.05 + i * 0.25 + this.rand() * 0.2);
    }

    /**
     * Whoever's nearest sees you do something (NOTICES[id]): the closest says so, others react, each in their own way.
     * @param {Object} o { x, z (where, else the player), same(ped), force (ignore the cooldown) } @returns {number} people who reacted
     */
    notice(id, o = {}) {
        const N = NOTICES[id], c = this.ctx;
        if (!N || !c || c.quiet || c.indoors || (this.noticeAt[id] > this.time && !o.force)) return 0;
        const same = o.same || c.same;
        const x = o.x === undefined ? c.player.x : o.x, z = o.z === undefined ? c.player.z : o.z;
        const near = [];
        for (const ped of this.sys.pedestrians) {
            if (!ped || !ped.mesh || !ped.ai || ped.isDead || ped.isPoliceOfficer || ped.style === 'snag') continue;
            if (!CHATTY.has(ped.state) || (ped.ai.act && ped.ai.act.stay)) continue;
            if ((o.only && o.only !== ped) || (same && !same(ped))) continue;
            const d = Math.hypot(ped.mesh.position.x - x, ped.mesh.position.z - z);
            if (d < N.range) near.push([d, ped]);
        }
        if (!near.length) return 0;
        near.sort((a, b) => a[0] - b[0]);
        this.noticeAt[id] = this.time + N.gap;
        const n = Math.min(near.length, N.who);
        for (let i = 0; i < n; i++) {
            const ped = near[i][1], st = ped.style;
            ped.ai.gazeT = 1.8 + this.rand() * 1.6;
            ped.ai.gazeAt = o.x === undefined ? null : { x, z };
            const filming = N.film && i > 0 && this.rand() < 0.3;
            this._later(0.12 + i * 0.25 + this.rand() * 0.25, () => { if (!ped.isDead) this.sys.emote(ped, filming ? 'film' : (N.emote[st] || N.emote.any), 1.6 + this.rand() * 1.2); });
            if (i === 0) {
                const lines = N.lines[st] || N.lines.any;
                this._later(0.2 + this.rand() * 0.3, () => this.bark(ped, `${id}:${N.lines[st] ? st : 'any'}`, { lines, force: true, range: Math.max(N.range, 26), shout: N.range > 8 }));
            }
        }
        return n;
    }

    /** They've been hurt and lived. @param {string} how 'shot' | 'punch' */
    hurt(ped, how) {
        if (!ped || ped.isDead || !ped.ai) return;
        if (ped.style === 'snag') { this.bark(ped, 'snag', { lines: SNAG_LINE, force: true, urgent: true }); return; }
        if (how === 'shot') {
            this.bark(ped, 'hurtShot', { force: true, urgent: true });
            if (this.rand() < 0.5) this.screamFn(ped, 0.02);
        } else this.bark(ped, 'hurtPunch');
    }

    /** They've died. A line gets cut off wherever it is; a head shot says nothing at all. @param {Object} o { head, silent } */
    died(ped, o = {}) {
        if (!ped || !ped.ai || ped.ai.lastWords) { if (o.head && ped) this.cutFn(ped); return; }
        ped.ai.lastWords = true;
        const talking = this.cutFn(ped);
        const cv = ped.ai.talk;
        const mates = cv ? cv.members.filter((m) => m !== ped && !m.isDead) : [];
        if (cv) this._endConvo(cv);
        const p = ped.mesh.position;
        if (ped.style === 'snag' && !o.head) this.bark(ped, 'snag', { lines: SNAG_LINE, force: true, urgent: true, dying: true, secs: 1.2 });
        else if (!talking && !o.head && !o.silent) {
            if (this.bark(ped, 'deathCut', { force: true, urgent: true, dying: true, secs: 1 })) {
                // (a beat in the voice, then it stops mid-word; the line's own ending is cut off on the page too)
                this._later(0.45 + this.rand() * 0.4, () => this.cutFn(ped));
            }
        }
        // Whoever they were talking to goes to them, if they don't lose their nerve
        if (mates.length && this.rand() < 0.75) {
            const friend = mates[0];
            this.sys.startle(friend, p.x, p.z, 'friend', ped);
            this._later(0.3, () => { if (!friend.isDead) { this.bark(friend, 'mourn', { force: true, urgent: true }); this.screamFn(friend, 0); } });
        }
    }

    /** A blocked driver's line. @returns {string} */
    driverLine(level) {
        const kind = level < 2 ? 'driverMild' : level < 4 ? 'driverAngry' : 'driverRage';
        return this.decks.deal(kind, BARKS[kind]);
    }

    crashLine() { return this.decks.deal('driverCrash', BARKS.driverCrash); }

    /** The player's car nearly hit them. */
    nearMiss(ped, byPlayer) {
        if (!byPlayer || ped.isDead) return;
        this.bark(ped, 'nearMiss', { force: true });
        this.screamFn(ped, 0);
        this._later(0.8, () => { if (!ped.isDead) { this.sys.emote(ped, 'fist', 2.4); ped.ai.gazeT = 3; ped.ai.gazeAt = null; } });
    }

    /** The player walked into them. Third time and whoever's up for it squares up. */
    bumped(ped) {
        const ai = ped.ai;
        if (!ai || ai.bumpAt > this.time) return;
        ai.bumpAt = this.time + 2.5;
        ai.bumps = (ai.bumps || 0) + 1;
        ai.flinch = Math.max(ai.flinch, 0.4);
        ai.flinchMove = 'jab';
        ai.flinchSide = this.rand() < 0.5 ? 1 : -1;
        ai.gazeT = 3;
        ai.gazeAt = null;
        if (ai.phone && ai.bumps === 1) this.bark(ped, 'bumpPhone', { lines: ['Sorry! Wasn\'t looking.', 'Oh, my bad. Sorry, sorry.', 'Hang on, some guy just walked into me.'], force: true, shout: false });
        else this.bark(ped, ai.bumps > 1 ? 'bumpAgain' : 'bump', { force: true, shout: false });
        this.sys.emote(ped, ai.bumps > 1 ? 'fist' : 'shrug', 1.6);
        if (ai.bumps >= 3 && ai.fighter && ped.state !== 'bar') {
            ai.fightTime = 0;
            ai.punchCd = 0.6;
            ped.state = 'fighting';
        }
    }

    // --------------------------------------------------------------------------------------------
    // Each step
    // --------------------------------------------------------------------------------------------
    /** @param {Object} c { player, onFoot, gun, aim: {x, z} unit, night, districtType(x, z), stunt, quiet } */
    update(dt, c) {
        this.ctx = c;
        this.time += dt;
        for (let i = this.pending.length - 1; i >= 0; i--) {
            if (this.pending[i][0] > this.time) continue;
            const fn = this.pending[i][1];
            this.pending.splice(i, 1);
            fn();
        }
        for (const cv of this.convos) this._tickConvo(cv, dt, c);
        this.scanT -= dt;
        if (this.scanT <= 0) {
            this.scanT = LIFE_CFG.SCAN;
            if (!c.quiet) this._scan(c);
        }
    }

    _partyOf(ped) {
        const ai = ped.ai;
        if (ai.chatKey) return ai.chatKey;
        switch (ped.state) {
            case 'hanging_out': return ai.group;
            case 'activity': return ai.act && ai.act.talk ? ai.act.scene : null;
            case 'following': return ai.leader;
            case 'sitting': return ai.seat >= 0 && this.sys.nav ? `c${this.sys.nav.seatCluster[ai.seat]}` : null;
            case 'bar': return ped.barPerson && !ped.barPerson.staff ? `b${Math.round(ped.mesh.position.x / 2.5)},${Math.round(ped.mesh.position.z / 2.5)},${Math.round(ped.mesh.position.y / 3)}` : null;
            default: return null;
        }
    }

    _tagsOf(ped, c) {
        const tags = [];
        const p = ped.mesh.position;
        if (c.districtType) tags.push(String(c.districtType(p.x, p.z)).toLowerCase());
        const s = ped.ai.act && ped.ai.act.scene;
        if (s) tags.push(String(s.key || s.type).toLowerCase());
        if (ped.style) tags.push(ped.style);
        if (ped.state === 'bar') tags.push('bar');
        return tags;
    }

    _scan(c) {
        const R2 = LIFE_CFG.CONVO_RANGE * LIFE_CFG.CONVO_RANGE;
        const parties = new Map();
        const walkers = [];
        let solo = null, soloD = 12;
        let aimedBest = null, aimedD = Infinity;
        const bodies = [];
        const peds = this.sys.pedestrians;
        const living = [];
        for (const ped of peds) {
            if (!ped || !ped.mesh || !ped.ai || ped.isPoliceOfficer) continue;
            const dx = ped.mesh.position.x - c.player.x, dz = ped.mesh.position.z - c.player.z, d2 = dx * dx + dz * dz;
            if (d2 > 900) continue;
            if (ped.isDead) { if (d2 < 625) bodies.push(ped); continue; }
            if (!CHATTY.has(ped.state) && ped.state !== 'fleeing') continue;
            living.push(ped);
            const d = Math.sqrt(d2);
            if (ped.state === 'fleeing') {
                if (d < soloD && !ped.ai.react) { solo = ped; soloD = d; }
                continue;
            }
            if (d2 < R2 && !ped.ai.talk) {
                const key = this._partyOf(ped);
                if (key) {
                    if (!parties.has(key)) parties.set(key, []);
                    parties.get(key).push(ped);
                }
            }
            if (ped.state === 'walking' && !ped.ai.chatKey && !ped.ai.talk) walkers.push(ped);
            if (!c.indoors) this._attention(ped, d, dx, dz, c);
            if (d < soloD && !ped.ai.talk && (ped.ai.phone || ped.ai.drunk > 0.3 || ped.ai.dog)) { solo = ped; soloD = d; }
            if (c.onFoot) {
                // Someone close glances up at you, and now and then says hello
                if (d < LIFE_CFG.GAZE_RANGE && !(ped.ai.gazeNext > this.time) && !ped.ai.talk && ped.state !== 'bar') {
                    ped.ai.gazeNext = this.time + 5 + this.rand() * 10;
                    if (this.rand() < 0.55) {
                        ped.ai.gazeT = 1.2 + this.rand() * 1.6;
                        ped.ai.gazeAt = null;
                        if (d < 3.5 && !c.gun && this.rand() < 0.3) {
                            this.bark(ped, c.night > 0.5 ? 'greetNight' : 'greet', { shout: false });
                            this.sys.emote(ped, this.rand() < 0.5 ? 'wave' : 'nod', 1.4);
                        }
                    }
                }
                if (c.gun) this._gunCheck(ped, d, dx, dz, c);
            }
        }
        // Everyone gets a turn at the bodies lying near them
        this._bodies(bodies, living);
        this._meet(walkers);
        this._pairs(c, parties, walkers);
        // Conversations
        if (this.nextTalk.size > 300) this.nextTalk.clear();
        for (const [key, members] of parties) {
            if (this.convos.size >= LIFE_CFG.CONVOS) break;
            if (members.length < 1 || this.nextTalk.get(key) > this.time) continue;
            const L = key && key.ai ? key : null;      // walking with a leader: they're the party's key
            if (L && !L.isDead && !L.ai.talk && !members.includes(L) && (L.state === 'walking' || L.state === 'idle' || L.state === 'crossing' || L.state === 'waiting_to_cross')) members.unshift(L);
            if (members.length < 2) continue;
            this._startConvo(key, members.slice(0, 4), c);
        }
        this._solo(solo, c);
        this._cheer(c, living);
        this._doing(c);
        this._moment(c, living);
    }

    /** What you keep doing: whoever's about gets a word in now and then. */
    _doing(c) {
        if (!c.doing || this.time < this.doingAt) return;
        const list = c.doing();
        // (one at a time, the first that's due: they're listed in order of how much it deserves a remark)
        for (const id of list) {
            if (this.noticeAt[id] > this.time) continue;
            if (this.notice(id)) { this.doingAt = this.time + LIFE_CFG.NOTICE_GAP; return; }
        }
    }

    /** One person near you: being stared at, followed, walked through; passing joggers, friendly dogs, a drunk's new best friend. */
    _attention(ped, d, dx, dz, c) {
        const ai = ped.ai, S = LIFE_CFG.SCAN;
        const only = { only: ped };
        if (c.inCar) {
            // A car creeping along beside them
            if (d < 7 && c.speed > 0.5 && c.speed < 4.5 && ped.state === 'walking') {
                ai.crawlT = (ai.crawlT || 0) + S;
                if (ai.crawlT > LIFE_CFG.CRAWL_TIME) { ai.crawlT = 0; this.notice('kerbCrawl', only); }
            } else ai.crawlT = 0;
            return;
        }
        if (!c.onFoot || ped.state === 'bar') return;
        this._filmed(ped, d, dx, dz, c);
        // Staring: first a word, then they've had enough
        if (c.view && !c.gun && !c.film && d < 6 && d > 0.5 && c.speed < 0.6 && (dx * c.view.x + dz * c.view.z) / d > LIFE_CFG.STARE_DOT) {
            ai.stareT = (ai.stareT || 0) + S;
            if (ai.stareT > LIFE_CFG.STARE_TIME) {
                ai.stareT = 0;
                ai.stares = (ai.stares || 0) + 1;
                if (ai.stares === 1) this.notice('staring', { ...only, force: true });
                else {
                    this.notice('stillStaring', { ...only, force: true });
                    this._later(1.2, () => { if (!ped.isDead && ped.state !== 'activity') this.sys.startle(ped, c.player.x, c.player.z, 'walkOff'); });
                    ai.stares = 0;
                }
            }
        } else ai.stareT = 0;
        // Following: staying on someone's heels
        if (ped.state === 'walking' && d < 4 && c.speed > 0.6) {
            ai.followT = (ai.followT || 0) + S;
            if (ai.followT > LIFE_CFG.FOLLOW_TIME) {
                ai.followT = 0;
                this.notice('followed', { ...only, force: true });
                ai.walkSpeed = Math.min(2.4, ai.walkSpeed * 1.35);
            }
        } else ai.followT = Math.max(0, (ai.followT || 0) - S);
        if (d < 3.2 && ai.jogger && ped.state === 'walking') this.notice('onYourLeft', only);
        else if (d < 3.5 && ai.dog) this.notice('dogFriendly', only);
        else if (d < 3 && ai.drunk > 0.3 && !ai.talk) this.notice('drunkFriend', only);
        else if (d < 4.5 && c.speed < 0.3 && !ai.talk && ped.state === 'walking' && !ai.phone && this.rand() < 0.04) this.notice('asks', only);
        // Walking through what they're doing
        const s = ai.act && ai.act.scene;
        if (s && d < 2.4) {
            const lines = WALK_THROUGH[s.key || s.type];
            if (lines && !(s.throughAt > this.time)) {
                s.throughAt = this.time + 14;
                ai.gazeT = 2.2;
                ai.gazeAt = null;
                if (ai.act.stay) this.bark(ped, `through:${s.key || s.type}`, { lines, force: true, shout: false });
                else {
                    this.bark(ped, `through:${s.key || s.type}`, { lines, force: true });
                    this.sys.emote(ped, 'shrug', 1.4);
                }
            }
        }
    }

    /** A phone pointed at them (c.film: the way its lens faces). A passing shot is fine; kept on them, and up close, they get mad. */
    _filmed(ped, d, dx, dz, c) {
        const ai = ped.ai, S = LIFE_CFG.SCAN, st = LIFE_CFG.FILM_STAGES;
        const on = c.film && d < LIFE_CFG.FILM_RANGE && d > 0.3 && (dx * c.film.x + dz * c.film.z) / d > LIFE_CFG.FILM_DOT;
        if (!on) {
            // (it wears off slowly, so panning away a moment doesn't reset them)
            ai.filmT = Math.max(0, (ai.filmT || 0) - S * 0.4);
            if (!ai.filmT) ai.filmStage = 0;
            return;
        }
        ai.filmT = (ai.filmT || 0) + S * (d < LIFE_CFG.FILM_CLOSE ? 2 : 1);
        const stage = ai.filmStage || 0;
        if (stage >= st.length || ai.filmT < st[stage]) return;
        ai.filmStage = stage + 1;
        ai.gazeT = 3;
        ai.gazeAt = null;
        const only = { only: ped, force: true };
        if (stage === 0) this.notice('filmed', only);
        else if (stage === 1) this.notice('filmedAngry', only);
        else {
            this.notice('filmedFed', only);
            if (ai.fighter && ped.state !== 'activity') {
                this._later(0.9, () => {
                    if (ped.isDead || ped.state === 'fleeing') return;
                    ai.fightTime = 0;
                    ai.punchCd = 0.6;
                    ped.state = 'fighting';
                });
            } else this._later(1.2, () => { if (!ped.isDead && ped.state !== 'activity') this.sys.startle(ped, c.player.x, c.player.z, 'walkOff'); });
        }
        if (c.onFilmed) c.onFilmed(ped, stage);
    }

    /** Something small and human happens to someone nearby, for no reason at all. */
    _moment(c, living) {
        this.momentT -= LIFE_CFG.SCAN;
        if (this.momentT > 0 || c.indoors) return;
        this.momentT = between(LIFE_CFG.MOMENT_GAP[0], LIFE_CFG.MOMENT_GAP[1], this.rand);
        const near = living.filter((p) => p.state !== 'fleeing' && p.state !== 'bar' && !p.ai.talk && !p.ai.chatKey && Math.hypot(p.mesh.position.x - c.player.x, p.mesh.position.z - c.player.z) < LIFE_CFG.MOMENT_RANGE);
        if (!near.length) return;
        const ped = near[Math.floor(this.rand() * near.length)], ai = ped.ai;
        const say = (key) => this.bark(ped, `m:${key}`, { lines: MOMENT_LINES[key], force: true, shout: false, range: 18 });
        const beside = near.find((q) => q !== ped && Math.hypot(q.mesh.position.x - ped.mesh.position.x, q.mesh.position.z - ped.mesh.position.z) < 5);
        const pause = (secs) => { if (ped.state === 'walking') { ped.state = 'idle'; ai.timer = secs; } };
        if (this.rand() < LIFE_CFG.SOLO_ACT && this._soloAct(ped, c, pause)) return;
        const r = this.rand();
        if (r < 0.2 && ped.state === 'walking') {
            // Catches a toe, flails, looks round to see who saw
            pause(2);
            this.sys.emote(ped, 'stumble', 0.9);
            this._later(0.95, () => { if (!ped.isDead) { this.sys.emote(ped, 'lookBack', 1); say('trip'); } });
        } else if (r < 0.42) {
            this.sys.emote(ped, 'sneeze', 1);
            this._later(0.55, () => { if (!ped.isDead) say('sneeze'); });
            if (beside) this._later(1.6, () => { if (!beside.isDead) this.bark(beside, 'm:blessYou', { lines: MOMENT_LINES.blessYou, force: true, shout: false, range: 18 }); });
        } else if (r < 0.58) {
            pause(4);
            this.sys.emote(ped, 'patPockets', 2.6);
            say('keys');
            if (this.rand() < 0.5) this._later(2.8, () => { if (!ped.isDead) { say('keysFound'); this.sys.emote(ped, 'facepalm', 1); } });
        } else if (r < 0.72) {
            // Yawns are catching
            this.sys.emote(ped, 'yawn', 1.8);
            if (this.rand() < 0.5) say('yawn');
            if (beside) this._later(1.5, () => { if (!beside.isDead) this.sys.emote(beside, 'yawn', 1.6); });
        } else if (r < 0.84 && c.onFoot) {
            // Waves at you, realises you aren't who they thought
            const d = Math.hypot(ped.mesh.position.x - c.player.x, ped.mesh.position.z - c.player.z);
            if (d < 4 || d > 13 || ped.state !== 'walking') return;
            pause(3.4);
            ai.gazeT = 3.2;
            ai.gazeAt = null;
            this.sys.emote(ped, 'wave', 1.5);
            say('wrongWave');
            this._later(1.7, () => { if (!ped.isDead) { say('wrongWaveOops'); this.sys.emote(ped, 'scratch', 1.5); } });
        } else if (r < 0.92) {
            pause(2.2);
            this.sys.emote(ped, 'watch', 1.8);
            say('watch');
        } else {
            pause(2.5);
            this.sys.emote(ped, 'lookUp', 2.2);
            say('sky');
        }
    }

    /** Can this person do act A now (its time of day, who it's for)? */
    _fits(A, ped, night) {
        if ((A.w === 'day' && night > 0.5) || (A.w === 'night' && night <= 0.5)) return false;
        return !A.who || A.who.includes(ped.style);
    }

    _pick(list, ok) {
        const fit = list.filter(ok);
        return fit.length ? fit[Math.floor(this.rand() * fit.length)] : null;
    }

    /** A line spoken if the voice is free, else just the bubble. */
    _sayLine(ped, key, lines) {
        if (!ped || ped.isDead) return false;
        return this.bark(ped, key, { lines, force: true, range: 22 }) || this.bark(ped, key, { lines, force: true, shout: false, range: 22 });
    }

    /** Something from SOLO_ACTS. @returns {boolean} done */
    _soloAct(ped, c, pause) {
        const night = c.night || 0;
        const S = this._pick(SOLO_ACTS, (A) => this._fits(A, ped, night) && (!A.walking || ped.state === 'walking'));
        if (!S) return false;
        if (S.pause) pause(S.pause);
        this.sys.emote(ped, S.emote, 1.8);
        this._sayLine(ped, `s:${S.id}`, S.lines);
        if (S.then) this._later(1.9, () => { if (!ped.isDead && ped.state !== 'fleeing') { this.sys.emote(ped, S.then[0], 1.7); this._sayLine(ped, `s:${S.id}:2`, S.then[1]); } });
        this.acted++;
        return true;
    }

    /** Now and then two people near you do something together: two of a group, or two strangers passing. */
    _pairs(c, parties, walkers) {
        this.pairT -= LIFE_CFG.SCAN;
        if (this.pairT > 0 || c.indoors) return;
        this.pairT = between(LIFE_CFG.PAIR_GAP[0], LIFE_CFG.PAIR_GAP[1], this.rand);
        const near = (p) => Math.hypot(p.mesh.position.x - c.player.x, p.mesh.position.z - c.player.z) < LIFE_CFG.PAIR_RANGE;
        const groups = [...parties.values()].filter((m) => m.length >= 2 && near(m[0]) && m.every((p) => p.state !== 'bar'));
        if (groups.length && this.rand() < 0.6) {
            const g = groups[Math.floor(this.rand() * groups.length)];
            const i = Math.floor(this.rand() * g.length), j = (i + 1 + Math.floor(this.rand() * (g.length - 1))) % g.length;
            if (this.pairAct(g[i], g[j], 'friends', c)) return;
        }
        for (let i = 0; i < walkers.length; i++) {
            const a = walkers[i];
            if (!near(a) || a.ai.chatKey) continue;
            for (let j = i + 1; j < walkers.length; j++) {
                const b = walkers[j];
                if (b.ai.chatKey || b.ai.leader === a || a.ai.leader === b) continue;
                if (Math.hypot(a.mesh.position.x - b.mesh.position.x, a.mesh.position.z - b.mesh.position.z) > 5) continue;
                if (this.pairAct(a, b, 'strangers', c)) return;
            }
        }
    }

    /**
     * Two people do one of PAIR_ACTS (`rel` 'friends' | 'strangers'; strangers stop walking for it). @returns its id, or null
     */
    pairAct(a, b, rel, c = this.ctx || {}) {
        const night = c.night || 0;
        const A = this._pick(PAIR_ACTS, (P) => (P.rel === rel || P.rel === 'any') && this._fits(P, a, night) && (!P.who || P.who.includes(b.style)));
        if (!A) return null;
        const secs = A.steps.length * LIFE_CFG.STEP_GAP + 1;
        for (const [p, q] of [[a, b], [b, a]]) {
            if (p.state === 'walking' || p.state === 'idle') {
                p.state = 'idle';
                p.ai.timer = secs;
                p.ai.chatWith = q;
            }
            p.ai.gazeT = secs;
            p.ai.gazeAt = q.mesh.position;
        }
        A.steps.forEach(([who, emote, lines], i) => this._later(0.2 + i * LIFE_CFG.STEP_GAP + this.rand() * 0.25, () => {
            const ps = who === 'both' ? [a, b] : [who === 'a' ? a : b];
            if (ps.some((p) => p.isDead || p.state === 'fleeing' || p.state === 'fighting')) return;
            for (const p of ps) if (emote) this.sys.emote(p, emote, 1.5);
            this._sayLine(ps[0], `p:${A.id}:${i}`, lines);
        }));
        this.acted++;
        return A.id;
    }

    _gunCheck(ped, d, dx, dz, c) {
        const ai = ped.ai;
        if (ped.state === 'fleeing' || ped.state === 'fighting' || ped.state === 'bar' || ped.style === 'snag' || ped.style === 'cop') return;
        if (c.aim && d < LIFE_CFG.AIM_RANGE && d > 0.01 && (dx * c.aim.x + dz * c.aim.z) / d > LIFE_CFG.AIM_DOT) {
            ai.aimT = (ai.aimT || 0) + LIFE_CFG.SCAN;
            if (ai.aimT >= LIFE_CFG.AIM_TIME) {
                ai.aimT = 0;
                this.bark(ped, 'aimedAt', { force: true });
                if (this.rand() < 0.3) this.screamFn(ped, 0.05);
                this.sys.startle(ped, c.player.x, c.player.z, 'aim');
                return;
            }
        } else ai.aimT = 0;
        if (d < LIFE_CFG.GUN_RANGE && !ai.gunNoticed) {
            ai.gunNoticed = true;
            ai.gazeT = 2.5;
            ai.gazeAt = null;
            this.bark(ped, 'gunSeen', { shout: false });
            this.sys.emote(ped, 'handsUp', 1.5);
            if (this.rand() < 0.5) this._later(0.9, () => { if (!ped.isDead) this.sys.startle(ped, c.player.x, c.player.z, 'walkOff'); });
        }
    }

    _bodies(bodies, living) {
        const amb = this.ambulance;
        for (const body of bodies) {
            const b = body.mesh.position;
            // (an ambulance is on its way, or already here: nobody points this one out any more)
            if (amb && amb.covers(b.x, b.z)) continue;
            for (const ped of living) {
                const ai = ped.ai;
                if (ai.sawBody || ped.state === 'fleeing' || ped.state === 'bar') continue;
                if (Math.hypot(ped.mesh.position.x - b.x, ped.mesh.position.z - b.z) > LIFE_CFG.BODY_RANGE) continue;
                ai.sawBody = true;
                ai.gazeT = 3;
                ai.gazeAt = { x: b.x, z: b.z };
                // (always heard: someone else's shout a moment before, or their own last remark, mustn't swallow it)
                this.bark(ped, 'sawBody', { force: true, urgent: true });
                this.sys.emote(ped, 'coverMouth', 2.6);
                if (amb && amb.call(b.x, b.z)) {
                    // the first to see it calls 911 (one call does for every body round here)
                    this._later(1.6, () => { if (!ped.isDead) this.sys.startle(ped, b.x, b.z, 'ambulance', body); });
                    break;
                }
                if (this.rand() < 0.6) this._later(1.8, () => { if (!ped.isDead) this.sys.startle(ped, b.x, b.z, 'body', body); });
            }
        }
    }

    /** Two people walking past each other: a nod, and now and then they stop and talk. */
    _meet(walkers) {
        for (let i = 0; i < walkers.length; i++) {
            const a = walkers[i];
            if (a.ai.metAt > this.time) continue;
            for (let j = i + 1; j < walkers.length; j++) {
                const b = walkers[j];
                if (b.ai.metAt > this.time || b.ai.leader === a || a.ai.leader === b) continue;
                if (Math.hypot(a.mesh.position.x - b.mesh.position.x, a.mesh.position.z - b.mesh.position.z) > LIFE_CFG.MEET_RANGE) continue;
                a.ai.metAt = b.ai.metAt = this.time + 25;
                // Head on: the little dance, both stepping the same way, then the same way again
                const ya = a.ai.yaw - b.ai.yaw;
                if (Math.cos(ya) < -0.8 && this.rand() < 0.45) {
                    const ex = Math.cos(a.ai.yaw), ez = -Math.sin(a.ai.yaw);
                    for (const p of [a, b]) {
                        p.state = 'idle';
                        p.ai.timer = 1.9;
                        p.ai.sidestep = { t: 0, ex, ez };
                    }
                    this.bark(a, 'm:excuse', { lines: MOMENT_LINES.excuse, force: true, shout: false, range: 18 });
                    this._later(0.9, () => { if (!b.isDead) this.bark(b, 'm:excuse', { lines: MOMENT_LINES.excuse, force: true, shout: false, range: 18 }); });
                    this.sys.emote(a, 'shrug', 1.6);
                    this.sys.emote(b, 'shrug', 1.6);
                    break;
                }
                if (this.rand() > 0.35) break;
                a.ai.gazeT = b.ai.gazeT = 1.4;
                a.ai.gazeAt = b.mesh.position;
                b.ai.gazeAt = a.mesh.position;
                const r = this.rand();
                this.sys.emote(a, r < 0.5 ? 'nod' : 'wave', 1.3);
                this.sys.emote(b, r < 0.5 ? 'nod' : 'wave', 1.3);
                if (this.rand() < LIFE_CFG.MEET_CHANCE * 6) {
                    const key = `m${a.index}`, secs = 9 + this.rand() * 9;
                    for (const [p, q] of [[a, b], [b, a]]) {
                        p.state = 'idle';
                        p.ai.timer = secs;
                        p.ai.chatKey = key;
                        p.ai.chatWith = q;
                    }
                    this.nextTalk.delete(key);
                }
                break;
            }
        }
    }

    _solo(ped, c) {
        this.soloT -= LIFE_CFG.SCAN;
        if (this.soloT > 0 || !ped) return;
        this.soloT = between(LIFE_CFG.SOLO_GAP[0], LIFE_CFG.SOLO_GAP[1], this.rand);
        if (ped.state === 'fleeing') { this.bark(ped, 'scared'); return; }
        const kind = ped.ai.drunk > 0.3 ? 'drunk' : ped.ai.dog ? 'dogTalk' : 'phoneTalk';
        if (this.bark(ped, kind, { shout: false, range: 12 })) ped.ai.sayT = 2.5;
    }

    _cheer(c, living) {
        this.cheerT -= LIFE_CFG.SCAN;
        if (this.cheerT > 0) return;
        this.cheerT = between(LIFE_CFG.CHEER_GAP[0], LIFE_CFG.CHEER_GAP[1], this.rand);
        const happy = living.filter((p) => p.state === 'activity' && p.ai.act && p.ai.act.scene && (p.ai.act.scene.music || p.ai.act.scene.type === 'party') && !p.ai.talk);
        if (!happy.length) return;
        const p = happy[Math.floor(this.rand() * happy.length)];
        this.sys.emote(p, 'cheer', 1.6);
        this.bark(p, 'cheer');
        const q = happy[Math.floor(this.rand() * happy.length)];
        if (q !== p) this.sys.emote(q, 'cheer', 1.3);
    }

    // --------------------------------------------------------------------------------------------
    // Conversations
    // --------------------------------------------------------------------------------------------
    _startConvo(key, members, c) {
        const conv = pickConversation(this._tagsOf(members[0], c), c.night || 0, this.rand);
        const cv = { key, members, conv, i: -1, t: 0.2 + this.rand() * 0.8, speaker: null };
        for (const m of members) m.ai.talk = cv;
        this.convos.add(cv);
    }

    _tickConvo(cv, dt, c) {
        // Whoever dropped out (ran, got hit, got talked to): mid-sentence, and that's the end of what they were saying
        for (let i = cv.members.length - 1; i >= 0; i--) {
            const m = cv.members[i];
            if (m.isDead || !m.mesh || !CHATTY.has(m.state)) {
                if (cv.speaker === m) { if (m.state !== 'talking') this.cutFn(m); cv.speaker = null; }
                m.ai.talk = null;
                cv.members.splice(i, 1);
            }
        }
        if (cv.members.length < 2) { this._endConvo(cv); return; }
        const p = cv.members[0].mesh.position;
        if (c.quiet || Math.hypot(p.x - c.player.x, p.z - c.player.z) > LIFE_CFG.CONVO_DROP) { this._endConvo(cv); return; }
        cv.t -= dt;
        if (cv.t > 0) {
            // (the gap after a line: nobody's mouth moving)
            if (cv.t < 0.25) cv.speaker = null;
            return;
        }
        cv.i++;
        const lines = cv.conv.l;
        if (cv.i >= lines.length) {
            const e = cv.conv.e;
            if (e) for (const m of cv.members) this.sys.emote(m, e, e === 'laugh' ? 1.6 + this.rand() : 1.3);
            this._endConvo(cv);
            return;
        }
        const speaker = cv.members[cv.i % cv.members.length];
        cv.speaker = speaker;
        const text = lines[cv.i];
        const secs = 0.9 + text.length * 0.065;
        cv.t = secs + 0.25 + this.rand() * 0.35;
        this.sayFn(speaker, text, { shout: false, secs: secs + 0.2 });
        this.spoke++;
        for (const m of cv.members) if (m !== speaker && this.rand() < 0.3) this.sys.emote(m, 'nod', 1);
    }

    _endConvo(cv) {
        if (!this.convos.delete(cv)) return;
        for (const m of cv.members) {
            m.ai.talk = null;
            m.ai.speaking = false;
            if (m.ai.chatKey === cv.key) m.ai.timer = Math.min(m.ai.timer, 0.5);   // two who stopped to chat walk on
        }
        this.nextTalk.set(cv.key, this.time + between(LIFE_CFG.CONVO_GAP[0], LIFE_CFG.CONVO_GAP[1], this.rand));
    }

    stats() { return { convos: this.convos.size, spoke: this.spoke, acted: this.acted, pending: this.pending.length }; }
}
