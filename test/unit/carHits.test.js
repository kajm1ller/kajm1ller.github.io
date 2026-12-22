import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyCarHit, applyCarHit } from '../../js/game/carHits.js';
import { CarBuild } from '../../js/game/carSim.js';
import { platformOf } from '../../js/game/carParts.js';

const P = platformOf('civic');
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('wheel meshes are tyres or rims at their corner; lamps are lamps', () => {
    assert.deepEqual(classifyCarHit({ x: 0, y: 0, z: 0 }, P, 'wheel_tire_fl'), { zone: 'tyre', corner: 'FL', slots: [] });
    assert.equal(classifyCarHit({ x: 0, y: 0, z: 0 }, P, 'wheel_hubcap_rr').zone, 'wheel');
    assert.equal(classifyCarHit({ x: 0, y: 0, z: 0 }, P, 'headlight_left').light, 'headL');
    assert.equal(classifyCarHit({ x: 0, y: 0, z: 0 }, P, 'taillight_right').light, 'tailR');
});

test('the bay: radiator at the front, the engine in the middle, the dash behind it, the tank at the back', () => {
    const B = P.bay, y = (B.floor + B.top) / 2 + 0.1;
    const front = classifyCarHit({ x: 0, y, z: B.z0 + 0.05 }, P, 'sedan_body');
    assert.equal(front.zone, 'bay');
    assert.ok(front.slots.some(([s]) => s === 'radiator'));
    const mid = classifyCarHit({ x: 0, y, z: (B.z0 + B.z1) / 2 }, P, 'sedan_body');
    assert.ok(mid.slots.some(([s]) => s === 'head'));
    assert.equal(classifyCarHit({ x: 0, y: B.top + 0.2, z: B.z1 + 0.3 }, P, 'sedan_body').zone, 'dash');
    assert.equal(classifyCarHit({ x: 0, y: P.ground + 0.3, z: P.wheels.rear - 0.4 }, P, 'sedan_body').zone, 'tank');
    assert.equal(classifyCarHit({ x: 0.9, y: 0.55, z: -0.2 }, P, 'sedan_body').zone, 'body');
});

test('a shot radiator leaks and the engine overheats; a shot tyre goes flat', () => {
    const b = new CarBuild('civic');
    const hit = { zone: 'bay', slots: [['radiator', 1]] };
    const res = applyCarHit(b, hit, 1, seq(0.9, 0.5, 0.5, 0.1));
    assert.equal(res.slot, 'radiator');
    assert.ok(b.parts.radiator.cond < 1);
    assert.ok(b.state.leaks.coolant > 0);
    const c0 = b.fluids.coolant;
    b.settle(10);
    assert.ok(b.fluids.coolant < c0);

    applyCarHit(b, { zone: 'tyre', corner: 'FR', slots: [] }, 1);
    let flats = [];
    for (let i = 0; i < 20; i++) flats = b.settle(0.5);
    assert.deepEqual(flats.map((f) => f.c), ['FR']);
    b.patchHoles();
    assert.deepEqual(b.settle(1), []);
    assert.equal(b.adjust.psiFR, 32);
});

test('shooting the pistons out disables it', () => {
    const b = new CarBuild('civic');
    assert.equal(b.disabled(), '');
    for (let i = 0; i < 12; i++) applyCarHit(b, { zone: 'bay', slots: [['pistons', 1]] }, 1, seq(0.9, 0.5, 0.9, 0.9));
    assert.match(b.disabled(), /pistons/i);
});
