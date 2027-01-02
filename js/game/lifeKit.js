/**
 * js/game/lifeKit.js
 *
 * What the "More little things" modules share (docs/FEATURES.md): dots of light and puffs written afresh each frame
 * (Sprites), copies of a model likewise (Copies), flapping birds (Birds), sounds made on the spot and placed in the world
 * (Sounds), and the real month with a hand on it (season).
 *   All of them keep their vertices near their own anchor, so nothing shimmers far out in Ohio.
 */
import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const R = (a, b) => a + Math.random() * (b - a);
export const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 0..1 from anything: the same every time. */
export const hash = (n) => { const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s); };
export const hash2 = (x, z) => hash(Math.round(x * 3) * 0.731 + Math.round(z * 3) * 1.317);
/** 1 between the hours a and b (b may be past 24), easing in and out over `soft` hours. */
export function hours(h, a, b, soft = 0.5) {
    const mid = (a + b) / 2, half = (b - a) / 2, d = Math.abs(((h - mid) % 24 + 36) % 24 - 12);
    return clamp((half + soft / 2 - d) / soft);
}

const VERT = `
attribute float aSize; attribute vec4 aColor; attribute float aBlink;
uniform float uScale, uTime, uFadeFar, uMax;
varying vec4 vColor;
#include <common>
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float d = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
    float px = aSize * uScale / max(0.1, -mv.z);
    // (never under a pixel and a half: it's dimmed instead, or it flickers as it moves)
    gl_PointSize = clamp(px, 1.5, uMax);
    vColor = aColor;
    vColor.a *= min(1.0, px * px / 2.25 + 0.15) * (1.0 - smoothstep(uFadeFar * 0.75, uFadeFar, d));
    if (aBlink > 0.0) { float p = fract(uTime * 0.7 + aBlink); vColor.a *= smoothstep(0.0, 0.15, p) * (1.0 - smoothstep(0.5, 0.65, p)); }
}`;
const FRAG = `
uniform sampler2D map; varying vec4 vColor;
void main() {
    float a = texture2D(map, gl_PointCoord).a * vColor.a;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor.rgb, a);
    #include <colorspace_fragment>
}`;
let _dot = null, _puff = null;
function canvas(draw) { const c = document.createElement('canvas'); c.width = c.height = 64; draw(c.getContext('2d')); return new THREE.CanvasTexture(c); }
const dot = () => _dot || (_dot = canvas((g) => { const r = g.createRadialGradient(32, 32, 1, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.22, 'rgba(255,255,255,0.85)'); r.addColorStop(0.45, 'rgba(255,255,255,0.22)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }));
/** A lumpy puff, for smoke, steam and blown snow. */
export const puffTexture = () => _puff || (_puff = canvas((g) => {
    for (let i = 0; i < 11; i++) {
        const a = i * 2.4, d = 11 * (i / 11), x = 32 + Math.cos(a) * d, y = 32 + Math.sin(a) * d, r = g.createRadialGradient(x, y, 0, x, y, 20);
        r.addColorStop(0, 'rgba(255,255,255,0.26)'); r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    }
}));

/** Round dots: begin(eye), add(...) each, end(). Left alone they stay as they were (strings of lights). */
export class Sprites {
    constructor(scene, { capacity, name, additive = true, puff = false, far = 2300, order = 3, max = 900 }) {
        const n = this.capacity = capacity, geo = new THREE.BufferGeometry();
        this.pos = new Float32Array(n * 3); this.size = new Float32Array(n); this.col = new Float32Array(n * 4); this.blink = new Float32Array(n);
        const A = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
        this.attrs = [A(this.pos, 3), A(this.size, 1), A(this.col, 4), A(this.blink, 1)];
        ['position', 'aSize', 'aColor', 'aBlink'].forEach((k, i) => geo.setAttribute(k, this.attrs[i]));
        geo.setDrawRange(0, 0);
        this.mat = new THREE.ShaderMaterial({ name: 'LifeSprites', uniforms: { map: { value: puff ? puffTexture() : dot() }, uScale: { value: 500 }, uTime: { value: 0 }, uFadeFar: { value: far }, uMax: { value: max } },
            vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
        this.points = new THREE.Points(geo, this.mat);
        this.points.name = name; this.points.frustumCulled = false; this.points.renderOrder = order; this.points.matrixAutoUpdate = false;
        const size = new THREE.Vector2();
        this.points.onBeforeRender = (renderer, s, camera) => { renderer.getDrawingBufferSize(size); this.mat.uniforms.uScale.value = size.y * 0.5 * (camera.projectionMatrix.elements[5] || 1); this.mat.uniforms.uTime.value = performance.now() / 1000 % 1000; };
        scene.add(this.points);
        this.at = this.points.position; this.n = 0;
    }
    begin(eye) { this.at.set(Math.round(eye.x), Math.round(eye.y), Math.round(eye.z)); this.n = 0; }
    add(x, y, z, size, r, g, b, a, blink = 0) {
        const i = this.n;
        if (i >= this.capacity) return;
        this.n++;
        const k = i * 3, c = i * 4;
        this.pos[k] = x - this.at.x; this.pos[k + 1] = y - this.at.y; this.pos[k + 2] = z - this.at.z;
        this.size[i] = size; this.col[c] = r; this.col[c + 1] = g; this.col[c + 2] = b; this.col[c + 3] = a; this.blink[i] = blink;
    }
    end() {
        const g = this.points.geometry, was = g.drawRange.count;
        g.setDrawRange(0, this.n);
        this.points.visible = this.n > 0;
        if (!this.n && !was) return;
        this.points.updateMatrix(); this.points.updateMatrixWorld(true);
        for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
    }
}

/** Copies of one geometry, written afresh each time: begin(eye), add(matrix in the world, colour), end(). */
export class Copies {
    constructor(scene, geo, mat, capacity, name, { color = false, shadow = false, order = 0 } = {}) {
        const m = this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
        m.name = name; m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = shadow; m.renderOrder = order;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (color) m.setColorAt(0, _c.set(0xffffff));
        // (one speck until there's something to draw, so its shader is compiled with the rest at load)
        m.setMatrixAt(0, _m.makeScale(1e-5, 1e-5, 1e-5)); m.count = 1;
        scene.add(m);
        this.capacity = capacity; this.n = 0;
    }
    begin(eye) { this.mesh.position.set(Math.round(eye.x), Math.round(eye.y), Math.round(eye.z)); this.n = 0; }
    add(matrix, color = null) {
        if (this.n >= this.capacity) return;
        const e = matrix.elements, p = this.mesh.position;
        e[12] -= p.x; e[13] -= p.y; e[14] -= p.z;
        this.mesh.setMatrixAt(this.n, matrix);
        e[12] += p.x; e[13] += p.y; e[14] += p.z;
        if (color) this.mesh.setColorAt(this.n, color);
        this.n++;
    }
    /** At (x, y, z), turned by yaw (then pitch and roll), scaled. */
    put(x, y, z, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx, color = null) {
        this.add(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll)), _s.set(sx, sy, sz)), color);
    }
    end() {
        const m = this.mesh;
        if (!this.n && !m.count) return;
        m.count = this.n; m.visible = this.n > 0;
        m.updateMatrix(); m.updateMatrixWorld(true);
        for (const a of [m.instanceMatrix, m.instanceColor]) if (a) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
    }
}
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _c = new THREE.Color();

/** Birds on the wing: dark shapes whose wings beat in the shader. put(..., { flap 0..1, phase, hold: wings held up at }) */
export class Birds {
    constructor(scene, capacity, name) {
        const p = [], w = [];
        const tri = (...v) => { for (const [x, y, z, k] of v) { p.push(x, y, z); w.push(k); } };
        // body: a slim diamond, nose at -z, tail fanned
        tri([0, 0.03, -0.55, 0], [-0.09, 0, -0.1, 0], [0.09, 0, -0.1, 0]); tri([-0.09, 0, -0.1, 0], [0, 0, 0.3, 0], [0.09, 0, -0.1, 0]); tri([0, 0, 0.2, 0], [-0.1, 0, 0.5, 0], [0.1, 0, 0.5, 0]);
        for (const s of [-1, 1]) {
            tri([s * 0.05, 0, -0.2, 0], [s * 0.5, 0, -0.24, 0.5], [s * 0.05, 0, 0.12, 0]); tri([s * 0.5, 0, -0.24, 0.5], [s * 0.5, 0, 0.06, 0.5], [s * 0.05, 0, 0.12, 0]);
            tri([s * 0.5, 0, -0.24, 0.5], [s * 1, 0, -0.02, 1], [s * 0.5, 0, 0.06, 0.5]);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aWing', new THREE.Float32BufferAttribute(w, 1));
        this.fly = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aFly', this.fly);
        this.u = { uLight: { value: 1 }, uFogC: { value: new THREE.Color(0x888888) }, uFogFar: { value: 1500 } };
        const mat = new THREE.ShaderMaterial({ name: 'LifeBirds', side: THREE.DoubleSide, uniforms: this.u,
            vertexShader: `attribute float aWing; attribute vec3 aFly, aTint; varying vec3 vC; varying float vF; uniform float uLight, uFogFar;
                void main() {
                    vec3 q = position; float a = aFly.y + sin(aFly.x) * aFly.z * (aWing > 0.7 ? 1.25 : 1.0);
                    q.y += abs(position.x) * sin(a); q.x *= mix(1.0, cos(a), step(0.01, aWing));
                    vec4 mv = modelViewMatrix * instanceMatrix * vec4(q, 1.0); gl_Position = projectionMatrix * mv;
                    vC = aTint * uLight * (0.8 + 0.5 * aWing); vF = smoothstep(uFogFar * 0.25, uFogFar, length(mv.xyz));
                }`,
            fragmentShader: `uniform vec3 uFogC; varying vec3 vC; varying float vF; void main() { gl_FragColor = vec4(mix(vC, uFogC, vF * 0.85), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
        this.tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aTint', this.tint);
        this.copies = new Copies(scene, g, mat, capacity, name);
    }
    begin(eye, light, fog) { this.copies.begin(eye); this.u.uLight.value = light; if (fog) { this.u.uFogC.value.copy(fog.color); this.u.uFogFar.value = Math.max(1200, fog.far * 1.6); } }
    /** `wing`: where the beat is (radians); `hold`: how far up the wings are held; `beat`: how far they swing. */
    put(x, y, z, yaw, pitch, roll, span, wing, hold, beat, r, g, b) {
        const i = this.copies.n;
        if (i >= this.copies.capacity) return;
        this.fly.setXYZ(i, wing % 6.28318, hold, beat); this.tint.setXYZ(i, r, g, b);
        this.copies.put(x, y, z, yaw, pitch, roll, span / 2);
    }
    end() { for (const a of [this.fly, this.tint]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.copies.n * 3); a.needsUpdate = true; } this.copies.end(); }
}

/**
 * Sounds worked out on the spot. A spec is a list of [what ('n': noise, or an oscillator's shape), starts s, Hz from, to,
 * lasts s, level, Q (noise) or how many Hz it wavers]. play(spec, { x, z, range, level, rate, late: true for the speed of sound })
 */
export class Sounds {
    constructor(audio) { this.audio = audio; this.ear = { x: 0, y: 0, z: 0, rx: 1, rz: 0 }; this.muffle = 0; this.played = {}; }
    listen(camera, muffle = 0) { const e = camera.matrixWorld.elements, l = Math.hypot(e[0], e[2]) || 1, p = camera.position; Object.assign(this.ear, { x: p.x, y: p.y, z: p.z, rx: e[0] / l, rz: e[2] / l }); this.muffle = muffle; }
    noise(ctx) {
        if (this._buf) return this._buf;
        const b = this._buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
    }
    /** How loud and how far to one side something at (x, z) is. */
    place(x, z, range) {
        const dx = x - this.ear.x, dz = z - this.ear.z, d = Math.hypot(dx, dz);
        return { d, gain: d > range ? 0 : (1 - d / range) ** 2 / (1 + d * 3 / range), pan: d < 1 ? 0 : clamp((dx * this.ear.rx + dz * this.ear.rz) / d, -1, 1) * 0.8 };
    }
    play(name, spec, o = {}) {
        const ctx = this.audio();
        if (!ctx || ctx.state !== 'running') return false;
        const P = o.x === undefined ? { d: 0, gain: 1, pan: 0 } : this.place(o.x, o.z, o.range || 60), level = P.gain * (o.level ?? 1);
        if (level < 0.002) return false;
        this.played[name] = (this.played[name] || 0) + 1;
        const t = ctx.currentTime + 0.005 + (o.late ? P.d / 343 : 0), out = ctx.createGain(), lp = ctx.createBiquadFilter(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null, k = o.rate || 1;
        // (far off, and through walls, only the low of it)
        lp.type = 'lowpass'; lp.frequency.value = Math.min(18000, (o.inside ?? this.muffle) > 0.5 ? 620 : 18000 / (1 + P.d / 70));
        out.gain.value = level * ((o.inside ?? this.muffle) > 0.5 ? 0.5 : 1);
        out.connect(lp);
        if (pan) { pan.pan.value = P.pan; lp.connect(pan); pan.connect(ctx.destination); } else lp.connect(ctx.destination);
        let end = 0;
        for (const [kind, at, f0, f1, len, gain, q] of spec) {
            const g = ctx.createGain(), T = t + at;
            g.gain.setValueAtTime(0.0001, T);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), T + Math.min(0.02, len * 0.2));
            g.gain.exponentialRampToValueAtTime(0.0001, T + len);
            let src;
            if (kind === 'n') {
                src = ctx.createBufferSource(); src.buffer = this.noise(ctx); src.loop = len > 1.5;
                const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q || 1;
                f.frequency.setValueAtTime(f0 * k, T); f.frequency.exponentialRampToValueAtTime(f1 * k, T + len);
                src.connect(f).connect(g); src.start(T, Math.random() * 0.4);
            } else {
                src = ctx.createOscillator(); src.type = kind;
                src.frequency.setValueAtTime(f0 * k, T); src.frequency.exponentialRampToValueAtTime(f1 * k, T + len);
                src.connect(g); src.start(T);
            }
            g.connect(out); src.stop(T + len + 0.02);
            end = Math.max(end, at + len);
        }
        setTimeout(() => { try { out.disconnect(); lp.disconnect(); if (pan) pan.disconnect(); } catch (e) { /* */ } }, (t - ctx.currentTime + end + 0.3) * 1000);
        return true;
    }
    /** A steady noise (rain of hail, a crowd, blades): loop(name, { f, q, type }) -> { set(level, pan, hz) }; made when it's first heard. */
    loop(name, { f = 800, q = 0.7, type = 'bandpass' } = {}) {
        const L = this.loops || (this.loops = {});
        if (L[name]) return L[name];
        const self = this;
        return (L[name] = { n: null, was: 0, set(level, pan = 0, hz = f) {
            if (!this.n) {
                const ctx = self.audio();
                if (level < 0.003 || !ctx || ctx.state !== 'running') return;
                const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
                s.buffer = self.noise(ctx); s.loop = true; b.type = type; b.Q.value = q; b.frequency.value = f; g.gain.value = 0;
                s.connect(b).connect(g); if (p) g.connect(p).connect(ctx.destination); else g.connect(ctx.destination);
                s.start(0, Math.random()); this.n = { ctx, b, g, p };
            }
            if (level < 0.002 && this.was < 0.002) return;
            this.was = level;
            const t = this.n.ctx.currentTime;
            this.n.g.gain.setTargetAtTime(Math.max(0, level), t, 0.15); this.n.b.frequency.setTargetAtTime(hz, t, 0.15);
            if (this.n.p) this.n.p.pan.setTargetAtTime(pan, t, 0.1);
        } });
    }
}

// ---- the season ----
/** How far into autumn colour (0..1) and how bare (0..1) the trees are on a day of the year (0..365), in northwest Ohio. */
export function treeSeason(day) {
    return { autumn: ease(262, 292, day) * (1 - ease(345, 360, day)), bare: day > 200 ? ease(292, 322, day) : 1 - ease(98, 128, day) };
}
export const dayOfYear = (month, date = 15) => [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][month] + date;
/** The middle of each season picked by hand in the settings. */
export const SEASONS = { winter: [0, 6], spring: [3, 28], summer: [6, 4], autumn: [9, 20] };
