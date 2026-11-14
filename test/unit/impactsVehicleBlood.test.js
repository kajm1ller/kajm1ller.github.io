import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ImpactSystem } from '../../js/game/impacts.js';

// A car along x at the origin: a body box, a wheel sticking out on its near (+z) side, a seat inside, a window in the side
function car() {
    const mesh = new THREE.Group();
    const add = (name, geo, x, y, z, mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })) => {
        const m = new THREE.Mesh(geo, mat);
        m.name = name;
        m.position.set(x, y, z);
        mesh.add(m);
        return m;
    };
    add('car_body', new THREE.BoxGeometry(4, 0.8, 1.8), 0, 0.7, 0);
    add('wheel_tire_fl', new THREE.CylinderGeometry(0.33, 0.33, 0.25, 12).rotateX(Math.PI / 2), 1.3, 0.33, 1.0);
    add('interior_static', new THREE.BoxGeometry(1, 0.5, 1), 0, 1.4, 0);
    add('car_window_side', new THREE.PlaneGeometry(2, 0.5), 0, 1.4, 0.9, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, side: THREE.DoubleSide }));
    mesh.updateMatrixWorld(true);
    return { mesh, position: new THREE.Vector3(0, 0, 0), yaw: 0 };
}
const ray = (v, ox, oy, oz) => ImpactSystem.prototype.raycastVehicles.call({}, [v], new THREE.Vector3(ox, oy, oz), new THREE.Vector3(0, 0, -1), 10);

test('blood and holes land on the body, never on a wheel', () => {
    const v = car();
    const hit = ray(v, 1.3, 0.33, 4);            // straight at the wheel: the body behind it takes it
    assert.ok(hit, 'hits the car');
    assert.equal(hit.object.name, 'car_body');
    assert.ok(hit.normal.z > 0.9, 'on the face towards the shot');
});

test('nothing inside the car: through a window stops, interior parts are skipped', () => {
    const v = car();
    assert.equal(ray(v, 0, 1.4, 4), null);       // the window first: nothing painted inside
    const v2 = car();
    v2.mesh.getObjectByName('car_window_side').visible = false;   // (a broken window: open)
    const hit = ray(v2, 0, 1.4, 4);
    assert.ok(!hit || hit.object.name !== 'interior_static', 'not on the seat');
});

test('the inside face of a panel (seen from behind) is not painted', () => {
    const v = car();
    // from inside the body out through its far wall: only back faces
    const hit = ImpactSystem.prototype.raycastVehicles.call({}, [v], new THREE.Vector3(0, 0.7, 0), new THREE.Vector3(0, 0, -1), 10);
    assert.equal(hit, null);
});
