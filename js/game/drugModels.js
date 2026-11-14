/**
 * js/game/drugModels.js
 *
 * What a drug, drink or food looks like in the hand and how it's used (drugs.js re-exports this):
 * - the first-person models: lathe-turned glass that catches the light (`glassMat`), liquids that stay level, slosh
 *   and drain inside their bottles (`Liquid`: the inside of the container drawn up to a plane, the plane found from
 *   the volume that's left and tipped by how the hand moves), flames, embers, smoke curling off them (`Wisps`),
 * - the use animations (`ANIMS`): spline keyframes for the two hands, scalar channels for everything else (the flame,
 *   the draw, the chamber filling, the plunger...), all followed through springs so nothing starts or stops dead,
 * - `DrugUse` (one use: plays it and reports events) and `idleDrugViewmodel` (held: breathing, walk bob, lag behind
 *   the mouse, a lit cigarette smouldering).
 *
 * Every material here is one of a handful of shader programs (standard, standard two-sided, glass, liquid, basic,
 * sprite), so game.html can compile them all behind the loading screen (`DRUG_WARM_IDS`).
 *
 * The viewmodel's frame: camera at the origin looking down -Z, +Y up. The game draws it mirrored (Kaj's left-handed):
 * `main` on +X is his left hand, `aux` on -X his right.
 */

import * as THREE from 'three';
import { buildHoldingHand, buildArm, HAND_POSES, FINGERS, THUMB, orient, lerpPose } from './vmArms.js';
import { paintCake, CAKE_ICINGS } from './walmart/freshFoods.js';

// ================================================================================================
// Materials
// ================================================================================================
const _mats = new Map();
function mat(color, opts = {}) {
    const key = `${color}|${JSON.stringify(opts)}`;
    if (!_mats.has(key)) {
        _mats.set(key, opts.basic
            ? new THREE.MeshBasicMaterial(Object.assign({ color }, opts.params))
            : new THREE.MeshStandardMaterial(Object.assign({ color, roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0.05 }, opts.params)));
    }
    return _mats.get(key);
}
const metal = (color = 0xcfd8dc, rough = 0.25) => mat(color, { metal: 0.9, rough });
const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });

/**
 * Glass: see-through face on, bright and solid at grazing angles, with two soft window highlights that follow the
 * light there is (so it doesn't shine in the dark). One program for every glass thing.
 */
