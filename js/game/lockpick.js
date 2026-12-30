/**
 * js/game/lockpick.js
 *
 * The lockpicks (a pile: they break) and the game of using them, as in Skyrim and Fallout. You look at the lock head on.
 * The mouse moves the pick round the top of the keyway; holding the button (or A / D) turns the cylinder. Somewhere round
 * the half circle is a sweet spot: with the pick there the lock turns all the way and opens. The further off, the less
 * it'll turn before it binds; keep forcing it then and the pick strains and snaps. So: turn a little, feel how far it goes,
 * let it back, move the pick, try again. Harder locks have a narrower spot and break picks faster. PickGame has no DOM;
 * PickUI draws it.
 */
import { keysHtml } from './ui.js';
import * as THREE from 'three';
import { registerItem } from './items.js';
import { buildHoldingHand, buildArm, orient, HAND_POSES } from './vmArms.js';

export const LOCKPICK_ID = 'lockpick';
registerItem({ id: LOCKPICK_ID, name: 'Lockpicks', kind: 'tool', type: 'lockpick', stackable: true, maxStack: 99, damage: 0, fireRate: 0, range: 1, spread: 0, projectileSpeed: 0, sound: null });

export const PICK = Object.freeze({
    MOUSE: 0.22,        // degrees of pick per pixel
    RANGE: 90,          // the pick goes this far either side of straight up
    TURN: 1.3,          // of the full turn per second while it's free to go
    BACK: 2.6,          // and back when you let go
    RAMP: 42,           // degrees past the sweet spot before it won't turn at all
    MIN_TURN: 0.06,     // (it always gives a little)
    LEVELS: Object.freeze([
        { name: 'Novice', sweet: 15, health: 1.5 },
        { name: 'Apprentice', sweet: 10, health: 1.15 },
        { name: 'Adept', sweet: 7, health: 0.9 },
        { name: 'Expert', sweet: 4.5, health: 0.7 }
    ])
});

export class PickGame {
    /** @param {Object} o { level (0..3), rng } */
    constructor(o = {}) {
        const R = o.rng || Math.random, L = PICK.LEVELS[Math.max(0, Math.min(PICK.LEVELS.length - 1, o.level || 0))];
        this.level = L;
        this.spot = (R() * 2 - 1) * (PICK.RANGE - 10);     // degrees from straight up
        this.pick = 0;
        this.turn = 0;           // 0 .. 1 the cylinder
        this.health = 1;         // this pick
        this.breaks = 0;
        this.binding = false;    // pushing against it
        this.done = false;
        this._tick = 0;
    }

    /** The mouse moved: only when the cylinder's at rest can the pick be moved. */
    move(dx) {
        if (this.turn > 0.02) return;
        this.pick = Math.max(-PICK.RANGE, Math.min(PICK.RANGE, this.pick + dx * PICK.MOUSE));
    }

    /** How far the lock will turn from where the pick is, 0..1. */
    get limit() {
        const off = Math.abs(this.pick - this.spot) - this.level.sweet;
        if (off <= 0) return 1;
        return Math.max(PICK.MIN_TURN, 1 - off / PICK.RAMP);
    }

    /** @returns {?string} 'tick' (the cylinder moving), 'strain', 'break', 'open' or null */
    update(dt, turning) {
        if (this.done) return null;
        this.binding = false;
        if (!turning) { this.turn = Math.max(0, this.turn - PICK.BACK * dt); return null; }
        const lim = this.limit;
        if (this.turn < lim) {
            this.turn = Math.min(lim, this.turn + PICK.TURN * dt);
            if (this.turn >= 1) { this.done = true; return 'open'; }
            this._tick += dt;
            if (this._tick > 0.08) { this._tick = 0; return 'tick'; }
            return null;
        }
        // as far as it goes: the pick takes the strain
        this.binding = true;
        this.health -= dt / this.level.health;
        if (this.health <= 0) {
            this.health = 1;
            this.breaks++;
            this.turn = 0;
            return 'break';
        }
        this._tick += dt;
        if (this._tick > 0.1) { this._tick = 0; return 'strain'; }
        return null;
    }
}

