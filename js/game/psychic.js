/**
 * js/game/psychic.js
 *
 * Psychic powers, a section of their own on the weapon wheel:
 * - Head Pop: stare at someone; the screen shakes and goes dark under an ominous hum, then their head bursts.
 *   Right click held and swept over people marks up to MARK_MAX; a click then pops them one after another in
 *   slow motion (game.html startPsyChain).
 * - Telekinesis: hold to lift someone and swing them about (into walls), let go to throw them.
 * - Lightning: a bolt out of the sky where you point.
 * - Force Push: both hands drawn back while the click is held, thrust out on letting go: a shockwave down the view
 *   that throws people, dents cars and blows their windows in (harder the longer it was held).
 * - Pyrokinesis: stare at someone and they catch fire: they run screaming and burn down to a charred body, and set
 *   alight whoever they run into.
 *
 * Here: the item definitions, the open-hand viewmodel with its glow, the lightning bolt and the
 * synthesized sounds. game.html (PSYCHIC POWERS) does the targeting, the damage and the networking.
 */

import * as THREE from 'three';
import { buildArm, orient, HAND_POSES } from './vmArms.js';
import { registerItem } from './items.js';

export const PSY_CONFIG = Object.freeze({
    STARE_RANGE: 70,
    HEAD_CHARGE: 2.2,         // seconds of staring before the head goes
    HEAD_COMMIT: 0.2,         // past this much of the charge, letting go or looking away doesn't stop it
    MARK_MAX: 6,              // people marked (right click held, swept over them) for a chain of head pops
    CHAIN_LEAD: 0.3,          // seconds (real time) of time slowing before the first of a chain goes
    CHAIN_EACH: 0.45,         // seconds (real time) locked onto each one in turn before their head goes
    TK_RANGE: 45,
    TK_HOLD: [2.5, 14],       // how far in front of you a lifted person is held (scroll to change)
    TK_FOLLOW: 22,            // how hard the held body chases the point you hold it at (1/s)
    TK_RESPONSE: 32,          // how fast its velocity takes up that chase (1/s); with TK_FOLLOW, the lag behind your aim
    TK_MAX_SPEED: 48,
    TK_THROW: 16,             // m/s added along the view when you let go
    SLAM_SPEED: 6,            // swung into a wall faster than this hurts
    SLAM_DAMAGE: 4,           // hp per m/s of the hit
    BOLT_RANGE: 400,
    BOLT_RADIUS: 4.5,
    BOLT_COOLDOWN: 0.7,
    BOLT_HEIGHT: 260,
    BOLT_WINDUP: 1.2,         // seconds of crackling and glow at the spot before it strikes
    PUSH_CHARGE: 0.9,         // seconds of holding for a full-strength push
    PUSH_RANGE: [9, 24],      // m it reaches, unheld .. fully held
    PUSH_CONE: 0.72,          // cos of the half-angle it spreads over
    PUSH_SPEED: [7, 24],      // m/s it throws people at (at the far edge .. right in front, fully held)
    PUSH_KNOCK: 10,           // m/s under which a person is only knocked down
    PUSH_COOLDOWN: 0.5,
    FIRE_RANGE: 55,
    FIRE_CHARGE: 0.85,        // seconds of staring before they go up
    BURN_TIME: 6.5,           // seconds a person burns before they drop
    BURN_OUT: 14,             // seconds a body burns on before it's only smoke
    FIRE_SPREAD: 1.3          // m: someone burning sets alight whoever they run into
});

export const PSY_POWERS = Object.freeze({
    psy_head: { name: 'Head Pop', power: 'head', color: 0xa24dff, desc: 'Stare at someone until their head bursts. Hold right click to mark several, then click' },
    psy_tk: { name: 'Telekinesis', power: 'tk', color: 0x43b6ff, desc: 'Hold to lift someone, swing them into walls, let go to throw' },
    psy_bolt: { name: 'Lightning', power: 'bolt', color: 0xfff0a0, desc: 'Call lightning down where you point' },
    psy_push: { name: 'Force Push', power: 'push', color: 0x6ff7d8, desc: 'Hold to gather, let go to blast everything in front of you away' },
    psy_fire: { name: 'Pyrokinesis', power: 'fire', color: 0xff6a1a, desc: 'Stare at someone to set them on fire' }
});
export const PSY_IDS = Object.keys(PSY_POWERS);

