/**
 * js/game/train.js
 *
 * Freight trains on the town's real railway lines (data/railLines.json, baked by tools/buildRailLines.mjs). One
 * train at a time runs past the player: it starts out of sight a way down the line nearest them, rolls through and
 * runs on out of sight the other side, then after a pause the next one comes (the other way, or on the other line).
 * Coming up to every level crossing it sounds the horn (long, long, short, long) and the crossing closes: cars hold
 * short of it (TrafficManager.railHolds) until the last wagon is over.
 *
 *   const trains = new Trains(data);
 *   trains.build(heightAt)                  heightAt(x, z, fromY) -> the surface under (x, fromY, z), or null
 *   scene.add(trains.root)
 *   trains.update(dt, { center, ctx, holds })   holds: an array the closed crossings are written into
 */
import * as THREE from 'three';
import { mergeGeometries } from './carModels.js';

export const TRAIN_CONFIG = {
    STEP: 5,               // m between the line's height samples
    SPEED: 17,             // m/s (~38 mph, in town)
    REACH: 1400,           // m: a run starts and ends this far along the line from the player
    NEAR: 1200,            // m: a line this close to the player gets trains
    WAIT: [35, 80],        // s between trains
    FIRST: 12,             // s before the first one
    CLOSE: 280,            // m ahead of the engine a crossing closes
    CLEAR: 12,             // m behind the last wagon it opens
    HOLD: 7,               // m short of the track cars stop
    HORN_AT: 210,          // m ahead of a crossing the horn starts
    WAGONS: [14, 26],
    GAUGE_Y: 0.35          // rail top above the ground
};

const COL = {
    loco: 0x2c4170, stripe: 0xe8b51c, cab: 0x1a1a1a, frame: 0x222222, truck: 0x2a2a2a,
    box: [0xa4552f, 0x8a4128, 0x4f7896, 0x9a9a9a], hopper: [0xb4b7ba, 0x8a7a6e, 0x627a5e], tank: [0x3a3a3a, 0x555555, 0xe0e0e0],
    container: [0xb23a2a, 0x2a5aa0, 0x2f7a3a, 0xc9a227, 0xdedede]
};

const box = (w, h, l, x, y, z) => new THREE.BoxGeometry(w, h, l).translate(x, y, z);
const cyl = (r, l, x, y, z, seg = 16) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2).translate(x, y, z);

/** Two bogies with their wheels and the frame: what every vehicle stands on. Length along z, nose at -z. */
function underframe(parts, cols, len) {
    const tz = len / 2 - 2.6;
    for (const z of [-tz, tz]) {
        parts.push(box(2.3, 0.5, 3.0, 0, 0.75, z)); cols.push(COL.truck);
        for (const dz of [-0.9, 0.9]) for (const x of [-0.75, 0.75]) { parts.push(cyl(0.46, 0.14, 0, 0, 0, 12).rotateY(Math.PI / 2).translate(x, 0.46, z + dz)); cols.push(0x151515); }
    }
    parts.push(box(2.9, 0.35, len, 0, 1.2, 0)); cols.push(COL.frame);
    for (const z of [-len / 2 - 0.25, len / 2 + 0.25]) { parts.push(box(0.35, 0.3, 0.5, 0, 1.05, z)); cols.push(0x111111); }   // couplers
}

/** A six-axle road diesel. */
function locoGeometry() {
    const L = 22, parts = [], cols = [];
    underframe(parts, cols, L);
    parts.push(box(2.6, 2.7, 15.4, 0, 2.75, 2.6)); cols.push(COL.loco);                  // long hood
    parts.push(box(3.1, 2.9, 3.6, 0, 2.85, -6.4)); cols.push(COL.loco);                  // cab
    parts.push(box(3.1, 0.25, 3.8, 0, 4.4, -6.4)); cols.push(COL.cab);                   // cab roof
    parts.push(box(3.0, 1.6, 2.6, 0, 2.2, -9.4)); cols.push(COL.loco);                   // nose
    parts.push(box(3.02, 0.28, 2.62, 0, 2.6, -9.4)); cols.push(COL.stripe);
    parts.push(box(3.12, 0.28, L - 1, 0, 1.55, 0)); cols.push(COL.stripe);               // stripe down the side
    parts.push(box(2.9, 0.9, 0.05, 0, 3.75, -8.22)); cols.push(0x0c0f14);                // windscreen
    for (const s of [-1, 1]) { parts.push(box(0.05, 0.8, 1.6, s * 1.56, 3.7, -6.6)); cols.push(0x0c0f14); }
    parts.push(box(1.2, 0.5, 2.2, 0, 4.35, 4)); cols.push(0x333333);                     // radiator fans
    parts.push(box(0.5, 0.6, 0.5, 0, 4.4, -1.5)); cols.push(0x222222);                   // exhaust stack
    for (const x of [-0.6, 0.6]) { parts.push(box(0.3, 0.3, 0.06, x, 3.1, -10.72)); cols.push(0xfff2c8); }   // ditch lights
    parts.push(box(0.45, 0.3, 0.06, 0, 4.15, -8.25)); cols.push(0xfff2c8);               // headlight
    return { geo: mergeGeometries(parts, cols), len: L };
}

