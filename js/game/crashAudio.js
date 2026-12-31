/**
 * js/game/crashAudio.js
 *
 * What a crash sounds like. Real recordings (media/crash, CC0: cars being crashed, crushed and dragged, from the USC /
 * Sunset Editorial film library; tools/buildCrashSounds.py cuts them), layered by how hard it was:
 *   a bump     a bumper knock, a panel giving
 *   a crash    the hit itself, sheet metal folding after it, windows going, bits settling on the road
 *   a wreck    all of that pitched down and doubled, with the weight of it (a sub thump) you feel more than hear
 * Nothing's the same twice: takes are picked at random (never the last one), each at its own pitch. In your own car it's
 * closer, heavier and boxed in, and a bad one leaves your ears ringing. Until the clips have loaded (and if they can't)
 * it falls back on synthesized noise.
 *
 * Also: metal dragging on the road or a wall and tyres scrubbing (`drag`, held up each step while it goes on), a radiator
 * hissing, parts landing, someone hit by a car, and people screaming (media/screams, CC0).
 */

const SCREAM_CLIPS = 11;      // media/screams/scream_01.mp3 .. scream_11.mp3
const DIR = './media/crash/';
const rnd = (a, b) => a + Math.random() * (b - a);

export class CrashAudio {
    constructor() {
        this.ctx = null;
        this.out = null;
        this._noise = null;
        this.banks = {};                 // bank -> [AudioBuffer]
        this.loops = {};                 // name -> { buffer, from, to }
        this._last = {};
        this._drags = new Map();         // name -> the loop playing
        this.played = [];                // (debug: the last few layers)
    }

    setContext(ctx) {
        if (this.ctx || !ctx) return;
        this.ctx = ctx;
        // a pile-up is a lot at once: held under the ceiling instead of clipping
        this.out = ctx.createDynamicsCompressor();
        this.out.threshold.value = -7; this.out.knee.value = 6; this.out.ratio.value = 6;
        this.out.attack.value = 0.012; this.out.release.value = 0.16;
        // and what still gets past is rounded off, never cut flat
        const soft = ctx.createWaveShaper(), curve = new Float32Array(1025);
        for (let i = 0; i < 1025; i++) curve[i] = 0.94 * Math.tanh((i / 512 - 1) * 2 * 1.05);
        soft.curve = curve;
        const half = ctx.createGain();
        half.gain.value = 0.5;                       // (the curve's ends are at 1: it covers up to 2)
        this.out.connect(half).connect(soft).connect(ctx.destination);
        const len = ctx.sampleRate * 2;
        this._noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = this._noise.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
        this._loadScreams();
        this._loadClips();
    }

    _ok() { return this.ctx && this.ctx.state === 'running'; }

