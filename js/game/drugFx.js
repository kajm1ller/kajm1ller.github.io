/**
 * js/game/drugFx.js
 *
 * What drugs do to the picture, plus the smoke you breathe out.
 *
 * DrugPostFX: while anything is in the player's system the world is rendered into an HDR target and
 * run through one full-screen shader driven by DrugEffects' state (drugs.js): colour (saturation,
 * contrast, brightness, tint, hue cycling), blur, waves and breathing, chromatic aberration,
 * double vision, trails (feedback from the previous frame), a kaleidoscope, tunnel vision, a white
 * flash, blacking out, a paranoid shadow figure at the edge of the screen and film grain. A final
 * pass applies the renderer's tone mapping and output colour space, so the picture matches the
 * normal path. With nothing in your system the scene renders straight to the screen as before.
 *
 * SmokePuffs: soft sprites in the world for exhaled smoke and vapour.
 */

import * as THREE from 'three';

import { DmtHyperspace } from './dmtHyperspace.js';

const VERT = /* glsl */`
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FX_FRAG = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tPrev;
uniform vec2 uRes;
uniform float uTime;
uniform float uHasPrev;
uniform float uHue, uSat, uContrast, uBright, uTintAmt;
uniform vec3 uTint;
uniform float uVignette, uBlur, uWave, uBreathe, uChroma, uGhost, uTrail, uKaleido, uFlash, uDark, uGrain;
uniform float uFigureX, uFigureA;
uniform float uDrift, uPattern, uEdges, uSnow, uGlow, uTakeover;
uniform float uTracer;
varying vec2 vUv;

vec3 tex(vec2 uv) { return texture2D(tScene, clamp(uv, 0.001, 0.999)).rgb; }

// ---- Psilocybin ----
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
    return vnoise(p) * 0.55 + vnoise(p * 2.03 + 7.1) * 0.3 + vnoise(p * 4.1 + 3.7) * 0.15;
}
// Cosine palette: the saturated rainbow the patterns come in
vec3 palette(float t) {
    return 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + t));
}
// Filigree: a folded fractal (each fold mirrors and inverts the plane), lines where the orbit
// passes the unit circle. Lattices, paisley, the "carpet" people describe.
float filigree(vec2 z, float t) {
    float acc = 0.0;
    vec2 c = vec2(0.78 + 0.06 * sin(t * 0.21), 0.62 + 0.05 * cos(t * 0.17));
    for (int i = 0; i < 6; i++) {
        z = abs(z) / max(dot(z, z), 0.02) - c;
        acc += exp(-abs(length(z) - 0.9) * 7.0);
    }
    return acc / 6.0;
}
// n-fold mirror symmetry about the centre
vec2 mandalaFold(vec2 c, float n) {
    float seg = 6.28318 / n;
    float a = mod(atan(c.y, c.x), seg);
    a = abs(a - seg * 0.5);
    return vec2(cos(a), sin(a)) * length(c);
}

// ---- DMT: the come-up here; hyperspace itself is dmtHyperspace.js's picture (tDmt) ----
uniform float uDmt, uDmtBreak, uDmtSmear, uDmtFlash;
uniform sampler2D tDmt;
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
mat2 rot(float a) { float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
// (squared: sharp neon lines on black, not a haze)
float glowLine(float d, float w) { float g = w / (abs(d) + w); return g * g; }
vec3 sampleScene(vec2 uv) {
    vec3 c = tex(uv);
    if (uBlur > 0.001) {
        // Four taps on the diagonals (bilinear filtering spreads each over a 2x2 block)
        vec2 px = uBlur * 2.2 / uRes;
        vec3 b = tex(uv + px) + tex(uv - px) + tex(uv + vec2(px.x, -px.y)) + tex(uv + vec2(-px.x, px.y));
        c = c * 0.36 + b * 0.16;
    }
    return c;
}

vec3 hueRotate(vec3 c, float a) {
    const vec3 k = vec3(0.57735);
    float ca = cos(a);
    return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
    vec2 uv = vUv;
    float aspect = uRes.x / uRes.y;

    // Kaleidoscope: mirrored wedges spinning slowly, strongest away from the centre
    if (uKaleido > 0.001) {
        vec2 c = (uv - 0.5) * vec2(aspect, 1.0);
        float r = length(c);
        float seg = 6.28318 / 8.0;
        float a = mod(atan(c.y, c.x) + uTime * 0.05, seg);
        a = abs(a - seg * 0.5);
        vec2 k = vec2(cos(a), sin(a)) * r;
        k.x /= aspect;
        uv = mix(uv, k + 0.5, min(1.0, uKaleido) * smoothstep(0.05, 0.45, r));
    }
    // The world breathing in and out, and rippling
    uv = 0.5 + (uv - 0.5) * (1.0 - uBreathe * 0.035 * sin(uTime * 1.3));
    uv += uWave * 0.011 * vec2(sin(uv.y * 17.0 + uTime * 1.7), cos(uv.x * 13.0 + uTime * 1.25));
    // Surfaces crawling and flowing: a slow warp that drifts, each patch breathing in its own time
    vec2 sp = uv * vec2(aspect, 1.0);
    if (uDrift > 0.001) {
        vec2 p = sp * 3.0;
        vec2 q = vec2(fbm(p + vec2(0.0, uTime * 0.13)), fbm(p + vec2(5.2, 1.3) - uTime * 0.11));
        float br = 0.5 + 0.5 * sin(uTime * 1.05 + fbm(p * 0.45) * 7.0);
        uv += (q - 0.5) * uDrift * 0.016 * (0.5 + br);
    }

    vec3 col;
    if (uChroma > 0.001) {
        vec2 d = (uv - 0.5) * uChroma * 0.014;
        col = vec3(tex(uv + d).r, sampleScene(uv).g, tex(uv - d).b);
    } else {
        col = sampleScene(uv);
    }
    // DMT coming up: everything rushing in towards the middle, washing out pale and bright
    if (uDmtSmear > 0.001) {
        vec3 acc = col;
        for (int i = 1; i < 8; i++) acc += tex(0.5 + (uv - 0.5) * (1.0 - float(i) * 0.03 * uDmtSmear));
        col = acc / 8.0;
        float lw0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col, vec3(1.0, 0.85, 1.0) * (lw0 * 1.1 + 0.06), 0.3 * uDmtSmear);
    }
    // Double vision drifting apart and back
    if (uGhost > 0.001) {
        vec2 off = vec2(0.022 + 0.012 * sin(uTime * 0.7), 0.005 * sin(uTime * 0.9)) * uGhost;
        col = mix(col, tex(uv + off), 0.42 * min(1.0, uGhost));
    }

    // Haloes round lights and bright things; rainbow fringes along edges
    float detail = 0.0;
    if (uGlow > 0.001 || uEdges > 0.001 || uPattern > 0.001 || uDmtBreak > 0.001) {
        vec2 px = 1.5 / uRes;
        vec3 n = tex(uv + vec2(0.0, px.y)), s = tex(uv - vec2(0.0, px.y)), e = tex(uv + vec2(px.x, 0.0)), w = tex(uv - vec2(px.x, 0.0));
        vec3 lw = vec3(0.2126, 0.7152, 0.0722);
        vec2 grad = vec2(dot(e - w, lw), dot(n - s, lw));
        float lc = max(dot(col, lw), 0.05);
        detail = clamp(length(grad) / lc, 0.0, 2.0);
        if (uEdges > 0.001) {
            float ang = atan(grad.y, grad.x);
            col += palette(ang * 0.16 + uTime * 0.12 + sp.x * 0.6) * smoothstep(0.08, 0.6, detail) * uEdges * lc * 1.4;
        }
        if (uGlow > 0.001) {
            vec3 g = vec3(0.0);
            float r = 0.012 + 0.01 * uGlow;
            for (int i = 0; i < 8; i++) {
                float a = float(i) * 0.785398 + uTime * 0.2;
                g += max(tex(uv + vec2(cos(a), sin(a) * aspect) * r) - 0.75, 0.0);
            }
            col += g * 0.12 * uGlow;
        }
    }

    // Grading (linear HDR, before tone mapping)
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = max(mix(vec3(l), col, 1.0 + uSat), 0.0);
    col = max((col - 0.18) * (1.0 + uContrast) + 0.18, 0.0);
    col *= 1.0 + uBright * 3.0;
    col = mix(col, col * uTint * 1.15, uTintAmt);
    if (abs(uHue) > 0.0001) col = max(hueRotate(col, uHue), 0.0);

    // DMT coming up (and the afterglow): purple, red and blue specks creeping into everything,
    // thickest on textured things (grass, leaves), each one holding for a moment
    if (uDmtBreak > 0.001) {
        vec2 cell = floor(vUv * uRes / 3.0);
        float hs = hash21(cell + floor(uTime * 3.0 + hash21(cell * 0.13) * 3.0) * 0.37);
        float pr = uDmtBreak * uDmtBreak * (0.08 + 0.92 * smoothstep(0.05, 0.4, detail)) * 0.4;
        if (hs < pr) {
            float h2 = hash21(cell * 1.7 + 3.1);
            vec3 sc = h2 < 0.4 ? vec3(0.55, 0.15, 0.9) : h2 < 0.7 ? vec3(0.9, 0.15, 0.3) : vec3(0.2, 0.35, 1.0);
            col = mix(col, sc * (0.25 + 1.3 * l), 0.85);
        }
    }

    // Geometry growing over surfaces: patches of coloured filigree that crawl with the drift, thickest
    // on textured things (grass, brick, bark), riding the light already there
    if (uPattern > 0.001) {
        vec2 pp = (uv - 0.5) * vec2(aspect, 1.0) * (2.2 + 0.3 * sin(uTime * 0.31));
        float f = filigree(pp + vec2(sin(uTime * 0.05), cos(uTime * 0.04)) * 0.6, uTime);
        float pm = smoothstep(0.3, 0.65, fbm(sp * 1.6 + vec2(uTime * 0.03, -uTime * 0.025)) + uPattern * 0.4);
        float m = clamp(uPattern * 1.3 * pm * (0.65 + 0.35 * smoothstep(0.03, 0.4, detail)), 0.0, 1.0);
        float lum = max(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.02);
        vec3 pc = palette(f * 1.7 + uTime * 0.04 + length(pp) * 0.2);
        col = mix(col, lum * (0.35 + 2.6 * f) * pc * 1.7, m * smoothstep(0.02, 0.22, f));
    }

    // Too much: the patterns are all there is. An endless mandala falling inwards, breathing,
    // the world only a faint shape through it
    if (uTakeover > 0.001) {
        vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
        float r = length(c) + 1e-4;
        float breath = 1.0 + 0.06 * sin(uTime * 0.9);
        vec2 lp = vec2(log(r * breath) - uTime * 0.22, atan(c.y, c.x));
        vec2 fold = mandalaFold(vec2(cos(lp.y), sin(lp.y)) * exp(fract(lp.x) * 1.0), 12.0);
        float f1 = filigree(fold * 1.4 + vec2(0.1 * sin(uTime * 0.2), 0.0), uTime);
        float f2 = filigree(mandalaFold(c * (3.0 + sin(uTime * 0.13)), 8.0) * 1.2, uTime * 1.3 + 4.0);
        float lw = max(dot(tex(vUv), vec3(0.2126, 0.7152, 0.0722)), 0.0);
        vec3 m = palette(f1 * 2.0 + lp.x * 0.15 + uTime * 0.05) * (0.25 + 2.2 * f1)
               + palette(f2 * 1.5 + 0.5 + uTime * 0.07) * f2 * 1.2;
        m *= 0.55 + 0.9 * smoothstep(0.0, 1.2, lw) + 0.25 * sin(r * 18.0 - uTime * 3.0);
        col = mix(col, m, clamp(uTakeover, 0.0, 1.0) * 0.96);
    }

    // DMT: through the burst into hyperspace; nothing of the world is left
    if (uDmt > 0.001) col = mix(col, texture2D(tDmt, vUv).rgb, clamp(uDmt, 0.0, 1.0));
    // the burst: rings of every colour tearing outwards, white at the heart
    if (uDmtFlash > 0.001) {
        float fr = length((vUv - 0.5) * vec2(aspect, 1.0));
        vec3 fl = palette(fr * 2.5 - uTime * 2.2) * 2.6 * (0.6 + 0.4 * sin(fr * 60.0 - uTime * 30.0)) + 4.0 * exp(-fr * (6.0 - 5.0 * uDmtFlash));
        col = mix(col, fl, clamp(uDmtFlash, 0.0, 1.0) * 0.92);
    }

    // Trails: what you just saw lingers
    if (uHasPrev > 0.5 && uTrail > 0.001) col = mix(col, texture2D(tPrev, vUv).rgb, min(0.88, uTrail * 0.85));
    // Tracers: afterimages of whatever moved, their colour slipping round the wheel as they fade
    // (only where the old frame differs, so a still view keeps its colours)
    if (uHasPrev > 0.5 && uTracer > 0.001) {
        vec3 p = texture2D(tPrev, vUv).rgb;
        float moved = smoothstep(0.02, 0.25, length(p - col));
        p = mix(p, max(hueRotate(p, 0.35 + 0.25 * sin(uTime * 0.6)), 0.0), moved * 0.8);
        col = mix(col, p, uTracer);
    }

    // A shadowy figure at the edge of your eye
    if (uFigureA > 0.001) {
        vec2 p = (vUv - vec2(uFigureX, 0.0)) * vec2(aspect, 1.0);
        float head = smoothstep(0.045, 0.03, length(p - vec2(0.0, 0.64)));
        float body = smoothstep(1.0, 0.75, length((p - vec2(0.0, 0.38)) / vec2(0.075, 0.22)));
        col *= 1.0 - uFigureA * max(head, body) * 0.92;
    }

    col = mix(col, vec3(4.0), uFlash * 0.85);
    vec2 vc = (vUv - 0.5) * vec2(aspect, 1.0);
    float vig = smoothstep(0.95, 0.2, length(vc));
    col *= mix(1.0, vig, min(1.0, uVignette));
    if (uGrain > 0.001) col *= 1.0 + (hash(vUv * uRes + fract(uTime) * 100.0) - 0.5) * uGrain * 0.35;
    // Visual snow: a fine coloured fizz over everything
    if (uSnow > 0.001) {
        vec2 q = vUv * uRes + fract(uTime * 7.0) * 311.0;
        col += (vec3(hash(q), hash(q + 17.3), hash(q + 41.9)) - 0.5) * uSnow * 0.09 * (0.15 + dot(col, vec3(0.33)));
    }
    col *= 1.0 - uDark;
    gl_FragColor = vec4(col, 1.0);
}`;

