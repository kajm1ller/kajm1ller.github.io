/**
 * js/game/carHandling.js
 *
 * The car the player drives: a dynamic single-track ("bicycle") model with real tyres in place of the old
 * kinematic model + hand-tuned slide. Traffic keeps vehicle.js's simple model.
 *
 *   - body: mass and yaw inertia from the car's size; state is the body-frame velocity (vx forward, vy left)
 *     and yaw rate r (left positive), integrated in SUBSTEPS per 60 Hz step
 *   - tyres: each axle's lateral force from its slip angle on a saturating curve (Pacejka-like: linear at small
 *     slip, peaking near PEAK_SLIP and falling off a little past it), limited by a friction circle shared with
 *     the drive / brake force on that axle, so braking or flooring it mid-corner costs grip
 *   - load: the static split from the centre of mass plus longitudinal weight transfer (braking loads the
 *     front: turn-in bites; lifting / powering on unloads it)
 *   - drivetrain per model: FWD, RWD (the power can bring the tail round) or AWD
 *   - handbrake: locks the rear wheels; locked tyres slide against their velocity, so the tail comes round
 *   - steering: the wheel's travel is limited to what the front tyres can use at the speed you're going
 *     (keyboard steering would otherwise just slide the nose), and the front wheels trail into a slide
 *     (caster) so the car catches itself if you let go
 *   - below ~4 m/s it blends to the kinematic model (tyre slip angles mean nothing parked)
 *
 * stepPlayerCar(v, dt) works on a vehicle.js Vehicle: reads its inputs (already eased by _shapePlayerInputs) and
 * the physics fields every model has, and writes speed, velocity, yaw, yawVel, steerAngle, accelLong / accelLat
 * (felt g, for the body roll and the camera) and tyreSlip (for smoke and tyre squeal).
 */

export const HANDLING = Object.freeze({
    G: 9.81,
    MU: 1.2,                 // dry asphalt (x the model's grip): a little more than real, so corners are easy
    CG_TO_FRONT: 0.46,       // centre of mass to the front axle as a share of the wheelbase (54 % on the front)
    CG_HEIGHT: 0.5,          // m
    STIFFNESS: 17,           // cornering stiffness per unit load (1/rad)
    REAR_STIFFNESS: 1.4,     // rear tyres stiffer...
    REAR_MU: 1.3,            // ...and grippier: the tail stays put unless you ask for it (handbrake, flooring it)
    SHAPE: 1.3,              // past the peak the force falls to ~90 %
    HANDBRAKE_MU: 0.85,      // locked rear tyres: sliding friction
    BRAKE_FRONT: 0.65,       // brake balance
    ROLLING: 0.15,           // rolling resistance (m/s^2)
    ENGINE_BRAKE: 0.55,      // off the throttle in gear (m/s^2, fades out at a crawl)
    SUBSTEPS: 4,
    LOW_SPEED: [2.0, 7.0],   // m/s: kinematic below, dynamic above, blended between
    MAX_YAW_RATE: 6,         // rad/s, a spin
    STEER_SLIP: 0.12,        // rad: the front slip the steering limit leaves room for
    ESC_SLIP: 0.1,           // stability control (modern cars): steps in past this much sideslip (rad)...
    ESC_GAIN: 7,             // ...with a yaw moment against the yaw your steering isn't asking for (1/s)
    CASTER: 0.55,            // how much the front wheels trail into a slide when you're not steering
    DRAG: 0.3,               // x the model's drag coefficient (its traffic number is also its engine's top-end fade)
    TRACTION: 0.62,          // traction control: the drive uses at most this share of the driven axle's grip...
    TRACTION_OLD: 0.7,       // ...or this much in the old / muscle cars that have none (power oversteer)
    OLD_ASSIST: [0.16, 5],   // old cars have no stability control: the driver's own catch is later and weaker
    // Driving assist (keyboard play): the yaw rate is pulled towards what the steering asks for (within the grip),
    // and the sideways slide towards a gripping car's, so the car goes where it's pointed and turns the same way
    // every time. Off with the handbrake or floored, and fades back in over ASSIST_RETURN s after, so drifts still work.
    ASSIST: 5,               // 1/s
    ASSIST_RETURN: 0.8
});
const NO_TC = new Set(['muscle', 'classic', 'lowrider', 'fastback', 'hearse', 'rally']);

