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
            uTime: { value: 0 },
            // 0..1 how much the sun is setting / rising (dayNight.js): the warm band towards it, the pink belt opposite
            uGolden: { value: 0 },
            // (nightSky.js) the moon's phase (0 new, 0.5 full) and an eclipse; the Milky Way; four towns' glow (way x, z, how
            // bright) on the horizon; the green before a tornado
            uPhase: { value: 0.5 }, uEclipse: { value: 0 }, uMilky: { value: 0 }, uTownK: { value: 0 }, uStorm: { value: 0 },
            uTown: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }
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
            uniform float uGolden, uPhase, uEclipse, uMilky, uTownK, uStorm;
            uniform vec3 uTown[4];
            varying vec3 vWorldDir;
            float hash13(vec3 p) {
                p = fract(p * 0.1031);
                p += dot(p, p.zyx + 31.32);
                return fract((p.x + p.y) * p.z);
            }
            float vnoise(vec3 p) {
                vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
                return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
                    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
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
                // Sunset / sunrise: the horizon burns orange towards the sun and fades to gold and then rose round the
                // sky, the zenith deepens, and opposite the sun a pink band (the Belt of Venus) sits over the
                // horizon's blue-grey shadow of the earth
                if (uGolden > 0.001) {
                    vec2 hd = normalize(dir.xz + vec2(1e-5)), sd = normalize(sunDir.xz + vec2(1e-5));
                    float az = dot(hd, sd) * 0.5 + 0.5;
                    float yy = max(y, 0.0);
                    float band = exp(-yy * 5.5);
                    vec3 fire = mix(vec3(0.95, 0.32, 0.22), vec3(1.0, 0.55, 0.16), az);
                    skyCol += uGolden * band * fire * (0.12 + 0.95 * pow(az, 3.0)) * (y > -0.05 ? 1.0 : 0.4);
                    skyCol = mix(skyCol, skyCol * vec3(0.78, 0.72, 1.0), uGolden * smoothstep(0.15, 0.8, yy) * 0.5);
                    float belt = smoothstep(0.02, 0.1, yy) * exp(-yy * 7.0) * pow(1.0 - az, 2.5);
                    skyCol += uGolden * belt * vec3(0.55, 0.28, 0.38) * 0.7;
                    skyCol = mix(skyCol, vec3(0.32, 0.36, 0.5) * dot(skyCol, vec3(0.4)), uGolden * pow(1.0 - az, 3.0) * exp(-yy * 30.0) * 0.5 * step(0.0, y));
                }
                // Mie forward scattering: warm glow around the sun, strongest near the horizon (wider as it sets)
                float mie = pow(sunDot, mix(10.0, 4.0, uGolden)) * (0.28 + 0.3 * uGolden) + pow(sunDot, 90.0) * 0.55;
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
                    // The Milky Way: a band of cloudy light with dark lanes down it, out away from the towns
                    if (uMilky > 0.01) {
                        float lat = dot(dir, normalize(vec3(0.62, 0.42, -0.66)));
                        float n = vnoise(dir * 7.0) * 0.6 + vnoise(dir * 17.0) * 0.4;
                        float band = exp(-lat * lat * 24.0) * (0.35 + 0.9 * n) * (1.0 - 0.75 * exp(-pow((lat + (n - 0.5) * 0.16) * 15.0, 2.0)) * smoothstep(0.35, 0.6, n));
                        skyCol += vec3(0.62, 0.66, 0.82) * band * 0.24 * uMilky * smoothstep(0.02, 0.35, y);
                        vec3 dp = dir * 700.0, dc = floor(dp); float dh = hash13(dc);
                        skyCol += vec3(0.8, 0.85, 1.0) * step(0.985 - 0.02 * band, dh) * smoothstep(0.45, 0.0, length(fract(dp) - 0.5)) * 0.5 * uMilky * (0.25 + band) * smoothstep(0.05, 0.3, y);
                    }
                    // Moon: a ball lit from one side (its phase), its seas, the earth's light on the dark of it
                    vec3 md = normalize(uMoonDir);
                    float moonDot = max(dot(dir, md), 0.0), lit = 0.5 - 0.5 * cos(uPhase * 6.28318);
                    if (moonDot > 0.9995 && uMoon > 0.001) {
                        vec3 mr = normalize(cross(md, vec3(0.0, 1.0, 0.0))), mu = cross(mr, md);
                        vec2 q = vec2(dot(dir, mr), dot(dir, mu)) / 0.0195;
                        float r2 = dot(q, q);
                        if (r2 < 1.1) {
                            vec3 n = vec3(q, sqrt(max(0.0, 1.0 - r2)));
                            float day = smoothstep(-0.04, 0.22, dot(n, vec3(sin(uPhase * 6.28318), 0.0, -cos(uPhase * 6.28318))));
                            float seas = 1.0 - 0.34 * smoothstep(0.5, 0.66, vnoise(n * 2.3 + 4.0) * 0.7 + vnoise(n * 6.0) * 0.3);
                            vec3 face = vec3(0.9, 0.93, 1.0) * 0.62 * day * seas + vec3(0.016, 0.019, 0.028);
                            face = mix(face, vec3(0.34, 0.09, 0.035) * seas * (0.45 + 0.3 * n.x), uEclipse);
                            skyCol = mix(skyCol, skyCol * 0.3 + face, smoothstep(1.06, 0.94, r2) * uMoon);
                        }
                    }
                    skyCol += vec3(0.35, 0.42, 0.6) * pow(moonDot, 400.0) * 0.45 * uMoon * (0.15 + 0.85 * lit) * (1.0 - 0.8 * uEclipse);
                }
                // The towns' lights on the haze over the horizon
                if (uTownK > 0.01 && y > -0.05) {
                    vec2 th = normalize(dir.xz + vec2(1e-5));
                    for (int i = 0; i < 4; i++) skyCol += vec3(0.95, 0.6, 0.32) * uTown[i].z * pow(max(0.0, dot(th, uTown[i].xy)), 26.0) * exp(-max(y, 0.0) * 11.0) * 0.3 * uTownK;
                }
                skyCol = mix(skyCol, dot(skyCol, vec3(0.36)) * vec3(0.72, 1.16, 0.72), uStorm * 0.42);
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
// SKY CLOUDS: a layer of cumulus 1.4 km up and wisps of cirrus 6 km up, drawn on a dome round the camera
// ---------------------------------------------------------------------------
/**
 * The clouds are worked out per pixel from where the view ray meets the cloud layer: a domain-warped noise field
 * (the warp drifts at its own speed and direction, so the shapes billow and change as they go by, never the same
 * twice), thresholded by how much of the sky they cover (`uCover`: fair-weather cumulus to a solid overcast),
 * self-shadowed by a couple of steps towards the sun (sunlit tops, grey bases, a bright silver edge round the sun),
 * and melting into the haze towards the horizon. Colours come from dayNight.js (`uLit` / `uShade`: white by day,
 * gold and rose at sunset, blue-grey at night) and weather.js greys them. Transparent, drawn after the sun so the
 * clouds pass in front of it.
 *
 *   const sc = createSkyClouds({ octaves, shadowSteps })   sc.mesh (add to the scene), sc.uniforms,
 *   sc.update(dt, camera.position, windMps)                drift and follow the camera
 */
