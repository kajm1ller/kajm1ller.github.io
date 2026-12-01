/**
 * js/game/dmtHyperspace.js
 *
 * What you see broken through on DMT: its own full-screen pass (DmtHyperspace.render gives a texture that
 * drugFx.js lays over the world), drawn small and fed back into itself, so everything leaves echoes of itself
 * that turn, shrink and change colour. Five stages (dmtSound.js DMT_STAGES), each melting into the next:
 *   0 the flower     rings of petals falling endlessly into the middle, an eye opening at its heart
 *   1 the tunnel     flying down a twisting shaft whose section keeps changing, its walls tiles of moving
 *                    glyphs and eyes that watch you pass
 *   2 the cathedral  ray-marched: a folding fractal hall that rebuilds itself round the way through it
 *   3 the entities   ray-marched: a ring of grinning harlequin things leaning in round you, three-eyed,
 *                    each holding out an object that won't keep its shape
 *   4 the eye        eyes inside the pupils of eyes, for ever
 * A ribbon of writing crosses all of it now and then.
 */
import * as THREE from 'three';
import { stageAt } from './dmtSound.js';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// (a program per stage: as one shader the driver ran every stage for every pixel, and took half a minute to compile)
const COMMON = /* glsl */`
uniform sampler2D tPrev, tA, tB;
uniform vec2 uRes;
uniform float uT, uMix, uHasPrev, uDt;
varying vec2 vUv;
#define TAU 6.28318530718
#define PI 3.14159265359

float hash11(float p) { return fract(sin(p * 127.1 + 1.3) * 43758.5453); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
mat2 rot(float a) { float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.03 + 7.1) * 0.3 + vnoise(p * 4.1 + 3.7) * 0.15; }
vec3 acid(float t) { return 0.5 + 0.5 * cos(TAU * (t + vec3(0.0, 0.33, 0.67))); }
vec3 hot(float t) { return 0.5 + 0.5 * cos(TAU * (t * vec3(1.0, 0.8, 0.6) + vec3(0.85, 0.1, 0.35))); }
vec3 hueRot(vec3 c, float a) {
    const vec3 k = vec3(0.57735);
    float ca = cos(a);
    return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float seg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    return length(pa - ba * clamp(dot(pa, ba) / (dot(ba, ba) + 1e-5), 0.0, 1.0));
}

// ---- the writing: four strokes between the nodes of a 3 x 3 grid, each glyph turning into its next ----
vec2 gnode(float h) { float k = floor(h * 8.999); return vec2(mod(k, 3.0), floor(k / 3.0)) * 0.3 - 0.3; }
float glyph(vec2 f, float id, float t) {
    float ph = t * 0.7 + id * 7.3, k = floor(ph), fr = smoothstep(0.55, 1.0, fract(ph)), d = 1.0;
    for (int i = 0; i < 4; i++) {
        float s = id * 3.7 + float(i) * 1.7;
        vec2 a = mix(gnode(hash11(s + k * 0.31)), gnode(hash11(s + (k + 1.0) * 0.31)), fr);
        vec2 b = mix(gnode(hash11(s + k * 0.57 + 3.0)), gnode(hash11(s + (k + 1.0) * 0.57 + 3.0)), fr);
        d = min(d, seg(f, a, b));
    }
    return d;
}

// ---- an eye: p across the opening (-1..1), where it looks, how far open; colour and how much of it there is ----
vec4 eyeAt(vec2 p, vec2 look, float open, float hue, float t) {
    float lid = (1.0 - p.x * p.x) * 0.62 * open;
    float m = smoothstep(0.0, 0.05, lid - abs(p.y)) * step(abs(p.x), 1.0);
    vec2 q = p - look * 0.28;
    float r = length(q), a = atan(q.y, q.x);
    vec3 col = vec3(0.95, 0.92, 0.84) * (1.0 - 0.45 * smoothstep(0.3, 1.0, length(p)));
    col = mix(col, vec3(0.85, 0.05, 0.2), 0.4 * smoothstep(0.75, 0.95, abs(sin(a * 7.0 + r * 5.0 + hue * 9.0))) * smoothstep(0.45, 0.9, r));
    float fib = 0.5 + 0.5 * sin(a * 38.0 + sin(r * 34.0 - t * 2.0) * 1.6);
    vec3 ic = acid(hue + r * 1.5 - t * 0.17) * (0.4 + 0.8 * fib) * (0.55 + 0.6 * smoothstep(0.5, 0.2, r));
    col = mix(col, ic, smoothstep(0.5, 0.46, r));
    col = mix(col, vec3(0.02, 0.0, 0.03), smoothstep(0.5, 0.47, r) * smoothstep(0.42, 0.5, r));
    float pw = 0.06 + 0.13 * (0.5 + 0.5 * sin(t * 1.3 + hue * 20.0));
    col = mix(col, vec3(0.0), smoothstep(0.02, 0.0, length(vec2(q.x * 0.24 / pw, q.y)) - 0.24));
    col += smoothstep(0.08, 0.0, length(q - vec2(-0.14, 0.17)));
    col *= 0.45 + 0.55 * smoothstep(0.0, 0.22, lid - abs(p.y));
    return vec4(col, m);
}

`;
const STAGES = /* glsl */`
#if STAGE == 0
// ================= 0: the flower =================
vec3 flower(vec2 c, float t) {
    float r = length(c) + 1e-4, a = atan(c.y, c.x), lr = log(r);
    a += 0.35 * sin(lr * 2.5 - t * 0.9);
    vec3 col = vec3(0.01, 0.0, 0.03);
    for (int i = 0; i < 5; i++) {
        float fi = float(i), n = 5.0 + fi * 3.0;
        float z = lr * (1.6 + 0.2 * fi) - t * (0.45 + 0.13 * fi) + fi * 0.37;
        float id = floor(z), v = fract(z);
        float ang = a * n / TAU + id * 0.5 + t * 0.06 * (mod(fi, 2.0) * 2.0 - 1.0);
        float u = abs(fract(ang) - 0.5) * 2.0;
        float edge = sqrt(max(0.0, 1.0 - u * u)) * 0.96 - v;          // inside a petal where > 0
        float hue = id * 0.137 + fi * 0.21 + t * 0.08;
        vec3 pc = acid(hue + 0.25 * v) * (0.25 + 0.9 * v);
        pc *= 0.6 + 0.4 * smoothstep(0.6, 1.0, abs(sin(u * 9.0 / (v + 0.35))));          // veins
        pc += hot(hue * 2.0 + t * 0.3) * 1.6 * exp(-abs(edge) * 26.0);                    // a lit rim
        col = mix(col, pc, smoothstep(0.0, 0.03, edge) * (0.55 + 0.45 * fi / 4.0));
        col += acid(hue + 0.5) * 0.35 * exp(-abs(edge) * 9.0) * step(edge, 0.0);
    }
    // the heart: light, then an eye opening in it
    float open = smoothstep(2.0, 7.0, t) * (0.8 + 0.2 * sin(t * 0.8));
    vec4 e = eyeAt(c * 2.6, 0.4 * vec2(sin(t * 0.7), cos(t * 0.9)), open, t * 0.05, t);
    col += hot(t * 0.2) * 0.9 * exp(-r * 7.0);
    col = mix(col, e.rgb * 1.3, e.a);
    return col * (0.85 + 0.25 * sin(lr * 6.0 - t * 5.0));
}

#endif
#if STAGE == 1
// ================= 1: the tunnel =================
vec3 tunnel(vec2 c, float t) {
    c = rot(0.5 * sin(t * 0.31) + t * 0.07) * c;
    vec2 q = c - 0.2 * vec2(sin(t * 0.71), cos(t * 0.53));
    float a = atan(q.y, q.x);
    // its section: round, then three- to six-sided, never for long
    float n = 3.0 + floor(mod(t * 0.13, 4.0)), sg = TAU / n;
    float poly = cos(PI / n) / cos(mod(a + t * 0.25, sg) - PI / n);
    float pk = smoothstep(0.15, 0.4, abs(fract(t * 0.13) - 0.5)) ;
    float rr = length(q) / mix(1.0, poly, 0.75 * (1.0 - pk));
    float z = 0.33 / (rr + 0.003), zz = z + t * 0.7;
    const float AROUND = 16.0;
    vec2 w = vec2(a / TAU * AROUND + z * 1.2 * sin(t * 0.23), zz * 5.0);
    vec2 id = floor(w), f = fract(w) - 0.5;
    id.x = mod(id.x, AROUND);
    float h = hash21(id), hue = h + zz * 0.03 + t * 0.07;
    // each tile a raised plate: bevelled, lit from the far end
    float bev = smoothstep(0.5, 0.36, max(abs(f.x), abs(f.y)));
    vec3 col = acid(hue) * (0.1 + 0.3 * bev) + hot(hue + 0.4) * 0.9 * exp(-abs(max(abs(f.x), abs(f.y)) - 0.43) * 30.0);
    if (h < 0.3) {
        // an eye that follows you, blinking
        float blink = smoothstep(0.0, 0.12, abs(sin(t * 0.9 + h * 40.0)));
        vec4 e = eyeAt(f * 2.5, -1.4 * normalize(q + 1e-4) * rot(-a), blink, h * 3.0, t);
        col = mix(col, e.rgb * 1.2, e.a);
    } else if (h < 0.75) {
        float g = glyph(f, h * 91.0, t);
        col += acid(hue + 0.5) * 2.2 * smoothstep(0.045, 0.01, g) + hot(hue) * 0.5 * exp(-g * 14.0);
    } else {
        float d = abs(f.x) + abs(f.y);
        col += acid(hue + d * 2.0 - t * 0.6) * smoothstep(0.12, 0.0, abs(fract(d * 5.0 - t * 1.5) - 0.5) - 0.2) * step(d, 0.48);
    }
    // ribs rushing past, waves of colour travelling down it
    col += hot(zz * 0.07 + t * 0.2) * 1.8 * exp(-abs(fract(zz * 0.8) - 0.5) * 40.0);
    col *= 0.7 + 0.5 * sin(z * 4.0 - t * 7.0);
    // the far end: something bright, and watching
    float far = smoothstep(0.16, 0.0, rr);
    col = mix(col * min(1.0, rr * 4.0 + 0.1), hot(t * 0.3) * 2.2 + 1.5 * exp(-rr * 40.0), far);
    return col;
}

#endif
#if STAGE == 2
// ================= 2: the cathedral =================
float kifs(vec3 p, float t, out vec3 trap) {
    float tube = length(p.xy) - 0.42 - 0.12 * sin(p.z * 0.9 + t * 0.4);
    p.z = mod(p.z, 5.0) - 2.5;
    float s = 1.0;
    trap = vec3(1e3);
    float a1 = 0.55 + 0.25 * sin(t * 0.13), a2 = 0.9 + 0.3 * sin(t * 0.09 + 1.0);
    for (int i = 0; i < 6; i++) {
        p = abs(p) - vec3(0.95, 1.15, 0.75);
        p.xy *= rot(a1);
        p.xz *= rot(a2);
        p *= 1.55; s *= 1.55;
        trap = min(trap, abs(p));
    }
    float d = (length(max(abs(p) - vec3(0.55, 0.9, 0.55), 0.0)) - 0.08) / s;
    return max(d, -tube);
}
vec3 cathedral(vec2 c, float t) {
    vec3 ro = vec3(0.0, 0.0, t * 0.75);
    vec3 rd = normalize(vec3(c, 0.75));
    rd.xy *= rot(t * 0.13);
    rd.xz *= rot(0.35 * sin(t * 0.19));
    rd.yz *= rot(0.25 * sin(t * 0.23 + 1.0));
    float d = 0.0, glow = 0.0, hit = 0.0;
    vec3 trap = vec3(0.0), tr;
    for (int i = 0; i < 64; i++) {
        float h = kifs(ro + rd * d, t, tr);
        glow += exp(-h * 14.0) * 0.007;
        if (h < 0.0015 * (1.0 + d)) { hit = 1.0; trap = tr; break; }
        d += h * 0.85;
        if (d > 14.0) break;
    }
    vec3 col = vec3(0.0);
    if (hit > 0.5) {
        vec3 p = ro + rd * d;
        vec2 e = vec2(0.003, 0.0);
        vec3 nn = normalize(vec3(kifs(p + e.xyy, t, tr) - kifs(p - e.xyy, t, tr), kifs(p + e.yxy, t, tr) - kifs(p - e.yxy, t, tr),
            kifs(p + e.yyx, t, tr) - kifs(p - e.yyx, t, tr)));
        float hue = trap.x * 0.5 + trap.y * 0.3 + p.z * 0.04 + t * 0.06;
        vec3 base = mix(acid(hue), hot(trap.z * 1.3 + t * 0.1), smoothstep(0.1, 0.6, trap.y));
        float dif = max(dot(nn, normalize(vec3(0.4, 0.7, -0.5))), 0.0), rim = pow(1.0 - max(dot(nn, -rd), 0.0), 3.0);
        col = base * (0.06 + 0.8 * dif) + acid(hue + 0.5) * rim * 0.7;
        // seams of light, pulsing down the hall
        col += hot(hue) * 1.4 * smoothstep(0.035, 0.0, min(trap.x, trap.z)) * (0.6 + 0.4 * sin(p.z * 3.0 - t * 5.0));
    }
    col = mix(col, vec3(0.0), smoothstep(5.0, 14.0, d));
    col += hot(t * 0.11 + d * 0.05) * glow * (0.8 + 0.4 * sin(t * 3.1));
    return col;
}

#endif
#if STAGE == 3
// ================= 3: the entities =================
float objectD(vec3 p, float t) {
    p.xy *= rot(t * 1.1); p.xz *= rot(t * 0.7);
    float k = 0.5 + 0.5 * sin(t * 0.9);
    float oct = (abs(p.x) + abs(p.y) + abs(p.z) - 0.2) * 0.577;
    float tor = length(vec2(length(p.xz) - 0.15, p.y)) - 0.05;
    float cube = length(max(abs(p) - 0.11, 0.0)) - 0.02;
    return mix(mix(oct, tor, smoothstep(0.0, 0.5, k)), cube, smoothstep(0.5, 1.0, k));
}
// x: distance, y: what (1 body, 2 head, 3 the object, 4 floor / ceiling), z: which one
vec3 beings(vec3 p, float t, out vec3 hl) {
    const float N = 7.0;
    float sg = TAU / N, an = atan(p.z, p.x), id = floor(an / sg + 0.5);
    vec3 q = p;
    q.xz *= rot(-id * sg);                                   // this one stands on +x, facing -x (you)
    float lean = 0.5 + 0.5 * sin(t * 0.6 + id * 2.4);
    q -= vec3(3.3 - 1.0 * lean, 0.12 * sin(t * 1.7 + id), 0.0);
    q.xy *= rot(0.35 * lean);                               // bowing in
    q += 0.03 * sin(q.yzx * 9.0 + t * 2.3 + id);            // never quite solid
    vec3 hp = q - vec3(0.0, 0.55, 0.0);
    hl = hp / 0.48;
    float head = length(hp) - 0.48;
    float body = length((q + vec3(0.0, 0.55, 0.0)) / vec3(0.42, 0.85, 0.42)) * 0.42 - 0.42;
    // arms: a chain of beads out to each hand, the hands juggling
    float arms = 1e3;
    for (int i = 0; i < 2; i++) {
        float sd = float(i) * 2.0 - 1.0;
        vec3 hand = vec3(-0.75, 0.05 + 0.25 * sin(t * 2.1 + id + sd), sd * (0.42 + 0.12 * cos(t * 1.9 + id)));
        vec3 sh = vec3(0.0, -0.05, sd * 0.35);
        vec3 pa = q - sh, ba = hand - sh;
        arms = min(arms, length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - 0.07);
        arms = min(arms, length(q - hand) - 0.13);
    }
    // a three-horned cap, bells swinging
    float cap = 1e3;
    for (int i = 0; i < 3; i++) {
        float k = float(i) - 1.0;
        vec3 tip = vec3(0.1 + 0.1 * sin(t * 1.3 + k + id), 1.25 - 0.12 * abs(k), k * 0.5 + 0.1 * sin(t * 1.7 + k * 2.0));
        vec3 pa = hp - vec3(0.0, 0.3, k * 0.15), ba = tip - vec3(0.0, 0.85, k * 0.15);
        float hh = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
        cap = min(cap, length(pa - ba * hh) - mix(0.2, 0.03, hh));
        cap = min(cap, length(q - tip) - 0.09);
    }
    float bd = smin(smin(body, arms, 0.12), cap, 0.1);
    vec3 res = vec3(smin(bd, head, 0.08), head < bd ? 2.0 : 1.0, id);
    float ob = objectD(q - vec3(-0.95, 0.1, 0.0), t + id * 1.3);
    if (ob < res.x) res = vec3(ob, 3.0, id);
    float fl = 1.7 - abs(p.y) + 0.05 * sin(p.x * 3.0 + t) * sin(p.z * 3.0 - t);
    if (fl < res.x) res = vec3(fl, 4.0, 0.0);
    return res;
}
vec3 entities(vec2 c, float t) {
    vec3 ro = vec3(0.0, 0.1 * sin(t * 0.5), 0.0);
    vec3 rd = normalize(vec3(c, 0.62));
    rd.yz *= rot(0.18 * sin(t * 0.37));
    rd.xz *= rot(t * 0.21 + 0.5 * sin(t * 0.13));
    float d = 0.05, glow = 0.0;
    vec3 m = vec3(0.0), hl, tmp;
    bool hit = false;
    for (int i = 0; i < 56; i++) {
        m = beings(ro + rd * d, t, hl);
        if (m.y > 2.5 && m.y < 3.5) glow += exp(-m.x * 22.0) * 0.02;
        if (m.x < 0.002 * (1.0 + d)) { hit = true; break; }
        d += m.x * 0.8;
        if (d > 9.0) break;
    }
    vec3 col = vec3(0.0);
    if (hit) {
        vec3 p = ro + rd * d;
        vec2 e = vec2(0.004, 0.0);
        vec3 nn = normalize(vec3(beings(p + e.xyy, t, tmp).x - beings(p - e.xyy, t, tmp).x, beings(p + e.yxy, t, tmp).x - beings(p - e.yxy, t, tmp).x,
            beings(p + e.yyx, t, tmp).x - beings(p - e.yyx, t, tmp).x));
        float dif = 0.12 + 0.7 * max(dot(nn, normalize(vec3(0.3, 0.8, -0.2) - rd)), 0.0), rim = pow(1.0 - max(dot(nn, -rd), 0.0), 2.5);
        float hue = m.z * 0.143 + t * 0.05;
        if (m.y < 1.5) {
            // harlequin: diamonds of two colours that keep swapping, edged in light
            vec2 dm = vec2(atan(nn.z, nn.x) * 3.0, p.y * 4.0 + t * 0.3);
            vec2 di = floor(vec2(dm.x + dm.y, dm.x - dm.y)), df = abs(fract(vec2(dm.x + dm.y, dm.x - dm.y)) - 0.5);
            float chk = mod(di.x + di.y + floor(t * 1.5 + m.z), 2.0);
            col = mix(acid(hue), acid(hue + 0.45), chk) * dif + hot(hue) * 2.0 * smoothstep(0.44, 0.5, max(df.x, df.y));
        } else if (m.y < 2.5) {
            // a face: two eyes and a third, and far too wide a grin
            vec3 skin = mix(hot(hue + 0.2), acid(hue + 0.7), 0.5 + 0.5 * sin(hl.y * 14.0 + t * 2.0)) * dif;
            col = skin;
            if (hl.x < 0.1) {
                vec2 fc = vec2(hl.z, hl.y);
                vec2 look = 0.6 * vec2(sin(t * 0.9 + m.z), cos(t * 1.1 + m.z * 2.0));
                float blink = smoothstep(0.0, 0.1, abs(sin(t * 0.7 + m.z * 3.0)));
                for (int i = 0; i < 3; i++) {
                    vec2 at = i == 0 ? vec2(-0.36, 0.12) : (i == 1 ? vec2(0.36, 0.12) : vec2(0.0, 0.58));
                    float sz = i == 2 ? 0.2 : 0.3;
                    vec2 ep = (fc - at) / sz;
                    if (i == 2) ep = ep.yx;
                    vec4 ey = eyeAt(ep, look, i == 2 ? 1.0 : blink, hue + float(i) * 0.3, t);
                    col = mix(col, ey.rgb * 1.3, ey.a);
                }
                float grin = fc.y + 0.38 - 0.55 * fc.x * fc.x * (0.7 + 0.3 * sin(t * 1.3 + m.z));
                float mouth = smoothstep(0.09, 0.05, abs(grin)) * step(abs(fc.x), 0.72);
                vec3 teeth = vec3(1.0, 0.97, 0.85) * step(0.25, fract(fc.x * 9.0)) * smoothstep(0.08, 0.02, abs(grin));
                col = mix(col, max(teeth, vec3(0.05, 0.0, 0.02)), mouth);
            }
        } else if (m.y < 3.5) {
            col = hot(hue * 3.0 + t * 0.6 + dot(nn, vec3(1.0)) * 0.3) * (0.5 + 1.2 * rim);
        } else {
            // floor and ceiling: a board of glyphs sliding under itself
            vec2 w = p.xz * 1.6 + vec2(t * 0.3, 0.0) * sign(p.y);
            vec2 f = fract(w) - 0.5;
            float g = glyph(f, hash21(floor(w)) * 77.0, t);
            float ph = hash21(floor(w)) + t * 0.1 + length(p.xz) * 0.1;
            col = acid(ph) * 0.12 + acid(ph + 0.5) * 1.8 * smoothstep(0.05, 0.012, g) + hot(ph) * exp(-abs(max(abs(f.x), abs(f.y)) - 0.47) * 40.0);
            col *= 1.0 / (1.0 + 0.05 * dot(p.xz, p.xz));
        }
        col += acid(hue + 0.5) * rim * 0.9 * step(m.y, 2.5);
    }
    col = mix(col, hot(t * 0.07 + rd.y) * 0.25, smoothstep(4.0, 9.0, d));
    return col + hot(t * 0.4) * glow;
}

#endif
#if STAGE == 4
// ================= 4: the eye =================
vec3 greatEye(vec2 c, float t) {
    const float K = 4.0;                           // each eye's pupil holds one this many times smaller
    float fr = fract(t * 0.16), lvl = floor(t * 0.16), zoom = pow(K, fr);
    // the flesh it's all set in: wet, veined
    float fl = fbm(c * 5.0 + t * 0.2);
    vec3 col = hot(fl * 0.6 + t * 0.05) * (0.08 + 0.3 * fl);
    col += vec3(1.0, 0.05, 0.3) * smoothstep(0.03, 0.0, abs(fbm(c * 9.0 - t * 0.1) - 0.5)) * 0.7;
    // falling into the outermost one's pupil: by the time it's passed, the next is where it was
    vec2 look = 0.35 * vec2(sin(t * 0.8 + lvl * 2.0), cos(t * 0.63 + lvl));
    vec2 p = rot(1.5708 * lvl + 0.2 * sin(t * 0.3)) * c * 1.15 / zoom + look * 0.28 * smoothstep(0.0, 1.0, fr);
    float seen = 0.0;
    for (int i = 0; i < 5; i++) {
        float n = lvl + float(i);
        vec4 e = eyeAt(p, look, 0.92 + 0.08 * sin(t * 2.0 + n), n * 0.19 + t * 0.03, t);
        // (its own pupil is where the next one is: leave that open)
        float hole = smoothstep(0.25, 0.21, length(p - look * 0.28));
        float mk = e.a * (1.0 - hole) * (1.0 - seen) * (i == 0 ? 1.0 - smoothstep(0.55, 1.0, fr) : 1.0);
        col = mix(col, e.rgb, mk);
        seen = max(seen, mk);
        col *= 1.0 - 0.5 * hole * (1.0 - seen);            // darker, deeper in
        p = rot(1.5708) * (p - look * 0.28) * K;
        look = 0.35 * vec2(sin(t * 0.8 + (n + 1.0) * 2.0), cos(t * 0.63 + n + 1.0));
    }
    return col * (0.9 + 0.2 * sin(length(c) * 30.0 - t * 6.0));
}

#endif
void main() {
    float aspect = uRes.x / uRes.y, t = uT;
    vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
    // it all melts a little, and lurches
    c += 0.012 * vec2(fbm(c * 3.0 + t * 0.4), fbm(c * 3.0 + 5.0 - t * 0.33)) - 0.006;
    c *= 1.0 - 0.1 * pow(max(0.0, sin(t * 0.41)), 10.0);
#if STAGE == 0
    vec3 col = flower(c, t);
#elif STAGE == 1
    vec3 col = tunnel(c, t);
#elif STAGE == 2
    vec3 col = cathedral(c, t);
#elif STAGE == 3
    vec3 col = entities(c, t);
#else
    vec3 col = greatEye(c, t);
#endif
    gl_FragColor = vec4(min(col, 8.0), 1.0);
}`;
// The stages put together: one eaten by the next, the writing, the colours, the echoes
const COMPOSE = /* glsl */`
void main() {
    float aspect = uRes.x / uRes.y, t = uT;
    vec2 c = (vUv - 0.5) * vec2(aspect, 1.0);
    vec3 col = texture2D(tA, vUv).rgb;
    if (uMix > 0.001) {
        // one place eaten by the next, along a burning edge
        float n = fbm(c * 2.5 + t * 0.2), w = smoothstep(n - 0.12, n + 0.12, uMix * 1.5 - 0.25);
        col = mix(col, texture2D(tB, vUv).rgb, w) + hot(t * 0.5 + n) * 3.0 * w * (1.0 - w);
    }
    // the writing: a ribbon of it crossing, now and then
    float rb = smoothstep(0.75, 1.0, sin(t * 0.23 + 1.0));
    if (rb > 0.001) {
        vec2 w = rot(0.5 * sin(t * 0.17)) * c;
        w.y += 0.22 * sin(w.x * 3.0 + t * 0.9);
        vec2 g = vec2(w.x * 9.0 + t * 2.2, w.y * 9.0);
        float d = glyph(fract(g) - 0.5, hash11(floor(g.x)) * 53.0 + floor(g.y), t * 1.6);
        col += acid(g.x * 0.05 + t * 0.2) * 2.6 * smoothstep(0.06, 0.015, d) * step(abs(w.y), 0.055) * rb;
    }
    col = max(hueRot(col, 0.5 * sin(t * 0.17)), 0.0);
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = max(mix(vec3(l), col, 1.5), 0.0);
    col = pow(min(col, 1.5), vec3(1.7)) * 0.8;                       // black between the colours
    col *= 0.9 + 0.1 * sin(t * 13.0) + 0.5 * pow(max(0.0, sin(t * 2.7)), 16.0);
    // echoes: the last frame, smaller, turned and further round the wheel, under this one (the same at any frame rate)
    if (uHasPrev > 0.5) {
        float k = uDt * 60.0;
        vec2 pc = rot(0.006 * k * sin(t * 0.5)) * ((vUv - 0.5) * vec2(aspect, 1.0)) * (1.0 + (0.022 + 0.012 * sin(t * 0.7)) * k);
        vec2 pu = pc / vec2(aspect, 1.0) + 0.5;
        vec3 prev = texture2D(tPrev, pu).rgb * step(abs(pu.x - 0.5), 0.5) * step(abs(pu.y - 0.5), 0.5);
        col = max(col, max(hueRot(prev, 0.1 * k), 0.0) * pow(0.84 + 0.05 * sin(t * 0.9), k) - 0.006 * k);
    }
    gl_FragColor = vec4(min(col, 6.0), 1.0);
}`;