const BLIT_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
    gl_FragColor = texture2D(tDiffuse, vUv);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;

export class DrugPostFX {
    /** @param {{ samples?: number }} [opts] MSAA samples for the scene target (0 on low-spec devices) */
    constructor(opts = {}) {
        this.samples = Math.min(2, opts.samples ?? 2);   // blurred and graded anyway: 2x is plenty
        this.maxPixels = opts.maxPixels ?? 1.5e6;        // the effect renders at most this many pixels, then is scaled up
        this.size = new THREE.Vector2();
        this.sceneRT = null;
        this.out = [null, null];
        this.cur = 0;
        this.hasPrev = false;
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
        this.quad.frustumCulled = false;
        this.quadScene = new THREE.Scene();
        this.quadScene.add(this.quad);
        this.fx = new THREE.ShaderMaterial({
            vertexShader: VERT,
            fragmentShader: FX_FRAG,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
            uniforms: {
                tScene: { value: null }, tPrev: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
                uHasPrev: { value: 0 }, uHue: { value: 0 }, uSat: { value: 0 }, uContrast: { value: 0 }, uBright: { value: 0 },
                uTintAmt: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uVignette: { value: 0 }, uBlur: { value: 0 },
                uWave: { value: 0 }, uBreathe: { value: 0 }, uChroma: { value: 0 }, uGhost: { value: 0 }, uTrail: { value: 0 },
                uKaleido: { value: 0 }, uFlash: { value: 0 }, uDark: { value: 0 }, uGrain: { value: 0 },
                uFigureX: { value: 0 }, uFigureA: { value: 0 },
                uDrift: { value: 0 }, uPattern: { value: 0 }, uEdges: { value: 0 }, uSnow: { value: 0 }, uGlow: { value: 0 }, uTakeover: { value: 0 },
                uDmt: { value: 0 }, tDmt: { value: null }, uDmtBreak: { value: 0 }, uDmtSmear: { value: 0 }, uDmtFlash: { value: 0 },
                uTracer: { value: 0 }
            }
        });
        this._lastTime = null;
        this.hyper = new DmtHyperspace({ maxPixels: opts.dmtPixels });   // DMT's hyperspace, its own passes
        this.blit = new THREE.ShaderMaterial({
            vertexShader: VERT,
            fragmentShader: BLIT_FRAG,
            depthTest: false,
            depthWrite: false,
            uniforms: { tDiffuse: { value: null } }
        });
    }