export function createSkyClouds(o = {}) {
    const oct = Math.max(2, Math.min(6, o.octaves || 5));
    const steps = Math.max(1, Math.min(3, o.shadowSteps || 2));
    const uniforms = {
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
        uLit: { value: new THREE.Color(0xffffff) },
        uShade: { value: new THREE.Color(0xa9b6c6) },
        uSky: { value: new THREE.Color(0xbcd4ee) },
        uCover: { value: 0.32 },
        uDark: { value: 0 },
        uOpacity: { value: 1 },
        uFlash: { value: 0 },
        uWind: { value: new THREE.Vector2() },
        uTime: { value: 0 }
    };
    const mat = new THREE.ShaderMaterial({
        name: 'SkyCloudsShader',
        uniforms,
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.BackSide,
        defines: { OCT: oct, STEPS: steps },
        vertexShader: `
            varying vec3 vDir;
            void main() {
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vDir = wp.xyz - cameraPosition;
                gl_Position = projectionMatrix * viewMatrix * wp;
            }`,
        fragmentShader: `
            uniform vec3 uSunDir, uLit, uShade, uSky;
            uniform float uCover, uDark, uOpacity, uFlash, uTime;
            uniform vec2 uWind;
            varying vec3 vDir;
            float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
            float vnoise(vec2 p) {
                vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
                return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
            }
            const mat2 ROT = mat2(1.6, 1.2, -1.2, 1.6);
            float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < OCT; i++) { s += a * vnoise(p); p = ROT * p; a *= 0.5; } return s; }
            float fbm3(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = ROT * p; a *= 0.5; } return s; }
            // the cumulus layer at w (km): x the cloud's density, y the noise under it (texture for an overcast);
            // billowing: the warp drifts against the wind at its own pace, so the shapes change as they go
            vec2 cumulus(vec2 w) {
                vec2 q = w * 1.7 + uWind;
                vec2 warp = vec2(fbm3(q * 0.3 + vec2(uTime * 0.008, 1.7)), fbm3(q * 0.3 + vec2(4.3, -uTime * 0.007)));
                float n = fbm(q + (warp - 0.5) * 1.1);
                // big patches: some of the sky stays open even on a cloudy day, some is socked in
                float big = vnoise(w * 0.12 + uWind * 0.1 + 13.0);
                float th = mix(0.7, 0.18, uCover) + (big - 0.5) * 0.18 * (1.0 - uCover);
                float dd = smoothstep(th, th + 0.13, n);
                return vec2(sqrt(dd), n);    // (sqrt: full, rounded puffs with a quick soft edge)
            }
            void main() {
                vec3 d = normalize(vDir);
                if (d.y < 0.012) discard;
                float camY = cameraPosition.y;
                vec2 sd = normalize(uSunDir.xz + vec2(1e-4));
                float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
                vec4 acc = vec4(0.0);
                // ---- cirrus, 6 km up: thin streaks, stretched along the wind ----
                {
                    float t = (6000.0 - camY) / d.y;
                    vec2 w = (cameraPosition.xz + d.xz * t) * 0.001;
                    vec2 q = vec2(w.x * 0.35 + w.y * 0.2, w.y * 1.4 - w.x * 0.3) + uWind * 0.35;
                    float c = smoothstep(0.52, 0.78, fbm3(q * 0.6) * 0.6 + vnoise(q * 3.1) * 0.4) * (0.2 + 0.5 * uCover) * (1.0 - uDark);
                    float fade = exp(-t * 0.001 * 0.012) * smoothstep(0.012, 0.15, d.y);
                    vec3 col = mix(uShade, uLit, 0.85) + uLit * pow(sunDot, 5.0) * 0.6;
                    acc = vec4(col, c * fade * 0.55);
                }
                // ---- cumulus, 1.4 km up ----
                float base = 1400.0;
                float below = 1.0 - smoothstep(base * 0.65, base * 0.95, camY);   // (flying up into them: they thin away)
                if (below > 0.0) {
                    float t = (base - camY) / d.y;
                    vec2 w = (cameraPosition.xz + d.xz * t) * 0.001;
                    vec2 cn = cumulus(w);
                    float dens = cn.x;
                    if (dens > 0.002) {
                        // light through it: a step or two towards the sun; a low sun lights the undersides instead,
                        // so the cloud in its way counts for less
                        float occ = 0.0;
                        occ += cumulus(w + sd * 0.12).x * 0.6;
                        #if STEPS > 1
                        occ += cumulus(w + sd * 0.3).x * 0.4;
                        #endif
                        #if STEPS > 2
                        occ += cumulus(w + sd * 0.6).x * 0.25;
                        #endif
                        float sunHigh = smoothstep(-0.05, 0.45, uSunDir.y);
                        float light = exp(-occ * mix(0.5, 1.1, sunHigh) * (1.0 + uDark * 2.0));
                        // thick middles are a little greyer underneath; the thin edges glow
                        float thick = smoothstep(0.55, 1.0, dens);
                        vec3 col = mix(uShade, uLit, mix(0.3, 1.0, light) * (1.0 - 0.22 * thick));
                        col = mix(col, uSky, (1.0 - dens) * 0.2);
                        // the silver lining: forward scattering round the sun, strongest at the thin edges
                        col += uLit * pow(sunDot, 7.0) * (1.0 - thick) * (0.4 + light) * 0.55 * (1.0 - uDark);
                        // an overcast: one dark deck, the lumps of it showing as soft light and dark (no bright edges)
                        vec3 deck = uShade * (0.62 + 0.75 * smoothstep(0.25, 0.75, cn.y)) + uLit * 0.08;
                        col = mix(col, deck, smoothstep(0.2, 0.8, uDark));
                        col += vec3(0.75, 0.8, 1.0) * uFlash * (0.5 + thick);
                        // far off they flatten into the haze (and the layer's edge never shows)
                        float dist = t * 0.001;
                        float fade = exp(-dist * 0.045) * smoothstep(0.012, 0.07, d.y);
                        float a = clamp(dens * mix(1.25, 2.5, uDark), 0.0, 1.0) * fade * below;
                        col = mix(uSky, col, fade);
                        acc.rgb = mix(acc.rgb, col, a / max(1e-3, a + acc.a * (1.0 - a)));
                        acc.a = a + acc.a * (1.0 - a);
                    }
                }
                if (acc.a < 0.003) discard;
                // (written like the sky dome behind it: no tone mapping, so the two meet seamlessly)
                gl_FragColor = vec4(acc.rgb, acc.a * uOpacity);
            }`
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(2300, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), mat);
    mesh.name = 'sky_clouds';
    mesh.frustumCulled = false;
    mesh.renderOrder = -4;            // (after the sun's corona, before anything else see-through)
    const wind = new THREE.Vector2(0.86, 0.5).normalize();
    return {
        mesh, uniforms,
        update(dt, camPos, windMps = 4) {
            uniforms.uTime.value += dt;
            // the layer drifts with the wind (km of noise per second; 0.9 noise units per km)
            uniforms.uWind.value.addScaledVector(wind, -windMps * dt * 0.0009);
            mesh.position.copy(camPos);
            mesh.updateMatrix();
            mesh.updateMatrixWorld();
        }
    };
}

// ---------------------------------------------------------------------------
// CLOUDS (the old sprite puffs: super low graphics still draws these)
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