const hex = (c) => '#' + c.toString(16).padStart(6, '0');

function drawPsyIcon(def, g, w, h) {
    const cx = w / 2, cy = h / 2, r = h * 0.42;
    const glow = g.createRadialGradient(cx, cy, 1, cx, cy, r * 1.4);
    glow.addColorStop(0, hex(def.iconColor));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#ffffff';
    g.lineWidth = Math.max(2, h * 0.06);
    g.lineJoin = 'round';
    if (def.power === 'head') {
        // A head with the top of it flying off
        g.beginPath();
        g.arc(cx, cy + r * 0.25, r * 0.5, Math.PI * 0.05, Math.PI * 0.95);
        g.stroke();
        for (let i = 0; i < 7; i++) {
            const a = -Math.PI * (0.15 + i * 0.7 / 6);
            g.beginPath();
            g.moveTo(cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.45);
            g.lineTo(cx + Math.cos(a) * r * 0.95, cy + Math.sin(a) * r * 0.95);
            g.stroke();
        }
    } else if (def.power === 'tk') {
        // A figure floating over an open hand, waves between them
        g.beginPath();
        g.arc(cx, cy - r * 0.62, r * 0.16, 0, Math.PI * 2);
        g.fill();
        g.fillRect(cx - r * 0.06, cy - r * 0.45, r * 0.12, r * 0.4);
        for (let i = 0; i < 3; i++) {
            g.beginPath();
            g.arc(cx, cy + r * 0.2 + i * r * 0.18, r * (0.3 + i * 0.12), Math.PI * 1.15, Math.PI * 1.85);
            g.stroke();
        }
    } else if (def.power === 'push') {
        // A palm with the shockwave coming off it
        g.fillRect(cx - r * 0.75, cy - r * 0.35, r * 0.3, r * 0.7);
        for (let i = 0; i < 3; i++) {
            g.beginPath();
            g.arc(cx - r * 0.55, cy, r * (0.45 + i * 0.27), -Math.PI * 0.32, Math.PI * 0.32);
            g.stroke();
        }
    } else if (def.power === 'fire') {
        // A flame
        g.beginPath();
        g.moveTo(cx, cy - r);
        g.bezierCurveTo(cx + r * 0.25, cy - r * 0.45, cx + r * 0.75, cy - r * 0.1, cx + r * 0.55, cy + r * 0.5);
        g.bezierCurveTo(cx + r * 0.4, cy + r * 0.95, cx - r * 0.4, cy + r * 0.95, cx - r * 0.55, cy + r * 0.5);
        g.bezierCurveTo(cx - r * 0.7, cy + r * 0.05, cx - r * 0.2, cy - r * 0.2, cx - r * 0.1, cy - r * 0.55);
        g.bezierCurveTo(cx + r * 0.05, cy - r * 0.35, cx + r * 0.05, cy - r * 0.7, cx, cy - r);
        g.fill();
    } else {
        // A bolt
        g.beginPath();
        g.moveTo(cx + r * 0.2, cy - r);
        g.lineTo(cx - r * 0.35, cy + r * 0.05);
        g.lineTo(cx + r * 0.05, cy + r * 0.05);
        g.lineTo(cx - r * 0.2, cy + r);
        g.lineTo(cx + r * 0.4, cy - r * 0.15);
        g.lineTo(cx, cy - r * 0.15);
        g.closePath();
        g.fill();
    }
}

for (const id of PSY_IDS) {
    const p = PSY_POWERS[id];
    registerItem({
        id, name: p.name, kind: 'psychic', type: 'psychic', power: p.power, desc: p.desc, iconColor: p.color,
        hotbar: true, droppable: false,
        damage: 0, fireRate: 0, range: 0, spread: 0, projectileSpeed: 0, sound: null,
        drawIcon(g, w, h) { drawPsyIcon(this, g, w, h); }
    });
}

export function isPsychic(def) {
    return !!def && def.kind === 'psychic';
}

