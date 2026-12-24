/**
 * js/game/soundFx.js
 *
 * A master effects bus for the game's sound, so a state of mind can colour it all at once (being
 * very drunk: everything echoes and rings out in a big reverb).
 *
 * installSoundFx(ctx) puts the bus between the game's AudioContext and the speakers:
 *   - any Web Audio node connected to ctx.destination is connected to the bus instead
 *   - long-running <audio> elements (music, the radio, loops) join the bus when they play while an
 *     effect is on. Short one-shot clips (often a fresh clone per play) stay as they are: an
 *     element routed into Web Audio stays captured for good, and capturing every clone piled up
 *     nodes until the audio broke up.
 * The reverb and the echo are only wired in while they're turned up, so being sober costs nothing
 * (a convolver running all the time on everything made the audio crackle and drop out).
 *
 *   installSoundFx(ctx)                 once, right after the AudioContext is made
 *   setSoundFx({ reverb: 0..1, echo: 0..1, pulse: 0..1, pulseRate: Hz })
 *   captureMedia(el)                    route an element that was already playing through it too
 */

let bus = null;
// Long-running elements that have been played, so a tape stop can take the music with it. Watched from when this module
// loads: the bus is only installed with the game's AudioContext (the first car, power...), after the background music
// has long started, and a play() hook put in then never saw it.
const playing = new Set();
const watchedPlay = typeof window !== 'undefined' && window.HTMLMediaElement && window.HTMLMediaElement.prototype.play;

// The settings menu's volumes. An <audio>'s own `volume` stays what the game set; what the browser gets is that times the
// music level (elements marked `__music`) and, unless it plays through the bus (which has its own master), the master.
const levels = { master: 1, music: 1 };
const nativeVolume = watchedPlay ? Object.getOwnPropertyDescriptor(window.HTMLMediaElement.prototype, 'volume') : null;
function applyVolume(el) {
    if (!nativeVolume) return;
    const own = el.__volume === undefined ? nativeVolume.get.call(el) : el.__volume;
    el.__volume = own;
    nativeVolume.set.call(el, own * (el.__music ? levels.music : 1) * (el.__fxRouted ? 1 : levels.master));
}
if (nativeVolume) {
    Object.defineProperty(window.HTMLMediaElement.prototype, 'volume', {
        configurable: true, enumerable: true,
        get() { return this.__volume === undefined ? nativeVolume.get.call(this) : this.__volume; },
        set(v) {
            if (!(v >= 0 && v <= 1)) { nativeVolume.set.call(this, v); return; }   // (the browser's own error)
            this.__volume = Number(v);
            applyVolume(this);
        }
    });
}
/** Master and music volume, 0..1 (the settings menu); `music` elements are those given to markMusic. */
export function setVolumes({ master = levels.master, music = levels.music } = {}) {
    levels.master = master;
    levels.music = music;
    if (bus) bus.master.gain.setTargetAtTime(master, bus.ctx.currentTime, 0.02);
    for (const el of playing) applyVolume(el);
    for (const el of musicEls) applyVolume(el);
}
export const volumes = () => ({ ...levels });
const musicEls = new Set();
export function markMusic(...els) {
    for (const el of els) { el.__music = true; musicEls.add(el); applyVolume(el); }
}

if (watchedPlay) {
    window.HTMLMediaElement.prototype.play = function (...args) {
        applyVolume(this);
        if (!this.__fxRouted && longRunning(this)) playing.add(this);
        return watchedPlay.apply(this, args);
    };
}

/** A decaying stereo noise burst: the impulse response of a big, wet room. */
function hallImpulse(ctx, seconds = 2.2, decay = 2.8) {
    const n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
        const ch = buf.getChannelData(c);
        for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
    return buf;
}

/** Music-length elements that are worth routing through the bus. */
function longRunning(el) {
    if (el.loop) return true;
    if (Number.isFinite(el.duration) && el.duration > 20) return true;
    const src = el.currentSrc || el.src || '';
    return /music|radio|ambien|barmusic|Crowd/i.test(src);
}

