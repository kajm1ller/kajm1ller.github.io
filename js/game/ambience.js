/**
 * js/game/ambience.js
 *
 * What the place sounds like, for when the background music's off (the Sound settings): wind and the leaves in it, the town
 * humming, birds by day (busiest at dawn), crickets and an owl by night, dogs, cars going by further off than trafficAudio.js
 * hears them, and the murmur of whoever's standing about near you. All of it follows the hour, the weather, the kind of
 * neighbourhood (districts.js) and who's really there, and is muffled indoors and in a car.
 *
 *   const a = new Ambience({ crowdUrl });
 *   a.update(dt, ctx, state)      // every frame; state: { on, volume, hour, type (district), wind, rain, snow, inside, inCar,
 *                                 //   height, traffic (0..1), x, y, z, rx, rz (your right), people: [{ x, z }] }
 *   ambienceMix(state)            // how much of each there is (no sound: test/unit/ambience.test.js)
 * Made with oscillators and noise, but for the murmur (media/CrowdTalking.mp3). It fades out by itself a second after the
 * updates stop (another world, a hidden tab), and comes off the speakers when it's silent.
 */
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);

/** How green a kind of neighbourhood is, and how busy its roads. */
const PLACE = {
    BARS: [0.35, 0.8], WOOSTER: [0.4, 0.95], WOOSTER_COMMERCIAL: [0.3, 1], COMMERCIAL: [0.3, 0.9], INDUSTRIAL: [0.3, 0.6], UNIVERSITY: [0.75, 0.5], STUDENT: [0.65, 0.45],
    PARK: [1, 0.25], SUBURB: [0.85, 0.3], OLDER: [0.95, 0.35], TRAILER: [0.7, 0.35], DOWNTOWN: [0.5, 0.75], OUTSKIRTS: [0.9, 0.35]
};

/** How loud each layer is (0..1), and how many a minute of what comes and goes. */
export function ambienceMix(s) {
    const h = ((s.hour % 24) + 24) % 24, [green, busy] = PLACE[s.type] || [0.6, 0.4];
    const day = step(5, 6.5, h) * (1 - step(19.5, 21, h)), dark = 1 - day;
    const wet = clamp((s.rain || 0) * 1.6), snow = clamp(s.snow || 0), high = clamp((s.height || 0) / 120);
    const dawn = 1 + 1.3 * step(5, 6, h) * (1 - step(7.5, 9.5, h)) + 0.4 * step(17.5, 18.5, h) * (1 - step(19.5, 20.5, h));
    const awake = 0.35 + 0.65 * step(6, 8, h) * (1 - step(21, 23.5, h)), traffic = s.traffic === undefined ? 1 : s.traffic;
    // people near enough to hear, more of them louder but never by much
    let near = 0;
    for (const p of s.people || []) { const d = Math.hypot(p.x - s.x, p.z - s.z); if (d < 26) near += (1 - d / 26) ** 1.5; }
    return {
        muffle: s.inside ? 0.3 : s.inCar ? 0.38 : 1,
        wind: clamp(0.3 + (s.wind || 0) * 0.7 + high * 0.6),
        leaves: green * (1 - high) * (1 - snow * 0.7) * clamp(0.25 + (s.wind || 0) * 1.2),
        hum: busy * awake * (1 - high * 0.7) * (0.35 + 0.65 * traffic),
        birds: 26 * green * day * dawn * (1 - wet) * (1 - snow * 0.85) * (1 - clamp(((s.wind || 0) - 0.4) * 2)) * (1 - high),
        crickets: green * dark * (1 - wet) * (1 - snow) * (1 - high) * 0.9,
        owls: 1.1 * green * dark * (1 - wet) * (1 - high),
        dogs: 0.9 * (green > 0.6 ? 1 : 0.25) * (0.35 + 0.65 * day) * (1 - wet * 0.6) * (1 - high),
        cars: 7.5 * busy * awake * traffic * (1 - high),
        people: clamp(near / 5) ** 0.7
    };
}

export class Ambience {
    constructor({ crowdUrl = null } = {}) {
        this.crowdUrl = crowdUrl;
        this.ctx = null;
        this.on = false;             // on the speakers
        this.at = 0;                 // till the next look at the mix
        this.t = Math.random() * 100;
        this.next = { birds: 1, owls: 12, dogs: 15, cars: 4 };
        this.perches = [];
        this.mix = null;
        this.played = { birds: 0, owls: 0, dogs: 0, cars: 0 };       // (debug)
    }

