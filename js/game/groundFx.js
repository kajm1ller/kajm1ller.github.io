/**
 * js/game/groundFx.js
 *
 * What tyres (and feet) throw up off the ground: clods, torn grass and dust off the road, spray off a wet one, water out of
 * the puddles (wetGround.js puddleAt), drops bursting where the rain lands round you; and what that sounds like from your car.
 *
 *   const fx = new GroundFx(scene);
 *   fx.update(dt, { cars: [yours, ...near ones], mine, soft(x, z) -> true off the road, ground(x, z, y), wet, rain, eye, inside, audioCtx, walker })
 *   surfaceGrip(soft, wet) -> how much of a dry road's grip there is
 */
import * as THREE from 'three';
import { ParticlePool } from './impacts.js';
import { puddleAt } from './wetGround.js';

const DIRT = new THREE.Color(0x4a3420), MUD = new THREE.Color(0x2c1f14), BLADE = new THREE.Color(0x41671f), DUST = new THREE.Color(0x9a835f),
    WATER = new THREE.Color(0xb4c2cc), SPRAY = new THREE.Color(0xaab4bc);
const R = (a, b) => a + Math.random() * (b - a);

export function surfaceGrip(soft, wet) {
    return soft ? 0.82 - 0.12 * wet : 1 - 0.1 * wet;
}

/** Particles thrown per second by one tyre at `speed` m/s, slipping by `slip` (0..1). */
export function throwRate(soft, wet, speed, slip) {
    const s = Math.max(0, speed - 1.5);
    if (soft) return Math.min(95, s * 4 + slip * 50);
    return wet > 0.25 ? Math.min(45, Math.max(0, speed - 5) * 2 * wet) : 0;
}

function dotTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.75)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

export class GroundFx {
    constructor(scene) {
        const dot = dotTexture();
        // (noFloor: they end by their life; the pools' own floor is y = 0, which most of Ohio isn't at)
        this.bits = new ParticlePool(scene, dot, { capacity: 700, gravity: 9.8, drag: 0.3, noFloor: true });
        this.puffs = new ParticlePool(scene, dot, { capacity: 420, gravity: -0.25, drag: 1.4, grow: 1.5, noFloor: true });
        this.bits.points.name = 'ground_bits';
        this.puffs.points.name = 'ground_puffs';
        this.state = new WeakMap();      // car -> { owed: [per tyre], pool: [was in a puddle] }
        this.count = { clod: 0, dust: 0, spray: 0, splash: 0, drop: 0 };
        this.stepT = 0;
        this.sound = null;
        this.splashT = 0;
    }

    _splash(x, y, z, k, vx, vz) {
        this.count.splash++;
        for (let i = 0, n = Math.round(6 + 16 * k); i < n; i++) {
            const a = Math.random() * 6.283, s = R(0.6, 1.4 + 3.2 * k);
            this.bits.emit(x, y + 0.04, z, Math.cos(a) * s + vx * 0.25, R(1, 1.6 + 2.6 * k), Math.sin(a) * s + vz * 0.25, R(0.025, 0.07), R(0.35, 0.7), 0.7, WATER);
        }
        if (k > 0.3) for (let i = 0; i < 4; i++) this.puffs.emit(x, y + 0.2, z, vx * 0.2 + R(-1, 1), R(0.6, 1.6), vz * 0.2 + R(-1, 1), R(0.3, 0.6), R(0.4, 0.8), 0.16, SPRAY);
    }

