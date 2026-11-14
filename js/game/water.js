/**
 * js/game/water.js
 *
 * The town's ponds, retention basins, quarries and streams (OSM2World's WATER surfaces in /mapfinal, ~1.7 km^2):
 *   - looks: the static photo texture is replaced by a live surface: wind waves (several directional swells and two
 *     octaves of fine ripples, as a normal field), real sun glints and sky reflection off a low-roughness surface,
 *     murky green-brown body colour (Bowling Green's ponds), and ripple rings wherever something disturbs it
 *     (ripple(x, z, strength): swimming strokes, splashes, bullets, a sinking car)
 *   - shape: the map is flat, so each water body gets its depth from how far a point is from its shore (a gently
 *     shelving bank to MAX_DEPTH in the middle), found per body on demand by a flood fill over 2 m cells
 *   - queries for the physics in game.html: surfaceAt(x, z) (the surface height, or null on dry land) and
 *     depthAt(x, z) (to the bed); swimming, diving, drowning and sinking cars use them
 *   - splashes: white spray particles that arc and fall back, plus a synthesized splash sound
 *
 *   const water = new WaterSystem(scene, mapTiles, { audio: () => audioCtx });
 *   water.update(dt, camera)     each frame
 */
import * as THREE from 'three';

export const WATER_CONFIG = Object.freeze({
    CELL: 2,                 // m: depth flood-fill cells
    SHELF: 0.28,             // m of depth per m from the shore
    MIN_DEPTH: 0.5,
    MAX_DEPTH: 4.5,
    BIN: 48,                 // m: triangle lookup bins
    RIPPLES: 16,
    SPRAY: 700               // spray particles in the pool
});

const WATER_TEXTURE = /Water/i;

const WATER_VERTEX_HEAD = /* glsl */`
varying vec3 vWaterPos;
`;
const WATER_FRAG_HEAD = /* glsl */`
uniform float uWaterTime;
uniform vec4 uRipples[${WATER_CONFIG.RIPPLES}];
varying vec3 vWaterPos;
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(wHash(i), wHash(i + vec2(1, 0)), u.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), u.x), u.y);
}
// gradient (dH/dx, dH/dz) of the water's height field at p
vec2 waterGrad(vec2 p, float t) {
    vec2 g = vec2(0.0);
    // directional swells: direction, wavelength (m), amplitude (m), speed (m/s)
    const int N = 6;
    vec4 W[N];
    W[0] = vec4(normalize(vec2(1.0, 0.35)), 6.0, 0.035);
    W[1] = vec4(normalize(vec2(0.8, -0.6)), 3.7, 0.025);
    W[2] = vec4(normalize(vec2(-0.3, 1.0)), 2.3, 0.018);
    W[3] = vec4(normalize(vec2(0.95, 0.1)), 1.4, 0.010);
    W[4] = vec4(normalize(vec2(-0.7, -0.7)), 0.9, 0.006);
    W[5] = vec4(normalize(vec2(0.2, -1.0)), 0.55, 0.004);
    for (int i = 0; i < N; i++) {
        float k = 6.2831853 / W[i].z;
        float c = sqrt(9.81 / k);                 // deep-water wave speed
        float ph = k * (dot(W[i].xy, p) - c * t);
        g += W[i].xy * (W[i].w * k * cos(ph));
    }
    // fine wind ripples (two octaves of drifting noise, gradient by differences)
    vec2 q = p * 1.7 + vec2(t * 0.35, t * 0.22);
    float e = 0.08;
    float n0 = wNoise(q), nx = wNoise(q + vec2(e, 0.0)), nz = wNoise(q + vec2(0.0, e));
    g += vec2(nx - n0, nz - n0) / e * 0.012;
    vec2 q2 = p * 4.3 - vec2(t * 0.6, -t * 0.4);
    float m0 = wNoise(q2), mx = wNoise(q2 + vec2(e, 0.0)), mz = wNoise(q2 + vec2(0.0, e));
    g += vec2(mx - m0, mz - m0) / e * 0.005;
    // ripple rings: (x, z, start time, strength)
    for (int i = 0; i < ${WATER_CONFIG.RIPPLES}; i++) {
        vec4 r = uRipples[i];
        float age = t - r.z;
        if (r.w <= 0.0 || age < 0.0 || age > 6.0) continue;
        vec2 d = p - r.xy;
        float dist = length(d) + 1e-4;
        float front = age * 1.6;                     // the ring spreads at 1.6 m/s
        float x = dist - front;
        float env = r.w * exp(-age * 0.9) * exp(-x * x * 1.5) / (1.0 + dist * 0.6);
        g += (d / dist) * env * 6.0 * cos(x * 7.0);
    }
    return g;
}
`;

