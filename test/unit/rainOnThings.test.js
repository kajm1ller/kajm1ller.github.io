import test from 'node:test';
import assert from 'node:assert/strict';
import { PUDDLE, Wetness, puddleAt } from '../../js/game/wetGround.js';
import { surfaceGrip, throwRate } from '../../js/game/groundFx.js';
import { WIPERS, WiperMotor, wiperSpeed } from '../../js/game/wipers.js';

test('puddles fill while it rains and dry out after', () => {
    const w = new Wetness();
    w.step(1 / 60, 0);
    for (let i = 0; i < 60 * 20; i++) w.step(1 / 60, 1);
    assert.equal(w.wet, 1);
    assert.ok(w.puddle > 0.4 && w.puddle < 0.7, `${w.puddle} after 20 s`);
    for (let i = 0; i < 60 * 60; i++) w.step(1 / 60, 1);
    assert.equal(w.puddle, 1);
    for (let i = 0; i < 60 * 30; i++) w.step(1 / 60, 0);
    assert.ok(w.puddle > 0.8, 'still there half a minute later');
    for (let i = 0; i < 60 * 300; i++) w.step(1 / 60, 0);
    assert.equal(w.puddle, 0);
});

test('arriving in the rain, the ground is wet already', () => {
    const w = new Wetness().step(1 / 60, 0.6);
    assert.equal(w.wet, 1);
    assert.ok(w.puddle > 0.5);
});

test('about the share of the road meant to be is under water, and it repeats every period', () => {
    let n = 0, wet = 0;
    for (let x = 0; x < 64; x += 0.5) for (let z = 0; z < 64; z += 0.5) { n++; if (puddleAt(x, z, 1) > 0.5) wet++; }
    assert.ok(Math.abs(wet / n - PUDDLE.SHARE) < 0.05, `${wet / n}`);
    assert.ok(Math.abs(puddleAt(3.3, 7.7, 1) - puddleAt(3.3 + 64 * 100, 7.7 - 64 * 50, 1)) < 1e-6);
    assert.equal(puddleAt(3, 3, 0), 0);
});

test('wipers come on in the rain, faster in more of it, and park when it stops', () => {
    const m = new WiperMotor(0);
    for (let i = 0; i < 120; i++) m.step(1 / 60, false, 0);
    assert.equal(m.angle, WIPERS.REST);
    let top = 0;
    for (let i = 0; i < 60 * 3; i++) { m.step(1 / 60, true, 1); top = Math.max(top, m.angle); }
    assert.ok(top > WIPERS.REST + WIPERS.SWEEP * 0.98);
    for (let i = 0; i < 60 * 2; i++) m.step(1 / 60, false, 0);
    assert.equal(m.angle, WIPERS.REST);
    assert.ok(wiperSpeed(1).period < wiperSpeed(0.5).period);
    assert.ok(wiperSpeed(0.1).dwell > 1 && wiperSpeed(0.5).dwell === 0);
});

test('tyres dig up grass, spray a wet road, and leave a dry road alone', () => {
    assert.equal(throwRate(false, 0, 25, 0), 0);
    assert.ok(throwRate(false, 1, 25, 0) > 20);
    assert.ok(throwRate(true, 0, 12, 0) > 15);
    assert.ok(throwRate(true, 0, 1, 1) > throwRate(true, 0, 1, 0));
    assert.ok(surfaceGrip(true, 1) < surfaceGrip(true, 0) && surfaceGrip(true, 0) < surfaceGrip(false, 1) && surfaceGrip(false, 0) === 1);
});
