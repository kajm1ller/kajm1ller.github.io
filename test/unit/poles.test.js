import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PoleSet, collidePoles } from '../../js/game/poles.js';
import { CrashSystem } from '../../js/game/carCrash.js';
import * as THREE from 'three';

// a car at the origin facing -Z (yaw 0), moving at `speed` m/s, its bumper into a pole at z = -2.6
const car = (speed) => ({ id: 1, position: { x: 0, y: 0, z: 0 }, yaw: 0, length: 4.5, width: 1.9, velocity: { x: 0, y: -speed }, speed, yawVel: 0 });

test('a slow car stops against a pole that stays up', () => {
    const P = new PoleSet([0], [-2.6], { radius: 0.2, height: 10, breakSpeed: 15, slow: 0.45 }), v = car(8);
    const hits = [];
    collidePoles(v, [P], { onHit: (...a) => hits.push(a) });
    assert.equal(P.standing(0), true);
    assert.equal(hits.length, 1);
    assert.equal(hits[0][4], false);            // not broken
    assert.ok(v.velocity.y > -2, 'the car lost its speed into the pole');
    assert.ok(v.position.z > 0, 'and was pushed back out of it');
});

test('a fast car takes the pole down and carries on, slower; the pole goes down fast, thrown along the road', () => {
    const P = new PoleSet([0], [-2.6], { radius: 0.2, height: 10, breakSpeed: 15, slow: 0.45 }), v = car(25);
    collidePoles(v, [P]);
    assert.equal(P.state[0], 1);
    assert.ok(v.velocity.y < -10 && v.velocity.y > -25, `still going, slower: ${v.velocity.y}`);
    let downAt = null, highest = 0;
    for (let t = 0; t < 10 && P.moving.size; t += 1 / 60) {
        v.position.z += v.velocity.y / 60;
        collidePoles(v, [P]);
        P.step(1 / 60);
        if (downAt === null && P.angle[0] > 1.3) downAt = t;
        highest = Math.max(highest, P.base(0, new THREE.Vector3()).y);
    }
    assert.ok(downAt !== null && downAt < 1.2, `on the ground within a second or so: ${downAt}`);
    assert.ok(highest < 5, `knocked about, not launched: ${highest}`);
    assert.equal(P.state[0], 2, 'and settles');
    assert.ok(P.angle[0] > 1.4, 'lying on the ground');
    const base = P.base(0, new THREE.Vector3()), top = P.point(0, 0, 0, 10, 0, new THREE.Vector3());
    assert.ok(base.y < 1 && top.y < 1, 'all of it down');
    assert.ok(Math.min(base.z, top.z) < -8, `thrown on down the road: ${base.z}, ${top.z}`);
    // a fallen pole is not knocked over again, but a car shoves it along
    const before = P.base(0, new THREE.Vector3());
    const v2 = car(12); v2.position.z = Math.max(base.z, top.z) + 3; v2.position.x = (base.x + top.x) / 2;
    let hits = 0;
    for (let t = 0; t < 1; t += 1 / 60) { v2.position.z += v2.velocity.y / 60; hits += collidePoles(v2, [P]); P.step(1 / 60); }
    assert.equal(hits, 0);
    assert.ok(P.base(0, new THREE.Vector3()).distanceTo(before) > 0.5, 'pushed by the second car');
});

test('a power pole left hanging is held by its wires and stops swinging', () => {
    const P = new PoleSet([0], [-2.6], { radius: 0.19, height: 11.5, breakSpeed: 15, slow: 0.45, lean: () => 0.8 }), v = car(25);
    collidePoles(v, [P]);
    for (let t = 0; t < 12 && P.moving.size; t += 1 / 60) P.step(1 / 60);
    const top = P.point(0, 0, 0, 11.5, 0, new THREE.Vector3());
    assert.ok(top.y > 1.5, `its top held up: ${top.y}`);
    assert.ok(Math.hypot(top.x, top.y - 11.5, top.z + 2.6) <= 2 * 11.5 * Math.sin(0.4) + 0.05, 'within reach of its wires');
    assert.equal(P.state[0], 2, 'settled');
});

test('a driver shot at speed: a floored runaway speeds up, and stops crashing into a building', () => {
    const wall = { minX: -10, maxX: 10, minZ: -80, maxZ: -79, maxY: 5, box: true };
    const grid = { queryRadius: (x, z, r, out) => { out.length = 0; if (z < -70) out.push(wall); } };
    const crashes = new CrashSystem({ scene: { add() {}, remove() {} }, spatialGrid: grid });
    const v = { id: 7, position: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 12, length: 4.5, width: 1.9 };
    crashes.runaway(v, 'floor');
    v.wreck.drive.target = 0; v.wreck.drive.wander = 99;   // straight on
    let fastest = 0;
    for (let t = 0; t < 12; t += 1 / 60) {
        crashes._slide(v, 1 / 60);
        fastest = Math.max(fastest, Math.hypot(v.wreck.vx, v.wreck.vz));
        if (!v.wreck.drive) break;
    }
    assert.ok(fastest > 16, `it sped up: ${fastest}`);
    assert.equal(v.wreck.drive, null, 'crashed out of its run');
    assert.ok(v.position.z > -80, 'not through the wall');
    assert.ok(v.damage > 0.3, 'and is smashed up');
});
