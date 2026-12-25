/**
 * js/game/interiors.js
 *
 * Draws and runs the inside of an ordinary building (interiorPlan.js says what's in it): built the moment you touch its door,
 * thrown away when you walk off, one at a time. The rooms stand where the building does, so the windows are real holes (the
 * shell's walls only draw from outside) and a hole cut in the shell where its door is shows them through the open door.
 * Doors are hinged (doors.js): take the handle and swing them, and walk through once they're open. Homes are other people's
 * (houseVisit.js): knock, or get in some other way and explain yourself.
 * People are ordinary pedestrians run from here (state 'bar', as in bars.js): shot, punched and talked to like anyone.
 */
import * as THREE from 'three';
import { classify, setShellCut, setDoorCut } from './realBuildings.js';
import { buildPlan, buildUnit, interiorProfile, toWorld, toLocal, INT } from './interiorPlan.js';
import { FLAT_BUILDERS } from './imogenApartment.js';
import { SwingDoor, DOOR } from './doors.js';
import { Visits, VISIT } from './houseVisit.js';
import { zoneLight } from './brookwoodHouse.js';
import { menuPrice, MENUS } from './shopGoods.js';
import { resetRig, poseSeated, poseWalk, poseIdle, poseUse, strideRate } from './avatarPose.js';

export const INTERIOR_CONFIG = Object.freeze({
    DOOR_REACH: 2.2,
    MAX_PEOPLE: 18,
    BAR_PEOPLE: 26,
    OPEN_NIGHT: 0.6,    // past this much night the shops and offices are shut: dark and empty
    PEOPLE_LIGHT: 7     // the warm light that follows you round after dark (the rooms are unlit materials, the people aren't)
});

const STYLES = ['adult', 'adult', 'adult', 'student', 'worker'];
const _c = new THREE.Color();

function canvasTexture(size, draw) {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    draw(cv.getContext('2d'), size);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}
/** Greys multiplied by the vertex colour: boards, tiles, carpet, concrete. */
function makeMaterials() {
    const noise = (g, s, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * a})`; g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2); } };
    const wood = canvasTexture(256, (g, s) => {
        g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 8; i++) {
            const v = Math.round(205 + Math.random() * 40); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * s / 8, 0, s / 8, s);
            for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.05})`; g.fillRect(i * s / 8 + Math.random() * s / 8, 0, 1, s); }
            g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(i * s / 8, 0, 1.5, s);
            g.fillRect(i * s / 8, (i * 73) % s, s / 8, 1.5);
        }
    });
    const tile = canvasTexture(128, (g, s) => {
        g.fillStyle = '#efefef'; g.fillRect(0, 0, s, s);
        noise(g, s, 500, 0.05);
        g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, 0, s, 2); g.fillRect(0, 0, 2, s); g.fillRect(0, s / 2, s, 2); g.fillRect(s / 2, 0, 2, s);
    });
    const carpet = canvasTexture(128, (g, s) => { g.fillStyle = '#dcdcdc'; g.fillRect(0, 0, s, s); noise(g, s, 5000, 0.16); });
    const concrete = canvasTexture(256, (g, s) => {
        g.fillStyle = '#dedede'; g.fillRect(0, 0, s, s);
        noise(g, s, 1800, 0.08);
        for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 15 + Math.random() * 50, 0, 7); g.fill(); }
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, s, 2); g.fillRect(0, 0, 2, s);
    });
    const mat = (map) => new THREE.MeshBasicMaterial({ vertexColors: true, map: map || null });
    const m = { plain: mat(), wood: mat(wood), tile: mat(tile), carpet: mat(carpet), concrete: mat(concrete) };
    m.lamp = new THREE.MeshBasicMaterial({ vertexColors: true });       // (screens and bulbs: their own light)
    m.glass = new THREE.MeshBasicMaterial({ color: 0x9fb4c0, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true });
    return m;
}
const REPEAT = { wood: 0.45, tile: 1, carpet: 0.6, concrete: 0.25, plain: 1 };

/** Triangles for one plan, per material, in world space. */
class Mesher {
    constructor(frame, base) { this.f = frame; this.base = base; this.m = new Map(); }
    _b(mat) { let o = this.m.get(mat); if (!o) this.m.set(mat, (o = { p: [], c: [], t: [] })); return o; }
    /** Quad a b c d of local points [u, y, v]; faces (nu, ny, nv), whichever way the frame's handed. */
    quad(mat, a, b, c, d, col, shade, n) {
        const o = this._b(mat), f = this.f, base = this.base;
        const w = (q) => { const [x, z] = toWorld(f, q[0], q[2]); return [x, q[1] + base, z]; };
        let A = w(a), B = w(b), C = w(c), D = w(d);
        const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const wn = [f.ux * n[0] + f.vx * n[2], n[1], f.uz * n[0] + f.vz * n[2]];
        const flip = nx * wn[0] + ny * wn[1] + nz * wn[2] < 0;
        let ta = a, tb = b, tc = c, td = d;
        if (flip) { [B, D] = [D, B]; [tb, td] = [td, tb]; }
        _c.set(col);
        const r = _c.r * shade, g = _c.g * shade, bl = _c.b * shade, R = REPEAT[mat] || 1;
        const uv = (q) => (n[1] ? [q[0] * R, q[2] * R] : [(n[0] ? q[2] : q[0]) * R, q[1] * R]);
        for (const [P, T] of [[A, ta], [B, tb], [C, tc], [A, ta], [C, tc], [D, td]]) {
            o.p.push(P[0], P[1], P[2]); o.c.push(r, g, bl);
            const t = uv(T); o.t.push(t[0], t[1]);
        }
    }
    box(k) {
        const { u0, u1, v0, v1, y0, y1, col, mat = 'plain' } = k;
        this.quad(mat, [u0, y1, v0], [u1, y1, v0], [u1, y1, v1], [u0, y1, v1], col, 1, [0, 1, 0]);
        this.quad(mat, [u0, y0, v0], [u1, y0, v0], [u1, y0, v1], [u0, y0, v1], col, 0.55, [0, -1, 0]);
        this.quad(mat, [u0, y0, v0], [u1, y0, v0], [u1, y1, v0], [u0, y1, v0], col, 0.82, [0, 0, -1]);
        this.quad(mat, [u0, y0, v1], [u1, y0, v1], [u1, y1, v1], [u0, y1, v1], col, 0.82, [0, 0, 1]);
        this.quad(mat, [u0, y0, v0], [u0, y0, v1], [u0, y1, v1], [u0, y1, v0], col, 0.7, [-1, 0, 0]);
        this.quad(mat, [u1, y0, v0], [u1, y0, v1], [u1, y1, v1], [u1, y1, v0], col, 0.7, [1, 0, 0]);
    }
    build(materials, group) {
        for (const [key, o] of this.m) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(o.t, 2));
            const mesh = new THREE.Mesh(g, materials[key]);
            mesh.frustumCulled = false;
            mesh.matrixAutoUpdate = false;
            group.add(mesh);
        }
    }
}

/** Every surface of a plan. */
function meshPlan(P, base, materials, group, street = null) {
    const M = new Mesher(P.frame, base), W = INT.WALL;
    for (const r of P.rooms) {
        const u0 = r.u0 + W, u1 = r.u1 - W, v0 = r.v0 + W, v1 = r.v1 - W, y = r.y, top = r.y + r.h;
        M.quad(r.floor, [u0, y, v0], [u1, y, v0], [u1, y, v1], [u0, y, v1], r.floorCol, 0.92, [0, 1, 0]);
        M.quad('plain', [u0, top, v0], [u1, top, v0], [u1, top, v1], [u0, top, v1], r.ceil, 0.95, [0, -1, 0]);
    }
    const trim = '#cfccc3';
    for (const p of P.pieces) {
        const r = p.room, inU = p.side[0] === 'u', hi = p.side[1] === '1', at = p.at + (hi ? -W : W);
        const n = inU ? [hi ? -1 : 1, 0, 0] : [0, 0, hi ? -1 : 1];
        const q = (c, y) => (inU ? [at, y, c] : [c, y, at]);
        M.quad('plain', q(p.c0, p.y0), q(p.c1, p.y0), q(p.c1, p.y1), q(p.c0, p.y1), r.wall, inU ? 0.86 : 0.97, n);
        if (Math.abs(p.y0 - r.y) < 1e-3 && !r.stair) {   // a skirting board
            const a2 = at + (hi ? -0.012 : 0.012), q2 = (c, y) => (inU ? [a2, y, c] : [c, y, a2]);
            M.quad('plain', q2(p.c0, p.y0), q2(p.c1, p.y0), q2(p.c1, p.y0 + 0.09), q2(p.c0, p.y0 + 0.09), trim, inU ? 0.8 : 0.9, n);
        }
    }
    // doorways: the thickness of the wall, and a frame each side
    const frame = (wall, at, c0, c1, y, h, floor, col) => {
        const inU = wall === 'u', a0 = at - W - 0.02, a1 = at + W + 0.02, t = y + h;
        const box = (s0, s1, y0, y1) => M.box(inU ? { u0: a0, u1: a1, v0: s0, v1: s1, y0, y1, col: trim } : { u0: s0, u1: s1, v0: a0, v1: a1, y0, y1, col: trim });
        box(c0 - 0.07, c0, y, t + 0.07);
        box(c1, c1 + 0.07, y, t + 0.07);
        box(c0 - 0.07, c1 + 0.07, t, t + 0.07);
        M.quad(floor, inU ? [a0, y, c0] : [c0, y, a0], inU ? [a1, y, c0] : [c0, y, a1], inU ? [a1, y, c1] : [c1, y, a1], inU ? [a0, y, c1] : [c1, y, a0], col, 0.92, [0, 1, 0]);
    };
    for (const d of P.doors) frame(d.wall, d.at, d.c0, d.c1, d.y, d.h, d.a.floor, d.a.floorCol);
    for (const o of P.portals) {
        frame(o.side[0], o.at, o.c - INT.PORTAL_W / 2, o.c + INT.PORTAL_W / 2, o.y, INT.DOOR_H + 0.06, o.room.floor, o.room.floorCol);
        if (o.unit) {   // the flat's number on the corridor's wall, beside its door
            const inU = o.side[0] === 'u', hi = o.side[1] === '1', a = o.at + (hi ? -W - 0.015 : W), c = o.c + INT.PORTAL_W / 2 + 0.22;
            M.box(inU ? { u0: a, u1: a + 0.015, v0: c - 0.09, v1: c + 0.09, y0: o.y + 1.48, y1: o.y + 1.6, col: '#c9a95c' } : { u0: c - 0.09, u1: c + 0.09, v0: a, v1: a + 0.015, y0: o.y + 1.48, y1: o.y + 1.6, col: '#c9a95c' });
        }
    }
    // windows: a frame, a sill, a mullion and a pane you can see the town through
    for (const w of P.windows) {
        const inU = w.side[0] === 'u', at = w.at, out = w.side[1] === '1' ? 1 : -1;
        const e0 = out > 0 ? at - W - 0.04 : at + W - 0.06, e1 = e0 + 0.1;
        const box = (s0, s1, y0, y1, col = trim) => M.box(inU ? { u0: e0, u1: e1, v0: s0, v1: s1, y0, y1, col } : { u0: s0, u1: s1, v0: e0, v1: e1, y0, y1, col });
        box(w.c0, w.c1, w.y0 - 0.04, w.y0);
        box(w.c0, w.c1, w.y1, w.y1 + 0.04);
        box(w.c0 - 0.04, w.c0, w.y0 - 0.04, w.y1 + 0.04);
        box(w.c1, w.c1 + 0.04, w.y0 - 0.04, w.y1 + 0.04);
        const midC = (w.c0 + w.c1) / 2;
        if (w.c1 - w.c0 < 1.6) box(w.c0, w.c1, (w.y0 + w.y1) / 2 - 0.02, (w.y0 + w.y1) / 2 + 0.02); else box(midC - 0.025, midC + 0.025, w.y0, w.y1);
        const a = (e0 + e1) / 2, q = (c, y) => (inU ? [a, y, c] : [c, y, a]);
        M.quad('glass', q(w.c0, w.y0), q(w.c1, w.y0), q(w.c1, w.y1), q(w.c0, w.y1), '#ffffff', 1, inU ? [-out, 0, 0] : [0, 0, -out]);
    }
    for (const k of P.boxes) M.box(k);
    for (const l of P.lamps) {
        M.box({ u0: l.u - l.s / 2, u1: l.u + l.s / 2, v0: l.v - l.s / 2, v1: l.v + l.s / 2, y0: l.y - 0.05, y1: l.y, col: '#ffedb5', mat: 'lamp' });
    }
    if (street) meshStreet(M, street);
    M.build(materials, group);
}

