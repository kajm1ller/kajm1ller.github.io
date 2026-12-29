/**
 * js/game/computers/models.js
 *
 * The computers as things in the room: a desk with a monitor, keyboard, mouse, a tower with its fan and a chair; the rack
 * with the servers, the router and a switch; the other two switches; and the cables along the floor with a light running
 * down them for everything that's sent. Whatever never moves is merged into one mesh; keys, fans, lamps and the lights on
 * the cables are one instanced mesh each.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PULSE } from './apps.js';

export const SCREEN = { w: 0.62, h: 0.3875, y: 1.115, z: -0.2, tilt: -0.07 };
const DESK = { w: 1.5, d: 0.76, y: 0.74 };
const KEYS = [[14, 0], [14, 1], [13, 2], [12, 3], [7, 4]];
const MAX_PULSE = 160;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _e = new THREE.Euler();

const paint = (g, hex) => {
    const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
};
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
/** A box with its edges taken off (what plastic and metal cases have). */
function rbox(w, h, d, x, y, z, hex, r = 0.008) {
    const s = new THREE.Shape(), a = w / 2 - r, b = h / 2 - r;
    s.moveTo(-a, -h / 2); s.lineTo(a, -h / 2); s.absarc(a, -b, r, -Math.PI / 2, 0); s.lineTo(w / 2, b); s.absarc(a, b, r, 0, Math.PI / 2);
    s.lineTo(-a, h / 2); s.absarc(-a, b, r, Math.PI / 2, Math.PI); s.lineTo(-w / 2, -b); s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: d - r, bevelEnabled: true, bevelSize: 0, bevelThickness: r / 2, bevelSegments: 1, curveSegments: 3 });
    return paint(g.translate(x, y, z - (d - r) / 2), hex);
}

function workstation(out, red) {
    const wood = red ? 0x4a2f28 : 0x9b734c, leg = 0x2b2f33, dark = 0x17191c, grey = 0x2a2d31;
    out.push(rbox(DESK.w, 0.032, DESK.d, 0, DESK.y - 0.016, 0, wood));
    for (const sx of [-1, 1]) {
        out.push(box(0.045, DESK.y - 0.03, 0.045, sx * 0.69, (DESK.y - 0.03) / 2, -0.3, leg), box(0.045, DESK.y - 0.03, 0.045, sx * 0.69, (DESK.y - 0.03) / 2, 0.3, leg));
        out.push(box(0.04, 0.04, 0.6, sx * 0.69, 0.06, 0, leg));
    }
    out.push(box(1.34, 0.34, 0.015, 0, 0.54, -0.31, leg));
    // the monitor: case, bezel, neck and foot (the screen itself is its own mesh)
    const S = SCREEN, mon = [
        rbox(S.w + 0.03, S.h + 0.045, 0.028, 0, -0.006, -0.018, dark, 0.01), rbox(S.w * 0.62, S.h * 0.6, 0.03, 0, -0.01, -0.042, grey, 0.02),
        box(S.w + 0.028, 0.012, 0.006, 0, -S.h / 2 - 0.013, -0.002, 0x24282c)
    ].map((g) => g.applyMatrix4(new THREE.Matrix4().makeRotationX(S.tilt)).translate(0, S.y, S.z));
    out.push(...mon, box(0.055, 0.26, 0.024, 0, DESK.y + 0.14, S.z - 0.07, grey), rbox(0.24, 0.012, 0.17, 0, DESK.y + 0.006, S.z - 0.04, grey, 0.004));
    // the keyboard's case, a mat, the mouse's cable
    out.push(rbox(0.36, 0.014, 0.13, -0.02, DESK.y + 0.012, 0.16, dark, 0.004), box(0.78, 0.003, 0.32, 0.1, DESK.y + 0.0016, 0.17, red ? 0x3d1417 : 0x1f3a40));
    // the tower, on the desk: case, a dark front with a hole for the fan, its feet
    const tx = -0.56;
    out.push(rbox(0.19, 0.4, 0.42, tx, DESK.y + 0.215, -0.1, 0x202327, 0.01), box(0.165, 0.375, 0.006, tx, DESK.y + 0.215, 0.114, 0x0c0d0f));
    for (const [fx, fz] of [[-0.07, 0.07], [0.07, 0.07], [-0.07, -0.27], [0.07, -0.27]]) out.push(box(0.03, 0.016, 0.03, tx + fx, DESK.y + 0.008, fz, 0x0b0b0c));
    // a mug, some paper
    out.push(paint(new THREE.CylinderGeometry(0.038, 0.034, 0.09, 20, 1, false).translate(0.56, DESK.y + 0.045, -0.05), red ? 0x111111 : 0xd8d2c4), paint(new THREE.TorusGeometry(0.024, 0.006, 6, 14).translate(0.602, DESK.y + 0.046, -0.05), red ? 0x111111 : 0xd8d2c4));
    out.push(paint(new THREE.CylinderGeometry(0.034, 0.034, 0.002, 20).translate(0.56, DESK.y + 0.0905, -0.05), 0x2b1509));
    out.push(paint(new THREE.BoxGeometry(0.21, 0.004, 0.29).rotateY(0.2).translate(0.6, DESK.y + 0.003, 0.2), 0xf1efe8));
    // the chair, pushed back
    const cz = 0.86, seat = red ? 0x5c1519 : 0x26363c;
    out.push(rbox(0.48, 0.07, 0.46, 0, 0.47, cz, seat, 0.03), rbox(0.44, 0.56, 0.06, 0, 0.85, cz + 0.24, seat, 0.03), box(0.05, 0.3, 0.03, 0, 0.6, cz + 0.28, leg));
    out.push(paint(new THREE.CylinderGeometry(0.03, 0.03, 0.36, 12).translate(0, 0.27, cz), leg));
    for (let k = 0; k < 5; k++) {
        const a = k * Math.PI * 0.4;
        out.push(paint(new THREE.BoxGeometry(0.04, 0.03, 0.29).translate(0, 0.085, 0.145).rotateY(a).translate(0, 0, cz), leg), paint(new THREE.SphereGeometry(0.03, 8, 6).translate(Math.sin(a) * 0.28, 0.03, cz + Math.cos(a) * 0.28), 0x0d0d0e));
    }
}

