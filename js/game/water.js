/**
 * js/game/water.js
 *
 * The world's water: Bowling Green's ponds, quarries and streams (OSM2World's WATER surfaces in /mapfinal) and Ohio's
 * lakes, rivers and creeks (ohioWater.js hands its chunks over with addSurface).
 *   - shape: the map only has flat surfaces, so the bed comes from how far a point is from the shore (depthOf), worked
 *     out in 64 m tiles as they're needed (_tile); the same distances go to the shader in a texture that wraps round
 *     the camera, so what you see and what you stand on agree
 *   - looks (makeWaterMaterial): wind waves from a tiling field of a few dozen crossing waves at four sizes; the bed
 *     seen through the water, bent and dimmed by the depth, with light dancing on it; what's round the water mirrored
 *     from the last frame (WaterMirror), the sky where that has nothing; rings where something disturbs it, and rain's;
 *     from below, the bright window straight up and the dark mirror round it
 *   - queries: surfaceAt(x, z) (height, or null on dry land), depthAt(x, z) (to the bed, 0 on dry land)
 *   - splashes: drops that arc and fall back, bubbles that rise, and a synthesized splash sound
 * What's under the surface is underwater.js, swimming is swimming.js.
 *
 *   const water = new WaterSystem(scene, mapTiles, { audio: () => audioCtx, sky: skyMaterial.uniforms });
 *   water.update(dt, camera)     each frame
 */
import * as THREE from 'three';
import { WIND } from './vegetationWind.js';
import { WET } from './wetGround.js';
import { DROP_BLEND } from './weather.js';

export const WATER_CONFIG = Object.freeze({
    SLOPE: 0.4,              // m of depth per m from the shore, levelling off towards
    MAX_DEPTH: 6.5,
    MIN_DEPTH: 0.15,         // at the water's edge
    BIN: 64,                 // m: triangle lookup bins, and the depth tiles
    REACH: 24,               // m: how far from the shore still matters
    SHORE_MAP: 512,          // m the shader's shore map covers (1 m texels, wrapping round the camera)
    TILES: 500,              // depth tiles kept
    RIPPLES: 24,
    SPRAY: 900,
    PERIOD: 240              // m the wave pattern repeats over
});
const C = WATER_CONFIG;

/** Depth of the bed `d` m from the shore. */
export const depthOf = (d) => (d <= 0 ? 0 : C.MIN_DEPTH + (C.MAX_DEPTH - C.MIN_DEPTH) * Math.tanh(d * C.SLOPE / C.MAX_DEPTH));

/** Distance (cells) from each wet cell of an n x n grid to the nearest dry one's edge (exact: Felzenszwalb's parabolas). */
export function distanceField(wet, n) {
    const INF = 1e6, f = new Float32Array(n * n), line = new Float32Array(n), out = new Float32Array(n);
    const v = new Int32Array(n), z = new Float32Array(n + 1);
    for (let i = 0; i < n * n; i++) f[i] = wet[i] ? INF : 0;
    const pass = (start, step) => {
        for (let q = 0; q < n; q++) line[q] = f[start + q * step];
        let k = 0;
        v[0] = 0; z[0] = -1e9; z[1] = 1e9;
        for (let q = 1; q < n; q++) {
            let s;
            for (;;) {
                s = ((line[q] + q * q) - (line[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
                if (s > z[k] || k === 0) break;
                k--;
            }
            k++;
            v[k] = q; z[k] = s; z[k + 1] = 1e9;
        }
        k = 0;
        for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; out[q] = (q - v[k]) ** 2 + line[v[k]]; }
        for (let q = 0; q < n; q++) f[start + q * step] = out[q];
    };
    for (let x = 0; x < n; x++) pass(x, n);
    for (let y = 0; y < n; y++) pass(y * n, 1);
    for (let i = 0; i < n * n; i++) f[i] = wet[i] ? Math.max(0.05, Math.sqrt(f[i]) - 0.5) : 0;
    return f;
}

// ================================================================================================
// The wave pattern: slopes (r, g) and height (b) of a few dozen crossing waves, and soft noise (a); tiles
// ================================================================================================
let _waves = null;
export function waveTexture() {
    if (_waves) return _waves;
    const n = 256, data = new Float32Array(n * n * 4), sin = new Float32Array(n), cos = new Float32Array(n);
    for (let i = 0; i < n; i++) { sin[i] = Math.sin(i / n * Math.PI * 2); cos[i] = Math.cos(i / n * Math.PI * 2); }
    let seed = 7741;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let w = 0; w < 56; w++) {
        const k = 2 + 20 * rnd() ** 1.6, a = 0.55 + (rnd() + rnd() + rnd() - 1.5) * 1.9;   // (mostly down the wind, spread wide: no straight furrows)
        const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k), ph = Math.floor(rnd() * n), K = Math.hypot(kx, ky);
        if (!K) continue;
        const amp = K ** -1.75;
        for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
            const q = (((kx * x + ky * y + ph) % n) + n) % n;
            data[i] += amp * kx * cos[q]; data[i + 1] += amp * ky * cos[q]; data[i + 2] += amp * sin[q];
        }
    }
    let ss = 0, hh = 0;
    for (let i = 0; i < data.length; i += 4) { ss += data[i] ** 2 + data[i + 1] ** 2; hh += data[i + 2] ** 2; }
    ss = Math.sqrt(ss / (n * n)); hh = Math.sqrt(hh / (n * n));
    for (const [cells, amp] of [[8, 0.5], [19, 0.28], [43, 0.15], [97, 0.07]]) {
        const g = new Float32Array(cells * cells).map(rnd), s = (t) => t * t * (3 - 2 * t);
        for (let y = 0, i = 3; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
            const u = x / n * cells, v = y / n * cells, c = Math.floor(u), r = Math.floor(v), a = s(u - c), b = s(v - r), c1 = (c + 1) % cells, r1 = (r + 1) % cells;
            data[i] += amp * ((g[r * cells + c] * (1 - a) + g[r * cells + c1] * a) * (1 - b) + (g[r1 * cells + c] * (1 - a) + g[r1 * cells + c1] * a) * b);
        }
    }
    for (let i = 0; i < data.length; i += 4) { data[i] /= ss; data[i + 1] /= ss; data[i + 2] /= hh; }
    // (its own mipmaps: not every device makes them for half floats)
    const half = (f) => Uint16Array.from(f, (x) => THREE.DataUtils.toHalfFloat(x)), mips = [{ data: half(data), width: n, height: n }];
    for (let m = n / 2, src = data; m >= 1; m /= 2) {
        const d = new Float32Array(m * m * 4), M = m * 2;
        for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) for (let c = 0; c < 4; c++) {
            const o = (y * 2 * M + x * 2) * 4 + c;
            d[(y * m + x) * 4 + c] = (src[o] + src[o + 4] + src[o + M * 4] + src[o + M * 4 + 4]) / 4;
        }
        mips.push({ data: half(d), width: m, height: m });
        src = d;
    }
    const t = new THREE.DataTexture(mips[0].data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    t.mipmaps = mips;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 8;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return (_waves = t);
}

