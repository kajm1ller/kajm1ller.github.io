import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Seatbelt } from '../../js/game/seatbelt.js';
import { cabinShape } from '../../js/game/carModels.js';

test('seatbelt: grab the tongue over your left shoulder, let go over the buckle to click it in', () => {
    const car = { model: 'civic', mesh: new THREE.Group() };
    car.mesh.position.set(10, 0, -5);
    car.mesh.rotation.y = 0.7;
    const belt = new Seatbelt(car);
    const cam = new THREE.PerspectiveCamera();
    const e = cabinShape('civic').eye;
    car.mesh.updateMatrixWorld();
    cam.position.set(e.x, e.y, e.z).applyMatrix4(car.mesh.matrixWorld);
    const look = (p) => cam.lookAt(p.clone().applyMatrix4(car.mesh.matrixWorld));

    look(new THREE.Vector3(e.x, e.y, e.z - 5));          // straight ahead: nothing to grab
    assert.equal(belt.grab(cam), false);
    look(belt.rest);
    assert.equal(belt.grab(cam), true);
    look(new THREE.Vector3(e.x, e.y, e.z - 5));          // let go anywhere else: it reels back
    assert.equal(belt.release(cam), false);
    assert.equal(belt.buckled, false);
    look(belt.rest);
    belt.grab(cam);
    look(belt.buckle);
    assert.equal(belt.release(cam), true);
    assert.equal(belt.buckled, true);
    assert.equal(belt.grab(cam), false);                  // already on
});

test('seatbelt: you lean toward the tongue when looking at it, and settle back once buckled', () => {
    const car = { model: 'civic', mesh: new THREE.Group() };
    const belt = new Seatbelt(car);
    const cam = new THREE.PerspectiveCamera();
    const e = cabinShape('civic').eye;
    car.mesh.updateMatrixWorld();
    const seat = () => { cam.position.set(e.x, e.y, e.z); cam.lookAt(belt.rest); };
    for (let i = 0; i < 60; i++) { seat(); belt.lean(cam, true); }
    assert.ok(cam.position.x < e.x - 0.1, 'head moved left');
    belt.buckled = true;
    for (let i = 0; i < 120; i++) { seat(); belt.lean(cam, true); }
    assert.ok(Math.abs(cam.position.x - e.x) < 0.01, 'back upright');
});

test('seatbelt: near the buckle the tongue is drawn onto the slot, and letting go there clicks it in', () => {
    const car = { model: 'suv', mesh: new THREE.Group() };
    const belt = new Seatbelt(car);
    const cam = new THREE.PerspectiveCamera();
    const e = cabinShape('suv').eye;
    car.mesh.updateMatrixWorld();
    const aim = (p) => { cam.position.set(e.x, e.y, e.z); cam.lookAt(p); cam.updateMatrixWorld(); };
    aim(belt.rest);
    assert.equal(belt.grab(cam), true);
    aim(belt.buckle);
    belt.update(cam, true);
    assert.ok(belt.tongue.position.distanceTo(belt.entry) < 0.01, 'looking at it: the tongue waits at the slot');
    // a little off (0.2 rad, about 11 degrees) still snaps and clicks
    const eye = new THREE.Vector3(e.x, e.y, e.z);
    const off = belt.buckle.clone().sub(eye).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.2).add(eye);
    aim(off);
    belt.update(cam, true);
    assert.ok(belt.snap > 0.3, 'drawn toward the slot');
    assert.equal(belt.release(cam), true);
    assert.equal(belt.buckled, true);
});
