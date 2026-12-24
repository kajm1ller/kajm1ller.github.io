/**
 * js/game/sidewalks.js
 *
 * The town's kerbs and sidewalks, from data/sidewalks.json (baked by tools/buildSidewalks.mjs from the road and
 * walk graphs in cityNav.json):
 *   - kerbs: 6 in (0.15 m) concrete kerbs along the streets' edges, rounded round the corners, dropped at
 *     driveways (the ends ramp down)
 *   - walks: 5 ft (1.5 m) concrete sidewalks a little proud of the lawn, joints every 5 ft, on the lines people
 *     walk (cityNav puts them behind a ~2 m tree lawn, as on Bowling Green's streets)
 *   - plazas: downtown the sidewalk runs from the back of the kerb to the shop fronts at kerb height, red brick
 *     along the kerb and scored concrete squares behind
 * Merged into one mesh per cell and material; cells past the fog are hidden. `heightAt(x, z)` is the top
 * surface under a point (0 off them), so people step up onto them; `blockerTriangles()` keeps the grass off.
 *
 *   const sw = new Sidewalks();  sw.build(data);  scene.add(sw.root);
 *   sw.update(cameraPosition, viewDistance)    each frame (cheap: only when the camera moved a few metres)
 */
import * as THREE from 'three';
import { OhioChunks } from './ohioChunks.js';
import { wetMaterial } from './wetGround.js';

export const SIDEWALK_CONFIG = {
    CELL: 400,                 // m: merge cell
    SHOW_DIST: 700,            // m: cells further than this aren't drawn (kerbs and walks are a pixel or two across by then, in the fog)
    KERB_H: 0.15, KERB_W: 0.15,
    KERB_BACK: 0.22,           // the kerb's back slopes into the lawn this far out
    KERB_DROP: 0.9,            // m: a kerb end (driveway) ramps down over this
    WALK_W: 1.5, WALK_H: 0.09,
    PLAZA_H: 0.15,
    BRICK_W: 0.9,              // downtown: the brick band along the kerb
    JOINT: 1.524,              // 5 ft between sidewalk joints
    HCELL: 8                   // m: heightAt grid
};

// ---- textures (drawn once) ----
function noiseCanvas(size, base, spread, seed) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    let s = seed >>> 0;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < size * size; i++) {
        const v = (rnd() - 0.5) * spread + (rnd() < 0.015 ? -18 : 0);
        img.data[i * 4] = Math.max(0, Math.min(255, base[0] + v));
        img.data[i * 4 + 1] = Math.max(0, Math.min(255, base[1] + v));
        img.data[i * 4 + 2] = Math.max(0, Math.min(255, base[2] + v * 0.95));
        img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // a few faint stains / patches so the slabs aren't uniform
    for (let k = 0; k < 10; k++) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '60,58,52' : '255,255,250'},${0.012 + rnd() * 0.02})`;
        g.beginPath();
        g.arc(rnd() * size, rnd() * size, 10 + rnd() * size * 0.25, 0, Math.PI * 2);
        g.fill();
    }
    return { c, g };
}

/** Concrete: one slab per texture tile (u along, v across), a tooled joint along u = 0 (and v = 0 if `grid`). */
function concreteTexture(grid, seed) {
    const S = 256;
    const { c, g } = noiseCanvas(S, [184, 181, 172], 22, seed);
    g.fillStyle = 'rgba(70,68,62,0.75)';
    g.fillRect(0, 0, 3, S);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(3, 0, 2, S);
    if (grid) {
        g.fillStyle = 'rgba(70,68,62,0.75)';
        g.fillRect(0, 0, S, 3);
    } else {
        // the slab's edges are tooled smooth: a faint line just inside each
        g.fillStyle = 'rgba(90,88,80,0.25)';
        g.fillRect(0, 6, S, 2);
        g.fillRect(0, S - 8, S, 2);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}

/** Red brick pavers, running bond: u along the kerb (one tile = 4 bricks), v across (one tile = 4 courses). */
function brickTexture() {
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#8a8378';           // sand in the joints
    g.fillRect(0, 0, S, S);
    let s = 7;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const bw = S / 4, bh = S / 4;
    for (let row = 0; row < 4; row++) {
        const off = row % 2 ? bw / 2 : 0;
        for (let k = -1; k < 5; k++) {
            const r = 118 + rnd() * 30, gg = 60 + rnd() * 16, b = 50 + rnd() * 12;
            g.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`;
            g.fillRect(k * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
            g.fillStyle = 'rgba(0,0,0,0.08)';
            g.fillRect(k * bw + off + 2, row * bh + bh - 7, bw - 4, 5);
        }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}

