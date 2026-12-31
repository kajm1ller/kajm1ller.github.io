/**
 * js/game/carDeform.js
 *
 * Crumpling a car's body. The models (carModels.js) are a few big flat panels, so pushing their corners in only ever gave
 * spikes: the first time a car's hurt each outside part is swapped for a finer copy (cut once per model, `fineOf`), and
 * then folded in:
 *   crush   what hit it is a plane that moves in by `depth`: the metal behind it is squeezed into the crumple zone (the
 *           nose, the boot, a door's thickness), folds up on itself, the bonnet tents, and the cabin holds. As wide as
 *           what was hit: a wall the whole nose, a pole a slot.
 *   dent    a round one (a fist, a falling pole)
 * It happens over a tenth of a second (`DeformSet.step`), as it does. Small parts near the hit (bumpers, mirrors, grilles,
 * plates) come off (`onPart`), wheels get shoved back and knocked crooked, and the paint is scraped to the metal
 * (`wearMaterial`: a vertex attribute `aCrush` and a patch of the standard shader).
 *
 * The car's own frame: x right, y up from the ground, the nose at -z.
 */
import * as THREE from 'three';
import { cabinShape } from './carModels.js';

export const DEFORM = Object.freeze({ EDGE: 0.2, TRIM_EDGE: 0.3, TIME: 0.11, MAX: 0.95 });

// what's cut finer and folded: the outside
const OUTSIDE = /^(sedan_body|car_|cabin_roof|driver_door_|passenger_door_|headlight_|taillight_|license_plate_)/;
const GLASS = /glass|windshield/i;
const SKIP = /wheel|vehicle_driver_npc|crash_airbag/i;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------------------------- noise -----
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
/** Smooth noise, -1..1, a function of where you are (points shared by two panels move together: nothing tears). */
export function noise3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let fx = x - xi, fy = y - yi, fz = z - zi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    let v = 0;
    for (let c = 0; c < 8; c++) {
        const i = c & 1, j = (c >> 1) & 1, k = c >> 2;
        v += hash(xi + i, yi + j, zi + k) * (i ? fx : 1 - fx) * (j ? fy : 1 - fy) * (k ? fz : 1 - fz);
    }
    return v * 2 - 1;
}

/** A zigzag, -1..1, once every 1: a crease at each turn. */
const crease = (t) => Math.abs((t - Math.floor(t)) * 2 - 1) * 2 - 1;

// ---------------------------------------------------------------------------------------------- finer panels -----
const _fine = new WeakMap();
const _v = new THREE.Vector3();
/**
 * A finer copy of a part's geometry: no edge longer than `edge`. An edge is cut by its own two ends alone, so two triangles
 * sharing one always cut it in the same place. Also: which corners are the same corner (`weld`, for smooth folds) and which
 * triangles hang together (`comp`: a merged part is really a bumper, a grille, two mirrors...).
 */
