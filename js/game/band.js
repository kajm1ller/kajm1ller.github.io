/**
 * Kaj Simulator - the band behind the Stratocaster: every other part of an imported Songsterr song (drums, bass, vocals,
 * the other guitars, keys...), played along with the guitar sequence (same measures, repeats, signatures, tempo changes
 * and swing), out of the amp.
 *
 *  - `trackKind(track)`: 'drums' | 'bass' | 'vocals' | 'guitar' | 'keys' | null, from the track's instrument.
 *  - `partEvents(track, kind)`: the part as notes in time: flat [time s, note, length s, velocity, vowel] x n.
 *    Drums: the note is the drum's number (Songsterr's fret on a drum track: drumSamples.js DRUM_MAP). The rest: MIDI
 *    pitch from the track's own tuning. Vocals: the vowel sung (0 a, 1 e, 2 i, 3 o, 4 u) from the beat's syllable if the tab
 *    has one, else 'ooh' / 'aah' in turn.
 *  - `Band`: the sounds (a recorded drum kit, guitar.js's plucked string for the bass, guitars and keys, a formant voice)
 *    and a scheduler that follows the sequencer: GuitarRig.onSeqStart / onSeqStop. Each kind of part sounds from where its
 *    instrument is (`spots`; guitars and keys from the guitar's amp; the bass goes through the bass's own rig, `bassRig`:
 *    its pedals, amp and cabinet), and `onNote` tells bandCrew.js what's being played.
 * The parts are saved per song (localStorage, BAND_KEY + the song's name).
 */
import { measureOrder, validTs, swingOffset, pluckSamples, midiFreq } from './guitar.js';
import { DrumVoice, loadDrumSamples } from './drumSamples.js';
import { loadStringSamples, stringVoice } from './stringSamples.js';

export const BAND_KEY = 'kajsim.band.v1:';
/** A part's kind, from its name ('guitar 2' is a guitar). */
export const partKind = (part) => part.split(' ')[0];
const LEVELS = { drums: 0.85, bass: 0.9, vocals: 0.55, guitar: 0.5, keys: 0.45 };
const RIG_LEVEL = 0.22;      // (the amp is far louder than the other parts' buses: this sits it with the drums)

/** What a Songsterr track is, from its instrument (General MIDI program; 1024 is Songsterr's drum kit). */
export function trackKind(track) {
    if (!track || !Array.isArray(track.measures)) return null;
    const id = track.instrumentId, name = `${track.instrument || ''} ${track.name || ''}`;
    if (id === 1024 || track.percussion || /drum|percussion|kit/i.test(name)) return 'drums';
    if ((id >= 32 && id <= 39) || /bass/i.test(name)) return 'bass';
    if ([52, 53, 54, 85, 91].includes(id) || track.isVocalTrack || /voc|voice|vox|sing|lead vocal/i.test(name)) return 'vocals';
    if (id >= 24 && id <= 31) return 'guitar';
    return 'keys';      // (anything else with notes: played on the string, as something's better than a hole in the song)
}

/** How hard a beat's played, from its dynamic (0.85 when it has none). */
const beatVelocity = (b) => (typeof b.velocity === 'string' ? ({ ppp: 0.3, pp: 0.4, p: 0.55, mp: 0.7, mf: 0.85, f: 1, ff: 1.1, fff: 1.2 }[b.velocity] || 0.85) : 0.85);
/** A drum hit's velocity: its beat's, softer for a ghost note, harder for an accent. */
export const noteVelocity = (b, n) => beatVelocity(b) * (n.ghost ? 0.4 : n.accentuated ? 1.2 : 1);

/** A syllable's vowel (0 a, 1 e, 2 i, 3 o, 4 u), or -1. */
export function vowelOf(syl) {
    const m = String(syl || '').toLowerCase().match(/[aeiouy]/);
    return m ? { a: 0, e: 1, i: 2, y: 2, o: 3, u: 4 }[m[0]] : -1;
}

