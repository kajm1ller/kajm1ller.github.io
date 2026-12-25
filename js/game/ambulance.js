/**
 * js/game/ambulance.js
 *
 * Somebody finds a body and calls 911 (npcLife.js `_bodies` -> `call(x, z)`): a little later an ambulance comes in
 * along the roads (snag.js RoadRouter, kept to the right) with its lights going and the siren on, pulls up near the
 * bodies, and two paramedics (real pedestrians, PedestrianSystem.spawnControlled, style 'medic') walk to each body,
 * kneel over it, load it onto a stretcher, carry it back and put it in; then the next. One call covers every body
 * within COVER of it, ones that turn up meanwhile too (`covers` keeps anyone else from calling it in); a body too far
 * from where it's parked and the crew gets back in and it moves up. Done, it drives off quietly and is gone.
 * Stolen, wrecked or with its crew dead, the call's over (it's just a van; someone may call again).
 * It's in the traffic list (TrafficManager.vehicles), so cars stop for it and it can be hit; it drives itself,
 * kinematically, slowing for whatever's ahead and going round it on the left after a moment. Local only.
 *
 *   const amb = new Ambulances({ scene, traffic, Vehicle, peds, nav: () => nav, groundAt, audio: () => ctx });
 *   amb.update(dt, { player: { x, z }, playerCar, listener: { x, z } });
 */
import * as THREE from 'three';
import { PoliceSirenAudio, textDecal } from './police.js';
import { RoadRouter } from './snag.js';
import { resetRig, poseWalk, strideRate } from './avatarPose.js';

export const AMB_CFG = {
    COVER: 220,         // m round a call: every body in it is this crew's, and nobody calls another
    DISPATCH: 7,        // s from the call to it setting off
    SPAWN: 180,         // m out it starts from (the roads there can be a long way round)
    SPEED: 15,          // m/s with the siren on
    CORNER: 6,          // m/s round a sharp turn
    PARK_NEAR: 30,      // m: a body further than this from it and it moves up
    WALK: 1.6,          // m/s the crew walk (carrying, a bit less)
    KNEEL: 3.5,         // s over each body
    LOAD: 1.5,          // s putting the stretcher in
    GONE: 260,          // m from the player, leaving: taken away
    GIVE_UP: 300        // s on a call before it leaves what's left
};

export const MEDIC_LINES = {
    arrive: ['Okay, where are they?', 'Dispatch, we are on scene.', 'Clear some space, please.', 'Alright, let\'s go.'],
    kneel: ['No pulse.', 'Yeah, this one\'s gone.', 'Nothing we can do for this one.', 'Time of death... call it.', 'Jesus. Okay.'],
    lift: ['On three. One, two, three.', 'Lift.', 'Watch the head.', 'Got it? Okay.'],
    again: ['Another one? What is going on today?', 'There\'s more over there.', 'Dispatch, we\'re going to need a bigger truck.', 'This town, man.'],
    crowd: ['Step back, please.', 'Nothing to see here, folks.', 'Coming through.', 'Give us some room.']
};

const _fwd = { x: 0, z: 0 };
function forward(yaw) { _fwd.x = -Math.sin(yaw); _fwd.z = -Math.cos(yaw); return _fwd; }
function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

