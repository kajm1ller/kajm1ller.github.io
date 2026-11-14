/**
 * js/game/carStyle.js
 *
 * The outside of a car that's been worked on (its carSim.js build, `vehicle.mech`), wherever it is: the paint job, the
 * rims, and the parts bolted to the body (spoiler, splitter, fold-out wings, thrusters: carBay.js partGeometry, the
 * same meshes the garage shows). While the garage has the car open (carBay.js sets `vehicle._bay`) its own copies are
 * drawn instead and these hide.
 *
 *   updateCarStyle(vehicle, dt)   every frame for a car with a build: rebuilds when the build changes, unfolds the
 *                                 wings and lights the thrusters while it flies (flyingCar.js `vehicle.flight.k`);
 *                                 `vehicle._styleBuild` (the auto shop's preview) is drawn instead of `vehicle.mech`
 *   rimGeometry(style)            a rim in the unit wheel's space (carModels.js getUnitWheelGeometry)
 *   paintMaterial(part)           a paint job's material
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PART, SLOT } from './carParts.js';
import { layoutOf, partGeometry } from './carBay.js';

// ---------------------------------------------------------------------------------------------- paint -----
const FINISH = {
    gloss: { roughness: 0.22, metalness: 0.25 },
    metallic: { roughness: 0.3, metalness: 0.75 },
    pearl: { roughness: 0.24, metalness: 0.45, iridescence: 0.9, iridescenceIOR: 1.6, clearcoat: 1, clearcoatRoughness: 0.1 },
    matte: { roughness: 0.88, metalness: 0.05, envMapIntensity: 0.4 },
    candy: { roughness: 0.12, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 },
    chrome: { roughness: 0.06, metalness: 1, envMapIntensity: 1.6 }
};
const _paints = new Map();
export function paintMaterial(part) {
    if (_paints.has(part.id)) return _paints.get(part.id);
    const f = FINISH[part.stats.finish] || FINISH.gloss;
    const physical = f.iridescence || f.clearcoat;
    const m = new (physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)(Object.assign({ color: part.stats.color, envMapIntensity: 1.15 }, f));
    if (part.stats.finish === 'candy') { m.emissive = new THREE.Color(part.stats.color).multiplyScalar(0.12); }
    m.name = 'paint_' + part.id;
    _paints.set(part.id, m);
    return m;
}

// ---------------------------------------------------------------------------------------------- rims -----
const RIM_FINISH = { chrome: [0.08, 1], polished: [0.18, 0.92], satin: [0.45, 0.7], gloss: [0.25, 0.35] };
const _rimGeo = new Map(), _rimMat = new Map();
export function rimMaterial(part) {
    if (_rimMat.has(part.id)) return _rimMat.get(part.id);
    const [roughness, metalness] = RIM_FINISH[part.stats.finish] || RIM_FINISH.satin;
    const m = new THREE.MeshStandardMaterial({ color: part.stats.color, roughness, metalness, envMapIntensity: 1.3 });
    m.name = 'rim_' + part.id;
    _rimMat.set(part.id, m);
    return m;
}
/** A rim (both faces, like the stock one): unit wheel space, x across the wheel, radius 1 at the tyre's tread. */
export function rimGeometry(style) {
    if (_rimGeo.has(style)) return _rimGeo.get(style);
    const parts = [];
    const spoke = (s, a, w, len, r0, depth, tilt = 0, thick = 0.06) => {
        const g = new THREE.BoxGeometry(thick, len, w);
        g.translate(0, r0 + len / 2, 0);
        if (tilt) g.rotateY(tilt);
        g.rotateX(a);
        g.translate(s * depth, 0, 0);
        parts.push(g);
    };
    for (const s of [-1, 1]) {
        const deep = style === 'deepdish';
        const dish = new THREE.CylinderGeometry(0.68, 0.68, deep ? 0.3 : 0.06, 24, 1, true);
        dish.rotateZ(Math.PI / 2); dish.translate(s * (deep ? 0.3 : 0.4), 0, 0);
        parts.push(dish);
        const lip = new THREE.TorusGeometry(0.67, deep ? 0.035 : 0.02, 6, 28);
        lip.rotateY(Math.PI / 2); lip.translate(s * 0.44, 0, 0);
        parts.push(lip);
        const faceX = deep ? 0.16 : 0.28;
        const face = new THREE.CircleGeometry(0.66, 24);
        face.rotateY(s * Math.PI / 2); face.translate(s * faceX, 0, 0);
        parts.push(face);
        const cap = new THREE.CylinderGeometry(0.13, 0.16, 0.08, 14);
        cap.rotateZ(Math.PI / 2); cap.translate(s * (deep ? 0.2 : 0.4), 0, 0);
        parts.push(cap);
        const d = deep ? 0.22 : 0.38;
        if (style === 'mesh') for (let i = 0; i < 12; i++) { spoke(s, i / 12 * Math.PI * 2, 0.04, 0.52, 0.12, d, 0, 0.04); spoke(s, i / 12 * Math.PI * 2 + 0.3, 0.035, 0.5, 0.14, d - 0.01, 0, 0.035); }
        else if (style === 'split5') for (let i = 0; i < 5; i++) for (const o of [-0.09, 0.09]) spoke(s, i / 5 * Math.PI * 2 + o, 0.05, 0.52, 0.12, d);
        else if (style === 'deepdish') for (let i = 0; i < 5; i++) spoke(s, i / 5 * Math.PI * 2, 0.12, 0.5, 0.12, d);
        else if (style === 'turbofan') {
            const disc = new THREE.CylinderGeometry(0.6, 0.6, 0.03, 24); disc.rotateZ(Math.PI / 2); disc.translate(s * 0.37, 0, 0); parts.push(disc);
            for (let i = 0; i < 14; i++) spoke(s, i / 14 * Math.PI * 2, 0.025, 0.42, 0.18, 0.4, s * 0.5, 0.05);
        } else if (style === 'sixspoke') for (let i = 0; i < 6; i++) spoke(s, i / 6 * Math.PI * 2, 0.17, 0.52, 0.12, d);
        else if (style === 'tenspoke') for (let i = 0; i < 10; i++) spoke(s, i / 10 * Math.PI * 2, 0.07, 0.52, 0.12, d);
        else if (style === 'star') for (let i = 0; i < 5; i++) {
            const g = new THREE.CylinderGeometry(0.03, 0.1, 0.52, 4); g.translate(0, 0.38, 0); g.rotateX(i / 5 * Math.PI * 2); g.translate(s * d, 0, 0); parts.push(g);
        } else for (let i = 0; i < 5; i++) spoke(s, i / 5 * Math.PI * 2, 0.13, 0.5, 0.15, d);
    }
    const geo = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; }));
    _rimGeo.set(style, geo);
    return geo;
}

