/**
 * js/game/camera.js
 * 
 * CameraController: First-Person On-Foot & Smooth Third-Person Chase Camera.
 * 
 * Features:
 * - Seamless mode transitions (FIRST_PERSON <-> CHASE)
 * - Exponential yaw lag and heading interpolation behind vehicle
 * - Mouse orbit look during driving with auto-centering on forward acceleration
 * - Instant disembark realignment matching vehicle heading
 * - Zero-allocation update loop for 60Hz benchmark stability
 */

import * as THREE from 'three';

const _worldUp = new THREE.Vector3(0, 1, 0);

export const CameraMode = Object.freeze({
    FIRST_PERSON: 'FIRST_PERSON',
    CHASE: 'CHASE'
});

/**
 * Shortest-arc angular interpolation.
 * Handles modulo wrapping across [-PI, PI].
 * @param {number} from 
 * @param {number} to 
 * @param {number} t (0 to 1)
 * @returns {number}
 */
export function lerpAngle(from, to, t) {
    let diff = (to - from) % (Math.PI * 2);
    if (diff < -Math.PI) diff += Math.PI * 2;
    if (diff > Math.PI) diff -= Math.PI * 2;
    return from + diff * t;
}

export class CameraController {
    /**
     * @param {Object} options
     * @param {THREE.Camera} options.camera Three.js PerspectiveCamera instance
     * @param {HTMLElement} [options.domElement] Canvas or window element for pointer lock
     */
    constructor(options = {}) {
        this.camera = options.camera || null;
        this.domElement = options.domElement || null;

        // Current Operating Mode
        this.mode = CameraMode.FIRST_PERSON;
        this.targetVehicle = null;

        // First-Person Parameters
        this.fpYaw = 0;
        this.fpPitch = 0;
        this.mouseSensitivity = 0.002;
        this.fpMaxPitch = Math.PI / 2 - 0.1; // ~84 degrees
        this.eyeHeight = 1.7;

        // Third-Person Chase Parameters
        this.chaseDistance = 6.8;    // Distance behind vehicle center (m)
        this.chaseHeight = 2.5;      // Height above vehicle plane (m)
        this.chaseYaw = 0;           // Current interpolated chase yaw
        this.yawFollowRate = 6.0;    // Exponential follow rate for yaw (1/s)
        this.posFollowRate = 12.0;   // Exponential follow rate for position (1/s)
        this.targetLookHeight = 1.2; // Vertical focus offset on car

        // Orbit offsets while driving
        this.orbitYaw = 0;
        this.orbitPitch = 0;

        // In-Vehicle First-Person Aiming (Drive-By Mode)
        this.isAiming = false;
        this.aimTransition = 0.0; // 0.0 = 3rd person chase, 1.0 = 1st person cockpit
        this.aimYaw = 0;          // Full 360 degree aim yaw in radians
        this.aimPitch = 0;        // Vertical aim pitch in radians
        this.cockpitOffset = new THREE.Vector3(-0.4, 1.15, -0.22); // Driver eye position in vehicle local space (-Z = toward the front of the car)

        // Drive cars from the driver's seat (the game enables this; V toggles the chase camera)
        this.cockpitView = !!options.cockpitView;
        this.viewBlend = 0.0;     // 0 = chase camera, 1 = driver's seat
        // Leaning out of the driver's window to shoot (0 = seated, 1 = head and arm out); the
        // game sets leanTarget each frame, the camera eases towards it
        this.lean = 0.0;
        this.leanTarget = 0.0;
        this._shakeTime = 0;

        // Zero-allocation scratch vectors
        this._desiredPos = new THREE.Vector3();
        this._lookTarget = new THREE.Vector3();
        this._forward = new THREE.Vector3();
        this._right = new THREE.Vector3();
        this._vPos = new THREE.Vector3();
        this._cockpitPos = new THREE.Vector3();
        this._cockpitAimTarget = new THREE.Vector3();
        this._blendedLookTarget = new THREE.Vector3();
        this._chasePos = new THREE.Vector3();
        this._moOff = new THREE.Vector3();   // the cinematic offset added to the camera last frame (_carMotion)
        this._chaseLook = new THREE.Vector3();
        this._seatLook = new THREE.Vector3();
    }

    /** Whether a target can be driven from the driver's seat (cars, and aircraft with a modelled cockpit). */
    _cockpitCapable(target) {
        return !!(target && ((target.isHondaCivic && !target.isPlane) || (target.isPlane && target.interior)));
    }

