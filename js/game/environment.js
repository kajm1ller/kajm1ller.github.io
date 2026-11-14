/**
 * Kaj Simulator - Environment visuals
 *
 *  - CloudLayer: soft procedural cumulus puffs drifting over the player, billboarded on the GPU.
 *  - createSkyMaterial / buildEnvironmentMap: atmospheric sky dome shader and a PMREM image of it
 *    that lights every MeshStandardMaterial (cars, glass, wet roads) with sky reflections.
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Deterministic pseudo random so the world looks the same on every load
// ---------------------------------------------------------------------------
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---------------------------------------------------------------------------
// SKY
// ---------------------------------------------------------------------------
export const SKY_COLORS = Object.freeze({
    zenith: 0x3d7fd2,
    horizon: 0xcfe3f4,
    haze: 0xe9f1f8,
    ground: 0x7c8d72,
    sun: 0xfff1cf,
    fog: 0xc6dbed
});

export function createSkyMaterial(sunDirection) {
    return new THREE.ShaderMaterial({
        name: 'AtmosphericSkyShader',
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
            uSunDir: { value: sunDirection.clone().normalize() },
            uZenithColor: { value: new THREE.Color(SKY_COLORS.zenith) },
            uHorizonColor: { value: new THREE.Color(SKY_COLORS.horizon) },
            uHazeColor: { value: new THREE.Color(SKY_COLORS.haze) },
            uGroundColor: { value: new THREE.Color(SKY_COLORS.ground) },
            // The scene's fog colour (game.html hands over scene.fog.color itself, so it follows the day): the sky fades
            // into it at the horizon, where the fogged ground meets it
            uFogColor: { value: new THREE.Color(SKY_COLORS.fog) },
            uFogBlend: { value: 0 },
            uSunColor: { value: new THREE.Color(SKY_COLORS.sun) },
            // Day/night cycle (dayNight.js): solar disc strength, star field, moon disc and its direction
            uSunDisc: { value: 1 },
            uStars: { value: 0 },
            uMoon: { value: 0 },
            uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
            uTime: { value: 0 }
        },
        vertexShader: `
            varying vec3 vWorldDir;
            void main() {
                vec4 wp = modelMatrix * vec4(position, 1.0);
                // (seen from the eye, not the dome's centre: from up high the horizon stays level with the eye)
                vWorldDir = normalize(wp.xyz - cameraPosition);
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: `
            uniform vec3 uSunDir;
            uniform vec3 uZenithColor;
            uniform vec3 uHorizonColor;
            uniform vec3 uHazeColor;
            uniform vec3 uGroundColor;
            uniform vec3 uFogColor;
            uniform float uFogBlend;
            uniform vec3 uSunColor;
            uniform float uSunDisc;
            uniform float uStars;
            uniform float uMoon;
            uniform vec3 uMoonDir;
            uniform float uTime;
            varying vec3 vWorldDir;
            float hash13(vec3 p) {
                p = fract(p * 0.1031);
                p += dot(p, p.zyx + 31.32);
                return fract((p.x + p.y) * p.z);
            }
            void main() {
                vec3 dir = normalize(vWorldDir);
                float y = dir.y;
                vec3 sunDir = normalize(uSunDir);
                float sunDot = max(dot(dir, sunDir), 0.0);
                vec3 skyCol;
                if (y >= 0.0) {
                    // Blue overhead, pale at the horizon, with a thin bright haze band right at the horizon
                    float t = pow(clamp(y, 0.0, 1.0), 0.42);
                    skyCol = mix(uHorizonColor, uZenithColor, t);
                    float haze = exp(-y * 14.0);
                    skyCol = mix(skyCol, uHazeColor, haze * 0.75);
                } else {
                    skyCol = mix(uHazeColor, uGroundColor, clamp(-y * 6.0, 0.0, 1.0));
                }
                // Into the fog at the horizon: the ground past the fog is drawn in its colour, so without this a pale
                // band with a hard top edge showed between the fogged ground and the sky (badly so from up high)
                skyCol = mix(skyCol, uFogColor, uFogBlend * (y > 0.0 ? exp(-y * 26.0) : 1.0));
                // Mie forward scattering: warm glow around the sun, strongest near the horizon
                float mie = pow(sunDot, 10.0) * 0.28 + pow(sunDot, 90.0) * 0.55;
                skyCol += uSunColor * mie;
                // Solar disc
                skyCol += vec3(1.0, 0.98, 0.92) * smoothstep(0.9988, 0.9997, sunDot) * 2.0 * uSunDisc;
                if (y > 0.0) {
                    // Stars: one candidate per small cell of the dome, a few of which are lit and twinkle
                    if (uStars > 0.001) {
                        vec3 sp = dir * 420.0;
                        vec3 cell = floor(sp);
                        float h = hash13(cell);
                        if (h > 0.9965) {
                            float d = length(fract(sp) - 0.5);
                            float twinkle = 0.7 + 0.3 * sin(uTime * (1.5 + h * 40.0) + h * 600.0);
                            float mag = (h - 0.9965) / 0.0035;
                            skyCol += vec3(0.85, 0.9, 1.0) * smoothstep(0.42, 0.0, d) * (0.35 + mag * 1.2) * twinkle
                                * uStars * smoothstep(0.0, 0.18, y);
                        }
                    }
                    // Moon: pale disc with a soft halo
                    float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
                    skyCol += vec3(0.9, 0.93, 1.0) * smoothstep(0.99979, 0.99987, moonDot) * 1.4 * uMoon;
                    skyCol += vec3(0.35, 0.42, 0.6) * pow(moonDot, 400.0) * 0.45 * uMoon;
                }
                gl_FragColor = vec4(skyCol, 1.0);
            }
        `
    });
}

/**
 * Render the sky dome into a PMREM cube so MeshStandardMaterial surfaces reflect the sky.
 * The dome itself is 2400 units across, so the cube camera has to see that far.
 */
