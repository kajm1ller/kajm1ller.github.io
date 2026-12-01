/**
 * js/game/vlogger.js
 *
 * Kaj's vlog commentary while he films with the phone's Camera app (no three.js / DOM; test test/unit/vlogger.test.js).
 * `start()` says one of the intros ("Hey guys, today we're going to be doing a vlog..."), then:
 *  - `event(kind, data)` reacts to what just happened (a shot, a kill, a crash, the cops called...): the line from
 *    vlogLines.js for it, its slots filled from `data` ({who}, {weapon}, {car}...), queued by priority; a run of kills
 *    becomes a spree line; each kind has its own cooldown,
 *  - `update(dt, state)` notices what changes by itself (going fast, airborne, stars going up or gone, getting hurt,
 *    getting in a car, the police's tier) and, with nothing to react to for a while, talks about what you're doing
 *    (walking down {street}, driving the {car}, holding the {weapon}, being high, the night, the rain),
 *  - `stop()` says an outro.
 * Every line comes from a shuffled deck per kind (all of them before any repeats). `say(text)` is the voice; it says
 * whether it's speaking, `speaking()` whether it still is.
 */

import { VLOG_LINES } from './vlogLines.js';
import { TALK, OPENERS, CLOSERS, PLANS, STORIES, CHATTERS, COMMENTS } from './vlogTalk.js';

// how long each talk topic rests after it's used (s)
const TALK_REST = { street: 22, district: 45, place: 30, walk: 10, stand: 12, drive: 10, fast: 12, weather: 40, time: 50, people: 12, alone: 40,
    holding: 35, recap: 40, money: 60, plan: 25, story: 30, chatter: 18, filler: 0,
    walmart: 12, walmartLot: 25, bizFood: 30, bizGas: 30, bizBank: 30, bizCar: 30, bizStore: 30 };
// which talk topic a business is (game.html businessNear's kind)
const BIZ_TOPIC = { walmart: 'walmart', walmartLot: 'walmartLot', food: 'bizFood', gas: 'bizGas', bank: 'bizBank', car: 'bizCar', store: 'bizStore' };
const pick = (a, rand) => a[Math.floor(rand() * a.length)];
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

// how much a kind matters (a higher one jumps the queue and cuts off idle talk) and how often it may be said (s)
const KINDS = {
    intro: [10, 0], outro: [10, 0], died: [10, 0], busted: [9, 0],
    kill: [8, 2], headshot: [8, 2], killCop: [9, 3], spree: [9, 4], headPop: [8, 3], runOver: [8, 3],
    bigCrash: [8, 4], carBoom: [8, 5], called: [8, 15], wanted: [8, 10], moreStars: [7, 8], swat: [7, 20], military: [7, 20], fbi: [7, 20],
    hit: [6, 4], knockout: [7, 5], punch: [5, 6], crash: [6, 5], explosion: [6, 8], carjack: [7, 6], fire: [7, 6], lightning: [6, 8],
    escaped: [7, 10], hurt: [5, 8], lowHealth: [6, 25], imogen: [7, 30], chinese: [7, 30], tornado: [7, 30], pole: [5, 8],
    weed: [5, 20], smoke: [4, 25], coke: [5, 20], crack: [5, 20], meth: [5, 20], heroin: [5, 20], fentanyl: [5, 20], ketamine: [5, 20],
    lsd: [5, 20], shrooms: [5, 20], dmt: [6, 20], salvia: [6, 20], lean: [5, 20], gas: [5, 20], drink: [4, 14], food: [3, 14],
    enterCar: [4, 20], plane: [5, 20], fast: [4, 18], jump: [5, 6], shootAir: [3, 14], money: [3, 20], swim: [3, 30],
    selfie: [4, 4], rear: [3, 4], filmedAsk: [4, 12], filmedMad: [6, 6],
    // what the rear camera's pointed at (game.html vlogSights)
    seeBody: [6, 8], seeHeadless: [7, 8], seeBurning: [7, 8], seeImogen: [6, 40], seeWeird: [5, 10], seeShow: [4, 12], seeRow: [5, 12],
    seeCarFire: [6, 10], seeWreck: [5, 12], seeNiceCar: [4, 10], seeOddCar: [4, 15], seeCopCar: [4, 15], seeCop: [4, 15], seeMedic: [5, 15],
    seeSnag: [3, 25], seeDrunk: [3, 20], seeDog: [3, 25],
    walk: [1, 0], stand: [1, 0], drive: [1, 0], night: [1, 90], rain: [1, 90], armed: [1, 45], high: [2, 30], drunk: [2, 30],
    onWeed: [2, 25], onWeedHard: [2, 18], onStim: [2, 25], onStimHard: [2, 18], onMeth: [2, 15], onMethHard: [2, 8], onOpioid: [2, 25], onOpioidHard: [2, 18],
    onKetamine: [2, 25], onKetamineHard: [2, 18], onPsych: [2, 25], onPsychHard: [2, 18], onDrunk: [2, 25], onDrunkHard: [2, 18],
    enterWalmart: [5, 60]
};