// ---------------------------------------------------------------------------------------------- per car -----
const BODY_KINDS = new Set(['spoiler', 'aero', 'wings', 'thrusters', 'glideKit', 'rockets', 'spaceDrive']);
const PAINTED = ['sedan_body', 'driver_door_panel', 'passenger_door_panel'];

function restyle(v) {
    const b = v._styleBuild || v.mech, root = v.getMesh(), S = v._style || (v._style = { groups: {}, glow: null, flame: null });
    // the paint
    const paint = b.parts.paint ? PART[b.parts.paint.id] : null;
    const bay = v._bay;
    let body0 = null;
    for (const n of PAINTED) {
        const m = root.getObjectByName(n);
        if (!m) continue;
        const clipped = bay && bay._clipMat && m.material === bay._clipMat;     // (the garage has its bonnet up: its cut-away copy)
        if (m.userData.paint0 === undefined) m.userData.paint0 = clipped ? bay.paint : m.material;
        const mat = paint ? paintMaterial(paint) : m.userData.paint0;
        if (n === 'sedan_body') body0 = m.userData.paint0;
        if (bay && n === 'sedan_body') bay.paint = mat;                          // (what it goes back to when the bonnet shuts)
        if (clipped) {
            const c = mat.clone();
            c.clippingPlanes = bay._clipWorld; c.clipIntersection = true;
            bay._clipMat.dispose();
            bay._clipMat = c;
            m.material = c;
        } else m.material = mat;
    }
    if (bay && bay.hoodPanel) bay.hoodPanel.material.color.set(paint ? paint.stats.color : body0 && body0.color ? body0.color : 0x993333);
    // the rims
    for (const c of ['fl', 'fr', 'rl', 'rr']) {
        const rim = root.getObjectByName('wheel_hubcap_' + c);
        if (!rim) continue;
        if (!rim.userData.geo0) { rim.userData.geo0 = rim.geometry; rim.userData.mat0 = rim.material; }
        const inst = b.parts['wheel' + c.toUpperCase()], p = inst ? PART[inst.id] : null;
        if (p && p.stats.style) { rim.geometry = rimGeometry(p.stats.style); rim.material = rimMaterial(p); }
        else { rim.geometry = rim.userData.geo0; rim.material = rim.userData.mat0; }
    }
    // the body kit: one group per slot (the wings scale out by themselves)
    let L = null;
    for (const slot of Object.keys(b.parts).filter((s) => BODY_KINDS.has(SLOT[s].kind))) {
        const inst = b.parts[slot], key = inst ? inst.id + (slot === 'spoiler' ? '@' + b.adjust.wing : '') : '';
        const cur = S.groups[slot];
        if (cur && cur.key === key) continue;
        if (cur) { root.remove(cur.g); cur.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); delete S.groups[slot]; }
        if (!inst) continue;
        L = L || Object.assign(layoutOf(v, b), { build: b });
        L.paint = paint ? paintMaterial(paint) : (root.getObjectByName('sedan_body') || {}).material;
        const g = partGeometry(slot, inst.id, L).kit.build('style_' + slot);
        g.traverse((o) => {
            if (!o.isMesh) return;
            o.castShadow = true;
            if (o.material.name === 'bay_glow') { if (!S.glow) S.glow = o.material.clone(); S.glow.color.set(PART[inst.id].stats.glow || 0x66e0ff); o.material = S.glow; o.castShadow = false; }
            if (o.material.name === 'bay_flame') { if (!S.flame) S.flame = o.material.clone(); S.flame.color.set(PART[inst.id].stats.glow || 0xffa040); o.material = S.flame; o.castShadow = false; S.flameMesh = o; }
        });
        root.add(g);
        S.groups[slot] = { g, key };
    }
}