const f1 = (v) => v.toFixed(4);
/** The bed's colour and the light dancing on it (the surface looks through to it, underwater.js draws it). `p`: metres round the pattern's period. */
export const BED_GLSL = /* glsl */`
vec3 waterBed(sampler2D tex, vec2 p, float d) {
    float big = texture2D(tex, p / 48.0).a, mid = texture2D(tex, p.yx / 12.0 + 0.31).a, fine = texture2D(tex, p / 3.0).a;
    vec3 mud = mix(vec3(0.105, 0.082, 0.05), vec3(0.25, 0.205, 0.13), smoothstep(0.3, 0.7, big * 0.6 + mid * 0.4));
    mud *= 0.6 + 0.8 * fine;
    // stones here and there in the shallows, weed on the deeper mud
    float stone = smoothstep(0.62, 0.7, texture2D(tex, p / 6.0 + 0.7).a) * smoothstep(0.42, 0.58, big);
    mud = mix(mud, vec3(0.3, 0.29, 0.26) * (0.6 + 0.7 * fine), stone * 0.7);
    float weed = smoothstep(0.5, 0.64, texture2D(tex, p / 24.0 + 0.13).a) * smoothstep(0.7, 1.8, d);
    return mix(mud, vec3(0.035, 0.085, 0.03) * (0.5 + 1.2 * fine), weed * 0.85);
}
float waterCaustic(sampler2D tex, vec2 p, float t) {
    float a = texture2D(tex, p / 6.0 + vec2(0.024, 0.015) * t).b, b = texture2D(tex, p.yx / 6.0 + 0.37 - vec2(0.017, -0.019) * t).b;
    float k = 1.0 - min(1.0, abs(a + b) * 0.75);
    return k * k * k * 1.5;
}
`;

