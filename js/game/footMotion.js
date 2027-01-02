/**
 * js/game/footMotion.js
 *
 * How walking feels in first person (game.html updatePlayer drives it):
 *   - velocity, not teleporting: a body has mass, so you build up to speed (slower into a sprint),
 *     coast to a stop, and turn around a bit quicker than you start; diagonals aren't faster
 *   - a stride: the step phase advances with the distance actually covered, so the head bob, the
 *     weight shifting from foot to foot and the footstep sounds all follow the feet (a step lands every
 *     half cycle; walking into a wall stops the steps)
 *   - every heel strike kicks the head through springs (a dip, a nod, a little roll towards the foot
 *     that landed), never two steps quite alike; a sprint leans you forward
 *   - stamina: sprinting winds you (`exertion`); tired, you sprint slower and breathe harder, and the
 *     breathing moves the head (faster and deeper the more winded); it comes back walking, quicker stood still
 *   - hurt (`hurt` 0..1, low health): a limp, one step heavier than the other, and slower
 *   - `land(speed)` after a drop sinks the head into the knees and back; `flinch(amount)` jolts it when
 *     you're hit and staggers you for a moment
 *   - stood still a while you shift your weight from foot to foot
 */

export const FOOT_CONFIG = Object.freeze({
    ACCEL: 19,          // m/s^2 getting up to speed
    RUN_ACCEL: 12,      // ... into a sprint (slower to build)
    DECEL: 22,          // letting go of the keys
    REVERSE: 30,        // changing direction (counter-strafing)
    STRIDE: 2.6,        // metres per step (matches the old footstep cadence at both speeds)
    BOB_WALK: 0.032,    // heel-strike dip of the head (m), on top of the step springs
    BOB_RUN: 0.055,
    SWAY: 0.022,        // side to side over the planted foot (m)
    ROLL_SWAY: 0.007,   // the head rolls with the sway (rad)
    STRAFE_LEAN: 0.0035, // rad per m/s of sideways speed
    TURN_LEAN: 0.006,   // rad per rad/s of turning
    NOD: 0.0014,        // rad per m/s^2 of forward acceleration
    STEP_KICK: 0.2,     // m/s down into the head spring per heel strike (walking; x1.7 sprinting)
    STEP_NOD: 0.09,     // rad/s forward into the pitch spring per heel strike
    STEP_ROLL: 0.06,    // rad/s towards the foot that landed
    SPRINT_LEAN: 0.045, // rad forward at a full sprint
    EXERT_RUN: 1 / 13,  // exertion gained per second sprinting (winded after ~13 s)
    EXERT_WALK: 1 / 24, // ... lost per second walking
    EXERT_REST: 1 / 9,  // ... lost per second stood still
    TIRED_SLOW: 0.27,   // sprint speed lost when fully winded
    LIMP_SLOW: 0.3      // speed lost at the worst of a limp
});

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A damped spring towards 0: { x, v }. */
function spring(s, k, c, dt) {
    s.v += (-k * s.x - c * s.v) * dt;
    s.x += s.v * dt;
}

export class FootMotion {
    constructor() {
        this.vx = 0;
        this.vz = 0;
        this.phase = 0;        // step phase (radians; a step lands every PI)
        this.time = 0;
        this.speed = 0;        // current ground speed (m/s)
        this.runK = 0;         // 0 walking .. 1 sprinting (smoothed)
        this.exertion = 0;     // 0 fresh .. 1 winded
        this.fatigue = 0;      // how much the exertion slows a sprint (0..1)
        this.hurt = 0;         // set by the game from health (0 fine .. 1 badly hurt)
        this.stagger = 0;      // s left of a flinch's stagger
        this.stillTime = 0;
        this.cam = { y: 0, side: 0, roll: 0, pitch: 0, yaw: 0 };
        this._sy = { x: 0, v: 0 };     // head height spring (steps, landings)
        this._sp = { x: 0, v: 0 };     // pitch spring
        this._sr = { x: 0, v: 0 };     // roll spring
        this._syaw = { x: 0, v: 0 };   // yaw spring (flinches)
        this._breath = 0;
        this.breathRate = 1.7;
        this._lean = 0;
        this._turn = 0;
        this._nod = 0;
        this._lastYaw = null;
        this._lastFwd = 0;
        this._moving = false;
    }

