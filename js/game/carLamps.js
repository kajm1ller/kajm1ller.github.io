/**
 * js/game/carLamps.js
 *
 * The lamps on every car near you that come and go: brake lights, turn signals, hazards, reversing lights, the glare of
 * headlights coming at you, brake discs glowing from too many hard stops. Two instanced draws for all of them: the lens (on
 * the lamp itself) and its glow (always facing you). Cars are read, not told: traffic.js and highwayTraffic.js say where a
 * car's about to turn (`v.signal`, -1 left, 1 right), the rest is worked out from how it moves.
 *
 *   const lamps = new CarLamps(scene);
 *   lamps.update(dt, { cars, mine, eye, night, lit, field, flash })
 *   lamps.signal(dir) / hazard() / highBeam()     your own stalk and buttons
 *   lamps.blink(v, seconds)                       an alarm, a key fob: all four corners
 *   lamps.state(v)                                { brake, reverse, left, right, head } 0..1 now
 */
import * as THREE from 'three';
import { getModelGeometry } from './carModels.js';

export const LAMP = Object.freeze({
    MAX: 420, RANGE: 170,
    BLINK: 1.45,                     // flashes a second
    TURN_IN: 0.22, TURN_OUT: 0.07,   // rad of steer that arms and drops your signal
    DIM_AT: [18, 110]                // m: cars coming at you with your high beams on flash theirs
});
const RED = new THREE.Color(1, 0.035, 0.015), AMBER = new THREE.Color(1, 0.36, 0.015), WHITE = new THREE.Color(1, 0.96, 0.88), HOT = new THREE.Color(1, 0.22, 0.03);
const BEEPERS = new Set(['van', 'panelvan', 'minitruck', 'pickup']);
export const beepsBackingUp = (id) => BEEPERS.has(id) && id !== 'pickup';

/** Is the driver's foot on the brake: slowing harder than coasting does, or standing there in traffic. */
export function braking(speed, accel, { parked = false, engine = true } = {}) {
    if (parked || !engine) return false;
    return Math.abs(speed) < 0.35 || accel * Math.sign(speed || 1) < -1.1;
}

/** Your turn signal: on until the wheel has gone round and come back. */
export class Stalk {
    constructor() { this.dir = 0; this.armed = false; this.hazard = false; }
    press(dir) { this.dir = this.dir === dir ? 0 : dir; this.armed = false; return this.dir; }
    /** `steer`: the front wheels, + left. */
    step(steer) {
        if (!this.dir) return;
        const k = -steer * this.dir;       // (+ : turned the way it's signalling)
        if (k > LAMP.TURN_IN) this.armed = true;
        else if (this.armed && k < LAMP.TURN_OUT) { this.dir = 0; this.armed = false; }
    }
}

