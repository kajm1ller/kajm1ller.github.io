/**
 * js/game/carBay.js
 *
 * What you see of a car's insides in the garage (garage.js): the engine bay under the bonnet and everything underneath,
 * one group per slot of its carSim.js build, laid out from the car model's own dimensions (carParts.js platformOf:
 * the bay runs from just behind the nose to the windscreen; wheel positions come off the car's mesh).
 *
 *   new CarBay(vehicle, build)   adds `group` to the car's mesh (it rides the car up the lift)
 *     .sync()                    redraws the slots whose part changed (build.version), and the bolts still in
 *     .slots                     slot id -> { group, meshes (what a ray can hit), bolts (car-space points), axis, centre }
 *     .empties                   slot id -> an invisible box where an empty slot's part goes (to aim a part at)
 *     .fills                     the caps and the dipstick: { id, mesh, at }
 *     .setHood(k)                the bonnet 0 shut .. 1 open: a hinged panel in the car's paint, and the body's own
 *                                bonnet clipped away (local clipping planes on a clone of its paint) while it's up
 *     .partMesh(partId, slot)    a loose copy of a part (to carry, to show in a box)
 *     .dispose()
 *
 * Everything is plain Lambert / basic materials made once (no lights of its own), so nothing recompiles as you work.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PART, PARTS, SLOT, stockParts, fits } from './carParts.js';
import { getCarModel } from './carModels.js';

let MATS = null;
function mats() {
    if (MATS) return MATS;
    const L = (c, o = {}) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, o));
    MATS = {
        iron: L(0x4a4d52), alu: L(0xb9bec4), steel: L(0x8b9097), dark: L(0x26282b), black: L(0x141516), rubber: L(0x111111),
        red: L(0xa8221c), orange: L(0xd0601a), blue: L(0x2a52a8), gold: L(0xc9a23a), copper: L(0xb06a3a), white: L(0xe8e6e0),
        yellow: L(0xf0c419), green: L(0x2f7a3a), rust: L(0x7a3e1c), ceramic: L(0xf3efe6), chrome: L(0xd8dde2, { emissive: 0x222222 }),
        tank: L(0xe9e9e4, { transparent: true, opacity: 0.75 }), coolant: L(0x3fbf6a, { transparent: true, opacity: 0.8 }),
        liner: new THREE.MeshLambertMaterial({ color: 0x3a3d42, side: THREE.DoubleSide }),
        ghost: new THREE.MeshBasicMaterial({ color: 0x6fe3ff, transparent: true, opacity: 0.32, depthWrite: false }),
        hot: new THREE.MeshBasicMaterial({ visible: false }),
        bolt: L(0xaab0b6, { emissive: 0x111111 }),
        carbon: L(0x232528, { emissive: 0x050506 }), purple: L(0x6a3fb8), cyan: L(0x2fb7d6),
        glow: new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
        nos: L(0x1d5fd0, { emissive: 0x06142c }),
        flame: new THREE.MeshBasicMaterial({ color: 0xffa040, visible: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    };
    for (const k of Object.keys(MATS)) MATS[k].name = 'bay_' + k;
    return MATS;
}
/** The engine's block colour by family (what each would really be painted). */
const BLOCK = { i3: 'alu', i4: 'alu', v6: 'iron', i6: 'blue', v8: 'orange', v12: 'red', ev: 'alu' };

// ---- geometry helpers (car space) ----
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function place(g, x, y, z, rx = 0, ry = 0, rz = 0) { _q.setFromEuler(_e.set(rx, ry, rz)); return g.applyMatrix4(_m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1))); }
const box = (w, h, d, x, y, z, rx, ry, rz) => place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
const cyl = (r, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 14, r2 = r) => place(new THREE.CylinderGeometry(r, r2, h, seg), x, y, z, rx, ry, rz);
const tor = (r, t, x, y, z, rx = 0, ry = 0, rz = 0) => place(new THREE.TorusGeometry(r, t, 6, 16), x, y, z, rx, ry, rz);
function tube(pts, r, closed = false, seg = 24) {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed);
    return new THREE.TubeGeometry(c, seg, r, 6, closed);
}
function helix(x, y0, y1, z, r, turns, t) {
    const pts = [];
    for (let i = 0; i <= turns * 12; i++) { const a = i / 12 * Math.PI * 2; pts.push([x + Math.cos(a) * r, y0 + (y1 - y0) * i / (turns * 12), z + Math.sin(a) * r]); }
    return tube(pts, t, false, turns * 16);
}

/** Collects geometry per material and makes one mesh each. */
class Kit {
    constructor() { this.by = new Map(); }
    add(mat, ...geos) { if (!this.by.has(mat)) this.by.set(mat, []); this.by.get(mat).push(...geos.filter(Boolean)); return this; }
    build(name) {
        const g = new THREE.Group();
        g.name = name;
        for (const [mat, list] of this.by) {
            if (!list.length) continue;
            const geo = list.length === 1 ? list[0] : mergeGeometries(list.map((x) => x.index ? x.toNonIndexed() : x), false);
            const mesh = new THREE.Mesh(geo, mats()[mat] || mat);
            mesh.castShadow = false; mesh.receiveShadow = true;
            g.add(mesh);
        }
        return g;
    }
}

/** Where everything goes in this car (car space). */
function layoutOf(vehicle, build) {
    const P = build.platform, B = P.bay, m = getCarModel(P.id);
    const root = vehicle.getMesh();
    const W = {};
    for (const c of ['fl', 'fr', 'rl', 'rr']) {
        const pv = root.getObjectByName('wheel_pivot_' + c);
        W[c] = pv ? pv.position.clone() : new THREE.Vector3((c[1] === 'l' ? -1 : 1) * m.wheels.track * 0.85, m.wheels.radius, c[0] === 'f' ? m.wheels.front : m.wheels.rear);
    }
    const L = B.z1 - B.z0, H = Math.max(0.3, B.top - B.floor);
    const V = ['v6', 'v8', 'v12'].includes(P.family);
    const ew = Math.min(B.hw * 1.2, V ? 0.6 : 0.34);                       // the engine's width
    const le = Math.max(0.24, Math.min(L * 0.66, 0.16 + P.cyl * (V ? 0.05 : 0.085)));
    const zF = Math.min(B.z1 - le - 0.06, B.z0 + 0.16);                    // its front face (behind the radiator)
    const zc = zF + le / 2;
    const yB0 = B.floor + 0.04, hB = H * 0.46, yB1 = yB0 + hB, hH = H * 0.17;
    // the rear deck (a spoiler's base): the back end of the boot lid, or a hatchback's roof edge; the front lip
    const tail = m.tail, tTop = Math.max(...tail.map((p) => p[1]));
    let deck = tail[0];
    for (const p of tail) if (p[1] >= tTop - 0.06 && p[0] > deck[0]) deck = p;
    const hatch = tail[0][0] - m.cabin.rear < 0.25;
    const rear = hatch ? { z: m.cabin.rear - 0.05, y: m.cabin.roof - 0.02, roof: true } : { z: deck[0] - 0.1, y: deck[1], roof: false };
    const front = m.nose[0], tailEnd = Math.max(...tail.map((p) => p[0])), tailLow = tail[tail.length - 1][1];
    const body = root.getObjectByName('sedan_body');
    return { P, B, m, W, L, H, V, ew, le, zF, zc, yB0, yB1, hB, hH, yH1: yB1 + hH, hw: B.hw, top: B.top, rear, front, tailEnd, tailLow,
        half: m.width / 2, paint: body ? body.material : mats().red };
}