    /**
     * Velocity for this step. input: { fwd, side (-1..1 each), yaw (camera), speed (m/s at full
     * input), running }. Returns { dx, dz } to try moving by (game.html resolves collisions).
     */
    update(dt, input) {
        const C = FOOT_CONFIG;
        this.time += dt;
        const fx = -Math.sin(input.yaw), fz = -Math.cos(input.yaw);
        const rx = Math.cos(input.yaw), rz = -Math.sin(input.yaw);
        let wx = fx * (input.fwd || 0) + rx * (input.side || 0);
        let wz = fz * (input.fwd || 0) + rz * (input.side || 0);
        const len = Math.hypot(wx, wz);
        if (len > 1) { wx /= len; wz /= len; }   // diagonals are no faster
        // Winded, hurt or just hit: slower
        this.fatigue = clamp((this.exertion - 0.45) / 0.55, 0, 1);
        let speed = input.speed;
        if (input.running) speed *= 1 - C.TIRED_SLOW * this.fatigue;
        speed *= 1 - C.LIMP_SLOW * this.hurt;
        if (this.stagger > 0) {
            this.stagger -= dt;
            speed *= 0.55;
        }
        const tx = wx * speed, tz = wz * speed;
        // Accelerate towards the wanted velocity: faster when turning round or stopping
        const dvx = tx - this.vx, dvz = tz - this.vz;
        const dv = Math.hypot(dvx, dvz);
        if (dv > 1e-6) {
            const reversing = this.vx * tx + this.vz * tz < 0;
            const rate = len < 1e-3 ? C.DECEL : reversing ? C.REVERSE : (input.running ? C.RUN_ACCEL : C.ACCEL);
            // (on ice there's nothing to push against: `grip` 0..1)
            const step = Math.min(dv, rate * dt * (input.grip ?? 1));
            this.vx += (dvx / dv) * step;
            this.vz += (dvz / dv) * step;
        }
        const sprinting = input.running && len > 0.1;
        this.runK += ((sprinting ? 1 : 0) - this.runK) * Math.min(1, dt * 4);
        // Stamina
        if (sprinting && this.speed > 3) this.exertion = Math.min(1, this.exertion + C.EXERT_RUN * dt);
        else this.exertion = Math.max(0, this.exertion - (this.speed > 0.5 ? C.EXERT_WALK : C.EXERT_REST) * dt);
        // Leaning: into strafes and quick turns
        const lat = this.vx * rx + this.vz * rz;
        let yawRate = 0;
        if (this._lastYaw !== null) {
            let d = input.yaw - this._lastYaw;
            d = Math.atan2(Math.sin(d), Math.cos(d));
            yawRate = d / Math.max(dt, 1e-4);
        }
        this._lastYaw = input.yaw;
        const k = Math.min(1, dt * 7);
        this._lean += (clamp(-lat * C.STRAFE_LEAN, -0.035, 0.035) - this._lean) * k;
        this._turn += (clamp(yawRate * C.TURN_LEAN * Math.min(1, this.speed / 3), -0.025, 0.025) - this._turn) * Math.min(1, dt * 5);
        // Nod when setting off or pulling up
        const fwdSpeed = this.vx * fx + this.vz * fz;
        const acc = (fwdSpeed - this._lastFwd) / Math.max(dt, 1e-4);
        this._lastFwd = fwdSpeed;
        this._nod += (clamp(-acc * C.NOD, -0.03, 0.03) - this._nod) * Math.min(1, dt * 6);
        // The springs
        spring(this._sy, 150, 15, dt);
        spring(this._sp, 95, 12, dt);
        spring(this._sr, 80, 10, dt);
        spring(this._syaw, 70, 9, dt);
        // Breathing: ~16 a minute rested, panting when winded
        this.breathRate = 1.7 + this.exertion * 3.2 + this.hurt * 0.8;   // rad/s
        this._breath += dt * this.breathRate;
        return { dx: this.vx * dt, dz: this.vz * dt };
    }

