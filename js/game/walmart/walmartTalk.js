/**
 * Talking to Walmart's people (STREET TALK in game.html: hold right click on one, E greets, F angers).
 * Workers hate it here and answer like it; shoppers are just trying to get their shopping done.
 * Your anger at a worker now and then is telling them to kill themselves (`you.kysWorker`), and they take it
 * the way someone eight hours into a shift would.
 *
 * WalmartTalk is the conversation one person keeps: hello, a bit of talk, goodbye on the friendly road; heat on
 * the angry one (they argue, walk off, run, or a tough one swings). Same reply shape as streetTalk.js
 * ({ you, they, act, emote, parts }), so game.html runs both the same way. No DOM; test walmartTalk.test.js.
 */

export const WM_TALK = Object.freeze({
    you: {
        helloWorker: [
            'Hey. You work here?',
            'Hi. How\'s the shift going?',
            'Hey, nice vest.',
            'Hello. Got a second?',
            'Hey, how\'s it going?',
            'Hi there. Busy day?',
        ],
        helloShopper: [
            'Hey, how\'s it going?',
            'Hi. Finding everything okay?',
            'Hey there.',
            'Morning. Or whatever time it is in here.',
            'Hey. Crazy in here today, huh?',
        ],
        followWorker: [
            'So how long have you worked here?',
            'Do you actually like working here?',
            'Where would I find the batteries?',
            'Is it always this busy?',
            'What\'s the worst part of the job?',
            'They treating you alright?',
        ],
        followShopper: [
            'Getting anything good?',
            'Do you know where they moved the cereal?',
            'You come here a lot?',
            'Is the line always this long?',
            'Find any deals?',
        ],
        wrap: [
            'Alright, I\'ll let you get back to it.',
            'Cool. Have a good one.',
            'Okay, take it easy.',
            'Alright. See you around.',
        ],
        again: [
            'Hey, me again.',
            'Sorry, one more thing.',
            'Hey. Still here?',
        ],
        angerWorker: [
            'Do your job, man.',
            'You\'re the worst employee I\'ve ever seen.',
            'Nice vest. Did it come with a brain?',
            'Imagine working at Walmart. Couldn\'t be me.',
            'Hey, go stock something, you useless piece of shit.',
            'Can I talk to someone who actually works here?',
            'You look like you peaked in the self-checkout line.',
            'Is this your dream job? Be honest.',
            'Fourteen bucks an hour and you can\'t even fake a smile.',
            'Get out of my way, blue vest.',
        ],
        kysWorker: [
            'Go kill yourself.',
            'Do everyone a favor and kill yourself.',
            'Honestly? Just kill yourself.',
            'Kill yourself. You work at Walmart anyway.',
            'Why don\'t you go kill yourself in the back.',
        ],
        angerShopper: [
            'Move your fat cart.',
            'Get out of the way, idiot.',
            'Nice outfit. Did you get it here?',
            'You shop like you drive. Badly.',
            'What are you looking at?',
            'Who parks a cart in the middle of the aisle? You. You do.',
            'You smell like the clearance bin.',
            'Buy some self respect while you\'re here.',
            'Your kid\'s screaming. Somewhere. Probably.',
        ],
        escalate: [
            'You heard me.',
            'Yeah, I said it. What are you gonna do?',
            'Cry about it.',
            'Go on, say something.',
            'You want to go? Let\'s go.',
            'Shut up and get out of my face.',
        ],
        apologize: [
            'Hey, sorry. I didn\'t mean that.',
            'Look, my bad. Rough day.',
            'Okay, that was out of line. Sorry.',
        ],
        apologizeKys: [
            'Hey. I didn\'t mean that. Seriously, don\'t.',
            'That was messed up. I\'m sorry. I didn\'t mean it.',
        ],
    },
    worker: {
        hello: [
            'Hi. Welcome to Walmart. What.',
            'It\'s going. Slowly. Like the clock.',
            'Yeah, I work here. Don\'t remind me.',
            'Hey. Please don\'t need anything.',
            'Hi. I\'m legally required to be nice to you.',
            'Living the dream. The dream is bad.',
        ],
        curt: [
            'I\'m busy.',
            'Not now.',
            'Mm-hm.',
            'Can it wait? Like, forever?',
        ],
        small: [
            'Four years. It was supposed to be one summer.',
            'Like it? I\'ve forgotten what liking things feels like.',
            'Aisle... somewhere. Honestly they move everything every week.',
            'It\'s always this busy. Except when I need it to be busy so the shift goes faster.',
            'The worst part? The customers. No offense. Actually, some offense.',
            'They gave me a pizza party instead of a raise. One slice each.',
            'My manager calls us a family. A family I can\'t afford to leave.',
        ],
        wrap: [
            'Yeah. Back to it. Forever.',
            'Bye. Have a Walmart day, whatever that means.',
            'Thanks for not asking where the bathroom is.',
            'Cool. Don\'t come back. Kidding. Mostly.',
        ],
        again: [
            'Oh. You again.',
            'I told you, I don\'t know where anything is.',
            'Still here. Still don\'t care.',
        ],
        insulted: {
            tough: [
                'Say that again and I\'ll lose this job on purpose.',
                'Wow. Real brave, talking to a guy in a vest.',
                'Keep talking. I\'ve been waiting all day for a reason.',
            ],
            normal: [
                'Wow. Okay. I\'m telling my manager. He won\'t care.',
                'Cool. You\'re the fourth person today.',
                'I don\'t get paid enough for this.',
                'Customer\'s always right. Except you.',
            ],
            timid: [
                'I\'m... I\'m just doing my job.',
                'Okay. Okay, I\'ll go.',
                'Please, I just need to get through today.',
            ],
        },
        kys: {
            tough: [
                'Excuse me? Say that one more time.',
                'You want to repeat that? To my face?',
                'Big talk from someone shopping here on a Tuesday.',
            ],
            normal: [
                'Wow. That\'s... wow. I\'m getting my manager.',
                'Dude, what is wrong with you?',
                'That\'s seriously messed up. Get away from me.',
                'Nice. Really nice. You kiss your mother with that mouth?',
            ],
            timid: [
                'Why would you say that?',
                'That\'s... that\'s not okay.',
                'I\'m just trying to do my shift...',
            ],
        },
        argue: [
            'Leave me alone, man.',
            'I\'m not doing this with you.',
            'Go bother the self-checkout.',
            'Sir, this is a Walmart.',
        ],
        inFace: [
            'You know what? I\'m off the clock in my head. Come on then.',
            'I\'ve been waiting four years to hit somebody in here.',
        ],
        walkOff: [
            'I\'m going on break. Right now. Indefinitely.',
            'Nope. Not for fourteen dollars an hour.',
            'I\'m getting a manager. Or just leaving. One of those.',
        ],
        timidBreak: [
            'I\'m calling security!',
            'Somebody help! Customer service!',
        ],
        accept: [
            'Whatever. I\'ve heard worse today.',
            'Fine. It\'s Walmart. Everyone\'s having a rough day.',
            'It\'s fine. Nothing matters in here anyway.',
        ],
        refuse: [
            'Too late. I\'m remembering your face.',
            'Nah. Get out of my department.',
            'Save it for someone who gets paid enough.',
        ],
        taunt: [
            'Still standing there? Go buy something.',
            'What, forgot what you came for?',
        ],
        parting: [
            'Yeah, walk away. Like I wish I could.',
            'Have a terrible day!',
            'Don\'t forget your receipt, jackass!',
        ],
        bye: [
            'Bye. Take me with you.',
            'Later. I\'ll be here. Always.',
        ],
    },
    shopper: {
        hello: [
            'Oh, hi. Yeah, it\'s a zoo in here.',
            'Hey. Just trying to get out of here alive.',
            'Hi! Sorry, am I in your way?',
            'Hey there. Do you know where the batteries are?',
            'Hi. Don\'t mind me, just lost.',
        ],
        curt: [
            'Uh, hi.',
            'Do I know you?',
            'I\'m kind of in a hurry.',
        ],
        small: [
            'Just the usual. Milk, bread, forty other things I didn\'t plan on.',
            'They moved it again. They move everything. I think they do it on purpose.',
            'Every Saturday. It\'s become a personality at this point.',
            'Always. They have like two lanes open out of thirty.',
            'Paper towels were on rollback. That\'s my whole week, honestly.',
        ],
        wrap: [
            'You too. Good luck finding a cashier.',
            'Okay, bye! Watch out for the scooters.',
            'Take care. Don\'t buy the sushi.',
        ],
        again: [
            'Oh, hi again.',
            'Still lost too, huh?',
        ],
        insulted: {
            tough: [
                'Say that again. I dare you.',
                'Excuse me? You want to step outside?',
                'Watch your mouth before I watch it for you.',
            ],
            normal: [
                'Wow. Rude.',
                'What is your problem?',
                'Okay, there\'s no need for that.',
                'Seriously? In the middle of Walmart?',
            ],
            timid: [
                'Sorry... I\'ll move.',
                'Oh. Okay. Sorry.',
                'I wasn\'t trying to bother you.',
            ],
        },
        argue: [
            'Unbelievable. Go shop somewhere else.',
            'I don\'t have time for this.',
            'Some people, I swear.',
        ],
        inFace: [
            'Alright. Right here, in the cereal aisle. Let\'s do this.',
            'You picked the wrong person on the wrong day.',
        ],
        walkOff: [
            'Whatever. Freak.',
            'I\'m going. I\'m going.',
            'Unbelievable. Unbelievable.',
        ],
        timidBreak: [
            'Leave me alone!',
            'Somebody help!',
        ],
        accept: [
            'It\'s fine. This place makes everyone crazy.',
            'Okay. Apology accepted, I guess.',
        ],
        refuse: [
            'No. Just leave me alone.',
            'Too late for that.',
        ],
        taunt: [
            'Are you still here?',
            'Go on. Shop. Away from me.',
        ],
        parting: [
            'Yeah, keep walking!',
            'Hope your card gets declined!',
        ],
        bye: [
            'Bye now!',
            'Have a good one.',
        ],
    },
});

