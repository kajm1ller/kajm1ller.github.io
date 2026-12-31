/**
 * js/game/carCrash.js
 *
 * Car crashes. CrashSystem watches every car near the player (the player's, traffic, parked, spawned, police) and, when
 * one hits another or a wall:
 *   - works out the hit (crashPhysics.js): an impulse where they touched, with friction and spin, by each car's weight
 *   - folds both bodies in by how much speed each lost (carDeform.js): crumple zones, a bonnet tented up, wheels shoved
 *     back, bumpers and mirrors off; and carries the rest of the car on into the space, so the nose stays against what it
 *     hit while the cabin's still arriving
 *   - glass, lamps, airbags, sparks, splinters and glass on the road (crashFx.js), dust, the body rocking on its springs
 *   - a car hit hard becomes a wreck: nobody's driving, it scrubs round on its tyres, leaving rubber, and stays there,
 *     steaming, its coolant running out under it
 *   - `damage` adds up: a battered car smokes, and the player's loses power (vehicle.js reads it)
 *   - plays it (crashAudio.js)
 *
 * vehicle.js leaves what a car with its own physics ran into in `v.wallHit`; wrecks look for walls themselves.
 *
 * Car frame (as vehicle.js): forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
 */

import * as THREE from 'three';
import { cabinShape } from './carModels.js';
import { isOldCar } from './carHandling.js';
import { CrashAudio } from './crashAudio.js';
import { CrashFx } from './crashFx.js';
import { DeformSet, crackedGlass } from './carDeform.js';
import { resolveHit, crushDepth, stepWreck, Rock, PHYS } from './crashPhysics.js';

export { CrashAudio };

export const CRASH_CONFIG = Object.freeze({
    RANGE: 140,              // cars further than this from the listener aren't checked
    MIN_IMPACT: 2.0,         // m/s closing speed for a crash at all
    MAX_TRACK_SPEED: 70,     // m/s; a bigger jump between frames is a teleport, not driving
    WRECK_IMPACT: 6.5,       // a traffic car hit this hard loses its driver's control
    MASS: 1400,
    WRECK_GRIP: 1.3,         // how the road holds a wreck's tyres (a touch over real: it bites, not skates)
    WRECK_MAX_SPEED: 16,     // m/s a hit can knock a wreck along at (no sliding half a block)
    ROLL_IMPACT: 17,         // m/s closing speed from which a car struck in the side can roll over (onRoll)
    PAIR_COOLDOWN: 0.4,
    WALL_COOLDOWN: 0.3,
    AIRBAG: 7,               // m/s lost off the nose that sets the airbags off
    SMOKE_FROM: 0.5          // damage (0..1+) at which the bonnet smokes
});
const C = CRASH_CONFIG;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _vel = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
let _bagGeo = null, _bagMat = null;
export function airbagMesh() {
    if (!_bagGeo) {
        // a cushion: two faces sewn round the edge, puckered at the seam
        const side = [];
        for (let i = 0; i <= 14; i++) { const u = i / 14 * Math.PI; side.push(new THREE.Vector2(Math.max(0.0001, Math.pow(Math.sin(u), 0.72)), -Math.cos(u))); }
        _bagGeo = new THREE.LatheGeometry(side, 36);
        _bagGeo.rotateX(Math.PI / 2);
        const P = _bagGeo.attributes.position;
        for (let i = 0; i < P.count; i++) {
            const x = P.getX(i), y = P.getY(i), r = Math.hypot(x, y), a = Math.round(Math.atan2(y, x) / (Math.PI / 18)), k = 1 + (a % 2 ? 0.018 : -0.018) * r * r;
            P.setXYZ(i, x * k, y * k, P.getZ(i));
        }
        _bagGeo.computeVertexNormals();
        _bagMat = new THREE.MeshStandardMaterial({ name: 'Airbag', color: 0xd9d8d2, roughness: 0.92, metalness: 0 });
    }
    const m = new THREE.Mesh(_bagGeo, _bagMat);
    m.name = 'crash_airbag';
    m.castShadow = m.receiveShadow = true;
    return m;
}

export class CrashSystem {
    /**
     * @param {Object} o
     * @param {THREE.Scene} o.scene
     * @param {Object} [o.glass] GlassShatterSystem (carInterior.js) to break windows
     * @param {Object} [o.smoke] SmokePuffs (drugFx.js) for smoking engines
     * @param {Function} [o.audioCtx] () => AudioContext (made on demand)
     * @param {Object} [o.spatialGrid] wrecks stop against buildings
     * @param {Function} [o.ground] (x, z, y) => the road's height there
     * @param {Function} [o.soft] (x, z) => true on grass (no sparks or rubber)
     */
    constructor({ scene, glass = null, smoke = null, audioCtx = null, spatialGrid = null, ground = null, soft = null }) {
        this.scene = scene;
        this.glass = glass;
        this.smoke = smoke;
        this.audioCtx = audioCtx;
        this.spatialGrid = spatialGrid;
        this.soft = soft;
        this.audio = new CrashAudio();
        this.fx = new CrashFx(scene, { ground });
        this.fx.onLand = (x, y, z, k) => { if (this.time - (this._landAt || 0) > 0.09) { this._landAt = this.time; this.audio.partLand(k, this._far(x, z)); } };
        this.deform = new DeformSet();
        this.deform.onPart = (v, part) => this._partOff(v, part);
        this.track = new Map();          // vehicle -> { x, z, vx, vz, pvx, pvz }
        this.pairs = new Map();          // "idA|idB" -> time of last impact
        this.wrecks = new Set();
        this.mounted = new Set();        // traffic cars shown with their own (dented) mesh
        this.steaming = new Set();       // cars with a burst radiator
        this.bags = new Set();           // cars with an airbag going off
        this.pushing = new Set();        // cars still arriving into what they hit
        this.rocking = new Set();
        this.time = 0;
        this.onPlayerImpact = null;      // (closingSpeed, severity, other, { fwd, right, dv, wall }) => void
        this.onCrash = null;             // (a, b, closingSpeed, point) => void
        this.onRoll = null;              // (car, vx, vz, nx, nz, closingSpeed, dv) => true if it took the car (it's tumbling)
        this.onLight = null;             // (car, 'headL' | 'headR' | 'tailL' | 'tailR', mesh, point) => void: a lamp smashed
        this.onHurt = null;              // (car, { front, dv, bent }) => void: what it did underneath (the player's: carSim.js)
        this._player = null;
        this.stats = { crashes: 0, wrecks: 0, walls: 0, parts: 0 };
    }

    _far(x, z) { const l = this._listener; return l ? Math.hypot(x - l.x, z - l.z) : 50; }
    _sound() { const ctx = this.audioCtx ? this.audioCtx() : null; if (ctx) this.audio.setContext(ctx); return ctx; }

