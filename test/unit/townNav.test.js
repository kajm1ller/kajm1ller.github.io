import test from 'node:test';
import assert from 'node:assert/strict';
import { CityNav, mergeNavData } from '../../js/game/cityNav.js';

const nav = (x0) => ({
    roadNodes: [x0, 0, x0 + 100, 0],
    roads: [[0, 1, 0, 30, 2, 130, 10, [x0, 0, x0 + 100, 0]]],
    walk: { x: [x0, x0 + 50], z: [20, 20], e: [0, 1, 0] },
    furniture: [3, x0, 30, 0],
    seats: [x0, 30, 0, 1, 0, 3],
    hangouts: [x0, 40, 0],
    doors: [x0 + 50, 30, 1, 0],
    parking: [x0, 50, 0],
    driveThrus: [],
    control: { signals: [1], allWayStops: [], stops: [0, 1] }
});

test('mergeNavData: the town comes after the city, its indices moved past the city\'s', () => {
    const m = mergeNavData(nav(0), nav(1000));
    assert.deepEqual(m.roads[1].slice(0, 2), [2, 3]);
    assert.deepEqual(m.walk.e, [0, 1, 0, 2, 3, 0]);
    assert.equal(m.seats[6 + 3], 3);            // access node
    assert.equal(m.seats[6 + 4], 1);            // its own seat cluster
    assert.equal(m.hangouts[3 + 2], 2);
    assert.equal(m.doors[4 + 2], 3);
    assert.deepEqual(m.control.signals, [1, 3]);
    assert.deepEqual(m.control.stops, [0, 1, 1, 1]);
    const c = new CityNav(m);
    assert.equal(c.roads.length, 2);
    assert.equal(c.nodeCount, 4);
    assert.ok(Math.abs(c.roads[1].pts[0] - 100) < 1e-6);   // (decimetres -> metres)
});
