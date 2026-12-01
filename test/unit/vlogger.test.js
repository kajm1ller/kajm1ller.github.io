import test from 'node:test';
import assert from 'node:assert/strict';
import { Vlogger, fillLine, describe } from '../../js/game/vlogger.js';
import { VLOG_LINES } from '../../js/game/vlogLines.js';

function rig() {
    const said = [];
    let busy = 0;
    const v = new Vlogger({ say: (t) => { said.push(t); busy = 1.2; return true; }, speaking: () => busy > 0, rand: (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })() });
    const run = (sec, st = {}) => { for (let t = 0; t < sec; t += 0.1) { busy -= 0.1; v.update(0.1, st); } };
    return { v, said, run };
}

test('Vlog: starts with the intro, every intro line says the line it should', () => {
    const { v, said, run } = rig();
    v.start({ street: 'Wooster Street', time: 'afternoon' });
    run(0.5);
    assert.ok(said[0].startsWith('Hey guys, today we\'re going to be doing a vlog'), said[0]);
    for (const L of VLOG_LINES.intro) assert.ok(L.startsWith('Hey guys, today we\'re going to be doing a vlog'));
});

test('Vlog: reacts to what happens, in YouTuber fashion, slots filled', () => {
    const { v, said, run } = rig();
    v.start({});
    run(2);
    v.event('kill', { who: describe({ style: 'older', female: true, seed: 0 }), female: true, weapon: 'Pistol' });
    run(2);
    const k = said[said.length - 1];
    assert.ok(/old lady|grandma|old woman/.test(k) && /guys/i.test(k), k);
    assert.ok(!/\{/.test(said.join(' ')), 'no unfilled slots');
    v.event('bigCrash', { car: 'Honda Civic' });
    run(2);
    assert.ok(/guys/i.test(said[said.length - 1]));
});

test('Vlog: three kills in a row is a spree, with the count', () => {
    const { v, said, run } = rig();
    v.start({});
    run(2);
    for (let i = 0; i < 3; i++) { v.event('kill', { who: 'this guy', female: false, weapon: 'Rifle' }); run(1.5); }
    assert.ok(said.some((s) => /3/.test(s)), said.join(' | '));
});

test('Vlog: talks by itself when nothing happens, about what you\'re doing', () => {
    const { v, said, run } = rig();
    v.start({});
    run(40, { driving: true, car: 'Honda Civic', street: 'Main Street', speed: 12 });
    assert.ok(said.length >= 3, said.join(' | '));
    const kinds = [];
    const say = v.o.say;
    v.o.say = (t, q) => { kinds.push(q && q.kind); return say(t, q); };
    run(1, { driving: true, car: 'Honda Civic', street: 'Main Street', speed: 12, stars: 2 });
    run(3, { driving: true, car: 'Honda Civic', street: 'Main Street', speed: 12, stars: 2 });
    assert.ok(kinds.includes('wanted'), 'notices the cops: ' + kinds.join(','));
});

test('Vlog: lines that need a slot that isn\'t known are skipped', () => {
    assert.equal(fillLine('On {street} now', {}), null);
    assert.equal(fillLine('{who}\'s head', { who: 'this guy' }), 'This guy\'s head');
});

test('Vlog: some lines laugh (a haha or a lol), not all, never twice', async () => {
    const { laugh, LAUGH_CHANCE } = await import('../../js/game/vlogger.js');
    let s = 3;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const L = /\b(a?ha(ha)+|lol|lmao)\b/ig;
    let n = 0, laughed = 0;
    for (const kind in VLOG_LINES) for (const line of VLOG_LINES[kind]) {
        const out = laugh(line, rand, { chance: LAUGH_CHANCE });
        n++;
        const m = out.match(L) || [];
        assert.ok(m.length <= 1, out);
        if (m.length) laughed++;
    }
    assert.ok(laughed > n * 0.15 && laughed < n * 0.5, `${laughed} of ${n} laugh`);
});

test('Vlog: never quiet: a line a moment after the last, about what is around', () => {
    const { v, said, run } = rig();
    const st = { moving: true, street: 'Main Street', district: 'Downtown Bars', weather: 'rainy', clock: '9:10', time: 'night', nearWho: 'this old man', people: 4, item: 'Shotgun' };
    v.start(st);
    run(60, st);
    assert.ok(said.length >= 25, `${said.length} lines in a minute`);
    assert.ok(new Set(said).size > said.length * 0.9, 'hardly any repeats');
    assert.ok(said.some((l) => /Main Street/.test(l)) && said.some((l) => /rainy/.test(l)), said.join(' | '));
});

test('high and drunk talk by drug and how far gone; business and Walmart talk', () => {
    const { v, said, run } = rig();
    v.start();
    run(60, { foot: true, buzz: { kind: 'psych', tier: 2 } });
    assert.ok(said.some((t) => VLOG_LINES.onPsychHard.some((L) => t.includes(L.slice(4, 30)))), said.join(' | '));
    for (const k of ['weed', 'stim', 'meth', 'opioid', 'ketamine', 'psych', 'drunk']) {
        const K = k.charAt(0).toUpperCase() + k.slice(1);
        assert.ok(VLOG_LINES['on' + K].length && VLOG_LINES['on' + K + 'Hard'].length, k);
    }
    const r = rig();
    r.v.start();
    r.run(90, { foot: true, biz: { kind: 'food', name: 'Pagliai\'s' } });
    assert.ok(r.said.some((t) => t.includes('Pagliai\'s')), r.said.join(' | '));
    assert.ok(r.v.event('enterWalmart'));
});
