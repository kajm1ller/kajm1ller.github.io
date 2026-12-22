/**
 * js/game/roundabouts.js
 *
 * Every roundabout in Ohio (Bowling Green's too) made into one: the road ring is the map's, this adds what's inside
 * and round it. Built from mapohio/roundabouts.json (tools/ohio/buildRoundabouts.mjs: centre, radius, ring half width,
 * the legs in and out) for those within SHOW of the player, dropped past DROP:
 *   - the central island: a truck apron (stamped red concrete, a low mountable kerb at the ring's edge), a raised kerb
 *     inside it, a mulch border and a grassy mound planted with shrubs and ornamental grasses round a tree (a boulder
 *     and flowers on a small one; a cul-de-sac's turning circle gets the same, smaller);
 *   - a chevron sign on the island facing every entry (white, black chevrons pointing the way round: right);
 *   - yield lines (shark's teeth) painted across every entering lane at the ring's edge;
 *   - yield signs at the entries in Bowling Green (out in Ohio ohioSigns.js has them already, tools/ohio/signRules.mjs).
 * One vertex-coloured mesh and one sign mesh per roundabout, vertices round its centre (far from the origin: see
 * renderAnchor.js), on the ground (`ground(x, z)`; waits for `terrain.groundReadyAt`). The island's kerb and the sign
 * posts are static colliders (spatialGrid.insertStatic). Both materials compile at load (a speck far below the world).
 *
 *   const rb = new Roundabouts({ ground, terrain, spatialGrid });  scene.add(rb.root);  await rb.init();
 *   rb.update(px, pz)   (every frame; cheap when nothing changes)       debug: __ROUNDABOUTS__ .info() .near(x, z)
 */
import * as THREE from 'three';
import { canvasTexture } from './roadSigns.js';

export const RB = { SHOW: 520, DROP: 760, CELL: 1000, URL: '/mapohio/roundabouts.json', BUILD_PER_FRAME: 1 };

/** A deterministic random stream per roundabout. */
function rng(seed) {
    let s = (seed | 0) ^ 0x9e3779b9;
    return () => { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d); s = Math.imul(s ^ (s >>> 12), 0x297a2d39); s ^= s >>> 15; return (s >>> 0) / 4294967296; };
}

/** Decodes the baked rows into objects (metres, radians). */
export function decodeRoundabouts(json) {
    return (json.roundabouts || []).map((r, i) => ({
        i, x: r[0] / 10, z: r[1] / 10, r: r[2] / 10, half: r[3] / 10, inBG: !!r[4],
        legs: r[5].map((l) => ({ ang: l[0] / 1000, dir: l[1] / 1000, kind: l[2], half: l[3] / 10, pair: l[4] }))
    }));
}

/**
 * Where the island's parts go for a roundabout (pure; local metres round its centre): radii, the chevron signs, the
 * yield lines' teeth and the yield signs. Exported for the test.
 */