/** The van dressed as an ambulance: red stripe, AMBULANCE down the sides (and mirrored on the nose), a red / white lightbar, corner strobes. */
function dress(v) {
    const root = v.mesh, m = v.model, c = m.cabin, half = m.width / 2;
    const red = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.4, metalness: 0.2 });
    for (const s of [-1, 1]) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.22, m.length * 0.9), red);
        stripe.position.set(s * (half + 0.01), c.belt - 0.12, 0);
        root.add(stripe);
        const word = textDecal('AMBULANCE', 2.3, 0.5, '#c8102e');
        if (word) { word.position.set(s * (half + 0.025), c.belt + 0.3, 0.4); word.rotation.y = s * Math.PI / 2; root.add(word); }
        const cross = textDecal('✚', 0.9, 0.5, '#1d4fb8', null, '900 170px Arial, sans-serif');
        if (cross) { cross.position.set(s * (half + 0.025), c.belt - 0.55, 0.4); cross.rotation.y = s * Math.PI / 2; root.add(cross); }
    }
    const nose = textDecal('AMBULANCE', 1.3, 0.3, '#c8102e');
    if (nose) { nose.position.set(0, c.belt - 0.15, -m.length / 2 - 0.03); nose.rotation.y = Math.PI; nose.scale.x = -1; root.add(nose); }
    const lights = [];
    const lamp = (color, w, x, y, z) => {
        const mat = new THREE.MeshBasicMaterial({ color });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.13, 0.22), mat);
        mesh.position.set(x, y, z);
        root.add(mesh);
        lights.push({ mat, on: new THREE.Color(color), off: new THREE.Color(color).multiplyScalar(0.18) });
    };
    const bar = c.front + c.rakeF + 0.25, back = c.rear - c.rakeR - 0.12;
    lamp(0xff1020, 0.36, -0.24, c.roof + 0.08, bar);
    lamp(0xffffff, 0.36, 0.24, c.roof + 0.08, bar);
    lamp(0xff1020, 0.22, -(c.halfW - 0.18), c.roof + 0.06, back);
    lamp(0xff1020, 0.22, c.halfW - 0.18, c.roof + 0.06, back);
    for (const L of lights) L.mat.color.copy(L.off);
    return lights;
}

/** The stretcher with a sheet over what's on it. */
function buildStretcher() {
    const g = new THREE.Group();
    const frame = new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.4, metalness: 0.7 });
    const sheet = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.9 });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 1.9), frame);
    g.add(bed);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.3, 4, 8), sheet);
    body.rotation.x = Math.PI / 2;
    body.scale.set(1.15, 1, 0.7);
    body.position.y = 0.15;
    g.add(body);
    for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 2.3), frame);
        rail.position.set(s * 0.3, 0, 0);
        g.add(rail);
    }
    return g;
}

/** A medic's own poses (state 'bar', so nothing else poses them): walking, carrying the stretcher, kneeling over someone. */
function poseMedic(rig, m) {
    if (!rig) return;
    if (m.pose === 'kneel') {
        resetRig(rig);
        const t = m.t || 0;
        rig.body.position.y = -0.4;
        rig.legL.rotation.x = -1.45;
        rig.kneeL.rotation.x = 1.6;
        rig.legR.rotation.x = 0.12;
        rig.kneeR.rotation.x = 1.75;
        rig.torso.rotation.x = 0.55 + Math.sin(t * 2) * 0.05;
        rig.shoulderL.rotation.set(-1.2, 0, -0.06);
        rig.shoulderR.rotation.set(-1.2, 0, 0.06);
        rig.elbowL.rotation.x = -0.35;
        rig.elbowR.rotation.x = -0.35;
        return;
    }
    poseWalk(rig, m.ph || 0, m.moving ? AMB_CFG.WALK : 0);
    if (m.pose === 'carry') {
        // both hands on the handles at the hip, in front (the lead) or behind (the back)
        rig.shoulderL.rotation.set(m.lead ? 0.35 : -0.45, 0, 0.12);
        rig.shoulderR.rotation.set(m.lead ? 0.35 : -0.45, 0, -0.12);
        rig.elbowL.rotation.x = m.lead ? -0.1 : -0.5;
        rig.elbowR.rotation.x = m.lead ? -0.1 : -0.5;
    }
}

export class Ambulances {
    /** @param {object} o { scene, traffic (TrafficManager), Vehicle, peds (PedestrianSystem), nav: () => CityNav, groundAt(x, z), audio: () => AudioContext } */
    constructor(o) {
        this.o = o;
        this.calls = [];
        this.bark = null;          // (ped, lines, key) a medic says something
        this._n = 0;
        this.ctl = { updatePed: (ped) => { const m = ped.medic; if (m) poseMedic(ped.mesh.userData.rig, m); }, onPanic: () => {} };
    }

