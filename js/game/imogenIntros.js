/**
 * js/game/imogenIntros.js
 *
 * The other ways Imogen turns up when you call her (the comet is imogenComet.js). game.html picks one at random:
 *
 *  - 'vomit':  ten seconds after you call, your stomach turns: gurgling, Kaj doubles over clutching it (the camera
 *              hunches down, the hands drop to the belly), dry heaves, then he throws up, a stream of it splashing into
 *              puddles at his feet, and finally Imogen squeezes out of his mouth, tiny and slimy at first, stretching to
 *              full size as she slides out onto the ground in front of him.
 *  - 'phone':  the call connects and the phone goes wrong: the screen tears into static and her name flashes, it buzzes
 *              and shakes in your hand, and she crawls out of the screen, spinning out into the world and growing as she
 *              comes, landing in front of you; the phone's screen is left cracked.
 *  - 'burst':  someone near you stops dead, starts to shake and groan and swells up like a balloon, bigger and bigger,
 *              until they burst in a spray of blood leaving only bones; Imogen was inside, and walks out to you.
 *  - 'ground': the ground shakes and rumbles under you, cracks spread across it in front of you and dust pours out,
 *              then it erupts in rock and dirt and Imogen rises up out of the hole and walks to you.
 *
 * And how she leaves (goodbye()): she says goodbye (media/ImogenGoodbye.mp3), then a beam of light comes down on her
 * from the sky and she rises up through it and away, for exactly as long as media/ImogenExitMusic.mp3 lasts, with every
 * other sound in the game cut while it plays.
 *
 * Everything the game has to do for them comes in through `ctx` (game.html). The camera and hands follow `view`
 * ({ pitch, roll, dy, vmDown, vmTilt }), added on top of wherever you're looking.
 */

import * as THREE from 'three';
import { ParticlePool, softDotTexture } from './impacts.js';

export const INTRO_KINDS = ['vomit', 'phone', 'burst', 'ground'];

