/**
 * js/game/imogenComet.js
 *
 * How Imogen gets here when you call her: a giant comet out of space. It comes in at a steep slant from high over the
 * horizon, a white-hot head in an orange halo, shedding a trail of fire across the sky that hangs there and burns
 * out after it's gone, with a rising roar. On impact `onImpact(point)` (game.html: the explosion, the crater, the
 * shake, then Imogen walking out of it).
 *
 *   const comet = new ImogenComet(scene, { audioCtx: () => ctx });
 *   comet.launch(landing, onImpact);   comet.update(dt, camera);
 */

import * as THREE from 'three';
import { ParticlePool, softDotTexture } from './impacts.js';

export const COMET_CONFIG = Object.freeze({
    HEIGHT: 240,            // m up where it's first seen (low over the horizon in front of you; all of it inside the camera's far plane)
    RUN: 700,               // m off sideways it starts (the slant: low enough over the horizon to watch it come)
    FALL_TIME: 4.2,         // s from first sight to the ground
    HEAD: 14,               // m across the glowing head (and its halo, more)
    TRAIL_EVERY: 0.02,      // s between trail puffs (two fire, one smoke)
    TRAIL_LIFE: [2.5, 4.5], // s a puff hangs in the sky
    POOL: 1400              // fire particles (one draw call: impacts.js ParticlePool)
});
const K = COMET_CONFIG;

