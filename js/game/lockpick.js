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
import * as THREE from 'three';
import { registerItem } from './items.js';
import { buildHoldingHand } from './vmArms.js';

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
        el.style.cssText = 'position:fixed;inset:0;z-index:30;display:none;pointer-events:none;background:radial-gradient(circle at 50% 46%,rgba(0,0,0,0.25) 0,rgba(0,0,0,0.82) 62%);font:600 13px system-ui,sans-serif;color:#ddd;text-align:center';
        this.cv = document.createElement('canvas');
        this.cv.width = this.cv.height = 460;
        this.cv.style.cssText = 'position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);width:min(460px,70vh);height:min(460px,70vh)';
        this.info = document.createElement('div');
        this.info.style.cssText = 'position:absolute;left:0;right:0;bottom:9%;text-shadow:0 1px 3px #000';
        el.append(this.cv, this.info);
        document.body.appendChild(el);
        this.el = el;
    }

    show(on) { this.el.style.display = on ? 'block' : 'none'; }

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
        this.info.innerHTML = `<div style="font-size:15px;margin-bottom:4px">${g.level.name} lock · ${breaks}</div><div style="opacity:.75">Mouse: move the pick &nbsp;·&nbsp; Hold click or A / D: turn the lock &nbsp;·&nbsp; Right click or E: stop</div>`;
    }
}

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
