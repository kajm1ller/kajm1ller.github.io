/**
 * js/game/trafficAudio.js
 *
 * Engine sound for the cars around you: the nearest few running cars (traffic, cars pulled out of a parking space,
 * other people's) each get one voice from a small pool of EngineSounds (engineAudio.js: the same synthesized engine,
 * tyre roar and wind as your own car), placed at the car in 3D (a PannerNode per voice, the listener on the camera).
 * A car waiting at a light idles, one pulling away revs through its gears, one going by roars past with a Doppler
 * shift. Voices move to whichever cars are nearest, fading out and back in rather than jumping.
 * Each voice also plays the car's radio (one of `music`, muffled through the body: mostly bass), and a car keeps
 * its song and where it was in it, so driving past one again you hear the same song carry on.
 *
 *   const ta = new TrafficAudio(ctx, { voices: 6, music: [urls] });
 *   ta.update(cars, camera, excludeCar, dt)        each step
 */
import { EngineSound } from './engineAudio.js';
import { honkOnce, hornKind } from './horn.js';

const SOUND_SPEED = 343;

export class TrafficAudio {
    /** @param {AudioContext} ctx @param {{ voices?: number, range?: number }} opts */
    constructor(ctx, { voices = 6, range = 70, music = [] } = {}) {
        this.ctx = ctx;
        this.range = range;
        this.music = music;
        this.slots = [];
        for (let i = 0; i < voices; i++) {
            const panner = ctx.createPanner();
            panner.panningModel = 'equalpower';
            panner.distanceModel = 'inverse';
            panner.refDistance = 5;
            panner.rolloffFactor = 1.3;
            panner.maxDistance = range * 2;
            panner.connect(ctx.destination);
            const fade = ctx.createGain();
            fade.gain.value = 0;
            fade.connect(panner);
            const snd = new EngineSound(ctx, fade);
            snd.mute();
            this.slots.push({ snd, panner, fade, radio: music.length ? this._radio(fade) : null, car: null, releasedAt: -1, prev: null, radial: 0, accel: 0, shifts: 0 });
        }
        this._pick = 0;
        this._fwd = { x: 0, y: 0, z: -1 };
    }

    /** Whether a car should be heard: driven by someone (not a wreck), engine on (parked cars' are off; a drive-through queue's run). */
    static audible(v) {
        return !!v && !v.driverGone && !v.wrecked && v.engineOn !== false && !v.isPlane && !!v.position;
    }

    /**
     * @param {Array} cars every car that could be heard (traffic.vehicles and the like)
     * @param {THREE.Camera} camera the listener
     * @param {*} exclude the car the player is in (it has its own voice)
     * @param {number} dt seconds
     */
    update(cars, camera, exclude, dt) {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime;
        const cp = camera.position;
        this._listener(camera, t);

        // pick the nearest running cars every ~0.15 s; voices stay with a car while it's still among them
        this._pick -= dt;
        if (this._pick <= 0) {
            this._pick = 0.15;
            const r2 = this.range * this.range, near = [];
            for (const v of cars) {
                if (v === exclude || !TrafficAudio.audible(v)) continue;
                const dx = v.position.x - cp.x, dy = v.position.y - cp.y, dz = v.position.z - cp.z, d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < r2) near.push([d2, v]);
            }
            near.sort((a, b) => a[0] - b[0]);
            const want = new Set(near.slice(0, this.slots.length).map((n) => n[1]));
            for (const s of this.slots) if (s.car && !want.has(s.car)) this._release(s, t);
            for (const v of want) {
                if (this.slots.some((s) => s.car === v)) continue;
                // a voice that's free and faded right out (or the longest-free one)
                let best = null;
                for (const s of this.slots) if (!s.car && (!best || s.releasedAt < best.releasedAt)) best = s;
                if (!best || t - best.releasedAt < 0.25) continue;
                best.car = v;
                best.prev = null;
                best.radial = 0;
                best.accel = 0;
                for (const k of ['lastRpm', 'lastSpeed', 'gear', 'rpmEst', 'simulated']) best[k] = undefined;
                best.fade.gain.cancelScheduledValues(t);
                best.fade.gain.setValueAtTime(best.fade.gain.value, t);
                best.fade.gain.setTargetAtTime(1, t, 0.12);
                this._tuneIn(best, v, t);
            }
        }

