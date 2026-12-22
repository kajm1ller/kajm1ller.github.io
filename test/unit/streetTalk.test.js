import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StreetTalk, TOPICS, YOU, THEY, temperFor, allLines } from '../../js/game/streetTalk.js';
import { SmallTalkDeck } from '../../js/game/npcSmallTalk.js';
import { EMOTE_TYPES } from '../../js/game/pedestrians.js';

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('greet, greet, greet: hello, their story, your answer to it, goodbye', () => {
    const T = new StreetTalk({ temper: 'normal', rng: seq(0.9), smallTalk: new SmallTalkDeck(() => 0.3) });
    const a = T.move('greet');
    assert.ok(YOU.hello.includes(a.you) && THEY.hello.includes(a.they));
    const b = T.move('greet');
    assert.ok(YOU.followUp.includes(b.you));
    assert.equal(b.they, T.small.open);
    const c = T.move('greet');
    assert.ok(T.small.answers.some((x) => x.say === c.you && x.reply === c.they), 'your answer is to their story, and they answer it');
    const d = T.move('greet');
    assert.equal(d.act, 'walkoff');
    assert.ok(YOU.wrap.includes(d.you));
});

test('a tough one: insulted, pressed on it, in your face, then a fight; the comeback is about what you said', () => {
    for (let s = 0; s < 40; s++) {
        const T = new StreetTalk({ temper: 'tough', rng: seq(0.1 + (s % 9) * 0.01, 0.37 * ((s % 7) + 1) % 1, 0.5) });
        const a = T.move('anger');
        assert.equal(a.act, 'argue');
        if (T.topic) {
            assert.ok(TOPICS[T.topic].you.includes(a.you));
            assert.ok(TOPICS[T.topic].tough.includes(a.parts.they.at(-1)), 'they come back at you about the same thing');
        }
        const b = T.move('anger');
        assert.equal(b.act, 'inface');
        if (T.topic) assert.ok(TOPICS[T.topic].press.includes(b.you), 'you press the same thing');
        assert.equal(T.move('anger').act, 'fight');
    }
});

test('a timid one gets hurt, then leaves or runs; nobody timid squares up', () => {
    for (let s = 1; s < 60; s++) {
        const T = new StreetTalk({ temper: 'timid', rng: seq(s / 61, 0.7, 0.2) });
        const acts = [T.move('anger').act, T.move('anger').act];
        assert.ok(!acts.includes('inface') && !acts.includes('fight'), acts.join());
        assert.ok(acts.some((x) => x === 'flee' || x === 'walkoff'));
    }
});

test('nice then nasty is a betrayal; a story you asked for and then trashed is thrown back at you', () => {
    const T = new StreetTalk({ temper: 'normal', rng: seq(0.9, 0.2), smallTalk: new SmallTalkDeck(() => 0.5) });
    T.move('greet'); T.move('greet');
    const r = T.move('anger');
    assert.ok(YOU.betraySmall.includes(r.you), r.you);
    assert.ok(THEY.storyBetrayed.normal.includes(r.they) || THEY.betrayed.normal.includes(r.they), r.they);
});

test('sorry: taken or not; taken and thrown back is a psych, and they take it worse', () => {
    const T = new StreetTalk({ temper: 'tough', rng: seq(0.01) });
    T.move('anger');
    const sorry = T.move('greet');
    assert.equal(T.last, 'accepted');
    assert.ok(THEY.accept.includes(sorry.they));
    const p = T.move('anger');
    assert.ok(YOU.psych.includes(p.you));
    assert.equal(p.act, 'inface');
    // a second sorry after a psych is a long shot
    const U = new StreetTalk({ temper: 'normal', rng: seq(0.5) });
    U.move('anger');
    U.heat = 3;
    U.psyched = true;
    assert.equal(U.move('greet').act, 'walkoff');
});

test('greeting someone in your face is backing down: they let it go or they swing', () => {
    const outs = new Set();
    for (let s = 0; s < 30; s++) {
        const T = new StreetTalk({ temper: 'tough', rng: seq(s / 30) });
        T.last = 'inface'; T.heat = 2;
        const r = T.move('greet');
        assert.ok(YOU.backpedal.includes(r.you));
        outs.add(r.act);
    }
    assert.deepEqual([...outs].sort(), ['argue', 'fight']);
});

