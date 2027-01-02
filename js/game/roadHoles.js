/**
 * js/game/roadHoles.js
 *
 * Potholes: ragged-edged, with the gravel showing and water standing in them after rain, always in the same places. A wheel
 * in one is a bang through the car (game.html). More of them on the small streets than the big, and most at winter's end.
 *
 *   const holes = new RoadHoles(scene, { ground(x, z), lanes(x, z, r) -> [{ x, z, yaw, seed, bad (0..1) }] });
 *   holes.update(dt, { eye, month, wet, light, sky: Color })    holes.hit(x0, z0, x1, z1) -> the hole a wheel crossed, or null
 */
import * as THREE from 'three';
import { Copies, hash, hash2, clamp } from './lifeKit.js';

export const HOLES = { RANGE: 95, EVERY: 46, SIZE: [0.34, 0.78] };
/** How many of the places a hole could be have one, by month: the thaw opens them, the summer's crews fill them. */
export const holeShare = (month) => [0.45, 0.6, 0.75, 0.65, 0.45, 0.35, 0.28, 0.25, 0.25, 0.28, 0.32, 0.38][month];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _y = new THREE.Quaternion();

export class RoadHoles {
    constructor(scene, env) {
        this.env = env;
        this.u = { uWater: { value: 0 }, uLight: { value: 1 }, uSky: { value: new THREE.Color(0x9ab0c4) }, uSnowIn: { value: 0 } };
        const mat = new THREE.ShaderMaterial({
            name: 'Pothole', uniforms: this.u, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3,
            vertexShader: `varying vec2 vP; varying float vS; varying float vD; varying vec3 vV; void main() { vP = position.xz * 2.0; vec4 w = instanceMatrix * vec4(position, 1.0); vS = fract(sin(instanceMatrix[3].x * 12.9 + instanceMatrix[3].z * 78.2) * 437.5); vec4 mv = modelViewMatrix * w; vD = length(mv.xyz); vV = (modelMatrix * w).xyz - cameraPosition; gl_Position = projectionMatrix * mv; }`,
            fragmentShader: `varying vec2 vP; varying float vS; varying float vD; varying vec3 vV; uniform float uWater, uLight, uSnowIn; uniform vec3 uSky;
                float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
                float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0)), f.x), f.y); }
                void main() {
                    float a = atan(vP.y, vP.x), r = length(vP), edge = 0.6 + 0.2 * n(vec2(a * 1.3 + 9.0, vS * 40.0)) + 0.12 * n(vec2(a * 4.5 + 20.0, vS * 90.0)) - 0.06;
                    float d = r / edge;
                    if (d > 1.35) discard;
                    // broken lip, a wall in shade on the sunward side, gravel in the bottom, crumbs round about
                    float stones = n(vP * 11.0 + vS * 30.0) * 0.55 + n(vP * 25.0 + vS * 50.0) * 0.45, deep = smoothstep(1.0, 0.72, d);
                    vec3 c = mix(vec3(0.055, 0.053, 0.05), vec3(0.2, 0.175, 0.14), stones * deep);
                    c *= 0.5 + 0.5 * smoothstep(-0.9, 0.9, vP.y + vP.x * 0.4) + 0.25 * smoothstep(0.55, 0.2, d);
                    float alpha = smoothstep(1.03, 0.95, d) * 0.94;
                    float crumbs = step(0.72, h(floor(vP * 13.0 + vS * 9.0))) * smoothstep(1.35, 1.0, d) * step(1.0, d);
                    alpha = max(alpha, crumbs * 0.55);
                    float pool = uWater * smoothstep(0.93, 0.78, d), g = pow(1.0 - clamp(-normalize(vV).y, 0.0, 1.0), 3.0);
                    c *= 0.12 + 0.88 * uLight;
                    c = mix(c, c * 0.4 + uSky * (0.04 + 0.34 * g) * (0.2 + 0.8 * uLight), pool);
                    c = mix(c, vec3(0.75, 0.79, 0.85) * (0.12 + 0.88 * uLight), uSnowIn * deep * 0.85);
                    gl_FragColor = vec4(c, alpha * (1.0 - smoothstep(60.0, 92.0, vD)));
                    #include <colorspace_fragment>
                }`
        });
        this.draw = new Copies(scene, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, 90, 'potholes', { order: 1 });
        this.list = []; this.at = { x: 1e9, z: 1e9 }; this.month = -1; this.hits = 0;
    }
    update(dt, o) {
        const E = o.eye;
        this.u.uWater.value = clamp(o.wet * 1.4); this.u.uLight.value = o.light; if (o.sky) this.u.uSky.value.copy(o.sky); this.u.uSnowIn.value = clamp(o.snow * 1.5);
        if (Math.hypot(E.x - this.at.x, E.z - this.at.z) < 18 && o.month === this.month) return;
        this.at = { x: E.x, z: E.z }; this.month = o.month;
        const share = holeShare(o.month), G = this.env.ground;
        this.list.length = 0;
        for (const L of this.env.lanes(E.x, E.z, HOLES.RANGE)) {
            const k = hash2(L.x, L.z);
            if (k > share * (L.bad ?? 1) * 0.55) continue;
            const side = (hash(k * 91) - 0.5) * 2.1, x = L.x + Math.cos(L.yaw) * side, z = L.z - Math.sin(L.yaw) * side, y = G(x, z), s = HOLES.SIZE[0] + hash(k * 47) * (HOLES.SIZE[1] - HOLES.SIZE[0]);
            if (Number.isFinite(y)) this.list.push({ x, z, y, s, yaw: hash(k * 13) * 6.283, id: Math.round(x * 2) * 100003 + Math.round(z * 2) });
        }
        this.draw.begin(E);
        for (const h of this.list) {
            const e = 0.6;
            _n.set(G(h.x - e, h.z) - G(h.x + e, h.z), 2 * e, G(h.x, h.z - e) - G(h.x, h.z + e)).normalize();
            _q.setFromUnitVectors(_up, _n).multiply(_y.setFromAxisAngle(_up, h.yaw));
            this.draw.add(_m.compose(_p.set(h.x, h.y + 0.024, h.z), _q, _s.set(h.s * 1.6, 1, h.s * 1.25)));
        }
        this.draw.end();
    }
    hit(x0, z0, x1, z1) {
        for (const h of this.list) {
            const dx = x1 - x0, dz = z1 - z0, t = clamp(((h.x - x0) * dx + (h.z - z0) * dz) / (dx * dx + dz * dz || 1)), r = h.s * 0.5;
            if ((x0 + dx * t - h.x) ** 2 + (z0 + dz * t - h.z) ** 2 < r * r) return h;
        }
        return null;
    }
}
