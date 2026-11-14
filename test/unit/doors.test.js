import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SwingDoor, DOOR } from '../../js/game/doors.js';
import { Visits, VISIT } from '../../js/game/houseVisit.js';

const door = (o = {}) => new SwingDoor({ hu: 0, hv: 0, cu: 1, cv: 0, su: 0, sv: 1, w: 1, y: 0, ...o });
const run = (d, secs, body = null) => { for (let i = 0; i < secs * 60; i++) d.step(1 / 60, body); };

test('a latched door stays shut until you take the handle, and a locked one rattles and stays shut', () => {
    const d = door(), ev = [];
    d.onEvent = (k) => ev.push(k);
    run(d, 1);
    assert.equal(d.angle, 0);
    assert.equal(d.push(0.5, 0.2, 0.3), false, 'walking into a latched door does nothing');
    const L = door({ locked: true });
    L.onEvent = (k) => ev.push(k);
    assert.equal(L.grab(), false);
    assert.equal(L.swingTo(1.5), false);
    assert.ok(ev.includes('rattle'));
    run(L, 1);
    assert.equal(L.angle, 0);
});

test('dragging the handle swings it, it carries on when let go, and friction stops it', () => {
    const d = door();
    assert.ok(d.grab());
    for (let i = 0; i < 40; i++) { d.drag(-0.015, 0.05); d.step(1 / 60); }
    assert.ok(d.angle > 0.5, `opened to ${d.angle}`);
    d.release();
    const a0 = d.angle, moving = d.vel;
    assert.ok(moving > 0, 'still swinging');
    run(d, 0.2);
    assert.ok(d.angle > a0, 'carries on');
    run(d, 8);
    assert.ok(Math.abs(d.vel) < 0.02 && d.angle <= DOOR.MAX, 'comes to rest');
});

test('thrown shut it bangs and latches; it never leaves its stops', () => {
    const d = door({ angle: 1.5 }), ev = [];
    d.onEvent = (k) => ev.push(k);
    d.vel = -5;
    run(d, 2);
    assert.equal(d.angle, 0);
    assert.ok(d.latched);
    assert.ok(ev.includes('slam'));
    const o = door({ angle: 1 });
    o.vel = 20;
    run(o, 2);
    assert.ok(o.angle <= DOOR.MAX && o.angle >= 0);
});

test('a door can\'t close through you, and one that\'s ajar gets pushed out of the way', () => {
    const d = door({ angle: 1.2 }), at = d.at(0.5, 0.6), body = { u: at[0], v: at[1], y: 0, r: 0.25 };
    d.vel = -3;
    run(d, 2, body);
    assert.ok(d.angle > 0.3, `stopped at ${d.angle}`);
    const a = door({ angle: 0.4 }), [u, v] = a.at(0.6);
    assert.ok(a.push(u, v + 0.05, 0.2));
    assert.ok(a.dist(u, v + 0.05) >= 0.2);
});

test('swinging by itself gets there and stays', () => {
    const d = door();
    assert.ok(d.swingTo(1.5, 0.9));
    run(d, 3);
    assert.ok(Math.abs(d.angle - 1.5) < 0.05, `at ${d.angle}`);
    d.swingTo(0, 0.9);
    run(d, 3);
    assert.ok(d.shut);
});

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('doors differ: some locked, some not; the same door stays as it is', () => {
    const V = new Visits();
    let locked = 0;
    for (let i = 0; i < 400; i++) if (V.state(String(1000 + i), 0).locked) locked++;
    assert.ok(locked > 120 && locked < 320, `${locked} of 400`);
    const s = V.state('42', 0), first = s.locked;
    assert.equal(V.state('42', 1).locked, first);
});

test('knocking: sometimes they come, sometimes they don\'t, and an empty house never answers', () => {
    const V = new Visits();
    const empty = V.state('empty', 0);
    V.home = () => false;
    for (let i = 0; i < 20; i++) assert.equal(V.knock(empty, 0).answer, false);
    delete V.home;
    V.home = () => true;
    let yes = 0;
    for (let i = 0; i < 300; i++) { const s = V.state(`k${i}`, 0); if (V.knock(s, 0).answer) yes++; }
    assert.ok(yes > 150 && yes < 290, `${yes} of 300`);
});

test('at the door: talking helps, and asking can get you in or the door shut', () => {
    const V = new Visits({ rng: seq(0.5) }), s = V.state('a', 0);
    s.mood = 'friendly';
    const n = V.doorTalk(s, 0, false);
    assert.ok(n.options.some((o) => o.id === 'phone') && n.options.some((o) => o.id === 'ask'));
    assert.ok(!n.options.some((o) => o.id === 'threat'), 'no threatening without a gun');
    const before = V._odds(s, 0.2, {});
    const r = V.respond(s, n, 'hello', {});
    assert.equal(r.outcome, null);
    assert.ok(V._odds(s, 0.2, {}) > before);
    assert.ok(!r.options.some((o) => o.id === 'hello'), 'you only say that once');
    const yes = new Visits({ rng: seq(0.01) }), sy = yes.state('b', 0);
    assert.equal(yes.respond(sy, n, 'phone', {}).outcome, 'invite');
    assert.ok(sy.guest);
    const no = new Visits({ rng: seq(0.99) }), sn = no.state('c', 0);
    assert.equal(no.respond(sn, n, 'ask', {}).outcome, 'refuse');
    assert.ok(sn.locked, 'they lock up after you');
    no.respond(sn, n, 'ask', {});
    assert.equal(no.respond(sn, n, 'ask', {}).outcome, 'police', 'keep at it and they call the police');
});

test('in their house: explain yourself or ignore them, and they\'ll ask you to leave', () => {
    const V = new Visits({ rng: seq(0.99) }), s = V.state('d', 0), n = V.caughtTalk(s, false);
    assert.ok(n.options.some((o) => o.id === 'wrong'));
    assert.equal(V.respond(s, n, 'wrong', {}).outcome, 'askLeave');
    assert.equal(V.ignored(n).outcome, null, 'first they say hey');
    assert.equal(V.ignored(n).outcome, 'askLeave', 'then you\'re out');
    const B = new Visits({ rng: seq(0.01) }), b = B.state('e', 0), m = B.caughtTalk(b, false);
    b.mood = 'friendly';
    assert.equal(B.respond(b, m, 'gas', {}).outcome, 'stay', 'a good story can work');
    assert.ok(b.guest);
    const G = new Visits({ rng: seq(0.5) }), g = G.state('f', 0), gn = G.caughtTalk(g, true);
    assert.equal(G.respond(g, gn, 'threat', { gun: true }).outcome, 'robbery');
    assert.ok(['police', 'fight', 'flee'].includes(V.escalate(s)));
    assert.ok(VISIT.LEAVE_TIME > 0);
});
