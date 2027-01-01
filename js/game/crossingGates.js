/**
 * js/game/crossingGates.js
 *
 * The gates at the level crossings near you: on each side a mast with its crossbuck, two red lamps and a striped arm. When
 * a train's coming (train.js closes the crossing: it's in `holds`) the bell rings, the lamps flash in turn and, a few
 * seconds after, the arm comes down; up again once the last wagon's clear. Drive through one and it snaps off (till the next train).
 *
 *   const gates = new CrossingGates(scene, { crossings: [{ x, z }], road(x, z) -> { x, z (unit, along the road), half (m) } | null, rail(x, z) -> heading, ground });
 *   gates.update(dt, { eye, holds, cars, ctx, night, onBreak })
 */
import * as THREE from 'three';
import { mergeGeometries } from './carModels.js';

export const GATE = { RANGE: 320, WARN: 3.2, DOWN: 4.5, UP: 6, BACK: 6.2, ARM: 4.6, H: 1.05 };
/** 0 up .. 1 down, a step on from `k`: it waits out the warning, drops, and goes back up slower. */
export function armStep(k, warned, shut, dt) { return shut ? (warned < GATE.WARN ? k : Math.min(1, k + dt / GATE.DOWN)) : Math.max(0, k - dt / GATE.UP); }

