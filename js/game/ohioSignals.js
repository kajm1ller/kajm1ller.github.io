/**
 * js/game/ohioSignals.js
 *
 * Traffic signals out in Ohio (Bowling Green's come from its traffic network: roadSigns.js): a mast pole per approach
 * at each signalized junction, its arm reaching over the approach's lanes with one to three heads facing the oncoming
 * drivers, from tools/ohio/buildOhioProps.mjs (`signals`: [x, z, yaw, arm, heads, phase], dm / mrad / dm; the arm
 * points along (sin yaw, cos yaw)). The lamps cycle on one clock (CYCLE): phase 0 green while phase 1 is red, then the
 * other way, a yellow and an all-red between. Instanced (anchored: precise far out, renderAnchor.js); ohioProps.js
 * hands it the masts round the player.
 */
import * as THREE from 'three';
import { anchorInstances } from './renderAnchor.js';

const POLE_H = 6.4, ARM_Y = 6.1, CYCLE = 60;
const MAX = 600, MAX_HEADS = MAX * 3;
const OFF = new THREE.Color(0x1a1a1a);
const LIT = [new THREE.Color(0xff2a1a), new THREE.Color(0xffb21a), new THREE.Color(0x2aff7a)];

/** Which lamp (0 red, 1 yellow, 2 green) a phase shows at time t (s). */
export function signalLamp(phase, t) {
    const u = (((t + (phase ? CYCLE / 2 : 0)) % CYCLE) + CYCLE) % CYCLE;
    return u < 25 ? 2 : u < 29 ? 1 : 0;
}

export class OhioSignals {
    constructor(scene) {
        const dark = new THREE.MeshStandardMaterial({ name: 'OhioSignalMetal', color: 0x2b2e31, roughness: 0.6, metalness: 0.4 });
        const housingMat = new THREE.MeshStandardMaterial({ name: 'OhioSignalHousing', color: 0x1c1d1f, roughness: 0.7, metalness: 0.2 });
        const pole = new THREE.CylinderGeometry(0.11, 0.14, POLE_H, 10); pole.translate(0, POLE_H / 2, 0);
        const arm = new THREE.CylinderGeometry(0.06, 0.08, 1, 8); arm.rotateX(Math.PI / 2); arm.translate(0, 0, 0.5);   // along +z, scaled by its length
        const housing = new THREE.BoxGeometry(0.38, 1.08, 0.3);
        const lamp = new THREE.CircleGeometry(0.125, 14); lamp.translate(0, 0, 0.16);
        const mk = (g, m, max, name) => {
            const mesh = new THREE.InstancedMesh(g, m, max);
            mesh.name = name; mesh.count = 0; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
            mesh.castShadow = m !== this.lampMat; mesh.receiveShadow = true;
            scene.add(mesh);
            return anchorInstances(mesh);
        };
        this.lampMat = new THREE.MeshBasicMaterial({ name: 'OhioSignalLamp', toneMapped: false });
        this.poles = mk(pole, dark, MAX, 'ohio_signal_poles');
        this.arms = mk(arm, dark, MAX, 'ohio_signal_arms');
        this.housings = mk(housing, housingMat, MAX_HEADS, 'ohio_signal_heads');
        this.lamps = mk(lamp, this.lampMat, MAX_HEADS * 3, 'ohio_signal_lamps');
        this.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_HEADS * 9), 3);
        this.lampPhase = new Uint8Array(MAX_HEADS * 3);   // each lamp instance: its mast's phase * 3 + which (0 red, 1 yellow, 2 green)
        this._shown = [-1, -1];
        this.count = 0;
    }

    /** The masts to draw: `sig` as in the bake (absolute dm), stood on ground(x, z). */
    setData(sig, ground) {
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
        let np = 0, nh = 0, nl = 0;
        for (let i = 0; i + 5 < sig.length && np < MAX; i += 6) {
            const x = sig[i] / 10, z = sig[i + 1] / 10, yaw = sig[i + 2] / 1000, arm = sig[i + 3] / 10, heads = sig[i + 4], phase = sig[i + 5];
            const y = ground(x, z);
            if (!Number.isFinite(y)) continue;
            this.poles.setMatrixAt(np, m.compose(p.set(x, y, z), q.identity(), s.set(1, 1, 1)));
            this.arms.setMatrixAt(np, m.compose(p.set(x, y + ARM_Y, z), q.setFromEuler(e.set(0, yaw, 0)), s.set(1, 1, arm)));
            np++;
            // heads along the arm's outer part, facing the drivers coming in (the arm's right: (cos yaw, -sin yaw))
            const ax = Math.sin(yaw), az = Math.cos(yaw), face = Math.atan2(Math.cos(yaw), -Math.sin(yaw));
            for (let h = 0; h < heads && nh < MAX_HEADS; h++) {
                const along = arm * (heads === 1 ? 0.75 : 0.45 + (0.5 * h) / (heads - 1));
                const hx = x + ax * along, hz = z + az * along, hy = y + ARM_Y - 0.62;
                q.setFromEuler(e.set(0, face, 0));
                this.housings.setMatrixAt(nh++, m.compose(p.set(hx, hy, hz), q, s.set(1, 1, 1)));
                for (let k = 0; k < 3; k++) {
                    this.lamps.setMatrixAt(nl, m.compose(p.set(hx, hy + 0.36 - k * 0.36, hz), q, s));
                    this.lampPhase[nl++] = phase * 3 + k;
                }
            }
        }
        for (const [mesh, c] of [[this.poles, np], [this.arms, np], [this.housings, nh], [this.lamps, nl]]) { mesh.count = c; mesh.instanceMatrix.needsUpdate = true; }
        this.count = np;
        this._shown = [-1, -1];
    }

    update(t) {
        const a = signalLamp(0, t), b = signalLamp(1, t);
        if (a === this._shown[0] && b === this._shown[1]) return;
        this._shown = [a, b];
        const c = this.lamps.instanceColor;
        for (let i = 0; i < this.lamps.count; i++) {
            const v = this.lampPhase[i], k = v % 3, on = k === (v >= 3 ? b : a);
            const col = on ? LIT[k] : OFF;
            c.setXYZ(i, col.r, col.g, col.b);
        }
        c.needsUpdate = true;
    }
}
