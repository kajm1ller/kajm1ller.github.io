import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installStillMatrices } from '../../js/game/stillMatrices.js';

test('things end up where three.js puts them, whatever moves', () => {
    installStillMatrices();
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const scene = new THREE.Scene(), all = [];
    for (let i = 0; i < 60; i++) { const o = new THREE.Object3D(); (i < 6 ? scene : all[Math.floor(rnd() * i)]).add(o); all.push(o); }
    const where = (o) => { const m = new THREE.Matrix4().compose(o.position, o.quaternion, o.scale); return o.parent && o.parent !== scene ? m.premultiply(where(o.parent)) : m; };
    for (let turn = 0; turn < 200; turn++) {
        const o = all[Math.floor(rnd() * 60)], k = Math.floor(rnd() * 6);
        if (k === 0) o.position.x += rnd();
        else if (k === 1) o.rotation.y += rnd();
        else if (k === 2) o.scale.setScalar(0.5 + rnd());
        else if (k === 3) o.updateWorldMatrix(true, false);
        else if (k === 4) { const p = all[Math.floor(rnd() * 60)]; let q = p; while (q && q !== o) q = q.parent; if (!q) p.add(o); }
        else { o.position.z += 1; o.updateMatrix(); }
        if (rnd() < 0.2) o.updateMatrixWorld(rnd() < 0.5);
        scene.updateMatrixWorld();
        for (const x of all) { const w = where(x).elements; x.matrixWorld.elements.forEach((v, i) => assert.ok(Math.abs(v - w[i]) < 1e-6 * (1 + Math.abs(w[i])), `turn ${turn}`)); }
    }
});

test('under a parent placed by hand, a still child follows', () => {
    installStillMatrices();
    const scene = new THREE.Scene(), hand = new THREE.Group(), child = new THREE.Object3D();
    hand.matrixAutoUpdate = scene.matrixAutoUpdate = false;       // (as the game's scene is)
    scene.add(hand); hand.add(child);
    scene.updateMatrixWorld();
    hand.matrixWorld.makeTranslation(5, 0, 0);
    scene.updateMatrixWorld();
    assert.equal(child.matrixWorld.elements[12], 5);
});