/** The meshes of one part in one slot (car space). Returns { kit, bolts: [[x,y,z]...], axis: [x,y,z], centre }. */
function partGeometry(slot, partId, Lo) {
    const k = new Kit(), p = PART[partId] || { stats: {} }, { P, B, W, ew, le, zF, zc, yB0, yB1, hB, hH, yH1, hw, V } = Lo;
    const bolts = [], up = [0, 1, 0];
    let axis = up, centre = [0, yB1, zc];
    const row = (n, x0, x1, y, z0, z1) => { for (let i = 0; i < n; i++) { const t = n === 1 ? 0.5 : i / (n - 1); bolts.push([x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t]); } };
    const fam = BLOCK[P.family] || 'alu';
    const corner = (c) => W[c.toLowerCase()];
    switch (SLOT[slot].kind) {
        case 'pistons': {
            // the block itself (always there in the bay) and, seen with the head off, the bores and crowns
            k.add(fam, box(ew, hB, le, 0, yB0 + hB / 2, zc));
            // the sump hangs below the floor (seen from under the car)
            k.add('dark', box(ew * 0.85, yB0 - P.ground + 0.1, le * 0.8, 0, (yB0 + P.ground - 0.1) / 2, zc));
            const n = P.cyl, per = V ? n / 2 : n;
            for (let i = 0; i < n; i++) {
                const bank = V ? (i % 2 ? 1 : -1) : 0, j = V ? Math.floor(i / 2) : i;
                const z = zF + 0.05 + (j + 0.5) * (le - 0.1) / per, x = bank * ew * 0.25;
                k.add('steel', cyl(Math.min(0.04, le / per * 0.38), 0.012, x, yB1 + 0.003, z));
            }
            row(Math.min(8, n + 2), ew * 0.45, ew * 0.45, yB0 + 0.02, zF + 0.05, zF + le - 0.05);
            axis = [1, 0, 0]; centre = [0, yB0 + hB / 2, zc];
            break;
        }
        case 'headGasket':
            k.add('copper', box(ew * 0.96, 0.006, le * 0.97, 0, yB1 + 0.006, zc));
            centre = [0, yB1, zc];
            break;
        case 'head': {
            const hw2 = V ? ew * 0.42 : ew * 0.92;
            for (const bank of V ? [-1, 1] : [0]) k.add(fam === 'orange' ? 'orange' : 'alu', box(hw2, hH, le * 0.96, bank * ew * 0.26, yB1 + hH / 2 + 0.01, zc, 0, 0, bank * 0.35));
            for (const bank of V ? [-1, 1] : [0]) row(Math.max(4, Math.min(6, P.cyl + 2)), bank * ew * 0.26 + hw2 * 0.4, bank * ew * 0.26 + hw2 * 0.4, yH1 + 0.012, zF + 0.04, zF + le - 0.04);
            centre = [0, yB1 + hH / 2, zc];
            break;
        }
        case 'camshaft':
            for (const bank of V ? [-1, 1] : [0]) {
                k.add(P.family === 'v8' ? 'chrome' : 'black', box(V ? ew * 0.34 : ew * 0.62, 0.05, le * 0.9, bank * ew * 0.26, yH1 + 0.035, zc, 0, 0, bank * 0.35));
                row(3, bank * ew * 0.26 - 0.05, bank * ew * 0.26 - 0.05, yH1 + 0.065, zF + 0.08, zF + le - 0.08);
            }
            centre = [0, yH1 + 0.04, zc];
            break;
        case 'timing':
            k.add('black', box(ew * 0.8, hB + hH, 0.03, 0, yB0 + (hB + hH) / 2 + 0.03, zF - 0.02));
            row(2, -ew * 0.3, ew * 0.3, yB0 + (hB + hH) * 0.8, zF - 0.04, zF - 0.04); axis = [0, 0, -1];
            centre = [0, yB0 + hB, zF - 0.02];
            break;
        case 'fanBelt': {
            const z = zF - 0.06;
            k.add('rubber', tube([[0, yB0 + 0.07, z], [-ew / 2 - 0.05, yB0 + hB * 0.55, z], [0, yB1 - 0.02, z], [ew / 2 * 0.6, yB0 + hB * 0.5, z]], 0.008, true, 32));
            centre = [0, yB0 + hB / 2, z];
            break;
        }
        case 'alternator':
            k.add('alu', cyl(0.06, 0.12, -ew / 2 - 0.05, yB0 + hB * 0.55, zF + 0.02, Math.PI / 2));
            k.add('dark', cyl(0.035, 0.02, -ew / 2 - 0.05, yB0 + hB * 0.55, zF - 0.06, Math.PI / 2));
            row(3, -ew / 2 - 0.11, -ew / 2 - 0.11, yB0 + hB * 0.55, zF - 0.03, zF + 0.07); axis = [-1, 0, 0];
            centre = [-ew / 2 - 0.05, yB0 + hB * 0.55, zF + 0.02];
            break;
        case 'waterPump':
            k.add('alu', cyl(0.05, 0.05, 0, yB1 - 0.06, zF - 0.035, Math.PI / 2));
            k.add('dark', cyl(0.045, 0.012, 0, yB1 - 0.06, zF - 0.065, Math.PI / 2));
            row(4, -0.04, 0.04, yB1 - 0.06, zF - 0.075, zF - 0.075); axis = [0, 0, -1];
            centre = [0, yB1 - 0.06, zF - 0.04];
            break;
        case 'starter':
            k.add('dark', cyl(0.045, 0.16, ew / 2 + 0.05, yB0 + 0.08, zF + le - 0.06, Math.PI / 2));
            k.add('copper', cyl(0.012, 0.03, ew / 2 + 0.05, yB0 + 0.13, zF + le - 0.1));
            row(2, ew / 2 + 0.1, ew / 2 + 0.1, yB0 + 0.08, zF + le - 0.12, zF + le); axis = [1, 0, 0];
            centre = [ew / 2 + 0.05, yB0 + 0.08, zF + le - 0.06];
            break;
        case 'intake': {
            const x = -ew / 2 - 0.08, y = yB1 + hH * 0.5;
            k.add(p.tier === 'sport' ? 'red' : 'alu', box(0.1, 0.1, le * 0.8, x - 0.05, y + 0.04, zc));
            const n = P.cyl > 6 ? P.cyl / 2 : P.cyl;
            for (let i = 0; i < n; i++) { const z = zF + 0.06 + (i + 0.5) * (le - 0.12) / n; k.add('alu', tube([[x - 0.03, y + 0.04, z], [x + 0.03, y + 0.02, z], [x + 0.07, y - 0.02, z]], 0.018, false, 6)); }
            row(Math.min(6, n + 1), x + 0.06, x + 0.06, y - 0.02, zF + 0.05, zF + le - 0.05); axis = [-1, 0, 0];
            centre = [x - 0.02, y, zc];
            break;
        }
        case 'fuelDelivery': {
            if (p.stats.carb) {
                const y = yH1 + 0.07;
                k.add('gold', box(0.13, 0.08, 0.13, 0, y, zc));
                if (partId === 'carb_dual') k.add('gold', box(0.13, 0.08, 0.13, 0, y, zc + 0.16));
                row(4, -0.05, 0.05, y + 0.045, zc - 0.05, zc + 0.05);
                centre = [0, y, zc];
            } else {
                const x = -ew / 2 + 0.02, y = yB1 + hH * 0.6;
                k.add('steel', box(0.025, 0.025, le * 0.85, x, y + 0.04, zc));
                const n = P.cyl > 6 ? P.cyl / 2 : P.cyl;
                for (let i = 0; i < n; i++) k.add('black', cyl(0.009, 0.05, x, y + 0.01, zF + 0.06 + (i + 0.5) * (le - 0.12) / n));
                row(4, x, x, y + 0.06, zF + 0.08, zF + le - 0.08);
                centre = [x, y + 0.04, zc];
            }
            break;
        }
        case 'airFilter': {
            const carb = PART[Lo.build.parts.fuelDelivery && Lo.build.parts.fuelDelivery.id] && PART[Lo.build.parts.fuelDelivery.id].stats.carb;
            if (carb) {
                k.add('chrome', cyl(0.17, 0.06, 0, yH1 + 0.15, zc, 0, 0, 0, 24));
                k.add('dark', cyl(0.025, 0.02, 0, yH1 + 0.19, zc));
                bolts.push([0, yH1 + 0.2, zc]); centre = [0, yH1 + 0.15, zc];
            } else if (partId === 'airfilter_cone') {
                k.add('red', cyl(0.07, 0.15, -hw + 0.18, yB1, B.z0 + 0.14, Math.PI / 2, 0, 0, 14, 0.045));
                bolts.push([-hw + 0.18, yB1 + 0.07, B.z0 + 0.2]); centre = [-hw + 0.18, yB1, B.z0 + 0.14];
            } else {
                k.add('black', box(0.24, 0.12, 0.2, -hw + 0.2, yB1 + 0.02, B.z0 + 0.16));
                k.add('black', tube([[-hw + 0.2, yB1 + 0.04, B.z0 + 0.26], [-ew / 2 - 0.12, yB1 + 0.08, zF + 0.04], [-ew / 2 - 0.12, yB1 + hH * 0.5, zc - le * 0.3]], 0.035, false, 10));
                bolts.push([-hw + 0.2, yB1 + 0.085, B.z0 + 0.16]); centre = [-hw + 0.2, yB1 + 0.02, B.z0 + 0.16];
            }
            break;
        }
        case 'sparkPlugs': {
            const per = V ? P.cyl / 2 : P.cyl;
            for (let i = 0; i < P.cyl; i++) {
                const bank = V ? (i % 2 ? 1 : -1) : 0, j = V ? Math.floor(i / 2) : i;
                const x = bank * ew * 0.36 + (V ? 0 : ew * 0.1), z = zF + 0.06 + (j + 0.5) * (le - 0.12) / per, y = yH1 + 0.07;
                k.add('ceramic', cyl(0.009, 0.05, x, y, z)); k.add('black', cyl(0.012, 0.02, x, y + 0.03, z));
                bolts.push([x, y + 0.045, z]);
            }
            centre = [0, yH1 + 0.07, zc];
            break;
        }
        case 'ignition':
            if (p.stats.dist) {
                k.add('black', cyl(0.045, 0.07, 0.06, yH1 + 0.08, zF + le - 0.04));
                k.add('dark', cyl(0.025, 0.08, 0.06, yH1 + 0.02, zF + le - 0.04));
                bolts.push([0.11, yH1 + 0.03, zF + le - 0.04]); bolts.push([0.01, yH1 + 0.03, zF + le - 0.04]);
                centre = [0.06, yH1 + 0.08, zF + le - 0.04];
            } else {
                k.add('black', box(V ? ew * 0.7 : ew * 0.5, 0.035, le * 0.7, 0, yH1 + 0.1, zc));
                row(2, 0, 0, yH1 + 0.12, zF + le * 0.2, zF + le * 0.8);
                centre = [0, yH1 + 0.1, zc];
            }
            break;
        case 'ecu':
            k.add('dark', box(0.16, 0.04, 0.12, hw - 0.14, Lo.top - 0.14, B.z1 - 0.08));
            if (p.stats.tunable) k.add('red', box(0.05, 0.005, 0.03, hw - 0.14, Lo.top - 0.118, B.z1 - 0.08));
            row(2, hw - 0.2, hw - 0.08, Lo.top - 0.115, B.z1 - 0.08, B.z1 - 0.08);
            centre = [hw - 0.14, Lo.top - 0.14, B.z1 - 0.08];
            break;
        case 'oilFilter':
            k.add(p.tier === 'sport' ? 'blue' : 'white', cyl(0.04, 0.1, ew / 2 + 0.04, yB0 + hB * 0.35, zc, 0, 0, Math.PI / 2));
            bolts.push([ew / 2 + 0.1, yB0 + hB * 0.35, zc]); axis = [1, 0, 0];
            centre = [ew / 2 + 0.04, yB0 + hB * 0.35, zc];
            break;
        case 'header': {
            const x = ew / 2 + 0.04, y = yB1 + hH * 0.4, n = P.cyl > 6 ? P.cyl / 2 : P.cyl, mat = p.tier === 'oem' ? 'iron' : 'chrome';
            for (let i = 0; i < n; i++) { const z = zF + 0.06 + (i + 0.5) * (le - 0.12) / n; k.add(mat, tube([[x, y, z], [x + 0.07, y - 0.04, z], [x + 0.1, yB0 + 0.02, zc + (z - zc) * 0.3], [x + 0.1, B.floor - 0.06, zc]], 0.018, false, 10)); }
            row(Math.min(6, n + 1), x - 0.01, x - 0.01, y + 0.03, zF + 0.05, zF + le - 0.05); axis = [1, 0, 0];
            centre = [x + 0.06, y - 0.06, zc];
            break;
        }
        case 'turbo': {
            const x = Math.min(hw - 0.12, ew / 2 + 0.2), y = yB0 + hB * 0.6, z = zF + le * 0.3;
            if (p.stats.spool === 0) {        // a supercharger: on top of the intake, belt driven
                k.add('chrome', box(ew * 0.5, 0.12, le * 0.6, 0, yH1 + 0.2, zc));
                k.add('dark', cyl(0.05, 0.03, 0, yH1 + 0.2, zF - 0.02, Math.PI / 2));
                row(4, -ew * 0.2, ew * 0.2, yH1 + 0.265, zc - le * 0.2, zc + le * 0.2);
                centre = [0, yH1 + 0.2, zc];
            } else {
                const r = partId.endsWith('big') ? 0.09 : 0.07;
                k.add('steel', tor(r * 0.7, r * 0.45, x, y, z, 0, Math.PI / 2, 0));
                k.add('alu', cyl(r * 0.7, 0.08, x, y, z - 0.07, Math.PI / 2));
                k.add('steel', tube([[x, y, z - 0.1], [x - 0.05, yB1 + 0.1, B.z0 + 0.12], [0, yB1, B.z0 + 0.06]], 0.03, false, 10));
                row(4, x - r, x + r, y - r * 0.8, z, z); axis = [0, -1, 0];
                centre = [x, y, z];
            }
            break;
        }
        case 'intercooler':
            k.add('alu', box(Math.min(hw * 1.7, 0.85), Math.max(0.1, Lo.H * 0.3), 0.04, 0, B.floor + 0.12, B.z0 - 0.04));
            row(3, -hw * 0.7, hw * 0.7, B.floor + 0.2, B.z0 - 0.07, B.z0 - 0.07); axis = [0, 0, -1];
            centre = [0, B.floor + 0.12, B.z0 - 0.04];
            break;
        case 'battery': {
            const x = -hw + 0.16, y = B.floor + 0.12, z = B.z1 - 0.14;
            k.add('black', box(0.22, 0.18, 0.16, x, y + 0.09, z));
            k.add('red', cyl(0.012, 0.02, x - 0.07, y + 0.19, z)); k.add('dark', cyl(0.012, 0.02, x + 0.07, y + 0.19, z));
            bolts.push([x - 0.07, y + 0.205, z], [x + 0.07, y + 0.205, z]);
            centre = [x, y + 0.09, z];
            break;
        }
        case 'radiator': {
            const w = Math.min(hw * 1.8, 0.8), h = Math.max(0.24, Lo.H * 0.72), y = B.floor + 0.05 + h / 2, z = B.z0 + 0.03;
            k.add(p.tier === 'race' ? 'alu' : 'dark', box(w, h, 0.05, 0, y, z));
            k.add('black', cyl(Math.min(h, w) * 0.42, 0.03, 0, y, z + 0.05, Math.PI / 2, 0, 0, 20));
            row(4, -w / 2 + 0.03, w / 2 - 0.03, y + h / 2 - 0.02, z, z);
            centre = [0, y, z];
            break;
        }
        case 'thermostat':
            k.add('alu', box(0.06, 0.05, 0.06, 0, yH1 - 0.02, zF + 0.03));
            bolts.push([-0.025, yH1 + 0.006, zF + 0.03], [0.025, yH1 + 0.006, zF + 0.03]);
            centre = [0, yH1 - 0.02, zF + 0.03];
            break;
        case 'hoses': {
            const h = Math.max(0.24, Lo.H * 0.72), yt = B.floor + 0.05 + h - 0.03, z = B.z0 + 0.06;
            const mat = p.tier === 'sport' ? 'blue' : 'rubber';
            k.add(mat, tube([[0.15, yt, z], [0.1, yt + 0.02, (z + zF) / 2], [0, yH1 - 0.02, zF + 0.03]], 0.022, false, 12));
            k.add(mat, tube([[-0.15, B.floor + 0.1, z], [-0.08, B.floor + 0.1, (z + zF) / 2], [0, yB1 - 0.08, zF - 0.04]], 0.022, false, 12));
            bolts.push([0.15, yt, z + 0.02], [0, yH1 - 0.02, zF], [-0.15, B.floor + 0.1, z + 0.02], [0, yB1 - 0.08, zF - 0.06]);
            centre = [0, (yt + B.floor) / 2, (z + zF) / 2];
            break;
        }
        case 'brakeMaster': {
            const x = -hw * 0.45, y = Lo.top - 0.14, z = B.z1 - 0.1;
            k.add('alu', cyl(0.035, 0.16, x, y, z, Math.PI / 2));
            k.add('tank', box(0.08, 0.06, 0.06, x, y + 0.06, z + 0.01));
            row(2, x - 0.05, x + 0.05, y, z + 0.08, z + 0.08); axis = [0, 0, 1];
            centre = [x, y, z];
            break;
        }
        case 'motor': {
            k.add('alu', cyl(0.16, Math.min(0.5, hw * 1.1), 0, B.floor + 0.2, zc, 0, 0, Math.PI / 2, 24));
            k.add('orange', tube([[0.1, B.floor + 0.34, zc], [0.2, B.floor + 0.38, zc + 0.1], [0.25, B.floor + 0.1, B.z1]], 0.02, false, 10));
            row(8, -0.2, 0.2, B.floor + 0.04, zc - 0.14, zc + 0.14); axis = [0, -1, 0];
            centre = [0, B.floor + 0.2, zc];
            break;
        }
        case 'inverter':
            k.add('dark', box(Math.min(0.5, hw * 1.2), 0.1, 0.3, 0, B.floor + 0.42, zc));
            k.add('orange', box(0.08, 0.02, 0.04, 0.1, B.floor + 0.48, zc));
            row(4, -0.2, 0.2, B.floor + 0.475, zc - 0.12, zc + 0.12);
            centre = [0, B.floor + 0.42, zc];
            break;
        case 'pack': {
            const z0 = Lo.W.fl.z + 0.4, z1 = Lo.W.rl.z - 0.4;
            k.add('dark', box(hw * 1.7, 0.1, z1 - z0, 0, P.ground - 0.06, (z0 + z1) / 2));
            row(12, -hw * 0.8, hw * 0.8, P.ground - 0.11, z0 + 0.05, z1 - 0.05); axis = [0, -1, 0];
            centre = [0, P.ground - 0.06, (z0 + z1) / 2];
            break;
        }
        // ---- underneath ----
        case 'fuelPump': {
            const z = Lo.W.rl.z - 0.55;
            k.add('steel', box(0.62, 0.16, 0.42, 0, P.ground - 0.02, z));          // the tank (not a part of its own)
            k.add('dark', cyl(0.04, 0.12, 0.2, P.ground - 0.1, z, Math.PI / 2));
            row(4, 0.14, 0.26, P.ground - 0.15, z - 0.04, z + 0.04); axis = [0, -1, 0];
            centre = [0.2, P.ground - 0.1, z];
            break;
        }
        case 'flywheel':
            k.add('steel', cyl(0.15, 0.03, 0, yB0 + 0.04, zF + le + 0.02, Math.PI / 2, 0, 0, 24));
            row(6, -0.08, 0.08, yB0 + 0.04, zF + le + 0.04, zF + le + 0.04); axis = [0, 0, 1];
            centre = [0, yB0 + 0.04, zF + le + 0.02];
            break;
        case 'clutch':
            k.add('dark', cyl(0.14, 0.04, 0, yB0 + 0.04, zF + le + 0.06, Math.PI / 2, 0, 0, 24));
            row(6, -0.1, 0.1, yB0 + 0.1, zF + le + 0.085, zF + le + 0.085); axis = [0, 0, 1];
            centre = [0, yB0 + 0.04, zF + le + 0.06];
            break;
        case 'gearbox': {
            const z0 = zF + le + 0.04, len = P.layout === 'FWD' ? 0.3 : 0.75, yg = P.ground - 0.01;
            k.add('alu', cyl(0.18, 0.18, 0, yg + 0.06, z0 + 0.09, Math.PI / 2, 0, 0, 18, 0.12));
            k.add('alu', box(0.2, 0.18, len, 0, yg, z0 + 0.18 + len / 2));
            row(6, -0.08, 0.08, yg - 0.095, z0 + 0.25, z0 + 0.12 + len); axis = [0, -1, 0];
            centre = [0, yg, z0 + 0.18 + len / 2];
            Lo.gbEnd = z0 + 0.18 + len;
            break;
        }
        case 'driveshaft': {
            const z0 = zF + le + 0.04 + 0.18 + 0.75, z1 = Lo.W.rl.z - 0.15, y = P.ground - 0.02, y0 = P.ground - 0.01;
            k.add(p.tier === 'race' ? 'black' : 'steel', cyl(0.04, z1 - z0, 0, (y + y0) / 2, (z0 + z1) / 2, Math.PI / 2, 0, 0, 12));
            row(2, -0.04, 0.04, y - 0.045, z1 - 0.02, z1 - 0.02); row(2, -0.04, 0.04, y0 - 0.045, z0 + 0.02, z0 + 0.02); axis = [0, -1, 0];
            centre = [0, (y + y0) / 2, (z0 + z1) / 2];
            break;
        }
        case 'differential': {
            const z = Lo.W.rl.z, y = P.ground - 0.02, yw = Lo.W.rl.y;
            k.add(p.tier === 'race' ? 'red' : 'iron', place(new THREE.SphereGeometry(0.14, 14, 10), 0, y, z));
            for (const w of [Lo.W.rl, Lo.W.rr]) k.add('steel', tube([[Math.sign(w.x) * 0.12, y, z], [w.x * 0.5, (y + yw) / 2, z], [w.x - Math.sign(w.x) * 0.15, yw, z]], 0.03, false, 8));
            row(8, -0.1, 0.1, y - 0.12, z + 0.08, z + 0.08); axis = [0, 0, 1];
            centre = [0, y, z];
            break;
        }
        case 'axles': {
            const front = P.layout !== 'RWD';
            for (const s of [-1, 1]) {
                const w = front ? (s < 0 ? Lo.W.fl : Lo.W.fr) : (s < 0 ? Lo.W.rl : Lo.W.rr);
                const ya = P.ground - 0.01;
                k.add('steel', tube([[s * 0.12, ya, w.z], [w.x * 0.6, (ya + w.y) / 2, w.z], [w.x - s * 0.12, w.y, w.z]], 0.025, false, 10));
                k.add('rubber', cyl(0.045, 0.08, w.x - s * 0.17, w.y, w.z, 0, 0, Math.PI / 2));
                bolts.push([w.x - s * 0.1, w.y, w.z + 0.04], [w.x - s * 0.1, w.y, w.z - 0.04], [s * 0.15, yB0 + 0.02, w.z + 0.04]);
            }
            axis = [0, -1, 0];
            centre = [0, yB0, Lo.W.fl.z];
            break;
        }
        case 'catalytic': {
            const z = (zF + le + Lo.W.rl.z) / 2 - 0.3;
            k.add('steel', box(0.16, 0.1, 0.34, 0.28, P.ground - 0.06, z));
            row(4, 0.22, 0.34, P.ground - 0.12, z - 0.18, z + 0.18); axis = [0, -1, 0];
            centre = [0.28, P.ground - 0.06, z];
            break;
        }
        case 'muffler': {
            const z = Lo.W.rl.z + 0.45;
            k.add(p.tier === 'sport' ? 'chrome' : 'steel', place(new THREE.CylinderGeometry(0.1, 0.1, 0.42, 16), 0.32, P.ground - 0.06, z, Math.PI / 2).scale(1.4, 0.75, 1));
            k.add('chrome', cyl(0.035, 0.18, 0.4, P.ground - 0.06, z + 0.3, Math.PI / 2));
            row(2, 0.32, 0.32, P.ground - 0.15, z - 0.15, z + 0.15); axis = [0, -1, 0];
            centre = [0.32, P.ground - 0.06, z];
            break;
        }
        case 'exhaustPipe': {
            const zc2 = (zF + le + Lo.W.rl.z) / 2 - 0.3;
            k.add('steel', tube([[ew / 2 + 0.14, B.floor - 0.08, zc], [0.28, P.ground - 0.06, zF + le + 0.3], [0.28, P.ground - 0.06, zc2 - 0.17]], 0.03, false, 12));
            k.add('steel', tube([[0.28, P.ground - 0.06, zc2 + 0.17], [0.3, P.ground - 0.06, Lo.W.rl.z - 0.2], [0.32, P.ground - 0.04, Lo.W.rl.z + 0.24]], 0.03, false, 12));
            row(4, 0.24, 0.32, P.ground - 0.1, zF + le + 0.2, Lo.W.rl.z); axis = [0, -1, 0];
            centre = [0.28, P.ground - 0.06, zc2];
            break;
        }
        case 'swaybar': {
            const z = Lo.W.fl.z + 0.18, y = P.ground - 0.02;
            k.add('blue', tube([[Lo.W.fl.x + 0.15, Lo.W.fl.y - 0.05, Lo.W.fl.z], [Lo.W.fl.x * 0.6, y, z], [Lo.W.fr.x * 0.6, y, z], [Lo.W.fr.x - 0.15, Lo.W.fr.y - 0.05, Lo.W.fr.z]], 0.012, false, 16));
            row(4, Lo.W.fl.x * 0.5, Lo.W.fr.x * 0.5, y - 0.02, z, z); axis = [0, -1, 0];
            centre = [0, y, z];
            break;
        }
        // ---- the corners ----
        case 'pads': case 'discs': case 'shocks': case 'springs': {
            const ax = slot.slice(-1), corners = ax === 'F' ? ['FL', 'FR'] : ['RL', 'RR'];
            const r = Lo.m.wheels.radius;
            for (const c of corners) {
                const w = corner(c), s = Math.sign(w.x) || 1, xi = w.x - s * (Lo.m.wheels.width * 0.5 + 0.03);
                const kind = SLOT[slot].kind;
                if (kind === 'discs') {
                    k.add(p.tier === 'sport' ? 'chrome' : 'steel', cyl(r * 0.58, 0.022, xi, w.y, w.z, 0, 0, Math.PI / 2, 22));
                    bolts.push([xi - s * 0.02, w.y + 0.05, w.z], [xi - s * 0.02, w.y - 0.05, w.z], [xi - s * 0.02, w.y, w.z + 0.05], [xi - s * 0.02, w.y, w.z - 0.05]);
                } else if (kind === 'pads') {
                    k.add(p.tier === 'race' ? 'red' : 'dark', box(0.06, r * 0.32, r * 0.5, xi - s * 0.005, w.y + r * 0.32, w.z + r * 0.25, 0.5));
                    bolts.push([xi - s * 0.04, w.y + r * 0.44, w.z + r * 0.12], [xi - s * 0.04, w.y + r * 0.2, w.z + r * 0.4]);
                } else if (kind === 'shocks') {
                    const xt = w.x * 0.78, yt = Math.max(w.y + 0.3, Lo.top - 0.06);
                    k.add(p.stats.adjustable ? 'gold' : 'dark', place(new THREE.CylinderGeometry(0.03, 0.035, yt - w.y, 12), (xi + xt) / 2, (w.y + yt) / 2, w.z + 0.08, 0, 0, Math.atan2(xi - xt, yt - w.y)));
                    bolts.push([xt, yt + 0.02, w.z + 0.05], [xt, yt + 0.02, w.z + 0.11], [xi - s * 0.04, w.y + 0.02, w.z + 0.08], [xi - s * 0.04, w.y - 0.04, w.z + 0.08]);
                } else {
                    const xt = w.x * 0.78, yt = Math.max(w.y + 0.3, Lo.top - 0.06);
                    k.add(p.tier === 'sport' ? 'red' : 'yellow', helix((xi + xt) / 2, w.y + (yt - w.y) * 0.3, yt - 0.04, w.z + 0.08, 0.06, 5, 0.008));
                }
            }
            const w0 = corner(corners[0]), w1 = corner(corners[1]);
            centre = [0, w0.y, (w0.z + w1.z) / 2];
            axis = SLOT[slot].kind === 'discs' || SLOT[slot].kind === 'pads' ? [1, 0, 0] : up;
            Lo.cornerOf = corners;
            break;
        }
        // ---- racing and flying ----
        case 'nitrous': {
            // the bottle(s) along the left inner wing, the solenoid and a line to the intake
            const x = -hw + 0.1, y = B.floor + 0.14, n = p.stats.bottle || 1;
            for (let i = 0; i < n; i++) {
                const xi = x + i * 0.13;
                k.add('nos', cyl(0.06, 0.42, xi, y, zc - 0.04, Math.PI / 2, 0, 0, 14));
                k.add('steel', cyl(0.025, 0.05, xi, y, zc - 0.27, Math.PI / 2));
            }
            k.add('red', box(0.05, 0.04, 0.05, x + 0.06, y + 0.12, zc - 0.3));
            k.add('steel', tube([[x, y, zc - 0.3], [x + 0.06, y + 0.1, zc - 0.3], [-ew / 2 - 0.12, yB1 + hH * 0.5, zc]], 0.008, false, 12));
            bolts.push([x, y + 0.065, zc - 0.15], [x, y + 0.065, zc + 0.1], [x + 0.06, y + 0.145, zc - 0.3]);
            centre = [x, y, zc - 0.04];
            break;
        }
        case 'spoiler': {
            const R = Lo.rear, half = Lo.half * 0.88, z = R.z, y = R.y, sh = p.stats.shape || 'lip';
            const M = (m) => (m === 'paint' ? Lo.paint : m === 'carbon' ? 'carbon' : m === 'alu' ? 'alu' : 'black');
            const mat = M(p.stats.mat);
            const wingAt = (h, chord, span, ang, plates, uprMat = mat) => {
                k.add(mat, box(span * 2, 0.025, chord, 0, y + h, z, -ang));
                for (const s of [-1, 1]) {
                    k.add(uprMat, box(0.025, h, 0.1, s * span * 0.55, y + h / 2, z + 0.02));
                    if (plates) k.add(mat, box(0.015, plates, chord + 0.08, s * span, y + h - plates * 0.3, z));
                    bolts.push([s * span * 0.55, y + 0.012, z - 0.03], [s * span * 0.55, y + 0.012, z + 0.07]);
                }
            };
            const ang = (p.stats.adjustable ? (Lo.build.adjust.wing || 6) : 6) * Math.PI / 180;
            if (sh === 'lip') { k.add(mat, box(half * 1.9, 0.03, 0.08, 0, y + 0.02, z + 0.06, -0.3)); row(4, -half * 0.8, half * 0.8, y + 0.035, z + 0.03, z + 0.03); }
            else if (sh === 'ducktail' || sh === 'duckbill') { k.add(mat, box(half * 1.95, 0.06, 0.24, 0, y + 0.04, z + 0.04, -0.28)); row(4, -half * 0.8, half * 0.8, y + 0.07, z - 0.02, z - 0.02); }
            else if (sh === 'whale') { k.add(mat, box(half * 1.95, 0.04, 0.42, 0, y + 0.08, z + 0.02, -0.12)); k.add('rubber', box(half * 1.95, 0.06, 0.02, 0, y + 0.12, z + 0.23)); row(4, -half * 0.7, half * 0.7, y + 0.1, z - 0.1, z - 0.1); }
            else if (sh === 'drag') { k.add(mat, box(half * 1.9, 0.08, 0.015, 0, y + 0.05, z + 0.08)); row(4, -half * 0.8, half * 0.8, y + 0.02, z + 0.06, z + 0.06); }
            else if (sh === 'roof') {
                const ry = Lo.m.cabin.roof - 0.01, rz = Lo.m.cabin.rear - 0.02;
                k.add(mat, box(Lo.m.cabin.halfW * 1.7, 0.03, 0.22, 0, ry, rz + 0.06, -0.2)); row(4, -0.5, 0.5, ry + 0.02, rz, rz);
                centre = [0, ry, rz + 0.06]; break;
            }
            else if (sh === 'gtlow') wingAt(0.22, 0.28, half, ang, 0.12);
            else if (sh === 'gthigh' || sh === 'active') wingAt(0.42, 0.3, half, ang, 0.16);
            else if (sh === 'rally') wingAt(0.3, 0.32, half * 0.95, ang, 0.24);
            else if (sh === 'chassis') { wingAt(0.55, 0.36, half * 1.04, ang, 0.24, 'alu'); k.add(mat, box(half * 2.08, 0.02, 0.14, 0, y + 0.6, z + 0.2, -ang * 2.2)); }
            else if (sh === 'swan') {
                const h = 0.38;
                k.add(mat, box(half * 2, 0.025, 0.3, 0, y + h, z, -ang));
                for (const s of [-1, 1]) {
                    k.add('alu', tube([[s * half * 0.5, y, z - 0.05], [s * half * 0.5, y + h * 0.7, z - 0.12], [s * half * 0.5, y + h + 0.06, z], [s * half * 0.5, y + h + 0.015, z + 0.05]], 0.018, false, 12));
                    k.add(mat, box(0.015, 0.18, 0.36, s * half, y + h - 0.04, z));
                    bolts.push([s * half * 0.5, y + 0.012, z - 0.08], [s * half * 0.5, y + 0.012, z - 0.01]);
                }
            }
            centre = [0, y + 0.15, z];
            axis = up;
            break;
        }
        case 'aero': {
            const [fz, fy] = Lo.front, half = Lo.half * 0.9, sh = p.stats.shape || 'lip';
            const mat = p.stats.mat === 'paint' ? Lo.paint : p.stats.mat || 'black';
            const y = fy - 0.015;
            if (sh === 'lip') k.add(mat, box(half * 1.9, 0.025, 0.12, 0, y, fz + 0.02));
            else if (sh === 'splitter') k.add(mat, box(half * 1.95, 0.02, 0.24, 0, y, fz + 0.04));
            else if (sh === 'canards' || sh === 'timeattack') {
                const out = sh === 'timeattack' ? 0.3 : 0.2;
                k.add(mat, box(half * 2.02, 0.02, 0.2 + out, 0, y, fz + 0.1 - out / 2));
                for (const s of [-1, 1]) {
                    k.add(mat, box(0.18, 0.012, 0.09, s * (half - 0.08), fy + 0.18, fz + 0.06, 0, 0, s * 0.25));
                    if (sh === 'timeattack') k.add('alu', cyl(0.006, 0.18, s * half * 0.5, y + 0.09, fz - out * 0.6, 0.5));
                }
            } else if (sh === 'airdam') k.add(mat, box(half * 1.9, 0.09, 0.05, 0, y - 0.03, fz + 0.04));
            else k.add('alu', box(half * 1.4, 0.01, 0.6, 0, y - 0.02, fz + 0.35, 0.25));
            row(4, -half * 0.7, half * 0.7, y - 0.015, fz + 0.12, fz + 0.12); axis = [0, -1, 0];
            centre = [0, y, fz + 0.05];
            break;
        }
        case 'wings': {
            // stowed along the sills (carStyle.js scales them out sideways when it flies)
            const span = p.stats.span || 1, zf = W.fl.z + 0.45, zr = W.rl.z - 0.45, y = Lo.m.cabin.belt - 0.28, x1 = Lo.half + 0.06;
            for (const s of [-1, 1]) {
                const shape = new THREE.Shape([new THREE.Vector2(zf, 0.3), new THREE.Vector2(zr, 0.3), new THREE.Vector2(zr - 0.1, x1 + 0.12 * span), new THREE.Vector2(zf + 0.25 * span, x1 + 0.12 * span)]);
                // (the shape is drawn in (car z, out from the middle); extruded down 2.5 cm; mirrored to the left, its
                // triangles turned round so they still face out)
                const g = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false });
                const pos = g.attributes.position, flip = s < 0;
                for (let i = 0; i < pos.count; i++) { const u = pos.getX(i), v = pos.getY(i), t = pos.getZ(i); pos.setXYZ(i, s * v, y - t, u); }
                if (!g.index && flip) for (let i = 0; i < pos.count; i += 3) { const ax = pos.getX(i + 1), ay = pos.getY(i + 1), az = pos.getZ(i + 1); pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)); pos.setXYZ(i + 2, ax, ay, az); }
                g.computeVertexNormals();
                k.add(p.id === 'wings_stub' ? 'alu' : 'carbon', g);
                for (const t of [0.25, 0.5, 0.75]) bolts.push([s * (Lo.half - 0.02), y + 0.02, zf + (zr - zf) * t]);
            }
            centre = [Lo.half, y, (zf + zr) / 2];
            axis = up;
            break;
        }
        case 'thrusters': {
            const z = Lo.tailEnd + 0.02, y = Math.max(Lo.tailLow + 0.16, P.ground + 0.12), big = p.id === 'thr_ion' ? 0.11 : 0.09;
            for (const s of [-1, 1]) {
                const x = s * Math.min(0.42, Lo.half * 0.45);
                k.add('dark', cyl(big, 0.34, x, y, z - 0.08, Math.PI / 2, 0, 0, 16, big * 0.8));
                k.add('steel', tor(big * 0.85, 0.015, x, y, z + 0.09));
                k.add('glow', place(new THREE.CircleGeometry(big * 0.75, 16), x, y, z + 0.091));
                bolts.push([x, y + big + 0.01, z - 0.15], [x, y + big + 0.01, z]);
            }
            centre = [0, y, z - 0.08];
            axis = up;
            break;
        }
        case 'glideKit': {
            // twin tail fins at the back corners, an elevator between them, aileron strips (on the wings, carStyle.js)
            const R = Lo.rear, half = Lo.half * 0.8, z = R.z, y = R.y, mat = p.id === 'glide_fbw' ? 'carbon' : 'alu';
            for (const s of [-1, 1]) {
                const fin = new THREE.Shape([new THREE.Vector2(-0.18, 0), new THREE.Vector2(0.2, 0), new THREE.Vector2(0.24, 0.34), new THREE.Vector2(0.08, 0.34)]);
                const g = new THREE.ExtrudeGeometry(fin, { depth: 0.018, bevelEnabled: false });
                g.rotateY(Math.PI / 2); g.translate(s * half - 0.009, y, z);
                k.add(mat, g);
                bolts.push([s * half, y + 0.01, z - 0.12], [s * half, y + 0.01, z + 0.12]);
            }
            k.add(mat, box(half * 2, 0.018, 0.16, 0, y + 0.3, z + 0.14));
            centre = [0, y + 0.15, z];
            axis = up;
            break;
        }
        case 'rockets': {
            // a booster down each rear flank, a nose cone in front, the flame out the back (lit: carStyle.js)
            const z0 = W.rl.z - 0.55, z1 = Lo.tailEnd + 0.1, y = Math.max(Lo.m.cabin.belt - 0.3, P.ground + 0.35), r = p.id === 'rocket_liquid' ? 0.095 : 0.08;
            for (const s of [-1, 1]) {
                const x = s * (Lo.half + r * 0.6);
                k.add(p.id === 'rocket_liquid' ? 'white' : 'red', cyl(r, z1 - z0, x, y, (z0 + z1) / 2, Math.PI / 2, 0, 0, 14));
                k.add('dark', place(new THREE.ConeGeometry(r, 0.22, 14), x, y, z0 - 0.11, -Math.PI / 2));
                k.add('steel', cyl(r * 0.75, 0.12, x, y, z1 + 0.06, Math.PI / 2, 0, 0, 14, r));
                k.add('flame', place(new THREE.ConeGeometry(r * 0.7, 0.7, 12, 1, true), x, y, z1 + 0.47, Math.PI / 2));
                bolts.push([x - s * r, y, z0 + 0.15], [x - s * r, y, z1 - 0.15]);
            }
            centre = [Lo.half, y, (z0 + z1) / 2];
            axis = [1, 0, 0];
            break;
        }
        case 'liftFans': {
            const ag = p.id === 'fans_antigrav';
            for (const c of ['fl', 'fr', 'rl', 'rr']) {
                const w = W[c], x = w.x * 0.45, y = P.ground - 0.03, z = w.z + (c[0] === 'f' ? 0.45 : -0.45);
                if (ag) k.add('purple', box(0.42, 0.03, 0.42, x, y, z));
                else {
                    k.add('dark', tor(0.2, 0.035, x, y, z, Math.PI / 2));
                    for (let i = 0; i < 5; i++) k.add('alu', box(0.36, 0.008, 0.05, x, y, z, 0, i / 5 * Math.PI, 0.2));
                }
                k.add('glow', place(new THREE.CircleGeometry(ag ? 0.18 : 0.12, 16), x, y - 0.025, z, Math.PI / 2));
                bolts.push([x + 0.21, y + 0.03, z], [x - 0.21, y + 0.03, z]);
            }
            centre = [0, P.ground - 0.03, (W.fl.z + W.rl.z) / 2];
            axis = [0, -1, 0];
            break;
        }
        case 'flightCore': {
            const y = Lo.top - 0.11, z = B.z0 + 0.3, len = Math.min(0.5, hw * 1.1);
            k.add('steel', cyl(0.075, len, 0, y, z, 0, 0, Math.PI / 2, 18));
            k.add('glow', cyl(0.078, 0.06, 0, y, z, 0, 0, Math.PI / 2, 18));
            for (const s of [-1, 1]) k.add('dark', cyl(0.085, 0.03, s * len * 0.45, y, z, 0, 0, Math.PI / 2, 18));
            row(4, -len * 0.4, len * 0.4, y - 0.08, z + 0.06, z + 0.06);
            centre = [0, y, z];
            break;
        }
        case 'flightComp': {
            const x = hw - 0.16, y = Lo.top - 0.12, z = B.z1 - 0.3;
            k.add('dark', box(0.15, 0.05, 0.12, x, y, z));
            k.add('cyan', box(0.06, 0.006, 0.03, x - 0.03, y + 0.027, z));
            bolts.push([x - 0.06, y + 0.03, z + 0.05], [x + 0.06, y + 0.03, z - 0.05]);
            centre = [x, y, z];
            break;
        }
        case 'spaceDrive': {
            // engine bells under the back bumper, a flame out of each while it burns (carStyle.js)
            const n = p.stats.bells || 1, y = Math.max(Lo.tailLow + 0.2, P.ground + 0.24), z = Lo.tailEnd - 0.05, r = n === 1 ? 0.24 : n === 2 ? 0.19 : 0.16;
            const mat = p.id === 'drive_fusion' ? 'purple' : p.id === 'drive_ntr' ? 'yellow' : 'steel';
            k.add('dark', box(Math.min(Lo.half * 1.5, n * r * 2.3), r * 1.4, 0.5, 0, y, z - 0.25));
            for (let i = 0; i < n; i++) {
                const x = (i - (n - 1) / 2) * r * 2.2;
                k.add(mat, place(new THREE.ConeGeometry(r, 0.42, 18, 1, true), x, y, z + 0.2, -Math.PI / 2));
                k.add('dark', cyl(r * 0.45, 0.12, x, y, z, Math.PI / 2, 0, 0, 14));
                k.add('flame', place(new THREE.ConeGeometry(r * 0.95, 1.8, 14, 1, true), x, y, z + 1.3, Math.PI / 2));
                bolts.push([x, y + r * 0.7, z - 0.4], [x, y + r * 0.7, z - 0.1]);
            }
            centre = [0, y, z];
            axis = up;
            break;
        }
        case 'heatShield': {
            const z0 = W.fl.z - 0.15, z1 = W.rl.z + 0.15, w = Lo.half * 1.75;
            k.add(p.id === 'shield_ceramic' ? 'white' : 'black', box(w, 0.025, z1 - z0, 0, P.ground - 0.015, (z0 + z1) / 2));
            k.add(p.id === 'shield_ceramic' ? 'dark' : 'rust', box(w * 0.95, 0.03, 0.3, 0, P.ground - 0.01, z0 - 0.05, 0.35));
            row(8, -w * 0.4, w * 0.4, P.ground - 0.03, z0 + 0.2, z1 - 0.2); axis = [0, -1, 0];
            centre = [0, P.ground - 0.015, (z0 + z1) / 2];
            break;
        }
        case 'paint': case 'seats': case 'panels': case 'cage': case 'lifeSupport':
            centre = [0, Lo.m.cabin.belt, (Lo.m.cabin.front + Lo.m.cabin.rear) / 2];
            break;
        case 'wheel': case 'tyre': {
            // the car's own wheel meshes are the part; here just the lug nuts on the hub
            const c = slot.slice(-2), w = corner(c), s = Math.sign(w.x) || 1, n = Lo.build.boltsNeeded('wheel' + c);
            if (SLOT[slot].kind === 'wheel') for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; bolts.push([w.x + s * (Lo.m.wheels.width * 0.5 + 0.01), w.y + Math.cos(a) * 0.055, w.z + Math.sin(a) * 0.055]); }
            axis = [s, 0, 0];
            centre = [w.x, w.y, w.z];
            break;
        }
    }
    return { kit: k, bolts, axis, centre };
}