export class DmtHyperspace {
    /** @param {{ maxPixels?: number }} [opts] it's drawn at most this big (ray marching: keep it small on phones) */
    constructor(opts = {}) {
        this.maxPixels = opts.maxPixels ?? 5e5;
        this.rt = [null, null];
        this.cur = 0;
        this.hasPrev = false;
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.uniforms = {
            tPrev: { value: null }, tA: { value: null }, tB: { value: null }, uRes: { value: new THREE.Vector2(1, 1) },
            uT: { value: 0 }, uMix: { value: 0 }, uHasPrev: { value: 0 }, uDt: { value: 1 / 60 }
        };
        const mat = (frag, STAGE) => new THREE.ShaderMaterial({
            vertexShader: VERT, fragmentShader: COMMON + frag, defines: { STAGE }, uniforms: this.uniforms,
            depthTest: false, depthWrite: false, toneMapped: false
        });
        this.stages = [0, 1, 2, 3, 4].map((i) => mat(STAGES, i));
        this.compose = mat(COMPOSE, 9);
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compose);
        this.quad.frustumCulled = false;
        this.scene = new THREE.Scene();
        this.scene.add(this.quad);
        this.stageRT = [null, null];
    }

    _ensure(w, h) {
        const k = Math.min(1, Math.sqrt(this.maxPixels / Math.max(1, w * h)));
        w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
        if (this.rt[0] && this.rt[0].width === w && this.rt[0].height === h) return;
        for (const r of [...this.rt, ...this.stageRT]) if (r) r.dispose();
        const make = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
        this.rt = [make(), make()];
        this.stageRT = [make(), make()];
        this.hasPrev = false;
    }

    /** Compiles the shaders off the page's thread (before the first hit). */
    async compileAsync(renderer, w, h) {
        this._ensure(w, h);
        for (const m of [...this.stages, this.compose]) {
            this.quad.material = m;
            const prev = renderer.getRenderTarget();
            renderer.setRenderTarget(this.rt[0]);
            let p;
            try { p = renderer.compileAsync(this.scene, this.camera); } finally { renderer.setRenderTarget(prev); }
            await p;
        }
    }

    /** Draws hyperspace `tt` seconds after the burst (for a w x h picture) and returns it as a texture. */
    render(renderer, tt, w, h) {
        this._ensure(w, h);
        const out = this.rt[this.cur], prev = this.rt[1 - this.cur], u = this.uniforms, st = stageAt(tt);
        u.uRes.value.set(out.width, out.height);
        u.uDt.value = Math.max(0, Math.min(0.1, tt - (this._t ?? tt - 1 / 60)));
        this._t = tt;
        u.uT.value = tt;
        u.uMix.value = st.mix;
        u.uHasPrev.value = this.hasPrev ? 1 : 0;
        const target = renderer.getRenderTarget();
        const pass = (material, to) => {
            this.quad.material = material;
            renderer.setRenderTarget(to);
            renderer.render(this.scene, this.camera);
        };
        u.tPrev.value = u.tA.value = u.tB.value = null;
        pass(this.stages[st.a], this.stageRT[0]);
        if (st.mix > 0) pass(this.stages[st.b], this.stageRT[1]);
        u.tPrev.value = prev.texture;
        u.tA.value = this.stageRT[0].texture;
        u.tB.value = this.stageRT[1].texture;
        pass(this.compose, out);
        renderer.setRenderTarget(target);
        this.cur = 1 - this.cur;
        this.hasPrev = true;
        return out.texture;
    }

    /** Out of it: the next trip starts without this one's echoes. */
    reset() { this.hasPrev = false; }

    dispose() {
        for (const r of [...this.rt, ...this.stageRT]) if (r) r.dispose();
        for (const m of [...this.stages, this.compose]) m.dispose();
    }
}