/** A network switch: a flat box with a row of sockets, facing +z. */
function switchBox(out, x, y, z, w = 0.44) {
    out.push(rbox(w, 0.044, 0.2, x, y, z, 0x31424a, 0.004));
    for (let i = 0; i < 12; i++) out.push(box(0.018, 0.016, 0.004, x - w / 2 + 0.05 + i * (w - 0.14) / 11, y - 0.004, z + 0.101, 0x08090a));
}

/** Cables lie along the floor: down behind the desk, straight runs, rounded corners. */
function cable(points, r = 0.007) {
    const path = new THREE.CurvePath(), P = points.map((p) => new THREE.Vector3(...p));
    let from = P[0];
    for (let i = 1; i < P.length - 1; i++) {
        const a = P[i - 1], b = P[i], c = P[i + 1], k = Math.min(0.12, a.distanceTo(b) / 2, b.distanceTo(c) / 2);
        const p = b.clone().lerp(a, k / a.distanceTo(b)), q = b.clone().lerp(c, k / b.distanceTo(c));
        path.add(new THREE.LineCurve3(from, p)); path.add(new THREE.QuadraticBezierCurve3(p, b, q));
        from = q;
    }
    path.add(new THREE.LineCurve3(from, P[P.length - 1]));
    path.arcLengthDivisions = 60;
    const len = path.getLength(), at = [];
    for (let i = 0; i <= 80; i++) at.push(path.getPointAt(i / 80));
    const tube = new THREE.TubeGeometry(path, Math.max(24, Math.ceil(len * 5)), r, 6, false);
    return { tube, at, len };
}