const VERT_HEAD = /* glsl */`
varying vec3 vWaterEye;      // from the eye, in the world's axes
varying vec2 vWaveAt;        // where on the wave pattern (m)
varying vec2 vShoreAt;       // where on the shore map
varying vec2 vWaterXZ;       // from the ripples' own origin
uniform vec2 uRippleAt;
`;
const VERT = /* glsl */`
    {
        // (a mesh's own place taken round the period first: far out, whole world coordinates would shimmer)
        vec2 wLocal = (mat3(modelMatrix) * transformed).xz;
        vWaveAt = mod(modelMatrix[3].xz, ${f1(C.PERIOD)}) + wLocal;
        vShoreAt = (mod(modelMatrix[3].xz, ${f1(C.SHORE_MAP)}) + wLocal) / ${f1(C.SHORE_MAP)};
        vWaterXZ = (modelMatrix[3].xz - uRippleAt) + wLocal;
        vWaterEye = mvPosition.xyz * mat3(viewMatrix);
    }
`;
const FRAG_HEAD = /* glsl */`
uniform float uWaterTime, uWaterWind, uWetRain, uMirrorOn, uSunUp;
uniform sampler2D uWaves, uShore, tMirror;
uniform mat4 uMirrorVP, uMirrorInv;
uniform vec3 uMirrorShift;
uniform vec4 uRipples[${C.RIPPLES}];
uniform vec3 uSkyZenith, uSkyHorizon, uSkyHaze, uSkyFog, uSkySun, uWaterDeep, uWaterAbsorb;
uniform float uSkyGolden;
varying vec3 vWaterEye;
varying vec2 vWaveAt, vShoreAt, vWaterXZ;
vec3 waterN, waterEye;
float waterShore, waterDist;
bool waterBelow;
${BED_GLSL}
float waterIgn(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float waterDepth(float shore) { return ${f1(C.MIN_DEPTH)} + ${f1(C.MAX_DEPTH - C.MIN_DEPTH)} * tanh(shore * ${f1(C.SLOPE / C.MAX_DEPTH)}); }
// metres to the shore (the map's only good near the camera: further off it's all open water)
float waterShoreAt(vec2 at, float far) { return mix(texture2D(uShore, at).r * ${f1(C.REACH)}, 9.0, far); }
// the drops' rings: a cell each, going off again and again
vec2 waterDrops(vec2 p, float t) {
    vec2 c = floor(p), f = fract(p) - 0.5;
    vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9)))) * 43758.5453);
    float a = fract(t * (0.9 + 0.5 * h.z) + h.x);
    vec2 d = f - (h.yz - 0.5) * 0.4;
    float l = length(d) + 1e-4, x = l - a * 0.36;
    return d / l * cos(x * 60.0) * smoothstep(0.08, 0.0, abs(x)) * (1.0 - a);
}
vec2 waterSlope(vec2 p, float shore, float dist) {
    float t = uWaterTime;
    // four sizes, each drifting its own way at about the speed waves of its length run
    vec2 a = texture2D(uWaves, p / 40.0 + vec2(-0.034, -0.02) * t).rg;
    vec2 b = texture2D(uWaves, p.yx / 15.0 + vec2(0.024, -0.05) * t).gr;
    vec2 c = texture2D(uWaves, p / 6.0 + vec2(-0.085, 0.045) * t).rg;
    vec2 e = texture2D(uWaves, p.yx / 2.4 + vec2(-0.1, -0.13) * t).gr;
    // gusts: some stretches ruffled, others nearly glass; and calm in under the bank
    float gust = smoothstep(0.25, 0.75, texture2D(uWaves, p / 120.0 + vec2(0.006, 0.004) * t).a);
    float w = uWaterWind * mix(0.45, 1.2, gust) * mix(0.3, 1.0, smoothstep(0.0, 9.0, shore));
    vec2 g = (a * 0.022 + b * 0.034 + c * 0.034 * mix(0.6, 1.2, gust) + e * 0.022 * gust) * w;
    g /= 1.0 + dist * 0.012;
    for (int i = 0; i < ${C.RIPPLES}; i++) {
        vec4 r = uRipples[i];
        float age = t - r.z;
        if (r.w <= 0.0 || age < 0.0 || age > 7.0) continue;
        vec2 d = vWaterXZ - r.xy;
        float l = length(d) + 1e-4, x = l - age * 1.7;
        if (abs(x) > 1.8) continue;
        g += d / l * r.w * exp(-age * 0.75) * exp(-x * x * 1.8) / (1.0 + l * 0.35) * 5.0 * cos(x * 8.0);
    }
    if (uWetRain > 0.02 && dist < 45.0) g += (waterDrops(p * 2.3, t) + waterDrops(p * 3.7 + 7.3, t)) * min(1.0, uWetRain * 1.6) * 0.3 * smoothstep(45.0, 10.0, dist);
    return g;
}
// The sky dome's own colours (environment.js), without its clouds and sun
vec3 waterSky(vec3 d) {
    float y = max(d.y, 0.0);
    vec3 c = mix(uSkyHorizon, uSkyZenith, pow(y, 0.42));
    c = mix(c, uSkyHaze, exp(-y * 14.0) * 0.75);
    c = mix(c, uSkyFog, exp(-y * 26.0));
    if (uSkyGolden > 0.001) {
        float az = dot(normalize(d.xz + 1e-5), normalize(uSkySun.xz + 1e-5)) * 0.5 + 0.5;
        c += uSkyGolden * exp(-y * 5.5) * mix(vec3(0.95, 0.32, 0.22), vec3(1.0, 0.55, 0.16), az) * (0.12 + 0.95 * az * az * az);
    }
    return c;
}
vec3 waterProject(vec3 p) { vec4 c = uMirrorVP * vec4(p, 1.0); return vec3(c.xy / max(c.w, 1e-3) * 0.5 + 0.5, c.w); }
float waterMirrorY(vec2 uv, float z) { vec4 h = uMirrorInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vec3 v = h.xyz / h.w; return v.y * z / (uMirrorVP * vec4(v, 1.0)).w; }
float waterEdge(vec2 uv) { vec2 e = min(uv, 1.0 - uv); return smoothstep(0.0, 0.05, e.x) * smoothstep(0.0, 0.09, e.y); }
// What a ray from p (from the eye) along r meets in the last frame: its colour, and how sure that is
vec4 waterMirror(vec3 p, vec3 r) {
    if (uMirrorOn < 0.5) return vec4(0.0);
    p += uMirrorShift;
    vec2 size = vec2(textureSize(tMirror, 0));
    float t0 = 0.0, grow = 1.34, t = 0.3 * mix(1.0, grow, waterIgn(gl_FragCoord.xy));
    for (int i = 0; i < 24; i++) {
        vec3 q = waterProject(p + r * t);
        if (q.z < 0.05 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) break;
        float z = texelFetch(tMirror, ivec2(q.xy * size), 0).a;
        // (what stands there has to stand up out of the water: far off, a pixel of the water itself covers metres)
        if (q.z > z + 0.02 && q.z - z < 0.6 + (t - t0) * 1.5 && waterMirrorY((floor(q.xy * size) + 0.5) / size, z) > p.y + 0.08 + z * 0.0045) {
            float a = t0, b = t;
            for (int k = 0; k < 5; k++) {
                float m = 0.5 * (a + b);
                vec3 h = waterProject(p + r * m);
                if (h.z > texelFetch(tMirror, ivec2(h.xy * size), 0).a + 0.02) b = m; else a = m;
            }
            q = waterProject(p + r * b);
            return vec4(textureLod(tMirror, q.xy, 0.0).rgb, waterEdge(q.xy));
        }
        t0 = t;
        t *= grow;
    }
    // past everything near: the far trees, the clouds
    vec4 c = uMirrorVP * vec4(r, 0.0);
    if (c.w < 0.02) return vec4(0.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    // (off the edge of the picture: the sky there goes on much like it was at the edge)
    vec2 at = clamp(uv, vec2(0.02), vec2(0.98));
    vec4 s = textureLod(tMirror, at, 0.0);
    return vec4(s.rgb, s.a > 60.0 ? exp(-1.2 * length(uv - at)) : 0.0);
}
`;