    // --------------------------------------------------------------------------------------------
    /**
     * @param {number} dt
     * @param {Array} vehicles every car that can crash (duplicates and nulls are fine)
     * @param {{x,z}} listener camera position
     * @param {Object} playerCar the car the player is driving (or null)
     */
    update(dt, vehicles, listener, playerCar = null) {
        if (!dt) return;
        this.time += dt;
        this._listener = listener;
        this._player = playerCar;
        if (playerCar && !this.audio.ctx) this._sound();         // (the recordings loaded before you need them)
        // (got into a wreck: it's yours to coax along now, not something sliding by itself)
        if (playerCar && this.wrecks.has(playerCar)) { this.wrecks.delete(playerCar); playerCar.wreck = null; }
        const near = this._near || (this._near = []);
        near.length = 0;
        // (the cars that moved: two cars standing still can't close on each other, so only pairs with one of these
        // are looked at; with a full car park that's a few hundred thousand pairs a step fewer)
        const movers = this._movers || (this._movers = []);
        movers.length = 0;
        const moving = this._moving || (this._moving = new Map());   // car -> its index in movers
        moving.clear();
        const seen = this._seen || (this._seen = new Set());
        seen.clear();
        for (const v of vehicles) {
            if (!v || seen.has(v) || v.isPlane || !v.position || (v.flight && v.flight.on && v.flight.agl > 3)) continue;
            seen.add(v);
            if (Math.abs(v.position.x - listener.x) > C.RANGE || Math.abs(v.position.z - listener.z) > C.RANGE) { v.wallHit = null; continue; }
            near.push(v);
            // Velocity from how far it moved (works for every kind of car); keep last frame's too:
            // by the time we look, the push-apart of a collision has already eaten the closing speed
            let tr = this.track.get(v);
            if (!tr) { tr = { x: v.position.x, z: v.position.z, vx: 0, vz: 0, pvx: 0, pvz: 0, at: this.time }; this.track.set(v, tr); }
            const mx = v.position.x - tr.x, mz = v.position.z - tr.z;
            tr.pvx = tr.vx; tr.pvz = tr.vz;
            // Teleported, re-parked into a stall, or back in range after a while: not a real speed
            // (these read as 300 m/s rams and wrecked whole rows of parked cars)
            const stale = this.time - tr.at > dt * 1.5;
            tr.at = this.time;
            if (stale || mx * mx + mz * mz > 100 || mx * mx + mz * mz > (C.MAX_TRACK_SPEED * dt) ** 2) {
                // Teleported (respawned / recycled): forget the old dents
                tr.vx = tr.vz = tr.pvx = tr.pvz = 0;
                if (mx * mx + mz * mz > 100 && this.mounted.has(v) && !this.wrecks.has(v)) this._restore(v);
            } else {
                tr.vx = mx / dt;
                tr.vz = mz / dt;
            }
            if (v === playerCar && v.velocity) { tr.vx = v.velocity.x; tr.vz = v.velocity.y; }
            else if (v.wreck && !v.psyFly) { tr.vx = v.wreck.vx; tr.vz = v.wreck.vz; if (this.wrecks.has(v)) { tr.pvx = tr.vx; tr.pvz = tr.vz; } }
            tr.x = v.position.x;
            tr.z = v.position.z;
            if (v === playerCar || tr.vx || tr.vz || tr.pvx || tr.pvz) { moving.set(v, movers.length); movers.push(v); }
            if (v.wallHit) { const h = v.wallHit; v.wallHit = null; this._wall(v, h, dt); }
        }

        // Pairs: each moving car against every car near (a pair of two moving cars once)
        for (let i = 0; i < movers.length; i++) {
            const a = movers[i];
            for (let j = 0; j < near.length; j++) {
                const b = near[j];
                const bi = moving.get(b);
                if (b === a || (bi !== undefined && bi < i)) continue;
                const ra = (a.length || 4.5) / 2 + 0.8, rb = (b.length || 4.5) / 2 + 0.8;
                const dx = a.position.x - b.position.x, dz = a.position.z - b.position.z;
                if (dx * dx + dz * dz > (ra + rb) * (ra + rb)) continue;
                if (Math.abs((a.position.y || 0) - (b.position.y || 0)) > 1.6 || a.psyFly || b.psyFly) continue;   // one flying over the other
                const c = this._contact(a, b);
                if (!c) continue;
                const ta = this.track.get(a), tb = this.track.get(b);
                // Closing speed along the contact normal (n points from b to a), before the push-apart
                const avx = Math.abs(ta.pvx) > Math.abs(ta.vx) ? ta.pvx : ta.vx, avz = Math.abs(ta.pvz) > Math.abs(ta.vz) ? ta.pvz : ta.vz;
                const bvx = Math.abs(tb.pvx) > Math.abs(tb.vx) ? tb.pvx : tb.vx, bvz = Math.abs(tb.pvz) > Math.abs(tb.vz) ? tb.pvz : tb.vz;
                const closing = -((avx - bvx) * c.nx + (avz - bvz) * c.nz);
                // (touching, or about to within a step: vehicle.js pushes cars apart before this looks, often clear of each
                // other, and a fast one used to be shoved out without ever counting as a crash)
                if (c.depth < -(0.14 + Math.max(0, closing) * dt * 1.6)) continue;
                if (c.depth > 0.02) this._apart(a, b, c, playerCar);
                const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
                const last = this.pairs.get(key);
                if (closing < C.MIN_IMPACT) {
                    // sliding along each other: paint and sparks
                    const slide = Math.abs((avx - bvx) * -c.nz + (avz - bvz) * c.nx);
                    if (c.depth > -0.14 && slide > 4) this._grind(c.x, (a.position.y || 0) + 0.6, c.z, (avx - bvx), (avz - bvz), slide, dt);
                    continue;
                }
                if (last !== undefined && this.time - last < C.PAIR_COOLDOWN) continue;
                this.pairs.set(key, this.time);
                this._impact(a, b, c, closing, { avx, avz, bvx, bvz }, playerCar);
            }
        }

        // the last bit of the way into what they hit, as the nose folds
        for (const v of this.pushing) {
            const p = v.crashPush, k = Math.min(1, dt / Math.max(dt, p.t));
            p.t -= dt;
            v.position.x += p.x * k; v.position.z += p.z * k;
            p.x -= p.x * k; p.z -= p.z * k;
            if (p.t <= 0) { v.crashPush = null; this.pushing.delete(v); }
        }
        // Wrecks slide and spin to a stop; dented traffic cars keep their own mesh in step
        for (const v of this.wrecks) this._slide(v, dt);
        this.deform.step(dt);
        for (const v of this.rocking) { v.crashRock.step(dt, v.wheelbase || 2.7, (v.width || 1.9) * 0.85); if (!v.crashRock.on) this.rocking.delete(v); }
        for (const v of this.mounted) this._syncMesh(v);
        this._bagsStep(dt);
        this._effects(dt, listener);
        this.audio.step(dt);
    }

