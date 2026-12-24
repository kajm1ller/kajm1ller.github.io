/**
 * js/game/roadMarkings.js
 *
 * The town's road markings (US style: yellow centre lines, white lane dashes, edge lines, stop bars), drawn from
 * data/roadMarkings.json (baked by tools/buildRoadMarkings.mjs) as thin ribbons a few centimetres over the asphalt,
 * merged into one mesh per cell. OSM2World's own white dashes are left out of the map (mapLoader.js `dropDashes`).
 *
 *   const rm = new RoadMarkings();
 *   rm.build(data, heightAt)    heightAt(x, z, fromY) -> the deck's height under (x, fromY, z), for bridges and ramps
 *   scene.add(rm.root)
 */
import * as THREE from 'three';
import { wetMaterial } from './wetGround.js';
import { OhioChunks } from './ohioChunks.js';

let _mat = null;   // (one material for BG's markings and every Ohio chunk: compiled once)

export const MARKING_CONFIG = {
    LIFT: 0.03,            // m above the road surface
    CELL: 500,             // m: merge cell
    SHOW_DIST: 420,        // m: cells further than this aren't drawn (a 12 cm line is a quarter of a pixel by then)
    DASH: 3, GAP: 9,       // m: a lane line's dash and the gap after it (US: 10 ft / 30 ft)
    WIDTH: [0.12, 0.12, 0.12, 0.12, 0.45],   // per kind: white, white dashed, yellow, yellow dashed, stop bar
    COLORS: [0xe6e6de, 0xe6e6de, 0xe0ad1c, 0xe0ad1c, 0xe6e6de]
};

export class RoadMarkings {
    constructor() {
        this.root = new THREE.Group();
        this.root.name = 'road_markings';
        this.stats = { lines: 0, quads: 0, cells: 0 };
    }