/** The lock, head on, in the middle of the screen: brass plate, the cylinder that turns, the pick and a screwdriver. */
export class PickUI {
    constructor() {
        const el = document.createElement('div');
        el.style.cssText = 'position:fixed;inset:0;z-index:30;display:none;pointer-events:none;background:radial-gradient(circle at 50% 46%,rgba(0,0,0,0.25) 0,rgba(0,0,0,0.82) 62%);font:500 14px/1.4 var(--ui-font);color:var(--ui-fg);text-align:center';
        this.cv = document.createElement('canvas');
        this.cv.width = this.cv.height = 460;
        this.cv.style.cssText = 'position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);width:min(460px,70vh);height:min(460px,70vh)';
        this.info = document.createElement('div');
        this.info.style.cssText = 'position:absolute;left:0;right:0;bottom:17%;text-shadow:var(--ui-lift)';
        el.append(this.cv, this.info);
        document.body.appendChild(el);
        this.el = el;
    }

    show(on) { this.el.style.display = on ? 'block' : 'none'; }

    /** Only the line of help at the bottom (the lock itself is PickScene, in the world): no canvas, no darkened screen. */
    hintOnly() { this.cv.style.display = 'none'; this.el.style.background = 'none'; return this; }

    hint(g, picksLeft) {
        const breaks = picksLeft === 1 ? '1 lockpick' : `${picksLeft} lockpicks`;
        const t = `${g.level.name} lock · ${breaks}`;
        if (this._t === t) return;
        this._t = t;
        this.info.innerHTML = `<div class="ui-title" style="margin-bottom:6px">${t}</div><div class="ui-keys">${keysHtml([['Mouse', 'Move the pick'], ['Hold click', 'Turn the lock'], ['E', 'Stop']])}</div>`;
    }

    draw(g, picksLeft) {
        const c = this.cv.getContext('2d'), S = 460, X = S / 2, Y = S / 2, jig = g.binding ? (1 - g.health + 0.3) * 2.4 : 0;
        const jx = jig ? (Math.random() - 0.5) * jig : 0, jy = jig ? (Math.random() - 0.5) * jig : 0;
        c.clearRect(0, 0, S, S);
        c.save();
        c.translate(X + jx, Y + jy);
        // the plate
        let g2 = c.createRadialGradient(-40, -60, 20, 0, 0, 190);
        g2.addColorStop(0, '#8d7a4c'); g2.addColorStop(0.7, '#5d4f2f'); g2.addColorStop(1, '#33291a');
        c.fillStyle = g2;
        c.beginPath(); c.arc(0, 0, 186, 0, 7); c.fill();
        c.lineWidth = 5; c.strokeStyle = '#1e1810'; c.stroke();
        for (let i = 0; i < 8; i++) {   // rivets
            const a = i * Math.PI / 4 + Math.PI / 8;
            c.fillStyle = '#2c2416'; c.beginPath(); c.arc(Math.cos(a) * 165, Math.sin(a) * 165, 7, 0, 7); c.fill();
            c.fillStyle = '#a08c58'; c.beginPath(); c.arc(Math.cos(a) * 165 - 1.5, Math.sin(a) * 165 - 1.5, 4, 0, 7); c.fill();
        }
        // the hole the cylinder sits in
        c.fillStyle = '#0d0b08'; c.beginPath(); c.arc(0, 0, 112, 0, 7); c.fill();
        // the cylinder: turns as far as the pick lets it
        c.save();
        c.rotate(g.turn * Math.PI / 2);
        g2 = c.createRadialGradient(-25, -30, 6, 0, 0, 104);
        g2.addColorStop(0, '#c9b47a'); g2.addColorStop(1, '#6e5c34');
        c.fillStyle = g2;
        c.beginPath(); c.arc(0, 0, 102, 0, 7); c.fill();
        c.lineWidth = 3; c.strokeStyle = '#3a2f1b'; c.stroke();
        c.beginPath(); c.arc(0, 0, 84, 0, 7); c.lineWidth = 1.5; c.stroke();
        // the keyway
        c.fillStyle = '#0a0806';
        c.beginPath();
        c.moveTo(-9, -44); c.lineTo(9, -44); c.lineTo(9, -6); c.lineTo(14, 4); c.lineTo(5, 16); c.lineTo(5, 42); c.lineTo(-5, 42); c.lineTo(-5, 16); c.lineTo(-14, 4); c.lineTo(-9, -6);
        c.closePath(); c.fill();
        c.restore();
        // the screwdriver, from below into the keyway, turning with the cylinder
        c.save();
        c.rotate(g.turn * Math.PI / 2);
        c.fillStyle = '#b9bdc3'; c.fillRect(-4, 18, 8, 120);
        c.fillStyle = '#7a2b24'; c.fillRect(-11, 138, 22, 92);
        c.fillStyle = '#5b1f1a'; c.fillRect(-11, 138, 5, 92);
        c.restore();
        // the pick, from the top
        c.save();
        c.rotate(g.pick * Math.PI / 180);
        const worn = 1 - g.health;
        c.strokeStyle = worn > 0.6 ? '#d9b7a8' : '#d8dce1';
        c.lineWidth = 4;
        c.lineCap = 'round';
        const bend = g.binding ? worn * 10 : 0;
        c.beginPath(); c.moveTo(0, -260); c.quadraticCurveTo(bend, -140, 0, -14); c.lineTo(5, -6); c.stroke();
        c.restore();
        c.restore();
        const breaks = picksLeft === 1 ? '1 lockpick' : `${picksLeft} lockpicks`;
        this.info.innerHTML = `<div class="ui-title" style="margin-bottom:6px">${g.level.name} lock · ${breaks}</div><div class="ui-keys">${keysHtml([['Mouse', 'Move the pick'], ['Hold click', 'Turn the lock'], ['E', 'Stop']])}</div>`;
    }
}

