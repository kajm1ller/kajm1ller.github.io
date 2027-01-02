/**
 * js/game/wetGround.js
 *
 * Rain on the ground: how wet it is (Wetness), and what that looks like on the map's roads and pavements (wetMaterial
 * patches their materials): darker and shinier all over, and puddles that fill in the low spots, mirror the sky and are
 * ringed by the drops falling in them. The low spots are a tiling noise read the same way by the shader and by puddleAt()
 * (so tyres and feet splash in the puddles you see). Lying snow and black ice too (snowCover.js). Asphalt and its paint are worn as well, wet or dry (roadWear.js), and
 * cars' lamps (headlights.js fills the uBeam uniforms) run down the wet road in streaks and stand in the puddles.
 *
 *   wetMaterial(material, { puddles: true, worn: 'road' })      once, when the material's made
 *   WET.uWet.value ... set each frame by weather.js; puddleAt(x, z) -> 0 (none) .. 1 (well into one)
 */
import * as THREE from 'three';
import { ROAD_WEAR, roadWearTexture } from './roadWear.js';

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

/** Cars whose lamps show in the wet (headlights.js POOL). */
export const BEAMS = 7;
const vec4s = () => Array.from({ length: BEAMS }, () => new THREE.Vector4());

/** Shared by every patched material. The sky's colours are pointed at the sky dome's own (setSky). */
export const WET = {
    uWet: { value: 0 }, uPuddle: { value: 0 }, uWetRain: { value: 0 }, uWetTime: { value: 0 }, uWetNoise: { value: noiseTexture },
    uRoadWear: { value: null },
    uDormant: { value: 0 },                       // grass gone to straw for the winter
    uHeat: { value: 0 },                          // a road shimmering in the heat
    uSnow: { value: 0 }, uIce: { value: 0 },      // lying snow and black ice (snowCover.js)
    uBeams: { value: 0 },
    uBeamAt: { value: vec4s() },       // between a car's headlamps, and how bright they are (0..1)
    uBeamWay: { value: vec4s() },      // the way it's facing (x, z), how far behind its tail lamps are, and how bright (0..1)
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
uniform float uWet, uPuddle, uWetRain, uWetTime, uSnow, uIce, uHeat, uDormant;
float snowK = 0.0;
uniform sampler2D uWetNoise;
uniform vec3 uWetZenith, uWetHorizon;
uniform int uBeams;
uniform vec4 uBeamAt[ ${BEAMS} ], uBeamWay[ ${BEAMS} ];
uniform sampler2D uRoadWear;
float wetPool = 0.0;
vec4 worn = vec4( 0.0 );      // the road's slope (x, z), how light, how much tar
// The map laid two ways round, one giving way to the other across the noise
vec4 roadWorn( vec2 p ) {
    vec4 a = texture2D( uRoadWear, p / ${ROAD_WEAR.SIZE.toFixed(1)} );
    vec4 b = texture2D( uRoadWear, vec2( 3.0 * p.x + 4.0 * p.y, 3.0 * p.y - 4.0 * p.x ) / ${PUDDLE.PERIOD.toFixed(1)} );
    a.xyz = a.xyz * 2.0 - 1.0; b.xyz = b.xyz * 2.0 - 1.0;
    b.xy = vec2( 0.6 * b.x - 0.8 * b.y, 0.8 * b.x + 0.6 * b.y );
    vec4 w = mix( a, b, smoothstep( 0.42, 0.58, texture2D( uWetNoise, p / ${PUDDLE.PERIOD.toFixed(1)} + 0.37 ).r ) );
    w.xy *= ${ROAD_WEAR.SLOPE.toFixed(2)};
    return w;
}
float wetRing( vec2 p ) {
    vec2 c = floor( p ), f = fract( p ) - 0.5;
    vec3 h = fract( sin( vec3( dot( c, vec2( 127.1, 311.7 ) ), dot( c, vec2( 269.5, 183.3 ) ), dot( c, vec2( 419.2, 371.9 ) ) ) ) * 43758.5453 );
    float t = fract( uWetTime * ( 0.9 + 0.5 * h.z ) + h.x );
    float d = length( f - ( h.yz - 0.5 ) * 0.4 ) - t * 0.34;
    return sin( d * 60.0 ) * smoothstep( 0.075, 0.0, abs( d ) ) * ( 1.0 - t );
}
`;
// Asphalt: lighter and darker, cracked and mended. Paint: rubbed away in places, and broken where the road under it is
const FRAG_WORN = {
    road: `
    worn = roadWorn( vWetAt.xy ) * wetUp;
    diffuseColor.rgb *= max( 0.12, 1.0 + worn.z * 1.5 );
`,
    paint: `
    worn = roadWorn( vWetAt.xy );
    float rubbed = texture2D( uWetNoise, vWetAt.yx * 2.0 ).r * 0.45 + texture2D( uWetNoise, vWetAt.xy / 4.0 ).r * 0.2 + texture2D( uWetNoise, vWetAt.xy / 32.0 ).r * 0.35;
    rubbed = max( smoothstep( 0.62, 0.74, rubbed ) * 0.9, smoothstep( 0.22, 0.42, -worn.z ) * 0.92 );
    diffuseColor.rgb = mix( diffuseColor.rgb * ( 0.9 + worn.z * 0.5 ), vec3( 0.035, 0.035, 0.038 ), rubbed );
`
};
const SNOW_ON_ROAD = '0.9';
const FRAG_COLOR = (puddles, worn) => `
    float wetUp = smoothstep( 0.8, 0.95, vWetAt.z );
    ${worn ? FRAG_WORN[worn] : ''}
    ${puddles ? `if ( uPuddle > 0.02 ) wetPool = smoothstep( 1.0 - ${PUDDLE.SHARE.toFixed(3)} * uPuddle, 1.0 - ${PUDDLE.SHARE.toFixed(3)} * uPuddle + ${PUDDLE.EDGE.toFixed(3)},
        texture2D( uWetNoise, vWetAt.xy / ${PUDDLE.PERIOD.toFixed(1)} ).r ) * smoothstep( 0.985, 0.997, vWetAt.z );` : ''}
    ${puddles ? `// black ice: where the puddles were
    if ( uIce > 0.02 ) wetPool = max( wetPool, uIce * 0.8 * smoothstep( 1.0 - ${PUDDLE.SHARE.toFixed(3)} * 0.6, 1.0 - ${PUDDLE.SHARE.toFixed(3)} * 0.6 + ${PUDDLE.EDGE.toFixed(3)},
        texture2D( uWetNoise, vWetAt.xy / ${PUDDLE.PERIOD.toFixed(1)} ).r ) * smoothstep( 0.985, 0.997, vWetAt.z ) );` : ''}
    ${puddles ? '' : `if ( uDormant > 0.01 && diffuseColor.g > diffuseColor.r * 1.02 ) diffuseColor.rgb = mix( diffuseColor.rgb, dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 1.45, 1.17, 0.7 ), uDormant * ( 0.5 + 0.35 * texture2D( uWetNoise, vWetAt.xy / 32.0 ).r ) );`}
    diffuseColor.rgb *= 1.0 - uWet * wetUp * ${puddles ? '0.42' : '0.2'};
    diffuseColor.rgb *= 1.0 - wetPool * 0.45;
    if ( uSnow > 0.005 ) {
        // it lies in drifts at first, then everywhere; on a road it's thinner, and churned to slush
        float drift = texture2D( uWetNoise, vWetAt.xy / 64.0 + 0.31 ).r * 0.5 + texture2D( uWetNoise, vWetAt.yx / 16.0 ).r * 0.3 + texture2D( uWetNoise, vWetAt.xy / 4.0 ).r * 0.2;
        snowK = smoothstep( -0.16, 0.16, uSnow * ${worn ? SNOW_ON_ROAD : '1.25'} - drift ) * wetUp;
        diffuseColor.rgb = mix( diffuseColor.rgb, ${worn ? 'mix( vec3( 0.5, 0.52, 0.55 ), vec3( 0.84, 0.88, 0.93 ), smoothstep( 0.35, 0.7, drift ) )' : 'vec3( 0.86, 0.9, 0.96 )'} * ( 0.9 + 0.14 * drift ), snowK * ${worn ? '0.88' : '0.97'} );
        wetPool *= 1.0 - snowK;
    }
`;
const FRAG_ROUGH = `
    roughnessFactor = mix( roughnessFactor, 0.5, worn.w * 0.8 );
    roughnessFactor = mix( roughnessFactor, min( roughnessFactor, 0.42 ), uWet * wetUp * 0.8 );
    roughnessFactor = mix( roughnessFactor, 0.06, wetPool );
    roughnessFactor = mix( roughnessFactor, 0.92, snowK );
`;
const FRAG_END = `
    #ifdef WET_MIRAGE
    if ( uHeat > 0.01 && vWetAt.z > 0.9 ) {
        // far down a hot road the sky lies on it like water, and runs as you look
        float haze = length( vWetEye ), low = -vWetEye.y / max( haze, 1.0 );
        float shim = sin( haze * 0.35 + uWetTime * 5.0 + sin( vWetAt.x * 1.7 + uWetTime * 3.1 ) * 1.4 ) * 0.5 + 0.5;
        float mirage = uHeat * smoothstep( 70.0, 150.0, haze ) * smoothstep( 0.024, 0.008, low + 0.004 * ( shim - 0.5 ) );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, uWetHorizon * ( 0.92 + 0.14 * shim ), mirage * 0.8 );
    }
    #endif
    if ( uWet > 0.01 || uIce > 0.02 ) {
        vec3 wetDir = normalize( vWetEye );
        float wetGlance = pow( 1.0 - clamp( -wetDir.y, 0.0, 1.0 ), 3.5 );
        float wetWave = 0.0;
        if ( wetPool > 0.01 && uWetRain > 0.02 && dot( vWetEye, vWetEye ) < 900.0 )
            wetWave = ( wetRing( vWetAt.xy * 2.3 ) + wetRing( vWetAt.xy * 3.1 + 7.3 ) ) * min( 1.0, uWetRain * 1.6 );
        vec3 wetSky = mix( uWetHorizon, uWetZenith, clamp( -wetDir.y * 1.3 + wetWave * 0.3, 0.0, 1.0 ) );
        float wetMirror = wetPool * ( 0.16 + 0.74 * wetGlance ) + ( 1.0 - wetPool ) * uWet * wetUp * wetGlance * 0.3;
        gl_FragColor.rgb = mix( gl_FragColor.rgb, wetSky, wetMirror ) + wetSky * max( 0.0, wetWave ) * wetPool * 0.35;
        // Cars' lamps in it: each a streak down the wet road towards you, a clear pair of lamps in a puddle
        vec3 wetAtP = vWetEye + cameraPosition;
        vec3 wetR = vec3( wetDir.x, max( -wetDir.y, 0.002 ), wetDir.z );
        wetR.xz += ( worn.xy * 0.35 * ( 1.0 - wetPool ) + wetWave * 0.05 ) * wetR.y;
        float wetFlat = max( length( wetR.xz ), 1e-3 );
        vec2 wetH = wetR.xz / wetFlat;
        vec3 wetLamps = vec3( 0.0 );
        for ( int i = 0; i < ${BEAMS}; i ++ ) {
            if ( i >= uBeams ) break;
            vec4 lampAt = uBeamAt[ i ], way = uBeamWay[ i ];
            vec3 L = lampAt.xyz - wetAtP;
            float D = length( L.xz );
            if ( D > 110.0 ) continue;
            float fade = 1.0 - smoothstep( 70.0, 110.0, D );
            // the beam itself, on the water: caught by the rings the drops make
            float inBeam = smoothstep( 0.84, 0.97, dot( normalize( vec3( way.x, - 0.05, way.y ) ), - L / max( length( L ), 0.01 ) ) ) * lampAt.w / ( 1.0 + D * D * 0.006 );
            wetLamps += vec3( 1.0, 0.94, 0.8 ) * inBeam * ( wetPool * ( 0.014 + 0.25 * max( 0.0, wetWave ) ) + uWet * wetUp * 0.004 );
            // ahead of the car: its headlamps; behind: its tail lamps
            float ahead = - dot( way.xy, L.xz ) / max( D, 0.01 );
            vec3 lampCol = vec3( 1.0, 0.94, 0.8 ) * 1.9 * lampAt.w * smoothstep( 0.05, 0.75, ahead );
            if ( ahead < 0.0 ) {
                L.xz -= way.xy * way.z; L.y += 0.12;
                D = length( L.xz );
                lampCol = vec3( 1.0, 0.03, 0.015 ) * 1.1 * way.w * smoothstep( 0.05, 0.6, dot( way.xy, L.xz ) / max( D, 0.01 ) );
            }
            float along = dot( L.xz, wetH );
            if ( along <= 0.0 ) continue;
            float side = abs( abs( L.x * wetH.y - L.z * wetH.x ) - 0.62 * abs( dot( way.xy, wetH ) ) );
            float over = along * wetR.y / wetFlat - L.y;
            float wideS = 0.09 + D * mix( 0.011, 0.002, wetPool ), wideU = 0.1 + D * mix( 0.11, 0.008, wetPool );
            wetLamps += lampCol * fade * exp( - side * side / ( wideS * wideS ) - over * over / ( wideU * wideU ) )
                * ( 0.2 + 0.8 * wetGlance ) * mix( uWet * wetUp * 0.4, 1.0, wetPool );
        }
        gl_FragColor.rgb += wetLamps;
        #if defined( PHOTO_LIT ) && defined( OPAQUE )
            if ( wetMirror > 0.02 ) gl_FragColor.a = photoMirror( wetMirror - 0.02, phSky );      // (a mirror for photoFx.js's rays)
        #endif
    }
