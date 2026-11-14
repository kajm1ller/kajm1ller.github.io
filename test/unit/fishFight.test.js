import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FISH, rollCatch } from '../../js/game/fishSpecies.js';
import { FishFight, FIGHT, pullOf, feelOf } from '../../js/game/fishFight.js';

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

/** Plays a fight with `bot(fight) -> { reel, steer }` and says how it ended (and how long it took). */
function play(sp, bot, seed = 1, big = 0.5) {
    const r = rng(seed), roll = rollCatch(sp, () => big);
    const f = new FishFight(sp, roll, 18, { rand: r });
    for (let i = 0; i < 60 * 240; i++) { const res = f.step(1 / 60, bot(f)); if (res) return { res, t: f.t, f }; }
    return { res: 'timeout', t: 240, f };
}
// does what the cues ask: eases off for surges and jumps, leans against runs, reels while there's room under the band's top
const good = (f) => {
    const cue = f.cue;
    return { reel: cue !== 'ease' && f.tension < (f.lo + f.hi) / 2 + 4, steer: cue === 'steerL' ? -1 : cue === 'steerR' ? 1 : 0 };
};
const holdDown = () => ({ reel: true, steer: 0 });
const nothing = () => ({ reel: false, steer: 0 });

const byPull = FISH.map((sp) => ({ sp, pull: pullOf(sp, rollCatch(sp, () => 0.5)) })).sort((a, b) => a.pull - b.pull);
const weak = byPull.slice(0, 40).map((o) => o.sp), strong = byPull.slice(-40).map((o) => o.sp);
const mid = byPull.slice(980, 1020).map((o) => o.sp);

test('someone who plays it properly lands nearly everything, in a sensible time', () => {
    for (const [name, list, least] of [['weak', weak, 0.95], ['middling', mid, 0.9], ['strong', strong, 0.8]]) {
        let landed = 0, time = 0;
        list.forEach((sp, i) => { const o = play(sp, good, i + 3); if (o.res === 'landed') { landed++; time += o.t; } });
        assert.ok(landed / list.length >= least, `${name}: landed ${landed} of ${list.length}`);
        const avg = time / Math.max(1, landed);
        assert.ok(avg > 5 && avg < 90, `${name}: ${avg.toFixed(1)} s a fish`);
    }
});

test('small fish can just be wound in; big ones snap the line if you try', () => {
    let small = 0, snapped = 0;
    weak.forEach((sp, i) => { if (play(sp, holdDown, i + 1).res === 'landed') small++; });
    strong.forEach((sp, i) => { if (play(sp, holdDown, i + 1, 0.9).res === 'snap') snapped++; });
    assert.ok(small / weak.length > 0.9, `${small} small ones landed`);
    assert.ok(snapped / strong.length > 0.65, `${snapped} lines snapped`);
});

test('doing nothing loses the fish, and never by a snapped line', () => {
    for (const list of [weak, mid, strong]) list.forEach((sp, i) => {
        const o = play(sp, nothing, i + 9);
        assert.ok(o.res === 'slack' || o.res === 'spooled', `${sp.name}: ${o.res}`);
    });
});

test('a surge or a jump is always warned of, and followed by a rest', () => {
    const sp = FISH.find((f) => f.fight.style === 'jumper' && f.fight.strength > 0.5);
    const f = new FishFight(sp, rollCatch(sp, () => 0.5), 20, { rand: rng(5) });
    let prev = f.mode, seen = 0;
    for (let i = 0; i < 60 * 60 && !f.result; i++) {
        f.step(1 / 60, good(f));
        if (f.mode !== prev) {
            if (f.mode === 'surge' || f.mode === 'jump') { assert.equal(prev, 'warn'); seen++; }
            if (prev === 'surge' || prev === 'jump') assert.ok(f.mode === 'rest' || f.mode === 'spent', `after a ${prev}: ${f.mode}`);
            prev = f.mode;
        }
    }
    assert.ok(seen > 0, 'it never surged or jumped');
});

test('leaning the rod against a run widens the band and stops it taking line', () => {
    const sp = strong[10], roll = rollCatch(sp, () => 0.5);
    const a = new FishFight(sp, roll, 20, { rand: rng(2) }), b = new FishFight(sp, roll, 20, { rand: rng(2) });
    assert.equal(a.mode, 'run');
    for (let i = 0; i < 30; i++) { a.step(1 / 60, { reel: false, steer: -a.dir }); b.step(1 / 60, { reel: false, steer: 0 }); }
    assert.ok(a.steerOK && !b.steerOK);
    assert.ok(a.hi - a.lo > b.hi - b.lo);
    assert.ok(a.dist < b.dist, 'it took line anyway');
    assert.ok(a.stamina < b.stamina, 'it tired no faster');
});

test('a well-timed strike helps; the feel of a fish follows how hard it pulls', () => {
    const sp = mid[0], roll = rollCatch(sp, () => 0.5);
    const a = new FishFight(sp, roll, 20, { perfect: true }), b = new FishFight(sp, roll, 20);
    assert.ok(a.hi - a.lo > b.hi - b.lo && a.stamina < b.stamina);
    assert.equal(feelOf(0.1), 'Something small');
    assert.equal(feelOf(1.2), 'A monster');
    assert.ok(FIGHT.FREE_MAX < 100);
});