    /**
     * The camera's cinematic movement in a car (eased, spring-loaded; all small numbers): `side` (m, to the car's right:
     * out wide of a turn), `bank` (rad, into it), `sway` (a spring kicked by changes of yaw rate, so flicking from one
     * direction to the other throws the camera past and it settles), and a shake (`shakeP`/`shakeY`/`shakeR` rad,
     * `bob` m): a handheld drift that grows with speed, plus a rumble from the tyres sliding and from flooring it
     * (boostTimer), with a jolt on each exhaust bang (tv._popKick, set by game.html).
     */
    _carMotion(tv, dt, speed) {
        const m = this._mo || (this._mo = { t: 0, sway: 0, swayV: 0, yr: 0, bank: 0, side: 0, rumble: 0, shakeP: 0, shakeY: 0, shakeR: 0, bob: 0 });
        const d = Math.min(0.1, Math.max(dt, 1e-3));
        const sp = Math.abs(speed);
        const aLat = tv.accelLat || 0;
        m.t += d;
        const yr = Number.isFinite(tv.yawVel) ? tv.yawVel : 0;
        const jerk = Math.max(-8, Math.min(8, (yr - m.yr) / d));
        m.yr = yr;
        // (critically damped: it leans into a change of direction and settles, no wobble)
        m.swayV += (jerk * Math.min(1, sp / 10) * 0.45 - m.sway * 40 - m.swayV * 12.6) * d;
        m.sway = Math.max(-0.1, Math.min(0.1, m.sway + m.swayV * d));
        const e4 = 1 - Math.exp(-d * 3), e3 = 1 - Math.exp(-d * 2);
        m.bank += (Math.max(-0.04, Math.min(0.04, aLat * 0.005)) - m.bank) * e4;
        m.side += (Math.max(-0.9, Math.min(0.9, -aLat * 0.08)) - m.side) * e3;
        const floored = (tv.boostTimer || 0) > 0;
        const rumbleWant = floored ? 1 : Math.min(0.25, Math.max(0, (tv.tyreSlip || 0) - 0.2) * 0.3);
        m.rumble += (rumbleWant - m.rumble) * (1 - Math.exp(-d * (rumbleWant > m.rumble ? 8 : 4)));
        const T = m.t, hand = 0.0004 + Math.min(1, sp / 40) * 0.0012, rum = m.rumble * 0.006;
        m.shakeP = (Math.sin(T * 0.83) + Math.sin(T * 1.91 + 1.3) * 0.6) * hand + (Math.sin(T * 47) + Math.sin(T * 31.3)) * rum * 0.5;
        m.shakeY = (Math.sin(T * 0.61 + 2) + Math.sin(T * 1.47) * 0.5) * hand + (Math.sin(T * 39.1 + 1) + Math.sin(T * 23.7)) * rum * 0.45;
        m.shakeR = Math.sin(T * 0.47 + 0.7) * hand * 0.8 + Math.sin(T * 28.3) * rum * 0.4;
        m.bob = (Math.sin(T * 53) + Math.sin(T * 34.1)) * rum * 0.06;
        // an exhaust bang jolts it
        if (tv._popKick) {
            m.shakeP += tv._popKick * 0.02; m.bob += tv._popKick * 0.03;
            tv._popKick *= Math.exp(-d * 18);
            if (tv._popKick < 0.01) tv._popKick = 0;
        }
        return m;
    }