const _glass = new Map();
function glassMat(color = 0xe6f4f5, opacity = 0.22, rough = 0.04) {
    const key = `${color}|${opacity}|${rough}`;
    if (_glass.has(key)) return _glass.get(key);
    const m = new THREE.MeshStandardMaterial({ color, transparent: true, opacity, roughness: rough, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
    m.forceSinglePass = true;      // (two-sided and see-through: three.js otherwise draws it twice and re-resolves its program each time)
    m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
            {
                vec3 gN = normalize( normal );
                vec3 gV = normalize( vViewPosition );
                float gF = pow( 1.0 - abs( dot( gN, gV ) ), 2.2 );
                vec3 gL = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) / max( diffuseColor.rgb, vec3( 0.05 ) );
                float gLum = min( 1.6, dot( gL, vec3( 0.3333 ) ) );
                float gH = smoothstep( 0.9, 0.975, dot( gN, normalize( vec3( -0.5, 0.6, 0.62 ) ) ) )
                    + 0.45 * smoothstep( 0.94, 0.985, dot( gN, normalize( vec3( 0.55, -0.15, 0.8 ) ) ) );
                outgoingLight += vec3( gLum ) * ( gF * 0.3 + gH * 1.2 );
                diffuseColor.a = clamp( diffuseColor.a + gF * 0.4 + gH * 0.7, 0.0, 1.0 );
            }
            #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'drugGlass1';
    _glass.set(key, m);
    return m;
}

/**
 * A liquid: the inside of its container, cut off above a plane (uLiqPlane, in the mesh's own space). The back faces
 * seen through the cut are drawn as the flat surface; a band under it can be foam, and bubbles can rise through it.
 * Each liquid has its own material (its own plane), all one program.
 */
const WHITE = new THREE.Color(0xffffff);
function liquidMat(color, o = {}) {
    const op = o.opacity ?? 1;
    const m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.12, metalness: 0, side: THREE.DoubleSide, transparent: op < 1, opacity: op });
    if (op < 1) m.forceSinglePass = true;
    const top = new THREE.Color(o.top ?? color);
    if (o.top === undefined) top.lerp(WHITE, 0.22);
    const foam = new THREE.Color(o.foam ?? 0xffffff);
    const u = {
        uLiqPlane: { value: new THREE.Vector4(0, 1, 0, 1e3) },
        uLiqTop: { value: top },
        uLiqFoam: { value: new THREE.Vector4(foam.r, foam.g, foam.b, o.foamW ?? 0) },
        uLiqFx: { value: new THREE.Vector2(0, 0) }
    };
    m.userData.liq = u;
    m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLiqPos;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLiqPos = position;');
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLiqPos;\nuniform vec4 uLiqPlane;\nuniform vec3 uLiqTop;\nuniform vec4 uLiqFoam;\nuniform vec2 uLiqFx;')
            .replace('#include <clipping_planes_fragment>', `
                float liqH = uLiqPlane.w - dot( uLiqPlane.xyz, vLiqPos );
                if ( liqH < 0.0 ) discard;
                #include <clipping_planes_fragment>`)
            .replace('#include <color_fragment>', `#include <color_fragment>
                if ( uLiqFoam.a > 0.0 ) diffuseColor.rgb = mix( diffuseColor.rgb, uLiqFoam.rgb, smoothstep( uLiqFoam.a, uLiqFoam.a * 0.45, liqH ) );
                if ( uLiqFx.y > 0.0 ) {
                    vec3 lq = vLiqPos * 330.0;
                    lq += uLiqPlane.xyz * ( - uLiqFx.x * 14.0 );
                    vec3 lc = floor( lq );
                    float lh = fract( sin( dot( lc, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
                    diffuseColor.rgb += vec3( step( 1.0 - 0.3 * uLiqFx.y, lh ) * smoothstep( 0.42, 0.2, length( fract( lq ) - 0.5 ) ) * 0.45 );
                }`)
            .replace('#include <opaque_fragment>', `
                {
                    vec3 liqL = ( reflectedLight.indirectDiffuse * 2.0 + reflectedLight.directDiffuse ) / max( diffuseColor.rgb, vec3( 0.04 ) );
                    if ( ! gl_FrontFacing ) outgoingLight = uLiqTop * liqL * 0.9;
                    else outgoingLight += liqL * pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 3.0 ) * 0.22;
                }
                #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'drugLiquid1';
    return m;
}

let _dot;
/** A soft round dot (smoke wisps, glows). */
function dotTexture() {
    if (_dot !== undefined || typeof document === 'undefined') return _dot || null;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    _dot = new THREE.CanvasTexture(c);
    return _dot;
}

// ================================================================================================
// Geometry helpers
// ================================================================================================
const Y_UP = new THREE.Vector3(0, 1, 0), _zNeg = new THREE.Vector3(0, 0, -1);
function mesh(geo, material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    return m;
}
/** Turned on a lathe round Y from a profile of [radius, y]. */
function lathe(pts, seg = 20) {
    return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}
/** A cylinder along Z: radius rNear at +Z (towards the mouth), rFar at -Z, centred on z. */
function zCyl(rNear, rFar, len, seg = 12, open = false, z = 0) {
    const g = new THREE.CylinderGeometry(rFar, rNear, len, seg, 1, open);
    g.rotateX(-Math.PI / 2);
    if (z) g.translate(0, 0, z);
    return g;
}
function tubeBetween(a, b, r, material, seg = 10, open = false) {
    const d = new THREE.Vector3().subVectors(b, a);
    const m = mesh(new THREE.CylinderGeometry(r, r, d.length(), seg, 1, open), material);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(Y_UP, d.normalize());
    return m;
}
function roundRect(w, h, r) {
    const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    return s;
}
/** A rounded slab: w x h across (XY), d long (Z). */
function slab(w, h, d, r) {
    const g = new THREE.ExtrudeGeometry(roundRect(w, h, r), { depth: d, bevelEnabled: false, curveSegments: 5 });
    g.translate(0, 0, -d / 2);
    return g;
}

/** Kaj's hand (vmArms.js) closed round something upright at (x, y, z), the forearm down and back out of view. */
const WIDE = lerpPose(HAND_POSES.hold, HAND_POSES.grab, 0.55);      // round a bottle, a can, a cup
const WIDER = lerpPose(HAND_POSES.hold, HAND_POSES.grab, 0.9);
function hand(x = 0, y = -0.02, z = 0.015, side = 1, pose = 'hold', scale = 0.8) {
    const { group: g, arm } = buildHoldingHand({ side, pose: typeof pose === 'string' ? pose : 'hold', scale });
    if (typeof pose !== 'string') arm.setPose(pose);
    g.position.set(x, y + 0.035, z - 0.012);
    g.userData.hand = true;
    g.userData.arm = arm;
    return g;
}

const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
/**
 * A hand wrapped round something of radius r whose axis passes through (x, y, z): the fingers run along `fingers`
 * (across the axis), the palm faces `palm` (at the axis), the forearm leaves the other way from the fingers.
 */
function grip(x, y, z, r, { fingers, palm, side = 1, pose = WIDE, scale = 0.8 }) {
    const arm = buildArm({ side });
    arm.setPose(pose);
    orient(arm.root, fingers, palm);
    const g = new THREE.Group();
    g.add(arm.root);
    g.scale.setScalar(scale);
    _pa.set(palm[0], palm[1], palm[2]).normalize();
    _pb.set(fingers[0], fingers[1], fingers[2]).normalize();
    g.position.set(x, y, z).addScaledVector(_pa, -(r + 0.012 * scale)).addScaledVector(_pb, 0.022 * scale);
    g.userData.hand = true;
    g.userData.arm = arm;
    return g;
}
/**
 * A hand holding something small between thumb and forefinger: the pinch is at (x, y, z), the fingers pointing
 * along `fingers`, the palm facing `palm` (the parent's space).
 */
function pinch(x, y, z, { fingers = [-0.4, 0.85, -0.3], palm = [0, 0.2, 1], side = 1, pose = 'pinch', scale = 0.8 } = {}) {
    const arm = buildArm({ side });
    arm.setPose(HAND_POSES[pose] || HAND_POSES.pinch);
    orient(arm.root, fingers, palm);
    arm.root.updateMatrixWorld(true);
    arm.fingers[0][2].localToWorld(_pa.set(0, 0, -FINGERS[0].len[2]));
    arm.thumb[2].localToWorld(_pb.set(0, 0, -THUMB.len[2]));
    arm.root.position.copy(_pa.add(_pb).multiplyScalar(-0.5));
    const g = new THREE.Group();
    g.add(arm.root);
    g.scale.setScalar(scale);
    g.position.set(x, y, z);
    g.userData.hand = true;
    g.userData.arm = arm;
    return g;
}

// ================================================================================================
// Liquids
// ================================================================================================
const _lp = new THREE.Vector3(), _lv = new THREE.Vector3(), _ln = new THREE.Vector3(), _la = new THREE.Vector3();
const N_SAMPLES = 150;

/** Points spread evenly through the volume a profile encloses (to find the level a given amount comes to). */
function volumeSamples(profile, xf = null) {
    const seg = [];
    let tot = 0;
    for (let i = 0; i < profile.length - 1; i++) {
        const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
        const v = Math.abs(y1 - y0) * (r0 * r0 + r0 * r1 + r1 * r1);
        seg.push(v);
        tot += v;
    }
    const out = new Float32Array(N_SAMPLES * 3);
    let s = 0, acc = 0;
    for (let i = 0; i < N_SAMPLES; i++) {
        const u = (i + 0.5) / N_SAMPLES * tot;
        while (s < seg.length - 1 && acc + seg[s] < u) acc += seg[s++];
        const k = seg[s] > 0 ? Math.min(1, (u - acc) / seg[s]) : 0;
        const y = profile[s][1] + (profile[s + 1][1] - profile[s][1]) * k;
        const r = (profile[s][0] + (profile[s + 1][0] - profile[s][0]) * k) * Math.sqrt((i * 0.61803399) % 1);
        _lp.set(Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r);
        if (xf) _lp.applyMatrix4(xf);
        out[i * 3] = _lp.x; out[i * 3 + 1] = _lp.y; out[i * 3 + 2] = _lp.z;
    }
    return out;
}

export class Liquid {
    /**
     * @param {number[][]} profile the inside of the container, [radius, y] from the bottom up
     * @param {{ fill?: number, opacity?: number, top?: number, foam?: number, foamW?: number, xf?: THREE.Matrix4, seg?: number }} [o]
     */
    constructor(profile, color, o = {}) {
        const geo = lathe(profile, o.seg || 20);
        if (o.xf) geo.applyMatrix4(o.xf);
        this.samples = volumeSamples(profile, o.xf || null);
        this.vals = new Float32Array(N_SAMPLES);
        this.mat = liquidMat(color, o);
        this.mesh = mesh(geo, this.mat);
        this.mesh.renderOrder = 1;
        this.fill = o.fill ?? 0.5;
        this.tilt = new THREE.Vector3();     // how far the surface leans (world), on a spring
        this.tiltV = new THREE.Vector3();
        this.vel = new THREE.Vector3();
        this.last = null;
        this._plane(0, 1, 0);
    }

    /** The plane for a surface whose normal is (x, y, z) in the mesh's space: the level `fill` of the volume comes to. */
    _plane(x, y, z) {
        const S = this.samples, V = this.vals;
        for (let i = 0; i < N_SAMPLES; i++) V[i] = S[i * 3] * x + S[i * 3 + 1] * y + S[i * 3 + 2] * z;
        V.sort();
        const f = Math.min(1, Math.max(0, this.fill)) * (N_SAMPLES - 1);
        const i = Math.floor(f), d = V[i] + (V[Math.min(N_SAMPLES - 1, i + 1)] - V[i]) * (f - i);
        this.mat.userData.liq.uLiqPlane.value.set(x, y, z, this.fill <= 0.002 ? -1e3 : d);
        this.mesh.visible = this.fill > 0.002;
    }

    /**
     * @param {THREE.Vector3} up which way is up (the viewmodel scene's space)
     * @param {number} agitate 0..1 churning (a bong being pulled through)
     * @param {number} bubble 0..1 bubbles rising
     */
    update(dt, up, time = 0, agitate = 0, bubble = 0) {
        const m = this.mesh;
        m.getWorldPosition(_lp);
        if (this.last && dt > 1e-4 && dt < 0.2) {
            // the surface leans back from the way the container's being accelerated, and slops about before it settles
            _lv.subVectors(_lp, this.last).divideScalar(dt);
            _la.subVectors(_lv, this.vel).divideScalar(dt);
            this.vel.copy(_lv);
            const al = _la.length();
            if (al > 30) _la.multiplyScalar(30 / al);
            _la.multiplyScalar(-0.03);
            const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
            for (let i = 0; i < n; i++) {
                this.tiltV.x += ((_la.x - this.tilt.x) * 150 - this.tiltV.x * 4.5) * h;
                this.tiltV.y += ((_la.y - this.tilt.y) * 150 - this.tiltV.y * 4.5) * h;
                this.tiltV.z += ((_la.z - this.tilt.z) * 150 - this.tiltV.z * 4.5) * h;
                this.tilt.addScaledVector(this.tiltV, h);
            }
            if (this.tilt.lengthSq() > 0.36) this.tilt.setLength(0.6);
        } else {
            this.last = this.last || new THREE.Vector3();
            this.vel.set(0, 0, 0);
        }
        this.last.copy(_lp);
        _ln.copy(up).add(this.tilt);
        if (agitate > 0) {
            _ln.x += Math.sin(time * 31) * 0.07 * agitate;
            _ln.z += Math.cos(time * 27) * 0.07 * agitate;
        }
        // into the mesh's space (a plane's normal goes through the transpose)
        const e = m.matrixWorld.elements;
        _la.set(e[0] * _ln.x + e[1] * _ln.y + e[2] * _ln.z, e[4] * _ln.x + e[5] * _ln.y + e[6] * _ln.z, e[8] * _ln.x + e[9] * _ln.y + e[10] * _ln.z).normalize();
        this._plane(_la.x, _la.y, _la.z);
        this.mat.userData.liq.uLiqFx.value.set(time, bubble);
    }

    /** Still and level (the item just came out, or was reset). */
    settle() {
        this.last = null;
        this.tilt.set(0, 0, 0);
        this.tiltV.set(0, 0, 0);
    }
}

// ================================================================================================
// Smoke off the thing itself, flames, embers
// ================================================================================================
/** A few soft sprites that curl up and fade: the smoke off an ember, a bowl, a bead on foil (in the viewmodel). */
export class Wisps {
    constructor(parent, n = 12, color = 0xdfe3e6) {
        this.parent = parent;
        this.items = [];
        this.acc = 0;
        for (let i = 0; i < n; i++) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color, transparent: true, opacity: 0, depthWrite: false }));
            s.visible = false;
            s.frustumCulled = false;
            s.renderOrder = 4;
            parent.add(s);
            this.items.push({ s, life: 1, max: 1, vx: 0, vy: 0, vz: 0, size: 0.01, a: 0, ph: i * 1.7 });
        }
    }

    /** `rate` puffs a second from `from` (an Object3D), drifting up. */
    emit(dt, rate, from, size = 0.012, alpha = 0.35, rise = 0.05, life = 1.6) {
        this.acc += rate * dt;
        if (this.acc < 1) return;
        this.acc = 0;
        let w = null;
        for (const it of this.items) if (it.life >= it.max) { w = it; break; }
        if (!w) return;
        this.parent.worldToLocal(from.getWorldPosition(_pa));
        w.s.position.copy(_pa);
        w.life = 0;
        w.max = life * (0.75 + 0.5 * ((w.ph * 7.3) % 1));
        w.vx = Math.sin(w.ph * 3.1 + this.items.indexOf(w)) * 0.012;
        w.vz = Math.cos(w.ph * 2.3) * 0.012;
        w.vy = rise;
        w.size = size;
        w.a = alpha;
        w.ph += 2.1;
        w.s.visible = true;
    }

    update(dt) {
        for (const w of this.items) {
            if (w.life >= w.max) continue;
            w.life += dt;
            const k = w.life / w.max;
            if (k >= 1) {
                w.s.visible = false;
                continue;
            }
            // (it curls: a slow sideways wander that grows as it rises)
            w.s.position.x += (w.vx + Math.sin(w.life * 5 + w.ph) * 0.02 * k) * dt;
            w.s.position.y += w.vy * dt;
            w.s.position.z += (w.vz + Math.cos(w.life * 4 + w.ph) * 0.015 * k) * dt;
            w.s.scale.setScalar(w.size * (1 + k * 3.2));
            w.s.material.opacity = w.a * Math.min(1, w.life * 9) * (1 - k) * (1 - k);
        }
    }

    clear() {
        for (const w of this.items) {
            w.life = w.max;
            w.s.visible = false;
        }
    }
}

/** A lighter's flame (a teardrop) or a torch's (a blue jet). `set(k, t, lean)`: how lit, the time, how far it's drawn over. */
function buildFlame(torch) {
    const g = new THREE.Group();
    if (torch) {
        g.add(mesh(new THREE.ConeGeometry(0.0034, 0.04, 10).translate(0, 0.02, 0), glow(0x2f8dff, 0.8)));
        g.add(mesh(new THREE.ConeGeometry(0.0017, 0.02, 8).translate(0, 0.01, 0), glow(0xdff4ff, 0.95)));
    } else {
        const drop = [[0, 0], [0.0032, 0.003], [0.0044, 0.009], [0.0034, 0.017], [0.0014, 0.026], [0, 0.031]];
        g.add(mesh(lathe(drop, 10), glow(0xff8a1e, 0.8)));
        g.add(mesh(lathe(drop.map(([r, y]) => [r * 0.55, y * 0.72]), 8), glow(0xfff2b0, 0.9), 0, 0.001, 0));
        g.add(mesh(new THREE.SphereGeometry(0.0026, 8, 6), glow(0x3b63ff, 0.7), 0, 0.002, 0));
    }
    g.visible = false;
    g.userData.set = (k, t, lean = 0) => {
        g.visible = k > 0.02;
        if (!g.visible) return;
        const f = Math.sin(t * 43) * 0.5 + Math.sin(t * 71 + 1.3) * 0.3 + Math.sin(t * 17) * 0.2;
        g.scale.set(k * (1 + f * 0.05), k * (torch ? 1 + f * 0.06 : 1 + f * 0.16), k * (1 + f * 0.05));
        g.rotation.z = lean + (torch ? 0 : Math.sin(t * 9) * 0.06);
        g.rotation.x = torch ? 0 : Math.sin(t * 7.3) * 0.05;
    };
    return g;
}

/** A disposable lighter, or a butane torch, in the right hand (the flame keeps upright: `aux.userData.flame`). */
function buildLighter(torch = false, color = 0xe53935) {
    const g = new THREE.Group();
    if (torch) {
        g.add(mesh(new THREE.CylinderGeometry(0.0125, 0.0135, 0.062, 16).scale(1, 1, 0.7), mat(0x1c1d20, { rough: 0.35, metal: 0.3 })));
        g.add(mesh(new THREE.CylinderGeometry(0.011, 0.0125, 0.012, 16).scale(1, 1, 0.7), metal(0x9aa3a8, 0.3), 0, 0.037, 0));
        g.add(mesh(new THREE.CylinderGeometry(0.0038, 0.0046, 0.014, 10), metal(0xb8c0c4, 0.2), 0, 0.05, 0));
        g.add(mesh(new THREE.BoxGeometry(0.008, 0.012, 0.004), mat(0xc62828, { rough: 0.4 }), 0, 0.02, 0.0095));
    } else {
        g.add(mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.056, 16).scale(1, 1, 0.55), mat(color, { rough: 0.22 })));
        g.add(mesh(new THREE.CylinderGeometry(0.0098, 0.0112, 0.013, 16).scale(1, 1, 0.55), metal(0xc9d0d4, 0.28), 0, 0.0345, 0));
        g.add(mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.007, 10).rotateX(Math.PI / 2), metal(0x6f777c, 0.6), 0.003, 0.043, 0));
        g.add(mesh(new THREE.BoxGeometry(0.007, 0.004, 0.006), mat(0xb71c1c, { rough: 0.4 }), 0.0075, 0.042, 0));
    }
    const flame = buildFlame(torch);
    flame.position.set(torch ? 0 : -0.004, torch ? 0.057 : 0.041, 0);
    g.add(flame);
    g.add(hand(0, -0.03, 0.012, -1));
    g.userData.flame = flame;
    g.userData.flameTop = torch ? [0, 0.092, 0] : [-0.004, 0.064, 0];
    return g;
}
const FLAME_TOP = [-0.004, 0.064, 0], TORCH_TOP = [0, 0.092, 0];

const _fq = new THREE.Quaternion();
/** Lights the lighter's flame and keeps it upright however the lighter's held; `lean` draws it over (into a bowl). */
function setFlame(aux, k, t, lean = 0) {
    const f = aux && aux.userData.flame;
    if (!f) return;
    f.userData.set(k, t, lean);
    if (!f.visible) return;
    const rz = f.rotation.z, rx = f.rotation.x;
    f.quaternion.copy(aux.quaternion).invert();
    f.quaternion.multiply(_fq.setFromEuler(_fe.set(rx, 0, rz)));
}
const _fe = new THREE.Euler();

/** The burning end of something: ash, the coal behind it (its colour follows `set(k)`), a glow round it. */
function buildEmber(r) {
    const g = new THREE.Group();
    const coal = new THREE.MeshBasicMaterial({ color: 0x3a2a1c });
    g.add(mesh(zCyl(r * 1.02, r * 0.96, 0.0045, 10, false, 0.0012), coal));
    g.add(mesh(zCyl(r * 0.96, r * 0.7, 0.003, 10, false, -0.0025), mat(0x6b6661, { rough: 1 })));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xff5a14, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(r * 7);
    halo.renderOrder = 4;
    g.add(halo);
    g.userData.set = (k) => {
        coal.color.setRGB(0.05 + k * 1.6, 0.03 + k * k * 0.55, 0.02 + k * k * k * 0.12);
        halo.material.opacity = k * 0.55;
        halo.visible = k > 0.02;
    };
    g.userData.set(0);
    return g;
}

/** The canister's wrap: a deep-space gradient, stars and a band of the flavour's colour (cached per colour). */
const _wraps = new Map();
function galaxyWrap(color) {
    if (_wraps.has(color) || typeof document === 'undefined') return _wraps.get(color) || null;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 256, 256);
    grd.addColorStop(0, '#0d0721'); grd.addColorStop(0.45, '#3b1f7a'); grd.addColorStop(0.7, '#1c3a8a'); grd.addColorStop(1, '#0a0618');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 160; i++) {
        g.fillStyle = 'rgba(255,255,255,' + (0.3 + Math.random() * 0.7) + ')';
        g.beginPath(); g.arc(Math.random() * 256, Math.random() * 256, Math.random() * 1.6 + 0.4, 0, 7); g.fill();
    }
    g.fillStyle = '#' + color.toString(16).padStart(6, '0');
    g.fillRect(0, 120, 256, 46);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.font = 'bold 26px Arial, sans-serif'; g.textAlign = 'center';
    g.fillText('GALAXY', 128, 152);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    _wraps.set(color, t);
    return t;
}

/** A beer label: cream paper, a red oval, a few lines (one texture). */
let _label;
function beerLabel() {
    if (_label !== undefined || typeof document === 'undefined') return _label || null;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#efe2bd'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#7a1414'; g.fillRect(0, 0, 256, 10); g.fillRect(0, 118, 256, 10);
    for (const x of [64, 192]) {
        g.fillStyle = '#a31919'; g.beginPath(); g.ellipse(x, 62, 50, 34, 0, 0, 7); g.fill();
        g.strokeStyle = '#d9b24a'; g.lineWidth = 3; g.beginPath(); g.ellipse(x, 62, 44, 28, 0, 0, 7); g.stroke();
        g.fillStyle = '#f6ecd0'; g.font = 'bold 22px Georgia, serif'; g.textAlign = 'center'; g.fillText('COLD', x, 60);
        g.font = 'bold 15px Georgia, serif'; g.fillText('ONE', x, 78);
    }
    _label = new THREE.CanvasTexture(c);
    _label.colorSpace = THREE.SRGBColorSpace;
    return _label;
}

// ================================================================================================
// The models
// ================================================================================================
const ROT_TO_Z = new THREE.Matrix4().makeRotationX(Math.PI / 2);     // (a lathe's +Y to +Z)
const bright = (hex) => { const c = new THREE.Color(hex); return (c.r + c.g + c.b) / 3; };

/**
 * The first-person model for a drug: { group, main, aux, parts, method, animKey, doses, state, animate, begin?, steer? }.
 * `main` is what the lead hand holds, `aux` the other hand's thing (lighter, torch, the bottle, the other forearm).
 * `animate(C, st, dt, env, t)` moves everything that isn't a hand from the animation's channels `C`.
 */
export function buildDrugModel(id, def) {
    const group = new THREE.Group();
    group.name = `viewmodel_${id}`;
    const main = new THREE.Group();
    group.add(main);
    let aux = null;
    const parts = {};
    const liquids = [];
    let wisps = null;
    let animKey = def.method;
    /** @type {(C: object, st: object, dt: number, env: object, t: number) => void} */
    let animate = () => {};
    let begin = null, steer = null, reset = null;
    const liquid = (profile, color, o) => { const l = new Liquid(profile, color, o); liquids.push(l); return l; };

    switch (def.method) {
        case 'cigarette':
        case 'joint': {
            const joint = def.method === 'joint';
            const tipZ = joint ? -0.04 : -0.042, r = joint ? 0.006 : 0.0041;
            if (joint) {
                main.add(mesh(zCyl(0.0034, 0.006, 0.068, 12, false, -0.006), mat(0xefe6cf, { rough: 0.95 })));
                main.add(mesh(zCyl(0.0035, 0.0035, 0.011, 12, false, 0.0335), mat(0xd6c59c, { rough: 0.9 })));
            } else {
                main.add(mesh(zCyl(0.0041, 0.0041, 0.058, 12, false, -0.013), mat(0xf4f2ec, { rough: 0.95 })));
                main.add(mesh(zCyl(0.0042, 0.0042, 0.025, 12, false, 0.0285), mat(0xd3944c, { rough: 0.85 })));
                main.add(mesh(zCyl(0.00425, 0.00425, 0.0012, 12, false, 0.0158), mat(0xc9a03c, { rough: 0.4, metal: 0.6 })));
            }
            parts.ember = buildEmber(r);
            parts.ember.position.z = tipZ;
            main.add(parts.ember);
            main.add(pinch(0, 0, 0.012));
            aux = buildLighter(false, joint ? 0x2e7d32 : 0xe53935);
            wisps = new Wisps(group, 12);
            animate = (C, st, dt, env, t) => {
                const draw = C.draw || 0;
                if (C.use) st.lit = Math.max(st.lit, C.lit || 0, draw > 0.5 ? 1 : 0);
                else st.lit = Math.max(0, st.lit - dt / 45);      // (left alone it goes out in the end)
                const k = st.lit * (0.32 + 0.06 * Math.sin(t * 2.3) + 0.04 * Math.sin(t * 5.1)) + st.lit * draw * 0.62;
                parts.ember.userData.set(k);
                setFlame(aux, C.flame || 0, t, draw * 0.5);
                if (st.lit > 0.05) wisps.emit(dt, st.lit * (draw > 0.3 ? 1.5 : 6), parts.ember, joint ? 0.012 : 0.009, joint ? 0.34 : 0.26, 0.055, 1.7);
            };
            break;
        }
        case 'vape': {
            // a disposable: a rounded metal body, a flat mouthpiece, a light at the far end that comes on with the draw
            main.add(mesh(slab(0.021, 0.0125, 0.078, 0.0055), mat(def.color, { metal: 0.55, rough: 0.3 }), 0, 0, -0.008));
            main.add(mesh(zCyl(0.0045, 0.0075, 0.02, 12, false, 0.041).scale(1.35, 0.75, 1), mat(0x15171a, { rough: 0.4 })));
            main.add(mesh(new THREE.BoxGeometry(0.0065, 0.0006, 0.03), mat(0x0c1014, { rough: 0.08 }), 0, 0.0064, -0.004));
            parts.led = mesh(new THREE.BoxGeometry(0.012, 0.004, 0.0015), new THREE.MeshBasicMaterial({ color: 0x06202e }), 0, 0, -0.0475);
            main.add(parts.led);
            parts.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0x39c6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
            parts.halo.scale.setScalar(0.035);
            parts.halo.position.z = -0.049;
            main.add(parts.halo);
            main.add(pinch(0, -0.002, 0.004, { scale: 0.85 }));
            animate = (C) => {
                const d = C.draw || 0;
                parts.led.material.color.setRGB(0.02 + d * 0.25, 0.12 + d * 0.85, 0.18 + d * 1.2);
                parts.halo.material.opacity = d * 0.5;
                parts.halo.visible = d > 0.02;
            };
            break;
        }
        case 'dabpen': {
            // battery, a glass cartridge of oil that stays level as the pen turns, a mouthpiece
            main.add(mesh(zCyl(0.0052, 0.0052, 0.078, 14, false, -0.032), mat(0x1b1c1f, { metal: 0.7, rough: 0.28 })));
            main.add(mesh(zCyl(0.0054, 0.0054, 0.006, 14, false, 0.01), metal(0xc9ced2, 0.22)));
            main.add(mesh(zCyl(0.0046, 0.0046, 0.03, 14, true, 0.028), glassMat(0xf2f6f7, 0.2)));
            main.add(mesh(zCyl(0.0009, 0.0009, 0.03, 6, false, 0.028), metal(0xb0b6ba, 0.3)));
            const oil = liquid([[0, 0], [0.0038, 0], [0.0038, 0.028], [0, 0.028]], 0xd89a1e, { fill: 0.62, xf: ROT_TO_Z.clone().setPosition(0, 0, 0.014), seg: 12, top: 0xf2c04a });
            main.add(oil.mesh);
            main.add(mesh(zCyl(0.003, 0.0048, 0.016, 12, false, 0.051), mat(0x121315, { rough: 0.35 })));
            parts.led = mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.0012, 10), new THREE.MeshBasicMaterial({ color: 0x0a2a08 }), 0, 0.0053, -0.012);
            main.add(parts.led);
            main.add(pinch(0, -0.001, -0.006, { scale: 0.82 }));
            animate = (C, st, dt, env, t) => {
                const d = C.draw || 0;
                parts.led.material.color.setRGB(0.04 + d * 0.3, 0.16 + d * 1.2, 0.03 + d * 0.2);
                oil.update(dt, env.up, t, 0, d);
            };
            break;
        }
        case 'bong': {
            // A beaker bong (the origin is the middle of the mouthpiece): glass you can see the water and the smoke
            // through, a downstem into the water, a bowl that glows and lifts out to clear it
            const body = new THREE.Group();
            body.scale.setScalar(0.86);
            main.add(body);
            const g = glassMat(0xcfeee8, 0.2);
            body.add(mesh(lathe([[0, -0.3], [0.046, -0.3], [0.05, -0.294], [0.05, -0.285], [0.022, -0.197], [0.021, -0.19], [0.021, -0.012], [0.0235, -0.006], [0.0255, 0]], 28), g));
            body.add(mesh(new THREE.TorusGeometry(0.0252, 0.0026, 8, 28).rotateX(Math.PI / 2), glassMat(0xcfeee8, 0.45)));
            body.add(mesh(new THREE.TorusGeometry(0.0485, 0.0024, 8, 28).rotateX(Math.PI / 2), glassMat(0xcfeee8, 0.45), 0, -0.2985, 0));
            body.add(mesh(new THREE.TorusGeometry(0.0215, 0.002, 6, 24).rotateX(Math.PI / 2), mat(def.color, { rough: 0.3 }), 0, -0.1, 0));
            const water = liquid([[0, -0.2975], [0.0445, -0.2975], [0.0482, -0.292], [0.0482, -0.285], [0.0205, -0.197], [0, -0.197]], 0x9fd8ea, { fill: 0.5, opacity: 0.8, top: 0xd6f1f8, seg: 28 });
            body.add(water.mesh);
            const smoke = liquid([[0, -0.296], [0.043, -0.296], [0.047, -0.291], [0.047, -0.285], [0.0195, -0.197], [0.0192, -0.014], [0, -0.014]], 0xf1f3f2, { fill: 0, opacity: 0.6, top: 0xffffff, rough: 1, seg: 24 });
            smoke.mesh.renderOrder = 2;
            body.add(smoke.mesh);
            for (const m of body.children) if (m.material === g || (m.geometry && m.geometry.type === 'TorusGeometry')) m.renderOrder = 3;
            // the downstem: from the joint on the far side down into the water
            const top = new THREE.Vector3(0, -0.176, -0.076), bottom = new THREE.Vector3(0, -0.283, -0.006);
            const stem = tubeBetween(bottom, top, 0.0052, glassMat(0xdff3f0, 0.3), 10, true);
            stem.renderOrder = 3;
            body.add(stem);
            const joint = mesh(new THREE.TorusGeometry(0.0075, 0.0022, 6, 14), glassMat(0xcfeee8, 0.5));
            joint.position.lerpVectors(top, bottom, 0.3);
            joint.quaternion.copy(stem.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
            joint.renderOrder = 3;
            body.add(joint);
            // the bowl (the slide)
            parts.slide = new THREE.Group();
            parts.slide.position.copy(top);
            parts.slide.quaternion.copy(stem.quaternion);
            const bowl = mesh(lathe([[0.004, -0.012], [0.0048, 0], [0.013, 0.014], [0.0145, 0.02]], 16), glassMat(0xdff3f0, 0.4));
            bowl.renderOrder = 3;
            parts.slide.add(bowl);
            parts.slide.add(mesh(new THREE.TorusGeometry(0.0145, 0.0014, 6, 18).rotateX(Math.PI / 2), glassMat(0xdff3f0, 0.6), 0, 0.02, 0));
            parts.slide.add(mesh(new THREE.SphereGeometry(0.0115, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1), mat(def.method === 'bong' && def.trip ? 0x2f4a2a : 0x4a6b2c, { rough: 1 }), 0, 0.0125, 0));
            parts.coal = mesh(new THREE.SphereGeometry(0.0085, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1), glow(0xff5a14, 0), 0, 0.0142, 0);
            parts.slide.add(parts.coal);
            parts.bowlTop = new THREE.Object3D();
            parts.bowlTop.position.y = 0.022;
            parts.slide.add(parts.bowlTop);
            body.add(parts.slide);
            parts.mouth = new THREE.Object3D();
            main.add(parts.mouth);
            const up0 = new THREE.Vector3(0, 1, 0).applyQuaternion(stem.quaternion);
            main.add(hand(0.022, -0.14, 0.016));
            aux = buildLighter(false, 0x1565c0);
            wisps = new Wisps(group, 12);
            animate = (C, st, dt, env, t) => {
                const draw = C.bub || 0, burn = C.burn || 0;
                water.update(dt, env.up, t, draw, draw);
                smoke.fill = C.fill || 0;
                smoke.mat.opacity = 0.62 * (C.smoke || 0);
                smoke.update(dt, env.up, t, draw * 0.5, 0);
                parts.coal.material.opacity = burn * (0.75 + 0.2 * Math.sin(t * 23) + 0.05 * Math.sin(t * 61));
                parts.coal.visible = burn > 0.02;
                parts.slide.position.copy(top).addScaledVector(up0, (C.pull || 0) * 0.035);
                setFlame(aux, C.flame || 0, t, (C.draw || 0) * 1.9);
                if (burn > 0.2 && !(C.draw > 0.4)) wisps.emit(dt, 5 * burn, parts.bowlTop, 0.012, 0.3, 0.05, 1.5);
                if (C.pull > 0.5 && C.smoke > 0.3) wisps.emit(dt, 8, parts.mouth, 0.02, 0.3, 0.04, 1.2);
            };
            break;
        }
        case 'line': {
            // A pocket mirror with two lines cut on it, a card, and a rolled bill that comes in from the other hand
            main.add(mesh(slab(0.132, 0.092, 0.004, 0.009).rotateX(-Math.PI / 2), mat(0x16181b, { rough: 0.5 }), 0, -0.0022, 0));
            main.add(mesh(slab(0.124, 0.084, 0.0012, 0.007).rotateX(-Math.PI / 2), mat(0xe9eff2, { metal: 1, rough: 0.03 }), 0, 0.0004, 0));
            const powder = mat(0xfbfbf8, { rough: 1 });
            parts.lines = [-0.013, 0.013].map((z, i) => {
                const g = new THREE.CylinderGeometry(0.0027, 0.0027, 0.066, 8, 6).rotateZ(Math.PI / 2).scale(1, 0.4, 1);
                const p = g.attributes.position;
                for (let k = 0; k < p.count; k++) p.setZ(k, p.getZ(k) * (1 + 0.25 * Math.sin(p.getX(k) * 400 + i * 2)));
                g.translate(0.033, 0, 0);          // (anchored at the end the bill finishes at)
                const m = mesh(g, powder, -0.036, 0.0012, z);
                main.add(m);
                return m;
            });
            main.add(mesh(new THREE.BoxGeometry(0.05, 0.0008, 0.032), mat(0x1e4fa3, { rough: 0.35 }), 0.034, 0.0016, -0.022));
            main.children[main.children.length - 1].rotation.y = 0.35;
            main.add(hand(0.07, -0.02, 0.03));
            parts.bill = new THREE.Group();
            parts.bill.userData.useOnly = true;
            const tube = mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.072, 12, 1, true).translate(0, 0.036, 0), mat(0x86b08a, { rough: 0.9, params: { side: THREE.DoubleSide } }));
            parts.bill.add(tube);
            parts.bill.add(mesh(new THREE.CylinderGeometry(0.0053, 0.0053, 0.014, 12, 1, true).translate(0, 0.036, 0), mat(0x5d8a66, { rough: 0.9, params: { side: THREE.DoubleSide } })));
            parts.bill.add(pinch(0, 0.055, 0, { fingers: [1, 0.25, -0.15], palm: [0.15, -0.9, -0.35], side: -1, scale: 0.75 }));
            parts.bill.rotation.set(0.55, 0, 0.12);
            main.add(parts.bill);
            const L = [[0.03, -0.013], [-0.036, -0.013], [0.03, 0.013], [-0.036, 0.013]];
            animate = (C) => {
                const s1 = C.s1 || 0, s2 = C.s2 || 0, hop = C.hop || 0, b = C.bill || 0;
                parts.lines[0].scale.x = Math.max(0.001, 1 - s1);
                parts.lines[1].scale.x = Math.max(0.001, 1 - s2);
                let x = L[0][0] + (L[1][0] - L[0][0]) * s1, z = L[0][1];
                x += (L[2][0] - x) * hop; z += (L[2][1] - z) * hop;
                x += (L[3][0] - L[2][0]) * s2;
                const y = 0.003 + Math.sin(hop * Math.PI) * 0.012;
                parts.bill.visible = b > 0.01;
                parts.bill.position.set(x + (1 - b) * -0.2, y + (1 - b) * -0.05, z + (1 - b) * 0.14);
            };
            break;
        }
        case 'key': {
            // A house key with a bump on the end of it
            const sh = new THREE.Shape();
            sh.absarc(0, 0, 0.0115, 0.32, Math.PI * 2 - 0.32, false);
            for (const [x, y] of [[0.011, -0.0034], [0.02, -0.0034], [0.022, -0.0014], [0.026, -0.0034], [0.03, -0.001], [0.034, -0.0034], [0.04, -0.0034], [0.0425, 0], [0.04, 0.0034], [0.011, 0.0034]]) sh.lineTo(x, y);
            const hole = new THREE.Path();
            hole.absarc(-0.004, 0, 0.0035, 0, Math.PI * 2, true);
            sh.holes.push(hole);
            const kg = new THREE.ExtrudeGeometry(sh, { depth: 0.002, bevelEnabled: false, curveSegments: 10 });
            kg.translate(0, 0, -0.001);
            kg.rotateX(-Math.PI / 2);          // flat
            kg.rotateY(Math.PI / 2);           // blade away (-Z)
            main.add(mesh(kg, metal(0xc9b26a, 0.3)));
            main.add(mesh(new THREE.TorusGeometry(0.009, 0.0008, 6, 20).rotateY(Math.PI / 2), metal(0xbfc5c9, 0.3), 0, -0.006, 0.008));
            parts.powder = mesh(new THREE.SphereGeometry(0.0042, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1.5), mat(0xfbfbf8, { rough: 1 }), 0, 0.001, -0.036);
            main.add(parts.powder);
            main.add(pinch(0, 0, 0.004));
            animate = (C) => {
                const k = 1 - (C.gone || 0);
                parts.powder.visible = k > 0.02;
                parts.powder.scale.setScalar(Math.max(0.02, k));
            };
            break;
        }
        case 'stem': {
            // A straight glass stem: a rock on the screen at the far end that glows under the torch, smoke filling the tube
            const tube = mesh(zCyl(0.0048, 0.0048, 0.1, 12, true), glassMat(0xeef4f4, 0.2));
            tube.renderOrder = 3;
            main.add(tube);
            main.add(mesh(zCyl(0.00485, 0.00485, 0.016, 12, true, -0.042), mat(0x2a221c, { rough: 0.8, params: { transparent: true, opacity: 0.55, depthWrite: false } })));
            main.add(mesh(new THREE.IcosahedronGeometry(0.0041, 1), mat(0x4a3526, { rough: 0.9, metal: 0.4 }), 0, 0, -0.04));
            parts.rock = mesh(new THREE.IcosahedronGeometry(0.0034, 0), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.8, emissive: 0xff5a10, emissiveIntensity: 0 }), 0, 0, -0.046);
            main.add(parts.rock);
            parts.smoke = mesh(zCyl(0.004, 0.004, 0.09, 8, false, 0.003), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0, depthWrite: false }));
            parts.smoke.renderOrder = 2;
            main.add(parts.smoke);
            parts.tip = new THREE.Object3D();
            parts.tip.position.z = -0.051;
            main.add(parts.tip);
            main.add(pinch(0, 0, 0.012));
            aux = buildLighter(true);
            wisps = new Wisps(group, 10);
            animate = (C, st, dt, env, t) => {
                const burn = C.burn || 0;
                parts.rock.material.emissiveIntensity = burn * (1.6 + 0.5 * Math.sin(t * 31));
                parts.rock.scale.setScalar(1 - 0.35 * (C.melt || 0));
                parts.smoke.material.opacity = 0.7 * (C.fill || 0);
                parts.smoke.visible = (C.fill || 0) > 0.01;
                setFlame(aux, C.flame || 0, t);
                if (burn > 0.3 && !(C.draw > 0.5)) wisps.emit(dt, 6 * burn, parts.tip, 0.01, 0.3, 0.05, 1.3);
            };
            break;
        }
        case 'bulb': {
            // A glass pipe with a bulb: shards that melt to a puddle that rolls about as the pipe's turned, then cloud up
            const g = glassMat(0xeef4f4, 0.18);
            const stem = mesh(zCyl(0.0042, 0.0042, 0.088, 12, true, 0.006), g);
            const bulb = mesh(new THREE.SphereGeometry(0.019, 20, 14), g, 0, 0, -0.056);
            stem.renderOrder = bulb.renderOrder = 3;
            main.add(stem, bulb);
            main.add(mesh(new THREE.TorusGeometry(0.0032, 0.0009, 6, 12).rotateX(Math.PI / 2), glassMat(0xeef4f4, 0.6), 0, 0.0187, -0.056));
            const tint = new THREE.Color(def.color).lerp(WHITE, 0.55).getHex();
            parts.shards = [[-0.004, -0.0135, -0.058, 0.0052], [0.004, -0.0142, -0.053, 0.0042], [0.0005, -0.014, -0.062, 0.0036]].map(([x, y, z, s], i) => {
                const m = mesh(new THREE.OctahedronGeometry(s), mat(tint, { rough: 0.15, params: { transparent: true, opacity: 0.9 } }), x, y, z);
                m.rotation.set(i * 1.3, i * 0.7, i * 2.1);
                m.scale.set(1, 0.7, 1.3);
                main.add(m);
                return m;
            });
            const R = 0.0176, pool = [];
            for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + Math.PI * i / 10; pool.push([Math.max(0, Math.cos(a) * R), Math.sin(a) * R]); }
            const melt = liquid(pool, new THREE.Color(def.color).lerp(WHITE, 0.3).getHex(), { fill: 0, opacity: 0.85, seg: 16 });
            melt.mesh.position.z = -0.056;
            main.add(melt.mesh);
            parts.vapor = mesh(new THREE.SphereGeometry(0.0168, 14, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0, depthWrite: false }), 0, 0, -0.056);
            parts.vapor.renderOrder = 2;
            main.add(parts.vapor);
            parts.inStem = mesh(zCyl(0.0034, 0.0034, 0.08, 8, false, 0.008), parts.vapor.material);
            parts.inStem.renderOrder = 2;
            main.add(parts.inStem);
            parts.hole = new THREE.Object3D();
            parts.hole.position.set(0, 0.02, -0.056);
            main.add(parts.hole);
            main.add(pinch(0, 0, 0.018));
            aux = buildLighter(true);
            wisps = new Wisps(group, 10);
            animate = (C, st, dt, env, t) => {
                // (melted, it stays liquid a while and then sets again)
                st.melt = C.use ? C.melt || 0 : Math.max(0, st.melt - dt / 7);
                const k = st.melt, fill = C.fill || 0;
                for (const s of parts.shards) { s.visible = k < 0.98; s.scale.set(1 - k, 0.7 * (1 - k), 1.3 * (1 - k)); }
                melt.fill = 0.16 * k * (1 - 0.5 * fill);
                melt.update(dt, env.up, t, 0, (C.flame || 0) * k);
                parts.vapor.material.opacity = 0.55 * fill;
                parts.vapor.visible = parts.inStem.visible = fill > 0.01;
                parts.vapor.rotation.y = t * 2;
                setFlame(aux, C.flame || 0, t);
                if (fill > 0.4 && !(C.draw > 0.4)) wisps.emit(dt, 5 * fill, parts.hole, 0.011, 0.3, 0.05, 1.4);
            };
            break;
        }
        case 'foil': {
            // A strip of foil with a fold down the middle: the bead runs down it over the flame, leaving its track; a
            // straw from the mouth follows it
            const fg = new THREE.PlaneGeometry(0.052, 0.15, 8, 18).rotateX(-Math.PI / 2);
            const p = fg.attributes.position;
            for (let i = 0; i < p.count; i++) {
                const x = p.getX(i), z = p.getZ(i);
                p.setY(i, Math.abs(x) * 0.28 + 0.0012 * Math.sin(x * 900 + z * 300) + 0.0009 * Math.sin(z * 700 - x * 500));
            }
            fg.computeVertexNormals();
            main.add(mesh(fg, mat(0xdde3e6, { metal: 1, rough: 0.3, params: { side: THREE.DoubleSide } })));
            parts.trail = mesh(new THREE.PlaneGeometry(0.0045, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), mat(0x2a1a12, { rough: 0.6 }), 0, 0.0016, -0.05);
            main.add(parts.trail);
            parts.bead = mesh(new THREE.SphereGeometry(0.0042, 10, 8).scale(1, 0.6, 1.2), mat(0x3a2418, { rough: 0.2 }), 0, 0.0028, -0.05);
            main.add(parts.bead);
            main.add(hand(0.022, -0.016, 0.07));
            parts.straw = new THREE.Group();
            parts.straw.userData.useOnly = true;
            parts.straw.add(mesh(zCyl(0.0034, 0.0034, 0.16, 10, true, -0.08), mat(0xf4f4f0, { rough: 0.6, params: { side: THREE.DoubleSide } })));
            parts.straw.add(mesh(zCyl(0.0035, 0.0035, 0.02, 10, true, -0.12), mat(0xd0392b, { rough: 0.6, params: { side: THREE.DoubleSide } })));
            group.add(parts.straw);
            aux = buildLighter(false, 0xf9a825);
            wisps = new Wisps(group, 12);
            const Z0 = -0.05, Z1 = 0.045;
            begin = () => { parts.run = 0; };
            reset = begin;
            parts.run = 0;
            animate = (C, st, dt, env, t) => {
                if (C.use) parts.run = C.run || 0;
                const z = Z0 + (Z1 - Z0) * parts.run;
                parts.bead.position.z = z;
                parts.bead.scale.set(1 - 0.4 * parts.run, 0.6 * (1 - 0.4 * parts.run), 1.2);
                parts.trail.scale.z = Math.max(0.0005, z - Z0);
                // the straw: out of the mouth, its far end just over the bead
                const s = C.straw || 0;
                parts.straw.visible = s > 0.01;
                if (parts.straw.visible) {
                    group.worldToLocal(parts.bead.getWorldPosition(_pa));
                    _pa.y += 0.012;
                    parts.straw.position.set(0.008, -0.085 - (1 - s) * 0.12, -0.05 + (1 - s) * 0.08);
                    _pb.subVectors(_pa, parts.straw.position);
                    const d = _pb.length();
                    parts.straw.quaternion.setFromUnitVectors(_zNeg, _pb.divideScalar(d));
                    parts.straw.position.addScaledVector(_pb, Math.max(0, d - 0.16) * s);      // (slid out far enough to reach)
                }
                setFlame(aux, C.flame || 0, t);
                if ((C.burn || 0) > 0.3) wisps.emit(dt, C.draw > 0.5 ? 3 : 8, parts.bead, 0.01, 0.32, 0.05, 1.2);
            };
            // the lighter keeps under the bead
            steer = (C, m, a) => {
                const f = C.follow || 0;
                if (f <= 0) return;
                _pa.set(0, 0.003, Z0 + (Z1 - Z0) * (C.run || 0)).applyEuler(_fe.set(m[3], m[4], m[5]));
                a[0] += (m[0] + _pa.x + 0.004 - a[0]) * f;
                a[1] += (m[1] + _pa.y - 0.078 - a[1]) * f;
                a[2] += (m[2] + _pa.z - a[2]) * f;
            };
            break;
        }
        case 'syringe': {
            // (needle away, -Z) a barrel you can see the shot in, a plunger that goes down, a flash of blood when it's in
            const barrel = mesh(zCyl(0.0064, 0.0064, 0.06, 14, true), glassMat(0xf2f6f8, 0.22));
            barrel.renderOrder = 3;
            main.add(barrel);
            const L = 0.05;
            parts.liquid = mesh(zCyl(0.0056, 0.0056, L, 12, false, L / 2), mat(0x6b4526, { rough: 0.25, params: { transparent: true, opacity: 0.92 } }), 0, 0, -0.029);
            main.add(parts.liquid);
            parts.blood = mesh(zCyl(0.0057, 0.0057, 0.012, 10, false, 0.006), new THREE.MeshStandardMaterial({ color: 0xa30d0d, roughness: 0.3, transparent: true, opacity: 0 }), 0, 0, -0.0292);
            main.add(parts.blood);
            main.add(mesh(zCyl(0.0034, 0.0012, 0.008, 10, false, -0.034), mat(0xef8a17, { rough: 0.4 })));
            main.add(mesh(zCyl(0.00055, 0.00055, 0.03, 6, false, -0.052), metal(0xd5dbde, 0.2)));
            main.add(mesh(new THREE.BoxGeometry(0.03, 0.011, 0.002), mat(0xe8eef0, { rough: 0.4, params: { transparent: true, opacity: 0.8 } }), 0, 0, 0.03));
            parts.plunger = new THREE.Group();
            parts.plunger.add(mesh(zCyl(0.0057, 0.0057, 0.006, 12, false, 0.003), mat(0x17181a, { rough: 0.6 })));
            parts.plunger.add(mesh(zCyl(0.0022, 0.0022, 0.06, 8, false, 0.036), mat(0xe8eef0, { rough: 0.45 })));
            parts.plunger.add(mesh(zCyl(0.0085, 0.0085, 0.002, 14, false, 0.066), mat(0xe8eef0, { rough: 0.45 })));
            main.add(parts.plunger);
            main.add(pinch(0, 0, 0.012));
            // the other forearm, palm up, a belt pulled tight above the elbow; the aux origin is where the needle goes in
            aux = new THREE.Group();
            const arm = buildArm({ side: -1 });
            arm.setPose(HAND_POSES.fist);
            orient(arm.root, [0, 0, -1], [0, 1, 0]);
            arm.root.position.set(0, -0.03, -0.13);
            arm.root.userData.hand = true;
            aux.add(arm.root);
            aux.add(mesh(new THREE.TorusGeometry(0.037, 0.0055, 6, 22).scale(1, 1, 2), mat(0x4a2f1d, { rough: 0.7 }), 0, -0.03, 0.06));
            parts.push = 0;
            begin = () => { parts.push = 0; };
            reset = begin;
            animate = (C) => {
                if (C.use) parts.push = (C.push || 0) - 0.1 * (C.back || 0);
                const k = 1 - Math.max(0, parts.push);
                parts.liquid.scale.z = Math.max(0.001, k);
                parts.liquid.visible = k > 0.01;
                parts.plunger.position.z = -0.029 + L * (1 - parts.push);
                parts.blood.material.opacity = 0.85 * (C.flash || 0);
                parts.blood.visible = (C.flash || 0) > 0.01;
            };
            break;
        }
        case 'tab': {
            // a blotter square between finger and thumb
            parts.tab = new THREE.Group();
            parts.tab.add(mesh(new THREE.BoxGeometry(0.011, 0.011, 0.0006), mat(0xfaf6ea, { rough: 0.9 })));
            parts.tab.add(mesh(new THREE.BoxGeometry(0.0085, 0.0085, 0.0007), mat(def.color, { rough: 0.8 })));
            parts.tab.add(mesh(new THREE.CircleGeometry(0.0026, 12), mat(0xffe14d, { rough: 0.8 }), 0, 0, 0.0005));
            parts.tab.position.set(0, 0.006, 0);
            parts.tab.scale.setScalar(1.8);      // (a real one is barely a centimetre: this one can be seen)
            main.add(parts.tab);
            main.add(pinch(0, 0, 0, { fingers: [-0.35, 0.8, -0.45], palm: [0, 0.1, 1] }));
            animate = (C) => { parts.tab.visible = (C.gone || 0) < 0.5; };
            break;
        }
        case 'mushrooms': {
            // two dried mushrooms: wrinkled golden caps, pale stems bruised blue
            parts.shrooms = [[-0.006, 0.0, -0.35, 1], [0.007, -0.004, 0.3, 0.85]].map(([x, z, lean, s]) => {
                const g = new THREE.Group();
                g.add(mesh(lathe([[0.0016, -0.03], [0.0021, -0.02], [0.0017, -0.006], [0.0022, 0.002]], 8), mat(0xe2dccb, { rough: 0.9 })));
                g.add(mesh(lathe([[0.0019, -0.03], [0.0023, -0.026]], 8), mat(0x5b7d99, { rough: 0.9 })));
                const cap = lathe([[0, 0.012], [0.004, 0.0105], [0.0085, 0.006], [0.0105, 0.001], [0.0095, -0.0005], [0.002, 0.002]], 12);
                const p = cap.attributes.position;
                for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 0.0008 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 5));
                cap.computeVertexNormals();
                g.add(mesh(cap, mat(0xb07f3c, { rough: 0.85 })));
                g.add(mesh(new THREE.SphereGeometry(0.004, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x7c5223, { rough: 0.85 }), 0, 0.0095, 0));
                g.scale.setScalar(s * 1.25);
                g.position.set(x, 0.03, z);
                g.rotation.z = lean;
                main.add(g);
                return g;
            });
            main.add(pinch(0, 0, 0, { fingers: [-0.35, 0.8, -0.45], palm: [0, 0.1, 1] }));
            animate = (C) => {
                const n = C.gone || 0;
                parts.shrooms[0].visible = n < 0.5;
                parts.shrooms[1].visible = n < 1.5;
            };
            break;
        }
        case 'cup': {
            // Double styrofoam cup of purple drank (the origin is where it's held)
            const cup = new THREE.Group();
            cup.position.y = -0.055;
            const foam = mat(0xf6f5f1, { rough: 1, params: { side: THREE.DoubleSide } });
            cup.add(mesh(lathe([[0, 0.002], [0.0268, 0.002], [0.027, 0], [0.0385, 0.115], [0.0372, 0.115]], 24), foam));
            cup.add(mesh(new THREE.TorusGeometry(0.0386, 0.0016, 6, 28).rotateX(Math.PI / 2), mat(0xf6f5f1, { rough: 1 }), 0, 0.115, 0));
            cup.add(mesh(new THREE.TorusGeometry(0.0384, 0.0013, 6, 28).rotateX(Math.PI / 2), mat(0xe9e7e1, { rough: 1 }), 0, 0.103, 0));
            const drank = liquid([[0, 0.004], [0.0262, 0.004], [0.0366, 0.112], [0, 0.112]], def.color, { fill: 0.7, top: 0xb04fd0, seg: 24 });
            cup.add(drank.mesh);
            main.add(cup);
            main.add(hand(0.012, -0.01, 0.045, 1, WIDE));
            animate = (C, st, dt, env, t) => {
                drank.fill = 0.12 + 0.62 * Math.max(0, st.level - (C.level || 0) / (def.doses || 4));
                drank.update(dt, env.up, t);
            };
            break;
        }
        case 'food': {
            const sh = def.shape, c = def.color;
            if (sh === 'pizzabox') {
                // a thin frozen-pizza box, frost on it
                main.add(mesh(new THREE.BoxGeometry(0.2, 0.022, 0.2), mat(c), 0, 0.011, 0));
                main.add(mesh(new THREE.BoxGeometry(0.2, 0.0225, 0.05), mat(0xffffff), 0, 0.011, -0.075));
                main.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.0005, 18), mat(0xf2c14e), 0.02, 0.0228, 0.03));
            } else if (sh === 'burrito') {
                main.add(mesh(new THREE.CapsuleGeometry(0.027, 0.1, 6, 14).rotateZ(Math.PI / 2), mat(0xd7d9db, { metal: 0.3, rough: 0.4 }), 0, 0.028, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.0278, 0.0278, 0.05, 14, 1, true).rotateZ(Math.PI / 2), mat(c), 0, 0.028, 0));
            } else if (sh === 'bag') {
                main.add(mesh(new THREE.BoxGeometry(0.15, 0.2, 0.05), mat(c), 0, 0.1, 0));
                main.add(mesh(new THREE.BoxGeometry(0.152, 0.03, 0.052), mat(0xffffff), 0, 0.19, 0));
            } else if (sh === 'pint') {
                main.add(mesh(lathe([[0, 0], [0.038, 0], [0.045, 0.1], [0, 0.1]], 20), mat(0xf4efe6), 0, 0, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.0443, 0.0422, 0.03, 20, 1, true), mat(c), 0, 0.055, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.012, 20), mat(0x4a2c1a), 0, 0.104, 0));
            } else if (sh === 'slice') {
                const tri = new THREE.Shape(); tri.moveTo(-0.045, 0); tri.lineTo(0.045, 0); tri.lineTo(0, 0.1); tri.closePath();
                const g2 = new THREE.ExtrudeGeometry(tri, { depth: 0.008, bevelEnabled: false }); g2.rotateX(-Math.PI / 2);
                main.add(mesh(g2, mat(0xf6d27a), 0, 0.004, 0.03));
                main.add(mesh(new THREE.BoxGeometry(0.094, 0.014, 0.014), mat(0xb9772b), 0, 0.008, 0.03));
                for (const [x, z] of [[-0.012, -0.01], [0.014, -0.02], [0.0, -0.045]]) main.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.003, 10), mat(0xc0392b), x, 0.014, z + 0.03));
            } else if (sh === 'burger') {
                main.add(mesh(new THREE.SphereGeometry(0.045, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xd9963a), 0, 0.03, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.006, 16), mat(0x4caf50), 0, 0.026, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.016, 16), mat(0x5a3016), 0, 0.016, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.046, 0.042, 0.014, 16), mat(0xd9963a), 0, 0.002, 0));
            } else if (sh === 'fries') {
                main.add(mesh(new THREE.BoxGeometry(0.06, 0.07, 0.035), mat(0xd32f2f), 0, 0.02, 0));
                for (let i = 0; i < 7; i++) main.add(mesh(new THREE.BoxGeometry(0.007, 0.06, 0.007), mat(0xf2c94c), -0.022 + i * 0.0075, 0.065, (i % 3 - 1) * 0.008));
            } else if (sh === 'bar') {
                main.add(mesh(new THREE.BoxGeometry(0.11, 0.012, 0.03), mat(0x5d3a1a), 0, 0.01, 0));
                main.add(mesh(new THREE.BoxGeometry(0.035, 0.0125, 0.031), mat(0xf2f2f2), 0.02, 0.01, 0));
            } else if (sh === 'lolly') {
                main.add(mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.08, 6), mat(0xeeeeee), 0, 0.03, 0));
                main.add(mesh(new THREE.SphereGeometry(0.02, 14, 10), mat(c, { rough: 0.15 }), 0, 0.075, 0));
            } else if (sh === 'drinkcup') {
                // a fountain cup: paper in the drink's colour band, lid, straw
                animKey = 'straw';
                main.add(mesh(lathe([[0, -0.015], [0.032, -0.015], [0.042, 0.135], [0, 0.135]], 20), mat(0xf4f4f4)));
                main.add(mesh(new THREE.CylinderGeometry(0.0405, 0.036, 0.05, 20, 1, true), mat(c), 0, 0.06, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 20), mat(0xe0e0e0, { rough: 0.3 }), 0, 0.137, 0));
                main.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.09, 8), mat(0xe23b3b), 0.008, 0.175, 0));
            } else if (sh === 'taco') {
                // a folded shell, the filling showing along its top
                const shellG = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16, 1, true, 0, Math.PI);
                shellG.rotateX(Math.PI / 2);
                main.add(mesh(shellG, mat(c, { params: { side: THREE.DoubleSide } }), 0, 0.05, 0));
                main.add(mesh(new THREE.BoxGeometry(0.09, 0.012, 0.022), mat(0x5a3218), 0, 0.052, 0));
                main.add(mesh(new THREE.BoxGeometry(0.092, 0.008, 0.024), mat(0x6cc04a), 0, 0.06, 0));
            } else if (sh === 'cake') {
                // the custom sheet cake from the Walmart Bakery on its board, tipped towards you so you can read it: the top is
                // a canvas painted with whatever the held cake's stack says (parts.paintCake, called by game.html as it's held)
                const W = 0.19, D = 0.135, Hc = 0.045;
                const tray = new THREE.Group();
                tray.rotation.x = 0.55;
                main.add(tray);
                tray.add(mesh(new THREE.BoxGeometry(W + 0.03, 0.006, D + 0.03), mat(0xd8d8d8), 0, 0.003, 0));
                const sides = new THREE.MeshStandardMaterial({ color: 0xfbf8f1, roughness: 0.7 });   // (its own: recoloured per cake)
                tray.add(mesh(new THREE.BoxGeometry(W, Hc, D), sides, 0, 0.006 + Hc / 2, 0));
                let top = null, tex = null, cv = null;
                if (typeof document !== 'undefined') {
                    cv = document.createElement('canvas');
                    cv.width = 512; cv.height = 362;
                    tex = new THREE.CanvasTexture(cv);
                    tex.colorSpace = THREE.SRGBColorSpace;
                    tex.wrapS = THREE.RepeatWrapping;
                    tex.repeat.x = -1;   // (the viewmodel is drawn mirrored: mirrored back so the writing reads)
                    top = mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex }), 0, 0.006 + Hc + 0.0006, 0);
                    tray.add(top);
                }
                parts.paintCake = (stack) => {
                    if (!top) return;
                    const d = (stack && stack.data) || {}, key = `${d.text}|${d.icing}`;
                    if (key === top.userData.key) return;
                    top.userData.key = key;
                    paintCake(cv.getContext('2d'), cv.width, cv.height, d);
                    tex.needsUpdate = true;
                    const ic = CAKE_ICINGS.find((q) => q[0] === d.icing) || CAKE_ICINGS[0];
                    sides.color.set(ic[1]);
                };
                parts.paintCake(null);
            } else {
                [[-0.012, 0, 0xff5252], [0.01, 0.004, 0xffd740], [0, -0.008, 0x69f0ae], [0.008, -0.014, 0x40c4ff]].forEach(([x, z, col]) =>
                    main.add(mesh(new THREE.SphereGeometry(0.008, 8, 6), mat(col, { rough: 0.2, params: { transparent: true, opacity: 0.85 } }), x, 0.008, z)));
            }
            main.add(hand(0, -0.02, 0.03));
            break;
        }
        case 'can': {
            // an opened can: turned aluminium with a shoulder and a rim, the brand's wrap, the tab
            main.add(mesh(lathe([[0, -0.058], [0.024, -0.058], [0.031, -0.05], [0.031, 0.045], [0.0265, 0.058], [0.0265, 0.0605], [0.0252, 0.0605], [0.0245, 0.0575], [0, 0.0575]], 24), metal(0xd5dade, 0.28)));
            main.add(mesh(new THREE.CylinderGeometry(0.0312, 0.0312, 0.09, 24, 1, true), mat(def.color, { rough: 0.35, metal: 0.4 }), 0, -0.003, 0));
            main.add(mesh(new THREE.CylinderGeometry(0.0313, 0.0313, 0.009, 24, 1, true), mat(0xffffff, { rough: 0.35, metal: 0.3 }), 0, 0.008, 0));
            main.add(mesh(new THREE.CircleGeometry(0.0075, 12).rotateX(-Math.PI / 2).scale(1, 1, 1.4), mat(0x0c0c0d, { rough: 0.9 }), 0, 0.0578, 0.011));
            main.add(mesh(new THREE.BoxGeometry(0.009, 0.0008, 0.016), metal(0xc9ced2, 0.3), 0, 0.0585, -0.006));
            main.add(hand(0.01, -0.03, 0.04, 1, WIDE));
            break;
        }
        case 'tank': {
            // a big nitrous canister (~30 cm): a starry wrap with the flavour's band, a silver dome, valve and a nozzle towards you
            const steel = metal(0xcfd8dc, 0.25);
            main.add(mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.236, 28, 1, true), mat(0xffffff, { rough: 0.35, metal: 0.4, params: { map: galaxyWrap(def.color) } }), 0, 0.12, 0));
            main.add(mesh(lathe([[0, 0], [0.046, 0], [0.052, 0.004], [0.052, 0.238], [0.049, 0.256], [0.038, 0.276], [0.02, 0.288], [0.016, 0.29], [0.016, 0.31], [0, 0.31]], 28), steel));
            main.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 8), mat(0x1b1c1e, { rough: 0.5 }), 0, 0.314, 0));
            parts.nozzle = mesh(zCyl(0.0045, 0.008, 0.05, 10, false, 0.03), steel, 0, 0.3, 0);
            main.add(parts.nozzle);
            parts.tip = new THREE.Object3D();
            parts.tip.position.set(0, 0.3, 0.056);
            main.add(parts.tip);
            main.add(hand(0.03, 0.06, 0.06, 1, WIDER));
            wisps = new Wisps(group, 8, 0xf2f7fa);
            animate = (C, st, dt) => {
                if ((C.draw || 0) > 0.3) wisps.emit(dt, 10, parts.tip, 0.016, 0.22, -0.03, 0.7);      // (cold gas spilling off the nozzle)
            };
            break;
        }
        case 'bottle': {
            // A bottle you can see the drink in (the origin is where it's held): it stays level, slops about and goes down
            const beer = !def.walmart;
            const tint = beer ? 0x6e3a0e : bright(def.color) < 0.35 ? 0x2f5a2c : 0xe8f1f2;
            const g = mesh(lathe([[0, -0.075], [0.027, -0.075], [0.03, -0.07], [0.03, 0.03], [0.027, 0.05], [0.0135, 0.095], [0.0125, 0.105], [0.0125, 0.143], [0.0138, 0.146], [0.0138, 0.152], [0.0118, 0.155]], 24), glassMat(tint, beer ? 0.58 : 0.25));
            g.renderOrder = 3;
            main.add(g);
            const drink = liquid([[0, -0.072], [0.0275, -0.072], [0.0275, 0.03], [0.025, 0.05], [0.0115, 0.095], [0.0105, 0.105], [0.0105, 0.151], [0, 0.151]],
                beer ? 0xe2a233 : def.liquid || def.color, beer ? { foam: 0xfff3d6, foamW: 0.007, top: 0xfff0cc, seg: 24 } : { opacity: bright(def.liquid || def.color) > 0.8 ? 0.55 : 1, seg: 24 });
            main.add(drink.mesh);
            main.add(mesh(new THREE.CylinderGeometry(0.0304, 0.0304, 0.05, 24, 1, true), beer ? mat(0xffffff, { rough: 0.8, params: { map: beerLabel() } }) : mat(def.color, { rough: 0.7 }), 0, -0.015, 0));
            if (beer) main.add(mesh(new THREE.CylinderGeometry(0.0128, 0.0128, 0.022, 16, 1, true), mat(0xa31919, { rough: 0.7 }), 0, 0.122, 0));
            main.add(hand(0.009, -0.03, 0.04, 1, WIDE));
            animate = (C, st, dt, env, t) => {
                const lv = Math.max(0, st.level - (C.level || 0) / (def.doses || 6));
                drink.fill = 0.06 + 0.82 * lv;
                drink.update(dt, env.up, t, 0, beer ? 0.5 + (C.level ? 0.5 : 0) : 0);
            };
            break;
        }
        case 'shot': {
            // A shot glass in one hand; the bottle comes up in the other to pour the next one (the origin is the glass's middle)
            const clear = bright(def.liquid || 0xc07a28) > 0.8;
            const lc = def.liquid || 0xc07a28, lo = { opacity: clear ? 0.5 : 0.94, seg: 20 };
            const glass = mesh(lathe([[0, -0.03], [0.0185, -0.03], [0.0195, -0.027], [0.0235, 0.03], [0.0222, 0.03], [0.0178, -0.02], [0, -0.02]], 20), glassMat(0xeaf3f4, 0.2));
            glass.renderOrder = 3;
            main.add(glass);
            const shot = liquid([[0, -0.0195], [0.0174, -0.0195], [0.0216, 0.029], [0, 0.029]], lc, Object.assign({ fill: 0.86 }, lo));
            main.add(shot.mesh);
            main.add(hand(0, -0.04, 0.03));
            aux = new THREE.Group();
            const bg = mesh(lathe([[0, -0.1], [0.033, -0.1], [0.036, -0.095], [0.036, 0.04], [0.03, 0.06], [0.013, 0.085], [0.012, 0.13], [0.014, 0.133], [0.014, 0.14], [0.0118, 0.14]], 24), glassMat(0xeaf3f4, 0.2));
            bg.renderOrder = 3;
            aux.add(bg);
            const store = liquid([[0, -0.097], [0.0335, -0.097], [0.0335, 0.04], [0.0275, 0.06], [0.0108, 0.085], [0.0098, 0.139], [0, 0.139]], lc, Object.assign({ fill: 0.6 }, lo));
            aux.add(store.mesh);
            aux.add(mesh(new THREE.CylinderGeometry(0.0364, 0.0364, 0.07, 24, 1, true), mat(def.color, { rough: 0.7 }), 0, -0.035, 0));
            aux.add(mesh(new THREE.CylinderGeometry(0.0366, 0.0366, 0.012, 24, 1, true), mat(0x17181a, { rough: 0.6 }), 0, -0.02, 0));
            aux.add(grip(0, -0.03, 0, 0.036, { fingers: [-0.79, 0, -0.6], palm: [-0.28, -0.1, -1], side: -1 }));
            parts.lip = new THREE.Object3D();
            parts.lip.position.set(0, 0.14, 0);
            aux.add(parts.lip);
            parts.stream = mesh(new THREE.CylinderGeometry(0.0017, 0.0024, 1, 8).translate(0, -0.5, 0), mat(lc, { rough: 0.1, params: { transparent: true, opacity: clear ? 0.6 : 0.9 } }));
            parts.stream.userData.useOnly = true;
            parts.stream.visible = false;
            group.add(parts.stream);
            animate = (C, st, dt, env, t) => {
                const pour = C.pour || 0;
                shot.fill = 0.86 * (C.use ? (C.glass ?? 1) : 1);
                shot.update(dt, env.up, t, pour * 0.35);
                const lv = Math.max(0, st.level - (C.glass !== undefined && C.poured ? C.poured : 0) / (def.doses || 5));
                store.fill = 0.08 + 0.72 * lv;
                store.update(dt, env.up, t);
                parts.stream.visible = pour > 0.03;
                if (parts.stream.visible) {
                    group.worldToLocal(parts.lip.getWorldPosition(_pa));
                    group.worldToLocal(main.getWorldPosition(_pb));
                    parts.stream.position.copy(_pa);
                    parts.stream.scale.set(pour * (1 + 0.15 * Math.sin(t * 37)), Math.max(0.005, _pa.y - (_pb.y - 0.02 + 0.045 * shot.fill)), pour * (1 + 0.15 * Math.cos(t * 29)));
                }
            };
            break;
        }
        default:
            break;
    }
    if (aux) group.add(aux);
    group.traverse((o) => { if (o.isMesh || o.isSprite) { o.castShadow = false; o.frustumCulled = false; } });
    const vm = {
        group, main, aux, parts, method: def.method, animKey, doses: def.doses || 1, liquids, wisps,
        state: { lit: 0, melt: 0, level: 1, time: 0 },
        rig: null, animate, begin, steer, reset
    };
    return vm;
}

/** The thing on its own, without the hands or what only shows while it's used (lying on the ground). */
export function stripForWorld(vm) {
    const drop = [];
    vm.main.traverse((o) => { if (o.userData.hand || o.userData.useOnly || o.isSprite) drop.push(o); });
    for (const o of drop) if (o.parent) o.parent.remove(o);
    return vm.main;
}

// ================================================================================================
// Use animations
// ================================================================================================
const _se = new THREE.Euler(), _sv = new THREE.Vector3();
/** Where the item's origin goes so that its own point `lp` is at `at` when it's turned by `r`. */
function seat(r, lp, at) {
    _sv.set(lp[0], lp[1], lp[2]).applyEuler(_se.set(r[0], r[1], r[2]));
    return [at[0] - _sv.x, at[1] - _sv.y, at[2] - _sv.z];
}
/** Where the item's own point `lp` is, for an item at `p` turned by `r`. */
function spot(p, r, lp) {
    _sv.set(lp[0], lp[1], lp[2]).applyEuler(_se.set(r[0], r[1], r[2]));
    return [p[0] + _sv.x, p[1] + _sv.y, p[2] + _sv.z];
}
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** A pose track from [t, position, rotation] keys: cubic through the keys, flat where a key is held or turns back. */
function track(keys) {
    const n = keys.length, T = new Float32Array(n), V = new Float32Array(n * 6), M = new Float32Array(n * 6);
    keys.forEach(([t, p, r], i) => {
        T[i] = t;
        V.set(p, i * 6);
        V.set(r, i * 6 + 3);
    });
    for (let i = 1; i < n - 1; i++) {
        for (let c = 0; c < 6; c++) {
            const d0 = (V[i * 6 + c] - V[(i - 1) * 6 + c]) / (T[i] - T[i - 1]), d1 = (V[(i + 1) * 6 + c] - V[i * 6 + c]) / (T[i + 1] - T[i]);
            if (d0 * d1 <= 0) continue;
            const m = (d0 + d1) / 2, lim = 3 * Math.min(Math.abs(d0), Math.abs(d1));
            M[i * 6 + c] = Math.sign(m) * Math.min(Math.abs(m), lim);
        }
    }
    return { T, V, M, n };
}
function sampleTrack(tr, t, out) {
    const { T, V, M, n } = tr;
    let i = 0;
    if (t <= T[0]) i = 0;
    else if (t >= T[n - 1]) i = n - 2;
    else while (i < n - 2 && T[i + 1] <= t) i++;
    const h = T[i + 1] - T[i], s = Math.min(1, Math.max(0, (t - T[i]) / h)), s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    for (let c = 0; c < 6; c++) {
        out[c] = h00 * V[i * 6 + c] + h10 * h * M[i * 6 + c] + h01 * V[(i + 1) * 6 + c] + h11 * h * M[(i + 1) * 6 + c];
    }
}
/** A scalar channel from [t, value] keys, eased between them, held before the first and after the last. */
function chan(keys, t) {
    const n = keys.length;
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (keys[i + 1][0] <= t) i++;
    const s = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]);
    return keys[i][1] + (keys[i + 1][1] - keys[i][1]) * s * s * (3 - 2 * s);
}

function anim(o) {
    return {
        dur: o.dur, main: track(o.main), aux: o.aux ? track(o.aux) : null, look: o.look || null,
        ev: (o.ev || []).slice().sort((a, b) => a[0] - b[0]), ch: o.ch || {}, roll: o.roll || 0
    };
}

// Held low on the lead side; the other hand waits out of view
const HIDE = [[-0.24, -0.52, -0.3], [0, 0, 0]];
const STICK = [[0.18, -0.13, -0.32], [0.2, 0.55, 0.05]];      // (kept up out from behind the HUD's item panel)
const UPRIGHT = [[0.2, -0.175, -0.38], [0, 0, 0.08]];
const DOWN = [[0.2, -0.46, -0.3], [0.3, 0.5, 0]];              // dipped out of view (to come back with the next one)
const LIPS = [0, -0.088, -0.1];                                  // where a bottle's mouth goes (a little out, so it's seen)
const key = (t, pose, dp = null) => [t, dp ? add(pose[0], dp) : pose[0], pose[1]];
const hide = (t) => [t, HIDE[0], HIDE[1]];

const ANIMS = {};
{
    // ---- a cigarette / a joint: up to the mouth, the lighter comes to it, a drag, down, breathe out
    const M = [[0.03, -0.07, -0.22], [0.1, 0.35, 0]], AWAY = [[0.13, -0.15, -0.31], [0.22, 0.6, 0.12]];
    const tip = spot(M[0], M[1], [0, 0, -0.045]);
    const LIGHT = [seat([0, 0, 0.14], FLAME_TOP, add(tip, [0, 0.004, 0])), [0, 0, 0.14]];
    const NEAR = [add(LIGHT[0], [-0.05, -0.05, 0.02]), [0, 0, 0.4]];
    ANIMS.cigarette = anim({
        dur: 5.5,
        main: [key(0, STICK), key(0.6, M), key(3.0, M), key(3.6, AWAY), key(4.7, AWAY, [0.01, -0.01, 0]), key(5.5, STICK)],
        aux: [hide(0), hide(0.3), key(0.8, NEAR), key(1.0, LIGHT), key(1.85, LIGHT), key(2.5, HIDE)],
        ev: [[1.02, 'flick'], [1.5, 'inhale'], [2.3, 'dose'], [3.7, 'exhale']],
        ch: { flame: [[1.02, 0], [1.1, 1], [1.8, 1], [1.9, 0]], lit: [[1.25, 0], [1.65, 1]], draw: [[1.4, 0], [1.75, 1], [2.75, 1], [3.05, 0]] }
    });
    // (still lit from the last drag: no lighter)
    ANIMS.cigaretteLit = anim({
        dur: 4.0,
        main: [key(0, STICK), key(0.55, M), key(1.9, M), key(2.5, AWAY), key(3.3, AWAY, [0.01, -0.01, 0]), key(4.0, STICK)],
        ev: [[0.6, 'inhale'], [1.4, 'dose'], [2.6, 'exhale']],
        ch: { draw: [[0.5, 0], [0.85, 1], [1.7, 1], [2.0, 0]] }
    });
    ANIMS.joint = Object.assign({}, ANIMS.cigarette);
    ANIMS.jointLit = Object.assign({}, ANIMS.cigaretteLit);

    // ---- a vape / a dab pen: up, a long pull (the light comes on), down, a cloud
    const V = [[0.02, -0.068, -0.21], [0.12, 0.3, 0]];
    ANIMS.vape = anim({
        dur: 4.3,
        main: [key(0, STICK), key(0.55, V), key(2.5, V), key(3.1, AWAY), key(3.7, AWAY, [0.01, -0.01, 0]), key(4.3, STICK)],
        ev: [[0.65, 'inhale'], [1.3, 'dose'], [3.0, 'exhaleBig']],
        ch: { draw: [[0.6, 0], [0.8, 1], [2.3, 1], [2.45, 0]] }
    });
    ANIMS.dabpen = ANIMS.vape;

    // ---- a crack stem: the torch on the rock, the stem turned as it's heated, smoke filling the tube
    {
        const S = [[0.03, -0.062, -0.22], [0.06, 0.32, 0]];
        const end = spot(S[0], S[1], [0, -0.004, -0.05]);
        const T = [seat([0, 0, 0.35], TORCH_TOP, end), [0, 0, 0.35]];
        ANIMS.stem = anim({
            dur: 6.2, roll: 0.5,
            main: [key(0, STICK), key(0.7, S), key(3.8, S), key(4.5, AWAY), key(5.4, AWAY, [0.01, -0.01, 0]), key(6.2, STICK)],
            aux: [hide(0), hide(0.4), key(1.1, T), key(3.2, T), key(3.9, HIDE)],
            ev: [[1.15, 'torch'], [1.5, 'sizzle'], [1.7, 'inhale'], [3.1, 'dose'], [4.4, 'exhaleBig']],
            ch: {
                flame: [[1.13, 0], [1.2, 1], [3.15, 1], [3.25, 0]], burn: [[1.3, 0], [1.8, 1], [3.2, 1], [4.2, 0]], melt: [[1.5, 0], [3.2, 1], [5.6, 1], [6.1, 0]],
                draw: [[1.6, 0], [1.9, 1], [3.4, 1], [3.6, 0]], fill: [[1.7, 0], [2.6, 1], [3.5, 1], [4.0, 0]], roll: [[1.2, 0], [1.6, 1], [3.1, 1], [3.4, 0]]
            }
        });
    }
    // ---- a glass pipe: the torch under the bulb, rolled side to side; it melts, clouds up, then the pull
    {
        const P = [[0.04, -0.06, -0.22], [0.2, 0.8, 0]];
        const under = spot(P[0], P[1], [0, -0.022, -0.056]);
        const T = [seat([0, 0, 0.25], TORCH_TOP, under), [0, 0, 0.25]];
        ANIMS.bulb = anim({
            dur: 7.4, roll: 0.9,
            main: [key(0, STICK), key(0.7, P), key(5.0, P), key(5.7, AWAY), key(6.6, AWAY, [0.01, -0.01, 0]), key(7.4, STICK)],
            aux: [hide(0), hide(0.4), key(1.1, T), key(3.9, T), key(4.6, HIDE)],
            ev: [[1.15, 'torch'], [1.8, 'sizzle'], [3.0, 'inhale'], [4.4, 'dose'], [5.7, 'exhaleBig']],
            ch: {
                flame: [[1.13, 0], [1.2, 1], [3.85, 1], [3.95, 0]], melt: [[1.4, 0], [2.6, 1]], fill: [[2.0, 0], [3.2, 1], [4.4, 1], [5.0, 0.15], [7.0, 0]],
                draw: [[2.9, 0], [3.2, 1], [4.7, 1], [4.9, 0]], roll: [[1.3, 0], [1.7, 1], [4.3, 1], [4.8, 0]]
            }
        });
    }
    // ---- a key bump: up to the nose, gone, the head goes back
    {
        const R = [[0.16, -0.12, -0.28], [0.35, 0.5, 0]], r = [0.5, 0.18, 0];
        const N = [seat(r, [0, 0, -0.04], [0.012, -0.045, -0.19]), r];
        ANIMS.key = anim({
            dur: 3.0,
            main: [key(0, R), key(0.7, N), key(1.35, N), key(2.0, DOWN), key(3.0, R)],
            ev: [[0.9, 'snort'], [1.15, 'dose'], [1.9, 'sniff']],
            ch: { gone: [[0.9, 0], [1.15, 1], [2.1, 1], [2.25, 0]] },
            look: [[0.4, 0], [0.8, 0.2], [1.3, -0.12], [2.1, 0]]
        });
    }
    // ---- a tab: onto the tongue
    {
        const R = [[0.15, -0.115, -0.27], [0.25, 0.4, 0]], M2 = [[0.012, -0.07, -0.17], [0.5, 0.1, 0]];
        ANIMS.tab = anim({
            dur: 2.7,
            main: [key(0, R), key(0.65, M2), key(1.0, M2, [-0.006, 0.004, 0.035]), key(1.3, M2), key(1.95, DOWN), key(2.7, R)],
            ev: [[1.0, 'dose']],
            ch: { gone: [[0.96, 0], [1.04, 1], [2.0, 1], [2.1, 0]] }
        });
        // ---- mushrooms: one, chew, the other, chew
        const CHEW = [[0.11, -0.17, -0.27], [0.25, 0.45, 0]];
        ANIMS.mushrooms = anim({
            dur: 4.5,
            main: [key(0, R), key(0.65, M2), key(0.95, M2, [-0.006, 0.004, 0.035]), key(1.4, CHEW), key(2.2, M2), key(2.5, M2, [-0.006, 0.004, 0.035]), key(3.0, CHEW), key(3.7, DOWN), key(4.5, R)],
            ev: [[0.95, 'chew'], [2.5, 'dose'], [2.55, 'chew']],
            ch: { gone: [[0.9, 0], [1.0, 1], [2.45, 1], [2.55, 2], [3.75, 2], [3.85, 0]] }
        });
        // ---- food: up, a bite, down while it's chewed
        const FR = [[0.19, -0.2, -0.36], [0.2, 0, 0]], FM = [[0.01, -0.1, -0.21], [0.45, 0, 0]];
        ANIMS.food = anim({
            dur: 3.2,
            main: [key(0, FR), key(0.55, FM), key(0.8, FM, [0, 0.012, 0.035]), key(1.15, FM, [0.02, -0.02, -0.03]), key(2.3, FR, [-0.03, 0.02, 0.03]), key(3.2, FR)],
            ev: [[0.8, 'dose'], [0.85, 'chew']],
            look: [[0.3, 0], [0.7, 0.08], [1.3, 0]]
        });
        // ---- a fountain cup: the straw to the mouth
        const r = [0.3, 0, 0.05];
        const SM = [seat(r, [0.008, 0.215, 0], [0.004, -0.08, -0.12]), r];
        ANIMS.straw = anim({
            dur: 3.0,
            main: [key(0, UPRIGHT), key(0.65, SM), key(2.0, SM), key(3.0, UPRIGHT)],
            ev: [[0.75, 'sip'], [1.4, 'dose'], [2.2, 'ahh']]
        });
    }
    // ---- a bong: lit, pulled through (it bubbles and the chamber goes milky), the bowl lifted, cleared, coughed out
    {
        const R = [[0.17, -0.02, -0.5], [0.05, 0, 0.08]], r = [0.34, 0, 0];
        const M3 = [[0, -0.03, -0.26], r];
        const bowl = spot(M3[0], M3[1], [0, -0.137, -0.075]);
        const ar = [0.1, 0, -0.95];
        const LB = [seat(ar, FLAME_TOP, add(bowl, [0, 0.004, 0])), ar];
        ANIMS.bong = anim({
            dur: 8.2,
            main: [key(0, R), key(0.85, M3), key(5.0, M3), key(5.7, R, [-0.03, 0.02, 0.05]), key(7.2, R, [-0.01, 0, 0.01]), key(8.2, R)],
            aux: [hide(0), hide(0.5), key(1.3, LB), key(3.6, LB), key(4.3, HIDE)],
            ev: [[1.4, 'flick'], [1.9, 'bubble'], [4.0, 'dose'], [4.25, 'clear'], [5.6, 'exhaleBig'], [6.3, 'cough']],
            ch: {
                flame: [[1.38, 0], [1.46, 1], [3.5, 1], [3.6, 0]], burn: [[1.6, 0], [2.0, 1], [3.6, 1], [4.3, 0.3], [7.5, 0]],
                draw: [[1.8, 0], [2.1, 1], [4.9, 1], [5.05, 0]], bub: [[1.8, 0], [2.1, 1], [4.1, 1], [4.3, 0]],
                fill: [[1.9, 0], [3.9, 1]], smoke: [[1.9, 0], [2.4, 1], [4.3, 1], [4.95, 0]], pull: [[4.1, 0], [4.3, 1], [5.3, 1], [5.7, 0]]
            },
            look: [[0.5, 0], [1.0, 0.3], [4.8, 0.3], [5.5, 0]]
        });
    }
    // ---- a line off a mirror: the mirror up, the bill down each line, the head back
    {
        const R = [[0.16, -0.18, -0.4], [0.6, 0.1, 0]], UP = [[0.03, -0.12, -0.3], [0.85, 0, 0]];
        ANIMS.line = anim({
            dur: 4.5,
            main: [key(0, R), key(0.7, UP), key(3.1, UP), key(3.9, R, [-0.02, 0.01, 0.02]), key(4.5, R)],
            ev: [[1.0, 'snort'], [1.9, 'snort'], [2.45, 'dose'], [3.3, 'sniff']],
            ch: { bill: [[0.3, 0], [0.9, 1], [2.7, 1], [3.3, 0]], s1: [[1.0, 0], [1.55, 1], [4.0, 1], [4.4, 0]], hop: [[1.6, 0], [1.85, 1]], s2: [[1.9, 0], [2.45, 1], [4.0, 1], [4.4, 0]] },
            look: [[0.3, 0], [0.8, 0.5], [2.5, 0.5], [3.0, -0.1], [3.6, -0.08], [4.3, 0]]
        });
    }
    // ---- fentanyl off foil: the lighter under the bead, the straw following it down
    {
        const R = [[0.16, -0.17, -0.4], [0.6, 0.2, 0]], UP = [[0.02, -0.09, -0.22], [0.6, 0, 0]];
        const under = add(spot(UP[0], UP[1], [0, 0, -0.05]), [0.004, -0.078, 0]);
        ANIMS.foil = anim({
            dur: 6.6,
            main: [key(0, R), key(0.8, UP), key(4.9, UP), key(5.7, R, [-0.02, 0.01, 0.02]), key(6.6, R)],
            aux: [hide(0), hide(0.5), [1.2, under, [0, 0, 0]], [4.4, under, [0, 0, 0]], key(5.1, HIDE)],
            ev: [[1.25, 'flick'], [1.6, 'sizzle'], [1.7, 'inhale'], [4.3, 'dose'], [5.5, 'exhale']],
            ch: {
                flame: [[1.22, 0], [1.3, 1], [4.35, 1], [4.45, 0]], run: [[1.6, 0], [4.3, 1]], burn: [[1.5, 0], [1.8, 1], [4.4, 1], [4.8, 0]],
                straw: [[0.5, 0], [1.1, 1], [4.6, 1], [5.2, 0]], draw: [[1.6, 0], [1.9, 1], [4.5, 1], [4.7, 0]], follow: [[1.0, 0], [1.25, 1], [4.4, 1], [4.7, 0]]
            },
            look: [[0.4, 0], [1.0, 0.45], [4.6, 0.45], [5.3, 0]]
        });
    }
    // ---- a shot of heroin: the arm out, the needle in, a flash of blood, the plunger down
    {
        const R = [[0.2, -0.15, -0.35], [0.15, 0.5, 0]];
        const site = [-0.01, -0.13, -0.33], r = [-0.62, 0.85, 0];
        const IN = [seat(r, [0, 0, -0.061], site), r];
        const NEAR = [seat(r, [0, 0, -0.105], site), r];
        const ARM = [site, [0.22, -0.5, 0]], ARM0 = [[-0.2, -0.52, -0.16], [0.22, -0.5, 0]];
        ANIMS.syringe = anim({
            dur: 6.4,
            main: [key(0, R), key(1.1, NEAR), key(1.7, IN), key(4.3, IN), key(4.9, NEAR), key(6.4, R)],
            aux: [key(0, ARM0), key(0.9, ARM), key(5.2, ARM), key(6.2, ARM0)],
            ev: [[1.7, 'pierce'], [2.5, 'push'], [3.9, 'dose'], [5.0, 'sigh']],
            ch: { back: [[1.85, 0], [2.2, 1], [2.5, 0]], flash: [[1.9, 0], [2.2, 1], [2.7, 1], [3.3, 0]], push: [[2.5, 0], [3.9, 1]] },
            look: [[0.5, 0], [1.1, 0.45], [4.5, 0.45], [5.4, 0.1], [6.0, 0]]
        });
    }
    // ---- drinks. Tipped towards you, the mouth of it at your lips
    const drink = (lip, tilts, at = LIPS) => tilts.map((a) => [seat([a, 0, 0], lip, at), [a, 0, 0]]);
    {
        // lean: two slow sips
        const [A, B, C] = drink([0, 0.06, 0.036], [0.85, 1.2, 1.4]);
        const LOW = [[0.05, -0.17, -0.27], [0.25, 0, 0.05]];
        ANIMS.cup = anim({
            dur: 4.9,
            main: [key(0, UPRIGHT), key(0.8, A), key(1.15, B), key(2.0, C), key(2.55, LOW), key(3.1, B), key(3.75, C), key(4.35, UPRIGHT, [-0.02, 0.01, 0.02]), key(4.9, UPRIGHT)],
            ev: [[1.1, 'sip'], [1.9, 'dose'], [3.1, 'sip'], [4.2, 'ahh']],
            ch: { level: [[1.1, 0], [2.0, 0.5], [3.1, 0.5], [3.75, 1]] },
            look: [[0.8, 0], [1.2, -0.12], [2.0, -0.16], [2.5, 0], [3.1, -0.14], [3.8, -0.16], [4.3, 0]]
        });
    }
    {
        // a bottle: tipped right back, it runs to the neck and goes down in gulps
        const [A, B, C] = drink([0, 0.155, 0.011], [1.4, 1.72, 1.98]);
        const LOW = [[0.07, -0.19, -0.29], [0.3, 0, 0.06]];
        const o = {
            dur: 3.7,
            main: [key(0, UPRIGHT), key(0.7, A), key(1.05, B), key(2.2, C), key(2.85, LOW), key(3.7, UPRIGHT)],
            ev: [[1.0, 'sip'], [1.45, 'swallow'], [1.8, 'dose'], [2.1, 'swallow'], [2.85, 'ahh']],
            ch: { level: [[1.0, 0], [2.2, 1]] },
            look: [[0.6, 0], [1.1, -0.16], [2.2, -0.3], [2.9, 0]]
        };
        ANIMS.bottle = anim(o);
        const [D, E, F] = drink([0, 0.06, 0.02], [1.3, 1.6, 1.85]);
        ANIMS.can = anim(Object.assign({}, o, { main: [key(0, UPRIGHT), key(0.7, D), key(1.05, E), key(2.2, F), key(2.85, LOW), key(3.7, UPRIGHT)] }));
    }
    {
        // a shot: knocked back, then the bottle comes up and pours the next one
        const R = [[0.2, -0.15, -0.34], [0, 0, 0.05]];
        const [A, B] = drink([0, 0.03, 0.021], [0.6, 2.0], [0, -0.085, -0.105]);
        const SLAM = [[0.1, -0.19, -0.33], [0.05, 0, 0]], POUR = [[0.07, -0.15, -0.36], [0, 0, 0]];
        const pr = [0, 0, -1.9];
        const over = add(POUR[0], [0, 0.085, 0]);
        const P = [seat(pr, [0, 0.14, 0], over), pr], P0 = [add(seat([0, 0, -0.5], [0, 0.14, 0], over), [-0.05, 0.04, 0]), [0, 0, -0.5]];
        const main = [key(0, R), key(0.4, A), key(0.68, B), key(1.05, B), key(1.5, SLAM)];
        const look = [[0.3, 0], [0.7, -0.3], [1.1, -0.3], [1.5, 0]];
        ANIMS.shot = anim({
            dur: 4.7,
            main: [...main, key(2.0, POUR), key(3.8, POUR), key(4.7, R)],
            aux: [hide(0), hide(1.4), key(2.15, P0), key(2.6, P), key(3.35, P), key(3.65, P0), key(4.4, HIDE)],
            ev: [[0.75, 'dose'], [0.8, 'gulp'], [1.45, 'ahh'], [2.6, 'pour']],
            ch: { glass: [[0.62, 1], [0.95, 0], [2.65, 0], [3.35, 1]], pour: [[2.58, 0], [2.68, 1], [3.3, 1], [3.4, 0]], poured: [[2.6, 0], [3.35, 1]] },
            look
        });
        // (the last one in the bottle: nothing to pour)
        ANIMS.shotLast = anim({
            dur: 2.2,
            main: [...main, key(2.2, R)],
            ev: [[0.75, 'dose'], [0.8, 'gulp'], [1.45, 'ahh']],
            ch: { glass: [[0.62, 1], [0.95, 0]] },
            look
        });
    }
    {
        // the canister: lifted until the nozzle's at the mouth, one long breath of it
        const R = [[0.17, -0.36, -0.42], [0.05, 0, 0.05]], r = [0.18, 0, 0];
        const U = [seat(r, [0, 0.3, 0.056], [0, -0.075, -0.2]), r];
        ANIMS.tank = anim({
            dur: 3.2,
            main: [key(0, R), key(0.7, U), key(2.0, U), key(2.65, R, [-0.02, 0.02, 0.03]), key(3.2, R)],
            ev: [[0.75, 'inhale'], [1.5, 'dose'], [2.2, 'exhale']],
            ch: { draw: [[0.7, 0], [0.9, 1], [1.9, 1], [2.05, 0]] }
        });
    }
}
export { ANIMS as DRUG_ANIMS };

// ================================================================================================
// Playing them
// ================================================================================================
const ENV0 = { up: new THREE.Vector3(0, 1, 0), bobX: 0, bobY: 0, yawRate: 0, pitchRate: 0 };
const IDLE_C = { use: 0 };
const _m = new Float32Array(6), _a = new Float32Array(6);
const wob = (t, s) => Math.sin(t * 1.7 + s) * 0.5 + Math.sin(t * 2.9 + s * 1.3) * 0.3 + Math.sin(t * 5.3 + s * 2.1) * 0.2;

function makeRig() {
    return { m: new Float32Array(6), mv: new Float32Array(6), a: new Float32Array(6), av: new Float32Array(6), on: false };
}
/** Moves x towards target on a spring (a touch under critical: it settles without ringing). */
function follow(x, v, target, w, dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n, z = 0.86;
    for (let s = 0; s < n; s++) {
        for (let c = 0; c < 6; c++) {
            v[c] += ((target[c] - x[c]) * w * w - v[c] * 2 * z * w) * h;
            x[c] += v[c] * h;
        }
    }
}

/** Puts the hands where `m` / `a` say (through the springs) and moves everything else from the channels. */
function drive(vm, m, a, dt, env, C, snap = false) {
    const R = vm.rig || (vm.rig = makeRig());
    if (vm.steer) vm.steer(C, m, a);
    if (!R.on || snap) {
        R.m.set(m); R.a.set(a);
        R.mv.fill(0); R.av.fill(0);
        R.on = true;
    } else {
        follow(R.m, R.mv, m, 17, dt);
        follow(R.a, R.av, a, 14, dt);
    }
    vm.main.position.set(R.m[0], R.m[1], R.m[2]);
    vm.main.rotation.set(R.m[3], R.m[4], R.m[5]);
    if (vm.aux) {
        vm.aux.position.set(R.a[0], R.a[1], R.a[2]);
        vm.aux.rotation.set(R.a[3], R.a[4], R.a[5]);
    }
    vm.group.updateWorldMatrix(true, true);
    vm.state.time += dt;
    vm.animate(C, vm.state, dt, env, vm.state.time);
    if (vm.wisps) vm.wisps.update(dt);
}

/** The pose at the start of the item's animation: how it sits in the hand. Snaps there and resets it. */
export function restPose(vm) {
    const A = ANIMS[vm.animKey];
    sampleTrack(A.main, 0, _m);
    if (A.aux) sampleTrack(A.aux, 0, _a); else { _a.set(HIDE[0]); _a.set(HIDE[1], 3); }
    vm.state.lit = 0;
    vm.state.melt = 0;
    if (vm.reset) vm.reset();
    if (vm.wisps) vm.wisps.clear();
    for (const l of vm.liquids) l.settle();
    drive(vm, _m, _a, 0, ENV0, IDLE_C, true);
}

/**
 * Held, not being used: it breathes, bobs with the walk, lags behind the mouse; what's in it slops about.
 * @param {{ up?: THREE.Vector3, bobX?: number, bobY?: number, yawRate?: number, pitchRate?: number }} [env]
 */
export function idleDrugViewmodel(vm, dt, env = ENV0) {
    const A = ANIMS[vm.animKey], t = vm.state.time;
    const e = Object.assign({}, ENV0, env);
    sampleTrack(A.main, 0, _m);
    if (A.aux) sampleTrack(A.aux, 0, _a); else { _a.set(HIDE[0]); _a.set(HIDE[1], 3); }
    const yr = Math.max(-6, Math.min(6, e.yawRate)), pr = Math.max(-6, Math.min(6, e.pitchRate));
    _m[0] += e.bobX * 1.6 + wob(t * 0.6, 0) * 0.0025 + yr * 0.004;
    _m[1] += e.bobY * 1.6 + Math.sin(t * 1.5) * 0.0028 + pr * 0.004;
    _m[3] += wob(t * 0.5, 2) * 0.02 - pr * 0.02;
    _m[4] += yr * 0.03;
    _m[5] += wob(t * 0.45, 4) * 0.018 + yr * 0.025;
    drive(vm, _m, _a, dt, e, IDLE_C);
}

/** One use of a drug: plays the animation and reports events ('dose', 'exhale', 'cough'...). */
export class DrugUse {
    constructor(vm, id) {
        this.vm = vm;
        this.id = id;
        let k = vm.animKey;
        if (ANIMS[k + 'Lit'] && vm.state.lit > 0.35) k += 'Lit';
        if (ANIMS[k + 'Last'] && vm.state.level * vm.doses < 1.5) k += 'Last';
        this.anim = ANIMS[k];
        this.t = 0;
        this.duration = this.anim.dur;
        this.done = false;
        this.look = 0;      // radians the head tips down to watch the hands (negative: back, to drink)
        this.C = { use: 1 };
        this._ev = 0;
        this._cough = -1;
        if (vm.begin) vm.begin();
    }

    /**
     * Advances by dt; returns the events that happened.
     * @param {{ up?: THREE.Vector3, yawRate?: number, pitchRate?: number }} [env]
     */
    update(dt, env = ENV0) {
        const A = this.anim, vm = this.vm, C = this.C, events = [];
        const e = env === ENV0 ? ENV0 : Object.assign({}, ENV0, env);
        this.t = Math.min(A.dur, this.t + dt);
        const t = this.t;
        while (this._ev < A.ev.length && A.ev[this._ev][0] <= t) {
            const ev = A.ev[this._ev++][1];
            events.push(ev);
            if (ev === 'cough') this._cough = 0;
        }
        for (const k in A.ch) C[k] = chan(A.ch[k], t);
        this.look = A.look ? chan(A.look, t) : 0;
        sampleTrack(A.main, t, _m);
        if (A.aux) sampleTrack(A.aux, t, _a); else { _a.set(HIDE[0]); _a.set(HIDE[1], 3); }
        // what the body adds: a hand's never quite still, a draw pulls it in, the pipe's rolled over the flame, a cough jolts it
        const draw = C.draw || 0, st = vm.state.time;
        _m[0] += wob(st, 0) * 0.0012;
        _m[1] += wob(st, 3) * 0.0012 + draw * 0.003 * Math.sin(st * 1.9);
        _m[2] += draw * 0.006;
        _m[3] += wob(st * 0.7, 5) * 0.008 - draw * 0.03;
        _m[5] += wob(st * 0.6, 7) * 0.008 + (C.roll || 0) * A.roll * Math.sin(t * 4.2);
        _a[0] += wob(st, 9) * 0.001;
        _a[1] += wob(st, 11) * 0.001;
        if (C.level && C.level < 1) _m[1] += Math.sin(t * 9) * 0.0015;      // (gulps)
        if (this._cough >= 0) {
            this._cough += dt;
            const k = Math.exp(-this._cough * 1.6) * Math.max(0, Math.sin(this._cough * 9.8));
            _m[1] -= k * 0.03; _m[2] += k * 0.02; _m[3] += k * 0.12;
        }
        _m[4] += Math.max(-6, Math.min(6, e.yawRate)) * 0.015;
        drive(vm, _m, _a, dt, e, C);
        if (t >= A.dur && !this.done) {
            this.done = true;
            // (a swig's gone from the bottle; the game sets the level from what's left in the stack)
            const lv = vm.state.level - 1 / vm.doses;
            vm.state.level = lv > 1e-3 ? lv : 1;
        }
        return events;
    }
}

/** One of each kind of model (every shader program the drugs use): built and compiled behind the loading screen. */
export const DRUG_WARM_METHODS = ['cigarette', 'vape', 'dabpen', 'bong', 'line', 'key', 'stem', 'bulb', 'foil', 'syringe', 'tab', 'mushrooms', 'cup', 'can', 'tank', 'bottle', 'shot'];