// ================================================================================================
// Viewmodel: an open hand held up in front of you, fingers spread, a glow in the palm
// ================================================================================================
let _glowTex = null;
function glowTexture() {
    if (_glowTex || typeof document === 'undefined') return _glowTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    _glowTex = new THREE.CanvasTexture(c);
    _glowTex.colorSpace = THREE.SRGBColorSpace;
    return _glowTex;
}

/** One open hand, palm away from you (`side` -1 mirrors it into a left hand), with the glow in the palm. */
function buildHand(side) {
    // Kaj's hand (vmArms.js): fingers up, palm away from you, the forearm down out of view
    const hand = new THREE.Group();
    const arm = buildArm({ side });
    orient(arm.root, [0, 1, 0.12], [0, 0, -1]);
    arm.setPose(HAND_POSES.open);
    hand.add(arm.root);
    hand.rotation.set(-0.15, 0, 0);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xa24dff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.position.set(0, 0.03, -0.05);
    glow.scale.setScalar(0.18);
    hand.add(glow);
    return { hand, glow, fingers: arm.fingers, arm };
}

export function buildPsyViewmodel() {
    const group = new THREE.Group();
    group.name = 'viewmodel_psychic';
    const right = buildHand(1);
    const left = buildHand(-1);      // only Force Push uses both hands
    left.hand.visible = false;
    group.add(right.hand, left.hand);
    // Pyrokinesis: a flame dancing over the upturned palm
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    flame.visible = false;
    right.hand.add(flame);
    group.userData = { hand: right.hand, glow: right.glow, fingers: right.fingers, arm: right.arm, left, flame, t: 0 };
    return group;
}

/**
 * Poses the hand: `power` picks the glow colour, `charge` (0..1) how hard it's working (fingers
 * curling, the glow swelling and flickering, the hand trembling), `push` a short shove forward
 * (a bolt let loose). Bob is the walk bob.
 */
export function posePsyViewmodel(vm, { dt, power, charge = 0, push = 0, bobX = 0, bobY = 0 }) {
    const u = vm.userData;
    u.t += dt;
    const t = u.t;
    const col = (PSY_POWERS[`psy_${power}`] || PSY_POWERS.psy_head).color;
    const shake = charge * 0.004;
    const flicker = 0.85 + Math.sin(t * 23) * 0.08 + Math.random() * 0.07;
    const L = u.left;
    L.hand.visible = power === 'push';
    u.flame.visible = power === 'fire';
    u.glow.material.color.setHex(col);
    L.glow.material.color.setHex(col);
    if (power === 'push') {
        // Both hands: drawn back to the chest and spread while it gathers, then thrust out together, palms first
        const out = push > 0 ? Math.sin(Math.min(1, push) * Math.PI * 0.5) : 0;      // (push runs 1 -> 0 after the blast)
        vm.position.set(bobX + (Math.random() - 0.5) * shake, -0.16 + bobY - charge * 0.02 + (Math.random() - 0.5) * shake, -0.36 + charge * 0.05 - out * 0.22);
        vm.rotation.set(0.05 - out * 0.15, 0, 0);
        for (const [h, s] of [[{ hand: u.hand, fingers: u.fingers, glow: u.glow, arm: u.arm }, 1], [L, -1]]) {
            h.hand.position.set(s * (0.16 - charge * 0.03 + out * 0.03), charge * 0.02, 0);
            h.hand.rotation.set(-0.15 - charge * 0.35 - out * 0.55, s * (-0.15 + charge * 0.25), s * (0.15 - charge * 0.1));
            for (let i = 0; i < h.fingers.length; i++) h.arm.bend(i, charge * 0.35 - out * 0.1 + Math.sin(t * 9 + i) * 0.04 * charge);
            h.glow.scale.setScalar((0.08 + charge * 0.2 + out * 0.45) * flicker);
            h.glow.material.opacity = 0.4 + charge * 0.5 + out * 0.3;
        }
        return;
    }
    u.hand.position.set(0, 0, 0);
    vm.position.set(0.17 + bobX + (Math.random() - 0.5) * shake, -0.17 + bobY + charge * 0.03 + (Math.random() - 0.5) * shake, -0.36 - charge * 0.04 - push * 0.08);
    vm.rotation.set(0.05 - push * 0.3, -0.25, 0.1);
    if (power === 'fire') {
        // Palm turned up with a flame on it; staring, the fingers close into a claw round it; then a flick open
        const snap = push > 0 ? Math.sin(Math.min(1, push) * Math.PI) : 0;
        u.hand.rotation.set(-1.25 + charge * 0.3 + snap * 0.5, Math.PI + 0.25, 0);      // (turned over: palm up, fingers ahead)
        for (let i = 0; i < u.fingers.length; i++) u.arm.bend(i, -(0.25 + charge * (0.9 + i * 0.12)) * (1 - snap) + snap * 0.3 + Math.sin(t * 11 + i * 1.7) * 0.05);
        u.flame.position.set(0, 0.07 + charge * 0.02, -0.03);
        const fs = (0.11 + charge * 0.1 + snap * 0.14) * (0.8 + Math.random() * 0.35);
        u.flame.scale.set(fs, fs * 1.6, 1);
        u.flame.material.rotation = Math.sin(t * 13) * 0.15;
        u.glow.scale.setScalar((0.12 + charge * 0.2) * flicker);
        u.glow.material.opacity = 0.45 + charge * 0.4;
        return;
    }
    u.hand.rotation.set(-0.15, 0, 0);
    for (let i = 0; i < u.fingers.length; i++) u.arm.bend(i, -charge * (0.5 + i * 0.1) + Math.sin(t * 7 + i) * 0.03 * charge);
    u.glow.scale.setScalar((0.1 + charge * 0.22 + push * 0.3) * flicker + Math.sin(t * 2.2) * 0.01);
    u.glow.material.opacity = 0.55 + charge * 0.45;
}

