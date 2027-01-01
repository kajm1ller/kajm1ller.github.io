/**
 * js/game/roadFeel.js
 *
 * What the road and the air do to the car you drive, past dry asphalt: brakes that fade when they're hot, water deep
 * enough to float the tyres, snow and ice, anti-lock brakes (or wheels that lock, in cars too old for them), wind from the
 * side, the wash off a lorry going by, the joints at a bridge's ends and the strips cut along a highway's edge.
 * No three.js: unit tested (test/unit/roadFeel.test.js).
 *
 *   const feel = new RoadFeel();
 *   feel.step(dt, v, env) -> feel.out     once per physics step, before the car's own
 *   env: { soft, wet, rain, snow, ice, wind: { x, z } m/s, puddle(x, z) 0..1, deck, edge, cars }
 *   out: { grip, shake (buzz through the car, 0..1), sounds: [[name, level], ...] }
 *
 * It sets v.surfaceGrip (carHandling.js), v.brakeT (deg C, glowing past GLOW), v.abs, and nudges v.velocity / v.yawVel.
 */
import { isOldCar } from './carHandling.js';

export const FEEL = Object.freeze({
    AMBIENT: 20,
    FADE_FROM: 330, FADE_OVER: 400, FADE_MAX: 0.6,     // deg C; a hot brake loses up to this much (as carSim.js)
    GLOW: 430,
    PLANE_FROM: 20, PLANE_FULL: 31,                    // m/s (45 to 70 mph): the tyres ride up on deep water
    PLANE_GRIP: 0.3,
    SNOW_GRIP: 0.46, ICE_GRIP: 0.3,
    WIND_FROM: 5,                                      // m/s of side wind before you feel it
    JOINT: 26,                                         // m between a bridge deck's joints
    BUFFET_WIDE: 5.5, BUFFET_SPEED: 14
});
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);

/** How much of a brake is left at this temperature. */
export const brakeFade = (t) => 1 - FEEL.FADE_MAX * clamp((t - FEEL.FADE_FROM) / FEEL.FADE_OVER);
/** 0..1: how much the front tyres are floating, `depth` 0..1 into standing water. */
export const planing = (speed, depth) => clamp((speed - FEEL.PLANE_FROM) / (FEEL.PLANE_FULL - FEEL.PLANE_FROM)) * clamp((depth - 0.3) / 0.5);
/** Grip left on snow (cover 0..1) and on a patch of ice (0..1). */
export const coldGrip = (snow, ice) => (1 - (1 - FEEL.SNOW_GRIP) * clamp(snow)) * (1 - (1 - FEEL.ICE_GRIP) * clamp(ice));
/** m/s^2 sideways per m/s of side wind squared: tall, long and light is worst. */
export function windage(v) {
    const side = (v.length || 4.5) * Math.max(1, (v.height || 1.45) - 0.25) * 0.85;
    return 0.6 * 1.1 * side / Math.max(800, 1300 * ((v.length || 4.5) * (v.width || 2.2)) / 9.9);
}

export class RoadFeel {
    constructor() {
        this.out = { grip: 1, shake: 0, sounds: [] };
        this.car = null;
        this.plane = 0;
        this.deck = false;
        this.along = 0;
        this.absT = 0;
        this.passing = new WeakMap();
    }

