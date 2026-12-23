/**
 * Screen-space ambient occlusion and bloom for the High setting (speedBlur.js composites them, with a little grading).
 *
 *   const post = new PostFx();
 *   speedBlur.post = post;                     // speedBlur then always draws through its target and calls:
 *   post.run(renderer, sceneRT, camera, fog)   // -> { ao: texture, bloom: texture }
 *
 * Both work on what the scene drew into speedBlur's target: its depth (AO) and its display-ready colour (bloom).
 *  - AO: at half resolution, 12 samples on a spiral round each pixel in view space (the Alchemy / SAO estimator: how much
 *    of what's near the point lies above its surface), the normal rebuilt from the depth; then a depth-aware blur. Its
 *    radius shrinks close to the eye (a car's dashboard isn't darkened like a house's eaves) and it fades out by `FADE_TO`.
 *  - Bloom: what's brighter than a threshold (lower at night, so lit windows, lamps and signs glow), down a chain of
 *    half-size images and back up (the dual-filter blur), at half resolution and below.
 */
import * as THREE from 'three';

export const POST_CONFIG = {
    AO_RADIUS: 1.4,         // m: how far round a point AO looks (less near the eye: 0.35 x the distance)
    AO_STRENGTH: 0.55,      // 0..1: how dark full occlusion gets (it darkens sunlit surfaces too, so not all the way)
    AO_SAMPLES: 12,
    FADE_FROM: 70,          // m: AO fades out between these distances (a 1.4 m radius is a pixel or two by then)
    FADE_TO: 190,
    BLOOM_LEVELS: 5,
    BLOOM_DAY: { threshold: 0.9, strength: 0.16 },      // by day only the sun, glints and the brightest whites
    BLOOM_NIGHT: { threshold: 0.5, strength: 0.42 },    // at night every light
    SATURATION: 1.07,
    CONTRAST: 0.13,         // 0..1: S-curve amount
    VIGNETTE: 0.2
};

const VERT = /* glsl */`
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const AO_FRAG = /* glsl */`
uniform sampler2D tDepth;
uniform mat4 uProj;
uniform mat4 uProjInv;
uniform vec2 uTexel;          // one full-resolution pixel, in uv
uniform float uRadius;
uniform float uFadeFrom;
uniform float uFadeTo;
varying vec2 vUv;
const int SAMPLES = ${POST_CONFIG.AO_SAMPLES};
const float TURNS = 7.0;