/** A deck that deals every line once (shuffled) before any repeats, never the same one twice running. */
class Deck {
    constructor(lines, rand) { this.lines = lines; this.rand = rand; this.left = []; this.last = null; }
    deal(ok) {
        for (let tries = 0; tries < 2; tries++) {
            if (!this.left.length) {
                this.left = this.lines.slice();
                for (let i = this.left.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [this.left[i], this.left[j]] = [this.left[j], this.left[i]]; }
                if (this.left.length > 1 && this.left[this.left.length - 1] === this.last) this.left.unshift(this.left.pop());
            }
            for (let i = this.left.length - 1; i >= 0; i--) {
                if (ok(this.left[i])) { const L = this.left.splice(i, 1)[0]; this.last = L; return L; }
            }
            this.left = [];
        }
        return null;
    }
}

const SLOT = /\{(\w+)\}/g;
/** The line with its slots filled from `d`, or null if one of them can't be. */
export function fillLine(line, d) {
    let ok = true;
    const out = line.replace(SLOT, (m, k) => {
        const v = d[k];
        if (v === undefined || v === null || v === '') { ok = false; return m; }
        return String(v);
    });
    if (!ok) return null;
    // ("{who}'s" at the start of a sentence: capitalised)
    return out.replace(/(^|[.!?] )([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

// About half the lines laugh: one haha or lol somewhere in it (the start, after the first sentence, or the end)
const LAUGH_START = ['Haha,', 'Hahaha,', 'Lol,', 'Haha okay,'];
const LAUGH_END = ['haha', 'lol', 'hahaha', 'LOL'];
export const LAUGH_CHANCE = 0.3;      // (of the lines that don't laugh already)
const HAS_LAUGH = /\b(a?ha(ha)+|lol|lmao)\b/i;
/** The line with a laugh in it (one already there is kept). */
export function laugh(text, rand = Math.random, { front = true, chance = 1 } = {}) {
    if (HAS_LAUGH.test(text) || rand() >= chance) return text;
    const r = rand();
    // (a line cut off mid-word, dying: the laugh can only go first)
    if (/-$/.test(text) || (front && r < 0.38)) {
        const w = LAUGH_START[Math.floor(rand() * LAUGH_START.length)];
        return `${w} ${text.charAt(0).toLowerCase() === 'i' && /^I\b/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1)}`;
    }
    const w = LAUGH_END[Math.floor(rand() * LAUGH_END.length)];
    const cut = text.search(/[.!?] /);
    if ((r < 0.62 || !front) && cut > 0) {
        // after the first sentence: "Oh my god guys we crashed! Hahaha. Is everyone okay?"
        return `${text.slice(0, cut + 1)} ${w.charAt(0).toUpperCase() + w.slice(1)}.${text.slice(cut + 1)}`;
    }
    return /[.!?]$/.test(text) ? `${text.slice(0, -1)} ${w}${text.slice(-1)}` : `${text} ${w}`;
}

/** Who someone is, for a line: "this old lady", "this college kid", "this cop"... from their style and sex. */
export function describe(p) {
    if (!p) return null;
    const f = !!p.female, s = p.style || 'adult';
    const pick = (a) => a[Math.abs(p.seed || 0) % a.length];
    const noun = s === 'older' ? (f ? pick(['old lady', 'grandma', 'old woman']) : pick(['old man', 'grandpa', 'old dude']))
        : s === 'student' ? (f ? pick(['college girl', 'student']) : pick(['college kid', 'frat guy', 'student']))
        : s === 'partier' ? (f ? pick(['party girl', 'drunk girl']) : pick(['party dude', 'drunk guy']))
        : s === 'athlete' ? (f ? 'jogger lady' : 'jogger')
        : s === 'cop' ? 'cop' : s === 'snag' ? 'Snag driver' : s === 'medic' ? 'paramedic' : s === 'bouncer' ? 'bouncer'
        : s === 'worker' ? 'worker' : s === 'shopper' ? (f ? 'shopper lady' : 'shopper') : s === 'officer' ? 'police officer'
        : (f ? pick(['lady', 'woman', 'girl']) : pick(['dude', 'guy', 'man']));
    return 'this ' + noun;
}

export class Vlogger {
    /** @param {{ say: (text: string) => boolean, speaking?: () => boolean, rand?: () => number }} o */
    constructor(o) {
        this.o = o;
        this.rand = o.rand || Math.random;
        this.decks = {};
        for (const k in VLOG_LINES) this.decks[k] = new Deck(VLOG_LINES[k], this.rand);
        this.reset();
    }

    reset() {
        this.on = false;
        this.queue = [];             // { kind, text, prio, t }
        this.cool = {};              // kind -> seconds until it may be said again
        this.quiet = 0;              // seconds since the last line ended
        this.idleIn = 1;
        this.kills = [];             // times of recent kills
        this.t = 0;
        this.prev = null;
        this.lines = 0;
        this.log = [];
        this.stats = { kills: 0, hits: 0, punches: 0, crashes: 0, runOver: 0, carjacks: 0, booms: 0, stars: 0, drugs: [] };
        this.topicRest = {};
        this.lastTopic = null;
    }

    /** What's happened so far, as a phrase ("killed 3 people, crashed twice and done coke and weed"), or null. */
    recap() {
        const S = this.stats, bits = [];
        if (S.kills) bits.push(`killed ${plural(S.kills, 'person', 'people')}`);
        if (S.runOver) bits.push(`run over ${plural(S.runOver, 'person', 'people')}`);
        if (S.punches) bits.push(`punched ${plural(S.punches, 'person', 'people')}`);
        if (S.crashes) bits.push(`crashed ${times(S.crashes)}`);
        if (S.carjacks) bits.push(`stolen ${plural(S.carjacks, 'car', 'cars')}`);
        if (S.booms) bits.push('blown stuff up');
        if (S.stars) bits.push(`had ${S.stars} stars on us`);
        if (S.drugs.length) bits.push(`done ${S.drugs.slice(-3).join(' and ')}`);
        if (!bits.length) return null;
        const b = bits.slice(0, 3);
        return b.length === 1 ? b[0] : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`;
    }

    /** Something to say about what's around (never runs dry): a topic that fits, its line, sometimes an opener and a closer. */
    talk(st) {
        const r = this.rand, d = {
            street: st.street, district: st.district, place: st.place, car: st.car, mph: st.speed ? Math.round(st.speed * 2.237) : undefined,
            weather: st.weather, clock: st.clock, time: st.time, who: st.nearWho, count: st.people, item: st.item, money: st.money,
            biz: st.biz && st.biz.name, recap: this.recap(), plan: pick(PLANS, r), story: pick(STORIES, r), chatter: pick(CHATTERS, r), comment: pick(COMMENTS, r)
        };
        const want = [];
        const add = (t, w) => { if ((this.topicRest[t] || 0) <= 0 && t !== this.lastTopic) want.push([t, w]); };
        if (st.street) add('street', 3);
        if (st.district) add('district', 1);
        if (st.biz && BIZ_TOPIC[st.biz.kind]) add(BIZ_TOPIC[st.biz.kind], st.biz.kind === 'walmart' ? 4 : 2.5);
        if (st.place) add('place', 2.5);
        if (st.driving) add((st.speed || 0) > 22 ? 'fast' : 'drive', 3); else add(st.moving ? 'walk' : 'stand', 2);
        if (st.weather) add('weather', 1.5);
        if (st.clock) add('time', 1);
        if (st.nearWho) add('people', 2.5); else if (!st.driving) add('alone', 0.7);
        if (st.item) add('holding', 1.2);
        if (d.recap) add('recap', 1.8);
        if (st.money) add('money', 0.5);
        add('plan', 1.2); add('story', 1); add('chatter', 1.3); add('filler', 2);
        let tot = 0;
        for (const [, w] of want) tot += w;
        let x = r() * tot, topic = 'filler';
        for (const [t, w] of want) { if ((x -= w) <= 0) { topic = t; break; } }
        let line = null, tpl = '';
        for (let k = 0; k < 6 && !line; k++) { tpl = pick(TALK[topic], r); line = fillLine(tpl, d); }
        if (!line) { topic = 'filler'; tpl = line = pick(TALK.filler, r); }
        // (fillLine capitalises; after an opener only a name keeps its capital)
        const keepCap = /^\{(street|district|place|chatter|car|biz)\}/.test(tpl) || /^I\b/.test(line);
        this.topicRest[topic] = TALK_REST[topic] || 0;
        this.lastTopic = topic;
        let text = line;
        if (r() < 0.5) text = `${pick(OPENERS, r)} ${keepCap ? text : text.charAt(0).toLowerCase() + text.slice(1)}`;
        text = cap(text);
        if (!/[.!?]$/.test(text)) text += r() < 0.3 ? '!' : '.';
        if (r() < 0.3) text += ` ${pick(CLOSERS, r)}`;
        return { topic, text };
    }

    start(d = {}) {
        this.reset();
        this.on = true;
        this._push('intro', d, true);
    }

    stop(d = {}) {
        if (!this.on) return;
        this.queue.length = 0;
        this._push('outro', d, true);
        this._flush(true);
        this.on = false;
    }

    /** Something happened: `kind` (a key of vlogLines.js), `data` the slots. */
    event(kind, data = {}) {
        if (!this.on || !VLOG_LINES[kind]) return false;
        const S = this.stats;
        if (kind === 'kill' || kind === 'headshot' || kind === 'killCop' || kind === 'headPop') S.kills++;
        else if (kind === 'runOver') S.runOver++;
        else if (kind === 'punch' || kind === 'knockout') S.punches++;
        else if (kind === 'crash' || kind === 'bigCrash') S.crashes++;
        else if (kind === 'carjack') S.carjacks++;
        else if (kind === 'carBoom' || kind === 'explosion') S.booms++;
        if (data.drug && !['drink', 'food'].includes(kind)) { const n = String(data.drug).replace(/\s*\(.*\)/, '').toLowerCase(); if (!S.drugs.includes(n)) S.drugs.push(n); }
        if (kind === 'kill' || kind === 'headshot' || kind === 'killCop' || kind === 'runOver' || kind === 'headPop') {
            // a run of them is a spree (from the third in 12 s)
            this.kills = this.kills.filter((t) => this.t - t < 12);
            this.kills.push(this.t);
            this.total = (this.total || 0) + 1;
            if (this.kills.length >= 3) return this._push('spree', Object.assign({}, data, { n: this.total }));
        }
        return this._push(kind, data);
    }

    _push(kind, data, force = false) {
        const [prio, cd] = KINDS[kind] || [3, 10];
        if (!force && (this.cool[kind] || 0) > 0) return false;
        const d = Object.assign({}, data);
        if (d.female !== undefined) {
            d.They = d.female ? 'She' : 'He'; d.they = d.female ? 'she' : 'he'; d.them = d.female ? 'her' : 'him';
        } else { d.They = d.They || 'This person'; d.they = d.they || 'this person'; d.them = d.them || 'them'; }   // (the lines are written for he / she: "{They}'s")
        const deck = this.decks[kind];
        let text = null;
        const line = deck.deal((L) => (text = fillLine(L, d)) !== null);
        if (!line) return false;
        text = laugh(fillLine(line, d), this.rand, { front: kind !== 'intro', chance: LAUGH_CHANCE });
        this.cool[kind] = cd;
        // one waiting line at a time per priority band: a more important one replaces a less important one
        this.queue = this.queue.filter((q) => q.prio >= prio && this.t - q.t < 5).slice(0, 1);
        this.queue.push({ kind, text, prio, t: this.t });
        this.queue.sort((a, b) => b.prio - a.prio);
        return true;
    }

    _queue(kind, text, prio) {
        this.queue.push({ kind, text, prio, t: this.t });
        this.queue.sort((a, b) => b.prio - a.prio);
        return true;
    }

    _flush(force = false) {
        const speaking = this.o.speaking ? this.o.speaking() : false;
        // (stale reactions dropped: said late, they'd be about something long over)
        this.queue = this.queue.filter((q) => q.prio <= 2 || q.kind === 'intro' || q.kind === 'outro' || this.t - q.t < 3);
        if (!this.queue.length || (speaking && !force && !(this.queue[0].prio >= 4 && this.cur && this.cur.prio <= 2))) return;
        const q = this.queue.shift();
        this.cur = q;
        this.lines++;
        this.log.push(q.text);
        if (this.log.length > 40) this.log.shift();
        this.o.say(q.text, q);
        this.quiet = 0;
        // (he's never quiet for long: the next thing a moment after this one's said)
        this.idleIn = 0.35 + this.rand() * 0.8;
    }

    /**
     * @param {{ foot?: boolean, moving?: boolean, driving?: boolean, plane?: boolean, car?: string, speed?: number, airborne?: boolean,
     *   street?: string, weapon?: string, armed?: boolean, night?: boolean, rain?: boolean, stars?: number, tier?: number,
     *   health?: number, high?: boolean, drunk?: boolean, buzz?: { kind: string, tier: number }, swimming?: boolean, time?: string }} s
     */
    update(dt, s = {}) {
        if (!this.on) return;
        this.t += dt;
        for (const k in this.cool) this.cool[k] = Math.max(0, this.cool[k] - dt);
        for (const k in this.topicRest) this.topicRest[k] = Math.max(0, this.topicRest[k] - dt);
        const p = this.prev || s;
        const base = { street: s.street, car: s.car, weapon: s.weapon, time: s.time, stars: s.stars, mph: s.speed ? Math.round(s.speed * 2.237) : undefined };
        // what changed on its own
        if (s.driving && !p.driving) this._push(s.plane ? 'plane' : 'enterCar', base);
        if (s.driving && (s.speed || 0) > 28) this._push('fast', base);
        if (s.airborne && !p.airborne && (s.speed || 0) > 8) this._push('jump', base);
        if ((s.stars || 0) > this.stats.stars) this.stats.stars = s.stars;
        if ((s.stars || 0) > 0 && !(p.stars > 0)) this._push('wanted', base);
        else if ((s.stars || 0) > (p.stars || 0)) this._push('moreStars', base);
        if (!(s.stars > 0) && p.stars > 0 && !s.busted) this._push('escaped', base);
        if ((s.tier || 0) > (p.tier || 0) && s.stars > 0) this._push(['wanted', 'swat', 'military', 'fbi'][Math.min(3, s.tier)], base);
        if (s.health !== undefined && p.health !== undefined && s.health < p.health - 6 && s.health > 0) this._push('hurt', base);
        if (s.health !== undefined && s.health < 30 && s.health > 0 && !(p.health < 30)) this._push('lowHealth', base);
        if (s.swimming && !p.swimming) this._push('swim', base);
        this.prev = Object.assign({}, s);
        // nothing to react to for a while: talk about what's going on
        const speaking = this.o.speaking ? this.o.speaking() : false;
        if (!speaking) this.quiet += dt;
        if (!this.queue.length && !speaking && this.quiet > this.idleIn) {
            const r = this.rand();
            // (what you're on, by kind and how far gone: game.html passes DrugEffects.buzz)
            const b = s.buzz, onKind = b ? `on${b.kind.charAt(0).toUpperCase()}${b.kind.slice(1)}${b.tier > 1 ? 'Hard' : ''}` : null;
            const mood = s.stars > 0 && r < 0.3 ? 'wanted'
                : onKind && r < (b.tier > 1 ? 0.5 : 0.3) && (this.cool[onKind] || 0) <= 0 ? onKind
                : s.high && r < 0.3 ? 'high'
                : s.drunk && r < 0.3 ? 'drunk'
                : s.armed && r < 0.08 ? 'armed'
                : s.night && r < 0.05 ? 'night'
                : s.rain && r < 0.06 ? 'rain' : null;
            if (!mood || !this._push(mood, base)) {
                const t = this.talk(s);
                this._queue('talk', laugh(t.text, this.rand, { chance: LAUGH_CHANCE }), 1);
            }
            this.quiet = 0;
        }
        this._flush();
    }
}
