/**
 * js/game/photoFx.js
 *
 * The Photorealistic graphics setting: ray traced light on top of what High draws. (No RTX here: a browser gives no access
 * to it. The rays are walked in ordinary shaders, through a tree of the real triangles near you: rtScene.js, rtBvh.js.)
 *
 *   installPhotoShaders(THREE)            // before anything compiles: soft shadows, a tone curve that can be undone, light split
 *   const post = new PhotoFx({ scene, renderer, sunLight, sky });      // in PostFx's place (speedBlur.post)
 *   post.light({ sunLight, hemiLight, ambientLight, fillLight });      // each frame, once the lights are set
 *   post.run(renderer, rt, camera)                                     // speedBlur calls it
 *
 * How a frame goes:
 *  1. The scene is drawn as on High, but its lit materials leave in alpha how much of their light came from the sky
 *     rather than a lamp or the sun (1 + share), or how much of a mirror they are (2 + reflectance; the buildings' windows 3 +). Unlit: 1.
 *  2. At a fraction of the resolution, for every pixel: one ray in a random direction (what does this spot see: sky, or a
 *     wall, and how brightly is that lit?), a ray from what it met to the sun, and one to the sun or a lamp from the spot
 *     itself (shadows where the shadow map doesn't reach, and for every street lamp and headlight). Shiny things send
 *     one more, to see what they mirror. Rays look on the screen first (people and cars are only there), then in the tree.
 *  3. One ray is noise, so frames are added up over time, following the camera, and blurred within each surface.
 *  4. The picture's sky light is swapped for the light the rays found, blocked lamps are taken out, mirrors get their
 *     reflections, and sunbeams through the shadow map are added. Bloom and grading then go on as before (postFx.js).
 * Everything is relative to the camera, so it's as steady 300 km out as in town.
 */
import * as THREE from 'three';
import { PostFx } from './postFx.js';
import { RtScene, RT_CONFIG } from './rtScene.js';
import { LAMP_GLSL, LAMPS as FIELD_LAMPS, FIELD } from './lampField.js';

export const PHOTO_CONFIG = {
    SHADOW_MAP: 4096,
    SHADOW_EXTENT: 110,      // m either way the sun's shadow map covers
    SHADOW_DEPTH: 380,       // m its depth spans (sunLight.shadow.camera far - near)
    SUN_SIZE: 0.022,         // m of penumbra per m from what casts it (the real sun: 0.009; a little haze)
    SUN: 1.5,                // times High's sun: deeper, crisper light and shade
    SKY_FILL: 0.6,           // how much of the sky dome's light falls on things
    SKY_GREY: 0.65,          // and how far that's greyed: the dome's blue is deeper than daylight's
    LAMPS: 5,                // lights that aren't in the lamp field (rooms', gunfire)
    FADE_FROM: 120, FADE_TO: 180,        // m: the rays' light fades back to plain sky light (what they can hit ends 185 m off just before the tree's rebuilt)
    BEAMS: 0.0007,           // sunbeams: light scattered per m
    NIGHT_EYE: 1.2,          // times the exposure on a dark night, as eyes get used to it
    SATURATION: 0.8          // the world's colours are a cartoon's; a camera sees less
};
/** The setting's steps: part of the resolution the rays run at, blur passes, steps along the screen for a reflection. */
// (and at most so many ray pixels, in millions: a very wide screen has four times 1600 x 900's)
export const RT_LEVELS = {
    off: null,
    low: { scale: 0.4, most: 0.6, blur: 3, march: 20 },
    medium: { scale: 0.5, most: 0.9, blur: 4, march: 32 },
    high: { scale: 0.7, most: 1.3, blur: 4, march: 40 },
    ultra: { scale: 1, most: 9, blur: 5, march: 56 }
};

// ---- What the game's own materials do differently ----

// A filmic curve per channel (Narkowicz's fit of ACES): unlike three.js's it can be undone exactly, so light can be added
// after the scene is drawn. decode() below is its inverse.
const CURVE = /* glsl */`
vec3 photoCurve( vec3 x ) { x = max( x, vec3( 0.0 ) ); return clamp( ( x * ( 2.51 * x + 0.03 ) ) / ( x * ( 2.43 * x + 0.59 ) + 0.14 ), 0.0, 1.0 ); }
`;
export const curve = (x) => Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
export const uncurve = (y) => {
    const a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y;
    return (-b + Math.sqrt(b * b + 0.56 * a * y)) / (2 * a);
};

const SPAN = 2 * PHOTO_CONFIG.SHADOW_EXTENT, SLOPE = (SPAN / PHOTO_CONFIG.SHADOW_DEPTH).toFixed(4);
// The sun's shadows: soft in proportion to how far off the thing casting them is (sharp at your feet, soft from a roof)
const SHADOW = /* glsl */`#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

			float phAng = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
			float phTexel = 1.0 / shadowMapSize.x;
			float phSeek = max( ${(1.5 / SPAN).toFixed(5)}, 2.0 * phTexel );
			float phSum = 0.0, phN = 0.0;
			for ( int i = 0; i < 12; i ++ ) {
				float r = sqrt( ( float( i ) + 0.5 ) / 12.0 ), a = float( i ) * 2.39996323 + phAng;
				float z = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r * phSeek ) );
				if ( z < shadowCoord.z - 0.0004 - 0.6 * r * phSeek * ${SLOPE} ) { phSum += z; phN += 1.0; }
			}
			float phGap = phN > 0.0 ? ( shadowCoord.z - phSum / phN ) * ${PHOTO_CONFIG.SHADOW_DEPTH.toFixed(1)} : 0.0;
			float phWide = clamp( phGap * ${(PHOTO_CONFIG.SUN_SIZE / SPAN).toFixed(7)}, 1.3 * phTexel, phSeek );
			shadow = 0.0;
			for ( int i = 0; i < 20; i ++ ) {
				float r = sqrt( ( float( i ) + 0.5 ) / 20.0 ), a = float( i ) * 2.39996323 + phAng;
				shadow += texture2DCompare( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r * phWide, shadowCoord.z - 0.5 * r * phWide * ${SLOPE} );
			}
			shadow *= 1.0 / 20.0;

		`;

const MIRROR = /* glsl */`
// How much of a mirror (64 steps, dithered) and the sky's share, together in alpha: 2..3
float photoMirror( float f, float share ) {
	float n = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
	return 2.0 + ( min( floor( clamp( f, 0.0, 1.0 ) * 63.0 + n ), 63.0 ) + 0.08 + 0.84 * share ) / 64.0;
}
`;

