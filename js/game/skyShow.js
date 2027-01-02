/**
 * js/game/skyShow.js
 *
 * What goes on overhead: shooting stars, satellites, jets drawing trails, rings round the sun and moon, the northern lights
 * on a rare night, lightning below the horizon on a hot one, fireworks on the Fourth and at New Year, hot-air balloons on
 * still mornings, and birds that are only passing: geese in a V, vultures going round on warm air, starlings at dusk.
 *   Each has its own hours, months and weather (skyPlan below, no scene: test/unit/moreLittleThings.test.js).
 *
 *   const show = new SkyShow(scene, sounds);
 *   show.update(dt, { eye, hour, day (whole game days), month, date, daylight, darkness, clear (0..1), sun, moon (directions), temp, wind (0..1), windAt { x, z },
 *                     rain, fog, open (country), town: { x, y, z } (where the fireworks go up) })
 *   show.now(name)   any of them at once: star satellite jet heat firework balloons geese vultures starlings aurora halo
 */
import * as THREE from 'three';
import { Sprites, Birds, clamp, R, ease, hash, hours } from './lifeKit.js';

/** How much of each there is: 0 never .. 1. */
export function skyPlan(o) {
    const { hour: h, month: m, date, day, clear, temp, wind = 0, rain = 0, darkness } = o, dark = ease(0.75, 1, darkness), dry = 1 - clamp(rain * 4);
    return {
        stars: dark * clear, satellites: clear * Math.max(hours(h, 19.6, 22.5), hours(h, 4, 5.8)),
        jets: clear, halo: (temp < 30 ? 1 : temp < 45 ? 0.35 : 0) * clamp(clear * 1.6) * (hash(day * 3.1 + 5) < 0.45 ? 1 : 0), moonRing: dark * (hash(day * 7.7 + 2) < 0.3 ? clear : 0),
        // one clear night in fourteen
        aurora: dark * clear * (hash(day * 1.37 + 9) < 1 / 14 ? 1 : 0),
        heat: m >= 4 && m <= 8 && temp > 66 && rain < 0.05 ? dark * (hash(day * 5.3 + 1) < 0.5 ? 1 : 0) : 0,
        fireworks: dry * (m === 6 && date >= 3 && date <= 5 ? hours(h, 21.7, 22.8, 0.1) : (m === 11 && date === 31) || (m === 0 && date === 1) ? hours(h, 24, 24.8, 0.05) : 0),
        balloons: m >= 3 && m <= 9 && wind < 0.3 ? clear * dry * Math.max(hours(h, 6.4, 9.2), hours(h, 18, 20)) * (hash(day * 2.9 + 4) < 0.6 ? 1 : 0) : 0,
        geese: (m >= 8 || m <= 2 ? 1 : 0.15) * dry * Math.max(hours(h, 6.5, 10), hours(h, 15.5, 19)),
        vultures: m >= 2 && m <= 9 && temp > 52 ? clamp(clear * 1.5) * dry * hours(h, 10, 17) : 0,
        starlings: m >= 9 || m <= 1 ? dry * hours(h, 16.3, 18.2) : 0
    };
}

const FAR = 1300, TAU = Math.PI * 2, _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Color();
const BOOM = [['n', 0, 90, 45, 1.3, 1.6, 0.6], ['sine', 0, 62, 30, 0.8, 0.9], ['n', 0.02, 420, 160, 0.35, 0.35, 0.7]];
const CRACKLE = Array.from({ length: 26 }, (_, i) => ['n', 0.35 + i * 0.045 + hash(i) * 0.06, 2600 + hash(i + 9) * 2500, 1500, 0.03, 0.35, 1.5]);
const LIFT = [['n', 0, 240, 90, 0.2, 0.8, 0.8], ['sine', 0.02, 900, 1900, 1.1, 0.02]];
const HONK = [['sawtooth', 0, 330, 300, 0.1, 0.16], ['square', 0.09, 520, 430, 0.17, 0.12], ['n', 0, 900, 700, 0.2, 0.1, 3]];
const BURNER = [['n', 0, 480, 420, 2.2, 0.7, 0.5], ['n', 0, 150, 130, 2.2, 0.6, 0.7]];
const SHELLS = [[1, 0.06, 0.03], [0.05, 0.8, 0.1], [0.08, 0.2, 1], [1, 0.55, 0.08], [0.85, 0.1, 1], [1, 0.9, 0.75], [0.05, 0.85, 0.85]];