export class CarBay {
    constructor(vehicle, build) {
        this.vehicle = vehicle;
        this.build = build;
        this.root = vehicle.getMesh();
        this.group = new THREE.Group();
        this.group.name = 'car_bay';
        this.root.add(this.group);
        this.slots = new Map();
        this.empties = new Map();
        this.fills = [];
        this._ver = -1;
        this.L = layoutOf(vehicle, build);
        this.L.build = build;
        this._liner();
        this._fills();
        this._hood();
        this.boltMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 6), mats().bolt, 600);
        this.boltMesh.name = 'bay_bolts';
        this.boltMesh.count = 0;
        this.boltMesh.frustumCulled = false;
        this.group.add(this.boltMesh);
        this.hood = 0;
        vehicle._bay = this;
        this.sync();
    }

    /** The inside of the bay: firewall, inner wings, the floor (all dark), so a cut-away body isn't hollow. */
    _liner() {
        const { B, H } = this.L, k = new Kit();
        const z0 = B.z0 - 0.06, z1 = B.z1, hw = B.hw + 0.02, y0 = B.floor - 0.05, y1 = B.top - 0.02;
        k.add('liner', box(hw * 2, 0.01, z1 - z0, 0, y0, (z0 + z1) / 2));
        k.add('liner', box(hw * 2, y1 - y0, 0.01, 0, (y0 + y1) / 2, z1));
        k.add('liner', box(0.01, y1 - y0, z1 - z0, -hw, (y0 + y1) / 2, (z0 + z1) / 2));
        k.add('liner', box(0.01, y1 - y0, z1 - z0, hw, (y0 + y1) / 2, (z0 + z1) / 2));
        k.add('liner', box(hw * 2, (y1 - y0) * 0.5, 0.01, 0, y0 + (y1 - y0) * 0.25, z0));
        this.liner = k.build('bay_liner');
        this.liner.visible = false;
        this.group.add(this.liner);
        void H;
    }

    /** The caps and the dipstick (E at them: pour, check). */
    _fills() {
        const { B, ew, zF, le, yH1, yB1, hw, top, P, W } = this.L;
        const add = (id, mat, geo, at) => {
            const mesh = new THREE.Mesh(geo, mats()[mat]);
            mesh.userData = { fill: id };
            mesh.name = 'bay_fill_' + id;
            this.group.add(mesh);
            this.fills.push({ id, mesh, at: new THREE.Vector3(...at) });
        };
        if (P.family !== 'ev') {
            add('oil', 'yellow', cyl(0.025, 0.02, 0, yH1 + 0.07, zF + le * 0.75), [0, yH1 + 0.08, zF + le * 0.75]);
            add('dipstick', 'yellow', tor(0.018, 0.005, ew / 2 + 0.02, yB1 + 0.06, zF + le * 0.55, 0, Math.PI / 2, 0), [ew / 2 + 0.02, yB1 + 0.06, zF + le * 0.55]);
        }
        add('coolant', 'coolant', box(0.1, 0.12, 0.1, hw - 0.1, top - 0.16, B.z0 + 0.2), [hw - 0.1, top - 0.1, B.z0 + 0.2]);
        add('brakeFluid', 'yellow', cyl(0.018, 0.012, -hw * 0.45, top - 0.06, B.z1 - 0.09), [-hw * 0.45, top - 0.05, B.z1 - 0.09]);
        // the fuel filler (or the charge port) on the car's left flank behind the rear door
        const fz = W.rl.z - 0.35, fx = -(this.L.m.cabin.halfW + 0.02), fy = this.L.m.cabin.belt - 0.05;
        add(P.family === 'ev' ? 'charge' : 'fuel', 'dark', cyl(0.06, 0.015, fx, fy, fz, 0, 0, Math.PI / 2, 16), [fx - 0.05, fy, fz]);
    }

    /** The bonnet: a panel over the bay, hinged at the windscreen, in the car's paint. */
    _hood() {
        const { B, m } = this.L;
        const prof = m.nose.slice().sort((a, b) => a[0] - b[0]);
        const topAt = (z) => {
            let best = prof[0][1];
            for (let i = 0; i + 1 < prof.length; i++) {
                const [z0, y0] = prof[i], [z1, y1] = prof[i + 1];
                if (z >= Math.min(z0, z1) && z <= Math.max(z0, z1) && y0 > 0.45) best = Math.max(best, y0 + (y1 - y0) * (z - z0) / ((z1 - z0) || 1));
            }
            if (z > prof[prof.length - 1][0]) best = prof[prof.length - 1][1] + (m.cabin.belt - prof[prof.length - 1][1]) * Math.min(1, (z - prof[prof.length - 1][0]) / Math.max(0.05, m.cabin.front - prof[prof.length - 1][0]));
            return best;
        };
        const z0 = B.z0 - 0.08, z1 = B.z1 + 0.01, hw = B.hw + 0.06, n = 10;
        const pos = [], idx = [];
        for (let i = 0; i <= n; i++) {
            const z = z0 + (z1 - z0) * i / n, y = topAt(z) + 0.006;
            for (const [x, dy] of [[-hw, -0.02], [-hw * 0.5, 0.012], [0, 0.018], [hw * 0.5, 0.012], [hw, -0.02]]) pos.push(x, y + dy, z);
        }
        for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j, b = a + 5; idx.push(a, b, a + 1, a + 1, b, b + 1); }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        const body = this.root.getObjectByName('sedan_body');
        this.paint = body ? body.material : mats().red;
        const hingeY = topAt(z1), panel = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: this.paint.color ? this.paint.color.clone() : 0x993333, side: THREE.DoubleSide }));
        panel.position.set(0, -hingeY, -z1);
        panel.userData = { hood: true };
        const pivot = new THREE.Group();
        pivot.position.set(0, hingeY, z1);
        pivot.add(panel);
        pivot.visible = false;
        this.root.add(pivot);
        this.hoodPivot = pivot;
        this.hoodPanel = panel;
        // the body's own bonnet, clipped away while it's up (planes in car space, made world space each frame)
        this.body = body;
        this._clipLocal = [
            new THREE.Plane(new THREE.Vector3(1, 0, 0), -(B.hw + 0.05)),    // x < hw   (inside: n.p + c < 0)
            new THREE.Plane(new THREE.Vector3(-1, 0, 0), -(B.hw + 0.05)),   // x > -hw
            new THREE.Plane(new THREE.Vector3(0, 0, 1), -(B.z1 + 0.005)),     // z < z1
            new THREE.Plane(new THREE.Vector3(0, 0, -1), B.z0 - 0.07),       // z > z0 - 0.07
            new THREE.Plane(new THREE.Vector3(0, -1, 0), B.floor + 0.1)     // y > floor + 0.1
        ];
        this._clipWorld = this._clipLocal.map((p) => p.clone());
        this._clipMat = null;
        // a hit box for the shut bonnet (the panel's hidden then)
        const hb = new THREE.Mesh(new THREE.BoxGeometry(B.hw * 2, 0.06, z1 - z0), mats().hot);
        hb.position.set(0, topAt((z0 + z1) / 2), (z0 + z1) / 2);
        hb.userData = { hood: true };
        this.root.add(hb);
        this.hoodHit = hb;
    }

    /** The bonnet 0 shut .. 1 open. */
    setHood(k) {
        this.hood = k;
        const open = k > 0.001;
        this.hoodPivot.visible = open;
        this.hoodPivot.rotation.x = k * 1.2;
        this.hoodHit.visible = !open;
        this.liner.visible = open;
        this._bayVisibility();
        if (this.body) {
            if (open && !this._clipMat) {
                this._clipMat = this.body.material.clone();
                this._clipMat.clippingPlanes = this._clipWorld;
                this._clipMat.clipIntersection = true;
                this.body.material = this._clipMat;
            } else if (!open && this._clipMat) {
                this.body.material = this.paint;
                this._clipMat.dispose();
                this._clipMat = null;
            }
        }
        this.updateClip();
    }
    /** What's under the bonnet is only drawn while it's up (a tall air cleaner would show through it). */
    _bayVisibility() {
        // (on the lift you're looking from under the car: the body hides all but the sump, which hangs below its floor)
        const open = this.hood > 0.001 || this.showUnder;
        for (const s of this.slots.values()) s.group.visible = open || SLOT[s.slot].at !== 'bay';
        for (const f of this.fills) f.mesh.visible = this.hood > 0.001 || f.id === 'fuel' || f.id === 'charge';
        if (this.boltMesh) this._bolts();
    }
    /** The car's up on the lift (garage.js): show what's under the bonnet from below. */
    setUnder(on) { if (this.showUnder !== on) { this.showUnder = on; this._bayVisibility(); } }

    updateClip() {
        if (!this._clipMat) return;
        this.root.updateMatrixWorld(true);
        this._clipLocal.forEach((p, i) => this._clipWorld[i].copy(p).applyMatrix4(this.root.matrixWorld));
    }

    /** Redraws what changed in the build (parts in / out, bolts). */
    sync() {
        const b = this.build;
        if (b.version === this._ver) return;
        this._ver = b.version;
        for (const [slot, inst] of Object.entries(b.parts)) {
            const cur = this.slots.get(slot);
            const id = inst ? inst.id : null;
            if (cur && cur.partId === id) continue;
            if (cur) { this.group.remove(cur.group); cur.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this.slots.delete(slot); }
            const empty = this.empties.get(slot);
            if (id) {
                const g = partGeometry(slot, id, this.L);
                const grp = g.kit.build('bay_' + slot);
                grp.userData = { slot };
                const meshes = [];
                grp.traverse((o) => { if (o.isMesh) { o.userData = { slot }; meshes.push(o); } });
                this.group.add(grp);
                this.slots.set(slot, { slot, partId: id, group: grp, meshes, bolts: g.bolts.map((p) => new THREE.Vector3(...p)), axis: new THREE.Vector3(...g.axis), centre: new THREE.Vector3(...g.centre) });
                if (empty) empty.visible = false;
            } else {
                // where the part would go: a box round where its stock part sits (to aim a held part at)
                if (SLOT[slot].shop) { /* (the auto shop's job: nothing to aim at) */ }
                else if (!empty) {
                    const stockId = this._stockId(slot);
                    const g = stockId ? partGeometry(slot, stockId, this.L) : null;
                    const c = g ? g.centre : [0, 0.5, 0];
                    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.22), mats().hot);
                    hit.position.set(...c);
                    hit.userData = { slot, empty: true };
                    this.group.add(hit);
                    this.empties.set(slot, hit);
                } else empty.visible = true;
            }
        }
        this._wheels();
        this._bolts();
        this._bayVisibility();
    }

    /** The part that sits in a slot from the factory, or any that would (to place an empty slot's aim box). */
    _stockId(slot) {
        const s = this._stockIds || (this._stockIds = stockParts(this.build.platform));
        return s[slot] || (PARTS.find((p) => p.kind === SLOT[slot].kind && fits(p, this.build.platform).ok) || {}).id;
    }

    /** The car's own wheels and tyres follow their slots. */
    _wheels() { syncWheels(this.root, this.build); }

    /** The bolts still in, as one instanced mesh. */
    _bolts() {
        const M = this.boltMesh, q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(1, 1, 1), m = new THREE.Matrix4();
        let n = 0;
        for (const s of this.slots.values()) {
            if (!s.group.visible) continue;
            const inst = this.build.parts[s.slot];
            const k = Math.min(s.bolts.length, inst ? inst.bolts : 0);
            q.setFromUnitVectors(up, s.axis);
            for (let i = 0; i < k && n < 600; i++) M.setMatrixAt(n++, m.compose(s.bolts[i], q, sc));
        }
        M.count = n;
        M.instanceMatrix.needsUpdate = true;
    }

    /** A loose copy of a part (car-space geometry recentred on its middle). */
    partMesh(partId, slot) {
        const g = partGeometry(slot, partId, this.L);
        const grp = g.kit.build('loose_' + partId);
        const c = new THREE.Vector3(...g.centre);
        grp.children.forEach((m) => m.geometry.translate(-c.x, -c.y, -c.z));
        return grp;
    }

    /** A see-through copy of a part where it would go in `slot` (aiming one you carry). */
    ghost(partId, slot) {
        const g = partGeometry(slot, partId, this.L);
        const grp = g.kit.build('ghost_' + partId);
        grp.traverse((o) => { if (o.isMesh) o.material = mats().ghost; });
        return grp;
    }

    dispose() {
        if (this.vehicle._bay === this) this.vehicle._bay = null;
        this.setHood(0);
        this.root.remove(this.group);
        this.root.remove(this.hoodPivot);
        this.root.remove(this.hoodHit);
        this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        syncWheels(this.root, this.build);    // (a tyre left off stays off when the car drives out)
    }
}

export { mats as bayMaterials, layoutOf, partGeometry };

/** Shows a car's own wheel / tyre meshes as its build has them (a wheel off, a tyre off: a bare rim). */
export function syncWheels(root, build) {
    if (!root || !build) return;
    for (const c of ['FL', 'FR', 'RL', 'RR']) {
        const lc = c.toLowerCase();
        const tire = root.getObjectByName('wheel_tire_' + lc), hub = root.getObjectByName('wheel_hubcap_' + lc);
        const w = build.parts['wheel' + c], t = build.parts['tyre' + c];
        if (tire) tire.visible = !!w && !!t;
        if (hub) hub.visible = !!w;
    }
}