const SPLIT = /* glsl */`
#if defined( OPAQUE ) && defined( PHOTO_LIT )
float phSky = 0.0;      // (wetGround.js reads it too)
{
	const vec3 phW = vec3( 0.2126, 0.7152, 0.0722 );
	phSky = dot( reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular, phW );
	phSky = clamp( phSky / max( dot( outgoingLight, phW ), 1e-4 ), 0.0, 1.0 );
	gl_FragColor.a = 1.0 + phSky;
	#ifdef STANDARD
		float phNV = clamp( dot( geometryNormal, geometryViewDir ), 0.0, 1.0 );
		float phF0 = dot( material.specularColor, phW );
		float phF = ( phF0 + ( max( 1.0 - material.roughness, phF0 ) - phF0 ) * pow( 1.0 - phNV, 5.0 ) ) * smoothstep( 0.5, 0.22, material.roughness );
		if ( phF > 0.04 ) gl_FragColor.a = photoMirror( phF - 0.04, phSky );
	#endif
	#ifdef PHOTO_GLASS
		// (the buildings' windows: painted on, so they mirror nothing yet; double glazing, seen the more edge on the brighter)
		if ( PHOTO_GLASS > 0.5 ) gl_FragColor.a = 3.0 + 0.14 + 0.86 * pow( 1.0 - clamp( abs( dot( geometryNormal, geometryViewDir ) ), 0.0, 1.0 ), 5.0 );
	#endif
}
#endif
`;