const FRAG_COLOR = /* glsl */`
{
    waterDist = length(vWaterEye);
    waterEye = vWaterEye / max(waterDist, 1e-3);
    waterBelow = waterEye.y > 0.0;
    float far = smoothstep(150.0, 200.0, waterDist);
    waterShore = waterShoreAt(vShoreAt, far);
    vec2 g = waterSlope(vWaveAt, waterShore, waterDist);
    waterN = normalize(vec3(-g.x, 1.0, -g.y));
    if (!waterBelow) {
        // down through the surface to the bed (twice: the bed's not level), dimmed and tinted on the way
        vec3 down = refract(waterEye, waterN, 0.752);
        float slant = 1.0 / max(-down.y, 0.3), d = waterDepth(waterShore);
        d = 0.5 * (d + waterDepth(waterShoreAt(vShoreAt + down.xz * d * slant / ${f1(C.SHORE_MAP)}, far)));
        vec2 at = vWaveAt + down.xz * d * slant;
        vec3 bed = waterBed(uWaves, at, d);
        bed *= 1.0 + (waterCaustic(uWaves, at, uWaterTime) - 0.35) * uSunUp * smoothstep(0.1, 0.5, d) * exp(-d * 0.35) * smoothstep(60.0, 20.0, waterDist);
        float way = d * slant;
        vec3 body = bed * exp(-uWaterAbsorb * (way + d * 0.6)) + uWaterDeep * (1.0 - exp(-way * 0.42));
        // a thin line of froth and wet mud where it laps the bank
        float lap = waterShore + (texture2D(uWaves, vWaveAt / 6.0 + uWaterTime * 0.02).a - 0.5) * 0.9 + 0.12 * sin(uWaterTime * 1.1 + vWaveAt.x * 0.7 + vWaveAt.y * 0.5);
        float froth = smoothstep(0.42, 0.12, abs(lap - 0.35)) * smoothstep(0.45, 0.62, texture2D(uWaves, vWaveAt / 3.0 - uWaterTime * 0.015).a);
        diffuseColor.rgb = mix(body, vec3(0.42, 0.42, 0.37), froth * 0.4 * (1.0 - far));
    } else diffuseColor.rgb = uWaterDeep;
}
`;
const FRAG_NORMAL = /* glsl */`
    normal = normalize((viewMatrix * vec4(waterBelow ? -waterN : waterN, 0.0)).xyz);
`;
// (in display colours: the last frame's and the sky dome's both are)
const FRAG_END = /* glsl */`
{
    #define WLIN(c) pow(max(c, vec3(0.0)), vec3(2.2))
    vec3 lit = WLIN(gl_FragColor.rgb);
    if (!waterBelow) {
        vec3 r = reflect(waterEye, waterN);
        r.y = max(abs(r.y), 0.015);
        r = normalize(r);
        float F = 0.02 + 0.8 * pow(1.0 - clamp(dot(-waterEye, waterN), 0.0, 1.0), 5.0);
        vec3 sky = waterSky(r);
        if (F > 0.03) { vec4 m = waterMirror(vWaterEye, r); sky = mix(sky, m.rgb, m.a); }
        lit = lit * (1.0 - F) + WLIN(sky) * F;
    } else {
        // from below: a bright round window overhead where the world above squeezes in, a dark mirror outside it
        vec3 up = refract(waterEye, -waterN, 1.333);
        float seen = smoothstep(0.0, 0.35, up.y) * step(0.01, dot(up, up));
        vec3 above = waterSky(vec3(up.x, max(up.y, 0.05), up.z)) + vec3(1.0, 0.95, 0.8) * pow(max(dot(up, uSkySun), 0.0), 60.0) * uSunUp;
        lit = mix(WLIN(uSkyFog) * (0.55 + 1.6 * max(waterN.x + waterN.z, 0.0)), WLIN(above * 0.8 + 0.2) * vec3(0.72, 1.0, 0.95), seen);
    }
    gl_FragColor.rgb = pow(lit, vec3(1.0 / 2.2));
    gl_FragColor.a = 1.0;      // (photoFx.js: already lit and mirrored)
}
`;

function makeWaterMaterial(uniforms) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.13, metalness: 0, envMapIntensity: 0 });
    mat.name = 'water_surface';
    mat.side = THREE.DoubleSide;           // from below too (diving)
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -1;
    mat.userData.grassBlocker = true;
    mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
            .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
            .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
            .replace('#include <colorspace_fragment>', '#include <colorspace_fragment>\n' + FRAG_END)
            // (by each pixel's own distance: over triangles tens of metres wide the corners' is far out)
            .replace('#include <fog_fragment>', '#ifdef USE_FOG\n    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, waterDist));\n#endif');
    };
    mat.customProgramCacheKey = () => 'kaj-water-v4';
    return mat;
}

