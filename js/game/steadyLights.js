/**
 * js/game/steadyLights.js
 *
 * No freeze when the lamps come on. three.js writes every lit material's shader for a number of lights, so lamps joining the
 * scene at dusk (and leaving at dawn) had every one of them built again: ~20 s with nothing moving. Here the lamps are lights
 * all the time (keepLights), only dark ones, and the shaders pass over any lamp that's dark or doesn't reach the pixel
 * (installLightSkips), so having them there costs next to nothing by day and less than it did by night.
 */
import * as THREE from 'three';

const DARK = 'light.color = vec3( 0.0 ); light.direction = vec3( 0.0, 1.0, 0.0 ); light.visible = false; return;';

/** Patches three.js's shader chunks. Before any material compiles. Returns the chunks it couldn't find its place in. */
export function installLightSkips(chunks = THREE.ShaderChunk) {
    const missing = [];
    const swap = (name, from, to) => {
        const s = chunks[name], out = s.replace(from, to);
        if (out === s) missing.push(name);
        chunks[name] = out;
    };
    for (const kind of ['point', 'spot']) {
        const K = kind[0].toUpperCase() + kind.slice(1);
        swap('lights_pars_begin', new RegExp(`(void get${K}LightInfo\\([^)]*\\)\\s*\\{)`), `$1\n\t\tif ( ${kind}Light.color == vec3( 0.0 ) ) { ${DARK} }`);
        swap('lights_fragment_begin', new RegExp(`(get${K}LightInfo\\( ${kind}Light, geometryPosition, directLight \\);[\\s\\S]*?)(RE_Direct\\()`), '$1if ( directLight.visible ) $2');
    }
    if (missing.length) console.warn('[lights] three.js shader chunks changed, not patched:', missing.join(', '));
    return missing;
}

/** Spot lights that are switched on and off stay lights, only dark ones. Before the scene's materials compile. */
export function keepLights(scene) {
    let n = 0;
    scene.traverse((l) => {
        if (!l.isSpotLight || l.userData.kept) return;
        l.userData.kept = true;
        if (!l.visible) l.intensity = 0;
        Object.defineProperty(l, 'visible', { get: () => true, set: (on) => { if (!on) l.intensity = 0; }, configurable: true });
        n++;
    });
    return n;
}