export function installSoundFx(ctx) {
    if (bus || !ctx || typeof window === 'undefined') return bus;
    const dest = ctx.destination;
    const nativeConnect = AudioNode.prototype.connect;
    const master = ctx.createGain();      // the settings menu's master volume, last before the speakers
    master.gain.value = levels.master;
    nativeConnect.call(master, dest);
    const input = ctx.createGain();
    const dry = ctx.createGain();
    const verb = ctx.createConvolver();
    verb.buffer = hallImpulse(ctx);
    const verbGain = ctx.createGain();
    verbGain.gain.value = 0;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.34;
    const feedback = ctx.createGain();
    feedback.gain.value = 0;
    const echoTone = ctx.createBiquadFilter();
    echoTone.type = 'lowpass';
    echoTone.frequency.value = 2400;
    const echoGain = ctx.createGain();
    echoGain.gain.value = 0;
    // Pulsing (a DMT come-up's buzzing vibration): an LFO beating the dry level, off (depth 0) by default
    const pulse = ctx.createGain();
    const lfo = ctx.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = 4;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0;
    nativeConnect.call(lfo, lfoDepth);
    nativeConnect.call(lfoDepth, pulse.gain);
    lfo.start();
    nativeConnect.call(input, pulse);
    // Tape stop (tapeStop): beside the straight path, a delay line whose delay is automated so everything slows to a
    // halt and winds back up; only wired in while it runs
    const direct = ctx.createGain();
    const tape = ctx.createDelay(8);
    tape.delayTime.value = 0;
    const tapeGain = ctx.createGain();
    tapeGain.gain.value = 0;
    nativeConnect.call(pulse, direct);
    nativeConnect.call(direct, dry);
    nativeConnect.call(tape, tapeGain);
    nativeConnect.call(tapeGain, dry);
    // Master limiter: a busy scene (gunfight, crashes, traffic, music) sums past 0 dBFS and clipped / crackled.
    // The trim cancels the compressor's automatic make-up gain (~+1.7 dB at these settings), so quiet scenes are unchanged.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    const trim = ctx.createGain();
    trim.gain.value = 0.82;
    nativeConnect.call(limiter, trim);
    nativeConnect.call(trim, master);
    // Muffling (ears ringing after something deafening: earRing): a low-pass in front of the limiter, wide open normally
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 22000;
    muffle.Q.value = 0.5;
    const muffleGain = ctx.createGain();
    nativeConnect.call(muffle, muffleGain);
    nativeConnect.call(muffleGain, limiter);
    nativeConnect.call(dry, muffle);
    // The wet paths' insides are wired once; their inputs only while they're in use (see setSoundFx)
    nativeConnect.call(verb, verbGain);
    nativeConnect.call(verbGain, muffle);
    nativeConnect.call(delay, echoTone);
    nativeConnect.call(echoTone, feedback);
    nativeConnect.call(feedback, delay);
    nativeConnect.call(echoTone, echoGain);
    nativeConnect.call(echoGain, muffle);
    bus = { ctx, input, dry, verb, verbGain, delay, feedback, echoGain, pulse, lfo, lfoDepth, verbOn: false, echoOn: false, active: false, offAt: 0, nativeConnect, nativeSource: null,
        direct, tape, tapeGain, tapeUntil: 0, tapeTimer: null, tapeQuiet: [0, 0], limiter, muffle, muffleGain, dest, master, trim, captureAll: false, taps: 0 };

    // Everything bound for the speakers goes through the bus
    AudioNode.prototype.connect = function (target, ...rest) {
        if (target === dest && this !== master && this.context === ctx) return nativeConnect.call(this, input, ...rest);
        return nativeConnect.call(this, target, ...rest);
    };
    // Elements the game sources itself (bars.js) are already in the graph
    const nativeSource = ctx.createMediaElementSource.bind(ctx);
    bus.nativeSource = nativeSource;
    ctx.createMediaElementSource = (el) => { el.__fxRouted = true; applyVolume(el); return nativeSource(el); };
    const M = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
    if (M && M.play) {
        const nativePlay = M.play;
        M.play = function (...args) {
            // The world muted (broken through on DMT): nothing of the game's own plays, bar what's kept audible
            if (bus && bus.worldMuted && !this.__keepAudible) return Promise.resolve();
            // Only long-running sounds, only while an effect is on, only while the context runs
            // (an element routed into a suspended context would go silent)
            // (and while something's recording the game's sound, busTap: everything, so the recording has it all)
            if (!this.__fxRouted && bus && (bus.active || bus.captureAll) && bus.ctx.state === 'running' && (bus.captureAll || longRunning(this))) {
                this.__fxRouted = true;
                applyVolume(this);
                try { nativeConnect.call(nativeSource(this), input); } catch (e) { /* cross-origin or already sourced */ }
            }
            // While a tape stop has the sound halted, one-shot clips (outside the bus) wait it out too
            if (!this.__fxRouted && bus && bus.ctx.currentTime > bus.tapeQuiet[0] && bus.ctx.currentTime < bus.tapeQuiet[1]) return Promise.resolve();
            return nativePlay.apply(this, args);
        };
    }
    return bus;
}