/** Mitred left normals (-dz, dx) of a polyline [[x, z], ...] and the cumulative length at each point. */
function frame(pts) {
    const n = pts.length, nx = new Float32Array(n), nz = new Float32Array(n), miter = new Float32Array(n), cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
        let n1x = 0, n1z = 0, n2x = 0, n2z = 0;
        if (i > 0) { const L = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1; n1x = -(p[1] - a[1]) / L; n1z = (p[0] - a[0]) / L; cum[i] = cum[i - 1] + L; }
        if (i < n - 1) { const L = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1; n2x = -(b[1] - p[1]) / L; n2z = (b[0] - p[0]) / L; }
        if (i === 0) { n1x = n2x; n1z = n2z; }
        if (i === n - 1) { n2x = n1x; n2z = n1z; }
        let mx = n1x + n2x, mz = n1z + n2z;
        const ml = Math.hypot(mx, mz) || 1;
        mx /= ml; mz /= ml;
        nx[i] = mx; nz[i] = mz;
        miter[i] = 1 / Math.max(0.5, mx * n1x + mz * n1z);
    }
    return { nx, nz, miter, cum };
}

class Batch {
    static ox = 0;
    static oz = 0;   // (vertices round the origin they're built at: precise far out)
    constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
    get count() { return this.pos.length / 3; }
    v(x, y, z, nx, ny, nz, u, w) { this.pos.push(x - Batch.ox, y + (Batch.ground ? Batch.ground(x, z) : 0), z - Batch.oz); this.nor.push(nx, ny, nz); this.uv.push(u, w); return this.count - 1; }
    quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
    geometry() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
        g.computeBoundingSphere();
        return g;
    }
}

let _materials = null;
/** One set of materials for every Sidewalks (BG's and Ohio's chunks: compiled once). */
function sidewalkMaterials() {
    if (_materials) return _materials;
    const concrete = new THREE.MeshStandardMaterial({ map: concreteTexture(false, 11), roughness: 0.92, metalness: 0 });
    const kerb = new THREE.MeshStandardMaterial({ map: concreteTexture(false, 23), color: 0xf2f0ea, roughness: 0.9, metalness: 0 });
    const plaza = new THREE.MeshStandardMaterial({ map: concreteTexture(true, 37), roughness: 0.92, metalness: 0 });
    const brick = new THREE.MeshStandardMaterial({ map: brickTexture(), roughness: 0.95, metalness: 0 });
    // (the kerb texture's joint line is every metre along, so stretch it out)
    kerb.map.repeat.set(1 / 3, 1);
    for (const m of [concrete, kerb, plaza, brick]) wetMaterial(m);
    return (_materials = { walk: concrete, kerb, plaza, brick });
}

export class Sidewalks {
    constructor() {
        this.root = new THREE.Group();
        this.root.name = 'sidewalks';
        this.cells = [];
        this.stats = { curbs: 0, walks: 0, plazas: 0, triangles: 0, cells: 0 };
        this._hgrid = new Map();         // heightAt: cell -> [quad index]
        this._quads = [];                // [x0, z0, x1, z1, x2, z2, x3, z3, h] (convex, in order)
        this._tris = [];                 // grass blockers (x, z triples)
        this._visAt = new THREE.Vector3(1e9, 0, 0);
    }

