/**
 * js/game/dmtSound.js
 *
 * A DMT trip's sound, all synthesized (no three.js, no DOM), on the trip's own clock (t: seconds since the hit;
 * `T` is drugs.js DMT_TRIP):
 *   coming up   the carrier wave: a whine climbing four octaves with a flutter that speeds up into a buzz, and
 *               cellophane crackle over it
 *   the burst   a noise swell, a zip down through every pitch, a sub boom
 *   hyperspace  five stages (DMT_STAGES, the same ones dmtHyperspace.js draws): an endless Shepard glide, a drone
 *               on untempered chords through a wandering filter, a sub pulse, FM bells in a just scale, and the
 *               chatter: phrases of fast formant syllables, like speech that isn't, thickest among the entities
 *   out         it all sinks and closes down to a heartbeat, a ring left in the ears as the world comes back
 *
 * `stageAt` and `dmtEvents` are pure (tested in test/unit/dmtSound.test.js): everything that happens at a moment is
 * a function of the trip's time alone, so a pause or a skip lands in the same place.
 */

/** When each hyperspace stage starts, seconds after the burst: flower, tunnel, cathedral, entities, the eye. */
export const DMT_STAGES = [0, 14, 44, 80, 110];
const STAGE_FADE = 5;

/** Which stages show at `tt` seconds after the burst: `a` turning into `b` by `mix` (0: only `a`). */
export function stageAt(tt) {
    let i = 0;
    while (i + 1 < DMT_STAGES.length && tt >= DMT_STAGES[i + 1]) i++;
    const k = i > 0 ? Math.min(1, (tt - DMT_STAGES[i]) / STAGE_FADE) : 1;
    return k < 1 ? { a: i - 1, b: i, mix: k * k * (3 - 2 * k) } : { a: i, b: i, mix: 0 };
}

const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const SLOT = 1 / 16;
// per stage: how often a phrase of chatter starts, bells, the sub pulse's rate (Hz, start -> end of the stage)
const CHATTER = [0.25, 0.4, 0.3, 0.95, 0.5];
const BELLS = [0.5, 0.75, 0.9, 0.3, 0.15];
const PULSE = [[1, 2], [2, 7], [0.5, 0.5], [3, 3], [1.2, 0.4]];
// 7-limit just intonation: sweet and wrong at once
const SCALE = [1, 9 / 8, 7 / 6, 11 / 8, 3 / 2, 7 / 4, 2, 9 / 4, 21 / 8, 3];

/**
 * Everything that sounds in the trip's seconds (t0, t1]: [{ at, kind, ... }], kinds 'swell', 'burst', 'whoosh', 'thump',
 * 'bell' (f), 'syll' (f, f1, f2, pan, len).
 */