/**
 * What fills the hole cut in the shell for the street door, in the plan's frame (v in from the wall): a frame round the
 * opening back to the room's wall, a threshold, a step or two up from the ground when the floor's higher, and where the rooms
 * aren't right behind the door, a dark lobby to swing into.
 */
function meshStreet(M, s) {
    const { hc0, hc1, c0, c1, ev, at, gy, top, floorY } = s, col = '#d2cec2', back = at + 0.02;
    const plate = (a, b, y0, y1, v0 = ev - 0.04, v1 = back) => { if (b - a > 0.005 && y1 - y0 > 0.005) M.box({ u0: a, u1: b, v0, v1, y0, y1, col }); };
    plate(hc0, c0, gy - 0.3, top);
    plate(c1, hc1, gy - 0.3, top);
    plate(c0, c1, floorY + INT.DOOR_H, top);
    if (floorY - gy > 0.005) plate(c0, c1, gy - 0.3, floorY, ev - 0.04, back);
    // the threshold from the wall in to the room's floor
    M.box({ u0: c0, u1: c1, v0: ev - 0.04, v1: back + 0.08, y0: floorY - 0.05, y1: floorY, col: '#8a8478' });
    const rise = floorY - gy;
    if (rise > 0.06) {
        const n = Math.ceil(rise / 0.19), each = rise / n;
        for (let i = 0; i < n; i++) M.box({ u0: c0 - 0.3, u1: c1 + 0.3, v0: ev - 0.34 * (n - i), v1: ev - 0.34 * (n - i - 1) - 0.04, y0: gy - 0.4, y1: gy + (i + 1) * each, col: '#9d9b92', mat: 'concrete' });
    }
    if (s.lobby) {
        const a = c0 - 0.1, b = c1 + 0.1, d = ev + 1.25, y0 = floorY, y1 = floorY + INT.DOOR_H + 0.3, dark = '#0a0a0b';
        M.quad('plain', [a, y0, d], [b, y0, d], [b, y1, d], [a, y1, d], dark, 1, [0, 0, -1]);
        M.quad('plain', [a, y0, ev], [a, y0, d], [a, y1, d], [a, y1, ev], dark, 1, [1, 0, 0]);
        M.quad('plain', [b, y0, ev], [b, y0, d], [b, y1, d], [b, y1, ev], dark, 1, [-1, 0, 0]);
        M.quad('plain', [a, y1, ev], [b, y1, ev], [b, y1, d], [a, y1, d], dark, 1, [0, -1, 0]);
        M.quad('plain', [a, y0, ev], [b, y0, ev], [b, y0, d], [a, y0, d], dark, 1, [0, 1, 0]);
    }
}

// ---------------------------------------------------------------- what people do in a bar ----------
/** Dancing, all to the one beat, each their own way. `seed` picks it, and it changes now and then. */
function poseDance(r, time, seed) {
    resetRig(r);
    const at = time * 6.5, b = Math.abs(Math.sin(at)), half = Math.sin(at / 2), way = Math.floor(seed * 7 + time / 8) % 4;
    r.body.position.y = -b * 0.06;
    r.kneeL.rotation.x = 0.1 + b * 0.4 + Math.max(0, half) * 0.35; r.kneeR.rotation.x = 0.1 + b * 0.4 + Math.max(0, -half) * 0.35;
    r.legL.rotation.x = -r.kneeL.rotation.x * 0.5; r.legR.rotation.x = -r.kneeR.rotation.x * 0.5;
    r.body.rotation.z = half * 0.07;
    r.torso.rotation.set(0.05 + b * 0.05, half * (way === 2 ? 0.45 : 0.2), -half * 0.1);
    r.neck.rotation.x = b * 0.14;
    const arms = [[-0.35 - b * 0.25, 0.12, -1.6], [-2.7 + b * 0.3, -0.25, -0.5], [-0.75, -0.3 + half * 0.6, -1.1], [-1.3 + half * 0.5, 0.4, -1.3]][way], one = way === 1 && seed % 2 < 1;
    r.shoulderL.rotation.set(one ? -0.4 : arms[0], 0, one ? 0.1 : arms[1]); r.elbowL.rotation.x = one ? -1.2 : arms[2];
    r.shoulderR.rotation.set(arms[0], 0, way === 2 ? 0.3 + half * 0.6 : -arms[1]); r.elbowR.rotation.x = arms[2];
}
/** Round the pool table: chalk up, bend to it, a few feathers, the shot, stand and watch it. */
function posePool(r, t) {
    resetRig(r);
    const p = (t * 0.14) % 1, down = p > 0.35 && p < 0.72 ? Math.min(1, (p - 0.35) / 0.07, (0.72 - p) / 0.06) : 0, shot = p > 0.62 && p < 0.65 ? 1 : 0;
    r.torso.rotation.x = 0.05 + down * 1.0;
    r.legL.rotation.x = -down * 0.4; r.legR.rotation.x = down * 0.35; r.kneeL.rotation.x = down * 0.35;
    r.shoulderL.rotation.set(-0.5 - down * 1.9, 0, 0.1); r.elbowL.rotation.x = -1.3 + down * 1.15;
    r.shoulderR.rotation.set(-0.7 + down * 1.0, 0, -0.1 - down * 0.35); r.elbowR.rotation.x = -1.5 + (down ? Math.sin(t * 5) * 0.16 + shot * 0.7 : Math.sin(t * 11) * (p < 0.3 ? 0.12 : 0));
    r.neck.rotation.x = -down * 0.75;
}
/** Darts: weigh it, draw back, throw; then a look at where it went. */
function poseDarts(r, t) {
    resetRig(r);
    const p = (t * 0.3) % 1, back = p < 0.5 ? 0.35 + Math.sin(p * 25) * 0.05 : p < 0.62 ? 1 : 0, go = p >= 0.62 && p < 0.72 ? 1 : 0;
    r.torso.rotation.set(0.12 + go * 0.1, 0.25, 0);
    r.legR.rotation.x = -0.2; r.legL.rotation.x = 0.18;
    r.shoulderR.rotation.set(p < 0.72 ? -1.5 : -0.4, 0, 0.05); r.elbowR.rotation.x = go ? -0.12 : p < 0.72 ? -1.4 - back * 0.6 : -0.9;
    r.shoulderL.rotation.set(-0.35, 0, 0.1); r.elbowL.rotation.x = -1.2;
    r.neck.rotation.x = -0.05;
}

