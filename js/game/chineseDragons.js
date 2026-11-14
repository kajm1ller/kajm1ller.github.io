/**
 * js/game/chineseDragons.js
 *
 * Chinese Mode's dragons: long red-and-gold serpents swimming through the sky round wherever you are. Each body is a
 * chain of segments that follow the head along the same flight path a little later (`pathAt`), so the whole dragon
 * snakes after it, with a swimming ripple down its length. Body, belly and back spines are InstancedMeshes (three draw
 * calls a dragon), the head (horns, whiskers, mane, jaw that opens and shuts, glowing eyes), legs and the tail fan
 * are a few meshes moved each frame. Unfogged and a little self-lit, so they show by day and night.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SEGS = 64;
const LAG = 0.085;         // seconds of path between segments (~2.3 m at speed)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _basis = new THREE.Matrix4(), _tilt = new THREE.Quaternion();

/** Bakes a group's meshes (built in its own space) into one mesh per material: a few draw calls instead of dozens. */
function bake(group) {
    group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(), byMat = new Map(), drop = [];
    group.traverse((o) => {
        if (!o.isMesh || o.parent !== group || o.userData.keep) return;
        const g = o.geometry.index ? o.geometry.clone() : o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
        if (!byMat.has(o.material)) byMat.set(o.material, []);
        byMat.get(o.material).push(g.index ? g : g);
        drop.push(o);
    });
    for (const o of drop) group.remove(o);
    for (const [m, gs] of byMat) {
        const ok = gs.every((g) => !!g.index) ? gs : gs.map((g) => (g.index ? g.toNonIndexed() : g));
        const merged = mergeGeometries(ok, false);
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, m);
        mesh.frustumCulled = false;
        group.add(mesh);
    }
    return group;
}

function material(color, emissive, o = {}) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.35, metalness: 0.35, emissive, emissiveIntensity: 0.55 }, o));
    m.fog = false;
    return m;
}
const RED = () => material(0xc4121c, 0x5a0006);
const GOLD = () => material(0xffbf2e, 0x6b4200, { metalness: 0.75, roughness: 0.28 });

/** Thickness along the body: a neck, the full body, a long taper to the tail. */
function girth(k) {
    if (k < 0.08) return 0.62 + k / 0.08 * 0.38;
    if (k < 0.35) return 1;
    return Math.max(0.12, 1 - (k - 0.35) / 0.65 * 0.9);
}