export function planRoundabout(rb) {
    const Ri = rb.r - rb.half;                               // the ring road's inner edge
    const Ro = rb.r + rb.half;                               // its outer edge
    const apron = Ri > 4 ? Math.min(3, Math.max(1.2, Ri * 0.22)) : 0;
    const Ra = Ri - apron;                                   // the raised kerb
    const plan = { Ri, Ro, Ra, apron, island: Ri > 2.2, chevrons: [], teeth: [], yields: [] };
    for (const l of rb.legs) {
        if (l.kind === 2) continue;   // an exit: nothing to give way to
        // chevron: on the island's edge where the entering driver looks, facing them
        if (plan.island) {
            const rr = Math.max(1, (apron ? Ra : Ri) - 0.55);
            plan.chevrons.push({ x: Math.cos(l.ang) * rr, z: Math.sin(l.ang) * rr, yaw: Math.atan2(Math.cos(l.ang), Math.sin(l.ang)) });
        }
        // the entering lane: heading u (into the ring), its right-hand side (-uz, ux)
        const ux = -Math.cos(l.dir), uz = -Math.sin(l.dir);
        const rx = -uz, rz = ux;
        const ax = Math.cos(l.ang) * rb.r, az = Math.sin(l.ang) * rb.r;
        // where the entry meets the ring's outer edge (along the leg from where it joins the ring's centre line)
        const back = rb.half + 0.6;
        const bx = ax - ux * back, bz = az - uz * back;
        // the lane across: a one-way entry its whole width, a two-way road its right half
        const from = l.kind === 1 ? -l.half + 0.35 : 0.25, to = l.half - 0.35;
        const TOOTH = 0.6, GAP = 0.3;
        for (let s = from; s + TOOTH <= to + 1e-6; s += TOOTH + GAP) {
            const c = s + TOOTH / 2;
            plan.teeth.push({ x: bx + rx * c, z: bz + rz * c, ux, uz, rx, rz, w: TOOTH, len: 0.9 });
        }
        if (rb.inBG) {
            const d = back + 2.5, side = l.half + 1.3;
            plan.yields.push({ x: ax - ux * d + rx * side, z: az - uz * d + rz * side, yaw: Math.atan2(-ux, -uz) });
        }
    }
    return plan;
}

// ---- geometry builder (positions, normals, colours; optional uvs) ----
class Geo {
    constructor(uv = false) { this.p = []; this.n = []; this.c = []; this.uv = uv ? [] : null; this.i = []; }
    v(x, y, z, nx, ny, nz, col, u = 0, w = 0) {
        this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]);
        if (this.uv) this.uv.push(u, w);
        return this.p.length / 3 - 1;
    }
    tri(a, b, c) { this.i.push(a, b, c); }
    quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
    build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
        if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setIndex(this.i);
        g.computeBoundingSphere();
        return g;
    }
    /** A mesh's triangles (non-indexed or indexed), placed by matrix m, in one colour (shaded a little per vertex). */
    addMesh(src, m, col, jitter = 0, rand = Math.random) {
        const pos = src.getAttribute('position'), nor = src.getAttribute('normal');
        const nm = new THREE.Matrix3().getNormalMatrix(m);
        const v = new THREE.Vector3(), n = new THREE.Vector3();
        const base = this.p.length / 3;
        for (let k = 0; k < pos.count; k++) {
            v.fromBufferAttribute(pos, k).applyMatrix4(m);
            n.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize();
            const j = 1 + (rand() - 0.5) * jitter;
            this.v(v.x, v.y, v.z, n.x, n.y, n.z, [col[0] * j, col[1] * j, col[2] * j]);
        }
        if (src.index) for (let k = 0; k < src.index.count; k++) this.i.push(base + src.index.getX(k));
        else for (let k = 0; k < pos.count; k++) this.i.push(base + k);
    }
}

// (as picked on screen, sRGB: vertex colours are linear, so converted)
const C = Object.fromEntries(Object.entries({
    apron: [0.6, 0.45, 0.38], apronJoint: [0.45, 0.34, 0.29], kerb: [0.74, 0.73, 0.7], mulch: [0.33, 0.23, 0.16],
    grass: [0.38, 0.47, 0.2], grass2: [0.42, 0.5, 0.22], shrub: [0.22, 0.37, 0.16], shrub2: [0.28, 0.42, 0.17],
    tuft: [0.72, 0.66, 0.46], flowerA: [0.9, 0.78, 0.25], flowerB: [0.78, 0.3, 0.42], trunk: [0.36, 0.27, 0.2],
    crown: [0.26, 0.42, 0.18], rock: [0.58, 0.56, 0.53], post: [0.62, 0.64, 0.67], back: [0.66, 0.68, 0.7], paint: [0.95, 0.95, 0.92]
}).map(([k, v]) => [k, v.map((c) => Math.pow(c, 2.2))]));
const SHRUB = new THREE.IcosahedronGeometry(1, 1);
const ROCK = new THREE.DodecahedronGeometry(1, 0);
const CONE = new THREE.ConeGeometry(1, 1, 6, 1, true); CONE.translate(0, 0.5, 0);
const TRUNK = new THREE.CylinderGeometry(0.09, 0.14, 1, 7, 1, true); TRUNK.translate(0, 0.5, 0);
const BOX = new THREE.BoxGeometry(1, 1, 1); BOX.translate(0, 0.5, 0);