vec3 viewPos(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void main() {
    float d = texture2D(tDepth, vUv).x;
    if (d >= 0.99999) { gl_FragColor = vec4(1.0, 1e4, 0.0, 1.0); return; }      // the sky
    vec3 P = viewPos(vUv);
    float dist = -P.z;
    float fade = 1.0 - smoothstep(uFadeFrom, uFadeTo, dist);
    if (fade <= 0.0) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
    // the normal from the neighbours on whichever side is nearer in depth (no seams along silhouettes)
    vec3 pr = viewPos(vUv + vec2(uTexel.x, 0.0)), pl = viewPos(vUv - vec2(uTexel.x, 0.0));
    vec3 pu = viewPos(vUv + vec2(0.0, uTexel.y)), pd = viewPos(vUv - vec2(0.0, uTexel.y));
    vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl;
    vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
    vec3 N = normalize(cross(dx, dy));

    float R = min(uRadius, 0.35 * dist);
    float R2 = R * R;
    // the radius on screen (in uv, vertically), at most a tenth of the screen
    float ssR = min(0.5 * uProj[1][1] * R / dist, 0.1);
    if (ssR < uTexel.y * 1.5) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
    float aspect = uTexel.y / uTexel.x;
    float spin = ign(gl_FragCoord.xy) * 6.2831853;
    float sum = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
        float a = (float(i) + 0.5) / float(SAMPLES);
        float ang = a * TURNS * 6.2831853 + spin;
        vec2 off = vec2(cos(ang) / aspect, sin(ang)) * (a * ssR);
        vec3 v = viewPos(vUv + off) - P;
        float vv = dot(v, v);
        float vn = dot(v, N);
        float f = max(R2 - vv, 0.0) / R2;
        sum += f * f * max(vn - 0.015 * dist, 0.0) / (vv + 0.01 * R2);
    }
    float ao = max(0.0, 1.0 - sum * (2.2 / float(SAMPLES)));
    gl_FragColor = vec4(mix(1.0, ao, fade), dist, 0.0, 1.0);
}`;

// Depth-aware blur of the AO, one direction per pass (r = AO, g = view distance)
const AO_BLUR_FRAG = /* glsl */`
uniform sampler2D tAo;
uniform vec2 uDir;            // one half-resolution pixel along the blur
varying vec2 vUv;
void main() {
    vec4 c = texture2D(tAo, vUv);
    float z = c.g;
    float sum = c.r, wsum = 1.0;
    // (a tap either side per step, no continue: ANGLE's HLSL won't unroll a loop
    // with one, and then warns X3595 about texture2D's gradients inside it)
    for (int i = 1; i <= 3; i++) {
        float fi = float(i);
        float g = exp(-fi * fi * 0.12);
        float tol = 0.06 * z + 0.05;
        vec4 s = texture2D(tAo, vUv + uDir * fi);
        float w = g * (1.0 - smoothstep(0.0, tol, abs(s.g - z)));
        sum += s.r * w;
        wsum += w;
        s = texture2D(tAo, vUv - uDir * fi);
        w = g * (1.0 - smoothstep(0.0, tol, abs(s.g - z)));
        sum += s.r * w;
        wsum += w;
    }
    gl_FragColor = vec4(sum / wsum, z, 0.0, 1.0);
}`;

// First bloom step: what's over the threshold (soft knee), at half size
const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;          // a source pixel
uniform float uThreshold;
varying vec2 vUv;
vec3 pick(vec3 c) {
    // (a NaN / infinite pixel would be spread over the whole screen by the chain below)
    if (!(c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0 && c.r < 1e4 && c.g < 1e4 && c.b < 1e4)) return vec3(0.0);
    float b = max(c.r, max(c.g, c.b));
    float knee = 0.12;
    float soft = clamp(b - uThreshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    return c * max(soft, b - uThreshold) / max(b, 1e-4);
}
void main() {
    vec2 o = uTexel;
    vec3 c = pick(texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb) + pick(texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb)
           + pick(texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb) + pick(texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb);
    gl_FragColor = vec4(min(c * 0.25, vec3(8.0)), 1.0);
}`;