    /**
     * After collisions: what actually happened (dx, dz moved this step). Walls eat velocity, and the
     * stride advances with real distance. Returns true when a foot lands this step.
     */
    afterMove(dx, dz, dt) {
        const C = FOOT_CONFIG;
        if (dt > 0) {
            // What the wall took away doesn't come back next step
            const ax = dx / dt, az = dz / dt;
            if (Math.abs(ax) < Math.abs(this.vx) - 0.05) this.vx = ax;
            if (Math.abs(az) < Math.abs(this.vz) - 0.05) this.vz = az;
        }
        const dist = Math.hypot(dx, dz);
        this.speed = dt > 0 ? dist / dt : 0;
        const before = Math.floor(this.phase / Math.PI);
        this.phase += (dist / C.STRIDE) * Math.PI;
        const landed = Math.floor(this.phase / Math.PI) > before;
        // When stopping, finish the step onto both feet rather than freezing mid-stride
        if (this.speed < 0.2) {
            const rest = Math.round(this.phase / Math.PI) * Math.PI;
            this.phase += (rest - this.phase) * Math.min(1, dt * 6);
            this.stillTime += dt;
        } else {
            this.stillTime = 0;
        }
        if (landed) this._stepKick(Math.floor(this.phase / Math.PI) % 2 === 0 ? 1 : -1);
        this._cameraOffsets();
        return landed;
    }

    /** A heel strike: the head's springs take the weight (`foot` 1 left / -1 right). */
    _stepKick(foot) {
        const C = FOOT_CONFIG;
        const moving = clamp(this.speed / 4, 0, 1.4);
        const vary = 0.8 + Math.random() * 0.4;
        // limping: the bad leg's step comes down hard
        const limp = foot > 0 ? 1 + this.hurt * 1.6 : 1 - this.hurt * 0.3;
        const k = moving * vary * limp * (1 + this.runK * 0.7);
        this._sy.v -= C.STEP_KICK * k;
        this._sp.v -= C.STEP_NOD * k;   // (positive pitch is up)
        this._sr.v += C.STEP_ROLL * k * foot * (0.6 + this.hurt);
    }

    /** Dropped down from height (m/s coming down): sink into the knees and come back up. */
    land(impact) {
        const v = clamp(impact, 0, 14);
        this._sy.v -= v * 0.32;
        this._sp.v -= v * 0.07;
        this._sr.v += (Math.random() - 0.5) * v * 0.05;
        if (v > 6) this.stagger = Math.max(this.stagger, 0.4);
    }

    /** Hit (`amount` of damage): the head's knocked about and you stagger a moment. */
    flinch(amount) {
        const a = clamp(amount / 12, 0.15, 1.6);
        this._sp.v += (0.4 + Math.random() * 0.5) * a;
        this._syaw.v += (Math.random() - 0.5) * 1.2 * a;
        this._sr.v += (Math.random() - 0.5) * 0.9 * a;
        this._sy.v -= 0.25 * a;
        this.stagger = Math.max(this.stagger, 0.12 + 0.25 * Math.min(1, a));
    }

    _cameraOffsets() {
        const C = FOOT_CONFIG;
        const moving = clamp(this.speed / 4, 0, 1);
        const amp = (C.BOB_WALK + (C.BOB_RUN - C.BOB_WALK) * this.runK) * moving;
        const s = Math.sin(this.phase);
        // Breathing: deeper and faster when winded
        const bAmp = 0.0035 + this.exertion * 0.012 + this.hurt * 0.004;
        const breath = Math.sin(this._breath);
        const still = 1 - moving;
        // Stood still a while: weight from one foot to the other
        const idle = clamp((this.stillTime - 1.5) / 2, 0, 1);
        const shift = Math.sin(this.time * 0.33) * idle;
        // Highest mid-step, a sharp dip as the heel strikes
        this.cam.y = amp * (Math.abs(s) - 1) + this._sy.x + breath * bAmp * (0.4 + 0.6 * still);
        this.cam.side = C.SWAY * s * moving * (1 - this.runK * 0.4) + shift * 0.014;
        this.cam.roll = C.ROLL_SWAY * s * moving + this._lean - this._turn + this._sr.x + shift * 0.005;
        this.cam.pitch = this._nod + this._sp.x - C.SPRINT_LEAN * this.runK * moving +
            Math.sin(this._breath + 0.5) * (0.0015 + this.exertion * 0.006) * (0.3 + 0.7 * still);
        this.cam.yaw = this._syaw.x;
    }

    /** The breathing cycle (radians; in on the way up): bodySounds.js times the breaths to it. */
    get breath() {
        return this._breath;
    }

    /** Stops dead (teleports, getting in a car, a dive). */
    reset() {
        this.vx = this.vz = 0;
        this.speed = 0;
        this._lastYaw = null;
        this._lastFwd = 0;
        this._sy.x = this._sy.v = this._sp.x = this._sp.v = this._sr.x = this._sr.v = this._syaw.x = this._syaw.v = 0;
    }
}
