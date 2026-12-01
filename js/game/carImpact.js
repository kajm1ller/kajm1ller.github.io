/**
 * js/game/carImpact.js
 *
 * The shape of a car as a person hit by it meets it: a height map of the body (bumper, bonnet,
 * windscreen, roof, boot) sampled once per model by raycasting the car's mesh from above, plus
 * helpers to work in the car's own frame. The game's ragdoll solver uses it to slide bodies over
 * the bonnet and roof, and to tell when a wheel rolls over someone lying in the road.
 *
 * Car frame: lx to the right, lz towards the back (the mesh's local axes; the car drives along -z).
 */

import * as THREE from 'three';

const COLS = [-0.85, -0.45, 0, 0.45, 0.85]; // lateral samples, as a fraction of the half width
const STEP = 0.2;                            // m between samples along the car
const _cache = new Map();                    // model id -> surface

function visibleChain(o, root) {
    for (let p = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false;
    return true;
}

function skipPart(o) {
    if (o.isSprite || o.userData.isImpactDecal) return true;
    const n = o.name || '';
    if (n === 'window_blood_decal' || n.startsWith('wheel_')) return true;
    for (let p = o; p; p = p.parent) if (p.name === 'vehicle_driver_npc') return true;
    return false;
}

/** A plain sedan, for cars with no mesh to sample. */
function genericHeight(lz, halfL) {
    const s = (lz + halfL) / (2 * halfL); // 0 front .. 1 back
    if (s < 0.06) return 0.55 + s * 4;
    if (s < 0.3) return 0.8 + (s - 0.06) * 0.25;
    if (s < 0.45) return 0.86 + (s - 0.3) * 3.6;
    if (s < 0.75) return 1.4;
    if (s < 0.88) return 1.4 - (s - 0.75) * 3.5;
    return 0.95;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _im = new THREE.Matrix4(), _wm = new THREE.Matrix4();

/**
 * The first surface a ray straight down from 5 m (6 m long) meets at each sample point, as raycasting the mesh did,
 * found in one pass over its triangles: each triangle sets the samples it covers (the highest one wins). Raycasting
 * every sample (~115 rays through every triangle) took 100+ ms per model, the first time each car met a pedestrian.
 * Faces are culled as Mesh.raycast culls them (by the material's side); lines, points and sprites aren't surfaces.
 */
function rasterTop(mesh, halfL, halfW, n, heights) {
    const parentInv = mesh.parent ? _im.copy(mesh.parent.matrixWorld).invert() : null;   // (heights in the mesh's own frame)
    const best = heights.map(() => new Float32Array(n).fill(-Infinity));
    const cols = COLS.map((f) => f * halfW);
    const tri = (side, ax, ay, az, bx, by, bz, cx, cy, cz) => {
        // the face's normal y (CCW front): raycast keeps a downward hit on front faces with ny > 0, back faces ny < 0
        const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        if (ny === 0 || (side === THREE.FrontSide && ny < 0) || (side === THREE.BackSide && ny > 0)) return;
        const zmin = Math.min(az, bz, cz), zmax = Math.max(az, bz, cz), xmin = Math.min(ax, bx, cx), xmax = Math.max(ax, bx, cx);
        const i0 = Math.max(0, Math.ceil((zmin + halfL) / STEP - 1e-9)), i1 = Math.min(n - 1, Math.floor((zmax + halfL) / STEP + 1e-9));
        if (i0 > i1) return;
        const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
        for (let c = 0; c < cols.length; c++) {
            const x = cols[c];
            if (x < xmin || x > xmax) continue;
            for (let i = i0; i <= i1; i++) {
                const z = -halfL + i * STEP;
                const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / d;
                const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / d;
                if (u < 0 || v < 0 || u + v > 1) continue;
                const y = ay + u * (by - ay) + v * (cy - ay);
                if (y > 5 || y < -1) continue;            // (behind the ray's start or past its end)
                if (y > best[c][i]) best[c][i] = y;
            }
        }
    };
    mesh.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || !o.geometry || !o.geometry.attributes.position) return;
        if (skipPart(o) || !visibleChain(o, mesh)) return;
        const g = o.geometry, P = g.attributes.position, idx = g.index;
        const mats = Array.isArray(o.material) ? o.material : null;
        const groups = mats && g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.count : P.count, materialIndex: 0 }];
        const range = g.drawRange;
        const count = o.isInstancedMesh ? o.count : 1;
        for (let k = 0; k < count; k++) {
            _wm.copy(o.matrixWorld);
            if (o.isInstancedMesh) { o.getMatrixAt(k, _im2); _wm.multiply(_im2); }
            if (parentInv) _wm.premultiply(parentInv);
            for (const gr of groups) {
                const mat = mats ? mats[gr.materialIndex] : o.material;
                if (!mat) continue;
                const side = mat.side;
                const start = Math.max(gr.start, range.start), end = Math.min(gr.start + gr.count, range.start + range.count, idx ? idx.count : P.count);
                for (let t = start; t + 2 < end; t += 3) {
                    const ia = idx ? idx.getX(t) : t, ib = idx ? idx.getX(t + 1) : t + 1, ic = idx ? idx.getX(t + 2) : t + 2;
                    _a.fromBufferAttribute(P, ia).applyMatrix4(_wm);
                    _b.fromBufferAttribute(P, ib).applyMatrix4(_wm);
                    _c.fromBufferAttribute(P, ic).applyMatrix4(_wm);
                    tri(side, _a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
                }
            }
        }
    });
    let sampled = false;
    for (let c = 0; c < cols.length; c++) {
        for (let i = 0; i < n; i++) {
            if (best[c][i] === -Infinity) continue;
            heights[c][i] = Math.max(0, best[c][i]);
            sampled = true;
        }
    }
    return sampled;
}
const _im2 = new THREE.Matrix4();