    _router() {
        const nav = this.o.nav && this.o.nav();
        if (!this._roads && nav && nav.roads) this._roads = new RoadRouter(nav);
        return this._roads;
    }

    /** Is there a crew already coming for (or working) this spot? */
    covers(x, z) {
        return this.calls.some((c) => c.phase !== 'leaving' && Math.hypot(c.x - x, c.z - z) < AMB_CFG.COVER);
    }

    /** Someone's called it in. @returns {boolean} a new call (false: one's already on it) */
    call(x, z) {
        if (this.covers(x, z) || this.o.traffic.replicaMode) return false;     // (someone else's game runs these people)
        this.calls.push({ x, z, t: 0, phase: 'dispatch', medics: [], picked: 0 });
        return true;
    }

    /** The bodies this call is for, nearest (x, z) first. */
    _bodies(c, x, z) {
        const out = [];
        for (const p of this.o.peds.pedestrians) {
            if (!p.isDead || !p.mesh || p.net || p.tkHold || p.state === 'ragdoll' || p.state === 'dying' || p.state === 'held' || p.medicTaken) continue;
            const q = p.mesh.position;
            if (Math.hypot(q.x - c.x, q.z - c.z) < AMB_CFG.COVER) out.push([Math.hypot(q.x - x, q.z - z), p]);
        }
        out.sort((a, b) => a[0] - b[0]);
        return out.map((e) => e[1]);
    }

    // ------------------------------------------------------------------ the van
    _spawnVan(c, tx, tz) {
        const R = this._router();
        if (!R) return false;
        for (let tries = 0; tries < 6; tries++) {
            const a = Math.random() * Math.PI * 2;
            const s = R.closestOnRoad(tx + Math.cos(a) * AMB_CFG.SPAWN, tz + Math.sin(a) * AMB_CFG.SPAWN);
            const route = s && R.route(s.x, s.z, tx, tz);
            if (!route || route.length < 2) continue;
            const [x0, z0] = route[0], [x1, z1] = route[1];
            const v = new this.o.Vehicle(`ambulance_${++this._n}`, x0, z0, Math.atan2(-(x1 - x0), -(z1 - z0)), 0xf4f4f0, false, 'panelvan');
            v.initMesh(this.o.scene);
            v.isAmbulance = true;
            c.lights = dress(v);
            this.o.traffic.vehicles.push(v);
            c.v = v;
            c.route = route;
            c.ri = 1;
            c.speed = 10;
            c.offset = 0;
            c.blockedT = 0;
            c.siren = new PoliceSirenAudio(this.o.audio && this.o.audio());
            return true;
        }
        return false;
    }

    _routeTo(c, tx, tz) {
        const R = this._router(), p = c.v.position;
        const route = R && R.route(p.x, p.z, tx, tz);
        if (!route) return false;
        route.unshift([p.x, p.z]);
        c.route = route;
        c.ri = 1;
        return true;
    }

