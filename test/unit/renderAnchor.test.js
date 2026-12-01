import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { anchorInstances, updateAnchor, RENDER_ANCHOR } from '../../js/game/renderAnchor.js';
import { shiftUvs } from '../../js/game/mapLoader.js';

test('anchored instanced meshes keep world matrices in, world matrices out, small numbers inside', () => {
    updateAnchor(0, 0);
    const mesh = anchorInstances(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4));
    const world = new THREE.Matrix4().makeTranslation(250123.5, 3, 301456.25);
    mesh.setMatrixAt(0, world);
    const out = new THREE.Matrix4();
    // near the origin the anchor is 0: stored as given
    assert.equal(mesh.position.x, 0);
    assert.equal(mesh.instanceMatrix.array[12], 250123.5);
    // the camera 300 km out: the anchor follows, the stored translation becomes small, the world one is unchanged
    assert.equal(updateAnchor(250000, 301000), true);
    assert.equal(RENDER_ANCHOR.x % RENDER_ANCHOR.step, 0);
    assert.ok(Math.abs(mesh.instanceMatrix.array[12]) < RENDER_ANCHOR.step && Math.abs(mesh.instanceMatrix.array[14]) < RENDER_ANCHOR.step);
    mesh.getMatrixAt(0, out);
    assert.deepEqual([out.elements[12], out.elements[13], out.elements[14]], [250123.5, 3, 301456.25]);
    // written while anchored far out: still world in, world out
    mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(252000, 0, 300000));
    mesh.getMatrixAt(1, out);
    assert.equal(out.elements[12], 252000);
    assert.equal(updateAnchor(250010, 301010), false, 'no rewrite within the same 4 km step');
    // back home: anchor 0 again
    updateAnchor(-120, 64);
    assert.equal(mesh.position.x, 0);
    mesh.getMatrixAt(0, out);
    assert.equal(out.elements[12], 250123.5);
});

test('shiftUvs moves far-out world-scale UVs near zero by whole repeats and leaves 0..1 UVs alone', () => {
    const uv = new Float32Array([300000.25, -200000.5, 300001.25, -200001.5, 0.2, 0.8, 0.9, 0.1]);
    shiftUvs(uv, 0, 4);
    assert.ok(Math.abs(uv[0]) < 2 && Math.abs(uv[1]) < 2);
    assert.equal(uv[2] - uv[0], 1);                 // spacing unchanged
    assert.equal(((uv[0] % 1) + 1) % 1, 0.25);        // and the fraction (where in the repeat) unchanged
    shiftUvs(uv, 4, 4);
    assert.deepEqual([...uv.slice(4)].map((v) => +v.toFixed(2)), [0.2, 0.8, 0.9, 0.1]);
});