function wagonGeometry(kind, rand) {
    const parts = [], cols = [];
    const pick = (a) => a[Math.floor(rand() * a.length)];
    let L = 17;
    if (kind === 'box') {
        L = 17.5; underframe(parts, cols, L);
        const c = pick(COL.box);
        parts.push(box(3.0, 3.4, L, 0, 3.1, 0)); cols.push(c);
        for (const s of [-1, 1]) { parts.push(box(0.06, 2.9, 3.2, s * 1.52, 2.95, 0)); cols.push(new THREE.Color(c).multiplyScalar(0.75).getHex()); }  // doors
        parts.push(box(3.04, 0.12, L + 0.02, 0, 4.82, 0)); cols.push(0x3a3a3a);
    } else if (kind === 'hopper') {
        L = 16; underframe(parts, cols, L);
        const c = pick(COL.hopper);
        parts.push(box(3.0, 2.5, L - 1.2, 0, 3.1, 0)); cols.push(c);
        for (const z of [-4, 0, 4]) { parts.push(box(2.2, 1.0, 2.6, 0, 1.4, z)); cols.push(c); }
        parts.push(box(2.6, 0.12, L - 1.6, 0, 4.36, 0)); cols.push(0x2b2b2b);
    } else if (kind === 'tank') {
        L = 18; underframe(parts, cols, L);
        const c = pick(COL.tank);
        parts.push(cyl(1.45, L - 2.2, 0, 2.95, 0, 20)); cols.push(c);
        for (const z of [-(L - 2.2) / 2, (L - 2.2) / 2]) { parts.push(new THREE.SphereGeometry(1.45, 16, 8).scale(1, 1, 0.35).translate(0, 2.95, z)); cols.push(c); }
        parts.push(new THREE.CylinderGeometry(0.45, 0.45, 0.4, 10).translate(0, 4.45, 0)); cols.push(0x444444);      // dome
    } else {
        L = 19; underframe(parts, cols, L);
        const n = rand() < 0.5 ? 2 : 1;
        for (let i = 0; i < n; i++) {
            const cl = n === 2 ? 6 : 12.2, z = n === 2 ? (i ? 3.2 : -3.2) : 0;
            parts.push(box(2.5, 2.6, cl, 0, 2.7, z)); cols.push(pick(COL.container));
            if (rand() < 0.5) { parts.push(box(2.5, 2.6, cl, 0, 5.3, z)); cols.push(pick(COL.container)); }   // double stack
        }
    }
    return { geo: mergeGeometries(parts, cols), len: L };
}

/** Deterministic random for a train's make-up. */
function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** A train horn: five sawtooth reeds tuned to a chord, through a panner at the engine. */
class TrainSound {
    constructor(ctx) {
        this.ctx = ctx;
        const panner = (ref) => {
            const p = ctx.createPanner();
            p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1;
            p.connect(ctx.destination);
            return p;
        };
        this.hornPan = panner(30);
        this.horn = ctx.createGain();
        this.horn.gain.value = 0;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 2400;
        this.horn.connect(lp); lp.connect(this.hornPan);
        this.oscs = [];
        for (const f of [277.2, 329.6, 370, 440, 554.4]) {
            const o = ctx.createOscillator();
            o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 12;
            const g = ctx.createGain(); g.gain.value = 0.07;
            o.connect(g); g.connect(this.horn); o.start();
            this.oscs.push(o);
        }
        // the engine's drone and the wheels on the rails: filtered noise with a clack
        this.rumblePan = panner(20);
        const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        let b = 0;
        for (let i = 0; i < len; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6; }
        this.noise = ctx.createBufferSource();
        this.noise.buffer = buf; this.noise.loop = true;
        const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 260;
        this.rumble = ctx.createGain(); this.rumble.gain.value = 0;
        this.noise.connect(nf); nf.connect(this.rumble); this.rumble.connect(this.rumblePan);
        this.noise.start();
        this.diesel = ctx.createOscillator(); this.diesel.type = 'square'; this.diesel.frequency.value = 38;
        const dg = ctx.createGain(); dg.gain.value = 0.05;
        const df = ctx.createBiquadFilter(); df.type = 'lowpass'; df.frequency.value = 140;
        this.diesel.connect(df); df.connect(dg); dg.connect(this.hornPan); this.diesel.start();
        this.dieselGain = dg;
        this.busyUntil = 0;
    }

