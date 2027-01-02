/**
 * js/game/clutter.js
 *
 * Lots of different small still things in one draw (Clutter), cloth that moves in the wind (Cloth), and a short way of
 * building the models (box, tube, ball, cone, ring: each [geometry, colour]; model([...]) puts them together).
 *   Shared by yards.js, country.js, streetBits.js and carThings.js ("A hundred more" in docs/FEATURES.md).
 *
 *   const c = new Clutter(scene, 'name');   c.fill(list of { geo, x, y, z, yaw, s, pitch, roll }, eye);   c.step()   // every frame: a millisecond at a time
 */
import * as THREE from 'three';
import { mergeGeometries } from './carModels.js';
import { Copies, Sprites, hash } from './lifeKit.js';

const at = (g, c, x, y, z, rx, ry, rz) => { if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); return [g.translate(x, y, z), c]; };
/** Everything sits with its base where it's put, its front at -z. */
export const box = (w, h, d, x, y, z, c, rx = 0, ry = 0, rz = 0) => at(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
export const tube = (r0, r1, h, x, y, z, c, seg = 8, rx = 0, ry = 0, rz = 0, open = false) => at(new THREE.CylinderGeometry(r0, r1, h, seg, 1, open), c, x, y, z, rx, ry, rz);
export const ball = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, seg = 8) => at(new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)).scale(sx, sy, sz), c, x, y, z);
export const ring = (r, t, x, y, z, c, rx = 0, ry = 0, rz = 0, seg = 16, arc = Math.PI * 2) => at(new THREE.TorusGeometry(r, t, 5, seg, arc), c, x, y, z, rx, ry, rz);
/** A straight rod from a to b. */
export function rod(a, b, r, c, seg = 5) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(L)));
    return [g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2), c];
}
export const model = (parts) => mergeGeometries(parts.map((p) => p[0]), parts.map((p) => p[1]));
export const paint = (o = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o });

