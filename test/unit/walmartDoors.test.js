import test from 'node:test';
import assert from 'node:assert/strict';
import { SlidingDoors, DOORS } from '../../js/game/walmart/walmartDoors.js';

test('the sliding doors open for whoever comes near, close behind them, and are solid while shut', () => {
    const D = new SlidingDoors(0);
    assert.equal(D.doors.length, 8);
    const d = D.doors[0];
    assert.ok(D.blocked(d.x, d.z, 0.4), 'shut: solid');
    for (let i = 0; i < 60; i++) D.update(1 / 60, [{ x: d.x, z: d.z + 2 }]);
    assert.equal(d.open, 1);
    assert.ok(!D.blocked(d.x, d.z, 0.4), 'open: walk through');
    assert.ok(Math.abs(d.leaves[0].position.x - d.x) > DOORS.HALF, 'the leaves slid apart');
    for (let i = 0; i < 120; i++) D.update(1 / 60, [{ x: d.x + 30, z: d.z }]);
    assert.equal(d.open, 0);
});
