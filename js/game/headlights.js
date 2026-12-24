import * as THREE from 'three';
import { WET, BEAMS } from './wetGround.js';

export const HEADLIGHT_CONFIG = Object.freeze({
    POOL: BEAMS,            // spot lights: the player's car + the nearest traffic cars (count never changes, so no shader recompiles)
    MAX_DIST: 120,      // traffic cars farther than this get no beam
    ON_NIGHT: 0.25,     // lights come on once nightFactor passes this
    INTENSITY: 60,
    RANGE: 55,
    ANGLE: 0.55,
    NOSE: 0.6,          // metres ahead of the car's centre the lamp sits (the cone starts here)
    HEIGHT: 0.7
});

const _fwd = new THREE.Vector3();

/** Pooled spot lights (and their reflections in the wet: wetGround.js) that follow the player's car and the nearest traffic cars after dark. */
export class Headlights {
    constructor(scene) {
        this.lights = [];
        for (let i = 0; i < HEADLIGHT_CONFIG.POOL; i++) {
            const l = new THREE.SpotLight(0xfff1cf, 0, HEADLIGHT_CONFIG.RANGE, HEADLIGHT_CONFIG.ANGLE, 0.6, 1.2);
            l.castShadow = false;
            l.visible = false;                 // out of the shaders by day (see update)
            scene.add(l, l.target);
            this.lights.push(l);
        }
        this._on = false;
        this._near = [];
    }

    /** @param night nightFactor(); @param player the car being driven (or null); @param cars traffic vehicles */
    update(night, player, cars, center) {
        const C = HEADLIGHT_CONFIG;
        const on = night >= C.ON_NIGHT;
        // By day every beam is at 0 but three.js still runs each spot light for every lit pixel; dropping them from the
        // scene's light list costs one shader switch at dusk and dawn (like the street lamps) and none in between.
        if (on !== this._on) {
            this._on = on;
            for (const l of this.lights) l.visible = on;
        }
        let n = 0;
        const place = (v) => {
            const l = this.lights[n++];
            const yaw = v.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
            const reach = (v.length || 4.5) / 2 + C.NOSE;
            l.position.set(v.position.x + fx * reach, (v.position.y || 0) + C.HEIGHT, v.position.z + fz * reach);
            l.target.position.set(l.position.x + fx * 10, (v.position.y || 0) + 0.2, l.position.z + fz * 10);
            // a lamp shot out (game.html breakCarLight) takes its half of the beam; a dead battery takes both
            const B = v.brokenLights, dead = v.mech && v.mech.parts.battery && v.mech.parts.battery.cond <= 0;
            const share = dead ? 0 : night * (B ? ((B.headL ? 0 : 0.5) + (B.headR ? 0 : 0.5)) : 1);
            l.intensity = C.INTENSITY * share;
            WET.uBeamAt.value[n - 1].set(v.position.x + fx * (reach - C.NOSE), l.position.y, v.position.z + fz * (reach - C.NOSE), share);
            WET.uBeamWay.value[n - 1].set(fx, fz, v.length || 4.5, dead ? 0 : night);
        };
        if (on) {
            if (player && !player.isPlane) place(player);
            if (cars) {
                const near = this._near;
                near.length = 0;
                for (const v of cars) {
                    if (v === player || v.isPlayer || v.driverDead) continue;
                    const dx = v.position.x - center.x, dz = v.position.z - center.z;
                    const d2 = dx * dx + dz * dz;
                    if (d2 < C.MAX_DIST * C.MAX_DIST) near.push({ v, d2 });
                }
                near.sort((a, b) => a.d2 - b.d2);
                for (let i = 0; i < near.length && n < C.POOL; i++) place(near[i].v);
            }
        }
        WET.uBeams.value = n;
        for (; n < this.lights.length; n++) this.lights[n].intensity = 0;
    }
}
