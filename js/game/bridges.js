/**
 * js/game/bridges.js
 *
 * The town's bridges as structures (terrain.js Terrain.bridges: every OSM bridge, decks running straight between
 * their embankment tops, approach ramps down to the drawn ground). The map's own road is laid on the deck
 * (mapPartParse.js putOnTerrain); this draws what holds it up:
 *   - the slab under the deck, its fascias, and the concrete strip from the road's edge out to them
 *   - parapets along both edges (concrete on road and rail bridges, a steel railing on footbridges)
 *   - retaining walls down to the ground along the approach ramps, abutment walls under each end
 *   - piers (a cap beam on columns) every PIER_SPAN or so, moved along to stand clear of any road underneath and
 *     left out where there's no room, with colliders
 * Merged into one mesh per CELL and material.
 *
 *   const br = new Bridges(terrain, { roadsAt, spatialGrid });  scene.add(br.root);  br.update(cameraPos, viewDistance)
 *   roadsAt(x, z, bridge) -> true where a road (other than this bridge's own) runs under (x, z)
 */
import * as THREE from 'three';

export const BRIDGE_CONFIG = {
    CELL: 800,
    SLAB: { road: 1.15, rail: 1.4, foot: 0.55 },     // m: deck thickness
    PARAPET_H: 0.85, PARAPET_T: 0.32,
    RAIL_H: 1.1,
    EDGE: 0.35,                                      // m: slab out past the road's edge
    PIER_SPAN: 24,                                   // m between piers
    PIER_CLEAR: 2.2,                                 // m: no pier where the deck is this close to the ground
    COLUMN_R: 0.45,
    SHOW_DIST: 2600,
    DROP_DIST: 4200                                  // m: a streamed cell this far off is dropped (built again when near)
};

class Batch {
    constructor() { this.pos = []; this.nor = []; this.idx = []; }
    get count() { return this.pos.length / 3; }
    /** A quad a, b, c, d (each [x, y, z], counter-clockwise seen from the front) with its own flat normal. */
    quad(a, b, c, d) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        const i = this.count;
        for (const p of [a, b, c, d]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(nx, ny, nz); }
        this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    /** An axis-free box from its 8 corners: bottom a b c d, top e f g h (counter-clockwise from above). */
    box8(a, b, c, d, e, f, g, h) {
        this.quad(e, f, g, h);           // top
        this.quad(d, c, b, a);           // bottom
        this.quad(a, b, f, e); this.quad(b, c, g, f); this.quad(c, d, h, g); this.quad(d, a, e, h);
    }
    /** A vertical cylinder (columns). */
    cyl(x, z, r, y0, y1, seg = 10) {
        for (let k = 0; k < seg; k++) {
            const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
            const p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
            this.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]]);
        }
    }
    /** (ox, oz: the vertices round that point, for a mesh placed there: precise far from the origin) */
    geometry(ox = 0, oz = 0) {
        const g = new THREE.BufferGeometry();
        const pos = ox || oz ? this.pos.map((v, i) => (i % 3 === 0 ? v - ox : i % 3 === 2 ? v - oz : v)) : this.pos;
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
        g.computeBoundingSphere();
        return g;
    }
}

