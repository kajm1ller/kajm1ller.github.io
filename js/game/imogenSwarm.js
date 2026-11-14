/**
 * js/game/imogenSwarm.js
 *
 * Imogen's swarm: when the police move in to arrest you while she's with you, she says "go, my swarm"
 * (media/GoMySwarm*.mp3) and lets loose a cloud of tiny flying Imogens (her picture as sprites, wounds and all) that
 * dart about like mosquitoes, home in on the officers and eat them alive: each one biting drains the officer, blood
 * sprays, and when there's nothing left of them they drop (killOfficer). They squeak her voice lines sped up (high
 * pitched) as they go, over a whining buzz. With no officers left near they fly back to her and are gone.
 * opts.onBite(officer, 0..1 eaten) lets the game redden them as they go, opts.onEaten(officer) leave the bones.
 * opts.targets() (optional) narrows who they go for (officers she can see).
 *
 *   const swarm = new ImogenSwarm(scene, imogen, { officers: () => [...], killOfficer: (off, hit) => {}, bleed: (p, d) => {},
 *       audioCtx: () => ctx });
 *   swarm.release();   swarm.update(dt, camera);
 */

import * as THREE from 'three';

export const SWARM_CONFIG = Object.freeze({
    CALLS: ['./media/GoMySwarm.mp3', './media/GoMySwarm2.mp3'],
    VOICES: ['./media/imogenIntro.mp3', './media/ImogenHurt1.mp3', './media/ImogenHurt2.mp3', './media/ImogenHurt3.mp3',
        './media/GoMySwarm.mp3', './media/GoMySwarm2.mp3'],
    COUNT: 28,
    SIZE: 0.6,              // m tall
    SPEED: 16,              // m/s cruising
    MAX_SPEED: 26,
    STEER: 9,               // how hard they turn towards where they're going
    JITTER: 38,             // m/s^2 of mosquito wobble
    BITE_DIST: 0.75,        // m from the officer's body to be biting
    BITE_DPS: 6,            // hp a second each biter takes
    OFFICER_HP: 100,
    RANGE: 140,             // m: officers further than this are left alone
    VOICE_EVERY: [1.5, 4],  // s between squeaks (one at a time from the whole swarm, mostly)
    VOICE_RATE: 2.1,        // playback speed: high and squeaky
    MAX_VOICES: 3,
    LINGER: 4               // s with nobody to eat before they go home
});
const S = SWARM_CONFIG;

export class ImogenSwarm {
    constructor(scene, imogen, opts = {}) {
        this.scene = scene;
        this.imogen = imogen;
        this.opts = opts;
        this.bugs = [];
        this.active = false;
        this.calling = false;
        this.idle = 0;
        this.voiceT = 1;
        this.voices = 0;
        this.material = null;
        this.buzz = null;
        this.stats = { released: 0, eaten: 0 };
    }

    /** She calls them: the line, then out they come. */
    release() {
        if (this.active || this.calling || !this.imogen.active) return false;
        this.calling = true;
        let out = false;
        const go = () => { if (out) return; out = true; this.calling = false; this._spawn(); };
        try {
            const a = new Audio(S.CALLS[Math.floor(Math.random() * S.CALLS.length)]);
            if (this.imogen.voice) this.imogen.voice.pause();
            this.imogen.voice = a;
            a.addEventListener('ended', go);
            a.addEventListener('error', go);
            const p = a.play();
            if (p && p.catch) p.catch(() => setTimeout(go, 800));
        } catch (e) { setTimeout(go, 800); }
        setTimeout(go, 4000);   // (whatever happens to the clip)
        return true;
    }

    _spawn() {
        if (!this.imogen.active) return;
        const tex = this.imogen._tex;
        if (!this.material || this.material.map !== tex) {
            this.material = new THREE.SpriteMaterial({ map: tex, transparent: true, alphaTest: 0.1, depthWrite: true, fog: true });
        }
        const asp = this.imogen._aspect || 0.5;
        const p = this.imogen.pos;
        for (let i = 0; i < S.COUNT; i++) {
            const m = new THREE.Sprite(this.material);
            m.scale.set(S.SIZE * asp, S.SIZE, 1);
            m.name = 'imogen_swarm';
            m.frustumCulled = false;
            m.position.set(p.x + (Math.random() - 0.5) * 0.6, p.y + 0.8 + Math.random() * 1.2, p.z + (Math.random() - 0.5) * 0.6);
            this.scene.add(m);
            const a = Math.random() * Math.PI * 2;
            this.bugs.push({
                m,
                vel: new THREE.Vector3(Math.cos(a) * 6, 3 + Math.random() * 4, Math.sin(a) * 6),
                target: null,
                orbit: Math.random() * Math.PI * 2,
                orbitR: 0.25 + Math.random() * 0.45,
                orbitH: 0.9 + Math.random() * 0.9,
                phase: Math.random() * 10,
                home: false
            });
        }
        this.active = true;
        this.idle = 0;
        this.stats.released++;
        this._startBuzz();
    }