/** The hinged doors of a plan, drawn as one mesh of boxes and rewritten only for the ones that moved. */
class LeafMesh {
    constructor(frame, base, doors, material, group) {
        this.frame = frame; this.base = base; this.doors = doors;
        this.VERTS = 36 * 7;
        const n = doors.length * this.VERTS;
        this.pos = new Float32Array(n * 3);
        const col = new Float32Array(n * 3);
        doors.forEach((d, i) => {
            d.moved = true;
            d._mesh = i;
            _c.set(d.col || '#c6c0b5');
            this._colors(col, i);
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        this.mesh = new THREE.Mesh(g, material);
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        group.add(this.mesh);
        this.update();
    }

    _colors(out, i) {
        // (each of the seven boxes' faces lit differently: panels a shade down, the handles brass)
        const shades = [1, 0.55, 0.82, 0.82, 0.7, 0.7], d = this.doors[i], r0 = _c.r, g0 = _c.g, b0 = _c.b;
        let o = i * this.VERTS * 3;
        for (let k = 0; k < 7; k++) {
            const knob = k >= 5, kr = knob ? 0.72 : k > 0 ? r0 * 0.86 : r0, kg = knob ? 0.56 : k > 0 ? g0 * 0.86 : g0, kb = knob ? 0.25 : k > 0 ? b0 * 0.86 : b0;
            for (let f = 0; f < 6; f++) for (let v = 0; v < 6; v++) { out[o++] = kr * shades[f]; out[o++] = kg * shades[f]; out[o++] = kb * shades[f]; }
        }
        void d;
    }

    /** One box on the leaf: along it s0..s1 from the hinge, across it t0..t1, heights y0..y1. */
    _box(o, d, ca, sa, s0, s1, t0, t1, y0, y1) {
        const f = this.frame, base = this.base, eu = d.cu * ca + d.su * sa, ev = d.cv * ca + d.sv * sa;
        // across the leaf: the plan's perpendicular, whichever way
        const nu = -ev, nv = eu;
        const P = (s, t, y) => {
            const u = d.hu + eu * s + nu * t, v = d.hv + ev * s + nv * t;
            return [f.ox + f.ux * u + f.vx * v, y + base, f.oz + f.uz * u + f.vz * v];
        };
        const pos = this.pos;
        const quad = (A, B, C, D, wn) => {
            // (wound to face outward, whichever way the frame's handed)
            const ax = B[0] - A[0], ay = B[1] - A[1], az = B[2] - A[2], bx = D[0] - A[0], by = D[1] - A[1], bz = D[2] - A[2];
            const flip = (ay * bz - az * by) * wn[0] + (az * bx - ax * bz) * wn[1] + (ax * by - ay * bx) * wn[2] < 0;
            const list = flip ? [A, D, C, A, C, B] : [A, B, C, A, C, D];
            for (const p of list) { pos[o++] = p[0]; pos[o++] = p[1]; pos[o++] = p[2]; }
        };
        const a = P(s0, t0, y0), b = P(s1, t0, y0), c = P(s1, t1, y0), e = P(s0, t1, y0), A = P(s0, t0, y1), B = P(s1, t0, y1), C = P(s1, t1, y1), E = P(s0, t1, y1);
        const wN = [f.ux * nu + f.vx * nv, 0, f.uz * nu + f.vz * nv], wE = [f.ux * eu + f.vx * ev, 0, f.uz * eu + f.vz * ev];
        quad(A, B, C, E, [0, 1, 0]);
        quad(a, e, c, b, [0, -1, 0]);
        quad(a, b, B, A, [-wN[0], 0, -wN[2]]);
        quad(e, c, C, E, wN);
        quad(a, A, E, e, [-wE[0], 0, -wE[2]]);
        quad(b, c, C, B, wE);
        return o;
    }

    update() {
        let any = false;
        for (const d of this.doors) {
            if (!d.moved) continue;
            d.moved = false;
            any = true;
            const c = Math.cos(d.angle), s = Math.sin(d.angle), T = DOOR.THICK, y = d.y, H = d.h, w = d.w, K = w - DOOR.KNOB_IN;
            let o = d._mesh * this.VERTS * 3;
            o = this._box(o, d, c, s, 0.005, w - 0.005, -T, T, y + 0.01, y + H);
            // a panel above and below the rail, each side
            o = this._box(o, d, c, s, 0.14, w - 0.14, T, T + 0.006, y + 1.05, y + H - 0.14);
            o = this._box(o, d, c, s, 0.14, w - 0.14, T, T + 0.006, y + 0.14, y + 0.9);
            o = this._box(o, d, c, s, 0.14, w - 0.14, -T - 0.006, -T, y + 1.05, y + H - 0.14);
            o = this._box(o, d, c, s, 0.14, w - 0.14, -T - 0.006, -T, y + 0.14, y + 0.9);
            // the handle, on both faces
            o = this._box(o, d, c, s, K - 0.03, K + 0.03, T, T + 0.06, y + 0.95, y + 1.03);
            this._box(o, d, c, s, K - 0.03, K + 0.03, -T - 0.06, -T, y + 0.95, y + 1.03);
        }
        if (any) this.mesh.geometry.attributes.position.needsUpdate = true;
    }
}

const STREET_COLOURS = ['#4a3a2c', '#6e2f2a', '#2f4a38', '#2f3f5a', '#d8d4c8', '#7a6a52', '#3a3b3e'];

export class Interiors {
    /** @param {object} o { scene, pedestrians, realBuildings, groundY, grass, hooks, audio } */
    constructor(o = {}) {
        this.scene = o.scene; this.pedestrians = o.pedestrians; this.realBuildings = o.realBuildings; this.groundY = o.groundY; this.grass = o.grass || (() => null);
        this.hooks = o.hooks || {};
        this.audio = o.audio || null;
        this.visits = new Visits();
        this.group = new THREE.Group();
        this.group.name = 'interiors';
        this.group.visible = false;
        this.group.matrixAutoUpdate = false;
        if (this.scene) this.scene.add(this.group);
        this.materials = makeMaterials();
        this.roomLight = [1, 1, 1];  // the rooms' light, for what isn't drawn with them (the first-person arms)
        // (made with the scene, so it's in every lit material's shader from the start and switching it on compiles nothing)
        this.light = new THREE.PointLight(0xffe2b8, 0, 30, 1.2);
        this.light.position.set(0, -1000, 0);
        if (this.scene) this.scene.add(this.light);
        // { b, plan, cur, in, unit, doors, door, base, back, home, state, street }: a building whose rooms are built
        this.active = null;
        this.people = [];
        this.time = 0;
        this.night = 0;
        this.held = null;            // the door whose handle you've got
        this.talk = null;            // { p, node, door, state, t } while someone's talking to you
        this.knocking = null;        // { t, ... } waiting on an answer
        this._evDoor = (kind, d, speed) => this._doorEvent(kind, d, speed);
        this.prewarm();
    }

    /** One triangle per material, hidden except while the loading screen compiles the shaders. */
    prewarm() {
        for (const m of Object.values(this.materials)) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute([0, -500, 0, 0.1, -500, 0, 0, -500, 0.1], 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
            const mesh = new THREE.Mesh(g, m);
            mesh.frustumCulled = false;
            this.group.add(mesh);
        }
        this._warm = this.group.children.slice();
    }

    /** In the rooms (rather than just near an open door). */
    get inside() { return !!(this.active && this.active.in); }

    /** The plan you're walking about in (a flat, or the building), or null. */
    get plan() { return this.active ? this.active.cur : null; }

    _doorEvent(kind, d, speed) {
        const A = this.audio;
        if (!A) return;
        if (kind === 'rattle') A.rattle();
        else if (kind === 'thud') A.kickThud(speed);
        else if (kind === 'burst') A.burst();
        else if (kind === 'kicked') A.kicked();
        else if (kind === 'unlatch') A.unlatch();
        else if (kind === 'latch') A.latch();
        else if (kind === 'slam') { A.slam(speed); if (this.active && d === this.active.door && this.talk) this._closeTalk(); }
        else if (kind === 'stop') A.stop(speed);
    }

    // ---- who owns what
    _profile(b) { if (b._profile === undefined) b._profile = interiorProfile(b, classify(b).kind); return b._profile; }
    /** Someone's home (rather than a shop, the block's shared front door...) */
    _isHome(b) {
        const P = this.active && this.active.b === b ? this.active.plan.profile : this._profile(b);
        return P === 'house' || (P === 'apartment' && b.area < 90);
    }
    _shutB(b) {
        const P = this._profile(b);
        return P !== 'house' && P !== 'apartment' && P !== 'restaurant' && P !== 'bar' && this.night > INTERIOR_CONFIG.OPEN_NIGHT;
    }
    /** Is the street door of b locked right now? */
    _lockedB(b) {
        const s = this.visits.state(String(b.id), this.night);
        if (this._isHome(b)) return !s.picked && !s.guest && s.locked;
        if (this._shutB(b)) return !s.picked;
        if (this._profile(b) === 'shed') return !s.picked && s.locked;
        return false;
    }

    // ---- doors
    /**
     * The door you're at and looking at, or null:
     * { interior: true, side: 'door', text, door?, b?, portal?, knock, key, locked } (text is the whole prompt).
     * @param {boolean} holdingPick the lockpicks are in your hand
     */
    prompt(pos, dir, holdingPick = false) {
        if (this.inside) {
            const A = this.active, f = A.cur.frame, [u, v] = toLocal(f, pos.x, pos.z), y = pos.y - A.base, lu = dir.x * f.ux + dir.z * f.uz, lv = dir.x * f.vx + dir.z * f.vz, L = Math.hypot(lu, lv) || 1;
            let best = null, bd = DOOR.REACH;
            for (const d of A.doors) {
                if (Math.abs(y - d.y) > 1.4 || d === A.streetLeaf) continue;
                // (nearest point on its leaf, a stretch of it so the middle of the door counts as well as the handle)
                const [ku, kv] = d.at(0.6), du = ku - u, dv = kv - v, dist = Math.hypot(du, dv);
                if (dist >= bd) continue;
                if (dist > 0.45 && (du * lu + dv * lv) / (dist * L) < 0.55) continue;
                best = d; bd = dist;
            }
            if (!best) return null;
            const o = best.portal;
            if (o && o.unit && A.cur === A.plan && best.shut) {
                const key = `${A.b.id}/${o.unit.label}`, locked = this.visits.state(key, this.night).locked && !this.visits.state(key, this.night).picked && !this.visits.state(key, this.night).guest;
                return { interior: true, side: 'door', door: best, portal: o, knock: true, key, locked, text: `${o.unit.label}:  (E) Knock   (Click) ${locked && holdingPick ? 'Pick the lock' : 'Try the door'}` };
            }
            return { interior: true, side: 'door', door: best, portal: o, knock: false, text: '(Click) Take the door   (E) Swing it' };
        }
        const b = this._doorNear(pos, dir);
        if (!b) return null;
        const key = String(b.id), home = this._isHome(b), locked = this._lockedB(b), name = b.a.nm ? `${b.a.nm}: ` : '';
        const A = this.active && this.active.b === b ? this.active : null;
        if (A && !A.door.shut) return { interior: true, side: 'door', b, door: A.door, knock: false, key, text: `${name}(Click) Take the door   (E) Swing it` };
        if (home) return { interior: true, side: 'door', b, knock: true, key, locked, text: `${name}(E) Knock   (Click) ${locked && holdingPick ? 'Pick the lock' : 'Try the door'}` };
        return { interior: true, side: 'door', b, knock: false, key, locked, text: `${name}(Click) ${locked && holdingPick ? 'Pick the lock' : 'Open the door'}` };
    }

    /** Every building you can go into near (x, z): BG's, and the streamed towns' (`more`: streamBuildings.js). */
    _doorNear(pos, dir) {
        const at = { best: null, bd: INTERIOR_CONFIG.DOOR_REACH };
        for (const RB of [this.realBuildings, this.more]) if (RB && RB._grid) this._doorIn(RB, pos, dir, at);
        return at.best;
    }

    _doorIn(RB, pos, dir, at) {
        const G = RB._G, cx = Math.floor(pos.x / G), cz = Math.floor(pos.z / G);
        let { best, bd } = at;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
            const list = RB._grid.get((cx + i) * 100003 + cz + j);
            if (!list) continue;
            for (const b of list) {
                const d = b.door;
                if (!d || b._noInside) continue;
                const dx = d.x - pos.x, dz = d.z - pos.z, dist = Math.hypot(dx, dz);
                if (dist >= bd || dx * d.nx + dz * d.nz > 0.1) continue;
                if (dist > 0.5 && (dx * dir.x + dz * dir.z) / (dist * Math.hypot(dir.x, dir.z) || 1) < 0.5) continue;
                if (!this._profile(b)) { b._noInside = true; continue; }
                best = b; bd = dist;
            }
        }
        at.best = best; at.bd = bd;
    }

    /**
     * The counter you're at and looking at: { kind: 'till' | 'order' | 'jukebox', name, key, staff, menu: [[id, price], ...] }, or null.
     */
    service(pos, dir) {
        if (!this.inside || !this.plan.counters) return null;
        const A = this.active, f = this.plan.frame, [u, v] = toLocal(f, pos.x, pos.z), y = pos.y - A.base, lu = dir.x * f.ux + dir.z * f.uz, lv = dir.x * f.vx + dir.z * f.vz, L = Math.hypot(lu, lv) || 1;
        let best = null, bd = 1.15;
        for (const k of this.plan.counters) {
            const d = Math.hypot(k.u - u, k.v - v);
            if (Math.abs(k.y - y) > 1 || d >= bd || (!k.any && (lu * k.du + lv * k.dv) / L < 0.55)) continue;
            best = k; bd = d;
        }
        if (!best) return null;
        const b = A.b, P = this.plan.profile, menu = MENUS[P === 'bar' ? 'bar' : b.a.amenity] || MENUS.restaurant;
        return { kind: best.kind, name: b.a.nm || (P === 'bar' ? 'The bar' : P === 'retail' ? 'The shop' : 'The kitchen'), key: A.key, staff: this.staff(), menu: menu.map((id) => [id, menuPrice(id)]) };
    }

    /** Somebody who works here and can see you, or null. */
    staff() {
        let best = null, bd = 14;
        for (const p of this.people) {
            if (p.role !== 'staff' || p.ped.isDead || p.phase === 'cower' || p.phase === 'flee') continue;
            const d = this._playerPos ? Math.hypot(p.ped.position.x - this._playerPos.x, p.ped.position.z - this._playerPos.z) : 0;
            if (d < bd) { best = p.ped; bd = d; }
        }
        return best;
    }

    /** The music in the bar you're in, or by its door (bars.js BarAudio plays it), or null: { inside, level, bar }. */
    music() {
        const A = this.active;
        if (!A || A.plan.profile !== 'bar' || !this._playerPos) return null;
        if (!A.song) A.song = { song: (A.state.seed >>> 5) % 97 };
        if (A.in) return { inside: true, level: 0.75, bar: A.song };
        const D = A.b.door, k = Math.max(0, 1 - Math.hypot(this._playerPos.x - D.x, this._playerPos.z - D.z) / 16);
        return { inside: false, level: k * (A.door && A.door.angle > 0.4 ? 0.6 : 0.35), bar: A.song };
    }

    /** E at a door: knocks on a home, otherwise swings it. */
    use(spot) {
        if (spot.knock) return this.knock(spot);
        const d = this._doorOf(spot);
        if (!d) return false;
        if (!d.swingTo(d.angle < 0.4 ? 1.55 : 0, 0.9)) this._lockedNotice(spot);
        return true;
    }

    /** The door a prompt was about, built if it isn't yet. */
    _doorOf(spot) {
        if (spot.door) {
            if (spot.portal && spot.portal.unit) this._loadUnit(spot.portal);
            return spot.door;
        }
        const A = this._load(spot.b);
        return A ? A.door : null;
    }

    _lockedNotice() { if (this.hooks.toast) this.hooks.toast('Locked', 1100); }

    /** Takes a door's handle. 'held' (see `held`), 'locked', or null. */
    click(spot) {
        const d = this._doorOf(spot);
        if (!d) return null;
        if (spot.key && spot.portal) d.locked = this.visits.state(spot.key, this.night).locked && !this.visits.state(spot.key, this.night).picked && !this.visits.state(spot.key, this.night).guest;
        if (!d.grab()) { this._lockedNotice(); return 'locked'; }
        this.held = d;
        return 'held';
    }

    release() { if (this.held) { this.held.release(); this.held = null; } }

    /** The mouse moved (pixels) with a door in hand. `rx, rz` the view's right, `fx, fz` its forward, on the ground. */
    drag(dx, dy, rx, rz, fx, fz) {
        const d = this.held;
        if (!d || !this.active) return;
        const f = this.active.plan.frame, k = DOOR.DRAG, wx = rx * dx * k - fx * dy * k, wz = rz * dx * k - fz * dy * k;
        d.drag(wx * f.ux + wz * f.uz, wx * f.vx + wz * f.vz);
    }

    /** Where the handle you're holding is, in the world. */
    handleWorld(out) {
        const d = this.held || (this.active && this.active.knockAt);
        if (!d) return null;
        const A = this.active, [u, v] = d.knob(), [x, z] = toWorld(A.plan.frame, u, v);
        out.set(x, A.base + d.y + 1.0, z);
        return out;
    }

    /**
     * Where a door's lock is in the world (the deadbolt, a hand above the handle, on the face towards (px, pz)) and that
     * face's outward normal: lockpick.js mounts its lock there. False if the door isn't built.
     */
    lockWorld(spot, outPos, outNormal, px, pz) {
        const d = this._doorOf(spot), A = this.active;
        if (!d || !A) return false;
        const f = A.plan.frame, [ku, kv] = d.knob();
        const [x, z] = toWorld(f, ku, kv);
        const [u0, v0] = d.at(0), [u1, v1] = d.at(1);
        const [ax, az] = toWorld(f, u0, v0), [bx, bz] = toWorld(f, u1, v1);
        let nx = -(bz - az), nz = bx - ax;
        const l = Math.hypot(nx, nz) || 1;
        nx /= l; nz /= l;
        if ((px - x) * nx + (pz - z) * nz < 0) { nx = -nx; nz = -nz; }
        outNormal.set(nx, 0, nz);
        outPos.set(x + nx * (DOOR.THICK + 0.001), A.base + d.y + 1.16, z + nz * (DOOR.THICK + 0.001));
        return true;
    }

    /** The middle of a door, in the world (where a voice from behind it is heard), or null. */
    _doorPos(spot) {
        const d = this._doorOf(spot), A = this.active;
        if (!d || !A) return null;
        const [u, v] = d.at(0.5, 0), [x, z] = toWorld(A.plan.frame, u, v);
        return { x, y: A.base + d.y, z };
    }

    /** A lock's been picked. */
    unlock(spot) {
        const s = this.visits.state(spot.key, this.night);
        s.picked = true;
        s.locked = false;
        const d = this._doorOf(spot);
        if (d) { d.locked = false; d.latched = false; d.angle = 0.05; d.moved = true; }
        if (this.audio) this.audio.open();
    }

    /**
     * Your foot in a door you're at (a prompt()'s spot). 'thud' (it held), 'burst' (the lock gave: it's broken for good, and
     * whoever's in knows it), 'open', 'swing', or null (no door there).
     */
    kick(spot, pos, power = 0.4) {
        const d = this._doorOf(spot), A = this.active;
        if (!d || !A) return null;
        const s = spot.key ? this.visits.state(spot.key, this.night) : null;
        if (spot.portal && s) d.locked = s.locked && !s.picked && !s.guest;
        this.release();
        const [u, v] = toLocal(A.plan.frame, pos.x, pos.z), r = d.kick(u, v, power);
        const home = !!s && !!spot.knock, someone = home && this.visits.home(s, this.night);
        if (r === 'thud') { if (someone && Math.random() < 0.5) this.noise(spot); }
        else if (r === 'burst') {
            if (s) { s.picked = true; s.locked = false; s.tired = s.tired || someone; }
            this.knocking = null;
            if (someone && this.hooks.shout) this.hooks.shout(this.visits.line('fightWords'), this._doorPos(spot));
            // (someone's home, or a shut shop's alarm: the police hear about it)
            if (this.hooks.crime && (someone || !home)) this.hooks.crime('trespassing');
        }
        // whoever's right behind it gets it in the face
        if (r !== 'thud') for (const p of this.people) {
            if (p.ped.isDead || p.ped.state !== 'bar') continue;
            const [pu, pv] = this._localOf(p);
            if (Math.abs(p.spot.y - d.y) < 1 && d.dist(pu, pv, 0.6) < 0.75 && this.hooks.doorHit) this.hooks.doorHit(p.ped);
        }
        return r;
    }

    /** The lock's being worked and it's loud: someone in may come and look. */
    noise(spot) {
        const A = this.active, s = this.visits.state(spot.key, this.night);
        if (!A || !this.visits.home(s, this.night) || this.talk || this.knocking) return;
        this.knocking = { t: 1.5 + Math.random() * 2, answer: true, state: s, spot, noise: true };
    }

    // ---- knocking
    knock(spot) {
        if (this.knocking || this.talk) return false;
        const d = this._doorOf(spot);
        if (!d) return false;
        if (this.audio) this.audio.knock();
        if (this.hooks.knocked) this.hooks.knocked();
        const s = this.visits.state(spot.key, this.night), r = this.visits.knock(s, this.night);
        this.knocking = { t: r.delay, answer: r.answer, state: s, spot, shout: r.shout, shoutAt: r.delay * 0.45 };
        return true;
    }

    _planOfSpot(spot) { return spot.portal && spot.portal.unit && this.active.unit ? this.active.unit.plan : this.active.plan; }

    _updateKnock(dt, playerPos) {
        const K = this.knocking;
        if (!K) return;
        K.t -= dt;
        if (K.shout && K.t < K.shoutAt) {
            if (this.hooks.shout) this.hooks.shout(K.shout, this._doorPos(K.spot));
            K.shout = null;
        }
        if (K.t > 0) return;
        this.knocking = null;
        if (!K.answer) { if (this.hooks.toast) this.hooks.toast('No answer', 1500); return; }
        const plan = this._planOfSpot(K.spot), d = this._doorOf(K.spot);
        if (!d) return;
        const list = this.people.filter((q) => q.plan === plan && q.role === 'resident' && !q.ped.isDead && q.ped.state === 'bar');
        const stand = this._doorStand(plan, K.spot, d);
        const p = list.length ? list[Math.floor(Math.random() * list.length)] : this._spawn(plan, this.active.base, stand, 'resident');
        if (!p) return;
        this._placeAt(p, stand);
        p.phase = 'face';
        p.phaseFace = playerPos;
        d.locked = false;
        d.swingTo(0.95, 0.8);
        this.visits.home(K.state);
        const gun = this.hooks.heldGun ? this.hooks.heldGun() : false;
        const node = K.noise ? { kind: 'door', text: this.visits.line('noise'), options: this.visits.doorTalk(K.state, this.night, gun).options } : this.visits.doorTalk(K.state, this.night, gun);
        this._startTalk(p, node, d, K.state, K.spot);
    }

    /** Just inside a door, facing out. */
    _doorStand(plan, spot, d) {
        const o = spot.portal || plan.portals.find((q) => q.out);
        if (o && o.unit) { const e = plan.entry; return { u: e.u, v: e.v, y: e.y, du: e.du * -1, dv: e.dv * -1, kind: 'stand', role: 'resident', room: plan.rooms[0] }; }
        const A = this.active;
        if (A.lobby) {   // (a dark lobby behind the door; the rooms are elsewhere)
            return { u: A.street.c, v: A.street.ev + 0.85, y: A.street.floorY, du: 0, dv: -1, kind: 'stand', role: 'resident', room: plan.rooms[0] };
        }
        const e = plan.entry;
        return { u: e.u, v: e.v, y: e.y, du: -e.du, dv: -e.dv, kind: 'stand', role: 'resident', room: plan.rooms[0] };
    }

    _placeAt(p, s) {
        const f = p.plan.frame, [x, z] = toWorld(f, s.u, s.v), yaw = Math.atan2(f.ux * s.du + f.vx * s.dv, f.uz * s.du + f.vz * s.dv);
        if (p.spot && p.spot.occ === p) p.spot.occ = null;
        p.home = p.home || p.spot;
        p.spot = s;
        p.ped.position.x = x; p.ped.position.z = z;
        p.ped.ai.yaw = yaw;
        p.ped.mesh.rotation.set(0, yaw, 0);
        p.route = null;
    }

    // ---- talking
    _startTalk(p, node, door, state, spot = null) {
        this.talk = { p, node, door, state, spot, t: 0, idle: 0 };
        this._showTalk(node.text, node.options);
    }

    _name(p) { return (this.hooks.nameOf && this.hooks.nameOf(p.ped)) || 'Resident'; }

    _showTalk(text, options) {
        const T = this.talk;
        if (this.hooks.talk) this.hooks.talk(T ? { speaker: this._name(T.p), text, options: options || [], ped: T.p.ped } : null);
    }

    _closeTalk(closeDoor = true) {
        const T = this.talk;
        if (!T) return;
        this.talk = null;
        if (this.hooks.talk) this.hooks.talk(null);
        if (closeDoor && T.door && T.node.kind === 'door') {
            T.door.swingTo(0, 0.9);
            if (T.state.locked) T.door.locked = true;
        }
        if (T.p && !T.p.ped.isDead && T.p.phase === 'face') this._goBack(T.p);
    }

    /** Back to where they were, by a route if they can walk it. */
    _goBack(p) {
        if (!this.active) return;
        const s = p.home || p.spot, [u, v] = this._localOf(p);
        p.spot = s;
        const route = p.plan.route([u, v], [s.u, s.v], s.y);
        if (route) { p.route = route; p.ri = 0; p.phase = 'walk'; } else { this._placeAt(p, s); p.phase = 'do'; p.timer = 8 + Math.random() * 20; }
    }

    /** You chose an answer: option number i (0-based). */
    choose(i) {
        const T = this.talk;
        if (!T) return false;
        const opt = (T.options || T.node.options)[i];
        if (!opt) return false;
        const ctx = { night: this.night, drunk: this.hooks.drunk ? this.hooks.drunk() : 0, gun: this.hooks.heldGun ? this.hooks.heldGun() : false };
        const r = this.visits.respond(T.state, T.node, opt.id, ctx);
        T.idle = 0;
        this._apply(T, r);
        return true;
    }

    _apply(T, r) {
        const p = T.p, s = T.state, say = (x) => { T.options = []; this._showTalk(x, []); };
        switch (r.outcome) {
            case null: case undefined:
                T.options = r.options || T.options;
                this._showTalk(r.text, r.options || T.options || T.node.options);
                return;
            case 'money':
                if (this.hooks.money) this.hooks.money(r.amount);
                T.options = r.options;
                this._showTalk(r.text, r.options);
                return;
            case 'invite':
                say(r.text);
                T.door.locked = false;
                T.door.swingTo(1.6, 0.9);
                this._endAfter(2.6, false);
                return;
            case 'stay':
                say(r.text);
                this._endAfter(2.2, false);
                return;
            case 'refuse': case 'leave':
                say(r.text);
                this._endAfter(2.2, true);
                return;
            case 'police':
                say(r.text);
                if (this.hooks.crime) this.hooks.crime('trespassing');
                this._endAfter(2.4, true);
                return;
            case 'robbery':
                say(r.text);
                if (this.hooks.crime) this.hooks.crime('armed_robbery');
                T.door.locked = false;
                T.door.swingTo(1.6, 0.5);
                p.phase = 'cower';
                p.timer = 40;
                this._endAfter(2.2, false);
                return;
            case 'askLeave':
                say(r.text);
                if (this.active) this.active.evict = { p, state: s, t: VISIT.LEAVE_TIME, say: 5 };
                this._endAfter(2.8, false, true);
                return;
            default:
                this._endAfter(2, true);
        }
    }

    _endAfter(secs, closeDoor, keepFacing = false) {
        if (this.talk) { this.talk.endIn = secs; this.talk.closeDoor = closeDoor; this.talk.keepFacing = keepFacing; }
    }

    _updateTalk(dt, playerPos) {
        const T = this.talk;
        if (!T) return;
        const ped = T.p.ped;
        if (ped.isDead || ped.state !== 'bar' || !this.active) { this._closeTalk(false); return; }
        if (T.endIn !== undefined) {
            T.endIn -= dt;
            if (T.endIn <= 0) {
                const keep = T.keepFacing, p = T.p;
                this._closeTalk(T.closeDoor);
                if (keep && p.phase !== 'cower') p.phase = 'face';
            }
            return;
        }
        const dist = Math.hypot(ped.position.x - playerPos.x, ped.position.z - playerPos.z);
        if (T.node.kind === 'door') {
            if (dist > 5) {   // you walked off
                T.state.refused += 0;
                this._closeTalk(true);
            } else if (this.inside) {
                // shouldered past them: that's walking in unannounced
                const s = T.state, gun = this.hooks.heldGun ? this.hooks.heldGun() : false, p = T.p;
                this._closeTalk(false);
                p.phase = 'face';
                this._startTalk(p, this.visits.caughtTalk(s, gun), null, s);
            }
            return;
        }
        // found in the house: they want an answer
        T.idle += dt;
        if (T.idle > VISIT.IGNORE_AFTER || dist > 6) {
            T.idle = 0;
            const r = this.visits.ignored(T.node);
            if (r.outcome) this._apply(T, r);
            else this._showTalk(r.text, T.options || T.node.options);
        }
    }

    /** Walked into a home (or a shop that's shut): whoever's in notices. */
    _entered(plan, state, shut) {
        const A = this.active;
        if (shut) {
            if (!state.alarm && Math.random() < 0.4) { state.alarm = true; A.alarm = 12 + Math.random() * 10; }
            return;
        }
        if (!state || state.guest) return;
        A.notice = { t: 0.6 + Math.random() * 2.5, plan, state };
    }

    _updateVisit(dt, playerPos) {
        const A = this.active;
        if (!A) return;
        if (A.alarm !== undefined) {
            A.alarm -= dt;
            if (A.alarm <= 0) { A.alarm = undefined; if (this.hooks.crime) this.hooks.crime('burglary'); }
        }
        const N = A.notice;
        if (N && this.inside) {
            N.t -= dt;
            if (N.t <= 0 && !this.talk) {
                const y = playerPos.y - A.base, list = this.people.filter((q) => q.plan === N.plan && q.role === 'resident' && !q.ped.isDead && q.ped.state === 'bar' && Math.abs(q.spot.y - y) < 1.2);
                N.t = 2;
                if (list.length) {
                    list.sort((a, b) => this._distTo(a, playerPos) - this._distTo(b, playerPos));
                    const p = list[0];
                    p.phase = 'approach';
                    p.home = p.home || p.spot;
                    p.chase = { t: 0, state: N.state };
                    A.notice = null;
                }
            }
        } else if (N && !this.inside) A.notice = null;
        // told to leave
        const E = A.evict;
        if (E) {
            if (!this.inside) {   // you went: they shut the door behind you
                A.evict = null;
                E.state.locked = true;
                E.state.guest = false;
                if (A.door) { A.door.swingTo(0, 1); A.door.locked = true; }
                if (E.p && !E.p.ped.isDead) this._goBack(E.p);
                return;
            }
            const p = E.p;
            if (p.ped.isDead || p.ped.state !== 'bar') { A.evict = null; return; }
            E.t -= dt;
            E.say -= dt;
            if (!this.talk && E.say <= 0) { E.say = 5 + Math.random() * 3; if (this.hooks.say) this.hooks.say(p.ped, this.visits.line('leaveReminder')); }
            if (!this.talk && p.phase !== 'approach' && this._distTo(p, playerPos) > 3) { p.phase = 'approach'; p.chase = { t: 0, follow: true }; }
            if (E.t <= 0 && !this.talk) {
                A.evict = null;
                this._escalate(p, E.state);
            }
        }
    }

    _distTo(p, pos) { return Math.hypot(p.ped.position.x - pos.x, p.ped.position.z - pos.z); }

    _escalate(p, state) {
        const how = this.visits.escalate(state), ped = p.ped;
        if (how === 'fight') {
            if (this.hooks.say) this.hooks.say(ped, this.visits.line('fightWords'));
            p.phase = 'fight';
            ped.ai.fighter = true; ped.ai.fightTime = 0; ped.ai.punchCd = 0.4 + Math.random() * 0.8; ped.ai.punchSlow = 1.5;
            ped.state = 'fighting';
        } else {
            if (this.hooks.say) this.hooks.say(ped, this.visits.line(this.visits.police ? 'calling' : 'noCops'));
            if (this.hooks.crime) this.hooks.crime('trespassing');
            if (how === 'flee') this.onPanic(ped);
            else this._goBack(p);
        }
    }

    // ---- going in and out
    /** Builds a building's rooms behind its door (you're not in them yet). */
    _load(b) {
        if (this.active && this.active.b === b) return this.active;
        const plan = buildPlan(b, classify(b), b.door);
        if (!plan) { b._noInside = true; return null; }
        this.clear();
        const { ring } = b;
        let base = -Infinity;
        for (const [x, z] of [...ring, [b.cx, b.cz]]) base = Math.max(base, this.groundY(x, z));
        base += 0.12;
        const f = plan.frame, D = b.door, [eu, ev] = toLocal(f, D.x, D.z), g = this.groundY(D.x + D.nx * 0.8, D.z + D.nz * 0.8), gy = g - base;
        const key = String(b.id), state = this.visits.state(key, this.night), home = plan.profile === 'house';
        const po = plan.portals.find((q) => q.out);
        // the rooms line up with the door when the way in is on the same wall, about in the same place
        const lined = po.side === 'v0' && Math.abs(po.at - ev) < 1.2 && Math.abs(po.c - eu) < 0.85;
        const c = lined ? po.c : eu, half = 0.5, hc0 = Math.min(c, eu) - 0.62, hc1 = Math.max(c, eu) + 0.62;
        const street = { hc0, hc1, c0: c - half, c1: c + half, c, ev, at: lined ? po.at : ev + 0.06, gy, floorY: lined ? 0 : gy, top: Math.max(lined ? INT.DOOR_H + 0.25 : gy + INT.DOOR_H + 0.25, gy + 2.7), lobby: !lined };
        const A = { b, plan, cur: plan, in: false, unit: null, doors: [], door: null, base, home, state, street, lobby: !lined, shut: this._shutB(b), key };
        A.back = { x: D.x + D.nx * 1.1, y: g, z: D.z + D.nz * 1.1 };
        this.active = A;
        const locked = this._lockedB(b);
        const colour = D.col || STREET_COLOURS[(state.seed >>> 3) % STREET_COLOURS.length];   // (the door you saw from the street)
        const group = this._addPlan(plan, base, street, (L) => {
            const d = new SwingDoor({ ...L, key: L.portal ? (L.portal.unit ? `${key}/${L.portal.unit.label}` : key) : null, onEvent: this._evDoor, locked: L.portal && !L.portal.unit && lined ? locked : false });
            if (L.portal) d.portal = L.portal;
            d.col = L.portal ? (L.portal.unit ? '#6a4a30' : colour) : '#c6c0b5';
            if (L.portal && L.portal.out && lined) A.door = d;
            return d;
        });
        if (!lined) {
            // the door on the street opens onto a dark lobby; through it you're in the rooms
            const s = new SwingDoor({ hu: c - half, hv: ev + 0.05, cu: 1, cv: 0, su: 0, sv: 1, w: 1, y: gy, onEvent: this._evDoor, locked, key });
            s.col = colour;
            A.door = s;
            A.streetLeaf = s;
            A.doors.push(s);
            group.leafExtra = new LeafMesh(plan.frame, base, [s], this.materials.plain, group);
            A.meshes.push(group.leafExtra);
        }
        // the hole in the shell, and no grass through the floor
        const [cx, cz] = toWorld(f, (hc0 + hc1) / 2, ev), wx = f.ux, wz = f.uz;
        setDoorCut(cx, cz, wx, wz, (hc1 - hc0) / 2, 0.5, base + gy - 0.5, base + street.top);
        const G = this.grass();
        if (G) {
            const pts = b.ring.map(([x, z]) => new THREE.Vector2(x, z)), tris = [];
            for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) tris.push(pts[i].x, pts[i].y, pts[j].x, pts[j].y, pts[k].x, pts[k].y);
            G.setInsideBlock(Float32Array.from(tris));
        }
        this.group.visible = true;
        this._populate(plan, base);
        this._emitTops(plan, base, key);
        return A;
    }