    /**
     * Puts the camera in an aircraft's pilot seat. Called from update() and again every rendered frame
     * (game.html, after the mesh has been drawn between sim steps) so the view never judders.
     * The head sinks under g, slides with acceleration, shakes with the engine / turbulence / a stall,
     * jolts on touchdown and glances into turns; the horizon banks with the aircraft.
     */
    _aircraftSeat(tv, dt) {
        const mesh = tv.mesh;
        mesh.updateMatrixWorld(true);
        const eye = tv.driverEye || this.cockpitOffset;
        const st = this._air || (this._air = { gy: 0, gx: 0, gz: 0, t: 0, look: 0 });
        const k = 1 - Math.exp(-Math.max(dt, 0.001) * 5);
        const g = tv.gLoad === undefined ? 1 : tv.gLoad;
        st.gy += (Math.max(-0.07, Math.min(0.09, (g - 1) * 0.028)) - st.gy) * k;
        st.gx += (Math.max(-0.07, Math.min(0.07, -(tv.accelLat || 0) * 0.035)) - st.gx) * k;
        st.gz += (Math.max(-0.05, Math.min(0.06, (tv.accelLong || 0) * 0.005)) - st.gz) * k;
        st.t += dt * 1;
        const vib = tv.vibration || 0, th = tv.thump || 0, T = st.t;
        const jx = (Math.sin(T * 61) + Math.sin(T * 37.7)) * 0.0011 * vib;
        const jy = (Math.sin(T * 73) + 0.6 * Math.sin(T * 29)) * 0.0016 * vib - th * 0.07;
        this._cockpitPos.set(eye.x + st.gx + jx, eye.y - st.gy + jy, eye.z + st.gz).applyMatrix4(mesh.matrixWorld);
        // look: head turn from the mouse, plus a glance into the turn
        const lookTarget = (tv.roll || 0) * -0.22;
        st.look += (lookTarget - st.look) * (1 - Math.exp(-Math.max(dt, 0.001) * 1.5));
        const hy = this.orbitYaw + st.look, hp = this.orbitPitch;
        this._seatLook.set(eye.x - Math.sin(hy) * Math.cos(hp) * 25.0, eye.y - 0.1 + Math.sin(hp) * 25.0, eye.z - Math.cos(hy) * Math.cos(hp) * 25.0)
            .applyMatrix4(mesh.matrixWorld);
        this.camera.position.copy(this._cockpitPos);
        this.camera.up.set(0, 1, 0).applyQuaternion(mesh.quaternion);
        this.camera.lookAt(this._seatLook);
        if (vib > 0.001) {
            this.camera.rotateZ(Math.sin(T * 41) * 0.0022 * vib);
            this.camera.rotateX(Math.sin(T * 53 + 1) * 0.0018 * vib + th * 0.03);
        }
        // the world rushes by faster in a jet
        const want = Math.min(9, ((tv.speed || 0) / (tv.cfg ? tv.cfg.MAX_SPEED : 80)) * 9);
        this.fovKick = (this.fovKick || 0) + (want - (this.fovKick || 0)) * (1 - Math.exp(-Math.max(dt, 0.001) * 2));
    }

    /** Re-places the camera after the aircraft mesh was interpolated for this frame (no state changes). */
    refreshAircraftSeat(dt) {
        const tv = this.targetVehicle;
        if (this.mode !== CameraMode.CHASE || !tv || !tv.isPlane || !tv.mesh || !this.cockpitView || this.viewBlend < 0.98 || this.isAiming) return false;
        this._aircraftSeat(tv, dt);
        return true;
    }

    /** True while the camera sits in the driver's seat of the current vehicle. */
    isCockpitView() {
        return this.mode === CameraMode.CHASE && this._cockpitCapable(this.targetVehicle) && this.cockpitView && this.viewBlend > 0.5;
    }

    /** Switches between the driver's-seat view and the chase camera. */
    toggleDriveView() {
        this.cockpitView = !this.cockpitView;
        this.orbitYaw = 0;
        this.orbitPitch = 0;
        return this.cockpitView;
    }

    /**
     * Toggles in-vehicle first-person aiming mode.
     * @param {boolean} aiming 
     */
    setAiming(aiming) {
        if (this.isAiming !== aiming) {
            this.isAiming = !!aiming;
            if (this.isAiming && this.camera) {
                // Initialize aimYaw and aimPitch smoothly from camera's current world direction
                const dir = new THREE.Vector3();
                this.camera.getWorldDirection(dir);
                if (dir.lengthSq() > 0.001) {
                    this.aimYaw = Math.atan2(-dir.x, -dir.z);
                    this.aimPitch = Math.asin(Math.max(-0.95, Math.min(0.95, dir.y)));
                } else if (this.targetVehicle) {
                    this.aimYaw = typeof this.targetVehicle.getYaw === 'function' ? this.targetVehicle.getYaw() : 0;
                    this.aimPitch = 0;
                }
            }
        }
    }

    /**
     * Chase-camera tuning for a target. A vehicle may override the defaults with a
     * `chaseCamera` object (e.g. aircraft sit farther back and higher than cars).
     * @private
     */
    _chaseSetting(target, key) {
        const override = target && target.chaseCamera;
        return (override && override[key] !== undefined) ? override[key] : this[key];
    }

