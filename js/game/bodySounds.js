/**
 * js/game/bodySounds.js
 *
 * The player's own body, synthesized (no recordings): breathing that you start to hear once you're
 * winded (in through the nose / out through the mouth, timed to footMotion.js's breathing so the
 * head and the sound move together), a heartbeat that comes up as you get badly hurt, the thud of
 * landing from a drop, and a grunt when you're hit.
 */

export class BodySounds {
    constructor() {
        this.ctx = null;
        this.out = null;
        this._noise = null;
        this._lastBreath = null;
        this._beatT = 0;
        this._gruntCd = 0;
    }

    setContext(ctx) {
        if (this.ctx || !ctx) return;
        this.ctx = ctx;
        try {
            this.out = ctx.createGain();
            this.out.gain.value = 1;
            this.out.connect(ctx.destination);
        } catch (e) {
            this.ctx = null;
        }
    }

    _ok() {
        return this.ctx && this.out && this.ctx.state === 'running';
    }

    _noiseBuf() {
        if (!this._noise) {
            const n = this.ctx.sampleRate * 2;
            this._noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
            const d = this._noise.getChannelData(0);
            // (pinkish: breath is soft, not hiss)
            let b = 0;
            for (let i = 0; i < n; i++) { b = b * 0.85 + (Math.random() * 2 - 1) * 0.15; d[i] = b * 3; }
        }
        return this._noise;
    }

    /** One breath: in (higher, through the nose) or out (lower, through the mouth). */
    _breath(inhale, vol, dur) {
        const ctx = this.ctx, t = ctx.currentTime;
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = this._noiseBuf();
        f.type = 'bandpass';
        f.frequency.setValueAtTime(inhale ? 1500 : 800, t);
        f.frequency.linearRampToValueAtTime(inhale ? 1900 : 600, t + dur);
        f.Q.value = inhale ? 1.4 : 0.9;
        f2.type = 'lowpass';
        f2.frequency.value = inhale ? 3200 : 2200;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + dur * (inhale ? 0.45 : 0.2));
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        s.connect(f); f.connect(f2); f2.connect(g); g.connect(this.out);
        s.start(t, Math.random()); s.stop(t + dur + 0.05);
    }

    _thump(t, freq, vol, dur) {
        const ctx = this.ctx;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, t);
        o.frequency.exponentialRampToValueAtTime(freq * 0.55, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(this.out);
        o.start(t); o.stop(t + dur + 0.05);
    }

    /**
     * Every step. s: { exertion, hurt (0..1), breath (footMotion's breathing phase, radians),
     * breathRate (rad/s), alive, muffled (under water: no breathing) }
     */
    update(dt, s) {
        this._gruntCd = Math.max(0, this._gruntCd - dt);
        if (!this._ok() || !s.alive) { this._lastBreath = null; return; }
        // Breathing: heard once winded (or hurt), louder the harder you're breathing
        const need = Math.max(s.exertion - 0.3, s.hurt * 0.6) / 0.7;
        const sn = Math.sin(s.breath);
        if (this._lastBreath !== null && need > 0 && !s.muffled) {
            const vol = Math.min(1, need) * 0.11;
            const period = (Math.PI * 2) / Math.max(0.5, s.breathRate);
            if (this._lastBreath < 0 && sn >= 0) this._breath(true, vol * 0.7, period * 0.42);
            else if (this._lastBreath > 0 && sn <= 0) this._breath(false, vol, period * 0.45);
        }
        this._lastBreath = sn;
        // The heartbeat: lub-dub, faster and louder the worse you are
        if (s.hurt > 0.25) {
            const bpm = 70 + s.hurt * 60 + s.exertion * 30;
            this._beatT -= dt;
            if (this._beatT <= 0) {
                this._beatT = 60 / bpm;
                const t = this.ctx.currentTime, v = 0.12 + s.hurt * 0.22;
                this._thump(t, 62, v, 0.16);
                this._thump(t + 0.13, 52, v * 0.7, 0.14);
                this.lastBeat = performance.now();
            }
        } else {
            this._beatT = 0;
        }
    }

    /** Coming down from a drop (impact m/s): a dull thud through the body, a grunt if it was a big one. */
    land(impact) {
        if (!this._ok() || impact < 3) return;
        const t = this.ctx.currentTime;
        const k = Math.min(1, impact / 12);
        this._thump(t, 90, 0.25 + k * 0.5, 0.22);
        const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
        s.buffer = this._noiseBuf();
        f.type = 'lowpass'; f.frequency.value = 500;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.3 + k * 0.4, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        s.connect(f); f.connect(g); g.connect(this.out);
        s.start(t); s.stop(t + 0.3);
        if (impact > 7) this.grunt(k);
    }

    /** The car's suspension bottoming out after a crest or a jump (k 0..1): a deep thump and a metallic clank. */
    suspension(k = 0.5) {
        if (!this._ok()) return;
        const ctx = this.ctx, t = ctx.currentTime;
        this._thump(t, 70, 0.3 + k * 0.55, 0.28);
        this._thump(t + 0.05, 48, 0.2 + k * 0.3, 0.3);
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = this._noiseBuf();
        f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 3;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.06 + k * 0.2, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
        s.connect(f); f.connect(g); g.connect(this.out);
        s.start(t, Math.random()); s.stop(t + 0.15);
    }

    /** A pained "uh" (k 0..1 how bad). */
    grunt(k = 0.5) {
        if (!this._ok() || this._gruntCd > 0) return;
        this._gruntCd = 0.35;
        const ctx = this.ctx, t = ctx.currentTime;
        const dur = 0.16 + k * 0.14;
        const o = ctx.createOscillator(), f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g = ctx.createGain(), mix = ctx.createGain();
        o.type = 'sawtooth';
        const f0 = 120 + Math.random() * 30;
        o.frequency.setValueAtTime(f0 * 1.15, t);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.75, t + dur);
        // two formants of an "uh" vowel
        f1.type = 'bandpass'; f1.frequency.value = 640; f1.Q.value = 6;
        f2.type = 'bandpass'; f2.frequency.value = 1190; f2.Q.value = 8;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.35 + k * 0.4, t + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(f1); o.connect(f2); f1.connect(mix); f2.connect(mix); mix.connect(g); g.connect(this.out);
        mix.gain.value = 1.6;
        o.start(t); o.stop(t + dur + 0.05);
    }
}
