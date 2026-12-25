/**
 * js/game/houseVisit.js
 *
 * Other people's homes. Each front door remembers its own state: whether it's locked, whether anyone's in, how they feel
 * about you. Knocking may or may not bring someone to the door; what you say decides whether they let you in. Walk in
 * unannounced and whoever's in comes and asks what you're doing. No three.js, no DOM: interiors.js runs it, game.html draws
 * the choices, test/unit/houseVisit.test.js plays it through.
 */
export const VISIT = Object.freeze({
    LOCK_DAY: 0.55, LOCK_NIGHT: 0.85,       // how many doors are locked
    HOME_DAY: 0.6, HOME_NIGHT: 0.9,         // how many homes have someone in
    ANSWER_DAY: 0.8, ANSWER_NIGHT: 0.45,    // and how often they come to the door (again: less often each time)
    LEAVE_TIME: 14,                         // s to get out once told
    IGNORE_AFTER: 8,                        // s of saying nothing before it counts as ignoring them
    HOME_SHIFT_MS: 20 * 60 * 1000           // who's in changes this often
});

function hash(n) {
    let s = (n * 2654435761 >>> 0) || 1;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
}
const seedOf = (key) => { let h = 7; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0; return h; };
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

const MOODS = ['friendly', 'friendly', 'polite', 'polite', 'wary', 'wary', 'grumpy'];

export const LINES = Object.freeze({
    greet: {
        friendly: ['Hi there! Can I help you?', 'Oh, hello! What can I do for you?', 'Hey! You lost?'],
        polite: ['Yes? Can I help you?', 'Hello. What is it?', 'Hi. What do you need?'],
        wary: ['...Yes?', 'Do I know you?', 'Who are you?'],
        grumpy: ['What do you want?', 'Whatever you\'re selling, no.', 'This better be good.'],
        late: ['Do you know what time it is?', 'It\'s the middle of the night. What do you want?', 'Who\'s banging on my door at this hour?'],
        again: ['You again?', 'I already told you no.', 'Why are you still here?']
    },
    busted: ['What are you doing in my house?!', 'Hey! Who the hell are you? What are you doing in here?', 'Excuse me?! This is my house! What are you doing?', 'Whoa, whoa. Who let you in?'],
    bustedAgain: ['You again?! Get out of my house!', 'I told you to stay out! What is wrong with you?'],
    ignored1: ['Hey! I\'m talking to you!', 'Hello? Are you listening to me?', 'Don\'t just walk past me! Who are you?'],
    ignored2: ['Get out of my house. Right now.', 'I\'m not asking again. Out.', 'That\'s it. You need to leave.'],
    leaveReminder: ['Door\'s that way.', 'I mean it. Out.', 'Keep walking.', 'You\'re still here.'],
    noCops: ['Get out! Get out of my house!', 'Out! Now! I mean it!', 'What is wrong with you? Leave!'],
    calling: ['That\'s it, I\'m calling the police.', 'I\'m calling the cops. You can explain it to them.', 'Fine. Police it is.'],
    fightWords: ['Get out of my house!', 'You picked the wrong house, pal.', 'That\'s it!'],
    scared: ['Please, take whatever you want!', 'Okay! Okay! Don\'t shoot!', 'Please don\'t hurt me!'],
    shoutNo: ['Not interested!', 'Go away!', 'Whoever it is, go away!', 'We don\'t want any!'],
    shoutWait: ['Just a minute!', 'Coming!', 'One sec!', 'Hang on!'],
    goodbye: ['Alright. Take care.', 'Have a good one.', 'Okay, bye.'],
    noise: ['Hello? Is somebody out there?', 'Hey! What are you doing to my door?']
});

