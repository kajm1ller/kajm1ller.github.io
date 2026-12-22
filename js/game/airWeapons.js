/**
 * Built-in weapons of the armed aircraft (the fighter jet and the military helicopter).
 *
 *   fighter:  20mm HE cannon (along the nose) and heat-seeking missiles that lock on
 *   military: 30mm HE chain gun (slaved to where you look), unguided rocket pods and
 *             laser-guided missiles that lock on
 *
 * Guns fire fast high-explosive rounds (a small blast where they land), rockets fly straight,
 * missiles home on whatever they were locked onto (planes, helicopters, cars) with a lead
 * pursuit. Locking: keep a target inside the seeker cone, in range and in sight, for `lockTime`.
 * Everything that touches the game (targets, the world, damage) comes in through `deps`, so the
 * maths here is plain and tested (test/unit/airWeapons.test.js).
 */
import * as THREE from 'three';

export const AIR_WEAPONS = Object.freeze({
    fighter: [
        { id: 'cannon', name: '20mm CANNON', kind: 'gun', ammo: 510, rate: 0.05, speed: 1000, spread: 0.005, range: 1800,
            blast: 2.4, damage: 70, carHits: 3, airHits: 3, aim: 'nose' },
        { id: 'aam', name: 'SEEKER MISSILES', kind: 'missile', ammo: 6, rate: 0.6, speed: 620, accel: 420, turn: 3.4, range: 3200,
            cone: 0.2, lockTime: 0.9, blast: 10, damage: 450, fuse: 7, life: 8, aim: 'nose', scale: 3.4 }
    ],
    military: [
        { id: 'chaingun', name: '30mm CHAIN GUN', kind: 'gun', ammo: 300, rate: 0.1, speed: 800, spread: 0.009, range: 1300,
            blast: 3.2, damage: 95, carHits: 2, airHits: 2, aim: 'look' },
        { id: 'rockets', name: 'ROCKET PODS', kind: 'rocket', ammo: 38, rate: 0.16, speed: 340, accel: 300, range: 1600,
            spread: 0.014, blast: 6, damage: 260, life: 6, aim: 'look', scale: 2.4 },
        { id: 'atgm', name: 'GUIDED MISSILES', kind: 'missile', ammo: 8, rate: 1.0, speed: 300, accel: 220, turn: 2.2, range: 2200,
            cone: 0.28, lockTime: 1.3, blast: 9, damage: 520, fuse: 4.5, life: 10, aim: 'look', scale: 3.2 }
    ]
});

/** The weapons an aircraft type carries, or null when it's unarmed. */
export function airLoadout(type) {
    return AIR_WEAPONS[type] || null;
}

// ---- Pure helpers (tested) ----

/**
 * The best lock candidate: inside `cone` (radians from `dir`) and `range` of `origin`, nearest the
 * middle of the cone (with a little preference for near ones). `dir` must be unit length.
 * Targets: [{ pos, yOff?, r? }]. Returns { target, angle, dist } or null.
 */
export function pickLockTarget(origin, dir, targets, cone, range, skip = null) {
    let best = null, bestScore = Infinity;
    for (const t of targets) {
        if (skip && skip(t)) continue;
        const x = t.pos.x - origin.x, y = t.pos.y + (t.yOff || 0) - origin.y, z = t.pos.z - origin.z;
        const d = Math.hypot(x, y, z);
        if (d < 8 || d > range) continue;
        const c = (x * dir.x + y * dir.y + z * dir.z) / d;
        const angle = Math.acos(Math.max(-1, Math.min(1, c)));
        if (angle > cone) continue;
        const score = angle / cone + 0.25 * d / range;
        if (score < bestScore) { bestScore = score; best = { target: t, angle, dist: d }; }
    }
    return best;
}

