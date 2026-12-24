/**
 * js/game/underwater.js
 *
 * What's under the water: only drawn (and only worked out) while the camera is below a surface. The map has none of it,
 * so it's made round the camera from water.js's depths: the bed (a mesh over depthAt, the same mud, stones and moving
 * light the surface shows from above), rocks, weed swaying on it, sunfish that shy away from you, specks drifting in
 * the water, shafts of sunlight, and the murk closing it all in. Plants and rocks stand at places hashed from their
 * cell, so they're still there when you come back.
 *
 *   const uw = new Underwater({ water, sun: skyUniforms.uSunDir });  scene.add(uw.root);
 *   uw.update(dt, camera, surfaceHeight | null, murkColour)          each frame
 */
import * as THREE from 'three';
import { BED_GLSL, WATER_CONFIG, waveTexture } from './water.js';
import { WIND } from './vegetationWind.js';
import { DROP_BLEND } from './weather.js';

const N = 72, HALF = N / 2;                  // the bed: N x N cells of 1 m
const WEED = { cell: 1.1, reach: 17, max: 620 };
const ROCK = { cell: 3.1, reach: 26, max: 120 };
const FISH = 26, SPECKS = 260, SHAFTS = 9;

const hash = (x, z, k) => { const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, z) => {
    const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
    return (hash(i, j, 0) * (1 - u) + hash(i + 1, j, 0) * u) * (1 - v) + (hash(i, j + 1, 0) * (1 - u) + hash(i + 1, j + 1, 0) * u) * v;
};