export class LabModel {
    /** `lab` (lab.js). Everything's placed from the spec's `desk` / `rack`, in metres from the group's middle. */
    constructor(lab) {
        this.lab = lab;
        this.group = new THREE.Group();
        this.group.name = 'computer_lab';
        this.boxes = [];                        // colliders: [x0, y0, z0, x1, y1, z1]
        this.stations = [];
        this.pulses = [];
        const parts = [], keys = [], lamps = [], fans = [];
        const RACK = this.rackAt = { x: -9, z: -1 };

        for (const m of lab.machines) {
            if (m.kind === 'server') continue;
            const [x, z, yaw] = m.spec.desk, red = m.ip.startsWith('10.0.2.'), my = [];
            const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z);
            workstation(my, red);
            for (const g of my) parts.push(g.applyMatrix4(M));
            const st = { m, x, z, yaw, M, red, key0: keys.length, press: null };
            // the screen, and its picture's own material
            const scr = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
            scr.name = `screen_${m.id}`;
            scr.matrixAutoUpdate = true;
            const f = new THREE.Group();
            f.position.set(x, 0, z); f.rotation.y = yaw;
            scr.position.set(0, SCREEN.y, SCREEN.z); scr.rotation.x = SCREEN.tilt;
            f.add(scr);
            const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 10).scale(1, 0.55, 1.75), new THREE.MeshStandardMaterial({ color: red ? 0x7a1c1f : 0x1c1e21, roughness: 0.45 }));
            mouse.position.set(0.27, DESK.y + 0.008, 0.17); mouse.castShadow = true;
            f.add(mouse);
            this.group.add(f);
            Object.assign(st, { screen: scr, mouse, frame: f });
            for (const [n, row] of KEYS) {
                const wide = row === 4, step = 0.34 / n;
                for (let i = 0; i < n; i++) keys.push({ M, x: -0.02 - 0.17 + step * (i + 0.5), y: DESK.y + 0.023, z: 0.112 + row * 0.024, w: (wide && i === 3 ? 0.9 : 0.84) * step });
            }
            fans.push({ m, M, x: -0.56, y: DESK.y + 0.28, z: 0.119 });
            lamps.push({ M, x: -0.56, y: DESK.y + 0.075, z: 0.1195, r: 0.006, m, kind: 'power' }, { M, x: -0.535, y: DESK.y + 0.075, z: 0.1195, r: 0.004, m, kind: 'busy' });
            this.stations.push(st);
            // desks and towers block (as boxes the way the desk faces: 0 or half a turn)
            const w = DESK.w / 2, d = DESK.d / 2;
            this.boxes.push([x - w, 0, z - d, x + w, 1.2, z + d]);
        }

        // the rack, facing east
        const R = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(RACK.x, 0, RACK.z), rack = [];
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) rack.push(box(0.04, 1.9, 0.04, sx * 0.29, 0.95, sz * 0.36, 0x15181b));
        for (const y of [0.03, 1.88]) rack.push(box(0.62, 0.04, 0.76, 0, y, 0, 0x15181b));
        rack.push(box(0.012, 1.8, 0.7, -0.3, 0.95, 0, 0x1c2024), box(0.012, 1.8, 0.7, 0.3, 0.95, 0, 0x1c2024));
        const slotY = (k) => 0.42 + k * 0.24;
        lab.machines.filter((m) => m.kind === 'server').forEach((m) => {
            const y = slotY(m.spec.rack);
            rack.push(rbox(0.54, 0.17, 0.66, 0, y, 0, 0x2a2e33, 0.005));
            for (let i = 0; i < 8; i++) rack.push(box(0.042, 0.13, 0.006, -0.2 + i * 0.05, y, 0.332, i % 2 ? 0x1a1d21 : 0x202429));
            for (let i = 0; i < 8; i++) lamps.push({ M: R, x: -0.2 + i * 0.05, y: y + 0.05, z: 0.337, r: 0.004, m, kind: 'disk', n: i });
            lamps.push({ M: R, x: 0.225, y, z: 0.337, r: 0.008, m, kind: 'power' });
        });
        switchBox(rack, 0, 1.3, 0.24);
        rack.push(rbox(0.54, 0.09, 0.4, 0, 1.52, 0.14, 0x3d2c17, 0.006), box(0.4, 0.05, 0.004, 0, 1.52, 0.342, 0x0c0d0f));
        for (const g of rack) parts.push(g.applyMatrix4(R));
        this.boxes.push([RACK.x - 0.4, 0, RACK.z - 0.32, RACK.x + 0.4, 1.9, RACK.z + 0.32]);

        // the switches for the two rows, on stands
        const SW = { 'sw-lab': { x: -6.2, z: 2.6 }, 'sw-red': { x: -5.2, z: -4.6 } };
        for (const p of Object.values(SW)) {
            const g = [];
            g.push(box(0.5, 0.02, 0.26, 0, 0.3, 0, 0x2b2f33));
            for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.push(box(0.025, 0.3, 0.025, sx * 0.23, 0.15, sz * 0.11, 0x2b2f33));
            switchBox(g, 0, 0.333, 0);
            for (const q of g) parts.push(q.translate(p.x, 0, p.z));
            this.boxes.push([p.x - 0.26, 0, p.z - 0.15, p.x + 0.26, 0.36, p.z + 0.15]);
        }

        // cables
        this.runs = new Map();
        const wires = [], F = 0.009;
        const run = (l, pts, col) => { const c = cable(pts); wires.push(paint(c.tube, col)); this.runs.set(l, c); };
        for (const l of lab.net.links) {
            const m = lab.machine(l.a), i = l.id;
            if (m && m.kind === 'server') {
                const y = slotY(m.spec.rack), at = (x, yy, z) => _v.set(x, yy, z).applyMatrix4(R).toArray(), k = m.spec.rack;
                run(l, [at(0.25, y - 0.05, 0.34), at(0.27, y - 0.05, 0.39 + k * 0.012), at(0.27, 1.29, 0.39 + k * 0.012), at(0.1 + k * 0.04, 1.29, 0.35)], 0x2f6fae);
            } else if (m) {
                // from the back of the tower to the floor, along behind the row to its switch
                const st = this.stations.find((s) => s.m === m), s = SW[l.b], back = (x, y, z) => _v.set(x, y, z).applyMatrix4(st.M).toArray();
                const n = this.stations.filter((q) => q.red === st.red).indexOf(st), a = back(-0.56, DESK.y + 0.06, -0.31), b = back(-0.56, F, -0.44 - n * 0.03);
                const sx = s.x - 0.12 + n * 0.05, front = s.z + 0.105;
                run(l, [a, back(-0.56, DESK.y + 0.06, -0.44 - n * 0.03), b, [sx, F, b[2]], [sx, F, front + 0.1 + n * 0.02], [sx, 0.33, front + 0.1 + n * 0.02], [sx, 0.33, front]], st.red ? 0xa03028 : 0x2a8583);
            } else if (l.b === 'sw-servers') {
                const at = (x, y, z) => _v.set(x, y, z).applyMatrix4(R).toArray();
                run(l, [at(-0.2, 1.52, 0.345), at(-0.2, 1.52, 0.4), at(-0.2, 1.3, 0.4), at(-0.2, 1.3, 0.345)], 0xc9a23a);
            } else {
                const s = SW[l.b], red = l.b === 'sw-red', at = (x, y, z) => _v.set(x, y, z).applyMatrix4(R).toArray(), q = red ? 0.12 : -0.1;
                const front = s.z + 0.105, d = at(q, F, 0.43 + (red ? 0.03 : 0));
                run(l, [at(q, 1.5, 0.345), at(q, 1.5, 0.43 + (red ? 0.03 : 0)), d, [d[0], F, front + 0.24], [s.x + 0.2, F, front + 0.24], [s.x + 0.2, 0.33, front + 0.24], [s.x + 0.2, 0.33, front]], 0xc9a23a);
            }
        }

        const solid = new THREE.Mesh(mergeGeometries(parts.map((g) => { g.computeVertexNormals(); return g; })), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 }));
        solid.name = 'lab_solid'; solid.castShadow = solid.receiveShadow = true;
        const lines = new THREE.Mesh(mergeGeometries(wires), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
        lines.name = 'lab_cables'; lines.castShadow = true;
        this.group.add(solid, lines);
        this.solid = solid;

        const inst = (geo, mat, n, name) => { const q = new THREE.InstancedMesh(geo, mat, n); q.name = name; q.frustumCulled = false; this.group.add(q); return q; };
        this.keys = keys;
        this.keyMesh = inst(new THREE.BoxGeometry(1, 0.01, 0.02), new THREE.MeshStandardMaterial({ color: 0xd9d6cd, roughness: 0.6 }), keys.length, 'lab_keys');
        for (let i = 0; i < keys.length; i++) this._key(i, 0);
        const glow = () => new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
        this.lamps = lamps;
        this.lampMesh = inst(new THREE.SphereGeometry(1, 8, 6), glow(), lamps.length, 'lab_lamps');
        lamps.forEach((l, i) => { this.lampMesh.setMatrixAt(i, _m.makeScale(l.r, l.r, l.r * 0.5).setPosition(l.x, l.y, l.z).premultiply(l.M)); this.lampMesh.setColorAt(i, _c.set(0)); });
        // the fans: seven blades that turn, a ring round them that shows how hard it's working
        const blades = [];
        for (let k = 0; k < 7; k++) blades.push(paint(new THREE.PlaneGeometry(0.022, 0.044).rotateY(0.6).translate(0, 0.033, 0).rotateZ(k * Math.PI * 2 / 7), 0x6b7278));
        blades.push(paint(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 14).rotateX(Math.PI / 2), 0x3a3f44));
        this.fans = fans;
        this.fanMesh = inst(mergeGeometries(blades), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }), fans.length, 'lab_fans');
        this.ringMesh = inst(new THREE.TorusGeometry(0.063, 0.004, 8, 40), glow(), fans.length, 'lab_rings');
        fans.forEach((f, i) => { f.a = i; this.ringMesh.setMatrixAt(i, _m.makeTranslation(f.x, f.y, f.z).premultiply(f.M)); this.ringMesh.setColorAt(i, _c.set(0)); });
        this.pulseMesh = inst(new THREE.SphereGeometry(0.021, 10, 8), glow(), MAX_PULSE, 'lab_pulses');
        this.pulseMesh.setColorAt(0, _c.set(0));
        this.pulseMesh.count = 0;

        // the pointer on the screen you're using
        const c = document.createElement('canvas');
        c.width = 32; c.height = 48;
        const g = c.getContext('2d');
        g.beginPath(); g.moveTo(2, 2); g.lineTo(2, 34); g.lineTo(10, 27); g.lineTo(15, 40); g.lineTo(21, 37); g.lineTo(16, 25); g.lineTo(26, 25); g.closePath();
        g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 2.6; g.lineJoin = 'round'; g.fill(); g.stroke();
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        this.cursor = new THREE.Mesh(new THREE.PlaneGeometry(0.0105, 0.01575).translate(0.0046, -0.0072, 0), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
        this.cursor.name = 'lab_cursor'; this.cursor.renderOrder = 5; this.cursor.visible = false;
        this.stations[0].screen.add(this.cursor);
        // (a hand over a link, a bar over text: only seen in the browser)
        const shape = (draw) => { const k = document.createElement('canvas'); k.width = 32; k.height = 48; const q = k.getContext('2d'); q.lineJoin = q.lineCap = 'round'; draw(q); const x = new THREE.CanvasTexture(k); x.colorSpace = THREE.SRGBColorSpace; return x; };
        this.pointers = {
            default: { map: t, x: 0, y: 0 },
            pointer: { x: -0.0036, y: 0, map: shape((q) => {
                q.beginPath(); q.roundRect(10, 2, 6, 26, 3); q.roundRect(15, 15, 6, 14, 3); q.roundRect(20, 17, 6, 13, 3); q.roundRect(25, 19, 5, 12, 2.5); q.roundRect(8, 22, 22, 18, 7); q.roundRect(2, 20, 8, 12, 4);
                q.strokeStyle = '#111'; q.lineWidth = 3.4; q.stroke(); q.fillStyle = '#fff'; q.fill();
            }) },
            text: { x: -0.0045, y: 0.0072, map: shape((q) => { for (const [col, wd] of [['#fff', 5], ['#111', 2.2]]) { q.strokeStyle = col; q.lineWidth = wd; q.beginPath(); q.moveTo(10, 8); q.lineTo(22, 8); q.moveTo(16, 8); q.lineTo(16, 40); q.moveTo(10, 40); q.lineTo(22, 40); q.stroke(); } }) }
        };
        this.pointed = 'default';
        this.group.updateMatrixWorld(true);
    }

    /** The pointer's shape (as a page's CSS names it); its place is set after. */
    point(kind) {
        const k = this.pointers[kind] ? kind : /^(grab|grabbing|zoom-in)$/.test(kind) ? 'pointer' : 'default', P = this.pointers[k];
        if (k !== this.pointed) { this.pointed = k; this.cursor.material.map = P.map; }
        return P;
    }
    _key(i, down) {
        const k = this.keys[i];
        this.keyMesh.setMatrixAt(i, _m.makeScale(k.w, 1, 1).setPosition(k.x, k.y - down * 0.006, k.z).premultiply(k.M));
        this.keyMesh.instanceMatrix.needsUpdate = true;
    }
    /** A key goes down on that station's keyboard (the same one for the same character). */
    press(st, ch) {
        if (st.press) this._key(st.press.i, 0);
        const at = '`1234567890-= qwertyuiop[]\\ asdfghjkl;\' zxcvbnm,./'.indexOf(ch.length === 1 ? ch.toLowerCase() : '~');
        const i = st.key0 + (ch === ' ' ? 53 + 3 : ch === 'Enter' ? 40 : ch === 'Backspace' ? 13 : at >= 0 ? at : 53);
        st.press = { i, t: 0.09 };
        this._key(i, 1);
    }

    /** Something went down a cable. */
    hop(link, from, kind) {
        const p = { link, from, kind, t: this.lab.net.t };
        this.pulses.push(p);
        if (this.pulses.length > 400) this.pulses.splice(0, 100);
    }

    update(dt) {
        const lab = this.lab, now = lab.net.t;
        for (const st of this.stations) if (st.press && (st.press.t -= dt) <= 0) { this._key(st.press.i, 0); st.press = null; }
        this.fans.forEach((f, i) => {
            const m = f.m, on = m.state !== 'off' && m.state !== 'crash';
            f.v = (f.v || 0) + ((on ? 5 + m.cpu * 0.32 + m.hot : 0) - (f.v || 0)) * Math.min(1, dt * 1.2);
            f.a += f.v * dt;
            _q.setFromEuler(_e.set(0, 0, -f.a));
            this.fanMesh.setMatrixAt(i, _m.compose(_v.set(f.x, f.y, f.z), _q, _s.set(1, 1, 1)).premultiply(f.M));
            const hot = Math.max(0, Math.min(1, (m.cpu - 25) / 65));
            _c.setHSL(0.49 - hot * 0.49, 0.9, 0.5);
            if (m.virus && Math.sin(now * 7) > 0) _c.set(0xd678ff);
            this.ringMesh.setColorAt(i, _c.multiplyScalar(on ? 1.3 : m.state === 'crash' && Math.sin(now * 9) > 0 ? 0.6 : 0.03));
        });
        this.fanMesh.instanceMatrix.needsUpdate = true;
        this.ringMesh.instanceColor.needsUpdate = true;
        this.lamps.forEach((l, i) => {
            const m = l.m, on = m.state !== 'off';
            if (!on) _c.set(0x050505);
            else if (l.kind === 'power') _c.set(m.state === 'crash' ? 0xff3322 : m.state === 'boot' ? (Math.sin(now * 8) > 0 ? 0xffb020 : 0x201500) : 0x38ff70);
            else {
                const k = Math.sin(now * (9 + i % 7) + i * 2.7) + Math.sin(now * 23.3 + i * 5.1);
                _c.set(k > 1.25 - m.cpu * 0.022 ? 0xffc04a : 0x140c02);
            }
            this.lampMesh.setColorAt(i, _c);
        });
        this.lampMesh.instanceColor.needsUpdate = true;
        // the lights on the cables: slowed down to where you can see them go
        let n = 0;
        this.pulses = this.pulses.filter((p) => now - p.t < 0.5 && now >= p.t);
        for (const p of this.pulses) {
            const r = this.runs.get(p.link), k = (now - p.t) / 0.5;
            if (!r || n >= MAX_PULSE) continue;
            const u = (p.from === p.link.a ? k : 1 - k) * (r.at.length - 1), i = Math.min(r.at.length - 2, Math.floor(u));
            _v.lerpVectors(r.at[i], r.at[i + 1], u - i);
            const s = p.kind === 'flood' ? 1.3 : 1;
            this.pulseMesh.setMatrixAt(n, _m.makeScale(s, s, s).setPosition(_v.x, _v.y, _v.z));
            this.pulseMesh.setColorAt(n++, _c.set(PULSE[p.kind] || PULSE.tcp).multiplyScalar(1.5));
        }
        this.pulseMesh.count = n;
        if (n) { this.pulseMesh.instanceMatrix.needsUpdate = true; this.pulseMesh.instanceColor.needsUpdate = true; }
    }
}
