/**
 * js/game/treeSeasons.js
 *
 * The trees' year: broad-leaved crowns turn in October, each tree its own colour and time, drop their leaves clump by clump
 * and stand as bare twigs till April (their leaf cards are drawn with a sheet of twigs instead). Evergreens stay as they are.
 * vegetation.js puts this in its crowns' shaders; game.html sets the day (setTreeSeason, from lifeKit.js treeSeason).
 */
import * as THREE from 'three';
import { WET } from './wetGround.js';

let sheet = null;
/** One spray of bare twigs, from the middle of the bottom edge up and out. */
function twigs() {
    if (sheet || typeof document === 'undefined') return sheet;
    const n = 256, c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    let seed = 7;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    g.lineCap = 'round';
    const grow = (x, y, a, len, w, depth) => {
        const k = Math.max(3, Math.round(len / 9));
        for (let i = 0; i < k; i++) {
            a += (rnd() - 0.5) * 0.3;
            const x1 = x + Math.cos(a) * len / k, y1 = y + Math.sin(a) * len / k, v = 105 + rnd() * 45;
            g.strokeStyle = `rgb(${v | 0},${v * 0.9 | 0},${v * 0.8 | 0})`; g.lineWidth = Math.max(1.5, w * (1 - i / k * 0.5));
            g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke();
            x = x1; y = y1;
            if (depth > 0 && i > 0 && rnd() < 0.42) grow(x, y, a + (rnd() < 0.5 ? -1 : 1) * (0.4 + rnd() * 0.45), len * (0.4 + rnd() * 0.25), w * 0.6, depth - 1);
        }
    };
    for (const [a, l] of [[-1.5, 205], [-2.15, 170], [-0.95, 165]]) grow(128, 250, a, l, 5.5, 2);
    sheet = new THREE.CanvasTexture(c);
    sheet.generateMipmaps = true; sheet.minFilter = THREE.LinearMipmapLinearFilter; sheet.anisotropy = 4;
    return sheet;
}

/** Shared by the broad-leaved ones; the evergreens' stay at nought. */
export const SEASON = { uAutumn: { value: 0 }, uBare: { value: 0 }, uTwigs: { value: null } };
const NEVER = { uAutumn: { value: 0 }, uBare: { value: 0 }, uTwigs: SEASON.uTwigs };
export function setTreeSeason({ autumn = 0, bare = 0 }) { WET.uDormant.value = bare * 0.85; SEASON.uAutumn.value = autumn; SEASON.uBare.value = bare; }
export function seasonUniforms(evergreen) { if (!SEASON.uTwigs.value) SEASON.uTwigs.value = twigs(); return evergreen ? NEVER : SEASON; }

const HEAD = /* glsl */`
uniform float uAutumn, uBare;
uniform sampler2D uTwigs;
varying vec3 vSeason;      // the tree's own number, whether it's foliage, and if it's a leaf card the card's number
float seasonHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;
/** In the crowns' vertex shader, after the tree's base and leaf flags are known. */
export const SEASON_VERT_HEAD = 'varying vec3 vSeason;\n';
export const SEASON_VERT = 'vSeason = vec3(fract(sin(dot(floor(treeBase.xz * 2.0), vec2(39.3467, 11.135))) * 24634.6345), treeFol, treeCard * (0.02 + 0.98 * fract(sin(dot(floor(position * 512.0), vec3(12.9898, 78.233, 37.719))) * 4375.8545)));\n';
export const SEASON_FRAG_HEAD = HEAD;
// (each tree a little earlier or later than the next)
const SHED = 'float shed = clamp(uBare * 1.5 - vSeason.x * 0.5, 0.0, 1.0);';
const TWIG = /* glsl */`
    vec2 sCell = fract(vMapUv * vec2(4.0, 2.0));
    bool sGone = shed > 0.0 && seasonHash(floor(sCell * 11.0) + vSeason.x * 91.0) < shed * 1.02;
`;
/** After the map's been looked up: the shadow pass. */
export const SEASON_DEPTH = /* glsl */`
#ifdef USE_MAP
if (vSeason.y > 0.5) {
    ${SHED}
    ${TWIG}
    if (sGone) { if (vSeason.z < 0.01 || vSeason.z > 0.5) discard; diffuseColor.a = texture2D(uTwigs, sCell).a * 1.5; }
}
#endif
`;
/** After the species' colour: turned, and shed. */
export const SEASON_COLOR = /* glsl */`
#ifdef USE_MAP
if (vSeason.y > 0.5 && uAutumn + uBare > 0.001) {
    ${SHED}
    float sH = vSeason.x, turned = clamp(uAutumn * 1.7 - fract(sH * 7.31) * 0.7, 0.0, 1.0), sL = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.55, 0.15));
    vec3 fall = sH < 0.28 ? vec3(0.86, 0.3, 0.07) : sH < 0.5 ? vec3(0.95, 0.62, 0.1) : sH < 0.66 ? vec3(0.62, 0.1, 0.05) : sH < 0.84 ? vec3(0.9, 0.74, 0.17) : vec3(0.48, 0.27, 0.11);
    diffuseColor.rgb = mix(diffuseColor.rgb, fall * (0.35 + 1.35 * sL), turned * 0.92);
    ${TWIG}
    if (sGone) {
        // (half the cards go with their leaves: what's left is branches)
        if (vSeason.z < 0.01 || vSeason.z > 0.5) discard;
        vec2 sW = fwidth(vMapUv) * vec2(4.0, 2.0) * 256.0;
        vec4 tw = texture2D(uTwigs, sCell);
        // (thin things fade out as the sheet shrinks: keep them a little further off)
        diffuseColor = vec4(tw.rgb / max(tw.a, 0.2) * vec3(0.27, 0.235, 0.2), tw.a * (1.2 + 0.24 * max(0.0, log2(max(sW.x, sW.y)))));
    }
}
#endif
`;
/** The far-off ones, two crossed pictures of a tree. */
export const SEASON_BILLBOARD = /* glsl */`
#ifdef USE_MAP
if (uAutumn + uBare > 0.001) {
    ${SHED}
    float sH = vSeason.x, turned = clamp(uAutumn * 1.7 - fract(sH * 7.31) * 0.7, 0.0, 1.0), sL = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.55, 0.15));
    vec3 fall = sH < 0.28 ? vec3(0.86, 0.3, 0.07) : sH < 0.5 ? vec3(0.95, 0.62, 0.1) : sH < 0.66 ? vec3(0.62, 0.1, 0.05) : sH < 0.84 ? vec3(0.9, 0.74, 0.17) : vec3(0.48, 0.27, 0.11);
    diffuseColor.rgb = mix(diffuseColor.rgb, fall * (0.25 + 1.7 * sL), turned * 0.9);
    if (shed > 0.0) {
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.175, 0.15) * (0.6 + 1.6 * sL), shed);
        if (seasonHash(floor(vMapUv * vec2(70.0, 90.0))) < shed * (0.42 + 0.4 * smoothstep(0.15, 0.9, vMapUv.y))) discard;
    }
}
#endif
`;
