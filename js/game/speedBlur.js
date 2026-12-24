/**
 * js/game/speedBlur.js
 *
 * Camera motion blur while driving fast. The scene is drawn to a target with its depth; for every pixel the
 * shader rebuilds where that point is in the world, projects it with LAST frame's camera and smears the pixel
 * along the path it took across the screen. So kerbs and walls rushing past streak sideways, the road streaks
 * back under you, a slide or a swing of the camera smears the view across, and the far distance (which barely
 * moves on screen) stays sharp. Your own car moves with the camera, so it's cut out: any point inside its box
 * (`car`) is left sharp, and taps that land on it don't smear it into the street. The blur covers a fixed slice
 * of time (`SHUTTER` x `amount`), so it looks the same at 60 or 165 fps. When `amount` is 0 it's a plain render,
 * unless `post` (postFx.js) is set: then every frame goes through the target, and the same pass adds its ambient
 * occlusion and bloom and grades the picture (`POST_CONFIG`: saturation, an S-curve, a vignette).
 *
 *   blur.amount = 0..1; blur.car = { mesh, length, width, height } | null;   // each frame
 *   blur.post = new PostFx() | null;
 *   blur.render(renderer, scene, camera, overlay, frameDt)                    // instead of renderer.render
 */
import * as THREE from 'three';
import { POST_CONFIG } from './postFx.js';

export const BLUR_CONFIG = {
    SHUTTER: 1 / 40,     // s of motion one frame's blur covers at amount 1
    MAX_LEN: 0.06,       // longest smear, in screen widths
    TAPS: 14
};

const VERT = /* glsl */`
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform mat4 uViewInv;
uniform mat4 uPrevViewProj;
uniform mat4 uCarInv;
uniform vec3 uCarMin;
uniform vec3 uCarMax;
uniform float uHasCar;
uniform float uScale;
uniform float uMaxLen;
uniform vec2 uRes;
uniform float uBlur;
uniform float uPost;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform float uAoStrength;
uniform float uBloom;
uniform float uSat;
uniform float uContrast;
uniform float uVignette;
varying vec2 vUv;
const int TAPS = ${BLUR_CONFIG.TAPS};

vec3 worldAt(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return (uViewInv * vec4(v.xyz / v.w, 1.0)).xyz;
}
bool inCar(vec3 w) {
    if (uHasCar < 0.5) return false;
    vec3 p = (uCarInv * vec4(w, 1.0)).xyz;
    return all(greaterThan(p, uCarMin)) && all(lessThan(p, uCarMax));
}
// interleaved gradient noise: a different start along the smear per pixel, so 14 taps read as a smooth streak
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void main() {
    vec4 base = texture2D(tScene, vUv);
    vec3 w = uBlur > 0.5 ? worldAt(vUv) : vec3(0.0);
    if (uBlur > 0.5 && !inCar(w)) {
        vec4 prev = uPrevViewProj * vec4(w, 1.0);
        vec2 prevUv = prev.w > 0.0 ? prev.xy / prev.w * 0.5 + 0.5 : vUv;
        vec2 vel = (vUv - prevUv) * uScale;
        // (in screen widths, so a smear is as long across as up)
        vec2 velW = vel * vec2(1.0, uRes.y / uRes.x);
        float len = length(velW);
        if (len > uMaxLen) vel *= uMaxLen / len;
        if (len * uRes.x > 1.0) {
            vec4 acc = base;
            float wsum = 1.0;
            float j = ign(gl_FragCoord.xy);
            for (int i = 0; i < TAPS; i++) {
                float t = (float(i) + j) / float(TAPS) - 0.5;     // centred on the pixel: -0.5 .. 0.5 of the path
                vec2 uv = clamp(vUv + vel * t, vec2(0.001), vec2(0.999));
                // your car doesn't smear into the street behind it
                float k = inCar(worldAt(uv)) ? 0.0 : 1.0;
                acc += texture2D(tScene, uv) * k;
                wsum += k;
            }
            base = acc / wsum;
        }
    }
    if (uPost > 0.5) {
        // (in display space: the target is already tone mapped and sRGB, see _ensureTarget)
        vec3 c = base.rgb * mix(1.0, texture2D(tAo, vUv).r, uAoStrength);
        c += texture2D(tBloom, vUv).rgb * uBloom;
        c = clamp(c, 0.0, 1.0);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = clamp(mix(vec3(l), c, uSat), 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
        vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
        c *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q));
        // (a little noise so the fog and the sky don't band in 8 bits)
        c += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
        base.rgb = c;
    }
    gl_FragColor = base;      // (already display-ready: see _ensureTarget)
}`;

