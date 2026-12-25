import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Witnesses, WITNESS, callScript, compass } from '../../js/game/witnesses.js';

/** A street of people at (x, 0), you at the origin; the voice says each line instantly. */
function world(xs, o = {}) {
    const peds = xs.map((x, i) => ({ id: i, x, z: 0, ok: true, aimed: false }));
    const log = { said: [], reports: [], phone: [], rings: [], unreported: 0 };
    let seq = 0.37;
    const w = new Witnesses({
        peds: () => peds,
        at: (p) => (p.ok === null ? null : p),
        able: (p) => p.ok,
        sees: o.sees || (() => true),
        player: () => ({ x: 0, z: 0 }),
        describe: () => ({ street: 'Wooster St', inCar: !!o.inCar, car: 'red Honda Civic', look: 'White guy.', weapon: o.weapon || null }),
        aimed: (p) => p.aimed,
        phone: (p, on) => log.phone.push([p.id, on]),
        speak: (text, who) => { log.said.push([who, text]); return true; },
        speaking: () => false,
        ring: (k) => log.rings.push(k),
        report: (type, x, z, level) => log.reports.push({ type, level }),
        wanted: () => (o.wanted ? o.wanted() : 0),
        unreported: () => log.unreported++,
        rand: () => { seq = (seq * 9301 + 0.211) % 1; return seq; }
    });
    return { w, peds, log };
}
const run = (w, s) => { for (let t = 0; t < s; t += 0.1) w.update(0.1); };

test('nobody around: the crime is never reported', () => {
    const { w, log } = world([200, 300]);
    assert.equal(w.crime('assault', 0, 0), false);
    run(w, 60);
    assert.equal(log.reports.length, 0);
});

test('a witness rings 911, the operator and caller talk it through, then the police are sent', () => {
    const { w, log } = world([15, 20, 25]);
    assert.equal(w.crime('assault', 0, 0), true);
    assert.equal(w.incidents[0].wit.length, 3);
    run(w, 60);
    assert.equal(log.reports.length, 1);
    assert.equal(log.reports[0].type, 'assault');
    assert.ok(log.rings.includes('ring') && log.rings.includes('pickup'));
    assert.equal(log.said[0][0], 'op');
    assert.ok(log.said.some(([who, t]) => who === 'caller' && /Wooster St/.test(t)), 'the caller says the street');
    assert.ok(log.said.some(([who, t]) => who === 'caller' && /on foot/.test(t)), 'and that you\'re on foot');
    assert.equal(w.pending, false);
});

test('gunshots are heard further off than a fight is seen', () => {
    const { w } = world([60]);
    assert.equal(w.crime('assault', 0, 0), false);
    assert.equal(w.crime('shooting', 0, 0), true);
});

test('more people about, more witnesses', () => {
    const few = world([10, 12]).w, many = world([5, 8, 10, 12, 14, 16, 18, 20]).w;
    few.crime('shooting', 0, 0); many.crime('shooting', 0, 0);
    assert.ok(many.incidents[0].wit.length > few.incidents[0].wit.length);
});

test('stop the caller and the call is cut; with nobody else, it goes unreported', () => {
    const { w, peds, log } = world([20]);
    w.crime('assault', 0, 0);
    for (let i = 0; i < 200 && !(w.active && w.active.call.state === 'talk'); i++) w.update(0.1);
    assert.ok(w.active, 'the call is going');
    peds[0].ok = false;                      // knocked down / killed
    run(w, 30);
    assert.equal(log.reports.length, 0);
    assert.equal(w.cut, 1);
    assert.equal(log.unreported, 1);
    assert.ok(log.said.some(([who, t]) => who === 'op' && /Hello|hear me/.test(t)), 'the operator to a dead line');
});

test('cut one caller off and another witness tries', () => {
    const { w, peds, log } = world([20, 26]);
    w.crime('shooting', 0, 0);
    for (let i = 0; i < 200 && !(w.active && w.active.call.state === 'talk'); i++) w.update(0.1);
    w.active.caller.ok = false;
    run(w, 80);
    assert.equal(w.cut, 1);
    assert.equal(log.reports.length, 1, 'the second one got through');
    void peds;
});

test('a gun held on the caller makes them hang up', () => {
    const { w, peds, log } = world([20]);
    w.crime('assault', 0, 0);
    for (let i = 0; i < 200 && !(w.active && w.active.call.state === 'talk'); i++) w.update(0.1);
    peds[0].aimed = true;
    run(w, 3);
    assert.ok(log.said.some(([who, t]) => who === 'caller' && /hanging up|Don't shoot/.test(t)));
    peds[0].aimed = false;
    run(w, 40);
    assert.equal(log.reports.length, 0);
});

test('the police already after you: the calls stop', () => {
    let stars = 0;
    const { w, log } = world([20], { wanted: () => stars });
    w.crime('assault', 0, 0);
    run(w, 4);
    stars = 2;
    run(w, 30);
    assert.equal(log.reports.length, 0);
    assert.equal(w.pending, false);
});

test('another crime nearby goes onto the same call and raises the stars', () => {
    const { w, log } = world([20, 25, 30]);
    w.crime('assault', 0, 0);
    w.crime('shooting', 5, 0);
    assert.equal(w.incidents.length, 1);
    run(w, 80);
    assert.equal(log.reports.length, 1);
    assert.ok(log.reports[0].level >= 2);
});

test('only people who can see it are witnesses', () => {
    const { w } = world([10, 15], { sees: (p) => p.x === 10 });
    w.crime('assault', 0, 0);
    assert.equal(w.incidents[0].wit.length, 1);
});

test('the call script: the car when you are in one, what you are carrying when not', () => {
    const r = () => 0.5;
    const car = callScript({ types: ['vehicular_homicide'], dead: true }, { street: 'Main St', inCar: true, car: 'blue Kaze GT', heading: 'north' }, r);
    const txt = car.map((l) => l.text).join(' ');
    assert.match(txt, /blue Kaze GT/);
    assert.match(txt, /heading north/);
    assert.match(txt, /dead|killed/);
    const foot = callScript({ types: ['shooting'] }, { street: 'Main St', inCar: false, look: 'White guy.', weapon: 'pistol' }, r).map((l) => l.text).join(' ');
    assert.match(foot, /on foot/);
    assert.match(foot, /pistol/);
    assert.equal(car[0].who, 'op');
});

test('compass: north is -z on the map', () => {
    assert.equal(compass(0, -1), 'north');
    assert.equal(compass(1, 0), 'east');
    assert.equal(compass(0, 1), 'south');
    assert.equal(compass(-1, 0), 'west');
    void WITNESS;
});

test('with the police turned off nobody calls, and a call under way ends there', () => {
    const { w, log } = world([15, 20, 25]);
    let off = false;
    w.h.off = () => off;
    assert.equal(w.crime('assault', 0, 0), true);
    for (let i = 0; i < 200 && !w.active; i++) w.update(0.1);
    assert.ok(w.active, 'somebody\'s ringing');
    off = true;
    run(w, 120);
    assert.equal(w.pending, false);
    assert.equal(log.reports.length, 0);
    assert.equal(log.unreported, 0);
    assert.equal(log.phone.at(-1)[1], false, 'the phone\'s put away');
    assert.equal(w.crime('shooting', 0, 0), false);
});