const DOOR_OPTIONS = Object.freeze([
    { id: 'hello', label: '"Hi. I just moved in down the street."', once: true },
    { id: 'phone', label: '"My car broke down. Could I use your phone?"' },
    { id: 'ask', label: '"Mind if I come in for a minute?"' },
    { id: 'money', label: '"Could you spare a few bucks?"', once: true },
    { id: 'threat', label: '[Gun] "Step back from the door."', gun: true },
    { id: 'leave', label: '"Sorry, wrong house."' }
]);
const CAUGHT_OPTIONS = Object.freeze([
    { id: 'wrong', label: '"Oh! Sorry, wrong house. The door was open."' },
    { id: 'friend', label: '"I\'m a friend of your kid\'s. They said to come on in."' },
    { id: 'gas', label: '"Gas company. We\'ve had reports of a leak."' },
    { id: 'threat', label: '[Gun] "Sit down and keep quiet."', gun: true },
    { id: 'going', label: '"I\'m going, I\'m going."' }
]);
const REPLIES = Object.freeze({
    hello: { friendly: ['Oh, welcome to the neighborhood! Nice to meet you.', 'Well hey, neighbor!'], polite: ['Oh. Well, welcome.', 'Nice to meet you.'], wary: ['Which house?', 'Huh. Okay.'], grumpy: ['Good for you.', 'And?'] },
    letIn: ['Sure, come on in.', 'Yeah, of course. Come in.', 'I guess that\'s fine. Come in.', 'Okay, come in. Wipe your feet.'],
    letPhone: ['Oh no. Sure, come in, phone\'s inside.', 'Yeah, come on in, use the phone.'],
    no: ['Sorry, I don\'t think so.', 'No. I don\'t know you.', 'I\'d rather you didn\'t.', 'Not a good time, sorry.'],
    noPhone: ['Sorry, I can\'t help you. Try next door.', 'I\'ll call someone for you, but you\'re waiting out there.'],
    moneyYes: ['Here. It\'s all I\'ve got on me.', 'Okay, here. Good luck.'],
    moneyNo: ['No. Sorry.', 'Not today.', 'Get a job.'],
    police: ['I told you to leave me alone. I\'m calling the police.', 'That\'s enough. I\'m calling the cops.'],
    wrongYes: ['...Okay. Well, it\'s not this one. Out you go.', 'Wrong house? Jesus. Please leave.'],
    believed: ['Oh! Oh, okay. Sorry, you scared me.', 'Oh. You could\'ve knocked. Go ahead then.'],
    notBelieved: ['No you\'re not. Get out of my house.', 'Do I look stupid? Out. Now.', 'Nice try. Get out.'],
    going: ['Yeah, you are. Now.', 'Good. Don\'t come back.']
});

export class Visits {
    /** @param {Object} [o] { rng } */
    constructor(o = {}) {
        this.rng = o.rng || Math.random;
        this.doors = new Map();
        this.now = o.now || (() => Date.now());
        this.police = true;          // there are any to call (game.html: the Police setting)
    }

    /** A door's state, made the first time it's asked for (the same door is locked or not for good, until you change that). */
    state(key, night = 0) {
        let s = this.doors.get(key);
        if (!s) {
            const seed = seedOf(String(key)), mood = MOODS[Math.floor(hash(seed + 11) * MOODS.length)];
            s = { key, seed, mood, lockRoll: hash(seed + 3), locked: null, trust: 0, knocks: 0, refused: 0, guest: false, caught: 0, picked: false, tired: false, said: new Set() };
            this.doors.set(key, s);
        }
        if (s.locked === null) s.locked = s.lockRoll < VISIT.LOCK_DAY + (VISIT.LOCK_NIGHT - VISIT.LOCK_DAY) * Math.min(1, night);
        return s;
    }

    /** Is anyone in? (Changes with the time and the hour.) */
    home(s, night = 0) {
        if (s.tired) return true;   // (they've got a reason to stay in now)
        const shift = Math.floor(this.now() / VISIT.HOME_SHIFT_MS);
        return hash(s.seed + shift * 101) < VISIT.HOME_DAY + (VISIT.HOME_NIGHT - VISIT.HOME_DAY) * Math.min(1, night);
    }

    /** You knocked: { answer, delay (s), shout (a line through the door, or null), after (s till the shout) }. */
    knock(s, night = 0) {
        s.knocks++;
        const R = this.rng;
        if (!this.home(s, night)) return { answer: false, delay: 4 + R() * 3, shout: null };
        const pAnswer = (VISIT.ANSWER_DAY + (VISIT.ANSWER_NIGHT - VISIT.ANSWER_DAY) * Math.min(1, night)) * Math.pow(0.65, s.refused) * (s.knocks > 3 ? 0.7 : 1);
        if (R() < pAnswer) return { answer: true, delay: 2.5 + R() * 4, shout: R() < 0.45 ? pick(R, LINES.shoutWait) : null };
        // in, and not coming: mostly they just don't, or tell you so through the door
        return { answer: false, delay: 4 + R() * 3, shout: s.knocks > 1 && R() < 0.5 ? pick(R, LINES.shoutNo) : null };
    }

    /** The conversation at the door: a first node. */
    doorTalk(s, night, gun) {
        const R = this.rng;
        const list = s.refused > 0 ? LINES.greet.again : night > 0.75 ? LINES.greet.late : LINES.greet[s.mood];
        return { kind: 'door', text: pick(R, list), options: this._options(s, DOOR_OPTIONS, gun) };
    }

