/**
 * js/game/walmart/walmartLight.js
 *
 * The store's own light. The sales floor is lit by its LED rows day and night, not by the sun: the roof doesn't
 * shadow the inside, so lit materials took the full sun and sky by day (washed out, the white deck a glare) and
 * only their glow at night. `storeLit` swaps the lighting of every lit material under a root for a fixed model of
 * a big box store's ceiling light:
 *   - tops of things full, sides a little less, undersides (the deck, the joists from below) about 60%, so the
 *     ceiling reads mid grey against the bright LED strips and skylights (those are unlit and left alone)
 *   - a little darker low down, where the shelves shade their own bottoms
 *   - on the polished floor: blurred reflections of the LED rows (they run along x, every LAMP_STEP m in z,
 *     LAMP_DROP m under the deck: walmartBuild.js buildInterior) and a sheen of the ceiling, stronger at grazing angles
 * Materials shared with anything outside (`exclude`) and unlit ones (lamps, screens, the products' baked colours)
 * are left as they are. Re-running it only patches materials it hasn't seen (things added later: the deli's cakes,
 * the Subway line's pieces...).
 */

import * as THREE from 'three';
import { STORE } from './walmartLayout.js';

export const STORE_LIGHT = Object.freeze({
    EXPOSURE: 1.0,
    TOP: 1.0, SIDE: 0.84, UNDER: 0.5,   // by which way a face looks
    LOW: 0.8,                            // vertical faces at the floor, up to full at LOW_H m
    LOW_H: 3.2,
    STORE_H: 7.4,                        // (walmartBuild.js STORE_H)
    LAMP_DROP: 1.9,                      // the LED rows hang this far under the deck
    LAMP_Z0: 3, LAMP_STEP: 4.5,          // first row from the store's front wall, then every ...
    LAMP_X_IN: 3                         // the rows stop this far short of the side walls
});

const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

function defines(y0, floor) {
    const L = STORE_LIGHT, S = STORE;
    return [
        '#define WM_STORE',
        floor ? '#define WM_FLOOR_REFL' : '',
        `#define WM_EXPOSURE ${f(L.EXPOSURE)}`,
        `#define WM_TOP ${f(L.TOP)}`, `#define WM_SIDE ${f(L.SIDE)}`, `#define WM_UNDER ${f(L.UNDER)}`,
        `#define WM_LOW ${f(L.LOW)}`, `#define WM_LOW_H ${f(L.LOW_H)}`,
        `#define WM_FLOOR_Y ${f(y0)}`,
        `#define WM_LAMP_Y ${f(y0 + L.STORE_H - L.LAMP_DROP)}`,
        `#define WM_LZ0 ${f(S.z0 + L.LAMP_Z0)}`, `#define WM_LSTEP ${f(L.LAMP_STEP)}`,
        `#define WM_X0 ${f(S.x0 + L.LAMP_X_IN)}`, `#define WM_X1 ${f(S.x1 - L.LAMP_X_IN)}`,
        `#define WM_Z0 ${f(S.z0)}`, `#define WM_Z1 ${f(S.z1)}`
    ].join('\n');
}

const VERT_DECL = 'varying vec3 vWmP;\nvarying vec3 vWmN;';
const VERT = /* glsl */`
    {
        vec4 wmP = vec4(transformed, 1.0);
        vec3 wmN = normal;
        #ifdef USE_INSTANCING
            wmP = instanceMatrix * wmP;
            wmN = mat3(instanceMatrix) * wmN;
        #endif
        vWmP = (modelMatrix * wmP).xyz;
        vWmN = mat3(modelMatrix) * wmN;
    }
`;
const FRAG = /* glsl */`
    {
        vec3 wn = normalize(vWmN);
        if (!gl_FrontFacing) wn = -wn;      // (double-sided planes: the joists' webs, hanging signs)
        float up = wn.y;
        float k = up >= 0.0 ? mix(WM_SIDE, WM_TOP, up) : mix(WM_SIDE, WM_UNDER, -up);
        k *= 1.0 - 0.08 * abs(wn.x);        // (the two ways a side can face differ a little: shelves read as boxes)
        float h = clamp((vWmP.y - WM_FLOOR_Y) / WM_LOW_H, 0.0, 1.0);
        k *= mix(mix(WM_LOW, 1.0, h), 1.0, max(up, 0.0));
        outgoingLight = diffuseColor.rgb * k * WM_EXPOSURE;
        #ifdef WM_FLOOR_REFL
            // the LED rows mirrored in the polish: where the reflected ray meets the rows' height, how near a row
            vec3 V = normalize(vWmP - cameraPosition);
            vec3 R = vec3(V.x, -V.y, V.z);
            if (R.y > 0.02) {
                float t = (WM_LAMP_Y - vWmP.y) / R.y;
                vec3 hit = vWmP + R * t;
                float inside = step(WM_X0, hit.x) * step(hit.x, WM_X1) * step(WM_Z0, hit.z) * step(hit.z, WM_Z1);
                float d = abs(fract((hit.z - WM_LZ0) / WM_LSTEP + 0.5) - 0.5) * WM_LSTEP;
                float w = 0.05 + t * 0.03;                       // blurrier the further the light travels
                float strip = exp(-d * d / (w * w)) * min(1.0, 0.12 / w);
                float fres = 0.06 + 0.5 * pow(1.0 - R.y, 5.0);
                outgoingLight += vec3(1.0, 0.99, 0.97) * strip * inside * fres * exp(-t * 0.015) * 2.4;
                outgoingLight += vec3(0.5, 0.5, 0.52) * fres * 0.3;   // (the deck's general glow)
            }
        #endif
    }
`;

/**
 * Store-lights every lit material under `root` not in `exclude` (a Set of materials). `floor` is the floor's
 * material (it also gets the reflections). Returns how many it patched.
 */
export function storeLit(root, { y0, exclude = null, floor = null } = {}) {
    let n = 0;
    root.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of [].concat(o.material || [])) {
            if (!m || m.userData.wmStore || (exclude && exclude.has(m))) continue;
            if (!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) continue;
            m.userData.wmStore = true;
            const isFloor = m === floor;
            const head = defines(y0, isFloor);
            const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
            m.onBeforeCompile = function (sh, r) {
                if (prev) prev.call(this, sh, r);
                sh.vertexShader = head + '\n' + sh.vertexShader
                    .replace('#include <common>', '#include <common>\n' + VERT_DECL)
                    .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT);
                sh.fragmentShader = head + '\n' + sh.fragmentShader
                    .replace('#include <common>', '#include <common>\n' + VERT_DECL)
                    .replace('#include <opaque_fragment>', FRAG + '\n#include <opaque_fragment>');
            };
            const own = prevKey && prevKey !== THREE.Material.prototype.customProgramCacheKey ? prevKey.call(m) : '';
            m.customProgramCacheKey = () => `wmstore1|${isFloor ? 1 : 0}|${y0.toFixed(2)}|${own}`;
            m.needsUpdate = true;
            n++;
        }
    });
    return n;
}
