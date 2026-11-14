import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrafficManager } from '../../js/game/traffic.js';

test('cleanup: a car near the player that has not moved since the last look is taken off the road', () => {
    const car = (x, z, extra = {}) => ({ retired: false, vehicle: Object.assign({ position: { x, z } }, extra) });
    const stuck = car(10, 0), moving = car(20, 0), far = car(5000, 0), dead = car(30, 0, { driverDead: true });
    const slept = [];
    const M = { agents: [stuck, moving, far, dead], _sleep(i) { slept.push(this.agents.splice(i, 1)[0]); } };
    const centre = { x: 0, z: 0 };
    assert.equal(TrafficManager.prototype.cleanupStuck.call(M, centre), 0);     // first look: only remembered
    moving.vehicle.position.x += 40;
    assert.equal(TrafficManager.prototype.cleanupStuck.call(M, centre), 1);
    assert.deepEqual(slept, [stuck]);
});