const box = (w, h, d, x, y, z, rz = 0) => new THREE.BoxGeometry(w, h, d).rotateZ(rz).translate(x, y, z);
function mastGeometry() {
    const P = [], C = [], add = (g, c) => { P.push(g); C.push(c); };
    add(new THREE.CylinderGeometry(0.06, 0.07, 4.1, 10).translate(0, 2.05, 0), 0xb9bdc0);
    add(box(0.5, 0.25, 0.5, 0, 0.1, 0), 0x8d8f8c);
    add(box(0.42, 0.75, 0.34, 0, 0.95, -0.02), 0xa9adb0);                               // the gate's motor
    for (const a of [0.785, -0.785]) add(box(1.5, 0.21, 0.03, 0, 3.75, 0.09, a), 0xf2f2ee);  // the crossbuck
    add(box(1.05, 0.06, 0.06, 0, 2.7, 0.08), 0x202224);
    for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 20).rotateX(Math.PI / 2).translate(s * 0.42, 2.7, 0.1), 0x0d0e0f);
        add(new THREE.CylinderGeometry(0.15, 0.13, 0.1, 16, 1, true).rotateX(Math.PI / 2).translate(s * 0.42, 2.7, 0.16), 0x111213);
    }
    add(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 14).translate(0, 4.16, 0), 0x84888b);   // the bell
    return mergeGeometries(P, C);
}
function armGeometry() {
    // from the pivot along -x (over the lane to its left as you drive up), striped
    const P = [], C = [], n = 9, L = GATE.ARM;
    for (let i = 0; i < n; i++) { P.push(box(L / n, 0.11 - i * 0.004, 0.035, -(i + 0.5) * L / n - 0.2, 0, 0.24)); C.push(i % 2 ? 0xf0f0ec : 0xc21c16); }
    P.push(box(0.75, 0.2, 0.09, 0.42, 0, 0.24)); C.push(0x55595c);
    return mergeGeometries(P, C);
}

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _c = new THREE.Color();
export class CrossingGates {
    constructor(scene, { crossings, road, rail, ground }) {
        this.road = road; this.rail = rail; this.ground = ground;
        this.posts = [];
        this.sites = crossings.map((c) => ({ c, built: false, warned: 0, k: 0, shut: false }));
        const max = Math.max(1, crossings.length * 2), mat = new THREE.MeshLambertMaterial({ vertexColors: true });
        const make = (g, m, n) => { const I = new THREE.InstancedMesh(g, m, n); I.frustumCulled = false; I.count = 0; I.castShadow = true; I.matrixAutoUpdate = false; scene.add(I); return I; };
        this.masts = make(mastGeometry(), mat, max); this.arms = make(armGeometry(), mat, max);
        this.masts.name = 'crossing_masts'; this.arms.name = 'crossing_arms';
        this.lamps = make(new THREE.CircleGeometry(0.13, 16).translate(0, 0, 0.215), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), max * 2);
        this.lamps.castShadow = false;
        this.lamps.setColorAt(0, _c.setRGB(0.1, 0, 0));
        this.sound = null;
        this.t = 0;
        this.broken = 0;
    }

    /** Stands a crossing's two posts once the ground there is known: on the driver's right, short of the rails. */
    _site(S) {
        const r = this.road(S.c.x, S.c.z);
        S.built = true;
        if (!r) return;
        const y0 = this.ground(S.c.x, S.c.z), h = this.rail(S.c.x, S.c.z), sin = Math.max(0.45, Math.abs(r.x * h.z - r.z * h.x));
        for (const d of [1, -1]) {
            const fx = r.x * d, fz = r.z * d, back = GATE.BACK / sin + 0.4, side = r.half + 1.0;
            const x = S.c.x - fx * back - fz * side, z = S.c.z - fz * back + fx * side;
            const y = this.ground(x, z);
            this.posts.push({ S, x, z, y: Number.isFinite(y) ? y : y0, yaw: Math.atan2(-fx, -fz), fx, fz, reach: Math.min(1.25, Math.max(0.6, (r.half + 0.9) / GATE.ARM)), snapped: false });
        }
    }

    update(dt, o) {
        this.t += dt;
        const e = o.eye;
        let n = 0, ring = null, rd = 1e9;
        for (const S of this.sites) {
            const d = Math.hypot(S.c.x - e.x, S.c.z - e.z);
            S.near = d < GATE.RANGE;
            if (S.near && !S.built) this._site(S);
            S.shut = o.holds.some((h) => Math.abs(h.x - S.c.x) + Math.abs(h.z - S.c.z) < 1);
            S.warned = S.shut ? S.warned + dt : 0;
            S.k = armStep(S.k, S.warned, S.shut, dt);
            if (S.shut && S.near && d < rd) { rd = d; ring = S; }
        }
        const A = this.masts.position.set(Math.round(e.x), 0, Math.round(e.z));
        for (const P of this.posts) {
            if (!P.S.near) continue;
            if (!P.S.shut && P.S.k === 0) P.snapped = false;       // (someone's been out to mend it)
            // a car through the arm
            if (P.S.k > 0.6 && !P.snapped) for (const v of o.cars) {
                if (!v || Math.abs(v.speed || 0) < 2.5) continue;
                const dx = v.position.x - P.x, dz = v.position.z - P.z, along = dx * P.fx + dz * P.fz, left = dx * P.fz - dz * P.fx;
                if (Math.abs(along) < (v.length || 4.5) / 2 && left > 0 && left < GATE.ARM * P.reach + 0.6) { P.snapped = true; this.broken++; if (o.onBreak) o.onBreak(v, P); break; }
            }
            _m.makeRotationY(P.yaw).setPosition(P.x - A.x, P.y, P.z - A.z);
            this.masts.setMatrixAt(n, _m);
            const s = P.S.k * P.S.k * (3 - 2 * P.S.k), wob = P.S.k === 1 || P.S.k === 0 ? 0 : Math.sin(this.t * 7) * 0.008;
            _r.makeRotationZ(-(1 - s) * 1.44 + wob).scale(new THREE.Vector3(P.snapped ? 0.16 : P.reach, 1, 1)).setPosition(0, GATE.H, 0);
            this.arms.setMatrixAt(n, _m.multiply(_r));
            const odd = (this.t * 1.5) % 1 < 0.5;
            for (const q of [0, 1]) {
                _m.makeRotationY(P.yaw).setPosition(P.x - A.x, P.y, P.z - A.z);
                _r.makeTranslation(q ? 0.42 : -0.42, 2.7, 0);
                this.lamps.setMatrixAt(n * 2 + q, _m.multiply(_r));
                this.lamps.setColorAt(n * 2 + q, P.S.shut && odd === !!q ? _c.setRGB(5, 0.15, 0.08) : _c.setRGB(0.09, 0.005, 0.004));
            }
            n++;
        }
        this.masts.count = this.arms.count = n; this.lamps.count = n * 2;
        for (const I of [this.masts, this.arms, this.lamps]) {
            I.visible = n > 0;
            I.position.copy(A); I.updateMatrix(); I.updateMatrixWorld(true);
            if (n) I.instanceMatrix.needsUpdate = true;
        }
        if (n) this.lamps.instanceColor.needsUpdate = true;
        this._bell(o.ctx, ring, rd, dt);
        this.ringing = !!ring;
    }

    _bell(ctx, S, d, dt) {
        this.bellT = (this.bellT || 0) - dt;
        if (!S || !ctx || ctx.state !== 'running' || this.bellT > 0) return;
        this.bellT = 0.42;
        const t = ctx.currentTime + 0.01, p = ctx.createPanner(), g = ctx.createGain();
        p.panningModel = 'equalpower'; p.refDistance = 12; p.rolloffFactor = 1.1;
        p.positionX.value = S.c.x; p.positionY.value = this.ground(S.c.x, S.c.z) + 3.5; p.positionZ.value = S.c.z;
        g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.0006, t + 0.75);
        g.connect(p); p.connect(ctx.destination);
        for (const [f, k] of [[1180, 1], [2790, 0.5], [3960, 0.25]]) {
            const o = ctx.createOscillator(), h = ctx.createGain();
            o.frequency.value = f; h.gain.value = k; o.connect(h).connect(g); o.start(t); o.stop(t + 0.8);
        }
    }
}
