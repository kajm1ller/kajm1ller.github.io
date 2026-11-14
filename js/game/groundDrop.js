/**
 * js/game/groundDrop.js
 *
 * Sets things built for the old flat world (y = 0 ground) onto the real ground (terrain.js), after they're built:
 *   dropOntoGround(root, ground)   ground: (x, z) -> y
 * - an InstancedMesh: each instance moved up by the ground under its own position
 * - a mesh with its own geometry (merged batches of posts, signs...): each vertex by the ground under it, so a long
 *   merged batch follows the slope (a sign 2 m wide leans by a centimetre or two: not seen)
 * - a mesh sharing its geometry with others: the whole mesh by the ground under its origin
 * Run once per root; it marks what it moved (userData.onGround).
 */
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

export function dropOntoGround(root, ground) {
    if (!root || !ground) return 0;
    root.updateMatrixWorld(true);
    const users = new Map();
    root.traverse((o) => { if (o.isMesh && o.geometry) users.set(o.geometry, (users.get(o.geometry) || 0) + 1); });
    let moved = 0;
    const meshes = [];
    root.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine) && !o.userData.onGround) meshes.push(o); });
    for (const o of meshes) {
        o.userData.onGround = true;
        if (o.isInstancedMesh) {
            // instance matrices are in the mesh's frame: find each instance's world xz
            for (let i = 0; i < o.count; i++) {
                o.getMatrixAt(i, _m);
                _p.setFromMatrixPosition(_m).applyMatrix4(o.matrixWorld);
                const dy = ground(_p.x, _p.z);
                _m.decompose(_p, _q, _s);
                _p.y += dy;   // (meshes under one root sit in world-aligned groups: no rotation about x / z)
                _m.compose(_p, _q, _s);
                o.setMatrixAt(i, _m);
            }
            o.instanceMatrix.needsUpdate = true;
            if (o.computeBoundingSphere) o.computeBoundingSphere();
            if (o.computeBoundingBox) o.computeBoundingBox();
            moved++;
            continue;
        }
        const pos = o.geometry && o.geometry.attributes.position;
        if (!pos) continue;
        if ((users.get(o.geometry) || 0) > 1) {
            _p.setFromMatrixPosition(o.matrixWorld);
            o.position.y += ground(_p.x, _p.z);
            o.updateMatrix();
            o.updateMatrixWorld(true);
            moved++;
            continue;
        }
        _inv.copy(o.matrixWorld).invert();
        for (let i = 0; i < pos.count; i++) {
            _p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            _p.y += ground(_p.x, _p.z);
            _p.applyMatrix4(_inv);
            pos.setXYZ(i, _p.x, _p.y, _p.z);
        }
        pos.needsUpdate = true;
        o.geometry.computeBoundingSphere();
        o.geometry.computeBoundingBox();
        moved++;
    }
    return moved;
}