    _ensureTargets(renderer) {
        renderer.getDrawingBufferSize(this.size);
        const k = Math.min(1, Math.sqrt(this.maxPixels / Math.max(1, this.size.x * this.size.y)));
        this.size.set(Math.max(1, Math.round(this.size.x * k)), Math.max(1, Math.round(this.size.y * k)));
        const w = this.size.x, h = this.size.y;
        if (this.sceneRT && this.sceneRT.width === w && this.sceneRT.height === h) return;
        const opts = { type: THREE.HalfFloatType, depthBuffer: true };
        if (this.sceneRT) {
            this.sceneRT.setSize(w, h);
            for (const rt of this.out) rt.setSize(w, h);
        } else {
            this.sceneRT = new THREE.WebGLRenderTarget(w, h, Object.assign({ samples: this.samples }, opts));
            this.out = [new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }),
                new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false })];
        }
        this.hasPrev = false;
    }

    /**
     * Gets everything the effects need ready before the first dose: the targets, the two shaders and
     * the scene's materials as they compile when drawn into an off-screen target (their programs
     * differ from the on-screen ones, so the first dose would otherwise freeze the game for a while).
     */
    warm(renderer, scene, camera) {
        this._ensureTargets(renderer);
        const prev = renderer.getRenderTarget();
        try {
            renderer.setRenderTarget(this.sceneRT);
            if (typeof renderer.compile === 'function') renderer.compile(scene, camera);
            this.quad.material = this.fx;
            renderer.setRenderTarget(this.out[0]);
            renderer.render(this.quadScene, this.camera);
            this.quad.material = this.blit;
            this.blit.uniforms.tDiffuse.value = this.out[0].texture;
            renderer.setRenderTarget(prev);
            renderer.render(this.quadScene, this.camera);
        } finally {
            renderer.setRenderTarget(prev);
        }
        this.hasPrev = false;
    }

    /**
     * warm() without blocking the page: the programs compile on the driver's threads while the game runs
     * (compileAsync reads the current render target when it creates them, so it's set around the call).
     */
    async warmAsync(renderer, scene, camera) {
        if (typeof renderer.compileAsync !== 'function') return this.warm(renderer, scene, camera);
        this._ensureTargets(renderer);
        const at = (target, s, c) => {
            const prev = renderer.getRenderTarget();
            renderer.setRenderTarget(target);
            try { return renderer.compileAsync(s, c); } finally { renderer.setRenderTarget(prev); }
        };
        await at(this.sceneRT, scene, camera);
        this.quad.material = this.fx;
        await at(this.out[0], this.quadScene, this.camera);
        this.quad.material = this.blit;
        await at(null, this.quadScene, this.camera);
        await this.hyper.compileAsync(renderer, this.size.x, this.size.y);
        this.hasPrev = false;
    }

    /**
     * Compiles another scene's materials as they're drawn into the effects' target (the viewmodel scene: the hands and
     * what they hold are drawn there too while something's in your system, and otherwise compiled the moment it kicks in).
     */
    compileOverlayAsync(renderer, scene, camera) {
        if (typeof renderer.compileAsync !== 'function') return Promise.resolve();
        this._ensureTargets(renderer);
        const prev = renderer.getRenderTarget();
        renderer.setRenderTarget(this.sceneRT);
        try { return renderer.compileAsync(scene, camera); } finally { renderer.setRenderTarget(prev); }
    }

    /**
     * Renders the scene to the screen, through the drug effects when `state.active`.
     * @param {THREE.WebGLRenderer} renderer
     * @param {Object} state DrugEffects.state
     * @param {{ scene, camera }} [overlay] drawn over the scene before the effects (the
     *   first-person hands and gun), so they blur, warp and change colour with the world
     */
    render(renderer, scene, camera, state, time, overlay = null) {
        const drawOverlay = () => {
            if (!overlay) return;
            const autoClear = renderer.autoClear;
            renderer.autoClear = false;
            renderer.clearDepth();
            renderer.render(overlay.scene, overlay.camera);
            renderer.autoClear = autoClear;
        };
        if (!state || !state.active) {
            this.hasPrev = false;
            renderer.render(scene, camera);
            drawOverlay();
            return;
        }
        this._ensureTargets(renderer);
        const prevTarget = renderer.getRenderTarget();
        // (broken through on DMT nothing of the world shows: it isn't drawn)
        if (!(state.dmt >= 0.999)) {
            renderer.setRenderTarget(this.sceneRT);
            renderer.render(scene, camera);
            drawOverlay();
        }

        const u = this.fx.uniforms;
        const out = this.out[this.cur], prev = this.out[1 - this.cur];
        u.tScene.value = this.sceneRT.texture;
        u.tPrev.value = prev.texture;
        u.uHasPrev.value = this.hasPrev ? 1 : 0;
        u.uRes.value.set(this.size.x, this.size.y);
        u.uTime.value = time;
        u.uHue.value = Math.min(1, state.hueCycle) * (state.hue % (Math.PI * 2));
        u.uSat.value = state.sat;
        u.uContrast.value = state.contrast;
        u.uBright.value = state.bright;
        u.uTintAmt.value = state.tintAmt;
        u.uTint.value.set(state.tint[0], state.tint[1], state.tint[2]);
        u.uVignette.value = state.vignette;
        u.uBlur.value = state.blur;
        u.uWave.value = state.wave;
        u.uBreathe.value = state.breathe;
        u.uChroma.value = state.chroma;
        u.uGhost.value = state.ghost;
        u.uTrail.value = state.trail;
        // Tracer fade time (s) -> how much of the last frame to keep this frame, the same at any frame rate
        const frameDt = this._lastTime === null ? 1 / 60 : Math.max(1 / 240, Math.min(0.1, time - this._lastTime));
        this._lastTime = time;
        u.uTracer.value = state.tracer > 0.001 ? Math.min(0.94, Math.exp(-frameDt / state.tracer)) : 0;
        u.uKaleido.value = state.kaleido;
        u.uFlash.value = state.flash;
        u.uDark.value = state.dark;
        u.uGrain.value = state.grain;
        u.uFigureX.value = state.figureX;
        u.uFigureA.value = state.figureA;
        u.uDrift.value = state.drift || 0;
        u.uPattern.value = state.pattern || 0;
        u.uEdges.value = state.edges || 0;
        u.uSnow.value = state.snow || 0;
        u.uGlow.value = state.glow || 0;
        u.uTakeover.value = Math.min(1, state.takeover || 0);
        u.uDmt.value = Math.min(1, state.dmt || 0);
        u.uDmtBreak.value = Math.min(1.2, state.dmtBreak || 0);
        u.uDmtSmear.value = Math.min(1, state.dmtSmear || 0);
        u.uDmtFlash.value = Math.min(1, state.dmtFlash || 0);
        if (state.dmt > 0.001) u.tDmt.value = this.hyper.render(renderer, state.dmtT || 0, this.size.x, this.size.y);
        else if (this.hyper.hasPrev) this.hyper.reset();
        this.quad.material = this.fx;
        renderer.setRenderTarget(out);
        renderer.render(this.quadScene, this.camera);

        this.blit.uniforms.tDiffuse.value = out.texture;
        this.quad.material = this.blit;
        renderer.setRenderTarget(prevTarget);
        renderer.render(this.quadScene, this.camera);

        this.cur = 1 - this.cur;
        this.hasPrev = true;
    }

    dispose() {
        if (this.sceneRT) this.sceneRT.dispose();
        for (const rt of this.out) if (rt) rt.dispose();
        this.fx.dispose();
        this.blit.dispose();
        this.hyper.dispose();
    }
}