    /** Along the route; @returns {boolean} arrived */
    _drive(c, dt, ctx) {
        const v = c.v, p = v.position, R = c.route;
        const look = Math.max(5, c.speed * 0.6);
        while (c.ri < R.length - 1 && Math.hypot(R[c.ri][0] - p.x, R[c.ri][1] - p.z) < look) c.ri++;
        const [ex, ez] = R[R.length - 1];
        const left = Math.hypot(ex - p.x, ez - p.z);
        if (c.ri >= R.length - 1 && left < 2.5) { this._hold(c, dt); return true; }
        const f = forward(v.yaw);
        // aim point, moved left while going round something
        let [tx, tz] = R[c.ri];
        tx += f.z * c.offset;
        tz += -f.x * c.offset;
        const want = Math.atan2(-(tx - p.x), -(tz - p.z));
        // how fast: the street, the turn coming up, the end of the route
        let vmax = c.leaving ? 11 : AMB_CFG.SPEED;
        if (c.ri > 0 && c.ri < R.length - 1) {
            const a = R[c.ri - 1], b = R[c.ri], n = R[c.ri + 1];
            const turn = Math.abs(wrap(Math.atan2(n[0] - b[0], n[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1])));
            const d = Math.hypot(b[0] - p.x, b[1] - p.z);
            if (turn > 0.5 && d < 30) vmax = Math.min(vmax, AMB_CFG.CORNER + d * 0.3);
        }
        vmax = Math.min(vmax, Math.sqrt(2 * 3 * left) + 1);
        if (Math.abs(wrap(want - v.yaw)) > 1.2) vmax = Math.min(vmax, 4);
        // something in the way: slow, stop, then round it on the left (a car; people it waits for, and near the end it stops there)
        const block = this._blocked(v, ctx);
        if (block) {
            if (left < 18 && c.speed < 0.5 && !c.leaving) { this._hold(c, dt); return true; }
            c.blockedT += dt;
            if (c.blockedT > (block === 'car' ? 1.5 : 3)) c.offset = 3.4;
            vmax = c.offset > 0 ? (block === 'car' ? 3 : 1.5) : 0;      // (edging out round it, or waiting)
        } else {
            c.blockedT = 0;
            if (c.offset > 0 && c.passT === undefined) c.passT = 4;
        }
        if (c.passT !== undefined && (c.passT -= dt) <= 0) { c.offset = 0; c.passT = undefined; }
        c.speed += Math.max(-9 * dt, Math.min(5 * dt, vmax - c.speed));
        c.speed = Math.max(0, c.speed);
        const rate = Math.max(0.5, Math.min(1.6, c.speed / 4));
        const dy = wrap(want - v.yaw);
        v.yaw = wrap(v.yaw + Math.max(-rate * dt, Math.min(rate * dt, dy)));
        v.steerAngle = Math.max(-0.6, Math.min(0.6, dy));
        const g = forward(v.yaw);
        p.x += g.x * c.speed * dt;
        p.z += g.z * c.speed * dt;
        this._place(c, dt);
        return false;
    }

    _hold(c, dt) {
        c.speed = 0;
        this._place(c, dt);
    }

    _place(c, dt) {
        const v = c.v, f = forward(v.yaw);
        v.speed = c.speed;
        if (v.velocity) v.velocity.set(f.x * c.speed, f.z * c.speed);
        if (v.lastSafePosition) v.lastSafePosition.set(v.position.x, 0, v.position.z);
        v.lastSafeYaw = v.yaw;
        if (v._syncCollisionCircles) v._syncCollisionCircles();
        if (v._updateMeshTransform) v._updateMeshTransform(dt);
    }

    /** A car (or you) in the lane just ahead. */
    _blocked(v, ctx) {
        const f = forward(v.yaw), p = v.position, reach = 6 + Math.max(0, v.speed) * 0.7;
        const half = (v.width || 2.2) / 2;
        const hit = (x, z, len, wide) => {
            const dx = x - p.x, dz = z - p.z, along = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
            return along > 0 && along < reach + len && side < half + wide + 0.3;
        };
        for (const o of this.o.traffic.vehicles) if (o !== v && hit(o.position.x, o.position.z, (o.length || 4.5) / 2, (o.width || 2) / 2)) return 'car';
        if (ctx.playerCar && hit(ctx.playerCar.position.x, ctx.playerCar.position.z, 2.3, 1)) return 'car';
        if (ctx.player && !ctx.playerCar && hit(ctx.player.x, ctx.player.z, 0.5, 0.5)) return 'ped';
        for (const q of this.o.peds.pedestrians) if (!q.isDead && q.state !== 'ragdoll' && q.mesh && hit(q.mesh.position.x, q.mesh.position.z, 0.5, 0.5)) return 'ped';
        return null;
    }

    _strobe(c, dt, on) {
        c.strobeT = (c.strobeT || 0) + dt;
        const ph = Math.floor(c.strobeT / 0.13) % 4;
        c.lights.forEach((L, i) => L.mat.color.copy(on && ((i % 2 === 0) === (ph < 2)) ? L.on : L.off));
    }

    // ------------------------------------------------------------------ the crew
    _rear(c) {
        const v = c.v, f = forward(v.yaw), back = (v.length || 5.5) / 2 + 1;
        return { x: v.position.x - f.x * back, z: v.position.z - f.z * back };
    }

