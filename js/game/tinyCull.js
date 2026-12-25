/**
 * js/game/tinyCull.js
 *
 * Leaves out things too small on screen to see: from Main St the game was drawing the Walmart's door handles, 200 draw
 * calls a frame for specks. three.js already asks a Frustum whether each thing is in view; here it also asks how big it
 * would look, and whether the fog has swallowed it whole. Lamps and other self-lit things show from much further off, so they're kept.
 *
 *   installTinyCull(scene)      // once; TINY.PIXELS across (on a 1080-line picture) is the least that's drawn
 */
import * as THREE from 'three';

export const TINY = { PIXELS: 2.6, SHADOW: 5, FOGGED: 60, on: true };      // (SHADOW: things this many times bigger still cast none; FOGGED: m, bigger things show against the sky even all fog)
const _eye = new THREE.Vector3(), _s = new THREE.Sphere();
let least = 0;       // radius / distance; 0: not now
let fogAt = 0;       // m from which there's nothing but fog; 0: none
let view = null;     // the frustum of the picture itself; any other this frame is the shadow map's

const glows = (m) => m.isMeshBasicMaterial || m.isShaderMaterial || m.isSpriteMaterial || m.emissiveIntensity > 0 && m.emissive && (m.emissive.r > 0.02 || m.emissive.g > 0.02 || m.emissive.b > 0.02);
const lit = (o) => { const m = o.material; return !m || (Array.isArray(m) ? m.some(glows) : glows(m)); };

/** Whether a ball of radius r, d away, is too small to draw at `k` (radius / distance). */
export const tooSmall = (r, d, k) => r < d * k;
/** radius / distance of something `pixels` across on a 1080-line picture. */
export const smallest = (camera, pixels = TINY.PIXELS) => pixels / 1080 / camera.projectionMatrix.elements[5];

export function installTinyCull(scene, proto = THREE.Frustum.prototype) {
    const intersects = proto.intersectsObject;
    proto.intersectsObject = function (o) {
        if (!least) return intersects.call(this, o);
        if (!view) view = this;
        const g = o.geometry;
        if (o.boundingSphere !== undefined || !g) return intersects.call(this, o);
        if (g.boundingSphere === null) g.computeBoundingSphere();
        _s.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
        const d = _s.center.distanceTo(_eye);
        if (fogAt && view === this && _s.radius < TINY.FOGGED && d - _s.radius > fogAt && o.material.fog === true) return false;
        if (tooSmall(_s.radius, d, view === this ? least : least * TINY.SHADOW) && (view !== this || !lit(o))) return false;
        return this.intersectsSphere(_s);
    };
    const before = scene.onBeforeRender, after = scene.onAfterRender;
    scene.onBeforeRender = function (r, s, camera, ...a) {
        before.call(this, r, s, camera, ...a);
        _eye.setFromMatrixPosition(camera.matrixWorld);
        least = TINY.on && camera.isPerspectiveCamera ? smallest(camera) : 0;
        fogAt = least && s.fog && s.fog.isFog ? s.fog.far : 0;
        view = null;
    };
    scene.onAfterRender = function (...a) { least = 0; after.apply(this, a); };
}