    step(dt, v, env) {
        const o = this.out, sp = Math.abs(v.speed || 0);
        o.sounds.length = 0;
        o.shake = 0;
        if (this.car !== v) { this.car = v; this.plane = 0; this.deck = !!env.deck; this.along = 0; }

        // ---- brakes: every stop heats them, moving air cools them ----
        const brk = v.speed > 0.3 ? clamp(v.inputBrake || 0) : 0;
        if (v.mech) v.brakeT = v.mech.state.brakeT;        // (carSim.js works its own out, and its own fade)
        else {
            let T = Number.isFinite(v.brakeT) ? v.brakeT : FEEL.AMBIENT;
            T += (brk * sp * 2.2 - (T - FEEL.AMBIENT) * (0.015 + 0.0012 * sp)) * dt;
            v.brakeT = T;
            if (v._baseBrake === undefined) v._baseBrake = v.brakeDecel;
            v.brakeDecel = v._baseBrake * brakeFade(T);
        }

        // ---- grip ----
        let grip = env.soft ? 0.82 - 0.12 * env.wet : 1 - 0.1 * env.wet;
        grip *= coldGrip(env.snow || 0, env.soft ? 0 : env.ice || 0);
        // standing water under each front tyre
        let left = 0, right = 0;
        if (!env.soft && env.puddle && env.wet > 0.3 && sp > FEEL.PLANE_FROM) {
            const s = Math.sin(v.yaw), c = Math.cos(v.yaw), f = (v.wheelbase || 2.8) / 2, w = (v.width || 2) * 0.4;
            const x = v.position.x - s * f, z = v.position.z - c * f;
            left = planing(sp, env.puddle(x - c * w, z + s * w));
            right = planing(sp, env.puddle(x + c * w, z - s * w));
        }
        const want = Math.max(left, right);
        const was = this.plane;
        this.plane = want > this.plane ? want : Math.max(want, this.plane - dt * 3.5);
        if (this.plane > 0.01) {
            grip *= 1 - (1 - FEEL.PLANE_GRIP) * this.plane;
            v.yawVel = (v.yawVel || 0) + (left - right) * 1.1 * dt;      // the side in the water drags
            v.velocity.x *= 1 - 0.1 * want * dt; v.velocity.y *= 1 - 0.1 * want * dt;
            if (was < 0.15 && this.plane >= 0.15) o.sounds.push(['plane', this.plane]);
        }

        // ---- hard on the brakes with not enough grip: the anti-lock pumps, or the wheels lock and slide ----
        const limit = 9.81 * 1.1 * grip, asked = brk * (v.brakeDecel || 9);
        v.abs = false;
        if (sp > 2.5 && brk > 0.6 && asked > limit && grip < 0.93) {
            if (isOldCar(v.modelId)) { grip *= 0.8; v.skidding = true; }
            else {
                v.abs = true; v.skidding = false;
                o.shake = Math.max(o.shake, 0.35);
                if ((this.absT -= dt) <= 0) { this.absT = 0.075; o.sounds.push(['abs', 0.5]); }
            }
        } else v.skidding = false;
        v.surfaceGrip = o.grip = grip;

        // ---- wind across the car ----
        if (env.wind && !v.airborne && sp > 4) {
            const c = Math.cos(v.yaw), s = Math.sin(v.yaw), side = env.wind.x * c - env.wind.z * s;     // (+ : from the left, pushing right)
            const k = Math.max(0, Math.abs(side) - FEEL.WIND_FROM);
            if (k > 0) this._shove(v, Math.sign(side) * Math.min(3.2, k * k * windage(v)) * dt, c, s);
        }

        // ---- the wash off something big going by close ----
        for (const t of env.cars || []) {
            if (t === v || !t.position || (t.height || 1.45) < 1.85 || t.isPlane) continue;
            const dx = t.position.x - v.position.x, dz = t.position.z - v.position.z;
            if (dx * dx + dz * dz > 400) { this.passing.delete(t); continue; }
            const s = Math.sin(v.yaw), c = Math.cos(v.yaw), ahead = -dx * s - dz * c, lat = dx * c - dz * s;
            const before = this.passing.get(t);
            this.passing.set(t, ahead);
            if (before === undefined || Math.sign(before) === Math.sign(ahead) || Math.abs(lat) > FEEL.BUFFET_WIDE) continue;
            const rel = Math.hypot((t.velocity ? t.velocity.x : 0) - v.velocity.x, (t.velocity ? t.velocity.y : 0) - v.velocity.y);
            if (rel < FEEL.BUFFET_SPEED) continue;
            const k = clamp((rel - FEEL.BUFFET_SPEED) / 30) * (1 - Math.abs(lat) / (FEEL.BUFFET_WIDE * 1.3));
            this._shove(v, -Math.sign(lat) * k * 1.6, c, s);
            o.sounds.push(['whoosh', k]);
        }

        // ---- joints: where a bridge starts and ends, and every so often along it ----
        if (!v.airborne) {
            const deck = !!env.deck;
            this.along += sp * dt;
            if (deck !== this.deck || (deck && this.along > FEEL.JOINT)) {
                this.along = 0;
                if (sp > 3) o.sounds.push(['joint', clamp(0.25 + sp / 40) * (deck !== this.deck ? 1 : 0.6)]);
            }
            this.deck = deck;
        }
        // ---- the rumble strip ----
        if (env.edge && sp > 8 && !v.airborne) { o.shake = Math.max(o.shake, 0.8); o.sounds.push(['rumble', clamp(sp / 32)]); }
        return o;
    }

