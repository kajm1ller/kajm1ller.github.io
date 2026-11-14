/**
 * Kaj Simulator - the shovel: a melee weapon swung with the mouse.
 *
 * Hold the left button and drag: instead of turning the view, the mouse moves the shovel (ShovelSwing). The blade
 * follows where you drag it on springs (it has some weight to it), so how far and how fast you drag is how it swings,
 * and which way. game.html (THE SHOVEL) takes the blade's path through the world each frame (`bladeTip`), finds who it
 * went through (`sweepHits`: people standing, or bodies on the ground) and hits them with the blade's own speed and
 * direction: knocked about, knocked down, killed and thrown as a ragdoll; bodies can be hit again and again.
 */
import * as THREE from 'three';
import { registerItem } from './items.js';
import { buildArm, HAND_POSES, orient } from './vmArms.js';

export const SHOVEL_ID = 'shovel';
registerItem({ id: SHOVEL_ID, name: 'Shovel', kind: 'tool', type: 'shovel', damage: 0, fireRate: 0, range: 2, spread: 0, projectileSpeed: 0, sound: null });

export const SHOVEL = {
    DRAG: 0.0045,         // swing units per pixel dragged
    REACH_X: 1.25,        // how far left / right it goes (swing units: the yaw is this x 1.1 rad)
    REACH_Y: 1.3,         // and up / down (down far enough to reach someone on the ground)
    STIFF: 170,           // the spring pulling the blade to where you've dragged it
    DAMP: 0.8,            // (of critical)
    REST: [0.15, 0.25],   // where it sits when you let go
    YAW: 1.1, PITCH: 1.05,
    LENGTH: 1.15,         // hands to the middle of the blade (m)
    PIVOT: [0.16, -0.36, -0.22],   // the hands in front of the camera (camera space)
    MIN_HIT: 2.2,         // m/s of blade before it hurts
    KILL: 9,              // m/s: a swing this hard kills and throws them
    DAMAGE: 5.5,          // per m/s
    COOLDOWN: 0.2         // s before the same person can be hit again
};

/** The blade's swing: dragged (x, y in swing units) and sprung, read as yaw / pitch about the hands. */
export class ShovelSwing {
    constructor() {
        this.tx = SHOVEL.REST[0]; this.ty = SHOVEL.REST[1];     // where it's been dragged to
        this.x = this.tx; this.y = this.ty;                      // where the blade is
        this.vx = 0; this.vy = 0;
        this.dragging = false;
    }
    begin() { this.dragging = true; }
    end() { this.dragging = false; }
    /** The mouse moved (pixels) while dragging. */
    drag(dx, dy) {
        if (!this.dragging) return;
        this.tx = Math.max(-SHOVEL.REACH_X, Math.min(SHOVEL.REACH_X, this.tx + dx * SHOVEL.DRAG));
        this.ty = Math.max(-SHOVEL.REACH_Y, Math.min(SHOVEL.REACH_Y, this.ty - dy * SHOVEL.DRAG));
    }
    update(dt) {
        if (!this.dragging) {
            // let go: back to the ready position, slowly
            const k = 1 - Math.exp(-dt * 3);
            this.tx += (SHOVEL.REST[0] - this.tx) * k;
            this.ty += (SHOVEL.REST[1] - this.ty) * k;
        }
        // a critically-ish damped spring, in a few substeps so a hard drag doesn't blow it up
        const K = SHOVEL.STIFF, D = 2 * Math.sqrt(K) * SHOVEL.DAMP, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
        for (let i = 0; i < n; i++) {
            this.vx += ((this.tx - this.x) * K - this.vx * D) * h;
            this.vy += ((this.ty - this.y) * K - this.vy * D) * h;
            this.x += this.vx * h;
            this.y += this.vy * h;
        }
    }
    /** Its turn about the hands: { yaw, pitch } (radians; yaw + is to the right, pitch + up). */
    angles() { return { yaw: this.x * SHOVEL.YAW, pitch: this.y * SHOVEL.PITCH }; }
}