let _pids = 0;
export function updateCarStyle(v, dt) {
    if (!v || !v.mech || !v.getMesh || v.wrecked || v.burnt) return;
    // (the auto shop's mod screen draws a preview build on the car, `v._styleBuild`, without touching the real one)
    const b = v._styleBuild || v.mech, key = (b === v.mech ? '' : 'P' + (b._pid || (b._pid = ++_pids)) + ':') + b.version + ':' + b.adjust.wing;
    if (v._styleKey !== key) { v._styleKey = key; restyle(v); }
    const S = v._style;
    if (!S) return;
    const k = v.flight ? v.flight.k || 0 : 0;
    for (const [slot, x] of Object.entries(S.groups)) {
        x.g.visible = !v._bay;
        if (SLOT[slot].kind === 'wings') x.g.scale.x = 1 + (v._styleBuild ? 1 : k) * 1.1 * ((PART[b.parts.wings.id].stats.span || 1));
    }
    if (S.flame) {
        // the rockets' flames: lit while they burn, flickering, longer with speed
        const lit = !!(b.rocketOn || b.driveOn);
        S.flame.visible = lit;
        if (lit) { S.flame.opacity = 0.7 + Math.random() * 0.3; if (S.flameMesh) S.flameMesh.scale.set(1, 1, 1); }
    }
    if (S.glow) {
        const thr = v.isPlayer ? Math.max(0, v.inputThrottle || 0) : 0;
        S.glow.opacity = k > 0.01 ? Math.min(1, k * (0.35 + 0.65 * thr) + Math.random() * 0.1) : 0;
        S.glow.visible = k > 0.01;
    }
    void dt;
}
