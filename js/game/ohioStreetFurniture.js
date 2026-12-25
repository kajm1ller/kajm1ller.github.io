/**
 * js/game/ohioStreetFurniture.js
 *
 * The small things along Ohio's streets outside Bowling Green, made up round the player from the baked kerbs and
 * sidewalks (mapohio/sidewalks, the same chunks OhioSidewalks draws): fire hydrants behind the kerb every hundred-odd
 * metres; downtown (kerbs by paved plazas) parking meters, litter bins, benches, newspaper boxes and the odd blue USPS
 * box; out in the neighbourhoods mailboxes on posts and wheelie bins out at the kerb; bus stops along the longer roads.
 * In a town, more by the region (towns.js `regionAt`; townLooks.js): planters, street trees, banners and café tables downtown,
 * strings of lights among the bars, picnic tables by the park, pallets and drums in the industrial park.
 * Everything is placed by a hash of where it is, so it's the same every visit and for every player.
 *
 * One InstancedMesh per kind per 800 m chunk, its instances round the chunk's centre (precise far out), one shared
 * vertex-coloured material (compiled at load: a speck far below the world). Hydrants, bins, boxes and benches are solid
 * (static colliders in the spatial grid, dropped with the chunk). Debug: window.__STREETFURN__ (info(), near(x, z)).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OhioChunks } from './ohioChunks.js';
import { regionThings, regionKinds } from './townLooks.js';

export const FURNITURE = Object.freeze({
    LOAD: 650, DROP: 1300,     // m: chunks made (nearest edge) / dropped (centre: past LOAD + half a diagonal, or they churn)
    SHOW: 240,                 // m: a chunk's things are drawn while its nearest edge is this near (a few pixels by then)
    HYDRANT_EVERY: 105,        // m along a kerb (+- a third)
    METER_EVERY: 7.2,          // m along a downtown kerb
    BIN_EVERY: 48, BENCH_EVERY: 75, PAPER_EVERY: 130, USPS_EVERY: 260,
    MAILBOX_EVERY: 26,         // m along a neighbourhood kerb (two in five get one)
    BUS_EVERY: 420,            // m along kerbs at least BUS_MIN long
    BUS_MIN: 160,
    PLAZA_NEAR: 26,            // m: a kerb point this near downtown paving is downtown
    MIN_KERB: 14               // m: shorter kerb pieces (driveway returns, islands) get nothing
});

// ---- the models (metres; base at y = 0, the front facing +z: towards the road) ----
const _c = new THREE.Color();
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    geo = geo.index ? geo.toNonIndexed() : geo;
    geo.deleteAttribute('uv');
    if (rx || ry || rz) geo.rotateX(rx).rotateY(ry).rotateZ(rz);
    geo.translate(x, y, z);
    _c.set(color).convertSRGBToLinear();
    const n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
}
const box = (w, h, d, color, x, y, z, rx, ry, rz) => part(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, rx, ry, rz);
const cyl = (rt, rb, h, color, x, y, z, seg = 10, rx, ry, rz) => part(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z, rx, ry, rz);

function hydrant(body, cap) {
    return mergeGeometries([
        cyl(0.17, 0.18, 0.06, '#6d6d6d', 0, 0.03, 0),                     // the flange on the standpipe
        cyl(0.12, 0.125, 0.5, body, 0, 0.31, 0, 12),                       // barrel
        cyl(0.145, 0.145, 0.05, body, 0, 0.57, 0, 12),                     // the bonnet ring
        part(new THREE.SphereGeometry(0.13, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), cap, 0, 0.59, 0),
        cyl(0.03, 0.04, 0.06, cap, 0, 0.74, 0, 5),                         // operating nut
        cyl(0.065, 0.065, 0.13, cap, 0, 0.42, 0.13, 10, Math.PI / 2),      // pumper nozzle (to the road)
        cyl(0.045, 0.045, 0.1, cap, 0.13, 0.42, 0, 8, 0, 0, Math.PI / 2),  // hose nozzles
        cyl(0.045, 0.045, 0.1, cap, -0.13, 0.42, 0, 8, 0, 0, Math.PI / 2)
    ]);
}

function meter() {
    return mergeGeometries([
        cyl(0.035, 0.04, 1.1, '#5a5d60', 0, 0.55, 0, 6),
        box(0.17, 0.3, 0.13, '#3b4046', 0, 1.08, 0),
        part(new THREE.SphereGeometry(0.075, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), '#c9d3d6', 0, 1.38, 0),
        box(0.12, 0.08, 0.01, '#d9e3a0', 0, 1.24, 0.066)                  // the little display
    ]);
}

function litterBin() {
    return mergeGeometries([
        cyl(0.3, 0.28, 0.86, '#243b2c', 0, 0.43, 0, 14),
        cyl(0.33, 0.33, 0.05, '#1b1d1c', 0, 0.885, 0, 14),
        part(new THREE.SphereGeometry(0.31, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2.6), '#1b1d1c', 0, 0.9, 0),
        box(0.22, 0.12, 0.08, '#111312', 0, 0.86, 0.27)                    // the slot
    ]);
}

function bench() {
    const wood = '#7a5232', iron = '#26282a', parts = [];
    for (const x of [-0.75, 0.75]) {
        parts.push(box(0.06, 0.45, 0.5, iron, x, 0, 0));
        parts.push(box(0.06, 0.5, 0.06, iron, x, 0.42, -0.24, -0.18));
        parts.push(box(0.06, 0.05, 0.42, iron, x, 0.6, 0.02));            // arm rest
    }
    for (const z of [-0.16, 0, 0.16]) parts.push(box(1.75, 0.04, 0.12, wood, 0, 0.45, z));
    for (const y of [0.62, 0.78]) parts.push(box(1.75, 0.1, 0.035, wood, 0, y, -0.27 - (y - 0.6) * 0.18, -0.18));
    return mergeGeometries(parts);
}

function paperBox(color) {
    return mergeGeometries([
        box(0.06, 0.4, 0.06, '#3a3a3a', 0, 0, 0),
        box(0.5, 0.62, 0.42, color, 0, 0.4, 0),
        box(0.4, 0.3, 0.01, '#20303a', 0, 0.66, 0.215),                   // the window
        box(0.4, 0.05, 0.02, '#cfcfcf', 0, 0.6, 0.22),                     // the handle bar
        box(0.52, 0.03, 0.44, '#222', 0, 1.02, 0)
    ]);
}

function uspsBox() {
    const blue = '#1d3f8f', parts = [];
    for (const x of [-0.22, 0.22]) for (const z of [-0.19, 0.19]) parts.push(box(0.05, 0.3, 0.05, blue, x, 0, z));
    parts.push(box(0.53, 0.7, 0.48, blue, 0, 0.3, 0));
    parts.push(cyl(0.265, 0.265, 0.48, blue, 0, 1.0, 0, 14, Math.PI / 2, 0, Math.PI / 2));   // the round top
    parts.push(box(0.36, 0.06, 0.02, '#c7ccd6', 0, 0.98, 0.245));      // the pull-down slot
    parts.push(box(0.2, 0.12, 0.01, '#e6e6e6', 0, 0.62, 0.245));      // the label
    return mergeGeometries(parts);
}

function postMailbox(post, boxCol) {
    return mergeGeometries([
        box(0.09, 1.0, 0.09, post, 0, 0, -0.18),
        box(0.12, 0.05, 0.45, post, 0, 0.98, -0.05),
        box(0.19, 0.13, 0.48, boxCol, 0, 1.03, -0.05),
        cyl(0.095, 0.095, 0.48, boxCol, 0, 1.16, -0.05, 10, Math.PI / 2),
        box(0.015, 0.16, 0.04, '#c8202a', 0.105, 1.1, -0.2)                // the flag
    ]);
}

function wheelieBin(body, lid) {
    return mergeGeometries([
        part(new THREE.CylinderGeometry(0.4, 0.34, 0.98, 4, 1), body, 0, 0.5, 0, 0, Math.PI / 4),
        box(0.6, 0.05, 0.7, lid, 0, 1.0, 0),
        cyl(0.1, 0.1, 0.05, '#1a1a1a', 0.25, 0.1, -0.3, 8, 0, 0, Math.PI / 2),
        cyl(0.1, 0.1, 0.05, '#1a1a1a', -0.25, 0.1, -0.3, 8, 0, 0, Math.PI / 2)
    ]);
}

function busStop() {
    return mergeGeometries([
        cyl(0.04, 0.04, 2.7, '#8a8f94', 0, 1.35, 0, 6),
        box(0.46, 0.6, 0.02, '#1f5fae', 0, 2.05, 0.03),
        box(0.4, 0.16, 0.025, '#ffffff', 0, 2.42, 0.03),
        box(0.36, 0.08, 0.025, '#f3c623', 0, 2.12, 0.035)
    ]);
}

/** The kinds: model, its footprint for a collider ([half x, height, half z]; null: walk through it), where it sits. */
function kinds() {
    return {
        hydrantRed: { geo: hydrant('#b3211d', '#e8e8e2'), solid: [0.17, 0.75, 0.17] },
        hydrantYellow: { geo: hydrant('#d8a514', '#c22a1d'), solid: [0.17, 0.75, 0.17] },
        meter: { geo: meter(), solid: [0.06, 1.3, 0.06] },
        litterBin: { geo: litterBin(), solid: [0.32, 0.95, 0.32] },
        bench: { geo: bench(), solid: [0.9, 0.5, 0.3] },
        paperBlue: { geo: paperBox('#2a5aa8'), solid: [0.26, 1.05, 0.22] },
        paperRed: { geo: paperBox('#a8282a'), solid: [0.26, 1.05, 0.22] },
        paperYellow: { geo: paperBox('#d3a521'), solid: [0.26, 1.05, 0.22] },
        usps: { geo: uspsBox(), solid: [0.28, 1.25, 0.26] },
        mailboxBlack: { geo: postMailbox('#e9e6dc', '#202224'), solid: null },
        mailboxGrey: { geo: postMailbox('#5b4a37', '#8c9196'), solid: null },
        binGreen: { geo: wheelieBin('#2f5b36', '#2a4f30'), solid: [0.32, 1.0, 0.36] },
        binBlack: { geo: wheelieBin('#25272a', '#1d1f21'), solid: [0.32, 1.0, 0.36] },
        binBlue: { geo: wheelieBin('#244f9a', '#1f4486'), solid: [0.32, 1.0, 0.36] },
        busStop: { geo: busStop(), solid: null }
    };
}