/**
 * Cuts all of the game's sound (everything through the bus, and one-shot clips don't start) while
 * on; elements marked `__keepAudible` (a trip's soundtrack) aren't touched.
 */
export function muteWorld(on) {
    if (!bus) return;
    bus.worldMuted = !!on;
    bus.input.gain.setTargetAtTime(on ? 0 : 1, bus.ctx.currentTime, 0.25);
}

/**
 * Routes an element that is already playing (the background music started before an effect came
 * on) through the bus from now on. Elements the game sources itself are left alone.
 */
export function captureMedia(el) {
    if (!bus || !el || el.__fxRouted || bus.ctx.state !== 'running') return;
    el.__fxRouted = true;
    applyVolume(el);
    try { bus.nativeConnect.call(bus.nativeSource(el), bus.input); } catch (e) { /* cross-origin or already sourced */ }
}

/**
 * Frees a one-shot <audio> and its MediaElementSource: disconnected and its decoder let go. Without this every spoken line
 * stays in the audio graph for good (the element can't be collected while its source is connected), and a long police
 * chase or 911 call piled up dozens of them, stuttering the game.
 */
export function releaseAudio(el, src) {
    if (!el || el.__released) return;
    el.__released = true;
    try { el.pause(); } catch (e) { /* */ }
    try { if (src) src.disconnect(); } catch (e) { /* */ }
    try { el.removeAttribute('src'); el.load(); } catch (e) { /* */ }
}
/** releaseAudio once it's finished (ended or failed). */
export function releaseOnEnd(el, src) {
    const done = () => releaseAudio(el, src);
    el.addEventListener('ended', done, { once: true });
    el.addEventListener('error', done, { once: true });
}

/**
 * reverb / echo: 0 (none) .. 1 (everything swimming). pulse: 0 .. 1 how deep everything throbs,
 * pulseRate: how fast (Hz).
 */
export function setSoundFx({ reverb = 0, echo = 0, pulse = 0, pulseRate = 4 } = {}) {
    if (!bus) return;
    reverb = Math.max(0, Math.min(1, reverb));
    echo = Math.max(0, Math.min(1, echo));
    pulse = Math.max(0, Math.min(0.95, pulse));
    const t = bus.ctx.currentTime;
    bus.pulse.gain.setTargetAtTime(1 - pulse * 0.5, t, 0.2);
    bus.lfoDepth.gain.setTargetAtTime(pulse * 0.5, t, 0.2);
    bus.lfo.frequency.setTargetAtTime(Math.max(0.5, Math.min(30, pulseRate)), t, 0.3);
    // Wire a wet path in as it's turned up; take it out once it has faded right down
    if (reverb > 0.01 && !bus.verbOn) { bus.nativeConnect.call(bus.input, bus.verb); bus.verbOn = true; }
    if (echo > 0.01 && !bus.echoOn) { bus.nativeConnect.call(bus.input, bus.delay); bus.echoOn = true; }
    if (reverb <= 0.01 && bus.verbOn && bus.verbGain.gain.value < 0.005) { try { bus.input.disconnect(bus.verb); } catch (e) { /* not connected */ } bus.verbOn = false; }
    if (echo <= 0.01 && bus.echoOn && bus.echoGain.gain.value < 0.005) { try { bus.input.disconnect(bus.delay); } catch (e) { /* not connected */ } bus.echoOn = false; }
    bus.active = bus.verbOn || bus.echoOn || pulse > 0.01;
    bus.verbGain.gain.setTargetAtTime(reverb * 0.9, t, 0.4);
    bus.dry.gain.setTargetAtTime(1 - reverb * 0.25, t, 0.4);
    bus.echoGain.gain.setTargetAtTime(echo * 0.55, t, 0.4);
    bus.feedback.gain.setTargetAtTime(echo * 0.48, t, 0.4);
}