    _cell(map, x, z, kind) {
        const C = SIDEWALK_CONFIG.CELL;
        const k = Math.floor(x / C) * 100003 + Math.floor(z / C);
        let c = map.get(k);
        if (!c) map.set(k, (c = { cx: (Math.floor(x / C) + 0.5) * C, cz: (Math.floor(z / C) + 0.5) * C, b: {} }));
        return c.b[kind] || (c.b[kind] = new Batch());
    }

    _addQuad(x0, z0, x1, z1, x2, z2, x3, z3, h) {
        const i = this._quads.length;
        this._quads.push([x0, z0, x1, z1, x2, z2, x3, z3, h]);
        this._tris.push(x0, z0, x1, z1, x2, z2, x0, z0, x2, z2, x3, z3);
        const H = SIDEWALK_CONFIG.HCELL;
        const minX = Math.min(x0, x1, x2, x3), maxX = Math.max(x0, x1, x2, x3), minZ = Math.min(z0, z1, z2, z3), maxZ = Math.max(z0, z1, z2, z3);
        for (let a = Math.floor(minX / H); a <= Math.floor(maxX / H); a++) {
            for (let b = Math.floor(minZ / H); b <= Math.floor(maxZ / H); b++) {
                const k = a * 100003 + b;
                let l = this._hgrid.get(k);
                if (!l) this._hgrid.set(k, (l = []));
                l.push(i);
            }
        }
    }

    /**
     * A ribbon along `pts` from offset o0 to o1 (left of travel) with its top at `h(i)`, sides down to the ground.
     * u runs along (metres / uScale), v across ((o - o0) / vScale).
     */
    _ribbon(map, kind, pts, o0, o1, h, uScale, vScale, sides, hq) {
        const { nx, nz, miter, cum } = frame(pts);
        const n = pts.length;
        let prev = null;
        for (let i = 0; i < n; i++) {
            const [x, z] = pts[i];
            const m = miter[i];
            const a0 = typeof o0 === 'function' ? o0(i) : o0, a1 = typeof o1 === 'function' ? o1(i) : o1;
            const lx = x + nx[i] * a0 * m, lz = z + nz[i] * a0 * m, rx = x + nx[i] * a1 * m, rz = z + nz[i] * a1 * m;
            const y = h(i);
            const B = this._cell(map, x, z, kind);
            const u = cum[i] / uScale;
            const cur = { B, lx, lz, rx, rz, y, u, a0, a1, nx: nx[i], nz: nz[i] };
            if (prev) {
                // each segment is its own quads in the cell its start lies in (cells don't share vertices)
                const P = prev.B;
                const v0 = 0, v1 = (prev.a1 - prev.a0) / vScale, w1 = (cur.a1 - cur.a0) / vScale;
                const t0 = P.v(prev.lx, prev.y, prev.lz, 0, 1, 0, prev.u, v0), t1 = P.v(prev.rx, prev.y, prev.rz, 0, 1, 0, prev.u, v1);
                const t2 = P.v(cur.rx, cur.y, cur.rz, 0, 1, 0, cur.u, w1), t3 = P.v(cur.lx, cur.y, cur.lz, 0, 1, 0, cur.u, v0);
                P.quad(t0, t1, t2, t3);
                if (sides) {
                    // the strip's two long edges, down to just under the ground
                    for (const [ax, az, bx, bz, s] of [[prev.lx, prev.lz, cur.lx, cur.lz, -1], [prev.rx, prev.rz, cur.rx, cur.rz, 1]]) {
                        const fx = s * prev.nx, fz = s * prev.nz;
                        const s0 = P.v(ax, prev.y, az, fx, 0, fz, prev.u, 0), s1 = P.v(bx, cur.y, bz, fx, 0, fz, cur.u, 0);
                        const s2 = P.v(bx, -0.03, bz, fx, 0, fz, cur.u, 0.08), s3 = P.v(ax, -0.03, az, fx, 0, fz, prev.u, 0.08);
                        if (s < 0) P.quad(s0, s1, s2, s3); else P.quad(s0, s3, s2, s1);
                    }
                }
                if (hq) this._addQuad(prev.lx, prev.lz, prev.rx, prev.rz, cur.rx, cur.rz, cur.lx, cur.lz, Math.min(prev.y, cur.y));
            }
            prev = cur;
        }
        // square ends
        if (sides && n >= 2) {
            for (const i of [0, n - 1]) {
                const [x, z] = pts[i];
                const a0 = typeof o0 === 'function' ? o0(i) : o0, a1 = typeof o1 === 'function' ? o1(i) : o1;
                const lx = x + nx[i] * a0, lz = z + nz[i] * a0, rx = x + nx[i] * a1, rz = z + nz[i] * a1;
                const y = h(i), B = this._cell(map, x, z, kind);
                const dir = i === 0 ? -1 : 1;
                const fx = dir * nz[i], fz = -dir * nx[i];   // along the strip, outwards
                const e0 = B.v(lx, y, lz, fx, 0, fz, 0, 0), e1 = B.v(rx, y, rz, fx, 0, fz, 0.5, 0);
                const e2 = B.v(rx, -0.03, rz, fx, 0, fz, 0.5, 0.08), e3 = B.v(lx, -0.03, lz, fx, 0, fz, 0, 0.08);
                if (dir > 0) B.quad(e0, e1, e2, e3); else B.quad(e0, e3, e2, e1);
            }
        }
    }

