/**
 * js/game/rainbow.js
 *
 * When the sun comes out while it's still wet in the air there's a rainbow, opposite the sun, at the angle a real one
 * is: 42 degrees round the point straight across from it (so it's tall early and late, and there's none near midday), with the
 * fainter second one outside it the other way round and the sky a little lighter inside.
 *
 *   const bow = new Rainbow(scene);  bow.update(dt, { eye, sun (direction to it), daylight, rain, overcast, wet });
 */
import * as THREE from 'three';

/** How strong it is now: low sun, some of it getting through, rain just falling or only just over. */
export function bowStrength({ sunY, daylight, rain, overcast, since }) {
    if (sunY <= 0.02 || sunY > 0.66) return 0;              // (past 42 degrees up the whole bow's under the ground)
    const through = Math.max(0, Math.min(1, (0.62 - overcast) / 0.35)), wet = rain > 0.03 ? 1 : Math.max(0, 1 - since / 150);
    return daylight * through * wet;
}

export class Rainbow {
    constructor(scene) {
        this.since = 1e9;
        this.k = 0;
        this.u = { uAnti: { value: new THREE.Vector3(0, -1, 0) }, uK: { value: 0 } };
        const mat = new THREE.ShaderMaterial({
            name: 'Rainbow', side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, uniforms: this.u,
            blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
            vertexShader: `varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, p.w * 0.999995, p.w); }`,
            fragmentShader: `
                varying vec3 vD; uniform vec3 uAnti; uniform float uK;
                vec3 band(float t) {       // 0 violet .. 1 red
                    vec3 c = vec3(smoothstep(0.42, 0.75, t) + 0.35 * smoothstep(0.2, 0.0, t), smoothstep(0.12, 0.45, t) * smoothstep(0.95, 0.6, t), smoothstep(0.55, 0.2, t));
                    return c * smoothstep(-0.06, 0.1, t) * smoothstep(1.08, 0.9, t);
                }
                void main() {
                    vec3 d = normalize(vD);
                    float a = degrees(acos(clamp(dot(d, uAnti), -1.0, 1.0)));
                    vec3 c = band((a - 40.3) / 2.1) + band((53.6 - a) / 3.0) * 0.2 + vec3(0.16) * smoothstep(41.0, 30.0, a) * step(a, 41.0);
                    float up = smoothstep(-0.01, 0.07, d.y);
                    gl_FragColor = vec4(c * uK * 0.045 * up, 0.0);
                    #include <colorspace_fragment>
                }`
        });
        this.mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
        this.mesh.name = 'rainbow';
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 2;
        this.mesh.visible = false;
        scene.add(this.mesh);
    }
    update(dt, o) {
        this.since = o.rain > 0.08 ? 0 : this.since + dt;
        const want = o.inside ? 0 : bowStrength({ sunY: o.sun.y, daylight: o.daylight, rain: o.rain, overcast: o.overcast, since: this.since });
        this.k += (want - this.k) * Math.min(1, dt * 0.25);
        if (this.force !== undefined) this.k = this.force;
        this.mesh.visible = this.k > 0.01;
        this.u.uK.value = this.k;
        this.u.uAnti.value.copy(o.sun).normalize().negate();
    }
}
