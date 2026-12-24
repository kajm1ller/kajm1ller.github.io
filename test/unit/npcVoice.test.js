import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NpcVoices, voiceLoudness, sortVoices, voiceFor, speakable, VOICE_CFG } from '../../js/game/npcVoice.js';
import { openingLine, chatReply, chatOptions, nameFor, lineCount, timeOfDay, DISTRICT_LINES, snagLine, SNAG_LINES } from '../../js/game/npcTalk.js';
import { SMALL_TALK, SmallTalkDeck } from '../../js/game/npcSmallTalk.js';

const VOICES = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US' }, { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
    { name: 'Google UK English Female', lang: 'en-GB' }, { name: 'Google UK English Male', lang: 'en-GB' }, { name: 'Microsoft Hazel', lang: 'en-GB' },
    { name: 'Microsoft Mark', lang: 'en-US' }, { name: 'Microsoft Helena', lang: 'es-ES' }, { name: 'Odd Robot', lang: 'en-AU' }
];
const fakeSynth = (list = VOICES) => ({ said: [], speaking: false, pending: false, getVoices: () => list, cancel() { this.speaking = false; this.cancelled = true; }, speak(u) { this.said.push(u); this.speaking = true; } });
class Utter { constructor(t) { this.text = t; } }

test('voices sort by sex, English only; a voice that says neither goes on both', () => {
    const S = sortVoices(VOICES);
    assert.ok(S.m.some((v) => /David/.test(v.name)) && !S.m.some((v) => /Zira/.test(v.name)));
    assert.ok(S.f.some((v) => /Zira/.test(v.name)) && !S.f.some((v) => /David/.test(v.name)));
    assert.ok(S.f.some((v) => v.name === 'Google UK English Female') && !S.f.some((v) => v.name === 'Google UK English Male'));
    assert.ok(!S.all.some((v) => /Helena/.test(v.name)));
    assert.ok(S.f.some((v) => /Robot/.test(v.name)) && S.m.some((v) => /Robot/.test(v.name)));
});

test('someone keeps their voice, and a crowd doesn\'t all sound the same', () => {
    const S = sortVoices(VOICES);
    assert.deepEqual(voiceFor(42, true, S), voiceFor(42, true, S));
    const sounds = new Set(), used = new Set();
    for (let i = 1; i <= 300; i++) {
        const V = voiceFor(i * 13, i % 2 === 0, S);
        assert.ok(V.pitch >= VOICE_CFG.PITCH[0] && V.pitch <= VOICE_CFG.PITCH[1]);
        assert.ok(V.rate >= VOICE_CFG.RATE[0] && V.rate <= VOICE_CFG.RATE[1]);
        sounds.add(`${V.voice.name}/${V.pitch.toFixed(2)}/${V.rate.toFixed(2)}`);
        used.add(V.voice.name);
    }
    assert.ok(sounds.size > 250, `${sounds.size} sounds`);
    assert.ok(used.size >= 6, `${used.size} voices used`);
});

test('a line gets spoken in their voice; someone talking to you cuts in, a remark waits its turn', () => {
    const synth = fakeSynth(), V = new NpcVoices({ synth, Utterance: Utter, AudioCtor: null, storage: null });
    assert.ok(V.say('"Hello there." 🙂', { seed: 7, female: true, priority: true }));
    assert.equal(synth.said[0].text, 'Hello there.');
    assert.ok(/Zira|Female|Hazel|Robot/.test(synth.said[0].voice.name));
    assert.equal(V.say('A passing remark', { seed: 8 }), false);
    assert.ok(V.say('Talking to you', { seed: 9, priority: true }));
    assert.ok(synth.cancelled);
    assert.equal(synth.said.length, 2);
});

test('it can be turned off, and goes quiet when the game says', () => {
    const synth = fakeSynth(), store = new Map(), storage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) };
    let quiet = false;
    const V = new NpcVoices({ synth, Utterance: Utter, AudioCtor: null, storage, quiet: () => quiet });
    V.setEnabled(false);
    assert.equal(V.say('no', { seed: 1, priority: true }), false);
    assert.equal(new NpcVoices({ synth, Utterance: Utter, AudioCtor: null, storage }).enabled, false, 'remembered');
    V.setEnabled(true);
    quiet = true;
    assert.equal(V.say('no', { seed: 1, priority: true }), false);
});

test('no voices in the browser: the server reads it, pitched per person', () => {
    const made = [];
    class A { constructor(u) { this.url = u; made.push(this); } play() { this.paused = false; return Promise.resolve(); } pause() { this.paused = true; } }
    const V = new NpcVoices({ synth: fakeSynth([]), Utterance: Utter, AudioCtor: A, storage: null });
    // a man: the server's male voice at his own pitch, never slowed down
    assert.ok(V.say('Hello', { seed: 3, female: false, priority: true }));
    assert.ok(/^\/api\/vlog-voice\?text=Hello&pitch=-?\d+&rate=/.test(made[0].url), made[0].url);
    assert.ok(made[0].playbackRate >= 1);
    // a woman: Google's, a touch quicker if anything
    V.stop();
    assert.ok(V.say('Hello', { seed: 4, female: true, priority: true }));
    assert.ok(/^\/api\/npc-voice\?text=Hello&lang=en/.test(made[1].url));
    assert.equal(made[1].preservesPitch, false);
    assert.ok(made[1].playbackRate >= 1 && made[1].playbackRate < 1.2);
});

