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

// a town crossroads at (0, 0): a main street east-west (free) and a side street north-south (stop signs), 400 m arms (v2 rows)
const town = (ctlNS, densEW = 7) => {
    const row = (id, a, b, ctl, x0, z0, x1, z1, dens = 7) => [id, 0, 1, 1, 134, 90, a, b, ctl, dens * 10, x0 * 10, z0 * 10, x1 * 10, z1 * 10];
    // nodes: 0 the junction, 1 west, 2 east, 3 north, 4 south; ctl bits 0-2 at b, 3-5 at a
    return { version: 2, ways: [
        row(1, 1, 0, 0, -400, 0, 0, 0, densEW), row(2, 0, 2, 0, 0, 0, 400, 0, densEW),
        row(3, 3, 0, ctlNS, 0, -400, 0, 0), row(4, 0, 4, ctlNS << 3, 0, 0, 0, 400),
    ] };
};

test('town: a car stops at the stop sign, stands a moment, then goes through', () => {
    const list = [];
    let t = 0;
    const hw = new HighwayTraffic({ list, makeVehicle: fakeVehicle, pool: 4, clock: () => t });
    hw.net = new HighwayNet(town(1, 0));
    hw.target = 1; hw._targetT = 1e9; hw._near = [];
    const net = hw.net, a = hw._spawn(net.byId.get(3), 1, 300, 0);   // southbound, 100 m short of the junction
    let stoodFor = 0, minLine = Infinity;
    for (let k = 0; k < 60 * 20; k++, t += 0.05) {
        hw.update(0.05, { x: 300, z: 300, speed: 0 });
        if (a.w.id === 3 && a.speed < 0.1) { minLine = Math.min(minLine, a.w.len - a.s - 6); stoodFor += 0.05; }
        if (a.w.id !== 3 && a.s > 30) break;
    }
    assert.notEqual(a.w.id, 3, 'it went on through the junction');
    assert.ok(stoodFor >= 0.9, 'it stood at the sign ' + stoodFor.toFixed(2) + ' s');
    assert.ok(minLine > -1 && minLine < 4, 'it stopped at the line: ' + minLine.toFixed(1));
    assert.ok(hw.stats.stops >= 1);
});

test('town: a red light holds the side street, a green lets it go, and only one car is in the junction at a time', () => {
    const list = [];
    let t = 0;
    const hw = new HighwayTraffic({ list, makeVehicle: fakeVehicle, pool: 30, clock: () => t });
    hw.net = new HighwayNet(town(3));   // the side street on signal phase 1 (red for its first 30 s: signalLamp)
    const net = hw.net;
    const a = hw._spawn(net.byId.get(3), 1, 330, 0);
    for (let k = 0; k < 20 * 20; k++, t += 0.05) hw.update(0.05, { x: 300, z: 300, speed: 0 });
    assert.equal(a.w.id, 3, 'held at the red');
    assert.ok(a.speed < 0.2 && a.w.len - a.s < 12);
    for (let k = 0; k < 25 * 20 && a.w.id === 3; k++, t += 0.05) hw.update(0.05, { x: 300, z: 300, speed: 0 });
    assert.notEqual(a.w.id, 3, 'gone on at the green');
    // a busy crossroads (cars from every arm, turning): never two cars within the junction's middle at once from different arms
    hw.clear();
    hw._setNet(new HighwayNet(town(1)));
    for (let k = 0; k < 120 * 20; k++, t += 0.05) {
        hw.update(0.05, { x: 40, z: 40, speed: 0 });
        const inside = hw.agents.filter((o) => !o.wreck && Math.hypot(o.v.position.x, o.v.position.z) < 3.5);
        assert.ok(inside.length <= 1, `${inside.length} cars in the junction at ${t.toFixed(1)} s: ` + inside.map((o) => `way ${o.w.id} dir ${o.dir} s ${o.s.toFixed(1)} v ${o.speed.toFixed(1)} at ${o.v.position.x.toFixed(1)},${o.v.position.z.toFixed(1)} next ${o.next && o.next.w.id}`).join(" / ") + " res " + [...hw._res].map(([n, e]) => `${n}: way ${e.a.w.id} s ${e.a.s.toFixed(1)} age ${(t - e.t).toFixed(1)}`).join(", "));
    }
    assert.ok(hw.stats.stops > 3, 'stops: ' + hw.stats.stops);
});
