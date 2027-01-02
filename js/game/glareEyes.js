/**
 * js/game/glareEyes.js
 *
 * What light does to you: a low sun you're driving straight into whites out the windscreen (worse the dirtier it is), and
 * your eyes take a moment to open up in a dark room and to shut down again when you step out into daylight.
 *
 *   const eyes = new Eyes(scene);
 *   eyes.update(dt, { camera, sun (direction), daylight, clear, seat (looking out of a car), grime 0..1, blocked() -> is something between you and the sun, inside, lit })
 *   eyes.exposure    what to multiply the picture's exposure by
 */
import * as THREE from 'three';
import { clamp, ease } from './lifeKit.js';

/** How blinding the sun is: `h` its height (sine), `facing` how straight you look at it (cosine). */
export const dazzle = (h, facing, clear) => ease(0.0, 0.06, h) * (1 - ease(0.2, 0.42, h)) * ease(0.72, 0.985, facing) * clamp(clear * 1.3);
/** One step of an eye used to `was` (log2 of the light) now looking at `now`: shutting down is quick, opening up slow. */
export const adapt = (was, now, dt) => was + (now - was) * (1 - Math.exp(-dt * (now > was ? 1.5 : 0.55)));

export class Eyes {
    constructor(scene) {
        this.mat = new THREE.ShaderMaterial({
            name: 'SunDazzle', transparent: true, depthTest: false, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
            uniforms: { uSun: { value: new THREE.Vector2() }, uK: { value: 0 }, uDirt: { value: 0 }, uAspect: { value: 1.7 }, uTint: { value: new THREE.Color(1, 0.85, 0.6) } },
            vertexShader: 'varying vec2 vS; void main() { vS = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: `varying vec2 vS; uniform vec2 uSun; uniform float uK, uDirt, uAspect; uniform vec3 uTint;
                float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
                float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0)), f.x), f.y); }
                void main() {
                    vec2 q = (vS - uSun) * vec2(uAspect, 1.0); float r = length(q);
                    // the veil, and what's on the glass lit up by it: smears the way the wipers go, and dust
                    float smear = n(vec2(length(vS * vec2(uAspect, 1.0) + vec2(0.9, 1.6)) * 42.0, atan(vS.y + 1.6, vS.x + 0.9) * 3.0));
                    float dust = smoothstep(0.8, 0.97, n(vS * vec2(uAspect, 1.0) * 95.0));
                    float veil = exp(-r * 1.25) * 0.5 + exp(-r * 5.5) * 0.9;
                    float glass = (0.35 * smear + 0.8 * dust) * exp(-r * 1.1) * (0.35 + uDirt);
                    gl_FragColor = vec4(uTint * (veil + glass), uK);
                }`
        });
        this.veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
        Object.assign(this.veil, { name: 'sun_dazzle', frustumCulled: false, renderOrder: 990, visible: false });
        scene.add(this.veil);
        this.k = 0; this.blockT = 0; this.blocked = false; this.level = null; this.exposure = 1;
    }
    update(dt, o) {
        const c = o.camera, e = c.matrixWorld.elements, facing = -(e[8] * o.sun.x + e[9] * o.sun.y + e[10] * o.sun.z);
        let want = o.inside ? 0 : dazzle(o.sun.y, facing, o.clear) * o.daylight * (o.seat ? 1 : 0.45);
        if (want > 0.01 && (this.blockT -= dt) < 0) { this.blockT = 0.12; this.blocked = o.blocked(); }
        if (this.blocked) want = 0;
        this.k += (want - this.k) * Math.min(1, dt * (want > this.k ? 9 : 6));
        this.veil.visible = this.k > 0.01;
        if (this.veil.visible) {
            _v.set(c.position.x + o.sun.x * 1000, c.position.y + o.sun.y * 1000, c.position.z + o.sun.z * 1000).project(c);
            const U = this.mat.uniforms;
            U.uSun.value.set(_v.x, _v.y); U.uK.value = this.k * 0.85; U.uDirt.value = o.seat ? o.grime || 0 : 0; U.uAspect.value = c.aspect; U.uTint.value.setRGB(1, 0.72 + 0.2 * clamp(o.sun.y * 4), 0.42 + 0.4 * clamp(o.sun.y * 4));
        }
        // ---- the eye: stops of light where you are ----
        const here = o.inside ? (o.lit ?? -1.1) : Math.log2(0.32 + 0.9 * o.daylight * (0.55 + 0.45 * o.clear)) + 0.2;
        if (this.level === null || Math.abs(here - this.level) > 6) this.level = here;
        this.level = adapt(this.level, here, dt);
        this.exposure = Math.pow(2, clamp((here - this.level) * 0.75, -1.15, 1.25)) * (1 - 0.12 * this.k);
    }
}
const _v = new THREE.Vector3();