/** Every line, for counting, baking voices and checking. */
export function allWalmartLines() {
    const out = [];
    const walk = (v) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(WM_TALK);
    return out;
}

// (the last few picks of each list, so a line doesn't come straight back, even across people)
const _recent = new Map();
function pick(list, rng) {
    const seen = _recent.get(list) || [];
    let i = Math.floor(rng() * list.length) % list.length;
    for (let k = 0; k < list.length && seen.includes(i); k++) i = (i + 1) % list.length;
    seen.push(i);
    while (seen.length > Math.max(1, Math.floor(list.length / 2))) seen.shift();
    _recent.set(list, seen);
    return list[i];
}
const tempered = (v, t) => (Array.isArray(v) ? v : v[t] || v.normal);

export class WalmartTalk {
    /** @param {Object} o { staff (a worker), temper ('tough' | 'normal' | 'timid'), rng, kys (chance an anger at a worker is that) } */
    constructor({ staff = false, temper = 'normal', rng = Math.random, kys = 0.3 } = {}) {
        this.staff = staff;
        this.temper = temper;
        this.rng = rng;
        this.kysChance = kys;
        this.L = staff ? WM_TALK.worker : WM_TALK.shopper;
        this.stage = 'none';      // none -> hello -> small -> done
        this.heat = 0;
        this.warm = 0;
        this.last = null;
        this.kys = false;         // you told them to kill themselves
        this.accepted = false;
        this.apologies = 0;
    }