/**
 * A tape stop and restart on all of the game's sound: it slows to a halt over `stop` seconds, stays stopped for
 * `hold`, then winds back up to speed over `restart` (pitch and speed together, like a reel). Done by growing a
 * delay line's delay: while it grows at r s/s the sound plays at 1 - r speed. Once back up to speed the delayed copy
 * is crossfaded out for the straight one (the world has moved on by the delay meanwhile).
 */
export function tapeStop({ stop = 0.5, hold = 0.9, restart = 0.9 } = {}) {
    if (!bus || bus.ctx.state !== 'running') return;
    const { ctx, tape, tapeGain, direct } = bus;
    if (ctx.currentTime < bus.tapeUntil) return;   // one already running carries on (its curve can't be rescheduled mid-way)
    // the music already playing joins the bus so it stops with everything else
    for (const el of playing) if (!el.paused) captureMedia(el);
    for (const el of playing) if (el.__fxRouted || el.ended) playing.delete(el);
    const t0 = ctx.currentTime + 0.02, total = stop + hold + restart;
    bus.tapeQuiet = [t0 + stop, t0 + stop + hold];
    // delay(t) = the integral of the slow-down (1 - speed): speed falls linearly to 0, holds, rises linearly to 1
    const N = 256, curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
        const t = (i / (N - 1)) * total;
        let d;
        if (t <= stop) d = (t * t) / (2 * stop);
        else if (t <= stop + hold) d = stop / 2 + (t - stop);
        else { const u = t - stop - hold; d = stop / 2 + hold + u - (u * u) / (2 * restart); }
        curve[i] = d;
    }
    for (const p of [tape.delayTime, tapeGain.gain, direct.gain]) p.cancelScheduledValues(ctx.currentTime);
    tape.delayTime.setValueAtTime(0, ctx.currentTime);
    if (!bus.tapeOn) { bus.nativeConnect.call(bus.pulse, tape); bus.tapeOn = true; }
    tape.delayTime.setValueCurveAtTime(curve, t0, total);
    // straight over to the tape (identical while the delay is still 0); quiet while it's stopped (a halted reel
    // holds one sample: silence, but a click if it were left at full level)
    direct.gain.setValueAtTime(1, ctx.currentTime);
    direct.gain.linearRampToValueAtTime(0, t0);
    tapeGain.gain.setValueAtTime(0, ctx.currentTime);
    tapeGain.gain.linearRampToValueAtTime(1, t0);
    tapeGain.gain.setValueAtTime(1, t0 + stop * 0.6);
    tapeGain.gain.linearRampToValueAtTime(0, t0 + stop);
    tapeGain.gain.setValueAtTime(0, t0 + stop + hold);
    tapeGain.gain.linearRampToValueAtTime(1, t0 + stop + hold + restart * 0.35);
    // back up to speed: hand back to the straight path
    const end = t0 + total;
    tapeGain.gain.setValueAtTime(1, end);
    tapeGain.gain.linearRampToValueAtTime(0, end + 0.15);
    direct.gain.setValueAtTime(0, end);
    direct.gain.linearRampToValueAtTime(1, end + 0.15);
    bus.tapeUntil = end + 0.2;
    clearTimeout(bus.tapeTimer);
    bus.tapeTimer = setTimeout(() => {
        if (ctx.currentTime < bus.tapeUntil - 0.05) return;
        try { bus.pulse.disconnect(tape); } catch (e) { /* not connected */ }
        bus.tapeOn = false;
        tape.delayTime.cancelScheduledValues(ctx.currentTime);
        tape.delayTime.setValueAtTime(0, ctx.currentTime);
    }, (bus.tapeUntil - ctx.currentTime) * 1000 + 100);
}

/** The bus past the tape stop: a sound sent here plays while the tape is halted (null before the bus is installed). */
export function tapeBypass() {
    return bus ? bus.dry : null;
}

// One-shot voices per group: { end, stop }[] ordered oldest first
const voices = new Map();