    /** Sounds the crossing pattern (long, long, short, long) unless the horn is already going. */
    crossing(level = 0.55) {
        const t = this.ctx.currentTime;
        if (this.busyUntil > t + 1.5) return;
        const t0 = Math.max(t, this.busyUntil + 0.4);
        for (const [a, b] of [[0, 2.2], [2.8, 5.0], [5.5, 6.2], [6.7, 10.2]]) {
            this.horn.gain.setTargetAtTime(level, t0 + a, 0.05);
            this.horn.gain.setTargetAtTime(0, t0 + b, 0.09);
        }
        this.busyUntil = t0 + 10.2;
    }

    place(engine, near, running, t) {
        const set = (p, v) => {
            p.positionX.setTargetAtTime(v.x, t, 0.05); p.positionY.setTargetAtTime(v.y + 3, t, 0.05); p.positionZ.setTargetAtTime(v.z, t, 0.05);
        };
        set(this.hornPan, engine);
        set(this.rumblePan, near);
        this.rumble.gain.setTargetAtTime(running ? 0.5 : 0, t, 0.3);
        this.dieselGain.gain.setTargetAtTime(running ? 0.05 : 0, t, 0.3);
    }
}

export class Trains {
    constructor(data) {
        this.root = new THREE.Group();
        this.root.name = 'trains';
        this.lines = (data && data.lines) || [];
        this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
        this.run = null;           // the train out now
        this.wait = TRAIN_CONFIG.FIRST;
        this.dir = 1;
        this.count = 0;
        this.sound = null;
        this.built = false;
    }

    /** Resamples each line every STEP m and sets it on the ground (and its bridges). */
    build(heightAt) {
        const C = TRAIN_CONFIG;
        for (const line of this.lines) {
            const P = [];
            for (let i = 0; i < line.pts.length; i += 2) P.push([line.pts[i] / 10, line.pts[i + 1] / 10]);
            const X = [], Z = [];
            for (let k = 1; k < P.length; k++) {
                const [ax, az] = P[k - 1], [bx, bz] = P[k], l = Math.hypot(bx - ax, bz - az);
                const n = Math.max(1, Math.round(l / C.STEP));
                for (let j = k === 1 ? 0 : 1; j <= n; j++) { X.push(ax + ((bx - ax) * j) / n); Z.push(az + ((bz - az) * j) / n); }
            }
            const Y = new Float32Array(X.length);
            let prev = heightAt ? heightAt(X[0], Z[0], 300) : 0;
            if (prev === null) prev = 0;
            for (let i = 0; i < X.length; i++) {
                // a few metres over the last sample: onto bridges, never up onto one crossing overhead
                const y = heightAt ? heightAt(X[i], Z[i], prev + 3) : 0;
                const want = y === null ? prev : y;
                prev = Y[i] = prev + Math.max(-0.35, Math.min(0.35, want - prev));    // no steeper than 7%
            }
            line.X = X; line.Z = Z; line.Y = Y;
            line.len = (X.length - 1) * C.STEP;     // (resampled steps are ~STEP long)
            line.cross = line.crossings.map(([x, z]) => ({ x: x / 10, z: z / 10, s: this._nearestS(line, x / 10, z / 10), honked: false, hold: C.HOLD }));
        }
        this.built = true;
    }

    _nearestS(line, x, z) {
        let best = 0, bd = Infinity;
        for (let i = 0; i < line.X.length; i++) {
            const d = (line.X[i] - x) ** 2 + (line.Z[i] - z) ** 2;
            if (d < bd) { bd = d; best = i; }
        }
        return best * TRAIN_CONFIG.STEP;
    }

    _at(line, s, out) {
        const f = Math.max(0, Math.min(line.X.length - 1.001, s / TRAIN_CONFIG.STEP)), i = Math.floor(f), t = f - i;
        out.x = line.X[i] + (line.X[i + 1] - line.X[i]) * t;
        out.z = line.Z[i] + (line.Z[i + 1] - line.Z[i]) * t;
        out.y = line.Y[i] + (line.Y[i + 1] - line.Y[i]) * t;
        return out;
    }

