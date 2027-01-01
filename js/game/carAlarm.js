/**
 * js/game/carAlarm.js
 *
 * Car alarms and the key fob. Someone else's parked car knocked, kicked, shot at or broken into goes off: every corner
 * flashing and one of a few alarm patterns, until it gives up (or its battery does). The fob (P, on foot) locks or unlocks
 * the car you were last in with a chirp and a flash of its lamps, which is also how you find it in a car park.
 *
 *   const alarms = new CarAlarms({ audio, lamps });
 *   alarms.set(v, hit)      hit 0..1: whether it's enough to set it off depends on the car
 *   alarms.fob(v, lock)     alarms.update(dt, camera)
 */
import { isOldCar } from './carHandling.js';

export const ALARM = { TIME: [14, 26], HEARD: 110, MAX: 4 };
/** Has an alarm: modern enough, still got its electrics. */
export const hasAlarm = (v) => !!v && !v.isPlane && !v.burnt && !v.wrecked && !isOldCar(v.modelId) && !['minitruck', 'hearse', 'skimmer'].includes(v.modelId) &&
    !(v.mech && v.mech.parts.battery && v.mech.parts.battery.cond <= 0);

/** What an alarm's horn does at t s into it: [on 0..1, Hz]. */
export function alarmTone(kind, t) {
    if (kind === 0) return [t % 0.9 < 0.45 ? 1 : 0, 440];                                   // the horn itself, over and over
    if (kind === 1) return [1, 700 + 700 * ((t * 2.2) % 1)];                                // whoops
    if (kind === 2) return [t % 0.25 < 0.13 ? 1 : 0, 1250];                                 // fast chirps
    // the one that goes through the lot of them
    const n = Math.floor(t / 2.4) % 3, u = t % 2.4;
    return n === 0 ? [1, 900 + 400 * Math.sin(u * 9)] : n === 1 ? [u % 0.3 < 0.16 ? 1 : 0, 1100] : [1, 1500 - 800 * ((u * 1.6) % 1)];
}

export class CarAlarms {
    constructor({ audio, lamps }) { this.audio = audio; this.lamps = lamps; this.on = []; this.count = 0; }

    set(v, hit = 1) {
        if (!hasAlarm(v) || v.isPlayer || this.on.some((a) => a.v === v) || this.on.length >= ALARM.MAX) return false;
        if (v.alarmDone && performance.now() - v.alarmDone < 25000) return false;
        if (Math.random() > 0.25 + hit) return false;
        const T = ALARM.TIME[0] + Math.random() * (ALARM.TIME[1] - ALARM.TIME[0]), kind = Math.floor(Math.random() * 4);
        const a = { v, t: 0, T, kind, sound: null };
        this.on.push(a);
        this.count++;
        this.lamps.blink(v, T, kind === 2 ? 2.6 : 1.7);
        return true;
    }

    stop(v) {
        for (let i = this.on.length - 1; i >= 0; i--) if (this.on[i].v === v) {
            const a = this.on[i];
            if (a.sound) { const t = a.sound.ctx.currentTime; a.sound.g.gain.setTargetAtTime(0, t, 0.01); a.sound.osc.stop(t + 0.1); a.sound.osc2.stop(t + 0.1); a.sound = null; }
            this.lamps.blink(v, 0);
            v.alarmDone = performance.now();
            this.on.splice(i, 1);
        }
    }

    _sound(a) {
        const ctx = this.audio();
        if (!ctx || ctx.state !== 'running') return null;
        const osc = ctx.createOscillator(), osc2 = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter(), p = ctx.createPanner();
        osc.type = 'sawtooth'; osc2.type = 'square';
        g.gain.value = 0;
        lp.type = 'bandpass'; lp.frequency.value = 1700; lp.Q.value = 0.5;
        p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 7; p.rolloffFactor = 1.2;
        const q = a.v.position;
        p.positionX.value = q.x; p.positionY.value = (q.y || 0) + 0.8; p.positionZ.value = q.z;
        osc.connect(lp); osc2.connect(lp); lp.connect(g); g.connect(p); p.connect(ctx.destination);
        osc.start(); osc2.start();
        return { ctx, osc, osc2, g, lp };
    }

    update(dt, cam) {
        for (const a of this.on.slice()) {
            a.t += dt;
            const d = Math.hypot(a.v.position.x - cam.x, a.v.position.z - cam.z);
            if (a.t > a.T || a.v.burnt || a.v.wrecked || a.v.isPlayer || d > ALARM.HEARD * 2) { this.stop(a.v); continue; }
            if (!a.sound && d < ALARM.HEARD) a.sound = this._sound(a);
            if (!a.sound) continue;
            const t = a.sound.ctx.currentTime, [k, f] = alarmTone(a.kind, a.t);
            a.sound.osc.frequency.setTargetAtTime(f, t, 0.006);
            a.sound.osc2.frequency.setTargetAtTime(a.kind === 0 ? f * 1.26 : f * 1.005, t, 0.006);
            a.sound.g.gain.setTargetAtTime(k * 0.13, t, 0.008);
        }
    }

    /** The remote: locks or unlocks `v`. */
    fob(v, lock, dist = 0) {
        this.stop(v);
        v.fobLocked = lock;
        this.lamps.blink(v, lock ? 0.34 : 0.72, 2.9);
        const ctx = this.audio();
        if (!ctx || ctx.state !== 'running') return;
        const near = 1 / (1 + dist / 9);
        for (let i = 0; i < (lock ? 1 : 2); i++) {
            const t = ctx.currentTime + 0.12 + i * 0.17, o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'square'; o.frequency.setValueAtTime(2350, t); o.frequency.exponentialRampToValueAtTime(1900, t + 0.07);
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 * near, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
            o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.1);
        }
        // the bolts in the doors
        const t = ctx.currentTime + 0.05, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.05);
        g.gain.setValueAtTime(0.25 * near, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.08);
    }
}
