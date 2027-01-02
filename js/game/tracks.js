/**
 * js/game/tracks.js
 *
 * What's left behind on the ground: tyre tracks and footprints in the snow (filled in again as more falls), ruts through a
 * lawn, and the wet lines you leave on dry road after a puddle. One instanced draw of flat marks that darken what's under
 * them, so they're lit as the ground is; each fades on its own kind's clock.
 *
 *   const tracks = new Tracks(scene, { ground(x, z, y), soft(x, z), pool(x, z) -> how deep a puddle });
 *   tracks.update(dt, { eye, cars, feet: [{ key, x, y, z, yaw, speed }], snow, snowing, wet, melt, fogFar })
 */
import * as THREE from 'three';
import { clamp } from './lifeKit.js';
import { anchorInstances } from './renderAnchor.js';

export const TRACKS = { MOST: 4200, CAR_RANGE: 75, FEET_RANGE: 32, LIFT: 0.022, STRIDE: 0.72, WET_FOR: 24, RUT_FOR: 420, SNOW_FOR: 900 };
export const KIND = { SNOW_TYRE: 0, SNOW_FOOT: 1, RUT: 2, WET_TYRE: 3, WET_FOOT: 4 };
/** What a wheel (or a foot) leaves here: a kind and how strong, or null. `damp`: how wet it is from the last puddle. */
export function trackKind({ foot, snow, soft, wet, damp }) {
    if (snow > (soft ? 0.14 : 0.3)) return { kind: foot ? KIND.SNOW_FOOT : KIND.SNOW_TYRE, k: clamp(0.35 + snow * 0.8) };
    if (soft) return foot ? null : { kind: KIND.RUT, k: 0.35 + 0.6 * clamp(wet) };
    return damp > 0.08 && wet < 0.55 ? { kind: foot ? KIND.WET_FOOT : KIND.WET_TYRE, k: clamp(damp) * (1 - wet) } : null;
}

const _m = new THREE.Matrix4(), _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();