    /** A kerb along `pts` (the street on the right): road face at the line, its back sloping into the lawn. */
    _kerb(map, pts, flags = 0) {
        const C = SIDEWALK_CONFIG;
        const { nx, nz, miter, cum } = frame(pts);
        const n = pts.length, total = cum[n - 1];
        const closed = n > 2 && Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) < 0.3;
        // profile across (offset out from the road, height): the face, a rounded nose, the top, the back
        const prof = [[0, -0.02], [0, C.KERB_H - 0.025], [0.025, C.KERB_H], [C.KERB_W, C.KERB_H], [C.KERB_BACK, 0.01]];
        const pn = [[-1, 0], [-1, 0.2], [-0.4, 1], [0.2, 1], [0.7, 0.7]];
        // (flags: 1 the start carries on into the next piece, 2 the end: no ramp there)
        const hAt = (s) => closed ? 1 : Math.max(0.12, Math.min(1, flags & 1 ? 1 : s / C.KERB_DROP, flags & 2 ? 1 : (total - s) / C.KERB_DROP));
        let prev = null;
        for (let i = 0; i < n; i++) {
            const [x, z] = pts[i], m = miter[i];
            const k = hAt(cum[i]);
            const ring = prof.map(([o, y]) => [x + nx[i] * o * m, y * k, z + nz[i] * o * m]);
            const B = this._cell(map, x, z, 'kerb');
            const cur = { B, ring, u: cum[i] / 1.0, nx: nx[i], nz: nz[i] };
            if (prev) {
                const P = prev.B;
                for (let j = 0; j + 1 < prof.length; j++) {
                    const [ax, ay] = pn[j];
                    const l = Math.hypot(ax, ay);
                    const nxa = (prev.nx * ax) / l, nya = ay / l, nza = (prev.nz * ax) / l;
                    const a = P.v(...prev.ring[j], nxa, nya, nza, prev.u, j * 0.2), b = P.v(...prev.ring[j + 1], nxa, nya, nza, prev.u, (j + 1) * 0.2);
                    const c = P.v(...cur.ring[j + 1], nxa, nya, nza, cur.u, (j + 1) * 0.2), d = P.v(...cur.ring[j], nxa, nya, nza, cur.u, j * 0.2);
                    P.quad(a, b, c, d);
                }
                const [p0, , , p3] = [prev.ring[0], 0, 0, prev.ring[3]];
                this._addQuad(p0[0], p0[2], p3[0], p3[2], cur.ring[3][0], cur.ring[3][2], cur.ring[0][0], cur.ring[0][2], Math.min(prev.ring[3][1], cur.ring[3][1]));
                // the back slope keeps grass off too
                this._tris.push(prev.ring[3][0], prev.ring[3][2], prev.ring[4][0], prev.ring[4][2], cur.ring[4][0], cur.ring[4][2]);
            }
            prev = cur;
        }
    }

    /**
     * @param {(x: number, z: number) => number} [ground] the terrain's height (terrain.js): everything is draped over it
     * @param {{x: number, z: number}} [origin] vertices are kept round this (root moved there): out in Ohio
     */
    build(data, ground = null, origin = null) {
        this._ground = ground || (() => 0);
        const C = SIDEWALK_CONFIG;
        const map = new Map();
        const line = (flat, stride = 2) => { const p = []; for (let i = 0; i + 1 < flat.length; i += stride) p.push([flat[i] / 10, flat[i + 1] / 10]); return p; };
        Batch.ground = this._ground;   // (every vertex is raised by the ground under it)
        Batch.ox = origin ? origin.x : 0; Batch.oz = origin ? origin.z : 0;
        const curbs = data.curbs || [];
        for (let i = 0; i < curbs.length; i++) {
            const pts = line(curbs[i]);
            if (pts.length < 2) continue;
            this._kerb(map, pts, data.curbFlags ? data.curbFlags[i] : 0);
            this.stats.curbs++;
        }
        for (const flat of data.walks || []) {
            const pts = line(flat);
            if (pts.length < 2) continue;
            this._ribbon(map, 'walk', pts, -C.WALK_W / 2, C.WALK_W / 2, () => C.WALK_H, C.JOINT, C.WALK_W, true, true);
            this.stats.walks++;
        }
        for (const flat of data.plazas || []) {
            const pts = line(flat, 3);
            const depth = [];
            for (let i = 2; i < flat.length; i += 3) depth.push(flat[i] / 10);
            if (pts.length < 2) continue;
            // (the strip starts at the back of the kerb: overlap it a little so there's no slot between)
            const brick = (i) => Math.min(C.BRICK_W, depth[i]);
            this._ribbon(map, 'brick', pts, -0.04, brick, () => C.PLAZA_H, 0.9, 0.45, false, true);   // 4 x 0.225 m bricks, 0.11 m courses
            this._ribbon(map, 'plaza', pts, brick, (i) => Math.max(brick(i) + 0.05, depth[i]), () => C.PLAZA_H, C.JOINT, C.JOINT, true, true);
            this.stats.plazas++;
        }

        Batch.ground = null;
        Batch.ox = Batch.oz = 0;
        this.materials = sidewalkMaterials();

        for (const c of map.values()) {
            const group = new THREE.Group();
            for (const [kind, B] of Object.entries(c.b)) {
                if (!B.count) continue;
                const mesh = new THREE.Mesh(B.geometry(), this.materials[kind]);
                mesh.name = 'sidewalk_' + kind;
                mesh.receiveShadow = true;
                mesh.castShadow = false;
                mesh.matrixAutoUpdate = false;
                group.add(mesh);
                this.stats.triangles += B.idx.length / 3;
            }
            group.matrixAutoUpdate = false;
            this.root.add(group);
            this.cells.push({ group, cx: c.cx, cz: c.cz });
        }
        this.stats.cells = this.cells.length;
        if (origin) this.root.position.set(origin.x, 0, origin.z);
        this.root.updateMatrix();
        this.root.matrixAutoUpdate = false;
        return this;
    }

    /** Hide cells wholly past the view distance (only re-checked once the camera has moved a few metres). */
    update(camPos, viewDistance) {
        if (this._visAt.distanceToSquared(camPos) < 16 && this._visDist === viewDistance) return;
        this._visAt.copy(camPos);
        this._visDist = viewDistance;
        const r = SIDEWALK_CONFIG.CELL * 0.7072;
        const far = Math.min(SIDEWALK_CONFIG.SHOW_DIST, viewDistance);
        for (const c of this.cells) c.group.visible = Math.hypot(c.cx - camPos.x, c.cz - camPos.z) - r <= far;
    }

    /** The kerb / sidewalk top under (x, z) above the ground (0 off them). */
    heightAt(x, z) {
        const H = SIDEWALK_CONFIG.HCELL;
        const l = this._hgrid.get(Math.floor(x / H) * 100003 + Math.floor(z / H));
        if (!l) return 0;
        let best = 0;
        for (const i of l) {
            const q = this._quads[i];
            if (q[8] <= best) continue;
            // inside the convex quad: same side of all four edges
            let pos = 0, neg = 0;
            for (let e = 0; e < 4; e++) {
                const ax = q[e * 2], az = q[e * 2 + 1], bx = q[((e + 1) % 4) * 2], bz = q[((e + 1) % 4) * 2 + 1];
                const c = (bx - ax) * (z - az) - (bz - az) * (x - ax);
                if (c > 1e-9) pos++; else if (c < -1e-9) neg++;
            }
            if (!(pos && neg)) best = q[8];
        }
        return best;
    }

    /** Flat (x, z) triangles under every kerb and sidewalk, for the grass mask. */
    blockerTriangles() { return new Float32Array(this._tris); }

    /** Frees the geometry (the materials are shared). */
    dispose() {
        for (const c of this.cells) for (const m of c.group.children) m.geometry.dispose();
        if (this.root.parent) this.root.parent.remove(this.root);
    }
}