test('speakable strips what shouldn\'t be read, and caps it', () => {
    assert.equal(speakable('"Well *sighs* okay" 😀'), 'Well okay');
    assert.equal(speakable('x'.repeat(500)).length, 200);
});

test('there is a lot to say, and what they say fits', () => {
    assert.ok(lineCount() > 350, `${lineCount()} lines`);
    const R = () => 0.1;
    assert.ok(DISTRICT_LINES.INDUSTRIAL.includes(openingLine({ district: 'INDUSTRIAL', hour: 12 }, R)));
    assert.equal(timeOfDay(3), 'late');
    assert.equal(timeOfDay(8), 'morning');
    assert.match(openingLine({ armed: true, district: 'SUBURB' }, R), /./);
    for (const d of Object.keys(DISTRICT_LINES)) assert.ok(chatReply('where', { district: d }, R).text);
    for (const hour of [2, 8, 13, 19, 23]) for (const style of ['student', 'worker', 'older', 'jogger', 'shopper', 'partier', 'adult']) assert.ok(openingLine({ district: 'nowhere', hour, style }).length > 0);
});

test('a hundred small talk conversations, each answered, all heard before any repeats', () => {
    assert.equal(SMALL_TALK.length, 100);
    assert.equal(new Set(SMALL_TALK.map((c) => c[0])).size, 100, 'no two open the same');
    for (const c of SMALL_TALK) {
        assert.ok(c.length >= 3, c[0]);
        for (const a of c.slice(1)) assert.ok(a.length === 2 && a[0] && a[1], c[0]);
        for (const t of [c[0], ...c.slice(1).map((a) => a[1])]) assert.ok(speakable(t) === t, `said as written: ${t}`);
    }
    const D = new SmallTalkDeck(), seen = new Set();
    for (let i = 0; i < 100; i++) seen.add(D.next().open);
    assert.equal(seen.size, 100);
    const first = D.next();
    assert.ok(first.answers.length >= 2 && first.answers[0].say && first.answers[0].reply);
    // (over a reshuffle, never the same one twice running)
    for (let k = 0; k < 30; k++) { const E = new SmallTalkDeck(); let last = null; for (let i = 0; i < 205; i++) { const o = E.next().open; assert.notEqual(o, last); last = o; } }
});

test('Snag drivers say SNAG', () => {
    let stretched = 0, most = 0;
    for (let i = 0; i < 400; i++) {
        const l = snagLine();
        assert.match(l, /^[.\s]*(snaa*g[\s.!?]*)+$/i, l);
        const n = (/SNA+G/.exec(l) || [''])[0].length - 3;
        if (n > 1) stretched++;
        most = Math.max(most, n);
    }
    assert.ok(stretched > 60 && stretched < 200, `${stretched} stretched`);
    assert.ok(most >= 8, 'sometimes a lot of A\'s');
    assert.ok(SNAG_LINES.every((l) => /^[^a-z]*$|^Snag\.$/.test(l)));
});

test('answers go somewhere', () => {
    assert.equal(chatReply('how', {}, () => 0.5).outcome, null);
    assert.equal(chatReply('bye', {}, () => 0.5).outcome, 'end');
    assert.equal(chatReply('money', {}, () => 0.01).outcome, 'money');
    assert.equal(chatReply('insult', { tough: 0.5 }, () => 0.01).outcome, 'fight');
    assert.equal(chatReply('insult', { armed: true }, () => 0.9).outcome, 'flee');
    assert.equal(chatReply('insult', { tough: 0 }, () => 0.9).outcome, 'end');
    const said = new Set(['money']);
    assert.ok(!chatOptions(said).some((o) => o.id === 'money'));
    assert.ok(nameFor(5, true) !== nameFor(5, false));
});

test('a strict male voice is one whose name says so, pitched no higher than 0.95 (the ordering voice at a drive-thru)', async () => {
    const { sortVoices: sv, voiceFor: vf } = await import('../../js/game/npcVoice.js');
    const sorted = sv([{ name: 'Google US English', lang: 'en-US' }, { name: 'Microsoft Zira', lang: 'en-US' }, { name: 'Microsoft David', lang: 'en-US' }]);
    for (let seed = 1; seed < 200; seed++) {
        const V = vf(seed, false, sorted, true);
        assert.equal(V.voice.name, 'Microsoft David');
        assert.ok(V.pitch <= 0.95);
    }
    // (with no voice known to be a man's, still something)
    assert.ok(vf(5, false, sv([{ name: 'Google US English', lang: 'en-US' }]), true).voice);
});