/**
 * The part in time (seconds from the start of the song): flat [t, note, dur, vel, vowel] per note. The timing is
 * the guitar sequence's: measures in measureOrder, each its signature's length (a short one padded), tempo changes
 * on their measure's first beat, swing counted from each bar's start.
 */
export function partEvents(track, kind, swing = 0) {
    const out = [];
    const order = measureOrder(track);
    const tempos = (track.automations && Array.isArray(track.automations.tempo) ? track.automations.tempo : []).filter((x) => x && x.bpm > 0);
    let bpm = tempos.length ? tempos[0].bpm : 120;
    const tempoAt = new Map();
    for (const x of tempos.slice(1)) if (!tempoAt.has(x.measure)) tempoAt.set(x.measure, x.bpm);
    const sigOf = [];
    track.measures.forEach((m, i) => { sigOf[i] = validTs(m.signature) ? m.signature : i ? sigOf[i - 1] : [4, 4]; });
    const strings = track.strings || (track.tuning && track.tuning.length) || 4;
    const tuning = Array.isArray(track.tuning) ? track.tuning : [43, 38, 33, 28];
    const swungSec = (pos, len, bpmNow) => (pos + swingOffset(pos, swing)) * 240 / bpmNow;
    let t0 = 0, sung = 0;
    for (const mi of order) {
        if (tempoAt.has(mi)) bpm = tempoAt.get(mi);
        const sig = sigOf[mi], L = sig[0] / sig[1];
        const voices = (track.measures[mi].voices || []).slice(0, kind === 'drums' ? 4 : 1);
        for (const v of voices) {
            let pos = 0;
            for (const b of v.beats || []) {
                const len = Array.isArray(b.duration) && b.duration[1] > 0 ? b.duration[0] / b.duration[1] : 0.25;
                if (b.graceNote) continue;
                if (!b.rest && pos < L + 1e-6) {
                    const t = t0 + swungSec(pos, len, bpm), dur = Math.max(0.05, swungSec(pos + len, 0, bpm) - swungSec(pos, 0, bpm));
                    for (const n of b.notes || []) {
                        if (n.rest || n.tie) continue;
                        if (kind === 'drums') out.push(t, n.fret, dur, noteVelocity(b, n), -1);
                        else {
                            const s = n.string;
                            if (!(s >= 0 && s < strings) || !(n.fret >= 0)) continue;
                            const midi = (tuning[s] ?? tuning[tuning.length - 1]) + n.fret;
                            let vowel = -1;
                            if (kind === 'vocals') { vowel = vowelOf(b.lyric || b.lyrics || n.lyric); if (vowel < 0) vowel = (sung++ % 2) ? 0 : 4; }
                            out.push(t, midi, dur * (n.staccato ? 0.5 : 1), beatVelocity(b), vowel);
                            if (kind === 'vocals') break;       // (one voice: the top note)
                        }
                    }
                }
                pos += len;
            }
        }
        t0 += L * 240 / bpm;
    }
    return { events: out, length: t0 };
}

// formants for the voice: [F1, F2, F3] Hz per vowel a, e, i, o, u
const FORMANTS = [[800, 1150, 2900], [400, 1700, 2600], [300, 2200, 3000], [450, 800, 2830], [325, 700, 2530]];

export class Band {
    /**
     * @param {object} o { rig (GuitarRig: its AudioContext, its sequencer's start / stop, where its amp is), bassRig (the bass's GuitarRig), storage }
     */
    constructor(o) {
        this.rig = o.rig;
        this.bassRig = o.bassRig || null;
        this.storage = o.storage !== undefined ? o.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
        this.parts = null;          // { drums: {events, length, id}, bass, vocals, guitar, 'guitar 2'... } for the song loaded
        this.on = {};               // a part switched off is false here
        this.song = null;
        this._timer = 0;
        this.spots = {};            // { drums, bass, vocals }: where those sound from, world { x, y, z } (else the guitar's amp)
        this.onNote = null;         // (kind, note, t, dur) as each drum or bass note is scheduled
        this.onStop = null;
        this._live = [];            // sources started or waiting: stopped when the sequence stops
        const prevStart = this.rig.onSeqStart, prevStop = this.rig.onSeqStop;
        this.rig.onSeqStart = (t) => { if (prevStart) prevStart(t); this.start(t); };
        this.rig.onSeqStop = () => { if (prevStop) prevStop(); this.stop(); };
    }