let _flameTex = null;
/** A tongue of flame: white-yellow at the root through orange to nothing at the tip. */
function flameTexture() {
    if (_flameTex || typeof document === 'undefined') return _flameTex;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 96, 2, 32, 80, 64);
    gr.addColorStop(0, 'rgba(255,250,220,1)');
    gr.addColorStop(0.25, 'rgba(255,200,60,0.95)');
    gr.addColorStop(0.55, 'rgba(255,90,10,0.6)');
    gr.addColorStop(1, 'rgba(120,10,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(32, 2);
    g.bezierCurveTo(54, 50, 62, 80, 50, 110);
    g.quadraticCurveTo(32, 128, 14, 110);
    g.bezierCurveTo(2, 80, 10, 50, 32, 2);
    g.fill();
    _flameTex = new THREE.CanvasTexture(c);
    _flameTex.colorSpace = THREE.SRGBColorSpace;
    return _flameTex;
}

// ================================================================================================
// Fire: flames licking up whoever is burning (pyrokinesis), as additive sprites
// ================================================================================================
const FLAME_N = 22;
export class Flames {
    constructor(scene) {
        this.scene = scene;
        this.burners = [];      // { obj, life (0..1, how big the fire is), sprites, t, seed }
        this._v = new THREE.Vector3();
    }

    /** Sets `obj` burning (a person's mesh: feet at its origin, the body up its y axis). */
    add(obj) {
        let b = this.burners.find((x) => x.obj === obj);
        if (b) return b;
        const sprites = [];
        for (let i = 0; i < FLAME_N; i++) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
            s.renderOrder = 4;
            this.scene.add(s);
            sprites.push(s);
        }
        b = { obj, life: 1, sprites, t: Math.random() * 10, seed: Math.random() * 100 };
        this.burners.push(b);
        return b;
    }

    remove(b) {
        for (const s of b.sprites) { this.scene.remove(s); s.material.dispose(); }
        this.burners.splice(this.burners.indexOf(b), 1);
    }

    /** `emit(x, y, z, life)` is called now and then per burner, for smoke and embers. */
    update(dt, emit = null) {
        const v = this._v;
        for (const b of this.burners) {
            b.t += dt;
            b.obj.updateWorldMatrix(true, false);
            for (let i = 0; i < FLAME_N; i++) {
                const s = b.sprites[i];
                const ph = (b.t * (1.4 + (i % 3) * 0.3) + i / FLAME_N) % 1;
                // a point on the body (feet .. head), the flame rising off it as it burns away
                const along = ((i * 0.618 + b.seed) % 1) * 1.6 + 0.1;
                const a = i * 2.4 + b.seed;
                v.set(Math.cos(a) * 0.2, along, Math.sin(a) * 0.16);
                b.obj.localToWorld(v);
                v.y += ph * (0.5 + b.life * 0.7);
                v.x += Math.sin(b.t * 5 + i) * 0.06;
                s.position.copy(v);
                const size = (0.8 - ph * 0.5) * (0.35 + b.life * 0.8);
                s.scale.set(size * 0.75, size * 1.25, 1);
                s.material.opacity = Math.sin(ph * Math.PI) * Math.min(1, b.life * 1.4);
                s.material.color.setRGB(1, 1 - ph * 0.45, 0.7 - ph * 0.6);
                s.visible = b.life > 0.02;
            }
            if (emit && Math.random() < dt * (4 + b.life * 10)) {
                v.set((Math.random() - 0.5) * 0.3, 0.4 + Math.random() * 1.3, 0);
                b.obj.localToWorld(v);
                emit(v.x, v.y, v.z, b.life);
            }
        }
    }
}