class Dragon {
    constructor(seed, mats) {
        this.seed = seed;
        const r = (n) => { const x = Math.sin(seed * 91.7 + n * 37.3) * 43758.5453; return x - Math.floor(x); };
        this.R = 105 + r(1) * 110;                 // circle round you
        this.speed = 24 + r(2) * 10;
        this.w = this.speed / this.R * (r(3) < 0.5 ? 1 : -1);
        this.alt = 60 + r(4) * 60;
        this.ph = r(5) * Math.PI * 2;
        this.rad = 3.6 + r(6) * 1.6;               // body radius
        this.group = new THREE.Group();
        this.group.name = 'chinese_dragon';
        const sphere = new THREE.SphereGeometry(1, 16, 10);
        this.body = new THREE.InstancedMesh(sphere, mats.red, SEGS);
        this.belly = new THREE.InstancedMesh(sphere, mats.gold, SEGS);
        this.spines = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1, 6), mats.gold, SEGS);
        for (const im of [this.body, this.belly, this.spines]) {
            im.frustumCulled = false;
            im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            this.group.add(im);
        }
        // a darker scale band every few segments
        const c = new THREE.Color();
        for (let i = 0; i < SEGS; i++) this.body.setColorAt(i, c.setHex(i % 4 === 0 ? 0x8f0b12 : 0xffffff));
        this.body.instanceColor.needsUpdate = true;
        this.head = this._head(mats);
        this.group.add(this.head);
        this.legs = [10, 15, 36, 41].map((s, i) => { const l = this._leg(mats, i % 2 ? -1 : 1); this.group.add(l); return { seg: s, mesh: l, side: i % 2 ? -1 : 1 }; });
        this.tail = this._tail(mats);
        this.group.add(this.tail);
        this.pts = Array.from({ length: SEGS }, () => new THREE.Vector3());
        this.frames = Array.from({ length: SEGS }, () => new THREE.Quaternion());
    }

    _head(mats) {
        const h = new THREE.Group(), R = this.rad;
        const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(x * R, y * R, z * R); m.scale.set(sx * R, sy * R, sz * R); m.rotation.set(rx, ry, rz);
            m.frustumCulled = false;
            h.add(m);
            return m;
        };
        const ball = new THREE.SphereGeometry(1, 18, 12), cone = new THREE.ConeGeometry(1, 1, 10), box = new THREE.BoxGeometry(1, 1, 1);
        add(ball, mats.red, 0, 0.15, 0, 1.25, 1.05, 1.35);                       // skull (forward is +Z)
        add(ball, mats.red, 0, -0.05, 1.45, 0.85, 0.6, 1.25);                    // snout
        add(ball, mats.gold, 0, 0.32, 1.25, 0.55, 0.32, 0.9);                    // the ridge over the nose
        const jaw = new THREE.Group();
        jaw.position.set(0, -0.35 * R, 0.4 * R);
        const j = new THREE.Mesh(ball, mats.red); j.scale.set(0.75 * R, 0.28 * R, 1.25 * R); j.position.z = 0.7 * R; j.frustumCulled = false; jaw.add(j);
        const teeth = material(0xfff6e0, 0x222222);
        for (let i = 0; i < 6; i++) {
            const t = new THREE.Mesh(cone, teeth);
            t.scale.set(0.09 * R, 0.25 * R, 0.09 * R); t.rotation.x = Math.PI;
            t.position.set((i % 2 ? 1 : -1) * 0.45 * R, 0.25 * R, (0.6 + Math.floor(i / 2) * 0.35) * R);
            t.frustumCulled = false;
            jaw.add(t);
        }
        bake(jaw);
        jaw.userData.keep = true;
        h.add(jaw);
        this.jaw = jaw;
        const eye = new THREE.MeshBasicMaterial({ color: 0xffe14a }); eye.fog = false;
        for (const s of [-1, 1]) {
            add(ball, eye, s * 0.62, 0.45, 0.75, 0.22, 0.2, 0.2);
            add(ball, new THREE.MeshBasicMaterial({ color: 0x110000 }), s * 0.72, 0.47, 0.82, 0.08, 0.14, 0.08);
            add(ball, mats.gold, s * 0.55, 0.6, 0.7, 0.3, 0.12, 0.35);                       // brow
            add(cone, mats.gold, s * 0.5, 1.15, -0.55, 0.16, 1.9, 0.16, -1.0, 0, s * 0.35);  // horns, swept back
            add(cone, mats.gold, s * 0.55, 0.75, -0.95, 0.1, 0.9, 0.1, -1.2, 0, s * 0.6);
            add(ball, mats.gold, s * 0.35, -0.05, 2.55, 0.12, 0.1, 0.12);                    // nostrils
            // whiskers: long, curling back from the nose
            const pts = [];
            for (let k = 0; k <= 12; k++) { const u = k / 12; pts.push(new THREE.Vector3(s * (0.4 + u * 2.2) * R, (-0.1 - Math.sin(u * 3) * 0.6) * R, (2.5 - u * 3.4) * R)); }
            const wh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.07 * R, 5, false), mats.gold);
            wh.frustumCulled = false;
            h.add(wh);
        }
        // the mane: a ring of gold and orange flames round the back of the head
        const mane = material(0xff7a14, 0x7a2a00, { metalness: 0.2 });
        for (let i = 0; i < 11; i++) {
            const a = -Math.PI * 0.95 + i / 10 * Math.PI * 1.9;
            add(cone, i % 2 ? mats.gold : mane, Math.sin(a) * 1.0, Math.cos(a) * 0.95 + 0.1, -0.9, 0.28, 1.5, 0.28, -1.7 + Math.cos(a) * 0.3, 0, -a * 0.6);
        }
        return bake(h);
    }

    _leg(mats, side) {
        const g = new THREE.Group(), R = this.rad;
        const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * R, 0.2 * R, 2.2 * R, 8).translate(0, -1.1 * R, 0), mats.red);
        limb.frustumCulled = false;
        g.add(limb);
        for (let k = -1; k <= 1; k++) {
            const claw = new THREE.Mesh(new THREE.ConeGeometry(0.1 * R, 0.6 * R, 6), mats.gold);
            claw.position.set(k * 0.15 * R, -2.3 * R, 0.25 * R); claw.rotation.x = 1.8; claw.frustumCulled = false;
            g.add(claw);
        }
        g.userData.side = side;
        return bake(g);
    }

    _tail(mats) {
        const g = new THREE.Group(), R = this.rad;
        const fin = material(0xff8a1a, 0x7a2a00, { side: THREE.DoubleSide, metalness: 0.2 });
        for (let i = 0; i < 5; i++) {
            const c = new THREE.Mesh(new THREE.ConeGeometry(0.25 * R, 3 * R, 4), i % 2 ? mats.gold : fin);
            c.scale.z = 0.25;
            c.position.z = -1.2 * R;
            c.rotation.set(-Math.PI / 2 + (i - 2) * 0.25, 0, 0);
            c.frustumCulled = false;
            g.add(c);
        }
        return bake(g);
    }

    /** Where the head is t seconds in (round `c`). */
    pathAt(t, c, out) {
        const a = this.w * t + this.ph;
        return out.set(
            c.x + this.R * Math.cos(a) + 35 * Math.cos(a * 2.7 + 1),
            c.y + this.alt + 26 * Math.sin(a * 1.9 + this.ph) + 9 * Math.sin(a * 5.3),
            c.z + this.R * 0.85 * Math.sin(a) + 35 * Math.sin(a * 2.2)
        );
    }

    update(t, c) {
        const P = this.pts, R = this.rad;
        for (let i = 0; i < SEGS; i++) {
            this.pathAt(t - i * LAG, c, P[i]);
            // the swimming ripple running down the body
            P[i].y += Math.sin(i * 0.33 - t * 2.8) * 3.2 * Math.min(1, i / 8);
        }
        for (let i = 0; i < SEGS; i++) {
            // facing: along the body, from the next segment back to the one ahead
            _z.subVectors(P[Math.max(0, i - 1)], P[Math.min(SEGS - 1, i + 1)]).normalize();
            _x.crossVectors(_up, _z).normalize();
            _y.crossVectors(_z, _x);
            this.frames[i].setFromRotationMatrix(_basis.makeBasis(_x, _y, _z));
            const g = girth(i / (SEGS - 1)) * R, q = this.frames[i];
            _m.compose(P[i], q, _s.set(g, g * 0.92, g * 1.35));
            this.body.setMatrixAt(i, _m);
            _p.copy(_y).multiplyScalar(-g * 0.32).add(P[i]);
            _m.compose(_p, q, _s.set(g * 0.78, g * 0.7, g * 1.3));
            this.belly.setMatrixAt(i, _m);
            _p.copy(_y).multiplyScalar(g * 0.95).add(P[i]);
            const sp = g * (0.7 + 0.25 * Math.sin(i * 1.7));
            _q.copy(q).multiply(_tilt.setFromAxisAngle(_x.set(1, 0, 0), -0.55));
            _m.compose(_p, _q, _s.set(sp * 0.55, sp * 1.4, sp * 0.55));
            this.spines.setMatrixAt(i, _m);
        }
        for (const im of [this.body, this.belly, this.spines]) im.instanceMatrix.needsUpdate = true;
        // the head leads, a little ahead of the first segment
        this.head.position.copy(P[0]);
        this.head.quaternion.copy(this.frames[0]);
        this.head.rotateX(Math.sin(t * 1.3 + this.seed) * 0.12);
        this.jaw.rotation.x = 0.15 + 0.3 * Math.max(0, Math.sin(t * 1.1 + this.seed * 3));
        for (const L of this.legs) {
            const q = this.frames[L.seg];
            L.mesh.position.copy(P[L.seg]);
            L.mesh.quaternion.copy(q);
            L.mesh.translateX(L.side * girth(L.seg / (SEGS - 1)) * R * 0.75);
            L.mesh.translateY(-girth(L.seg / (SEGS - 1)) * R * 0.3);
            // paddling back and forth as it swims
            L.mesh.rotateX(-0.9 + Math.sin(t * 3 + L.seg) * 0.6);
            L.mesh.rotateZ(L.side * 0.5);
        }
        this.tail.position.copy(P[SEGS - 1]);
        this.tail.quaternion.copy(this.frames[SEGS - 1]);
        this.tail.rotateZ(Math.sin(t * 2.4) * 0.4);
    }
}

