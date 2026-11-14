/**
 * js/game/flyingCar.js
 *
 * Cars whose model has `flies: true` (the Halcyon Skimmer, carModels.js), and any car the auto shop has fitted with lift
 * fans, a flight core and a flight computer (carSim.js flightSpec: its own top speed, climb, turning, ceiling; the core
 * drains as it flies and when it's flat the car sinks and lands). K with the engine on folds the wheels flat into lift
 * fans and it hovers; K again and it drops back onto its wheels, from wherever it is.
 *
 *   W / S      thrust forward / back         A / D      turn         Space / Shift      climb / descend
 *   O / Alt    rocket boosters (if fitted: `v.flight.push`, m/s on top of the speed)
 *
 * With control surfaces and wings (spec.glide) it flies like a plane once it's past STALL: A / D bank it (it turns
 * because it's banked, harder the steeper), Space / Shift pitch the nose up / down, it keeps its speed with the throttle
 * off and trades height for speed (a dive speeds it up, a climb slows it), so you can glide a long way on very little of
 * the core. Below STALL the fans take over again and it hovers.
 *
 * `stepFlight` replaces the tyres while `v.flight.on` (vehicle.js update): body-frame speed with a little sideways drift, a
 * hover held on the fans (let go of everything and it stays put), never lower than `MIN_AGL` over what's beneath it. Nobody
 * at the controls, it sinks and lands. `FlyingCars` is the look and sound: wheels folding, fans glowing, a turbine hum.
 */
import * as THREE from 'three';

export const FLIGHT = Object.freeze({
    MAX: 62, REV: 16,       // m/s forward, backward
    THRUST: 1.3, COAST: 0.5,// how fast the speed eases to what's asked, with the stick held / let go
    SIDE: 1.1,              // how fast sideways drift dies
    YAW: 1.5,               // rad/s
    CLIMB: 16,              // m/s
    MIN_AGL: 0.9,           // m over the ground
    CEILING: 500,
    FOLD: 1.4,              // wheels: s to fold... as a rate (per s)
    STALL: 16, PLANE: 10,   // m/s: gliding starts past STALL, and is all wings by STALL + PLANE
    G: 9.8
});
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const stateOf = (v) => v.flight || (v.flight = { on: false, k: 0, vy: 0, yr: 0, agl: 0, bank: 0, pitch: 0, g: 0, push: 0, load: 0.5, noPower: false });

/** Takes off (true) or drops onto its wheels (false). Returns whether it's flying now. */
export function setFlight(v, on) {
    const F = stateOf(v);
    if (on === F.on) return on;
    F.on = on;
    if (on) { F.vy = Math.max(F.vy, 3); F.yr = 0; F.bank = 0; F.pitch = 0; F.noPower = false; v.airborne = true; v.steerAngle = 0; return true; }
    // back on the tyres: vehicle.js's falling takes over
    v.airborne = true; v.vy = F.vy;
    v.groundPitch = v.groundRoll = 0;
    F.vy = 0;
    return false;
}