export function dmtEvents(t0, t1, T) {
    const out = [];
    if (t0 < T.BURST - 2.2 && t1 >= T.BURST - 2.2) out.push({ at: T.BURST - 2.2, kind: 'swell' });
    if (t0 < T.BURST && t1 >= T.BURST) out.push({ at: T.BURST, kind: 'burst' });
    for (let i = 1; i < DMT_STAGES.length; i++) {
        const at = T.BURST + DMT_STAGES[i] - 1;
        if (t0 < at && t1 >= at) out.push({ at, kind: 'whoosh' });
    }
    const end = T.OUT - 2;
    for (let n = Math.floor(t0 / SLOT) + 1; n * SLOT <= t1; n++) {
        const at = n * SLOT, tt = at - T.BURST;
        if (tt < 1 || at > T.BACK) continue;
        const st = stageAt(tt).b;
        const next = st + 1 < DMT_STAGES.length ? DMT_STAGES[st + 1] : T.OUT - T.BURST;
        const u = (tt - DMT_STAGES[st]) / (next - DMT_STAGES[st]);
        // the sub pulse (a heartbeat, slowing, on the way out)
        const rate = at > end ? 0.9 : PULSE[st][0] + (PULSE[st][1] - PULSE[st][0]) * u;
        const beat = Math.floor(pulsePhase(tt, st, u, rate));
        if (beat !== Math.floor(pulsePhase(tt - SLOT, st, u, rate))) out.push({ at, kind: 'thump', soft: at > end });
        if (at > end) continue;
        // bells: an arpeggio on every fourth slot, wandering over the scale
        if (n % 4 === 0 && hash(n * 0.37) < BELLS[st]) {
            const step = Math.floor(hash(Math.floor(n / 32) * 1.9) * 5) + Math.floor(hash(n * 2.3) * 5);
            out.push({ at, kind: 'bell', f: [220, 196, 247, 165, 147][st] * SCALE[step % SCALE.length] * (hash(n * 5.1) < 0.25 ? 2 : 1) });
        }
        // chatter: a phrase is ~1.5 s of syllables on one voice, its pitch jumping about like talk
        const ph = Math.floor(at / 1.5), voices = st === 3 ? 3 : 1;
        for (let v = 0; v < voices; v++) {
            const id = ph * 3.1 + v * 17.7;
            if (hash(id) > CHATTER[st] || hash(n * 0.91 + v * 3.3) > 0.62) continue;
            const base = 240 * Math.pow(2, hash(id + 1) * 2.2);
            out.push({
                at, kind: 'syll', f: base * Math.pow(2, (hash(n * 1.3 + v) - 0.5) * 0.9),
                f1: 400 + 2600 * hash(n * 0.77 + v), f2: 400 + 2600 * hash(n * 0.53 + v + 9),
                pan: hash(id + 2) * 2 - 1, len: 0.04 + 0.09 * hash(n * 3.7 + v)
            });
        }
    }
    return out;
}
// (the pulse's phase within its stage: the rate's integral from the stage's start, so it speeds up smoothly)
function pulsePhase(tt, st, u, rate) {
    return (tt - DMT_STAGES[st]) * (PULSE[st][0] + rate) / 2 + st * 0.5;
}

const DRONE = [[55, 1, 1.5, 2.012, 3.5], [49, 1, 1.75, 2.01, 2.75], [61.7, 1, 1.333, 2.008, 2.667], [41.2, 1, 1.4, 2.25, 3.52], [36.7, 1, 1.5, 2.005, 2.38]];

export class DmtSound {
    /** @param {AudioContext} ctx @param {AudioNode} dest where it's heard (past the game's muted bus) @param T DMT_TRIP */
    constructor(ctx, dest, T) {
        this.ctx = ctx;
        this.T = T;
        this.last = null;      // the trip time everything's scheduled up to
        const g = (v = 0) => { const n = ctx.createGain(); n.gain.value = v; return n; };
        this.master = g(0);
        const lim = ctx.createDynamicsCompressor();
        lim.threshold.value = -10; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.2;
        this.master.connect(lim);
        lim.connect(dest);
        this.lim = lim;
        // the room: a long generated tail and a ping-pong echo
        const verb = ctx.createConvolver();
        const len = Math.floor(ctx.sampleRate * 5), ir = ctx.createBuffer(2, len, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            const d = ir.getChannelData(c);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
        }
        verb.buffer = ir;
        this.wet = g(0.5);
        this.wet.connect(verb);
        verb.connect(this.master);
        const dl = ctx.createDelay(1), dr = ctx.createDelay(1), fb = g(0.55), pl = ctx.createStereoPanner(), pr = ctx.createStereoPanner();
        dl.delayTime.value = 0.31; dr.delayTime.value = 0.47; pl.pan.value = -0.8; pr.pan.value = 0.8;
        this.echo = g(0.4);
        this.echo.connect(dl); dl.connect(dr); dr.connect(fb); fb.connect(dl);
        dl.connect(pl); dr.connect(pr); pl.connect(this.master); pr.connect(this.master);
        this.oscs = [];
        const osc = (type, f, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); this.oscs.push(o); return o; };