/** The sign faces' texture: chevron board on the left half, yield triangle on the right. */
function signAtlas() {
    return canvasTexture(512, 256, (g) => {
        g.clearRect(0, 0, 512, 256);
        // chevron board (R6-4): white, black border, three chevrons pointing right
        g.fillStyle = '#111'; g.fillRect(0, 64, 256, 128);
        g.fillStyle = '#f4f4f0'; g.fillRect(6, 70, 244, 116);
        g.fillStyle = '#111';
        for (let k = 0; k < 3; k++) {
            const x = 38 + k * 66;
            g.beginPath(); g.moveTo(x, 84); g.lineTo(x + 34, 84); g.lineTo(x + 68, 128); g.lineTo(x + 34, 172); g.lineTo(x, 172); g.lineTo(x + 34, 128); g.closePath(); g.fill();
        }
        // yield (R1-2): point down
        const tri = (k) => { g.beginPath(); g.moveTo(384, 248 - k * 2); g.lineTo(495 - k * 1.73, 56 + k); g.lineTo(273 + k * 1.73, 56 + k); g.closePath(); };
        tri(0); g.fillStyle = '#c4161c'; g.fill();
        tri(26); g.fillStyle = '#ffffff'; g.fill();
        g.fillStyle = '#c4161c'; g.font = 'bold 34px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('YIELD', 384, 110);
    });
}

export class Roundabouts {
    constructor(o = {}) {
        this.ground = o.ground || (() => 0);
        this.terrain = o.terrain || null;
        this.spatialGrid = o.spatialGrid || null;
        this.url = o.url || RB.URL;
        this.root = new THREE.Group();
        this.root.name = 'roundabouts';
        this.root.matrixAutoUpdate = false;
        this.list = [];
        this.cells = new Map();
        this.built = new Map();   // index -> { group, colliders }
        this.material = new THREE.MeshStandardMaterial({ name: 'RoundaboutStuff', vertexColors: true, roughness: 0.85, metalness: 0.02, envMapIntensity: 0.5 });
        this.signMaterial = new THREE.MeshStandardMaterial({ name: 'RoundaboutSigns', map: typeof document !== 'undefined' ? signAtlas() : null, vertexColors: true, roughness: 0.55, metalness: 0.05, alphaTest: 0.5 });
        this.paintMaterial = new THREE.MeshStandardMaterial({ name: 'RoundaboutPaint', vertexColors: true, roughness: 0.7, metalness: 0,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
        // specks far below the world, so the programs (and their shadow ones) compile with the load's compileAsync
        for (const m of [this.material, this.signMaterial, this.paintMaterial]) {
            const speck = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), m);
            speck.position.set(0, -5000, 0); speck.castShadow = speck.receiveShadow = true;
            speck.frustumCulled = false; speck.updateMatrix(); speck.updateMatrixWorld(true);
            this.root.add(speck);
        }
        this.stats = { roundabouts: 0, built: 0, builds: 0, buildMs: 0 };
    }

    async init() {
        try {
            const r = await fetch(this.url);
            if (!r.ok) return this;
            this.setData(await r.json());
        } catch (e) { /* (no data: nothing drawn) */ }
        return this;
    }

    setData(json) {
        this.list = decodeRoundabouts(json);
        this.cells.clear();
        for (const rb of this.list) {
            const k = Math.floor(rb.x / RB.CELL) + ',' + Math.floor(rb.z / RB.CELL);
            let l = this.cells.get(k); if (!l) this.cells.set(k, (l = [])); l.push(rb);
        }
        this.stats.roundabouts = this.list.length;
    }