export class Underwater {
    constructor({ water, sun = null, ground = null }) {
        this.water = water;
        this.ground = ground;      // () => the map's meshes: its ground sheet lies just under the water, so it's not drawn from below
        this._hid = [];
        this.direct = false;       // drawn straight to the canvas (no post-processing): three.js converts the fog's colour then
        this.root = new THREE.Group();
        this.root.name = 'underwater';
        this.root.visible = false;
        this.time = { value: 0 };
        this.uniforms = { uTime: this.time, uWaves: { value: waveTexture() }, uSunUp: WIND.uSunUp };
        this.sun = sun || WIND.uSunDir;
        this.at = new THREE.Vector2(Infinity, Infinity);
        this.surface = 0;
        this._m = new THREE.Matrix4();
        this._q = new THREE.Quaternion();
        this._e = new THREE.Euler(0, 0, 0, 'YXZ');
        this._p = new THREE.Vector3();
        this._s = new THREE.Vector3();
        this._c = new THREE.Color();
        this._buildBed();
        this._buildRocks();
        this._buildWeed();
        this._buildFish();
        this._buildSpecks();
        this._buildShafts();
        // the surface from below (level all over: the map's own stops at its shore)
        this.top = new THREE.Mesh(new THREE.PlaneGeometry(N, N).rotateX(-Math.PI / 2), water.material);
        this.top.name = 'underwater_top';
        this.root.add(this.top);
        this.murk = new THREE.Mesh(new THREE.SphereGeometry(32, 24, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, toneMapped: false }));
        this.murk.name = 'underwater_murk';
        this.root.add(this.murk);
        for (const o of this.root.children) o.frustumCulled = false;
    }

    /** The bed's height at (x, z): water.js's depth, with a little of its own up and down (the bank, where it's dry). */
    bedAt(x, z) {
        const d = this.water.depthAt(x, z);
        if (d <= 0) return this.surface + 0.25;
        const k = Math.min(1, d / 2.5);
        return this.surface - d + (noise(x * 0.35, z * 0.35) - 0.3) * 0.55 * k + (noise(x * 1.3, z * 1.3) - 0.5) * 0.16 * k;
    }

    _buildBed() {
        const g = new THREE.PlaneGeometry(N, N, N, N).rotateX(-Math.PI / 2);
        const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
        m.onBeforeCompile = (s) => {
            Object.assign(s.uniforms, this.uniforms);
            s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vBedAt; varying float vBedD; attribute float aDepth;')
                .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBedAt = mod(modelMatrix[3].xz, ${WATER_CONFIG.PERIOD.toFixed(1)}) + position.xz; vBedD = aDepth;`);
            s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vBedAt; varying float vBedD; uniform float uTime, uSunUp; uniform sampler2D uWaves;\n${BED_GLSL}`)
                .replace('#include <color_fragment>', `#include <color_fragment>
                    diffuseColor.rgb = waterBed(uWaves, vBedAt, vBedD) * vec3(1.0, 1.3, 1.25) * 1.9;
                    diffuseColor.rgb *= 0.75 + waterCaustic(uWaves, vBedAt, uTime) * 1.1 * uSunUp * exp(-vBedD * 0.16);`);
        };
        this.bed = new THREE.Mesh(g, m);
        this.bed.name = 'underwater_bed';
        g.setAttribute('aDepth', new THREE.BufferAttribute(new Float32Array((N + 1) ** 2), 1));
        this.root.add(this.bed);
    }

    _buildRocks() {
        const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.72 + 0.5 * noise(x * 1.4 + y * 2.1 + 9, z * 1.4 - y + 5);
            p.setXYZ(i, x * k, y * k * 0.6, z * k);
        }
        g.computeVertexNormals();
        this.rocks = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0x6d6a5c }), ROCK.max);
        this.rocks.count = 0;
        this.root.add(this.rocks);
    }

    /** One tuft of eelgrass: seven ribbons, y 0..1; they sway in the shader, more towards the tip. */
    _buildWeed() {
        const pos = [], idx = [], col = [], ROWS = 6;
        for (let b = 0; b < 7; b++) {
            const a = b * 2.4, r = 0.05 + 0.09 * hash(b, 1, 2), h = 0.55 + 0.45 * hash(b, 3, 4), start = pos.length / 3;
            for (let i = 0; i <= ROWS; i++) {
                const y = i / ROWS, w = 0.022 * (1 - y * y * 0.8), lean = 0.18 * y * y;
                for (const s of [-1, 1]) {
                    pos.push(Math.cos(a) * (r + lean) - Math.sin(a) * w * s, y * h, Math.sin(a) * (r + lean) + Math.cos(a) * w * s);
                    const c = 0.35 + 0.65 * y; col.push(c, c, c);
                }
                if (i) { const o = start + i * 2; idx.push(o - 2, o - 1, o, o - 1, o + 1, o); }
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
        g.setIndex(idx);
        const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
        m.onBeforeCompile = (s) => {
            s.uniforms.uTime = this.time;
            s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
                .replace('#include <begin_vertex>', `#include <begin_vertex>
                    { float ph = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.7, k = position.y * position.y;
                      transformed.x += (sin(uTime * 0.9 + ph + position.y * 2.2) * 0.22 + sin(uTime * 0.37 + ph) * 0.14) * k;
                      transformed.z += cos(uTime * 0.7 + ph * 1.3 + position.y * 1.7) * 0.18 * k; }`);
        };
        this.weed = new THREE.InstancedMesh(g, m, WEED.max);
        this.weed.setColorAt(0, new THREE.Color(1, 1, 1));
        this.weed.count = 0;
        this.root.add(this.weed);
    }

    _buildFish() {
        // nose at -z, 1 long: a deep, flat body, tail and fins; the back half beats
        const g = new THREE.SphereGeometry(0.5, 14, 10), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const z = p.getZ(i), t = z + 0.5, fat = Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.1)) ** 0.8;
            p.setXYZ(i, p.getX(i) * 0.3 * (0.35 + 0.65 * fat), p.getY(i) * 0.78 * (0.35 + 0.65 * fat), z * 0.78 - 0.1);
        }
        const fin = (pts) => { const a = []; for (const q of [[0, 1, 2], [0, 2, 3]]) for (const k of q) a.push(...pts[k]); return a; };
        const flat = [...fin([[0, 0.03, 0.24], [0, 0.24, 0.52], [0, 0, 0.42], [0, -0.03, 0.24]]), ...fin([[0, 0, 0.24], [0, 0, 0.42], [0, -0.24, 0.52], [0, -0.03, 0.24]]),
            ...fin([[0, 0.34, -0.12], [0, 0.45, 0], [0, 0.32, 0.16], [0, 0.2, 0.16]]), ...fin([[0, -0.3, 0], [0, -0.42, 0.1], [0, -0.26, 0.18], [0, -0.18, 0.14]])];
        const body = g.toNonIndexed(), pos = [...body.attributes.position.array, ...flat], G = new THREE.BufferGeometry(), col = [];
        for (let i = 0; i < pos.length; i += 3) {
            const y = pos[i + 1], z = pos[i + 2], eye = Math.hypot(y - 0.07, z + 0.38) < 0.045 && Math.abs(pos[i]) > 0.02, k = eye ? 0.05 : 0.45 + 0.55 * Math.max(0, Math.min(1, 0.55 - y * 1.6));
            col.push(k, k * (eye ? 1 : 0.98), k * (eye ? 1 : 0.85));
        }
        G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        G.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        G.computeVertexNormals();
        const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
        m.onBeforeCompile = (s) => {
            s.uniforms.uTime = this.time;
            s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute vec2 aBeat;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float k = max(position.z + 0.15, 0.0); transformed.x += sin(aBeat.x - position.z * 5.0) * k * k * 0.75 * aBeat.y; }');
        };
        this.beat = new THREE.InstancedBufferAttribute(new Float32Array(FISH * 2), 2).setUsage(THREE.DynamicDrawUsage);
        G.setAttribute('aBeat', this.beat);
        this.fishMesh = new THREE.InstancedMesh(G, m, FISH);
        const kinds = [[0x8f9a4a, 0.17], [0x7c8f86, 0.24], [0xa08a48, 0.14], [0x55683c, 0.4]];     // bluegill, shad, perch, bass
        this.fish = Array.from({ length: FISH }, (_, i) => {
            const [c, len] = kinds[i % 9 === 8 ? 3 : i % 3];
            this.fishMesh.setColorAt(i, new THREE.Color(c));
            return { x: 0, y: 0, z: 0, yaw: i, pitch: 0, len: len * (0.8 + 0.4 * hash(i, 5, 1)), v: 0.6, turn: 0, t: hash(i, 2, 7) * 3, beat: i, alive: false, school: i % 3 };
        });
        this.root.add(this.fishMesh);
    }

    _buildSpecks() {
        const g = new THREE.BufferGeometry();
        this.specks = new Float32Array(SPECKS * 3).map(() => (Math.random() - 0.5) * 12);
        g.setAttribute('position', new THREE.BufferAttribute(this.specks, 3).setUsage(THREE.DynamicDrawUsage));
        this.speckPoints = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.014, color: 0xcfe0c8, transparent: true, opacity: 0.5, depthWrite: false, ...DROP_BLEND }));
        this.root.add(this.speckPoints);
    }

    _buildShafts() {
        const g = new THREE.PlaneGeometry(1, 1, 1, 8).translate(0, -0.5, 0);
        this.shaftMat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide,
            // (added to the picture, its alpha left alone: photoFx.js reads that)
            blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
            uniforms: { uTime: this.time, uSunUp: WIND.uSunUp },
            vertexShader: `varying vec2 vUv; varying float vK, vD; uniform float uTime;
                void main() { vUv = uv; vec4 w = instanceMatrix * vec4(position, 1.0); float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z;
                    vK = 0.55 + 0.45 * sin(uTime * 0.8 + ph); vec4 mv = modelViewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
            fragmentShader: `varying vec2 vUv; varying float vK, vD; uniform float uSunUp;
                void main() { float x = abs(vUv.x - 0.5) * 2.0; float a = (1.0 - x) * (1.0 - x) * vUv.y * vUv.y * smoothstep(1.0, 0.86, vUv.y) * vK * uSunUp * smoothstep(0.6, 3.0, vD) * smoothstep(16.0, 7.0, vD);
                    gl_FragColor = vec4(vec3(0.62, 0.9, 0.8) * a * 0.16, 1.0); }`
        });
        this.shafts = new THREE.InstancedMesh(g, this.shaftMat, SHAFTS);
        this.shafts.renderOrder = 5;
        this.root.add(this.shafts);
    }

    /** Everything that stays put, round a new middle. */
    _place(x, z) {
        const cx = Math.round(x), cz = Math.round(z), g = this.bed.geometry, p = g.attributes.position, d = g.attributes.aDepth;
        this.at.set(cx, cz);
        this.bed.position.set(cx, 0, cz);
        for (const m of (this.ground && this.ground()) || []) if (m && (m.userData.isTerrainTile || m.name === 'anothermapo_terrain_filler') && m.layers.mask) { this._hid.push([m, m.layers.mask]); m.layers.mask = 0; }
        this.top.position.set(cx, this.surface - 0.05, cz);
        for (let i = 0; i < p.count; i++) {
            const X = cx + Math.round(p.getX(i)), Z = cz + Math.round(p.getZ(i)), y = this.bedAt(X, Z);
            p.setY(i, y);
            d.setX(i, Math.max(0, this.surface - y));
        }
        p.needsUpdate = d.needsUpdate = true;
        g.computeVertexNormals();
        const scatter = (mesh, o, put) => {
            let n = 0;
            const r = Math.ceil(o.reach / o.cell), i0 = Math.round(cx / o.cell), j0 = Math.round(cz / o.cell);
            for (let i = i0 - r; i <= i0 + r && n < o.max; i++) for (let j = j0 - r; j <= j0 + r && n < o.max; j++) {
                const X = (i + hash(i, j, 1)) * o.cell, Z = (j + hash(i, j, 2)) * o.cell, D = this.water.depthAt(X, Z);
                if (D < 0.6 || !put(i, j, X, Z, D)) continue;
                mesh.setMatrixAt(n++, this._m.compose(this._p, this._q, this._s));
            }
            mesh.count = n;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        };
        let k = 0;
        scatter(this.weed, WEED, (i, j, X, Z, D) => {
            const thick = noise(X * 0.16 + 40, Z * 0.16);         // (in beds, with bare mud between)
            if (thick < 0.44 || hash(i, j, 3) > (thick - 0.36) * 2.6) return false;
            const h = Math.min(D * 0.7, 0.35 + 1.6 * hash(i, j, 4) * thick * 1.4);
            this._p.set(X, this.bedAt(X, Z) - 0.03, Z);
            this._q.setFromEuler(this._e.set(0, hash(i, j, 5) * 6.28, 0));
            this._s.set(0.9 + h * 0.5, h, 0.9 + h * 0.5);
            this.weed.setColorAt(k++, this._c.setRGB(0.16 + 0.14 * hash(i, j, 6), 0.4 + 0.2 * hash(i, j, 7), 0.1));
            return true;
        });
        scatter(this.rocks, ROCK, (i, j, X, Z) => {
            if (hash(i, j, 3) > 0.32) return false;
            const s = 0.1 + 0.55 * hash(i, j, 4) ** 3;
            this._p.set(X, this.bedAt(X, Z) + s * 0.1, Z);
            this._q.setFromEuler(this._e.set(hash(i, j, 5) - 0.5, hash(i, j, 6) * 6.28, 0));
            this._s.setScalar(s);
            return true;
        });
    }

    _fish(dt, cam) {
        const W = this.water;
        this.fish.forEach((f, i) => {
            const dx = f.x - cam.x, dy = f.y - cam.y, dz = f.z - cam.z, d = Math.hypot(dx, dy, dz);
            if (!f.alive || d > 17) {
                // a new one comes in at the edge of sight (the first ones are already about)
                const a = Math.random() * 6.28, r = f.alive === null || !f.seen ? 3 + Math.random() * 9 : 12 + Math.random() * 3;
                f.x = cam.x + Math.cos(a) * r; f.z = cam.z + Math.sin(a) * r;
                const D = W.depthAt(f.x, f.z);
                f.alive = D > 1;
                if (f.alive) { f.seen = true; f.y = this.surface - 0.5 - Math.random() * (D - 0.9); f.yaw = Math.random() * 6.28; }
            }
            if (!f.alive) { this.fishMesh.setMatrixAt(i, this._m.makeScale(0, 0, 0)); return; }
            f.t -= dt;
            if (f.t <= 0) { f.t = 0.8 + Math.random() * 2.5; f.turn = (Math.random() - 0.5) * 1.6; f.want = 0.25 + Math.random() * 0.8; f.climb = (Math.random() - 0.5) * 0.35; }
            let want = f.want || 0.5, turn = f.turn;
            const away = (ax, az) => { const w = Math.atan2(-ax, -az), e = Math.atan2(Math.sin(w - f.yaw), Math.cos(w - f.yaw)); return e; };
            if (d < 2.2) { want = 3.6; turn = away(dx, dz) * 9; f.t = 0.5; f.want = 1.6; }       // (a dart away from you)
            const fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw);
            if (W.depthAt(f.x + fx * 1.2, f.z + fz * 1.2) < 0.9) turn = 4 * (f.turn < 0 ? -1 : 1);
            f.v += (want - f.v) * Math.min(1, dt * (want > f.v ? 6 : 1.2));
            f.yaw += turn * dt;
            f.x += fx * f.v * dt; f.z += fz * f.v * dt;
            f.pitch += ((f.climb || 0) - f.pitch) * Math.min(1, dt * 2);
            f.y += f.pitch * f.v * dt;
            const lo = this.bedAt(f.x, f.z) + 0.25, hi = this.surface - 0.3;
            f.y = Math.max(Math.min(f.y, hi), Math.min(lo, hi));
            f.beat += dt * (4 + f.v * 9);
            this.beat.setXY(i, f.beat % 6.2831853, 0.6 + Math.min(1, f.v * 0.5));
            this._e.set(f.pitch, f.yaw, 0);
            this.fishMesh.setMatrixAt(i, this._m.compose(this._p.set(f.x, f.y, f.z), this._q.setFromEuler(this._e), this._s.setScalar(f.len)));
        });
        this.fishMesh.instanceMatrix.needsUpdate = this.beat.needsUpdate = true;
    }

    /** `surface`: the water's height over the camera when it's under it, else null. `murk`: the colour things fade into. */
    update(dt, camera, surface, murk) {
        const on = surface !== null;
        if (!on) { if (this.root.visible) { this.root.visible = false; for (const [m, k] of this._hid) m.layers.mask = k; this._hid.length = 0; for (const f of this.fish) f.alive = f.seen = false; } return; }
        const c = camera.position;
        this.time.value += dt;
        if (!this.root.visible || Math.hypot(c.x - this.at.x, c.z - this.at.y) > 5 || Math.abs(surface - this.surface) > 0.3) {
            this.surface = surface;
            this._place(c.x, c.z);
        }
        this.root.visible = true;
        this.murk.position.copy(c);
        if (murk) this.murk.material.color.copy(murk);
        if (murk && !this.direct) this.murk.material.color.convertSRGBToLinear();      // (drawn to a target, fog is mixed in as shown; a material's colour isn't)
        this._fish(Math.min(dt, 0.05), c);
        const s = this.specks;
        this.speckPoints.position.copy(c);
        const mx = c.x - (this._lx === undefined ? c.x : this._lx), my = c.y - (this._ly === undefined ? c.y : this._ly), mz = c.z - (this._lz === undefined ? c.z : this._lz);
        for (let i = 0; i < s.length; i += 3) {
            // (they stay where they are as you go by, and come round again at the far side)
            s[i] = wrap(s[i] - mx + Math.sin(this.time.value * 0.5 + i) * 0.05 * dt);
            s[i + 1] = wrap(s[i + 1] - my - 0.02 * dt);
            s[i + 2] = wrap(s[i + 2] - mz + Math.cos(this.time.value * 0.4 + i) * 0.05 * dt);
        }
        this._lx = c.x; this._ly = c.y; this._lz = c.z;
        this.speckPoints.geometry.attributes.position.needsUpdate = true;
        this.speckPoints.material.color.setRGB(0.8, 0.88, 0.78).multiplyScalar(0.1 + 0.9 * WIND.uSunUp.value);
        // shafts: hung from the surface at fixed places on a 5 m grid, leaning the way the sun shines, turned to you
        const L = this.sun.value, lx = -L.x / Math.max(L.y, 0.35) * 0.75, lz = -L.z / Math.max(L.y, 0.35) * 0.75;
        const i0 = Math.round(c.x / 5), j0 = Math.round(c.z / 5);
        for (let k = 0; k < SHAFTS; k++) {
            const i = i0 + (k % 3) - 1, j = j0 + Math.floor(k / 3) - 1, x = (i + hash(i, j, 8) - 0.5) * 5, z = (j + hash(i, j, 9) - 0.5) * 5;
            const wide = 0.5 + 1.1 * hash(i, j, 10), H = 5.5, vx = c.x - x, vz = c.z - z, vl = Math.hypot(vx, vz) || 1;
            const e = this._m.elements;
            e.fill(0);
            e[0] = vz / vl * wide; e[2] = -vx / vl * wide;            // across, facing you
            e[4] = -lx * H; e[5] = H; e[6] = -lz * H;                  // down along the light
            e[8] = vx / vl; e[10] = vz / vl;
            e[12] = x; e[13] = this.surface; e[14] = z; e[15] = 1;
            this.shafts.setMatrixAt(k, this._m);
        }
        this.shafts.instanceMatrix.needsUpdate = true;
    }
}
const wrap = (v) => (v > 6 ? v - 12 : v < -6 ? v + 12 : v);