/**
 * Ohio's kerbs and sidewalks (outside Bowling Green), from mapohio/sidewalks/ (tools/ohio/buildOhioSidewalks.mjs,
 * this file's format per chunk), streamed by ohioChunks.js: each chunk within 1 km whose ground is here is a Sidewalks
 * of its own round its centre, dropped past 1.7 km; its grass blockers go to the grass as a set of their own.
 *
 *   const osw = new OhioSidewalks({ grass: () => grassSystem });  osw.ground = groundY; osw.terrain = terrain;
 *   await osw.init();  scene.add(osw.root);  osw.update(x, z, cameraPosition, viewDistance) each frame;  osw.heightAt(x, z)
 */
export class OhioSidewalks extends OhioChunks {
    constructor({ ground = null, terrain = null, grass = null, baseUrl = '/mapohio/sidewalks/' } = {}) {
        super({ baseUrl, load: 1000, drop: 1700, name: 'ohioSidewalks' });
        Object.assign(this, { ground, terrain, grass });
    }

    ready(cx, cz) {
        const T = this.terrain, C = this.chunk;
        if (!T || !T.groundReadyAt) return true;
        for (const [a, b] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) if (!T.groundReadyAt((cx + a) * C, (cz + b) * C)) return false;
        return true;
    }

    _grassSet(k, tris) {
        const g = this.grass && this.grass();
        if (g && g.setBlockerSet) g.setBlockerSet('ohiosw:' + k, tris);
    }

    make(data, origin, k) {
        const sw = new Sidewalks().build(data, this.ground, origin);
        this._grassSet(k, sw.blockerTriangles());
        return sw;
    }

    dropped(k) { this._grassSet(k, null); }

    /** The kerb / sidewalk top under (x, z) above the ground (0 off them). */
    heightAt(x, z) {
        if (!this.built.size) return 0;
        const C = this.chunk, cx = Math.floor(x / C), cz = Math.floor(z / C);
        let h = 0;
        // (a chunk's lines start in it but reach up to ~200 m out)
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
            const sw = this.built.get((cx + a) + ',' + (cz + b));
            if (sw) h = Math.max(h, sw.heightAt(x, z));
        }
        return h;
    }
}