export function buildEnvironmentMap(renderer, skyMaterial) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 16), skyMaterial);
    envScene.add(dome);
    const target = pmrem.fromScene(envScene, 0.02, 1, 3000);
    dome.geometry.dispose();
    pmrem.dispose();
    return target.texture;
}

// ---------------------------------------------------------------------------
// CLOUDS
// ---------------------------------------------------------------------------

/** Paint one soft, lumpy cumulus puff into a canvas texture */
function createPuffTexture(size = 256, seed = 7) {
    const rand = mulberry32(seed);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'lighter';
    const centre = size / 2;
    const lumps = 18;
    for (let i = 0; i < lumps; i++) {
        const ang = rand() * Math.PI * 2;
        const dist = Math.pow(rand(), 0.7) * size * 0.22;
        const x = centre + Math.cos(ang) * dist;
        const y = centre + Math.sin(ang) * dist * 0.75 + size * 0.03;
        const r = size * (0.12 + rand() * 0.16);
        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, 'rgba(255,255,255,0.55)');
        grad.addColorStop(0.45, 'rgba(255,255,255,0.28)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Fade everything out towards the edge of the sprite so the quad never shows
    ctx.globalCompositeOperation = 'destination-in';
    const edge = ctx.createRadialGradient(centre, centre, size * 0.18, centre, centre, size * 0.5);
    edge.addColorStop(0, 'rgba(255,255,255,1)');
    edge.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    return tex;
}

export class CloudLayer {
    /**
     * @param {object} options
     *   clumps        number of clouds (default 34)
     *   puffsPerClump average puffs per cloud (default 7)
     *   radius        clouds live within this XZ radius of the player (default 1700)
     *   minAltitude / maxAltitude cloud base heights (default 230 / 360)
     *   windSpeed     drift speed in units/s (default 4)
     *   sunDirection  for the lit-side shading
     */
    constructor(options = {}) {
        this.radius = options.radius || 1700;
        this.windSpeed = options.windSpeed !== undefined ? options.windSpeed : 4;
        const clumpCount = options.clumps || 34;
        const puffsPerClump = options.puffsPerClump || 7;
        const minAlt = options.minAltitude || 230;
        const maxAlt = options.maxAltitude || 360;
        const sunDir = (options.sunDirection || new THREE.Vector3(0.4, 0.8, 0.3)).clone().normalize();
        const rand = mulberry32(options.seed || 99);

        this.clumps = [];
        this.puffs = [];
        for (let c = 0; c < clumpCount; c++) {
            const ang = rand() * Math.PI * 2;
            const dist = Math.sqrt(rand()) * this.radius;
            const clump = {
                x: Math.cos(ang) * dist,
                z: Math.sin(ang) * dist,
                y: minAlt + rand() * (maxAlt - minAlt),
                puffs: []
            };
            const n = Math.max(3, Math.round(puffsPerClump * (0.6 + rand() * 0.8)));
            const spread = 70 + rand() * 110;
            for (let p = 0; p < n; p++) {
                const px = (rand() - 0.5) * spread;
                const pz = (rand() - 0.5) * spread * 0.55;
                const centreness = 1 - Math.min(1, Math.hypot(px, pz) / (spread * 0.5));
                const puff = {
                    clump,
                    ox: px,
                    oy: (rand() - 0.2) * 22 + centreness * 26,
                    oz: pz,
                    size: 55 + rand() * 60 + centreness * 50,
                    alpha: 0.55 + rand() * 0.35,
                    shade: 0.82 + centreness * 0.18
                };
                clump.puffs.push(puff);
                this.puffs.push(puff);
            }
            this.clumps.push(clump);
        }

        const geometry = new THREE.PlaneGeometry(1, 1);
        this.material = new THREE.ShaderMaterial({
            name: 'CloudPuffShader',
            transparent: true,
            depthWrite: false,
            depthTest: true,
            side: THREE.DoubleSide,
            uniforms: {
                uMap: { value: createPuffTexture(256, 7) },
                uSunDir: { value: sunDir },
                uFadeNear: { value: this.radius * 0.55 },
                uFadeFar: { value: this.radius * 0.98 },
                uLitColor: { value: new THREE.Color(0xffffff) },
                uShadeColor: { value: new THREE.Color(0xb7c6d8) }
            },
            vertexShader: `
                varying vec2 vUv;
                varying float vAlpha;
                varying float vShade;
                varying float vFade;
                varying vec3 vToSun;
                uniform float uFadeNear;
                uniform float uFadeFar;
                uniform vec3 uSunDir;
                void main() {
                    vUv = uv;
                    vec4 centre = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
                    float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
                    float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));
                    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
                    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
                    vec3 worldPos = centre.xyz + camRight * (position.x * sx) + camUp * (position.y * sy);
                    #ifdef USE_INSTANCING_COLOR
                        vAlpha = instanceColor.r;
                        vShade = instanceColor.g;
                    #else
                        vAlpha = 0.8;
                        vShade = 1.0;
                    #endif
                    vec4 mvPosition = viewMatrix * vec4(worldPos, 1.0);
                    float dist = length(worldPos.xz - cameraPosition.xz);
                    vFade = 1.0 - smoothstep(uFadeNear, uFadeFar, dist);
                    // Which side of the sprite faces the sun (screen space), for a lit edge
                    vec3 sunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
                    vToSun = sunView;
                    gl_Position = projectionMatrix * mvPosition;
                }
            `,
            fragmentShader: `
                uniform sampler2D uMap;
                uniform vec3 uLitColor;
                uniform vec3 uShadeColor;
                varying vec2 vUv;
                varying float vAlpha;
                varying float vShade;
                varying float vFade;
                varying vec3 vToSun;
                void main() {
                    vec4 tex = texture2D(uMap, vUv);
                    float a = tex.a * vAlpha * vFade;
                    if (a < 0.003) discard;
                    // Bright on top and on the sun-facing side, bluish grey underneath
                    vec2 fromCentre = vUv - 0.5;
                    float lit = clamp(0.55 + fromCentre.y * 1.3 + dot(fromCentre, vToSun.xy) * 0.9, 0.0, 1.0);
                    vec3 col = mix(uShadeColor, uLitColor, lit) * vShade;
                    gl_FragColor = vec4(col, a);
                }
            `
        });

        this.mesh = new THREE.InstancedMesh(geometry, this.material, this.puffs.length);
        this.mesh.name = 'cloud_layer';
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = -5;
        this.mesh.matrixAutoUpdate = false;
        const color = new THREE.Color();
        for (let i = 0; i < this.puffs.length; i++) {
            color.setRGB(this.puffs[i].alpha, this.puffs[i].shade, 0);
            this.mesh.setColorAt(i, color);
        }
        this.mesh.instanceColor.needsUpdate = true;

        this._matrix = new THREE.Matrix4();
        this._sortTimer = 0;
        this._order = this.puffs.map((_, i) => i);
        this._dist = new Float32Array(this.puffs.length);
        this._centre = new THREE.Vector3();
        this._writeMatrices(new THREE.Vector3());
    }

    _writeMatrices(camPos) {
        const m = this._matrix;
        const puffs = this.puffs;
        // Back-to-front so overlapping translucent puffs blend correctly
        const dist = this._dist;
        for (let i = 0; i < puffs.length; i++) {
            const p = puffs[i];
            const x = p.clump.x + p.ox - camPos.x;
            const y = p.clump.y + p.oy - camPos.y;
            const z = p.clump.z + p.oz - camPos.z;
            dist[i] = x * x + y * y + z * z;
        }
        this._order.sort((a, b) => dist[b] - dist[a]);
        for (let k = 0; k < this._order.length; k++) {
            const p = puffs[this._order[k]];
            m.makeScale(p.size * 1.6, p.size, 1);
            m.setPosition(p.clump.x + p.ox, p.clump.y + p.oy, p.clump.z + p.oz);
            this.mesh.setMatrixAt(k, m);
            // Keep per-instance colour aligned with the sorted order
        }
        const color = new THREE.Color();
        for (let k = 0; k < this._order.length; k++) {
            const p = puffs[this._order[k]];
            color.setRGB(p.alpha, p.shade, 0);
            this.mesh.setColorAt(k, color);
        }
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.instanceColor.needsUpdate = true;
    }

    /**
     * @param {number} dt seconds since last frame
     * @param {THREE.Vector3} centre player / camera position the cloud field is kept around
     */
    update(dt, centre) {
        const r = this.radius;
        const drift = this.windSpeed * dt;
        for (let i = 0; i < this.clumps.length; i++) {
            const c = this.clumps[i];
            c.x += drift * 0.86;
            c.z += drift * 0.5;
            // Wrap clouds that fall too far behind the player to the far side of the field
            if (c.x - centre.x > r) c.x -= r * 2;
            else if (c.x - centre.x < -r) c.x += r * 2;
            if (c.z - centre.z > r) c.z -= r * 2;
            else if (c.z - centre.z < -r) c.z += r * 2;
        }
        this._sortTimer -= dt;
        if (this._sortTimer <= 0) {
            this._sortTimer = 0.25;
            this._writeMatrices(centre);
        }
    }

    dispose() {
        this.mesh.geometry.dispose();
        this.material.uniforms.uMap.value.dispose();
        this.material.dispose();
    }
}
