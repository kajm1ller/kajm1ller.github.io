/**
 * js/game/knockSigns.js
 *
 * Signs you can drive through: stop, speed limit, one-way and do-not-enter signs, street name signs and the traffic
 * signals' masts, each knocked flat like a street lamp (poles.js PoleSet: snapped at the base, thrown, tumbling,
 * lying in the road to be shoved about).
 *
 * The signs are drawn as InstancedMeshes shared by every sign (posts, faces, backs, arms, heads...), so a sign here is
 * an entity: where its post stands and the instances that belong to it (`parts`: { mesh, index }). At `init` each
 * part's matrix is taken relative to the foot of the post; while a knocked sign moves, every part is redrawn as the
 * pole's matrix times that. `extras(i)` can hand over objects of its own to follow it too (a street sign's name blades,
 * cut out of their merged mesh when it's hit: streetSigns.js `detachBlades`).
 */

import * as THREE from 'three';
import { PoleSet } from './poles.js';

const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _t = new THREE.Matrix4();

export class KnockSigns {
    /**
     * @param {Array<{ x: number, z: number, parts: Array<{ mesh: THREE.InstancedMesh, index: number }> }>} signs
     * @param {{ height: number, radius: number, breakSpeed: number, slow: number, mass?: number, extras?: (i: number) => THREE.Object3D | null }} o
     */
    constructor(signs, o) {
        this.signs = signs;
        this.o = o;
        this.set = new PoleSet(signs.map((s) => s.x), signs.map((s) => s.z), {
            radius: o.radius, height: o.height, breakSpeed: o.breakSpeed, slow: o.slow, mass: o.mass
        });
        this.local = null;              // per sign: Float32Array of its parts' matrices relative to its foot
        this.extra = new Map();         // sign -> object following it
        this.onKnock = null;
        this.onLand = null;
        this.knocked = 0;
        this.set.onKnock = (i, speed) => {
            this.knocked++;
            const obj = this.o.extras ? this.o.extras(i) : null;
            if (obj) { obj.matrixAutoUpdate = false; this.extra.set(i, obj); }
            if (this.onKnock) this.onKnock(i, speed);
        };
        this.set.onLand = (i, hit) => { if (this.onLand) this.onLand(i, hit); };
    }

    /** Once the signs are on the ground (groundDrop.js): their feet, the parts relative to them, colliders. */
    init(ground, spatialGrid, prefix) {
        this.set.setGround(ground);
        this.local = this.signs.map((s, i) => {
            const out = new Float32Array(s.parts.length * 16);
            _t.makeTranslation(-s.x, -this.set.y[i], -s.z);
            s.parts.forEach((p, k) => {
                p.mesh.getMatrixAt(p.index, _m);
                _w.multiplyMatrices(_t, _m).toArray(out, k * 16);
            });
            return out;
        });
        if (spatialGrid) this.set.addColliders(spatialGrid, prefix);
    }

    /** Moves the knocked signs (call every step). */
    update(dt) {
        const S = this.set;
        if (!S.moving.size || !this.local) return;
        const dirty = new Set();
        S.step(dt, (i) => {
            const pole = S.matrix(i, 0, _w);
            const L = this.local[i], parts = this.signs[i].parts;
            for (let k = 0; k < parts.length; k++) {
                _m.fromArray(L, k * 16).premultiply(pole);
                parts[k].mesh.setMatrixAt(parts[k].index, _m);
                dirty.add(parts[k].mesh);
            }
            const ex = this.extra.get(i);
            if (ex) { ex.matrix.copy(pole); ex.matrixWorld.copy(pole); }
        });
        for (const mesh of dirty) mesh.instanceMatrix.needsUpdate = true;
    }

    stats() {
        return { signs: this.signs.length, knocked: this.knocked, moving: this.set.moving.size };
    }
}
