import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PickGame, PICK } from '../../js/game/lockpick.js';

const turn = (g, secs) => { const out = []; for (let i = 0; i < secs * 60; i++) { const r = g.update(1 / 60, true); if (r) out.push(r); if (g.done) break; } return out; };
const at = (g, deg) => { g.pick = deg; };

test('with the pick in the sweet spot the lock turns all the way and opens', () => {
    const g = new PickGame({ level: 1, rng: () => 0.7 });
    at(g, g.spot);
    assert.equal(g.limit, 1);
    assert.ok(turn(g, 2).includes('open'));
    assert.ok(g.done);
});

test('the closer the pick, the further it turns, and it always gives a little', () => {
    const g = new PickGame({ level: 2, rng: () => 0.5 });
    let last = 0;
    for (const off of [60, 40, 25, 12, 0]) {
        at(g, g.spot + off);
        assert.ok(g.limit >= last, `at ${off}: ${g.limit} under ${last}`);
        last = g.limit;
    }
    at(g, g.spot + 80);
    assert.ok(g.limit >= PICK.MIN_TURN && g.limit < 0.2);
});

test('forcing it where it will not go strains and snaps the pick, and the lock turns back', () => {
    const g = new PickGame({ level: 3, rng: () => 0.5 });
    at(g, g.spot + 50);
    const ev = turn(g, 3);
    assert.ok(ev.includes('break'));
    assert.ok(!g.done);
    assert.ok(g.breaks >= 1);
    assert.equal(g.health > 0, true);
});

test('you can only move the pick while the lock is at rest', () => {
    const g = new PickGame({ level: 0, rng: () => 0.5 });
    g.move(100);
    const p = g.pick;
    assert.ok(p !== 0);
    at(g, p);
    g.update(0.2, true);
    assert.ok(g.turn > 0.02);
    g.move(200);
    assert.equal(g.pick, p);
    for (let i = 0; i < 60; i++) g.update(1 / 60, false);
    assert.equal(g.turn, 0);
    g.move(50);
    assert.notEqual(g.pick, p);
});

test('harder locks have narrower spots and break picks sooner', () => {
    const [a, b] = [PICK.LEVELS[0], PICK.LEVELS[3]];
    assert.ok(a.sweet > b.sweet && a.health > b.health);
});