/** One step of flight. `ground(x, z, y)` is the height under it. */
export function stepFlight(v, dt, ground) {
    const F = v.flight, C = v.flightSpec || FLIGHT, s = Math.sin(v.yaw), c = Math.cos(v.yaw);
    const fx = -s, fz = -c, rx = c, rz = -s;
    let fwd = v.velocity.x * fx + v.velocity.y * fz, side = v.velocity.x * rx + v.velocity.y * rz;
    const flown = !!v.isPlayer && v.engineOn !== false, dead = !!F.noPower;
    const thr = flown && !dead ? (v.inputThrottle || 0) - (v.inputBrake || 0) : 0;
    const steer = flown ? v.inputSteer || 0 : 0;
    const up = flown ? (v.inputHandbrake ? 1 : 0) - (v.inputFloor ? 1 : 0) : -0.5;
    const push = F.push || 0, Gl = C.glide || null;
    // how much it's flying on its wings (0: hovering on the fans)
    const gk = Gl ? clamp((fwd - FLIGHT.STALL) / FLIGHT.PLANE, 0, 1) : 0;
    F.g = gk;
    // speed: thrust (rockets on top), and on the wings, gravity along the pitch and hardly any drag
    const want = (thr >= 0 ? thr * C.MAX : thr * C.REV) + push, prev = fwd;
    const rate = thr || push ? C.THRUST * (push ? 2.2 : 1) : C.COAST * (1 - 0.96 * gk);
    fwd += (want - fwd) * Math.min(1, dt * rate);
    if (gk > 0) fwd -= FLIGHT.G * Math.sin(F.pitch) * gk * dt;
    side *= Math.exp(-(C.SIDE + 2.5 * gk) * dt);
    const pace = Math.min(1, Math.abs(fwd) / C.MAX);
    // turning: on the fans it just yaws; on the wings it banks, and the bank turns it (g tan(bank) / v)
    F.bank += ((Gl ? steer * Gl.bank : 0) * (0.3 + 0.7 * gk) - F.bank) * Math.min(1, dt * 2.5);
    const yrHover = steer * C.YAW * (1 - 0.45 * pace);
    const yrPlane = 2 * FLIGHT.G * Math.tan(F.bank) / Math.max(fwd, 12);   // (twice what a real one would: a game turn)
    F.yr += (yrHover * (1 - gk) + yrPlane * gk - F.yr) * Math.min(1, dt * 5);
    v.yaw += F.yr * dt;
    // up and down: on the fans, climb / descend; on the wings, pitch the nose and it goes where it points, sinking a
    // little (less with better control surfaces); a dead core: only the wings hold it up
    F.pitch += ((Gl ? up * 0.5 * gk : 0) - F.pitch) * Math.min(1, dt * 2);
    const vyHover = dead ? -3 : up * C.CLIMB;
    const vyPlane = fwd * Math.sin(F.pitch) - (Gl ? 1.6 / Gl.lift : 0) - (dead ? 0.8 : 0);
    // an orbital drive lit (F.lift, m/s² straight up: vehicle.js): it climbs like a rocket, past where the fans have
    // air to push on; above that (CEILING) with the drive off, the fans give up: it sinks back, or falls from higher
    const thin = v.position.y - C.CEILING;
    if (F.lift) F.vy += F.lift * dt;
    else if (thin > 60) F.vy -= FLIGHT.G * dt;
    else F.vy += (Math.min(vyHover * (1 - gk) + vyPlane * gk, thin > 0 ? -2 : Infinity) - F.vy) * Math.min(1, dt * (2.5 + 1.5 * gk));
    F.liftT = clamp((F.liftT || 0) + (F.lift ? 0.5 : -0.8) * dt, 0, 1);
    // climbing that fast, the air holds it back (the same drag spaceWorld.js / orbit.js carry on with up there)
    if (F.lift || thin > 0) F.vy -= Math.sign(F.vy) * 0.5 * 1.225 * Math.exp(-Math.max(0, v.position.y) / 8500) * F.vy * F.vy * 0.0005 * dt;
    F.load = clamp((Math.abs(thr) * 0.7 + Math.abs(up) * 0.3) * (1 - 0.8 * gk) + 0.15, 0, 1);
    const s2 = Math.sin(v.yaw), c2 = Math.cos(v.yaw);
    v.velocity.x = -s2 * fwd + c2 * side;
    v.velocity.y = -c2 * fwd - s2 * side;
    v.speed = fwd;
    v.position.y += F.vy * dt;
    const gy = ground ? ground(v.position.x, v.position.z, v.position.y) : 0;
    if (v.position.y < gy + C.MIN_AGL) { v.position.y = gy + C.MIN_AGL; F.vy = Math.max(0, F.vy); }

    F.agl = v.position.y - gy;
    v.vy = F.vy;
    v.airborne = true;
    v.tyreSlip = 0;
    v.slopeFwd = 0;
    // the body leans into it: nose down under thrust, banked into a turn (on the wings: its real bank and pitch)
    const k = Math.min(1, dt * 5), accel = (fwd - prev) / Math.max(dt, 1e-3);
    const pHover = Math.max(-0.3, Math.min(0.3, -accel * 0.02 + F.vy * 0.012)), rHover = F.yr * (0.12 + 0.3 * pace);
    v.groundPitch += (pHover * (1 - gk) + F.pitch * gk + (F.liftT || 0) * 1.15 - (v.groundPitch || 0)) * k;   // (nose up on the drive)
    v.groundRoll += (rHover * (1 - gk) + F.bank * gk - (v.groundRoll || 0)) * k;
    if (!flown && !v.isPlayer && F.agl <= C.MIN_AGL + 0.05) setFlight(v, false);
    if (dead && F.agl <= C.MIN_AGL + 0.05) setFlight(v, false);
}

/** Is it up above what a car on the road could touch? */
export const flyingHigh = (v, h = 3) => !!(v && v.flight && v.flight.on && v.flight.agl > h);

export class FlyingCars {
    /** @param {Object} o { audio: () => AudioContext|null, toast(text, ms) } */
    constructor(o) { this.o = o; this.hinted = false; this.fans = new Map(); this.snd = null; this.known = new Set(); }