    _officers() {
        const list = this.opts.targets ? this.opts.targets() : (this.opts.officers ? this.opts.officers() : []);
        const p = this.imogen.pos;
        return list.filter((o) => o && !o.isDead && o.state !== 'ragdoll' && o.mesh
            && Math.hypot(o.mesh.position.x - p.x, o.mesh.position.z - p.z) < S.RANGE);
    }

    update(dt, camera) {
        if (!this.active || !(dt > 0)) return;
        dt = Math.min(dt, 0.05);
        const officers = this._officers();
        this.idle = officers.length ? 0 : this.idle + dt;
        const goingHome = this.idle > S.LINGER || !this.imogen.active;
        // share them out over the officers (a few each); nobody left to eat: back to buzzing round her
        for (let i = 0; i < this.bugs.length; i++) {
            const b = this.bugs[i];
            if (!b.target || !officers.includes(b.target)) b.target = officers.length ? officers[i % officers.length] : null;
        }
        const t = performance.now() / 1000;
        const ip = this.imogen.seated && this.imogen.seatMesh.parent ? this.imogen.seatMesh.getWorldPosition(_ip) : _ip.copy(this.imogen.pos);
        const biting = new Map();
        for (let i = this.bugs.length - 1; i >= 0; i--) {
            const b = this.bugs[i], m = b.m;
            let gx, gy, gz;
            if (goingHome || !b.target) {
                gx = ip.x; gy = ip.y + 1.2; gz = ip.z;
                if (goingHome && m.position.distanceTo(_t.set(gx, gy, gz)) < 0.9) {
                    this.scene.remove(m);
                    this.bugs.splice(i, 1);
                    continue;
                }
                if (!goingHome) {
                    // nobody to eat yet: buzzing about her head
                    b.orbit += dt * 4;
                    gx += Math.cos(b.orbit) * 1.2; gz += Math.sin(b.orbit) * 1.2; gy += Math.sin(b.orbit * 1.7) * 0.4;
                }
            } else {
                const op = b.target.mesh.position;
                b.orbit += dt * (5 + (i % 5));
                gx = op.x + Math.cos(b.orbit) * b.orbitR;
                gy = op.y + b.orbitH + Math.sin(b.orbit * 2.3 + b.phase) * 0.25;
                gz = op.z + Math.sin(b.orbit) * b.orbitR;
            }
            // steer at the goal, with a mosquito's wobble
            _t.set(gx - m.position.x, gy - m.position.y, gz - m.position.z);
            const d = _t.length();
            const want = Math.min(goingHome ? S.MAX_SPEED : S.SPEED, d * 6);
            if (d > 1e-4) _t.multiplyScalar(want / d);
            b.vel.lerp(_t, Math.min(1, S.STEER * dt));
            b.vel.x += (Math.sin(t * 13 + b.phase * 3) + (Math.random() - 0.5) * 1.5) * S.JITTER * dt;
            b.vel.y += (Math.cos(t * 11 + b.phase * 5) + (Math.random() - 0.5) * 1.5) * S.JITTER * 0.7 * dt;
            b.vel.z += (Math.sin(t * 17 + b.phase * 7) + (Math.random() - 0.5) * 1.5) * S.JITTER * dt;
            if (b.vel.length() > S.MAX_SPEED) b.vel.setLength(S.MAX_SPEED);
            m.position.addScaledVector(b.vel, dt);
            // wings: the picture flutters
            const flap = 0.75 + 0.25 * Math.abs(Math.sin(t * 40 + b.phase));
            m.scale.x = S.SIZE * (this.imogen._aspect || 0.5) * flap;
            // biting?
            if (!goingHome && b.target) {
                const op = b.target.mesh.position;
                if (Math.hypot(m.position.x - op.x, m.position.z - op.z) < S.BITE_DIST && m.position.y > op.y + 0.3 && m.position.y < op.y + 2.1) {
                    biting.set(b.target, (biting.get(b.target) || 0) + 1);
                }
            }
        }
        // the eating
        for (const [off, n] of biting) {
            off._swarmBite = (off._swarmBite || 0) + n * S.BITE_DPS * dt;
            if (this.opts.onBite) this.opts.onBite(off, Math.min(1, off._swarmBite / S.OFFICER_HP));
            off._swarmBleed = (off._swarmBleed || 0) - dt;
            const op = off.mesh.position;
            if (off._swarmBleed <= 0 && this.opts.bleed) {
                off._swarmBleed = 0.35;
                _t.set(op.x + (Math.random() - 0.5) * 0.5, op.y + 0.9 + Math.random() * 0.8, op.z + (Math.random() - 0.5) * 0.5);
                const a = Math.random() * Math.PI * 2;
                this.opts.bleed(_t.clone(), new THREE.Vector3(Math.cos(a), -0.3, Math.sin(a)).normalize(), Math.min(1, 0.3 + n * 0.08));
            }
            if (off._swarmBite >= S.OFFICER_HP && this.opts.killOfficer && !off.isDead) {
                this.stats.eaten++;
                const a = Math.random() * Math.PI * 2;
                this.opts.killOfficer(off, { x: op.x, y: op.y + 1.5, z: op.z, dirX: Math.cos(a), dirY: 0, dirZ: Math.sin(a) });
                if (this.opts.onEaten) this.opts.onEaten(off);
            }
        }
        this._voices(dt, camera);
        this._updateBuzz(camera);
        if (!this.bugs.length) this._end();
    }