    /** Two cars into each other (one a wreck sliding): eased out by who's free to move. */
    _apart(a, b, c, playerCar) {
        const free = (v) => this.wrecks.has(v) && v !== playerCar;
        const fa = free(a) && !a.crashPush, fb = free(b) && !b.crashPush;
        if (!fa && !fb) return;
        const d = Math.min(0.12, c.depth) * (fa && fb ? 0.5 : 1);
        if (fa) { a.position.x += c.nx * d; a.position.z += c.nz * d; }
        if (fb) { b.position.x -= c.nx * d; b.position.z -= c.nz * d; }
    }

    /** Where two cars' 3-circle footprints are deepest in each other (or nearest): { x, z, nx, nz, depth }, null past 1.2 m. */
    _contact(a, b) {
        const ca = this._circles(a, this._ca || (this._ca = [{}, {}, {}]));
        const cb = this._circles(b, this._cb || (this._cb = [{}, {}, {}]));
        let best = null, bestPen = -1.2;
        for (const p of ca) for (const q of cb) {
            const dx = p.x - q.x, dz = p.z - q.z;
            const d = Math.hypot(dx, dz);
            const pen = p.r + q.r - d;
            if (pen > bestPen) {
                bestPen = pen;
                const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
                best = { x: q.x + nx * q.r, z: q.z + nz * q.r, nx, nz, depth: pen };
            }
        }
        return best;
    }

