// carSurface's one-pass height map must match what raycasting the car straight down found (as it used to).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { carSurface } from '../../js/game/carImpact.js';

const COLS = [-0.85, -0.45, 0, 0.45, 0.85];
const STEP = 0.2;

function testCar() {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 4.4), new THREE.MeshStandardMaterial());
    body.position.y = 0.6;
    root.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 2), new THREE.MeshStandardMaterial());
    cabin.position.set(0, 1.2, 0.3);
    cabin.rotation.x = 0.08;
    root.add(cabin);
    // a sloped double-sided bonnet scoop, upside down (only a double-sided material shows it to a ray from above)
    const scoop = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }));
    scoop.rotation.x = Math.PI / 2 + 0.3;
    scoop.position.set(0.3, 1.05, -1.4);
    root.add(scoop);
    // a back-sided panel facing up: a downward ray passes it
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshStandardMaterial({ side: THREE.BackSide }));
    back.rotation.x = -Math.PI / 2;
    back.position.set(-0.6, 1.6, 1.8);
    root.add(back);
    // skipped: wheels, hidden parts, a driver
    const wheel = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.5, 0.7), new THREE.MeshStandardMaterial());
    wheel.name = 'wheel_fl';
    wheel.position.set(0.8, 1, -1.4);
    root.add(wheel);
    const hidden = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), new THREE.MeshStandardMaterial());
    hidden.visible = false;
    root.add(hidden);
    root.position.set(30, 2, -50);
    root.rotation.y = 1.1;
    return root;
}

function raycastSurface(mesh, halfL, halfW, n) {
    const rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    const pos = mesh.position.clone(), quat = mesh.quaternion.clone();
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.updateMatrixWorld(true);
    const out = COLS.map(() => new Float32Array(n));
    for (let c = 0; c < COLS.length; c++) {
        for (let i = 0; i < n; i++) {
            rc.set(o.set(COLS[c] * halfW, 5, -halfL + i * STEP), down);
            rc.far = 6;
            const hits = rc.intersectObject(mesh, true).filter((h) => {
                if (h.object.name.startsWith('wheel_')) return false;
                for (let p = h.object; p; p = p.parent) if (!p.visible) return false;
                return true;
            });
            if (hits.length) out[c][i] = Math.max(0, 5 - hits[0].distance);
        }
    }
    mesh.position.copy(pos);
    mesh.quaternion.copy(quat);
    mesh.updateMatrixWorld(true);
    return out;
}

test('carSurface heights match raycasting the car from above', () => {
    const mesh = testCar();
    const v = { modelId: 'test-car-' + Math.random(), length: 4.6, width: 1.9, mesh };
    const surf = carSurface(v);
    const want = raycastSurface(mesh, surf.halfL, surf.halfW, surf.n);
    for (let c = 0; c < COLS.length; c++) {
        for (let i = 0; i < surf.n; i++) {
            assert.ok(Math.abs(surf.heights[c][i] - want[c][i]) < 1e-4, `col ${c} sample ${i}: ${surf.heights[c][i]} vs ${want[c][i]}`);
        }
    }
    // and the car is back where it was
    assert.equal(mesh.position.x, 30);
    assert.ok(Math.abs(mesh.rotation.y - 1.1) < 1e-9);
});
