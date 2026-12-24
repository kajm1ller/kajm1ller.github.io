/**
 * js/game/wetGround.js
 *
 * Rain on the ground: how wet it is (Wetness), and what that looks like on the map's roads and pavements (wetMaterial
 * patches their materials): darker and shinier all over, and puddles that fill in the low spots, mirror the sky and are
 * ringed by the drops falling in them. The low spots are a tiling noise read the same way by the shader and by puddleAt()
 * (so tyres and feet splash in the puddles you see).
 *
 *   wetMaterial(material, { puddles: true })      once, when the material's made
 *   WET.uWet.value ... set each frame by weather.js; puddleAt(x, z) -> 0 (none) .. 1 (well into one)
 */
import * as THREE from 'three';

export const PUDDLE = {
    PERIOD: 64,          // m the noise repeats over
    TEXELS: 256,
    SHARE: 0.2,          // of flat road under water at the most
    EDGE: 0.055          // how soft the shore is (in the noise's 0..1)
};

/** Tiling noise 0..1, evened out so that a share s of the ground lies above 1 - s. */
function makeNoise() {
    const n = PUDDLE.TEXELS, f = new Float32Array(n * n);
    let seed = 90210;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (const [cells, amp] of [[23, 1], [47, 0.6], [101, 0.25]]) {
        const g = new Float32Array(cells * cells).map(rnd);
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const u = x / n * cells, v = y / n * cells, i = Math.floor(u), j = Math.floor(v);
            const s = (t) => t * t * (3 - 2 * t), a = s(u - i), b = s(v - j), i1 = (i + 1) % cells, j1 = (j + 1) % cells;
            f[y * n + x] += amp * ((g[j * cells + i] * (1 - a) + g[j * cells + i1] * a) * (1 - b) + (g[j1 * cells + i] * (1 - a) + g[j1 * cells + i1] * a) * b);
        }
    }
    const order = [...f.keys()].sort((a, b) => f[a] - f[b]), out = new Uint8Array(n * n);
    order.forEach((k, rank) => { out[k] = Math.round(rank / (n * n - 1) * 255); });
    return out;
}
const NOISE = makeNoise();
const noiseTexture = new THREE.DataTexture(NOISE, PUDDLE.TEXELS, PUDDLE.TEXELS, THREE.RedFormat, THREE.UnsignedByteType);
noiseTexture.wrapS = noiseTexture.wrapT = THREE.RepeatWrapping;
noiseTexture.magFilter = THREE.LinearFilter;
noiseTexture.minFilter = THREE.LinearMipmapLinearFilter;
noiseTexture.generateMipmaps = true;
noiseTexture.unpackAlignment = 1;
noiseTexture.needsUpdate = true;

/** Shared by every patched material. The sky's colours are pointed at the sky dome's own (setSky). */
export const WET = {
    uWet: { value: 0 }, uPuddle: { value: 0 }, uWetRain: { value: 0 }, uWetTime: { value: 0 }, uWetNoise: { value: noiseTexture },
    uWetZenith: { value: new THREE.Color(0x6f8fb5) }, uWetHorizon: { value: new THREE.Color(0xb9c4cf) }
};
export function setSky(zenith, horizon) { WET.uWetZenith.value = zenith; WET.uWetHorizon.value = horizon; }

function sample(x, z) {
    const n = PUDDLE.TEXELS, wrap = (i) => ((i % n) + n) % n;
    const u = x / PUDDLE.PERIOD * n - 0.5, v = z / PUDDLE.PERIOD * n - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const at = (p, q) => NOISE[wrap(q) * n + wrap(p)] / 255;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}
/** How far into a puddle (x, z) is, 0..1, with the puddles filled to `level` (0..1; the ground's own now by default). */
export function puddleAt(x, z, level = WET.uPuddle.value) {
    if (level < 0.02) return 0;
    const from = 1 - PUDDLE.SHARE * level, k = Math.max(0, Math.min(1, (sample(x, z) - from) / PUDDLE.EDGE));
    return k * k * (3 - 2 * k);
}

/** The ground getting wet and drying: `rain` 0..1 falling now. */
export class Wetness {
    constructor() { this.wet = 0; this.puddle = 0; this.fresh = true; }
    step(dt, rain) {
        // (it was already raining when you arrived)
        if (this.fresh) { this.fresh = false; if (rain > 0.1) { this.wet = 1; this.puddle = 0.4 + 0.6 * rain; return this; } }
        const full = rain > 0.03 ? 0.4 + 0.6 * rain : 0;
        this.wet = rain > 0.03 ? Math.min(1, this.wet + dt * rain / 9) : Math.max(0, this.wet - dt / 180);
        this.puddle = full > this.puddle ? Math.min(full, this.puddle + dt * rain / 40) : Math.max(full, this.puddle - dt / 240);
        return this;
    }
}