    /**
     * Set active camera mode and target.
     * @param {'FIRST_PERSON'|'CHASE'} mode 
     * @param {Vehicle|THREE.Vector3} [target] Vehicle for CHASE, or position for FIRST_PERSON
     */
    setMode(mode, target = null) {
        if (mode === CameraMode.CHASE) {
            this.mode = CameraMode.CHASE;
            this.targetVehicle = target;
            this.isAiming = false;
            this.aimTransition = 0.0;
            this.viewBlend = (this.cockpitView && this._cockpitCapable(target)) ? 1.0 : 0.0;
            this.camera.up.set(0, 1, 0);

            if (target) {
                const vYaw = typeof target.getYaw === 'function' ? target.getYaw() : 0;
                this.chaseYaw = vYaw;
                this.orbitYaw = 0;
                this.orbitPitch = 0;

                // Snap camera immediately behind vehicle on initial entry
                const vp = target.getPosition();
                const dist = this._chaseSetting(target, 'chaseDistance');
                const h = this._chaseSetting(target, 'chaseHeight');
                if (this.camera) {
                    this.camera.position.set(
                        vp.x + Math.sin(vYaw) * dist,
                        (vp.y || 0) + h,
                        vp.z + Math.cos(vYaw) * dist
                    );
                    this.camera.lookAt(vp.x, (vp.y || 0) + this._chaseSetting(target, 'targetLookHeight'), vp.z);
                }
            }
        } else {
            // Returning to FIRST_PERSON
            this.mode = CameraMode.FIRST_PERSON;
            this.isAiming = false;
            this.aimTransition = 0.0;

            // Align first-person heading with chase camera heading for seamless orientation
            if (this.targetVehicle) {
                const vYaw = typeof this.targetVehicle.getYaw === 'function' ? this.targetVehicle.getYaw() : this.chaseYaw;
                this.fpYaw = vYaw;
                this.fpPitch = 0;
            }
            this.targetVehicle = null;

            if (target && this.camera) {
                const px = target.x !== undefined ? target.x : target.position.x;
                const py = target.y !== undefined ? target.y : target.position.y;
                const pz = target.z !== undefined ? target.z : target.position.z;
                this.camera.position.set(px, (py || 0) + this.eyeHeight, pz);
                this._updateFirstPersonOrientation();
            }
        }
    }

    /**
     * Mouse look movement event handler.
     * @param {number} movementX 
     * @param {number} movementY 
     */
    handleMouseMove(movementX, movementY) {
        if (this.mode === CameraMode.FIRST_PERSON) {
            this.fpYaw -= movementX * this.mouseSensitivity;
            this.fpPitch -= movementY * this.mouseSensitivity;
            this.fpPitch = Math.max(-this.fpMaxPitch, Math.min(this.fpMaxPitch, this.fpPitch));

            // Wrap yaw to [-PI, PI]
            while (this.fpYaw > Math.PI) this.fpYaw -= 2 * Math.PI;
            while (this.fpYaw < -Math.PI) this.fpYaw += 2 * Math.PI;
        } else if (this.mode === CameraMode.CHASE) {
            if (this.isAiming || this.aimTransition > 0.05) {
                // Full 360 degree aiming while in vehicle
                this.aimYaw -= movementX * this.mouseSensitivity;
                this.aimPitch -= movementY * this.mouseSensitivity;
                this.aimPitch = Math.max(-0.85, Math.min(0.85, this.aimPitch));

                // Wrap yaw to [-PI, PI] without any clamp, allowing full 360 rotation
                while (this.aimYaw > Math.PI) this.aimYaw -= 2 * Math.PI;
                while (this.aimYaw < -Math.PI) this.aimYaw += 2 * Math.PI;
            } else if (this.cockpitView && this._cockpitCapable(this.targetVehicle)) {
                // Look around the cabin from the driver's seat
                this.orbitYaw -= movementX * this.mouseSensitivity;
                this.orbitPitch -= movementY * this.mouseSensitivity;
                this.orbitYaw = Math.max(-2.3, Math.min(2.3, this.orbitYaw));
                this.orbitPitch = Math.max(-1.2, Math.min(0.5, this.orbitPitch));   // (down to the seatbelt buckle)
            } else {
                // Orbit camera around car
                this.orbitYaw -= movementX * this.mouseSensitivity;
                this.orbitPitch -= movementY * this.mouseSensitivity;
                this.orbitPitch = Math.max(-0.4, Math.min(0.6, this.orbitPitch));

                while (this.orbitYaw > Math.PI) this.orbitYaw -= 2 * Math.PI;
                while (this.orbitYaw < -Math.PI) this.orbitYaw += 2 * Math.PI;
            }
        }
    }