function concreteTexture() {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#a9a69e';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2600; i++) {
        const v = 150 + Math.random() * 40 | 0;
        g.fillStyle = `rgba(${v},${v - 3},${v - 8},${0.05 + Math.random() * 0.12})`;
        g.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class Bridges {
    /**
     * staticBox: the bridges in it are built now, once (Bowling Green's, terrain.js coarseBox); every other one (Toledo's,
     * the rest of Ohio's, as terrain tiles bring them: add()) is built per CELL when the camera comes within SHOW_DIST and
     * dropped again past DROP_DIST, its vertices round its cell's centre (precise far out), its piers clear of the roads
     * and railways listed under it (tools/ohio/buildOhioBridges.mjs).
     */
    constructor(terrain, { roadsAt = null, spatialGrid = null, staticBox = null } = {}) {
        this.terrain = terrain;
        this.root = new THREE.Group();
        this.root.name = 'bridges';
        this.cells = [];
        this.stats = { bridges: 0, piers: 0, skippedPiers: 0, triangles: 0, dynamicCells: 0 };
        this.spatialGrid = spatialGrid;
        this.dyn = new Map();   // cell key -> { cx, cz, list, group, colliders }
        const inStatic = (b) => !staticBox || (b.x[0] >= staticBox.x0 && b.x[0] <= staticBox.x1 && b.z[0] >= staticBox.z0 && b.z[0] <= staticBox.z1);
        const C = BRIDGE_CONFIG;
        const cells = new Map();
        const cellOf = (x, z) => {
            const k = Math.floor(x / C.CELL) * 100003 + Math.floor(z / C.CELL);
            let c = cells.get(k);
            if (!c) cells.set(k, (c = { concrete: new Batch(), steel: new Batch(), cx: (Math.floor(x / C.CELL) + 0.5) * C.CELL, cz: (Math.floor(z / C.CELL) + 0.5) * C.CELL }));
            return c;
        };
        const ground = (x, z) => terrain.heightAt(x, z);
        const later = [];
        for (const b of terrain.bridges || []) {
            if (!inStatic(b)) { later.push(b); continue; }
            try { this._build(b, cellOf(b.x[0], b.z[0]), ground, roadsAt, spatialGrid); } catch (e) { console.warn('[Bridges] skipped', b.name, e); }
            this.stats.bridges++;
        }
        const tex = concreteTexture();
        const concrete = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.92, metalness: 0 });
        const steel = new THREE.MeshStandardMaterial({ color: 0x6d7378, roughness: 0.5, metalness: 0.6 });
        this.mats = { concrete, steel };
        for (const c of cells.values()) {
            const group = new THREE.Group();
            for (const [batch, mat] of [[c.concrete, concrete], [c.steel, steel]]) {
                if (!batch.idx.length) continue;
                if (mat === concrete) this._boxUV(batch);
                const m = new THREE.Mesh(batch.geometry(), mat);
                m.castShadow = true;
                m.receiveShadow = true;
                m.matrixAutoUpdate = false;
                group.add(m);
                this.stats.triangles += batch.idx.length / 3;
            }
            group.userData.cx = c.cx;
            group.userData.cz = c.cz;
            group.matrixAutoUpdate = false;
            this.cells.push(group);
            this.root.add(group);
        }
        this.root.matrixAutoUpdate = false;
        this.root.updateMatrixWorld(true);
        this.add(later);
    }

    /** Bridges to build when the camera comes near (terrain.js onBridges: Toledo's, the rest of Ohio's). */
    add(list) {
        const C = BRIDGE_CONFIG.CELL;
        for (const b of list) {
            const cx = Math.floor(b.x[0] / C), cz = Math.floor(b.z[0] / C), k = cx * 100003 + cz;
            let c = this.dyn.get(k);
            if (!c) this.dyn.set(k, (c = { cx: (cx + 0.5) * C, cz: (cz + 0.5) * C, list: [], group: null, colliders: [] }));
            c.list.push(b);
            if (c.group) this._dropCell(c);   // (built without it: again, with it, next update)
        }
    }

    _buildCell(c) {
        const cell = { concrete: new Batch(), steel: new Batch(), colliders: c.colliders };
        const ground = (x, z) => this.terrain.heightAt(x, z);
        for (const b of c.list) {
            try { this._build(b, cell, ground, null, this.spatialGrid); } catch (e) { console.warn('[Bridges] skipped', b.name, e); }
        }
        const group = new THREE.Group();
        group.position.set(c.cx, 0, c.cz);
        for (const [batch, mat] of [[cell.concrete, this.mats.concrete], [cell.steel, this.mats.steel]]) {
            if (!batch.idx.length) continue;
            if (mat === this.mats.concrete) this._boxUV(batch, c.cx, c.cz);
            const m = new THREE.Mesh(batch.geometry(c.cx, c.cz), mat);
            m.castShadow = true;
            m.receiveShadow = true;
            m.matrixAutoUpdate = false;
            group.add(m);
        }
        group.userData.cx = c.cx;
        group.userData.cz = c.cz;
        group.matrixAutoUpdate = false;
        group.updateMatrix();
        this.root.add(group);
        group.updateMatrixWorld(true);
        c.group = group;
        this.stats.dynamicCells++;
    }

    _dropCell(c) {
        if (c.group) {
            c.group.removeFromParent();
            c.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
            c.group = null;
            this.stats.dynamicCells--;
        }
        if (this.spatialGrid && this.spatialGrid.removeStatic) for (const e of c.colliders) this.spatialGrid.removeStatic(e);
        c.colliders.length = 0;
    }

    /** Box-projected texture coordinates (3 m per repeat) for the concrete (round ox, oz: small numbers far out). */
    _boxUV(batch, ox = 0, oz = 0) {
        const uv = [];
        for (let i = 0; i < batch.count; i++) {
            const x = batch.pos[i * 3] - ox, y = batch.pos[i * 3 + 1], z = batch.pos[i * 3 + 2] - oz;
            const nx = Math.abs(batch.nor[i * 3]), ny = Math.abs(batch.nor[i * 3 + 1]);
            if (ny > 0.7) uv.push(x / 3, z / 3); else if (nx > 0.7) uv.push(z / 3, y / 3); else uv.push(x / 3, y / 3);
        }
        batch.uv = uv;
        const geometry = batch.geometry.bind(batch);
        batch.geometry = (gx = 0, gz = 0) => { const g = geometry(gx, gz); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g; };
    }

    /** The centre line at distance s (past the ends, straight on along the end segments), its direction and its left. */
    _at(b, s) {
        const n = b.x.length;
        let i = 1;
        if (s >= b.len) i = n - 1;
        else if (s > 0) while (i < n - 1 && b.s[i] < s) i++;
        const ax = b.x[i - 1], az = b.z[i - 1], dx = b.x[i] - ax, dz = b.z[i] - az, L = Math.hypot(dx, dz) || 1;
        const t = (s - b.s[i - 1]) / L;
        const ux = dx / L, uz = dz / L;
        return { x: ax + dx * t, z: az + dz * t, ux, uz, lx: -uz, lz: ux };
    }

    _build(b, cell, ground, roadsAt, spatialGrid) {
        const C = BRIDGE_CONFIG;
        const D = C.SLAB[b.kind] || 1;
        const hw = b.w / 2, edge = hw + C.EDGE;
        const cc = cell.concrete, st = cell.steel;
        // (piers clear of what passes underneath: the town's street map, or the roads / railways listed under the bridge)
        const ra = roadsAt || (b.under ? (x, z) => b.under.some(([ax, az, bx, bz, hw]) => {
            const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
            return Math.hypot(ax + dx * t - x, az + dz * t - z) <= hw;
        }) : null);
        const s0 = -b.extA, s1 = b.len + b.extB;
        // stations along it: every <= 3 m, and exactly at the span's ends
        const S = [];
        for (let s = s0; s < s1; s += 3) S.push(s);
        S.push(s1, 0, b.len);
        S.sort((p, q) => p - q);
        const st2 = S.filter((s, k) => k === 0 || s - S[k - 1] > 0.05);
        const P = st2.map((s) => {
            const a = this._at(b, s);
            return { s, ...a, y: b.deck(s), span: s >= -0.01 && s <= b.len + 0.01 };
        });
        const side = (p, off, y) => [p.x + p.lx * off, y, p.z + p.lz * off];
        for (let k = 1; k < P.length; k++) {
            const p = P[k - 1], q = P[k];
            const spanSeg = p.s >= -0.01 && q.s <= b.len + 0.01;
            for (const sg of [1, -1]) {
                // the concrete strip from the road's edge out to the parapet (the road may stop short of the parapet)
                const o0 = sg * (hw - 0.4), o1 = sg * edge;
                const a = side(p, o0, p.y + 0.03), bq = side(q, o0, q.y + 0.03), c = side(q, o1, q.y + 0.03), d = side(p, o1, p.y + 0.03);
                if (sg > 0) cc.quad(a, bq, c, d); else cc.quad(d, c, bq, a);
                // the outside face: the fascia over the span, a retaining wall down to the ground along a ramp
                const bot = (r) => (spanSeg ? r.y - D : Math.min(r.y - D, ground(r.x + r.lx * o1, r.z + r.lz * o1) - 0.4));
                const f0 = side(p, o1, bot(p)), f1 = side(q, o1, bot(q)), f2 = side(q, o1, q.y + 0.03), f3 = side(p, o1, p.y + 0.03);
                if (sg > 0) cc.quad(f3, f2, f1, f0); else cc.quad(f0, f1, f2, f3);
                // parapet / railing along the edge
                if (b.kind === 'foot') {
                    const r0 = side(p, sg * (edge - 0.05), p.y + C.RAIL_H), r1 = side(q, sg * (edge - 0.05), q.y + C.RAIL_H);
                    const t = 0.05;
                    st.box8([r0[0] - t, r0[1] - t, r0[2] - t], [r1[0] - t, r1[1] - t, r1[2] - t], [r1[0] + t, r1[1] - t, r1[2] + t], [r0[0] + t, r0[1] - t, r0[2] + t],
                        [r0[0] - t, r0[1] + t, r0[2] - t], [r1[0] - t, r1[1] + t, r1[2] - t], [r1[0] + t, r1[1] + t, r1[2] + t], [r0[0] + t, r0[1] + t, r0[2] + t]);
                    const m0 = side(p, sg * (edge - 0.05), p.y + C.RAIL_H * 0.5), m1 = side(q, sg * (edge - 0.05), q.y + C.RAIL_H * 0.5);
                    st.quad(m0, m1, [m1[0], m1[1] + 0.06, m1[2]], [m0[0], m0[1] + 0.06, m0[2]]);
                    st.cyl(r0[0], r0[2], 0.04, p.y, p.y + C.RAIL_H, 6);
                } else {
                    const i0 = sg * (edge - C.PARAPET_T), o = sg * edge, H = C.PARAPET_H;
                    const A = side(p, i0, p.y + 0.03), B = side(q, i0, q.y + 0.03), Cc = side(q, o, q.y + 0.03), Dd = side(p, o, p.y + 0.03);
                    const up = (v) => [v[0], v[1] + H, v[2]];
                    if (sg > 0) cc.box8(A, B, Cc, Dd, up(A), up(B), up(Cc), up(Dd));
                    else cc.box8(Dd, Cc, B, A, up(Dd), up(Cc), up(B), up(A));
                }
            }
            if (spanSeg) {
                // the slab's underside
                const a = side(p, -edge, p.y - D), bq = side(q, -edge, q.y - D), c = side(q, edge, q.y - D), d = side(p, edge, p.y - D);
                cc.quad(d, c, bq, a);
            }
        }
        // abutment walls under each end of the span, down into the ground
        for (const [s, face] of [[0, 1], [b.len, -1]]) {
            const p = { ...this._at(b, s), y: b.deck(s) };
            const L = side(p, -edge, 0), R = side(p, edge, 0);
            const gL = ground(L[0], L[2]), gR = ground(R[0], R[2]);
            const lowest = Math.min(gL, gR, ground(p.x + p.ux * face * 3, p.z + p.uz * face * 3)) - 0.6;
            const q = [[L[0], lowest, L[2]], [R[0], lowest, R[2]], [R[0], p.y - D + 0.01, R[2]], [L[0], p.y - D + 0.01, L[2]]];
            if (face > 0) cc.quad(q[0], q[1], q[2], q[3]); else cc.quad(q[3], q[2], q[1], q[0]);
        }
        // piers
        if (b.len > C.PIER_SPAN * 1.2) {
            const n = Math.round(b.len / C.PIER_SPAN) - 1;
            for (let k = 1; k <= n; k++) {
                const want = (b.len * k) / (n + 1);
                let placed = false;
                for (const shift of [0, 2, -2, 4, -4, 6, -6, 8, -8]) {
                    const s = want + shift;
                    if (s < 4 || s > b.len - 4) continue;
                    const p = { ...this._at(b, s), y: b.deck(s) };
                    const cols = Math.max(1, Math.round(b.w / 6));
                    const offs = [];
                    for (let j = 0; j < cols; j++) offs.push(cols === 1 ? 0 : -hw + 1 + ((b.w - 2) * j) / (cols - 1));
                    const bottom = p.y - D;
                    let ok = true, lo = Infinity;
                    for (const o of offs) {
                        const x = p.x + p.lx * o, z = p.z + p.lz * o, g = ground(x, z);
                        lo = Math.min(lo, g);
                        if (bottom - g < C.PIER_CLEAR || (ra && ra(x, z, b))) { ok = false; break; }
                    }
                    if (!ok) continue;
                    // cap beam across the deck, columns down to the ground
                    const capT = 0.9, half = 0.6;
                    const corner = (o, a, y) => [p.x + p.lx * o + p.ux * a, y, p.z + p.lz * o + p.uz * a];
                    cc.box8(corner(-edge, -half, bottom - capT), corner(-edge, half, bottom - capT), corner(edge, half, bottom - capT), corner(edge, -half, bottom - capT),
                        corner(-edge, -half, bottom), corner(-edge, half, bottom), corner(edge, half, bottom), corner(edge, -half, bottom));
                    for (const o of offs) {
                        const x = p.x + p.lx * o, z = p.z + p.lz * o;
                        cc.cyl(x, z, C.COLUMN_R, ground(x, z) - 0.4, bottom - capT + 0.02);
                        if (spatialGrid && typeof spatialGrid.insertStatic === 'function') {
                            const r = C.COLUMN_R + 0.05, box = new THREE.Box3(new THREE.Vector3(x - r, lo - 1, z - r), new THREE.Vector3(x + r, bottom, z + r));
                            const e = spatialGrid.insertStatic(`bridge_pier_${Math.round(x)}_${Math.round(z)}`, box, { type: 'building', isBuilding: true, height: bottom - lo, worldBox: box });
                            if (cell.colliders) cell.colliders.push(e);   // (a streamed cell's: dropped with it)
                        }
                    }
                    this.stats.piers++;
                    placed = true;
                    break;
                }
                if (!placed) this.stats.skippedPiers++;
            }
        }
    }

    /** Hides cells far beyond the view. */
    update(cameraPos, viewDistance = Infinity) {
        // (range fog: what's past viewDistance is all fog; 1.75 with three.js's depth fog, see realBuildings.js)
        const far = Math.min(BRIDGE_CONFIG.SHOW_DIST, viewDistance * (globalThis.__RANGE_FOG__ === false ? 1.75 : 1)) + BRIDGE_CONFIG.CELL * 0.71;
        for (const g of this.cells) g.visible = Math.hypot(g.userData.cx - cameraPos.x, g.userData.cz - cameraPos.z) < far;
        // streamed cells: a couple built per call as you come near (nearest first), dropped well past
        const near = [];
        for (const c of this.dyn.values()) {
            const d = Math.hypot(c.cx - cameraPos.x, c.cz - cameraPos.z);
            if (c.group) {
                if (d > BRIDGE_CONFIG.DROP_DIST) this._dropCell(c);
                else c.group.visible = d < far;
            } else if (d < BRIDGE_CONFIG.SHOW_DIST + BRIDGE_CONFIG.CELL) near.push([d, c]);
        }
        near.sort((a, b) => a[0] - b[0]);
        for (const [, c] of near.slice(0, 2)) this._buildCell(c);
    }
}

