/**
 * js/game/swimming.js
 *
 * Swimming: how you move in the water (Swimmer, no three.js state: tests/unit/swimming.test.js) and your arms doing it
 * (SwimArms, first person, drawn with the viewmodel).
 *   - shallow (WADE): on your feet, slower the deeper it gets
 *   - at the surface: head out, the crawl (Shift sprints), gliding on when you stop. Look down and swim, or hold C, to go under
 *   - under: you go where you look, Space / C straight up and down; let go and you drift slowly up
 * You keep the speed you went in with. Speeds are to the game's scale (it walks at 7 m/s and runs at 14).
 */
import * as THREE from 'three';
import { buildArm, HAND_POSES, lerpPose, orient } from './vmArms.js';

export const SWIM = Object.freeze({
    WADE: 1.35,              // m: deeper than this you swim
    FLOAT: 1.42,             // m your feet hang below the surface, treading water (the eye is 1.7 up)
    LIE: 1.2,                // m your feet can go below the bed: under water you're lying flat, not standing
    SPEED: 6.5, SPRINT: 11, UNDER: 6.5, UNDER_SPRINT: 10.5, BACK: 0.6, SIDE: 0.75,
    VERTICAL: 5,             // m/s, Space and C
    ACCEL: 3.2, GLIDE: 1.1,  // 1/s: up to speed, and slowing when you let go
    DRIFT_UP: 0.35,
    DIVE_PITCH: -0.55,       // looking this far down and swimming takes you under
    STROKES: 0.8             // crawl cycles a second at full speed
});

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Swimmer {
    constructor() { this.reset(); }

    reset() {
        this.mode = 'dry';       // 'dry' | 'wade' | 'surface' | 'under'
        this.vx = this.vy = this.vz = 0;
        this.phase = 0;          // of the stroke, 0..1 (left hand in at 0, right at 0.5)
        this.effort = 0;         // 0 treading water .. 1 swimming hard
        this.time = 0;
    }

    get speed() { return Math.hypot(this.vx, this.vz); }

    /**
     * One step. `i`: { fwd, side (-1..1), yaw, pitch, up, down, sprint, scale } ; `w`: { y (your feet), surface, depth }.
     * Returns { dx, dz, y, stroke (a hand went in: -1 left, 1 right, 0), left / entered ('under' / 'surface') }.
     */
    step(dt, i, w) {
        const S = SWIM, bed = w.surface - w.depth, was = this.mode, out = { dx: 0, dz: 0, y: w.y, stroke: 0, entered: null }, scale = i.scale === undefined ? 1 : i.scale;
        this.time += dt;
        const fx = -Math.sin(i.yaw), fz = -Math.cos(i.yaw), rx = Math.cos(i.yaw), rz = -Math.sin(i.yaw);
        const n = Math.max(1, Math.hypot(i.fwd, i.side)), fwd = i.fwd / n, side = i.side / n, moving = Math.hypot(fwd, side);
        const floatY = w.surface - S.FLOAT;
        let wade = w.depth < S.WADE && w.y > w.surface - S.FLOAT - 0.4;
        if (wade) this.mode = 'wade';
        else if (was === 'dry' || was === 'wade') this.mode = w.y < floatY - 0.6 ? 'under' : 'surface';

        if (this.mode === 'wade') {
            const k = 1 - 0.55 * clamp(w.depth / S.WADE, 0, 1), top = (i.sprint ? 12 : 7.2) * k * scale;
            this._to((fx * fwd + rx * side) * top, (fz * fwd + rz * side) * top, dt * (moving ? 7 : 9));
            // (down off the bank, or up the slope of the bed)
            this.vy = w.y > bed + 0.05 ? this.vy - 12 * dt : 0;
            out.y = w.y > bed + 0.05 ? Math.max(bed, w.y + this.vy * dt) : w.y + (bed - w.y) * Math.min(1, dt * 10);
            this.effort += ((moving ? 0.3 : 0) - this.effort) * Math.min(1, dt * 4);
        } else {
            const under = this.mode === 'under';
            const top = (under ? (i.sprint ? S.UNDER_SPRINT : S.UNDER) : i.sprint ? S.SPRINT : S.SPEED) * scale;
            const ahead = fwd > 0 ? fwd : fwd * S.BACK, across = side * S.SIDE;
            // (each pull drives you on: you surge a little with the stroke)
            const pull = moving ? 1 + 0.1 * Math.cos(this.phase * Math.PI * 4) : 1;
            const dive = !under && ((i.down && !i.up) || (fwd > 0 && i.pitch < S.DIVE_PITCH));
            const flat = under || dive ? Math.cos(i.pitch) : 1;
            this._to((fx * ahead * flat + rx * across) * top * pull, (fz * ahead * flat + rz * across) * top * pull, dt * (moving ? S.ACCEL : S.GLIDE));
            if (under || dive) {
                let vy = (i.up ? S.VERTICAL : 0) - (i.down ? S.VERTICAL : 0) + Math.sin(i.pitch) * ahead * top;
                if (dive) vy = Math.min(vy, -3);
                else if (!moving && !i.up && !i.down) vy = S.DRIFT_UP;
                this.vy += (vy - this.vy) * Math.min(1, dt * S.ACCEL * 1.2);
            } else if (w.y > floatY + 0.02 && this.vy > -9 && w.y > w.surface - 0.9) this.vy -= 9.81 * dt;      // (still falling in)
            else {
                // floating: a soft spring to the waterline, and the water's own lift and fall
                const bob = Math.sin(this.time * 1.7) * 0.035 + Math.sin(this.time * 2.9 + 1) * 0.015;
                this.vy += ((floatY + bob - w.y) * 26 - this.vy * 6.5) * dt;
            }
            this.vy = clamp(this.vy, -14, 7);
            out.y = w.y + this.vy * dt;
            const lie = bed - Math.min(S.LIE, Math.max(0, w.depth - 0.7));
            if (out.y < lie) { out.y = lie; this.vy = Math.max(0, this.vy); }
            // through the surface, either way
            if (this.mode === 'surface' && out.y < floatY - 0.55) { this.mode = 'under'; }
            else if (this.mode === 'under' && out.y > floatY - 0.12 && this.vy >= -0.2) { this.mode = 'surface'; this.vy = Math.min(this.vy, 1.6); }
            const hard = moving * (i.sprint ? 1 : 0.7);
            this.effort += (hard - this.effort) * Math.min(1, dt * 4);
        }
        // the stroke: a crawl cycle at the surface, a slower double pull under it
        const before = Math.floor(this.phase * 2);
        this.phase += dt * S.STROKES * (this.mode === 'under' ? 0.62 : 1) * (0.35 + this.effort);
        if (Math.floor(this.phase * 2) !== before) {
            const right = Math.floor(this.phase * 2) % 2 === 1;
            if (this.effort > 0.25 && this.mode !== 'wade' && (this.mode === 'surface' || !right)) out.stroke = right ? 1 : -1;
            this.phase %= 1;
        }
        if (this.mode !== was) out.entered = this.mode;
        out.dx = this.vx * dt;
        out.dz = this.vz * dt;
        return out;
    }

    _to(x, z, k) { k = 1 - Math.exp(-k); this.vx += (x - this.vx) * k; this.vz += (z - this.vz) * k; }

    /** What a wall (or the bank) took away. */
    blocked(dx, dz, dt) {
        if (!(dt > 0)) return;
        if (Math.abs(dx / dt) < Math.abs(this.vx) - 0.05) this.vx = dx / dt;
        if (Math.abs(dz / dt) < Math.abs(this.vz) - 0.05) this.vz = dz / dt;
    }
}