// Drivetrain per model (anything not listed is front-wheel drive)
const RWD = new Set(['muscle', 'roadster', 'supercar', 'luxury', 'gt', 'classic', 'lowrider', 'fastback', 'cruiser', 'pickup', 'hearse', 'panelvan', 'minitruck', 'coupe']);
const AWD = new Set(['rally', 'suv', 'bigsuv', 'offroader', 'lifted', 'ev', 'crossover']);
/** 'FWD' / 'RWD' / 'AWD' for a model id (what carHandling drives; carParts.js platforms agree with it). */
export function driveLayout(id) { return AWD.has(id) ? 'AWD' : RWD.has(id) ? 'RWD' : 'FWD'; }
/** Old cars: no traction control, and (carParts.js) a carburettor and a distributor. */
export function isOldCar(id) { return NO_TC.has(id) && id !== 'rally'; }

const CIVIC_FOOTPRINT = 4.5 * 2.2;

/** Mass, inertia, axle distances, grip and drivetrain of a vehicle (cached on it). */
export function handlingOf(v) {
    if (v._handling) return v._handling;
    const L = Math.max(1.8, v.wheelbase || 2.8);
    const len = v.length || 4.5, wid = v.width || 2.2, hgt = v.height || 1.45;
    // heavier for a bigger, taller car; the Civic is ~1300 kg
    const mass = Math.max(800, Math.min(3200, 1300 * (len * wid) / CIVIC_FOOTPRINT * (0.75 + 0.25 * hgt / 1.45)));
    const a = L * HANDLING.CG_TO_FRONT, b = L - a;
    const iz = mass * (len * len + wid * wid) / 12 * 1.05;
    // the model's traffic grip number says how grippy it is relative to the Civic's 36
    // (a car worked on in the garage: its tyres, pressures and suspension, carSim.js via vehicle.js gripMul)
    const mu = HANDLING.MU * Math.max(0.9, Math.min(1.2, (v.normalGrip || 36) / 36)) * (v.gripMul || 1);
    const id = v.modelId || 'civic';
    const drive = AWD.has(id) ? 0.5 : RWD.has(id) ? 1 : 0;   // share of the drive on the rear axle
    v._handling = { L, a, b, mass, iz, mu, drive, h: HANDLING.CG_HEIGHT, traction: NO_TC.has(id) ? HANDLING.TRACTION_OLD : HANDLING.TRACTION };
    return v._handling;
}

/** Lateral tyre force for slip angle `alpha` (rad) with `cap` N available and stiffness `c` N/rad. */
function tyreLateral(alpha, cap, c) {
    if (cap <= 0) return 0;
    const B = c / (HANDLING.SHAPE * cap);
    return cap * Math.sin(HANDLING.SHAPE * Math.atan(B * alpha));
}

/** Slip angle at which tyreLateral peaks. */
function peakSlip() {
    // SHAPE * atan(B a) = pi / 2  ->  B a = tan(pi / (2 SHAPE)); B = STIFFNESS / SHAPE per unit load
    return Math.tan(Math.PI / (2 * HANDLING.SHAPE)) * HANDLING.SHAPE / HANDLING.STIFFNESS;
}
const PEAK_SLIP = peakSlip();
export { PEAK_SLIP };

const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/**
 * The steering angle the driver gets for a wheel input in -1..1 (left positive) at body speeds vx / vy / r:
 * the travel the front tyres can use at this speed, plus the caster trail into a slide.
 */
export function playerSteerTarget(v, input, vx, vy, r) {
    const H = handlingOf(v);
    const sp = Math.abs(vx);
    // the lock that would ask the fronts for about their peak at this speed
    const useful = Math.atan(H.L * H.mu * HANDLING.G / Math.max(1, sp * sp)) + HANDLING.STEER_SLIP;
    const lock = Math.min(v.maxSteerAngle, useful);
    let delta = input * lock;
    // hands light on the wheel, the fronts trail towards where the car is actually going (they're on castor):
    // when the tail steps out they point into the slide and the car catches itself
    if (sp > 3 && input === 0) {
        const beta = Math.atan2(vy + H.a * r, sp) * Math.sign(vx || 1);
        delta += beta * HANDLING.CASTER;
    }
    return Math.max(-v.maxSteerAngle, Math.min(v.maxSteerAngle, delta));
}

/**
 * One 60 Hz step of the player's car. `top` is its top speed (m/s), `power` how hard the engine pulls
 * (m/s^2 at a standstill).
 */
