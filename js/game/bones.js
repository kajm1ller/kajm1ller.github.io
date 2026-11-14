/**
 * js/game/bones.js
 *
 * What's left when something eats a person down to nothing: a skeleton lying on its back (skull and jaw, spine,
 * ribcage, pelvis, arm and leg bones), a bit scattered, a little bloodied. Built from a handful of shared primitives;
 * `makeSkeleton()` returns a Group with its origin on the ground at the pelvis, lying along +z (head at -z).
 */

import * as THREE from 'three';

let shared = null;
function parts() {
    if (shared) return shared;
    const bone = new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 0.75, metalness: 0 });
    const bloody = new THREE.MeshStandardMaterial({ color: 0x8a3a2c, roughness: 0.6, metalness: 0 });
    const long = new THREE.CylinderGeometry(0.022, 0.018, 1, 6);
    long.rotateX(Math.PI / 2);   // along z
    const knob = new THREE.SphereGeometry(0.035, 6, 5);
    const skull = new THREE.SphereGeometry(0.1, 10, 8);
    skull.scale(0.9, 0.95, 1.1);
    const jaw = new THREE.BoxGeometry(0.11, 0.03, 0.08);
    const socket = new THREE.SphereGeometry(0.024, 6, 5);
    const rib = new THREE.TorusGeometry(0.13, 0.009, 4, 12, Math.PI * 1.15);
    const vert = new THREE.BoxGeometry(0.035, 0.03, 0.03);
    const pelvis = new THREE.TorusGeometry(0.09, 0.03, 5, 10);
    const dark = new THREE.MeshBasicMaterial({ color: 0x140806 });
    shared = { bone, bloody, long, knob, skull, jaw, socket, rib, vert, pelvis, dark };
    return shared;
}

/** A skeleton lying on its back, its bones a little out of place. */
export function makeSkeleton() {
    const P = parts();
    const g = new THREE.Group();
    g.name = 'skeleton_remains';
    const jit = (s) => (Math.random() - 0.5) * s;
    const mat = () => (Math.random() < 0.3 ? P.bloody : P.bone);
    const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
        const o = new THREE.Mesh(geo, m);
        o.position.set(x, y, z);
        o.rotation.set(rx, ry, rz);
        o.scale.set(sx, sy, sz);
        o.castShadow = true;
        g.add(o);
        return o;
    };
    /** A long bone from (x0, z0) to (x1, z1) on the ground, knobbly at the ends. */
    const longBone = (x0, z0, x1, z1, thick = 1) => {
        const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
        const m = mat();
        add(P.long, m, (x0 + x1) / 2, 0.025 * thick, (z0 + z1) / 2, 0, Math.atan2(dx, dz), 0, thick, thick, len);
        add(P.knob, m, x0, 0.03 * thick, z0, 0, 0, 0, thick, thick, thick);
        add(P.knob, m, x1, 0.03 * thick, z1, 0, 0, 0, thick, thick, thick);
    };
    // skull, rolled a little to one side, jaw dropped open
    const sx = jit(0.12), sz = -0.78 + jit(0.06);
    const skull = add(P.skull, P.bone, sx, 0.09, sz, jit(0.6), jit(1.2), jit(0.8));
    add(P.socket, P.dark, sx - 0.035, 0.13, sz - 0.09);
    add(P.socket, P.dark, sx + 0.035, 0.13, sz - 0.09);
    add(P.jaw, mat(), sx + jit(0.04), 0.03, sz - 0.07 + jit(0.04), jit(0.5), jit(0.6), 0);
    skull.userData.isSkull = true;
    // spine: neck to tailbone
    for (let i = 0; i < 14; i++) add(P.vert, mat(), jit(0.02), 0.02, -0.66 + i * 0.05, 0, jit(0.3), 0);
    // ribcage: pairs of arcs over the chest, some fallen in
    for (let i = 0; i < 6; i++) {
        const z = -0.56 + i * 0.055, s = 1 - Math.abs(i - 2) * 0.08;
        add(P.rib, mat(), jit(0.01), 0.02 + (Math.random() < 0.3 ? 0 : 0.04), z, Math.PI / 2 + jit(0.4), 0, Math.PI * -0.075 + jit(0.25), s, s, 1);
    }
    // pelvis
    add(P.pelvis, mat(), jit(0.02), 0.035, 0.05, Math.PI / 2 + jit(0.3), 0, 0, 1.25, 0.8, 1);
    // arms (one flung out), legs (splayed)
    const armOut = Math.random() < 0.5 ? 1 : -1;
    longBone(-0.19, -0.6, -0.24 - (armOut < 0 ? 0.25 : 0), -0.3 + (armOut < 0 ? -0.15 : 0));
    longBone(-0.24 - (armOut < 0 ? 0.25 : 0), -0.3 + (armOut < 0 ? -0.15 : 0), -0.28 - (armOut < 0 ? 0.45 : 0), -0.05 + jit(0.1), 0.85);
    longBone(0.19, -0.6, 0.24 + (armOut > 0 ? 0.25 : 0), -0.3 + (armOut > 0 ? -0.15 : 0));
    longBone(0.24 + (armOut > 0 ? 0.25 : 0), -0.3 + (armOut > 0 ? -0.15 : 0), 0.28 + (armOut > 0 ? 0.45 : 0), -0.05 + jit(0.1), 0.85);
    const kL = -0.14 - Math.random() * 0.1, kR = 0.14 + Math.random() * 0.1;
    longBone(-0.08, 0.12, kL, 0.55, 1.3);
    longBone(kL, 0.55, kL - Math.random() * 0.12, 0.98, 1.1);
    longBone(0.08, 0.12, kR, 0.55, 1.3);
    longBone(kR, 0.55, kR + Math.random() * 0.12, 0.98, 1.1);
    // a few loose bits
    for (let i = 0; i < 5; i++) add(P.knob, mat(), jit(0.9), 0.02, jit(1.6), 0, 0, 0, 0.6, 0.6, 0.6);
    return g;
}
