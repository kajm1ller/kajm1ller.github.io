import test from 'node:test';
import assert from 'node:assert/strict';
import { gatherProps } from '../../js/game/ohioProps.js';
import { signalLamp } from '../../js/game/ohioSignals.js';

const block = {
    mapLamps: [0, 46, 0, 50000, 46, 0],
    lamps: [100, 100, 0, 90000, 0, 0],
    poles: [0, 0, 0, 400, 0, 0, 800, 0, 0, 60000, 0, 0],   // three near, one 6 km off
    spans: [0, 1, 0, 1, 2, 0, 2, 3, 0],
    signals: [200, 200, 0, 60, 2, 0, 99000, 0, 0, 60, 1, 1],
};

test('gatherProps keeps what is within the radius, and a span only with both its poles (re-indexed)', () => {
    const g = gatherProps([block], 0, 0, 1000);
    assert.deepEqual(g.lamps.mapLamps, [0, 46, 0]);
    assert.deepEqual(g.lamps.lamps, [100, 100, 0]);
    assert.equal(g.power.poles.length / 3, 3);
    assert.deepEqual(g.power.spans, [0, 1, 0, 1, 2, 0]);
    assert.equal(g.signals.length, 6);
    assert.equal(g.skipped, 0);
});

test('gatherProps leaves out (and counts) what has no ground yet', () => {
    const g = gatherProps([block], 0, 0, 1000, (x) => x < 50);   // ground only west of x = 50 m
    assert.deepEqual(g.power.spans, [0, 1, 0]);
    assert.ok(g.skipped >= 1);
});

test('the two signal phases are never green together', () => {
    for (let t = 0; t < 120; t += 0.5) assert.ok(!(signalLamp(0, t) === 2 && signalLamp(1, t) === 2), `t=${t}`);
    assert.equal(signalLamp(0, 1), 2);
    assert.equal(signalLamp(1, 1), 0);
});

test('gatherProps keeps the signs in range and re-indexes the street names across blocks', () => {
    const a = { mapLamps: [], lamps: [], poles: [], spans: [], signals: [], signs: [10, 10, 0, 0, 90000, 0, 0, 35],
        names: ['Main St', 'Far Rd'], nameSigns: [20, 20, 2, 0, 0, 1, 1571, 90000, 0, 1, 1, 0] };
    const b = { mapLamps: [], lamps: [], poles: [], spans: [], signals: [], signs: [], names: ['Elm St', 'Main St'], nameSigns: [30, 30, 2, 1, 0, 0, 1571] };
    const g = gatherProps([a, b], 0, 0, 1000);
    assert.deepEqual(g.signs, [10, 10, 0, 0]);
    assert.deepEqual(g.names, ['Main St', 'Far Rd', 'Elm St']);
    assert.deepEqual(g.nameSigns, [20, 20, 2, 0, 0, 1, 1571, 30, 30, 2, 0, 0, 2, 1571]);
});