    _build(ctx) {
        this.ctx = ctx;
        const len = ctx.sampleRate * 3, noise = ctx.createBuffer(2, len, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            // (pinkish: white is a hiss, not air)
            const d = noise.getChannelData(c);
            let a = 0, b = 0;
            for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; a = 0.985 * a + 0.15 * w; b = 0.8 * b + 0.3 * w; d[i] = (a + b * 0.5 + w * 0.12) * 0.55; }
            // the end run into the start, or the loop ticks
            const n = Math.floor(ctx.sampleRate * 0.05);
            for (let i = 0; i < n; i++) d[len - n + i] = d[len - n + i] * (1 - i / n) + d[i] * (i / n);
        }
        this.noise = noise;
        this.out = ctx.createGain();
        this.out.gain.value = 0;
        this.tone = ctx.createBiquadFilter();        // walls, or a car's
        this.tone.type = 'lowpass';
        this.tone.frequency.value = 18000;
        this.tone.connect(this.out);
        const bed = (type, f, q, rate) => {
            const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
            src.buffer = noise; src.loop = true; src.playbackRate.value = rate;
            flt.type = type; flt.frequency.value = f; flt.Q.value = q;
            g.gain.value = 0;
            src.connect(flt).connect(g).connect(this.tone);
            src.start(0, Math.random() * 2);
            return { flt, g };
        };
        this.wind = bed('lowpass', 420, 0.4, 0.7);
        this.gust = bed('bandpass', 520, 1.1, 0.9);
        this.leaves = bed('bandpass', 3600, 0.5, 1.1);
        this.hum = bed('lowpass', 150, 0.5, 0.5);
        this.crickets = this._crickets();
        this.crowd = { g: ctx.createGain(), pan: ctx.createStereoPanner(), tone: ctx.createBiquadFilter() };
        this.crowd.g.gain.value = 0;
        this.crowd.tone.type = 'lowpass'; this.crowd.tone.frequency.value = 2600;
        this.crowd.tone.connect(this.crowd.g).connect(this.crowd.pan).connect(this.tone);
        if (this.crowdUrl && typeof fetch !== 'undefined') {
            fetch(this.crowdUrl).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b)).then((buf) => {
                const src = ctx.createBufferSource();
                src.buffer = buf; src.loop = true;
                src.connect(this.crowd.tone);
                src.start(0, Math.random() * buf.duration);
            }).catch((e) => console.info('[Ambience] no crowd sound:', e.message));
        }
    }

    /** A dozen crickets, each at its own pitch, pace and side, as one loop. */
    _crickets() {
        const ctx = this.ctx, rate = ctx.sampleRate, secs = 6, buf = ctx.createBuffer(2, rate * secs, rate), L = buf.getChannelData(0), R = buf.getChannelData(1);
        for (let k = 0; k < 12; k++) {
            const f = rnd(3900, 5100), beats = Math.round(rnd(7, 13)), every = secs / beats, pulses = Math.random() < 0.6 ? 3 : 5, side = Math.random(), far = rnd(0.25, 1), from = Math.random() * every;
            for (let b = 0; b < beats; b++) for (let p = 0; p < pulses; p++) {
                const t0 = from + b * every + p * 0.034, n = Math.floor(0.022 * rate), i0 = Math.floor(t0 * rate);
                for (let i = 0; i < n; i++) {
                    const v = Math.sin(Math.PI * i / n) ** 2 * Math.sin(2 * Math.PI * f * i / rate) * far * 0.12, j = (i0 + i) % buf.length;
                    L[j] += v * (1 - side); R[j] += v * side;
                }
            }
        }
        const src = ctx.createBufferSource(), g = ctx.createGain();
        src.buffer = buf; src.loop = true;
        g.gain.value = 0;
        src.connect(g).connect(this.tone);
        src.start();
        return { g };
    }

    /** Somewhere in the world to make a sound from: the listener's on the camera (trafficAudio.js). */
    _place(x, y, z, ref = 9) {
        const p = this.ctx.createPanner();
        p.panningModel = 'equalpower'; p.distanceModel = 'inverse';
        p.refDistance = ref; p.rolloffFactor = 1;
        if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
        p.connect(this.tone);
        return p;
    }
    /** A whistle gliding through [hz, ...] over `dur`; its nodes go once it's done. */
    _note(to, at, dur, hz, vol, { type = 'sine', trill = 0, deep = 0 } = {}) {
        const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(hz[0], at);
        for (let i = 1; i < hz.length; i++) o.frequency.linearRampToValueAtTime(hz[i], at + dur * i / (hz.length - 1));
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(vol, at + Math.min(0.02, dur * 0.3));
        g.gain.setValueAtTime(vol * 0.85, at + dur * 0.6);
        g.gain.linearRampToValueAtTime(0, at + dur);
        o.connect(g).connect(to);
        const parts = [o, g];
        if (trill) {
            const l = ctx.createOscillator(), lg = ctx.createGain();
            l.frequency.value = trill; lg.gain.value = deep;
            l.connect(lg).connect(o.frequency);
            l.start(at); l.stop(at + dur);
            parts.push(l, lg);
        }
        o.start(at); o.stop(at + dur + 0.01);
        o.onended = () => { for (const p of parts) p.disconnect(); };
        return at + dur;
    }
    _freeAt(node, at) { setTimeout(() => node.disconnect(), Math.max(0, (at - this.ctx.currentTime) * 1000 + 400)); }

    /** One bird says what its kind says. The same few birds sing from the same spots until you've moved on. */
    _bird(s) {
        this.perches = this.perches.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) < 70);
        while (this.perches.length < 6) {
            const a = Math.random() * Math.PI * 2, d = rnd(9, 48);
            this.perches.push({ x: s.x + Math.cos(a) * d, y: s.y + rnd(3, 11), z: s.z + Math.sin(a) * d, kind: Math.floor(Math.random() * 7), k: rnd(0.92, 1.09) });
        }
        const p = this.perches[Math.floor(Math.random() * this.perches.length)], k = p.k, to = this._place(p.x, p.y, p.z), v = 0.12;
        let t = this.ctx.currentTime + 0.05;
        switch (p.kind) {
            case 0:          // a robin: a string of warbled phrases
                for (let i = 0, n = 4 + Math.floor(Math.random() * 5); i < n; i++) { const f = rnd(2000, 3000) * k; t = this._note(to, t, rnd(0.13, 0.24), [f, f * rnd(1.1, 1.35), f * rnd(0.85, 1.1)], v, { trill: 22, deep: 90 }) + rnd(0.05, 0.22); }
                break;
            case 1:          // a cardinal: long slurs down, then quick ones
                for (let i = 0; i < 3; i++) t = this._note(to, t, 0.42, [4300 * k, 2900 * k, 2100 * k], v) + 0.09;
                for (let i = 0, n = 4 + Math.floor(Math.random() * 4); i < n; i++) t = this._note(to, t, 0.13, [2200 * k, 2900 * k], v) + 0.05;
                break;
            case 2:          // a chickadee: fee-bee
                t = this._note(to, t, 0.42, [3950 * k, 3850 * k], v * 0.9) + 0.08;
                t = this._note(to, t, 0.5, [3350 * k, 3300 * k], v * 0.9);
                break;
            case 3: case 4:  // sparrows: chips
                for (let i = 0, n = 3 + Math.floor(Math.random() * 7); i < n; i++) t = this._note(to, t, rnd(0.05, 0.09), [rnd(3600, 4600) * k, rnd(5000, 5900) * k, rnd(3300, 3900) * k], v * 0.75) + rnd(0.09, 0.34);
                break;
            case 5:          // a mourning dove
                t = this._note(to, t, 0.55, [520 * k, 690 * k, 540 * k], v * 1.2) + 0.12;
                for (let i = 0; i < 3; i++) t = this._note(to, t, 0.5, [530 * k, 505 * k], v * 1.1) + 0.28;
                break;
            default:         // a crow, further off
                for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) t = this._note(to, t, 0.26, [640 * k, 760 * k, 560 * k], v * 0.32, { type: 'sawtooth', trill: 62, deep: 130 }) + rnd(0.16, 0.3);
        }
        this._freeAt(to, t);
    }
    _owl(s) {
        const a = Math.random() * 6.28, to = this._place(s.x + Math.cos(a) * 45, s.y + 9, s.z + Math.sin(a) * 45, 14);
        let t = this.ctx.currentTime + 0.05;
        for (const [d, gap] of [[0.28, 0.18], [0.14, 0.1], [0.14, 0.2], [0.42, 0.25], [0.5, 0]]) t = this._note(to, t, d, [330, 350, 325], 0.13) + gap;
        this._freeAt(to, t);
    }
    _dog(s) {
        const a = Math.random() * 6.28, d = rnd(45, 90), to = this._place(s.x + Math.cos(a) * d, s.y + 1, s.z + Math.sin(a) * d, 16), k = rnd(0.7, 1.5);
        let t = this.ctx.currentTime + 0.05;
        for (let i = 0, n = 2 + Math.floor(Math.random() * 5); i < n; i++) t = this._note(to, t, 0.13, [330 * k, 620 * k, 260 * k], 0.09, { type: 'sawtooth', trill: 85, deep: 90 * k }) + (Math.random() < 0.3 ? 0.5 : rnd(0.13, 0.26));
        this._freeAt(to, t);
    }
    /** A car going by a street or two over: the tyres' hiss rises, crosses from one side to the other and falls away lower. */
    _car(vol) {
        const ctx = this.ctx, t = ctx.currentTime + 0.05, T = rnd(5, 9), src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), low = ctx.createBiquadFilter(), lg = ctx.createGain(), g = ctx.createGain(), pan = ctx.createStereoPanner(), side = Math.random() < 0.5 ? -1 : 1;
        src.buffer = this.noise; src.loop = true;
        f.type = 'bandpass'; f.Q.value = 0.7;
        f.frequency.setValueAtTime(620, t); f.frequency.linearRampToValueAtTime(980, t + T * 0.48); f.frequency.linearRampToValueAtTime(430, t + T * 0.62); f.frequency.linearRampToValueAtTime(330, t + T);
        low.type = 'lowpass'; low.frequency.value = 130; lg.gain.value = 0.9;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + T * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + T);
        pan.pan.setValueAtTime(-0.8 * side, t); pan.pan.linearRampToValueAtTime(-0.45 * side, t + T * 0.38); pan.pan.linearRampToValueAtTime(0.45 * side, t + T * 0.62); pan.pan.linearRampToValueAtTime(0.8 * side, t + T);
        src.connect(f).connect(g);
        src.connect(low).connect(lg).connect(g);
        g.connect(pan).connect(this.tone);
        src.start(t, Math.random() * 2); src.stop(t + T);
        src.onended = () => { for (const n of [src, f, low, lg, g, pan]) n.disconnect(); };
    }

    update(dt, ctx, s) {
        if (!ctx || ctx.state !== 'running') return;
        if (!this.ctx) { if (!s.on) return; this._build(ctx); }
        this.t += dt;
        if ((this.at -= dt) > 0) return;
        const since = 0.2 - this.at, t = ctx.currentTime;
        this.at = 0.2;
        const loud = s.on ? s.volume : 0;
        if (loud > 0 && !this.on) { this.out.connect(ctx.destination); this.on = true; this.quietAt = 0; }
        if (!this.on) return;
        const M = this.mix = ambienceMix(s), to = (p, v, c = 0.8) => p.setTargetAtTime(v, t, c), out = this.out.gain;
        // (and a fade already booked for a second from now, put off each time round)
        out.cancelScheduledValues(t);
        out.setTargetAtTime(loud * M.muffle, t, 0.35);
        out.setTargetAtTime(0, t + 1, 0.3);
        if (!(loud > 0)) {
            // silent a while: off the speakers, so none of it's worked out
            this.quietAt += since;
            if (this.quietAt > 2.5) { this.out.disconnect(); this.on = false; }
            return;
        }
        this.quietAt = 0;
        to(this.tone.frequency, s.inside ? 520 : s.inCar ? 900 : 18000, 0.25);
        // the wind comes and goes; the leaves a moment after it
        const gust = (q) => clamp(0.5 + 0.35 * Math.sin(q * 0.31) + 0.25 * Math.sin(q * 0.83 + 1.7) + 0.15 * Math.sin(q * 1.9 + 0.4));
        const now = gust(this.t), after = gust(this.t - 0.7), full = 1 - clamp(((s.wind || 0) - 0.2) * 0.7);        // (weather.js has its own in a storm)
        to(this.wind.g.gain, M.wind * (0.09 + 0.1 * now) * full);
        to(this.gust.g.gain, M.wind * now * now * 0.12 * full);
        to(this.gust.flt.frequency, 380 + 420 * now);
        to(this.leaves.g.gain, M.leaves * (0.02 + 0.13 * after * after));
        to(this.hum.g.gain, M.hum * 0.14);
        to(this.crickets.g.gain, M.crickets * 0.3, 1.5);
        // the murmur's where they are
        let px = 0, pz = 0, w = 0;
        for (const p of s.people || []) { const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz); if (d < 26 && d > 0.1) { const k = (1 - d / 26) ** 2; px += dx / d * k; pz += dz / d * k; w += k; } }
        to(this.crowd.g.gain, M.people * 0.42, 0.6);
        to(this.crowd.pan.pan, w ? clamp((px * s.rx + pz * s.rz) / w, -1, 1) * 0.75 : 0, 0.3);
        to(this.crowd.tone.frequency, 900 + 2600 * M.people, 0.6);
        // what comes and goes: so many a minute, at no set time
        const n = this.next;
        for (const k of ['birds', 'owls', 'dogs', 'cars']) {
            if (!(M[k] > 0.02)) continue;
            if ((n[k] -= since) > 0) continue;
            n[k] = -Math.log(1 - Math.random() * 0.97) * 60 / M[k] + (k === 'cars' ? 1.5 : 0.25);
            this.played[k]++;
            if (k === 'birds') this._bird(s); else if (k === 'owls') this._owl(s); else if (k === 'dogs') this._dog(s); else this._car(rnd(0.1, 0.3));
        }
    }
}