/**
 * roadsAt for Bridges from streetMap.json (roads as centre lines with a class): true within a road's half width
 * (+ a margin) of (x, z), leaving out the bridge's own road (the stretch of it inside its own corridor).
 */
export function roadsAtFromStreetMap(data, terrain) {
    const HW = [7.5, 7, 6.5, 6, 5.5, 4.5, 4.5, 3.5, 3.5];   // by data.classes order: motorway .. service
    const C = 40, grid = new Map();
    for (const r of data.roads || []) {
        const hw = (HW[r.c] || 4) + 1.5;
        for (let i = 2; i + 1 < r.p.length; i += 2) {
            const seg = [r.p[i - 2], r.p[i - 1], r.p[i], r.p[i + 1], hw];
            const x0 = Math.min(seg[0], seg[2]) - hw, x1 = Math.max(seg[0], seg[2]) + hw, z0 = Math.min(seg[1], seg[3]) - hw, z1 = Math.max(seg[1], seg[3]) + hw;
            for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) {
                const k = gx * 100003 + gz;
                let l = grid.get(k);
                if (!l) grid.set(k, (l = []));
                l.push(seg);
            }
        }
    }
    return (x, z, bridge) => {
        for (const sg of grid.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) || []) {
            const [ax, az, bx, bz, hw] = sg, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
            if (Math.hypot(x - ax - dx * t, z - az - dz * t) > hw) continue;
            // the bridge's own road runs along under its own deck: not in the way
            if (bridge) {
                const m = terrain.deckAt((ax + bx) / 2, (az + bz) / 2, 1);
                if (m && m.b === bridge) continue;
            }
            return true;
        }
        return false;
    };
}