/** Patches three.js's shader chunks. Before any material compiles; the page is reloaded to change setting. */
export function installPhotoShaders(chunks = THREE.ShaderChunk) {
    const missing = [];
    const swap = (name, from, to) => {
        const s = chunks[name], out = s.replace(from, () => to);
        if (out === s) missing.push(name);
        chunks[name] = out;
    };
    swap('tonemapping_pars_fragment', 'vec3 CustomToneMapping( vec3 color ) { return color; }', `${CURVE}\nvec3 CustomToneMapping( vec3 color ) { return photoCurve( color * toneMappingExposure ); }`);
    swap('shadowmap_pars_fragment', /#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)[\s\S]*?(?=#elif defined\( SHADOWMAP_TYPE_VSM \)\s*shadow = )/, SHADOW);
    // (the sky's light comes from one place for every material, light() below: some took the environment map's, some none)
    swap('lights_fragment_maps', 'iblIrradiance += getIBLIrradiance( geometryNormal );', '');
    swap('lights_fragment_begin', 'IncidentLight directLight;', '#define PHOTO_LIT\nIncidentLight directLight;');
    swap('normal_pars_fragment', /$/, MIRROR);
    swap('opaque_fragment', 'gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `gl_FragColor = vec4( outgoingLight, diffuseColor.a );\n${SPLIT}`);
    if (missing.length) console.warn('[photo] three.js shader chunks changed, not patched:', missing.join(', '));
    return missing;
}

// ---- The passes ----

const VERT = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const LAMPS = PHOTO_CONFIG.LAMPS;

const COMMON = /* glsl */`
precision highp float;
precision highp int;
precision highp sampler2D;
const float PI = 3.14159265;
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
uniform vec2 uTan;            // half the view's width and height at 1 m
uniform mat3 uCamRot;         // the camera's axes
uniform vec2 uFull;           // the scene's size
/** A ray pixel stands for one of the scene's: the middle of that one (half a pixel out, flat ground far off is metres under). */
vec2 mid(vec2 uv) { return (floor(uv * uFull) + 0.5) / uFull; }
/** Where a pixel is, from the camera, in the world's axes. z: metres straight ahead. */
vec3 placeAt(vec2 uv, float z) { return uCamRot * (vec3((uv * 2.0 - 1.0) * uTan, -1.0) * z); }
${CURVE}
vec3 decode(vec3 c) {         // what's in the scene's target back to light (times the exposure)
    c = clamp(c, 0.0, 1.0);
    vec3 y = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
    vec3 a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y;
    return (-b + sqrt(b * b + 0.56 * a * y)) / (2.0 * a);
}
vec3 encode(vec3 x) {
    vec3 c = photoCurve(x);
    return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}`;

const SKY = /* glsl */`
uniform vec3 uUpE;            // sky light on a surface facing up / down
uniform vec3 uDownE;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
vec3 skyE(vec3 n) { return mix(uDownE, uUpE, 0.5 + 0.5 * n.y); }
vec3 skyRaw(float y) { return y >= 0.0 ? mix(uHorizon, uZenith, pow(min(y, 1.0), 0.42)) : mix(uHorizon, uGround, clamp(-y * 6.0, 0.0, 1.0)); }`;

const DEPTH = /* glsl */`
uniform sampler2D tDepth;
uniform vec2 uNearFar;
float metres(float d) { return d >= 0.99999 ? 1e5 : uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }`;

// Distance and normal per ray pixel
const G_FRAG = /* glsl */`${COMMON}${DEPTH}
in vec2 vUv;
out vec4 o;
float zAt(ivec2 p) { return metres(texelFetch(tDepth, clamp(p, ivec2(0), ivec2(uFull) - 1), 0).x); }
vec3 at(ivec2 p, float z) { return placeAt((vec2(p) + 0.5) / uFull, z); }
void main() {
    ivec2 p = ivec2(vUv * uFull);
    float z = zAt(p);
    if (z > 9e4) { o = vec4(0.0, 1.0, 0.0, 1e5); return; }
    // the neighbour on whichever side carries straight on from this pixel (no seams along silhouettes); two pixels out for
    // things a little way off, whose depth is coarser
    int s = z > 12.0 ? 2 : 1;
    vec3 P = at(p, z);
    ivec2 ex = ivec2(s, 0), ey = ivec2(0, s);
    float zl = zAt(p - ex), zr = zAt(p + ex), zd = zAt(p - ey), zu = zAt(p + ey);
    float zl2 = zAt(p - 2 * ex), zr2 = zAt(p + 2 * ex), zd2 = zAt(p - 2 * ey), zu2 = zAt(p + 2 * ey);
    // (along a flat surface 1 / z is a straight line)
    bool left = abs(2.0 / zl - 1.0 / zl2 - 1.0 / z) < abs(2.0 / zr - 1.0 / zr2 - 1.0 / z);
    bool down = abs(2.0 / zd - 1.0 / zd2 - 1.0 / z) < abs(2.0 / zu - 1.0 / zu2 - 1.0 / z);
    vec3 dx = left ? P - at(p - ex, zl) : at(p + ex, zr) - P;
    vec3 dy = down ? P - at(p - ey, zd) : at(p + ey, zu) - P;
    vec3 N = normalize(cross(dx, dy));
    if (dot(N, P) > 0.0) N = -N;
    if (N.y > 0.985) N = vec3(0.0, 1.0, 0.0);
    o = vec4(N, z);
}`;

// Smooths the normals of rounded things (a car's flanks), not across corners: reflections showed every facet
const G_SMOOTH_FRAG = /* glsl */`${COMMON}
uniform sampler2D tT;
in vec2 vUv;
out vec4 o;
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), size = textureSize(tT, 0);
    vec4 c = texelFetch(tT, p, 0);
    if (c.w > 9e4) { o = c; return; }
    vec3 n = c.xyz * 2.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        vec4 s = texelFetch(tT, clamp(p + ivec2(x, y) * 2, ivec2(0), size - 1), 0);
        n += s.xyz * smoothstep(0.8, 0.95, dot(s.xyz, c.xyz)) * step(abs(s.w - c.w), 0.05 * c.w);
    }
    o = vec4(normalize(n), c.w);
}`;

const WORLD = /* glsl */`${SKY}${LAMP_GLSL}
uniform sampler2D tG;
uniform sampler2D tScene;
uniform mat4 uViewProj;       // of places relative to the camera
uniform float uExposure;
uniform int uFrame;
uniform sampler2D tNodes;
uniform sampler2D tTris;
uniform vec3 uToTree;         // from the camera's origin to the tree's own
uniform float uHasTree;
uniform sampler2D tShadow;
uniform mat4 uShadow;         // of places relative to the camera
uniform float uHasShadow;
uniform vec3 uSunDir;
uniform vec3 uSunE;           // light on a surface facing it
uniform float uInside;
uniform int uLamps;
uniform vec4 uLampAt[${LAMPS}];       // xyz, reach
uniform vec4 uLampCol[${LAMPS}];      // rgb, decay
uniform vec4 uLampDir[${LAMPS}];      // the way it points, cos of its cone (-2: all round)
uniform float uLampSoft[${LAMPS}];

uint seed;
float rnd() { seed = seed * 747796405u + 2891336453u; uint w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u; return float((w >> 22u) ^ w) * 2.3283064e-10; }
void seedFor(ivec2 p) { seed = uint(p.x) * 1973u + uint(p.y) * 9277u + uint(uFrame) * 26699u + 1u; rnd(); }

/** Light arriving from the open sky (or the land past the tree), scaled so a clear field gets just uUpE. */
vec3 skyFrom(vec3 d) {
    if (d.y < 0.0) return uDownE / PI;
    return uUpE / PI * skyRaw(d.y) / max(mix(uHorizon, uZenith, 0.826), vec3(1e-3));
}
/** 0 or 1: whether the sun gets here by the shadow map; -1 outside it. */
float mapShadow(vec3 p) {
    vec4 s = uShadow * vec4(p, 1.0);
    if (uHasShadow < 0.5 || any(lessThan(s.xy, vec2(0.004))) || any(greaterThan(s.xy, vec2(0.996))) || s.z > 1.0) return -1.0;
    float z = dot(textureLod(tShadow, s.xy, 0.0), vec4(255.0 / 256.0 / 16777216.0, 255.0 / 256.0 / 65536.0, 255.0 / 256.0 / 256.0, 255.0 / 256.0));
    return step(s.z - 0.0009, z);
}
/** A lamp's light on a surface, as three.js works it out; the way to it and how far. */
vec3 lampE(int i, vec3 p, vec3 n, out vec3 to, out float far) {
    vec4 at = uLampAt[i], col = uLampCol[i], dir = uLampDir[i];
    to = at.xyz - p; far = length(to); to /= max(far, 1e-3);
    float k = max(dot(n, to), 0.0) / max(pow(max(far, 1e-3), col.w), 0.01);
    if (at.w > 0.0) { float e = clamp(1.0 - pow(far / at.w, 4.0), 0.0, 1.0); k *= e * e; }
    if (dir.w > -1.5) k *= smoothstep(dir.w, uLampSoft[i], dot(-to, dir.xyz));
    return col.rgb * k;
}

/** The street lamps' and headlights' light on a surface (lampField.js). */
vec3 fieldE(vec3 p, vec3 n) {
    vec3 E = vec3(0.0), to;
    float far;
    ivec2 c = lampCell(p + uLampEye.xyz);
    if (uLampEye.w < 0.5 || c.x < 0) return E;
    for (int k = 0; k < ${FIELD.SLOTS / 4}; k++) {
        vec4 ids = lampIds(c, k);
        for (int j = 0; j < 4; j++) { int id = int(ids[j] + 0.5); if (id == 0) return E; vec3 l = lampLight(id, p + uLampEye.xyz, to, far); E += l * max(dot(n, to), 0.0); }
    }
    return E;
}

ivec2 texel(int i) { return ivec2(i % ${RT_CONFIG.WIDTH}, i / ${RT_CONFIG.WIDTH}); }
float boxHit(vec3 lo, vec3 hi, vec3 o, vec3 inv, float far) {
    vec3 a = (lo - o) * inv, b = (hi - o) * inv, mn = min(a, b), mx = max(a, b);
    float n = max(max(mn.x, mn.y), max(mn.z, 0.0)), f = min(min(mx.x, mx.y), min(mx.z, far));
    return n <= f ? n : 1e20;
}
/** The nearest triangle along a ray (any: the first met will do). Its number, or -1. (rtBvh.js traceBvh is this in JS.) */
int rtTrace(vec3 o, vec3 d, float tMax, bool any_, out float t) {
    t = tMax;
    int tri = -1;
    if (uHasTree < 0.5) return tri;
    vec3 safe = vec3(abs(d.x) < 1e-7 ? 1e-7 : d.x, abs(d.y) < 1e-7 ? 1e-7 : d.y, abs(d.z) < 1e-7 ? 1e-7 : d.z), inv = 1.0 / safe;
    int stack[42];
    int sp = 0, link = 0, n = 0;
    for (int turn = 0; turn < 420; turn++) {
        bool back = false;
        if (n > 0) {
            for (int i = 0; i < 4; i++) {
                if (i >= n) break;
                int k = (link + i) * 3;
                vec4 v = texelFetch(tTris, texel(k), 0), e1 = texelFetch(tTris, texel(k + 1), 0), e2 = texelFetch(tTris, texel(k + 2), 0);
                vec3 p = cross(d, e2.xyz);
                float det = dot(e1.xyz, p);
                vec3 s = o - v.xyz;
                float over = 1.0 / (abs(det) < 1e-12 ? 1e-12 : det);
                float u = dot(s, p) * over;
                vec3 q = cross(s, e1.xyz);
                float w = dot(d, q) * over, h = dot(e2.xyz, q) * over;
                if (u >= 0.0 && w >= 0.0 && u + w <= 1.0 && h > 1e-4 && h < t && abs(det) > 1e-12) {
                    // leaves: only from outside, and a third of the light finds a way through
                    if (e2.w < 0.5 || (det > 0.0 && rnd() > 0.35)) { t = h; tri = link + i; }
                }
            }
            if (any_ && tri >= 0) break;
            back = true;
        } else {
            int k = link * 4;
            vec4 a = texelFetch(tNodes, texel(k), 0), b = texelFetch(tNodes, texel(k + 1), 0), c = texelFetch(tNodes, texel(k + 2), 0), e = texelFetch(tNodes, texel(k + 3), 0);
            float l = boxHit(a.xyz, b.xyz, o, inv, t), r = boxHit(c.xyz, e.xyz, o, inv, t);
            // (a stack entry: link * 8 + count)
            int L = int(a.w) * 8 + int(b.w), R = int(c.w) * 8 + int(e.w);
            if (l > 1e19 && r > 1e19) back = true;
            else {
                bool leftFirst = l <= r;
                int first = leftFirst ? L : R;
                if (max(l, r) < 1e19 && sp < 42) { stack[sp] = leftFirst ? R : L; sp++; }
                link = first / 8; n = first - link * 8;
            }
        }
        if (back) {
            if (sp == 0) break;
            sp--;
            int top = stack[sp];
            link = top / 8; n = top - link * 8;
        }
    }
    return tri;
}
vec3 unpack3(float n) { vec3 c = vec3(floor(n / 65536.0), mod(floor(n / 256.0), 256.0), mod(n, 256.0)) / 255.0; return c * c; }
void triLook(int tri, vec3 d, out vec3 n, out vec3 alb, out vec3 emi) {
    vec4 v = texelFetch(tTris, texel(tri * 3), 0), e1 = texelFetch(tTris, texel(tri * 3 + 1), 0), e2 = texelFetch(tTris, texel(tri * 3 + 2), 0);
    n = normalize(cross(e1.xyz, e2.xyz));
    if (dot(n, d) > 0.0) n = -n;
    alb = unpack3(v.w); emi = unpack3(e1.w);
}
/** Follows a ray across the screen: where it goes behind something drawn there (uv), or x < 0. */
vec2 onScreen(vec3 o, vec3 d, float len, int steps, float thick, float grow) {
    float j = rnd(), was = 0.0;
    vec2 found = vec2(-1.0);
    for (int i = 0; i < 64; i++) {
        if (i >= steps) break;
        float s = len * pow((float(i) + j) / float(steps), grow);
        vec4 c = uViewProj * vec4(o + d * s, 1.0);
        if (c.w < 0.1) break;
        vec2 uv = c.xy / c.w * 0.5 + 0.5;
        if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) break;
        float gap = c.w - textureLod(tG, uv, 0.0).w;
        if (gap > 0.01 + 0.004 * c.w && gap < thick + (s - was) * 1.2) {
            // the exact spot, by halves
            float lo = was, hi = s;
            for (int b = 0; b < 4; b++) {
                float half_ = (lo + hi) * 0.5;
                vec4 m = uViewProj * vec4(o + d * half_, 1.0);
                vec2 q = m.xy / m.w * 0.5 + 0.5;
                if (m.w > textureLod(tG, q, 0.0).w) { hi = half_; uv = q; } else lo = half_;
            }
            // (else it went past a silhouette, well behind what's drawn: a miss)
            vec4 h = uViewProj * vec4(o + d * hi, 1.0);
            if (abs(h.w - textureLod(tG, uv, 0.0).w) < thick) { found = uv; break; }
        }
        was = s;
    }
    return found;
}
vec3 seenAt(vec2 uv) { return min(decode(textureLod(tScene, uv, 0.0).rgb) / uExposure, vec3(6.0)); }
/** The light off a triangle met at p: sun, lamps, and half the sky's (it can't see all of it either). */
vec3 offTri(vec3 p, vec3 n, vec3 alb, vec3 emi, float sun) {
    vec3 E = skyE(n) * 0.5 + uSunE * max(dot(n, uSunDir), 0.0) * sun + fieldE(p, n) * 0.7, to;
    float far;
    for (int i = 0; i < ${LAMPS}; i++) { if (i >= uLamps) break; E += lampE(i, p, n, to, far) * 0.7; }
    return alb / PI * E + emi;
}`;

const TRACE_FRAG = /* glsl */`${COMMON}${WORLD}
in vec2 vUv;
out vec4 o;                   // rgb: light from all round; a: brightness of the sun or lamps that ought not to reach here
vec3 around(vec3 n) {         // a random way out from a surface, more of them straight out
    float a = rnd() * 6.2831853, z = rnd() * 2.0 - 1.0, r = sqrt(max(0.0, 1.0 - z * z));
    return normalize(n * 1.001 + vec3(r * cos(a), r * sin(a), z));
}
vec3 jitter() { float a = rnd(), b = rnd(), c = rnd(); return vec3(a, b, c) - 0.5; }
void main() {
    ivec2 px = ivec2(gl_FragCoord.xy);
    vec4 g = texelFetch(tG, px, 0);
    if (g.w > 9e4) { o = vec4(0.0); return; }
    seedFor(px);
    vec3 N = g.xyz, P = placeAt(mid(vUv), g.w);
    float dist = length(P);
    vec3 plain = skyE(N);
    float fade = smoothstep(${PHOTO_CONFIG.FADE_TO.toFixed(1)}, ${PHOTO_CONFIG.FADE_FROM.toFixed(1)}, dist);
    if (fade <= 0.0) { o = vec4(plain, 0.0); return; }
    vec3 at = P + N * (0.015 + 0.0015 * dist);
    vec3 E = vec3(0.0);
    float blocked = 0.0;

    // -- a look round, on the screen --
    vec3 dir = around(N);
    bool look = true;
    vec2 seen = onScreen(at, dir, 2.5, 8, 0.35, 1.5);
    if (seen.x >= 0.0) { E = seenAt(seen) * PI; look = false; if (uInside > 0.5) E = max(E, plain * 0.35); }

    // -- the sun past the shadow map, or one of the lamps: picked by how much light it gives here --
    vec3 to = vec3(0.0), pick = vec3(0.0, 1.0, 0.0);
    float far = 0.0, total = 0.0, sunHere = dot(uSunE, LUM) * max(dot(N, uSunDir), 0.0);
    if (uInside < 0.5) {
        if (sunHere > 0.001 && mapShadow(at) < 0.0) { total = sunHere; pick = normalize(uSunDir + jitter() * 0.02); far = 400.0; }
        for (int i = 0; i < ${LAMPS}; i++) {
            if (i >= uLamps) break;
            float d, e = dot(lampE(i, P, N, to, d), LUM);
            if (e < 0.002) continue;
            total += e;
            if (rnd() * total < e) { pick = normalize(to * d + jitter() * 0.3); far = d - 0.6; }
        }
        ivec2 c = lampCell(P + uLampEye.xyz);
        if (uLampEye.w > 0.5 && c.x >= 0) for (int k = 0; k < ${FIELD.SLOTS / 4}; k++) {
            vec4 ids = lampIds(c, k);
            for (int j = 0; j < 4; j++) {
                int id = int(ids[j] + 0.5);
                if (id == 0) break;
                float d, e = dot(lampLight(id, P + uLampEye.xyz, to, d), LUM) * max(dot(N, to), 0.0);
                if (e < 0.002) continue;
                total += e;
                if (rnd() * total < e) { pick = normalize(to * d + jitter() * 0.3); far = d - 0.6; }
            }
            if (ids.w < 0.5) break;
        }
    }
    bool shade = total > 0.0 && far > 0.05;
    if (shade) { if (onScreen(at, pick, min(far, 3.0), 10, 0.3, 1.3).x >= 0.0) { blocked = total; shade = false; } }

    // -- through the tree: the look round, then from what it met to the sun, then to the sun or lamp --
    vec3 hitAt = vec3(0.0), hitN = vec3(0.0, 1.0, 0.0), alb = vec3(0.0), emi = vec3(0.0);
    bool sunRay = false;
    for (int s = 0; s < 3; s++) {
        vec3 ro = at, rd = dir;
        float reach = 140.0;
        bool go = look;
        if (s == 1) { go = sunRay; ro = hitAt; rd = uSunDir; reach = 200.0; }
        else if (s == 2) { go = shade; rd = pick; reach = far; }
        if (!go) continue;
        float t;
        int tri = rtTrace(ro + uToTree, rd, reach, s > 0, t);
        if (s == 0) {
            if (tri < 0) E = skyFrom(rd) * PI;
            else if (uInside > 0.5) E = plain * mix(0.35, 1.0, smoothstep(0.0, 1.8, t));
            else {
                triLook(tri, rd, hitN, alb, emi);
                hitAt = ro + rd * t + hitN * 0.03;
                float sun = mapShadow(hitAt);
                E = PI * offTri(hitAt, hitN, alb, emi, max(sun, 0.0));
                sunRay = sun < 0.0 && dot(hitN, uSunDir) > 0.0 && dot(uSunE, LUM) > 0.001;
            }
        } else if (s == 1) { if (tri < 0) E += alb * uSunE * max(dot(hitN, uSunDir), 0.0); }
        else if (tri >= 0) blocked = total;
    }
    // (one ray in a thousand meeting a lamp would glow for a second as it's averaged)
    float big = dot(E, LUM), cap = 6.0 * dot(plain, LUM) + 2.0;
    if (big > cap) E *= cap / big;
    o = vec4(mix(plain, E, fade), blocked * fade);
}`;

const REFLECT_FRAG = /* glsl */`${COMMON}${WORLD}
uniform int uMarch;
uniform float uBeams;
in vec2 vUv;
out vec4 o;                   // rgb: what's mirrored here (-1: nothing is); a: sunbeams in front of it
void main() {
    ivec2 px = ivec2(gl_FragCoord.xy);
    vec4 g = texelFetch(tG, px, 0);
    seedFor(px + 4000);
    vec3 P = placeAt(mid(vUv), min(g.w, 400.0));
    o = vec4(-1.0, -1.0, -1.0, 0.0);
    // -- sunbeams: how much of the way to here the sun lights --
    float len = length(P), reach = min(len, 90.0);
    vec3 V = P / len;
    if (uInside < 0.5 && uBeams > 0.0 && dot(uSunE, LUM) > 0.02) {
        float j = rnd(), lit = 0.0;
        for (int i = 0; i < 14; i++) {
            float s = (float(i) + j) / 14.0, m = mapShadow(V * reach * s * s);
            lit += (m < 0.0 ? 1.0 : m) * 2.0 * s;
        }
        float c = dot(V, uSunDir), k = 0.72;
        o.a = lit / 14.0 * reach * uBeams * (0.25 + 0.25 * (1.0 - k * k) / pow(1.0 + k * k - 2.0 * k * c, 1.5));
    }
    if (g.w > 9e4 || len > 160.0 || uMarch == 0) return;
    if (texelFetch(tScene, ivec2(vUv * uFull), 0).a < 2.0) return;
    vec3 N = g.xyz, R = reflect(V, N);
    if (dot(R, N) < 0.02) R = normalize(R + N * 0.05);
    vec3 at = P + N * (0.02 + 0.002 * len);
    vec2 uv = onScreen(at, R, 70.0, uMarch, 0.5, 2.2);
    if (uv.x >= 0.0) { o.rgb = seenAt(uv); return; }
    float t;
    int tri = rtTrace(at + uToTree, R, 260.0, false, t);
    if (tri < 0) { o.rgb = skyRaw(R.y); return; }
    vec3 n, alb, emi;
    triLook(tri, R, n, alb, emi);
    vec3 h = at + R * t + n * 0.03;
    float s = mapShadow(h);
    o.rgb = offTri(h, n, alb, emi, s < 0.0 ? 1.0 : s);
}`;

// Adds this frame's rays to the ones before, found again from where the camera was
const TEMPORAL_FRAG = /* glsl */`${COMMON}
uniform sampler2D tG;
uniform sampler2D tT;
uniform sampler2D tR;
uniform sampler2D hT;
uniform sampler2D hR;
uniform sampler2D hMeta;
uniform mat4 uPrevViewProj;
uniform vec3 uMoved;          // how far the camera has come
uniform float uKeep;
in vec2 vUv;
layout(location = 0) out vec4 oT;
layout(location = 1) out vec4 oR;
layout(location = 2) out vec4 oMeta;       // distance, frames added up: light, reflections
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), size = textureSize(tT, 0);
    float z = min(texelFetch(tG, p, 0).w, 2000.0);
    vec4 T = texelFetch(tT, p, 0), R = texelFetch(tR, p, 0);
    if (!(dot(T, T) < 1e9)) T = vec4(0.0);           // (never let a NaN into the pile)
    if (!(dot(R, R) < 1e9)) R = vec4(-1.0, -1.0, -1.0, 0.0);
    float nT = 0.0, nR = 0.0;
    vec4 was = uPrevViewProj * vec4(placeAt(mid(vUv), z) + uMoved, 1.0);
    vec2 q = was.xy / max(was.w, 1e-3) * 0.5 + 0.5;
    // your own car comes along with you: where it was in the world is now road, where it was on the screen is still car
    bool lost = was.w < 0.05 || any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)));
    if (!lost) lost = abs(texelFetch(hMeta, ivec2(q * vec2(size)), 0).x - min(was.w, 2000.0)) > 0.02 * was.w + 0.05;
    if (lost && abs(texelFetch(hMeta, p, 0).x - z) < 0.01 * z + 0.02) { q = vUv; was.w = z; }
    if (uKeep > 0.5 && was.w > 0.05 && all(greaterThan(q, vec2(0.0))) && all(lessThan(q, vec2(1.0)))) {
        // the four old pixels round it, those that were on the same thing
        vec2 f = q * vec2(size) - 0.5;
        ivec2 b = ivec2(floor(f));
        f -= vec2(b);
        vec4 sT = vec4(0.0);
        vec3 sR = vec3(0.0);
        float wT = 0.0, wR = 0.0, cT = 0.0, cR = 0.0, beams = 0.0;
        for (int i = 0; i < 4; i++) {
            ivec2 k = ivec2(i & 1, i >> 1), c = clamp(b + k, ivec2(0), size - 1);
            vec4 m = texelFetch(hMeta, c, 0);
            float w = (k.x == 1 ? f.x : 1.0 - f.x) * (k.y == 1 ? f.y : 1.0 - f.y) + 1e-4;
            if (abs(m.x - min(was.w, 2000.0)) > 0.04 * was.w + 0.05) continue;
            vec4 r = texelFetch(hR, c, 0);
            sT += texelFetch(hT, c, 0) * w; cT += m.y * w; beams += r.a * w; wT += w;
            if (r.r >= 0.0) { sR += r.rgb * w; cR += m.z * w; wR += w; }
        }
        // what it was may no longer hold (a car's gone by): kept within what's around now
        vec4 m1 = vec4(0.0), m2 = vec4(0.0);
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
            vec4 s = texelFetch(tT, clamp(p + ivec2(x, y), ivec2(0), size - 1), 0);
            m1 += s; m2 += s * s;
        }
        m1 /= 25.0;
        vec4 sd = sqrt(max(m2 / 25.0 - m1 * m1, vec4(0.0))) * 1.1 + 0.02;
        if (wT > 0.02) {
            nT = min(cT / wT, 30.0);
            T = mix(clamp(sT / wT, m1 - sd, m1 + sd), T, 1.0 / (nT + 1.0));
            R.a = mix(beams / wT, R.a, 1.0 / (min(nT, 16.0) + 1.0));
        }
        if (wR > 0.02 && R.r >= 0.0) { nR = min(cR / wR, 9.0); R.rgb = mix(sR / wR, R.rgb, 1.0 / (nR + 1.0)); }
    }
    oT = T; oR = R; oMeta = vec4(z, nT + 1.0, nR + 1.0, 0.0);
}`;

// Blurs within a surface, wider each time (an a-trous filter)
const BLUR_FRAG = /* glsl */`${COMMON}
uniform sampler2D tG;
uniform sampler2D tT;
uniform sampler2D tR;
uniform sampler2D tMeta;
uniform int uStep;
in vec2 vUv;
layout(location = 0) out vec4 oT;
layout(location = 1) out vec4 oR;
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), size = textureSize(tT, 0);
    vec4 g = texelFetch(tG, p, 0), T = texelFetch(tT, p, 0), R = texelFetch(tR, p, 0);
    vec3 P = placeAt(mid(vUv), min(g.w, 2000.0));
    // (settled pixels need less: what detail the rays found stays)
    float n = texelFetch(tMeta, p, 0).y, soft = mix(4.0, 1.0, smoothstep(1.0, 5.0, n)) * mix(1.0, 0.45, smoothstep(5.0, 30.0, n));
    vec4 sT = T;
    vec3 sR = max(R.rgb, 0.0);
    vec4 near = T * 0.2;              // (what's about as far off, whichever way it faces)
    float wN = 0.2, beams = R.a, wT = 1.0, wA = 1.0, wR = 1.0, wB = 1.0;
    bool mirror = R.r >= 0.0 && uStep <= 2;          // (reflections only a touch)
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        ivec2 c = p + ivec2(x, y) * uStep;
        if ((x == 0 && y == 0) || any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, size))) continue;
        vec4 h = texelFetch(tG, c, 0), r = texelFetch(tR, c, 0);
        float k = (x == 0 || y == 0) ? 0.6 : 0.36;
        float b = k * exp(-abs(h.w - g.w) / (0.15 * min(g.w, 1e4) + 0.5));
        beams += r.a * b; wB += b;
        if (g.w > 9e4 || h.w > 9e4) continue;
        vec3 Q = placeAt(mid((vec2(c) + 0.5) / vec2(size)), h.w);
        float off = abs(dot(Q - P, g.xyz));          // how far out of this surface's plane
        float w = k * pow(max(dot(h.xyz, g.xyz), 0.0), 24.0) * exp(-off / (0.01 * g.w + 0.02));
        vec4 t = texelFetch(tT, c, 0);
        float nw = k * exp(-abs(h.w - g.w) / (0.03 * g.w + 0.05));
        near += t * nw; wN += nw;
        float wl = w * exp(-abs(dot(t.rgb - T.rgb, LUM)) / (soft * (dot(T.rgb, LUM) * 0.9 + 0.06)));
        float wa = w * exp(-abs(t.a - T.a) / (soft * (max(T.a, t.a) * 0.9 + 0.02)));
        sT.rgb += t.rgb * wl; wT += wl;
        sT.a += t.a * wa; wA += wa;
        if (mirror && r.r >= 0.0) { sR += r.rgb * w * 0.35; wR += w * 0.35; }
    }
    oT = vec4(sT.rgb / wT, sT.a / wA);
    // (alone on an edge its normal is a guess, and so was its light: its neighbours' will do)
    if (uStep == 1) oT = mix(near / wN, oT, smoothstep(1.05, 1.6, wT));
    oR = vec4(R.r >= 0.0 ? sR / wR : vec3(-1.0), beams / wB);
}`;

const COMPOSITE_FRAG = /* glsl */`${COMMON}${SKY}${DEPTH}
uniform sampler2D tScene;
uniform sampler2D tG;
uniform sampler2D tT;
uniform sampler2D tR;
uniform float uExposure;
uniform vec3 uSunE;
uniform vec2 uFog;
uniform int uShow;            // debug: 1 light, 2 reflections, 3 normals, 4 what's blocked, 5 the split
const float SATURATION = ${PHOTO_CONFIG.SATURATION.toFixed(2)};
in vec2 vUv;
out vec4 o;
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 c = texelFetch(tScene, p, 0);
    // (a smoothed edge between a window, 3 +, and its frame, 1 +, falls on the mirrors' numbers: it's neither)
    if (c.a > 2.0 && c.a < 3.0 && max(max(texelFetch(tScene, p + ivec2(1, 0), 0).a, texelFetch(tScene, p - ivec2(1, 0), 0).a), max(texelFetch(tScene, p + ivec2(0, 1), 0).a, texelFetch(tScene, p - ivec2(0, 1), 0).a)) > 3.0) c.a = 1.5;
    float z = metres(texelFetch(tDepth, p, 0).x);
    // the four ray pixels round this one, those on the same thing
    ivec2 size = textureSize(tT, 0);
    vec2 f = vUv * vec2(size) - 0.5;
    ivec2 b = ivec2(floor(f));
    f -= vec2(b);
    vec4 T = vec4(0.0);
    vec3 N = vec3(0.0), R = vec3(0.0);
    float w = 0.0, wr = 0.0, beams = 0.0;
    for (int i = 0; i < 4; i++) {
        ivec2 k = ivec2(i & 1, i >> 1), q = clamp(b + k, ivec2(0), size - 1);
        vec4 g = texelFetch(tG, q, 0), r = texelFetch(tR, q, 0);
        float s = ((k.x == 1 ? f.x : 1.0 - f.x) * (k.y == 1 ? f.y : 1.0 - f.y) + 0.003) * min(1.0, 1.0 / (0.02 + pow(abs(g.w - z) / (0.015 * z + 0.02), 2.0)));
        T += texelFetch(tT, q, 0) * s; N += g.xyz * s; beams += r.a * s; w += s;
        if (r.r >= 0.0) { R += r.rgb * s; wr += s; }
    }
    w = max(w, 1e-9);
    beams /= w;
    vec3 lin = decode(c.rgb) / uExposure, shaft = uSunE / PI * beams;
    if (z > 9e4) {            // the sky's as it was drawn, only with the beams in front of it
        o = vec4(beams > 1e-4 ? max(encode((lin + shaft) * uExposure), c.rgb) : c.rgb, 1.0);
        o.rgb = mix(vec3(dot(o.rgb, LUM)), o.rgb, SATURATION);
        return;
    }
    T /= w;
    N = normalize(N + vec3(0.0, 1e-6, 0.0));
    float mirror = clamp(c.a - 2.0, 0.0, 0.9999) * 64.0;       // (photoMirror)
    float share = c.a > 3.0 ? 0.5 : c.a > 2.0 ? clamp((fract(mirror) - 0.08) / 0.84, 0.0, 1.0) : clamp(c.a - 1.0, 0.0, 1.0);
    float F = c.a > 3.0 ? c.a - 3.0 : floor(mirror) / 63.0;
    vec3 V = placeAt(vUv, z), plain = skyE(N);
    float dist = length(V), clear = 1.0 - smoothstep(uFog.x, uFog.y, dist);
    // the lamps' and sun's part, less what's blocked (its brightness against the whole's, known from the sky's part)
    float shut = share > 0.01 ? min(T.a * share / max(dot(plain, LUM), 1e-4), 1.0 - share) : 0.0;
    vec3 ratio = clamp(T.rgb / max(plain, vec3(1e-4)), 0.0, 5.0);
    vec3 lit = lin * (1.0 - share - shut + share * ratio);
    float up = reflect(V / dist, N).y;
    if (c.a > 3.0) {          // a window: the sky painted on it makes way for what's really across the street
        lit *= mix(0.45, 1.0, smoothstep(0.35, 0.9, dot(lit, LUM) * uExposure));
        lit = mix(lit, wr > 0.0 ? R / wr : skyRaw(up), F);
    } else if (F > 0.0 && wr > 0.0) lit = max(lit + F * (R / wr - skyRaw(up)), lin * 0.12);
    lin = mix(lin, lit, clear) + shaft;
    o = vec4(encode(mix(vec3(dot(lin, LUM)), lin, SATURATION) * uExposure), 1.0);
    if (uShow == 1) o.rgb = encode(T.rgb * uExposure * 0.3);
    else if (uShow == 2) o.rgb = wr > 0.0 ? encode(R / wr * uExposure) : vec3(0.0);
    else if (uShow == 3) o.rgb = N * 0.5 + 0.5;
    else if (uShow == 4) o.rgb = vec3(T.a);
    else if (uShow == 5) o.rgb = vec3(share, F, 0.0);
}`;

const U = (value) => ({ value });
/** Part of the way to its own brightness in grey. */
const grey = (c, k) => { const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722; return c.setRGB(c.r + (l - c.r) * k, c.g + (l - c.g) * k, c.b + (l - c.b) * k); };
const _c = new THREE.Color(), _v = new THREE.Vector3(), _eye = new THREE.Vector3(), _m = new THREE.Matrix4(), _n = new THREE.Matrix4();

export class PhotoFx extends PostFx {
    /** @param {{ scene, renderer, sunLight, sky }} o   sky: the sky dome's uniforms (its colours are read each frame) */
    constructor({ scene, renderer, sunLight, sky }) {
        super();
        this.photo = true;
        this.world = scene;
        this.renderer = renderer;
        this.sunLight = sunLight;
        this.sky = sky;
        this.level = 'high';        // RT_LEVELS
        this.inside = false;          // in a room: its own light; the rays only darken corners
        this.reflections = true;
        this.beams = true;
        this.show = 0;                // debug: see COMPOSITE_FRAG
        this.rays = new RtScene({ scene, renderer });
        this.frame = 0;
        this.field = null;            // lampField.js
        this.t = null;
        this._lights = [];
        this._viewProj = new THREE.Matrix4();
        this._prevViewProj = new THREE.Matrix4();
        this._prevAt = new THREE.Vector3();
        this._fresh = true;           // nothing to add this frame's rays to
        this.upE = new THREE.Vector3(1, 1, 1);
        this.downE = new THREE.Vector3(0.3, 0.3, 0.3);
        const four = () => Array.from({ length: LAMPS }, () => new THREE.Vector4());
        // shared by every pass that names them
        this.u = {
            uTan: U(new THREE.Vector2()), uCamRot: U(new THREE.Matrix3()), uFull: U(new THREE.Vector2()), uNearFar: U(new THREE.Vector2()),
            tDepth: U(null), tScene: U(null), tG: U(null), uViewProj: U(this._viewProj), uExposure: U(1), uFrame: U(0),
            tNodes: U(null), tTris: U(null), uToTree: U(new THREE.Vector3()), uHasTree: U(0), tShadow: U(null), uShadow: U(new THREE.Matrix4()), uHasShadow: U(0),
            uSunDir: U(new THREE.Vector3(0, 1, 0)), uSunE: U(new THREE.Vector3()), uUpE: U(this.upE), uDownE: U(this.downE),
            uZenith: U(new THREE.Vector3()), uHorizon: U(new THREE.Vector3()), uGround: U(new THREE.Vector3()), uInside: U(0),
            uLamps: U(0), uLampAt: U(four()), uLampCol: U(four()), uLampDir: U(four()), uLampSoft: U(new Array(LAMPS).fill(0)),
            uLampMap: FIELD_LAMPS.uLampMap, uLampEye: U(new THREE.Vector4()),
            uMarch: U(32), uBeams: U(0), uPrevViewProj: U(this._prevViewProj), uMoved: U(new THREE.Vector3()), uKeep: U(0), uFog: U(new THREE.Vector2(1, 2)), uShow: U(0)
        };
        const make = (fragmentShader) => new THREE.ShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
            uniforms: { ...this.u, tT: U(null), tR: U(null), hT: U(null), hR: U(null), hMeta: U(null), tMeta: U(null), uStep: U(1) }
        });
        this.pass = {
            g: make(G_FRAG), smooth: make(G_SMOOTH_FRAG), trace: make(TRACE_FRAG), reflect: make(REFLECT_FRAG),
            temporal: make(TEMPORAL_FRAG), blur: make(BLUR_FRAG), composite: make(COMPOSITE_FRAG)
        };
    }

    /**
     * The sky's light, for every material the same way: what the hemisphere light gave plus the sky dome's own, put in the
     * hemisphere light (the composite has to know exactly what the scene was drawn with). Call once the frame's lights are set.
     */
    light({ sunLight, hemiLight, ambientLight, fillLight }) {
        const s = this.sky, k = Math.PI * PHOTO_CONFIG.SKY_FILL, h = hemiLight.intensity;
        _c.copy(s.uHorizonColor.value).lerp(s.uZenithColor.value, 0.826).multiplyScalar(k);
        grey(_c, PHOTO_CONFIG.SKY_GREY);
        hemiLight.color.multiplyScalar(h).add(_c);
        _c.copy(s.uGroundColor.value).multiplyScalar(k * 0.6);
        hemiLight.groundColor.multiplyScalar(h).add(_c);
        hemiLight.intensity = 1;
        sunLight.intensity *= PHOTO_CONFIG.SUN;
        this.renderer.toneMappingExposure *= 1 + (PHOTO_CONFIG.NIGHT_EYE - 1) * this.night;
        if (fillLight) fillLight.intensity = 0;      // (it stood in for light off the houses opposite: the rays bring the real thing)
        const a = ambientLight.color, i = ambientLight.intensity;
        this.upE.set(hemiLight.color.r + a.r * i, hemiLight.color.g + a.g * i, hemiLight.color.b + a.b * i);
        this.downE.set(hemiLight.groundColor.r + a.r * i, hemiLight.groundColor.g + a.g * i, hemiLight.groundColor.b + a.b * i);
    }

    _targets(w, h, scale) {
        const rw = Math.max(2, Math.round(w * scale)), rh = Math.max(2, Math.round(h * scale));
        if (this.t && this.t.rw === rw && this.t.rh === rh && this.t.w === w && this.t.h === h) return;
        if (!this.t) {
            const near = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
            const float = { ...near, type: THREE.FloatType };
            const one = (o) => new THREE.WebGLRenderTarget(2, 2, o), many = (n) => new THREE.WebGLMultipleRenderTargets(2, 2, n, near);
            this.t = { g0: one(float), g: one(float), trace: one(near), reflect: one(near), hist: [many(3), many(3)], blur: [many(2), many(2)],
                out: new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false }) };
        }
        const t = this.t;
        for (const x of [t.g0, t.g, t.trace, t.reflect, ...t.hist, ...t.blur]) x.setSize(rw, rh);
        t.out.setSize(w, h);
        Object.assign(t, { w, h, rw, rh });
        this._fresh = true;
    }

    /** The lights that aren't in the lamp field: rooms' and flashes. */
    _lamps(eye) {
        if (this.frame % 600 === 0) { this._lights = []; this.world.traverse((o) => { if (o.isPointLight || o.isSpotLight) this._lights.push(o); }); }
        const list = [], u = this.u;
        for (const l of this._lights) {
            if (!(l.intensity > 0) || !l.parent) continue;
            let p = l;
            while (p && p.visible) p = p.parent;
            if (p) continue;          // (hidden)
            _v.setFromMatrixPosition(l.matrixWorld).sub(eye);
            const d = _v.length();
            if (l.distance > 0 && d > l.distance + 90) continue;
            list.push({ l, d, x: _v.x, y: _v.y, z: _v.z });
        }
        list.sort((a, b) => a.d - b.d);
        const n = Math.min(list.length, LAMPS);
        for (let i = 0; i < n; i++) {
            const { l, x, y, z } = list[i], cone = Math.cos(l.angle);
            u.uLampAt.value[i].set(x, y, z, l.distance);
            u.uLampCol.value[i].set(l.color.r * l.intensity, l.color.g * l.intensity, l.color.b * l.intensity, l.decay);
            if (!l.isSpotLight) { u.uLampDir.value[i].set(0, -1, 0, -2); continue; }
            _v.setFromMatrixPosition(l.target.matrixWorld).sub(eye);
            _v.set(_v.x - x, _v.y - y, _v.z - z).normalize();
            u.uLampDir.value[i].set(_v.x, _v.y, _v.z, cone);
            u.uLampSoft.value[i] = Math.max(Math.cos(l.angle * (1 - l.penumbra)), cone + 1e-4);
        }
        u.uLamps.value = n;
    }

    run(renderer, rt, camera) {
        const L = RT_LEVELS[this.level];
        if (!L || !rt.depthTexture) { this._fresh = true; return super.run(renderer, rt, camera); }
        const w = rt.width, h = rt.height, u = this.u, S = this.sky, sun = this.sunLight;
        this._targets(w, h, Math.min(L.scale, Math.sqrt(L.most * 1e6 / (w * h))));
        const eye = _eye.setFromMatrixPosition(camera.matrixWorld);
        this.rays.update(eye);
        this._lamps(eye);
        const F = this.field;
        if (F) u.uLampEye.value.set(eye.x - F.x, eye.y - F.y, eye.z - F.z, F.lit ? 1 : 0);
        const t = this.t, P = this.pass, prev = renderer.getRenderTarget(), autoClear = renderer.autoClear;
        renderer.autoClear = false;

        // -- the camera; everything is measured from it --
        const p = camera.projectionMatrix.elements;
        u.uTan.value.set(1 / p[0], 1 / p[5]);
        u.uCamRot.value.setFromMatrix4(camera.matrixWorld);
        u.uNearFar.value.set(camera.near, camera.far);
        u.uFull.value.set(w, h);
        _m.copy(camera.matrixWorldInverse);
        _m.elements[12] = _m.elements[13] = _m.elements[14] = 0;
        this._viewProj.multiplyMatrices(camera.projectionMatrix, _m);
        u.uMoved.value.subVectors(eye, this._prevAt);
        if (u.uMoved.value.lengthSq() > 400) this._fresh = true;     // (a teleport)
        u.uKeep.value = this._fresh ? 0 : 1;
        u.uExposure.value = renderer.toneMappingExposure;
        u.uFrame.value = this.frame++ & 0xffff;
        u.tDepth.value = rt.depthTexture;
        u.tScene.value = rt.texture;
        u.uShow.value = this.show;
        // -- the light --
        u.uSunDir.value.setFromMatrixPosition(sun.matrixWorld).sub(_v.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
        u.uSunE.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.visible ? sun.intensity : 0);
        for (const [k, c] of [['uZenith', S.uZenithColor], ['uHorizon', S.uHorizonColor], ['uGround', S.uGroundColor]]) u[k].value.set(c.value.r, c.value.g, c.value.b);
        u.uInside.value = this.inside ? 1 : 0;
        const map = sun.shadow.map;
        u.uHasShadow.value = map && sun.castShadow ? 1 : 0;
        u.tShadow.value = map ? map.texture : null;
        u.uShadow.value.multiplyMatrices(sun.shadow.matrix, _n.makeTranslation(eye.x, eye.y, eye.z));
        u.uMarch.value = this.reflections ? L.march : 0;
        u.uBeams.value = this.beams ? PHOTO_CONFIG.BEAMS : 0;
        const fog = this.world.fog;
        if (fog && fog.isFog) u.uFog.value.set(fog.near, fog.far); else u.uFog.value.set(1e5, 2e5);
        // -- the tree --
        u.uHasTree.value = this.rays.ready ? 1 : 0;
        u.tNodes.value = this.rays.nodes;
        u.tTris.value = this.rays.tris;
        u.uToTree.value.subVectors(eye, this.rays.origin);

        // 1: distances and normals
        u.tG.value = null;
        this._draw(renderer, P.g, t.g0, false);
        P.smooth.uniforms.tT.value = t.g0.texture;
        this._draw(renderer, P.smooth, t.g, false);
        u.tG.value = t.g.texture;
        // 2: the rays
        this._draw(renderer, P.trace, t.trace, false);
        this._draw(renderer, P.reflect, t.reflect, false);
        // 3: added to the frames before, and smoothed
        const cur = t.hist[this.frame & 1], old = t.hist[1 - (this.frame & 1)], q = P.temporal.uniforms, b = P.blur.uniforms;
        q.tT.value = t.trace.texture; q.tR.value = t.reflect.texture;
        [q.hT.value, q.hR.value, q.hMeta.value] = old.texture;
        this._draw(renderer, P.temporal, cur, false);
        let from = cur;
        b.tMeta.value = cur.texture[2];
        for (let i = 0; i < L.blur; i++) {
            [b.tT.value, b.tR.value] = from.texture;
            b.uStep.value = 1 << i;
            this._draw(renderer, P.blur, t.blur[i & 1], false);
            from = t.blur[i & 1];
        }
        // 4: into the picture
        [P.composite.uniforms.tT.value, P.composite.uniforms.tR.value] = from.texture;
        this._draw(renderer, P.composite, t.out, false);

        this._prevViewProj.copy(this._viewProj);
        this._prevAt.copy(eye);
        this._fresh = false;
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(prev);
        // bloom goes on the finished picture; the rays have done the corners already
        const ao = this.enabled.ao;
        this.enabled.ao = false;
        const out = super.run(renderer, t.out, camera);
        this.enabled.ao = ao;
        out.scene = t.out.texture;
        return out;
    }

    /** What it's up to (debug: __POST__.info()). */
    info() {
        return { level: this.level, rays: this.t ? `${this.t.rw}x${this.t.rh}` : '-', lamps: this.u.uLamps.value, inside: this.inside, tree: { ...this.rays.stats, ready: this.rays.ready } };
    }

    compile(renderer) {
        super.compile(renderer);
        for (const m of Object.values(this.pass)) { this.quad.material = m; renderer.compile(this.scene, this.camera); }
    }
}