function makeWaterMaterial(uniforms) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x24392a, roughness: 0.07, metalness: 0.0, envMapIntensity: 0.8 });
    mat.name = 'water_surface';
    mat.side = THREE.DoubleSide;           // from below too (diving)
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -1;
    mat.userData.grassBlocker = true;
    mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = WATER_VERTEX_HEAD + shader.vertexShader.replace(
            '#include <worldpos_vertex>',
            '#include <worldpos_vertex>\n    vWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );
        shader.fragmentShader = WATER_FRAG_HEAD + shader.fragmentShader
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    {
        vec2 wg = waterGrad(vWaterPos.xz, uWaterTime);
        vec3 nW = normalize(vec3(-wg.x, 1.0, -wg.y));
        vec3 nV = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        normal = gl_FrontFacing ? nV : -nV;
    }`)
            .replace('#include <color_fragment>', `#include <color_fragment>
    {
        // a little lighter where the surface faces up the swell, darker in the troughs' shadow side
        vec2 wg2 = waterGrad(vWaterPos.xz * 0.5, uWaterTime * 0.7);
        diffuseColor.rgb *= 0.92 + 0.5 * clamp(wg2.x + wg2.y, -0.15, 0.15);
    }`);
    };
    mat.customProgramCacheKey = () => 'kaj-water-v1';
    return mat;
}

function sprayTexture() {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.4, 'rgba(235,245,255,0.6)');
    grd.addColorStop(1, 'rgba(235,245,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

export class WaterSystem {
    /**
     * @param {THREE.Scene} scene
     * @param {THREE.Mesh[]} tiles the map's tile meshes (their water material is swapped for the live one)
     * @param {{ audio?: () => AudioContext|null }} [opts]
     */
    constructor(scene, tiles, opts = {}) {
        this.scene = scene;
        this.opts = opts;
        this.time = 0;
        this.uniforms = {
            uWaterTime: { value: 0 },
            uRipples: { value: Array.from({ length: WATER_CONFIG.RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0)) }
        };
        this._rippleNext = 0;
        this.material = makeWaterMaterial(this.uniforms);
        this.bins = new Map();       // bin key -> Float32Array-ish list of triangles [x0, z0, x1, z1, x2, z2, y]
        this.triangles = 0;
        this._depthCells = new Map(); // cell key -> distance from the shore (cells)
        this._dryCells = new Set();
        this._swapAndCollect(tiles || []);
        this._buildSpray();
    }

    _swapAndCollect(tiles) {
        const B = WATER_CONFIG.BIN;
        const isWater = (m) => !!m && (/WATER/.test(m.name || '') || WATER_TEXTURE.test((m.map && m.map.userData && m.map.userData.sourceUrl) || ''));
        for (const tile of tiles) {
            if (!tile || !tile.isMesh || !tile.geometry) continue;
            const mats = Array.isArray(tile.material) ? tile.material : [tile.material];
            const waterIdx = new Set();
            mats.forEach((m, i) => { if (isWater(m)) waterIdx.add(i); });
            if (!waterIdx.size) continue;
            if (Array.isArray(tile.material)) tile.material = tile.material.map((m, i) => (waterIdx.has(i) ? this.material : m));
            else tile.material = this.material;
            // collect the water triangles (world x / z, and their height)
            const geo = tile.geometry;
            const pos = geo.getAttribute('position');
            const idx = geo.index;
            if (!pos) continue;
            tile.updateMatrixWorld(true);
            const M = tile.matrixWorld.elements;
            const P = (i, out) => {
                const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
                out[0] = M[0] * x + M[4] * y + M[8] * z + M[12];
                out[1] = M[1] * x + M[5] * y + M[9] * z + M[13];
                out[2] = M[2] * x + M[6] * y + M[10] * z + M[14];
                return out;
            };
            const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
            const groups = geo.groups.length ? geo.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
            for (const gr of groups) {
                if (!waterIdx.has(gr.materialIndex || 0)) continue;
                for (let k = gr.start; k + 2 < gr.start + gr.count; k += 3) {
                    const i0 = idx ? idx.getX(k) : k, i1 = idx ? idx.getX(k + 1) : k + 1, i2 = idx ? idx.getX(k + 2) : k + 2;
                    P(i0, a); P(i1, b); P(i2, c);
                    const tri = [a[0], a[2], b[0], b[2], c[0], c[2], (a[1] + b[1] + c[1]) / 3];
                    const area = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]));
                    if (area < 1e-6) continue;
                    const minX = Math.min(a[0], b[0], c[0]), maxX = Math.max(a[0], b[0], c[0]);
                    const minZ = Math.min(a[2], b[2], c[2]), maxZ = Math.max(a[2], b[2], c[2]);
                    for (let bx = Math.floor(minX / B); bx <= Math.floor(maxX / B); bx++) {
                        for (let bz = Math.floor(minZ / B); bz <= Math.floor(maxZ / B); bz++) {
                            const key = bx * 100003 + bz;
                            let l = this.bins.get(key);
                            if (!l) this.bins.set(key, (l = []));
                            l.push(tri);
                        }
                    }
                    this.triangles++;
                }
            }
        }
    }

    /** The water's surface height at (x, z), or null on dry land. */
    surfaceAt(x, z) {
        const B = WATER_CONFIG.BIN;
        const l = this.bins.get(Math.floor(x / B) * 100003 + Math.floor(z / B));
        if (!l) return null;
        for (const t of l) {
            const d = (t[3] - t[5]) * (t[0] - t[4]) + (t[4] - t[2]) * (t[1] - t[5]);
            const l1 = ((t[3] - t[5]) * (x - t[4]) + (t[4] - t[2]) * (z - t[5])) / d;
            if (l1 < -1e-4) continue;
            const l2 = ((t[5] - t[1]) * (x - t[4]) + (t[0] - t[4]) * (z - t[5])) / d;
            if (l2 < -1e-4 || 1 - l1 - l2 < -1e-4) continue;
            return t[6];
        }
        return null;
    }

    /** Depth to the bed at (x, z) (0 on dry land): shelving from the shore, MAX_DEPTH in the middle. */
    depthAt(x, z) {
        const C = WATER_CONFIG.CELL;
        const cx = Math.floor(x / C), cz = Math.floor(z / C);
        const key = cx * 1000003 + cz;
        if (this._dryCells.has(key)) return 0;
        let d = this._depthCells.get(key);
        if (d === undefined) {
            if (this.surfaceAt((cx + 0.5) * C, (cz + 0.5) * C) === null) { this._dryCells.add(key); return 0; }
            this._floodBody(cx, cz);
            d = this._depthCells.get(key) || 1;
        }
        const C2 = WATER_CONFIG;
        return Math.max(C2.MIN_DEPTH, Math.min(C2.MAX_DEPTH, d * C * C2.SHELF));
    }

    /** Flood-fills the water body containing cell (cx, cz) and gives each cell its distance from the shore. */
    _floodBody(cx, cz) {
        const C = WATER_CONFIG.CELL, LIMIT = 60000;
        const isWet = (x, z) => {
            const k = x * 1000003 + z;
            if (this._dryCells.has(k)) return false;
            if (this._depthCells.has(k)) return true;
            const wet = this.surfaceAt((x + 0.5) * C, (z + 0.5) * C) !== null;
            if (!wet) this._dryCells.add(k);
            return wet;
        };
        // 1. the body's cells
        const cells = [[cx, cz]];
        const seen = new Set([cx * 1000003 + cz]);
        for (let i = 0; i < cells.length && cells.length < LIMIT; i++) {
            const [x, z] = cells[i];
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = x + dx, nz = z + dz, k = nx * 1000003 + nz;
                if (seen.has(k)) continue;
                seen.add(k);
                if (isWet(nx, nz)) cells.push([nx, nz]);
            }
        }
        // 2. distance from the shore: a BFS out from the cells that touch dry land
        const dist = new Map();
        const queue = [];
        for (const [x, z] of cells) {
            const k = x * 1000003 + z;
            if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !seen.has((x + dx) * 1000003 + z + dz) || this._dryCells.has((x + dx) * 1000003 + z + dz))) {
                dist.set(k, 1);
                queue.push([x, z]);
            }
        }
        for (let i = 0; i < queue.length; i++) {
            const [x, z] = queue[i];
            const d = dist.get(x * 1000003 + z);
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const k = (x + dx) * 1000003 + z + dz;
                if (!seen.has(k) || dist.has(k) || this._dryCells.has(k)) continue;
                dist.set(k, d + 1);
                queue.push([x + dx, z + dz]);
            }
        }
        for (const [k, d] of dist) this._depthCells.set(k, d);
        for (const [x, z] of cells) { const k = x * 1000003 + z; if (!this._depthCells.has(k)) this._depthCells.set(k, 1); }
    }

    /** A ripple ring spreading from (x, z); strength ~0.02 (a stroke) .. 0.3 (a car going in). */
    ripple(x, z, strength = 0.05) {
        const r = this.uniforms.uRipples.value[this._rippleNext];
        r.set(x, z, this.time, strength);
        this._rippleNext = (this._rippleNext + 1) % WATER_CONFIG.RIPPLES;
    }

    // ---- spray ----
    _buildSpray() {
        const n = WATER_CONFIG.SPRAY;
        this._spray = { pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), life: new Float32Array(n), next: 0 };
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this._spray.pos, 3).setUsage(THREE.DynamicDrawUsage));
        const mat = new THREE.PointsMaterial({ size: 0.16, map: sprayTexture(), transparent: true, depthWrite: false, color: 0xf2f8ff, opacity: 0.85, sizeAttenuation: true });
        this.sprayPoints = new THREE.Points(geo, mat);
        this.sprayPoints.frustumCulled = false;
        this.sprayPoints.name = 'water_spray';
        for (let i = 0; i < n; i++) this._spray.pos[i * 3 + 1] = -1e4;
        if (this.scene) this.scene.add(this.sprayPoints);
    }

    /**
     * A splash at (x, y, z): `size` ~0.3 (a hand) .. 1 (a person jumping in) .. 3 (a car). Spray, a ripple ring and
     * the sound (if `sound` and an audio context is around).
     */
    splash(x, y, z, size = 1, sound = true) {
        const S = this._spray, n = WATER_CONFIG.SPRAY;
        const count = Math.min(220, Math.round(18 + size * 50));
        for (let k = 0; k < count; k++) {
            const i = S.next;
            S.next = (S.next + 1) % n;
            const a = Math.random() * Math.PI * 2, r = Math.random() * 0.25 * size;
            S.pos[i * 3] = x + Math.cos(a) * r;
            S.pos[i * 3 + 1] = y + 0.02;
            S.pos[i * 3 + 2] = z + Math.sin(a) * r;
            const out = (0.6 + Math.random() * 1.6) * Math.sqrt(size);
            S.vel[i * 3] = Math.cos(a) * out;
            S.vel[i * 3 + 1] = (1.5 + Math.random() * 3.2) * Math.sqrt(size);
            S.vel[i * 3 + 2] = Math.sin(a) * out;
            S.life[i] = 0.6 + Math.random() * 0.8;
        }
        this.ripple(x, z, Math.min(0.35, 0.03 + size * 0.07));
        if (sound) this.splashSound(size);
    }

    /** A splash's sound: a burst of filtered noise, bigger and lower for a bigger splash. */
    splashSound(size = 1, gain = 1) {
        const ctx = this.opts.audio ? this.opts.audio() : null;
        if (!ctx) return;
        try {
            const dur = 0.25 + Math.min(1.2, size * 0.35);
            const len = Math.floor(ctx.sampleRate * dur);
            const buf = ctx.createBuffer(1, len, ctx.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) {
                const t = i / len;
                // a sharp slap, then bubbling patter
                d[i] = (Math.random() * 2 - 1) * (Math.exp(-t * 18) + 0.35 * Math.exp(-t * 4) * (0.5 + 0.5 * Math.sin(i * 0.013 + Math.random())));
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const f = ctx.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = Math.max(700, 4200 - size * 900);
            const g = ctx.createGain();
            g.gain.value = Math.min(0.5, 0.12 + 0.12 * size) * gain;
            src.connect(f).connect(g).connect(ctx.destination);
            src.start();
        } catch (e) { /* audio is optional */ }
    }

    update(dt, camera) {
        this.time += dt;
        this.uniforms.uWaterTime.value = this.time;
        const S = this._spray, n = WATER_CONFIG.SPRAY;
        let any = false;
        for (let i = 0; i < n; i++) {
            if (S.life[i] <= 0) continue;
            any = true;
            S.life[i] -= dt;
            S.vel[i * 3 + 1] -= 9.81 * dt;
            S.pos[i * 3] += S.vel[i * 3] * dt;
            S.pos[i * 3 + 1] += S.vel[i * 3 + 1] * dt;
            S.pos[i * 3 + 2] += S.vel[i * 3 + 2] * dt;
            if (S.life[i] <= 0 || S.pos[i * 3 + 1] < -1.5) { S.life[i] = 0; S.pos[i * 3 + 1] = -1e4; }
        }
        if (any || this._sprayWas) this.sprayPoints.geometry.attributes.position.needsUpdate = true;
        this._sprayWas = any;
    }

    getStats() {
        return { triangles: this.triangles, bins: this.bins.size, bodiesCells: this._depthCells.size };
    }
}