// ================================================================================================
// Exhaled smoke / vapour
// ================================================================================================
let _smokeTex = null;
function smokeTexture() {
    if (_smokeTex || typeof document === 'undefined') return _smokeTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)');
    grd.addColorStop(0.45, 'rgba(255,255,255,0.45)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    _smokeTex = new THREE.CanvasTexture(c);
    _smokeTex.colorSpace = THREE.SRGBColorSpace;
    return _smokeTex;
}

export class SmokePuffs {
    constructor(scene, max = 90) {
        this.scene = scene;
        this.max = max;
        this.puffs = [];
        this.light = 1;
        this._free = [];        // sprites waiting to be used again (no new material / sprite per puff)
        if (typeof document !== 'undefined') {
            // (never seen; there so the scene's load-time compile and texture upload cover the smoke)
            const keep = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTexture(), color: 0xe8eaed, transparent: true, opacity: 0, depthWrite: false }));
            keep.scale.setScalar(0.001);
            keep.position.set(0, -500, 0);
            keep.renderOrder = 5;
            scene.add(keep);
        }
    }

    _drop(p) {
        p.sprite.visible = false;
        this._free.push(p.sprite);
    }

    /**
     * Breathes out `count` puffs from `origin` along `dir`.
     * @param {{ size?: number, color?: number, speed?: number, opacity?: number }} [o]
     */
    spawn(origin, dir, count = 10, o = {}) {
        const tex = smokeTexture();
        for (let i = 0; i < count; i++) {
            if (this.puffs.length >= this.max) {
                this._drop(this.puffs.shift());
            }
            let s = this._free.pop();
            if (!s) {
                s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: o.color ?? 0xe8eaed, transparent: true, opacity: 0, depthWrite: false }));
                this.scene.add(s);
            }
            s.material.opacity = 0;
            s.material.rotation = Math.random() * 6.28;
            s.visible = true;
            const spread = 0.35;
            const speed = (o.speed ?? 1.2) * (0.6 + Math.random() * 0.6);
            const v = new THREE.Vector3(dir.x + (Math.random() - 0.5) * spread, dir.y + 0.1 + (Math.random() - 0.3) * spread, dir.z + (Math.random() - 0.5) * spread)
                .normalize().multiplyScalar(speed);
            s.position.copy(origin);
            const size = (o.size ?? 0.18) * (0.7 + Math.random() * 0.6);
            s.scale.setScalar(size);
            s.renderOrder = 5;
            this.puffs.push({ sprite: s, v, life: 0, maxLife: 2.5 + Math.random() * 2.5, delay: i * 0.035, size, peak: o.opacity ?? 0.55, base: new THREE.Color(o.color ?? 0xe8eaed) });
        }
    }

    /** @param {number} light 0 (night) .. 1 (day): smoke isn't lit, so it's dimmed in the dark */
    update(dt, light = 1) {
        for (let i = this.puffs.length - 1; i >= 0; i--) {
            const p = this.puffs[i];
            if (p.delay > 0) {
                p.delay -= dt;
                continue;
            }
            p.life += dt;
            const k = p.life / p.maxLife;
            if (k >= 1) {
                this._drop(p);
                this.puffs.splice(i, 1);
                continue;
            }
            p.v.multiplyScalar(Math.exp(-1.6 * dt));
            p.v.y += 0.12 * dt;
            p.sprite.position.addScaledVector(p.v, dt);
            p.sprite.scale.setScalar(p.size * (1 + k * 6));
            p.sprite.material.opacity = p.peak * Math.min(1, p.life * 6) * (1 - k);
            p.sprite.material.color.copy(p.base).multiplyScalar(0.3 + 0.7 * light);
            p.sprite.material.rotation += dt * 0.3;
        }
    }

    clear() {
        for (const p of this.puffs) this._drop(p);
        this.puffs.length = 0;
    }
}