    /** A sideways push in m/s (+ : to the car's right), with a little of it into the nose. */
    _shove(v, dv, c, s) {
        v.velocity.x += c * dv; v.velocity.y -= s * dv;
        v.yawVel = (v.yawVel || 0) - dv * 0.05;
    }
}

/** Cruise control: holds the speed it was set at, until you brake. */
export class Cruise {
    constructor() { this.car = null; this.set = 0; }
    get on() { return !!this.car; }
    toggle(v) {
        if (this.car) { this.car = null; return 'off'; }
        if (!v || v.isPlane || !v.engineOn || v.speed < 9) return 'slow';
        this.car = v; this.set = v.speed;
        return 'on';
    }
    /** After the driver's inputs are in, before the car steps. Returns false once it has let go. */
    step(v, dt) {
        if (!this.car) return false;
        if (v !== this.car || !v.engineOn || v.inputBrake > 0.05 || v.inputHandbrake || v.speed < 6 || (v.flight && v.flight.on)) { this.car = null; return false; }
        if (v.inputThrottle > 0.05) return true;               // (your foot down: it picks the speed back up after)
        const err = this.set - v.speed;
        this.hold = clamp((this.hold || 0.25) + err * 0.25 * dt);
        v.inputThrottle = clamp(this.hold + err * 0.35);
        return true;
    }
}

/** Seconds between a parking sensor's beeps at `gap` m (0: a steady tone), or null when nothing's close. */
export const sensorGap = (gap) => (gap > 1.7 ? null : gap < 0.35 ? 0 : 0.07 + (gap - 0.35) * 0.42);

/**
 * The gap from a car's bumper to the nearest thing behind (dir -1) or ahead (1): static boxes and other cars out of a
 * SpatialGrid query. Infinity when there's nothing.
 */
export function bumperGap(v, items, dir) {
    const s = Math.sin(v.yaw), c = Math.cos(v.yaw), hl = (v.length || 4.5) / 2, hw = (v.width || 2) / 2 - 0.1, fx = -s * dir, fz = -c * dir;
    let best = Infinity;
    for (const it of items) {
        const e = it.entityRef;
        if (e === v) continue;
        // along the bumper's width, out from it
        for (const k of [-1, -0.5, 0, 0.5, 1]) {
            const x = v.position.x + fx * hl + c * hw * k, z = v.position.z + fz * hl - s * hw * k;
            let gx, gz;
            if (it.minX !== undefined && !e) {
                // (a wall overhead or a kerb underfoot isn't in the way)
                const B = it.box;
                if (B && B.min && B.min.y !== undefined && (B.min.y > (v.position.y || 0) + 1.5 || B.max.y < (v.position.y || 0) + 0.25)) break;
                gx = Math.max(it.minX, Math.min(x, it.maxX)) - x; gz = Math.max(it.minZ, Math.min(z, it.maxZ)) - z;
            } else if (e && e.position) {
                // (a car by the circles it's made of, anything else as one)
                let d = Infinity;
                for (const q of e.collisionCircles || [it]) {
                    const dx = (q.x ?? e.position.x) - x, dz = (q.z ?? e.position.z) - z, l = Math.hypot(dx, dz) || 1, g = Math.max(0, l - (q.r || q.radius || 0.4));
                    if (g < d) { d = g; gx = dx / l * g; gz = dz / l * g; }
                }
            } else continue;
            const out = gx * fx + gz * fz, d = Math.hypot(gx, gz);
            if ((out > 0 && out > d * 0.7) || d < 0.05) best = Math.min(best, d);
        }
    }
    return best;
}