    /** Draws a plan and hangs its doors. `make(leaf)` makes each door. */
    _addPlan(plan, base, street, make) {
        const A = this.active, group = new THREE.Group();
        group.matrixAutoUpdate = false;
        this.group.add(group);
        meshPlan(plan, base, this.materials, group, street);
        const doors = plan.leaves.map(make);
        A.doors.push(...doors);
        A.meshes = A.meshes || [];
        const leaf = doors.length ? new LeafMesh(plan.frame, base, doors, this.materials.plain, group) : null;
        if (leaf) A.meshes.push(leaf);
        plan._group = group;
        plan._doors = doors;
        plan._leafMesh = leaf;
        return group;
    }

    /** A flat's rooms, built behind its door in the corridor. */
    _loadUnit(o) {
        const A = this.active;
        if (!A) return null;
        if (A.unit && A.unit.portal === o) return A.unit;
        if (A.unit) this._dropUnit();
        const hand = o.unit.fixed && FLAT_BUILDERS[o.unit.fixed.id];   // (a flat laid out by hand: Imogen's)
        const plan = hand ? hand(A.plan, o) : buildUnit(A.plan, o), key = `${A.b.id}/${o.unit.label}`;
        const state = this.visits.state(key, this.night);
        A.unit = { portal: o, plan, key, state };
        this._addPlan(plan, A.base, null, (L) => { const d = new SwingDoor({ ...L, onEvent: this._evDoor }); d.col = '#c6c0b5'; return d; });
        this._populate(plan, A.base);
        this._emitTops(plan, A.base, key);
        return A.unit;
    }