    _out(you, they, act, emote, last) {
        this.last = last;
        return { you, they, act, emote, cutIn: false, parts: { you: [you], they: [they] } };
    }

    /** You say something: 'greet' or 'anger'. */
    move(kind) {
        return kind === 'anger' ? this._anger() : this._greet();
    }

    _greet() {
        const R = this.rng, t = this.temper, L = this.L, Y = WM_TALK.you;
        if (this.heat > 0) {
            // sorry: they may take it (less if you told them to kill themselves, less each time)
            const you = this.kys ? pick(Y.apologizeKys, R) : pick(Y.apologize, R);
            this.apologies++;
            const p = { timid: 0.65, normal: 0.5, tough: 0.3 }[t] - 0.15 * (this.heat - 1) - (this.kys ? 0.2 : 0) - 0.15 * (this.apologies - 1);
            if (R() < Math.max(0.05, p)) {
                this.heat = 0;
                this.accepted = true;
                return this._out(you, pick(L.accept, R), 'chat', 'nod', 'accepted');
            }
            return this._out(you, pick(L.refuse, R), t === 'tough' ? 'argue' : 'walkoff', 'shake', 'refused');
        }
        if (this.stage === 'none') {
            this.stage = 'hello';
            this.warm++;
            const you = pick(this.staff ? Y.helloWorker : Y.helloShopper, R);
            const curt = R() < (t === 'tough' ? 0.35 : 0.15);
            return curt ? this._out(you, pick(L.curt, R), 'chat', 'crossArms', 'curt') : this._out(you, pick(L.hello, R), 'chat', 'wave', 'friendly');
        }
        if (this.stage === 'hello') {
            this.stage = 'small';
            this.warm++;
            return this._out(pick(this.staff ? Y.followWorker : Y.followShopper, R), pick(L.small, R), 'chat', 'shrug', 'friendly');
        }
        if (this.stage === 'small') {
            this.stage = 'done';
            return this._out(pick(Y.wrap, R), pick(L.wrap, R), 'walkoff', 'wave', 'gone');
        }
        return this._out(pick(Y.again, R), pick(L.again, R), 'chat', 'shrug', 'friendly');
    }