    /**
     * Internal orientation calculation for first-person view.
     * @private
     */
    _updateFirstPersonOrientation() {
        if (!this.camera) return;
        this._forward.set(-Math.sin(this.fpYaw), 0, -Math.cos(this.fpYaw));
        this._right.set(Math.cos(this.fpYaw), 0, -Math.sin(this.fpYaw));
        this._forward.applyAxisAngle(this._right, this.fpPitch);
        this._lookTarget.copy(this.camera.position).addScaledVector(this._forward, 10);
        this.camera.lookAt(this._lookTarget);
    }

    /**
     * Frame update tick.
     * @param {number} dt Constant timestep in seconds (1/60)
     * @param {THREE.Vector3|Object} playerPos Current player position
     */
    update(dt = 1 / 60, playerPos = null) {
        if (!this.camera) return;

        if (this.mode === CameraMode.FIRST_PERSON) {
            if (playerPos) {
                const px = playerPos.x !== undefined ? playerPos.x : 0;
                const py = playerPos.y !== undefined ? playerPos.y : 0;
                const pz = playerPos.z !== undefined ? playerPos.z : 0;
                this.camera.position.set(px, py + this.eyeHeight, pz);
            }
            this._updateFirstPersonOrientation();
        } else if (this.mode === CameraMode.CHASE) {
            if (!this.targetVehicle) {
                this.setMode(CameraMode.FIRST_PERSON, playerPos);
                return;
            }

            // Smooth transition alpha: 0.0 (3rd-person chase) <-> 1.0 (1st-person cockpit aim)
            const targetTransition = this.isAiming ? 1.0 : 0.0;
            const transitionSpeed = 10.0; // Smooth 0.25s transition
            const alphaStep = 1.0 - Math.exp(-dt * transitionSpeed);
            this.aimTransition += (targetTransition - this.aimTransition) * alphaStep;
            if (Math.abs(this.aimTransition - targetTransition) < 0.001) {
                this.aimTransition = targetTransition;
            }

            const vp = this.targetVehicle.getPosition();
            const vy = typeof this.targetVehicle.getYaw === 'function' ? this.targetVehicle.getYaw() : 0;
            const speed = typeof this.targetVehicle.getSpeed === 'function' ? this.targetVehicle.getSpeed() : 0;

            // Chase view: when moving and NOT aiming, swing the manual orbit back behind the car. In the
            // driver's seat the head stays wherever you turned it.
            if (speed > 1.0 && !this.isAiming && this.aimTransition < 0.05 && !this.cockpitView) {
                const orbitDecay = 1.0 - Math.exp(-dt * 2.5);
                this.orbitYaw *= (1.0 - orbitDecay);
                this.orbitPitch *= (1.0 - orbitDecay);
            }

            const tv = this.targetVehicle;
            const aLong = tv.accelLong || 0, aLat = tv.accelLat || 0;
            // Smooth chase yaw toward where the car is going: its heading, or its direction of travel
            // when it slides, so a drift shows its angle. Loose at low speed, tighter at speed, so
            // the car swings in the frame through a corner instead of being nailed to the screen.
            let headYaw = vy;
            const vel = tv.velocity;
            if (vel && Math.abs(speed) > 4 && !tv.isPlane) {
                const travelYaw = Math.atan2(-vel.x, -vel.y);
                headYaw = lerpAngle(vy, speed > 0 ? travelYaw : vy, 0.6);
            }
            const yawAlpha = 1.0 - Math.exp(-dt * Math.min(this.yawFollowRate, 3.2 + Math.abs(speed) * 0.09));
            this.chaseYaw = lerpAngle(this.chaseYaw, headYaw, yawAlpha);

            const effectiveYaw = this.chaseYaw + this.orbitYaw;
            const effectivePitch = this.orbitPitch;

            // Dynamic camera distance / height based on speed, stretched by the pull of acceleration
            const chaseDistance = this._chaseSetting(tv, 'chaseDistance');
            const chaseHeight = this._chaseSetting(tv, 'chaseHeight');
            const lookHeight = this._chaseSetting(tv, 'targetLookHeight');
            const speedRatio = Math.min(1.0, Math.abs(speed) / 25.0);
            this._pull = (this._pull || 0) + (Math.max(-0.8, Math.min(1.2, aLong * 0.09)) - (this._pull || 0)) * (1 - Math.exp(-dt * 3));
            const currentDist = chaseDistance + speedRatio * 1.6 + this._pull;
            const currentHeight = chaseHeight + speedRatio * 0.35 + Math.sin(effectivePitch) * 2.0;
            // Speed (and boost) widen the view a little; game.html adds this to its FOV
            const fovWant = tv.isPlane ? 0 : speedRatio * speedRatio * 7 + (tv.boostTimer > 0 ? 6 : 0);
            this.fovKick = (this.fovKick || 0) + (fovWant - (this.fovKick || 0)) * (1 - Math.exp(-dt * 3));

            const distProj = currentDist * Math.cos(effectivePitch);

            // Compute desired camera position behind vehicle for 3rd person
            this._desiredPos.set(
                vp.x + Math.sin(effectiveYaw) * distProj,
                (vp.y || 0) + currentHeight,
                vp.z + Math.cos(effectiveYaw) * distProj
            );

            // Focus target on vehicle (ahead when moving fast, and towards the inside of a turn)
            const lookahead = speedRatio * 2.2;
            this._turnLook = (this._turnLook || 0) + (Math.max(-2.5, Math.min(2.5, aLat * 0.22)) - (this._turnLook || 0)) * (1 - Math.exp(-dt * 2.5));
            const rx = Math.cos(vy), rz = -Math.sin(vy); // car's right
            this._lookTarget.set(
                vp.x - Math.sin(vy) * lookahead - rx * this._turnLook,
                (vp.y || 0) + lookHeight,
                vp.z - Math.cos(vy) * lookahead - rz * this._turnLook
            );

            // Driver's seat <-> chase camera blend
            const wantCockpit = this.cockpitView && this._cockpitCapable(this.targetVehicle);
            const viewStep = 1.0 - Math.exp(-dt * 7.0);
            this.viewBlend += ((wantCockpit ? 1 : 0) - this.viewBlend) * viewStep;
            if (Math.abs(this.viewBlend - (wantCockpit ? 1 : 0)) < 0.002) this.viewBlend = wantCockpit ? 1 : 0;
            const seat = this.viewBlend * this.viewBlend * (3.0 - 2.0 * this.viewBlend);

            // Pilot's seat: its own placement (head movement, shake, banking horizon); see _aircraftSeat
            if (tv.isPlane && wantCockpit && this.viewBlend > 0.98 && !this.isAiming && tv.mesh) {
                this._aircraftSeat(tv, dt);
                return;
            }

            // Chase placement (orbit only applies to the chase camera)
            if (wantCockpit) {
                this._desiredPos.set(
                    vp.x + Math.sin(this.chaseYaw) * currentDist,
                    (vp.y || 0) + chaseHeight + speedRatio * 0.4,
                    vp.z + Math.cos(this.chaseYaw) * currentDist
                );
            }
            // Horizontal follow is a touch loose (the car leads), height follows quickly (no bob)
            const posBeta = 1.0 - Math.exp(-dt * Math.min(this.posFollowRate, 7 + speedRatio * 3));
            const yBeta = 1.0 - Math.exp(-dt * 10);
            const cp = this.camera.position;
            if (this.viewBlend < 0.001 && this.aimTransition < 0.001) this._chasePos.copy(cp).sub(this._moOff);   // (less last frame's cinematic offset)
            this._chasePos.x += (this._desiredPos.x - this._chasePos.x) * posBeta;
            this._chasePos.z += (this._desiredPos.z - this._chasePos.z) * posBeta;
            this._chasePos.y += (this._desiredPos.y - this._chasePos.y) * yBeta;
            this._chaseLook.copy(this._lookTarget);

            // Driver's eye rides in the car (with its roll and pitch); the head lags the g-forces
            const cosY = Math.cos(vy);
            const sinY = Math.sin(vy);
            this._shakeTime += dt * (2 + Math.abs(speed) * 1.3);
            const H = tv.isPlane ? null : this._seatHead(tv, dt, speed);
            this._headX = H ? H.x : 0;
            this._headZ = H ? H.z : 0;
            this.lean += (this.leanTarget - this.lean) * (1.0 - Math.exp(-dt * 6.0));
            const out = this.lean * this.lean * (3.0 - 2.0 * this.lean);
            // Each car model seats the driver differently (vehicle.driverEye)
            const eye = tv.driverEye || this.cockpitOffset;
            const ox = eye.x + this._headX - out * 0.8;
            const oy = eye.y + out * 0.07 + (H ? H.y : 0) + Math.sin(this._shakeTime * 7.3) * Math.min(0.004, Math.abs(speed) * 0.0002);
            const oz = eye.z + this._headZ - out * 0.12;
            if (tv.mesh && tv.mesh.parent) {
                // through the body's transform, so the view rolls and pitches with the car
                tv.mesh.updateMatrixWorld();
                this._cockpitPos.set(ox, oy, oz).applyMatrix4(tv.mesh.matrixWorld);
            } else {
                this._cockpitPos.set(
                    vp.x + ox * cosY + oz * sinY,
                    (vp.y || 0) + oy + (tv.bumpHeave || 0) - eye.z * (tv.bumpPitch || 0),
                    vp.z - ox * sinY + oz * cosY
                );
            }

            // Where the driver looks: ahead and a little into the turn, plus mouse look (seat view), or the drive-by aim
            this._lookInto = (this._lookInto || 0) + ((tv.steerAngle || 0) * 0.45 - (this._lookInto || 0)) * (1 - Math.exp(-dt * 4));
            const lookYaw = vy + this._lookInto + (wantCockpit ? this.orbitYaw : 0);
            const isAir = !!tv.isPlane;
            const lookPitch = (wantCockpit ? this.orbitPitch - 0.06 : -0.06) + (tv.bumpPitch || 0) + (tv.bodyPitch || 0);
            if (isAir && tv.mesh) {
                // Pilot's head turns inside the cabin, which pitches and rolls with the aircraft
                const hy = wantCockpit ? this.orbitYaw : 0, hp = wantCockpit ? this.orbitPitch : 0;
                this._seatLook.set(ox - Math.sin(hy) * Math.cos(hp) * 25.0, oy + Math.sin(hp) * 25.0, oz - Math.cos(hy) * Math.cos(hp) * 25.0)
                    .applyMatrix4(tv.mesh.matrixWorld);
            } else {
                this._seatLook.set(
                    this._cockpitPos.x - Math.sin(lookYaw) * Math.cos(lookPitch) * 25.0,
                    this._cockpitPos.y + Math.sin(lookPitch) * 25.0,
                    this._cockpitPos.z - Math.cos(lookYaw) * Math.cos(lookPitch) * 25.0
                );
            }
            const cosP = Math.cos(this.aimPitch);
            const sinP = Math.sin(this.aimPitch);
            this._cockpitAimTarget.set(
                this._cockpitPos.x - Math.sin(this.aimYaw) * cosP * 25.0,
                this._cockpitPos.y + sinP * 25.0,
                this._cockpitPos.z - Math.cos(this.aimYaw) * cosP * 25.0
            );
            const aim = this.aimTransition * this.aimTransition * (3.0 - 2.0 * this.aimTransition);

            // Aiming always pulls the camera into the seat, even from the chase view
            const inSeat = Math.max(seat, aim);
            if (inSeat >= 0.999) {
                this.camera.position.copy(this._cockpitPos);
            } else {
                this.camera.position.lerpVectors(this._chasePos, this._cockpitPos, inSeat);
            }
            // Look: chase target -> seat look -> aim
            this._blendedLookTarget.lerpVectors(this._chaseLook, this._seatLook, seat);
            this._blendedLookTarget.lerp(this._cockpitAimTarget, aim);
            // Aircraft: the horizon tilts with the wings (up follows the body in the seat view)
            if (isAir && tv.mesh && seat > 0.001) {
                this.camera.up.set(0, 1, 0).applyQuaternion(tv.mesh.quaternion).lerp(_worldUp, 1 - seat).normalize();
            } else {
                this.camera.up.set(0, 1, 0);
            }
            // Cinematic motion (_carMotion): the chase camera swings out wide and banks through a corner, overshoots and
            // settles when you change direction, and shakes with speed, sliding and flooring it; the seat view a little
            const mo = isAir ? null : this._carMotion(tv, dt, speed);
            const free = 1 - aim;
            if (mo) {
                const wide = (mo.side + mo.sway * 1.5) * (1 - inSeat) * free;
                this._moOff.set(Math.cos(vy) * wide, mo.bob * free, -Math.sin(vy) * wide);
            } else this._moOff.set(0, 0, 0);
            this.camera.position.add(this._moOff);
            this.camera.lookAt(this._blendedLookTarget);
            // Roll: the seat view tilts with the body (the neck takes some out); the chase camera banks into the turn
            let roll = (tv.bodyRoll || 0) * 0.6 * inSeat;
            if (mo) {
                roll += (mo.bank + mo.sway * 0.25) * (1 - inSeat * 0.7) + mo.shakeR;
                this.camera.rotateX(mo.shakeP * free);
                this.camera.rotateY(mo.shakeY * free);
            }
            if (roll) this.camera.rotateZ(roll * free);
            // The driver's head in the seat (_seatHead): nods, tilts and shakes on top of the car's own motion
            if (H && inSeat > 0.001) {
                const k = inSeat * free;
                this.camera.rotateX(H.pitch * k);
                this.camera.rotateY(H.yaw * k);
                this.camera.rotateZ(H.roll * k);
            }
        }
    }

