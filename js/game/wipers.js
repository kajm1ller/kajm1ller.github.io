/**
 * js/game/wipers.js
 *
 * Windshield wipers on the cars near you (one instanced draw for all of them) that switch themselves on when it rains or
 * snows: now and then in a drizzle, steadily in rain, fast in a storm; when it stops they finish their stroke and park. On
 * the car you're in the rain beads on the glass, and the blades wipe it off (each spot's drops are as old as the time since
 * a blade last went over it).
 *
 *   const w = new Wipers(scene);  w.update(dt, { cars, mine, rain, eye });
 */
import * as THREE from 'three';
import { getModelGeometry } from './carModels.js';

export const WIPERS = {
    MAX_CARS: 26, RANGE: 48,
    REST: 0.07, SWEEP: 1.62,         // rad above the glass's lower edge when parked; how far they swing
    FROM: 0.06                       // rain it takes to switch them on
};

/** { period: s a stroke there and back takes, dwell: s parked between strokes } for this much rain. */
export function wiperSpeed(rain) {
    if (rain < 0.35) return { period: 1.5, dwell: 3.2 - rain * 6 };
    return { period: rain > 0.8 ? 0.95 : 1.3, dwell: 0 };
}

/** One car's wipers. phase 0..1 through a stroke, `rest` seconds parked since the last. */
export class WiperMotor {
    constructor(offset = 0) { this.phase = 0; this.rest = offset; this.lastRest = 99; this.period = 1.3; this.moving = false; }
    step(dt, on, rain) {
        const s = wiperSpeed(rain);
        if (this.moving) {
            this.phase += dt / this.period;
            if (this.phase >= 1) { this.phase = 0; this.moving = false; this.rest = 0; if (on && s.dwell <= 0) this._go(s); }
        } else {
            this.rest += dt;
            if (on && this.rest >= s.dwell) this._go(s);
        }
        return this;
    }
    _go(s) { this.moving = true; this.period = s.period; this.lastRest = this.rest; this.rest = 0; }
    get angle() { return WIPERS.REST + WIPERS.SWEEP * (0.5 - 0.5 * Math.cos(this.phase * Math.PI * 2)); }
}

/** Where a model's two wipers sit on its windshield: { len, pivots: [[u, v], [u, v]], W (the pane's frame, carModels.js windows.front) }. */
function layout(modelId) {
    const W = getModelGeometry(modelId).windows.front;
    if (!W) return null;
    const w = W.u1 - W.u0, h = W.v1 - W.v0, len = Math.min(h * 0.93, w * 0.47);
    return { W, len, pivots: [[W.u0 + w * 0.05, W.v0 + 0.015], [W.u0 + w * 0.5, W.v0 + 0.015]] };
}

