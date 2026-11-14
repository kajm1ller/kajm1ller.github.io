import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getModelGeometry, buildCarMesh } from '../../js/game/carModels.js';
import { CarDoors, CAR_DOOR, toCar, fromCar } from '../../js/game/carDoors.js';

const car = (o = {}) => {
    const built = buildCarMesh('civic', 0x2266dd, 't');
    const v = { mesh: built.root, model: 'civic', position: { x: 10, y: 0, z: 20 }, yaw: 0.7, speed: 0, doorOpenAngle: 0, ...o };
    v.setDoorAngle = (a) => { v.doorOpenAngle = a; };
    v.setRightDoorAngle = (a) => { v.right = a; };
    return v;
};
const sys = (o = {}) => new CarDoors({ canOpen: () => true, ...o });

test('every car has a door each side, mirrored', () => {
    const G = getModelGeometry('civic');
    assert.ok(G.door.geometry && G.door2.geometry);
    assert.equal(G.door.hinge.x, -G.door2.hinge.x);
    assert.ok(G.door.width > 0.6 && G.door.handleY > 0.4);
    const m = buildCarMesh('civic', 0xffffff, 't');
    assert.ok(m.rightDoorPivot.getObjectByName('passenger_door_panel'));
    assert.ok(m.rightDoorPivot.getObjectByName('right_window_glass'), 'the glass goes with it');
});

test('the car\'s plan and the world agree', () => {
    const v = car(), [x, z] = fromCar(v, 1, 2), [u, w] = toCar(v, x, z);
    assert.ok(Math.abs(u - 1) < 1e-9 && Math.abs(w - 2) < 1e-9);
});

test('you find the door you\'re looking at, and only close up', () => {
    const v = car(), C = sys(), [d] = C.doorsOf(v), [u, w] = d.knob(), [x, z] = fromCar(v, u, w), side = fromCar(v, u - 1.1, w);
    const eye = { x: side[0], y: d.handleY + 0.3, z: side[1] }, L = Math.hypot(x - eye.x, d.handleY - eye.y, z - eye.z);
    const look = { x: (x - eye.x) / L, y: (d.handleY - eye.y) / L, z: (z - eye.z) / L };
    const s = C.near(eye, look, [v]);
    assert.ok(s && s.door === d);
    assert.equal(C.near(eye, { x: -look.x, y: -look.y, z: -look.z }, [v]), null, 'looking away');
    const far = fromCar(v, u - 5, w);
    assert.equal(C.near({ x: far[0], y: eye.y, z: far[1] }, look, [v]), null, 'too far');
});

test('dragging swings it out from the car, on the side it\'s on, and it shows', () => {
    const v = car(), C = sys(), [d, e] = C.doorsOf(v), feet = { x: fromCar(v, -3, 0)[0], z: fromCar(v, -3, 0)[1] };
    assert.ok(C.grab({ v, door: d }));
    // the hand pulled away from the car
    for (let i = 0; i < 50; i++) { d.drag(-0.03, 0); C.update(1 / 60, feet, true); }
    assert.ok(d.angle > 0.4, `opened to ${d.angle}`);
    assert.ok(v.doorOpenAngle > 0.4);
    assert.ok(d.at()[0] < d.hu, 'the left door goes out to the left');
    assert.ok(d.angle <= CAR_DOOR.MAX);
    C.release();
    assert.ok(e.su > 0, 'the right one goes out to the right');
});

test('the car driving off bangs it shut', () => {
    const v = car(), sounds = [], C = sys({ sound: (k) => sounds.push(k) }), [d] = C.doorsOf(v), feet = { x: 500, z: 500 };
    C.grab({ v, door: d });
    d.angle = 1; d.moved = true;
    C.release();
    v.speed = 5;
    for (let i = 0; i < 120; i++) C.update(1 / 60, feet, true);
    assert.equal(d.angle, 0);
    assert.ok(d.latched);
    assert.equal(v.doorOpenAngle, 0);
    assert.ok(sounds.includes('close'));
    assert.equal(C.active.size, 0);
});

test('getting in has the driver\'s door: the handle lets go and the angle follows', () => {
    let busy = false;
    const v = car(), C = sys({ busy: () => busy }), [d] = C.doorsOf(v), feet = { x: fromCar(v, -1.5, 0)[0], z: fromCar(v, -1.5, 0)[1] };
    C.grab({ v, door: d });
    busy = true;
    v.doorOpenAngle = 0.8;
    C.update(1 / 60, feet, true);
    assert.equal(C.held, null);
    assert.equal(d.angle, 0.8);
});

test('walking off pulls the handle from your hand', () => {
    const v = car(), C = sys(), [d] = C.doorsOf(v);
    C.grab({ v, door: d });
    const far = fromCar(v, -6, 0);
    C.update(1 / 60, { x: far[0], z: far[1] }, true);
    assert.equal(C.held, null);
});