    _circles(v, out) {
        const w = (v.width || 1.9) / 2, L = (v.length || 4.5) / 2;
        const off = L - w + 0.2, own = v._circleOffsets;     // (vehicle.js's own: shorter once the nose is folded in)
        const fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0);
        for (let i = 0; i < 3; i++) {
            const o = own ? own[i] : (1 - i) * off;
            out[i].x = v.position.x + fx * o;
            out[i].z = v.position.z + fz * o;
            out[i].r = w;
        }
        return out;
    }

    _mass(v) {
        const m = v.mass || (v.model && v.model.physics && v.model.physics.mass);
        if (m) return m;
        return C.MASS * Math.max(0.7, Math.min(2.5, ((v.length || 4.5) * (v.width || 1.9)) / 8.5));
    }

    /** A car as crashPhysics.js wants it. */
    _body(v, vx, vz) {
        const w = v.wreck && this.wrecks.has(v) ? v.wreck.spin : v.isPlayer || v.isPolice ? v.yawVel || 0 : 0;
        return { m: this._mass(v), x: v.position.x, z: v.position.z, vx, vz, w: Number.isFinite(w) ? w : 0, L: v.length || 4.5, W: v.width || 1.9 };
    }

    // --------------------------------------------------------------------------------------------
    // Hits
    // --------------------------------------------------------------------------------------------
    _impact(a, b, c, closing, V, playerCar) {
        this.stats.crashes++;
        const A = this._body(a, V.avx, V.avz), B = this._body(b, V.bvx, V.bvz);
        const r = resolveHit(A, B, c);
        const s = clamp((closing - C.MIN_IMPACT) / 18, 0, 1);
        const y = ((a.position.y || 0) + (b.position.y || 0)) / 2 + 0.6;
        const point = new THREE.Vector3(c.x, y, c.z);   // (the cars' own height: the ground isn't flat)
        const ctx = this._sound();
        let glass = false;
        for (const [v, other, sign, d, vx, vz, body] of [[a, b, 1, r.a, V.avx, V.avz, A], [b, a, -1, r.b, V.bvx, V.bvz, B]]) {
            const nx = c.nx * sign, nz = c.nz * sign;      // pushes this car away from the other
            const dv = Math.abs(d.x * nx + d.z * nz);
            // as wide as what hit it: the other's nose, or its whole side
            const oy = (other.yaw || 0), along = Math.abs(-Math.sin(oy) * nx - Math.cos(oy) * nz);
            const wide = along * (other.width || 1.9) / 2 + (1 - along) * (other.length || 4.5) / 2;
            glass = this._fold(v, c.x, c.z, nx, nz, dv, { width: Math.max(0.75, wide), s, ctx }) || glass;
            const share = d.dv / Math.max(0.1, r.a.dv + r.b.dv);
            v.damage = (v.damage || 0) + s * (0.35 + share * 0.6);
            this._rock(v, d.x, d.z);
            if (v === playerCar || v.isPolice) {
                // Cars with their own physics (yours, the police's): knocked along and round, still driven
                if (v.velocity) {
                    v.velocity.x = vx + d.x;
                    v.velocity.y = vz + d.z;
                    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
                    v.speed = v.velocity.x * fx + v.velocity.y * fz;
                    if (closing > 4) { v.yawVel = clamp((v.yawVel || 0) + d.w * 0.8, -4, 4); v._assist = 0; }   // (the stability control's no help)
                }
                if (v === playerCar) this._tellPlayer(v, closing, s, other, d, false);
                continue;
            }
            if (v.isPlayer) continue;   // someone else's car (multiplayer): theirs to handle
            const wasMoving = Math.hypot(vx, vz);
            if (closing >= C.WRECK_IMPACT || this.wrecks.has(v) || v.driverDead || v.isParked) {
                let wx = vx + d.x, wz = vz + d.z;
                const ws = Math.hypot(wx, wz);
                if (ws > C.WRECK_MAX_SPEED) { wx *= C.WRECK_MAX_SPEED / ws; wz *= C.WRECK_MAX_SPEED / ws; }
                // struck hard in the side: over it goes
                const sideOn = Math.abs(nx * Math.cos(v.yaw || 0) - nz * Math.sin(v.yaw || 0));
                if (closing >= C.ROLL_IMPACT && sideOn > 0.6 && d.dv > 8.5 && this.onRoll && this.onRoll(v, wx, wz, nx, nz, closing, d.dv)) continue;
                this._wreck(v, wx, wz, 0);
                v.wreck.spin = clamp(body.w + d.w, -PHYS.MAX_SPIN, PHYS.MAX_SPIN);
                v.wreck.lock = clamp(0.72 + s * 0.3, 0, 1);
            } else if (wasMoving < 0.5 && dv > 0.5) {
                // A stopped car nudged: shoved along (traffic.js eases the shove out)
                v.position.x += nx * Math.min(0.6, dv * 0.08);
                v.position.z += nz * Math.min(0.6, dv * 0.08);
            }
        }
        const inside = !!playerCar && (a === playerCar || b === playerCar);
        this.audio.impact(s, inside ? 0 : this._far(c.x, c.z), { glass, inside, mass: (A.m + B.m) / 2 });
        this._throw(point, c.nx, c.nz, (V.avx + V.bvx) / 2, (V.avz + V.bvz) / 2, s, [a.color, b.color], glass);
        if (this.onCrash) this.onCrash(a, b, closing, point);
    }

    /** vehicle.js: the car ran into something that doesn't move. h: { closing, nx, nz, x, z, slide, vx, vz } */
    _wall(v, h, dt) {
        if (h.closing < C.MIN_IMPACT || this.time - (v._wallAt || -9) < C.WALL_COOLDOWN) {
            if (Math.abs(h.slide) > 3.5) this._grind(h.x, (v.position.y || 0) + 0.65, h.z, h.vx, h.vz, Math.abs(h.slide), dt);
            return;
        }
        v._wallAt = this.time;
        this._wallCrash(v, h, h.closing);
        if (v === this._player) this._tellPlayer(v, h.closing, clamp((h.closing - C.MIN_IMPACT) / 16, 0, 1), null, { x: h.nx * h.closing, z: h.nz * h.closing, dv: h.closing }, true);
    }

    /** The mess of a car against a wall. */
    _wallCrash(v, h, closing) {
        this.stats.crashes++; this.stats.walls++;
        const s = clamp((closing - C.MIN_IMPACT) / 16, 0, 1);        // (all of it's yours: a wall gives nothing back)
        const ctx = this._sound();
        const glass = this._fold(v, h.x, h.z, h.nx, h.nz, closing, { width: h.width || 3, s, ctx });
        v.damage = (v.damage || 0) + s * 0.95;
        this._rock(v, h.nx * closing, h.nz * closing);
        const inside = v === this._player;
        this.audio.impact(s, inside ? 0 : this._far(h.x, h.z), { glass, inside, mass: this._mass(v) * 1.2 });
        const point = new THREE.Vector3(h.x, (v.position.y || 0) + 0.6, h.z);
        this._throw(point, h.nx, h.nz, h.vx * 0.3, h.vz * 0.3, s, [v.color], glass, 0x8d877d);
        if (this.onCrash) this.onCrash(v, null, closing, point);
    }

    _tellPlayer(v, closing, s, other, d, wall) {
        if (!this.onPlayerImpact) return;
        const sy = Math.sin(v.yaw || 0), cy = Math.cos(v.yaw || 0);
        this.onPlayerImpact(closing, s, other, { fwd: -d.x * sy - d.z * cy, right: d.x * cy - d.z * sy, dv: d.dv, wall });
    }

    /**
     * Folds a car's body in where it was hit at world (x, z), pushed along (nx, nz) (into it), by how much speed it lost.
     * Parts off, windows, lamps, the airbags, the radiator. @returns {boolean} glass broke
     */
    _fold(v, x, z, nx, nz, dv, { width = 1.1, s = 0.5, ctx = null } = {}) {
        if (!v.mesh) return false;
        const sy = Math.sin(v.yaw || 0), cy = Math.cos(v.yaw || 0);
        const dx = nx * cy - nz * sy, dz = nx * sy + nz * cy;                    // the push in the car's own frame
        const ex = x - v.position.x, ez = z - v.position.z;
        const lx = ex * cy - ez * sy, lz = ex * sy + ez * cy;
        const ends = Math.abs(dz), depth = crushDepth(dv * 1.12, ends);
        let glass = false;
        if (depth > 0.004 || dv > 1.2) {
            if (!v.isPlayer && !v.mesh.parent) this._mount(v);
            const D = Math.max(0.02, depth);
            this.deform.apply(v, { x: lx, y: 0.6, z: lz, dx, dy: 0, dz, depth: D, width: D < 0.05 ? Math.min(width, 0.5) : width, seed: Math.random() * 100, tear: dv > 4 ? clamp((dv - 3.5) / 7, 0, 1) : 0 });
            if (depth > 0.02) {
                this._shorten(v, dz, depth);
                // the rest of the car's still coming: it carries on into the room the nose gave up
                const go = depth * 0.85 * (0.35 + 0.65 * ends);
                v.crashPush = { x: -nx * go, z: -nz * go, t: 0.1 };
                this.pushing.add(v);
            }
        }
        glass = this._breakGlass(v, x, z, s, ctx);
        if (dv > 3.2) this._lamps(v);
        if (dz > 0.55 && dv >= C.AIRBAG) this._airbag(v);
        if (dz > 0.5 && dv > 5.5) {
            v.crashFront = (v.crashFront || 0) + depth;
            if (v.crashFront > 0.2 && !v.steam && !(v.model && v.model.engine && v.model.engine.sound === 'electric')) { v.steam = { t: 0, life: 35 + Math.random() * 45 }; this.steaming.add(v); }
        }
        if (this.onHurt && dv > 3) this.onHurt(v, { front: dz > 0.5, depth, dv, bent: v.bentWheels || null });
        return glass;
    }

    /** The footprint's shorter where it's folded, so the car can sit right up against what it hit. */
    _shorten(v, dz, depth) {
        const o = v._circleOffsets;
        if (!o || o.length !== 3 || v.isTank) return;
        if (!v._circle0) v._circle0 = o.slice();
        const by = depth * 0.85 * Math.abs(dz);
        if (dz > 0.4) o[0] = Math.max(v._circle0[0] * 0.5, o[0] - by);
        else if (dz < -0.4) o[2] = Math.min(v._circle0[2] * 0.5, o[2] + by);
    }

    _rock(v, dx, dz) {
        const sy = Math.sin(v.yaw || 0), cy = Math.cos(v.yaw || 0);
        const R = v.crashRock || (v.crashRock = new Rock());
        R.hit(-dx * sy - dz * cy, dx * cy - dz * sy);
        this.rocking.add(v);
    }

    /** What flies: sparks, splinters, glass, paint and a breath of dust. */
    _throw(point, nx, nz, vx, vz, s, colors, glass, dust = 0x9a958c) {
        const { x, y, z } = point;
        this.fx.spark(x, y - 0.1, z, nx, nz, Math.round(4 + s * 62), { speed: 4 + s * 7.5, vx, vz });
        if (s > 0.04) {
            for (const c of colors) if (c !== undefined && typeof c === 'number') this.fx.scatter(x, y, z, vx, vz, { paint: Math.round(3 + s * 13), color: c, force: 0.6 + s });
            this.fx.scatter(x, y - 0.1, z, vx, vz, { plastic: Math.round(s * 34), glass: Math.round(s * 46 + (glass ? 70 : 0)), force: 0.6 + s * 0.9 });
        }
        if (this.smoke && s > 0.18) {
            _p.set(x, y - 0.2, z);
            this.smoke.spawn(_p, _vel.set(nx * 0.5, 0.5, nz * 0.5), 2 + Math.round(s * 7), { size: 0.34 + s * 0.35, speed: 1.5 + s * 2.5, opacity: 0.2 + s * 0.2, color: dust });
        }
    }

    /** Metal dragging along metal or a wall: a stream of sparks and the noise of it, while it lasts. */
    _grind(x, y, z, vx, vz, slide, dt) {
        this._sound();
        const k = clamp((slide - 3) / 16, 0.12, 1);
        this.audio.drag('scrape', k, this._far(x, z));
        this._grindT = (this._grindT || 0) + dt * (30 + k * 130);
        const n = Math.min(8, Math.floor(this._grindT));
        if (n > 0) {
            this._grindT -= n;
            const l = Math.hypot(vx, vz) || 1;
            this.fx.spark(x, y, z, vx / l, vz / l, n, { speed: 1.5 + slide * 0.22, vx: vx * 0.7, vz: vz * 0.7 });
        }
    }

    /** A bumper, a mirror... off the car and onto the road (carDeform.js cut it loose). */
    _partOff(v, part) {
        const m = v.mesh;
        this.stats.parts++;
        m.updateMatrixWorld(true);
        _p.set(part.x, part.y, part.z).applyMatrix4(m.matrixWorld);
        m.getWorldQuaternion(_q);
        const vx = v.velocity ? v.velocity.x : 0, vz = v.velocity ? v.velocity.y : 0;
        const ox = _p.x - v.position.x, oz = _p.z - v.position.z, l = Math.hypot(ox, oz) || 1, k = 1.2 + Math.random() * 2.6;
        _vel.set(vx * 0.35 + ox / l * k + (Math.random() - 0.5) * 2, 1.6 + Math.random() * 2.6, vz * 0.35 + oz / l * k + (Math.random() - 0.5) * 2);
        this.fx.part(part.geometry, part.material, _p, _q, _vel, part.size);
    }

    /** Lamps in the crumpled part are smashed. */
    _lamps(v) {
        if (!this.onLight) return;
        for (const [name, key] of [['headlight_left', 'headL'], ['headlight_right', 'headR'], ['taillight_left', 'tailL'], ['taillight_right', 'tailR']]) {
            if (v.brokenLights && v.brokenLights[key]) continue;
            const o = v.mesh.getObjectByName(name), f = o && o.userData.crashFine;
            if (!f) continue;
            const a = f.own.attributes.aCrush.array;
            let sum = 0;
            for (let i = 0; i < a.length; i += 3) sum += a[i];
            if (sum / (a.length / 3) < 0.3) continue;
            o.geometry.computeBoundingSphere();
            this.onLight(v, key, o, o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld));
        }
    }

    _airbag(v) {
        if (v.airbag || v.isTank || !v.model) return;
        let S;
        try { if (isOldCar(v.model.id || v.model)) return; S = cabinShape(v.model); } catch (e) { return; }
        const m = airbagMesh(), e = S.eye;
        m.position.set(e.x, e.y - 0.24, e.z - 0.31);
        m.rotation.x = -0.3;
        m.scale.setScalar(0.02);
        v.mesh.add(m);
        v.airbag = { mesh: m, t: 0 };
        this.bags.add(v);
        this.audio.airbag(v === this._player ? 0 : this._far(v.position.x, v.position.z));
    }

    _bagsStep(dt) {
        for (const v of this.bags) {
            const b = v.airbag;
            if (!b) { this.bags.delete(v); continue; }
            b.t += dt;
            // full in 35 ms, then it lets go: down to a limp bag hanging off the wheel
            const up = Math.min(1, b.t / 0.035), out = clamp((b.t - 0.12) / 1.5, 0, 1), limp = 1 - (1 - out) ** 2;
            const e = cabinShape(v.model).eye;
            b.mesh.scale.set(0.3 * up * (1 - 0.32 * limp), 0.31 * up * (1 - 0.28 * limp), 0.13 * up * (1 - 0.6 * limp));
            b.mesh.position.set(e.x, e.y - 0.24 - 0.13 * limp, e.z - 0.31);
            b.mesh.rotation.x = -0.3 - 0.12 * limp;
            if (b.t > 1.8) this.bags.delete(v);
        }
    }

    // --------------------------------------------------------------------------------------------
    // Wrecks
    // --------------------------------------------------------------------------------------------
    /** Makes a car a wreck: no one's driving it any more, it slides on with (vx, vz) and `spin`. */
    _wreck(v, vx, vz, spin) {
        if (!this.wrecks.has(v)) {
            this.wrecks.add(v);
            this.stats.wrecks++;
            v.crashed = true;
            v.driverGone = true;         // traffic.js retires its driver; parked cars leave it be
            v.inputThrottle = 0;
        }
        v.wreck = { vx, vz, spin: (v.wreck ? v.wreck.spin : 0) + spin, lock: 0.8, at: [] };
        this._mount(v);
    }

    /**
     * A car whose driver's just been shot carries on with nobody driving it (the traffic AI lets go):
     *   'swerve' the body jerks the wheel over: it lurches out of its lane, sliding, foot off the gas
     *   'floor'  the foot's gone down on the gas: it speeds up, the slumped weight pulling the wheel slowly round
     *   'drift'  it carries on off the line, slowing, wandering into the kerb or whatever's there
     *   'creep'  stopped or slow: the foot's off the brake and it idles forward, wandering
     * Off the gas it never quite stops: an automatic in drive with nobody on the brake creeps on at idle (`creep`
     * m/s). It stays one of `wrecks` (v.wreck with `drive`) until it hits something (a building: a crash, here; a
     * car: _impact makes it an ordinary wreck; a pole: poles.js).
     */
    runaway(v, mode) {
        if (!v || !v.position || v.isPlane || this.wrecks.has(v)) return;
        const fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0);
        const sp = Math.max(0, v.speed || 0);
        const side = Math.random() < 0.5 ? -1 : 1;
        const drive = {
            mode, t: 0, side,
            throttle: mode === 'floor' ? 0.75 + Math.random() * 0.25 : 0,
            steer: 0,
            target: mode === 'swerve' ? side * (0.35 + Math.random() * 0.25) : side * (0.02 + Math.random() * 0.05),
            wander: 1 + Math.random(),
            top: Math.max(sp + 8, 22 + Math.random() * 12),
            creep: 1.6 + Math.random() * 1.0
        };
        this._wreck(v, fx * sp, fz * sp, 0);
        v.wreck.drive = drive;
    }

    _drive(v, w, dt) {
        const d = w.drive;
        d.t += dt;
        const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
        let along = w.vx * fx + w.vz * fz;
        // the wheel: where the body leans on it
        if (d.mode === 'swerve' && d.t > 0.5 && d.t < 0.6) d.target *= 0.35;
        if (d.mode !== 'swerve' && (d.wander -= dt) <= 0) {
            d.wander = 0.8 + Math.random() * 1.6;
            d.target = d.side * (0.01 + Math.random() * (d.mode === 'floor' ? 0.09 : 0.06)) * (Math.random() < 0.15 ? -1 : 1);
        }
        d.steer += (d.target - d.steer) * Math.min(1, dt * (d.mode === 'swerve' ? 9 : 2));
        if (d.t > 25) d.throttle = 0;     // the foot slides off in the end
        // off the gas: slowing down to the idle creep, or pulled up to it from a standstill
        const acc = d.throttle > 0 ? d.throttle * 4.2 * Math.max(0, 1 - along / d.top)
            : along > d.creep ? -(d.mode === 'swerve' ? 2.2 : 1.1) : Math.min(1.2, (d.creep - along) * 1.5);
        along = Math.max(0, along + acc * dt);
        // turning: the bicycle model, as far as the tyres let it; past that it slides (the velocity lags the heading)
        let r = along * Math.tan(d.steer) / 2.7;
        const maxR = along > 1 ? 7.5 / along : r;
        const sliding = Math.abs(r) > Math.abs(maxR);
        v.yaw += r * dt;
        const grip = sliding ? 2.2 : 7;
        const nfx = -Math.sin(v.yaw), nfz = -Math.cos(v.yaw);
        const k = Math.min(1, grip * dt);
        // the new speed along where it's going now, its direction turned towards the heading as the tyres grip
        // (from a standstill there's no direction yet: the way it's pointing)
        const sp0 = Math.hypot(w.vx, w.vz);
        const cx = sp0 > 0.05 ? (w.vx / sp0) * along : nfx * along, cz = sp0 > 0.05 ? (w.vz / sp0) * along : nfz * along;
        w.vx = cx + (nfx * along - cx) * k;
        w.vz = cz + (nfz * along - cz) * k;
        v.steerAngle = d.steer;
        v.tyreSlip = sliding ? 0.5 : 0;
        const sp = Math.hypot(w.vx, w.vz);
        const nx = v.position.x + w.vx * dt, nz = v.position.z + w.vz * dt;
        if (this._blocked(v, nx + nfx * ((v.length || 4.5) / 2 - 0.8), nz + nfz * ((v.length || 4.5) / 2 - 0.8))) {
            this._wallHit(v, w, sp, nfx, nfz);
            return;
        }
        v.position.x = nx;
        v.position.z = nz;
        v.speed = w.vx * nfx + w.vz * nfz;
        if (v.velocity) { v.velocity.x = w.vx; v.velocity.y = w.vz; }
        v.wheelRoll = (v.wheelRoll || 0) + (v.speed * dt) / (v.wheelRadius || 0.33);
    }

    /** A runaway car into a building: folded up, glass gone if it was hard, stopped (bounced a little). */
    _wallHit(v, w, sp, fx, fz) {
        w.drive = null;
        const L = (v.length || 4.5) / 2;
        const x = v.position.x + fx * L, z = v.position.z + fz * L;
        if (sp > C.MIN_IMPACT) this._wallCrash(v, { x, z, nx: -fx, nz: -fz, vx: w.vx, vz: w.vz, width: 3 }, sp);
        w.vx = -fx * sp * 0.05;
        w.vz = -fz * sp * 0.05;
        w.spin = (Math.random() - 0.5) * clamp(sp / 18, 0, 1) * 1.2;
        w.lock = 0.9;
    }

    _slide(v, dt) {
        const w = v.wreck;
        if (!w || v.psyFly) return;     // (lifted / thrown by telekinesis: game.html moves it)
        if (w.drive) { this._drive(v, w, dt); return; }
        const sp = Math.hypot(w.vx, w.vz);
        if (sp > 0.01 || Math.abs(w.spin) > 0.01) {
            const soft = this.soft ? this.soft(v.position.x, v.position.z) : false;
            const slip = stepWreck(w, v, dt, C.WRECK_GRIP * (soft ? 0.75 : 1));
            v.yaw += w.spin * dt;
            v.position.x += w.vx * dt;
            v.position.z += w.vz * dt;
            const hit = this._wallTouch(v);
            if (hit) {
                v.position.x += hit.nx * hit.depth; v.position.z += hit.nz * hit.depth;
                const r = resolveHit(this._body(v, w.vx, w.vz), null, hit);
                if (r.closing > 0) {
                    const vx = w.vx, vz = w.vz;
                    w.vx += r.a.x; w.vz += r.a.z; w.spin = clamp(w.spin + r.a.w, -PHYS.MAX_SPIN, PHYS.MAX_SPIN);
                    if (r.closing > C.MIN_IMPACT && this.time - (v._wallAt || -9) > C.WALL_COOLDOWN) { v._wallAt = this.time; this._wallCrash(v, { ...hit, vx, vz }, r.closing); }
                    else if (Math.abs(r.slide) > 3) this._grind(hit.x, (v.position.y || 0) + 0.6, hit.z, vx, vz, Math.abs(r.slide), dt);
                }
            }
            const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
            v.speed = w.vx * fx + w.vz * fz;
            if (v.velocity) { v.velocity.x = w.vx; v.velocity.y = w.vz; }
            v.wheelRoll = (v.wheelRoll || 0) + (v.speed * dt * (1 - (w.lock || 0))) / (v.wheelRadius || 0.33);
            this._scrub(v, w, slip, soft, dt);
        } else {
            v.speed = 0;
            if (v.velocity) v.velocity.set(0, 0);
        }
    }

    /** What a sliding wreck leaves: rubber on the road, smoke off the tyres, sparks from whatever's dragging. */
    _scrub(v, w, slip, soft, dt) {
        if (slip < 1.2) { w.at.length = 0; return; }
        const y = v.position.y || 0, far = this._far(v.position.x, v.position.z);
        if (far > 90) return;
        const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw), L = v.length || 4.5, W = v.width || 1.9, k = clamp(slip / 13, 0, 1);
        if (!soft) this.audio.drag('skid', k, far);
        const sp = Math.hypot(w.vx, w.vz);
        for (let i = 0; i < 4; i++) {
            const lz = (i < 2 ? -1 : 1) * L * 0.29, lx = (i % 2 ? 1 : -1) * W * 0.42;
            const x = v.position.x + lx * cy + lz * sy, z = v.position.z - lx * sy + lz * cy;
            const p = w.at[i];
            if (!p) { w.at[i] = { x, z }; continue; }
            if (Math.hypot(x - p.x, z - p.z) < 0.26) continue;
            if (!soft) this.fx.mark(p.x, p.z, x, z, y + 0.5);
            p.x = x; p.z = z;
            if (this.smoke && Math.random() < k * (soft ? 0.5 : 0.22)) this.smoke.spawn(_p.set(x, y + 0.12, z), _vel.set(0, 0.5, 0), 1, { size: 0.3, speed: 0.8, opacity: 0.16 + 0.16 * k, color: soft ? 0x8a7a62 : 0xc9c9c6 });
        }
        // the crumpled end on the road
        if (!soft && (v.damage || 0) > 0.45 && sp > 2.5) {
            this.audio.drag('scrape', clamp(sp / 15, 0, 1) * 0.8, far);
            const end = (v.crashFront || 0) > 0.05 ? -1 : 1;
            w.sparkT = (w.sparkT || 0) + dt * sp * 9;
            const n = Math.min(7, Math.floor(w.sparkT));
            if (n > 0) {
                w.sparkT -= n;
                const lx = (Math.random() - 0.5) * W * 0.7, lz = end * L * 0.42;
                this.fx.spark(v.position.x + lx * cy + lz * sy, y, v.position.z - lx * sy + lz * cy, w.vx / sp, w.vz / sp, n, { low: true, speed: 1.5 + sp * 0.45 });
            }
        }
    }

    /** The wall a car's footprint is in, if any: { x, z, nx, nz, depth }. */
    _wallTouch(v) {
        const g = this.spatialGrid;
        if (!g || typeof g.queryRadius !== 'function') return null;
        const res = this._q || (this._q = []);
        g.queryRadius(v.position.x, v.position.z, (v.length || 4.5) / 2 + 1.5, res, 'STATIC');
        if (!res.length) return null;
        const cs = this._circles(v, this._cw || (this._cw = [{}, {}, {}]));
        const y = v.position.y || 0;
        let best = null;
        for (const it of res) {
            if (!it.box || (it.userData && (it.userData.knock || (it.userData.standOn && it.box.max && y + 0.15 > it.box.max.y)))) continue;
            if (it.maxY !== undefined && it.maxY < y + 0.3) continue;
            if (it.box.min && (it.box.min.y > y + 1.4 || it.box.max.y < y + 0.3)) continue;
            for (const c of cs) {
                const px = clamp(c.x, it.minX, it.maxX), pz = clamp(c.z, it.minZ, it.maxZ);
                let dx = c.x - px, dz = c.z - pz, d = Math.hypot(dx, dz), depth = c.r - d;
                if (d < 1e-4) {
                    const gaps = [c.x - it.minX, it.maxX - c.x, c.z - it.minZ, it.maxZ - c.z], m = Math.min(...gaps), i = gaps.indexOf(m);
                    dx = i === 0 ? -1 : i === 1 ? 1 : 0; dz = i === 2 ? -1 : i === 3 ? 1 : 0; d = 1; depth = c.r + m;
                }
                if (depth > 0 && (!best || depth > best.depth)) best = { x: px, z: pz, nx: dx / d, nz: dz / d, depth, width: 3 };
            }
        }
        return best;
    }

    /** Would the car's middle be inside a building at (x, z)? */
    _blocked(v, x, z) {
        const g = this.spatialGrid;
        if (!g || typeof g.queryRadius !== 'function') return false;
        const res = this._q || (this._q = []);
        g.queryRadius(x, z, 1.2, res, 'STATIC');
        for (const it of res) {
            if (it.userData && it.userData.knock) continue;   // (poles: poles.js)
            if (it.box && x > it.minX - 0.8 && x < it.maxX + 0.8 && z > it.minZ - 0.8 && z < it.maxZ + 0.8 && (it.maxY === undefined || it.maxY > 0.5)) return true;
        }
        return false;
    }

    // --------------------------------------------------------------------------------------------
    // The body
    // --------------------------------------------------------------------------------------------
    /** Shows a traffic car with its own mesh (instancedFleet.js hides its instance while it is). */
    _mount(v) {
        if (!v.mesh) return;
        if (!v.mesh.parent) {
            this.scene.add(v.mesh);
            v._crashMounted = true;
            this.mounted.add(v);
        }
        this._syncMesh(v);
    }

    _syncMesh(v) {
        if (!v._crashMounted || !v.mesh) return;
        if (!v.psyQuat && v._followGround) v._followGround(0);   // (a wreck sliding to a stop stays on the ground)
        v.mesh.position.set(v.position.x, v.position.y || 0, v.position.z);
        if (v.psyQuat) { v.mesh.quaternion.copy(v.psyQuat); return; }   // tumbled by telekinesis: lies as it landed
        const R = v.crashRock, on = R && R.on;
        v.mesh.rotation.order = 'YXZ';
        v.mesh.rotation.y = v.yaw || 0;
        v.mesh.rotation.x = (v.groundPitch || 0) + (on ? R.pitch : 0);
        v.mesh.rotation.z = (v.groundRoll || 0) + (on ? R.roll : 0);
        if (on) v.mesh.position.y += R.dy;
    }

    /** What a crash left on the car, off again. @returns {boolean} there was something */
    _clean(v) {
        const any = this.deform.restore(v);
        if (v._circle0 && v._circleOffsets) { for (let i = 0; i < 3; i++) v._circleOffsets[i] = v._circle0[i]; v._circle0 = null; }
        if (v.airbag) { v.mesh.remove(v.airbag.mesh); v.airbag = null; }
        v.steam = null; v.crashFront = 0; v.crashPush = null;
        this.steaming.delete(v); this.bags.delete(v); this.pushing.delete(v);
        v.damage = 0;
        this.wrecks.delete(v);
        return any;
    }

    /**
     * The body shop (autoShop.js): every dent beaten out and what fell off put back, the smoke stopped, on a car that
     * stays where it is (unlike _restore, nothing's unmounted). @returns {boolean} there was something to fix
     */
    repair(v) {
        if (!v || !v.mesh) return false;
        const hurt = (v.damage || 0) > 0;
        return this._clean(v) || hurt;
    }
    /** How battered it looks: dented meshes, parts off, `damage` (0 = like new). */
    bodyDamage(v) {
        if (!v || !v.mesh) return 0;
        let n = 0;
        v.mesh.traverse((o) => { if (o.isMesh && o.userData.crashOrig) n++; });
        return n ? Math.max(0.05, v.damage || 0) + n * 0.02 : v.damage || 0;
    }

    /** Back to new (a recycled traffic car): original geometry, glass back, instanced again. */
    _restore(v) {
        if (!v.mesh) return;
        this._clean(v);
        if (v._crashMounted && v.mesh.parent) v.mesh.parent.remove(v.mesh);
        v._crashMounted = false;
        this.mounted.delete(v);
    }

    /**
     * A small dent where something (a fist, a pole) hit car `v` at world (x, y, z), pushed along (dx, dz): `radius` and
     * `depth` in metres (`dy`: pushed down / up too, e.g. landing on it). Repeated hits on the same spot add up.
     */
    dentAt(v, x, y, z, dx, dz, radius = 0.3, depth = 0.04, dy = 0) {
        if (!v.mesh) return;
        if (!v.isPlayer && !v.mesh.parent) this._mount(v);
        v.mesh.updateMatrixWorld(true);
        const m = v.mesh.matrixWorld.clone().invert();
        const hit = new THREE.Vector3(x, y, z).applyMatrix4(m), dir = new THREE.Vector3(dx, dy, dz);
        if (dir.lengthSq() < 1e-6) return;
        dir.transformDirection(m);
        this.deform.apply(v, { x: hit.x, y: hit.y, z: hit.z, dx: dir.x, dy: dir.y, dz: dir.z, radius: Math.max(0.24, radius), depth, seed: Math.random() * 100, tear: depth > 0.18 ? 0.5 : 0 });
        if (depth > 0.12) this._lamps(v);
    }

    /** Breaks the window on the side of `v` nearest (x, z) when the hit is hard enough. */
    _breakGlass(v, x, z, s, ctx) {
        if (!this.glass || s < 0.24 || !v.mesh) return false;
        const fx = -Math.sin(v.yaw || 0), fz = -Math.cos(v.yaw || 0);
        const rx = Math.cos(v.yaw || 0), rz = -Math.sin(v.yaw || 0);
        const dx = x - v.position.x, dz = z - v.position.z;
        const along = dx * fx + dz * fz, side = dx * rx + dz * rz;
        const L = (v.length || 4.5) / 2;
        const which = Math.abs(along) > L * 0.55 ? (along > 0 ? 'front' : 'back') : side > 0 ? 'right' : 'left';
        let broke = false;
        const smash = (w) => { try { if (!this.glass.isBroken(v, w) && this.glass.breakWindow(v, w, ctx, false)) broke = true; } catch (e) { /* cars without modelled glass */ } };
        // The windscreen's laminated: it crazes over and stays in, until something really big. The rest is tempered: it goes.
        if (s > 0.3 && (which === 'front' || s > 0.7)) this._craze(v);
        if (which === 'front') { if (s > 0.85) smash('front'); } else if (which !== 'back' || s > 0.4) smash(which);
        // the shell twisting takes others with it
        if (s > 0.45) for (const w of ['left', 'right', 'back']) if (w !== which && Math.random() < (s - 0.4) * 0.9) smash(w);
        return broke;
    }

    _craze(v) {
        const o = v.mesh.getObjectByName('windshield');
        if (!o || !o.visible || o.userData.crashMat0 || (this.glass.isBroken && this.glass.isBroken(v, 'front'))) return;
        const u = o.userData, S = u.windowSize || { w: 1.3, h: 0.6 };
        const g = o.geometry.clone(), P = g.attributes.position, uv = new Float32Array(P.count * 2), flip = Math.random() < 0.5 ? -1 : 1, k = 1 / Math.max(S.w, 0.5);
        for (let i = 0; i < P.count; i++) { uv[i * 2] = 0.5 + flip * P.getX(i) * k; uv[i * 2 + 1] = 0.5 + P.getY(i) * k; }
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        u.crashOrig = o.geometry; u.crashMat0 = o.material;
        o.geometry = g;
        o.material = crackedGlass();
    }

    // --------------------------------------------------------------------------------------------
    // Sparks, bits, smoke
    // --------------------------------------------------------------------------------------------
    /**
     * Sparks at `point` thrown along (nx, nz): a burst round the impact height (point.y), or with `low` a stream off the
     * road from metal dragged on it (a bare rim: game.html), fast along (nx, nz) at `speed` and hardly lifting.
     */
    _sparksAt(point, nx, nz, n, low = false, speed = 0) {
        this.fx.spark(point.x, point.y, point.z, nx, nz, Math.round(n * 1.6), { low, speed: low ? 3 + speed * 0.4 : 5 + n * 0.12 });
    }

    _debrisAt(point, a, b, n) {
        this.fx.scatter(point.x, point.y, point.z, 0, 0, { plastic: n * 2, glass: n * 2, paint: n, color: typeof a.color === 'number' ? a.color : 0x888888 });
    }

    _effects(dt, listener) {
        this.fx.step(dt, listener);
        const near = (v) => Math.abs(v.position.x - listener.x) < 120 && Math.abs(v.position.z - listener.z) < 120;
        const nose = (v, back) => {
            const L = (v.length || 4.5) / 2 - back;
            return _p.set(v.position.x - Math.sin(v.yaw || 0) * L, (v.position.y || 0) + 0.85, v.position.z - Math.cos(v.yaw || 0) * L);
        };
        this._smokeT = (this._smokeT || 0) - dt;
        const puff = this._smokeT <= 0;
        if (puff) this._smokeT = 0.11;
        // Burst radiators: steam under pressure, then a wisp; the coolant running out under the nose
        for (const v of this.steaming) {
            const S = v.steam;
            if (!S || v.burnt) { this.steaming.delete(v); continue; }
            S.t += dt;
            if (S.t > S.life) { this.steaming.delete(v); continue; }
            if (!near(v) || v.psyFly) continue;
            const k = Math.exp(-S.t / 14);
            this.audio.drag('hiss', 0.15 + 0.85 * k, this._far(v.position.x, v.position.z));
            const o = nose(v, 0.65);
            if (puff && this.smoke && Math.random() < 0.35 + 0.65 * k) this.smoke.spawn(o.set(o.x + (Math.random() - 0.5) * 0.7, o.y, o.z + (Math.random() - 0.5) * 0.7), _vel.copy(_up), 1, { size: 0.22 + 0.2 * k, speed: 1.1 + 1.6 * k, opacity: 0.16 + 0.3 * k, color: 0xe4e8ea });
            if (Math.abs(v.speed || 0) < 0.4) { const q = nose(v, 0.75); this.fx.leak(v, q.x, q.z, v.position.y || 0, 0.35 + 0.75 * Math.min(1, S.t / 30)); }
        }
        // Smoke from under battered bonnets
        if (!this.smoke || !puff) return;
        for (const v of this.track.keys()) {
            const d = v.damage || 0;
            if (d < C.SMOKE_FROM || !v.position || !near(v) || (v.steam && v.steam.t < 12)) continue;
            const heavy = d > 1.15;
            if (Math.random() > (heavy ? 0.8 : 0.4)) continue;
            this.smoke.spawn(nose(v, 0.8), _up, 1, { size: heavy ? 0.42 : 0.28, speed: 1.2, opacity: heavy ? 0.5 : 0.28, color: heavy ? 0x2e2d2c : 0x9a9a9a });
        }
    }

    /** Objects of every material a crash brings out, for the load-time compile. */
    warm(paint) {
        const g = new THREE.Group(), box = new THREE.BoxGeometry(0.01, 0.01, 0.01);
        box.setAttribute('aCrush', new THREE.Float32BufferAttribute(new Float32Array(24), 1));
        for (const m of [paint, crackedGlass(), airbagMesh().material]) { const o = new THREE.Mesh(box, m); o.castShadow = o.receiveShadow = true; g.add(o); }
        return g;
    }

    getStats() {
        return { ...this.stats, wrecksNow: this.wrecks.size, dented: this.mounted.size, ...this.fx.stats() };
    }
}