    update(dt, o) {
        const wet = o.wet || 0;
        this.splashT -= dt;
        let mySoft = false, mySpeed = 0;
        for (const v of o.cars) {
            if (!v || !v.position || v.isPlane || (v.flight && v.flight.on)) continue;
            let vx = v.velocity ? v.velocity.x : 0, vz = v.velocity ? v.velocity.y : 0;
            if (!vx && !vz && v.speed) { vx = -Math.sin(v.yaw || 0) * v.speed; vz = -Math.cos(v.yaw || 0) * v.speed; }
            const speed = Math.hypot(vx, vz), mine = v === o.mine;
            let S = this.state.get(v);
            if (!S) this.state.set(v, S = { owed: [0, 0, 0, 0], pool: [0, 0, 0, 0] });
            // the wheels spinning in place or sliding dig in too
            const slip = Math.min(1, (v.tyreSlip || 0) + (v.inputHandbrake && speed > 1 ? 0.7 : 0) + (mine && v.inputThrottle > 0.6 && speed < 5 && speed > 0.2 ? 0.5 : 0));
            if (speed < 1 && slip < 0.1) continue;
            const yaw = v.yaw || 0, sin = Math.sin(yaw), cos = Math.cos(yaw), hw = (v.width || 1.9) * 0.42, hl = (v.length || 4.5) * 0.3;
            for (let i = 0; i < 4; i++) {
                const lx = i & 1 ? hw : -hw, lz = i < 2 ? -hl : hl;        // (front pair first; forward is -z)
                const x = v.position.x + lx * cos + lz * sin, z = v.position.z - lx * sin + lz * cos;
                const soft = o.soft(x, z), rear = i > 1;
                if (mine && rear) { mySoft = mySoft || soft; mySpeed = speed; }
                const pool = !soft && wet > 0.1 ? puddleAt(x, z) : 0;
                const y = o.ground(x, z, v.position.y + 0.5);
                if (pool > 0.35 && S.pool[i] <= 0.35 && speed > 1.5) {
                    this._splash(x, y, z, Math.min(1, speed / 16), vx, vz);
                    if (mine) this._splashSound(o.audioCtx, Math.min(1, speed / 16));
                }
                S.pool[i] = pool;
                S.owed[i] += dt * throwRate(soft, wet, speed, slip) * (rear ? 1 : 0.45) * (pool > 0.35 ? 2.2 : 1);
                while (S.owed[i] >= 1) {
                    S.owed[i]--;
                    // thrown back off the tread (at most about the car's own speed), a little up and out
                    const back = R(0.1, 0.45) * Math.max(speed, slip * 9), bx = sin * back, bz = cos * back;
                    if (soft) {
                        const blade = Math.random() < 0.4;
                        this.count.clod++;
                        this.bits.emit(x, y + 0.15, z, bx + vx * 0.35 + R(-1.3, 1.3), R(1.8, 3.4 + Math.min(3.2, back * 0.35)), bz + vz * 0.35 + R(-1.3, 1.3),
                            blade ? R(0.05, 0.1) : R(0.06, 0.15 + 0.07 * slip), R(0.6, 1.2), 1, blade ? BLADE : wet > 0.4 ? MUD : DIRT);
                        if (wet < 0.4 && Math.random() < 0.6) {
                            this.count.dust++;
                            this.puffs.emit(x, y + 0.45, z, vx * 0.3 + R(-0.7, 0.7), R(0.6, 1.6), vz * 0.3 + R(-0.7, 0.7), R(0.6, 1.1), R(0.9, 1.8), 0.24 + 0.14 * slip, DUST);
                        }
                    } else {
                        this.count.spray++;
                        this.puffs.emit(x + bx * 0.05, y + 0.15, z + bz * 0.05, vx * 0.45 + R(-0.6, 0.6), R(0.4, 1.3), vz * 0.45 + R(-0.6, 0.6), R(0.25, 0.5), R(0.35, 0.8), 0.05 + 0.09 * Math.min(1, speed / 28), SPRAY);
                        if (Math.random() < 0.35) this.bits.emit(x, y + 0.08, z, bx + vx * 0.4 + R(-0.7, 0.7), R(0.8, 2.2), bz + vz * 0.4 + R(-0.7, 0.7), R(0.02, 0.04), R(0.3, 0.6), 0.5, WATER);
                    }
                }
            }
        }
        // Feet in the puddles
        const w = o.walker;
        this.stepT -= dt;
        if (w && w.speed > 0.8 && this.stepT <= 0 && wet > 0.1 && !o.inside && !o.soft(w.x, w.z)) {
            const pool = puddleAt(w.x, w.z);
            if (pool > 0.35) {
                this.stepT = w.speed > 4 ? 0.28 : 0.45;
                this._splash(w.x, w.y, w.z, w.speed > 4 ? 0.3 : 0.12, 0, 0);
                this._splashSound(o.audioCtx, 0.18);
            }
        }
        // The rain landing round you
        if (o.rain > 0.05 && !o.inside && o.eye) {
            for (let i = 0, n = Math.min(6, 1 + Math.floor(o.rain * 5 * dt * 60)); i < n; i++) {
                const a = Math.random() * 6.283, d = 1.2 + Math.sqrt(Math.random()) * 11, x = o.eye.x + Math.cos(a) * d, z = o.eye.z + Math.sin(a) * d;
                const y = o.ground(x, z, o.eye.y);
                if (!Number.isFinite(y) || o.eye.y - y > 6 || o.soft(x, z)) continue;
                this.count.drop++;
                for (let k = 0; k < 2; k++) this.bits.emit(x, y + 0.02, z, R(-0.5, 0.5), R(0.7, 1.3), R(-0.5, 0.5), R(0.012, 0.022), 0.2, 0.55, WATER);
            }
        }
        this.bits.update(dt);
        this.puffs.update(dt);
        this._rolling(o.audioCtx, o.mine && !o.quiet ? mySpeed : 0, mySoft, wet);
        this.mySoft = mySoft;
    }

    _noise(ctx) {
        if (this._buf) return this._buf;
        const b = this._buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
    }

    _splashSound(ctx, k) {
        if (!ctx || ctx.state !== 'running' || this.splashT > 0) return;
        this.splashT = 0.12;
        const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), len = 0.25 + 0.4 * k;
        s.buffer = this._noise(ctx);
        f.type = 'bandpass'; f.Q.value = 0.6;
        f.frequency.setValueAtTime(700 + 900 * k, t);
        f.frequency.exponentialRampToValueAtTime(2600, t + len);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.05 + 0.28 * k, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        s.connect(f); f.connect(g); g.connect(ctx.destination);
        s.start(t, Math.random()); s.stop(t + len + 0.05);
    }

    /** Your own tyres: a low rumble over earth, a hiss on a wet road. */
    _rolling(ctx, speed, soft, wet) {
        const want = speed < 1 ? 0 : soft ? Math.min(0.2, 0.03 + speed * 0.008) : wet > 0.2 ? Math.min(0.09, (speed - 3) * 0.0045 * wet) : 0;
        if (!this.sound) {
            if (!ctx || ctx.state !== 'running' || want <= 0) return;
            const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
            s.buffer = this._noise(ctx); s.loop = true;
            g.gain.value = 0;
            s.connect(f); f.connect(g); g.connect(ctx.destination);
            s.start();
            this.sound = { ctx, f, g, kind: '' };
        }
        const S = this.sound, kind = soft ? 'soft' : 'wet';
        if (S.kind !== kind && want > 0) { S.kind = kind; S.f.type = soft ? 'lowpass' : 'highpass'; S.f.frequency.value = soft ? 260 : 2400; }
        S.g.gain.setTargetAtTime(Math.max(0, want), S.ctx.currentTime, 0.12);
    }
}