    /** Someone's found you in their house. */
    caughtTalk(s, gun) {
        s.caught++;
        s.tired = true;
        return { kind: 'caught', text: pick(this.rng, s.caught > 1 ? LINES.bustedAgain : LINES.busted), options: this._options(s, CAUGHT_OPTIONS, gun), ignored: 0 };
    }

    _options(s, list, gun) {
        return list.filter((o) => (!o.gun || gun) && !(o.once && s.said.has(o.id))).map((o) => ({ id: o.id, label: o.label }));
    }

    /** How easily this person lets a stranger in. */
    _odds(s, base, ctx) {
        const moods = { friendly: 0.25, polite: 0.08, wary: -0.1, grumpy: -0.2 };
        return Math.max(0, Math.min(0.92, base + moods[s.mood] + s.trust - 0.3 * Math.min(1, ctx.night || 0) - 0.5 * Math.min(1, ctx.drunk || 0) - 0.18 * s.refused));
    }

    /**
     * You said something. Returns { text, outcome, options? }. outcome: null (still talking), 'invite', 'refuse', 'leave',
     * 'money' (+ amount), 'police', 'askLeave', 'stay', 'robbery'.
     */
    respond(s, node, id, ctx = {}) {
        const R = this.rng;
        s.said.add(id);
        const more = (text) => ({ text, outcome: null, options: this._options(s, DOOR_OPTIONS, ctx.gun) });
        const refused = (list) => {
            s.refused++;
            s.locked = true;      // (they lock up after a stranger's been at the door)
            if (s.refused >= 3 && this.police) return { text: pick(R, REPLIES.police), outcome: 'police' };
            return { text: pick(R, list), outcome: 'refuse' };
        };
        switch (id) {
            case 'hello':
                s.trust += { friendly: 0.25, polite: 0.15, wary: 0.05, grumpy: 0 }[s.mood];
                return more(pick(R, REPLIES.hello[s.mood]));
            case 'ask':
                if (R() < this._odds(s, 0.18, ctx)) { s.guest = true; return { text: pick(R, REPLIES.letIn), outcome: 'invite' }; }
                return refused(REPLIES.no);
            case 'phone':
                if (R() < this._odds(s, 0.35, ctx)) { s.guest = true; return { text: pick(R, REPLIES.letPhone), outcome: 'invite' }; }
                return refused(REPLIES.noPhone);
            case 'money':
                if (R() < this._odds(s, 0.3, ctx)) { s.trust -= 0.1; return { ...more(pick(R, REPLIES.moneyYes)), outcome: 'money', amount: 2 + Math.floor(R() * 12) }; }
                s.trust -= 0.1;
                return more(pick(R, REPLIES.moneyNo));
            case 'threat':
                s.guest = true;
                s.tired = true;
                return { text: pick(R, LINES.scared), outcome: 'robbery' };
            case 'leave':
                return { text: pick(R, LINES.goodbye), outcome: 'leave' };
            // ---- found in the house
            case 'wrong':
                return { text: pick(R, REPLIES.wrongYes), outcome: 'askLeave' };
            case 'friend':
            case 'gas': {
                const base = id === 'gas' ? 0.3 : 0.22;
                if (s.caught < 2 && R() < this._odds(s, base, ctx)) { s.guest = true; return { text: pick(R, REPLIES.believed), outcome: 'stay' }; }
                return { text: pick(R, REPLIES.notBelieved), outcome: 'askLeave' };
            }
            case 'going':
                return { text: pick(R, REPLIES.going), outcome: 'askLeave' };
            default:
                return { text: '...', outcome: 'leave' };
        }
    }

    /** They've said their piece and you've said nothing: { text, outcome: null | 'askLeave' }. */
    ignored(node) {
        node.ignored = (node.ignored || 0) + 1;
        if (node.ignored === 1) return { text: pick(this.rng, LINES.ignored1), outcome: null };
        return { text: pick(this.rng, LINES.ignored2), outcome: 'askLeave' };
    }

    /** You were told to leave and you didn't: 'police', 'fight' or 'flee'. */
    escalate(s) {
        const r = this.rng(), fight = s.mood === 'grumpy' ? 0.5 : s.mood === 'wary' ? 0.25 : 0.12;
        if (r < fight) return 'fight';
        return r < fight + 0.7 ? 'police' : 'flee';
    }

    /** A line for a reminder, a shout, a threat. */
    line(name) { return pick(this.rng, LINES[name]); }
}