function ringMaterial(inner, dogs) {
    return new THREE.ShaderMaterial({
        name: dogs ? 'SunRing' : 'MoonRing', transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uK: { value: 0 } },
        vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vP; uniform float uK;
            void main() {
                float r = length(vP), e = r - ${inner.toFixed(3)};
                float ring = smoothstep(-0.012, 0.004, e) * exp(-max(e, 0.0) * 48.0);
                vec3 c = mix(vec3(1.0, 0.55, 0.35), vec3(0.95, 0.97, 1.0), smoothstep(0.0, 0.03, e)) * ring * 0.085;
                ${dogs ? `// the mock suns, level with it on either side: red side in, a white tail out
                vec2 q = vec2(abs(vP.x) - ${(inner * 1.06).toFixed(3)}, vP.y), w = q * vec2(q.x < 0.0 ? 46.0 : 15.0, 30.0);
                c += exp(-dot(w, w)) * mix(vec3(1.0, 0.42, 0.2), vec3(1.0, 0.98, 0.9), smoothstep(-0.02, 0.03, q.x)) * 0.42;` : ''}
                gl_FragColor = vec4(c, uK);
                #include <colorspace_fragment>
            }`
    });
}

function auroraMaterial() {
    return new THREE.ShaderMaterial({
        name: 'Aurora', transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 }, uTime: { value: 0 } },
        vertexShader: 'varying vec2 vQ; void main() { vQ = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vQ; uniform float uK, uTime;
            float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0)), f.x), f.y); }
            void main() {
                float x = vQ.x * 9.0, t = uTime, c = 0.0, red = 0.0;
                for (int i = 0; i < 2; i++) {
                    float fi = float(i), foot = 0.17 + 0.1 * fi + 0.24 * (n(vec2(x * 0.75 + t * 0.03 + fi * 7.0, fi)) - 0.5) + 0.05 * (n(vec2(x * 3.1 - t * 0.06, 3.0 + fi)) - 0.5);
                    // tall rays standing on a bright hem that wanders
                    float ray = 0.15 + 0.85 * n(vec2(x * 9.0 + t * (0.25 - 0.4 * fi) + 3.0 * n(vec2(x * 2.0, t * 0.1)), fi * 3.0));
                    float up = vQ.y - foot, body = smoothstep(0.0, 0.07, up) * exp(-max(up, 0.0) * (5.5 - 2.5 * ray));
                    float patchy = smoothstep(0.1, 1.0, n(vec2(x * 0.9 - t * 0.05, 5.0 + fi)));
                    c += body * ray * patchy;
                    red += smoothstep(0.18, 0.55, up) * exp(-max(up - 0.3, 0.0) * 4.0) * patchy * (0.5 + 0.5 * ray);
                }
                float ends = smoothstep(0.0, 0.3, vQ.x) * smoothstep(1.0, 0.7, vQ.x) * smoothstep(1.0, 0.7, vQ.y);
                gl_FragColor = vec4(vec3(0.12, 0.85, 0.4) * c * 0.46 + vec3(0.75, 0.08, 0.28) * red * 0.17, uK * ends);
                #include <colorspace_fragment>
            }`
    });
}