const DOWN_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
    vec2 o = uTexel;
    vec3 c = texture2D(tSrc, vUv).rgb * 4.0
        + texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb
        + texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const UP_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
    vec2 o = uTexel;
    vec3 c = texture2D(tSrc, vUv + vec2(-o.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(o.x * 2.0, 0.0)).rgb
        + texture2D(tSrc, vUv + vec2(0.0, -o.y * 2.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, o.y * 2.0)).rgb
        + (texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb
        + texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb) * 2.0;
    gl_FragColor = vec4(c / 12.0, 1.0);
}`;

const pass = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra
});

export class PostFx {
    constructor() {
        this.enabled = { ao: true, bloom: true };
        this.night = 0;            // 0 day .. 1 night (game.html: dayNight.darkness)
        this.size = new THREE.Vector2();
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
        this.quad.frustumCulled = false;
        this.scene = new THREE.Scene();
        this.scene.add(this.quad);
        const C = POST_CONFIG;
        this.aoMat = pass(AO_FRAG, {
            tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() },
            uTexel: { value: new THREE.Vector2() }, uRadius: { value: C.AO_RADIUS },
            uFadeFrom: { value: C.FADE_FROM }, uFadeTo: { value: C.FADE_TO }
        });
        this.aoBlurMat = pass(AO_BLUR_FRAG, { tAo: { value: null }, uDir: { value: new THREE.Vector2() } });
        this.brightMat = pass(BRIGHT_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 } });
        this.downMat = pass(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
        this.upMat = pass(UP_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
            { blending: THREE.AdditiveBlending, transparent: true });
        this.ao = null;          // [a, b] half-size targets (r = AO, g = distance)
        this.bloom = [];         // the chain, half size and down
        this.bloomStrength = 0;
        this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        this.white.needsUpdate = true;
        this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
        this.black.needsUpdate = true;
    }

    _ensure(w, h) {
        if (this.ao && this.size.x === w && this.size.y === h) return;
        this.size.set(w, h);
        const hw = Math.max(1, Math.floor(w / 2)), hh = Math.max(1, Math.floor(h / 2));
        const opts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
        if (!this.ao) {
            this.ao = [new THREE.WebGLRenderTarget(hw, hh, opts), new THREE.WebGLRenderTarget(hw, hh, opts)];
            for (let i = 0; i < POST_CONFIG.BLOOM_LEVELS; i++) this.bloom.push(new THREE.WebGLRenderTarget(1, 1, opts));
        }
        for (const t of this.ao) t.setSize(hw, hh);
        this.bloom.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    }

    _draw(renderer, mat, target, clear = true) {
        this.quad.material = mat;
        renderer.setRenderTarget(target);
        if (clear) renderer.clear(true, false, false);
        renderer.render(this.scene, this.camera);
    }

    /**
     * Runs the passes on what was drawn into `rt` (its colour and depth texture). Leaves the render target as it found it.
     * @returns {{ ao: THREE.Texture, bloom: THREE.Texture, bloomStrength: number }}
     */
    run(renderer, rt, camera) {
        this._ensure(rt.width, rt.height);
        const prev = renderer.getRenderTarget();
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;
        const out = { ao: this.white, bloom: this.black, bloomStrength: 0 };
        if (this.enabled.ao && rt.depthTexture) {
            const u = this.aoMat.uniforms;
            u.tDepth.value = rt.depthTexture;
            u.uProj.value.copy(camera.projectionMatrix);
            u.uProjInv.value.copy(camera.projectionMatrixInverse);
            u.uTexel.value.set(1 / rt.width, 1 / rt.height);
            this._draw(renderer, this.aoMat, this.ao[0]);
            const b = this.aoBlurMat.uniforms;
            b.tAo.value = this.ao[0].texture;
            b.uDir.value.set(1 / this.ao[0].width, 0);
            this._draw(renderer, this.aoBlurMat, this.ao[1]);
            b.tAo.value = this.ao[1].texture;
            b.uDir.value.set(0, 1 / this.ao[0].height);
            this._draw(renderer, this.aoBlurMat, this.ao[0]);
            out.ao = this.ao[0].texture;
        }
        if (this.enabled.bloom) {
            const D = POST_CONFIG.BLOOM_DAY, N = POST_CONFIG.BLOOM_NIGHT, k = THREE.MathUtils.clamp(this.night, 0, 1);
            const bu = this.brightMat.uniforms;
            bu.tSrc.value = rt.texture;
            bu.uTexel.value.set(0.5 / rt.width, 0.5 / rt.height);
            bu.uThreshold.value = THREE.MathUtils.lerp(D.threshold, N.threshold, k);
            this._draw(renderer, this.brightMat, this.bloom[0]);
            for (let i = 1; i < this.bloom.length; i++) {
                const src = this.bloom[i - 1];
                this.downMat.uniforms.tSrc.value = src.texture;
                this.downMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
                this._draw(renderer, this.downMat, this.bloom[i]);
            }
            // back up: each level adds the blurred smaller one on top of itself
            for (let i = this.bloom.length - 1; i > 0; i--) {
                const src = this.bloom[i];
                this.upMat.uniforms.tSrc.value = src.texture;
                this.upMat.uniforms.uTexel.value.set(0.5 / src.width, 0.5 / src.height);
                this._draw(renderer, this.upMat, this.bloom[i - 1], false);
            }
            out.bloom = this.bloom[0].texture;
            out.bloomStrength = THREE.MathUtils.lerp(D.strength, N.strength, k) / this.bloom.length;
        }
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(prev);
        return out;
    }

    /** Compiles every pass's shader (call once during loading). */
    compile(renderer) {
        for (const m of [this.aoMat, this.aoBlurMat, this.brightMat, this.downMat, this.upMat]) {
            this.quad.material = m;
            renderer.compile(this.scene, this.camera);
        }
    }
}