export class Tracks {
    constructor(scene, env) {
        this.env = env;
        const n = TRACKS.MOST, g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
        this.info = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);      // kind, when it was made, how strong, how long it is
        g.setAttribute('aMark', this.info);
        this.u = { uClock: { value: new THREE.Vector3() }, uFar: { value: 220 } };
        this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
            name: 'GroundTracks', uniforms: this.u, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
            blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendEquation: THREE.AddEquation,
            vertexShader: `attribute vec4 aMark; varying vec2 vP; varying vec4 vM; varying float vD;
                void main() { vP = uv; vM = aMark; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
            fragmentShader: `varying vec2 vP; varying vec4 vM; varying float vD; uniform vec3 uClock; uniform float uFar;
                float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
                void main() {
                    float kind = floor(vM.x + 0.5), clock = kind < 1.5 ? uClock.x : kind < 2.5 ? uClock.y : uClock.z;
                    float age = clock - vM.y, left = 1.0 - smoothstep(0.55, 1.0, age);
                    if (left <= 0.0) discard;
                    vec2 q = vP * 2.0 - 1.0; float a; vec3 tint;
                    if (kind == 1.0 || kind == 4.0) {
                        // a sole and a heel
                        vec2 s = vec2(q.x * 0.5, q.y);
                        float sole = 1.0 - smoothstep(0.75, 1.0, length((s - vec2(0.0, 0.33)) / vec2(0.42, 0.62))), heel = 1.0 - smoothstep(0.75, 1.0, length((s + vec2(0.0, 0.66)) / vec2(0.34, 0.3)));
                        a = max(sole, heel);
                        if (kind == 1.0) a *= 0.85 + 0.15 * step(0.0, sin(q.y * 26.0));
                        tint = kind == 1.0 ? vec3(0.62, 0.68, 0.77) : vec3(0.72);
                    } else {
                        float along = vP.y * vM.w, edge = 1.0 - smoothstep(0.72, 1.0, abs(q.x));
                        if (kind == 0.0) { float lug = 0.5 + 0.5 * sin(along * 62.0 + abs(q.x) * 5.0); a = edge * (0.72 + 0.28 * lug); tint = vec3(0.6, 0.645, 0.72); }
                        else if (kind == 2.0) { a = edge * (0.6 + 0.4 * h(floor(vec2(vP.x * 5.0, along * 9.0)))); tint = vec3(0.56, 0.47, 0.36); }
                        else { a = edge * (0.75 + 0.25 * sin(along * 48.0)); tint = vec3(0.68); }
                    }
                    a *= vM.z * left * (1.0 - smoothstep(uFar * 0.6, uFar, vD));
                    gl_FragColor = vec4(mix(vec3(1.0), tint, a), 1.0);
                }`
        }), n);
        Object.assign(this.mesh, { name: 'ground_tracks', frustumCulled: false, matrixAutoUpdate: false, renderOrder: 1 });
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < n; i++) this.mesh.instanceMatrix.array.fill(0, i * 16, i * 16 + 16);
        anchorInstances(this.mesh);
        scene.add(this.mesh);
        this.next = 0; this.dirty = []; this.wheels = new WeakMap(); this.steps = new Map(); this.clock = [0, 0, 0]; this.count = [0, 0, 0, 0, 0];
    }

    _mark(kind, x0, z0, x1, z1, wide, k, y, len = Math.hypot(x1 - x0, z1 - z0)) {
        const G = this.env.ground, a = G(x0, z0, y), b = G(x1, z1, y);
        if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > 1 + len * 0.4) return;
        const dx = (x1 - x0) / (len || 1), dz = (z1 - z0) / (len || 1), sx = -dz * wide / 2, sz = dx * wide / 2, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        const side = G(mx + sx, mz + sz, y) - G(mx - sx, mz - sz, y);
        // along +z is back the way it came; across follows the ground's tilt
        _X.set(-sx * 2, Math.abs(side) < 0.2 ? -side : 0, -sz * 2); _Z.set(x0 - x1, a - b, z0 - z1); _Y.crossVectors(_Z, _X).normalize();
        if (_Y.y < 0) _Y.negate();
        const i = this.next;
        this.next = (i + 1) % TRACKS.MOST;
        _m.makeBasis(_X, _Y, _Z).setPosition(mx, Math.max((a + b) / 2, G(mx, mz, y)) + TRACKS.LIFT, mz);
        this.mesh.setMatrixAt(i, _m);
        this.info.setXYZW(i, kind, this.clock[kind < 2 ? 0 : kind === 2 ? 1 : 2], k, len);
        this.dirty.push(i);
        this.count[kind]++;
    }

    update(dt, o) {
        // the clocks: snow fills them in as it falls and as it thaws
        const C = this.clock;
        C[0] += dt * (1 / TRACKS.SNOW_FOR + 0.016 * clamp(o.snowing || 0) + (o.snow < 0.12 ? 0.05 : 0.004 * clamp(o.melt || 0)) + 0.004 * clamp(o.drift || 0));
        C[1] += dt * (1 / TRACKS.RUT_FOR + (o.snow > 0.3 ? 0.05 : 0)); C[2] += dt * (1 / TRACKS.WET_FOR + (o.wet > 0.6 ? 0.2 : 0));
        this.u.uClock.value.fromArray(C); this.u.uFar.value = Math.min(260, o.fogFar || 260);
        const E = o.eye, far = TRACKS.CAR_RANGE ** 2;
        for (const v of o.cars) {
            if (!v || !v.position || v.isPlane || (v.flight && v.flight.on) || v.airborne || (v.position.x - E.x) ** 2 + (v.position.z - E.z) ** 2 > far) continue;
            const sp = Math.abs(v.speed || 0);
            if (sp < 0.25) continue;
            let S = this.wheels.get(v);
            if (!S) this.wheels.set(v, S = Array.from({ length: 4 }, () => ({ x: NaN, z: 0, damp: 0 })));
            const yaw = v.yaw || 0, s = Math.sin(yaw), c = Math.cos(yaw), hw = (v.width || 1.9) * 0.4, hl = (v.wheelbase || (v.length || 4.5) * 0.58) / 2, step = Math.max(0.45, Math.min(2.4, sp * 0.11));
            for (let i = 0; i < 4; i++) {
                const lx = i & 1 ? hw : -hw, lz = i < 2 ? -hl : hl, x = v.position.x + lx * c + lz * s, z = v.position.z - lx * s + lz * c, W = S[i];
                const d = Math.hypot(x - W.x, z - W.z);
                if (!(d < 6)) { W.x = x; W.z = z; continue; }
                if (d < step) continue;
                const soft = this.env.soft(x, z);
                W.damp = !soft && o.wet > 0.08 && this.env.pool(x, z) > 0.3 ? 1 : soft ? 0 : Math.max(0, W.damp - d / 26);
                // (running straight, the back wheels go over what the front ones have done)
                const T = i > 1 && Math.abs(v.yawVel || 0) < 0.12 ? null : trackKind({ snow: o.snow, soft, wet: o.wet, damp: W.damp });
                if (T) this._mark(T.kind, W.x, W.z, x, z, 0.235, T.k, (v.position.y || 0) + 0.5);
                W.x = x; W.z = z;
            }
        }
        for (const f of o.feet || []) {
            let S = this.steps.get(f.key);
            if (!S) this.steps.set(f.key, S = { x: f.x, z: f.z, left: false, damp: 0 });
            S.seen = this.now = (this.now || 0) + 1;
            const d = Math.hypot(f.x - S.x, f.z - S.z);
            if (d > 3) { S.x = f.x; S.z = f.z; continue; }
            if (d < TRACKS.STRIDE * (f.speed > 3 ? 1.5 : 1)) continue;
            const soft = this.env.soft(f.x, f.z), dx = (f.x - S.x) / d, dz = (f.z - S.z) / d;
            S.damp = !soft && o.wet > 0.08 && this.env.pool(f.x, f.z) > 0.3 ? 1 : soft ? 0 : Math.max(0, S.damp - d / 9);
            const T = trackKind({ foot: true, snow: o.snow, soft, wet: o.wet, damp: S.damp });
            S.left = !S.left; S.x = f.x; S.z = f.z;
            if (!T) continue;
            const q = S.left ? -0.105 : 0.105, px = f.x - dz * q, pz = f.z + dx * q;
            this._mark(T.kind, px - dx * 0.15, pz - dz * 0.15, px + dx * 0.15, pz + dz * 0.15, 0.14, T.k, f.y + 0.4);
        }
        if (this.steps.size > 90) for (const [k, S] of this.steps) if (S.seen < this.now - 400) this.steps.delete(k);
        if (this.dirty.length) {
            const M = this.mesh.instanceMatrix, a = this.dirty[0], b = this.dirty[this.dirty.length - 1];
            M.clearUpdateRanges(); this.info.clearUpdateRanges();
            for (const [s, e] of a <= b ? [[a, b]] : [[a, TRACKS.MOST - 1], [0, b]]) { M.addUpdateRange(s * 16, (e - s + 1) * 16); this.info.addUpdateRange(s * 4, (e - s + 1) * 4); }
            M.needsUpdate = this.info.needsUpdate = true;
            this.dirty.length = 0;
        }
    }
}