    /** The roundabouts within r of (x, z). */
    near(x, z, r = RB.SHOW) {
        const out = [];
        const c0 = Math.floor((x - r) / RB.CELL), c1 = Math.floor((x + r) / RB.CELL), d0 = Math.floor((z - r) / RB.CELL), d1 = Math.floor((z + r) / RB.CELL);
        for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
            for (const rb of this.cells.get(cx + ',' + cz) || []) if (Math.hypot(rb.x - x, rb.z - z) < r + rb.r) out.push(rb);
        }
        return out;
    }

    update(px, pz) {
        if (!this.list.length) return;
        // drop the far ones
        for (const [i, b] of this.built) {
            const rb = this.list[i];
            if (Math.hypot(rb.x - px, rb.z - pz) > RB.DROP) this._drop(i, b);
        }
        // build the nearest missing one(s) whose ground is here
        let n = RB.BUILD_PER_FRAME;
        const want = this.near(px, pz).filter((rb) => !this.built.has(rb.i)).sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));
        for (const rb of want) {
            if (n <= 0) break;
            const T = this.terrain;
            if (T && T.groundReadyAt && !T.groundReadyAt(rb.x, rb.z)) continue;
            this._build(rb);
            n--;
        }
    }

    _drop(i, b) {
        this.root.remove(b.group);
        b.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        if (this.spatialGrid && this.spatialGrid.removeStatic) for (const e of b.colliders) this.spatialGrid.removeStatic(e);
        this.built.delete(i);
        this.stats.built = this.built.size;
    }

    _build(rb) {
        const t0 = performance.now();
        const plan = planRoundabout(rb);
        const rand = rng(rb.i * 7919 + 17);
        const X = rb.x, Z = rb.z;
        // (the map lays a roundabout's asphalt on the drawn grid, heightAt; near a graded ramp the ground is eased to meet it,
        // drawnAt, a few cm lower or higher: the island sits on whichever is higher, or the asphalt shows through its apron)
        const T = this.terrain;
        const gY = T && T.heightAt && T.drawnAt
            ? (lx, lz) => {
                const x = X + lx, z = Z + lz, d = T.roadDeckAt ? T.roadDeckAt(x, z, 0.6) : null;   // (on a graded ramp: its surface)
                return Math.max(T.heightAt(x, z), T.drawnAt(x, z), d ? d.y : -Infinity);
            }
            : (lx, lz) => this.ground(X + lx, Z + lz);
        const y0 = gY(0, 0);
        const yAt = (lx, lz) => gY(lx, lz) - y0;   // (heights relative to the centre's ground: the group sits there)
        const G = new Geo(), S = new Geo(true), P = new Geo();
        const colliders = [];
        const box = (lx, lz, hx, hz, h, tag) => {
            if (!this.spatialGrid || !this.spatialGrid.insertStatic) return;
            const y = gY(lx, lz);
            const b = new THREE.Box3(new THREE.Vector3(X + lx - hx, y - 0.1, Z + lz - hz), new THREE.Vector3(X + lx + hx, y + h, Z + lz + hz));
            const e = this.spatialGrid.insertStatic('roundabout_' + tag, b, { worldBox: b, roundabout: rb.i });
            if (e) colliders.push(e);
        };

        if (plan.island) {
            const seg = Math.max(24, Math.min(96, Math.round(plan.Ri * 4)));
            const ring = (r, h, col, nx = 0, ny = 1, nz = 0, radial = 0) => {
                const out = [];
                for (let k = 0; k <= seg; k++) {
                    const a = (k / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
                    const x = ca * r, z = sa * r;
                    out.push(G.v(x, yAt(x, z) + h, z, radial ? ca * radial : nx, ny, radial ? sa * radial : nz, col));
                }
                return out;
            };
            // (band: a flat ring facing up, inner ring then outer; flip: a kerb's face facing out, bottom then top)
            const band = (A, B) => { for (let k = 0; k < seg; k++) G.quad(A[k], A[k + 1], B[k + 1], B[k]); };
            const flip = (A, B) => { for (let k = 0; k < seg; k++) G.quad(A[k], B[k], B[k + 1], A[k + 1]); };
            const AH = 0.07, KH = 0.2;   // apron height, raised kerb height
            if (plan.apron > 0) {
                // the mountable kerb at the ring's edge, the apron (pavers in rows: a darker joint every 0.6 m), the raised kerb
                const outerLow = ring(plan.Ri + 0.02, -0.04, C.kerb, 0, 0, 0, 1), outerTop = ring(plan.Ri + 0.02, AH, C.kerb, 0, 0, 0, 1);
                flip(outerLow, outerTop);
                let r0 = plan.Ri, rowN = 0;
                while (r0 > plan.Ra + 0.05) {
                    const r1 = Math.max(plan.Ra, r0 - 0.6);
                    const col = rowN++ % 2 ? C.apron : [C.apron[0] * 0.93, C.apron[1] * 0.93, C.apron[2] * 0.93];
                    band(ring(r1, AH, col), ring(r0, AH, col));
                    const j0 = ring(r1 + 0.03, AH + 0.002, C.apronJoint), j1 = ring(r1, AH + 0.002, C.apronJoint);
                    flip(j0, j1);
                    r0 = r1;
                }
                const kLow = ring(plan.Ra, AH, C.kerb, 0, 0, 0, 1), kTop = ring(plan.Ra, KH, C.kerb, 0, 0, 0, 1);
                flip(kLow, kTop);
                band(ring(plan.Ra - 0.18, KH, C.kerb), ring(plan.Ra, KH, C.kerb));
            } else {
                const kLow = ring(plan.Ri, -0.04, C.kerb, 0, 0, 0, 1), kTop = ring(plan.Ri, KH, C.kerb, 0, 0, 0, 1);
                flip(kLow, kTop);
                band(ring(plan.Ri - 0.18, KH, C.kerb), ring(plan.Ri, KH, C.kerb));
            }
            // mulch border, then the grass mound to the middle
            const Rk = (plan.apron > 0 ? plan.Ra : plan.Ri) - 0.18;
            const Rm = Math.max(0.6, Rk - Math.min(1.1, Rk * 0.25));
            band(ring(Rm, KH - 0.02, C.mulch), ring(Rk, KH - 0.02, C.mulch));
            const H = Math.min(1.1, Rm * 0.09);
            const rows = Math.max(4, Math.min(12, Math.round(Rm / 1.5)));
            let prev = null;
            for (let q = 0; q <= rows; q++) {
                const f = q / rows;                       // 0 at the edge, 1 at the top
                const r = Rm * (1 - f);
                const h = KH + H * Math.sin(f * Math.PI / 2);
                const slope = H * Math.cos(f * Math.PI / 2) * (Math.PI / 2) / Rm;   // dh/dr magnitude
                const nl = Math.hypot(slope, 1);
                const cur = [];
                for (let k = 0; k <= seg; k++) {
                    const a = (k / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
                    const x = ca * r, z = sa * r;
                    const g = rand() < 0.5 ? C.grass : C.grass2;
                    cur.push(G.v(x, yAt(x, z) + h, z, (ca * slope) / nl, 1 / nl, (sa * slope) / nl, g));
                }
                if (prev) band(cur, prev);
                prev = cur;
            }
            const hAt = (r) => { const f = Math.max(0, 1 - r / Rm); return KH + H * Math.sin(f * Math.PI / 2); };
            const m = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), e = new THREE.Euler();
            const put = (geo, x, z, sx, sy, sz, col, jit, yaw = rand() * 6.28, lift = 0) => {
                const r = Math.hypot(x, z);
                p3.set(x, yAt(x, z) + hAt(r) + lift, z); q4.setFromEuler(e.set(0, yaw, 0)); s3.set(sx, sy, sz);
                G.addMesh(geo, m.compose(p3, q4, s3), col, jit, rand);
            };
            // shrubs and grasses in a ring inside the mulch
            const rr = Math.max(0.5, Rm - 0.9);
            const n = Math.max(5, Math.floor((2 * Math.PI * rr) / 2.2));
            for (let k = 0; k < n; k++) {
                const a = (k / n) * Math.PI * 2 + rand() * 0.2;
                const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
                if (k % 3 === 2) put(CONE, x, z, 0.32, 0.75 + rand() * 0.3, 0.32, C.tuft, 0.25);
                else { const s = 0.45 + rand() * 0.25; put(SHRUB, x, z, s, s * 0.7, s, rand() < 0.5 ? C.shrub : C.shrub2, 0.3, rand() * 6.28, s * 0.35); }
            }
            if (Rm > 5) {
                // a tree in the middle (two or three on a big one)
                const trees = Rm > 13 ? 3 : 1;
                for (let t = 0; t < trees; t++) {
                    const a = (t / trees) * Math.PI * 2 + rand(), d = trees > 1 ? Rm * 0.35 : 0;
                    const x = Math.cos(a) * d, z = Math.sin(a) * d;
                    const h = 3.2 + rand() * 1.6;
                    put(TRUNK, x, z, 1, h, 1, C.trunk, 0.1);
                    for (let c = 0; c < 3; c++) {
                        const s = 1.2 + rand() * 0.6;
                        put(SHRUB, x + (rand() - 0.5) * 0.9, z + (rand() - 0.5) * 0.9, s, s * 0.85, s, C.crown, 0.35, rand() * 6.28, h - 0.3 + c * 0.45);
                    }
                }
                // flowers round the tree
                for (let k = 0; k < 14; k++) {
                    const a = rand() * Math.PI * 2, d = 1.4 + rand() * Math.min(2, Rm * 0.3);
                    put(SHRUB, Math.cos(a) * d, Math.sin(a) * d, 0.16, 0.12, 0.16, rand() < 0.5 ? C.flowerA : C.flowerB, 0.2, 0, 0.05);
                }
            } else if (Rm > 1.5) {
                // a boulder and flowers
                put(ROCK, 0, 0, 0.7, 0.5, 0.6, C.rock, 0.25, rand() * 6.28, 0.15);
                for (let k = 0; k < 10; k++) { const a = rand() * Math.PI * 2, d = 0.8 + rand() * (Rm - 1.1); put(SHRUB, Math.cos(a) * d, Math.sin(a) * d, 0.15, 0.11, 0.15, rand() < 0.5 ? C.flowerA : C.flowerB, 0.2, 0, 0.05); }
            }
            // the raised kerb stops cars (2 m boxes round it; the apron is mountable)
            const Rc = plan.apron > 0 ? plan.Ra : plan.Ri;
            const nb = Math.max(6, Math.ceil((2 * Math.PI * Rc) / 2));
            for (let k = 0; k < nb; k++) {
                const a = (k / nb) * Math.PI * 2;
                box(Math.cos(a) * (Rc - 0.25), Math.sin(a) * (Rc - 0.25), 0.45, 0.45, 0.5, 'kerb');
            }
        }

        // signs: post (vertex colour), face (atlas uv), back (grey)
        const sign = (x, z, yaw, faceH, kind) => {
            const y = yAt(x, z) + (plan.island && Math.hypot(x, z) < plan.Ri ? 0.2 : 0);
            const top = y + faceH;
            const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(0.06, faceH + 0.2, 0.06));
            G.addMesh(BOX, m, C.post, 0, rand);
            const fx = Math.sin(yaw), fz = Math.cos(yaw);       // facing
            const rx = Math.cos(yaw), rz = -Math.sin(yaw);       // its right
            const o = 0.045;
            if (kind === 'chevron') {
                const w = 0.45, h = 0.45;   // (a 0.9 x 0.45 m board)
                const quad = (geo, sgn, col, uv) => {
                    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + rx * a * w + fx * o * sgn, top + b * h / 2 + h / 2, z + rz * a * w + fz * o * sgn]);
                    const ids = pts.map((p, k) => geo.v(p[0], p[1], p[2], fx * sgn, 0, fz * sgn, col, uv ? [0, 0.5, 0.5, 0][k] : 0, uv ? [0.25, 0.25, 0.75, 0.75][k] : 0));
                    if (sgn > 0) geo.quad(ids[0], ids[1], ids[2], ids[3]); else geo.quad(ids[0], ids[3], ids[2], ids[1]);
                };
                quad(S, 1, [1, 1, 1], true);
                quad(G, -1, C.back, false);
            } else {
                // yield: a downward triangle 0.9 m a side, its face from the atlas' right half
                const s = 0.9, hh = s * 0.866;
                const P3 = [[0, -hh * 2 / 3], [s / 2, hh / 3], [-s / 2, hh / 3]];
                const UV = [[0.75, 1 - 248 / 256], [0.75 + 111 / 512, 1 - 56 / 256], [0.75 - 111 / 512, 1 - 56 / 256]];
                const cy = top + hh * 2 / 3;
                const ids = P3.map(([a, b], k) => S.v(x + rx * a + fx * o, cy + b, z + rz * a + fz * o, fx, 0, fz, [1, 1, 1], UV[k][0], UV[k][1]));
                S.tri(ids[0], ids[1], ids[2]);
                const bk = P3.map(([a, b]) => G.v(x + rx * a - fx * o, cy + b, z + rz * a - fz * o, -fx, 0, -fz, C.back));
                G.tri(bk[0], bk[2], bk[1]);
            }
            box(x, z, 0.08, 0.08, faceH + 0.5, 'sign');
        };
        for (const c of plan.chevrons) sign(c.x, c.z, c.yaw, 0.55, 'chevron');
        for (const y of plan.yields) sign(y.x, y.z, y.yaw, 1.6, 'yield');
        // yield lines: white triangles across the entering lanes, pointing at the drivers coming in
        for (const t of plan.teeth) {
            const a = [t.x - t.rx * t.w / 2, t.z - t.rz * t.w / 2], b = [t.x + t.rx * t.w / 2, t.z + t.rz * t.w / 2];
            const tip = [t.x - t.ux * t.len, t.z - t.uz * t.len];
            const ids = [a, b, tip].map(([x, z]) => P.v(x, yAt(x, z) + 0.03, z, 0, 1, 0, C.paint));
            const cross = (b[0] - a[0]) * (tip[1] - a[1]) - (b[1] - a[1]) * (tip[0] - a[0]);
            if (cross > 0) P.tri(ids[0], ids[2], ids[1]); else P.tri(ids[0], ids[1], ids[2]);
        }

        const group = new THREE.Group();
        group.name = 'roundabout_' + rb.i;
        group.position.set(X, y0, Z);
        const add = (geo, mat, shadows) => {
            if (!geo.i.length) return;
            const mesh = new THREE.Mesh(geo.build(), mat);
            mesh.castShadow = shadows; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
            group.add(mesh);
        };
        add(G, this.material, true);
        add(S, this.signMaterial, true);
        add(P, this.paintMaterial, false);
        group.updateMatrix();
        group.updateMatrixWorld(true);
        this.root.add(group);
        this.built.set(rb.i, { group, colliders });
        this.stats.built = this.built.size;
        this.stats.builds++;
        this.stats.buildMs = +(performance.now() - t0).toFixed(1);
    }

    info() { return { ...this.stats, near: this.built.size ? [...this.built.keys()].map((i) => { const r = this.list[i]; return [i, Math.round(r.x), Math.round(r.z), r.r]; }) : [] }; }
}