    /**
     * @param {{ lines: number[][] }} data [kind, elevated, x0, z0, x1, z1, ...] in decimetres
     * @param {(x: number, z: number, fromY: number) => number|null} [heightAt] the surface under a point, for elevated lines
     */
    /**
     * @param heightAt (x, z, fromY) -> the drawn surface under (x, fromY, z) or null (for lines on bridges / ramps)
     * @param ground (x, z) -> the terrain's height (terrain.js): lines on the ground follow it, split every few metres
     */
    build(data, heightAt = null, ground = null, origin = null) {
        this._ground = ground;
        const ox = origin ? origin.x : 0, oz = origin ? origin.z : 0;   // (vertices round origin: precise far out)
        const C = MARKING_CONFIG;
        const cells = new Map();
        const cellOf = (x, z) => {
            const k = Math.floor(x / C.CELL) * 100003 + Math.floor(z / C.CELL);
            let c = cells.get(k);
            if (!c) cells.set(k, (c = { pos: [], col: [], idx: [], x0: Math.floor(x / C.CELL) * C.CELL, z0: Math.floor(z / C.CELL) * C.CELL }));
            return c;
        };
        const col = C.COLORS.map((h) => new THREE.Color(h));
        for (const line of data.lines || []) {
            const kind = line[0], elevated = line[1] === 1;
            let pts = [];
            for (let i = 2; i + 1 < line.length; i += 2) pts.push([line[i] / 10, 0, line[i + 1] / 10]);
            if (pts.length < 2) continue;
            if (elevated && heightAt) this._lift(pts, heightAt);
            else if (ground) { pts = onGround(pts, ground); }
            const pieces = kind === 1 || kind === 3 ? dashes(pts, C.DASH, C.GAP) : [pts];
            const c = cellOf(pts[0][0], pts[0][2]);
            for (const piece of pieces) this.stats.quads += ribbon(c, piece, C.WIDTH[kind] / 2, col[kind], C.LIFT);
            this.stats.lines++;
        }
        const mat = _mat || (_mat = wetMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), { worn: 'paint' }));
        for (const c of cells.values()) {
            if (!c.idx.length) continue;
            if (ox || oz) for (let i = 0; i < c.pos.length; i += 3) { c.pos[i] -= ox; c.pos[i + 2] -= oz; }
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
            g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(c.pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
            g.setIndex(c.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(c.idx, 1) : new THREE.Uint16BufferAttribute(c.idx, 1));
            g.computeBoundingSphere();
            const mesh = new THREE.Mesh(g, mat);
            mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            // (a line can run on past its cell's edge: the bounds are the cell's, widened by what spills over)
            g.computeBoundingBox();
            const bb = g.boundingBox;
            mesh.userData.box = [Math.min(c.x0, bb.min.x + ox), Math.min(c.z0, bb.min.z + oz), Math.max(c.x0 + C.CELL, bb.max.x + ox), Math.max(c.z0 + C.CELL, bb.max.z + oz)];
            this.root.add(mesh);
            this.stats.cells++;
        }
        this.root.position.set(ox, 0, oz);
        this.root.updateMatrix();
        this.root.matrixAutoUpdate = false;
        this.root.updateMatrixWorld(true);
        this.root.matrixWorldAutoUpdate = false;
    }

    /** Frees the geometry (the material is shared). */
    dispose() {
        for (const m of this.root.children) m.geometry.dispose();
        if (this.root.parent) this.root.parent.remove(this.root);
    }

    /** Hides the cells further than SHOW_DIST (or the view distance) from the camera. Cheap: call when the camera has moved. */
    update(camPos, viewDistance = Infinity) {
        const far = Math.min(MARKING_CONFIG.SHOW_DIST, viewDistance);
        for (const m of this.root.children) {
            const b = m.userData.box;
            if (!b) continue;
            const dx = Math.max(b[0] - camPos.x, 0, camPos.x - b[2]);
            const dz = Math.max(b[1] - camPos.z, 0, camPos.z - b[3]);
            m.visible = dx * dx + dz * dz <= far * far;
        }
    }

    /**
     * Sets an elevated line's points on whatever it's painted on (a bridge, a ramp), without jumping onto a bridge that
     * crosses over it: each point is looked for a few metres above the last, walking from each end, the higher kept.
     */
    _lift(pts, heightAt) {
        const pass = (order) => {
            const ys = new Array(pts.length);
            let prev = this._ground ? this._ground(pts[order[0]][0], pts[order[0]][2]) : 0;
            for (const k of order) {
                const y = heightAt(pts[k][0], pts[k][2], prev + 4);
                ys[k] = y === null ? prev : y;
                prev = ys[k];
            }
            return ys;
        };
        const idx = pts.map((_, k) => k);
        const a = pass(idx), b = pass(idx.slice().reverse());
        for (let k = 0; k < pts.length; k++) pts[k][1] = Math.max(a[k], b[k]);
    }
}

/**
 * Ohio's road markings (outside Bowling Green), from mapohio/markings/ (tools/ohio/buildOhioRoadMarkings.mjs), streamed
 * by ohioChunks.js: each chunk within 600 m whose map cell is in (mapStream.js: bridges and ramps are raycast onto
 * their decks) is a RoadMarkings of its own round its centre, dropped past 1.2 km.
 *
 *   const orm = new OhioRoadMarkings();  Object.assign(orm, { heightAt, ground, mapStream });  await orm.init();
 *   scene.add(orm.root);  orm.update(x, z, cameraPosition, viewDistance) each frame
 */
export class OhioRoadMarkings extends OhioChunks {
    constructor({ heightAt = null, ground = null, mapStream = null, baseUrl = '/mapohio/markings/' } = {}) {
        super({ baseUrl, load: 600, drop: 1200, name: 'ohioRoadMarkings' });
        Object.assign(this, { heightAt, ground, mapStream });
    }

    ready(cx, cz) {
        const M = this.mapStream;
        if (!M || !M.cells) return true;
        const s = M.cellSize, C = this.chunk;
        // every map cell under the chunk in (the map's cells are the same 800 m, but don't count on it)
        for (let x = Math.floor((cx * C) / s); x <= Math.floor(((cx + 1) * C - 1) / s); x++) {
            for (let z = Math.floor((cz * C) / s); z <= Math.floor(((cz + 1) * C - 1) / s); z++) {
                const e = M._entry(x, z);
                if (e === undefined) return false;          // (its block's list is on its way)
                if (!e) continue;                           // no map there
                const c = M.cells.get(x + ',' + z);
                if (!c || c.state !== 'loaded') return false;
            }
        }
        return true;
    }