const VERT_HEAD = `
varying vec3 vWetAt;      // where on the noise (m), and how level the ground is
varying vec3 vWetEye;     // from the eye, in the world's axes
`;
const VERT = `
    // (a tile's own place taken round the noise's period first: far out, whole world coordinates would shimmer)
    vWetAt = vec3( mod( modelMatrix[3].xz, ${PUDDLE.PERIOD.toFixed(1)} ) + ( mat3( modelMatrix ) * transformed ).xz, normalize( mat3( modelMatrix ) * normal + vec3( 0.0, 1e-5, 0.0 ) ).y );
    vWetEye = mvPosition.xyz * mat3( viewMatrix );
`;
const FRAG_HEAD = `
varying vec3 vWetAt;
varying vec3 vWetEye;
uniform float uWet, uPuddle, uWetRain, uWetTime;
uniform sampler2D uWetNoise;
uniform vec3 uWetZenith, uWetHorizon;
float wetPool = 0.0;
float wetRing( vec2 p ) {
    vec2 c = floor( p ), f = fract( p ) - 0.5;
    vec3 h = fract( sin( vec3( dot( c, vec2( 127.1, 311.7 ) ), dot( c, vec2( 269.5, 183.3 ) ), dot( c, vec2( 419.2, 371.9 ) ) ) ) * 43758.5453 );
    float t = fract( uWetTime * ( 0.9 + 0.5 * h.z ) + h.x );
    float d = length( f - ( h.yz - 0.5 ) * 0.4 ) - t * 0.34;
    return sin( d * 60.0 ) * smoothstep( 0.075, 0.0, abs( d ) ) * ( 1.0 - t );
}
`;
const FRAG_COLOR = (puddles) => `
    float wetUp = smoothstep( 0.8, 0.95, vWetAt.z );
    ${puddles ? `if ( uPuddle > 0.02 ) wetPool = smoothstep( 1.0 - ${PUDDLE.SHARE.toFixed(3)} * uPuddle, 1.0 - ${PUDDLE.SHARE.toFixed(3)} * uPuddle + ${PUDDLE.EDGE.toFixed(3)},
        texture2D( uWetNoise, vWetAt.xy / ${PUDDLE.PERIOD.toFixed(1)} ).r ) * smoothstep( 0.985, 0.997, vWetAt.z );` : ''}
    diffuseColor.rgb *= 1.0 - uWet * wetUp * ${puddles ? '0.42' : '0.2'};
    diffuseColor.rgb *= 1.0 - wetPool * 0.45;
`;
const FRAG_ROUGH = `
    roughnessFactor = mix( roughnessFactor, min( roughnessFactor, 0.42 ), uWet * wetUp * 0.8 );
    roughnessFactor = mix( roughnessFactor, 0.06, wetPool );
`;
const FRAG_END = `
    if ( uWet > 0.01 ) {
        vec3 wetDir = normalize( vWetEye );
        float wetGlance = pow( 1.0 - clamp( -wetDir.y, 0.0, 1.0 ), 3.5 );
        float wetWave = 0.0;
        if ( wetPool > 0.01 && uWetRain > 0.02 && dot( vWetEye, vWetEye ) < 900.0 )
            wetWave = ( wetRing( vWetAt.xy * 2.3 ) + wetRing( vWetAt.xy * 3.1 + 7.3 ) ) * min( 1.0, uWetRain * 1.6 );
        vec3 wetSky = mix( uWetHorizon, uWetZenith, clamp( -wetDir.y * 1.3 + wetWave * 0.3, 0.0, 1.0 ) );
        float wetMirror = wetPool * ( 0.16 + 0.74 * wetGlance ) + ( 1.0 - wetPool ) * uWet * wetUp * wetGlance * 0.3;
        gl_FragColor.rgb = mix( gl_FragColor.rgb, wetSky, wetMirror ) + wetSky * max( 0.0, wetWave ) * wetPool * 0.35;
        #if defined( PHOTO_LIT ) && defined( OPAQUE )
            if ( wetMirror > 0.02 ) gl_FragColor.a = photoMirror( wetMirror - 0.02, phSky );      // (a mirror for photoFx.js's rays)
        #endif
    }
`;

let enabled = true;
/** Off (before the map loads) on the lowest graphics setting: the plain materials stay. */
export function setWetEnabled(on) { enabled = on; }

/** Makes a ground material take rain (standard or Lambert). `puddles`: false for grass and earth, which only darken. */
export function wetMaterial(material, { puddles = true } = {}) {
    if (!enabled || !material || material.userData.wet) return material;
    material.userData.wet = true;
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, WET);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
            .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT);
        let f = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
            .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR(puddles));
        if (puddles) {
            f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_ROUGH)
                .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n    normal = normalize( mix( normal, nonPerturbedNormal, wetPool ) );')
                .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + FRAG_END);
        }
        shader.fragmentShader = f;
    };
    const key = `kaj_wet_1_${puddles ? 'p' : 'g'}`;
    material.customProgramCacheKey = () => key;
    return material;
}