    _dropUnit() {
        const A = this.active, U = A.unit;
        if (!U) return;
        this._dropPeople(U.plan);
        if (this.hooks.topsGone) this.hooks.topsGone(U.plan);
        const g = U.plan._group;
        this.group.remove(g);
        g.traverse((m) => { if (m.isMesh) m.geometry.dispose(); });
        A.doors = A.doors.filter((d) => !U.plan._doors.includes(d));
        if (U.plan._leafMesh) A.meshes = A.meshes.filter((m) => m !== U.plan._leafMesh);
        A.unit = null;
    }

    /**
     * You're walking (dx, dz) at `pos`: is that through a door that's open? Returns where it takes you
     * { x, y, z, go() } (game.html walks you there, go() when it starts), or null.
     */
    crossing(pos, dx, dz) {
        const A = this.active;
        if (!A) return null;
        const m = Math.hypot(dx, dz);
        if (m < 1e-5) return null;
        if (!A.in) {
            const d = A.door, D = A.b.door;
            if (!d || d.angle < 0.65) return null;
            const ox = D.x - pos.x, oz = D.z - pos.z, along = -(ox * D.nx + oz * D.nz), f = A.plan.frame, [u] = toLocal(f, pos.x, pos.z);
            if (along < 0 || along > 1.4 || Math.abs(u - A.street.c) > 0.55) return null;
            if ((dx * -D.nx + dz * -D.nz) / m < 0.3) return null;
            const e = A.plan.entry, [x, z] = A.lobby ? toWorld(f, e.u, e.v) : toWorld(f, e.u, e.v);
            return { x, y: A.base + e.y, z, go: () => this._arriveIn() };
        }
        const cur = A.cur, f = cur.frame, [u, v] = toLocal(f, pos.x, pos.z), y = pos.y - A.base;
        const du = dx * f.ux + dz * f.uz, dv = dx * f.vx + dz * f.vz;
        for (const o of cur.portals) {
            if (Math.abs(y - o.y) > 0.5) continue;
            const a = o.nu ? u : v, c = o.nu ? v : u, n = o.nu || o.nv, dist = (o.at - a) * n;
            if (dist < -0.1 || dist > 0.85 || Math.abs(c - o.c) > 0.5) continue;
            if (((o.nu ? du : dv) * n) / m < 0.3) continue;
            const door = A.doors.find((q) => q.portal === o) || (o.toHall && A.unit && A.doors.find((q) => q.portal === A.unit.portal)) || (o.out && A.door);
            if (!door || door.angle < 0.65) continue;
            if (o.unit) {
                const U = this._loadUnit(o), e = U.plan.entry, [x, z] = toWorld(f, e.u, e.v);
                return { x, y: A.base + e.y, z, go: () => { A.cur = U.plan; this._entered(U.plan, U.state.guest ? null : U.state, false); } };
            }
            if (o.toHall) {
                const h = A.unit.portal, hu = h.nu ? h.at - h.nu * 0.8 : h.c, hv = h.nu ? h.c : h.at - h.nv * 0.8, [x, z] = toWorld(f, hu, hv);
                return { x, y: A.base + h.y, z, go: () => { A.cur = A.plan; if (A.unit.state) A.unit.state.guest = false; A.notice = null; } };
            }
            return { x: A.back.x, y: A.back.y, z: A.back.z, go: () => this._arriveOut() };
        }
        return null;
    }