const _places = new Map();
/** Where a model's lamps are, in the car's frame: { tail: [L, R], head: [L, R], top }, each { x, y, z, w, h }. */
export function lampPlaces(id) {
    if (_places.has(id)) return _places.get(id);
    const G = getModelGeometry(id), out = { tail: [], head: [], top: null, disc: [] };
    for (const k of ['tail', 'head']) {
        const g = G.parts[k];
        if (!g) continue;
        const P = g.attributes.position.array, ix = g.index ? g.index.array : null, n = ix ? ix.length : P.length / 3, back = k === 'tail' ? 1 : -1;
        for (const side of [-1, 1]) {
            const b = [1e9, -1e9, 1e9, -1e9];
            let z = -1e9;
            for (let i = 0; i < n; i++) { const j = (ix ? ix[i] : i) * 3; if (P[j] * side > 0) z = Math.max(z, P[j + 2] * back); }
            // (only what faces back or ahead: a lamp wrapped round the corner runs along the side too)
            for (let i = 0; i < n; i++) {
                const j = (ix ? ix[i] : i) * 3;
                if (P[j] * side <= 0 || P[j + 2] * back < z - 0.14) continue;
                b[0] = Math.min(b[0], P[j]); b[1] = Math.max(b[1], P[j]); b[2] = Math.min(b[2], P[j + 1]); b[3] = Math.max(b[3], P[j + 1]);
            }
            // (one bar right across the back has corners only at its ends)
            if (b[1] >= b[0] && b[1] - b[0] < 0.02) b[side < 0 ? 1 : 0] = side * 0.05;
            if (b[1] > b[0]) out[k].push({ x: (b[0] + b[1]) / 2, y: (b[2] + b[3]) / 2, z: (z + 0.012) * back, w: Math.max(0.08, (b[1] - b[0]) * 0.92), h: Math.max(0.05, Math.min(0.34, (b[3] - b[2]) * 0.86)), side });
        }
    }
    const W = G.windows && G.windows.back;
    if (W) {
        // the third brake light: along the top of the back window
        const u = (W.u0 + W.u1) / 2, v = W.v1 - 0.03, p = W.origin.clone().addScaledVector(W.U, u).addScaledVector(W.V, v).addScaledVector(W.N, 0.015);
        out.top = { x: 0, y: p.y, z: p.z, w: 0.3, h: 0.03 };
    }
    for (const w of G.wheels) out.disc.push({ x: w.x, y: w.y, z: w.z, steer: !!w.steer, side: Math.sign(w.x) });
    _places.set(id, out);
    return out;
}

const VERT = (halo) => `
    attribute vec3 aCol; attribute vec2 aSize; attribute vec3 aFace;
    varying vec2 vP; varying vec3 vCol; varying float vFog;
    uniform float uNear, uFar;
    void main() {
        vP = position.xy * 2.0;
        vec4 at = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
        vec3 face = normalize(mat3(modelViewMatrix) * aFace);
        float d = length(at.xyz), see = dot(face, -at.xyz / max(d, 0.01));
        vFog = 1.0 - smoothstep(uNear, uFar, d);
        ${halo ? `
        vCol = aCol * smoothstep(-0.05, 0.55, see);
        // (pulled towards the eye a little so the car it's on doesn't cut it in half)
        vec4 p = at; p.xyz += normalize(-at.xyz) * min(0.35, d * 0.1);
        p.xy += position.xy * aSize * (1.0 + d * 0.012);
        gl_Position = projectionMatrix * p;` : `
        vCol = aCol * smoothstep(-0.1, 0.1, see);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);`}
    }`;
const FRAG = (halo) => `
    varying vec2 vP; varying vec3 vCol; varying float vFog;
    void main() {
        ${halo ? 'float r = length(vP); float a = pow(max(0.0, 1.0 - r), 2.6);'
        : 'vec2 q = abs(vP); float a = smoothstep(1.0, 0.72, q.x) * smoothstep(1.0, 0.6, q.y);'}
        gl_FragColor = vec4(vCol * a * vFog, 0.0);
        #include <colorspace_fragment>
    }`;