const VOMIT_COLORS = [[0.62, 0.62, 0.16], [0.5, 0.55, 0.12], [0.7, 0.58, 0.22], [0.42, 0.45, 0.1]];
const _e = new THREE.Euler();
const _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m4 = new THREE.Matrix4();
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _c = new THREE.Color();
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class ImogenIntros {
    /**
     * @param {object} ctx { scene, camera, imogen, ground(x,z,y), audioCtx(), shake(k), toast(text, ms), peds(), near: {x,y,z} (you),
     *   onFoot(), phoneOpen(), openPhone(), closePhone(), phoneGlitch(k, crack), burstPed(ped), pardon(ms), arrive(point, walk),
     *   impacts, flee(point) }
     */
    constructor(ctx) {
        this.ctx = ctx;
        this.cur = null;            // the intro under way: { kind, t, ... }
        this.view = { pitch: 0, roll: 0, dy: 0, vmDown: 0, vmTilt: 0 };
        this.puddles = [];
        this.sprite = null;
        this._slime = 0;            // her picture tinted green, wearing off
        const dot = softDotTexture();
        this.goo = new ParticlePool(ctx.scene, dot, { capacity: 900, gravity: 0, drag: 0.15 });
        this.goo.points.renderOrder = 4;
        this.puddleMat = new THREE.MeshStandardMaterial({ color: 0x8a8a22, roughness: 0.25, metalness: 0, transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
        this.puddleGeo = new THREE.CircleGeometry(1, 18);
        this.puddleGeo.rotateX(-Math.PI / 2);
        this.crackMat = new THREE.MeshBasicMaterial({ color: 0x120c08, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
        this.cracks = [];
    }

    get busy() {
        return !!this.cur;
    }

    /**
     * She goes: the goodbye line where she stands, then the beam and up she goes for as long as the exit music runs (the
     * rest of the game's sound cut: ctx.muteWorld). onDone when she's gone.
     */
    goodbye(onDone) {
        const C = this.ctx, im = C.imogen;
        if (this.cur || !im.active || im.seated) return false;
        const at = im.pos.clone();
        im.dismiss();                       // (the real her stops: this cut-out does the leaving)
        const m = this._spriteOn();
        m.position.copy(at);
        this._sizeSprite(m, 2.1);
        this.cur = { kind: 'goodbye', t: 0, stage: 'speak', timers: {}, at, onDone, dur: 12 };
        const cur = this.cur;
        const next = () => { if (this.cur === cur && cur.stage === 'speak') this._ascend(cur); };
        try {
            const a = new Audio('./media/ImogenGoodbye.mp3');
            a.__keepAudible = true;
            cur.voice = a;
            a.addEventListener('ended', next, { once: true });
            a.addEventListener('error', () => setTimeout(next, 1500), { once: true });
            const p = a.play();
            if (p && p.catch) p.catch(() => setTimeout(next, 1500));
        } catch (e) { setTimeout(next, 1500); }
        setTimeout(next, 15000);            // (whatever happens to the clip)
        return true;
    }

    /** The exit music starts, the world goes quiet, the beam comes down. */
    _ascend(cur) {
        const C = this.ctx;
        cur.stage = 'ascend';
        cur.t = 0;
        C.muteWorld(true);
        const music = new Audio('./media/ImogenExitMusic.mp3');
        music.__keepAudible = true;
        cur.music = music;
        music.addEventListener('loadedmetadata', () => { if (Number.isFinite(music.duration) && music.duration > 1) cur.dur = music.duration; });
        music.addEventListener('ended', () => { cur.musicEnded = true; });
        const p = music.play();
        if (p && p.catch) p.catch(() => {});
        // the beam: a column of light from the sky onto her, brighter at its core, a glow on the ground
        const beam = new THREE.Group();
        beam.name = 'imogen_beam';
        const mk = (r, color, op) => {
            const geo = new THREE.CylinderGeometry(r, r * 1.15, 700, 32, 1, true);
            geo.translate(0, 350, 0);
            const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.userData.op = op;
            mesh.frustumCulled = false;
            beam.add(mesh);
            return mesh;
        };
        // (narrow enough that you're outside it, watching: she's a couple of metres from you)
        mk(1.15, 0xffe7a8, 0.2);
        mk(0.7, 0xfff0c8, 0.22);
        mk(0.3, 0xfff8e0, 0.3);
        const disc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 32), new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.05;
        disc.userData.op = 0.7;
        beam.add(disc);
        beam.position.copy(cur.at);
        C.scene.add(beam);
        cur.beam = beam;
        C.shake(0.2);
        if (C.flash) C.flash(0.6);
    }

    _goodbye(cur, dt) {
        const C = this.ctx, m = this.sprite;
        if (cur.stage === 'speak') {
            // a soft wave goodbye: she sways where she stands
            m.position.copy(cur.at);
            this._sizeSprite(m, 2.1);
            m.rotation.z = Math.sin(cur.t * 3) * 0.05;
            return;
        }
        const D = cur.dur, k = Math.min(1, cur.t / D);
        // up through the beam: slowly at first, faster and faster, turning, glowing white
        const rise = Math.pow(k, 2.2) * 260;
        m.position.set(cur.at.x, cur.at.y + rise, cur.at.z);
        this._sizeSprite(m, 2.1 * (1 + rise / 60));     // (bigger as she goes, so she can be seen right up into the sky)
        m.renderOrder = 5;                               // (drawn over the beam she's in)
        // flat to the screen (turning only about the vertical, from right under her she'd be edge-on)
        m.userData.manual = true;
        if (C.imogen._mat) { const w = Math.min(1, k * 3); C.imogen._mat.color.setRGB(1 + 0.2 * w, 1 + 0.18 * w, 1 + 0.1 * w); }   // (a warm glow, still her)
        // your eyes follow her up
        const cam = C.camera;
        const hd = Math.hypot(cur.at.x - cam.position.x, cur.at.z - cam.position.z) || 1;
        const want = Math.atan2(cur.at.y + rise + 1.4 - cam.position.y, hd);
        const lp = C.lookPitch ? C.lookPitch() : 0;
        this.view.pitch = Math.min(1.45 - Math.max(0, lp), Math.max(0, want - lp)) * Math.min(1, cur.t / 2);
        // (square to the view as it will be drawn: your yaw, your pitch plus the tilt up after her)
        _e.set(lp + this.view.pitch, C.yaw(), 0, 'YXZ');
        m.quaternion.setFromEuler(_e);
        m.rotateZ(Math.sin(cur.t * 1.3) * 0.12);
        m.updateMatrix();
        m.updateMatrixWorld(true);
        // the beam: in over 1.5 s, shimmering, out over the last 1.5 s
        const fade = Math.min(1, cur.t / 1.5) * Math.min(1, Math.max(0, (D - cur.t) / 1.5));
        for (const o of cur.beam.children) {
            o.material.opacity = o.userData.op * fade * (0.85 + 0.15 * Math.sin(cur.t * 6 + o.userData.op * 10));
            if (o.geometry.type === 'CylinderGeometry') o.rotation.y += dt * 0.4;
        }
        // motes of light drifting up the beam
        cur.moteT = (cur.moteT || 0) - dt;
        if (cur.moteT <= 0 && fade > 0.2) {
            cur.moteT = 0.03;
            _c.setRGB(1, 0.95, 0.8);
            for (let i = 0; i < 3; i++) {
                const a = Math.random() * Math.PI * 2, r = Math.random() * 0.9;
                C.impacts.fire.emit(cur.at.x + Math.cos(a) * r, cur.at.y + Math.random() * 3, cur.at.z + Math.sin(a) * r, 0, 2 + Math.random() * 5, 0, 0.04 + Math.random() * 0.06, 2 + Math.random() * 2, 0.8, _c);
            }
        }
        if (cur.t >= D || (cur.musicEnded && cur.t > 1)) {
            C.scene.remove(cur.beam);
            for (const o of cur.beam.children) { o.geometry.dispose(); o.material.dispose(); }
            if (C.imogen._mat) C.imogen._mat.color.setRGB(1, 1, 1);
            if (cur.music && !cur.music.paused) cur.music.pause();
            this._dropSprite();
            m.renderOrder = 2;
            this.cur = null;
            C.muteWorld(false);
            if (cur.onDone) cur.onDone();
        }
    }

    /** Can `kind` be done now? */
    possible(kind) {
        const C = this.ctx;
        if (kind === 'vomit' || kind === 'phone') return C.onFoot();
        if (kind === 'burst') return !!this._victim();
        return true;
    }

    /** Starts one; false if it can't be done here. `delay` (s): how long before it begins (the vomit's ten seconds). */
    start(kind, delay = 0) {
        if (this.cur || !this.possible(kind)) return false;
        const C = this.ctx;
        this.cur = { kind, t: -delay, stage: 0, timers: {} };
        if (kind === 'burst') {
            const ped = this._victim();
            this.cur.ped = ped;
        } else if (kind === 'ground') {
            const p = C.near;
            const fx = -Math.sin(C.yaw()), fz = -Math.cos(C.yaw());
            const x = p.x + fx * 14, z = p.z + fz * 14;
            this.cur.spot = new THREE.Vector3(x, C.ground(x, z, p.y + 1), z);
        }
        if (kind === 'phone' && !C.phoneOpen()) C.openPhone();
        C.pardon((delay + 25) * 1000);   // none of what follows is a crime of yours
        return true;
    }

    /** Somebody near you, in front, out in the open, to be the one she comes out of. */
    _victim() {
        const C = this.ctx, p = C.near;
        const fx = -Math.sin(C.yaw()), fz = -Math.cos(C.yaw());
        let best = null, bs = Infinity;
        for (const ped of C.peds()) {
            if (!ped || !ped.mesh || ped.isDead || ped.isPoliceOfficer || ped.state === 'ragdoll' || ped.state === 'dying' || ped.state === 'held' || ped.state === 'sitting' || ped.barCtl || ped.tkStained) continue;
            const dx = ped.mesh.position.x - p.x, dz = ped.mesh.position.z - p.z, d = Math.hypot(dx, dz);
            if (d < 5 || d > 35 || Math.abs(ped.mesh.position.y - p.y) > 3) continue;
            const facing = (dx * fx + dz * fz) / d;
            const score = d * (1.6 - facing);
            if (score < bs) { bs = score; best = ped; }
        }
        return best;
    }

    // ------------------------------------------------------------------------------------------
    update(dt) {
        if (!(dt > 0)) return;
        dt = Math.min(dt, 0.05);
        const V = this.view;
        // the view eases back to nothing when nothing's pulling it
        const settle = Math.min(1, dt * 3);
        V.pitch *= 1 - settle; V.roll *= 1 - settle; V.dy *= 1 - settle; V.vmDown *= 1 - settle; V.vmTilt *= 1 - settle;
        const cur = this.cur;
        if (cur) {
            cur.t += dt;
            if (cur.t >= 0) this['_' + cur.kind](cur, dt);
        }
        this._updateGoo(dt);
        this._updatePuddles(dt);
        if (this._slime > 0 && this.ctx.imogen._mat) {
            this._slime = Math.max(0, this._slime - dt / 8);
            this.ctx.imogen._mat.color.setRGB(1 - 0.35 * this._slime, 1, 1 - 0.55 * this._slime);
        }
        if (this.sprite && this.sprite.visible && !this.sprite.userData.manual) this._faceCamera(this.sprite);
    }

    _finish(point, walk) {
        this._dropSprite();
        this.cur = null;
        this.ctx.arrive(point, walk);
    }

    // ---- the cut-out of her used while she's on her way in ----
    _spriteOn() {
        const im = this.ctx.imogen;
        if (!this.sprite) {
            this.sprite = new THREE.Mesh(im.mesh.geometry, im._mat);
            this.sprite.name = 'imogen_intro';
            this.sprite.frustumCulled = false;
            this.sprite.renderOrder = 2;
            this.ctx.scene.add(this.sprite);
        }
        this.sprite.visible = true;
        return this.sprite;
    }

    _dropSprite() {
        if (this.sprite) { this.sprite.visible = false; this.sprite.userData.manual = false; this.sprite.rotation.set(0, 0, 0); }
    }

    /** Lays the cut-out along `dir` (her feet at its position, her head out along it), turning upright as `upright` -> 1, face to the camera. */
    _orient(m, dir, upright) {
        const cam = this.ctx.camera;
        const U = _u.set(0, 1, 0).multiplyScalar(upright).addScaledVector(dir, 1 - upright).normalize();
        const N = _v2.subVectors(cam.position, m.position);
        N.addScaledVector(U, -N.dot(U));
        if (N.lengthSq() < 1e-8) N.set(0, 0, 1);
        N.normalize();
        const X = _v3.crossVectors(U, N).normalize();
        _m4.makeBasis(X, U, N);
        m.quaternion.setFromRotationMatrix(_m4);
        m.updateMatrix();
        m.updateMatrixWorld(true);
    }

    _faceCamera(m) {
        const cam = this.ctx.camera;
        m.rotation.y = Math.atan2(cam.position.x - m.position.x, cam.position.z - m.position.z);
        m.updateMatrix();
        m.updateMatrixWorld(true);
    }

    _sizeSprite(m, h, squash = 1) {
        const asp = this.ctx.imogen._aspect || 0.5;
        m.scale.set(h * asp * squash, h / squash, 1);
    }

    /** Your mouth, and which way you're facing (flat and with the look). */
    _mouth(out) {
        const cam = this.ctx.camera;
        cam.getWorldDirection(_f);
        _u.set(0, 1, 0);
        return out.copy(cam.position).addScaledVector(_f, 0.32).addScaledVector(_u, -0.14);
    }

    // ==========================================================================================
    // Vomit
    _vomit(cur, dt) {
        const C = this.ctx, V = this.view, t = cur.t;
        const once = (k, fn) => { if (!cur.timers[k]) { cur.timers[k] = true; fn(); } };
        // 0-3.2 s: the cramps
        if (t < 3.2) {
            once('start', () => { C.toast('Your stomach doesn\'t feel right...', 2600); sfx.gurgle(C, 1.6); });
            once('g2', () => {});
            if (t > 1.4) once('g3', () => sfx.gurgle(C, 1.3));
            const k = ease(t / 2.2);
            V.pitch = -0.32 * k + Math.sin(t * 9) * 0.015 * k;
            V.roll = Math.sin(t * 2.3) * 0.05 * k;
            V.dy = -0.12 * k;
            V.vmDown = 0.2 * k;            // hands to the belly
            V.vmTilt = 0.5 * k;
            if (Math.random() < dt * 2.5) C.shake(0.06);
        } else if (t < 6.3) {
            // dry heaves: three jerks forward
            const h = (t - 3.2) / 1.0, phase = h - Math.floor(h), n = Math.floor(h);
            once('h' + n, () => { sfx.retch(C, 0.55 + n * 0.15); C.shake(0.12); });
            const jerk = phase < 0.25 ? Math.sin(phase / 0.25 * Math.PI) : 0;
            V.pitch = -0.36 - 0.32 * jerk;
            V.dy = -0.14 - 0.12 * jerk;
            V.roll = Math.sin(t * 3) * 0.04;
            V.vmDown = 0.22 + 0.05 * jerk;
            V.vmTilt = 0.55;
            if (jerk > 0.5) this._spew(1, 0.5);
        } else if (t < 9.6) {
            // it comes up
            once('spew', () => { sfx.vomit(C, 3.3); C.shake(0.25); C.toast('BLEEEURGH', 1400); });
            const k = (t - 6.3) / 3.3;
            const surge = 0.6 + 0.4 * Math.sin(t * 13) * Math.sin(t * 3.1);
            V.pitch = -0.62 - 0.08 * Math.sin(t * 11);
            V.dy = -0.24 - 0.05 * Math.sin(t * 9);
            V.roll = Math.sin(t * 4) * 0.03;
            V.vmDown = 0.26;
            V.vmTilt = 0.6;
            this._spew(Math.round(10 * surge * (1 - 0.3 * k)), 1);
            if (Math.random() < dt * 6) C.shake(0.08);
        } else if (t < 12.6) {
            // ...and so does she: out of the mouth, stretching, sliding down onto the ground in front
            const k = (t - 9.6) / 3.0;
            once('emerge', () => { sfx.squelch(C, 1); this._slime = 1; C.shake(0.3); });
            if (k > 0.55) once('squelch2', () => sfx.squelch(C, 0.7));
            const m = this._spriteOn();
            const cam = C.camera;
            cam.getWorldDirection(_r);
            _u.set(0, 1, 0).applyQuaternion(cam.quaternion);           // the camera's up (the top of your view)
            // out of your mouth: the bottom of your view, just in front of you
            const p0x = cam.position.x + _r.x * 0.55 - _u.x * 0.24, p0y = cam.position.y + _r.y * 0.55 - _u.y * 0.24, p0z = cam.position.z + _r.z * 0.55 - _u.z * 0.24;
            _f.set(_r.x, 0, _r.z).normalize();
            const gx = C.near.x + _f.x * 1.7, gz = C.near.z + _f.z * 1.7, gy = C.ground(gx, gz, C.near.y + 1);
            const e = ease(k);
            // tumbling out with the stream, growing, into the puddle; upright as she lands
            m.userData.manual = true;
            m.position.set(p0x + (gx - p0x) * e, p0y + (gy - p0y) * e + Math.sin(e * Math.PI) * 0.35, p0z + (gz - p0z) * e);
            const h = 0.14 + 1.96 * Math.pow(e, 1.7);
            this._sizeSprite(m, h, 1 + 0.3 * Math.sin(t * 16) * (1 - e));
            const spin = (1 - e) * (1 - e) * 5.5;                       // a turn and a bit, slowing as she comes down
            _v.set(Math.sin(spin), Math.cos(spin), 0);                  // (her up, spun about the view axis)
            _f.copy(_u).multiplyScalar(_v.y).addScaledVector(_v3.crossVectors(_r, _u).normalize(), _v.x).normalize();
            this._orient(m, _f, Math.pow(e, 2));
            if (k < 0.25) this._spew(2, 0.5);   // (a last bit, then she's in the way of it)
            // still hunched over watching her come out; then he straightens up to look at her
            const up = ease((k - 0.6) / 0.4);
            V.pitch = -0.62 + 0.62 * up;
            V.dy = -0.24 * (1 - up);
            V.vmDown = 0.26 * (1 - up);
            V.vmTilt = 0.6 * (1 - up);
            if (k >= 1) { once('land', () => { sfx.splat(C, 1); C.shake(0.15); }); }
        } else {
            const cam = C.camera;
            cam.getWorldDirection(_f);
            _f.y = 0; _f.normalize();
            const gx = C.near.x + _f.x * 1.7, gz = C.near.z + _f.z * 1.7;
            this._puddle(gx, gz, 1.1);
            this._finish(new THREE.Vector3(gx, C.ground(gx, gz, C.near.y + 1), gz), false);
        }
    }

    /** `n` gobs out of your mouth, `power` 0..1 how hard. */
    _spew(n, power) {
        if (n <= 0) return;
        const cam = this.ctx.camera;
        this._mouth(_v);
        cam.getWorldDirection(_f);
        for (let i = 0; i < n; i++) {
            const c = VOMIT_COLORS[Math.floor(Math.random() * VOMIT_COLORS.length)];
            _c.setRGB(c[0], c[1], c[2]);
            const sp = (2.2 + Math.random() * 2.4) * power;
            this.goo.emit(_v.x + (Math.random() - 0.5) * 0.04, _v.y + (Math.random() - 0.5) * 0.04, _v.z + (Math.random() - 0.5) * 0.04,
                _f.x * sp + (Math.random() - 0.5) * 0.8, _f.y * sp - 0.6 + (Math.random() - 0.5) * 0.6, _f.z * sp + (Math.random() - 0.5) * 0.8,
                0.018 + Math.random() * 0.035, 2.5, 0.95, _c);
        }
    }

    /** The gobs fall, and where they hit the ground they make (and grow) a puddle. */
    _updateGoo(dt) {
        const G = this.goo;
        if (!G.live) return;
        const C = this.ctx;
        for (let i = 0; i < G.capacity; i++) {
            if (G.life[i] <= 0) continue;
            const k = i * 3;
            G.vel[k + 1] -= 9.8 * dt;
            const x = G.pos[k], y = G.pos[k + 1], z = G.pos[k + 2];
            const g = C.ground(x, z, y + 0.5);
            if (y <= g + 0.02 && G.vel[k + 1] < 0) {
                G.life[i] = 0.0001;     // (gone next update)
                if (Math.random() < 0.18) this._puddle(x, z, 0.12 + Math.random() * 0.1);
                if (Math.random() < 0.08) sfx.drip(C);
            }
        }
        G.update(dt);
    }

    _puddle(x, z, grow) {
        const C = this.ctx;
        // join a puddle that's there already, else start one
        for (const p of this.puddles) {
            if (Math.hypot(p.m.position.x - x, p.m.position.z - z) < p.target * 0.9) { p.target = Math.min(0.7, p.target + grow * 0.15); p.life = 90; return; }
        }
        const m = new THREE.Mesh(this.puddleGeo, this.puddleMat);
        m.position.set(x, C.ground(x, z, C.near.y + 1) + 0.025, z);
        m.scale.setScalar(0.05);
        m.rotation.y = Math.random() * 6;
        C.scene.add(m);
        this.puddles.push({ m, size: 0.05, target: Math.min(0.7, 0.12 + grow * 0.6), life: 90 });
        if (this.puddles.length > 30) C.scene.remove(this.puddles.shift().m);
    }

    _updatePuddles(dt) {
        for (let i = this.puddles.length - 1; i >= 0; i--) {
            const p = this.puddles[i];
            p.size += (p.target - p.size) * Math.min(1, dt * 3);
            p.life -= dt;
            p.m.scale.set(p.size, 1, p.size * 0.8);
            if (p.life <= 0) { this.ctx.scene.remove(p.m); this.puddles.splice(i, 1); }
        }
    }

    // ==========================================================================================
    // Phone
    _phone(cur, dt) {
        const C = this.ctx, V = this.view, t = cur.t;
        const once = (k, fn) => { if (!cur.timers[k]) { cur.timers[k] = true; fn(); } };
        if (t < 2.8) {
            // the screen goes wrong, worse and worse
            once('glitch', () => { sfx.glitch(C, 2.8); C.toast('...your phone is doing something weird', 2400); });
            const k = t / 2.8;
            C.phoneGlitch(0.3 + 0.7 * k, false);
            V.roll = (Math.random() - 0.5) * 0.04 * k;
            V.vmDown = -0.03 * k + (Math.random() - 0.5) * 0.02 * k;   // (held up, shaking)
            V.vmTilt = (Math.random() - 0.5) * 0.15 * k;
            if (Math.random() < dt * 4 * k) C.shake(0.05);
        } else if (t < 5.0) {
            // out she comes: spinning out of the screen, growing, onto the ground in front
            once('out', () => { sfx.squelch(C, 0.8); sfx.zap(C); C.shake(0.25); C.phoneGlitch(1, true); });
            const k = (t - 2.8) / 2.2, e = ease(k);
            const m = this._spriteOn();
            const cam = C.camera;
            cam.getWorldDirection(_f);
            _r.crossVectors(_f, _u.set(0, 1, 0)).normalize();
            // the phone's in your left hand, low: there
            _v.copy(cam.position).addScaledVector(_f, 0.42).addScaledVector(_r, -0.12).addScaledVector(_u, -0.16);
            const fx = _f.x / (Math.hypot(_f.x, _f.z) || 1), fz = _f.z / (Math.hypot(_f.x, _f.z) || 1);
            const gx = C.near.x + fx * 2.2, gz = C.near.z + fz * 2.2, gy = C.ground(gx, gz, C.near.y + 1);
            m.position.set(_v.x + (gx - _v.x) * e, _v.y + (gy - _v.y) * e + Math.sin(e * Math.PI) * 0.9, _v.z + (gz - _v.z) * e);
            this._sizeSprite(m, 0.05 + 2.05 * Math.pow(e, 1.3));
            m.rotation.z = (1 - e) * Math.sin(t * 18) * 1.4;     // tumbling out
            this._faceCamera(m);
            m.rotation.z = (1 - e) * t * 14;
            m.updateMatrix();
            m.updateMatrixWorld(true);
            C.phoneGlitch(1 - k * 0.5, true);
            V.vmDown = -0.04 + 0.1 * e;
            if (k >= 1) once('land', () => { sfx.splat(C, 0.8); C.shake(0.2); });
        } else {
            C.phoneGlitch(0, true);
            const cam = C.camera;
            cam.getWorldDirection(_f);
            const fx = _f.x / (Math.hypot(_f.x, _f.z) || 1), fz = _f.z / (Math.hypot(_f.x, _f.z) || 1);
            const gx = C.near.x + fx * 2.2, gz = C.near.z + fz * 2.2;
            this.sprite.rotation.z = 0;
            this._finish(new THREE.Vector3(gx, C.ground(gx, gz, C.near.y + 1), gz), false);
            setTimeout(() => C.closePhone(), 900);
        }
    }

    // ==========================================================================================
    // Burst: out of somebody
    _burst(cur, dt) {
        const C = this.ctx, t = cur.t, ped = cur.ped;
        const once = (k, fn) => { if (!cur.timers[k]) { cur.timers[k] = true; fn(); } };
        if (!ped || !ped.mesh || (ped.isDead && !cur.timers.pop)) {
            // they got away from it somehow: she comes up out of the ground instead
            this.cur = null;
            this.start('ground');
            return;
        }
        const m = ped.mesh;
        if (!cur.base) cur.base = m.scale.clone();
        if (t < 5.2) {
            once('seize', () => {
                C.toast('Something\'s wrong with that person...', 2600);
                sfx.groan(C, 5.2, m.position);
            });
            // they stand there, shaking, and swell
            ped.state = 'talking';
            ped.talkTimer = 999;
            if (ped.velocity) ped.velocity.set(0, 0, 0);
            const k = t / 5.2, swell = Math.pow(k, 1.7);
            const shake = 0.02 + 0.09 * k;
            m.scale.set(cur.base.x * (1 + 2.6 * swell + (Math.random() - 0.5) * shake * 2), cur.base.y * (1 + 0.45 * swell + (Math.random() - 0.5) * shake), cur.base.z * (1 + 2.6 * swell + (Math.random() - 0.5) * shake * 2));
            m.rotation.z = (Math.random() - 0.5) * 0.12 * k;
            if (Math.random() < dt * (1 + 6 * k)) C.impacts.bleed(_v.set(m.position.x, m.position.y + 1.3 + Math.random() * 0.4, m.position.z), _f.set(Math.random() - 0.5, -0.2, Math.random() - 0.5).normalize(), { amount: 0.2 + 0.3 * k });
            if (k > 0.3) once('flee', () => C.flee(m.position.clone()));
        } else if (!cur.timers.pop) {
            once('pop', () => {
                const p = m.position.clone();
                m.scale.copy(cur.base);
                m.rotation.z = 0;
                sfx.burst(C, p);
                C.shake(0.35);
                C.burstPed(ped);          // blood everywhere, nothing left but bones
                cur.at = new THREE.Vector3(p.x, C.ground(p.x, p.z, p.y + 1), p.z);
                // she's standing in it
                const s = this._spriteOn();
                s.position.copy(cur.at);
                this._sizeSprite(s, 2.1);
                this._slime = 0.4;
            });
        } else if (t > 5.9) {
            this._finish(cur.at, true);
        }
    }

    // ==========================================================================================
    // Ground: up out of it
    _ground(cur, dt) {
        const C = this.ctx, V = this.view, t = cur.t, s = cur.spot;
        const once = (k, fn) => { if (!cur.timers[k]) { cur.timers[k] = true; fn(); } };
        const I = C.impacts;
        if (t < 3.6) {
            once('rumble', () => { sfx.rumble(C, 4.6); C.toast('The ground is shaking...', 2400); });
            const k = t / 3.6;
            if (Math.random() < dt * 30) C.shake(0.04 + 0.12 * k);
            V.roll = (Math.random() - 0.5) * 0.03 * k;
            // cracks spreading out from the spot
            cur.crackT = (cur.crackT || 0) - dt;
            if (cur.crackT <= 0) {
                cur.crackT = 0.12;
                this._crack(s, 1 + k * 6);
                if (Math.random() < 0.5) sfx.crack(C);
            }
            // dust leaking out of the cracks (a few puffs at a time: it's a seep, not a cloud)
            _c.setRGB(0.55, 0.5, 0.42);
            cur.dustT = (cur.dustT || 0) - dt;
            const puffs = cur.dustT <= 0 ? Math.round(1 + 3 * k) : 0;
            if (cur.dustT <= 0) cur.dustT = 0.08;
            for (let i = 0; i < puffs; i++) {
                const a = Math.random() * Math.PI * 2, r = Math.random() * (1 + 4 * k);
                I.smoke.emit(s.x + Math.cos(a) * r, s.y + 0.1, s.z + Math.sin(a) * r, 0, 0.5 + Math.random() * 1.2 * k, 0, 0.3 + Math.random() * 0.5, 1 + Math.random(), 0.3, _c);
            }
        } else if (t < 5.4) {
            const k = (t - 3.6) / 1.8;
            once('erupt', () => {
                sfx.erupt(C);
                C.shake(0.5);
                const dirt = new THREE.Color(0x6b5a45), rock = new THREE.Color(0x58524a);
                for (let i = 0; i < 120; i++) {
                    const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 9;
                    I.debris.emit(s.x + Math.cos(a) * 0.8, s.y + 0.3, s.z + Math.sin(a) * 0.8, Math.cos(a) * sp * 0.5, 5 + Math.random() * 11, Math.sin(a) * sp * 0.5, 0.06 + Math.random() * 0.16, 1.4 + Math.random(), 1, i % 3 ? dirt : rock);
                }
                _c.setRGB(0.5, 0.45, 0.38);
                for (let i = 0; i < 26; i++) {
                    // (round the edge of the hole, thrown outward: she's not lost in it)
                    const a = Math.random() * Math.PI * 2, r = 1.2 + Math.random() * 2.5;
                    I.smoke.emit(s.x + Math.cos(a) * r, s.y + 0.4, s.z + Math.sin(a) * r, Math.cos(a) * 3.5, 1.5 + Math.random() * 3, Math.sin(a) * 3.5, 1.2 + Math.random() * 2, 2.5 + Math.random() * 2.5, 0.4, _c);
                }
                I.addScorch(new THREE.Vector3(s.x, s.y, s.z), null, 3.2);
            });
            // up she comes (the ground hides what's still under it)
            const m = this._spriteOn();
            const e = ease(k);
            m.position.set(s.x + (Math.random() - 0.5) * 0.05 * (1 - e), s.y - 2.3 + 2.3 * e, s.z);
            this._sizeSprite(m, 2.1);
            if (Math.random() < dt * 20) C.shake(0.06);
        } else {
            this._finish(s.clone(), true);
        }
    }

    /** One more crack in the ground round `s`, reaching out to `reach` m. */
    _crack(s, reach) {
        const C = this.ctx;
        const a = Math.random() * Math.PI * 2, r0 = Math.random() * reach * 0.4, len = 1 + Math.random() * 2.2;
        const x = s.x + Math.cos(a) * (r0 + len / 2), z = s.z + Math.sin(a) * (r0 + len / 2);
        const geo = new THREE.PlaneGeometry(0.16 + Math.random() * 0.22, len);
        geo.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(geo, this.crackMat);
        m.position.set(x, C.ground(x, z, s.y + 1) + 0.06, z);   // (above the grass roots)
        m.rotation.y = -a + Math.PI / 2 + (Math.random() - 0.5) * 0.6;
        C.scene.add(m);
        this.cracks.push(m);
        if (this.cracks.length > 160) { const o = this.cracks.shift(); C.scene.remove(o); o.geometry.dispose(); }
    }
}

// ================================================================================================
// Sounds (synthesized: noise and oscillators through filters)
// ================================================================================================
let _noise = null;
function noiseBuf(ctx) {
    if (_noise && _noise.sampleRate === ctx.sampleRate) return _noise;
    const len = ctx.sampleRate * 2;
    _noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = _noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return _noise;
}
function out(C, gain = 1, pos = null) {
    const ctx = C.audioCtx();
    if (!ctx) return null;
    const g = ctx.createGain();
    let k = gain;
    if (pos) k *= Math.max(0.05, 1 - Math.hypot(pos.x - C.near.x, pos.z - C.near.z) / 60);
    g.gain.value = k;
    g.connect(ctx.destination);
    return { ctx, g, t: ctx.currentTime };
}
function noise(o, dur, type, freq, q = 1) {
    const src = o.ctx.createBufferSource();
    src.buffer = noiseBuf(o.ctx);
    src.loop = true;
    const f = o.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = o.ctx.createGain();
    src.connect(f).connect(g).connect(o.g);
    src.start(o.t, Math.random());
    src.stop(o.t + dur + 0.1);
    return { f, g, src };
}
const sfx = {
    /** The stomach turning over: low gurgles that wobble. */
    gurgle(C, dur) {
        const o = out(C, 0.9);
        if (!o) return;
        const n = noise(o, dur, 'lowpass', 160, 8);
        n.g.gain.setValueAtTime(0, o.t);
        for (let i = 0; i < dur * 7; i++) {
            const tt = o.t + i / 7 + Math.random() * 0.05;
            n.f.frequency.setValueAtTime(90 + Math.random() * 260, tt);
            n.g.gain.setValueAtTime(0.2 + Math.random() * 0.8, tt);
        }
        n.g.gain.setValueAtTime(0, o.t + dur);
    },
    /** A heave: a strained voice from the throat. */
    retch(C, k) {
        const o = out(C, 0.5 * k + 0.25);
        if (!o) return;
        const s = o.ctx.createOscillator();
        s.type = 'sawtooth';
        s.frequency.setValueAtTime(150, o.t);
        s.frequency.exponentialRampToValueAtTime(70, o.t + 0.5);
        const f = o.ctx.createBiquadFilter();
        f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 2.5;
        const g = o.ctx.createGain();
        g.gain.setValueAtTime(0, o.t);
        g.gain.linearRampToValueAtTime(0.6, o.t + 0.06);
        g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.55);
        s.connect(f).connect(g).connect(o.g);
        s.start(o.t); s.stop(o.t + 0.6);
        const n = noise(o, 0.5, 'bandpass', 1200, 1.2);
        n.g.gain.setValueAtTime(0.5, o.t);
        n.g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.45);
    },
    /** Throwing up: the voice and the splash of it, in surges. */
    vomit(C, dur) {
        const o = out(C, 0.85);
        if (!o) return;
        const s = o.ctx.createOscillator();
        s.type = 'sawtooth';
        s.frequency.setValueAtTime(120, o.t);
        s.frequency.linearRampToValueAtTime(85, o.t + dur);
        const f = o.ctx.createBiquadFilter();
        f.type = 'bandpass'; f.frequency.value = 550; f.Q.value = 1.8;
        const g = o.ctx.createGain();
        g.gain.setValueAtTime(0, o.t);
        g.gain.linearRampToValueAtTime(0.5, o.t + 0.08);
        for (let i = 1; i < dur * 4; i++) g.gain.setValueAtTime(0.25 + Math.random() * 0.4, o.t + i / 4);
        g.gain.linearRampToValueAtTime(0, o.t + dur);
        s.connect(f).connect(g).connect(o.g);
        s.start(o.t); s.stop(o.t + dur + 0.1);
        const n = noise(o, dur, 'bandpass', 900, 0.8);      // the splatter
        n.g.gain.setValueAtTime(0, o.t);
        n.g.gain.linearRampToValueAtTime(0.6, o.t + 0.15);
        for (let i = 1; i < dur * 6; i++) n.g.gain.setValueAtTime(0.3 + Math.random() * 0.5, o.t + i / 6);
        n.g.gain.linearRampToValueAtTime(0, o.t + dur);
    },
    /** Something wet and big coming through somewhere small. */
    squelch(C, k) {
        const o = out(C, 0.8 * k);
        if (!o) return;
        const n = noise(o, 0.9, 'lowpass', 500, 6);
        n.f.frequency.setValueAtTime(200, o.t);
        n.f.frequency.exponentialRampToValueAtTime(1600, o.t + 0.5);
        n.f.frequency.exponentialRampToValueAtTime(180, o.t + 0.85);
        n.g.gain.setValueAtTime(0.9, o.t);
        n.g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.9);
        const s = o.ctx.createOscillator();
        s.frequency.setValueAtTime(320, o.t);
        s.frequency.exponentialRampToValueAtTime(60, o.t + 0.4);
        const g = o.ctx.createGain();
        g.gain.setValueAtTime(0.5, o.t);
        g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.45);
        s.connect(g).connect(o.g);
        s.start(o.t); s.stop(o.t + 0.5);
    },
    splat(C, k) {
        const o = out(C, 0.7 * k);
        if (!o) return;
        const n = noise(o, 0.35, 'lowpass', 900, 1);
        n.g.gain.setValueAtTime(1, o.t);
        n.g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.32);
    },
    drip(C) {
        const o = out(C, 0.15);
        if (!o) return;
        const n = noise(o, 0.08, 'bandpass', 1800 + Math.random() * 1500, 3);
        n.g.gain.setValueAtTime(1, o.t);
        n.g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.07);
    },
    /** A phone going haywire: digital squeals and stutters. */
    glitch(C, dur) {
        const o = out(C, 0.22);
        if (!o) return;
        const s = o.ctx.createOscillator();
        s.type = 'square';
        const g = o.ctx.createGain();
        for (let i = 0; i < dur * 22; i++) {
            const tt = o.t + i / 22;
            s.frequency.setValueAtTime(Math.random() < 0.3 ? 60 + Math.random() * 120 : 400 + Math.random() * 3000, tt);
            g.gain.setValueAtTime(Math.random() < 0.25 ? 0 : 0.2 + 0.8 * (i / (dur * 22)), tt);
        }
        g.gain.setValueAtTime(0, o.t + dur);
        s.connect(g).connect(o.g);
        s.start(o.t); s.stop(o.t + dur + 0.05);
    },
    zap(C) {
        const o = out(C, 0.4);
        if (!o) return;
        const s = o.ctx.createOscillator();
        s.type = 'sawtooth';
        s.frequency.setValueAtTime(2400, o.t);
        s.frequency.exponentialRampToValueAtTime(80, o.t + 0.35);
        const g = o.ctx.createGain();
        g.gain.setValueAtTime(0.6, o.t);
        g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.4);
        s.connect(g).connect(o.g);
        s.start(o.t); s.stop(o.t + 0.45);
    },
    /** A person in a lot of trouble: a rising, wavering groan. */
    groan(C, dur, pos) {
        const o = out(C, 0.6, pos);
        if (!o) return;
        const s = o.ctx.createOscillator();
        s.type = 'sawtooth';
        s.frequency.setValueAtTime(95, o.t);
        s.frequency.exponentialRampToValueAtTime(260, o.t + dur);
        const lfo = o.ctx.createOscillator(), lg = o.ctx.createGain();
        lfo.frequency.value = 6; lg.gain.value = 9;
        lfo.connect(lg).connect(s.frequency);
        const f = o.ctx.createBiquadFilter();
        f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 2;
        const g = o.ctx.createGain();
        g.gain.setValueAtTime(0, o.t);
        g.gain.linearRampToValueAtTime(0.5, o.t + 0.5);
        g.gain.linearRampToValueAtTime(0.8, o.t + dur);
        g.gain.setValueAtTime(0, o.t + dur + 0.01);
        s.connect(f).connect(g).connect(o.g);
        s.start(o.t); lfo.start(o.t);
        s.stop(o.t + dur + 0.05); lfo.stop(o.t + dur + 0.05);
    },
    burst(C, pos) {
        const o = out(C, 1, pos);
        if (!o) return;
        const n = noise(o, 0.8, 'lowpass', 700, 0.8);
        n.g.gain.setValueAtTime(1.2, o.t);
        n.g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.75);
        const s = o.ctx.createOscillator();
        s.frequency.setValueAtTime(140, o.t);
        s.frequency.exponentialRampToValueAtTime(35, o.t + 0.3);
        const g = o.ctx.createGain();
        g.gain.setValueAtTime(1, o.t);
        g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.35);
        s.connect(g).connect(o.g);
        s.start(o.t); s.stop(o.t + 0.4);
    },
    rumble(C, dur) {
        const o = out(C, 0.9);
        if (!o) return;
        const n = noise(o, dur, 'lowpass', 70, 2);
        n.g.gain.setValueAtTime(0, o.t);
        n.g.gain.linearRampToValueAtTime(1.6, o.t + dur * 0.8);
        n.g.gain.linearRampToValueAtTime(0, o.t + dur);
    },
    crack(C) {
        const o = out(C, 0.3);
        if (!o) return;
        const n = noise(o, 0.12, 'highpass', 1500 + Math.random() * 2000, 1);
        n.g.gain.setValueAtTime(1, o.t);
        n.g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.1);
    },
    erupt(C) {
        const o = out(C, 1);
        if (!o) return;
        const n = noise(o, 1.6, 'lowpass', 400, 0.7);
        n.g.gain.setValueAtTime(1.4, o.t);
        n.g.gain.exponentialRampToValueAtTime(0.01, o.t + 1.5);
        const s = o.ctx.createOscillator();
        s.frequency.setValueAtTime(90, o.t);
        s.frequency.exponentialRampToValueAtTime(28, o.t + 0.8);
        const g = o.ctx.createGain();
        g.gain.setValueAtTime(1, o.t);
        g.gain.exponentialRampToValueAtTime(0.01, o.t + 0.9);
        s.connect(g).connect(o.g);
        s.start(o.t); s.stop(o.t + 1);
    }
};
