/**
 * js/game/nightSky.js
 *
 * The sky as it really is tonight: the moon in its true phase for the date (and now and then an eclipse), planets, the
 * Milky Way once you're away from the towns and the towns' own glow along the horizon, pillars of light standing over the
 * street lamps in hard cold, and the green a sky goes before a tornado.
 *   The dome draws the moon, the Milky Way, the glow and the green (environment.js createSkyMaterial: uPhase, uEclipse, uMilky, uTown[4], uStorm).
 *
 *   const night = new NightSky(scene, { uniforms: skyDomeMat.uniforms, clouds: the clouds' uniforms or null, lamps: [StreetLamps, ...], cities: [[x, z, people], ...] });
 *   night.update(dt, { eye, ms (the time), hour, day, darkness, clear, temp, wind, sun (direction), storm (0..1), inside })
 */
import * as THREE from 'three';
import { Sprites, Copies, clamp, ease, hash, hours } from './lifeKit.js';

/** The moon's age as a share of its month: 0 new, 0.25 first quarter, 0.5 full. */
export const moonPhase = (ms) => { const d = (ms / 86400000 - 10962.7597) / 29.530588853; return d - Math.floor(d); };
/** How much of it is lit. */
export const moonLit = (p) => 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
/** An eclipse tonight? Only ever at the full moon, and not every one: 0..1 through the night. */
export const eclipse = (phase, day, hour) => (Math.abs(phase - 0.5) < 0.05 && hash(day * 4.7 + 3) < 0.25 ? hours(hour, 22.5, 25.5, 1.2) : 0);
/** How dark the sky is here (0 in town .. 1 out in the country), for [x, z, people] towns. */
export function skyDark(x, z, cities) {
    let light = 0;
    for (const [cx, cz, n] of cities) { const d = Math.hypot(x - cx, z - cz) / 1000; light += n / 1e5 / (0.25 + (d / 4) ** 2.2); }
    return clamp(1 - light * 1.1);
}
/** Ohio's cities: metres from the origin, people. */
export const CITIES = [[0, 0, 30000], [9500, -31500, 270000], [2500, 37500, 40000], [45000, 2000, 16000], [-37000, 70500, 35000], [57000, 156500, 900000], [165000, -14000, 370000], [-46000, 181000, 138000], [-72000, 252000, 310000], [180000, 32500, 190000], [189500, 64000, 70000], [95000, 68000, 47000], [79000, -8000, 25000], [-58000, 10000, 17000], [258000, 30000, 60000]];

