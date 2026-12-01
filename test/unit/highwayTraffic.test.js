import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HighwayNet, HighwayTraffic, idm, HW_CONFIG } from '../../js/game/highwayTraffic.js';

// a straight 3-lane one-way motorway heading east (x), 6 km in three ways joined end to end (decimetres)
const way = (a, b, x0, x1) => [1 | 4, 3, 0, 290, 150, a, b, x0 * 10, 0, x1 * 10, 0];
const data = { ways: [way(0, 1, -3000, -1000), way(1, 2, -1000, 1000), way(2, 3, 1000, 3000)] };

function fakeVehicle(i) {
    return { id: 'hw' + i, position: { x: 0, y: 0, z: 0 }, velocity: { set() {} }, yaw: 0, speed: 0 };
}

test('the net: lanes from the inside, the way on, projection', () => {
    const net = new HighwayNet(data);
    assert.equal(net.ways.length, 3);
    const w = net.ways[1];
    // width 15 m, 3 lanes: inside shoulder 0.8 m: lane 0 centred 6.7 m left of the centre line... (right offsets rise)
    assert.ok(net.laneOffset(w, 1, 0) < net.laneOffset(w, 1, 2));
    assert.ok(Math.abs(net.laneOffset(w, 1, 1) - net.laneOffset(w, 1, 0) - HW_CONFIG.LANE) < 1e-9);
    assert.equal(net.next(net.ways[0], 1).w, w);
    assert.equal(net.next(net.ways[2], 1), null);
    const p = net.project(0, 5, 25, 1, 0);
    assert.equal(p.w, w);
    assert.ok(Math.abs(p.s - 1000) < 1e-6 && Math.abs(p.lat - 5) < 1e-6);   // heading east, +z is to the right
});

test('IDM: free road speeds up, a stopped car close ahead brakes hard', () => {
    assert.ok(idm(20, 30, 1e9, 0, 1.4, 1.5, 2.2) > 0);
    assert.ok(idm(25, 30, 15, 0, 1.4, 1.5, 2.2) < -5);
});

test('a busy motorway: no car runs into another, cars overtake, the distracted wander and wake', () => {
    const list = [];
    const hw = new HighwayTraffic({ list, makeVehicle: fakeVehicle, pool: 120 });
    hw.net = new HighwayNet(data);
    let changes = 0, distractedSeen = 0;
    for (let t = 0; t < 180 * 20; t++) {
        hw.update(0.05, { x: 0, z: 400, speed: 0 });
        changes = hw.stats.changes;
        distractedSeen = Math.max(distractedSeen, hw.stats.distracted);
        // nobody overlapping the car ahead in the same lane
        for (const a of hw.agents) {
            if (a.wreck) continue;
            for (const b of hw.agents) {
                if (a === b || a.w !== b.w || Math.abs(a.laneF - b.laneF) > 0.3) continue;
                const ds = b.s - a.s;
                if (ds > 0) assert.ok(ds > HW_CONFIG.LEN * 0.6, `cars ${ds.toFixed(1)} m apart at t ${(t * 0.05).toFixed(1)}`);
            }
        }
    }
    assert.ok(hw.agents.length > 40, 'lots of cars: ' + hw.agents.length);
    assert.equal(list.length, hw.agents.length);
    assert.ok(changes > 5, 'lane changes: ' + changes);
    assert.ok(distractedSeen > 0);
    for (const a of hw.agents) assert.ok(a.speed >= 0 && a.speed < 40);
});

test('the player merging from the right gets room; a wreck is driven round', () => {
    const list = [];
    const hw = new HighwayTraffic({ list, makeVehicle: fakeVehicle, pool: 120 });
    hw.net = new HighwayNet(data);
    // fill the road, then merge alongside the outside lane (on the shoulder, 2.6 m right of its centre) at 25 m/s
    for (let t = 0; t < 60 * 20; t++) hw.update(0.05, { x: 0, z: 400, speed: 0 });
    const w = hw.net.ways[1], zOut = hw.net.laneOffset(w, 1, 2) + 2.6;
    let x = -600;
    for (let t = 0; t < 40 * 20; t++) { x += 25 * 0.05; hw.update(0.05, { x, z: zOut, speed: 25, yaw: -Math.PI / 2 }); }
    assert.ok(hw.stats.merges > 0, 'someone moved over for the merge');
    // knock a car out of its lane: it's a wreck, and those behind it in that lane get past or stop short
    const victim = hw.agents.find((a) => !a.wreck && a.w === w && a.s > 900 && a.s < 1400);
    assert.ok(victim);
    victim.v.position.x += 2;
    for (let t = 0; t < 30 * 20; t++) {
        hw.update(0.05, { x: 0, z: 400, speed: 0 });
        for (const a of hw.agents) {
            if (a === victim || a.wreck || a.w !== victim.w || Math.abs(a.laneF - victim.laneF) > 0.3) continue;
            const ds = victim.s - a.s;
            if (ds > 0) assert.ok(ds > HW_CONFIG.LEN * 0.6, 'ran into the wreck');
        }
    }
    assert.ok(victim.wreck && victim.speed === 0);
});
