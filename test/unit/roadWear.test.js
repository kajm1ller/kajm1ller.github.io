import test from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_WEAR, roadHeight, roadWearTexture } from '../../js/game/roadWear.js';
import { BEAMS, PUDDLE, WET } from '../../js/game/wetGround.js';
import { Headlights } from '../../js/game/headlights.js';

test('the road is uneven, by millimetres, and the map repeats inside the puddles\' period', () => {
    let lo = 1, hi = -1;
    for (let x = 0; x < 16; x += 0.1) for (let z = 0; z < 16; z += 0.5) { const h = roadHeight(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    assert.ok(hi - lo > 0.008 && hi - lo < 0.08, `${hi - lo}`);
    assert.equal(PUDDLE.PERIOD % ROAD_WEAR.SIZE, 0);
    assert.equal(roadHeight(3.25, 5.5), roadHeight(3.25 + 160, 5.5 - 3200));
});

test('worn, but on average as light as it was', () => {
    const d = roadWearTexture().image.data;
    let sum = 0, dark = 0;
    for (let i = 2; i < d.length; i += 4) { sum += d[i]; if (d[i] < 80) dark++; }
    const n = d.length / 4;
    assert.ok(Math.abs(sum / n - 127.5) < 14, `${sum / n}`);
    assert.ok(dark / n > 0.004 && dark / n < 0.15, `${dark / n}`);
});

test('the nearest cars\' lamps go to the wet road, none by day', () => {
    const h = new Headlights({ add() {} });
    WET.uWet.value = 1;
    const cars = Array.from({ length: 20 }, (_, i) => ({ position: { x: 0, y: 0, z: -(100 - i * 5) }, yaw: 0, length: 4 }));
    h.update(1, 1, null, cars, { x: 0, z: 0 });
    assert.equal(WET.uBeams.value, BEAMS);
    assert.equal(WET.uBeamAt.value[0].z, -5 - 2);      // (the nearest first, at its nose)
    h.update(1, 0, null, cars, { x: 0, z: 0 });
    assert.equal(WET.uBeams.value, 0);
    WET.uWet.value = 0;
});