// ================================================================================================
// Your arms
// ================================================================================================
// Keys round one arm's cycle: [when, place (x out from the middle, y, z), fingers, palm]; right hand, x mirrored for the left
const CRAWL = [
    [0.0, [0.15, -0.19, -0.6], [-0.12, 0.04, -1], [0, -1, 0]],            // in, reaching
    [0.16, [0.14, -0.27, -0.6], [-0.05, -0.12, -1], [0, -1, 0.1]],        // catch
    [0.36, [0.14, -0.52, -0.42], [-0.1, -0.35, -0.9], [0, -0.6, 0.8]],    // pull
    [0.54, [0.3, -0.72, -0.1], [-0.1, -0.3, -0.9], [0, -0.3, 1]],         // past the hip
    [0.74, [0.52, -0.46, -0.16], [-0.25, 0.2, -1], [-0.5, -0.7, 0.2]],    // out and round
    [0.9, [0.34, -0.16, -0.44], [-0.32, 0.16, -1], [-0.1, -1, 0]]         // over
];
const BREAST = [
    [0.0, [0.09, -0.14, -0.6], [0, 0, -1], [0.5, -0.85, 0]],              // together, out in front: the glide
    [0.22, [0.1, -0.14, -0.62], [0, 0, -1], [0.6, -0.8, 0]],
    [0.46, [0.42, -0.2, -0.44], [0.6, -0.1, -0.8], [0.7, -0.2, 0.7]],     // sweep out
    [0.64, [0.36, -0.36, -0.24], [-0.1, -0.5, -0.8], [-0.2, -0.4, 0.9]],  // pull
    [0.8, [0.12, -0.27, -0.26], [-0.25, 0.25, -1], [-0.6, -0.7, 0]]       // in under the chin
];
const TREAD = [
    [0.0, [0.24, -0.33, -0.42], [-0.25, -0.05, -1], [-0.2, -1, 0.1]],
    [0.5, [0.42, -0.31, -0.36], [0.35, -0.05, -1], [0.25, -1, 0.1]]
];
const WADE = [
    [0.0, [0.42, -0.36, -0.34], [0.3, -0.25, -1], [0, -1, 0]],
    [0.5, [0.4, -0.4, -0.28], [0.25, -0.35, -1], [0, -1, 0]]
];