    // ---------------------------------------------------------------- parts per song
    _key(name) { return BAND_KEY + name; }
    /** The parts of `tracks` (parsed Songsterr parts) for song `name`, but the one the sequence plays (`playing`, its partId): kept and saved. Returns what was found. */
    importParts(name, tracks, swing = 0, playing = null) {
        const parts = {}, count = {};
        for (const tr of tracks) {
            const kind = trackKind(tr);
            if (!kind || tr.partId === playing) continue;
            const p = partEvents(tr, kind, swing);
            if (!p.events.length) continue;
            count[kind] = (count[kind] || 0) + 1;
            p.id = tr.instrumentId;
            parts[count[kind] > 1 ? kind + ' ' + count[kind] : kind] = p;
        }
        this.parts = Object.keys(parts).length ? parts : null;
        this.song = name;
        try {
            if (this.storage) {
                if (this.parts) this.storage.setItem(this._key(name), JSON.stringify(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, { e: v.events.map((x) => Math.round(x * 1000) / 1000), l: v.length, i: v.id }]))));
                else this.storage.removeItem(this._key(name));
            }
            this.unsaved = false;
        } catch (e) { this.unsaved = true; /* full: kept for now, not saved */ }
        return Object.keys(parts);
    }
    /** The saved parts for song `name` (or none). */
    load(name) {
        this.song = name;
        this.parts = null;
        try {
            const raw = this.storage && this.storage.getItem(this._key(name));
            if (raw) this.parts = Object.fromEntries(Object.entries(JSON.parse(raw)).map(([k, v]) => [k, { events: v.e, length: v.l, id: v.i }]));
        } catch (e) { this.parts = null; }
        return this.parts ? Object.keys(this.parts) : [];
    }
    forget(name) { try { if (this.storage) this.storage.removeItem(this._key(name)); } catch (e) { /* */ } if (this.song === name) this.parts = null; }

    // ---------------------------------------------------------------- the sound
    _ensure() {
        const ctx = this.rig.ctx;
        if (!ctx) return null;
        if (this.bassRig) this.bassRig._ctx();
        if (this.ctx === ctx) return ctx;
        this.ctx = ctx;
        loadDrumSamples();
        loadStringSamples('guitar');
        loadStringSamples('bass');
        this.bufs = new Map();
        this.outs = {};
        return ctx;
    }

    /** Where a kind of part comes out: its own compressor and panner, at its instrument (guitars and keys share the amp's). */
    _out(kind) {
        const spot = kind === 'drums' || kind === 'bass' || kind === 'vocals' ? kind : 'amp';
        if (this.outs[spot]) return this.outs[spot].bus;
        const ctx = this.ctx, bus = ctx.createGain(), comp = ctx.createDynamicsCompressor(), panner = ctx.createPanner();
        bus.gain.value = 0.9;
        comp.threshold.value = -12; comp.ratio.value = 4;
        panner.panningModel = spot === 'drums' ? 'equalpower' : 'HRTF';     // (HRTF would fold the kit's stereo down to one point)
        panner.distanceModel = 'inverse';
        panner.refDistance = 1.5;
        panner.rolloffFactor = 1.2;
        bus.connect(comp).connect(panner).connect(ctx.destination);
        this.outs[spot] = { bus, panner };
        this._place();
        return bus;
    }

    /** The node a part plays into: its level, and for the strings their tone (a driven guitar through one drive, so chords grind together). */
    _chain(part) {
        if (this.chains[part]) return this.chains[part];
        const ctx = this.ctx, kind = partKind(part), id = this.parts[part].id, out = ctx.createGain();
        if (kind === 'bass' && this.bassRig) {       // (played into its own rig, as its strings would be)
            out.gain.value = RIG_LEVEL;
            out.connect(this.bassRig.input);
            return (this.chains[part] = out);
        }
        out.gain.value = LEVELS[kind];
        out.connect(this._out(kind));
        let inp = out;
        const filter = (type, f) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = 0.7; return b; };
        if (kind === 'keys') { inp = filter('lowpass', 2400); inp.connect(out); }
        else if (kind === 'guitar' && (id === 29 || id === 30)) {
            const drive = ctx.createWaveShaper(), curve = new Float32Array(1024), k = id === 30 ? 14 : 6;
            for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 511.5 - 1) * k) * 0.45;
            drive.curve = curve;
            inp = filter('highpass', 110);
            inp.connect(drive).connect(filter('lowpass', 3600)).connect(out);
        }
        return (this.chains[part] = inp);
    }

    /** The plucked string's sound at a pitch, for a kind of part (made once). */
    _string(kind, midi) {
        if (kind === 'bass' && this.bassRig) return this.bassRig._buffer(midi);
        const key = kind + midi;
        let b = this.bufs.get(key);
        if (!b) {
            const ctx = this.ctx, bass = kind === 'bass';
            const d = pluckSamples(midiFreq(midi), ctx.sampleRate, bass ? 3 : 2, bass ? { bright: 0.35, pos: 0.18, pickup: [0.12], sustain: 5, displacement: true } : { bright: 0.6, pos: 0.13, pickup: [0.1], sustain: 3, displacement: true });
            b = ctx.createBuffer(1, d.length, ctx.sampleRate);
            b.copyToChannel(d, 0);
            this.bufs.set(key, b);
        }
        return b;
    }

    /** Makes the song's string sounds a few at a time, so the first time each pitch is played doesn't hitch. */
    _prepare() {
        const todo = [];
        for (const [part, p] of Object.entries(this.parts)) {
            const kind = partKind(part);
            if (kind === 'drums' || kind === 'vocals') continue;
            for (const m of new Set(p.events.filter((_, i) => i % 5 === 1))) if (!this.bufs.has(kind + m)) todo.push([kind, m]);
        }
        const next = () => { const x = todo.shift(); if (!x) return; this._string(x[0], x[1]); setTimeout(next, 4); };
        next();
    }

    /** Each part on or off. */
    setOn(part, on) { this.on[part] = !!on; }

    _place() {
        for (const [spot, o] of Object.entries(this.outs || {})) {
            const a = this.spots[spot] || this.rig.ampPos, p = o.panner;
            if (!a) continue;
            if (p.positionX) { p.positionX.value = a.x; p.positionY.value = a.y + 0.4; p.positionZ.value = a.z; } else p.setPosition(a.x, a.y + 0.4, a.z);
        }
    }

    _drum(part, gm, t, vel) {
        if (!this.voices[part]) this.voices[part] = new DrumVoice(this._chain(part));
        const s = this.voices[part].hit(gm, vel, t);
        if (s) this._live.push(s);
    }

    _pluck(part, midi, t, dur, vel) {
        const ctx = this.ctx, s = ctx.createBufferSource(), g = ctx.createGain(), kind = partKind(part);
        // guitars and the bass are the recorded strings once they're in (keys stay on the plucked string)
        const v = kind === 'guitar' || kind === 'bass' ? stringVoice(kind, midi, vel) : null;
        if (v) { s.buffer = v.buf; s.playbackRate.value = v.rate; } else s.buffer = this._string(kind, midi);
        g.gain.setValueAtTime(vel * 0.9 * (v ? v.gain : 1), t);
        g.gain.setTargetAtTime(0, t + Math.max(0.06, dur * 0.95), 0.03);
        s.connect(g).connect(this._chain(part));
        s.start(t, v ? v.at : 0);
        s.stop(t + dur + 0.3);
        this._live.push(s);
    }

    /** A sung note: a buzzy source (sawtooth + breath) through three formant band-passes, a little vibrato. */
    _voice(part, midi, t, dur, vel, vowel) {
        const ctx = this.ctx, f = midiFreq(midi), F = FORMANTS[vowel >= 0 ? vowel : 0];
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f * 0.97, t);
        osc.frequency.exponentialRampToValueAtTime(f, t + 0.05);           // (scooping up into the note)
        const vib = ctx.createOscillator(), vd = ctx.createGain();
        vib.frequency.value = 5.4;
        vd.gain.setValueAtTime(0, t);
        vd.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(dur, 0.35));
        vib.connect(vd).connect(osc.frequency);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(vel * 0.5, t + 0.04);
        env.gain.setValueAtTime(vel * 0.5, t + Math.max(0.05, dur - 0.06));
        env.gain.linearRampToValueAtTime(0, t + dur + 0.04);
        const mix = ctx.createGain();
        mix.gain.value = 1;
        for (let i = 0; i < 3; i++) {
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = F[i];
            bp.Q.value = 9;
            const g = ctx.createGain();
            g.gain.value = [1, 0.55, 0.3][i] * 3;
            osc.connect(bp).connect(g).connect(mix);
        }
        mix.connect(env).connect(this._chain(part));
        osc.start(t); vib.start(t);
        osc.stop(t + dur + 0.1); vib.stop(t + dur + 0.1);
        this._live.push(osc, vib);
    }

    // ---------------------------------------------------------------- following the sequence
    /** The sequence (re)starts at audio time t0: play the parts from their beginning, scheduled a little ahead. */
    start(t0) {
        if (!this.parts || !this._ensure()) return;
        loadDrumSamples();      // (in already, or try again if it failed)
        this._place();
        this.chains = {};       // (the parts differ from song to song)
        this.voices = {};
        this._prepare();
        this.t0 = t0;
        this.idx = Object.fromEntries(Object.keys(this.parts).map((k) => [k, 0]));
        clearInterval(this._timer);
        this._timer = setInterval(() => this._schedule(), 30);
        this._schedule();
    }
    stop() {
        clearInterval(this._timer);
        this._timer = 0;
        const now = this.ctx ? this.ctx.currentTime : 0;
        for (const s of this._live) { try { s.stop(now + 0.02); } catch (e) { /* already done */ } }
        this._live.length = 0;
        if (this.onStop) this.onStop();
    }
    _schedule() {
        const ctx = this.ctx;
        if (!ctx || !this.parts) return;
        const until = ctx.currentTime + 0.25;
        for (const [k, p] of Object.entries(this.parts)) {
            const E = p.events;
            let i = this.idx[k];
            while (i < E.length && this.t0 + E[i] < until) {
                const t = this.t0 + E[i];
                if (this.on[k] !== false && t > ctx.currentTime - 0.02) {
                    const kind = partKind(k), at = Math.max(t, ctx.currentTime);
                    if (kind === 'drums') this._drum(k, E[i + 1], at, E[i + 3]);
                    else if (kind === 'vocals') this._voice(k, E[i + 1], at, E[i + 2], E[i + 3], E[i + 4]);
                    else this._pluck(k, E[i + 1], at, E[i + 2], E[i + 3]);
                    if (this.onNote && k === kind && (kind === 'drums' || kind === 'bass')) this.onNote(kind, E[i + 1], at, E[i + 2]);
                }
                i += 5;
            }
            this.idx[k] = i;
        }
        // forget sources long finished
        if (this._live.length > 400) this._live.splice(0, this._live.length - 200);
    }
}