    _spawnCrew(c) {
        const r = this._rear(c), f = forward(c.v.yaw), peds = this.o.peds;
        c.medics = [-0.6, 0.6].map((s, i) => {
            const x = r.x + f.z * s, z = r.z - f.x * s;
            const ped = peds.spawnControlled(x, z, this.o.groundAt(x, z), c.v.yaw + Math.PI, 'medic', this.ctl);
            ped.medic = { pose: 'walk', ph: i * 1.7, moving: false, lead: i === 0, t: 0 };
            return ped;
        });
        c.job = null;
        c.waitT = 0;
    }

    _removeCrew(c) {
        for (const m of c.medics) if (!m.isDead && m.medic) this.o.peds.removePed(m);
        c.medics = [];
    }

    /** Lets the crew go as ordinary people (the call's off). */
    _freeCrew(c) {
        for (const m of c.medics) {
            if (m.isDead || !m.medic) continue;
            m.medic = null;
            m.barCtl = null;
            m.state = 'fleeing';
            m.fleeTimer = 300;
            if (m.velocity) m.velocity.set(0.1, 0, 0);
        }
        c.medics = [];
        if (c.stretcher) { this.o.scene.remove(c.stretcher); c.stretcher = null; }
    }

    _walkPath(x0, z0, x1, z1) {
        const nav = this.o.nav && this.o.nav();
        const a = nav ? nav.nearestWalkNode(x0, z0, 30) : -1, b = nav ? nav.nearestWalkNode(x1, z1, 30) : -1;
        const path = a >= 0 && b >= 0 && a !== b ? nav.findPath(a, b, 6000) : null;
        const pts = [[x0, z0]];
        if (path && path.length) for (const n of path) pts.push([nav.nodeX[n], nav.nodeZ[n]]);
        pts.push([x1, z1]);
        // (no path off the walk graph that isn't much longer than going straight there: straight there)
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        return len > Math.hypot(x1 - x0, z1 - z0) * 1.6 + 6 ? [[x0, z0], [x1, z1]] : pts;
    }

    /** One medic a step towards (x, z); @returns {boolean} there */
    _step(ped, x, z, dt, speed, stop = 0.35) {
        const p = ped.mesh.position, m = ped.medic, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
        if (d < stop) { m.moving = false; return true; }
        const s = Math.min(d - stop * 0.5, speed * dt);
        p.x += dx / d * s;
        p.z += dz / d * s;
        p.y = this.o.groundAt(p.x, p.z);
        this._face(ped, Math.atan2(dx, dz));
        m.ph = (m.ph || 0) + dt * speed * strideRate(AMB_CFG.WALK);
        m.moving = true;
        return false;
    }

    _face(ped, yaw) {
        if (ped.ai) ped.ai.yaw = yaw;
        ped.mesh.rotation.set(0, yaw, 0);
    }

    /** The lead along the path, the other a couple of metres behind them. @returns {boolean} the lead's at the end */
    _walkTeam(c, dt, speed, gap) {
        const [A, B] = c.medics, J = c.job;
        let there = false;
        if (J.pi < J.path.length) {
            const [x, z] = J.path[J.pi];
            if (this._step(A, x, z, dt, speed, J.pi === J.path.length - 1 ? 0.6 : 0.5)) J.pi++;
        }
        there = J.pi >= J.path.length;
        if (B) {
            const a = A.mesh.position;
            this._step(B, a.x, a.z, dt, speed * 1.1, gap);
        }
        return there;
    }

    _say(ped, kind) {
        if (this.bark && ped && !ped.isDead) this.bark(ped, MEDIC_LINES[kind], `medic:${kind}`);
    }