    async _loadClips() {
        const get = (name) => fetch(DIR + name + '.mp3').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(name)))).then((d) => this.ctx.decodeAudioData(d));
        try {
            const index = await (await fetch(DIR + 'clips.json')).json();
            for (const [bank, names] of Object.entries(index)) {
                if (bank === 'loops') {
                    for (const [name, [from, to]] of Object.entries(names)) get(name).then((buffer) => { this.loops[name] = { buffer, from, to }; }).catch(() => {});
                    continue;
                }
                this.banks[bank] = [];
                for (const n of names) get(n).then((b) => { b.clip = n; this.banks[bank].push(b); }).catch(() => { /* the others still play */ });
            }
        } catch (e) { /* no clips: synthesized */ }
    }

    /** A bus for one sound at `distance` m: quieter and duller further off. */
    _bus(distance, gain = 1, inside = false) {
        const far = Math.max(0, Math.min(1, distance / 170));
        const c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter();
        g.gain.value = gain * (1 - far) ** 1.6;
        lp.type = 'lowpass';
        lp.frequency.value = inside ? 9500 : 17000 * (1 - far) ** 1.5 + 700;
        g.connect(lp);
        if (inside) {
            // through the floor and the seat: the bottom of it comes up
            const shelf = c.createBiquadFilter();
            shelf.type = 'lowshelf'; shelf.frequency.value = 140; shelf.gain.value = 5;
            lp.connect(shelf).connect(this.out);
        } else lp.connect(this.out);
        return g;
    }

    /** One take from a bank. @returns {boolean} false when there's none (not loaded) */
    _clip(dest, bank, t, { gain = 1, rate = 1, spread = 0.07, dur = 0, tail = 0 } = {}) {
        const list = this.banks[bank];
        if (!list || !list.length) return false;
        let i = Math.floor(Math.random() * list.length);
        if (list.length > 1 && i === this._last[bank]) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
        this._last[bank] = i;
        const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
        src.buffer = list[i];
        src.playbackRate.value = rate * (1 + rnd(-spread, spread));
        g.gain.value = gain;
        if (dur) { g.gain.setValueAtTime(gain, t); g.gain.setTargetAtTime(0, t + dur, tail || dur * 0.3); }
        src.connect(g).connect(dest);
        src.start(t);
        this.played.push(`${list[i].clip}@${src.playbackRate.value.toFixed(2)}`);
        if (this.played.length > 24) this.played.shift();
        return true;
    }

    _noiseHit(dest, t, dur, type, freq, q, gain, attack = 0.002) {
        const c = this.ctx;
        const src = c.createBufferSource();
        src.buffer = this._noise;
        src.playbackRate.value = 0.8 + Math.random() * 0.4;
        const f = c.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f).connect(g).connect(dest);
        src.start(t, Math.random() * 1.5, dur + 0.05);
    }

    _tone(dest, t, f0, f1, dur, gain, type = 'sine') {
        const c = this.ctx;
        const o = c.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(dest);
        o.start(t);
        o.stop(t + dur + 0.05);
    }

    /**
     * A car hitting something. `s` 0 (a bump) .. 1 (a wreck); `glass`: windows went; `inside`: you're in it; `mass`: a
     * truck sounds lower than a hatchback.
     */
    impact(s, distance, { glass = false, inside = false, mass = 1400 } = {}) {
        if (!this._ok()) return;
        const t = this.ctx.currentTime + 0.004;
        const k = Math.max(0, Math.min(1, s));
        const bus = this._bus(distance, 0.4 + 0.75 * Math.sqrt(k) + (inside ? 0.12 : 0), inside);
        const low = Math.pow(1400 / Math.max(700, Math.min(6000, mass)), 0.16);
        // the weight of it
        if (k > 0.03) {
            this._tone(bus, t, 88 - k * 22, 27, 0.16 + k * 0.4, 0.45 + k * 0.85);
            this._noiseHit(bus, t, 0.09 + k * 0.22, 'lowpass', 190 + k * 130, 0.6, 0.35 + k * 0.6);
        }
        let real;
        if (k < 0.1) real = this._clip(bus, 'bump', t, { gain: 0.3 + k * 6, rate: 1.05 * low, spread: 0.1 });
        else if (k < 0.36) {
            real = this._clip(bus, 'mid', t, { gain: 0.9 + k, rate: 1.02 * low, dur: 0.22, tail: 0.2 });
            this._clip(bus, 'bump', t + 0.012, { gain: 0.7, rate: 0.92 * low });
            if (k > 0.2) this._clip(bus, 'crunch', t + 0.05, { gain: 0.25, rate: 1.1 * low, dur: 0.3 });
        } else {
            const hard = (k - 0.36) / 0.64;
            real = this._clip(bus, 'hard', t, { gain: 1.4 + 0.3 * hard, rate: (1.02 - 0.14 * hard) * low, dur: 0.2 + 0.15 * hard, tail: 0.26 + 0.16 * hard });
            this._clip(bus, 'mid', t + 0.006, { gain: 0.9 + 0.3 * hard, rate: (0.9 - 0.1 * hard) * low, dur: 0.15, tail: 0.16 });
            // the body folding up behind it
            this._clip(bus, 'crunch', t + rnd(0.05, 0.1), { gain: 0.32 + 0.25 * hard, rate: (0.98 - 0.12 * hard) * low, dur: 0.45 + 0.5 * hard, tail: 0.3 });
            if (hard > 0.45) this._clip(bus, 'hard', t + rnd(0.07, 0.13), { gain: 0.6 * hard, rate: 0.8 * low, dur: 0.18, tail: 0.25 });
        }
        if (!real) this._synthImpact(bus, t, k);
        if (glass) {
            if (!this._clip(bus, 'glass', t + rnd(0.01, 0.05), { gain: 0.6, rate: 1.12, spread: 0.12, dur: 0.3, tail: 0.3 })) this._noiseHit(bus, t + 0.01, 0.3, 'highpass', 3500, 0.8, 0.5);
            if (k > 0.5) this._clip(bus, 'glass', t + rnd(0.1, 0.25), { gain: 0.35, rate: 1.3, spread: 0.12, dur: 0.3, tail: 0.25 });
        }
        // what came off, settling
        if (k > 0.22) this._clip(bus, 'debris', t + rnd(0.3, 0.55) + k * 0.2, { gain: 0.12 + k * 0.2, rate: 1.05, spread: 0.12, dur: 0.5, tail: 0.4 });
        if (k > 0.6) this._clip(bus, 'debris', t + rnd(0.9, 1.5), { gain: 0.13, rate: 1.2, spread: 0.15, dur: 0.4, tail: 0.3 });
        // your ears after a bad one
        if (inside && k > 0.55) {
            const g = this.ctx.createGain();
            g.gain.value = 1;
            g.connect(this.out);
            this._tone(g, t + 0.12, 4350, 4300, 3.2 * k, 0.03 * k);
            this._tone(g, t + 0.12, 6120, 6090, 2.2 * k, 0.014 * k);
        }
    }

    /** Without the recordings. */
    _synthImpact(bus, t, s) {
        const n = 4 + Math.round(s * 14);
        for (let i = 0; i < n; i++) this._noiseHit(bus, t + Math.random() * (0.05 + s * 0.32), 0.025 + Math.random() * 0.07, 'bandpass', 600 + Math.random() * 3200, 2 + Math.random() * 5, 0.25 + s * 0.45);
        this._noiseHit(bus, t, 0.12 + s * 0.3, 'lowpass', 1400, 0.7, 0.7);
    }

    /**
     * Something going on: 'scrape' (metal along the road or a wall), 'skid' (tyres scrubbing), 'hiss' (steam). Call it every
     * step it does, `level` 0..1; it fades by itself when the calls stop.
     */
    drag(name, level, distance) {
        if (!this._ok() || !(level > 0.01)) return;
        const c = this.ctx, L = name === 'hiss' ? { buffer: this._noise, from: 0, to: 2 } : this.loops[name];
        if (!L) return;
        let d = this._drags.get(name);
        if (!d) {
            const src = c.createBufferSource(), g = c.createGain(), lp = c.createBiquadFilter();
            src.buffer = L.buffer; src.loop = true; src.loopStart = L.from; src.loopEnd = L.to;
            g.gain.value = 0.0001;
            lp.type = name === 'hiss' ? 'highpass' : 'lowpass';
            src.connect(lp).connect(g).connect(this.out);
            src.start(0, L.from + Math.random() * (L.to - L.from));
            this._drags.set(name, (d = { src, g, lp, want: 0, at: 0 }));
        }
        const far = Math.max(0, Math.min(1, distance / 130));
        const v = Math.min(1, level) * (1 - far) ** 1.7 * (name === 'hiss' ? 0.05 : name === 'skid' ? 0.55 : 0.9);
        d.want = Math.max(v, d.at === this._stepAt ? d.want : 0);          // (the loudest of several)
        d.at = this._stepAt;
        d.level = level; d.far = far;
    }

    /** Once a step, after the drags: follows the loops, and stops the ones nobody's holding. */
    step(dt) {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        for (const [name, d] of this._drags) {
            const held = d.at === this._stepAt;
            if (held) {
                d.idle = 0;
                d.g.gain.setTargetAtTime(Math.max(0.0001, d.want), now, 0.05);
                if (name === 'hiss') d.lp.frequency.setTargetAtTime(3200, now, 0.05);
                else {
                    d.src.playbackRate.setTargetAtTime(0.72 + 0.42 * Math.min(1, d.level), now, 0.1);
                    d.lp.frequency.setTargetAtTime(1500 + 11000 * (1 - d.far) * (0.35 + 0.65 * Math.min(1, d.level)), now, 0.08);
                }
            } else {
                d.g.gain.setTargetAtTime(0.0001, now, 0.09);
                d.idle = (d.idle || 0) + dt;
                if (d.idle > 0.7) { try { d.src.stop(); } catch (e) { /* already */ } d.src.disconnect(); d.g.disconnect(); this._drags.delete(name); }
            }
        }
        this._stepAt = (this._stepAt || 0) + 1;
    }

    /** Metal grinding along metal for a moment. */
    scrape(s, distance) {
        if (!this._ok()) return;
        const bus = this._bus(distance, 0.3 + s * 0.4), t = this.ctx.currentTime + 0.005;
        if (!this._clip(bus, 'crunch', t, { gain: 0.6, rate: 1.2, dur: 0.25 })) this._noiseHit(bus, t, 0.25, 'bandpass', 1900, 3, 0.35, 0.03);
    }

    /** A bumper, a mirror, a wing landing on the road. */
    partLand(s, distance) {
        if (!this._ok()) return;
        const bus = this._bus(distance, 0.12 + 0.5 * Math.min(1, s)), t = this.ctx.currentTime + 0.004;
        this._clip(bus, Math.random() < 0.5 ? 'debris' : 'bump', t, { gain: 0.6, rate: 1.35, spread: 0.2, dur: 0.35 });
    }

    /** An airbag going off: a crack and a rush of gas. */
    airbag(distance) {
        if (!this._ok()) return;
        const bus = this._bus(distance, 0.9), t = this.ctx.currentTime + 0.018;
        this._noiseHit(bus, t, 0.05, 'lowpass', 2400, 0.7, 1.1, 0.001);
        this._tone(bus, t, 150, 55, 0.09, 0.8);
        this._noiseHit(bus, t + 0.02, 0.5, 'bandpass', 1500, 0.5, 0.16, 0.02);
    }

    /**
     * Someone hit by a car: a deep thunk of a body, the bonnet denting under them and something giving way inside. `s`
     * grows with the car's speed.
     */
    bodyHit(s, distance) {
        if (!this._ok()) return;
        const t = this.ctx.currentTime + 0.004;
        const bus = this._bus(distance, 0.7 + s * 0.5);
        const real = this._clip(bus, 'hood', t, { gain: 0.75 + s * 0.35, rate: 0.95 - s * 0.1 });
        // The body: a low, heavy, dull thud
        this._tone(bus, t, 110, 38, 0.24, real ? 0.7 : 1.0);
        this._tone(bus, t + 0.01, 60, 30, 0.35, 0.6);
        this._noiseHit(bus, t, 0.12, 'lowpass', 700, 0.7, real ? 0.5 : 0.9);
        this._noiseHit(bus, t + 0.01, 0.06, 'bandpass', 1500, 1.5, 0.3);
        if (s > 0.45) this._clip(bus, 'bump', t + 0.03, { gain: 0.5, rate: 0.9 });
        // Bones (the harder the hit, the more)
        for (let i = 0; i < 1 + Math.round(s * 3); i++) this._noiseHit(bus, t + 0.015 + Math.random() * 0.06, 0.012, 'highpass', 2600 + Math.random() * 2000, 0.8, 0.3 + s * 0.3);
    }

    /** A body landing on a bonnet / windscreen / the road. */
    bodyLand(s, distance, onCar = true) {
        if (!this._ok()) return;
        const t = this.ctx.currentTime + 0.004;
        const bus = this._bus(distance, 0.5 + s * 0.5);
        this._tone(bus, t, 90, 40, 0.2, 0.7);
        this._noiseHit(bus, t, 0.1, 'lowpass', 600, 0.7, 0.6);
        if (onCar && !this._clip(bus, 'hood', t, { gain: 0.7, rate: 1.0 })) this._noiseHit(bus, t + 0.01, 0.09, 'bandpass', 900, 4, 0.35);
    }

    /** Loads the scream recordings (media/screams, CC0; see CREDITS.txt) once the context exists. */
    _loadScreams() {
        if (this._screamsLoading || !this.ctx) return;
        this._screamsLoading = true;
        this.screams = [];
        for (let i = 1; i <= SCREAM_CLIPS; i++) {
            const url = `./media/screams/scream_${String(i).padStart(2, '0')}.mp3`;
            fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(url))))
                .then((data) => this.ctx.decodeAudioData(data))
                .then((buf) => {
                    this.screams.push(buf);
                    const waiting = this._pendingScreams;
                    if (waiting && waiting.length) {
                        this._pendingScreams = [];
                        for (const [d, s, dl] of waiting) this.scream(d, s, dl);
                    }
                })
                .catch(() => { /* missing clip: the others still play */ });
        }
    }

    /**
     * Someone screaming: one of the recorded screams (a different one each time if it can),
     * pitched a little up or down so the same person doesn't keep coming round. `delay` is
     * seconds from now. Nothing plays until the recordings have loaded.
     */
    scream(distance, seed = Math.random(), delay = 0) {
        if (!this._ok()) return;
        this._loadScreams();
        const list = this.screams;
        if (!list || !list.length) {
            // Still loading: remember it and play when the first clip is decoded
            (this._pendingScreams ||= []).push([distance, seed, delay]);
            if (this._pendingScreams.length > 6) this._pendingScreams.shift();
            return;
        }
        let i = Math.floor(Math.abs(seed * 9973)) % list.length;
        if (list.length > 1 && i === this._lastScream) i = (i + 1) % list.length;
        this._lastScream = i;
        const c = this.ctx;
        const t = c.currentTime + 0.01 + delay;
        const src = c.createBufferSource();
        src.buffer = list[i];
        src.playbackRate.value = 0.92 + ((seed * 7.31) % 1 + 1) % 1 * 0.16;
        const g = c.createGain();
        g.gain.value = 0.9;
        src.connect(g).connect(this._bus(distance, 0.85));
        src.start(t);
    }
}
