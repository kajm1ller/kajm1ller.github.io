/**
 * js/game/guardrails.js
 *
 * Steel W-beam guard rails along Ohio's on and off ramps, from mapohio/guardrails/ (tools/ohio/buildGuardrails.mjs:
 * rail lines per 800 m chunk), streamed by ohioChunks.js: each chunk within LOAD whose ground is here is one mesh round
 * its centre (galvanised posts every 2 m, the beam's two faces between POST_H's rail heights, following the ground),
 * and a chain of small boxes along each rail for the cars to hit (addCollider / removeCollider: spatialGrid
 * insertStatic / removeStatic).
 *
 *   const gr = new OhioGuardrails({ ground, terrain, addCollider, removeCollider });  await gr.init();  scene.add(gr.root);
 *   gr.update(x, z, cameraPosition, viewDistance) each frame
 */
import * as THREE from 'three';
import { OhioChunks } from './ohioChunks.js';

const POST_H = 0.78, BEAM_LO = 0.5, BEAM_HI = 0.82, POST_W = 0.15, BOX_EVERY = 2;
let _mat = null;
const material = () => _mat || (_mat = new THREE.MeshStandardMaterial({ color: 0xb4b9bd, roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide }));

/** The rails' triangles (positions round `origin`, normals): posts and the beam's two faces. A job: yields as it goes. */
export function* railGeometry(lines, ground, origin) {
    const pos = [], nor = [];
    const quad = (a, b, c, d, n) => { for (const p of [a, b, c, a, c, d]) { pos.push(p[0] - origin.x, p[1], p[2] - origin.z); nor.push(n[0], n[1], n[2]); } };
    for (const f of lines) {
        const p = [];
        for (let i = 0; i + 1 < f.length; i += 2) { const x = f[i] / 10, z = f[i + 1] / 10; p.push([x, ground(x, z), z]); }
        for (let i = 0; i < p.length; i++) {
            if (i % 16 === 0) yield;
            const [x, y, z] = p[i];
            const q = p[Math.min(p.length - 1, i + 1)], o = p[Math.max(0, i - 1)];
            let dx = q[0] - o[0], dz = q[2] - o[2];
            const l = Math.hypot(dx, dz) || 1;
            dx /= l; dz /= l;
            // a post: a box (four sides and a cap)
            const h = POST_W / 2, ax = dx * h, az = dz * h, nx = -dz * h, nz = dx * h;
            const c = [[x - ax - nx, z - az - nz], [x + ax - nx, z + az - nz], [x + ax + nx, z + az + nz], [x - ax + nx, z - az + nz]];
            for (let k = 0; k < 4; k++) {
                const [x0, z0] = c[k], [x1, z1] = c[(k + 1) % 4];
                const ex = x1 - x0, ez = z1 - z0, el = Math.hypot(ex, ez) || 1;
                quad([x0, y - 0.1, z0], [x1, y - 0.1, z1], [x1, y + POST_H, z1], [x0, y + POST_H, z0], [ez / el, 0, -ex / el]);
            }
            quad([c[0][0], y + POST_H, c[0][1]], [c[3][0], y + POST_H, c[3][1]], [c[2][0], y + POST_H, c[2][1]], [c[1][0], y + POST_H, c[1][1]], [0, 1, 0]);
            // the beam to the next post, both faces
            if (i + 1 < p.length) {
                const [x1, y1, z1] = p[i + 1];
                const sx = -(z1 - z) / (Math.hypot(x1 - x, z1 - z) || 1), sz = (x1 - x) / (Math.hypot(x1 - x, z1 - z) || 1);
                for (const s of [1, -1]) {
                    const ox = sx * 0.09 * s, oz = sz * 0.09 * s;
                    const a = [x + ox, y + BEAM_LO, z + oz], b = [x1 + ox, y1 + BEAM_LO, z1 + oz], cc = [x1 + ox, y1 + BEAM_HI, z1 + oz], d = [x + ox, y + BEAM_HI, z + oz];
                    if (s > 0) quad(a, b, cc, d, [sx, 0, sz]); else quad(b, a, d, cc, [-sx, 0, -sz]);
                }
                // its top edge
                quad([x - sx * 0.09, y + BEAM_HI, z - sz * 0.09], [x + sx * 0.09, y + BEAM_HI, z + sz * 0.09], [x1 + sx * 0.09, y1 + BEAM_HI, z1 + sz * 0.09], [x1 - sx * 0.09, y1 + BEAM_HI, z1 - sz * 0.09], [0, 1, 0]);
            }
        }
    }
    return { pos, nor };
}

export class OhioGuardrails extends OhioChunks {
    constructor({ ground = null, terrain = null, addCollider = null, removeCollider = null, baseUrl = '/mapohio/guardrails/' } = {}) {
        super({ baseUrl, load: 700, drop: 1100, name: 'ohioGuardrails' });
        Object.assign(this, { ground, terrain, addCollider, removeCollider });
    }

    ready(cx, cz) {
        const T = this.terrain, C = this.chunk;
        if (!T || !T.groundReadyAt) return true;
        for (const [a, b] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) if (!T.groundReadyAt((cx + a) * C, (cz + b) * C)) return false;
        return true;
    }

    *make(data, origin) {
        const lines = data.lines || [];
        const { pos, nor } = yield* railGeometry(lines, this.ground, origin);
        if (!pos.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, material());
        mesh.name = 'guardrails';
        mesh.castShadow = false; mesh.receiveShadow = true;
        mesh.position.set(origin.x, 0, origin.z);
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        // a small box every BOX_EVERY m along each rail for the cars
        const cols = [];
        if (this.addCollider) {
            for (const f of lines) {
                yield;
                for (let i = 0; i + 3 < f.length; i += 2 * BOX_EVERY / 2) {
                    const x0 = f[i] / 10, z0 = f[i + 1] / 10, x1 = f[i + 2] / 10, z1 = f[i + 3] / 10, y = this.ground(x0, z0);
                    const e = this.addCollider(Math.min(x0, x1) - 0.12, y - 0.2, Math.min(z0, z1) - 0.12, Math.max(x0, x1) + 0.12, y + POST_H, Math.max(z0, z1) + 0.12);
                    if (e) cols.push(e);
                }
            }
        }
        return {
            root: mesh,
            dispose: () => { g.dispose(); if (mesh.parent) mesh.parent.remove(mesh); if (this.removeCollider) for (const e of cols) this.removeCollider(e); },
        };
    }
}