export function fineOf(geometry, edge = DEFORM.EDGE) {
    let f = _fine.get(geometry);
    if (f) return f;
    const src = geometry.index ? geometry.toNonIndexed() : geometry;
    const P = src.attributes.position, N = src.attributes.normal, U = src.attributes.uv;
    const pos = [], nor = [], uv = [], e2 = edge * edge;
    const vert = (i) => [P.getX(i), P.getY(i), P.getZ(i), N ? N.getX(i) : 0, N ? N.getY(i) : 1, N ? N.getZ(i) : 0, U ? U.getX(i) : 0, U ? U.getY(i) : 0];
    const long = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 > e2;
    const mid = (a, b) => { const o = new Array(8); for (let k = 0; k < 8; k++) o[k] = (a[k] + b[k]) / 2; return o; };
    const put = (v) => { pos.push(v[0], v[1], v[2]); const l = Math.hypot(v[3], v[4], v[5]) || 1; nor.push(v[3] / l, v[4] / l, v[5] / l); uv.push(v[6], v[7]); };
    const cut = (a, b, c, depth) => {
        const deep = depth >= 9, ab = !deep && long(a, b), bc = !deep && long(b, c), ca = !deep && long(c, a);
        const n = ab + bc + ca, d = depth + 1;
        if (!n) { put(a); put(b); put(c); return; }
        if (n === 3) {
            const x = mid(a, b), y = mid(b, c), z = mid(c, a);
            cut(a, x, z, d); cut(x, b, y, d); cut(z, y, c, d); cut(x, y, z, d);
        } else if (n === 1) {
            if (bc) { cut(b, c, a, depth); return; }              // (turned so the cut edge is the first)
            if (ca) { cut(c, a, b, depth); return; }
            const x = mid(a, b);
            cut(a, x, c, d); cut(x, b, c, d);
        } else {
            if (!ab) { cut(b, c, a, depth); return; }             // (and the whole one the third)
            if (!bc) { cut(c, a, b, depth); return; }
            const x = mid(a, b), y = mid(b, c);
            cut(x, b, y, d); cut(a, x, y, d); cut(a, y, c, d);
        }
    };
    for (let i = 0; i + 2 < P.count; i += 3) cut(vert(i), vert(i + 1), vert(i + 2), 0);

    const n = pos.length / 3;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aCrush', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
    // the same place = the same corner; the same place on the same face = shaded as one
    const weld = new Int32Array(n), at = new Int32Array(n), byPlace = new Map(), byFace = new Map();
    for (let i = 0; i < n; i++) {
        const k = i * 3, p = `${Math.round(pos[k] * 2000)},${Math.round(pos[k + 1] * 2000)},${Math.round(pos[k + 2] * 2000)}`;
        const q = p + `|${Math.round(nor[k] * 12)},${Math.round(nor[k + 1] * 12)},${Math.round(nor[k + 2] * 12)}`;
        if (!byPlace.has(p)) byPlace.set(p, byPlace.size);
        if (!byFace.has(q)) byFace.set(q, byFace.size);
        at[i] = byPlace.get(p); weld[i] = byFace.get(q);
    }
    // pieces: corners joined by triangles
    const up = new Int32Array(byPlace.size).map((_, i) => i);
    const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let i = 0; i < n; i += 3) { const a = root(at[i]); up[root(at[i + 1])] = a; up[root(at[i + 2])] = a; }
    const ids = new Map(), comps = [], comp = new Int32Array(n);
    for (let i = 0; i < n; i++) {
        const r = root(at[i]);
        if (!ids.has(r)) { ids.set(r, comps.length); comps.push({ box: new THREE.Box3(), n: 0 }); }
        const c = comps[(comp[i] = ids.get(r))];
        c.n++;
        c.box.expandByPoint(_v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    }
    geo.computeBoundingSphere();
    f = { geometry: geo, weld, welds: byFace.size, at, places: byPlace.size, comp, comps, n };
    _fine.set(geometry, f);
    return f;
}