// a hash of a place (metres, to a decimetre): the same things every visit
function hash2(x, z, salt) {
    let h = Math.imul(Math.round(x * 10) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 10) | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Walks a polyline (pts [[x, z]...]) placing a thing every `every` m (+- jitter), first one `first` m in. */
function along(pts, every, jitter, salt, fn) {
    let seg = 0, segLen = 0, segStart = 0, total = 0;
    const lens = [];
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lens.push(l); total += l; }
    let s = every * (0.25 + 0.6 * hash2(pts[0][0], pts[0][1], salt));
    segLen = lens[0] || 0;
    let n = 0;
    while (s < total - 2 && n < 400) {
        while (seg < lens.length - 1 && s > segStart + segLen) { segStart += segLen; seg++; segLen = lens[seg]; }
        const t = segLen ? (s - segStart) / segLen : 0;
        const a = pts[seg], b = pts[seg + 1];
        const dx = (b[0] - a[0]) / (segLen || 1), dz = (b[1] - a[1]) / (segLen || 1);
        fn(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, dx, dz, n++);
        s += every * (1 + jitter * (hash2(s, total, salt + 7) * 2 - 1));
    }
    return total;
}

export class OhioStreetFurniture extends OhioChunks {
    /**
     * @param {object} o { ground(x, z), terrain, sidewalks (OhioSidewalks: things wait for its chunk, and sit on its
     *   kerbs / walks), spatialGrid, blocked(x, z) -> true where nothing should go (BG's own map) }
     */
    constructor({ ground = null, terrain = null, sidewalks = null, spatialGrid = null, blocked = null, regionAt = null, inBuilding = null, regionKnown = null, baseUrl = '/mapohio/sidewalks/' } = {}) {
        super({ baseUrl, load: FURNITURE.LOAD, drop: FURNITURE.DROP, name: 'ohioStreetFurniture' });
        Object.assign(this, { ground, terrain, sidewalks, spatialGrid, blocked, regionAt, inBuilding, regionKnown });
        this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15, envMapIntensity: 0.6 });
        this.material.name = 'ohio_street_furniture';
        this.kinds = Object.assign(kinds(), regionKinds());
        this.litMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });      // (bulbs)
        this.litMaterial.name = 'ohio_street_furniture_lit';
        this.counts = {};
        // a speck far below the world, so the instanced program (and its shadow one) compile with the load's compileAsync
        const warm = new THREE.InstancedMesh(this.kinds.hydrantRed.geo, this.material, 1);
        warm.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -5000, 0));
        warm.castShadow = warm.receiveShadow = true;
        warm.frustumCulled = false;
        warm.name = 'streetFurniture_warm';
        warm.updateMatrix(); warm.updateMatrixWorld(true);
        this.root.add(warm);
        const lit = new THREE.InstancedMesh(this.kinds.lightString.lit, this.litMaterial, 1);
        lit.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -5000, 0));
        lit.frustumCulled = false;
        lit.updateMatrix(); lit.updateMatrixWorld(true);
        this.root.add(lit);
        this._warm = warm;
        this._camChunk = null;
    }

    ready(cx, cz) {
        // the sidewalks first (things sit on their kerbs and walks), and the ground round the chunk
        if (this.sidewalks && this.sidewalks.built && !this.sidewalks.built.has(cx + ',' + cz)) return false;
        const T = this.terrain, C = this.chunk;
        if (this.regionKnown && !this.regionKnown((cx + 0.5) * C, (cz + 0.5) * C)) return false;     // (what stands there depends on it)
        if (!T || !T.groundReadyAt) return true;
        for (const [a, b] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) if (!T.groundReadyAt((cx + a) * C, (cz + b) * C)) return false;
        return true;
    }

    /** Where every thing in a chunk goes: [{ kind, x, z, yaw }] (pure: no three.js objects; used by make). */
    plan(data) {
        const F = FURNITURE, out = [];
        const line = (flat, stride = 2) => { const p = []; for (let i = 0; i + 1 < flat.length; i += stride) p.push([flat[i] / 10, flat[i + 1] / 10]); return p; };
        // downtown: kerb points near the chunk's paved plazas (a 10 m grid of where they are)
        const plaza = new Set(), G = 10, near = Math.ceil(F.PLAZA_NEAR / G);
        for (const flat of data.plazas || []) for (let i = 0; i + 2 < flat.length; i += 3) plaza.add(Math.floor(flat[i] / 10 / G) + ',' + Math.floor(flat[i + 1] / 10 / G));
        const downtownAt = (x, z) => {
            if (!plaza.size) return false;
            const gx = Math.floor(x / G), gz = Math.floor(z / G);
            for (let a = -near; a <= near; a++) for (let b = -near; b <= near; b++) if (plaza.has((gx + a) + ',' + (gz + b))) return true;
            return false;
        };
        const put = (kind, x, z, yaw) => { if (!this.blocked || !this.blocked(x, z)) out.push({ kind, x, z, yaw }); };
        // (the kerb's normal points away from the road: things stand that far out, facing the road)
        const kerbs = data.curbs || [];
        for (let i = 0; i < kerbs.length; i++) {
            const pts = line(kerbs[i]);
            if (pts.length < 2) continue;
            let len = 0;
            for (let j = 1; j < pts.length; j++) len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
            if (len < F.MIN_KERB) continue;
            const mid = pts[Math.floor(pts.length / 2)];
            const here = this.regionAt ? this.regionAt(mid[0], mid[1]) : null;
            const dt = downtownAt(mid[0], mid[1]) || (!!here && here.region <= 1);
            const at = (x, z, dx, dz, out_) => [x - dz * out_, z + dx * out_];   // (normal (-dz, dx): frame()'s, away from the road)
            const face = (dx, dz) => Math.atan2(dz, -dx);                          // yaw so +z faces the road (-normal)
            along(pts, F.HYDRANT_EVERY, 0.33, 11, (x, z, dx, dz) => {
                const [px, pz] = at(x, z, dx, dz, 0.75);
                put(hash2(px, pz, 3) < 0.8 ? 'hydrantRed' : 'hydrantYellow', px, pz, face(dx, dz));
            });
            if (dt) {
                if (hash2(mid[0], mid[1], 21) < 0.7) along(pts, F.METER_EVERY, 0.05, 23, (x, z, dx, dz, n) => {
                    if (n % 9 === 4) return;   // (a gap now and then: a loading zone, a hydrant)
                    const [px, pz] = at(x, z, dx, dz, 0.45); put('meter', px, pz, face(dx, dz));
                });
                along(pts, F.BIN_EVERY, 0.3, 31, (x, z, dx, dz) => { const [px, pz] = at(x, z, dx, dz, 0.65); put('litterBin', px, pz, face(dx, dz)); });
                along(pts, F.BENCH_EVERY, 0.35, 41, (x, z, dx, dz) => { const [px, pz] = at(x, z, dx, dz, 2.3); put('bench', px, pz, face(dx, dz)); });
                along(pts, F.PAPER_EVERY, 0.4, 51, (x, z, dx, dz) => {
                    const n = 1 + Math.floor(hash2(x, z, 52) * 3), kindsP = ['paperBlue', 'paperRed', 'paperYellow'];
                    for (let k = 0; k < n; k++) { const [px, pz] = at(x + dx * k * 0.56, z + dz * k * 0.56, dx, dz, 0.55); put(kindsP[Math.floor(hash2(px, pz, 53) * 3)], px, pz, face(dx, dz)); }
                });
                along(pts, F.USPS_EVERY, 0.4, 61, (x, z, dx, dz) => { const [px, pz] = at(x, z, dx, dz, 0.6); put('usps', px, pz, face(dx, dz)); });
            } else {
                along(pts, F.MAILBOX_EVERY, 0.35, 71, (x, z, dx, dz) => {
                    const h = hash2(x, z, 72);
                    if (h > 0.4) return;
                    const [px, pz] = at(x, z, dx, dz, 0.5);
                    put(h < 0.25 ? 'mailboxBlack' : 'mailboxGrey', px, pz, face(dx, dz));
                    // bin day: the bins out at the kerb beside it now and then
                    if (hash2(x, z, 73) < 0.3) {
                        const bins = ['binGreen', 'binBlack', 'binBlue'];
                        for (let k = 1; k <= 1 + (hash2(x, z, 74) < 0.5 ? 1 : 0); k++) {
                            const [bx, bz] = at(x + dx * (0.9 + k * 0.75), z + dz * (0.9 + k * 0.75), dx, dz, 0.75);
                            put(bins[Math.floor(hash2(bx, bz, 75) * 3)], bx, bz, face(dx, dz) + (hash2(bx, bz, 76) - 0.5) * 0.5);
                        }
                    }
                });
            }
            if (here) for (const [kind, every, off, jitter, salt, share] of regionThings[here.region]) {
                if (hash2(mid[0], mid[1], salt + 5) > share) continue;
                along(pts, every, jitter, salt, (x, z, dx, dz) => {
                    const [px, pz] = at(x, z, dx, dz, off);
                    if (this.inBuilding && this.inBuilding(px, pz)) return;
                    // (a string of lights runs on to the next post, along the kerb: only where it's straight enough to meet it)
                    if (kind === 'lightString') { put(kind, px, pz, Math.atan2(-dz, dx)); return; }
                    put(kind, px, pz, face(dx, dz));
                });
            }
            if (len >= F.BUS_MIN) along(pts, F.BUS_EVERY, 0.3, 81, (x, z, dx, dz) => {
                const [px, pz] = at(x, z, dx, dz, 0.6); put('busStop', px, pz, face(dx, dz));
                const [bx, bz] = at(x + dx * 1.6, z + dz * 1.6, dx, dz, 2.2); put('bench', bx, bz, face(dx, dz));
            });
        }
        return out;
    }

    make(data, origin, k) {
        const items = this.plan(data);
        if (!items.length) return null;
        const byKind = new Map();
        for (const it of items) { let a = byKind.get(it.kind); if (!a) byKind.set(it.kind, (a = [])); a.push(it); }
        const root = new THREE.Group();
        root.name = 'streetFurniture_' + k;
        root.position.set(origin.x, 0, origin.z);
        root.updateMatrix();
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
        const colliders = [];
        const swH = (x, z) => (this.sidewalks && this.sidewalks.heightAt ? this.sidewalks.heightAt(x, z) : 0);
        for (const [kind, list] of byKind) {
            const K = this.kinds[kind];
            const mesh = new THREE.InstancedMesh(K.geo, this.material, list.length);
            mesh.name = 'streetFurniture_' + kind;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            for (let i = 0; i < list.length; i++) {
                const it = list[i];
                const y = (this.ground ? this.ground(it.x, it.z) : 0) + swH(it.x, it.z);
                q.setFromAxisAngle(up, it.yaw);
                m.compose(p.set(it.x - origin.x, y, it.z - origin.z), q, one);
                mesh.setMatrixAt(i, m);
                if (K.solid && this.spatialGrid && this.spatialGrid.insertStatic) {
                    const [hx, h, hz] = K.solid, c = Math.abs(Math.cos(it.yaw)), s = Math.abs(Math.sin(it.yaw));
                    const ex = hx * c + hz * s, ez = hx * s + hz * c;
                    const b = new THREE.Box3(new THREE.Vector3(it.x - ex, y, it.z - ez), new THREE.Vector3(it.x + ex, y + h, it.z + ez));
                    const e = this.spatialGrid.insertStatic('furn_' + kind, b, { worldBox: b, streetFurniture: kind });
                    if (e) colliders.push(e);
                }
            }
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.updateMatrix();
            root.add(mesh);
            if (K.lit) {
                const lit = new THREE.InstancedMesh(K.lit, this.litMaterial, list.length);
                lit.instanceMatrix.copy(mesh.instanceMatrix);
                lit.computeBoundingSphere();
                lit.updateMatrix();
                root.add(lit);
            }
            this.counts[kind] = (this.counts[kind] || 0) + list.length;
        }
        root.updateMatrixWorld(true);
        const self = this;
        return {
            root, items,
            update(camPos) {
                const h = self.chunk / 2, v = Math.hypot(Math.max(0, Math.abs(camPos.x - origin.x) - h), Math.max(0, Math.abs(camPos.z - origin.z) - h)) < FURNITURE.SHOW;
                if (root.visible !== v) root.visible = v;
            },
            dispose() {
                root.removeFromParent();
                for (const c of root.children) { if (c.dispose) c.dispose(); }
                if (self.spatialGrid && self.spatialGrid.removeStatic) for (const e of colliders) self.spatialGrid.removeStatic(e);
                for (const it of items) self.counts[it.kind]--;
            }
        };
    }

    info() { return { ...this.stats, counts: { ...this.counts } }; }

    /** The things within r m of (x, z): [{ kind, x, z, d }] nearest first. */
    near(x, z, r = 30) {
        const out = [];
        for (const o of this.built.values()) if (o) for (const it of o.items) { const d = Math.hypot(it.x - x, it.z - z); if (d < r) out.push({ kind: it.kind, x: +it.x.toFixed(2), z: +it.z.toFixed(2), d: +d.toFixed(1) }); }
        return out.sort((a, b) => a.d - b.d);
    }
}