    _work(c, dt, ctx) {
        c.medics = c.medics.filter((m) => !m.isDead && m.medic && m.state === 'bar');
        if (!c.medics.length) { this._endCall(c, 'crew'); return; }
        const [A, B] = c.medics;
        for (const m of c.medics) m.medic.t += dt;
        const J = c.job, rear = this._rear(c);
        if (!J) {
            const next = this._bodies(c, rear.x, rear.z)[0];
            if (!next || c.t > AMB_CFG.GIVE_UP) { this._leave(c); return; }
            const q = next.mesh.position, vp = c.v.position;
            const kerb = Math.hypot(q.x - vp.x, q.z - vp.z) > AMB_CFG.PARK_NEAR + 6 && this._router() && this._router().closestOnRoad(q.x, q.z);
            if (kerb && Math.hypot(kerb.x - vp.x, kerb.z - vp.z) > 15) {
                // too far to carry: back in, and move up
                this._removeCrew(c);
                if (this._routeTo(c, q.x, q.z)) { c.phase = 'drive'; c.moved = true; } else this._leave(c);
                return;
            }
            next.medicTaken = true;
            c.job = { body: next, stage: 'toBody', path: this._walkPath(A.mesh.position.x, A.mesh.position.z, q.x, q.z), pi: 1, t: 0 };
            A.medic.pose = 'walk';
            if (B) B.medic.pose = 'walk';
            this._say(A, c.picked ? 'again' : 'arrive');
            return;
        }
        J.t += dt;
        const body = J.body, q = body.mesh.position;
        if (J.stage === 'toBody') {
            if (!this.o.peds.pedestrians.includes(body)) { c.job = null; return; }     // (gone some other way)
            if (this._walkTeam(c, dt, AMB_CFG.WALK * 1.3, 1.6) || J.t > 60) {
                J.stage = 'kneel';
                J.t = 0;
                this._say(A, 'kneel');
            }
        } else if (J.stage === 'kneel') {
            // one at the head, one at the feet, on their knees over them
            for (const [m, s] of [[A, 1], [B, -1]]) {
                if (!m) continue;
                if (this._step(m, q.x + s * 0.75, q.z, dt, AMB_CFG.WALK, 0.25)) {
                    m.medic.pose = 'kneel';
                    this._face(m, Math.atan2(q.x - m.mesh.position.x, q.z - m.mesh.position.z));
                }
            }
            if (J.t > AMB_CFG.KNEEL) {
                this._say(B || A, 'lift');
                body.medicTaken = true;
                if (this.o.peds.pedestrians.includes(body)) this.o.peds.removePed(body);
                c.picked++;
                c.stretcher = c.stretcher || buildStretcher();
                this.o.scene.add(c.stretcher);
                J.stage = 'carry';
                J.t = 0;
                J.path = this._walkPath(A.mesh.position.x, A.mesh.position.z, rear.x, rear.z);
                J.pi = 1;
                A.medic.pose = 'carry';
                A.medic.lead = true;
                if (B) { B.medic.pose = 'carry'; B.medic.lead = false; }
                if (ctx.player && Math.hypot(ctx.player.x - q.x, ctx.player.z - q.z) < 6) this._say(B || A, 'crowd');
            }
        } else if (J.stage === 'carry') {
            const there = this._walkTeam(c, dt, AMB_CFG.WALK * 0.85, 2.1);
            this._carryStretcher(c);
            if (there || J.t > 90) { J.stage = 'load'; J.t = 0; }
        } else if (J.stage === 'load') {
            for (const m of c.medics) { m.medic.moving = false; this._face(m, c.v.yaw); }
            if (c.stretcher) {
                // (up and in at the back)
                const f = forward(c.v.yaw), k = Math.min(1, J.t / AMB_CFG.LOAD);
                c.stretcher.position.set(rear.x + f.x * k * 2, this.o.groundAt(rear.x, rear.z) + 0.85 + k * 0.2, rear.z + f.z * k * 2);
                c.stretcher.rotation.set(0, c.v.yaw, 0);
            }
            if (J.t > AMB_CFG.LOAD) {
                if (c.stretcher) this.o.scene.remove(c.stretcher);
                for (const m of c.medics) m.medic.pose = 'walk';
                c.job = null;
            }
        }
    }