/**
 * Counts a one-shot of `seconds` against `group`, which holds at most `max` at once: past that the oldest is cut
 * (`stop(t)` should fade it out and stop its sources). Keeps a firefight from piling up hundreds of live nodes.
 */
export function claimVoice(ctx, group, max, seconds, stop) {
    const t = ctx.currentTime;
    let list = voices.get(group);
    if (!list) voices.set(group, list = []);
    for (let i = list.length - 1; i >= 0; i--) if (list[i].end <= t) list.splice(i, 1);
    while (list.length >= max) { const old = list.shift(); try { old.stop && old.stop(t); } catch (e) { /* already stopped */ } }
    list.push({ end: t + seconds, stop });
}

// Decoded one-shot clips by url: { buf }
const clips = new Map();

/** Starts decoding `url` once (needs the bus); its AudioBuffer once ready, else null. */
export function loadClip(url) {
    if (!bus) return null;
    let c = clips.get(url);
    if (!c) {
        clips.set(url, c = { buf: null });
        fetch(encodeURI(url)).then((r) => r.arrayBuffer()).then((a) => bus.ctx.decodeAudioData(a)).then((b) => { c.buf = b; }).catch(() => {});
    }
    return c.buf;
}

/**
 * Plays a recorded one-shot from a decoded buffer through the bus (instead of cloning an <audio>, which spins up a
 * whole media decoder per play). At most `max` of `group` at once. False if it isn't decoded yet (the caller can
 * fall back to an <audio>) or the context isn't running.
 */
export function playClip(url, { volume = 1, rate = 1, group = url, max = 6 } = {}) {
    const buf = loadClip(url);
    if (!buf || bus.ctx.state !== 'running') return false;
    if (bus.worldMuted) return true;
    const ctx = bus.ctx, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = rate;
    g.gain.value = volume;
    src.connect(g);
    bus.nativeConnect.call(g, bus.input);
    src.start();
    claimVoice(ctx, group, max, buf.duration / Math.max(0.01, rate), (t) => { g.gain.setTargetAtTime(0, t, 0.01); src.stop(t + 0.06); });
    return true;
}

/**
 * Plays `url` bass boosted and distorted, straight to the speakers past the bus and its limiter (louder than anything
 * else in the game), while the rest of the game's sound is ducked under it. Returns { duration, stop } or null if it
 * isn't decoded yet (call loadClip ahead) / the context isn't running.
 */
export function playBlown(url, { gain = 1.6, duck = 0.3 } = {}) {
    const buf = loadClip(url);
    if (!buf || bus.ctx.state !== 'running' || bus.worldMuted) return null;
    const ctx = bus.ctx, t = ctx.currentTime, nc = bus.nativeConnect;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 110; shelf.gain.value = 14;
    const sub = ctx.createBiquadFilter(); sub.type = 'peaking'; sub.frequency.value = 55; sub.Q.value = 1.1; sub.gain.value = 7;
    const pre = ctx.createGain(); pre.gain.value = 2.6;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) { const x = i / (curve.length - 1) * 2 - 1; curve[i] = Math.tanh(x * 4.5) * 0.9 + Math.sign(x) * 0.1 * Math.min(1, Math.abs(x) * 3); }
    shaper.curve = curve;
    shaper.oversample = '4x';
    const out = ctx.createGain(); out.gain.value = gain;
    nc.call(src, shelf); nc.call(shelf, sub); nc.call(sub, pre); nc.call(pre, shaper); nc.call(shaper, out); nc.call(out, bus.master);
    src.start(t);
    // everything else ducks under it, and comes back as it ends
    bus.input.gain.cancelScheduledValues(t);
    bus.input.gain.setTargetAtTime(duck, t, 0.05);
    bus.input.gain.setTargetAtTime(1, t + buf.duration, 0.3);
    return { duration: buf.duration, stop: () => { try { src.stop(); } catch (e) { /* done */ } bus.input.gain.setTargetAtTime(1, ctx.currentTime, 0.3); } };
}

/**
 * Your ears after something deafening: the game's sound muffled (a low-pass and quieter) and a high ringing tone, both
 * easing off over `seconds`. Returns how muffled it is now (0..1) via earMuffle() for things outside the bus.
 */