        // the carrier wave
        this.carGain = g(0);
        const trem = g(1);
        this.carGain.connect(trem); trem.connect(this.master); trem.connect(this.wet);
        this.car = [osc('sine', 220, this.carGain), osc('sine', 221.5, this.carGain), osc('triangle', 330, this.carGain)];
        this.flutter = osc('sine', 5, g(0));
        const fd = g(0.5);
        this.flutter.disconnect(); this.flutter.connect(fd); fd.connect(trem.gain);
        // cellophane: sparse clicks, band-passed
        const cl = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), cd = cl.getChannelData(0);
        for (let i = 0; i < cd.length; i++) cd[i] = Math.random() < 0.006 ? Math.random() * 2 - 1 : 0;
        this.crackle = ctx.createBufferSource();
        this.crackle.buffer = cl; this.crackle.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = 5200; bp.Q.value = 0.9;
        this.crGain = g(0);
        this.crackle.connect(bp); bp.connect(this.crGain); this.crGain.connect(this.master);
        this.crackle.start();
        // the endless glide
        this.shGain = g(0);
        this.shGain.connect(this.master); this.shGain.connect(this.wet);
        this.shep = Array.from({ length: 7 }, () => { const a = g(0); a.connect(this.shGain); return { o: osc('sine', 100, a), a }; });
        // the drone
        this.drFilter = ctx.createBiquadFilter();
        this.drFilter.type = 'lowpass'; this.drFilter.Q.value = 9;
        this.drGain = g(0);
        this.drFilter.connect(this.drGain); this.drGain.connect(this.master); this.drGain.connect(this.wet);
        this.drone = [0, 1, 2, 3].map((i) => { const o = osc(i < 2 ? 'sawtooth' : 'square', 55, this.drFilter); o.detune.value = (i % 2 ? 9 : -9); return o; });
        // the ring left afterwards
        this.ringGain = g(0);
        this.ringGain.connect(this.master);
        osc('sine', 5870, this.ringGain); osc('sine', 5911, this.ringGain);
        // white noise for swells
        const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), nd = nb.getChannelData(0);
        for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
        this.noise = nb;
    }

    /** Every step while the dose lasts, with the trip's time. Left uncalled (a pause), it fades by itself. */
    update(t) {
        const ctx = this.ctx, T = this.T, now = ctx.currentTime;
        const r = (a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
        const set = (p, v, tc = 0.08) => p.setTargetAtTime(v, now, tc);
        const tt = t - T.BURST, inside = r(T.BURST, T.BURST + 2) * (1 - r(T.OUT - 4, T.OUT));
        // (silence scheduled half a second on and pushed back by every call: no updates, no sound)
        this.master.gain.cancelScheduledValues(now);
        set(this.master.gain, 0.45 * r(4, 9) * (1 - r(T.BACK + 4, T.BACK + 22)), 0.1);
        this.master.gain.setTargetAtTime(0, now + 0.6, 0.15);

        // coming up: the whine climbs and its flutter becomes a buzz
        const up = r(6, T.BURST), cut = 1 - r(T.BURST, T.BURST + 0.25);
        const f = 180 * Math.pow(2, 4.2 * up * up);
        this.car[0].frequency.setTargetAtTime(f, now, 0.05);
        this.car[1].frequency.setTargetAtTime(f * 1.006 + 2, now, 0.05);
        this.car[2].frequency.setTargetAtTime(f * 1.498, now, 0.05);
        set(this.flutter.frequency, 4 + 60 * up * up * up);
        set(this.carGain.gain, 0.3 * up * cut);
        set(this.crGain.gain, 0.9 * r(12, T.BURST) * cut + 0.12 * inside);
        set(this.crackle.playbackRate, 0.6 + 1.8 * up);

        // inside
        const { a, b, mix } = stageAt(Math.max(0, tt));
        const lerp = (x, y) => x + (y - x) * mix;
        // the glide: up through the flower and tunnel, hanging in the cathedral, up among the entities, down in the eye
        const dir = lerp([0.11, 0.2, 0.03, 0.14, -0.1][a], [0.11, 0.2, 0.03, 0.14, -0.1][b]);
        this.shPhase = ((this.shPhase ?? 0) + dir * Math.max(0, Math.min(0.1, t - (this.last ?? t))) + 1) % 1;
        for (let i = 0; i < this.shep.length; i++) {
            const oct = i + this.shPhase, s = this.shep[i];
            s.o.frequency.setTargetAtTime(27.5 * Math.pow(2, oct), now, 0.02);
            s.a.gain.setTargetAtTime(Math.exp(-Math.pow((oct - 3.6) / 1.5, 2)) * 0.16, now, 0.02);
        }
        set(this.shGain.gain, inside, 0.3);
        const sink = 1 - 0.75 * r(T.OUT - 14, T.OUT);       // it all sinks on the way out
        for (let i = 0; i < 4; i++) {
            this.drone[i].frequency.setTargetAtTime(lerp(DRONE[a][0] * DRONE[a][i + 1], DRONE[b][0] * DRONE[b][i + 1]) * sink, now, 0.8);
        }
        set(this.drFilter.frequency, (220 + 1500 * (0.5 + 0.5 * Math.sin(t * 0.37)) * (0.5 + 0.5 * Math.sin(t * 1.13 + 2))) * sink, 0.15);
        set(this.drGain.gain, 0.2 * inside, 0.4);
        set(this.ringGain.gain, 0.02 * r(T.OUT - 6, T.OUT) * (1 - r(T.BACK, T.BACK + 20)), 0.5);

        // one-shots, a quarter of a second ahead
        const ahead = t + 0.25;
        this.sched = Math.max(this.sched ?? t, t);
        if (this.sched > ahead + 1 || this.sched < t) this.sched = t;
        for (const e of dmtEvents(this.sched, ahead, T)) this._play(e, now + Math.max(0, e.at - t));
        this.sched = ahead;
        this.last = t;
    }

    _env(at, peak, attack, decay, to = [this.master]) {
        const a = this.ctx.createGain();
        a.gain.setValueAtTime(0.0001, at);
        a.gain.exponentialRampToValueAtTime(peak, at + attack);
        a.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
        for (const n of to) a.connect(n);
        return a;
    }
    _osc(type, f, at, len, to) {
        const o = this.ctx.createOscillator();
        o.type = type; o.frequency.setValueAtTime(f, at);
        o.connect(to); o.start(at); o.stop(at + len + 0.05);
        return o;
    }
    _noise(at, len, to) {
        const s = this.ctx.createBufferSource();
        s.buffer = this.noise; s.loop = true;
        s.connect(to); s.start(at); s.stop(at + len);
        return s;
    }
    _play(e, at) {
        const ctx = this.ctx;
        if (e.kind === 'syll') {
            const pan = ctx.createStereoPanner();
            pan.pan.value = e.pan;
            pan.connect(this.master); pan.connect(this.echo);
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass'; bp.Q.value = 7;
            bp.frequency.setValueAtTime(e.f1, at);
            bp.frequency.exponentialRampToValueAtTime(e.f2, at + e.len);
            bp.connect(this._env(at, 0.5, 0.006, e.len, [pan]));
            const o = this._osc('sawtooth', e.f, at, e.len, bp);
            o.frequency.exponentialRampToValueAtTime(e.f * (e.f2 > e.f1 ? 1.25 : 0.8), at + e.len);
        } else if (e.kind === 'bell') {
            const out = this._env(at, 0.11, 0.004, 2.2, [this.master, this.echo, this.wet]);
            const car = this._osc('sine', e.f, at, 2.3, out);
            const idx = this._env(at, e.f * 2.4, 0.002, 0.9, [car.frequency]);
            this._osc('sine', e.f * 2.76, at, 2.3, idx);
        } else if (e.kind === 'thump') {
            const o = this._osc('sine', e.soft ? 70 : 95, at, 0.3, this._env(at, e.soft ? 0.5 : 0.7, 0.008, 0.26));
            o.frequency.exponentialRampToValueAtTime(34, at + 0.2);
        } else if (e.kind === 'whoosh' || e.kind === 'swell') {
            const up = e.kind === 'swell', len = up ? 2.4 : 2;
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass'; bp.Q.value = 2.5;
            bp.frequency.setValueAtTime(up ? 200 : 6000, at);
            bp.frequency.exponentialRampToValueAtTime(up ? 9000 : 150, at + len);
            bp.connect(this._env(at, up ? 0.9 : 0.35, len * 0.8, len * 0.2, [this.master, this.wet]));
            this._noise(at, len + 0.1, bp);
        } else if (e.kind === 'burst') {
            {
                const z = this._osc('sawtooth', 7000, at, 0.9, this._env(at, 0.35, 0.005, 0.8, [this.master, this.echo, this.wet]));
                z.frequency.exponentialRampToValueAtTime(30, at + 0.8);
                const s = this._osc('sine', 120, at, 1.6, this._env(at, 0.9, 0.01, 1.5));
                s.frequency.exponentialRampToValueAtTime(28, at + 1.2);
            }
        }
    }

    stop() {
        for (const o of this.oscs) { try { o.stop(); } catch (e) { /* */ } }
        try { this.crackle.stop(); } catch (e) { /* */ }
        this.lim.disconnect();
    }
}
