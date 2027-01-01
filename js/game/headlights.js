import * as THREE from 'three';
import { WET, BEAMS } from './wetGround.js';

export const HEADLIGHT_CONFIG = Object.freeze({
    ON_NIGHT: 0.25,     // lights come on once nightFactor passes this
    FADE_FROM: 200, FADE_TO: 280,       // m: traffic cars' beams fade out
    COME_ON: 0.5,       // s: and come up over this, on a car that wasn't here before
    INTENSITY: 60,
    RANGE: 55,
    DECAY: 1.2,
    ANGLE: 0.55,
    PENUMBRA: 0.6,
    HIGH: { K: 2.1, RANGE: 120, CONE: 0.5, UP: 0.8 },      // your high beams (carLamps.js): brighter, further, a flatter throw
    NOSE: 0.6,          // metres ahead of the car's centre the lamp sits (the cone starts here)
    HEIGHT: 0.7
});
const COLOR = new THREE.Color(0xfff1cf);
const C = HEADLIGHT_CONFIG, CONE = Math.cos(C.ANGLE), SOFT = Math.cos(C.ANGLE * (1 - C.PENUMBRA));

/** Every car's beams after dark (in lampField.js), and the nearest ones' reflections in the wet (wetGround.js). */
export class Headlights {
    constructor(field) {
        this.field = field;
        this._near = [];
        this._lamp = { range: C.RANGE, decay: C.DECAY, cone: CONE, soft: SOFT, flat: C.RANGE };
    }

    /** Each frame, between the field's begin and end. @param night nightFactor(); @param player the car being driven (or null); @param cars traffic vehicles */
    update(dt, night, player, cars, center) {
        const near = this._near;
        near.length = 0;
        const on = night >= C.ON_NIGHT;
        const place = (v, d) => {
            // a lamp shot out (game.html breakCarLight) takes its half of the beam; a dead battery takes both
            const B = v.brokenLights, dead = v.mech && v.mech.parts.battery && v.mech.parts.battery.cond <= 0;
            v._beam = dead ? 0 : Math.min(1, (v._beam || 0) + dt / C.COME_ON);
            const share = night * v._beam * (B ? ((B.headL ? 0 : 0.5) + (B.headR ? 0 : 0.5)) : 1);
            // (your own car as it's drawn, between the physics' steps)
            const p = v === player && v.mesh ? v.mesh.position : v.position, fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
            const reach = (v.length || 4.5) / 2 + C.NOSE, k = C.INTENSITY * share * (1 - THREE.MathUtils.smoothstep(d, C.FADE_FROM, C.FADE_TO));
            const l = this._lamp;
            l.x = p.x + fx * reach; l.y = (p.y || 0) + C.HEIGHT; l.z = p.z + fz * reach;
            l.r = COLOR.r * k; l.g = COLOR.g * k; l.b = COLOR.b * k;
            const high = v.highBeam;
            if (high) { l.y += C.HIGH.UP; l.r *= C.HIGH.K; l.g *= C.HIGH.K; l.b *= C.HIGH.K; }
            l.range = l.flat = high ? C.HIGH.RANGE : C.RANGE; l.decay = high ? 1.05 : C.DECAY; l.cone = high ? Math.cos(C.HIGH.CONE) : CONE;
            const level = high ? 0.9999 : 0.99875;
            l.dx = fx * level; l.dz = fz * level;      // (a touch down)
            this.field.add(l);
            near.push({ v, p, d, fx, fz, share, tail: night * v._beam });
        };
        if (on) {
            if (player && !player.isPlane) place(player, 0);
            if (cars) for (const v of cars) {
                if (v === player || v.isPlayer || v.driverDead || (v.isParked && !v.engineOn)) { v._beam = 0; continue; }
                const d = Math.hypot(v.position.x - center.x, v.position.z - center.z);
                if (d < C.FADE_TO) place(v, d);
            }
        } else if (cars && this._on) { for (const v of cars) v._beam = 0; if (player) player._beam = 0; }
        this._on = on;
        // the nearest few in the wet: the furthest of them faded by how near the next one is, so none comes or goes at once
        let n = 0;
        if (on && WET.uWet.value > 0.01) {
            near.sort((a, b) => a.d - b.d);
            const next = near.length > BEAMS ? near[BEAMS].d : 1e9;
            for (; n < near.length && n < BEAMS; n++) {
                const { v, p, d, fx, fz, share, tail } = near[n], reach = (v.length || 4.5) / 2, k = Math.min(1, (next - d) / 12);
                WET.uBeamAt.value[n].set(p.x + fx * reach, (p.y || 0) + C.HEIGHT, p.z + fz * reach, share * k);
                WET.uBeamWay.value[n].set(fx, fz, v.length || 4.5, tail * k);
            }
        }
        WET.uBeams.value = n;
    }
}