/** A copy of the finer part for one car to bend (its own positions, normals and scrapes; the uvs shared). */
function copyOf(f) {
    const g = new THREE.BufferGeometry(), s = f.geometry.attributes;
    g.setAttribute('position', new THREE.BufferAttribute(s.position.array.slice(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(s.normal.array.slice(), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(s.uv.array, 2));
    g.setAttribute('aCrush', new THREE.BufferAttribute(s.aCrush.array.slice(), 1));
    g.boundingSphere = f.geometry.boundingSphere.clone();
    return g;
}

let _sum = new Float32Array(0), _face = new Float32Array(0);
/** Normals after a fold: smooth across a panel, but part each face's own, so creases look creased and not like cloth. */
export function foldNormals(geo, weld, welds) {
    const P = geo.attributes.position.array, N = geo.attributes.normal.array, n = P.length / 3;
    if (_sum.length < welds * 3) _sum = new Float32Array(welds * 3); else _sum.fill(0, 0, welds * 3);
    if (_face.length < n * 3) _face = new Float32Array(n * 3);
    const face = _face;
    for (let i = 0; i < n; i += 3) {
        const a = i * 3, b = a + 3, c = a + 6;
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1;
        for (let j = 0; j < 3; j++) {
            const w = weld[i + j] * 3, q = (i + j) * 3;
            _sum[w] += x; _sum[w + 1] += y; _sum[w + 2] += z;
            face[q] = x / l; face[q + 1] = y / l; face[q + 2] = z / l;
        }
    }
    for (let i = 0; i < n; i++) {
        const w = weld[i] * 3, q = i * 3, l = Math.sqrt(_sum[w] ** 2 + _sum[w + 1] ** 2 + _sum[w + 2] ** 2) || 1;
        const x = _sum[w] / l * 0.35 + face[q] * 0.65, y = _sum[w + 1] / l * 0.35 + face[q + 1] * 0.65, z = _sum[w + 2] / l * 0.35 + face[q + 2] * 0.65;
        const m = Math.sqrt(x * x + y * y + z * z);
        if (m > 1e-6) { N[q] = x / m; N[q + 1] = y / m; N[q + 2] = z / m; }
    }
    geo.attributes.normal.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------- the fold -----
/**
 * What a hit does to the car's shape: a function of the place alone.
 * @param {object} h { x, y, z: where it was hit; dx, dy, dz: which way in (unit); depth; width: half-width of what hit it
 *   (m); radius: a round dent instead; seed }
 * @param {object} car { halfL, halfW, front, rear, belt, roof } (cabin's front and rear z, window line, roof)
 * @returns {(x, y, z, out) => number} writes the move into out.x/y/z, returns how crumpled that spot is (0..1)
 */
export function foldField(h, car) {
    const seed = h.seed || 0;
    if (h.radius) {
        const R = h.radius, D = h.depth;
        return (x, y, z, out) => {
            const ex = x - h.x, ey = (y - h.y) * 0.8, ez = z - h.z, d = Math.sqrt(ex * ex + ey * ey + ez * ez);
            if (d >= R) return 0;
            const k = (1 - d / R) ** 1.5;
            const n = noise3(x * 6 + seed, y * 6, z * 6) * 0.35 + 1, p = D * k * n;
            out.x = h.dx * p; out.y = h.dy * p; out.z = h.dz * p;
            return clamp(k * D / 0.16, 0, 1);
        };
    }
    const ends = Math.abs(h.dz), sides = Math.abs(h.dx);
    // the crumple zone: the nose or the boot, or a door and sill's worth from the side
    const nose = h.dz > 0 ? car.front + car.halfL + 0.25 : car.halfL - car.rear + 0.3;
    const room = clamp(nose, 0.55, 2.2) * ends + 0.8 * sides;
    const D = Math.min(h.depth, room * 0.72);
    const Z = Math.min(room, 0.4 + D * 2.4);
    const a0 = -(car.halfL * ends + car.halfW * sides);           // the first bit of the car the plane meets
    const W = h.width || 1.1;
    const px = -h.dz, pz = h.dx;                                 // across the push
    const c0 = h.x * px + h.z * pz;
    return (x, y, z, out) => {
        const a = x * h.dx + z * h.dz - a0;
        if (a >= Z) return 0;
        const n1 = noise3(x * 2.6 + seed, y * 2.6, z * 2.6 - seed);
        const r = Math.abs(x * px + z * pz - c0) + n1 * 0.12;
        const lat = 1 - smooth(W * 0.55, W * 1.25 + 0.12, r);
        if (lat <= 0) return 0;
        // the roof's above it, held up by the pillars; and the cabin's a cage
        const high = 1 - 0.75 * smooth(car.belt - 0.05, car.roof, y);
        const cage = smooth(car.front - 0.05, car.front + 0.35, z) * (1 - smooth(car.rear - 0.35, car.rear + 0.05, z));
        const k = lat * high * (1 - cage * (0.8 * ends + 0.25 * sides));
        const f = a < 0 ? 1 : 1 - a / Z;
        const push = (D * Math.pow(f, 1.2) + Math.max(0, -a) * 0.75) * k * (1 + n1 * 0.16);
        // squeezed, it has to go somewhere: folds across the push, out and in; the bonnet (or boot lid) goes up in a tent
        const sq = clamp(D * k * 1.7, 0, 1) * Math.min(1, f * 2.2);
        const t = a < 0 ? 0 : a / Z;
        const tent = Math.sin(Math.PI * Math.min(1, t * 1.15));
        const fold = crease(a * 2.5 + n1 * 0.95 + seed) * 0.062 + noise3(x * 5, y * 5 + seed, z * 5) * 0.03;   // (sharp-edged, as sheet metal goes)
        const topness = smooth(car.belt - 0.5, car.belt - 0.12, y), out1 = clamp(x / car.halfW, -1, 1);
        let mx = h.dx * push, my = 0, mz = h.dz * push;
        my += topness * ends * (tent * tent * D * 0.42 * k + fold * sq * 1.2) - (1 - topness) * 0.05 * sq * f;
        mx += out1 * Math.abs(out1) * ends * (fold * 1.1 + tent * 0.05) * sq;
        if (sides > 0.4) { mz += fold * sq * sides * 0.7; my += noise3(x * 5, y * 5, z * 5 + seed) * 0.05 * sq * sides; }
        const n2 = noise3(x * 9 - seed, y * 9, z * 9) * 0.012 * sq;
        out.x = mx + n2; out.y = my + n2; out.z = mz - n2;
        return clamp(sq * 0.6 + (a < 0.15 ? 0.4 * lat * Math.min(1, D * 6) : 0), 0, 1);
    };
}

// ---------------------------------------------------------------------------------------------- scraped paint -----
const WEAR_V = [
    ['#include <common>', '#include <common>\nattribute float aCrush;\nvarying float vCrush;\nvarying vec3 vCrashP;'],
    ['#include <begin_vertex>', '#include <begin_vertex>\nvCrush = aCrush;\nvCrashP = position;']
];
const WEAR_F = [
    ['#include <common>', `#include <common>
varying float vCrush;
varying vec3 vCrashP;
float crHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float crNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(crHash(i), crHash(i + vec3(1,0,0)), f.x), mix(crHash(i + vec3(0,1,0)), crHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(crHash(i + vec3(0,0,1)), crHash(i + vec3(1,0,1)), f.x), mix(crHash(i + vec3(0,1,1)), crHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`],
    ['#include <color_fragment>', `#include <color_fragment>
float crBare = 0.0, crGrime = 0.0;
if (vCrush > 0.01) {
    float streak = crNoise(vCrashP * vec3(5.0, 46.0, 9.0)), patchy = crNoise(vCrashP * 7.0) * 0.65 + crNoise(vCrashP * 21.0) * 0.35;
    float crW = vCrush * 0.5 + patchy * 0.3 + streak * 0.3;
    crBare = smoothstep(0.76, 0.86, crW);
    float primer = smoothstep(0.68, 0.76, crW) * (1.0 - crBare);
    crGrime = vCrush * smoothstep(0.35, 0.8, crNoise(vCrashP * 3.3 + 9.0)) * 0.55;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.155, 0.15), primer * 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.34, 0.35), crBare);
    diffuseColor.rgb *= 1.0 - crGrime * 0.6;
}`],
    ['#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.55, clamp(vCrush * 0.35 + crGrime, 0.0, 1.0));\nroughnessFactor = mix(roughnessFactor, 0.48, crBare);'],
    ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (vCrush > 0.02) {
    // small creases, finer than the panel's own folds
    vec3 cp = vCrashP * 8.0;
    float ch = abs(crNoise(cp) - 0.5) * 2.0 + abs(crNoise(cp * 2.3 + 4.0) - 0.5);
    vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
    vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
    float det = dot(dpx, r1);
    vec3 grad = sign(det) * (dFdx(ch) * r1 + dFdy(ch) * r2);
    float amp = 0.006 * smoothstep(0.05, 0.7, vCrush) / (1.0 + dot(vViewPosition, vViewPosition) * 0.0006);
    normal = normalize(abs(det) * normal - amp * grad);
}`]
];
const _wear = new WeakMap();
/** The same paint, scraped where `aCrush` says. (Clear-coated paint jobs keep their own shader: another one to compile.) */
export function wearMaterial(base) {
    if (!base || Array.isArray(base) || base.userData.crashWear || !base.isMeshStandardMaterial || base.isMeshPhysicalMaterial || base.transparent || base.map ||
        base.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return base;
    let m = _wear.get(base);
    if (m) return m;
    m = base.clone();
    m.side = THREE.DoubleSide;          // (torn edges show metal, not nothing)
    m.shadowSide = THREE.FrontSide;
    m.userData.crashWear = true;
    m.name = (base.name || 'paint') + '_worn';
    m.onBeforeCompile = (s) => {
        for (const [a, b] of WEAR_V) s.vertexShader = s.vertexShader.replace(a, b);
        for (const [a, b] of WEAR_F) s.fragmentShader = s.fragmentShader.replace(a, b);
    };
    m.customProgramCacheKey = () => 'kaj-crash-wear-2';
    _wear.set(base, m);
    return m;
}

let _crackMat = null;
/** A windscreen that's crazed over but still in its frame (laminated glass does that). */
export function crackedGlass() {
    if (_crackMat) return _crackMat;
    let map = null;
    if (typeof document !== 'undefined') {
        const S = 512, c = document.createElement('canvas');
        c.width = c.height = S;
        const g = c.getContext('2d');
        g.fillStyle = 'rgba(190,205,212,0.16)';
        g.fillRect(0, 0, S, S);
        let q = 7;
        const R = () => { q = (q * 16807) % 2147483647; return q / 2147483647; };
        const star = (cx, cy, reach, spokes) => {
            const A = [];
            for (let i = 0; i < spokes; i++) A.push((i + R() * 0.7) / spokes * Math.PI * 2);
            for (const a of A) {
                let x = cx, y = cy, b = a;
                g.beginPath(); g.moveTo(x, y);
                const len = reach * (0.45 + R() * 0.75);
                for (let d = 0; d < len; d += 14) { b += (R() - 0.5) * 0.28; x += Math.cos(b) * 14; y += Math.sin(b) * 14; g.lineTo(x, y); }
                g.lineWidth = 0.7 + R() * 1.1; g.strokeStyle = `rgba(245,250,252,${0.5 + R() * 0.4})`; g.stroke();
            }
            for (let r = 9; r < reach * 0.75; r *= 1.33 + R() * 0.15) {
                for (let i = 0; i < A.length; i++) {
                    if (R() < 0.22 + r / reach * 0.45) continue;
                    const a = A[i], b = A[(i + 1) % A.length] + (i === A.length - 1 ? Math.PI * 2 : 0), r2 = r * (0.92 + R() * 0.16);
                    g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(b) * r2, cy + Math.sin(b) * r2);
                    g.lineWidth = 0.6 + R() * 0.7; g.strokeStyle = `rgba(240,247,250,${0.35 + R() * 0.4})`; g.stroke();
                }
            }
            const w = g.createRadialGradient(cx, cy, 1, cx, cy, reach * 0.2);
            w.addColorStop(0, 'rgba(250,252,253,0.85)'); w.addColorStop(1, 'rgba(240,246,248,0)');
            g.fillStyle = w; g.fillRect(0, 0, S, S);
        };
        star(S * 0.36, S * 0.45, 330, 24);
        star(S * 0.78, S * 0.62, 190, 15);
        map = new THREE.CanvasTexture(c);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
    }
    _crackMat = new THREE.MeshStandardMaterial({ name: 'CrackedGlass', color: 0xffffff, map, roughness: 0.35, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    return _crackMat;
}

// ---------------------------------------------------------------------------------------------- on a car -----
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _rootInv = new THREE.Matrix4(), _p = new THREE.Vector3(), _out = { x: 0, y: 0, z: 0 };
const PANEL = /sedan_body|door_panel/;

function carFrame(v) {
    let shape = null;
    try { shape = v.model ? cabinShape(v.model) : null; } catch (e) { /* no cabin (a tank) */ }
    const halfL = (v.length || 4.5) / 2, halfW = (v.width || 1.9) / 2;
    return shape ? { halfL, halfW, front: shape.front, rear: shape.rear, belt: shape.belt, roof: shape.roof }
        : { halfL, halfW, front: -halfL * 0.35, rear: halfL * 0.55, belt: 0.95, roof: 1.45 };
}

export class DeformSet {
    constructor() {
        this.moving = [];          // parts still folding
        this.onPart = null;        // (v, { geometry, material, x, y, z (car frame), size }) a piece came off
    }

    /** Puts the finer copy (and paint that can be scraped) on a mesh, once. */
    _ready(o) {
        const u = o.userData;
        if (u.crashFine && o.geometry === u.crashFine.own) return u.crashFine;
        if (!u.crashOrig) u.crashOrig = o.geometry;
        const f = fineOf(u.crashOrig, PANEL.test(o.name) ? DEFORM.EDGE : DEFORM.TRIM_EDGE);
        const own = copyOf(f);
        o.geometry = own;
        u.crashFine = { f, own, gone: null, move: null };
        const worn = wearMaterial(o.material);
        if (worn !== o.material) {
            u.crashMat0 = o.material;
            if (u.paint0 !== undefined) u.paint0 = worn;      // (carStyle.js puts paint0 back on)
            o.material = worn;
        }
        return u.crashFine;
    }

    /**
     * Folds car `v` in.
     * @param {object} h foldField's hit, in the car's frame, plus `tear`: 0..1, how readily parts come off
     * @returns {number} the most any of it moved, m
     */
    apply(v, h) {
        const root = v.mesh;
        if (!root) return 0;
        const car = carFrame(v), field = foldField(h, car);
        root.updateMatrixWorld(true);
        _rootInv.copy(root.matrixWorld).invert();
        let most = 0;
        const list = [];
        root.traverse((o) => { if (o.isMesh) list.push(o); });
        for (const o of list) {
            if (!o.geometry || !o.geometry.attributes.position || o.isSkinnedMesh || o.isInstancedMesh) continue;
            const name = o.name || '';
            let skip = SKIP.test(name) || !!o.userData.isImpactDecal;
            for (let p = o; p && p !== root && !skip; p = p.parent) skip = !!p.userData.noDent || SKIP.test(p.name || '');
            if (skip) continue;
            _m.copy(_rootInv).multiply(o.matrixWorld);          // part -> car
            _inv.copy(_m).invert();
            if (GLASS.test(name) || (o.material && o.material.transparent)) {
                // a pane goes along with its frame in one piece
                _p.setFromMatrixPosition(_m);
                _out.x = _out.y = _out.z = 0;
                field(_p.x, _p.y, _p.z, _out);
                if (!o.userData.crashPos0) o.userData.crashPos0 = o.position.clone();
                o.position.x += _out.x * 0.6; o.position.y += _out.y * 0.3; o.position.z += _out.z * 0.6;
                continue;
            }
            if (OUTSIDE.test(name)) most = Math.max(most, this._foldPart(v, o, field, h, car));
            else if (o.geometry.attributes.position.count < 30000) this._foldInside(o, field);
        }
        if (!h.radius) this._wheels(v, field, h);
        return most;
    }

    _foldPart(v, o, field, h, car) {
        const S = this._ready(o), { f, own } = S;
        if (S.move) { own.attributes.position.array.set(S.move.to); S.move = null; }    // (still folding from the last one: done now)
        const P = own.attributes.position.array, C = own.attributes.aCrush.array, base = f.geometry.attributes.position.array;
        const to = new Float32Array(P);
        let any = 0;
        const torn = h.tear > 0 ? new Float32Array(f.comps.length) : null;
        // (each corner's in the list once for every triangle on it: worked out the first time, copied after)
        const first = new Int32Array(f.places);
        for (let i = 0; i < f.n; i++) {
            if (S.gone && S.gone[f.comp[i]]) continue;
            const k = i * 3, was = first[f.at[i]];
            if (was < 0) continue;                                // (nothing happens there)
            if (was) {
                const q = (was - 1) * 3;
                to[k] = to[q]; to[k + 1] = to[q + 1]; to[k + 2] = to[q + 2];
                C[i] = C[was - 1];
                continue;
            }
            first[f.at[i]] = -1;
            // (the fold is worked out from where the metal started, so the second crash doesn't run away with the first)
            _p.set(base[k], base[k + 1], base[k + 2]).applyMatrix4(_m);
            _out.x = _out.y = _out.z = 0;
            const worn = field(_p.x, _p.y, _p.z, _out);
            if (!worn && !_out.x && !_out.y && !_out.z) continue;
            first[f.at[i]] = i + 1;
            const x0 = _p.x, y0 = _p.y, z0 = _p.z;
            _p.set(P[k], P[k + 1], P[k + 2]).applyMatrix4(_m);
            let ex = _p.x + _out.x - x0, ey = _p.y + _out.y - y0, ez = _p.z + _out.z - z0;
            const far = Math.sqrt(ex * ex + ey * ey + ez * ez);
            if (far > DEFORM.MAX) { const q = DEFORM.MAX / far; ex *= q; ey *= q; ez *= q; }
            const moved = Math.sqrt(_out.x ** 2 + _out.y ** 2 + _out.z ** 2);
            if (moved > any) any = moved;
            _p.set(x0 + ex, Math.max(0.05, y0 + ey), z0 + ez).applyMatrix4(_inv);
            to[k] = _p.x; to[k + 1] = _p.y; to[k + 2] = _p.z;
            C[i] = Math.min(1, C[i] + worn);
            if (torn) { const c = f.comp[i]; if (moved > torn[c]) torn[c] = moved; }
        }
        if (any < 0.002) return 0;
        own.attributes.aCrush.needsUpdate = true;
        if (torn) this._tear(v, o, S, torn, h, car, to);
        S.move = { from: P.slice(), to, t: 0 };
        if (!this.moving.includes(S)) this.moving.push(S);
        return any;
    }

    /** Bits that hang on by a few clips: bumpers, the grille, mirrors, plates. */
    _tear(v, o, S, moved, h, car, to) {
        const { f } = S;
        if (!/^(car_|license_plate_|sedan_body)/.test(o.name)) return;
        for (let c = 0; c < f.comps.length; c++) {
            if (moved[c] < 0.09 || (S.gone && S.gone[c])) continue;
            const b = f.comps[c].box, sx = b.max.x - b.min.x, sy = b.max.y - b.min.y, sz = b.max.z - b.min.z;
            const big = Math.max(sx, sy, sz);
            if (big > 2.4 || sx * sy * sz > 0.16 || (o.name === 'sedan_body' && big > 0.35)) continue;
            // on the outside: at the nose or tail, or out past the doors (not a wheel well or the floor)
            const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2;
            _p.set(cx, cy, cz).applyMatrix4(_m);
            const x = _p.x, y = _p.y, z = _p.z;
            const end = car.halfL - Math.abs(z) < 0.32, wing = Math.max(Math.abs(b.min.x), Math.abs(b.max.x)) > car.halfW - 0.05 && sx < 0.5;
            if (!end && !wing) continue;
            if (Math.random() > h.tear * Math.min(1, moved[c] / 0.3) * (big > 1 ? 0.75 : 1)) continue;
            if (!S.gone) S.gone = new Uint8Array(f.comps.length);
            S.gone[c] = 1;
            // its own little mesh, a bit bent, about its middle
            const pos = [], nor = [], P = S.own.attributes.position.array, N = f.geometry.attributes.normal.array;
            for (let i = 0; i < f.n; i++) {
                if (f.comp[i] !== c) continue;
                const k = i * 3, bend = (P[k] - cx) ** 2 * 0.07 * (h.dz > 0 ? 1 : -1);
                pos.push(P[k] - cx, P[k + 1] - cy + noise3(P[k] * 4, c, 1) * 0.02, P[k + 2] - cz + bend);
                nor.push(N[k], N[k + 1], N[k + 2]);
                to[k] = P[k] = cx; to[k + 1] = P[k + 1] = cy; to[k + 2] = P[k + 2] = cz;      // (nothing left of it on the car)
            }
            if (this.onPart) {
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
                g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
                g.computeBoundingSphere();
                // (a plate's picture is on its uvs: it goes as a blank)
                const mat = o.userData.crashMat0 || o.material;
                this.onPart(v, { geometry: g, material: mat.map ? null : mat, x, y, z, size: [sx, sy, sz] });
            }
        }
    }

    /** The inside of the cabin: moved along, not cut finer. */
    _foldInside(o, field) {
        const g = o.geometry, u = o.userData;
        let own = null, P = g.attributes.position;
        for (let i = 0; i < P.count; i++) {
            _p.fromBufferAttribute(P, i).applyMatrix4(_m);
            _out.x = _out.y = _out.z = 0;
            field(_p.x, _p.y, _p.z, _out);
            if (Math.abs(_out.x) + Math.abs(_out.y) + Math.abs(_out.z) < 0.004) continue;
            if (!own) {
                if (u.crashOrig && g !== u.crashOrig) own = g;
                else { u.crashOrig = g; own = g.clone(); o.geometry = own; }
                P = own.attributes.position;
            }
            _p.x += _out.x * 0.7; _p.y += _out.y * 0.5; _p.z += _out.z * 0.7;
            _p.applyMatrix4(_inv);
            P.setXYZ(i, _p.x, _p.y, _p.z);
        }
        if (own) { P.needsUpdate = true; own.computeVertexNormals(); own.computeBoundingSphere(); }
    }

    /** Shoved back into the arch and knocked off true. */
    _wheels(v, field, h) {
        v.mesh.traverse((o) => {
            const w = /^wheel_pivot_([fr])([lr])$/.exec(o.name || '');
            if (!w) return;
            const u = o.userData;
            if (!u.crashPos0) u.crashPos0 = o.position.clone();
            _out.x = _out.y = _out.z = 0;
            // (the tyre's edge nearest the hit is what's shoved)
            const reach = (o.children[0] ? o.children[0].scale.z : 0.33) * 1.05;
            field(o.position.x - h.dx * 0.1, o.position.y, o.position.z - h.dz * reach, _out);
            const m = Math.hypot(_out.x, _out.z);
            if (m < 0.03) return;
            const q = u.crashPos0, side = w[2] === 'l' ? 1 : -1, corner = (w[1] + w[2]).toUpperCase();
            o.position.x = clamp(o.position.x + _out.x * 0.35, q.x - 0.12, q.x + 0.12);
            o.position.z = clamp(o.position.z + _out.z * 0.95, q.z - 0.42, q.z + 0.42);
            o.rotation.z = clamp(o.rotation.z + side * Math.min(0.32, m * 0.8) * (Math.random() < 0.75 ? 1 : -0.6), -0.36, 0.36);
            const bent = v.bentWheels || (v.bentWheels = {});
            bent[corner] = Math.min(1, (bent[corner] || 0) + m * 2);
        });
    }

    /** Folding: most of it in the first few hundredths of a second. */
    step(dt) {
        for (let i = this.moving.length - 1; i >= 0; i--) {
            const S = this.moving[i], M = S.move;
            if (!M) { this.moving.splice(i, 1); continue; }
            M.t += dt;
            const k = Math.min(1, M.t / DEFORM.TIME), e = 1 - (1 - k) ** 2.2;
            const P = S.own.attributes.position.array, { from, to } = M;
            for (let j = 0; j < P.length; j++) P[j] = from[j] + (to[j] - from[j]) * e;
            S.own.attributes.position.needsUpdate = true;
            foldNormals(S.own, S.f.weld, S.f.welds);
            if (k >= 1) { S.move = null; S.own.computeBoundingSphere(); this.moving.splice(i, 1); }
        }
    }

    /** Everything beaten out again: panels, paint, glass and wheels as they were. @returns {boolean} there was something */
    restore(v) {
        let any = false;
        v.mesh.traverse((o) => {
            const u = o.userData;
            if (u.crashOrig) {
                if (u.crashFine) u.crashFine.move = null;
                o.geometry.dispose(); o.geometry = u.crashOrig;
                u.crashOrig = null; u.crashFine = null; any = true;
            }
            if (u.crashMat0) {
                if (u.paint0 && u.paint0.userData.crashWear) u.paint0 = u.crashMat0;
                if (o.material.userData.crashWear || o.material === _crackMat) o.material = u.crashMat0;
                u.crashMat0 = null; any = true;
            }
            if (u.crashPos0) {
                o.position.copy(u.crashPos0); u.crashPos0 = null;
                if (/^wheel_pivot/.test(o.name)) o.rotation.z = 0;
            }
        });
        v.bentWheels = null;
        return any;
    }

    /** Cuts a model's panels finer ahead of time (its first crash otherwise costs that on top). */
    static warm(root) {
        root.traverse((o) => { if (o.isMesh && o.geometry && OUTSIDE.test(o.name || '')) fineOf(o.geometry, PANEL.test(o.name) ? DEFORM.EDGE : DEFORM.TRIM_EDGE); });
    }
}