function batch(scene, halo) {
    const geo = new THREE.PlaneGeometry(1, 1), n = LAMP.MAX;
    const at = (name, size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    const col = at('aCol', 3), size = at('aSize', 2), face = at('aFace', 3);
    const mat = new THREE.ShaderMaterial({
        name: halo ? 'CarLampGlow' : 'CarLampLens', transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
        // (adds light, leaves the picture's alpha alone: photoFx.js keeps what mirrors what there)
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        uniforms: { uNear: { value: 200 }, uFar: { value: 900 } }, vertexShader: VERT(halo), fragmentShader: FRAG(halo)
    });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = halo ? 'car_lamp_glow' : 'car_lamp_lens';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.renderOrder = 5;
    scene.add(mesh);
    return { mesh, mat, col, size, face };
}

const _car = new THREE.Matrix4(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _f = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _one = new THREE.Vector3(1, 1, 1);

export class CarLamps {
    constructor(scene) {
        this.scene = scene;
        this.lens = batch(scene, false);
        this.glow = batch(scene, true);
        this.stalk = new Stalk();
        this.high = false;
        this.t = 0;
        this.cars = new WeakMap();
        this.n = 0;
        this.onRelay = null;       // (on: bool) your signal's relay going over
        this.onBeep = null;        // (v, metres) a truck backing up
        this._relay = false;
    }

    signal(dir) { this.stalk.hazard = false; return this.stalk.press(dir); }
    hazard(on = !this.stalk.hazard) { this.stalk.hazard = on; this.stalk.dir = 0; return on; }
    highBeam(on = !this.high) { return (this.high = on); }
    blink(v, seconds, rate = LAMP.BLINK) { const S = this._state(v); S.alarm = seconds; S.rate = rate; S.alarmT = 0; }
    state(v) { return this._state(v); }

    _state(v) {
        let S = this.cars.get(v);
        if (!S) this.cars.set(v, S = { v: v.speed || 0, a: 0, brake: 0, reverse: 0, left: 0, right: 0, head: 0, alarm: 0, rate: 1, alarmT: 0, flash: 0, cool: Math.random() * 4, beep: 0, off: Math.random(), t3: 0 });
        return S;
    }

    _add(P, face, col, k, halo) {
        const L = this.lens, G = this.glow;
        if (this.n >= LAMP.MAX) return;
        const i = this.n++;
        _p.set(P.x, P.y, P.z).applyMatrix4(_car);
        _f.set(0, 0, face).transformDirection(_car);
        const E = _car.elements;
        _m.set(E[0] * P.w, E[4] * P.h, _f.x, _p.x, E[1] * P.w, E[5] * P.h, _f.y, _p.y, E[2] * P.w, E[6] * P.h, _f.z, _p.z, 0, 0, 0, 1);
        L.mesh.setMatrixAt(i, _m); G.mesh.setMatrixAt(i, _m);
        L.face.setXYZ(i, _f.x, _f.y, _f.z); G.face.setXYZ(i, _f.x, _f.y, _f.z);
        L.col.setXYZ(i, col.r * k * 1.7, col.g * k * 1.7, col.b * k * 1.7);
        const g = k * halo.k;
        G.col.setXYZ(i, col.r * g, col.g * g, col.b * g);
        G.size.setXY(i, halo.r, halo.r);
    }

    /**
     * @param {object} o { cars, mine, eye, night 0..1, lit (headlights are on), field (lampField.js: the brake lights' red on the road, or null), fogFar, clock }
     */
    update(dt, o) {
        const { mine, eye } = o, night = o.night || 0, at = this.glow.mesh.position.set(Math.round(eye.x), Math.round(eye.y), Math.round(eye.z));
        this.t += dt;
        this.n = 0;
        const R2 = LAMP.RANGE * LAMP.RANGE;
        // (by day a lamp is a bright lens with hardly a glow round it; at night it blooms)
        const glowK = 0.16 + 0.5 * night, lensK = 0.5 + 0.5 * night;
        for (const v of o.cars) {
            if (!v || !v.position || v.isPlane || v.burnt) continue;
            const dx = v.position.x - eye.x, dz = v.position.z - eye.z, d2 = dx * dx + dz * dz;
            if (d2 > R2) continue;
            const S = this._state(v), me = v === mine, sp = v.speed || 0;
            if (dt > 0) {
                // (the far ones are only moved every few frames: how fast they slow is smoothed over that)
                S.a += ((sp - S.v) / dt - S.a) * Math.min(1, dt * (me ? 14 : 6));
                S.v = sp;
            }
            const dead = v.driverDead || v.wrecked || (v.driverGone && !v.isPlayer && !me), flat = !!(v.mech && v.mech.parts.battery && v.mech.parts.battery.cond <= 0);
            const engine = v.engineOn !== false, B = v.brokenLights || null;
            let brake = me ? (v.inputBrake > 0.08 && sp > -0.4 ? 1 : 0) : !dead && braking(sp, S.a, { parked: v.isParked && !engine, engine }) ? 1 : 0;
            // (held for a moment: a foot doesn't flutter)
            if (brake) S.t3 = 0.18; else if (!me && (S.t3 -= dt) > 0) brake = 1;
            const rev = engine && !dead && (sp < -0.25 || (me && v.gear < 0 && v.inputBrake > 0.08)) ? 1 : 0;
            if (me && rev) brake = sp < -0.25 && v.inputThrottle > 0.05 ? 1 : 0;
            const to = (key, want, up, down) => { S[key] += Math.max(-dt * down, Math.min(dt * up, want - S[key])); };
            to('brake', flat ? 0 : brake, 14, 9); to('reverse', flat ? 0 : rev, 9, 7);
            // ---- signals ----
            let L = 0, Rr = 0, phase = (this.t * LAMP.BLINK + (me ? 0 : S.off)) % 1 < 0.52;
            if (me) {
                this.stalk.step(v.steerAngle || 0);
                if (this.stalk.hazard) L = Rr = 1; else if (this.stalk.dir < 0) L = 1; else if (this.stalk.dir > 0) Rr = 1;
            } else if (v.hazards || (v.wreck && !v.isParked && !v.burnt)) L = Rr = 1;
            else if (!dead && v.signal) { if (v.signal < 0) L = 1; else Rr = 1; }
            if (S.alarm > 0) { S.alarm -= dt; S.alarmT += dt; L = Rr = 1; phase = (S.alarmT * S.rate) % 1 < 0.5; }
            to('left', L && phase && !flat ? 1 : 0, 16, 9); to('right', Rr && phase && !flat ? 1 : 0, 16, 9);
            if (me) { const on = !!(L || Rr) && phase && engine; if (on !== this._relay) { this._relay = on; if (this.onRelay) this.onRelay(on); } }
            // ---- headlights, and the other drivers telling you yours are too bright ----
            const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), dist = Math.sqrt(d2);
            S.cool -= dt;
            if (!me && this.high && o.lit && mine && !dead && engine && !v.isParked && S.cool <= 0 && dist > LAMP.DIM_AT[0] && dist < LAMP.DIM_AT[1] && (-dx * fx - dz * fz) / dist > 0.94 && Math.sin(mine.yaw) * fx + Math.cos(mine.yaw) * fz > 0.85) { S.flash = 0.9; S.cool = 9 + Math.random() * 6; }
            if (S.flash > 0) S.flash -= dt;
            const wink = S.flash > 0 && (S.flash > 0.62 || S.flash < 0.34);
            to('head', (o.lit && !flat && !v.driverDead && !(v.isParked && !engine)) ? 1 : 0, 3, 3);
            if (beepsBackingUp(v.modelId) && rev) { S.beep -= dt; if (S.beep <= 0) { S.beep = 1; if (this.onBeep) this.onBeep(v, dist); } } else S.beep = 0.2;

            const hot = v.brakeT > 430 ? Math.min(1, (v.brakeT - 430) / 260) : 0;
            if (S.brake + S.reverse + S.left + S.right + S.head + hot < 0.01) continue;

            const P = lampPlaces(v.modelId || 'civic');
            if (v.mesh && v.mesh.parent) { v.mesh.updateWorldMatrix(true, false); _car.copy(v.mesh.matrixWorld); }
            else _car.compose(_p.set(v.position.x, v.position.y || 0, v.position.z), _q.setFromEuler(_e.set(v.groundPitch || 0, v.yaw || 0, v.groundRoll || 0)), _one);
            _car.elements[12] -= at.x; _car.elements[13] -= at.y; _car.elements[14] -= at.z;
            for (const T of P.tail) {
                const gone = B && B[T.side < 0 ? 'tailL' : 'tailR'], sig = T.side < 0 ? S.left : S.right;
                if (gone) continue;
                const run = S.head * night * 0.35;       // (the tail lamps themselves, lit with the headlights)
                if (S.brake > 0.01 || run > 0.01) this._add(T, 1, RED, Math.max(run, S.brake) * lensK, { k: glowK * (S.brake > 0.1 ? 1 : 0.5), r: 0.5 + 0.55 * S.brake });
                // the outer third signals, the inner third reverses
                const w = T.w * 0.36;
                if (sig > 0.01) this._add({ x: T.x + T.side * (T.w - w) / 2, y: T.y, z: T.z + 0.01, w, h: T.h }, 1, AMBER, sig * (0.75 + 0.25 * night), { k: glowK * 1.1, r: 0.95 });
                if (S.reverse > 0.01) this._add({ x: T.x - T.side * (T.w - w) / 2, y: T.y - T.h * 0.2, z: T.z + 0.01, w, h: T.h * 0.55 }, 1, WHITE, S.reverse * (0.7 + 0.3 * night), { k: glowK, r: 0.8 });
            }
            if (P.top && S.brake > 0.01) this._add(P.top, 1, RED, S.brake * lensK, { k: glowK * 0.5, r: 0.5 });
            for (const H of P.head) {
                const gone = B && B[H.side < 0 ? 'headL' : 'headR'], sig = H.side < 0 ? S.left : S.right, w = Math.min(0.16, H.w * 0.4);
                const beam = me && this.high ? 1.9 : wink ? 2.4 : 1;
                if (!gone && S.head > 0.01) this._add(H, -1, WHITE, S.head * (0.3 + 0.7 * night) * Math.min(1.5, beam), { k: (0.1 + 0.42 * night) * beam, r: (0.9 + 0.7 * night) * Math.sqrt(beam) });
                if (sig > 0.01) this._add({ x: H.x + H.side * (H.w - w) / 2, y: H.y - H.h * 0.2, z: H.z - 0.01, w, h: H.h * 0.6 }, -1, AMBER, sig * (0.75 + 0.25 * night), { k: glowK, r: 0.85 });
            }
            if (hot > 0) for (const D of P.disc) if (D.steer) {
                // (edge on, seen past the rim: a glow in the wheel, not a lens)
                this._add({ x: D.x + D.side * 0.11, y: D.y, z: D.z, w: 0.001, h: 0.001 }, 0.0001, HOT, hot, { k: 0.75, r: 0.55 });
            }
            if (o.field && night > 0.3 && dist < 45 && S.brake > 0.2) {
                // the red they throw on the road behind
                const l = this._red || (this._red = { range: 9, decay: 1.4, cone: -0.2, soft: 0.5, flat: 9 }), back = (v.length || 4.5) / 2 + 0.25, k = 5 * S.brake * night * (1 - dist / 45);
                l.x = v.position.x - fx * back; l.y = (v.position.y || 0) + 0.75; l.z = v.position.z - fz * back;
                l.r = RED.r * k; l.g = RED.g * k; l.b = RED.b * k; l.dx = -fx * 0.9; l.dz = -fz * 0.9;
                o.field.add(l);
            }
        }
        for (const b of [this.lens, this.glow]) {
            b.mesh.position.copy(at);
            b.mesh.count = this.n;
            b.mesh.visible = this.n > 0;
            b.mesh.updateMatrix(); b.mesh.updateMatrixWorld(true);
            b.mat.uniforms.uFar.value = Math.max(60, o.fogFar || 900);
            b.mat.uniforms.uNear.value = b.mat.uniforms.uFar.value * 0.25;
            if (!this.n) continue;
            for (const [a, s] of [[b.mesh.instanceMatrix, 16], [b.col, 3], [b.size, 2], [b.face, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * s); a.needsUpdate = true; }
        }
    }
}