`;

let enabled = true;
/** Off (before the map loads) on the lowest graphics setting: the plain materials stay. */
export function setWetEnabled(on) { enabled = on; }

/** Makes a ground material take rain (standard or Lambert). `puddles`: false for grass and earth, which only darken.
 * `worn`: 'road' for asphalt, 'paint' for the lines on it. */
export function wetMaterial(material, { puddles = true, worn = null } = {}) {
    if (!enabled || !material || material.userData.wet) return material;
    material.userData.wet = true;
    if (worn && !WET.uRoadWear.value) WET.uRoadWear.value = roadWearTexture();
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, WET);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
            .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT);
        let f = (worn === 'road' ? '#define WET_MIRAGE\n' : '') + shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
            .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR(puddles, worn));
        if (puddles) {
            f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_ROUGH)
                .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${worn ? '\n    normal = normalize( normal - ( viewMatrix * vec4( worn.x, 0.0, worn.y, 0.0 ) ).xyz );' : ''}\n    normal = normalize( mix( normal, nonPerturbedNormal, wetPool ) );`)
                // (a lamp's own shine is one wide white blaze; FRAG_END draws the cars' as pairs of streaks)
                .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n    reflectedLight.directSpecular *= 1.0 - 0.7 * uWet;')
                .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + FRAG_END);
        }
        shader.fragmentShader = f;
    };
    const key = `kaj_wet_5_${puddles ? 'p' : 'g'}_${worn || ''}`;
    material.customProgramCacheKey = () => key;
    return material;
}