test('people talk about what you are on and where you both are', async () => {
    const { buzzLine, placeLine, BUZZ_LINES, BUZZ_REPLIES, PLACE_LINES } = await import('../../js/game/npcTalk.js');
    for (const k of Object.keys(BUZZ_LINES)) {
        assert.ok(BUZZ_LINES[k][1].includes(buzzLine({ kind: k, tier: 2 }, () => 0)), k);
        assert.ok(BUZZ_LINES[k][0].includes(buzzLine({ kind: k, tier: 1 }, () => 0)), k);
        assert.ok(BUZZ_REPLIES[k].includes(chatReply('how', { buzz: { kind: k, tier: 2 } }, () => 0).text), k);
    }
    assert.equal(buzzLine(null), null);
    assert.equal(buzzLine({ kind: 'weed', tier: 1 }, () => 0.9), null);     // feeling it: only sometimes
    const t = placeLine({ kind: 'food', name: "Pagliai's" }, () => 0);
    assert.ok(t.includes("Pagliai's") && !t.includes('{'));
    assert.ok(PLACE_LINES.walmart.includes(openingLine({ place: { kind: 'walmart', name: 'Walmart' } }, () => 0)));
});

test('Kokoro voices talk over each other: each person one line at a time, remarks wait when it\'s busy', () => {
    const node = () => ({ gain: { value: 1, setTargetAtTime() {} }, pan: { setTargetAtTime() {} }, connect() {}, disconnect() {} });
    const ctx = { state: 'running', currentTime: 0, destination: {}, createGain: node, createStereoPanner: node };
    const oldFetch = globalThis.fetch;
    globalThis.fetch = () => new Promise(() => {});   // (clips never arrive: every line stays "being said")
    try {
        const V = new NpcVoices({ synth: fakeSynth(), Utterance: Utter, AudioCtor: null, storage: null, ctx: () => ctx, kokoro: { ok: true } });
        const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' };
        assert.ok(V.say('You looking at me?', { seed: 1, priority: true, who: a }));
        assert.ok(V.say('Shut up, man.', { seed: 2, priority: true, who: b }));
        assert.equal(V.playing, 2, 'both at once');
        assert.ok(V.speakingAs(a) && V.speakingAs(b));
        assert.equal(V.say('Nice weather.', { seed: 3, who: c }), false, 'a remark waits while two are talking');
        assert.ok(V.say('No, YOU shut up!', { seed: 1, priority: true, who: a }));
        assert.equal(V.playing, 2, 'a cuts off their own last line');
        assert.ok(V.cut(b));
        assert.ok(!V.speakingAs(b) && V.speakingAs(a));
        for (let i = 0; i < 6; i++) V.say('Hey ' + i, { seed: 10 + i, priority: true, who: { i } });
        assert.equal(V.playing, 4, 'never more than AT_ONCE');
        V.stop();
        assert.equal(V.speaking, false);
    } finally { globalThis.fetch = oldFetch; }
});

test('a voice is as loud as its speaker is near, the whole time either of you moves', () => {
    assert.equal(voiceLoudness(1), 1);
    for (let d = 2, last = 1; d < 40; d += 1) { const g = voiceLoudness(d); assert.ok(g <= last && (g < last || g === 0), `fainter at ${d}`); last = g; }
    assert.equal(voiceLoudness(31), 0);
    assert.ok(voiceLoudness(25, true) > voiceLoudness(25) * 1.5, 'a shout carries');
    const set = [], node = () => ({ gain: { value: 1, setTargetAtTime: (v) => set.push(['gain', v]) }, pan: { setTargetAtTime: (v) => set.push(['pan', v]) }, connect() {}, disconnect() {} });
    const ctx = { state: 'running', currentTime: 0, destination: {}, createGain: node, createStereoPanner: node };
    const oldFetch = globalThis.fetch;
    globalThis.fetch = () => new Promise(() => {});
    try {
        const V = new NpcVoices({ synth: null, Utterance: null, AudioCtor: null, storage: null, ctx: () => ctx, kokoro: { ok: true } });
        const ear = { x: 0, y: 1.6, z: 0, rx: 1, rz: 0 }, pos = { x: 12, y: 0, z: 0 };
        const now = () => { set.length = 0; V.update(ear); return { gain: set.find((s) => s[0] === 'gain')[1], pan: set.find((s) => s[0] === 'pan')[1] }; };
        V.update(ear);
        assert.ok(V.say('Walking over to you.', { seed: 5, priority: true, who: {}, pos }));
        const far = now();
        pos.x = 2;                       // they walk up
        const near = now();
        assert.ok(near.gain > far.gain * 2.5, `${far.gain} -> ${near.gain}`);
        assert.ok(near.pan > 0.5, 'on your right');
        pos.x = -4;                      // past you, to the other side
        assert.ok(now().pan < -0.5);
        ear.x = 100;                     // and you leave
        assert.equal(now().gain, 0);
        assert.equal(V.say('Hello?', { seed: 6, priority: true, who: {}, pos }), false, 'not started out of earshot');
    } finally { globalThis.fetch = oldFetch; }
});