function glowTexture(inner, mid, outer) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, inner);
    r.addColorStop(0.35, mid);
    r.addColorStop(1, outer);
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class ImogenComet {
    constructor(scene, opts = {}) {
        this.scene = scene;
        this.opts = opts;
        this.active = null;      // the comet in flight: { from, to, t, onImpact }
        const fire = glowTexture('rgba(255,250,220,1)', 'rgba(255,150,40,0.8)', 'rgba(255,60,0,0)');
        const smoke = glowTexture('rgba(90,70,60,0.55)', 'rgba(60,50,45,0.3)', 'rgba(40,35,30,0)');
        const mk = (map, additive) => new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false });
        this.fireMat = mk(fire, true);
        this.smokeMat = mk(smoke, false);
        this.head = new THREE.Group();
        this.head.name = 'imogen_comet';
        const core = new THREE.Sprite(mk(glowTexture('rgba(255,255,255,1)', 'rgba(255,240,190,1)', 'rgba(255,200,120,0)'), true));
        core.scale.setScalar(K.HEAD);
        const halo = new THREE.Sprite(this.fireMat.clone());
        halo.scale.setScalar(K.HEAD * 3.2);
        halo.material.opacity = 0.8;
        const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(K.HEAD * 0.28, 1), new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false, toneMapped: false }));
        this.head.add(halo, core, rock);
        this.rock = rock;
        this.head.visible = false;
        this.head.frustumCulled = false;
        for (const o of this.head.children) o.frustumCulled = false;
        // the trail: puffs that stay where they were left, burning down to smoke (no fog on them: it's high up)
        const dot = softDotTexture();
        this.fire = new ParticlePool(scene, dot, { capacity: K.POOL, additive: true, gravity: -0.4, drag: 0.3, grow: 5 });
        this.smoke = new ParticlePool(scene, dot, { capacity: K.POOL / 2, gravity: -0.6, drag: 0.2, grow: 7 });
        this.fire.points.material.fog = false;
        this.smoke.points.material.fog = false;
        // ...and the trail itself: a ribbon of fire along where it's been, turned to the camera, widest and white-hot
        // at the head, going orange then red and fading with age (it hangs in the sky after the comet's gone)
        this.trail = [];         // { p: Vector3, t }
        this.time = 0;
        this._trailT = 0;
        const N = RIBBON_MAX;
        const geo = new THREE.BufferGeometry();
        this.rPos = new Float32Array(N * 2 * 3);
        this.rCol = new Float32Array(N * 2 * 4);
        geo.setAttribute('position', new THREE.BufferAttribute(this.rPos, 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('color', new THREE.BufferAttribute(this.rCol, 4).setUsage(THREE.DynamicDrawUsage));
        const idx = [];
        for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        geo.setIndex(idx);
        geo.setDrawRange(0, 0);
        this.ribbon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
        this.ribbon.frustumCulled = false;
        this.ribbon.name = 'imogen_comet_trail';
        this._next = 0;
        this._nextSmoke = 0;
        this._emitT = 0;
        this._added = false;
        this.roar = null;
    }

    _add() {
        if (this._added) return;
        this._added = true;
        this.scene.add(this.head);
        this.scene.add(this.ribbon);
    }

    /** Down it comes, onto `landing` (a Vector3 on the ground); onImpact(point) when it hits. */
    launch(landing, onImpact, fromAngle = Math.random() * Math.PI * 2) {
        this._add();
        const to = landing.clone();
        const from = new THREE.Vector3(to.x + Math.cos(fromAngle) * K.RUN, to.y + K.HEIGHT, to.z + Math.sin(fromAngle) * K.RUN);
        this.active = { from, to, t: 0, onImpact };
        this.head.visible = true;
        this.head.position.copy(from);
        this._startRoar();
        return true;
    }

    _emit(pos, dir, k) {
        const H = K.HEAD;
        for (let n = 0; n < 2; n++) {
            const back = H * (0.2 + Math.random() * 0.9);
            const x = pos.x - dir.x * back + (Math.random() - 0.5) * H * 0.6;
            const y = pos.y - dir.y * back + (Math.random() - 0.5) * H * 0.6;
            const z = pos.z - dir.z * back + (Math.random() - 0.5) * H * 0.6;
            // white-yellow at the core, orange and red round it
            const hot = Math.random();
            // (additive: kept to deep orange and red, so where they pile up it's fire, not white)
            _c.setRGB(0.55 + 0.3 * hot, 0.1 + 0.18 * hot * hot, 0.01 + 0.04 * hot * hot * hot);
            this.fire.emit(x, y, z, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5 + 1.5, (Math.random() - 0.5) * 5,
                H * (0.9 + Math.random() * 1.1) * (0.6 + 0.4 * k), K.TRAIL_LIFE[0] * 0.6 + Math.random() * (K.TRAIL_LIFE[1] - K.TRAIL_LIFE[0]) * 0.6, 0.5, _c);
        }
        _c.setRGB(0.24, 0.2, 0.18);
        this.smoke.emit(pos.x - dir.x * H * 2.5, pos.y - dir.y * H * 2.5, pos.z - dir.z * H * 2.5,
            (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3, H * (1.6 + Math.random() * 1.4), 6 + Math.random() * 4, 0.55, _c);
    }

    /** Rebuilds the ribbon from the trail points, facing the camera. */
    _buildRibbon(camera) {
        const T = this.trail, n = T.length;
        if (n < 2 || !camera) { this.ribbon.geometry.setDrawRange(0, 0); return; }
        const P = this.rPos, Cc = this.rCol;
        for (let i = 0; i < n; i++) {
            const a = T[Math.max(0, i - 1)].p, b = T[Math.min(n - 1, i + 1)].p, p = T[i].p;
            _d.subVectors(b, a);
            _p.subVectors(camera.position, p);
            _s.crossVectors(_d, _p);
            const l = _s.length() || 1;
            const age = (this.time - T[i].t) / RIBBON_LIFE;                 // 0 new .. 1 gone
            const head = i / (n - 1);                                       // 0 oldest .. 1 newest
            // narrow at the tail, full at the head, spreading out a little as it ages; a ragged edge
            const w = K.HEAD * (0.3 + 0.75 * Math.pow(head, 1.5)) * (1 + age * 0.9) * (0.85 + 0.3 * Math.sin(i * 1.7 + this.time * 9));
            _s.multiplyScalar(w / l);
            const k = i * 6;
            P[k] = p.x + _s.x; P[k + 1] = p.y + _s.y; P[k + 2] = p.z + _s.z;
            P[k + 3] = p.x - _s.x; P[k + 4] = p.y - _s.y; P[k + 5] = p.z - _s.z;
            // (linear colours) yellow-white just behind the head, orange, deep red, then smoke; fading out
            const heat = Math.max(0, head - age * 1.6);           // 1 at the head, cooling along it and with time
            let r, g, bl;
            if (heat > 0.8) { const u = (heat - 0.8) / 0.2; r = 1; g = 0.25 + 0.55 * u; bl = 0.03 + 0.3 * u; }
            else if (heat > 0.4) { const u = (heat - 0.4) / 0.4; r = 0.5 + 0.5 * u; g = 0.05 + 0.2 * u; bl = 0.01 + 0.02 * u; }
            else { const u = heat / 0.4; r = 0.09 + 0.41 * u; g = 0.075 - 0.025 * u; bl = 0.065 - 0.055 * u; }
            const alpha = Math.max(0, 1 - age) * (0.15 + 0.8 * Math.pow(head, 0.6));
            const c = i * 8;
            Cc[c] = Cc[c + 4] = r; Cc[c + 1] = Cc[c + 5] = g; Cc[c + 2] = Cc[c + 6] = bl; Cc[c + 3] = Cc[c + 7] = alpha;
        }
        const geo = this.ribbon.geometry;
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
        geo.setDrawRange(0, (n - 1) * 6);
    }

    update(dt, camera) {
        if (!(dt > 0)) return;
        dt = Math.min(dt, 0.05);
        this.time += dt;
        // the trail points: one every RIBBON_EVERY while it flies, the old ones dropping off as they burn out
        if (this.active) {
            this._trailT -= dt;
            if (this._trailT <= 0) {
                this._trailT = RIBBON_EVERY;
                this.trail.push({ p: this.head.position.clone(), t: this.time });
                if (this.trail.length > RIBBON_MAX) this.trail.shift();
            }
        }
        while (this.trail.length && this.time - this.trail[0].t > RIBBON_LIFE) this.trail.shift();
        if (this.active && this.trail.length) this.trail[this.trail.length - 1].p.copy(this.head.position);
        const A = this.active;
        if (A) {
            A.t += dt;
            // accelerating in: slow and far at first, a streak at the end
            const u = Math.min(1, A.t / K.FALL_TIME), e = u * u * (0.35 + 0.65 * u);
            const prev = _p.copy(this.head.position);
            this.head.position.lerpVectors(A.from, A.to, e);
            const dir = _d.subVectors(this.head.position, prev);
            if (dir.lengthSq() > 1e-8) dir.normalize(); else dir.set(0, -1, 0);
            this.rock.rotation.x += dt * 3; this.rock.rotation.y += dt * 2;
            // the head flickers, the halo breathes
            const fl = 1 + Math.sin(A.t * 40) * 0.06 + (Math.random() - 0.5) * 0.08;
            this.head.children[0].scale.setScalar(K.HEAD * 3.2 * fl);
            this._emitT -= dt;
            while (this._emitT <= 0) {
                this._emitT += K.TRAIL_EVERY;
                this._emit(this.head.position, dir, u);
            }
            this._updateRoar(camera, u);
            if (u >= 1) {
                this.active = null;
                this.head.visible = false;
                this._stopRoar();
                if (A.onImpact) A.onImpact(A.to.clone());
            }
        }
        this.fire.update(dt);
        this.smoke.update(dt);
        this._buildRibbon(camera);
    }

    get flying() {
        return !!this.active;
    }

    /** The roar of it coming in: filtered noise that rises and swells as it nears. */
    _startRoar() {
        const ctx = this.opts.audioCtx ? this.opts.audioCtx() : null;
        if (!ctx || this.roar) return;
        try {
            const len = ctx.sampleRate * 2;
            const buf = ctx.createBuffer(1, len, ctx.sampleRate);
            const d = buf.getChannelData(0);
            let b = 0;
            for (let i = 0; i < len; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6 + (Math.random() * 2 - 1) * 0.15; }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            const f = ctx.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = 200;
            f.Q.value = 3;
            const g = ctx.createGain();
            g.gain.value = 0;
            src.connect(f).connect(g).connect(ctx.destination);
            src.start();
            this.roar = { ctx, src, f, g };
        } catch (e) { this.roar = null; }
    }

    _updateRoar(camera, u) {
        if (!this.roar) return;
        const { ctx, f, g } = this.roar;
        const d = camera ? camera.position.distanceTo(this.head.position) : 500;
        g.gain.setTargetAtTime(Math.min(0.9, 0.08 + 0.9 * u * u) * Math.max(0.2, 1 - d / 1500), ctx.currentTime, 0.05);
        f.frequency.setTargetAtTime(180 + 1400 * u * u, ctx.currentTime, 0.05);
    }

    _stopRoar() {
        if (!this.roar) return;
        const { ctx, src, g } = this.roar;
        g.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
        setTimeout(() => { try { src.stop(); } catch (e) { /* stopped */ } }, 300);
        this.roar = null;
    }
}

const RIBBON_MAX = 240, RIBBON_EVERY = 0.03, RIBBON_LIFE = 5;
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