const PLANETS = [{ c: [1, 0.97, 0.86], s: 1, lead: 0.62, n: 'venus' }, { c: [1, 0.9, 0.75], s: 0.72, lead: 2.3, n: 'jupiter' }, { c: [1, 0.55, 0.32], s: 0.5, lead: 3.6, n: 'mars' }, { c: [0.95, 0.88, 0.66], s: 0.42, lead: 4.4, n: 'saturn' }];
export class NightSky {
    constructor(scene, env) {
        this.env = env;
        this.dots = new Sprites(scene, { capacity: 12, name: 'planets', far: 5000, order: -5 });
        const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), m = new THREE.ShaderMaterial({ name: 'LightPillar', transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 } },
            vertexShader: 'varying vec2 vP; void main() { vP = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
            fragmentShader: 'varying vec2 vP; uniform float uK; void main() { float a = exp(-pow((vP.x - 0.5) * 5.0, 2.0)) * (1.0 - vP.y) * smoothstep(0.0, 0.06, vP.y); gl_FragColor = vec4(vec3(1.0, 0.74, 0.42) * a * uK, 1.0);\n#include <colorspace_fragment>\n}' });
        this.pillars = new Copies(scene, g, m, 70, 'light_pillars', { order: 2 }); this.mat = m;
        this.dark = 0; this.T = 0; this.lamps = []; this.phase = 0.5;
    }
    update(dt, o) {
        const U = this.env.uniforms, E = o.eye;
        if ((this.T -= dt) < 0) {
            this.T = 1.5;
            this.phase = this.held ?? moonPhase(o.ms);
            this.dark = skyDark(E.x, E.z, this.env.cities);
            // the four brightest towns over the horizon: which way, and how bright
            const near = this.env.cities.map(([x, z, n]) => { const d = Math.max(3000, Math.hypot(x - E.x, z - E.z)); return [(x - E.x) / d, (z - E.z) / d, Math.sqrt(n / 1e5) * ease(90000, 9000, d) * ease(2500, 9000, Math.hypot(x - E.x, z - E.z))]; }).sort((a, b) => b[2] - a[2]).slice(0, 4);
            near.forEach((q, i) => U.uTown.value[i].set(q[0], q[1], Math.min(1, q[2])));
            this.lamps = [];
            if (this.cold(o) > 0) for (const L of this.env.lamps) if (L && L.knock) for (const i of L.knock.near(E.x, E.z, 420, [])) if (L.knock.standing(i) && Math.hypot(L.knock.x[i] - E.x, L.knock.z[i] - E.z) > 22) this.lamps.push({ x: L.knock.x[i], y: L.headY[i], z: L.knock.z[i], h: 9 + hash(i) * 22 });
            this.lamps = this.lamps.slice(0, 70);
        }
        U.uPhase.value = this.phase; U.uEclipse.value = this.eclipseHeld ?? eclipse(this.phase, o.day, o.hour);
        U.uMilky.value = o.darkness * o.clear * this.dark * (1 - 0.75 * moonLit(this.phase)) ; U.uTownK.value = ease(0.5, 1, o.darkness) * (0.55 + 0.45 * (1 - o.clear));
        U.uStorm.value += ((this.stormHeld ?? o.storm) - U.uStorm.value) * Math.min(1, dt * 0.2);
        // (and the cloud the storm comes in under; dayNight.js gives its colours afresh each frame)
        const K = this.env.clouds, g = U.uStorm.value * (0.25 + 0.75 * (1 - o.darkness));
        if (K && g > 0.02) for (const c of [K.uLit.value, K.uShade.value]) { const l = (c.r + c.g + c.b) / 3; c.r += (l * 0.74 - c.r) * g * 0.42; c.g += (l * 1.12 - c.g) * g * 0.42; c.b += (l * 0.82 - c.b) * g * 0.42; }
        // ---- planets, along the sun's own road across the sky ----
        this.dots.begin(E);
        const night = ease(0.35, 0.9, o.darkness) * o.clear;
        if (night > 0.02 && !o.inside) PLANETS.forEach((p, i) => {
            const a = Math.atan2(o.sun.y, o.sun.x) + p.lead + o.day * 0.004 * (i + 1), y = Math.sin(a) * 0.86, x = Math.cos(a) * 0.92, z = 0.28 + 0.1 * Math.sin(i * 2), l = Math.hypot(x, y, z);
            if (y / l < 0.03) return;
            const k = night * ease(0.03, 0.16, y / l); this.dots.add(E.x + x / l * 900, E.y + y / l * 900, E.z + z / l * 900, 4.2 * p.s, ...p.c, 0.28 * k); this.dots.add(E.x + x / l * 900, E.y + y / l * 900, E.z + z / l * 900, 1.7 * p.s, ...p.c, k);
        });
        this.dots.end();
        // ---- pillars ----
        const k = this.cold(o); this.mat.uniforms.uK.value = 0.16 * k;
        this.pillars.begin(E);
        if (k > 0.02 && !o.inside) for (const q of this.lamps) this.pillars.put(q.x, q.y, q.z, Math.atan2(E.x - q.x, E.z - q.z), 0, 0, 0.9, q.h, 1);
        this.pillars.end();
    }
    /** Ice crystals hanging in still air. */
    cold(o) { return this.pillarHeld ?? ease(20, 8, o.temp) * clamp(1.3 - o.wind * 4) * ease(0.6, 0.95, o.darkness); }
}
