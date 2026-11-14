/**
 * js/game/chineseScenery.js
 *
 * Chinese Mode's scenery round the camera:
 * - `Petals`: cherry blossom petals tumbling down and drifting on the breeze, a box of them that wraps round the
 *   camera entirely in the vertex shader (one draw call, nothing per frame on the CPU); each petal is drawn in the
 *   fragment shader (a notched oval that turns and flips as it falls). Hidden indoors.
 * - `Lanterns`: sky lanterns rising slowly over the town, glowing, drifting and swaying: an InstancedMesh of paper
 *   lanterns (lit from the flame inside: bright at the bottom, deep orange at the crown, flickering) and an additive
 *   glow round each. They fade in low and out high, then start again; the cloud of them follows you.
 * Both unfogged; `setVisible`, `update(dt, camera, o)`.
 */

import * as THREE from 'three';

const rnd = (() => { let s = 20240210; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();

// ================================================================================================
// Petals
// ================================================================================================
const PETAL_VERT = /* glsl */`
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uCam;
uniform float uBox;
uniform float uHeight;
uniform vec2 uWind;
uniform float uSize;
uniform float uPx;
varying float vRot;
varying float vTint;
varying float vFlip;
varying float vFade;
void main() {
    float t = uTime;
    float fall = 0.55 + aSeed.w * 0.6;
    vec3 p;
    p.x = aSeed.x * uBox + uWind.x * t + sin(t * 1.1 + aSeed.w * 20.0) * 0.9;
    p.z = aSeed.z * uBox + uWind.y * t + cos(t * 0.8 + aSeed.w * 17.0) * 0.9;
    p.y = aSeed.y * uHeight - t * fall + sin(t * 2.0 + aSeed.x * 40.0) * 0.15;
    // the box wraps round the camera
    p.xz = mod(p.xz - uCam.xz + uBox * 0.5, uBox) - uBox * 0.5 + uCam.xz;
    float y0 = uCam.y - uHeight * 0.35;
    p.y = mod(p.y - y0, uHeight) + y0;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPx / max(-mv.z, 0.4);
    vRot = t * (1.0 + aSeed.w * 2.5) + aSeed.x * 30.0;
    vTint = aSeed.z;
    vFlip = abs(sin(t * (1.5 + aSeed.y * 2.5) + aSeed.x * 10.0));
    vec2 dc = p.xz - uCam.xz;
    vFade = (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(dc))) * smoothstep(0.0, 2.0, p.y - y0) * (1.0 - smoothstep(uHeight - 3.0, uHeight, p.y - y0));
}
`;
const PETAL_FRAG = /* glsl */`
uniform float uLight;
varying float vRot;
varying float vTint;
varying float vFlip;
varying float vFade;
void main() {
    vec2 q = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    q.x /= max(0.22, vFlip);
    // a petal: an oval, narrow at the base, with a notch in the tip
    float w = 0.2 + 0.18 * (q.y + 0.5);
    float e = length(vec2(q.x / w * 0.5, q.y * 1.1));
    float notch = step(0.3, q.y) * step(abs(q.x), 0.05 + (q.y - 0.3) * 0.4);
    if (e > 0.5 || notch > 0.5 || vFade < 0.03) discard;
    vec3 col = mix(vec3(1.0, 0.6, 0.74), vec3(1.0, 0.9, 0.95), vTint) * (0.8 + 0.45 * (0.5 - q.y));
    gl_FragColor = vec4(col * uLight, vFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

export class Petals {
    constructor(scene, count = 3600) {
        const g = new THREE.BufferGeometry();
        const seed = new Float32Array(count * 4);
        for (let i = 0; i < seed.length; i++) seed[i] = rnd();
        g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
        this.uniforms = {
            uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: 70 }, uHeight: { value: 26 },
            uWind: { value: new THREE.Vector2(0.6, 0.25) }, uSize: { value: 0.11 }, uPx: { value: 800 }, uLight: { value: 1 }
        };
        const m = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: PETAL_VERT, fragmentShader: PETAL_FRAG, transparent: true, depthWrite: false });
        this.points = new THREE.Points(g, m);
        this.points.frustumCulled = false;
        this.points.name = 'chinese_petals';
        this.points.renderOrder = 6;
        this.points.visible = false;
        scene.add(this.points);
    }
}

// ================================================================================================
// Sky lanterns
// ================================================================================================
const GLOW_VERT = /* glsl */`
attribute float aGlow;
uniform float uPx;
varying float vGlow;
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(220.0, 6.0 * aGlow * uPx / max(-mv.z, 1.0));
    vGlow = aGlow;
}
`;
const GLOW_FRAG = /* glsl */`
varying float vGlow;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = pow(max(0.0, 1.0 - d), 2.2) * min(1.0, vGlow);
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(1.0, 0.55, 0.16) * a * 0.9, 1.0);
}
`;

export class Lanterns {
    constructor(scene, count = 300) {
        this.count = count;
        this.group = new THREE.Group();
        this.group.name = 'chinese_lanterns';
        this.group.visible = false;
        // a paper lantern: open at the bottom, widening to a rounded crown (1.1 m)
        const prof = [[0.33, 0], [0.36, 0.08], [0.46, 0.55], [0.5, 0.86], [0.42, 1.0], [0.24, 1.08], [0, 1.1]].map(([r, y]) => new THREE.Vector2(r, y));
        const geo = new THREE.LatheGeometry(prof, 14);
        const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
            const k = pos.getY(i) / 1.1;
            // lit from the flame: near white-gold at the bottom, deep orange-red at the top; ribs a little darker
            const rib = 0.85 + 0.15 * Math.abs(Math.cos(Math.atan2(pos.getZ(i), pos.getX(i)) * 3));
            col[i * 3] = (1.6 - 0.45 * k) * rib;
            col[i * 3 + 1] = (1.25 - 0.95 * k) * rib;
            col[i * 3 + 2] = (0.55 - 0.48 * k) * rib;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
        mat.fog = false;
        this.mesh = new THREE.InstancedMesh(geo, mat, count);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        for (let i = 0; i < count; i++) this.mesh.setColorAt(i, new THREE.Color(1, 1, 1));
        this.group.add(this.mesh);
        const gg = new THREE.BufferGeometry();
        this.gpos = new Float32Array(count * 3);
        this.gval = new Float32Array(count);
        gg.setAttribute('position', new THREE.BufferAttribute(this.gpos, 3).setUsage(THREE.DynamicDrawUsage));
        gg.setAttribute('aGlow', new THREE.BufferAttribute(this.gval, 1).setUsage(THREE.DynamicDrawUsage));
        this.glowUniforms = { uPx: { value: 800 } };
        const gm = new THREE.ShaderMaterial({ uniforms: this.glowUniforms, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
        this.glow = new THREE.Points(gg, gm);
        this.glow.frustumCulled = false;
        this.group.add(this.glow);
        this.items = [];
        for (let i = 0; i < count; i++) this.items.push(this._spawn({}, true));
        this.center = new THREE.Vector3();
        this.centered = false;
        this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
        this._c = new THREE.Color();
        scene.add(this.group);
    }

    _spawn(it, anyHeight = false) {
        const a = rnd() * Math.PI * 2, r = 15 + Math.sqrt(rnd()) * 400;
        it.x = Math.cos(a) * r; it.z = Math.sin(a) * r;
        it.top = 180 + rnd() * 120;
        it.y = anyHeight ? rnd() * it.top : 2 + rnd() * 10;
        it.rise = 0.7 + rnd() * 1.1;
        it.size = 1.7 + rnd() * 1.1;
        it.ph = rnd() * 100;
        it.drift = 0.3 + rnd() * 0.6;
        return it;
    }

    update(dt, time, at, wind) {
        if (!this.centered) { this.center.copy(at); this.centered = true; }
        const k = 1 - Math.exp(-dt * 0.15);
        this.center.x += (at.x - this.center.x) * k;
        this.center.z += (at.z - this.center.z) * k;
        this.center.y += (at.y - this.center.y) * k;
        if (this.center.distanceToSquared(at) > 2000 * 2000) this.center.copy(at);
        const { _m: m, _q: q, _e: e, _s: s, _p: p, _c: c } = this;
        const groundY = this.center.y - 2;
        for (let i = 0; i < this.count; i++) {
            const it = this.items[i];
            it.y += it.rise * dt;
            it.x += (wind.x * it.drift + Math.sin(time * 0.3 + it.ph) * 0.4) * dt;
            it.z += (wind.y * it.drift + Math.cos(time * 0.27 + it.ph) * 0.4) * dt;
            if (it.y > it.top || it.x * it.x + it.z * it.z > 620 * 620) this._spawn(it);
            // fade in low, out high (shrinks away rather than popping)
            const f = Math.min(1, it.y / 8) * Math.min(1, (it.top - it.y) / 40);
            const sc = it.size * Math.max(0.001, f);
            p.set(this.center.x + it.x, groundY + it.y, this.center.z + it.z);
            e.set(Math.sin(time * 0.9 + it.ph) * 0.08, time * 0.1 + it.ph, Math.cos(time * 0.8 + it.ph) * 0.08);
            m.compose(p, q.setFromEuler(e), s.set(sc, sc, sc));
            this.mesh.setMatrixAt(i, m);
            const fl = 0.85 + 0.1 * Math.sin(time * 9 + it.ph * 7) + 0.05 * Math.sin(time * 23 + it.ph);
            this.mesh.setColorAt(i, c.setRGB(fl, fl, fl));
            this.gpos[i * 3] = p.x; this.gpos[i * 3 + 1] = p.y + 0.45 * sc; this.gpos[i * 3 + 2] = p.z;
            this.gval[i] = f * it.size * fl;
        }
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.instanceColor.needsUpdate = true;
        this.glow.geometry.attributes.position.needsUpdate = true;
        this.glow.geometry.attributes.aGlow.needsUpdate = true;
    }
}

// ================================================================================================
// Red paper lanterns hung on every street lamp
// ================================================================================================
export class StreetLanterns {
    /** @param {{ count, headX, headY, headZ }} lamps streetLamps.js's StreetLamps */
    constructor(scene, lamps) {
        const n = lamps.count;
        this.group = new THREE.Group();
        this.group.name = 'chinese_street_lanterns';
        this.group.visible = false;
        // the lantern: a red paper globe (lit from inside: brighter at its waist), gold caps, a cord and a tassel
        const globe = new THREE.SphereGeometry(0.34, 14, 10);
        globe.scale(1, 0.82, 1);
        {
            const p = globe.attributes.position, col = new Float32Array(p.count * 3);
            for (let i = 0; i < p.count; i++) {
                const y = p.getY(i) / 0.28, rib = 0.8 + 0.2 * Math.abs(Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 5));
                const k = (1 - Math.abs(y) * 0.6) * rib;
                col[i * 3] = 1.35 * k + 0.25; col[i * 3 + 1] = 0.12 * k + 0.03; col[i * 3 + 2] = 0.06 * k + 0.02;
            }
            globe.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        const red = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
        const gold = new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: 0.8, roughness: 0.3, emissive: 0x5a3a00, emissiveIntensity: 0.6 });
        const cap = new THREE.CylinderGeometry(0.16, 0.2, 0.07, 12);
        const tassel = new THREE.ConeGeometry(0.07, 0.36, 8);
        const tasselMat = new THREE.MeshBasicMaterial({ color: 0xd4141c });
        const cord = new THREE.CylinderGeometry(0.008, 0.008, 0.5, 4);
        const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; this.group.add(m); return m; };
        const g = mk(globe, red), c1 = mk(cap, gold), c2 = mk(cap, gold), ts = mk(tassel, tasselMat), cd = mk(cord, gold);
        const M = new THREE.Matrix4(), Q = new THREE.Quaternion();
        const set = (im, i, x, y, z, sx = 1, sy = 1, sz = 1, flip = false) => {
            Q.set(flip ? 1 : 0, 0, 0, flip ? 0 : 1);
            im.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, z), Q, new THREE.Vector3(sx, sy, sz)));
        };
        for (let i = 0; i < n; i++) {
            const x = lamps.headX[i], z = lamps.headZ[i], y = lamps.headY[i] - 0.95;     // (hung under the head)
            set(g, i, x, y, z);
            set(c1, i, x, y + 0.29, z);
            set(c2, i, x, y - 0.29, z);
            set(ts, i, x, y - 0.5, z, 1, 1, 1, true);
            set(cd, i, x, y + 0.55, z);
        }
        this.group.updateMatrixWorld(true);
    }
}

// ================================================================================================
// Fireworks
// ================================================================================================
const FW_COLORS = [[1, 0.15, 0.1], [1, 0.8, 0.2], [1, 0.45, 0.1], [1, 1, 0.7], [0.9, 0.25, 0.6], [0.3, 1, 0.5]];
export class Fireworks {
    constructor(scene, bursts = 10, per = 150) {
        this.bursts = bursts;
        this.per = per;
        const n = bursts * per;
        this.pos = new Float32Array(n * 3);
        this.col = new Float32Array(n * 3);
        this.size = new Float32Array(n);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('aGlow', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
        this.uniforms = { uPx: { value: 800 } };
        const m = new THREE.ShaderMaterial({
            uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
            vertexShader: `attribute float aGlow; uniform float uPx; varying vec3 vC; varying float vA;
                void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
                gl_PointSize = min(64.0, 2.6 * uPx / max(-mv.z, 1.0)) * step(0.001, aGlow); vC = color; vA = aGlow; }`,
            fragmentShader: `varying vec3 vC; varying float vA;
                void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 1.6) * vA; if (a < 0.01) discard;
                gl_FragColor = vec4(vC * a * 1.6, 1.0); }`
        });
        this.points = new THREE.Points(g, m);
        this.points.frustumCulled = false;
        this.points.visible = false;
        scene.add(this.points);
        this.list = Array.from({ length: bursts }, () => ({ t: -1, max: 0, o: new THREE.Vector3(), v: new Float32Array(per * 3), c: null, shell: 0 }));
        this.next = 0.5;
        this.onBoom = null;     // (x, y, z): the bang, for whoever plays sounds
    }

    _launch(at) {
        const b = this.list.find((x) => x.t < 0);
        if (!b) return;
        const a = Math.random() * Math.PI * 2, r = 160 + Math.random() * 300;
        b.o.set(at.x + Math.cos(a) * r, at.y + 90 + Math.random() * 110, at.z + Math.sin(a) * r);
        b.shell = 1.4;                  // (rising first)
        b.t = 0;
        b.max = 2.6 + Math.random() * 0.8;
        b.c = FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
        b.c2 = FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
        const speed = 22 + Math.random() * 16;
        for (let i = 0; i < this.per; i++) {
            // evenly over a sphere
            const y = 1 - (i + 0.5) / this.per * 2, rr = Math.sqrt(1 - y * y), ph = i * 2.39996;
            const k = speed * (0.85 + Math.random() * 0.3);
            b.v[i * 3] = Math.cos(ph) * rr * k; b.v[i * 3 + 1] = y * k; b.v[i * 3 + 2] = Math.sin(ph) * rr * k;
        }
    }

    update(dt, at) {
        this.next -= dt;
        if (this.next <= 0) { this._launch(at); this.next = 0.6 + Math.random() * 1.6; }
        const P = this.pos, C = this.col, S = this.size;
        for (let bi = 0; bi < this.bursts; bi++) {
            const b = this.list[bi], base = bi * this.per;
            if (b.t < 0) { for (let i = 0; i < this.per; i++) S[base + i] = 0; continue; }
            if (b.shell > 0) {
                // the shell going up: one bright spark climbing to where it bursts
                b.shell -= dt;
                const k = Math.max(0, b.shell) / 1.4;
                for (let i = 0; i < this.per; i++) S[base + i] = 0;
                P[base * 3] = b.o.x; P[base * 3 + 1] = b.o.y - k * k * 90; P[base * 3 + 2] = b.o.z;
                C[base * 3] = 1; C[base * 3 + 1] = 0.8; C[base * 3 + 2] = 0.5;
                S[base] = 0.8;
                if (b.shell <= 0 && this.onBoom) this.onBoom(b.o.x, b.o.y, b.o.z);
                continue;
            }
            b.t += dt;
            if (b.t >= b.max) { b.t = -1; continue; }
            const t = b.t, drag = (1 - Math.exp(-1.6 * t)) / 1.6, fall = 4.5 * t * t;
            const fade = Math.pow(1 - t / b.max, 1.5) * (0.8 + 0.2 * Math.sin(t * 40 + bi));
            for (let i = 0; i < this.per; i++) {
                const j = (base + i) * 3;
                P[j] = b.o.x + b.v[i * 3] * drag;
                P[j + 1] = b.o.y + b.v[i * 3 + 1] * drag - fall;
                P[j + 2] = b.o.z + b.v[i * 3 + 2] * drag;
                const c = (i & 1) ? b.c : b.c2, w = 1 + Math.max(0, 0.35 - t) * 4;
                C[j] = c[0] * w; C[j + 1] = c[1] * w; C[j + 2] = c[2] * w;
                S[base + i] = fade * ((i % 7 === 0) ? (Math.sin(t * 30 + i) > 0 ? 1 : 0.2) : 1);    // (some crackle)
            }
        }
        const g = this.points.geometry;
        g.attributes.position.needsUpdate = true;
        g.attributes.color.needsUpdate = true;
        g.attributes.aGlow.needsUpdate = true;
    }
}

// ================================================================================================
// All of it, switched together
// ================================================================================================
export class ChineseScenery {
    constructor(scene) {
        this.scene = scene;
        this.petals = null;
        this.lanterns = null;
        this.street = null;
        this.fireworks = null;
        this.lamps = null;
        this.on = false;
        this.t = 0;
        this.wind = new THREE.Vector2(0.6, 0.25);
    }

    /** The things to compile when it's first switched on. */
    get roots() { return [this.petals && this.petals.points, this.lanterns && this.lanterns.group, this.street && this.street.group, this.fireworks && this.fireworks.points].filter(Boolean); }

    /** The street lamps to hang lanterns on (streetLamps.js). */
    setLamps(lamps) { this.lamps = lamps; }

    setVisible(on) {
        this.on = on;
        if (on && !this.petals) {
            this.petals = new Petals(this.scene);
            this.lanterns = new Lanterns(this.scene);
            this.fireworks = new Fireworks(this.scene);
            if (this.lamps && this.lamps.count) { this.street = new StreetLanterns(this.scene, this.lamps); }
        }
        if (this.petals) {
            this.petals.points.visible = on; this.lanterns.group.visible = on; this.lanterns.centered = false;
            this.fireworks.points.visible = on;
            if (this.street) this.street.group.visible = on;
        }
    }

    /**
     * @param {THREE.Camera} camera
     * @param {{ inside?: boolean, light?: number, pixelScale?: number, wind?: {x, y} }} [o]
     */
    update(dt, camera, o = {}) {
        if (!this.on || !this.petals) return;
        this.t += dt;
        if (o.wind) this.wind.set(o.wind.x, o.wind.y);
        const U = this.petals.uniforms;
        U.uTime.value = this.t;
        U.uCam.value.copy(camera.position);
        U.uWind.value.set(0.4 + this.wind.x * 0.6, 0.15 + this.wind.y * 0.6);
        U.uLight.value = o.light ?? 1;
        if (o.pixelScale) { U.uPx.value = o.pixelScale; this.lanterns.glowUniforms.uPx.value = o.pixelScale; this.fireworks.uniforms.uPx.value = o.pixelScale; }
        this.fireworks.update(dt, camera.position);
        this.petals.points.visible = !o.inside;
        this.lanterns.update(dt, this.t, camera.position, this.wind);
    }
}