test('lots of lines, plenty of swearing in the angry ones, gestures pedestrians know, tempers by type', () => {
    const lines = allLines();
    assert.ok(lines.length > 600, `${lines.length} lines`);
    assert.equal(new Set(lines).size, lines.length, 'no line twice');
    const angry = [...YOU.open, ...YOU.escalate, ...THEY.fight, ...THEY.refuse, ...Object.values(TOPICS).flatMap((t) => [...t.you, ...t.tough, ...t.normal, ...t.press])];
    const swear = angry.filter((l) => /fuck|shit|bitch|ass|dick|damn|piss|prick/i.test(l)).length;
    assert.ok(swear / angry.length > 0.55, `${swear}/${angry.length} swear`);
    for (let s = 0; s < 300; s++) for (const k of ['greet', 'anger', 'anger', 'greet', 'anger']) {
        const T = new StreetTalk({ temper: ['timid', 'normal', 'tough'][s % 3], rng: seq((s * 0.137) % 1, (s * 0.71) % 1) });
        const r = T.move(k);
        assert.ok(EMOTE_TYPES.has(r.emote), r.emote);
        assert.ok(r.you && r.they);
    }
    const n = { tough: 0, timid: 0, normal: 0 };
    for (let s = 1; s < 2000; s++) n[temperFor('adult', s)]++;
    assert.ok(n.tough > 350 && n.timid > 250 && n.normal > 700, JSON.stringify(n));
    assert.equal(temperFor('bouncer', 3) === 'tough' || temperFor('bouncer', 4) === 'tough', true);
});

test('talking over each other: cut them off and they say so; worked up, they cut you off; each piece a line of its own', () => {
    const T = new StreetTalk({ temper: 'normal', rng: seq(0.1, 0.5, 0.3) });
    T.move('anger');
    const heat = T.heat;
    const r = T.move('anger', { cutOff: true });
    assert.ok(YOU.cutIn.includes(r.parts.you[0]) && r.you.startsWith(r.parts.you[0]));
    assert.ok(T.heat >= heat + 2, 'talking over them makes it worse');
    if (r.act !== 'flee') assert.ok(THEY.cutOff.normal.includes(r.parts.they[0]));
    assert.equal(r.cutIn, false, 'not both at once');
    // tough and heated: they talk over you, a lot of the time
    let cut = 0;
    for (let s = 0; s < 200; s++) {
        const U = new StreetTalk({ temper: 'tough', rng: seq((s * 0.137) % 1, (s * 0.71) % 1, (s * 0.31) % 1) });
        U.move('anger');
        const x = U.move('anger');
        if (x.cutIn) { cut++; assert.ok(THEY.cutIn.tough.includes(x.parts.they[0])); }
    }
    assert.ok(cut > 40 && cut < 190, `${cut} cut in`);
    // nice talk is never talked over
    const N = new StreetTalk({ temper: 'tough', rng: seq(0.9, 0.01) });
    for (let i = 0; i < 3; i++) assert.equal(N.move('greet').cutIn, false);
});

test('drivers get angered about their car and their driving', async () => {
    const { DRIVER_TOPICS } = await import('../../js/game/streetTalk.js');
    let topics = 0;
    for (let i = 0; i < 200; i++) {
        const T = new StreetTalk({ temper: ['tough', 'normal', 'timid'][i % 3], driver: true });
        const a = T.move('anger');
        if (T.topic) {
            topics++;
            assert.ok(DRIVER_TOPICS[T.topic], 'a driver topic, never shoes or hair');
            assert.ok(DRIVER_TOPICS[T.topic].you.includes(a.parts.you.at(-1)));
            assert.ok(DRIVER_TOPICS[T.topic][T.temper].includes(a.parts.they.at(-1)), 'they answer about their car / driving');
        } else assert.ok(YOU.openDriver.includes(a.parts.you.at(-1)), 'a plain insult is a driver one');
    }
    assert.ok(topics > 120);
    for (let i = 0; i < 50; i++) { const T = new StreetTalk({ temper: 'normal' }); T.move('anger'); if (T.topic) assert.ok(TOPICS[T.topic]); }
});