let ring = null;
export function earRing(seconds = 60) {
    if (!bus) return;
    const ctx = bus.ctx, t = ctx.currentTime, nc = bus.nativeConnect;
    bus.muffle.frequency.cancelScheduledValues(t);
    bus.muffle.frequency.setValueAtTime(380, t);
    bus.muffle.frequency.setTargetAtTime(1400, t + 2, seconds * 0.25);
    bus.muffle.frequency.setTargetAtTime(22000, t + seconds * 0.7, seconds * 0.12);
    bus.muffleGain.gain.cancelScheduledValues(t);
    bus.muffleGain.gain.setValueAtTime(0.35, t);
    bus.muffleGain.gain.setTargetAtTime(1, t + 1, seconds * 0.3);
    // the ring: two close sines (it beats a little), straight to the speakers (it's in your head, not the world)
    if (ring) try { ring.stop(); } catch (e) { /* gone */ }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.4);
    g.gain.setTargetAtTime(0.0001, t + 1.5, seconds * 0.22);
    const oscs = [3950, 3957].map((f) => { const o = ctx.createOscillator(); o.frequency.value = f; nc.call(o, g); o.start(t); o.stop(t + seconds + 2); return o; });
    nc.call(g, bus.master);
    ring = { stop: () => oscs.forEach((o) => o.stop()), until: t + seconds, from: t, seconds };
}
/** 0 (fine) .. 1 (deafened): how muffled your hearing still is (for sound outside the bus, like <audio> elements). */
export function earMuffle() {
    if (!bus || !ring) return 0;
    const k = 1 - (bus.ctx.currentTime - ring.from) / ring.seconds;
    return Math.max(0, Math.min(1, k * 1.2));
}

/** For debugging: the bus's current levels (null before it's installed). */
/**
 * Everything the game sounds like, as a MediaStream (the bus's own output, after the limiter): for recording it (the phone's
 * Camera app videos). While any tap is open, every <audio> that plays, and every long one already playing, goes through
 * the bus too, so the recording has the music, the radio and the voices as well. Returns { stream, close() }, or null.
 */
/** The real speakers, past the bus (so not in busTap's recordings): the 911 call is heard, never filmed. */
export function speakers(ctx) {
    if (!bus || bus.ctx !== ctx) return ctx.destination;
    if (!bus.speakers) {
        bus.speakers = ctx.createGain();
        bus.nativeConnect.call(bus.speakers, bus.master);
    }
    return bus.speakers;
}
export function busTap() {
    if (!bus || typeof bus.ctx.createMediaStreamDestination !== 'function') return null;
    const node = bus.ctx.createMediaStreamDestination();
    // (taken off the bus's input, before the drug / drunk / tape-stop / ear-ringing effects: the recording hears the world
    // as it is; its own limiter, as the speakers' is after the effects)
    if (!bus.tapOut) {
        const lim = bus.ctx.createDynamicsCompressor();
        lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
        const trim = bus.ctx.createGain();
        trim.gain.value = 0.82;
        bus.nativeConnect.call(bus.input, lim);
        bus.nativeConnect.call(lim, trim);
        bus.tapOut = trim;
    }
    bus.nativeConnect.call(bus.tapOut, node);
    bus.taps++;
    bus.captureAll = true;
    for (const el of playing) if (!el.paused && !el.__fxRouted) captureMedia(el);
    let open = true;
    return {
        stream: node.stream,
        close() {
            if (!open) return;
            open = false;
            try { bus.tapOut.disconnect(node); } catch (e) { /* */ }
            bus.taps = Math.max(0, bus.taps - 1);
            bus.captureAll = bus.taps > 0;
        }
    };
}

export function soundFxState() {
    if (!bus) return null;
    let live = 0;
    for (const list of voices.values()) live += list.length;
    return { reverb: bus.verbGain.gain.value, dry: bus.dry.gain.value, echo: bus.echoGain.gain.value, feedback: bus.feedback.gain.value,
        verbOn: bus.verbOn, echoOn: bus.echoOn, ctx: bus.ctx.state, limiting: bus.limiter.reduction, voices: live,
        tape: bus.tapeOn ? { delay: bus.tape.delayTime.value, level: bus.tapeGain.gain.value, direct: bus.direct.gain.value } : null };
}
