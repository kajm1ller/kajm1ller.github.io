/**
 * js/game/horn.js
 *
 * Car horns, synthesized: two detuned tones a third or so apart (the twin trumpets under a car's bonnet), buzzy
 * through a soft clipper, shaped by a trumpet-like band-pass. Trucks, vans and police cruisers sound lower, small
 * cars higher.
 *
 *   const h = new Horn(ctx, dest, 'car'); h.press(); h.release()       a held horn (yours)
 *   honkOnce(ctx, dest, 'double', 'deep')                                a pattern, then it cleans itself up (theirs)
 */

/** Tone pairs (Hz) per kind of horn. */
export const HORN_TONES = Object.freeze({
    car: [415, 520],
    deep: [310, 392],
    high: [494, 622],
    sport: [440, 554]
});

/** Which horn a car has, from its engine voice (carModels.js engine.sound). */
export function hornKind(v) {
    const s = v && v.engineSpec ? v.engineSpec.sound : '';
    if (s === 'v8truck' || s === 'i4van' || s === 'v8cruiser') return 'deep';
    if (s === 'i3' || s === 'i4soft') return 'high';
    if (s === 'turbo6' || s === 'v8muscle') return 'sport';
    return 'car';
}

/** Press / release times (s) of each honk pattern. */
export const HONK_PATTERNS = Object.freeze({
    tap: [[0, 0.22]],
    double: [[0, 0.16], [0.28, 0.5]],
    long: [[0, 1.3]],
    angry: [[0, 0.14], [0.24, 0.38], [0.5, 1.6]]
});

let _curve = null;
function clipCurve() {
    if (_curve) return _curve;
    _curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) { const x = (i / 511) * 2 - 1; _curve[i] = Math.tanh(x * 2.4) / Math.tanh(2.4); }
    return _curve;
}

/** The oscillators and filters of one horn into `dest`; its `gain` starts silent. */
function hornVoice(ctx, dest, kind) {
    const [f1, f2] = HORN_TONES[kind] || HORN_TONES.car;
    const mix = ctx.createGain();
    mix.gain.value = 0.32;
    const oscs = [f1, f2].map((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = i ? 6 : -4;
        o.connect(mix);
        return o;
    });
    const clip = ctx.createWaveShaper();
    clip.curve = clipCurve();
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1500;
    band.Q.value = 0.7;
    const top = ctx.createBiquadFilter();
    top.type = 'lowpass';
    top.frequency.value = 3800;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    mix.connect(clip).connect(band).connect(top).connect(gain).connect(dest);
    return { oscs, gain };
}

/** A horn you hold down: press() / release(). */
export class Horn {
    constructor(ctx, dest, kind = 'car') {
        this.ctx = ctx;
        this.dest = dest;
        this.kind = null;
        this.voice = null;
        this.level = 0.16;
        this.down = false;
        this.setKind(kind);
    }

    setKind(kind) {
        if (kind === this.kind) return;
        this.kind = kind;
        if (this.voice) {
            const old = this.voice, t = this.ctx.currentTime;
            old.gain.gain.setTargetAtTime(0, t, 0.01);
            for (const o of old.oscs) o.stop(t + 0.1);
        }
        this.voice = hornVoice(this.ctx, this.dest, kind);
        for (const o of this.voice.oscs) o.start();
        if (this.down) this.press();
    }

    press() {
        const g = this.voice.gain.gain, t = this.ctx.currentTime;
        this.down = true;
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.linearRampToValueAtTime(this.level, t + 0.012);
    }

    release() {
        const g = this.voice.gain.gain, t = this.ctx.currentTime;
        this.down = false;
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.setTargetAtTime(0, t, 0.025);
    }
}

/** Plays a honk pattern ('tap' | 'double' | 'long' | 'angry') into `dest` once; returns its length in seconds. */
export function honkOnce(ctx, dest, pattern = 'tap', kind = 'car', level = 0.2) {
    const steps = HONK_PATTERNS[pattern] || HONK_PATTERNS.tap;
    const v = hornVoice(ctx, dest, kind);
    const t0 = ctx.currentTime + 0.02, g = v.gain.gain;
    for (const [a, b] of steps) {
        g.setValueAtTime(0, t0 + a);
        g.linearRampToValueAtTime(level, t0 + a + 0.012);
        g.setValueAtTime(level, t0 + b);
        g.linearRampToValueAtTime(0, t0 + b + 0.05);
    }
    const end = t0 + steps[steps.length - 1][1] + 0.1;
    for (const o of v.oscs) { o.start(t0); o.stop(end); }
    v.oscs[0].onended = () => { try { v.gain.disconnect(); } catch (e) { /* gone */ } };
    return end - t0;
}
