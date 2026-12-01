/**
 * js/game/renderAnchor.js
 *
 * Keeps world-space instanced meshes precise anywhere in Ohio (up to ~330 km from the origin).
 *
 * Why: three.js multiplies each object's position into the view matrix in doubles on the CPU, so an object whose own
 * vertices are small renders exactly wherever it is. But an InstancedMesh at the origin whose instance matrices hold
 * world positions (the traffic fleet, the crowds, bullet holes) does that sum on the GPU in float32: 300 km out that's
 * ~3 cm, and the cars visibly step as the camera moves (measured: 4 px jumps per frame at 300 km, smooth at 30 km).
 *
 * anchorInstances(mesh) makes a world-space InstancedMesh keep its instances relative to its own position (the
 * "anchor"): setMatrixAt / getMatrixAt still take and give world matrices, so the system using it doesn't change.
 * updateAnchor(x, z) (each frame, with the camera) moves every anchored mesh's anchor to a 4 km grid near the camera
 * once it's more than 16 km out, rewriting its instances once. Near Bowling Green the anchor stays at 0: nothing
 * changes there. Meshes that are children of something else (car interiors, the shop) mustn't be anchored.
 *
 * Streamed map tiles do the same with their own vertices (mapLoader.js _buildTileMesh(tile, true)); anything new that
 * draws world-space geometry far out should too.
 */
import * as THREE from 'three';

export const RENDER_ANCHOR = { x: 0, z: 0, step: 4096, near: 16384 };
const anchored = new Set();
const proto = THREE.InstancedMesh.prototype;
const _m = new THREE.Matrix4();

export function anchorInstances(mesh) {
    if (!mesh || anchored.has(mesh)) return mesh;
    anchored.add(mesh);
    mesh.setMatrixAt = function (i, m) {
        _m.copy(m);
        const e = _m.elements;
        e[12] -= this.position.x; e[13] -= this.position.y; e[14] -= this.position.z;
        proto.setMatrixAt.call(this, i, _m);
    };
    mesh.getMatrixAt = function (i, m) {
        proto.getMatrixAt.call(this, i, m);
        const e = m.elements;
        e[12] += this.position.x; e[13] += this.position.y; e[14] += this.position.z;
        return m;
    };
    rebase(mesh, RENDER_ANCHOR.x, RENDER_ANCHOR.z);
    return mesh;
}

function rebase(mesh, nx, nz) {
    const dx = mesh.position.x - nx, dz = mesh.position.z - nz;
    if (dx || dz) {
        const a = mesh.instanceMatrix.array;
        for (let i = 0; i < a.length; i += 16) { a[i + 12] += dx; a[i + 14] += dz; }
        if (mesh.instanceMatrix.clearUpdateRanges) mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.needsUpdate = true;
    }
    mesh.position.set(nx, mesh.position.y, nz);
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    mesh.boundingSphere = null;
    mesh.boundingBox = null;
}

/** Moves the anchors near (x, z) when it's far from the origin. Returns true when they moved. */
export function updateAnchor(x, z) {
    const A = RENDER_ANCHOR;
    const far = Math.max(Math.abs(x), Math.abs(z)) > A.near;
    const nx = far ? Math.round(x / A.step) * A.step : 0, nz = far ? Math.round(z / A.step) * A.step : 0;
    if (nx === A.x && nz === A.z) return false;
    A.x = nx; A.z = nz;
    for (const mesh of anchored) rebase(mesh, nx, nz);
    return true;
}

export function anchoredMeshes() { return anchored.size; }