    /** K: `v` the car being driven. */
    toggle(v) {
        if (!v || !v.model) return false;
        if (!v.model.flies) {
            // a car with flight modules (carSim.js)
            const b = v.mech;
            if (!b || !b.flightWhy) return false;
            const why = b.flightWhy();
            if (why === 'no flight modules') return false;
            const F0 = stateOf(v);
            if (!F0.on && why) { this.o.toast(`Can't take off: ${why}.`, 2200); return true; }
            if (!F0.on && b.fluids.flight <= 0.02) { this.o.toast('The flight core is flat: drive to charge it.', 2200); return true; }
        }
        const F = stateOf(v);
        if (!F.on && v.engineOn === false) { this.o.toast('Start the engine first (Q).', 1500); return true; }
        setFlight(v, !F.on);
        this.known.add(v);
        return true;
    }

    _dress(v) {
        const g = new THREE.Group(), W = v.model.wheels, list = [];
        const mat = new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
        const disc = new THREE.CircleGeometry(W.radius * 0.95, 20);
        for (const [x, z] of [[-1, W.front], [1, W.front], [-1, W.rear], [1, W.rear]]) {
            const m = new THREE.Mesh(disc, mat);
            m.rotation.x = -Math.PI / 2;
            m.position.set(x * (W.track + W.width * 0.5), W.radius - 0.05, z);
            g.add(m); list.push(m);
        }
        v.mesh.add(g);
        const dressed = { g, mat, list };
        this.fans.set(v, dressed);
        return dressed;
    }

    _hum(driving, k, speed) {
        const ctx = this.o.audio ? this.o.audio() : null;
        if (!ctx) return;
        if (!this.snd) {
            if (!driving) return;
            const a = ctx.createOscillator(), b = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
            a.type = 'sawtooth'; b.type = 'triangle'; f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = 0;
            a.connect(f); b.connect(f); f.connect(g); g.connect(ctx.destination);
            a.start(); b.start();
            this.snd = { a, b, f, g };
        }
        const t = ctx.currentTime, S = this.snd, p = Math.min(1, Math.abs(speed) / FLIGHT.MAX);
        if (this._quiet) { S.g.gain.setTargetAtTime(driving ? 0.012 * k : 0, t, 0.12); return; }
        S.g.gain.setTargetAtTime(driving ? 0.05 * k : 0, t, 0.12);
        S.a.frequency.setTargetAtTime(95 + 150 * p, t, 0.15);
        S.b.frequency.setTargetAtTime(380 + 620 * p, t, 0.15);
        S.f.frequency.setTargetAtTime(700 + 1500 * p, t, 0.15);
    }

    /** Every frame. `cars`: the cars to animate; `driven`: the one you're in, or null. */
    update(dt, cars, driven) {
        if (driven && driven.model && driven.model.flies && !this.hinted) { this.hinted = true; this.o.toast('K: fold the wheels and fly. Space / Shift: up / down.', 4000); }
        const spec = driven && driven.mech && !driven.model.flies && driven.mech.flightSpec ? driven.mech.flightSpec() : null;
        if (spec && this.hintedMod !== driven) {
            this.hintedMod = driven;
            this.o.toast('This car flies: K to take off. Space / Shift: up / down.' + (spec.glide ? ' Past ' + Math.round(FLIGHT.STALL * 3.6) + ' km/h it flies on its wings: A / D bank, Space / Shift pitch.' : ''), 5000);
        }
        for (const v of cars) if (v && v.flight) this.known.add(v);
        for (const v of this.known) {
            const F = v.flight;
            if (!F || !v.mesh || !v.mesh.parent) { this.known.delete(v); continue; }
            F.k = Math.max(0, Math.min(1, F.k + (F.on ? 1 : -1) * dt * FLIGHT.FOLD));
            if (v.wheels) {
                // (each wheel's pivot: only the front ones steer, but every wheel has one)
                const a = F.k * Math.PI / 2;
                for (const [name, side] of [['frontLeft', 1], ['rearLeft', 1], ['frontRight', -1], ['rearRight', -1]]) {
                    const p = v.wheels[name] && v.wheels[name].parent;
                    if (p) p.rotation.z = a * side;
                }
            }
            const D = this.fans.get(v) || (F.k > 0 ? this._dress(v) : null);
            if (D) { D.mat.opacity = F.k * (0.45 + Math.random() * 0.15); D.g.visible = F.k > 0.01; }
        }
        const F = driven && driven.flight;
        this._quiet = !!(driven && driven.mech && driven.mech.partOf && driven.mech.partOf('liftFans') && driven.mech.partOf('liftFans').stats.quiet);
        this._hum(!!(F && F.k > 0), F ? F.k * (1 - 0.6 * (F.g || 0)) : 0, driven ? driven.speed || 0 : 0);
    }
}