    _carryStretcher(c) {
        const [A, B] = c.medics, s = c.stretcher;
        if (!s) return;
        const a = A.mesh.position, b = B ? B.mesh.position : null;
        const yawA = A.mesh.rotation.y;
        const bx = b ? b.x : a.x - Math.sin(yawA) * 2, bz = b ? b.z : a.z - Math.cos(yawA) * 2;
        const mx = (a.x + bx) / 2, mz = (a.z + bz) / 2;
        s.position.set(mx, this.o.groundAt(mx, mz) + 0.8, mz);
        s.rotation.set(0, Math.atan2(a.x - bx, a.z - bz), 0);
    }

    _leave(c) {
        this._removeCrew(c);
        if (c.stretcher) { this.o.scene.remove(c.stretcher); c.stretcher = null; }
        c.phase = 'leaving';
        c.leaving = true;
        const p = c.v.position, f = forward(c.v.yaw), R = this._router();
        const away = R && R.closestOnRoad(p.x + f.x * 400, p.z + f.z * 400);
        if (!away || !this._routeTo(c, away.x, away.z)) c.route = [[p.x, p.z], [p.x + f.x * 300, p.z + f.z * 300]];
    }

    /** The call's off: the crew are just people, the van just a van. */
    _endCall(c, why) {
        this.lastEnd = why;
        this._freeCrew(c);
        if (c.siren) c.siren.stop();
        if (c.lights) this._strobe(c, 0, false);
        if (c.v) c.v.isAmbulance = false;
        this.calls.splice(this.calls.indexOf(c), 1);
    }

    _despawn(c) {
        if (c.siren) c.siren.stop();
        const v = c.v;
        if (v) {
            this.o.traffic.forgetVehicle(v);
            if (v.mesh && v.mesh.parent) v.mesh.parent.remove(v.mesh);
        }
        this.calls.splice(this.calls.indexOf(c), 1);
    }

    /** @param {number} dt @param {{ player: {x, z}, playerCar: Vehicle | null, listener: {x, z} }} ctx */
    update(dt, ctx) {
        for (const c of this.calls.slice()) {
            c.t += dt;
            const v = c.v;
            if (v && (v.isPlayer || v.driverDead || v.driverGone || v.burnt || v.psyFly)) { this._endCall(c, 'van'); continue; }
            if (c.phase === 'dispatch') {
                if (c.t < AMB_CFG.DISPATCH) continue;
                const first = this._bodies(c, c.x, c.z)[0];
                const at = first ? first.mesh.position : c;
                if (!this._spawnVan(c, at.x, at.z)) { this.calls.splice(this.calls.indexOf(c), 1); continue; }
                c.phase = 'drive';
            } else if (c.phase === 'drive') {
                if (this._drive(c, dt, ctx)) {
                    this._spawnCrew(c);
                    c.phase = 'work';
                }
            } else if (c.phase === 'work') {
                this._hold(c, dt);
                this._work(c, dt, ctx);
            } else if (c.phase === 'leaving') {
                const done = this._drive(c, dt, ctx);
                if (Math.hypot(v.position.x - ctx.player.x, v.position.z - ctx.player.z) > AMB_CFG.GONE) { this._despawn(c); continue; }
                if (done) this._leave(c);       // (still in sight: on down the road)
            }
            if (!this.calls.includes(c) || !c.v) continue;
            // lights on until the work's done; the siren only on the way there
            this._strobe(c, dt, c.phase !== 'leaving');
            const L = ctx.listener || ctx.player;
            if (c.siren) {
                if (!c.siren.ctx && this.o.audio) c.siren.setContext(this.o.audio());
                c.siren.update(dt, c.phase === 'drive' && !c.moved, Math.hypot(c.v.position.x - L.x, c.v.position.z - L.z));
            }
        }
    }

    stats() {
        return this.calls.map((c) => ({ phase: c.phase, x: Math.round(c.x), z: Math.round(c.z), van: c.v ? [Math.round(c.v.position.x), Math.round(c.v.position.z)] : null, crew: c.medics.length, picked: c.picked, job: c.job && c.job.stage }));
    }
}
