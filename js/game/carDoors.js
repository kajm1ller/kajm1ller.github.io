/**
 * js/game/carDoors.js
 *
 * A car's front doors on real hinges (doors.js): click one on foot and your arm goes to the handle, then the mouse swings it,
 * open or shut, and let go it carries on until it stops or slams. A door that's open gets pushed aside if you walk into it,
 * can't close through you, and shuts itself with a bang if the car drives off. Getting in and out (E) still works,
 * and uses the door as it finds it. Each door is a SwingDoor in the car's own plan: u across the car (x), v along it (z).
 * Local to each game.
 */
import { SwingDoor, DOOR } from './doors.js';
import { getModelGeometry, getCarModel } from './carModels.js';

export const CAR_DOOR = Object.freeze({
    MAX: 1.15,          // rad: as far as a car door goes
    REACH: 1.75,        // m from the eye to the door
    AIM: 0.86,          // how squarely you have to look at it
    DRIVE_OFF: 1.6,     // m/s: the car's moving and it swings shut
    BODY: 0.3
});

/** World <-> the car's plan. */
export const toCar = (v, x, z) => {
    const c = Math.cos(v.yaw || 0), s = Math.sin(v.yaw || 0), dx = x - v.position.x, dz = z - v.position.z;
    return [dx * c - dz * s, dx * s + dz * c];
};
export const fromCar = (v, u, w) => {
    const c = Math.cos(v.yaw || 0), s = Math.sin(v.yaw || 0);
    return [v.position.x + u * c + w * s, v.position.z - u * s + w * c];
};

export class CarDoors {
    /** @param {Object} o { canOpen(v), busy(v) (getting in or out of it), mount(v), sound(kind, v) } */
    constructor(o = {}) {
        this.o = o;
        this.active = new Set();     // cars with a door that isn't shut
        this.held = null;            // the door you've got { door, v, side }
        this._last = null;
    }

    /** The car's two doors, made when first wanted. */
    doorsOf(v) {
        if (v._carDoors) return v._carDoors;
        const G = getModelGeometry(getCarModel(v.model || v.mesh.userData.carModel).id), make = (d, side) => {
            if (!d || !d.geometry) return null;
            const door = new SwingDoor({ hu: d.hinge.x, hv: d.hinge.z, cu: 0, cv: 1, su: side, sv: 0, w: d.width, y: 0, h: 3, max: CAR_DOOR.MAX });
            door.side = side;
            door.handleY = d.handleY;
            door.onEvent = (kind) => {
                if (!this.o.sound) return;
                if (kind === 'unlatch') this.o.sound('open', v);
                else if (kind === 'latch' || kind === 'slam') this.o.sound('close', v);
            };
            return door;
        };
        v._carDoors = [make(G.door, -1), make(G.door2, 1)].filter(Boolean);
        return v._carDoors;
    }

    /** The door you're looking at, close enough to take: { v, door }, or null. `eye` the camera's position, `dir` its look. */
    near(eye, dir, cars) {
        let best = null, bd = CAR_DOOR.REACH;
        for (const v of cars) {
            if (!v || !v.mesh || v.isPlane || !v.position) continue;
            const dx0 = v.position.x - eye.x, dz0 = v.position.z - eye.z;
            if (dx0 * dx0 + dz0 * dz0 > 36 || !this.o.canOpen(v)) continue;
            for (const door of this.doorsOf(v)) {
                // (the handle, and the middle of the panel below the glass)
                for (let n = 0; n < 2; n++) {
                    const k = n ? 0.5 : (door.w - DOOR.KNOB_IN) / door.w, drop = n ? 0.2 : 0;
                    const [u, w] = door.at(k), [x, z] = fromCar(v, u, w), y = (v.position.y || 0) + door.handleY - drop;
                    const ax = x - eye.x, ay = y - eye.y, az = z - eye.z, d = Math.hypot(ax, ay, az);
                    if (d >= bd || (ax * dir.x + ay * dir.y + az * dir.z) / (d || 1) < CAR_DOOR.AIM) continue;
                    best = { v, door }; bd = d;
                }
            }
        }
        return best;
    }

    /** Takes its handle. */
    grab(spot) {
        const { v, door } = spot;
        if (this.o.mount) this.o.mount(v);
        if (door.side < 0 && v.doorOpenAngle > 0.001) { door.angle = v.doorOpenAngle; door.latched = false; }
        if (!door.grab()) return false;
        this.held = { v, door };
        this._last = null;
        this.active.add(v);
        return true;
    }

    release() { if (this.held) { this.held.door.release(); this.held = null; this._last = null; } }

    /** The mouse moved (pixels) with a door in hand; `rx, rz` the view's right, `fx, fz` its forward, on the ground. */
    drag(dx, dy, rx, rz, fx, fz) {
        const H = this.held;
        if (!H) return;
        const k = DOOR.DRAG, wx = rx * dx * k - fx * dy * k, wz = rz * dx * k - fz * dy * k;
        const c = Math.cos(H.v.yaw || 0), s = Math.sin(H.v.yaw || 0);
        H.door.drag(wx * c - wz * s, wx * s + wz * c);
    }

    /** Where the handle you're holding is, in the world. */
    handleWorld(out) {
        const H = this.held;
        if (!H) return null;
        const [u, w] = H.door.knob(), [x, z] = fromCar(H.v, u, w);
        out.set(x, (H.v.position.y || 0) + H.door.handleY, z);
        return out;
    }

    _show(v, door) {
        if (door.side < 0) v.setDoorAngle(door.angle);
        else if (v.setRightDoorAngle) v.setRightDoorAngle(door.angle);
        door.moved = false;
    }

    /** Each frame. `pos` the player's feet; null body when you're in a car. */
    update(dt, pos, onFoot) {
        const H = this.held;
        if (H) {
            const [u, w] = toCar(H.v, pos.x, pos.z), [ku, kw] = H.door.knob();
            if (this._last) { H.door.hand[0] += u - this._last[0]; H.door.hand[1] += w - this._last[1]; }
            this._last = [u, w];
            if (Math.hypot(ku - u, kw - w) > DOOR.LET_GO || !onFoot || Math.abs(H.v.speed || 0) > CAR_DOOR.DRIVE_OFF) this.release();
        }
        for (const v of this.active) {
            const busy = this.o.busy && this.o.busy(v), moving = Math.abs(v.speed || 0) > CAR_DOOR.DRIVE_OFF;
            let open = false;
            const body = onFoot ? (() => { const [u, w] = toCar(v, pos.x, pos.z); return { u, v: w, y: 1, r: CAR_DOOR.BODY }; })() : null;
            for (const door of v._carDoors || []) {
                if (door.side < 0 && busy) {   // (getting in or out: that has the driver's door)
                    if (door === (this.held && this.held.door)) this.release();
                    door.angle = v.doorOpenAngle || 0;
                    door.latched = door.angle <= 0;
                    door.vel = 0;
                    door.goal = null;
                    if (!door.latched) open = true;
                    continue;
                }
                if (moving && !door.latched && door.goal !== 0) { door.goal = 0; door.goalT = 0.32; }
                // walked into: it gives
                if (body && !door.latched && door !== (this.held && this.held.door) && door.hits(body.u, body.v, CAR_DOOR.BODY, door.y + 1)) door.push(body.u, body.v, CAR_DOOR.BODY);
                door.step(dt, door === (this.held && this.held.door) ? null : body);
                if (door.moved) this._show(v, door);
                if (!door.latched || door.held) open = true;
            }
            if (!open) this.active.delete(v);
        }
    }
}