/**
 * Height map of a car's top surface (heights above the car's base, 0 where nothing is there).
 * @returns {{halfL:number, halfW:number, n:number, heights:Float32Array[], frontH:number}}
 */
export function carSurface(vehicle) {
    const key = vehicle.modelId || (vehicle.model && vehicle.model.id) || 'generic';
    const cached = _cache.get(key);
    if (cached) return cached;

    const halfL = (vehicle.length || 4.5) / 2;
    const halfW = (vehicle.width || 1.9) / 2;
    const n = Math.max(2, Math.round((2 * halfL) / STEP) + 1);
    const heights = COLS.map(() => new Float32Array(n));
    const mesh = vehicle.mesh;
    let sampled = false;

    if (mesh) {
        // Sample in the car's own frame: park the mesh at the origin for a moment
        const pos = mesh.position.clone(), quat = mesh.quaternion.clone();
        mesh.position.set(0, 0, 0);
        mesh.quaternion.identity();
        mesh.updateMatrixWorld(true);
        sampled = rasterTop(mesh, halfL, halfW, n, heights);
        mesh.position.copy(pos);
        mesh.quaternion.copy(quat);
        mesh.updateMatrixWorld(true);
    }
    if (!sampled) {
        for (let c = 0; c < COLS.length; c++) {
            for (let i = 0; i < n; i++) heights[c][i] = genericHeight(-halfL + i * STEP, halfL) * (1 - 0.15 * Math.abs(COLS[c]));
        }
    }

    const surf = { halfL, halfW, n, heights, frontH: 0 };
    // How high the leading face reaches (bumper / bonnet edge): tall fronts knock people down
    surf.frontH = surfaceHeight(surf, 0, -halfL + 0.35);
    _cache.set(key, surf);
    return surf;
}

/** Top of the car at a point in its own frame (m above its base), or -1 off its footprint. */
export function surfaceHeight(surf, lx, lz) {
    if (Math.abs(lx) > surf.halfW || Math.abs(lz) > surf.halfL) return -1;
    const fc = Math.max(0, Math.min(COLS.length - 1.001, ((lx / surf.halfW + 0.85) / 1.7) * (COLS.length - 1)));
    const fi = Math.max(0, Math.min(surf.n - 1.001, (lz + surf.halfL) / STEP));
    const c0 = Math.floor(fc), i0 = Math.floor(fi);
    const tc = fc - c0, ti = fi - i0;
    const H = surf.heights;
    const a = H[c0][i0] * (1 - ti) + H[c0][i0 + 1] * ti;
    const b = H[c0 + 1][i0] * (1 - ti) + H[c0 + 1][i0 + 1] * ti;
    return a * (1 - tc) + b * tc;
}

/** World (x, z) -> car frame. */
export function toCarFrame(vehicle, x, z, out) {
    const yaw = vehicle.yaw || 0, c = Math.cos(yaw), s = Math.sin(yaw);
    const dx = x - vehicle.position.x, dz = z - vehicle.position.z;
    out.lx = dx * c - dz * s;
    out.lz = dx * s + dz * c;
    return out;
}

/** Signed speed along the car's heading (m/s). */
export function carSpeed(vehicle) {
    return typeof vehicle.getSpeed === 'function' ? vehicle.getSpeed() : (vehicle.speed || 0);
}

/** Axles of a car in its own frame (lz) and the wheels' distance from the centre line. */
export function carAxles(vehicle) {
    const w = vehicle.model && vehicle.model.wheels;
    const halfL = (vehicle.length || 4.5) / 2;
    return w
        ? { front: w.front, rear: w.rear, track: w.track || 0.8 }
        : { front: -halfL * 0.6, rear: halfL * 0.6, track: (vehicle.width || 1.9) * 0.4 };
}