// ================================================================================================
// Lightning: a jagged bolt from the clouds with a branch or two, gone in a third of a second
// ================================================================================================
/** Deterministic random numbers, so a bolt has the same shape on every screen. */
export function seededRandom(seed) {
    let a = (seed >>> 0) || 1;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The bolt's polylines (main channel first) from the sky down to `to`. */
export function boltPaths(to, seed, height = PSY_CONFIG.BOLT_HEIGHT) {
    const rnd = seededRandom(seed);
    const s = height / PSY_CONFIG.BOLT_HEIGHT;     // (a little crackle of an arc is the same shape, smaller)
    const top = new THREE.Vector3(to.x + (rnd() - 0.5) * 60 * s, to.y + height, to.z + (rnd() - 0.5) * 60 * s);
    const main = [top];
    const N = 22;
    for (let i = 1; i < N; i++) {
        const k = i / N;
        const p = top.clone().lerp(to, k);
        const j = 9 * s * (1 - k * 0.8);
        p.x += (rnd() - 0.5) * j;
        p.z += (rnd() - 0.5) * j;
        main.push(p);
    }
    main.push(to.clone());
    const paths = [main];
    const branches = 2 + Math.floor(rnd() * 3);
    for (let b = 0; b < branches; b++) {
        const from = main[3 + Math.floor(rnd() * (N - 8))];
        const dir = new THREE.Vector3(rnd() - 0.5, -0.6 - rnd() * 0.4, rnd() - 0.5).normalize();
        const br = [from];
        let p = from.clone();
        const steps = 4 + Math.floor(rnd() * 4);
        for (let i = 0; i < steps; i++) {
            p = p.clone().addScaledVector(dir, (8 + rnd() * 8) * s);
            p.x += (rnd() - 0.5) * 5 * s;
            p.z += (rnd() - 0.5) * 5 * s;
            br.push(p);
        }
        paths.push(br);
    }
    return paths;
}

export class Lightning {
    constructor(scene) {
        this.scene = scene;
        this.bolts = [];
        this.core = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
        this.halo = new THREE.MeshBasicMaterial({ color: 0x9fb8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    }

    /** A bolt down to `to` (shape from `seed`); a small `height` makes a crackle of an arc for the charge-up. */
    strike(to, seed, height = PSY_CONFIG.BOLT_HEIGHT) {
        const group = new THREE.Group();
        group.name = 'lightning';
        const paths = boltPaths(to, seed, height);
        const ws = Math.max(0.08, Math.min(1, height / 40));
        const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), q = new THREE.Quaternion();
        paths.forEach((path, pi) => {
            const w = (pi === 0 ? 0.35 : 0.16) * ws;
            for (let i = 1; i < path.length; i++) {
                const a = path[i - 1], b = path[i];
                d.subVectors(b, a);
                const len = d.length();
                if (len < 1e-3) continue;
                q.setFromUnitVectors(up, d.normalize());
                for (const [mat, r] of [[this.core, w], [this.halo, w * 4]]) {
                    const m = new THREE.Mesh(this._cyl(), mat);
                    m.scale.set(r, len, r);
                    m.position.copy(a).lerp(b, 0.5);
                    m.quaternion.copy(q);
                    m.frustumCulled = false;
                    group.add(m);
                }
            }
        });
        this.scene.add(group);
        // Flickers: on, off, on again, fading
        this.bolts.push({ group, t: 0, fade: 1 });
        return group;
    }

    /** The glow building up where a bolt is about to land: `k` 0..1 (0 hides it). */
    glowAt(p, k) {
        if (!this.glow) {
            this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xb8ccff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
            this.glow.renderOrder = 5;
            this.scene.add(this.glow);
        }
        this.glow.visible = k > 0;
        if (k <= 0) return;
        this.glow.position.set(p.x, p.y + 0.6 + k * 0.6, p.z);
        this.glow.scale.setScalar((0.8 + k * 3) * (0.85 + Math.random() * 0.3));
        this.glow.material.opacity = 0.2 + k * 0.45;
    }

    _cyl() {
        return this._geo || (this._geo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true));
    }

    update(dt) {
        for (let i = this.bolts.length - 1; i >= 0; i--) {
            const b = this.bolts[i];
            b.t += dt;
            const t = b.t;
            b.group.visible = t < 0.07 || (t > 0.11 && t < 0.4);
            b.fade = t < 0.11 ? 1 : Math.max(0, 1 - (t - 0.11) / 0.29);
            if (t > 0.45) {
                this.scene.remove(b.group);
                this.bolts.splice(i, 1);
            }
        }
        // one shared material: the newest bolt sets the brightness
        const last = this.bolts[this.bolts.length - 1];
        const f = last ? last.fade : 1;
        this.core.opacity = f;
        this.halo.opacity = 0.35 * f;
    }
}

// ================================================================================================
// Sound: the hum (head pop and telekinesis), the pop, the slam, the thunder
// ================================================================================================
export class PsyAudio {
    constructor() {
        this.ctx = null;
        this.hum = null;
    }

    /** `to`: where the hum plays (past a tape stop: the world's sound halts, your power's doesn't). */
    setContext(ctx, to = null) {
        if (this.ctx || !ctx) return;
        this.ctx = ctx;
        const out = ctx.createGain();
        out.gain.value = 0;
        out.connect(to || ctx.destination);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 300;
        lp.Q.value = 6;
        lp.connect(out);
        const oscs = [];
        for (const [type, f, g] of [['sawtooth', 48, 0.5], ['sawtooth', 48.7, 0.5], ['sine', 96.3, 0.35], ['triangle', 143, 0.15]]) {
            const o = ctx.createOscillator();
            o.type = type;
            o.frequency.value = f;
            const gn = ctx.createGain();
            gn.gain.value = g;
            o.connect(gn).connect(lp);
            o.start();
            oscs.push(o);
        }
        // a slow throb on the filter
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 3.1;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 90;
        lfo.connect(lfoGain).connect(lp.frequency);
        lfo.start();
        this.hum = { out, lp, oscs, lfo };
    }

    /** level 0..1; `pitch` > 1 for telekinesis's higher whine. */
    setHum(level, pitch = 1) {
        const h = this.hum;
        if (!h || this.ctx.state !== 'running') return;
        const now = this.ctx.currentTime;
        h.out.gain.setTargetAtTime(0.32 * level, now, 0.08);
        h.lp.frequency.setTargetAtTime(220 + level * 900 * pitch, now, 0.1);
        h.lfo.frequency.setTargetAtTime(2 + level * 9, now, 0.1);
        const base = [48, 48.7, 96.3, 143];
        h.oscs.forEach((o, i) => o.frequency.setTargetAtTime(base[i] * pitch * (1 + level * 0.25), now, 0.1));
    }

    _noise(seconds, gain, filterType, freq, decayPow = 2, delay = 0, to = null) {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running' || gain <= 0.001) return;
        const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, decayPow);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const f = ctx.createBiquadFilter();
        f.type = filterType;
        f.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.value = gain;
        src.connect(f).connect(g).connect(to || ctx.destination);
        src.start(ctx.currentTime + delay);
    }

    _thump(freq, gain, seconds, delay = 0, to = null) {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running' || gain <= 0.001) return;
        const t = ctx.currentTime + delay;
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(freq, t);
        o.frequency.exponentialRampToValueAtTime(freq * 0.35, t + seconds);
        const g = ctx.createGain();
        g.gain.setValueAtTime(gain, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
        o.connect(g).connect(to || ctx.destination);
        o.start(t);
        o.stop(t + seconds + 0.05);
    }

    static near(dist, range) {
        return Math.max(0, 1 - dist / range) ** 1.5;
    }

    /** Someone marked for a chain of head pops: a short bright tick. */
    lock(to = null) {
        this._thump(1900, 0.16, 0.07, 0, to);
        this._thump(2850, 0.08, 0.05, 0.03, to);
    }

    /** A head bursting: a wet crack and a thump. `to`: where it plays (past a tape stop, so it lands in the silence). */
    pop(dist, to = null) {
        const v = PsyAudio.near(dist, 90);
        this._noise(0.35, 0.9 * v, 'lowpass', 1800, 3, 0, to);
        this._noise(0.08, 0.6 * v, 'highpass', 2500, 1, 0, to);
        this._thump(140, 0.8 * v, 0.25, 0, to);
    }

    /** A body swung into a wall. */
    slam(dist, strength = 1) {
        const v = PsyAudio.near(dist, 70) * Math.min(1, strength);
        this._thump(90, 0.9 * v, 0.22);
        this._noise(0.18, 0.5 * v, 'lowpass', 900, 3);
    }

    /** Force Push let go: a rushing whoosh that drops in pitch, a deep boom and a ringing shimmer. `k` 0..1 how hard. */
    blast(k = 1) {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime, len = 0.9;
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 1.6);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 1.2;
        bp.frequency.setValueAtTime(2600, t);
        bp.frequency.exponentialRampToValueAtTime(140, t + len);
        const g = ctx.createGain();
        g.gain.value = 0.5 + 0.5 * k;
        src.connect(bp).connect(g).connect(ctx.destination);
        src.start(t);
        this._thump(75, 0.6 + 0.5 * k, 0.6);
        this._thump(150, 0.3 * k, 0.3, 0.02);
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(1180, t);
        o.frequency.exponentialRampToValueAtTime(420, t + 0.7);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.06 * k + 0.001, t);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
        o.connect(og).connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.85);
    }

    /** Someone going up in flames: a rising whoosh and a soft thump. */
    ignite(dist) {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        const v = Math.max(0.12, PsyAudio.near(dist, 80));
        const t = ctx.currentTime;
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.8), ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) { const x = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.min(1, x * 6) * Math.pow(1 - x, 1.2); }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(250, t);
        lp.frequency.exponentialRampToValueAtTime(4200, t + 0.35);
        const g = ctx.createGain();
        g.gain.value = 0.9 * v;
        src.connect(lp).connect(g).connect(ctx.destination);
        src.start(t);
        this._thump(110, 0.5 * v, 0.3);
    }

    /** The roar and crackle of whatever is burning: `level` 0..1 (how close the nearest fire is). Call per step. */
    setBurn(level) {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        if (!this.burn) {
            if (level <= 0) return;
            const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
            let b = 0;
            for (let i = 0; i < len; i++) { b = b * 0.9 + (Math.random() * 2 - 1) * 0.1; d[i] = b * 2.5; }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 700;
            const out = ctx.createGain();
            out.gain.value = 0;
            src.connect(lp).connect(out).connect(ctx.destination);
            src.start();
            this.burn = { out };
        }
        this.burn.out.gain.setTargetAtTime(0.45 * level, ctx.currentTime, 0.15);
        // the crackles: short bright snaps, more of them the nearer
        if (level > 0.03 && Math.random() < level * 0.35) this._noise(0.012 + Math.random() * 0.03, 0.25 * level * (0.4 + Math.random()), 'highpass', 2200 + Math.random() * 2500, 1);
    }

    /** The crack right away, the rumble rolling in later the further away it struck. */
    thunder(dist) {
        const v = Math.max(0.15, PsyAudio.near(dist, 1500));
        const delay = Math.min(3, dist / 340);
        if (dist < 400) this._noise(0.25, 0.9 * PsyAudio.near(dist, 400), 'highpass', 1200, 1.5, delay);
        this._noise(3.2, 0.8 * v, 'lowpass', 160 + 300 * PsyAudio.near(dist, 600), 1.2, delay + 0.05);
        this._thump(60, 0.9 * v, 1.2, delay);
    }
}