const _e = new THREE.Euler(0, 0, 0, 'YXZ');
/** The middle of the blade in camera space (x right, y up, -z ahead), for the swing as it is. */
export function bladeTip(swing, out = new THREE.Vector3()) {
    const { yaw, pitch } = swing.angles();
    _e.set(pitch, -yaw, 0, 'YXZ');
    out.set(0, 0, -SHOVEL.LENGTH).applyEuler(_e);
    return out.add(new THREE.Vector3(...SHOVEL.PIVOT));
}

/** Distance from point p to the segment a-b (THREE.Vector3s). */
function segPoint(a, b, p) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2));
    return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y, a.z + dz * t - p.z);
}
/** Closest distance between segments p0-p1 and q0-q1 (sampled: fine for a short sweep against a body). */
export function segSegDist(p0, p1, q0, q1) {
    let best = Infinity;
    const p = new THREE.Vector3();
    for (let i = 0; i <= 8; i++) {
        p.lerpVectors(p0, p1, i / 8);
        best = Math.min(best, segPoint(q0, q1, p));
    }
    for (let i = 0; i <= 8; i++) {
        p.lerpVectors(q0, q1, i / 8);
        best = Math.min(best, segPoint(p0, p1, p));
    }
    return best;
}

/**
 * Who the blade went through on its way from a to b (world): targets are { body: [bottom, top] (a capsule's ends),
 * r (its radius), id }; returns those it passed within reach of, nearest the start of the sweep first.
 */
export function sweepHits(a, b, targets, blade = 0.24) {   // (blade: half the spade's size round its middle)
    const out = [];
    for (const t of targets) {
        const d = segSegDist(a, b, t.body[0], t.body[1]);
        if (d <= t.r + blade) out.push({ t, d, along: segPoint(a, a, t.body[0]) });
    }
    return out.sort((p, q) => p.along - q.along).map((h) => h.t);
}

// ---- the viewmodel: a wooden shaft, a D-grip at the top, a steel spade blade, and both hands on the shaft
export function buildShovelViewmodel() {
    const group = new THREE.Group();
    group.name = 'viewmodel_shovel';
    const pivot = new THREE.Group();       // turned by the swing; the shovel runs out along its -z
    group.add(pivot);
    const wood = new THREE.MeshStandardMaterial({ color: 0x9a6b3c, roughness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.75, roughness: 0.38 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.6 });
    // the shaft from just behind the hands out to the blade's socket
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 1.0, 12).rotateX(Math.PI / 2), wood);
    shaft.position.z = -0.35;
    pivot.add(shaft);
    // a D-grip on the end nearest you
    const d = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 16, Math.PI), grip);
    d.rotation.set(0, Math.PI / 2, Math.PI / 2);
    d.position.z = 0.2;
    pivot.add(d);
    // the socket and the spade: wider than tall, pointed a little at the tip, bent slightly forward
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.12, 12).rotateX(Math.PI / 2), steel);
    socket.position.z = -0.9;
    pivot.add(socket);
    const shape = new THREE.Shape();
    shape.moveTo(-0.11, 0); shape.lineTo(0.11, 0); shape.lineTo(0.11, -0.2); shape.quadraticCurveTo(0.06, -0.29, 0, -0.31); shape.quadraticCurveTo(-0.06, -0.29, -0.11, -0.2); shape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: false });
    bladeGeo.rotateX(Math.PI / 2);
    const blade = new THREE.Mesh(bladeGeo, steel);
    blade.position.z = -0.96;
    blade.rotation.x = 0.08;
    pivot.add(blade);
    // hands: the near one on the D-grip, the far one down the shaft
    const hands = [];
    for (const [side, z] of [[1, 0.18], [-1, -0.28]]) {
        const a = buildArm({ side });
        a.setPose(HAND_POSES.grip);
        orient(a.root, [0, 0, -1], [side, 0, 0]);
        a.root.position.set(-0.035 * side, -0.01, z);
        pivot.add(a.root);
        hands.push(a);
    }
    group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    return { group, pivot, blade, hands };
}