    /** Puts the next train on the line nearest the player, if one is near enough. */
    _start(center) {
        const C = TRAIN_CONFIG;
        let line = null, sNear = 0, bd = C.NEAR;
        for (const l of this.lines) {
            if (!l.X) continue;
            for (let i = 0; i < l.X.length; i += 4) {
                const d = Math.hypot(l.X[i] - center.x, l.Z[i] - center.z);
                if (d < bd) { bd = d; line = l; sNear = i * C.STEP; }
            }
        }
        if (!line) return;
        this.dir = -this.dir;
        const d = this.dir;
        const rand = rng(++this.count * 7919);
        const cars = [{ ...locoGeometry(), kind: 'loco' }];
        if (rand() < 0.6) cars.push({ ...locoGeometry(), kind: 'loco' });
        const kinds = ['box', 'hopper', 'tank', 'container'];
        const n = C.WAGONS[0] + Math.floor(rand() * (C.WAGONS[1] - C.WAGONS[0]));
        let block = kinds[Math.floor(rand() * 4)];
        for (let i = 0; i < n; i++) {
            if (rand() < 0.3) block = kinds[Math.floor(rand() * 4)];      // freight comes in blocks of the same kind
            cars.push({ ...wagonGeometry(block, rand), kind: block });
        }
        let off = 0;
        for (const c of cars) {
            c.off = off; off += c.len + 0.9;
            c.mesh = new THREE.Mesh(c.geo, this.material);
            c.mesh.castShadow = true;
            c.mesh.rotation.order = 'YXZ';
            c.mesh.matrixAutoUpdate = true;
            this.root.add(c.mesh);
        }
        const s0 = Math.max(0, Math.min(line.len, sNear - d * C.REACH));
        const s1 = Math.max(0, Math.min(line.len, sNear + d * C.REACH));
        for (const x of line.cross) x.honked = false;
        this.run = { line, cars, length: off, d, s: s0, end: s1 + d * off, speed: C.SPEED };
    }

    _end() {
        for (const c of this.run.cars) { this.root.remove(c.mesh); c.geo.dispose(); }
        this.run = null;
        this.wait = TRAIN_CONFIG.WAIT[0] + Math.random() * (TRAIN_CONFIG.WAIT[1] - TRAIN_CONFIG.WAIT[0]);
    }

    /**
     * @param {number} dt
     * @param {{ center: {x, z}, ctx?: AudioContext, holds?: Array }} o
     */
    update(dt, { center, ctx = null, holds = null }) {
        const C = TRAIN_CONFIG;
        if (holds) holds.length = 0;
        if (!this.built) return;
        if (!this.run) {
            if (this.sound) this.sound.place(center, center, false, this.sound.ctx.currentTime);
            if ((this.wait -= dt) <= 0) {
                this._start(center);
                if (!this.run) this.wait = 5;
            }
            return;
        }
        const R = this.run, line = R.line, d = R.d;
        R.s += d * R.speed * dt;
        if (d * (R.s - R.end) > 0) { this._end(); return; }

        const a = _a, b = _b;
        let near = null, nd = Infinity;
        for (const c of R.cars) {
            const front = R.s - d * c.off, back = front - d * c.len;
            const inLine = (s) => s >= 0 && s <= line.len;
            c.mesh.visible = inLine(front) || inLine(back);
            if (!c.mesh.visible) continue;
            const fz = front - d * 2.6, bz = back + d * 2.6;       // the bogies
            this._at(line, fz, a); this._at(line, bz, b);
            c.mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + C.GAUGE_Y, (a.z + b.z) / 2);
            const dx = a.x - b.x, dz = a.z - b.z, h = Math.hypot(dx, dz) || 1;
            c.mesh.rotation.y = Math.atan2(-dx, -dz);
            c.mesh.rotation.x = Math.atan2(a.y - b.y, h);
            const cd = Math.hypot(c.mesh.position.x - center.x, c.mesh.position.z - center.z);
            if (cd < nd) { nd = cd; near = c.mesh.position; }
        }

        // crossings: closed from CLOSE ahead of the engine until CLEAR behind the last wagon; the horn for each
        for (const x of line.cross) {
            const ahead = d * (x.s - R.s);                 // m from the engine's nose to the crossing (< 0: passed)
            if (holds && ahead < C.CLOSE && ahead > -(R.length + C.CLEAR)) holds.push(x);
            if (!x.honked && ahead > 0 && ahead < C.HORN_AT) {
                x.honked = true;
                if (this.sound) this.sound.crossing();
            }
        }

        if (ctx && ctx.state === 'running') {
            if (!this.sound) this.sound = new TrainSound(ctx);
            const engine = R.cars[0].mesh.position;
            this.sound.place(engine, near || engine, nd < 400, ctx.currentTime);
        }
    }

    /** For debugging: where the train is and which crossings are shut. */
    stats() {
        const R = this.run;
        if (!R) return { running: false, wait: +this.wait.toFixed(1) };
        const e = R.cars[0].mesh.position;
        return { running: true, line: R.line.name, s: Math.round(R.s), dir: R.d, cars: R.cars.length, engine: [Math.round(e.x), Math.round(e.z)] };
    }

    /** For debugging: sends the next train now. */
    send(center) {
        if (this.run) this._end();
        this.wait = 0;
        this._start(center);
        return this.stats();
    }
}

const _a = { x: 0, y: 0, z: 0 }, _b = { x: 0, y: 0, z: 0 };