function bladeGeometry() {
    // along +x from the pivot, 1 long; y across the glass, z off it
    const parts = [[0.45, 0, 0.012, 0.9, 0.009, 0.006], [0.62, 0.002, 0.003, 0.76, 0.006, 0.01], [0, 0, 0.006, 0.03, 0.026, 0.012]];
    const pos = [], nor = [], idx = [];
    for (const [x, y, z, lx, ly, lz] of parts) {
        const b = new THREE.BoxGeometry(lx, ly, lz).translate(x, y, z), at = pos.length / 3;
        pos.push(...b.attributes.position.array); nor.push(...b.attributes.normal.array);
        for (const i of b.index.array) idx.push(i + at);
        b.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
}

function dropMaterial() {
    return new THREE.ShaderMaterial({
        name: 'WindshieldRain', transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
        uniforms: {
            uAmount: { value: 0 }, uTime: { value: 0 }, uFlow: { value: 0 }, uLight: { value: 1 }, uPhase: { value: 0 }, uPeriod: { value: 1.3 },
            uRest: { value: 99 }, uLastRest: { value: 99 }, uLen: { value: 0.6 }, uP0: { value: new THREE.Vector2() }, uP1: { value: new THREE.Vector2() }
        },
        vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
            uniform float uAmount, uTime, uFlow, uLight, uPhase, uPeriod, uRest, uLastRest, uLen; uniform vec2 uP0, uP1;
            varying vec2 vP;
            // seconds since this blade last went over the spot (99: never does)
            float age(vec2 pivot) {
                vec2 q = vP - pivot;
                float r = length(q), s = (atan(q.y, q.x) - ${WIPERS.REST.toFixed(3)}) / ${WIPERS.SWEEP.toFixed(3)};
                if (r > uLen || r < uLen * 0.22 || s < 0.0 || s > 1.0) return 99.0;
                float a = acos(1.0 - 2.0 * s) / 6.2831853, b = 1.0 - a;       // (crossed going up, and coming back)
                if (uPhase >= b) return (uPhase - b) * uPeriod;
                if (uPhase >= a) return (uPhase - a) * uPeriod;
                return (uPhase > 0.0 ? uPhase * uPeriod + uLastRest : uRest) + a * uPeriod;
            }
            float beads(vec2 p, float grid, float fill, out float shine) {
                vec2 g = p / grid, c = floor(g), f = fract(g) - 0.5;
                vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9)))) * 43758.5453);
                f -= (h.xy - 0.5) * 0.5;
                f.y *= 0.8;
                float r = 0.12 + 0.2 * h.z, d = length(f) / r, on = step(h.x * 0.5 + h.y * 0.5, fill);
                shine = on * smoothstep(0.55, 0.0, length(f / r - vec2(-0.25, 0.35)));
                return on * smoothstep(1.0, 0.75, d) * (0.35 + 0.65 * smoothstep(0.2, 1.0, d));
            }
            void main() {
                float t = min(age(uP0), age(uP1));
                float fill = uAmount * clamp(t / 1.6, 0.0, 1.0);
                if (fill < 0.01) discard;
                float s1, s2;
                float a = beads(vP + vec2(0.0, -uFlow), 0.017, fill * 0.85, s1);
                float b = beads(vP * vec2(1.0, 0.8) + vec2(3.1, -uFlow * 1.7), 0.034, fill * 0.6, s2);
                float body = max(a, b), shine = max(s1, s2);
                // a thin film streaked where a blade has just been
                float film = t < 0.35 ? (0.35 - t) * 0.12 * uAmount : 0.0;
                gl_FragColor = vec4(mix(vec3(0.25, 0.29, 0.33), vec3(0.92, 0.96, 1.0), shine) * (0.12 + 0.88 * uLight), clamp(body * 0.34 + shine * 0.55 + film, 0.0, 0.8));
                #include <colorspace_fragment>
            }`
    });
}

const _car = new THREE.Matrix4(), _blade = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _one = new THREE.Vector3(1, 1, 1),
    _p = new THREE.Vector3(), _dir = new THREE.Vector3(), _perp = new THREE.Vector3(), _s = new THREE.Vector3();

export class Wipers {
    constructor(scene) {
        this.layouts = new Map();
        this.motors = new WeakMap();
        this.mesh = new THREE.InstancedMesh(bladeGeometry(), new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.6, metalness: 0.2 }), WIPERS.MAX_CARS * 2);
        this.mesh.name = 'wipers';
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.mesh.matrixAutoUpdate = false;
        scene.add(this.mesh);
        this.material = dropMaterial();
        // the rain on your windshield; starts as a speck in the scene so its shader is compiled with the rest at load
        this.glass = new THREE.Mesh(new THREE.PlaneGeometry(0.001, 0.001), this.material);
        this.glass.name = 'windshield_rain';
        this.glass.renderOrder = 4;
        scene.add(this.glass);
        this.on = null;            // the windshield it's on
        this.amount = 0;
        this.shown = 0;
    }

    _layout(id) {
        if (!this.layouts.has(id)) { let L = null; try { L = layout(id); } catch (e) { /* (no windshield) */ } this.layouts.set(id, L); }
        return this.layouts.get(id);
    }

    motor(v) {
        let m = this.motors.get(v);
        if (!m) this.motors.set(v, m = new WiperMotor(Math.random() * 2));
        return m;
    }

    update(dt, { cars, mine, rain, eye, light = 1 }) {
        const at = this.mesh.position.set(Math.round(eye.x), Math.round(eye.y), Math.round(eye.z));    // (matrices kept small: no shimmer far out)
        let n = 0;
        const wants = rain > WIPERS.FROM;
        for (const v of cars) {
            if (n >= WIPERS.MAX_CARS * 2) break;
            if (!v || !v.position || v.isPlane || v.burnt || v.wrecked) continue;
            const L = this._layout(v.modelId || 'civic');
            if (!L) continue;
            const m = this.motor(v);
            // (the washers set them going too: carCabin.js wash)
            m.step(dt, (wants || v._washT > 0) && !v.driverDead && v.engineOn !== false, v._washT > 0 ? Math.max(rain, 0.5) : rain);
            if (v.mesh && v.mesh.parent) { v.mesh.updateWorldMatrix(true, false); _car.copy(v.mesh.matrixWorld); }
            else _car.compose(_p.set(v.position.x, v.position.y || 0, v.position.z), _q.setFromEuler(_e.set(v.groundPitch || 0, v.yaw || 0, v.groundRoll || 0)), _one);
            _car.elements[12] -= at.x; _car.elements[13] -= at.y; _car.elements[14] -= at.z;
            const c = Math.cos(m.angle), s = Math.sin(m.angle);
            for (const [u, w] of L.pivots) {
                _dir.copy(L.W.U).multiplyScalar(c).addScaledVector(L.W.V, s);
                _perp.copy(L.W.U).multiplyScalar(-s).addScaledVector(L.W.V, c);
                _blade.makeBasis(_dir, _perp, L.W.N);
                _p.copy(L.W.origin).addScaledVector(L.W.U, u).addScaledVector(L.W.V, w).addScaledVector(L.W.N, 0.006);
                _blade.setPosition(_p);
                _blade.scale(_s.set(L.len, 1, 1));
                this.mesh.setMatrixAt(n++, _blade.premultiply(_car));
            }
        }
        this.mesh.count = n;
        this.mesh.updateMatrix();
        this.mesh.updateMatrixWorld(true);
        this.mesh.instanceMatrix.needsUpdate = true;
        this._rainOnGlass(dt, mine, mine && mine._washT > 0 && mine._washT < 1.9 ? Math.max(rain, 0.8) : rain, light);
    }

    _rainOnGlass(dt, v, rain, light) {
        this.amount += ((rain > 0.02 ? Math.min(1, 0.35 + rain * 0.8) : 0) - this.amount) * Math.min(1, dt * (rain > 0.02 ? 0.8 : 0.12));
        const pane = v && !v.isPlane && v.mesh && this.amount > 0.02 ? v.mesh.getObjectByName('windshield') : null;
        const show = !!(pane && pane.visible && pane.geometry);
        if (pane !== this.on) {
            this.on = pane;
            if (pane) {
                pane.add(this.glass);
                this.glass.geometry = pane.geometry;
                this.glass.position.set(0, 0, 0.003);
                this.glass.updateMatrix();
                const L = this._layout(v.modelId || 'civic'), U = this.material.uniforms;
                if (L) {
                    const uc = (L.W.u0 + L.W.u1) / 2, vc = (L.W.v0 + L.W.v1) / 2;
                    U.uP0.value.set(L.pivots[0][0] - uc, L.pivots[0][1] - vc);
                    U.uP1.value.set(L.pivots[1][0] - uc, L.pivots[1][1] - vc);
                    U.uLen.value = L.len;
                }
            } else if (this.glass.parent) this.glass.parent.remove(this.glass);
        }
        this.glass.visible = show;
        if (!show) return;
        const U = this.material.uniforms, m = this.motor(v);
        U.uAmount.value = this.amount;
        U.uTime.value += dt;
        U.uFlow.value = (U.uFlow.value + dt * Math.min(0.12, Math.abs(v.speed || 0) * 0.004)) % 34;
        U.uLight.value = light;
        U.uPhase.value = m.phase;
        U.uPeriod.value = m.period;
        U.uRest.value = m.rest;
        U.uLastRest.value = m.lastRest;
    }
}