export class Clutter {
    constructor(scene, name, { verts = 260000, shadow = true, material = null } = {}) {
        this.max = verts;
        const g = this.geo = new THREE.BufferGeometry(), A = (a, k, n) => { const b = new THREE.BufferAttribute(a, k, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
        this.P = new Float32Array(verts * 3); this.N = new Int8Array(verts * 4); this.C = new Uint16Array(verts * 4);
        g.setAttribute('position', A(this.P, 3)); g.setAttribute('normal', A(this.N, 4, true)); g.setAttribute('color', A(this.C, 4, true));
        g.setDrawRange(0, 0);
        this.mesh = new THREE.Mesh(g, material || paint({ name: 'Clutter' }));
        this.mesh.name = name; this.mesh.frustumCulled = false; this.mesh.castShadow = shadow; this.mesh.receiveShadow = false; this.mesh.matrixAutoUpdate = false;
        scene.add(this.mesh);
        this.todo = null; this.n = 0; this.items = 0;
    }
    /** (colours only go up with the vertices; alpha is always 1) */
    _bake(geo) {
        if (geo._clutter) return geo._clutter;
        const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color, N = p.count, C = new Uint16Array(N * 4);
        for (let i = 0; i < N; i++) { C[i * 4] = c.getX(i) * 65535; C[i * 4 + 1] = c.getY(i) * 65535; C[i * 4 + 2] = c.getZ(i) * 65535; C[i * 4 + 3] = 65535; }
        return (geo._clutter = { N, p: p.array, n: n.array, C });
    }
    /** What there is to be drawn from now on; it changes over all at once, when it's all been worked out. */
    fill(list, eye) { this.todo = { list, i: 0, v: 0, x: Math.round(eye.x), y: Math.round(eye.y), z: Math.round(eye.z) }; }
    step(ms = 0.8) {
        const T = this.todo;
        if (!T) return;
        const end = performance.now() + ms, P = this.P, N = this.N;
        while (T.i < T.list.length) {
            const q = T.list[T.i++], B = this._bake(q.geo);
            if (T.v + B.N > this.max) break;
            _m.compose(_p.set(q.x - T.x, q.y - T.y, q.z - T.z), _q.setFromEuler(_e.set(q.pitch || 0, q.yaw || 0, q.roll || 0)), _s.setScalar(q.s || 1));
            const e = _m.elements, k = 127 / (q.s || 1), p = B.p, n = B.n;
            for (let i = 0, a = 0, o = T.v * 3, w = T.v * 4; i < B.N; i++, a += 3, o += 3, w += 4) {
                const x = p[a], y = p[a + 1], z = p[a + 2], u = n[a], v = n[a + 1], t = n[a + 2];
                P[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
                N[w] = (e[0] * u + e[4] * v + e[8] * t) * k; N[w + 1] = (e[1] * u + e[5] * v + e[9] * t) * k; N[w + 2] = (e[2] * u + e[6] * v + e[10] * t) * k;
            }
            this.C.set(B.C, T.v * 4);
            T.v += B.N;
            if (performance.now() > end) return;
        }
        this.todo = null; this.n = T.v; this.items = T.list.length;
        this.mesh.position.set(T.x, T.y, T.z); this.mesh.updateMatrix(); this.mesh.updateMatrixWorld(true);
        this.geo.setDrawRange(0, T.v); this.mesh.visible = T.v > 0;
        if (T.v) for (const a of Object.values(this.geo.attributes)) { a.clearUpdateRanges(); a.addUpdateRange(0, T.v * a.itemSize); a.needsUpdate = true; }
    }
}
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

/** Flags (held along x = 0, flying out along +x) and, with `hung`, washing (held along the top). A metre each way; put() scales it. */
export class Cloth extends Copies {
    constructor(scene, capacity, name, { map = null, hung = false } = {}) {
        const u = { uT: { value: 0 }, uW: { value: 0 } }, mat = new THREE.MeshLambertMaterial({ name: 'Cloth', map, side: THREE.DoubleSide });
        mat.onBeforeCompile = (s) => {
            s.uniforms.uT = u.uT; s.uniforms.uW = u.uW;
            s.vertexShader = 'uniform float uT, uW; attribute float aPh;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
                { float ph = aPh; ${hung
        ? 'float d = -transformed.y; transformed.z += d * (uW * 0.75 + sin(uT * 2.6 + ph + transformed.x * 3.0) * (0.05 + 0.3 * uW)) * 0.8; transformed.y += d * d * uW * 0.22;'
        : 'float d = transformed.x; transformed.z += sin(d * 7.0 - uT * (3.0 + 7.0 * uW) + ph + transformed.y) * 0.11 * d * (0.35 + uW); float dr = 1.0 - smoothstep(0.03, 0.4, uW + 0.05 * sin(uT + ph)); transformed.x *= 1.0 - dr * 0.72; transformed.y -= d * dr * 0.75; transformed.z += dr * sin(d * 16.0 + ph) * 0.05;'} }`);
        };
        mat.customProgramCacheKey = () => `kaj_cloth_${hung ? 1 : 0}`;
        const geo = new THREE.PlaneGeometry(1, 1, hung ? 4 : 12, 5).translate(hung ? 0 : 0.5, -0.5, 0), ph = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aPh', ph);
        super(scene, geo, mat, capacity, name, { color: true, shadow: true });
        this.u = u; this.ph = ph;
    }
    put(x, y, z, ...rest) { if (this.n < this.capacity) this.ph.setX(this.n, hash(Math.round(x * 4) + Math.round(z * 4) * 1.7) * 6.28); super.put(x, y, z, ...rest); }
    end() { this.ph.needsUpdate = true; super.end(); }
    blow(t, wind) { this.u.uT.value = t % 1000; this.u.uW.value = Math.min(1, wind); }
}
/** The stars and stripes. */
export function usFlag() {
    const c = document.createElement('canvas'); c.width = 190; c.height = 100;
    const g = c.getContext('2d');
    for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f4f2ee' : '#a8192e'; g.fillRect(0, i * 100 / 13, 190, 100 / 13 + 1); }
    g.fillStyle = '#26295a'; g.fillRect(0, 0, 76, 54); g.fillStyle = '#fff';
    for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) { g.beginPath(); g.arc(6.3 + (r % 2 ? 6.3 : 0) + k * 12.6, 5.4 + r * 5.4, 2, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}
/** A board with something written on it, as a texture. lines: [text, y 0..1, size px, colour] */
export function lettering(lines, { w = 256, h = 160, back = '#f6f4ec', edge = null } = {}) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = back; g.fillRect(0, 0, w, h);
    if (edge) { g.strokeStyle = edge; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [t, y, s, col = '#111'] of lines) { g.font = `bold ${s}px Arial, sans-serif`; g.fillStyle = col; g.fillText(t, w / 2, y * h, w - 20); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}
/** Copies of a lettered board w x h m, its face at -z. */
export const boards = (scene, tex, w, h, n, name) => new Copies(scene, new THREE.PlaneGeometry(w, h).rotateY(Math.PI), new THREE.MeshLambertMaterial({ name: 'Board', map: tex, side: THREE.DoubleSide }), n, name);

/** Bits that fly: spawn({ x, y, z, vx, vy, vz, T (s), s (size), grow (m/s), g (gravity), drag (towards the wind, per s), c: [r, g, b], a, glow: not lit by the day, floor, land }). */
export class Bits {
    constructor(scene, name, { capacity = 600, puff = false, additive = false, far = 260 } = {}) { this.S = new Sprites(scene, { capacity, name, puff, additive, far }); this.list = []; this.max = capacity; }
    spawn(b) { if (this.list.length < this.max) { b.t = 0; this.list.push(b); } }
    update(dt, o) {
        const L = this.list, S = this.S;
        if (!L.length && !S.n) return;
        const l = 0.12 + 0.88 * o.light;
        S.begin(o.eye);
        for (let i = L.length - 1; i >= 0; i--) {
            const b = L[i];
            if ((b.t += dt) > b.T || (b.floor !== undefined && b.y < b.floor)) { if (b.land) b.land(b); L[i] = L[L.length - 1]; L.pop(); continue; }
            if (b.drag) { const k = Math.min(1, b.drag * dt), w = b.sail ?? 0.5; b.vx += (o.wind.x * w - b.vx) * k; b.vz += (o.wind.z * w - b.vz) * k; }
            if (b.g) b.vy -= b.g * dt;
            b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
            if (b.grow) b.s += b.grow * dt;
            const u = b.t / b.T, k = b.glow ? 1 : l;
            S.add(b.x, b.y, b.z, b.s, b.c[0] * k, b.c[1] * k, b.c[2] * k, b.a * Math.min(1, u * 9) * Math.min(1, (1 - u) * 1.6));
        }
        S.end();
    }
}