    make(data, origin) {
        const rm = new RoadMarkings();
        rm.build(data, this.heightAt, this.ground, origin);
        return rm;
    }
}

/**
 * A line on the ground: split so no piece is longer than 4 m, then wherever the ground bends under a piece (its grid
 * creases) halved again until the piece is within 5 mm of it (fixed 4 m pieces dipped up to 30 cm under the asphalt).
 */
export function onGround(pts, ground) {
    const out = [];
    const refine = (x0, y0, z0, x1, y1, z1, depth) => {
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, my = ground(mx, mz);
        const qx = (x0 * 3 + x1) / 4, qz = (z0 * 3 + z1) / 4, rx = (x0 + x1 * 3) / 4, rz = (z0 + z1 * 3) / 4;
        const off = Math.max(Math.abs(my - (y0 + y1) / 2), Math.abs(ground(qx, qz) - (y0 * 3 + y1) / 4), Math.abs(ground(rx, rz) - (y0 + y1 * 3) / 4));
        if (depth < 5 && off > 0.005) {
            refine(x0, y0, z0, mx, my, mz, depth + 1);
            refine(mx, my, mz, x1, y1, z1, depth + 1);
        } else out.push([x1, y1, z1]);
    };
    for (let k = 0; k < pts.length; k++) {
        const p = [pts[k][0], ground(pts[k][0], pts[k][2]), pts[k][2]];
        if (k > 0) {
            const a = out[out.length - 1];
            const n = Math.ceil(Math.hypot(p[0] - a[0], p[2] - a[2]) / 4);
            let x = a[0], y = a[1], z = a[2];
            for (let j = 1; j <= n; j++) {
                const nx = j === n ? p[0] : a[0] + ((p[0] - a[0]) * j) / n, nz = j === n ? p[2] : a[2] + ((p[2] - a[2]) * j) / n;
                const ny = ground(nx, nz);
                refine(x, y, z, nx, ny, nz, 0);
                x = nx; y = ny; z = nz;
            }
        } else out.push(p);
    }
    return out;
}

/** The dashes of a dashed line: `on` metres painted, `off` left, from the start. */
function dashes(pts, on, off) {
    const out = [];
    let cur = null, d = 0;
    const period = on + off;
    for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k];
        const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
        let s = 0;
        while (s < l) {
            const phase = (d + s) % period;
            const painting = phase < on;
            const step = Math.min(l - s, painting ? on - phase : period - phase);
            if (painting) {
                const t0 = s / l, t1 = (s + step) / l;
                const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[2] + (b[2] - a[2]) * t0];
                const p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1];
                if (!cur) { cur = [p0]; out.push(cur); }
                cur.push(p1);
            } else cur = null;
            s += step;
        }
        d += l;
    }
    return out.filter((p) => p.length >= 2);
}

/** A flat strip `hw` either side of a polyline, mitred at the corners. Returns its quad count. */
function ribbon(c, pts, hw, color, lift) {
    const n = pts.length, base = c.pos.length / 3;
    for (let k = 0; k < n; k++) {
        const a = pts[Math.max(0, k - 1)], b = pts[k], d = pts[Math.min(n - 1, k + 1)];
        let tx = d[0] - a[0], tz = d[2] - a[2];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        let scale = 1;
        if (k > 0 && k < n - 1) {
            const l1 = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
            const cos = ((b[0] - a[0]) / l1) * tx + ((b[2] - a[2]) / l1) * tz;
            scale = 1 / Math.max(0.5, cos);
        }
        const nx = -tz * hw * scale, nz = tx * hw * scale, y = b[1] + lift;
        c.pos.push(b[0] - nx, y, b[2] - nz, b[0] + nx, y, b[2] + nz);
        c.col.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
    for (let k = 0; k + 1 < n; k++) {
        const i = base + k * 2;
        c.idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);     // (wound to face up)
    }
    return n - 1;
}
