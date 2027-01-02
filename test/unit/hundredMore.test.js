/** A hundred more (docs/FEATURES.md): yards, what cars carry, farm country, the water, the street, the night sky; and the wildlife. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { yardOf, OUT, ODDS, YARDS } from '../../js/game/yards.js';
import { yardModels } from '../../js/game/yardModels.js';
import { roleFor, roofOf, ROLES } from '../../js/game/carThings.js';
import { CAR_MODELS } from '../../js/game/carModels.js';
import { farmOf, farmWork, grazed, amishAt, COUNTRY } from '../../js/game/country.js';
import { season, chirps } from '../../js/game/outdoors.js';
import { bellBetween, sirenTest, outWith, manner } from '../../js/game/streetBits.js';
import { moonPhase, moonLit, eclipse, skyDark, CITIES } from '../../js/game/nightSky.js';
import { KINDS, whoComes, wildness, bearCountry } from '../../js/game/fauna.js';
import { Deer, WILD } from '../../js/game/wildlife.js';

const day = (o) => ({ month: 6, date: 15, hour: 13, day: 3, temp: 75, rain: 0, snow: 0, darkness: 0, windK: 0.1, ...o });
const on = (k, o) => !!OUT[k](day(o));

test('a yard is the same every time, and each thing about as common as it should be', () => {
    assert.deepEqual(yardOf(120.5, -44), yardOf(120.5, -44));
    const n = {}, N = 3000;
    for (let i = 0; i < N; i++) { const y = yardOf(i * 13.7, (i * 37.1) % 911); for (const k in y) n[k] = (n[k] || 0) + (y[k] ? 1 : 0); }
    for (const k in ODDS) assert.ok(Math.abs(n[k] / N - ODDS[k]) < 0.06, `${k} ${n[k] / N}`);
});

test('things are out in their season and no other', () => {
    assert.ok(on('pumpkin', { month: 9, date: 20 })); assert.ok(!on('pumpkin', {}));
    assert.ok(on('inflatable', { month: 11 })); assert.ok(!on('inflatable', { month: 1 }));
    assert.ok(on('washing', {})); assert.ok(!on('washing', { rain: 0.5 })); assert.ok(!on('washing', { temp: 30 }));
    assert.ok(on('pool', {})); assert.ok(!on('pool', { month: 0, temp: 20 }));
    assert.ok(on('shovel', { snow: 0.5 })); assert.ok(!on('shovel', {}));
});

test('the bins go out the night before, and are emptied', () => {
    const D = YARDS.BIN_DAY;
    assert.ok(on('bins', { day: D - 1, hour: 20 })); assert.ok(on('bins', { day: D, hour: 8 })); assert.ok(!on('bins', { day: D, hour: 20 })); assert.ok(!on('bins', { day: D + 1 }));
    assert.ok(on('emptied', { day: D, hour: 12 })); assert.ok(!on('emptied', { day: D, hour: 7 })); assert.ok(on('binsHome', { day: D + 2 }));
});

test('every model has vertices, and nothing in it is broken', () => {
    const M = yardModels();
    for (const k in M) { const p = M[k].attributes.position; assert.ok(p.count > 20, k); assert.ok(p.array.every(Number.isFinite), k); assert.ok(M[k].attributes.color, k); }
});

test('cars only carry what they can, when they would', () => {
    const o = day({ snow: 1, month: 11, date: 10 });
    for (let i = 0; i < 400; i++) {
        const r = roleFor('pickup', true, o); if (r) assert.ok(ROLES[r].on('pickup'));
        assert.notEqual(roleFor('sedan', true, day({})), 'tree'); assert.notEqual(roleFor('sedan', true, o), 'plough'); assert.notEqual(roleFor('sedan', false, o), 'pizza');
    }
    assert.equal(roleFor('pickup', true, o, () => 0), 'plough');
});

test('every model has a roof to put things on and a bonnet for the snow', () => {
    for (const id in CAR_MODELS) { const r = roofOf(id); assert.ok(r.len > 0.3 && r.half > 0.3 && r.y > 0.7, id); assert.ok(r.nose < r.z && r.tail > r.z, id); assert.ok(Number.isFinite(r.hood.pitch), id); }
});

test('farms: the same land every time, work in its season, grazed inside the fence', () => {
    assert.deepEqual(farmOf(3, -8), farmOf(3, -8));
    assert.ok(farmWork(day({ month: 9 })).combine > 0.9); assert.equal(farmWork(day({ month: 9, rain: 0.5 })).combine, 0); assert.ok(farmWork(day({ month: 3 })).tractor > 0.9); assert.equal(farmWork(day({ month: 0 })).duster, 0);
    let seen = 0;
    for (let i = 0; i < 60; i++) { const F = farmOf(i, 5), x = (i + 0.5) * COUNTRY.CELL + F.dx, z = 5.5 * COUNTRY.CELL + F.dz; if (F.kind === 'cows') { seen++; assert.ok(grazed(x, z)); } }
    assert.ok(seen > 2);
    assert.ok(amishAt(144000, 90000) && !amishAt(0, 0));
});

test('ponds and insects keep to their months', () => {
    const s = (o) => season(day(o));
    assert.ok(s({}).butterflies > 0.5); assert.equal(s({ month: 0, temp: 20 }).butterflies, 0); assert.ok(s({ month: 4 }).ducklings); assert.ok(s({ hour: 20.5, darkness: 0.6 }).bats > 0.5); assert.ok(s({ month: 9, hour: 6.5, temp: 40 }).mist > 0.5); assert.ok(s({ month: 3 }).petals);
    assert.ok(Math.abs(chirps(70) * 15 + 37 - 67) < 6); assert.ok(chirps(85) > chirps(60));
});

test('the clock: school bells, the siren test, who is out with a machine', () => {
    assert.ok(bellBetween(2, 9, 7.99, 8.01)); assert.ok(!bellBetween(6, 9, 7.99, 8.01)); assert.ok(!bellBetween(2, 6, 7.99, 8.01)); assert.ok(!bellBetween(2, 9, 9, 9.1));
    assert.ok(sirenTest(6, 11.99, 12)); assert.ok(!sirenTest(5, 11.99, 12)); assert.ok(!sirenTest(6, 3, 13));
    assert.equal(outWith(day({})), 'mower'); assert.equal(outWith(day({ month: 9 })), 'blower'); assert.equal(outWith(day({ month: 0, snow: 1 })), 'snowblower'); assert.equal(outWith(day({ hour: 23 })), null);
    assert.ok(manner(20, 0, 0).includes('shiver')); assert.ok(manner(92, 0, 0).includes('fan')); assert.equal(manner(65, 0, 0), null);
});

test('the moon is where it really is in its month', () => {
    // (new on 6 January 2000; a full moon on 23 December 2026 and 22 January 2027)
    assert.ok(Math.abs(moonPhase(Date.UTC(2000, 0, 6, 18, 14)) % 1) < 0.01);
    assert.ok(moonLit(moonPhase(Date.UTC(2027, 0, 22, 12))) > 0.97); assert.ok(moonLit(moonPhase(Date.UTC(2027, 0, 7, 20))) < 0.03);
    let n = 0; for (let d = 0; d < 400; d++) if (eclipse(0.5, d, 24) > 0.5) n++;
    assert.ok(n > 50 && n < 160); assert.equal(eclipse(0.2, 1, 24), 0);
    assert.ok(skyDark(0, 0, CITIES) < 0.5); assert.ok(skyDark(-20000, 15000, CITIES) > 0.8);
});

test('no wild animals in the middle of a town, a few at its edges, and plenty in the country', () => {
    for (const t of ['DOWNTOWN', 'BARS', 'COMMERCIAL', 'WOOSTER', 'INDUSTRIAL', 'STUDENT', 'UNIVERSITY']) assert.equal(wildness(t), 0, t);
    assert.equal(wildness('OUTSKIRTS'), 1); assert.ok(wildness('SUBURB') > 0 && wildness('SUBURB') < 0.5);
    const night = day({ hour: 23, darkness: 1, temp: 55 }), got = new Set(), edge = new Set();
    for (let i = 0; i < 400; i++) { got.add(whoComes(night, 1, i / 400)); edge.add(whoComes(night, 0.3, i / 400)); }
    for (const k of ['fox', 'coyote', 'raccoon', 'opossum', 'skunk']) assert.ok(got.has(k), k);
    assert.ok(!got.has('groundhog') && !got.has('bear')); assert.ok(edge.has('raccoon') && !edge.has('coyote') && !edge.has('bear'));
    assert.ok(!bearCountry(0, 0) && bearCountry(220000, 0));
    for (const k in KINDS) assert.ok(KINDS[k].run >= KINDS[k].walk, k);
});

test('a deer in the headlights stands, then goes at the last moment (or when you sound the horn)', () => {
    const d = new Deer(0, 0, Math.PI / 2), g = () => 0; d.state = 'freeze'; d.t = 0; d.nerve = 20;
    for (let i = 0; i < 60; i++) d.step(1 / 60, { x: 0, z: 60, speed: 20, car: true }, g);
    assert.equal(d.state, 'freeze'); assert.equal(d.x, 0);
    d.step(1 / 60, { x: 0, z: 15, speed: 20, car: true }, g); assert.equal(d.state, 'run');
    for (let i = 0; i < 120; i++) d.step(1 / 60, { x: 0, z: 15, speed: 20, car: true }, g);
    assert.ok(Math.hypot(d.x, d.z) > 8); assert.ok(WILD.CROSS_EVERY[1] < 200);
});