    _arriveIn() {
        const A = this.active, plan = A.plan;
        A.in = true;
        A.cur = plan;
        const us = plan.poly.map((q) => q[0]), vs = plan.poly.map((q) => q[1]);
        setShellCut(plan.frame, Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs));
        if (A.home) this._entered(plan, A.state, false);
        else if (A.shut) this._entered(plan, A.state, true);
    }

    _arriveOut() {
        const A = this.active;
        A.in = false;
        setShellCut(null);
        A.notice = null;
        if (A.state && A.state.guest && !A.evict) A.state.guest = false;
    }

    /** (Debug and the dev menu: straight in, welcome.) */
    enter(b, from) {
        const A = this._load(b);
        if (!A) return null;
        if (from) A.back = { x: from.x, y: from.y, z: from.z };
        A.state.guest = true;
        this._arriveIn();
        if (A.door) A.door.locked = false;
        A.notice = null;
        const e = A.plan.entry, f = A.plan.frame, [x, z] = toWorld(f, e.u, e.v), wx = f.ux * e.du + f.vx * e.dv, wz = f.uz * e.du + f.vz * e.dv;
        return { x, y: A.base + e.y, z, yaw: Math.atan2(-wx, -wz) };
    }

    /** (Debug) straight into flat number i of the corridor you're in. */
    debugUnit(i = 0) {
        const A = this.active, o = A && A.plan.portals.filter((p) => p.unit)[i];
        if (!o) return null;
        const U = this._loadUnit(o), e = U.plan.entry, f = U.plan.frame, [x, z] = toWorld(f, e.u, e.v);
        U.state.guest = true;
        A.cur = U.plan;
        return { x, y: A.base + e.y, z };
    }

    /** (Debug) back out of a flat, or out of the building. */
    debugOut() {
        const A = this.active;
        if (!A) return null;
        if (A.cur !== A.plan) {
            const h = A.unit.portal, f = A.plan.frame, u = h.nu ? h.at - h.nu * 0.8 : h.c, v = h.nu ? h.c : h.at - h.nv * 0.8, [x, z] = toWorld(f, u, v);
            A.cur = A.plan;
            return { x, y: A.base + h.y, z };
        }
        return this.leave();
    }

    /** (Debug) out to the street. */
    leave() {
        const A = this.active;
        const back = A && A.back;
        if (A && A.in) this._arriveOut();
        this.clear();
        return back;
    }

    _clearMeshes() {
        for (let i = this.group.children.length - 1; i >= 0; i--) {
            const m = this.group.children[i];
            if (this._warm.includes(m)) continue;
            this.group.remove(m);
            m.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
        }
    }

    clear() {
        this.release();
        if (this.talk) this._closeTalk(false);
        this.knocking = null;
        this._dropPeople();
        if (this.hooks.topsGone) this.hooks.topsGone(null);
        this._clearMeshes();
        if (this.active) {
            setShellCut(null);
            setDoorCut(null);
            const g = this.grass();
            if (g) g.setInsideBlock(null);
        }
        this.active = null;
        this.group.visible = false;
        this.light.intensity = 0;
    }

    // ---- standing and walking (world space in, for game.html)
    /** The floor under you, or -Infinity when you're not in a building. */
    floorAt(x, z, y) {
        if (!this.inside) return -Infinity;
        const [u, v] = toLocal(this.plan.frame, x, z), f = this.plan.floorAt(u, v, y - this.active.base);
        return f === null ? -Infinity : f + this.active.base;
    }

    blocked(x, z, y) {
        const [u, v] = toLocal(this.plan.frame, x, z), ly = y - this.active.base;
        return this.plan.blocked(u, v, ly) || !this._doorsLet(u, v, ly);
    }

    /** Can you stand here, doors considered? Those ajar get pushed out of the way; latched ones don't give. */
    _doorsLet(u, v, y) {
        const R = INT.R - 0.08;
        for (const d of this.active.doors) {
            if (d === this.active.streetLeaf || !d.hits(u, v, R, y) || d === this.held) continue;
            if (!d.push(u, v, R)) return false;
        }
        return true;
    }

    /** Moves `pos` by (dx, dz), sliding along the rooms' own walls (they're rarely square to the world). */
    slide(pos, dx, dz) {
        const f = this.plan.frame, y = pos.y - this.active.base;
        let [u, v] = toLocal(f, pos.x, pos.z);
        const du = dx * f.ux + dz * f.uz, dv = dx * f.vx + dz * f.vz;
        const ok = (a, b) => !this.plan.blocked(a, b, y) && this._doorsLet(a, b, y);
        if (ok(u + du, v + dv)) { u += du; v += dv; } else {
            if (ok(u + du, v)) u += du;
            if (ok(u, v + dv)) v += dv;
        }
        [pos.x, pos.z] = toWorld(f, u, v);
    }

    /** The nearest wall or piece of furniture a shot hits (impacts.js raycastWorld): { point, normal, distance } or null. */
    raycast(origin, dir, far) {
        if (!this.inside) return null;
        const f = this.plan.frame, base = this.active.base;
        const [ou, ov] = toLocal(f, origin.x, origin.z), oy = origin.y - base;
        const du = dir.x * f.ux + dir.z * f.uz, dv = dir.x * f.vx + dir.z * f.vz, dy = dir.y;
        let best = far, n = null;
        for (const s of this.plan.solids) {
            let t0 = 0, t1 = best, ax = -1;
            const slab = (o, d, a, b, i) => {
                if (Math.abs(d) < 1e-9) return o >= a && o <= b;
                let p = (a - o) / d, q = (b - o) / d;
                if (p > q) [p, q] = [q, p];
                if (p > t0) { t0 = p; ax = i; }
                t1 = Math.min(t1, q);
                return t0 <= t1;
            };
            if (!slab(ou, du, s.u0, s.u1, 0) || !slab(ov, dv, s.v0, s.v1, 1) || !slab(oy, dy, s.y0, s.y1, 2) || ax < 0 || t0 >= best) continue;
            best = t0;
            n = ax === 0 ? [-Math.sign(du), 0, 0] : ax === 1 ? [0, 0, -Math.sign(dv)] : [0, -Math.sign(dy), 0];
        }
        if (!n) return null;
        return {
            distance: best,
            point: new THREE.Vector3(origin.x + dir.x * best, origin.y + dir.y * best, origin.z + dir.z * best),
            normal: new THREE.Vector3(f.ux * n[0] + f.vx * n[2], n[1], f.uz * n[0] + f.vz * n[2]),
            object: this.group
        };
    }

    /** What the furniture's tops are (desks, tables, counters...) for looseThings.js to put things on: hooks.tops(list, plan, key). */
    _emitTops(plan, base, key) {
        if (!this.hooks.tops || !plan.tops || !plan.tops.length) return;
        const f = plan.frame;
        this.hooks.tops(plan.tops.map((t, i) => ({
            kind: t.kind, y: base + t.y, w: t.u1 - t.u0, d: t.v1 - t.v0, g: t.g, i,
            at: (fu, fv) => toWorld(f, t.u0 + (t.u1 - t.u0) * fu, t.v0 + (t.v1 - t.v0) * fv)
        })), plan, key);
    }

    // ---- people
    _shut() { return !!this.active && this._shutB(this.active.b); }

    _populate(plan, base) {
        if (!this.pedestrians || typeof this.pedestrians.spawnControlled !== 'function') return;
        if (this._shut()) return;
        const A = this.active, prof = plan.profile, area = plan.rooms.reduce((a, r) => a + (r.u1 - r.u0) * (r.v1 - r.v0), 0);
        const free = plan.spots.slice();
        const take = (role, n) => {
            for (let i = 0; i < n; i++) {
                const list = free.filter((s) => s.role === role || s.role === 'any');
                if (!list.length) return;
                // (mostly those who sit)
                const seats = list.filter((s) => s.seatH), from = seats.length && Math.random() < 0.65 ? seats : list, s = from[Math.floor(Math.random() * from.length)];
                if (!s) continue;
                free.splice(free.indexOf(s), 1);
                this._spawn(plan, base, s, role);
            }
        };
        const M = INTERIOR_CONFIG.MAX_PEOPLE;
        if (prof === 'house' || prof === 'apartment') {
            const isCorridor = plan.label === undefined && plan.portals.some((o) => o.unit);
            if (isCorridor) { take('resident', 1 + Math.floor(Math.random() * 3)); return; }
            const s = plan.label !== undefined ? (A.unit && A.unit.state) : A.state;
            if (s && !this.visits.home(s, this.night)) return;   // nobody in
            take('resident', 1 + Math.floor(Math.random() * Math.min(4, 1 + area / 45)));
        } else if (prof === 'bar') {
            // quiet by day, packed by night: on the floor, round the pool table, at the bar
            const n = Math.min(INTERIOR_CONFIG.BAR_PEOPLE, Math.round(area / (18 - 11 * this.night)));
            take('staff', area > 120 ? 2 : 1);
            const lively = free.filter((s) => s.kind === 'dance' || s.kind === 'pool' || s.kind === 'darts');
            for (const s of lively) if (this.people.length < n && Math.random() < (s.kind === 'dance' ? this.night * 0.75 : 0.35 + this.night * 0.6)) { free.splice(free.indexOf(s), 1); this._spawn(plan, base, s, 'customer'); }
            take('customer', Math.max(1, n - this.people.length));
        } else if (prof !== 'shed') {
            take('staff', Math.min(M / 2, Math.ceil(area / 90)));
            take('customer', Math.min(M / 2, Math.floor(area / 45)));
        }
    }

    _spawn(plan, base, s, role) {
        const f = plan.frame, [x, z] = toWorld(f, s.u, s.v);
        const yaw = Math.atan2(f.ux * s.du + f.vx * s.dv, f.uz * s.du + f.vz * s.dv);
        const style = role === 'staff' ? 'worker' : plan.profile === 'bar' && Math.random() < 0.4 + this.night * 0.4 ? 'partier' : STYLES[Math.floor(Math.random() * STYLES.length)];
        const ped = this.pedestrians.spawnControlled(x, z, base + s.y, yaw, style, this);
        ped.ai.yaw = yaw;
        ped.mesh.rotation.set(0, yaw, 0);
        const p = { ped, plan, base, spot: s, role, phase: 'do', timer: 8 + Math.random() * 30, route: null, ri: 0, phaseT: Math.random() * 10, speed: 0.9 + Math.random() * 0.4 };
        s.occ = p;
        ped.intPerson = p;
        this.people.push(p);
        return p;
    }

    _dropPeople(plan = null) {
        for (let i = this.people.length - 1; i >= 0; i--) {
            const p = this.people[i];
            if (plan && p.plan !== plan) continue;
            if (this.talk && this.talk.p === p) this._closeTalk(false);
            if (!p.ped.isDead && this.pedestrians) this.pedestrians.removePed(p.ped);
            this.people.splice(i, 1);
        }
    }

    /** (Called by pedestrians.js when a shot or the like sets them running): out of the door if they're on its floor, else they cower. */
    onPanic(ped) {
        ped.state = 'bar';
        const p = ped.intPerson;
        if (!p) return;
        if (this.talk && this.talk.p === p) this._closeTalk(false);
        const A = this.active;
        if (A && A.evict && A.evict.p === p) A.evict = null;
        const e = p.plan.entry;
        if (e && Math.abs(p.spot.y - e.y) < 0.5) {
            const route = p.plan.route([this._localOf(p)[0], this._localOf(p)[1]], [e.u, e.v], p.spot.y);
            if (route) { p.route = route; p.ri = 0; p.phase = 'flee'; p.timer = 0; return; }
        }
        p.phase = 'cower';
        p.timer = 20 + Math.random() * 15;
    }

    _localOf(p) { return toLocal(p.plan.frame, p.ped.position.x, p.ped.position.z); }

    /** Coming to you: a walk that's replanned every moment; at arm's length they stop and (the first time) have it out. */
    _approach(p, dt, rig) {
        const pos = this._playerPos, ped = p.ped;
        if (!pos) return;
        const d = this._distTo(p, pos), C = p.chase;
        C.t -= dt;
        if (d < 1.8) {
            p.route = null;
            p.phase = 'face';
            if (C.state && !this.talk) {
                const gun = this.hooks.heldGun ? this.hooks.heldGun() : false;
                this._startTalk(p, this.visits.caughtTalk(C.state, gun), null, C.state);
            }
            p.chase = null;
            if (rig) poseIdle(rig, this.time);
            return;
        }
        if (!p.route || C.t <= 0 || p.ri >= p.route.length) {
            C.t = 1;
            const f = p.plan.frame, [u, v] = this._localOf(p), [tu, tv] = toLocal(f, pos.x, pos.z);
            p.route = p.plan.route([u, v], [tu, tv], p.spot.y);
            p.ri = 0;
            if (!p.route) { p.phase = 'face'; p.chase = null; return; }
        }
        p.speed2 = 1.7;
        this._walk(p, dt, rig);
    }

    updatePed(ped, dt) {
        const p = ped.intPerson;
        if (!p) { ped.barCtl = null; ped.state = 'walking'; return; }
        p.phaseT += dt;
        const rig = ped.mesh.userData.rig;
        if (p.phase === 'approach') { this._approach(p, dt, rig); return; }
        if (p.phase === 'walk' || p.phase === 'flee') { this._walk(p, dt, rig); return; }
        if (p.phase === 'face') {
            const pos = this._playerPos;
            if (pos) {
                const yaw = Math.atan2(pos.x - ped.position.x, pos.z - ped.position.z);
                ped.ai.yaw = yaw;
                ped.mesh.rotation.set(0, yaw, 0);
            }
            if (rig) poseIdle(rig, this.time + p.phaseT);
            const A = this.active;
            if (!(this.talk && this.talk.p === p) && !(A && A.evict && A.evict.p === p)) this._goBack(p);
            return;
        }
        if (p.phase === 'cower') {
            p.timer -= dt;
            if (rig) {
                resetRig(rig);
                rig.body.position.y = -0.42;
                rig.torso.rotation.x = 0.6;
                rig.legL.rotation.x = rig.legR.rotation.x = -0.8;
                rig.kneeL.rotation.x = rig.kneeR.rotation.x = 1.6;
                rig.shoulderL.rotation.set(-2.4, 0, -0.3);
                rig.shoulderR.rotation.set(-2.4, 0, 0.3);
                rig.elbowL.rotation.x = rig.elbowR.rotation.x = -1.6;
            }
            if (p.timer <= 0) p.phase = 'do';
            return;
        }
        p.timer -= dt;
        if (p.timer <= 0 && !this._nextSpot(p)) p.timer = 6 + Math.random() * 12;
        if (rig) this._pose(p, rig);
    }

    /** Somewhere else on this floor, free and of their role, if there is one. */
    _nextSpot(p) {
        const here = p.spot, plan = p.plan;
        const list = plan.spots.filter((s) => s !== here && !s.occ && s.y === here.y && (s.role === p.role || s.role === 'any' || (p.role === 'customer' && s.role === 'customer')));
        if (!list.length) return false;
        const s = list[Math.floor(Math.random() * list.length)];
        const [u, v] = this._localOf(p);
        const to = s.off || [s.u, s.v];
        const route = plan.route([u, v], to, here.y);
        if (!route) return false;
        here.occ = null;
        s.occ = p;
        p.spot = s;
        p.home = null;
        p.route = s.off ? [...route, [s.u, s.v]] : route;
        p.ri = 0;
        p.phase = 'walk';
        return true;
    }

    _walk(p, dt, rig) {
        const { ped, plan } = p, run = p.phase === 'flee', speed = run ? 3.4 : p.phase === 'approach' ? (p.speed2 || 1.7) : p.speed;
        if (!p.route || p.ri >= p.route.length) { this._arrive(p); return; }
        const [tu, tv] = p.route[p.ri], [u, v] = this._localOf(p), du = tu - u, dv = tv - v, d = Math.hypot(du, dv);
        if (d < 0.12) { p.ri++; return; }
        const step = Math.min(d, speed * dt), f = plan.frame;
        [ped.position.x, ped.position.z] = toWorld(f, u + du / d * step, v + dv / d * step);
        const yaw = Math.atan2(f.ux * du + f.vx * dv, f.uz * du + f.vz * dv);
        ped.ai.yaw = yaw;
        ped.mesh.rotation.set(0, yaw, 0);
        if (rig) poseWalk(rig, (p.stride = (p.stride || 0) + speed * dt * strideRate(speed)), speed);
        // they open whatever door's in their way, and leave it
        const A = this.active;
        if (A) for (const D of A.doors) if (D.angle < 0.8 && !D.held && Math.abs(D.y - p.spot.y) < 0.5 && D.dist(u, v) < 0.9 && D !== A.door) { D.locked = false; D.swingTo(1.5, 0.6); }
    }

    _arrive(p) {
        const { ped, plan } = p;
        if (p.phase === 'flee') {   // out of the door
            const i = this.people.indexOf(p);
            if (i >= 0) this.people.splice(i, 1);
            if (p.spot.occ === p) p.spot.occ = null;
            this.pedestrians.removePed(ped);
            return;
        }
        if (p.phase === 'approach') return;
        const s = p.spot, f = plan.frame;
        [ped.position.x, ped.position.z] = toWorld(f, s.u, s.v);
        const yaw = Math.atan2(f.ux * s.du + f.vx * s.dv, f.uz * s.du + f.vz * s.dv);
        ped.ai.yaw = yaw;
        ped.mesh.rotation.set(0, yaw, 0);
        p.phase = 'do';
        p.home = null;
        p.timer = (s.seatH ? 18 : 7) + Math.random() * 30;
    }

    _pose(p, r) {
        const s = p.spot, t = this.time + p.phaseT, k = p.ped.mesh.scale.y || 1;
        if (s.kind === 'sit') poseSeated(r, s.seatH, k, 'ride', t, Math.sin(t * 0.3) * 0.5);
        else if (s.kind === 'work' && s.seatH) {
            poseSeated(r, s.seatH, k, 'table', t, 0);
            r.elbowL.rotation.x = -0.75 + Math.sin(t * 9) * 0.08;
            r.elbowR.rotation.x = -0.75 + Math.sin(t * 9 + 2) * 0.08;
        } else if (s.kind === 'dance') poseDance(r, this.time, p.phaseT);
        else if (s.kind === 'pool') posePool(r, t);
        else if (s.kind === 'darts') poseDarts(r, t);
        else if (s.kind === 'work') poseUse(r, t);
        else poseIdle(r, t);
    }

    /** Each frame. `nightF` 0 by day .. 1 at night, `darkness` the sky's. */
    update(dt, playerPos, darkness = 0, nightF = 0) {
        this.time += dt;
        this.night = nightF;
        this._playerPos = playerPos;
        const A = this.active;
        if (!A) return;
        const b = A.b, D = b.door, M = 8;
        if (A.in) {
            // (put back on the street some other way: dying, a teleport, the dev menu)
            if (playerPos.x < b.minX - M || playerPos.x > b.maxX + M || playerPos.z < b.minZ - M || playerPos.z > b.maxZ + M) { this.clear(); return; }
        } else if (Math.hypot(playerPos.x - D.x, playerPos.z - D.z) > 22) { this.clear(); return; }   // walked away: put it all back
        // hands and doors
        const body = A.in ? (() => { const [u, v] = toLocal(A.cur.frame, playerPos.x, playerPos.z); return { u, v, y: playerPos.y - A.base, r: INT.R - 0.12 }; })() : null;
        if (this.held) {
            const k = this.held.knob(), [u, v] = toLocal(A.plan.frame, playerPos.x, playerPos.z);
            // (walking carries your hand with you, and too far pulls it off the handle)
            if (this._lastHand) { this.held.hand[0] += u - this._lastHand[0]; this.held.hand[1] += v - this._lastHand[1]; }
            this._lastHand = [u, v];
            if (Math.hypot(k[0] - u, k[1] - v) > DOOR.LET_GO) this.release();
        } else this._lastHand = null;
        for (const d of A.doors) {
            d.step(dt, d === A.streetLeaf ? null : body);
            if (this.audio && Math.abs(d.vel) > 0.25) this.audio.creak(Math.abs(d.vel), this.time);
        }
        for (const m of A.meshes) m.update();
        this._updateKnock(dt, playerPos);
        this._updateTalk(dt, playerPos);
        this._updateVisit(dt, playerPos);
        if (!this.active) return;
        const shut = this._shut(), lamp = shut ? 0.18 : darkness > 0.25 ? 1 : 0.35;
        const c = zoneLight(darkness, true, lamp, this.roomLight);
        this.light.position.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
        this.light.intensity = A.in ? INTERIOR_CONFIG.PEOPLE_LIGHT * lamp * darkness : 0;
        // (a bar's lights are low and warm once it's dark, and beat a little with the music)
        if (A.in && A.plan.profile === 'bar') { const n = nightF, beat = 1 + Math.max(0, Math.sin(this.time * 13)) * 0.06 * n; c[0] *= (1 - 0.3 * n) * beat; c[1] *= 1 - 0.48 * n; c[2] *= 1 - 0.55 * n; }
        for (const k of ['plain', 'wood', 'tile', 'carpet', 'concrete']) this.materials[k].color.setRGB(c[0], c[1], c[2]);
        const glow = shut ? 0.3 : 1;
        this.materials.lamp.color.setRGB(glow, glow, glow);
        for (let i = this.people.length - 1; i >= 0; i--) {
            const p = this.people[i], ped = p.ped;
            if (ped.isDead || ped.state === 'dying' || ped.state === 'ragdoll') { if (p.spot.occ === p) p.spot.occ = null; this.people.splice(i, 1); continue; }
            ped.floorY = p.base + p.spot.y;
            ped.position.y = ped.state === 'bar' ? ped.floorY : ped.position.y;
            // (they've finished a fight or a chat: back to a spot)
            if ((ped.state === 'walking' || ped.state === 'idle') && ped.barCtl) {
                ped.state = 'bar';
                ped.ai.lastState = 'bar';
                const [u, v] = this._localOf(p), route = p.plan.route([u, v], [p.spot.u, p.spot.v], p.spot.y);
                if (route) { p.route = route; p.ri = 0; p.phase = 'walk'; }
            }
        }
    }

    stats() {
        const A = this.active;
        return A ? { id: A.b.id, in: A.in, profile: A.cur.profile, rooms: A.cur.rooms.length, doors: A.doors.length, people: this.people.length, home: A.home, lined: !A.lobby, triangles: this.group.children.reduce((a, m) => { m.traverse((o) => { if (o.isMesh && o.geometry.attributes.position) a += o.geometry.attributes.position.count / 3; }); return a; }, 0) } : null;
    }
}
