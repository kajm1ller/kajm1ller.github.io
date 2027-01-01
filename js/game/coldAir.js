/**
 * js/game/coldAir.js
 *
 * Breath and exhaust you can see: on a cold day everyone near you (and you) breathes out a little cloud, and the cars'
 * tailpipes steam, thickly from an engine that's only just started, thinning as it warms.
 *
 *   const air = new ColdAir(scene);
 *   air.update(dt, { temp (deg F), wind: { x, z }, eye, you: { x, y, z, yaw, rate, effort } | null, people, cars, light })
 *   warmth(v) 0..1     how warm a car's engine is (also how long it ticks for once it's off)
 */
import * as THREE from 'three';
import { ParticlePool } from './impacts.js';
import { getModelGeometry } from './carModels.js';

export const COLD = { BREATH_BELOW: 46, EXHAUST_BELOW: 60, PEOPLE: 17, CARS: 45, WARM_UP: 100, COOL_DOWN: 420 };
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0..1: how plainly you can see a breath at this temperature (deg F). */
export const breathShows = (f) => clamp((COLD.BREATH_BELOW - f) / 18);

const WARM = new WeakMap();
/** An engine's warmth 0..1, stepped for the time since it was last asked about (`now` s). */
export function warmth(v, now) {
    let W = WARM.get(v);
    if (!W) WARM.set(v, W = { k: v.isParked && v.engineOn === false ? 0 : v.isPlayer ? 0 : 0.5 + Math.random() * 0.5, t: now });
    const dt = Math.max(0, now - W.t);
    W.t = now;
    if (v.mech) return (W.k = clamp((v.mech.state.coolantT - 20) / 65));
    W.k = clamp(W.k + (v.engineOn === false ? -dt / COLD.COOL_DOWN : dt / COLD.WARM_UP * (0.6 + Math.min(1, Math.abs(v.speed || 0) / 12))));
    return W.k;
}

function puff() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    for (let i = 0; i < 9; i++) {
        const a = i * 2.4, x = 32 + Math.cos(a) * 9 * (i / 9), y = 32 + Math.sin(a) * 9 * (i / 9), r = g.createRadialGradient(x, y, 0, x, y, 21);
        r.addColorStop(0, 'rgba(255,255,255,0.3)'); r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    }
    return new THREE.CanvasTexture(c);
}

const _tail = new Map();
/** Where a model's exhaust comes out (car space). */
function tailpipe(id) {
    if (!_tail.has(id)) {
        let z = 2.2, x = 0.55;
        try { const G = getModelGeometry(id); z = Math.max(...G.plates.filter((p) => p.back).map((p) => p.z), G.wheels[2].z + 0.5); x = Math.abs(G.wheels[2].x) * 0.62; } catch (e) { /* (the Civic's) */ }
        _tail.set(id, { x, z });
    }
    return _tail.get(id);
}

const R = (a, b) => a + Math.random() * (b - a);
export class ColdAir {
    constructor(scene) {
        this.pool = new ParticlePool(scene, puff(), { capacity: 420, gravity: -0.12, drag: 1.5, grow: 2.2, noFloor: true });
        this.pool.points.name = 'cold_breath';
        this.color = new THREE.Color();
        this.next = new WeakMap();
        this.mine = 0;
        this.count = { breath: 0, exhaust: 0 };
        this.now = 0;
    }

    _breath(x, y, z, dx, dz, k, w) {
        for (let i = 0; i < 4; i++) {
            this.count.breath++;
            const s = R(0.35, 0.8) * (0.7 + 0.5 * k);
            this.pool.emit(x + dx * 0.05 * i, y, z + dz * 0.05 * i, dx * s + w.x * 0.15, R(-0.06, 0.1), dz * s + w.z * 0.15, R(0.07, 0.13), R(0.7, 1.3), 0.2 * k, this.color);
        }
    }

    update(dt, o) {
        this.now += dt;
        const wind = o.wind || { x: 0, z: 0 }, show = breathShows(o.temp);
        this.color.setRGB(0.92, 0.95, 1).multiplyScalar(0.16 + 0.84 * (o.light ?? 1));
        if (show > 0.02) {
            if (o.you) {
                this.mine -= dt;
                if (this.mine <= 0) {
                    // (out ahead of your face, where you see it)
                    this.mine = R(2.9, 3.9) / (1 + 2 * (o.you.effort || 0));
                    const dx = -Math.sin(o.you.yaw), dz = -Math.cos(o.you.yaw);
                    this._breath(o.you.x + dx * 0.34, o.you.y - 0.17, o.you.z + dz * 0.34, dx, dz, show * 0.8, wind);
                }
            }
            for (const p of o.people || []) {
                if (!p || !p.mesh || p.isDead || !p.mesh.visible) continue;
                const q = p.mesh.position, d2 = (q.x - o.eye.x) ** 2 + (q.z - o.eye.z) ** 2;
                if (d2 > COLD.PEOPLE * COLD.PEOPLE) continue;
                const t = this.next.get(p) ?? this.now + Math.random() * 3;
                if (t > this.now) { this.next.set(p, t); continue; }
                this.next.set(p, this.now + R(2.4, 4.4) * (p.state === 'fleeing' ? 0.4 : 1));
                const h = o.head ? o.head(p) : null, yaw = p.ai ? p.ai.yaw || 0 : 0;
                const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
                if (h) this._breath(h.x + dx * 0.14, h.y, h.z + dz * 0.14, dx, dz, show, wind);
            }
        }
        const cold = clamp((COLD.EXHAUST_BELOW - o.temp) / 30);
        for (const v of o.cars || []) {
            if (!v || !v.position || v.isPlane || v.engineOn === false || v.burnt || v.wrecked || v.driverDead || (v.flight && v.flight.on) || v.modelId === 'ev' || v.modelId === 'skimmer') continue;
            const dx = v.position.x - o.eye.x, dz = v.position.z - o.eye.z;
            if (dx * dx + dz * dz > COLD.CARS * COLD.CARS) continue;
            const w = warmth(v, this.now), k = Math.max(cold * (1 - 0.6 * w), 0.25 * (1 - w) * (1 - w)), sp = Math.abs(v.speed || 0);
            if (k < 0.06) continue;
            v._puffs = (v._puffs || 0) + dt * (9 + 9 * (v.inputThrottle || 0)) * k * (sp > 14 ? 0.4 : 1);
            while (v._puffs >= 1) {
                v._puffs--;
                this.count.exhaust++;
                const T = tailpipe(v.modelId || 'civic'), s = Math.sin(v.yaw), c = Math.cos(v.yaw), vx = v.velocity ? v.velocity.x : 0, vz = v.velocity ? v.velocity.y : 0;
                this.pool.emit(v.position.x + T.x * c + T.z * s, (v.position.y || 0) + 0.3, v.position.z - T.x * s + T.z * c,
                    vx * 0.55 + s * R(0.5, 1.1) + wind.x * 0.2 + R(-0.15, 0.15), R(0.05, 0.3), vz * 0.55 + c * R(0.5, 1.1) + wind.z * 0.2 + R(-0.15, 0.15), R(0.14, 0.24), R(1.3, 2.6), 0.42 * k, this.color);
            }
        }
        this.pool.update(dt);
    }
}