export class ChineseDragons {
    constructor(scene, count = 3) {
        this.scene = scene;
        this.count = count;
        this.root = null;
        this.dragons = [];
        this.t = 0;
        this.center = new THREE.Vector3();
        this.centered = false;
    }

    _build() {
        this.root = new THREE.Group();
        this.root.name = 'chinese_dragons';
        const mats = { red: RED(), gold: GOLD() };
        for (let i = 0; i < this.count; i++) {
            const d = new Dragon(i + 1, mats);
            this.dragons.push(d);
            this.root.add(d.group);
        }
        this.scene.add(this.root);
    }

    setVisible(on) {
        if (on && !this.root) this._build();
        if (this.root) this.root.visible = on;
        this.centered = false;
    }

    get visible() { return !!(this.root && this.root.visible); }

    /** @param {THREE.Vector3} at the camera: they circle round it, following it slowly */
    update(dt, at) {
        if (!this.visible) return;
        this.t += dt;
        if (!this.centered) { this.center.copy(at); this.centered = true; }
        const k = 1 - Math.exp(-dt * 0.25);
        this.center.x += (at.x - this.center.x) * k;
        this.center.z += (at.z - this.center.z) * k;
        this.center.y += (at.y - this.center.y) * k;
        if (this.center.distanceToSquared(at) > 1500 * 1500) this.center.copy(at);   // (a teleport)
        for (const d of this.dragons) d.update(this.t, this.center);
    }
}