        for (const s of this.slots) {
            const v = s.car;
            if (!v) continue;
            if (!TrafficAudio.audible(v)) { this._release(s, t); continue; }
            const p = v.position;
            this._place(s.panner, p, t);
            // the car's speed from its own movement (works for cars this game doesn't simulate too) and towards / away from you
            let speed = Math.abs(typeof v.getSpeed === 'function' ? v.getSpeed() : (v.speed || 0));
            if (s.prev && dt > 0) {
                const vx = (p.x - s.prev.x) / dt, vy = (p.y - s.prev.y) / dt, vz = (p.z - s.prev.z) / dt;
                if (!Number.isFinite(speed) || speed === 0) speed = Math.hypot(vx, vz);
                const dx = cp.x - p.x, dy = cp.y - p.y, dz = cp.z - p.z, d = Math.hypot(dx, dy, dz) || 1;
                const radial = (vx * dx + vy * dy + vz * dz) / d;           // + coming towards you
                if (Math.abs(radial) < 80) s.radial += (radial - s.radial) * Math.min(1, dt * 8);
            }
            s.prev = s.prev || { x: 0, y: 0, z: 0 };
            s.prev.x = p.x; s.prev.y = p.y; s.prev.z = p.z;
            const e = v.engineSpec || { idle: 800, redline: 6500, cyl: 4, sound: 'i4' };
            // A car whose own gearbox runs (rpm moves) is heard at its rpm; the AI's cars don't run one, so theirs is
            // worked out here from speed and how hard they're speeding up
            if (Number.isFinite(v.rpm) && s.lastRpm !== undefined && Math.abs(v.rpm - s.lastRpm) > 1) s.simulated = true;
            s.lastRpm = v.rpm;
            const accel = dt > 0 && s.lastSpeed !== undefined ? (speed - s.lastSpeed) / dt : 0;
            s.lastSpeed = speed;
            if (Math.abs(accel) < 15) s.accel += (accel - s.accel) * Math.min(1, dt * 3);
            let rpm, throttle, shiftCount;
            if (s.simulated) {
                rpm = v.rpm;
                throttle = Number.isFinite(v.throttleSmoothed) ? v.throttleSmoothed : (v.inputThrottle || 0);
                shiftCount = v.shiftCount;
            } else {
                ({ rpm, throttle } = this._gearbox(s, e, speed, v.maxForwardSpeed || 30));
                shiftCount = s.shifts;
            }
            throttle = Math.max(0, Math.min(1, throttle));
            // Doppler: the note rises as it comes and drops as it goes (pitch follows the firing frequency)
            rpm *= SOUND_SPEED / Math.max(200, SOUND_SPEED - s.radial);
            s.snd.update({
                running: true, rpm, idle: e.idle, redline: e.redline, cylinders: e.cyl, voice: e.sound,
                throttle, speed, inside: false, shiftCount
            }, dt);
        }
    }

    /**
     * Revs for a car that has no gearbox of its own: the model's gears (each the fraction of top speed it runs up to),
     * high in the gear when it's speeding up and low when cruising, idle when stopped; a gear change counts a shift
     * (the engine note dips). Throttle from how hard it's accelerating.
     */
    _gearbox(s, e, speed, top) {
        const gears = e.gears || [0.22, 0.4, 0.6, 0.8, 1.0];
        const frac = Math.min(1, speed / Math.max(5, top));
        let g = 0;
        while (g < gears.length - 1 && frac > gears[g] * (s.gear > g ? 0.92 : 1)) g++;   // (changes down a little lower: no hunting)
        if (s.gear !== undefined && g !== s.gear && speed > 1) s.shifts = (s.shifts || 0) + 1;
        s.gear = g;
        const lo = g ? gears[g - 1] : 0, within = Math.max(0, Math.min(1, (frac - lo) / Math.max(0.01, gears[g] - lo)));
        const throttle = Math.max(0.12, Math.min(1, 0.25 + s.accel / 2.5));
        const load = Math.max(0, Math.min(1, s.accel / 2.5));
        const band = 0.12 + within * (0.35 + 0.35 * load);                               // fraction of idle..redline
        const target = speed < 0.4 ? e.idle : e.idle + (e.redline - e.idle) * band;
        s.rpmEst = s.rpmEst === undefined ? target : s.rpmEst + (target - s.rpmEst) * 0.15;
        return { rpm: s.rpmEst, throttle: speed < 0.4 ? 0 : throttle };
    }

    /** Car `v` sounds its horn ('tap' | 'double' | 'long' | 'angry'), from where it is. */
    honk(v, pattern = 'tap') {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running' || !v || !v.position) return;
        const panner = ctx.createPanner();
        panner.panningModel = 'equalpower';
        panner.distanceModel = 'inverse';
        panner.refDistance = 6;
        panner.rolloffFactor = 1.1;
        this._place(panner, v.position, ctx.currentTime);
        panner.connect(ctx.destination);
        const len = honkOnce(ctx, panner, pattern, hornKind(v), 0.24);
        setTimeout(() => { try { panner.disconnect(); } catch (e) { /* gone */ } }, (len + 0.5) * 1000);
    }

    /** For debugging: what each voice is on (distance, speed, rpm, level). */
    stats(camera) {
        return this.slots.map((s) => (s.car ? {
            d: camera ? Math.round(s.car.position.distanceTo(camera.position)) : null,
            speed: +(Math.abs(s.car.getSpeed ? s.car.getSpeed() : 0)).toFixed(1), rpm: Math.round(s.simulated ? s.car.rpm : s.rpmEst || 0), gear: s.simulated ? null : s.gear,
            voice: s.snd.voiceId, level: +s.snd.engineGain.gain.value.toFixed(3), fade: +s.fade.gain.value.toFixed(2)
        } : null));
    }

    /** A car radio heard from outside: element -> bass lift -> low-pass (the body and glass) -> level -> the voice's fade. */
    _radio(out) {
        if (typeof Audio === 'undefined') return null;
        const ctx = this.ctx, el = new Audio();
        el.preload = 'none';
        el.loop = true;
        const shelf = ctx.createBiquadFilter();
        shelf.type = 'lowshelf'; shelf.frequency.value = 120; shelf.gain.value = 6;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 0.8;
        const gain = ctx.createGain();
        gain.gain.value = 0.3;
        ctx.createMediaElementSource(el).connect(shelf).connect(lp).connect(gain).connect(out);
        return { el, url: null };
    }

    /** Puts car `v`'s song on the slot's radio, at the point it has got to (each car picks a song and a start once). */
    _tuneIn(s, v, t) {
        const r = s.radio;
        if (!r) return;
        if (!v._radio) v._radio = { url: this.music[Math.floor(Math.random() * this.music.length)], t0: t - Math.random() * 200 };
        r.car = v;
        const seek = () => { const d = r.el.duration; if (r.car._radio && Number.isFinite(d) && d > 0) r.el.currentTime = (this.ctx.currentTime - r.car._radio.t0) % d; };
        if (r.url !== v._radio.url) {
            r.url = v._radio.url;
            r.el.src = r.url;
            r.el.addEventListener('loadedmetadata', seek, { once: true });
        } else seek();
        r.el.play().catch(() => {});
    }

    _release(s, t) {
        s.car = null;
        // the radio stops once the fade has taken it out (unless the voice went straight to another car)
        if (s.radio) setTimeout(() => { if (!s.car) s.radio.el.pause(); }, 500);
        s.releasedAt = t;
        s.fade.gain.cancelScheduledValues(t);
        s.fade.gain.setValueAtTime(s.fade.gain.value, t);
        s.fade.gain.setTargetAtTime(0, t, 0.08);
        s.snd.mute();
    }

    _place(panner, p, t) {
        if (panner.positionX) {
            panner.positionX.setTargetAtTime(p.x, t, 0.02);
            panner.positionY.setTargetAtTime(p.y + 0.5, t, 0.02);
            panner.positionZ.setTargetAtTime(p.z, t, 0.02);
        } else panner.setPosition(p.x, p.y + 0.5, p.z);
    }

    _listener(camera, t) {
        const L = this.ctx.listener, p = camera.position;
        const e = camera.matrixWorld.elements;
        const fx = -e[8], fy = -e[9], fz = -e[10];                         // the camera looks down its -z
        if (L.positionX) {
            L.positionX.setTargetAtTime(p.x, t, 0.02); L.positionY.setTargetAtTime(p.y, t, 0.02); L.positionZ.setTargetAtTime(p.z, t, 0.02);
            L.forwardX.setTargetAtTime(fx, t, 0.02); L.forwardY.setTargetAtTime(fy, t, 0.02); L.forwardZ.setTargetAtTime(fz, t, 0.02);
            L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
        } else {
            L.setPosition(p.x, p.y, p.z);
            L.setOrientation(fx, fy, fz, 0, 1, 0);
        }
    }
}