export class SpeedBlur {
    constructor({ samples = 4 } = {}) {
        this.amount = 0;
        this.car = null;              // { mesh, length, width, height }: left sharp
        this.samples = samples;
        this.rt = null;
        this.size = new THREE.Vector2();
        this._prevViewProj = new THREE.Matrix4();
        this._prevCamPos = new THREE.Vector3();
        this._hasPrev = false;
        this.mirror = null;           // water.js WaterMirror: takes the finished picture for the water to reflect
        this.post = null;             // postFx.js: AO, bloom and grading in the same pass (every frame)
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.mat = new THREE.ShaderMaterial({
            vertexShader: VERT,
            fragmentShader: FRAG,
            depthTest: false,
            depthWrite: false,
            uniforms: {
                tScene: { value: null }, tDepth: { value: null },
                uProjInv: { value: new THREE.Matrix4() }, uViewInv: { value: new THREE.Matrix4() }, uPrevViewProj: { value: this._prevViewProj },
                uCarInv: { value: new THREE.Matrix4() }, uCarMin: { value: new THREE.Vector3() }, uCarMax: { value: new THREE.Vector3() },
                uHasCar: { value: 0 }, uScale: { value: 0 }, uMaxLen: { value: BLUR_CONFIG.MAX_LEN }, uRes: { value: new THREE.Vector2(1, 1) },
                uBlur: { value: 0 }, uPost: { value: 0 }, tAo: { value: null }, tBloom: { value: null },
                uAoStrength: { value: POST_CONFIG.AO_STRENGTH }, uBloom: { value: 0 },
                uSat: { value: POST_CONFIG.SATURATION }, uContrast: { value: POST_CONFIG.CONTRAST }, uVignette: { value: POST_CONFIG.VIGNETTE }
            }
        });
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
        this.quad.frustumCulled = false;
        this.quadScene = new THREE.Scene();
        this.quadScene.add(this.quad);
    }

    _ensureTarget(renderer) {
        renderer.getDrawingBufferSize(this.size);
        const w = this.size.x, h = this.size.y;
        if (this.rt && this.rt.width === w && this.rt.height === h) return;
        if (this.rt) { this.rt.setSize(w, h); return; }
        this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples });
        this.rt.depthTexture = new THREE.DepthTexture(w, h);
        // Drawn exactly as on screen (tone mapped, sRGB): three.js r160 only does that for the canvas or an XR target,
        // and the sky shader and the toneMapped: false materials skip it, so mapping afterwards changed their colour.
        // shortcut: borrows the XR flag; if a three.js upgrade changes what it means, recheck the sky's colour here.
        this.rt.isXRRenderTarget = true;
        this.rt.texture.colorSpace = renderer.outputColorSpace;
    }

    /** Remembers this frame's camera for the next frame's motion. */
    _keep(camera) {
        this._prevViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this._prevCamPos.copy(camera.position);
        this._hasPrev = true;
    }

    render(renderer, scene, camera, overlay = null, frameDt = 1 / 60) {
        // a cut or a teleport isn't motion
        const jumped = !this._hasPrev || camera.position.distanceToSquared(this._prevCamPos) > 25;
        const blur = this.amount > 0.005 && !jumped;
        if (blur || this.post) {
            this._ensureTarget(renderer);
            const prevTarget = renderer.getRenderTarget();
            renderer.setRenderTarget(this.rt);
            renderer.render(scene, camera);
            const u = this.mat.uniforms;
            u.uBlur.value = blur ? 1 : 0;
            u.uPost.value = this.post ? 1 : 0;
            let lit = null;           // (photoFx.js: the scene with its rays' light in)
            if (this.post) {
                const fx = this.post.run(renderer, this.rt, camera);
                u.tAo.value = fx.ao;
                u.tBloom.value = fx.bloom;
                u.uBloom.value = fx.bloomStrength;
                lit = fx.scene || null;
            }
            u.tScene.value = lit || this.rt.texture;
            u.tDepth.value = this.rt.depthTexture;
            u.uProjInv.value.copy(camera.projectionMatrixInverse);
            u.uViewInv.value.copy(camera.matrixWorld);
            u.uScale.value = Math.min(1, this.amount) * BLUR_CONFIG.SHUTTER / Math.max(1 / 240, Math.min(0.1, frameDt));
            u.uRes.value.copy(this.size);
            const c = this.car;
            u.uHasCar.value = c && c.mesh ? 1 : 0;
            if (c && c.mesh) {
                c.mesh.updateMatrixWorld();
                u.uCarInv.value.copy(c.mesh.matrixWorld).invert();
                u.uCarMin.value.set(-c.width / 2 - 0.15, -0.3, -c.length / 2 - 0.15);
                u.uCarMax.value.set(c.width / 2 + 0.15, c.height + 0.3, c.length / 2 + 0.15);
            }
            renderer.setRenderTarget(prevTarget);
            renderer.render(this.quadScene, this.camera);
            if (this.mirror) this.mirror.grab(renderer, u.tScene.value, this.rt.depthTexture, camera, this.rt.width, this.rt.height);
        } else {
            renderer.render(scene, camera);
        }
        this._keep(camera);
        if (overlay) {
            // the hands / gun stay sharp on top
            const autoClear = renderer.autoClear;
            renderer.autoClear = false;
            renderer.clearDepth();
            renderer.render(overlay.scene, overlay.camera);
            renderer.autoClear = autoClear;
        }
    }
}