/** Closest distance from point c to the segment a→b. */
export function segmentPointDistance(a, b, c) {
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const len2 = abx * abx + aby * aby + abz * abz;
    let t = len2 > 0 ? ((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(a.x + abx * t - c.x, a.y + aby * t - c.y, a.z + abz * t - c.z);
}

/**
 * Lead pursuit: where to fly to meet a target at `tp` moving at `tv`, from `pos` at `speed`.
 * (A first-order intercept: aim at where it will be after the time it takes to get there now.)
 */
export function interceptPoint(pos, speed, tp, tv, out = new THREE.Vector3()) {
    const d = Math.hypot(tp.x - pos.x, tp.y - pos.y, tp.z - pos.z);
    const t = Math.min(4, d / Math.max(1, speed));
    return out.set(tp.x + tv.x * t, tp.y + tv.y * t, tp.z + tv.z * t);
}

/** Turns unit vector `dir` toward unit vector `want` by at most `maxAngle` radians (in place). */
export function turnToward(dir, want, maxAngle) {
    const c = Math.max(-1, Math.min(1, dir.dot(want)));
    const ang = Math.acos(c);
    if (ang <= maxAngle || ang < 1e-6) return dir.copy(want);
    // slerp by maxAngle / ang
    const k = maxAngle / ang;
    const s = Math.sin(ang);
    const a = Math.sin((1 - k) * ang) / s, b = Math.sin(k * ang) / s;
    return dir.set(dir.x * a + want.x * b, dir.y * a + want.y * b, dir.z * a + want.z * b).normalize();
}

/** Ammo for a fresh (or rearmed) aircraft: { weaponId: count }. */
export function fullAmmo(loadout) {
    const a = {};
    for (const w of loadout) a[w.id] = w.ammo;
    return a;
}

// ---- The system ----

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _want = new THREE.Vector3(), _tp = new THREE.Vector3();
const FIRE = new THREE.Color(1, 0.62, 0.25), SMOKE = new THREE.Color(0.78, 0.78, 0.76), DARK = new THREE.Color(0.22, 0.2, 0.19);

export class AirWeapons {
    /**
     * deps: {
     *   scene, missileGeo, missileMat, rocketMat, tracerGeo, tracerMat,
     *   fire, smoke                         ParticlePools (impacts.js) for flames and trails
     *   raycastWorld(origin, dir, len)      -> { point, normal, distance } | null
     *   groundY(x, z)                       ground height
     *   targets()                           [{ key, pos, yOff, r, air, kind }] (fresh each step; never the shooter)
     *   onImpact(point, weapon, target|null, surface|null)
     *   sound(kind, weapon, pos)            'fire' | 'launch' | 'empty' (optional)
     * }
     */
    constructor(deps) {
        this.deps = deps;
        this.shots = [];             // rounds, rockets and missiles in flight
        this.lock = { key: null, t: 0, locked: false, target: null, losT: 0, los: true };
        this.ammoState = new WeakMap();   // aircraft -> { sel, ammo, cool, rearmT }
        this._tracers = [];
        this._targets = [];
        this._targetsFresh = false;
        this.stats = { fired: 0, hits: 0 };
    }

    /** The aircraft's armament state (made on first use). */
    stateOf(v) {
        const lo = airLoadout(v && v.aircraftType);
        if (!lo) return null;
        let s = this.ammoState.get(v);
        if (!s) { s = { sel: 0, ammo: fullAmmo(lo), cool: 0, rearmT: 0, loadout: lo }; this.ammoState.set(v, s); }
        return s;
    }

    /** The selected weapon, or null when "your own guns" is picked (index == loadout length). */
    selected(v) {
        const s = this.stateOf(v);
        return s && s.sel < s.loadout.length ? s.loadout[s.sel] : null;
    }

    /** Q: next weapon (the last slot is the gun in your hand). Returns its name. */
    cycle(v, step = 1) {
        const s = this.stateOf(v);
        if (!s) return null;
        const n = s.loadout.length + 1;
        s.sel = ((s.sel + step) % n + n) % n;
        this._clearLock();
        const w = this.selected(v);
        return w ? w.name : 'YOUR GUN';
    }

    /** A click: a missile goes as soon as it can (one per click, even mid-cooldown). */
    queue(v) {
        const s = this.stateOf(v);
        if (s) s.queued = true;
    }

    select(v, id) {
        const s = this.stateOf(v);
        if (!s) return false;
        const i = s.loadout.findIndex((w) => w.id === id);
        if (i < 0) return false;
        s.sel = i;
        this._clearLock();
        return true;
    }

    _clearLock() {
        Object.assign(this.lock, { key: null, t: 0, locked: false, target: null, losT: 0, los: true });
    }

    _freshTargets() {
        if (!this._targetsFresh) {
            this._targets = this.deps.targets() || [];
            this._targetsFresh = true;
        }
        return this._targets;
    }

    /**
     * Each step for the aircraft being flown: lock-on, firing, rearming on the ground.
     * ctl: { trigger, origin (Vector3, the muzzle), dir (unit aim), noseDir, vel (aircraft velocity) }
     */
    tick(v, dt, ctl) {
        const s = this.stateOf(v);
        if (!s) return;
        s.cool = Math.max(0, s.cool - dt);
        // rearmed when sat on the ground, stopped, for a few seconds
        if (v.onGround && v.speed < 2) {
            s.rearmT += dt;
            if (s.rearmT > 3 && s.loadout.some((w) => s.ammo[w.id] < w.ammo)) {
                s.ammo = fullAmmo(s.loadout);
                s.rearmT = 0;
                this.rearmed = performance.now();
            }
        } else s.rearmT = 0;

        const w = this.selected(v);
        if (!w || w.kind !== 'missile') { if (this.lock.key) this._clearLock(); }
        else this._updateLock(w, ctl, dt);

        // guns hold the trigger; rockets ripple while held; missiles fire one a click
        const held = s.held;
        s.held = !!ctl.trigger;
        if (!w || !ctl.trigger || s.cool > 0) return;
        if (w.kind === 'missile' && held && !s.queued) return;
        s.queued = false;
        if (s.ammo[w.id] <= 0) {
            s.cool = 0.4;
            if (this.deps.sound) this.deps.sound('empty', w, ctl.origin);
            return;
        }
        s.ammo[w.id]--;
        s.cool = w.rate;
        this.stats.fired++;
        this._launch(w, ctl);
    }

    _updateLock(w, ctl, dt) {
        const L = this.lock;
        const targets = this._freshTargets();
        // keep the one we have while it stays in the cone (a little wider once locked), else find the best
        let cur = L.key ? targets.find((t) => t.key === L.key) : null;
        if (cur) {
            const keep = pickLockTarget(ctl.origin, ctl.dir, [cur], w.cone * (L.locked ? 1.6 : 1.15), w.range * 1.05);
            if (!keep) cur = null;
        }
        if (!cur) {
            const best = pickLockTarget(ctl.origin, ctl.dir, targets, w.cone, w.range);
            cur = best ? best.target : null;
            if (!cur || cur.key !== L.key) { L.t = 0; L.locked = false; L.losT = 0; L.los = true; }
        }
        L.key = cur ? cur.key : null;
        L.target = cur;
        if (!cur) return;
        // in sight? (checked a few times a second: a wall or a hill between breaks the lock)
        L.losT -= dt;
        if (L.losT <= 0 && this.deps.raycastWorld) {
            L.losT = 0.2;
            _a.set(cur.pos.x, cur.pos.y + (cur.yOff || 0), cur.pos.z).sub(ctl.origin);
            const d = _a.length();
            const hit = d > 1 ? this.deps.raycastWorld(ctl.origin, _a.divideScalar(d), d - (cur.r || 2) - 1) : null;
            L.los = !hit;
        }
        if (!L.los) { L.t = 0; L.locked = false; return; }
        L.t += dt;
        if (L.t >= w.lockTime) L.locked = true;
    }

    /** Right click: skip to the next candidate in the cone. */
    nextTarget(v, ctl) {
        const w = this.selected(v);
        if (!w || w.kind !== 'missile') return false;
        const targets = this._freshTargets();
        const cur = this.lock.key;
        const best = pickLockTarget(ctl.origin, ctl.dir, targets, w.cone * 1.3, w.range, (t) => t.key === cur);
        if (!best) return false;
        Object.assign(this.lock, { key: best.target.key, target: best.target, t: 0, locked: false, losT: 0, los: true });
        return true;
    }

    _launch(w, ctl) {
        const d = this.deps;
        const dir = _a.copy(ctl.dir);
        if (w.spread) {
            dir.x += (Math.random() - 0.5) * w.spread;
            dir.y += (Math.random() - 0.5) * w.spread;
            dir.z += (Math.random() - 0.5) * w.spread;
            dir.normalize();
        }
        const vel = ctl.vel || _b.set(0, 0, 0);
        const carry = Math.max(0, vel.dot(dir));
        const shot = {
            w, pos: ctl.origin.clone(), dir: dir.clone(),
            speed: w.kind === 'gun' ? w.speed + carry : carry + 25,
            travelled: 0, age: 0, mesh: null, target: null, lastTp: null, tv: new THREE.Vector3()
        };
        if (w.kind === 'missile' && this.lock.locked && this.lock.target) shot.target = this.lock.key;
        if (w.kind === 'gun') {
            shot.mesh = this._tracer();
        } else {
            shot.mesh = new THREE.Mesh(d.missileGeo, w.kind === 'missile' ? d.missileMat : d.rocketMat);
            shot.mesh.scale.setScalar(w.scale || 3);
            d.scene.add(shot.mesh);
        }
        if (shot.mesh) {
            shot.mesh.position.copy(shot.pos);
            shot.mesh.lookAt(_c.copy(shot.pos).add(shot.dir));
            shot.mesh.updateMatrix();
            shot.mesh.updateMatrixWorld(true);
        }
        this.shots.push(shot);
        if (d.sound) d.sound(w.kind === 'gun' ? 'fire' : 'launch', w, shot.pos);
        if (w.kind !== 'gun' && d.fire) {
            for (let i = 0; i < 6; i++) d.fire.emit(shot.pos.x, shot.pos.y, shot.pos.z, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 0.8, 0.25, 0.9, FIRE);
        }
    }

    _tracer() {
        let m = this._tracers.find((t) => !t.userData.busy);
        if (!m) {
            if (this._tracers.length >= 80) return null;
            m = new THREE.Mesh(this.deps.tracerGeo, this.deps.tracerMat);
            m.scale.set(7, 7, 3.5);
            m.matrixAutoUpdate = false;
            m.frustumCulled = false;
            this.deps.scene.add(m);
            this._tracers.push(m);
        }
        m.userData.busy = true;
        m.visible = true;
        return m;
    }

    _free(shot) {
        if (!shot.mesh) return;
        if (shot.w.kind === 'gun') { shot.mesh.userData.busy = false; shot.mesh.visible = false; }
        else this.deps.scene.remove(shot.mesh);
        shot.mesh = null;
    }

    /** Every step, flown or not: what's in the air flies on, homes, and goes off. */
    update(dt) {
        if (this.shots.length) this._fly(dt);
        this._targetsFresh = false;   // (the next step's tick builds the list afresh; this step's flight shared it)
    }

    _fly(dt) {
        const d = this.deps;
        const targets = this._freshTargets();
        for (let i = this.shots.length - 1; i >= 0; i--) {
            const s = this.shots[i];
            const w = s.w;
            s.age += dt;
            if (w.kind !== 'gun') s.speed = Math.min(w.speed, s.speed + (w.accel || 0) * dt);
            // homing
            if (s.target !== null && s.target !== undefined) {
                const t = targets.find((c) => c.key === s.target);
                if (!t) s.target = null;
                else {
                    _tp.set(t.pos.x, t.pos.y + (t.yOff || 0), t.pos.z);
                    if (s.lastTp && dt > 0) s.tv.subVectors(_tp, s.lastTp).divideScalar(dt);
                    s.lastTp = (s.lastTp || new THREE.Vector3()).copy(_tp);
                    interceptPoint(s.pos, s.speed, _tp, s.tv, _want).sub(s.pos);
                    const len = _want.length();
                    if (len > 0.01) turnToward(s.dir, _want.divideScalar(len), w.turn * Math.min(1, s.age * 3) * dt);
                }
            }
            const step = s.speed * dt;
            const from = _a.copy(s.pos);
            const to = _b.copy(s.pos).addScaledVector(s.dir, step);
            let hitPoint = null, hitTarget = null, surface = null;
            // what it meets on the way: a target (missiles go off near theirs), else the world
            let bestT = Infinity;
            for (const t of targets) {
                _c.set(t.pos.x, t.pos.y + (t.yOff || 0), t.pos.z);
                const reach = (t.r || 2) + (t.key === s.target ? w.fuse || 0 : (w.kind === 'gun' ? 0.4 : 1));
                if (Math.abs(_c.x - from.x) > step + reach + 2 || Math.abs(_c.z - from.z) > step + reach + 2) continue;
                if (segmentPointDistance(from, to, _c) <= reach) {
                    const along = _d.subVectors(_c, from).dot(s.dir);
                    if (along < bestT) { bestT = along; hitTarget = t; }
                }
            }
            if (hitTarget) hitPoint = from.clone().addScaledVector(s.dir, Math.max(0, Math.min(step, bestT)));
            const wall = d.raycastWorld ? d.raycastWorld(from, s.dir, hitTarget ? Math.max(0.01, bestT) : step) : null;
            if (wall) { hitPoint = wall.point.clone().addScaledVector(wall.normal || s.dir, 0.2); hitTarget = null; surface = wall; }
            if (!hitPoint && d.groundY) {
                const gy = d.groundY(to.x, to.z);
                if (Number.isFinite(gy) && to.y <= gy + 0.1) { hitPoint = to.clone(); hitPoint.y = gy + 0.3; surface = { point: new THREE.Vector3(to.x, gy, to.z), normal: new THREE.Vector3(0, 1, 0) }; }
            }
            s.pos.copy(to);
            s.travelled += step;
            const life = w.life || w.range / w.speed + 0.2;
            if (!hitPoint && (s.travelled > w.range * 1.1 || s.age > life)) {
                // out of fuel / range: missiles and rockets go off in the air, rounds just stop
                if (w.kind !== 'gun') hitPoint = s.pos.clone();
                else { this._free(s); this.shots.splice(i, 1); continue; }
            }
            if (hitPoint) {
                this._free(s);
                this.shots.splice(i, 1);
                if (hitTarget) this.stats.hits++;
                if (w.kind === 'gun') this._puff(hitPoint);
                d.onImpact(hitPoint, w, hitTarget, surface);
                continue;
            }
            if (s.mesh) {
                s.mesh.position.copy(s.pos);
                s.mesh.lookAt(_c.copy(s.pos).add(s.dir));
                s.mesh.updateMatrix();
                s.mesh.updateMatrixWorld(true);
            }
            // the motor's flame and the smoke it leaves
            if (w.kind !== 'gun') {
                const tail = _c.copy(s.pos).addScaledVector(s.dir, -0.9 * (w.scale || 3) * 0.3);
                if (d.fire) d.fire.emit(tail.x, tail.y, tail.z, -s.dir.x * 6, -s.dir.y * 6, -s.dir.z * 6, w.kind === 'missile' ? 0.9 : 0.6, 0.12, 1, FIRE);
                if (d.smoke) {
                    const n = Math.max(1, Math.round(step / 6));
                    for (let k = 0; k < n; k++) {
                        const f = k / n;
                        d.smoke.emit(tail.x - s.dir.x * step * f, tail.y - s.dir.y * step * f, tail.z - s.dir.z * step * f,
                            (Math.random() - 0.5) * 0.6, 0.2, (Math.random() - 0.5) * 0.6, w.kind === 'missile' ? 1.3 : 0.9, 2.6, 0.5, SMOKE);
                    }
                }
            }
        }
    }

    /** A high-explosive round bursting: a flash and a little dark smoke. */
    _puff(p) {
        const d = this.deps;
        if (d.fire) for (let i = 0; i < 4; i++) d.fire.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, 1.4, 0.18, 1, FIRE);
        if (d.smoke) for (let i = 0; i < 2; i++) d.smoke.emit(p.x, p.y + 0.4, p.z, (Math.random() - 0.5) * 1.2, 0.8, (Math.random() - 0.5) * 1.2, 1.6, 1.6, 0.55, DARK);
    }

    /** Debug / HUD: what's in the air. */
    inFlight() {
        let rounds = 0, missiles = 0;
        for (const s of this.shots) if (s.w.kind === 'gun') rounds++; else missiles++;
        return { rounds, missiles };
    }
}