/**
 * The lock in the world: a brass deadbolt on the door itself (mounted where the door's lock is: interiors.lockWorld),
 * the cylinder that turns, a tension wrench in the bottom of the keyway turning with it, the pick in the top swinging
 * round the keyhole as the mouse moves it (bowing and shaking as it takes the strain, dulling as it wears), and both of
 * Kaj's hands on them. The camera leans in to it (`view`). No DOM: PickGame is the state, this only shows it.
 * Lock space: origin the keyhole, +Z out of the door (towards you), +Y up.
 */
export class PickScene {
    constructor() {
        const g = this.root = new THREE.Group();
        g.name = 'lockpick_scene';
        g.visible = false;
        const brass = new THREE.MeshStandardMaterial({ color: 0xb99247, metalness: 0.85, roughness: 0.32 });
        const brassLight = new THREE.MeshStandardMaterial({ color: 0xd8bd78, metalness: 0.85, roughness: 0.26 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x0b0907, roughness: 0.9 });
        this.steel = new THREE.MeshStandardMaterial({ color: 0xc9cdd2, metalness: 0.9, roughness: 0.28 });
        const grip = new THREE.MeshStandardMaterial({ color: 0x1c1d21, roughness: 0.7 });
        const add = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
            const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = false; m.receiveShadow = true; parent.add(m); return m;
        };
        // the rosette and its rim, the cylinder housing (its face flush), the cylinder that turns
        add(g, new THREE.CylinderGeometry(0.031, 0.033, 0.006, 32), brass, 0, 0, 0.003, Math.PI / 2);
        add(g, new THREE.TorusGeometry(0.0305, 0.0022, 8, 32), brassLight, 0, 0, 0.006);
        add(g, new THREE.CylinderGeometry(0.0185, 0.0195, 0.012, 28), brass, 0, 0, 0.012, Math.PI / 2);
        for (const a of [Math.PI / 4, 5 * Math.PI / 4]) add(g, new THREE.CylinderGeometry(0.0028, 0.0028, 0.002, 10), brassLight, Math.cos(a) * 0.025, Math.sin(a) * 0.025, 0.0065, Math.PI / 2);
        const cyl = this.cylinder = new THREE.Group();
        cyl.position.z = 0.0185;
        g.add(cyl);
        add(cyl, new THREE.CylinderGeometry(0.0145, 0.0145, 0.002, 28), brassLight, 0, 0, 0, Math.PI / 2);
        add(cyl, new THREE.TorusGeometry(0.0118, 0.0005, 4, 28), brass, 0, 0, 0.0011);
        // the keyway (a wavy slot, black)
        add(cyl, new THREE.BoxGeometry(0.003, 0.009, 0.0012), dark, 0, 0.0035, 0.0006);
        add(cyl, new THREE.BoxGeometry(0.0046, 0.002, 0.0012), dark, 0, -0.0007, 0.0006, 0, 0, 0.5);
        add(cyl, new THREE.BoxGeometry(0.0022, 0.0055, 0.0012), dark, 0, -0.0042, 0.0006);
        // the tension wrench: a short leg in the bottom of the keyway, the long one hanging down and out (turns with it)
        const wrench = this.wrench = new THREE.Group();
        cyl.add(wrench);
        add(wrench, new THREE.BoxGeometry(0.0026, 0.002, 0.014), this.steel, 0, -0.005, 0.005);
        const leg = add(wrench, new THREE.BoxGeometry(0.0032, 0.075, 0.0016), this.steel, 0, -0.04, 0.012, 0.32);
        void leg;
        // the pick: pivots round the keyhole; shaft out and up from the top of the keyway, the handle at its end
        const pivot = this.pick = new THREE.Group();
        pivot.position.z = 0.0185;
        g.add(pivot);
        const bow = this.bow = new THREE.Group();   // (bends it: a turn about its own root)
        pivot.add(bow);
        this.shaftDir = new THREE.Vector3(0, 0.78, 0.62).normalize();
        const L = 0.105, sd = this.shaftDir;
        const shaft = add(bow, new THREE.BoxGeometry(0.0022, L, 0.0011), this.steel, sd.x * L / 2, 0.0035 + sd.y * L / 2, sd.z * L / 2);
        shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sd);
        add(bow, new THREE.BoxGeometry(0.0022, 0.004, 0.0011), this.steel, 0, 0.0035, -0.0004);   // the hook, in the keyway
        const handle = add(bow, new THREE.BoxGeometry(0.009, 0.05, 0.004), grip, sd.x * (L + 0.02), 0.0035 + sd.y * (L + 0.02), sd.z * (L + 0.02));
        handle.quaternion.copy(shaft.quaternion);
        this.handleAt = new THREE.Vector3(sd.x * (L + 0.02), 0.0035 + sd.y * (L + 0.02), sd.z * (L + 0.02));
        // the hands: the pick hand pinching the handle from above, the wrench hand's fingertip on the wrench's foot
        this.pickArm = buildArm({ side: 1 });
        this.pickArm.setPose(HAND_POSES.pinch);
        bow.add(this.pickArm.root);
        this.pickArm.root.position.copy(this.handleAt).addScaledVector(sd, 0.07).add(new THREE.Vector3(-0.006, -0.012, 0.022));
        orient(this.pickArm.root, [-sd.x, -sd.y, -sd.z], [0.7, 0, -0.7]);
        this.wrenchArm = buildArm({ side: -1 });
        this.wrenchArm.setPose(HAND_POSES.relaxed);
        wrench.add(this.wrenchArm.root);
        this.wrenchArm.root.position.set(-0.07, -0.11, 0.07);
        orient(this.wrenchArm.root, [0.55, 0.55, -0.6], [0.3, -0.2, -0.9]);
        for (const a of [this.pickArm, this.wrenchArm]) a.root.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.frustumCulled = false; } });
        this.normal = new THREE.Vector3(0, 0, 1);
        this.blend = 0;
        this._shake = 0;
        this._on = false;
        this._lens = null;   // the camera's own near / fov while leaning in (put back after)
    }

    /** Puts the lock at `pos` on a door facing `normal` (horizontal), and starts leaning in. */
    mount(pos, normal) {
        this.root.position.copy(pos);
        this.normal.copy(normal).setY(0).normalize();
        this.root.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.normal);
        this.root.updateMatrix();
        this.root.updateMatrixWorld(true);
        this.root.visible = true;
        this._on = true;
    }

    /** Lets go: the view leans back out, then the lock hides. */
    unmount() { this._on = false; }

    /** Showing, or the camera's lens still to be put back. */
    get active() { return this.blend > 0.001 || !!this._lens; }

    /** Each frame while showing: the cylinder, the pick, the strain. */
    update(dt, game) {
        this.blend += ((this._on ? 1 : 0) - this.blend) * Math.min(1, dt * (this._on ? 6 : 9));
        if (!this._on && this.blend < 0.01) { this.blend = 0; this.root.visible = false; return; }
        if (!game) { this.root.updateMatrixWorld(true); return; }
        const turn = game.turn * Math.PI / 2;
        this.cylinder.rotation.z = -turn;
        const worn = 1 - game.health;
        this._shake = game.binding ? Math.min(1, this._shake + dt * 8) : Math.max(0, this._shake - dt * 6);
        const j = this._shake * (0.3 + worn) * 0.012;
        this.pick.rotation.z = -game.pick * Math.PI / 180 - turn * 0.15 + (Math.random() - 0.5) * j;
        // bowed by the strain (about the hook, so the shaft arcs away from the turn), more as it wears
        this.bow.rotation.set((game.binding ? worn * 0.09 : 0) + (Math.random() - 0.5) * j * 0.6, 0, 0);
        this.steel.color.setHex(worn > 0.6 ? 0xd9c1b4 : 0xc9cdd2);
        this.wrench.rotation.z = (Math.random() - 0.5) * j * 0.5;
        this.root.updateMatrixWorld(true);
    }

    /** Eases the camera from where it is to looking at the lock from a hand's breadth away (blend 0..1). */
    view(camera) {
        const k = this.blend * this.blend * (3 - 2 * this.blend);
        if (k <= 0) {
            if (this._lens) { camera.near = this._lens.near; camera.fov = this._lens.fov; camera.updateProjectionMatrix(); this._lens = null; }
            return;
        }
        // a hand's breadth from the door: the near plane comes in (the hands are closer than the game's 0.25 m) and
        // the view narrows a little, as you'd look at something small up close
        if (!this._lens) this._lens = { near: camera.near, fov: camera.fov };
        camera.near = this._lens.near + (0.02 - this._lens.near) * k;
        camera.fov = this._lens.fov + (52 - this._lens.fov) * k;
        camera.updateProjectionMatrix();
        const p = this.root.position, n = this.normal;
        _eye.set(p.x + n.x * 0.3 - n.z * 0.03, p.y + 0.06, p.z + n.z * 0.3 + n.x * 0.03);
        _look.set(p.x, p.y + 0.015, p.z);
        _fwd.copy(camera.position).add(_dir.set(0, 0, -1).applyQuaternion(camera.quaternion));
        camera.position.lerp(_eye, k);
        _fwd.lerp(_look, k);
        camera.up.set(0, 1, 0);
        camera.lookAt(_fwd);
    }
}
const _eye = new THREE.Vector3(), _look = new THREE.Vector3(), _fwd = new THREE.Vector3(), _dir = new THREE.Vector3();

/** First person: the hand holding a pick and a tension wrench. */
export function buildLockpickViewmodel() {
    const group = new THREE.Group();
    group.name = 'viewmodel_lockpick';
    const hand = buildHoldingHand({ side: 1, pose: 'pinch', scale: 1 });
    group.add(hand.group);
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.75, roughness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24252a, roughness: 0.6 });
    const box = (w, h, d, x, y, z, m = steel) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); group.add(b); return b; };
    box(0.018, 0.006, 0.05, 0, 0.016, 0.03, dark);          // the handle
    box(0.002, 0.003, 0.1, 0, 0.018, -0.045);                // the pick's shaft
    box(0.002, 0.009, 0.004, 0, 0.022, -0.094);              // its hook
    box(0.012, 0.0025, 0.07, -0.016, 0.014, -0.01);          // the wrench
    return { group };
}