/** Where a cycle of keys is at `t` (0..1), smoothly through them all: { p, f, n }. */
export function strokeAt(keys, t) {
    t -= Math.floor(t);
    const N = keys.length;
    let k = N - 1;
    while (k > 0 && keys[k][0] > t) k--;
    const K = (j) => keys[(j + N) % N], a = K(k)[0], b = k === N - 1 ? 1 : K(k + 1)[0], u = (t - a) / (b - a);
    const mix = (c) => [0, 1, 2].map((i) => {
        const p0 = K(k - 1)[c][i], p1 = K(k)[c][i], p2 = K(k + 1)[c][i], p3 = K(k + 2)[c][i];
        return p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
    });
    return { p: mix(1), f: mix(2), n: mix(3) };
}

export class SwimArms {
    constructor() {
        this.root = new THREE.Group();
        this.root.name = 'viewmodel_swim';
        this.root.visible = false;
        this.pose = lerpPose(HAND_POSES.flat, HAND_POSES.relaxed, 0.25);
        this.arms = [-1, 1].map((side) => {
            const arm = buildArm({ side });
            arm.setPose(this.pose);
            this.root.add(arm.root);
            return { side, root: arm.root, p: new THREE.Vector3(side * 0.4, -0.7, -0.2), q: new THREE.Quaternion() };
        });
        this._o = new THREE.Object3D();
        this._v = new THREE.Vector3();
    }

    /** Each frame: `swimmer`, your view's pitch, and whether they show. */
    update(dt, swimmer, pitch, on) {
        const show = on && swimmer.mode !== 'dry';
        if (!show && !this.root.visible) return;
        this.root.visible = show;
        if (!show) { for (const a of this.arms) a.p.set(a.side * 0.4, -0.75, -0.2); return; }
        const under = swimmer.mode === 'under', go = under ? clamp(swimmer.effort * 1.8, 0, 1) : clamp(swimmer.effort * 1.8, 0, 1), k = 1 - Math.exp(-dt * 16);
        for (const a of this.arms) {
            const idle = strokeAt(swimmer.mode === 'wade' ? WADE : TREAD, swimmer.time * 0.55 + (a.side < 0 ? 0.03 : 0));
            const s = swimmer.mode === 'wade' ? idle : strokeAt(under ? BREAST : CRAWL, under ? swimmer.phase : swimmer.phase + (a.side > 0 ? 0.5 : 0));
            const m = (c) => idle[c].map((v, i) => v + (s[c][i] - v) * go);
            const p = m('p'), f = m('f'), n = m('n');
            this._v.set(p[0] * a.side, p[1], p[2]);
            // (at the surface you're level in the water whatever way you look: only part of your look moves the arms)
            if (!under) this._v.applyAxisAngle(X, clamp(-pitch * 0.55, -0.5, 0.5));
            a.p.lerp(this._v, k);
            orient(this._o, [f[0] * a.side, f[1], f[2]], [n[0] * a.side, n[1], n[2]]);
            a.root.position.copy(a.p);
            a.root.quaternion.slerp(this._o.quaternion, k);
        }
    }
}
const X = new THREE.Vector3(1, 0, 0);