/**
 * The last frame's picture, at half size, for the water to mirror: colour as shown, and how far off each pixel is in
 * alpha. speedBlur.js hands every finished frame to grab(); it's only taken while there's water in view.
 */
export class WaterMirror {
    constructor(uniforms) {
        this.uniforms = uniforms;
        this.wanted = false;      // water was drawn this frame
        this.age = 99;            // frames since one was taken (update)
        this.eye = new THREE.Vector3();
        this.rt = null;
        this.mat = new THREE.ShaderMaterial({
            depthTest: false, depthWrite: false,
            uniforms: { tScene: { value: null }, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: `uniform sampler2D tScene, tDepth; uniform mat4 uInv; varying vec2 vUv;
                void main() {
                    float d = texture2D(tDepth, vUv).x;
                    vec4 v = uInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
                    gl_FragColor = vec4(clamp(texture2D(tScene, vUv).rgb, 0.0, 4.0), d > 0.99999 ? 6e4 : min(-v.z / v.w, 5e4));
                }`
        });
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
        this.quad.frustumCulled = false;
        this.scene = new THREE.Scene();
        this.scene.add(this.quad);
        this._view = new THREE.Matrix4();
    }

    grab(renderer, color, depth, camera, width, height) {
        if (!this.wanted || !depth) return;
        this.wanted = false;
        const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1);
        if (!this.rt) this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
        else if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
        const u = this.mat.uniforms, prev = renderer.getRenderTarget();
        u.tScene.value = color;
        u.tDepth.value = depth;
        u.uInv.value.copy(camera.projectionMatrixInverse);
        renderer.setRenderTarget(this.rt);
        renderer.render(this.scene, this.camera);
        renderer.setRenderTarget(prev);
        this.uniforms.tMirror.value = this.rt.texture;
        // (round the eye, not the world's origin: whole coordinates lose centimetres far out in Ohio)
        this._view.copy(camera.matrixWorldInverse).setPosition(0, 0, 0);
        this.uniforms.uMirrorVP.value.multiplyMatrices(camera.projectionMatrix, this._view);
        this.uniforms.uMirrorInv.value.copy(this.uniforms.uMirrorVP.value).invert();
        this.eye.setFromMatrixPosition(camera.matrixWorld);
        this.age = 0;
    }

    /** Before water is drawn with `camera`. */
    ready(camera) {
        this.wanted = true;
        const shift = this.uniforms.uMirrorShift.value.setFromMatrixPosition(camera.matrixWorld).sub(this.eye);
        this.uniforms.uMirrorOn.value = this.age < 2 && shift.lengthSq() < 36 ? 1 : 0;
    }
}