const trailMaterial = () => new THREE.ShaderMaterial({
    name: 'Contrail', transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, uniforms: { uTint: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: 'attribute vec2 aA; varying vec2 vA; varying float vS; void main() { vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.0); vS = length(mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec2 vA; varying float vS; uniform vec3 uTint;
        void main() { float a = vA.x * (1.0 - vA.y * vA.y) * (1.0 - smoothstep(1500.0, 2250.0, vS)); if (a < 0.004) discard; gl_FragColor = vec4(uTint, a);
        #include <colorspace_fragment>
        }`
});

function balloonGeometry(colors) {
    const prof = [[0.9, 0], [1.1, 0.5], [3.1, 3], [5.6, 6.2], [7.2, 9.6], [7.5, 12.2], [6.7, 14.8], [4.6, 17], [2.2, 18.3], [0.02, 18.8]].map(([r, y]) => new THREE.Vector2(r, y + 4.2));
    const g = new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(20), 32).toNonIndexed(), P = g.attributes.position, n = P.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 3) {
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 3; k++) { x += P.getX(i + k); y += P.getY(i + k); z += P.getZ(i + k); }
        const seg = Math.floor(((Math.atan2(z, x) + Math.PI) / TAU) * 16 + 1e-4), band = Math.floor(y / 3 / 4.5);
        _c.set(colors[(band === 2 ? seg + 1 : seg) % colors.length]);
        for (let k = 0; k < 3; k++) _c.toArray(col, (i + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
}
const place = (m, x, y, z) => { m.position.set(x, y, z); m.updateMatrix(); m.updateMatrixWorld(true); };

export class SkyShow {
    constructor(scene, sounds) {
        this.sounds = sounds;
        this.far = new Sprites(scene, { capacity: 260, name: 'sky_lights', order: -6 });
        this.sparks = new Sprites(scene, { capacity: 5200, name: 'fireworks', far: 2400 });
        this.smoke = new Sprites(scene, { capacity: 160, name: 'firework_smoke', additive: false, puff: true, order: 2, far: 2400 });
        this.birds = new Birds(scene, 560, 'sky_birds');
        const add = (geo, mat, name, order) => { const m = new THREE.Mesh(geo, mat); Object.assign(m, { name, frustumCulled: false, renderOrder: order, visible: false, matrixAutoUpdate: false }); scene.add(m); return m; };
        this.sunRing = add(new THREE.PlaneGeometry(2, 2), ringMaterial(0.404, true), 'sun_halo_22', -6);
        this.moonRing = add(new THREE.PlaneGeometry(2, 2), ringMaterial(0.404, false), 'moon_halo_22', -6);
        this.aurora = add(new THREE.CylinderGeometry(FAR, FAR, 900, 48, 1, true, Math.PI * 0.62, Math.PI * 0.76), auroraMaterial(), 'aurora', -7);
        this.auroraK = 0;
        // ---- jets' trails: strips of quads, high up ----
        const N = this.TRAIL = 48;
        this.trailMat = trailMaterial();
        this.jets = Array.from({ length: 3 }, () => {
            const g = new THREE.BufferGeometry(), idx = [];
            g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage));
            g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(N * 4), 2).setUsage(THREE.DynamicDrawUsage));
            for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
            g.setIndex(idx);
            return { mesh: add(g, this.trailMat, 'contrail', -5), on: false, t: 0 };
        });
        // ---- balloons ----
        const wicker = new THREE.MeshLambertMaterial({ color: 0x7c5a34 });
        this.balloons = [[0xd03a2b, 0xf3c53a, 0x2b61b8], [0x2f8f4a, 0xf4f1e6], [0x6a3ca0, 0xf08a2c, 0xf7e04a, 0xd03a2b]].map((cols) => {
            const g = new THREE.Group(), m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0xff8c38, emissiveIntensity: 0 });
            const basket = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.2), wicker);
            basket.position.y = 0.55;
            g.add(new THREE.Mesh(balloonGeometry(cols), m), basket);
            for (const [x, z] of [[-0.7, -0.55], [0.7, -0.55], [-0.7, 0.55], [0.7, 0.55]]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3.4, 4), wicker); r.position.set(x, 2.7, z); g.add(r); }
            g.name = 'hot_air_balloon'; g.visible = false; scene.add(g);
            return { g, m, on: false, burn: 0, next: 2 };
        });
        this.t = 0;
        this.next = { star: 12, satellite: 20, jet: 6, heat: 15, geese: 30, vultures: 12, starlings: 6, balloons: 4, shell: 1 };
        this.stars = []; this.sats = []; this.flashes = []; this.shells = []; this.bits = []; this.puffs = []; this.pops = []; this.vees = []; this.rings = []; this.flock = null;
        this.count = {}; this.force = {}; this.plan = {};
    }

    _tick(k) { this.count[k] = (this.count[k] || 0) + 1; }
    now(name, k = 1) {
        if (name === 'aurora') this.force.aurora = k;
        else if (name === 'firework') { this.force.fireworks = k; this.next.shell = 0; }
        else if (name === 'halo') this.force.halo = this.force.moonRing = k;
        else { this.force[name] = k; this.next[name] = 0; }
    }
    /** Time for another? `chance` 0..1 how likely now, `every` [least, most] s between them. */
    _due(dt, k, chance, every) {
        if ((this.next[k] -= dt) > 0) return false;
        if (this.force[k]) { this.force[k] = 0; this.next[k] = R(...every); return true; }
        this.next[k] = chance > 0.05 ? R(...every) / clamp(chance, 0.25, 1) : 5;
        return chance > 0.05;
    }

    update(dt, o) {
        this.t += dt;
        const P = this.plan = skyPlan(o), E = o.eye;
        for (const k of ['aurora', 'halo', 'moonRing', 'fireworks']) if (this.force[k] !== undefined) P[k] = this.force[k];
        this.far.begin(E);
        this._stars(dt, P, E);
        this._heat(dt, this._due(dt, 'heat', P.heat, [3, 16]), E);
        this._jets(dt, o, this._due(dt, 'jet', P.jets, [45, 130]), E);
        this.far.end();
        // ---- rings ----
        for (const [m, dir, k] of [[this.sunRing, o.sun, P.halo * o.daylight * clamp(o.sun.y * 8 + 0.3)], [this.moonRing, o.moon, P.moonRing * 0.5 * (o.moonLit ?? 1) * clamp(o.moon.y * 6)]]) {
            m.visible = k > 0.02;
            if (!m.visible) continue;
            m.material.uniforms.uK.value = k;
            m.position.set(E.x + dir.x * FAR, E.y + dir.y * FAR, E.z + dir.z * FAR); m.scale.setScalar(FAR); m.lookAt(E.x, E.y, E.z); m.updateMatrix(); m.updateMatrixWorld(true);
        }
        // ---- the northern lights, in the north ----
        this.auroraK += (P.aurora * (0.6 + 0.4 * Math.sin(this.t * 0.05)) - this.auroraK) * Math.min(1, dt * 0.3);
        this.aurora.visible = this.auroraK > 0.01;
        if (this.aurora.visible) { const U = this.aurora.material.uniforms; U.uK.value = this.auroraK; U.uTime.value = this.t; place(this.aurora, E.x, E.y + 470, E.z); }
        this._fireworks(dt, o, P.fireworks, E);
        this._balloons(dt, o, P.balloons, E);
        this._birds(dt, o, P, E);
    }

    _stars(dt, P, E) {
        if (this._due(dt, 'star', P.stars, [9, 45])) {
            this._tick('star');
            const d = R(0, TAU), L = R(0.12, 0.42);
            this.stars.push({ a: R(0, TAU), e: R(0.35, 1.1), da: Math.cos(d) * L, de: Math.sin(d) * L - 0.1, t: 0, T: R(0.35, 0.9), k: R(0.4, 1) ** 2 });
        }
        for (let i = this.stars.length - 1; i >= 0; i--) {
            const s = this.stars[i];
            if ((s.t += dt) > s.T + 0.25) { this.stars.splice(i, 1); continue; }
            for (let j = 0; j < 16; j++) {
                const u = s.t / s.T - j * 0.025;
                if (u < 0 || u > 1) continue;
                const a = s.a + s.da * u, e = s.e + s.de * u, c = Math.cos(e);
                this.far.add(E.x + Math.cos(a) * c * FAR, E.y + Math.sin(e) * FAR, E.z + Math.sin(a) * c * FAR, 5.5 * (1 - j / 20), 0.85, 0.95, 1, (1 - j / 16) ** 2 * Math.sin(Math.PI * clamp(s.t / s.T)) * (0.4 + 0.6 * s.k));
            }
        }
        // satellites: a steady dot crossing in a minute and a half, going out as it meets the Earth's shadow
        if (this._due(dt, 'satellite', P.satellites, [25, 80])) {
            this._tick('satellite');
            const a = R(0, TAU);
            this.sats.push({ x: Math.cos(a), z: Math.sin(a), off: R(-0.7, 0.7), t: 0, T: R(70, 110), k: Math.random() < 0.25 ? 1 : 0.4, end: R(0.6, 1) });
        }
        for (let i = this.sats.length - 1; i >= 0; i--) {
            const s = this.sats[i], u = (s.t += dt) / s.T;
            if (u > s.end) { this.sats.splice(i, 1); continue; }
            const x = (u * 2 - 1) * 2.2;
            _v.set(s.x * x - s.z * s.off, 1, s.z * x + s.x * s.off).normalize();
            this.far.add(E.x + _v.x * FAR, E.y + _v.y * FAR, E.z + _v.z * FAR, 3.2 + 2.6 * s.k, 1, 0.97, 0.88, (0.35 + 0.65 * s.k) * clamp(_v.y * 3) * clamp((s.end - u) * 14) * clamp(0.25 + P.stars));
        }
    }

    _heat(dt, go, E) {
        if (go) { this._tick('heat'); const a = R(0, TAU); for (let i = 0, n = Math.floor(R(2, 5)); i < n; i++) this.flashes.push({ a: a + R(-0.12, 0.12), e: R(0.03, 0.09), t: -i * R(0.05, 0.14), k: R(0.3, 0.8) }); }
        for (let i = this.flashes.length - 1; i >= 0; i--) {
            const f = this.flashes[i];
            if ((f.t += dt) > 0.35) { this.flashes.splice(i, 1); continue; }
            if (f.t < 0) continue;
            const k = f.k * Math.exp(-f.t * 11), c = Math.cos(f.e);
            for (const [s, da] of [[700, 0], [420, 0.17], [420, -0.17]]) this.far.add(E.x + Math.cos(f.a + da) * c * FAR, E.y + Math.sin(f.e) * FAR, E.z + Math.sin(f.a + da) * c * FAR, s, 0.72, 0.76, 1, k * 0.5);
        }
    }

    /** Airliners far overhead (the sky brought down to 900 m so they're drawn): a trail that spreads or goes at once, by the day's air. */
    _jets(dt, o, go, E) {
        const J0 = go && this.jets.find((j) => !j.on);
        if (J0) { this._tick('jet'); const a = R(0, TAU), stay = hash(o.day * 4.4 + 3); Object.assign(J0, { on: true, t: 0, dx: Math.cos(a), dz: Math.sin(a), off: R(-900, 900), x0: E.x, z0: E.z, life: 8 + 130 * stay * stay, drift: R(-1, 1) }); }
        const low = clamp(1 - o.sun.y * 3.5), V = 24, H = 900, N = this.TRAIL;
        this.trailMat.uniforms.uTint.value.setRGB(1, 1 - 0.3 * low, 1 - 0.5 * low).multiplyScalar(0.12 + 0.88 * o.daylight);
        for (const J of this.jets) {
            J.mesh.visible = false;
            if (!J.on) continue;
            J.t += dt;
            const s = -2300 + V * J.t, old = Math.max(-2300, s - V * J.life);
            if (old > 2300) { J.on = false; continue; }
            const px = -J.dz, pz = J.dx, P = J.mesh.geometry.attributes.position, A = J.mesh.geometry.attributes.aA, x = J.x0 + px * J.off - E.x, z = J.z0 + pz * J.off - E.z;
            if (s < 2300) {
                const bx = E.x + x + J.dx * s, bz = E.z + z + J.dz * s;
                if (o.daylight > 0.5) this.far.add(bx, E.y + H, bz, 4, 1, 1, 1, 0.8);
                else { const on = this.t * 1.1 % 1 < 0.08; this.far.add(bx, E.y + H, bz, on ? 9 : 3, 1, on ? 1 : 0.35, on ? 1 : 0.3, 0.8 * clamp(o.clear + 0.2)); }
            }
            const k = o.clear * (0.15 + 0.85 * o.daylight);
            if (k < 0.03) continue;
            J.mesh.visible = true;
            const from = Math.min(s, 2300);
            for (let i = 0; i < N; i++) {
                const u = i / (N - 1), q = from + (old - from) * u * u, age = (s - q) / V, w = 1.3 + age * 0.2, side = J.drift * age * 0.5, a = k * 0.62 * ease(0, 0.6, age) * Math.max(0, 1 - age / J.life) ** 0.7;
                for (let e = 0; e < 2; e++) { const d = (e ? w : -w) + side; P.setXYZ(i * 2 + e, x + J.dx * q + px * d, H, z + J.dz * q + pz * d); A.setXY(i * 2 + e, a, e ? 1 : -1); }
            }
            P.needsUpdate = A.needsUpdate = true;
            place(J.mesh, E.x, E.y, E.z);
        }
    }

    _shell(o, E) {
        // over the town's ground if you're near it, else off a little way from you
        const T = o.town && Math.hypot(o.town.x - E.x, o.town.z - E.z) < 5200 ? o.town : this.site || (this.site = { x: E.x + 500, y: E.y - 2, z: E.z - 700 });
        const d = Math.hypot(T.x - E.x, T.z - E.z), s = d > 1300 ? 1300 / d : 1, x = E.x + (T.x - E.x) * s + R(-45, 45), z = E.z + (T.z - E.z) * s + R(-45, 45);
        this.shells.push({ x, z, y: T.y || 0, vx: R(-5, 5), vz: R(-5, 5), vy: R(82, 100), t: 0, fuse: R(2.7, 3.6), c: SHELLS[Math.floor(Math.random() * SHELLS.length)], kind: Math.random(), big: R(0.75, 1.25) });
        this.sounds.play('lift', LIFT, { x, z, range: 1500, level: 0.35, late: true });
        this._tick('shell');
    }
    _burst(s) {
        this.pops.push({ x: s.x, y: s.y, z: s.z, c: s.c, t: 0 });
        const willow = s.kind > 0.75, ring = s.kind < 0.16, glit = s.kind > 0.45 && !willow, n = Math.round((willow ? 90 : 130) * s.big), V = (willow ? 62 : 125) * s.big;
        const c2 = Math.random() < 0.4 ? SHELLS[Math.floor(Math.random() * SHELLS.length)] : s.c, tilt = R(0, TAU);
        for (let j = 0; j < n; j++) {
            const y = 1 - 2 * (j + 0.5) / n, a = j * 2.39996, r = Math.sqrt(1 - y * y), sp = V * (ring ? 1 : R(0.92, 1.05));
            if (ring) _v.set(Math.cos(j / n * TAU), 0, Math.sin(j / n * TAU)).applyAxisAngle(_w.set(Math.cos(tilt), 0, Math.sin(tilt)), 0.9);
            else _v.set(Math.cos(a) * r, y, Math.sin(a) * r);
            this.bits.push({ x: s.x, y: s.y, z: s.z, vx: _v.x * sp, vy: _v.y * sp, vz: _v.z * sp, t: 0, T: willow ? R(2.4, 3.6) : R(1.3, 2), c: willow ? [1, 0.72, 0.3] : j % 2 ? s.c : c2, s: willow ? 1.5 : 1.9, g: willow ? 5 : 7, d: willow ? 1 : 1.5, tail: 1, glit });
        }
        for (let j = 0; j < 7; j++) this.puffs.push({ x: s.x + R(-9, 9), y: s.y + R(-9, 9), z: s.z + R(-9, 9), t: 0, T: R(7, 12), s: R(24, 40) });
        this.sounds.play('boom', glit ? BOOM.concat(CRACKLE) : BOOM, { x: s.x, z: s.z, range: 3200, level: 1.5, late: true });
    }
    _fireworks(dt, o, k, E) {
        if (k > 0.05 && (this.next.shell -= dt) <= 0) {
            this.showT = (this.showT || 0) + 1;
            this.next.shell = this.showT % 45 > 38 ? R(0.12, 0.4) : R(0.5, 2.2);
            this._shell(o, E);
        }
        if (!this.shells.length && !this.bits.length && !this.puffs.length) { if (this.sparks.n || this.smoke.n) for (const s of [this.sparks, this.smoke]) { s.begin(E); s.end(); } return; }
        for (let i = this.shells.length - 1; i >= 0; i--) {
            const s = this.shells[i];
            s.t += dt; s.vy -= 20 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
            if (Math.random() < dt * 60) this.bits.push({ x: s.x, y: s.y, z: s.z, vx: R(-1, 1), vy: R(-3, 0), vz: R(-1, 1), t: 0, T: R(0.3, 0.7), c: [1, 0.7, 0.35], s: 0.7, g: 2, d: 1 });
            if (s.t >= s.fuse) { this.shells.splice(i, 1); this._burst(s); }
        }
        this.sparks.begin(E); this.smoke.begin(E);
        for (let i = this.bits.length - 1; i >= 0; i--) {
            const b = this.bits[i];
            if ((b.t += dt) > b.T) { this.bits[i] = this.bits[this.bits.length - 1]; this.bits.pop(); continue; }
            const q = Math.exp(-b.d * dt);
            b.vx *= q; b.vz *= q; b.vy = b.vy * q - b.g * dt;
            b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
            const f = 1 - b.t / b.T, a = f ** 0.7 * (b.glit && f < 0.6 ? (Math.random() < 0.35 ? 1.3 : 0.15) : 1), hot = clamp(0.8 - b.t * 6);
            const big = Math.max(b.s, Math.hypot(b.x - E.x, b.y - E.y, b.z - E.z) * 0.0085);
            for (let j = 0; j < (b.tail ? 4 : 1); j++) this.sparks.add(b.x - b.vx * j * 0.05, b.y - b.vy * j * 0.05, b.z - b.vz * j * 0.05, big * (1 - j * 0.18), b.c[0] + (1 - b.c[0]) * hot, b.c[1] + (1 - b.c[1]) * hot, b.c[2] + (1 - b.c[2]) * hot, a * 1.5 * (1 - j * 0.24));
        }
        // (the whole sky lit for a moment as each one goes)
        for (const f of this.pops) { f.t += dt; this.sparks.add(f.x, f.y, f.z, 260, f.c[0], f.c[1], f.c[2], 0.5 * Math.exp(-f.t * 9)); }
        while (this.pops.length && this.pops[0].t > 0.6) this.pops.shift();
        const l = 0.05 + 0.5 * o.daylight + (this.bits.length > 300 ? 0.07 : 0), W = o.windAt || { x: 0, z: 0 };
        for (let i = this.puffs.length - 1; i >= 0; i--) {
            const p = this.puffs[i];
            if ((p.t += dt) > p.T) { this.puffs.splice(i, 1); continue; }
            p.x += (W.x * 0.6 + 1) * dt; p.z += W.z * 0.6 * dt; p.s += dt * 2.5;
            this.smoke.add(p.x, p.y, p.z, p.s, l, l, l * 1.05, 0.16 * (1 - p.t / p.T));
        }
        this.sparks.end(); this.smoke.end();
    }

    _balloons(dt, o, k, E) {
        if ((this.next.balloons -= dt) <= 0) {
            this.next.balloons = 20;
            const f = this.force.balloons;
            if ((k > 0.3 || f) && !this.balloons.some((b) => b.on)) {
                this.force.balloons = 0; this._tick('balloons');
                const a = R(0, TAU), n = 1 + Math.floor(R(0, 3));
                this.balloons.forEach((b, i) => {
                    if (i >= n) return;
                    const d = R(260, 520) * (f ? 0.5 : 1);
                    Object.assign(b, { on: true, x: E.x + Math.cos(a + i * 0.5) * d, z: E.z + Math.sin(a + i * 0.5) * d, y: E.y + R(70, 190), yaw: R(0, TAU), vy: 0 });
                    b.g.visible = true;
                });
            }
        }
        const W = o.windAt || { x: 0, z: 0 };
        for (const b of this.balloons) {
            if (!b.on) continue;
            b.x += (W.x * 0.35 + 1.1) * dt; b.z += (W.z * 0.35 + 0.4) * dt;
            b.vy = clamp(b.vy + (b.burn > 0 ? 0.47 : -0.17) * dt, -0.8, 0.9); b.y = Math.max(E.y + 45, b.y + b.vy * dt);
            b.burn -= dt;
            if ((b.next -= dt) < 0) { b.burn = R(1, 2.2); b.next = b.burn + R(3, 9); this.sounds.play('burner', BURNER, { x: b.x, z: b.z, range: 420, level: 0.5 }); }
            b.m.emissiveIntensity = b.burn > 0 ? (0.1 + 0.28 * (1 - o.daylight)) * R(0.85, 1) : 0;
            b.g.rotation.y = b.yaw += dt * 0.02;
            place(b.g, b.x, b.y, b.z);
            const d = Math.hypot(b.x - E.x, b.z - E.z);
            if (d > 1700 || (k < 0.05 && d > 500)) { b.on = false; b.g.visible = false; }
        }
    }

    _birds(dt, o, P, E) {
        const B = this.birds, W = o.windAt || { x: 0, z: 0 };
        B.begin(E, 0.18 + 0.82 * o.daylight, o.fog);
        if (this._due(dt, 'geese', P.geese, [70, 240])) {
            this._tick('geese');
            const a = (Math.random() < 0.7 ? 1 : -1) * Math.PI / 2 + R(-0.5, 0.5), n = 9 + Math.floor(R(0, 14)), side = R(-170, 170);
            this.vees.push({ x: E.x - Math.cos(a) * 520 - Math.sin(a) * side, z: E.z - Math.sin(a) * 520 + Math.cos(a) * side, y: E.y + R(38, 85), a, n, left: 0.35 + Math.random() * 0.3, t: 0, honk: 2, ph: Array.from({ length: n }, () => R(0, TAU)) });
        }
        for (let i = this.vees.length - 1; i >= 0; i--) {
            const v = this.vees[i], c = Math.cos(v.a), s = Math.sin(v.a), nl = Math.round(v.n * v.left);
            v.t += dt; v.x += c * 17 * dt; v.z += s * 17 * dt;
            if (v.t > 75) { this.vees.splice(i, 1); continue; }
            for (let j = 0; j < v.n; j++) {
                const arm = j < nl ? -1 : 1, r = j === 0 ? 0 : j < nl ? j : j - nl + 1, back = r * 2.6 + Math.sin(v.t * 0.5 + v.ph[j]) * 0.5, out = arm * r * 2 + Math.cos(v.t * 0.37 + v.ph[j]) * 0.4;
                B.put(v.x - c * back - s * out, v.y + Math.sin(v.t * 0.4 + v.ph[j]) * 0.5, v.z - s * back + c * out, Math.atan2(-c, -s), 0, 0, 2, v.t * 23 + v.ph[j], 0.05, 0.62, 0.16, 0.14, 0.12);
            }
            if ((v.honk -= dt) < 0) { v.honk = R(0.25, 1.1); this.sounds.play('goose', HONK, { x: v.x, z: v.z, range: 420, level: 0.32, rate: R(0.85, 1.15) }); }
        }
        if (this.rings.length < 2 && this._due(dt, 'vultures', P.vultures * (o.open ? 1 : 0.3), [50, 160])) {
            this._tick('vultures');
            const a = R(0, TAU), d = R(90, 260);
            this.rings.push({ x: E.x + Math.cos(a) * d, z: E.z + Math.sin(a) * d, y: E.y + R(55, 90), t: 0, T: R(90, 200), list: Array.from({ length: 3 + Math.floor(R(0, 5)) }, () => ({ r: R(18, 42), a: R(0, TAU), y: R(-14, 22), w: R(0.2, 0.3), p: R(0, 9) })) });
        }
        for (let i = this.rings.length - 1; i >= 0; i--) {
            const g = this.rings[i];
            g.t += dt; g.x += (W.x * 0.25 + 0.3) * dt; g.z += W.z * 0.25 * dt; g.y += dt * 0.15;
            if (g.t > g.T || Math.hypot(g.x - E.x, g.z - E.z) > 900) { this.rings.splice(i, 1); continue; }
            const gone = g.t > g.T - 25 ? (g.t - g.T + 25) * 12 : 0;
            for (const b of g.list) {
                // (hardly a wingbeat: wings held up in a V, rocking)
                b.a += b.w * dt;
                const r = b.r + gone, beat = Math.max(0, Math.sin(g.t * 0.21 + b.p * 3) - 0.93) * 6;
                B.put(g.x + Math.cos(b.a) * r, g.y + b.y + Math.sin(g.t * 0.3 + b.p) * 2, g.z + Math.sin(b.a) * r, -b.a + Math.PI, 0, -0.3 + Math.sin(g.t * 1.3 + b.p) * 0.12, 1.9, g.t * 11, 0.24, beat, 0.07, 0.06, 0.055);
            }
        }
        // ---- starlings: one body of them that stretches, folds and turns itself inside out ----
        if (!this.flock && this._due(dt, 'starlings', P.starlings, [25, 70])) {
            this._tick('starlings');
            const a = R(0, TAU);
            this.flock = { x: E.x + Math.cos(a) * 95, z: E.z + Math.sin(a) * 95, y: E.y + 42, t: 0, T: R(60, 130), list: Array.from({ length: 520 }, () => { const u = R(-1, 1), f = R(0, TAU), r = Math.cbrt(Math.random()), q = Math.sqrt(1 - u * u); return [q * Math.cos(f) * r, u * r, q * Math.sin(f) * r, R(0, TAU)]; }) };
        }
        const S = this.flock;
        if (S) {
            const t = S.t += dt, far = t > S.T ? (t - S.T) * 9 : 0;
            if (far > 500) this.flock = null;
            else {
                const cx = S.x + Math.sin(t * 0.17) * 55 + far, cz = S.z + Math.cos(t * 0.13) * 45, cy = S.y + Math.sin(t * 0.29) * 15;
                const sx = 21 + 11 * Math.sin(t * 0.41), sz = 15 + 9 * Math.cos(t * 0.33), sy = 9 + 6 * Math.sin(t * 0.53 + 1), yaw = Math.atan2(-Math.cos(t * 0.17), Math.sin(t * 0.13));
                for (const b of S.list) {
                    // (each turns with its height in it, so a fold runs up through the whole of it)
                    const a = t * 0.5 + b[1] * 1.9 * Math.sin(t * 0.23) + b[0] * 0.5, c = Math.cos(a), s = Math.sin(a), wave = Math.sin(t * 1.9 + b[0] * 3.2 + b[2] * 2) * 0.22;
                    B.put(cx + (b[0] * c - b[2] * s) * sx, cy + (b[1] + wave) * sy, cz + (b[0] * s + b[2] * c) * sz, yaw + b[1] * 0.6, 0, 0, 0.95, t * 62 + b[3], 0, 0.85, 0.05, 0.05, 0.06);
                }
            }
        }
        B.end();
    }
}