export function stepPlayerCar(v, dt, top, power) {
    const H = handlingOf(v);
    const C = HANDLING;
    const g = C.G, m = H.mass;

    // body-frame velocity from the world velocity (collisions may have changed it) and the signed speed
    const sinY = Math.sin(v.yaw), cosY = Math.cos(v.yaw);
    const fX = -sinY, fZ = -cosY;          // forward
    const lX = -cosY, lZ = sinY;           // left
    let vx = v.velocity.x * fX + v.velocity.y * fZ;
    let vy = v.velocity.x * lX + v.velocity.y * lZ;
    if (Math.abs(vx - v.speed) > 0.5) vx = v.speed;    // something set the speed directly (a crash, a respawn)
    let r = Number.isFinite(v.yawVel) ? v.yawVel : 0;

    // (floored out of a drift, vehicle.js: the handbrake's let go, and no traction or stability control holds it back)
    const floored = !!v.floored;
    const thr = v.inputThrottle || 0, brk = v.inputBrake || 0, hb = !!v.inputHandbrake && !floored;

    // steering: the rack follows the driver's target with a little lag
    const want = playerSteerTarget(v, v._steerIn || 0, vx, vy, r);
    v.steerAngle += (want - v.steerAngle) * (1 - Math.exp(-dt * 14));
    const delta = v.steerAngle;
    const cd = Math.cos(delta), sd = Math.sin(delta);

    // in the air (vehicle.js _followGround): no grip, it carries on as it left the ground, spinning as it was
    if (v.airborne) {
        const h = dt;
        vx *= Math.exp(-0.02 * h); vy *= Math.exp(-0.02 * h); r *= Math.exp(-0.3 * h);
        v.yaw += r * h;
        while (v.yaw > Math.PI) v.yaw -= 2 * Math.PI;
        while (v.yaw < -Math.PI) v.yaw += 2 * Math.PI;
        v.speed = vx; v.yawVel = r;
        const s2 = Math.sin(v.yaw), c2 = Math.cos(v.yaw);
        v.velocity.x = vx * -s2 + vy * -c2;
        v.velocity.y = vx * -c2 + vy * s2;
        v.tyreSlip = 0;
        return;
    }

    // parked: nothing pushing, nothing moving
    if (Math.abs(vx) < 0.08 && Math.abs(vy) < 0.08 && thr === 0 && brk === 0) {
        v.speed = 0; v.velocity.set(0, 0); v.yawVel = 0;
        v.accelLong += (0 - v.accelLong) * Math.min(1, dt * 8);
        v.accelLat += (0 - v.accelLat) * Math.min(1, dt * 8);
        v.tyreSlip = 0;
        return;
    }

    // the assist (see HANDLING.ASSIST): off while you're drifting, back in gently after
    // (floored keeps a little of it: the slide holds instead of spinning round)
    const assistWant = hb ? 0 : floored ? 0.3 : 1;
    const prevAssist = v._assist ?? 1;
    v._assist = assistWant < prevAssist ? assistWant : Math.min(assistWant, prevAssist + dt / C.ASSIST_RETURN);
    const assist = v._assist;

    const h = dt / C.SUBSTEPS;
    let axSum = 0, aySum = 0, slipMax = 0;
    let axPrev = Number.isFinite(v._axBody) ? v._axBody : 0;
    let lastFyF = v._fyF || 0, lastFyR = v._fyR || 0;
    const oldCar = H.traction >= C.TRACTION_OLD || floored;
    for (let s = 0; s < C.SUBSTEPS; s++) {
        const sp = Math.abs(vx);
        // ---- longitudinal demand (N): engine, brakes, reverse ----
        let drive = 0, brake = 0;
        if (thr > 0 && !hb) {
            if (vx < -0.5) brake = thr * v.brakeDecel * m;                 // rolling backwards: W brakes
            else {
                const ratio = Math.max(0, Math.min(1, vx / top));
                drive = thr * power * m * Math.max(0, 1 - Math.pow(ratio, 1.6));
            }
        } else if (brk > 0) {
            if (vx > 0.3) brake = brk * v.brakeDecel * m;
            else if (!hb) {
                const rr = Math.min(1, -vx / Math.abs(v.maxReverseSpeed));
                drive = -brk * v.reverseAccel * m * Math.max(0, 1 - rr);
            }
        }
        // resistance at the centre (no tyre limit): drag, rolling, engine braking off the throttle
        let resist = -(v.dragCoeff * C.DRAG * vx * sp + C.ROLLING * Math.sign(vx)) * m;
        // the hill: gravity along the heading (slopeFwd is the rise per metre ahead, vehicle.js _followGround)
        resist -= g * (v.slopeFwd || 0) / Math.sqrt(1 + (v.slopeFwd || 0) ** 2) * m;
        if (thr === 0 && brk === 0 && !hb) resist -= C.ENGINE_BRAKE * Math.sign(vx) * Math.min(1, sp / 4) * m;

        // ---- axle loads with weight transfer ----
        const transfer = m * axPrev * H.h / H.L;
        const fzF = Math.max(0.2 * m * g, m * g * H.b / H.L - transfer);
        const fzR = Math.max(0.2 * m * g, m * g * H.a / H.L + transfer);
        const mu = H.mu * (v.surfaceGrip || 1);      // (grass, a wet road: groundFx.js surfaceGrip, set by game.html on your car)
        const capF = mu * fzF, capR = mu * C.REAR_MU * fzR;

        // ---- longitudinal force per axle (brakes oppose motion), limited by grip ----
        const dir = Math.sign(vx) || 1;
        // (traction control trims the drive to what the driven tyres have left after the corner's sideways
        // pull, last substep's; old cars without it keep at least H.traction of the axle's grip and can spin up)
        const tc = (cap, fy) => {
            const left = Math.sqrt(Math.max(0, cap * cap - 1.2 * fy * fy)) * 0.95;
            if (floored) return cap * 0.97;   // wheelspin
            return oldCar ? Math.max(cap * H.traction, left) : Math.max(cap * 0.25, left);
        };
        const dF = Math.sign(drive) * Math.min(Math.abs(drive * (1 - H.drive)), tc(capF, lastFyF));
        const dR = Math.sign(drive) * Math.min(Math.abs(drive * H.drive), tc(capR, lastFyR));
        const bf = v.brakeFront !== undefined ? v.brakeFront : C.BRAKE_FRONT;     // (the brake bias, set in the garage)
        let fxF = dF - brake * bf * dir;
        let fxR = dR - brake * (1 - bf) * dir;
        fxF = Math.max(-capF * 0.98, Math.min(capF * 0.98, fxF));
        fxR = Math.max(-capR * 0.98, Math.min(capR * 0.98, fxR));

        // ---- front tyre: contact velocity in the wheel's frame ----
        const ufx = vx, ufy = vy + H.a * r;
        const ufLong = cd * ufx + sd * ufy, ufLat = -sd * ufx + cd * ufy;
        const alphaF = -Math.atan2(ufLat, Math.max(0.5, Math.abs(ufLong)));
        const latCapF = Math.sqrt(Math.max(0, capF * capF - fxF * fxF));
        const fyF = tyreLateral(alphaF, latCapF, C.STIFFNESS * fzF);

        // ---- rear tyre ----
        const urx = vx, ury = vy - H.b * r;
        let fxRb, fyR, alphaR;
        if (hb && Math.hypot(urx, ury) > 0.3) {
            // locked: the rubber slides straight against its own velocity
            const u = Math.hypot(urx, ury);
            fxRb = -C.HANDBRAKE_MU * mu * fzR * urx / u;
            fyR = -C.HANDBRAKE_MU * mu * fzR * ury / u;
            alphaR = Math.atan2(Math.abs(ury), Math.abs(urx)) + 0.5;
        } else {
            alphaR = -Math.atan2(ury, Math.max(0.5, Math.abs(urx)));
            const latCapR = Math.sqrt(Math.max(0, capR * capR - fxR * fxR));
            fyR = tyreLateral(alphaR, latCapR, C.STIFFNESS * C.REAR_STIFFNESS * fzR);
            fxRb = fxR;
            if (hb) fxRb = 0;
        }

        // ---- body forces (body frame) and yaw moment ----
        const fxFb = fxF * cd - fyF * sd, fyFb = fxF * sd + fyF * cd;
        const Fy = fyFb + fyR;
        let Mz = H.a * fyFb - H.b * fyR;
        // stability control: past ESC_SLIP of sideslip it brakes a wheel (a yaw moment) against the yaw the
        // steering isn't asking for, and the throttle is cut; old cars (no ESC) only get OLD_ASSIST, later and weaker
        let escCut = 1;
        const escSlip = oldCar ? C.OLD_ASSIST[0] : C.ESC_SLIP, escGain = oldCar ? C.OLD_ASSIST[1] : C.ESC_GAIN;
        if (!hb && sp > 5) {
            const beta = Math.atan2(vy, sp);
            if (Math.abs(beta) > escSlip) {
                const rRef = Math.max(-H.mu * g / sp, Math.min(H.mu * g / sp, vx * Math.tan(delta) / H.L));
                const excess = r - rRef;
                if (Math.sign(excess) === Math.sign(r)) {
                    const k = Math.min(1, (Math.abs(beta) - escSlip) / 0.12);
                    Mz -= H.iz * escGain * excess * k;
                    escCut = oldCar ? 1 - 0.3 * k : 1 - 0.7 * k;
                }
            }
        }

        const Fx = (fxFb + fxRb) * (drive > 0 ? escCut : 1) + resist;
        lastFyF = fyF; lastFyR = fyR;
        const ax = Fx / m, ay = Fy / m;
        let nvx = vx + (ax + r * vy) * h;
        let nvy = vy + (ay - r * vx) * h;
        let nr = r + (Mz / H.iz) * h;

        if (assist > 0 && Math.abs(nvx) > C.LOW_SPEED[0]) {
            const lim = H.mu * g / Math.abs(nvx) * 1.05;
            const rRef = Math.max(-lim, Math.min(lim, nvx * Math.tan(delta) / H.L));
            const ka = 1 - Math.exp(-h * C.ASSIST * assist);
            nr += (rRef - nr) * ka;
            nvy += (rRef * H.b - nvy) * ka * 0.8;
        }

        // brakes and resistance stop the car, they don't drive it backwards
        if (thr === 0 && (brk === 0 || vx > 0.3) && Math.sign(nvx) !== Math.sign(vx) && vx !== 0) nvx = 0;
        if (hb && Math.sign(nvx) !== Math.sign(vx) && vx !== 0) nvx = 0;

        // ---- at a crawl: the kinematic model (no slip) ----
        const w = smooth(C.LOW_SPEED[0], C.LOW_SPEED[1], Math.abs(nvx));
        if (w < 1) {
            const kr = nvx * Math.tan(delta) / H.L;
            const kvy = kr * H.b;
            nr = w * nr + (1 - w) * kr;
            nvy = w * nvy + (1 - w) * kvy;
        }
        vx = nvx;
        vy = nvy;
        r = Math.max(-C.MAX_YAW_RATE, Math.min(C.MAX_YAW_RATE, nr));
        axPrev += (ax - axPrev) * Math.min(1, h * 10);
        axSum += ax; aySum += ay;
        slipMax = Math.max(slipMax, Math.abs(alphaR) * w, Math.abs(alphaF) * w * 0.8);
        v.yaw += r * h;
    }
    v._axBody = axPrev;
    v._fyF = lastFyF; v._fyR = lastFyR;
    while (v.yaw > Math.PI) v.yaw -= 2 * Math.PI;
    while (v.yaw < -Math.PI) v.yaw += 2 * Math.PI;

    // speed limits (a boost or a slope never pushes it past these)
    vx = Math.max(v.maxReverseSpeed * 1.05, Math.min(top * 1.02, vx));
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(r)) { vx = 0; vy = 0; r = 0; }

    v.speed = vx;
    v.yawVel = r;
    const s2 = Math.sin(v.yaw), c2 = Math.cos(v.yaw);
    v.velocity.x = vx * -s2 + vy * -c2;
    v.velocity.y = vx * -c2 + vy * s2;

    // felt accelerations, smoothed (body roll / pitch and the cameras)
    const k = 1 - Math.exp(-dt * 8);
    v.accelLong += (axSum / C.SUBSTEPS - v.accelLong) * k;
    v.accelLat += (aySum / C.SUBSTEPS - v.accelLat) * k;
    // how hard the tyres are sliding: 0 gripping, ~1 well past their peak (smoke, squeal)
    const slip = Math.max(0, (slipMax - PEAK_SLIP * 0.8) / (PEAK_SLIP * 2));
    v.tyreSlip = Math.min(1.5, Math.abs(vx) > 3 ? slip : 0);
    if (floored && Math.abs(vx) > 2) v.tyreSlip = Math.max(v.tyreSlip, 0.45);   // the driven wheels spinning up: smoke, squeal
}
