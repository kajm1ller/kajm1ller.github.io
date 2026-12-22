/**
 * js/game/fishingWorld.js
 *
 * What fishing shows in the world in place of a HUD (fishing.js drives it):
 *  - the strike: rings spreading on the water round the float as it goes under, fast and bright while there's time to
 *    strike, fading as the chance goes (they're the reaction window: `strike(pos, k)`)
 *  - the fish in the fight: its dark shape just under the surface where it is, turned the way it's going, fainter as it
 *    dives (`fight(...)`); fishing.js trails ripples behind it on a run and boils the water on a surge
 *  - the line's tension: the line goes from a slack grey to a taut white and quivers, and sings (a thin hum through the
 *    reel, rising in pitch and loudness with the strain, harsh past breaking point): `quiver`, `lineColor`
 * No DOM. Its meshes stay in the scene far below the world while unused (so the load's compile covers them).
 */
import * as THREE from 'three';

const PARK_Y = -5000;

function fishShadowTexture() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(52, 32, 4, 52, 32, 46);
    grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.6, 'rgba(0,0,0,0.75)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(54, 32, 44, 15, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.beginPath(); g.moveTo(96, 32); g.lineTo(124, 16); g.lineTo(118, 32); g.lineTo(124, 48); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class FishingWorld {
    /** @param {THREE.Scene} scene @param {() => ?AudioContext} audio */
    constructor(scene, audio) {
        this.audio = audio;
        this.rings = [];
        const ringGeo = new THREE.RingGeometry(0.55, 1, 48).rotateX(-Math.PI / 2);
        for (let i = 0; i < 3; i++) {
            const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
            m.name = 'fishing_strike_ring';
            m.position.y = PARK_Y;
            m.renderOrder = 2;
            scene.add(m);
            this.rings.push(m);
        }
        const tex = typeof document !== 'undefined' ? fishShadowTexture() : null;
        this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x06100c, map: tex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
        this.shadow.name = 'fishing_fish_shadow';
        this.shadow.position.y = PARK_Y;
        this.shadow.renderOrder = 1;
        scene.add(this.shadow);
        this._t = 0;
        this._strikeOn = false;
        this._fishOn = false;
        this._last = new THREE.Vector3();
        this._heading = 0;
        this.speed = 0;            // m/s the fish is going (fishing.js trails a wake on it)
        this.quiver = 0;           // m: how far the line shakes across
        this.taut = 0;             // 0 slack .. 1 taut .. >1 past breaking point
        this._hum = null;
    }

    /** The float's gone under at `pos` (on the surface), `dist` m from you; `k` 1 just bitten .. 0 the chance gone. */
    strike(pos, k, dt, dist = 10) {
        this._strikeOn = true;
        this._t += dt;
        for (let i = 0; i < this.rings.length; i++) {
            const r = this.rings[i], ph = (this._t * 1.6 + i / this.rings.length) % 1;
            // (bigger further out: from the bank they're seen nearly edge on)
            const rad = (0.15 + ph * (1.3 + 0.7 * k)) * Math.max(1, dist / 11);
            r.position.set(pos.x, pos.y + 0.06, pos.z);   // (over the waves' crests)
            r.scale.set(rad, 1, rad);
            r.material.opacity = (1 - ph) * (0.55 + 0.45 * k);
            r.updateMatrix(); r.updateMatrixWorld();   // (the scene doesn't do it for us)
        }
    }

    endStrike() {
        if (!this._strikeOn) return;
        this._strikeOn = false;
        for (const r of this.rings) { r.position.y = PARK_Y; r.material.opacity = 0; r.updateMatrix(); r.updateMatrixWorld(); }
    }

    /**
     * The fight, each frame. `fishPos` where it is (under the surface), `surf` the water's height there, `m` the fight's
     * state (fishFight.js: tension, mode, pull), `jumping` while it's out of the water, `cm` its length.
     */
    fight(dt, fishPos, surf, m, jumping, cm) {
        if (!this._fishOn) { this._fishOn = true; this._last.copy(fishPos); this.speed = 0; }
        const dx = fishPos.x - this._last.x, dz = fishPos.z - this._last.z, d = Math.hypot(dx, dz);
        this.speed += ((dt > 0 ? d / dt : 0) - this.speed) * Math.min(1, dt * 6);
        if (d > 0.002) this._heading = Math.atan2(dx, dz);
        this._last.copy(fishPos);
        const L = Math.max(0.22, (cm || 40) / 100) * 1.15;
        const deep = m.mode === 'dive' ? 0.12 : m.mode === 'rest' || m.mode === 'spent' ? 0.5 : 0.38;
        this.shadow.visible = true;
        this.shadow.position.set(fishPos.x, surf + 0.05, fishPos.z);
        this.shadow.rotation.set(0, this._heading + Math.PI / 2, 0);
        this.shadow.scale.set(L, 1, L);
        this.shadow.updateMatrix(); this.shadow.updateMatrixWorld();
        const o = jumping ? 0 : deep;
        this.shadow.material.opacity += (o - this.shadow.material.opacity) * Math.min(1, dt * 5);
        // the line: how taut, how much it shakes, and its song
        this.taut = m.tension / 100;
        const over = Math.max(0, this.taut - 0.6);
        this.quiver = Math.min(0.035, over * over * 0.06 + (m.mode === 'thrash' ? 0.006 : 0));
        this._song(Math.max(0, Math.min(1.4, (this.taut - 0.55) / 0.45)), this.taut > 1);
    }

    endFight() {
        if (!this._fishOn) return;
        this._fishOn = false;
        this.shadow.position.y = PARK_Y;
        this.shadow.material.opacity = 0;
        this.shadow.updateMatrix(); this.shadow.updateMatrixWorld();
        this.quiver = 0; this.taut = 0; this.speed = 0;
        this._song(0, false);
    }

    /** The line's colour for its tension: a slack grey-blue to a taut near-white. */
    lineColor(out, taut) {
        const k = Math.max(0, Math.min(1, taut));
        return out.setRGB(0.55 + 0.42 * k, 0.6 + 0.37 * k, 0.64 + 0.34 * k);
    }

    /** The hum of a strained line through the rod: 0 silent .. 1 at breaking point (`harsh` past it). */
    _song(level, harsh) {
        const ctx = this.audio ? this.audio() : null;
        if (!ctx) return;
        try {
            if (!this._hum && level > 0.01) {
                const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
                o.type = 'sawtooth'; o2.type = 'triangle';
                f.type = 'bandpass'; f.Q.value = 6;
                g.gain.value = 0;
                o.connect(f); o2.connect(f); f.connect(g).connect(ctx.destination);
                o.start(); o2.start();
                this._hum = { o, o2, f, g };
            }
            if (!this._hum) return;
            const H = this._hum, t = ctx.currentTime;
            const fq = 170 + level * 520 + (harsh ? 140 : 0);
            H.o.frequency.setTargetAtTime(fq, t, 0.05);
            H.o2.frequency.setTargetAtTime(fq * 1.503, t, 0.05);
            H.f.frequency.setTargetAtTime(fq * 2.2, t, 0.05);
            H.g.gain.setTargetAtTime(level > 0.01 ? Math.min(0.06, level * level * 0.035 + (harsh ? 0.02 : 0)) : 0, t, 0.06);
            if (level <= 0.01 && H.g.gain.value < 0.001) { H.o.stop(); H.o2.stop(); this._hum = null; }
        } catch (e) { this._hum = null; }
    }
}