    /** Now and then one of them squeaks one of her lines, sped up. */
    _voices(dt, camera) {
        this.voiceT -= dt;
        if (this.voiceT > 0 || !this.bugs.length) return;
        this.voiceT = S.VOICE_EVERY[0] + Math.random() * (S.VOICE_EVERY[1] - S.VOICE_EVERY[0]);
        if (this.voices >= S.MAX_VOICES) return;
        const b = this.bugs[Math.floor(Math.random() * this.bugs.length)];
        const d = camera ? b.m.position.distanceTo(camera.position) : 10;
        if (d > 60) return;
        try {
            const a = new Audio(S.VOICES[Math.floor(Math.random() * S.VOICES.length)]);
            a.preservesPitch = false;
            a.mozPreservesPitch = false;
            a.webkitPreservesPitch = false;
            a.playbackRate = S.VOICE_RATE * (0.9 + Math.random() * 0.25);
            a.volume = Math.max(0.08, Math.min(0.8, 1 - d / 60));
            this.voices++;
            const done = () => { this.voices = Math.max(0, this.voices - 1); };
            a.addEventListener('ended', done, { once: true });
            a.addEventListener('error', done, { once: true });
            const p = a.play();
            if (p && p.catch) p.catch(done);
        } catch (e) { /* no audio */ }
    }

    /** A whine like a cloud of mosquitoes, louder the nearer the swarm. */
    _startBuzz() {
        const ctx = this.opts.audioCtx ? this.opts.audioCtx() : null;
        if (!ctx || this.buzz) return;
        try {
            const g = ctx.createGain();
            g.gain.value = 0;
            g.connect(ctx.destination);
            const f = ctx.createBiquadFilter();
            f.type = 'bandpass';
            f.frequency.value = 900;
            f.Q.value = 2;
            f.connect(g);
            const oscs = [];
            for (const hz of [560, 610, 655, 720]) {
                const o = ctx.createOscillator();
                o.type = 'sawtooth';
                o.frequency.value = hz;
                const lfo = ctx.createOscillator(), lg = ctx.createGain();
                lfo.frequency.value = 5 + Math.random() * 6;
                lg.gain.value = 25;
                lfo.connect(lg).connect(o.frequency);
                o.connect(f);
                o.start(); lfo.start();
                oscs.push(o, lfo);
            }
            this.buzz = { ctx, g, oscs };
        } catch (e) { this.buzz = null; }
    }

    _updateBuzz(camera) {
        if (!this.buzz || !camera) return;
        let near = Infinity;
        for (const b of this.bugs) near = Math.min(near, b.m.position.distanceTo(camera.position));
        const v = this.bugs.length ? Math.max(0, Math.min(0.09, 0.09 * (1 - near / 45))) : 0;
        this.buzz.g.gain.setTargetAtTime(v, this.buzz.ctx.currentTime, 0.1);
    }

    _end() {
        this.active = false;
        if (this.buzz) {
            const { ctx, g, oscs } = this.buzz;
            g.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
            setTimeout(() => { for (const o of oscs) { try { o.stop(); } catch (e) { /* stopped */ } } g.disconnect(); }, 600);
            this.buzz = null;
        }
    }

    /** All gone at once (she's sent home). */
    clear() {
        for (const b of this.bugs) this.scene.remove(b.m);
        this.bugs.length = 0;
        this._end();
    }
}

const _t = new THREE.Vector3(), _ip = new THREE.Vector3();
