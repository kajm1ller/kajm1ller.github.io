/**
 * Kaj Simulator - the wind and the sun as the plants see them
 *
 * One set of uniforms shared by the grass, the wild plants and the trees (grass.js, vegetation.js), so a gust that
 * flattens a meadow is the same one that bends the trees behind it: `WIND` (the uniform objects themselves: every
 * material takes these, never copies), `WIND_GLSL` (the declarations and `windGust(xz)`: 0..1, bands of wind
 * travelling downwind) and `updateWind(time, { sunDir, sunUp, strength })`, called once a frame by game.html.
 */
import * as THREE from 'three';

export const WIND = {
    uWindTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.85, 0.52).normalize() },
    uWindStrength: { value: 1 },                              // 1 a breezy day; a storm is 2-3
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },   // towards the sun (or the moon)
    uSunUp: { value: 1 }                                      // how much of the day's light there is (0 at night)
};

export const WIND_GLSL = /* glsl */`
uniform float uWindTime;
uniform vec2 uWindDir;
uniform float uWindStrength;
uniform vec3 uSunDir;
uniform float uSunUp;
float windHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
// smooth value noise, 0..1
float windNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(windHash(i), windHash(i + vec2(1.0, 0.0)), f.x), mix(windHash(i + vec2(0.0, 1.0)), windHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Gusts: long bands of stronger wind running across the wind and travelling with it, smaller eddies inside them
float windGust(vec2 p) {
    vec2 q = p - uWindDir * uWindTime * 7.0;
    vec2 across = vec2(-uWindDir.y, uWindDir.x);
    vec2 s = vec2(dot(q, uWindDir), dot(q, across));
    float g = windNoise(s * vec2(0.045, 0.018)) * 0.62 + windNoise(s * vec2(0.13, 0.07) + 7.3) * 0.38;
    return smoothstep(0.18, 0.86, g);
}
`;

/** Once a frame: the clock, where the light comes from, how hard it blows. */
export function updateWind(time, { sunDir = null, sunUp = 1, strength = 1 } = {}) {
    WIND.uWindTime.value = time;
    if (sunDir) WIND.uSunDir.value.copy(sunDir).normalize();
    WIND.uSunUp.value = sunUp;
    WIND.uWindStrength.value = strength;
}
