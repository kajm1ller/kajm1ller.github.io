/**
 * js/game/ohioWater.js
 *
 * Ohio's lakes, ponds, rivers and creeks outside Bowling Green, from mapohio/water/ (tools/ohio/buildOhioWater.mjs:
 * clipped water-area polygons and waterway centre lines at their width per 800 m chunk), streamed by ohioChunks.js:
 * each chunk within LOAD whose ground is here becomes one mesh round its centre in the live water material
 * (water.js), dropped past DROP. The areas are cut into triangles of at most MAX_EDGE m and every vertex set on the
 * ground (the lidar's water level: lakes come out flat, rivers follow their fall), lifted LIFT; the lines are ribbons
 * sampled every few metres, each cross-section at the highest ground across it. Grass keeps off them.
 *
 *   const ow = new OhioWater({ ground, terrain, material: () => waterSystem.material, water: () => waterSystem, grass: () => grassSystem });
 *   await ow.init();  scene.add(ow.root);  ow.update(x, z, cameraPosition, viewDistance) each frame
 */
import * as THREE from 'three';
import { OhioChunks } from './ohioChunks.js';

const MAX_EDGE = 20, LIFT = 0.22, STEP = 6;

/** Area polygons and lines ({ polys, lines } in decimetres) as triangles: { pos (x, y, z round origin), tris (x, z pairs, world) }. */
export function waterGeometry(data, ground, origin) {
    const pos = [], flat = [];
    const put = (x, z, y) => { pos.push(x - origin.x, y, z - origin.z); flat.push(x, z); };
    const tri = (a, b, c, depth = 0) => {
        const e = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
        if (e > MAX_EDGE && depth < 10) {
            const ab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bc = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], ca = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
            tri(a, ab, ca, depth + 1); tri(ab, b, bc, depth + 1); tri(ca, bc, c, depth + 1); tri(ab, bc, ca, depth + 1);
            return;
        }
        // (wound to face up: x east, z south)
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        for (const p of cross > 0 ? [a, c, b] : [a, b, c]) put(p[0], p[1], ground(p[0], p[1]) + LIFT);
    };
    for (const f of data.polys || []) {
        const p = [];
        for (let i = 0; i + 1 < f.length; i += 2) p.push([f[i] / 10, f[i + 1] / 10]);
        for (let i = 1; i + 1 < p.length; i++) tri(p[0], p[i], p[i + 1]);
    }
    for (const l of data.lines || []) {
        const hw = l[0] / 20;
        const p = [];
        for (let i = 1; i + 1 < l.length; i += 2) p.push([l[i] / 10, l[i + 1] / 10]);
        // resample every STEP m, then a quad per step at the highest ground across it
        const s = [];
        for (let i = 0; i + 1 < p.length; i++) {
            const [ax, az] = p[i], [bx, bz] = p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
            for (let k = 0; k < n; k++) s.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
        }
        s.push(p[p.length - 1]);
        const cs = s.map((q, i) => {
            const a = s[Math.max(0, i - 1)], b = s[Math.min(s.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            const nx = -(b[1] - a[1]) / L * hw, nz = (b[0] - a[0]) / L * hw;
            const y = Math.max(ground(q[0], q[1]), ground(q[0] + nx, q[1] + nz), ground(q[0] - nx, q[1] - nz)) + LIFT * 0.6;
            return { l: [q[0] + nx, q[1] + nz], r: [q[0] - nx, q[1] - nz], y };
        });
        for (let i = 0; i + 1 < cs.length; i++) {
            const A = cs[i], B = cs[i + 1];
            for (const [a, b, c, ya, yb, yc] of [[A.l, A.r, B.r, A.y, A.y, B.y], [A.l, B.r, B.l, A.y, B.y, B.y]]) {
                const cross = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
                const v = cross > 0 ? [[a, ya], [c, yc], [b, yb]] : [[a, ya], [b, yb], [c, yc]];
                for (const [q, y] of v) put(q[0], q[1], y);
            }
        }
    }
    return { pos, tris: flat };
}

export class OhioWater extends OhioChunks {
    constructor({ ground = null, terrain = null, material = null, water = null, grass = null, baseUrl = '/mapohio/water/' } = {}) {
        super({ baseUrl, load: 1500, drop: 2300, name: 'ohioWater' });
        Object.assign(this, { ground, terrain, material, water, grass });
        this._fallback = null;
    }

    ready(cx, cz) {
        const T = this.terrain, C = this.chunk;
        if (!T || !T.groundReadyAt) return true;
        for (const [a, b] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) if (!T.groundReadyAt((cx + a) * C, (cz + b) * C)) return false;
        return true;
    }

    _mat() {
        const m = this.material && this.material();
        return m || this._fallback || (this._fallback = new THREE.MeshStandardMaterial({ color: 0x2c4a52, roughness: 0.1 }));
    }

    make(data, origin, k) {
        const { pos, tris } = waterGeometry(data, this.ground, origin);
        if (!pos.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        const nor = new Float32Array(pos.length);
        for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        const uv = new Float32Array((pos.length / 3) * 2);
        for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) { uv[j] = pos[i] / 8; uv[j + 1] = pos[i + 2] / 8; }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, this._mat());
        mesh.name = 'ohioWater';
        mesh.receiveShadow = true;
        mesh.position.set(origin.x, 0, origin.z);
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        const W = this.water && this.water();
        if (W) W.addSurface('ohio:' + k, tris, pos);      // (to swim in, and its depth)
        const g2 = this.grass && this.grass();
        if (g2 && g2.setBlockerSet) g2.setBlockerSet('ohiowater:' + k, Float32Array.from(tris));
        return {
            root: mesh,
            dispose: () => { g.dispose(); if (mesh.parent) mesh.parent.remove(mesh); },
        };
    }

    dropped(k) {
        const W = this.water && this.water();
        if (W) W.removeSurface('ohio:' + k);
        const g = this.grass && this.grass();
        if (g && g.setBlockerSet) g.setBlockerSet('ohiowater:' + k, null);
    }
}
