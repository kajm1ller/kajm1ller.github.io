/**
 * js/game/stillMatrices.js
 *
 * three.js works out where every visible thing is again each frame, moved or not: ~1,800 of them on Main St, a seventh of
 * the frame. Here a thing that hasn't moved since last time, under a parent that hasn't either, is left as it was.
 *
 *   installStillMatrices()      // once
 *
 * Only where three.js itself keeps both places (matrixAutoUpdate): code that writes matrices by hand works as it did.
 */
import * as THREE from 'three';

export function installStillMatrices(proto = THREE.Object3D.prototype) {
    if (proto._stillMatrices) return;
    proto._stillMatrices = true;
    proto.updateMatrixWorld = function (force) {
        const up = this.parent;
        if (this.matrixAutoUpdate) {
            let same = false;
            if (up !== null && !this.ownMatrix && (up.matrixAutoUpdate || up.isScene)) {
                const p = this.position, q = this.quaternion, s = this.scale;
                let w = this._still;
                if (w === undefined) w = this._still = { x: NaN, y: 0, z: 0, a: 0, b: 0, c: 0, d: 0, u: 0, v: 0, w: 0, up: null };
                same = w.x === p.x && w.y === p.y && w.z === p.z && w.a === q._x && w.b === q._y && w.c === q._z && w.d === q._w
                    && w.u === s.x && w.v === s.y && w.w === s.z && w.up === up;
                if (!same) { w.x = p.x; w.y = p.y; w.z = p.z; w.a = q._x; w.b = q._y; w.c = q._z; w.d = q._w; w.u = s.x; w.v = s.y; w.w = s.z; w.up = up; }
            }
            if (!same) this.updateMatrix();
        }
        if (this.matrixWorldNeedsUpdate || force) {
            if (up === null) this.matrixWorld.copy(this.matrix);
            else this.matrixWorld.multiplyMatrices(up.matrixWorld, this.matrix);
            this.matrixWorldNeedsUpdate = false;
            force = true;
        }
        const kids = this.children;
        for (let i = 0, l = kids.length; i < l; i++) {
            const k = kids[i];
            if (k.matrixWorldAutoUpdate === true || force === true) k.updateMatrixWorld(force);
        }
    };
}