    /**
     * The driver's head on the neck, in the seat: springs pulled by the g-forces (it lags into a corner or a stop,
     * overshoots a touch and settles), a nod under braking and a lurch at each gear change, a jolt when the car's
     * body rises or drops (crests, dips, kerbs, landings), a shudder as the engine catches or dies, the engine's
     * buzz at idle and the road's through the seat at speed. Offsets in the car's frame (m) and radians.
     */
    _seatHead(tv, dt, speed) {
        const S = () => ({ x: 0, v: 0 });
        let h = this._sh;
        if (!h || h.car !== tv) {
            h = this._sh = { car: tv, x: S(), y: S(), z: S(), p: S(), r: S(), t: 0, shift: tv.shiftCount || 0,
                on: tv.engineOn !== false, shudder: 0, lastY: null, lastVy: 0, out: { x: 0, y: 0, z: 0, pitch: 0, roll: 0, yaw: 0 } };
        }
        const d = Math.min(0.05, Math.max(dt, 1e-3));
        h.t += d;
        const sp = Math.abs(speed);
        const cl = (v, a, b) => Math.max(a, Math.min(b, v));
        const aLat = Number.isFinite(tv.accelLat) ? tv.accelLat : 0, aLong = Number.isFinite(tv.accelLong) ? tv.accelLong : 0;
        const to = (s, target, k, c) => { s.v += (k * (target - s.x) - c * s.v) * d; s.x += s.v * d; };
        to(h.x, cl(-aLat * 0.0065, -0.085, 0.085), 55, 9);
        to(h.z, cl(aLong * 0.006, -0.08, 0.09), 55, 9);
        to(h.y, 0, 130, 11);
        to(h.p, cl(aLong * 0.0035, -0.05, 0.03), 60, 9);      // braking tips the head forward
        to(h.r, cl(aLat * 0.0035, -0.045, 0.045), 50, 8);
        // The body rising or dropping under you (the car's height: terrain, crests, the suspension): the head lags it
        const y = (tv.position ? tv.position.y || 0 : 0) + (tv.bumpHeave || 0);
        if (h.lastY !== null) {
            const vy = (y - h.lastY) / d;
            if (Math.abs(vy) < 25) h.y.v -= cl(vy - h.lastVy, -3, 3) * 0.5;
            h.lastVy = Math.abs(vy) < 25 ? vy : 0;
        }
        h.lastY = y;
        // A gear change: drive drops out for a moment and you lurch forward, then it picks up again
        const sc = tv.shiftCount || 0;
        if (sc !== h.shift) {
            h.shift = sc;
            if (sp > 2 && aLong > -1) { h.z.v -= 0.32; h.p.v -= 0.2; }
        }
        // The engine catching or dying shakes the whole car
        const on = tv.engineOn !== false;
        if (on !== h.on) {
            h.on = on;
            h.shudder = on ? 0.6 : 0.45;
            h.y.v -= 0.12;
        }
        h.shudder = Math.max(0, h.shudder - d);
        const T = h.t;
        const buzz = on ? (sp < 1 ? 0.00055 : 0.00025) : 0;
        const road = sp > 0.5 ? 0.0002 + Math.min(40, sp) * 0.00003 : 0;
        const shud = h.shudder > 0 ? Math.sin(Math.PI * Math.min(1, h.shudder / 0.6)) * 0.006 : 0;
        const n1 = Math.sin(T * 131) + Math.sin(T * 89.3 + 1.1) * 0.7;     // (fast enough to read as vibration)
        const n2 = Math.sin(T * 103.7 + 0.4) + Math.sin(T * 61.1) * 0.6;
        const n3 = Math.sin(T * 17.3 + 2) * 0.6 + Math.sin(T * 23.9) * 0.4; // the slower roll of the road surface
        const o = h.out;
        o.x = h.x.x;
        o.z = h.z.x;
        o.y = h.y.x + n1 * (buzz + road) + n3 * road * 2.5 + n2 * shud;
        o.pitch = h.p.x + n2 * (buzz + road) * 0.8 + n3 * road * 1.5 + n1 * shud * 0.5;
        o.roll = h.r.x + n3 * road + n2 * shud * 0.4;
        o.yaw = n1 * shud * 0.3;
        return o;
    }
}