function sprayTexture() {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.4, 'rgba(235,245,255,0.6)');
    grd.addColorStop(1, 'rgba(235,245,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

const binKey = (bx, bz) => bx * 100003 + bz;

export class WaterSystem {
    /**
     * @param {THREE.Scene} scene
     * @param {THREE.Mesh[]} tiles the map's tile meshes (their water material is swapped for the live one)
     * @param {{ audio?: () => AudioContext|null, sky?: object }} [opts] sky: the sky dome's uniforms (read as they change)
     */
    constructor(scene, tiles, opts = {}) {
        this.scene = scene;
        this.opts = opts;
        this.time = 0;
        const S = C.SHORE_MAP, sky = opts.sky || {}, col = (u, hex) => u || { value: new THREE.Color(hex) };
        this.shoreMap = new THREE.DataTexture(new Uint8Array(S * S), S, S, THREE.RedFormat, THREE.UnsignedByteType);
        this.shoreMap.wrapS = this.shoreMap.wrapT = THREE.RepeatWrapping;
        this.shoreMap.magFilter = this.shoreMap.minFilter = THREE.LinearFilter;
        this.shoreMap.unpackAlignment = 1;
        this.shoreMap.needsUpdate = true;
        this.uniforms = {
            uWaterTime: { value: 0 }, uWaterWind: { value: 1 }, uSunUp: WIND.uSunUp, uWetRain: WET.uWetRain,
            uRipples: { value: Array.from({ length: C.RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0)) },
            uRippleAt: { value: new THREE.Vector2() },
            uWaves: { value: waveTexture() }, uShore: { value: this.shoreMap },
            tMirror: { value: null }, uMirrorVP: { value: new THREE.Matrix4() }, uMirrorInv: { value: new THREE.Matrix4() }, uMirrorShift: { value: new THREE.Vector3() }, uMirrorOn: { value: 0 },
            uSkyZenith: col(sky.uZenithColor, 0x2f62b8), uSkyHorizon: col(sky.uHorizonColor, 0xa9c4e4), uSkyHaze: col(sky.uHazeColor, 0xc9d6e4), uSkyFog: col(sky.uFogColor, 0xb4c6d8),
            uSkySun: sky.uSunDir || WIND.uSunDir, uSkyGolden: sky.uGolden || { value: 0 },
            uWaterDeep: { value: new THREE.Color(0.02, 0.08, 0.085) },     // the water's own colour, looking down into it
            uWaterAbsorb: { value: new THREE.Vector3(0.62, 0.24, 0.3) }      // per metre: red goes first
        };
        this._rippleNext = 0;
        this.mirror = new WaterMirror(this.uniforms);
        this.material = makeWaterMaterial(this.uniforms);
        this.material.onBeforeRender = (renderer, s, camera) => this.mirror.ready(camera);
        this.bins = new Map();       // bin key -> triangles [x0, z0, x1, z1, x2, z2, y] (.set: whose, for removeSurface)
        this.sets = new Map();       // surface key -> the bins it's in
        this.triangles = 0;
        this._tiles = new Map();     // bin key -> { d: distances (66 x 66 cells from -1) } | null
        this._slots = new Array((S / C.BIN) ** 2).fill(null);   // which tile each part of the shore map holds
        this._swapAndCollect(tiles || []);
        this._buildSpray();
    }

    _add(tri, set = null) {
        const B = C.BIN, area = Math.abs((tri[2] - tri[0]) * (tri[5] - tri[1]) - (tri[4] - tri[0]) * (tri[3] - tri[1]));
        if (!(area > 1e-6)) return;
        if (set) tri.set = set;
        const bx1 = Math.floor(Math.max(tri[0], tri[2], tri[4]) / B), bz1 = Math.floor(Math.max(tri[1], tri[3], tri[5]) / B);
        for (let bx = Math.floor(Math.min(tri[0], tri[2], tri[4]) / B); bx <= bx1; bx++) {
            for (let bz = Math.floor(Math.min(tri[1], tri[3], tri[5]) / B); bz <= bz1; bz++) {
                const key = binKey(bx, bz);
                let l = this.bins.get(key);
                if (!l) this.bins.set(key, (l = []));
                l.push(tri);
                if (set) this.sets.get(set).set(key, [bx, bz]);
            }
        }
        this.triangles++;
    }

    /** More water, streamed in: flat triangles `tris` (x, z pairs, world), their corners' heights the y of `pos` (x, y, z). */
    addSurface(key, tris, pos) {
        this.removeSurface(key);
        this.sets.set(key, new Map());
        for (let i = 0, v = 1; i + 5 < tris.length; i += 6, v += 9) this._add([tris[i], tris[i + 1], tris[i + 2], tris[i + 3], tris[i + 4], tris[i + 5], (pos[v] + pos[v + 3] + pos[v + 6]) / 3], key);
        this._stale(this.sets.get(key));
    }

    removeSurface(key) {
        const bins = this.sets.get(key);
        if (!bins) return;
        for (const k of bins.keys()) {
            const l = this.bins.get(k), left = l ? l.filter((t) => t.set !== key) : [];
            if (left.length) this.bins.set(k, left); else this.bins.delete(k);
        }
        this.sets.delete(key);
        this._stale(bins);
    }

    /** The depths round these bins are out of date. */
    _stale(bins) {
        for (const [bx, bz] of bins.values()) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
            const k = binKey(bx + i, bz + j), s = this._slot(bx + i, bz + j);
            this._tiles.delete(k);
            if (this._slots[s] === k) this._slots[s] = null;
        }
    }

    _swapAndCollect(tiles) {
        const isWater = (m) => !!m && (/WATER/.test(m.name || '') || /Water/i.test((m.map && m.map.userData && m.map.userData.sourceUrl) || ''));
        for (const tile of tiles) {
            if (!tile || !tile.isMesh || !tile.geometry) continue;
            const mats = Array.isArray(tile.material) ? tile.material : [tile.material];
            const waterIdx = new Set();
            mats.forEach((m, i) => { if (isWater(m)) waterIdx.add(i); });
            if (!waterIdx.size) continue;
            if (Array.isArray(tile.material)) tile.material = tile.material.map((m, i) => (waterIdx.has(i) ? this.material : m));
            else tile.material = this.material;
            // collect the water triangles (world x / z, and their height)
            const geo = tile.geometry, pos = geo.getAttribute('position'), idx = geo.index;
            if (!pos) continue;
            tile.updateMatrixWorld(true);
            const M = tile.matrixWorld.elements;
            const P = (i) => {
                const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
                return [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
            };
            const groups = geo.groups.length ? geo.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
            for (const gr of groups) {
                if (!waterIdx.has(gr.materialIndex || 0)) continue;
                for (let k = gr.start; k + 2 < gr.start + gr.count; k += 3) {
                    const [a, b, c] = [0, 1, 2].map((i) => P(idx ? idx.getX(k + i) : k + i));
                    this._add([a[0], a[2], b[0], b[2], c[0], c[2], (a[1] + b[1] + c[1]) / 3]);
                }
            }
        }
    }

    /** The live look for a streamed map cell's own water (where it is, ohioWater.js knows better: addSurface). */
    dress(root) {
        const live = (m) => (m && /WATER/.test(m.name || '') ? this.material : m);
        root.traverse((o) => { if (o.isMesh && o.material) o.material = Array.isArray(o.material) ? o.material.map(live) : live(o.material); });
    }

    /** The water's surface height at (x, z), or null on dry land. */
    surfaceAt(x, z) {
        const l = this.bins.get(binKey(Math.floor(x / C.BIN), Math.floor(z / C.BIN)));
        if (!l) return null;
        for (const t of l) {
            const d = (t[3] - t[5]) * (t[0] - t[4]) + (t[4] - t[2]) * (t[1] - t[5]);
            const l1 = ((t[3] - t[5]) * (x - t[4]) + (t[4] - t[2]) * (z - t[5])) / d;
            if (l1 < -1e-4) continue;
            const l2 = ((t[5] - t[1]) * (x - t[4]) + (t[0] - t[4]) * (z - t[5])) / d;
            if (l2 < -1e-4 || 1 - l1 - l2 < -1e-4) continue;
            return t[6];
        }
        return null;
    }

    /** The distances to the shore over one 64 m tile (1 m cells, with a cell's border), or null with no water in it. */
    _tile(bx, bz) {
        const key = binKey(bx, bz);
        let t = this._tiles.get(key);
        if (t !== undefined) return t;
        t = null;
        if (this.bins.has(key)) {
            const B = C.BIN, R = C.REACH, n = B + 2 * R, x0 = bx * B - R, z0 = bz * B - R, wet = new Uint8Array(n * n);
            for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
                const l = this.bins.get(binKey(bx + i, bz + j));
                if (!l) continue;
                // (each bin's triangles over its own ground only: a long one is in several)
                const cx0 = Math.max(0, i * B + R), cx1 = Math.min(n, (i + 1) * B + R), cz0 = Math.max(0, j * B + R), cz1 = Math.min(n, (j + 1) * B + R);
                for (const q of l) {
                    const ax = q[0] - x0, az = q[1] - z0, ux = q[2] - q[0], uz = q[3] - q[1], vx = q[4] - q[0], vz = q[5] - q[1], det = ux * vz - vx * uz;
                    const ix0 = Math.max(cx0, Math.floor(Math.min(q[0], q[2], q[4]) - x0)), ix1 = Math.min(cx1, Math.ceil(Math.max(q[0], q[2], q[4]) - x0));
                    const iz0 = Math.max(cz0, Math.floor(Math.min(q[1], q[3], q[5]) - z0)), iz1 = Math.min(cz1, Math.ceil(Math.max(q[1], q[3], q[5]) - z0));
                    for (let iz = iz0; iz < iz1; iz++) for (let ix = ix0; ix < ix1; ix++) {
                        const px = ix + 0.5 - ax, pz = iz + 0.5 - az, u = (px * vz - vx * pz) / det, v = (ux * pz - px * uz) / det;
                        if (u >= -1e-3 && v >= -1e-3 && u + v <= 1.001) wet[iz * n + ix] = 1;
                    }
                }
            }
            const f = distanceField(wet, n), m = B + 2, d = new Float32Array(m * m);
            for (let z = 0; z < m; z++) for (let x = 0; x < m; x++) {
                // (softened: a shore on a grid is a staircase)
                const i = (z + R - 1) * n + x + R - 1;
                d[z * m + x] = f[i] ? (f[i] * 2 + f[i - 1] + f[i + 1] + f[i - n] + f[i + n]) / 6 : 0;
            }
            t = { d };
        }
        if (this._tiles.size >= C.TILES) this._tiles.delete(this._tiles.keys().next().value);
        this._tiles.set(key, t);
        return t;
    }

    /** Metres from (x, z) to the shore (up to REACH; 0 on dry land). */
    shoreAt(x, z) {
        const B = C.BIN, bx = Math.floor(x / B), bz = Math.floor(z / B), t = this._tile(bx, bz);
        if (!t) return 0;
        const u = x - bx * B + 0.5, v = z - bz * B + 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, m = B + 2, k = j * m + i;
        return Math.min(C.REACH, (t.d[k] * (1 - a) + t.d[k + 1] * a) * (1 - b) + (t.d[k + m] * (1 - a) + t.d[k + m + 1] * a) * b);
    }

    /** Depth to the bed at (x, z) (0 on dry land). */
    depthAt(x, z) { return this.surfaceAt(x, z) === null ? 0 : Math.max(C.MIN_DEPTH, depthOf(this.shoreAt(x, z))); }

    _slot(bx, bz) { const n = C.SHORE_MAP / C.BIN; return (((bz % n) + n) % n) * n + ((bx % n) + n) % n; }

    /** Keeps the shader's shore map up with the camera: up to `budget` wet tiles a frame, the nearest first. */
    _shore(x, z, budget = 2) {
        const B = C.BIN, S = C.SHORE_MAP, n = S / B, cx = Math.round(x / B), cz = Math.round(z / B), todo = [];
        for (let bx = cx - n / 2; bx < cx + n / 2; bx++) for (let bz = cz - n / 2; bz < cz + n / 2; bz++) {
            if (this._slots[this._slot(bx, bz)] !== binKey(bx, bz)) todo.push([Math.hypot((bx + 0.5) * B - x, (bz + 0.5) * B - z), bx, bz]);
        }
        if (!todo.length) return;
        todo.sort((a, b) => a[0] - b[0]);
        const data = this.shoreMap.image.data;
        for (const [, bx, bz] of todo) {
            const s = this._slot(bx, bz), t = this._tile(bx, bz), sx = (s % n) * B, sz = Math.floor(s / n) * B;
            this._slots[s] = binKey(bx, bz);
            for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) data[(sz + j) * S + sx + i] = t ? Math.min(255, t.d[(j + 1) * (B + 2) + i + 1] / C.REACH * 255) : 0;
            if (t && --budget <= 0) break;
        }
        this.shoreMap.needsUpdate = true;
    }

    /** A ripple ring spreading from (x, z); strength ~0.02 (a stroke) .. 0.3 (a car going in). */
    ripple(x, z, strength = 0.05) {
        const at = this.uniforms.uRippleAt.value;
        this.uniforms.uRipples.value[this._rippleNext].set(x - at.x, z - at.y, this.time, strength);
        this._rippleNext = (this._rippleNext + 1) % C.RIPPLES;
    }

    // ---- drops and bubbles ----
    _buildSpray() {
        const n = C.SPRAY;
        this._spray = { pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), life: new Float32Array(n), floor: new Float32Array(n), up: new Uint8Array(n), next: 0 };
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this._spray.pos, 3).setUsage(THREE.DynamicDrawUsage));
        const mat = new THREE.PointsMaterial({ size: 0.085, map: sprayTexture(), transparent: true, depthWrite: false, color: 0xf2f8ff, opacity: 0.8, sizeAttenuation: true, ...DROP_BLEND });
        this.sprayPoints = new THREE.Points(geo, mat);
        this.sprayPoints.frustumCulled = false;
        this.sprayPoints.name = 'water_spray';
        for (let i = 0; i < n; i++) this._spray.pos[i * 3 + 1] = -1e4;
        if (this.scene) this.scene.add(this.sprayPoints);
    }

    _drop(x, y, z, vx, vy, vz, life, floor, up) {
        const S = this._spray, i = S.next;
        S.next = (S.next + 1) % C.SPRAY;
        S.pos[i * 3] = x; S.pos[i * 3 + 1] = y; S.pos[i * 3 + 2] = z;
        S.vel[i * 3] = vx; S.vel[i * 3 + 1] = vy; S.vel[i * 3 + 2] = vz;
        S.life[i] = life; S.floor[i] = floor; S.up[i] = up;
    }

    /**
     * A splash at (x, y, z): `size` ~0.3 (a hand) .. 1 (a person jumping in) .. 3 (a car). Drops, a ripple ring and
     * the sound (if `sound` and an audio context is around).
     */
    splash(x, y, z, size = 1, sound = true) {
        const count = Math.min(260, Math.round(14 + size * 70)), q = Math.sqrt(size);
        for (let k = 0; k < count; k++) {
            const a = Math.random() * Math.PI * 2, r = (0.1 + Math.random() * 0.25) * size, out = (0.5 + Math.random() * 1.7) * q;
            this._drop(x + Math.cos(a) * r, y + 0.02, z + Math.sin(a) * r, Math.cos(a) * out, (1 + Math.random() ** 2 * 4) * q, Math.sin(a) * out, 1.6, y - 0.03, 0);
        }
        this.ripple(x, z, Math.min(0.35, 0.03 + size * 0.07));
        if (sound) this.splashSound(size);
    }

    /** Bubbles let go at (x, y, z), wobbling up to the surface at `surface`. */
    bubbles(x, y, z, surface, count = 8, spread = 0.12) {
        const r = () => (Math.random() - 0.5) * 2 * spread;
        for (let k = 0; k < count; k++) this._drop(x + r(), y + r(), z + r(), r() * 2, 0.7 + Math.random() * 0.9, r() * 2, 7, surface, 1);
    }

    /** A splash's sound: a burst of filtered noise, bigger and lower for a bigger splash. */
    splashSound(size = 1, gain = 1) {
        const ctx = this.opts.audio ? this.opts.audio() : null;
        if (!ctx) return;
        try {
            const dur = 0.25 + Math.min(1.2, size * 0.35);
            const len = Math.floor(ctx.sampleRate * dur);
            const buf = ctx.createBuffer(1, len, ctx.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) {
                const t = i / len;
                // a sharp slap, then bubbling patter
                d[i] = (Math.random() * 2 - 1) * (Math.exp(-t * 18) + 0.35 * Math.exp(-t * 4) * (0.5 + 0.5 * Math.sin(i * 0.013 + Math.random())));
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const f = ctx.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = Math.max(700, 4200 - size * 900);
            const g = ctx.createGain();
            g.gain.value = Math.min(0.5, 0.12 + 0.12 * size) * gain;
            src.connect(f).connect(g).connect(ctx.destination);
            src.start();
        } catch (e) { /* audio is optional */ }
    }

    update(dt, camera) {
        this.time += dt;
        const u = this.uniforms;
        u.uWaterTime.value = this.time;
        u.uWaterWind.value += (Math.min(2.6, 0.35 + WIND.uWindStrength.value * 0.75) - u.uWaterWind.value) * Math.min(1, dt * 0.5);
        if (camera) {
            const p = camera.position, at = u.uRippleAt.value;
            this._shore(p.x, p.z);
            // the ripples are kept round a spot near you (whole coordinates are too coarse far out)
            if (Math.abs(p.x - at.x) + Math.abs(p.z - at.y) > 2000) { at.set(Math.round(p.x), Math.round(p.z)); for (const r of u.uRipples.value) r.w = 0; }
        }
        this.mirror.age++;
        const S = this._spray, n = C.SPRAY;
        let any = false;
        for (let i = 0; i < n; i++) {
            if (S.life[i] <= 0) continue;
            any = true;
            const k = i * 3;
            S.life[i] -= dt;
            if (S.up[i]) { S.vel[k] += (Math.random() - 0.5) * dt * 6; S.vel[k + 2] += (Math.random() - 0.5) * dt * 6; } else S.vel[k + 1] -= 9.81 * dt;
            S.pos[k] += S.vel[k] * dt;
            S.pos[k + 1] += S.vel[k + 1] * dt;
            S.pos[k + 2] += S.vel[k + 2] * dt;
            if (S.life[i] <= 0 || (S.up[i] ? S.pos[k + 1] > S.floor[i] : S.pos[k + 1] < S.floor[i])) { S.life[i] = 0; S.pos[k + 1] = -1e4; }
        }
        if (any || this._sprayWas) this.sprayPoints.geometry.attributes.position.needsUpdate = true;
        this.sprayPoints.material.color.setRGB(0.95, 0.97, 1).multiplyScalar(0.12 + 0.88 * WIND.uSunUp.value);
        this._sprayWas = any;
    }

    getStats() {
        return { triangles: this.triangles, bins: this.bins.size, tiles: this._tiles.size, streamed: this.sets.size };
    }
}
