import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FIELD, LampField, installLampField, LAMPS, MAX_LAMPS } from '../../js/game/lampField.js';
import { smallest, tooSmall, installTinyCull } from '../../js/game/tinyCull.js';
import { Headlights } from '../../js/game/headlights.js';

const street = (x, z) => ({ x, y: 7.5, z, r: 100, g: 80, b: 50, range: 38, decay: 2, dx: 0, dz: 0, cone: Math.cos(1.1), soft: Math.cos(0.33), flat: 16 });
/** The lamps the square round (x, z) lists. */
const at = (f, x, z) => {
    const cx = Math.floor((x - f.x) / FIELD.CELL) + FIELD.N / 2, cz = Math.floor((z - f.z) / FIELD.CELL) + FIELD.N / 2;
    const o = (cz * FIELD.N * FIELD.SLOTS / 4 + cx * FIELD.SLOTS / 4) * 4;
    return [...f.data.slice(o, o + FIELD.SLOTS)].filter(Boolean);
};

test('a lamp is listed wherever it reaches, and what moves goes when it moves', () => {
    const f = new LampField();
    f.setLamps('street', [street(1000, -2000), street(1100, -2000)], { x: 1003, y: 200, z: -1990 });
    f.begin();
    f.end();
    for (const [dx, dz] of [[0, 0], [15, 0], [-15, 0], [0, 15], [0, -15]]) assert.ok(at(f, 1000 + dx, -2000 + dz).includes(1), `${dx}, ${dz}`);
    assert.deepEqual(at(f, 1050, -2000), []);
    f.begin();
    f.add(street(1050, -2000));
    f.end();
    assert.deepEqual(at(f, 1050, -2000), [3]);
    f.begin();
    f.end();
    assert.deepEqual(at(f, 1050, -2000), []);
    assert.equal(f.n, 2);
});

test('a beam is listed ahead of the car, not behind it', () => {
    const f = new LampField();
    f.setLamps('street', [], { x: 0, y: 0, z: 0 });
    const car = { yaw: 0, position: { x: 0, y: 0, z: 0 }, length: 4.5 };       // (faces -z)
    const h = new Headlights(f);
    f.begin();
    h.update(1, 1, null, [car, { ...car, isParked: true, engineOn: false }], car.position);
    f.end();
    assert.equal(f.n, 1);
    assert.deepEqual([at(f, 0, -30), at(f, 0, 30), at(f, 45, -10)], [[1], [], []]);
});

test('a crowded square keeps its nearest lamps; too many lamps are left out', () => {
    const f = new LampField();
    const list = Array.from({ length: 20 }, (_, i) => street(24 + i * 1.5, 8));       // (the square 0..16)
    f.setLamps('s', list, { x: 0, y: 0, z: 0 });
    f.begin();
    assert.equal(at(f, 8, 8).length, 6);        // (those up to 16 m from it)
    f.setLamps('s', Array.from({ length: 30 }, (_, i) => street(31 - i * 0.5, 8)), { x: 0, y: 0, z: 0 });
    f.begin();
    assert.equal(at(f, 8, 8).length, FIELD.SLOTS);
    assert.ok(at(f, 8, 8).includes(30) && !at(f, 8, 8).includes(1));
    f.setLamps('s', Array.from({ length: MAX_LAMPS + 50 }, () => street(0, 0)), { x: 0, y: 0, z: 0 });
    f.begin();
    assert.equal(f.n, MAX_LAMPS);
});

test('every lit material gets the lamps, the same ones', () => {
    const c = { ...THREE.ShaderChunk }, u = { clone: THREE.UniformsUtils.clone };
    assert.deepEqual(installLampField(c, u), []);
    assert.equal(u.clone(THREE.ShaderLib.standard.uniforms).uLampMap, LAMPS.uLampMap);
    assert.equal(u.clone(THREE.ShaderLib.basic.uniforms).uLampMap, undefined);
});

test('specks are left out, but not lamps, nor in other pictures', () => {
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(75, 1.6, 0.1, 2000);
    cam.updateMatrixWorld();
    const k = smallest(cam);
    assert.ok(tooSmall(0.2, 300, k) && !tooSmall(0.2, 50, k) && !tooSmall(3, 600, k));
    const proto = Object.create(THREE.Frustum.prototype);
    installTinyCull(scene, proto);
    const f = Object.assign(Object.create(proto), { intersectsSphere: () => true }), g = new THREE.SphereGeometry(0.2);
    const mesh = (m) => { const o = new THREE.Mesh(g, m); o.position.z = -300; o.updateMatrixWorld(); return o; };
    const speck = mesh(new THREE.MeshStandardMaterial()), lamp = mesh(new THREE.MeshBasicMaterial());
    assert.equal(f.intersectsObject(speck), true);
    scene.onBeforeRender(null, scene, cam);
    assert.deepEqual([f.intersectsObject(speck), f.intersectsObject(lamp)], [false, true]);
    scene.onAfterRender();
    assert.equal(f.intersectsObject(speck), true);
});