    _anger() {
        const R = this.rng, t = this.temper, L = this.L, Y = WM_TALK.you;
        this.accepted = false;
        // a worker: now and then it's "kill yourself" (likelier the hotter it is)
        const kys = this.staff && R() < this.kysChance + 0.15 * Math.min(2, this.heat);
        if (this.heat === 0) {
            this.heat = 1;
            if (kys) {
                this.kys = true;
                const you = pick(Y.kysWorker, R);
                const they = pick(tempered(L.kys, t), R);
                if (t === 'timid') return this._out(you, they, 'walkoff', 'facepalm', 'hurt');
                if (t === 'tough') { this.heat = 2; return this._out(you, they, 'inface', 'point', 'inface'); }
                return this._out(you, they, 'argue', 'shake', 'argue');
            }
            const you = this.warm > 0 && R() < 0.4 ? pick(Y.escalate, R) : pick(this.staff ? Y.angerWorker : Y.angerShopper, R);
            const they = pick(tempered(L.insulted, t), R);
            if (t === 'timid') return this._out(you, they, R() < 0.5 ? 'walkoff' : 'chat', 'facepalm', 'hurt');
            return this._out(you, they, 'argue', t === 'tough' ? 'point' : 'shake', 'argue');
        }
        // already heated: only up from here
        this.heat++;
        let you;
        if (kys) { this.kys = true; you = pick(Y.kysWorker, R); }
        else you = R() < 0.5 ? pick(Y.escalate, R) : pick(this.staff ? Y.angerWorker : Y.angerShopper, R);
        if (t === 'timid' || this.last === 'hurt') {
            const run = this.heat >= 3 || R() < 0.5;
            return this._out(you, pick(run ? L.timidBreak : L.walkOff, R), run ? 'flee' : 'walkoff', 'handsUp', 'gone');
        }
        if (this.last === 'inface' || (t === 'tough' && this.heat >= 3)) return this._out(you, pick(L.inFace, R), 'fight', 'fist', 'fight');
        if (t === 'tough') return this._out(you, kys ? pick(tempered(L.kys, t), R) : pick(L.inFace, R), 'inface', 'fist', 'inface');
        if (this.heat >= 3 || R() < 0.35) return this._out(you, pick(L.walkOff, R), 'walkoff', 'shake', 'gone');
        return this._out(you, kys ? pick(tempered(L.kys, t), R) : pick(L.argue, R), 'argue', 'point', 'argue');
    }

    /** Into a silence while it's heated: a jab, or null. */
    idle() {
        return this.last === 'argue' || this.last === 'inface' ? pick(this.L.taunt, this.rng) : null;
    }

    /** You walked off: what they say after you, or null. */
    parting() {
        if (this.last === 'fight' || this.last === 'gone') return null;
        if (this.heat > 0) return pick(this.L.parting, this.rng);
        return this.warm > 0 ? pick(this.L.bye, this.rng) : null;
    }
}
