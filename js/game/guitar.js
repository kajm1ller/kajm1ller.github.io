/**
 * Kaj Simulator - the Stratocaster in Kaj's room and its amp: the sound and the music (no three.js, no DOM).
 *
 *  - Strings are recordings of a real guitar / bass straight off the pickup (stringSamples.js); until those are in,
 *    waveguide plucks heard through the selected pickups (`pluckSamples`), one cached AudioBuffer per pitch.
 *  - The guitar: per-string tuning (any note, each string on its own, or a preset), the Strat's 5-way pickup
 *    selector, volume and tone knobs. Unplugged it's the thin, quiet sound of an electric played dry.
 *  - The amp (`AMP_DEFAULTS`): power, channel (clean / crunch / lead / metal: `CHANNELS`), gain, bass, mid, treble,
 *    presence, reverb, master, the cabinet (`CABS`) and where the mic sits. Its sound comes from the amp's spot
 *    (a PannerNode the game moves), so it fades as you walk away.
 *  - The pedal board (`PEDALS`) between the guitar and the amp: compressor, auto-wah, overdrive, fuzz, phaser, flanger,
 *    chorus, tremolo, delay and a looper (the looper and auto-wah in pedalWorklet.js, an AudioWorklet).
 *  - The sequencer: any number of steps (a note, a chord or a rest each), played back at `bpm` in `div` notes,
 *    looped or once (scheduled ahead on the audio clock, so it keeps time).
 * Everything you set is saved in localStorage (`SAVE_KEY`).
 */
import { registerItem } from './items.js';
import { loadStringSamples, stringVoice } from './stringSamples.js';

export const STRAT_ID = 'stratocaster';
registerItem({ id: STRAT_ID, name: 'Fender Stratocaster', kind: 'tool', type: 'guitar', droppable: false, damage: 0, fireRate: 300, range: 0, spread: 0, projectileSpeed: 0, sound: null });

export const STRINGS = 6;
export const FRETS = 22;
export const SAVE_KEY = 'kajsim.guitar.v1';
/** MIDI note per string, low E first. */
export const STANDARD = Object.freeze([40, 45, 50, 55, 59, 64]);
export const TUNING_PRESETS = Object.freeze({
    'Standard (EADGBE)': STANDARD,
    'Eb Standard': [39, 44, 49, 54, 58, 63],
    'D Standard': [38, 43, 48, 53, 57, 62],
    'Drop D': [38, 45, 50, 55, 59, 64],
    'Drop C#': [37, 44, 49, 54, 58, 63],
    'Drop C': [36, 43, 48, 53, 57, 62],
    'DADGAD': [38, 45, 50, 55, 57, 62],
    'Open G': [38, 43, 50, 55, 59, 62],
    'Open D': [38, 45, 50, 54, 57, 62],
    'Open E': [40, 47, 52, 56, 59, 64],
    'Open C': [36, 43, 48, 55, 60, 64],
    'Half step up': [41, 46, 51, 56, 60, 65]
});
/** How far each string may be tuned from standard (semitones). */
export const TUNE_RANGE = [-7, 5];
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (midi) => NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
export const midiFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
/** Seconds per step at `bpm` (quarter-note beats) for `div` notes per whole note (4 quarters, 8 eighths, 12 triplets...). */
export const stepSeconds = (bpm, div) => (60 / bpm) * (4 / div);
export const BPM_RANGE = [20, 300];
/** String bends, in semitones, named as guitarists do (½ a half step, Full a whole step); a note is [string, fret, bend?]; only fretted notes bend. */
export const BENDS = [[0.5, '¼'], [1, '½'], [2, 'Full'], [3, '1½']];
/** How far a held bend (F in the game) pushes: a whole step. */
export const HOLD_BEND = 2;
const validBend = (b) => BENDS.some((x) => x[0] === b);
/** How long a bend takes to come up in a step of `sec` seconds. */
export const bendTime = (sec) => Math.max(0.06, Math.min(0.3, sec * 0.5));
export const DIVS = [[1, 'Whole'], [2, 'Half'], [4, 'Quarter'], [8, 'Eighth'], [12, 'Triplet'], [16, 'Sixteenth'], [32, 'Thirty-second']];

/** Chords to drop into the sequence: shapes low E to high E (x: not played), in standard tuning. */
export const CHORDS = {
    C: 'x32010', Cm: 'x35543', C7: 'x32310', Cmaj7: 'x32000', Cadd9: 'x32033',
    D: 'xx0232', Dm: 'xx0231', D7: 'xx0212', Dmaj7: 'xx0222', Dsus2: 'xx0230', Dsus4: 'xx0233',
    E: '022100', Em: '022000', E7: '020100', Em7: '022030', Esus4: '022200',
    F: '133211', Fm: '133111', Fmaj7: 'xx3210', F7: '131211',
    G: '320003', Gm: '355333', G7: '320001', Gmaj7: '320002',
    A: 'x02220', Am: 'x02210', A7: 'x02020', Am7: 'x02010', Amaj7: 'x02120', Asus2: 'x02200', Asus4: 'x02230',
    B: 'x24442', Bm: 'x24432', B7: 'x21202', Bm7: 'x20202',
    'C#m': 'x46654', 'F#m': '244222', 'G#m': '466444', Bb: 'x13331',
    E5: '022xxx', F5: '133xxx', G5: '355xxx', A5: 'x022xx', B5: 'x244xx', C5: 'x355xx', D5: 'xx023x'
};
/** A chord shape as [string, fret] notes. */
export const chordNotes = (shape) => [...shape].map((c, s) => [s, c === 'x' ? -1 : parseInt(c, 10)]).filter(([, fr]) => fr >= 0);

/**
 * Strat 5-way positions. `at`: where each coil sits along the string (fraction of the scale from the bridge); a coil
 * hears the string's harmonics through a comb set by that spot, which is most of what tells the pickups apart (and the
 * "quack" of the in-between positions, two coils summed). `lp` / `q`: the coil's resonance with the cable.
 */
// The recorded guitar (stringSamples.js) is its bridge pickup; the other positions are EQ'd from it: `body` low
// shelf dB at 300 Hz (further up the string hears more fundamental), `bite` dB at 2.4 kHz, `quack` dB at 1 kHz (two
// coils out of phase in the top end: the in-between positions' scooped, glassy sound).
export const PICKUPS = [
    { name: 'Bridge', at: [0.065], lp: 4600, q: 2.4, level: 1.25, body: 0, bite: 0, quack: 0 },
    { name: 'Bridge + Middle', at: [0.065, 0.16], lp: 5200, q: 1.6, level: 1.15, body: 1.5, bite: -1, quack: -4 },
    { name: 'Middle', at: [0.16], lp: 4200, q: 2.2, level: 1, body: 3, bite: -3, quack: 0 },
    { name: 'Middle + Neck', at: [0.16, 0.25], lp: 4800, q: 1.5, level: 1, body: 4.5, bite: -4, quack: -4 },
    { name: 'Neck', at: [0.25], lp: 3600, q: 2, level: 0.95, body: 6, bite: -7, quack: 0 }
];
/**
 * Channels. `gain`: the preamp's drive range (split over two tube stages), `bias`: how lopsided the stages clip
 * (even harmonics), `bright`: treble lift (dB) into the first stage, `tight`: low cut before it (Hz), `post`: level after.
 */
export const CHANNELS = {
    clean: { name: 'Clean', gain: [1.2, 5], bias: 0.05, bright: 3, tight: 70, post: 2.2 },
    crunch: { name: 'Crunch', gain: [5, 45], bias: 0.25, bright: 4, tight: 90, post: 0.65 },
    lead: { name: 'Lead', gain: [25, 180], bias: 0.18, bright: 3, tight: 110, post: 0.25 },
    metal: { name: 'Metal', gain: [80, 600], bias: 0.08, bright: 2, tight: 160, post: 0.16 }
};
/** Cabinets: speaker low end (hp), cone resonances [Hz, dB, Q] and where the speaker falls off a cliff (lp). null = straight into the desk. */
export const CABS = {
    '1x12 Open Back': { hp: 85, lp: 5000, res: [[110, 4, 1.3], [1800, 2, 1], [3000, 4, 2.5]] },
    '2x12 Open Back': { hp: 75, lp: 5200, res: [[100, 4, 1.4], [1300, 2, 1], [2700, 4, 2]] },
    '4x12 Closed Back': { hp: 65, lp: 4500, res: [[95, 6, 1.6], [450, -3, 1.2], [2200, 4, 1.4], [3500, 3, 3]] },
    '1x15 Bass-ish': { hp: 45, lp: 3000, res: [[70, 5, 1.2], [500, 2, 1]] },
    'Direct (no cab)': null
};
/** Mics: how much of the speaker's top end they catch (the cab's lp is scaled by it). */
export const MICS = { 'On axis': 1.1, 'Off axis': 0.72, 'Room': 0.6 };
export const AMP_DEFAULTS = Object.freeze({ on: true, channel: 'clean', gain: 0.35, bass: 0.5, mid: 0.5, treble: 0.55, presence: 0.5, reverb: 0.25, master: 0.55, cab: '2x12 Open Back', mic: 'On axis' });
/**
 * The instruments a GuitarRig can be: strings low to high, tunings, pickups, where it's saved, how its strings are
 * plucked (`displacement` keeps a bass's fundamental), the amp's starting settings and a low cut of its own (`tight`).
 */
export const GUITAR = Object.freeze({ id: STRAT_ID, name: 'Fender Stratocaster', strings: STRINGS, standard: STANDARD, presets: TUNING_PRESETS, pickups: PICKUPS, chords: true,
    saveKey: SAVE_KEY, songsKey: 'kajsim.guitar.songs.v1', samples: 'guitar', pluck: { bright: 0.62, pos: 0.13 }, amp: null, tight: 0 });
export const BASS_ID = 'pbass';
registerItem({ id: BASS_ID, name: 'Fender Precision Bass', kind: 'tool', type: 'guitar', droppable: false, damage: 0, fireRate: 300, range: 0, spread: 0, projectileSpeed: 0, sound: null });
const BASS_STD = Object.freeze([28, 33, 38, 43]);
export const BASS = Object.freeze({ id: BASS_ID, name: 'Fender Precision Bass', strings: 4, standard: BASS_STD, chords: false,
    presets: Object.freeze({ 'Standard (EADG)': BASS_STD, 'Eb Standard': [27, 32, 37, 42], 'Drop D': [26, 33, 38, 43], 'D Standard': [26, 31, 36, 41] }),
    pickups: [{ name: 'Split coil', at: [0.2], lp: 2800, q: 1.1, level: 1.2, body: 1.5, bite: 0, quack: 0 }],
    saveKey: 'kajsim.bass.v1', songsKey: 'kajsim.bass.songs.v1', samples: 'bass', pluck: { bright: 0.35, pos: 0.18, sustain: 8, displacement: true },
    amp: { cab: '1x15 Bass-ish', gain: 0.25, bass: 0.6, mid: 0.5, treble: 0.45, presence: 0.35, reverb: 0.05, master: 0.42 }, tight: 28 });
export const AMP_PRESETS = {
    'Sparkle Clean': { channel: 'clean', gain: 0.3, bass: 0.45, mid: 0.45, treble: 0.65, presence: 0.6, reverb: 0.35, cab: '2x12 Open Back', mic: 'On axis' },
    'Blues': { channel: 'crunch', gain: 0.3, bass: 0.5, mid: 0.65, treble: 0.5, presence: 0.45, reverb: 0.3, cab: '1x12 Open Back', mic: 'Off axis' },
    'Classic Rock': { channel: 'crunch', gain: 0.75, bass: 0.55, mid: 0.6, treble: 0.6, presence: 0.55, reverb: 0.15, cab: '4x12 Closed Back', mic: 'On axis' },
    'Lead': { channel: 'lead', gain: 0.6, bass: 0.5, mid: 0.7, treble: 0.55, presence: 0.5, reverb: 0.3, cab: '4x12 Closed Back', mic: 'On axis' },
    'Metal': { channel: 'metal', gain: 0.7, bass: 0.65, mid: 0.25, treble: 0.65, presence: 0.6, reverb: 0.1, cab: '4x12 Closed Back', mic: 'On axis' }
};

/**
 * One plucked string as a magnetic pickup hears it: a waveguide loop (allpass fractional delay, so it's in tune up
 * the neck; a loss filter, so the top dies first) started from the string's shape under the pick, read through the
 * pickups' combs and differentiated (a coil hears the string's speed). Two loops a hair apart in pitch and decay
 * (the string's two planes of motion) make it bloom and shimmer rather than sit dead still.
 * @param {object} o { bright 0..1 (pick hardness), pos (where it's picked, fraction from the bridge), pickup ([coil positions]), sustain (s), rand }
 * @returns {Float32Array} mono samples, RMS ~0.25 over the attack, peak <= 1
 */
export function pluckSamples(freq, sampleRate, seconds, o = {}) {
    const bright = o.bright ?? 0.6, pos = o.pos ?? 0.13, rand = o.rand || Math.random, coils = o.pickup || [0.16];
    const len = Math.max(64, Math.floor(sampleRate * seconds)), P = sampleRate / freq;
    const t60 = (o.sustain ?? 7) * Math.max(0.2, 1 - Math.log2(freq / 82) * 0.2);
    const y = new Float32Array(len);
    const loop = (P, t60, amp) => {
        const S = 0.5 - 0.22 * bright;                       // loss filter: weight on the older sample (0.5 = darkest)
        const n = Math.max(2, Math.floor(P - S - 0.2)), d = P - S - n, c = (1 - d) / (1 + d);
        const g = Math.pow(10, -3 / (t60 * sampleRate / P));
        // the string's shape when the pick lets go: a triangle peaking at the pick, its corner rounded by a soft pick
        const ring = new Float32Array(n), k = Math.max(1, Math.round(n * pos));
        for (let i = 0; i < n; i++) ring[i] = i < k ? i / k : (n - i) / (n - k);
        const sm = 0.9 - 0.75 * bright;
        for (let pass = 0; pass < 2; pass++) { let z = 0; for (let i = 0; i < n; i++) { const j = pass ? n - 1 - i : i; z += (1 - sm) * (ring[j] - z); ring[j] = z; } }
        let lpn = 0, mean = 0;
        for (let i = 0; i < n; i++) { lpn += 0.5 * (rand() * 2 - 1 - lpn); ring[i] += lpn * 0.06; mean += ring[i] / n; }
        for (let i = 0; i < n; i++) ring[i] -= mean;
        let idx = 0, x1 = 0, a1 = 0, prev = 0;
        for (let t = 0; t < len; t++) {
            const x = ring[idx];
            const ap = c * x + x1 - c * a1; x1 = x; a1 = ap;
            ring[idx] = g * ((1 - S) * ap + S * prev); prev = ap;
            y[t] += x * amp;
            if (++idx === n) idx = 0;
        }
    };
    loop(P, t60, 1);
    loop(P * 1.0007, t60 * 0.75, 0.45);
    // pickups: each coil hears y(t) - y(t - 2 * at * period); then d/dt
    const out = new Float32Array(len);
    let last = 0;
    for (let t = 0; t < len; t++) {
        let v = 0;
        for (const at of coils) { const L = 2 * at * P, i = Math.floor(L), f = L - i; v += y[t] - (t - i - 1 >= 0 ? (1 - f) * y[t - i] + f * y[t - i - 1] : 0); }
        v /= coils.length;
        out[t] = o.displacement ? v : v - last; last = v;   // (displacement: the fundamental kept, for a bass)
    }
    let e = 0; const m = Math.min(len, Math.floor(sampleRate * 0.1));
    for (let t = 0; t < m; t++) e += out[t] * out[t];
    let kk = 0.25 / Math.sqrt(e / m + 1e-12), peak = 0;
    for (let t = 0; t < len; t++) peak = Math.max(peak, Math.abs(out[t]));
    kk = Math.min(kk, 1 / (peak + 1e-12));
    const fade = Math.floor(sampleRate * 0.3);
    for (let t = 0; t < len; t++) out[t] *= kk * (t > len - fade ? (len - t) / fade : 1);
    return out;
}

/**
 * A tube stage's transfer curve for a WaveShaperNode: tanh driven by `k`, shifted by `bias` (one half clips sooner:
 * even harmonics), recentred and scaled to fill -1..1. The drive is inside the curve, so nothing hard-clips at its ends.
 */
export function tubeCurve(k, bias = 0, n = 4096) {
    const c = new Float32Array(n), tb = Math.tanh(bias);
    let m = 1e-9;
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x + bias) - tb; m = Math.max(m, Math.abs(c[i])); }
    for (let i = 0; i < n; i++) c[i] /= m;
    return c;
}

/**
 * Notation. A note is [string, fret, bend?, fx?]: fx (all optional) is
 *   sl    slide: 'to' (shift to the next note on the string, which is picked), 'legato' (to it, not picked again),
 *         'inBelow' / 'inAbove' (into the note), 'outDown' / 'outUp' (off it at the end)
 *   hp    hammer-on / pull-off: the next note on the string sounds without being picked
 *   vib   vibrato        pm  palm mute       dead  dead (muted) note    harm  harmonic: 'n' natural, 'a' artificial
 *   st    staccato       ghost  ghost note   acc   accent (1, or 2 heavy)
 *   bc    a bend curve: [[time 0..1 of the note, semitones], ...] (bend and release, pre-bends), in place of the bend
 * A step can have: len (its exact length in whole notes, over div), trem (tremolo picked in 8th / 16th / 32nd notes),
 * up (strummed high string to low), bpm (the tempo from here on), dyn (loudness, 1 = as played).
 */
export const ARTICULATIONS = {
    slide: { name: 'Slide to next', fx: { sl: 'to' } },
    legato: { name: 'Legato slide to next', fx: { sl: 'legato' } },
    inBelow: { name: 'Slide in from below', fx: { sl: 'inBelow' } },
    inAbove: { name: 'Slide in from above', fx: { sl: 'inAbove' } },
    outDown: { name: 'Slide out down', fx: { sl: 'outDown' } },
    outUp: { name: 'Slide out up', fx: { sl: 'outUp' } },
    hp: { name: 'Hammer-on / pull-off to next', fx: { hp: 1 } },
    vib: { name: 'Vibrato', fx: { vib: 1 } },
    pm: { name: 'Palm mute', fx: { pm: 1 } },
    dead: { name: 'Dead note', fx: { dead: 1 } },
    harm: { name: 'Natural harmonic', fx: { harm: 'n' } },
    aharm: { name: 'Artificial harmonic', fx: { harm: 'a' } },
    st: { name: 'Staccato', fx: { st: 1 } },
    ghost: { name: 'Ghost note', fx: { ghost: 1 } },
    acc: { name: 'Accent', fx: { acc: 1 } },
    trem: { name: 'Tremolo picking', step: { trem: 16 } },
    up: { name: 'Upstroke', step: { up: true } }
};
const SLIDES = ['to', 'legato', 'inBelow', 'inAbove', 'outDown', 'outUp'];
/** Natural harmonics: the fret touched -> semitones over the open string. */
export const HARMONICS = { 12: 12, 24: 24, 7: 19, 19: 19, 5: 24, 4: 28, 9: 28, 16: 28, 3: 31 };

function normFx(o) {
    if (!o || typeof o !== 'object') return null;
    const r = {};
    if (SLIDES.includes(o.sl)) r.sl = o.sl;
    for (const k of ['hp', 'vib', 'pm', 'dead', 'st', 'ghost']) if (o[k]) r[k] = 1;
    if (o.acc) r.acc = o.acc === 2 ? 2 : 1;
    if (o.harm === 'n' || o.harm === 'a') r.harm = o.harm;
    if (Array.isArray(o.bc)) {
        const bc = o.bc.filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).slice(0, 12)
            .map(([t, v]) => [Math.max(0, Math.min(1, t)), Math.max(-1, Math.min(4, v))]);
        if (bc.length >= 2 && bc.some((q) => q[1] !== 0)) r.bc = bc;
    }
    return Object.keys(r).length ? r : null;
}
/** A note as [s, f], [s, f, bend] or [s, f, bend, fx]: bends only on fretted notes, unknown effects dropped. */
export function normNote(n) {
    const s = n[0] | 0, f = n[1] | 0, b = f > 0 && validBend(n[2]) ? n[2] : 0, fx = normFx(n[3]);
    return fx ? [s, f, b, fx] : b ? [s, f, b] : [s, f];
}
function normStep(st, strings = STRINGS) {
    const out = { notes: st.notes.filter((n) => Array.isArray(n) && n[0] >= 0 && n[0] < strings && n[1] >= 0 && n[1] <= FRETS).map(normNote) };
    if (DIVS.some((d) => d[0] === st.div)) out.div = st.div;
    if (Number.isFinite(st.len) && st.len > 0 && st.len <= 4) out.len = st.len;
    if ([8, 16, 32].includes(st.trem)) out.trem = st.trem;
    if (st.up) out.up = true;
    if (validTs(st.ts)) out.ts = st.ts.slice();
    if (Number.isFinite(st.bpm) && st.bpm >= BPM_RANGE[0] && st.bpm <= BPM_RANGE[1]) out.bpm = st.bpm;
    if (Number.isFinite(st.dyn) && st.dyn !== 1) out.dyn = Math.max(0.2, Math.min(1.6, st.dyn));
    if (Array.isArray(st.tie)) { const t = st.tie.filter((s) => Number.isInteger(s) && s >= 0 && s < strings); if (t.length) out.tie = t; }
    return out;
}
/**
 * Swing: how much later than straight a point `pos` (whole notes from the start) is played. Each pair of 8ths (or
 * 16ths) is played long-short, 2:1, as a triplet feel is.
 */
export function swingOffset(pos, feel) {
    if (!feel) return 0;
    const u = feel === 16 ? 1 / 8 : 1 / 4, x = ((pos % u) + u) % u, half = u / 2;
    return (x < half ? x * (4 / 3) : (2 * u) / 3 + (x - half) * (2 / 3)) - x;
}
/** Time signatures: [beats, beat note] (7/8 is [7, 8]); any count up to 32, over a whole to a 32nd. */
export const TS_DENS = [1, 2, 4, 8, 16, 32];
export const validTs = (t) => Array.isArray(t) && t.length === 2 && Number.isInteger(t[0]) && t[0] >= 1 && t[0] <= 32 && TS_DENS.includes(t[1]);
/**
 * Moves `pos` (whole notes into the bar) on by `len` in bars of `ts`: { pos (into the bar it ends in), wraps (bar lines
 * crossed) }. The scheduler and barMap share it, so what's drawn as a bar is what's played as one.
 */
export function advanceBar(pos, len, ts) {
    const L = ts[0] / ts[1];
    let p = pos + len, wraps = 0;
    while (p >= L - 1e-6) { p -= L; wraps++; }
    return { pos: p < 1e-6 ? 0 : p, wraps };
}
/**
 * Where each step falls in the bars: [{ bar (the number of the bar it starts, else 0), ts, pos }]. A step with its own
 * `ts` starts a bar in that signature (a change); otherwise the song's `ts0` carries on.
 */
export function barMap(steps, ts0 = [4, 4], div = 8) {
    let ts = ts0, pos = 0, bar = 1;
    return steps.map((st, i) => {
        if (st.ts) { if (pos > 0 && i > 0) bar++; ts = st.ts; pos = 0; }
        const here = { bar: pos === 0 ? bar : 0, ts, pos };
        const a = advanceBar(pos, st.len || 1 / (st.div || div), ts);
        pos = a.pos; bar += a.wraps;
        return here;
    });
}

/** A step length in whole notes as a fraction ("3/16"). */
export function fmtLen(len) {
    for (let d = 1; d <= 192; d++) { const n = len * d; if (Math.abs(n - Math.round(n)) < 1e-6) return `${Math.round(n)}/${d}`; }
    return len.toFixed(3);
}

/**
 * The pedal board, in signal order (guitar -> first ... last -> the amp's input). Each: id, name, colour, and its knobs
 * [key, label, default 0..1]. The looper sits last, so it loops what the others make.
 */
export const PEDALS = [
    { id: 'comp', name: 'Compressor', color: '#2a62c9', knobs: [['sustain', 'Sustain', 0.5], ['level', 'Level', 0.5]] },
    { id: 'wah', name: 'Auto-Wah', color: '#7a3db8', knobs: [['sens', 'Sens', 0.5], ['peak', 'Peak', 0.5], ['level', 'Level', 0.5]] },
    { id: 'od', name: 'Overdrive', color: '#2e9e4f', knobs: [['drive', 'Drive', 0.5], ['tone', 'Tone', 0.5], ['level', 'Level', 0.5]] },
    { id: 'fuzz', name: 'Fuzz', color: '#c23b2b', knobs: [['fuzz', 'Fuzz', 0.6], ['tone', 'Tone', 0.5], ['level', 'Level', 0.5]] },
    { id: 'phaser', name: 'Phaser', color: '#e07a1f', knobs: [['rate', 'Rate', 0.3], ['depth', 'Depth', 0.6], ['fb', 'Feedback', 0.4]] },
    { id: 'flanger', name: 'Flanger', color: '#8a8f99', knobs: [['rate', 'Rate', 0.2], ['depth', 'Depth', 0.6], ['fb', 'Feedback', 0.5]] },
    { id: 'chorus', name: 'Chorus', color: '#38b5c9', knobs: [['rate', 'Rate', 0.35], ['depth', 'Depth', 0.5], ['mix', 'Mix', 0.5]] },
    { id: 'trem', name: 'Tremolo', color: '#d9b43a', knobs: [['rate', 'Rate', 0.4], ['depth', 'Depth', 0.6], ['shape', 'Shape', 0]] },
    { id: 'delay', name: 'Delay', color: '#3b7f5c', knobs: [['time', 'Time', 0.35], ['fb', 'Repeats', 0.4], ['mix', 'Mix', 0.35]] },
    { id: 'looper', name: 'Looper', color: '#e9e9ec', knobs: [['level', 'Loop level', 0.7]] }
];
const PEDAL_WORKLET = new URL('./pedalWorklet.js', import.meta.url).href;

function normPedals(p) {
    const out = {};
    for (const P of PEDALS) {
        const q = (p && p[P.id]) || {}, k = {};
        for (const [key, , def] of P.knobs) k[key] = Math.max(0, Math.min(1, Number.isFinite(q.k && q.k[key]) ? q.k[key] : def));
        out[P.id] = { on: P.id === 'looper' ? q.on !== false : !!q.on, k };
    }
    return out;
}

/** Clamps / fills a saved state into a whole, valid one. */
export function normalizeState(s = {}, inst = GUITAR) {
    const STD = inst.standard;
    const tuning = Array.isArray(s.tuning) && s.tuning.length === inst.strings ? s.tuning.map((m, i) => Math.max(STD[i] + TUNE_RANGE[0], Math.min(STD[i] + TUNE_RANGE[1], Math.round(+m) || STD[i]))) : STD.slice();
    const amp = Object.assign({}, AMP_DEFAULTS, inst.amp, s.amp || {});
    if (!CHANNELS[amp.channel]) amp.channel = AMP_DEFAULTS.channel;
    if (!(amp.cab in CABS)) amp.cab = AMP_DEFAULTS.cab;
    if (!MICS[amp.mic]) amp.mic = AMP_DEFAULTS.mic;
    for (const k of ['gain', 'bass', 'mid', 'treble', 'presence', 'reverb', 'master']) amp[k] = Math.max(0, Math.min(1, +amp[k] || 0));
    const steps = Array.isArray(s.steps) ? s.steps.filter((st) => st && Array.isArray(st.notes)).map((st) => normStep(st, inst.strings)) : [];
    return {
        tuning, amp, steps,
        pickup: Math.max(0, Math.min(inst.pickups.length - 1, s.pickup ?? 0)),
        volume: Math.max(0, Math.min(1, s.volume ?? 1)),
        tone: Math.max(0, Math.min(1, s.tone ?? 0.8)),
        bpm: Math.max(BPM_RANGE[0], Math.min(BPM_RANGE[1], Math.round(s.bpm || 120))),
        div: DIVS.some((d) => d[0] === s.div) ? s.div : 8,
        loop: s.loop !== false,
        swing: s.swing === 8 || s.swing === 16 ? s.swing : 0,
        ts: validTs(s.ts) ? s.ts.slice() : [4, 4],
        pedals: normPedals(s.pedals)
    };
}

export const SONGS_KEY = 'kajsim.guitar.songs.v1';

/**
 * The order a track's measures are played in (indices): the measures since the last repeat start (or close) n times
 * when a measure says repeat: n, a measure with alternateEnding only on its passes; measures after the last close (the
 * final ending) once. Every part of a song shares it (band.js), so they stay together.
 */
export function measureOrder(track) {
    const order = [];
    let pending = [];
    const altOk = (k, pass) => { const alt = track.measures[k].alternateEnding; return alt == null || (Array.isArray(alt) ? alt.includes(pass) : typeof alt === 'number' ? alt === pass : true); };
    track.measures.forEach((m, i) => {
        if (m.repeatStart) { order.push(...pending); pending = []; }
        pending.push(i);
        if (m.repeat > 1) {
            for (let pass = 1; pass <= Math.min(m.repeat, 8); pass++) for (const k of pending) if (altOk(k, pass)) order.push(k);
            pending = [];
        }
    });
    order.push(...pending);
    return order;
}

/**
 * A Songsterr track (the `<part>.json` its player loads) as a song for the sequencer:
 * { bpm, swing, tuning, steps, notesDropped, ignored }. Voice 1 only; repeats are played out (alternate endings on their
 * passes); each beat is one step of its exact length (`len`: tuplets, dots); tied notes ring on rather than being picked
 * again; grace notes take their time from the beat after; the notation becomes note effects (FX: slides, hammer-ons,
 * vibrato, palm mutes, dead notes, harmonics, staccato, ghost notes, accents, bend curves) and step ones (tremolo picking,
 * upstrokes, dynamics, tempo changes); `ignored` lists the markings it didn't know. Frets past the neck and strings past
 * six are dropped. Throws on something that isn't a track.
 */
export function tabToSong(track, inst = GUITAR) {
    if (!track || !Array.isArray(track.measures) || !track.measures.length) throw new Error('not a Songsterr track (no measures)');
    const strings = track.strings || (track.tuning && track.tuning.length) || inst.strings;
    const tuning = Array.isArray(track.tuning) && track.tuning.length >= inst.strings ? track.tuning.slice(strings - inst.strings, strings).reverse() : inst.standard.slice();
    const tempos = (track.automations && Array.isArray(track.automations.tempo) ? track.automations.tempo : []).filter((x) => x && x.bpm > 0);
    const bpm = tempos.length ? tempos[0].bpm : 120;
    // shortcut: a tempo change lands on the first beat of its measure (its position in the measure is ignored)
    const tempoAt = new Map();
    for (const x of tempos.slice(1)) if (!tempoAt.has(x.measure)) tempoAt.set(x.measure, x.bpm);
    // shortcut: one swing for the whole song (the first measure that has a triplet feel), as nearly every tab has
    const feel = track.measures.map((m) => m.tripletFeel ?? m.swing).find((x) => x && x !== 'none');
    const sigOf = [];
    track.measures.forEach((m, i) => { sigOf[i] = validTs(m.signature) ? m.signature.slice() : i ? sigOf[i - 1] : [4, 4]; });
    const swing = !feel ? 0 : /16/.test(String(feel)) ? 16 : 8;
    const order = measureOrder(track);
    // Songsterr's markings -> FX. Names it might use for the same thing are all read (the format isn't documented).
    const SL = { shift: 'to', legato: 'legato', intoFromBelow: 'inBelow', intoFromAbove: 'inAbove', outDownwards: 'outDown', outUpwards: 'outUp',
        below: 'inBelow', above: 'inAbove', downwards: 'outDown', upwards: 'outUp', slideIn: 'inBelow', slideOut: 'outDown' };
    const DYN = { ppp: 0.3, pp: 0.4, p: 0.55, mp: 0.7, mf: 0.85, f: 1, ff: 1.15, fff: 1.3 };
    const KNOWN_BEAT = new Set(['type', 'rest', 'text', 'notes', 'duration', 'beamStart', 'beamStop', 'velocity', 'chord', 'dots', 'tuplet',
        'palmMute', 'letRing', 'tremolo', 'upStroke', 'downStroke', 'pickStroke', 'graceNote', 'vibrato', 'wideVibrato', 'staccato', 'accentuated', 'fadeIn']);
    const KNOWN_NOTE = new Set(['string', 'fret', 'rest', 'tie', 'dead', 'ghost', 'hp', 'slide', 'vibrato', 'wideVibrato', 'harmonic', 'harmonicFret',
        'staccato', 'accentuated', 'heavyAccentuated', 'palmMute', 'bend', 'letRing']);
    const steps = [], ignored = new Set();
    let dropped = 0, steal = 0;
    let lastSig = null;
    for (const mi of order) {
        const voice = track.measures[mi].voices && track.measures[mi].voices[0];
        const sig = sigOf[mi], first = steps.length;
        let filled = 0;
        (voice && voice.beats || []).forEach((b, bi) => {
            for (const k of Object.keys(b)) if (!KNOWN_BEAT.has(k) && b[k]) ignored.add(k);
            let len = Array.isArray(b.duration) && b.duration[1] > 0 ? b.duration[0] / b.duration[1] : 0.25;
            // a grace note is quick and takes its time from the beat after it
            if (b.graceNote) { len = 1 / 32; steal += len; } else if (steal) { len = Math.max(1 / 64, len - steal); steal = 0; }
            const notes = [], tie = [];
            if (!b.rest) for (const n of b.notes || []) {
                if (n.tie && !n.rest) tie.push(strings - 1 - n.string);
                if (n.rest || n.tie) continue;
                for (const k of Object.keys(n)) if (!KNOWN_NOTE.has(k) && n[k]) ignored.add(k);
                const st = strings - 1 - n.string;
                if (!(st >= 0 && st < inst.strings) || !(n.fret >= 0 && n.fret <= FRETS)) { dropped++; continue; }
                const fx = {};
                if (SL[n.slide]) fx.sl = SL[n.slide]; else if (n.slide) fx.sl = 'to';
                if (n.hp) fx.hp = 1;
                if (n.vibrato || n.wideVibrato || b.vibrato || b.wideVibrato) fx.vib = 1;
                if (n.palmMute || b.palmMute) fx.pm = 1;
                if (n.dead) fx.dead = 1;
                if (n.harmonic) fx.harm = n.harmonic === true || /natural/i.test(String(n.harmonic)) ? 'n' : 'a';
                if (n.staccato || b.staccato) fx.st = 1;
                if (n.ghost) fx.ghost = 1;
                if (n.heavyAccentuated) fx.acc = 2; else if (n.accentuated || b.accentuated) fx.acc = 1;
                // bends: Guitar Pro units (50 = a half step) over 60ths of the note; a curve when it has points, else its top
                let bend = 0;
                if (n.bend) {
                    const pts = Array.isArray(n.bend.points) ? n.bend.points : [];
                    if (pts.length >= 2) fx.bc = pts.map((q) => [(q.position || 0) / 60, (q.tone || 0) / 50]);
                    else if (n.bend.tone) {
                        const semis = n.bend.tone / 50;
                        bend = BENDS.reduce((a, x) => (Math.abs(x[0] - semis) < Math.abs(a - semis) ? x[0] : a), BENDS[0][0]);
                    }
                }
                if (!notes.some((x) => x[0] === st)) notes.push(normNote([st, n.fret, bend, fx]));
            }
            const step = { notes, len };
            if (tie.length) step.tie = tie;
            if (b.tremolo) step.trem = typeof b.tremolo === 'number' ? (b.tremolo >= 32 ? 32 : b.tremolo >= 16 ? 16 : 8) : 16;
            if (b.upStroke || b.pickStroke === 'up') step.up = true;
            const dyn = typeof b.velocity === 'string' ? DYN[b.velocity] : Number.isFinite(b.velocity) ? (b.velocity > 2 ? b.velocity / 100 : b.velocity) : 0;
            if (dyn && dyn !== 1) step.dyn = dyn;
            if (bi === 0 && tempoAt.has(mi)) step.bpm = tempoAt.get(mi);
            filled += len;
            steps.push(normStep(step, inst.strings));
        });
        // a measure the tab left short (an empty one, or no rests written) still takes its whole bar
        const short = sig[0] / sig[1] - filled;
        if (short > 1 / 128) steps.push({ notes: [], len: short });
        // a new signature starts on the bar's first step (the first bar's is the song's)
        if (lastSig && (lastSig[0] !== sig[0] || lastSig[1] !== sig[1])) steps[first].ts = sig.slice();
        lastSig = sig;
    }
    return { bpm: Math.round(bpm), swing, ts: sigOf[order[0]] || [4, 4], tuning, steps, notesDropped: dropped, ignored: [...ignored].sort() };
}

export class GuitarRig {
    /**
     * @param {object} o { audio: () => AudioContext (made on demand), storage (localStorage-like, optional), inst (GUITAR or BASS) }
     */
    constructor(o = {}) {
        this.o = o;
        this.inst = o.inst || GUITAR;
        this.storage = o.storage !== undefined ? o.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
        let saved = {};
        try { saved = JSON.parse((this.storage && this.storage.getItem(this.inst.saveKey)) || '{}'); } catch (e) { saved = {}; }
        this.s = normalizeState(saved, this.inst);
        this.plugged = false;
        this.buffers = new Map();
        this.ringing = new Array(this.inst.strings).fill(null);   // the note each string is sounding
        this.seq = { playing: false, next: 0, at: 0, timer: 0, recording: false, cursor: -1 };
        this._chord = false;     // Shift held / a strum dragging: the notes recorded go into one step (_chordStep)
        this._chordStep = null;
        this.onStep = null;      // (index) the sequencer reached step index (for the UI)
        this.onNote = null;      // (string, fret, bend, bend seconds) a note was played (viewmodel: strum / fret hand)
        this.bend = 0;           // the bend (semitones, BENDS) put on the notes you play by hand, and recorded with them
        this.heldBend = 0;
        this.looper = { mode: 'empty', len: 0, pos: 0 };   // the looper's state (from its worklet); onLooper(state) on changes
        this.onLooper = null;
        this.onSeqStart = null;  // (audio time) the sequence starts (or loops round): band.js plays along from there
        this.onSeqStop = null;       // a bend held on everything sounding (holdBend), on top of each note's own
        this.ampPos = { x: 0, y: 0, z: 0 };
    }

    save() {
        try { if (this.storage) this.storage.setItem(this.inst.saveKey, JSON.stringify(this.s)); } catch (e) { /* full / private */ }
    }

    // ---------------------------------------------------------------- the audio graph
    _ctx() {
        const ctx = this.o.audio ? this.o.audio() : null;
        if (!ctx) return null;
        if (this.ctx !== ctx) this._build(ctx);
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return ctx;
    }

    _build(ctx) {
        this.ctx = ctx;
        this._applied = false;
        this._curveKey = this._cabKey = this._pkKey = null;
        this.buffers.clear();
        const B = (type, f, q, g) => { const b = ctx.createBiquadFilter(); b.type = type; if (f) b.frequency.value = f; if (q) b.Q.value = q; if (g) b.gain.value = g; return b; };
        const shaper = () => { const w = ctx.createWaveShaper(); w.oversample = '2x'; return w; };    // (4x cost a sixth of the rig; the cab's top-end cliff hides the difference)
        const limiter = () => { const c = ctx.createDynamicsCompressor(); c.threshold.value = -2; c.knee.value = 0; c.ratio.value = 20; c.attack.value = 0.001; c.release.value = 0.12; return c; };
        // guitar: the coil's resonance -> tone knob -> volume knob (the pickup's comb is in each note's samples)
        this.input = ctx.createGain();
        this.pkRes = B('lowpass', 4000, 2);
        this.pkBody = B('lowshelf', 300);
        this.pkQuack = B('peaking', 1000, 0.8);
        this.pkBite = B('peaking', 2400, 0.9);
        this.toneLp = B('lowpass', 8000, 0.5);
        this.volume = ctx.createGain();
        this.input.connect(this.pkRes).connect(this.pkBody).connect(this.pkQuack).connect(this.pkBite).connect(this.toneLp).connect(this.volume);
        if (this.inst.samples) loadStringSamples(this.inst.samples);
        // unplugged: an electric played dry, thin and quiet, right in your hands
        this.dry = ctx.createGain();
        this.volume.connect(B('highpass', 250, 0.7)).connect(B('peaking', 2600, 1, 5)).connect(B('lowpass', 7000, 0.7)).connect(this.dry);
        this.dry.connect(limiter()).connect(ctx.destination);
        // amp: tight -> bright -> tube stage -> tube stage -> tone stack -> power tubes -> presence -> cab + mic -> reverb -> master
        this.ampIn = ctx.createGain();
        this.tight = B('highpass', 70, 0.7);
        this.bright = B('highshelf', 1200, 0, 3);
        this.st1 = shaper();
        this.st2In = ctx.createGain();
        this.st2 = shaper();
        this.post = ctx.createGain();
        this.bass = B('lowshelf', 120);
        this.mid = B('peaking', 550, 0.7);
        this.treble = B('highshelf', 2400);
        this.powerIn = ctx.createGain();
        this.power = shaper();
        this.power.curve = tubeCurve(1.6, 0.1);
        this.presence = B('highshelf', 3500);
        this.cabIn = ctx.createGain();
        this.cabOut = ctx.createGain();
        this.ampIn.connect(this.tight).connect(this.bright).connect(this.st1)
            .connect(B('highpass', 25, 0.7)).connect(B('lowpass', 6500, 0.7)).connect(this.st2In).connect(this.st2)
            .connect(B('highpass', 25, 0.7)).connect(this.post)
            .connect(this.bass).connect(this.mid).connect(this.treble).connect(this.powerIn).connect(this.power)
            .connect(this.presence).connect(this.cabIn);
        this.cabNodes = [];
        this.verb = ctx.createConvolver();
        this.verb.buffer = this._reverbIR(ctx, 1.4);     // (the tail's length is most of the convolver's cost)
        this.verbSend = ctx.createGain();
        this.master = ctx.createGain();
        this.cabOut.connect(this.master);
        this.cabOut.connect(this.verbSend);       // (-> verb only while it's turned up: _link in _applyAll)
        this.verb.connect(this.master);
        this._links = {};
        this.panner = ctx.createPanner();
        this.panner.panningModel = 'HRTF';
        this.panner.distanceModel = 'inverse';
        this.panner.refDistance = 1.5;
        this.panner.rolloffFactor = 1.2;
        this._buildPedals(ctx);   // (guitar -> pedal board -> ampIn)
        this.master.connect(this.panner).connect(limiter()).connect(ctx.destination);   // (HRTF can add a few dB, so the limiter goes after it)
        this._applyAll();
        this.setAmpPosition(this.ampPos.x, this.ampPos.y, this.ampPos.z);
    }

    /**
     * Connects or disconnects from -> to (by name, remembered): what isn't in use is cut out of the graph, as the audio
     * thread processes every connected node, silent or not (a switched-off pedal board and the reverb were most of
     * the rig's cost, enough to make the game's sound drop out). `later` waits for a crossfade before cutting.
     */
    _link(key, from, to, on, later = 0) {
        const L = this._links;
        if (on) {
            clearTimeout(L[key + ':t']);
            if (!L[key]) { from.connect(to); L[key] = true; }
        } else if (L[key]) {
            const cut = () => { if (L[key]) { try { from.disconnect(to); } catch (e) { /* gone */ } L[key] = false; } };
            if (later) { clearTimeout(L[key + ':t']); L[key + ':t'] = setTimeout(cut, later); } else cut();
        }
    }

    /** A room's tail: noise after a short predelay, decaying and darkening as it goes (one channel: one convolution). */
    _reverbIR(ctx, seconds) {
        const sr = ctx.sampleRate, len = Math.floor(sr * seconds), pre = Math.floor(sr * 0.012), b = ctx.createBuffer(1, len, sr);
        for (let c = 0; c < 1; c++) {
            const d = b.getChannelData(c);
            let lp = 0;
            for (let i = pre; i < len; i++) {
                const u = (i - pre) / (len - pre);
                lp += (0.75 - 0.6 * u) * (Math.random() * 2 - 1 - lp);
                d[i] = lp * Math.pow(10, -3 * u) * Math.min(1, (i - pre) / (sr * 0.004)) * 0.5;
            }
        }
        return b;
    }

    _applyAll() {
        if (!this.ctx) return;
        // (the first time straight to the values: nodes start at gain 1, which blasted the first note through both paths)
        const t = this.ctx.currentTime, now = !this._applied, set = (p, v) => { if (now) p.value = v; else p.setTargetAtTime(v, t, 0.02); };
        const S = this.s, A = S.amp, pk = this.inst.pickups[S.pickup], ch = CHANNELS[A.channel];
        // guitar (another pickup position means new samples: its comb is baked into them)
        if (this._pkKey !== S.pickup) { this._pkKey = S.pickup; this.buffers.clear(); }
        // (the recordings already carry their coil's resonance: this only adds the position's, gently)
        set(this.pkRes.frequency, pk.lp * 1.5); set(this.pkRes.Q, Math.min(1, pk.q * 0.5));
        set(this.pkBody.gain, pk.body || 0); set(this.pkQuack.gain, pk.quack || 0); set(this.pkBite.gain, pk.bite || 0);
        set(this.toneLp.frequency, 600 * Math.pow(20, S.tone));
        set(this.volume.gain, S.volume * S.volume * pk.level);
        // which way it goes
        const amped = this.plugged && A.on;
        set(this.dry.gain, this.plugged ? 0 : 0.6);
        set(this.ampIn.gain, amped ? 0.5 : 0);
        this._link('boardIn', this.volume, this.boardIn, this.plugged, 150);
        this._link('boardOut', this.boardOut, this.ampIn, amped, 150);
        this._link('verb', this.verbSend, this.verb, amped && A.reverb > 0.005, 150);
        // amp: the drive split evenly over the two stages
        if (this._curveKey !== A.channel + A.gain) {
            this._curveKey = A.channel + A.gain;
            const k = Math.sqrt(ch.gain[0] * Math.pow(ch.gain[1] / ch.gain[0], A.gain));
            this.st1.curve = tubeCurve(k, ch.bias);
            this.st2.curve = tubeCurve(k, -ch.bias * 0.6);
        }
        set(this.st2In.gain, 0.9);
        set(this.post.gain, ch.post);
        set(this.tight.frequency, this.inst.tight || ch.tight);
        set(this.bright.gain, ch.bright);
        set(this.bass.gain, (A.bass - 0.5) * 24);
        set(this.mid.gain, (A.mid - 0.5) * 20);
        set(this.treble.gain, (A.treble - 0.5) * 22);
        set(this.presence.gain, (A.presence - 0.5) * 14);
        set(this.powerIn.gain, 0.25 + 0.9 * A.master);   // (the master pushes the power tubes too)
        set(this.verbSend.gain, A.reverb * 0.8);
        set(this.master.gain, 0.1 + A.master * 0.9);
        if (this._cabKey !== A.cab + A.mic) { this._cabKey = A.cab + A.mic; this._wireCab(); }
        this._applied = true;
    }

    _wireCab() {
        const ctx = this.ctx, cab = CABS[this.s.amp.cab], mic = MICS[this.s.amp.mic];
        this.cabIn.disconnect();
        for (const n of this.cabNodes) n.disconnect();
        this.cabNodes = [];
        let at = this.cabIn;
        const add = (n) => { at.connect(n); at = n; this.cabNodes.push(n); return n; };
        const B = (type, f, q, g = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = g; return add(b); };
        if (cab) {
            B('highpass', cab.hp, 1.3); B('highpass', cab.hp, 0.6);
            for (const [f, g, q] of cab.res) B('peaking', f, q, g);
            // a speaker's top end falls off a cliff: 36 dB/oct (Butterworth Qs), which is where the fizz goes
            for (const q of [0.52, 0.71, 1.93]) B('lowpass', cab.lp * mic, q);
            if (mic > 1) B('peaking', 3000, 1.2, 2.5);
        } else for (const q of [0.54, 1.31]) B('lowpass', 9000, q);
        const room = mic === MICS.Room, out = add(ctx.createGain());
        out.gain.value = room ? 0.8 : 1;
        // the room mic: a few early reflections off the walls
        if (room) for (const [dt, g] of [[0.007, 0.35], [0.013, 0.25], [0.021, 0.18]]) { const d = ctx.createDelay(0.05), gg = ctx.createGain(); d.delayTime.value = dt; gg.gain.value = g; at.connect(d).connect(gg).connect(this.cabOut); this.cabNodes.push(d, gg); }
        at.connect(this.cabOut);
    }

    // ---------------------------------------------------------------- the pedal board
    /**
     * Builds the board between the guitar and the amp. Each pedal: inp -> dry -> out (bypassed) and inp -> its effect ->
     * wet -> out (on); `set(k)` turns its knobs. The looper and the auto-wah come in once the worklet module has loaded.
     */
    _buildPedals(ctx) {
        const B = (type, f, q, g) => { const b = ctx.createBiquadFilter(); b.type = type; if (f) b.frequency.value = f; if (q) b.Q.value = q; if (g) b.gain.value = g; return b; };
        const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
        const lfo = (type = 'sine') => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = 1; o.start(); return o; };
        const shaper = (curve) => { const w = ctx.createWaveShaper(); w.oversample = '4x'; w.curve = curve; return w; };
        const T = (p, v) => p.setTargetAtTime(v, ctx.currentTime, 0.03);
        this.pedals = {};
        let prev = null;
        for (const P of PEDALS) {
            const m = { inp: G(), out: G(), dry: G(1), wet: G(0), fx: G(), set: () => {} };
            m.inp.connect(m.dry).connect(m.out);    // (inp -> fx only while it's on: _applyPedals)
            const tail = G();
            tail.connect(m.wet).connect(m.out);
            const id = P.id;
            if (id === 'comp') {
                // an optical-style squeeze: slowish attack lets the pick through, the level made back up by itself
                const c = ctx.createDynamicsCompressor(), lv = G();
                c.attack.value = 0.008; c.release.value = 0.28; c.knee.value = 14;
                m.fx.connect(B('highpass', 30, 0.7)).connect(c).connect(lv).connect(tail);
                m.set = (k) => {
                    const thr = -12 - k.sustain * 36, ratio = 2.5 + k.sustain * 9;
                    T(c.threshold, thr); T(c.ratio, ratio);
                    T(lv.gain, Math.pow(10, (-thr * (1 - 1 / ratio)) / 80) * (0.2 + k.level * 0.7));   // (a quarter of the squeeze made up, then Level)
                };
            } else if (id === 'od') {
                // a Tube Screamer: the clean signal plus a clipped copy of its mids (the clipping diodes sit in the
                // op-amp's feedback, so the lows stay clean and tight), then the tone control's treble roll-off
                const sum = G(), clip = shaper(tubeCurve(2, 0.08)), push = G(1), lv = G();
                const tone = B('lowpass', 3000, 0.6), tilt = B('highshelf', 1800, 0, 0);
                m.fx.connect(sum);
                m.fx.connect(B('highpass', 720, 0.5)).connect(push).connect(clip).connect(B('lowpass', 5500, 0.6)).connect(sum);
                sum.connect(B('peaking', 720, 0.7, 2.5)).connect(tone).connect(tilt).connect(lv).connect(tail);
                let key = '';
                m.set = (k) => {
                    const kk = k.drive.toFixed(3);
                    if (kk !== key) { key = kk; clip.curve = tubeCurve(2 + k.drive * k.drive * 60, 0.08); }
                    T(push.gain, 0.7 + k.drive * 0.6);
                    T(tone.frequency, 1500 + k.tone * k.tone * 7000); T(tilt.gain, (k.tone - 0.5) * 6);
                    T(lv.gain, 0.08 + k.level * 0.4);
                };
            } else if (id === 'fuzz') {
                // a Big Muff: two clipping stages (the first lopsided: the sputter), then its tone control, a blend
                // of a low-pass and a high-pass that scoops the mids, more so in the middle of its travel
                const pre = B('highpass', 90, 0.7), st1 = shaper(tubeCurve(10, 0.35)), mid = B('lowpass', 4500, 0.7), st2 = shaper(tubeCurve(6, 0));
                const lo = B('lowpass', 900, 0.6), hi = B('highpass', 1100, 0.6), loG = G(0.5), hiG = G(0.5), lv = G();
                m.fx.connect(pre).connect(st1).connect(B('highpass', 40, 0.7)).connect(mid).connect(st2);
                st2.connect(lo).connect(loG).connect(lv);
                st2.connect(hi).connect(hiG).connect(lv);
                lv.connect(B('lowpass', 7000, 0.7)).connect(tail);
                let key = '';
                m.set = (k) => {
                    const kk = k.fuzz.toFixed(3);
                    if (kk !== key) { key = kk; st1.curve = tubeCurve(4 + k.fuzz * 60, 0.35); st2.curve = tubeCurve(2 + k.fuzz * 18, 0); }
                    T(loG.gain, 1.1 * (1 - k.tone)); T(hiG.gain, 0.9 * k.tone);
                    T(lv.gain, 0.02 + k.level * 0.14);
                };
            } else if (id === 'phaser') {
                // four all-pass stages swept together in octaves (the LFO drives their detune: an exponential sweep,
                // as a real phaser's is), mixed half and half with the dry: notches that glide up and down
                const aps = [0, 1, 2, 3].map(() => B('allpass', 520, 0.55)), o = lfo('triangle'), sweep = G(0), fb = G(0), fbd = ctx.createDelay(0.01);
                o.connect(sweep);
                for (const a of aps) sweep.connect(a.detune);
                let at = m.fx;
                for (const a of aps) { at.connect(a); at = a; }
                at.connect(fbd).connect(fb).connect(aps[0]);
                at.connect(G(0.7)).connect(tail);
                m.fx.connect(G(0.7)).connect(tail);
                m.set = (k) => { T(o.frequency, 0.06 + k.rate * k.rate * 7); T(sweep.gain, 500 + k.depth * 2000); T(fb.gain, k.fb * 0.75); };
            } else if (id === 'flanger' || id === 'chorus') {
                // a short delay swept by an LFO and mixed with the dry, darkened as a bucket-brigade chip's is:
                // flanger (1-5 ms, fed back), chorus (two voices round 8 ms swinging opposite ways)
                const fl = id === 'flanger', voices = fl ? [0.0025] : [0.007, 0.0095], o = lfo('triangle'), sweep = G(0), fb = G(0), mix = G(0.7);
                const bbd = B('lowpass', fl ? 7000 : 5500, 0.6);
                m.fx.connect(G(fl ? 0.7 : 0.85)).connect(tail);
                const ds = voices.map((t, i) => {
                    const d = ctx.createDelay(0.05);
                    d.delayTime.value = t;
                    if (i) sweep.connect(G(-1)).connect(d.delayTime); else sweep.connect(d.delayTime);
                    m.fx.connect(d).connect(bbd);
                    return d;
                });
                o.connect(sweep);
                bbd.connect(mix).connect(tail);
                if (fl) bbd.connect(fb).connect(ds[0]);
                m.set = (k) => {
                    T(o.frequency, fl ? 0.04 + k.rate * k.rate * 3 : 0.2 + k.rate * k.rate * 5);
                    T(sweep.gain, fl ? 0.0002 + k.depth * 0.0022 : 0.0003 + k.depth * 0.0028);
                    if (fl) T(fb.gain, k.fb * 0.88); else T(mix.gain, k.mix * 0.85);
                };
            } else if (id === 'trem') {
                // the level swung by an LFO: sine, or past half Shape a square softened like an opto cell's (no clicks)
                const vca = G(1), o = lfo(), soft = B('lowpass', 60, 0.5), d = G(0);
                o.connect(soft).connect(d).connect(vca.gain);
                m.fx.connect(vca).connect(tail);
                m.set = (k) => {
                    o.type = k.shape > 0.5 ? 'square' : 'sine';
                    T(soft.frequency, k.shape > 0.5 ? 18 + k.rate * 40 : 200);
                    T(o.frequency, 1 + k.rate * 11); T(d.gain, k.depth * 0.5); T(vca.gain, 1 - k.depth * 0.5);
                };
            } else if (id === 'delay') {
                // an analogue / tape echo: each repeat darker, thinner and a touch saturated, the time wobbling a little
                const d = ctx.createDelay(1.5), fb = G(0), dark = B('lowpass', 3000, 0.5), thin = B('highpass', 140, 0.6), sat = shaper(tubeCurve(1.6, 0.05)), mix = G(0.35);
                const wow = lfo(), wowD = G(0.0008);
                wow.frequency.value = 0.55;
                wow.connect(wowD).connect(d.delayTime);
                m.fx.connect(tail);
                m.fx.connect(d).connect(dark).connect(thin).connect(sat).connect(mix).connect(tail);
                sat.connect(fb).connect(d);
                m.set = (k) => { T(d.delayTime, 0.06 + k.time * 1.0); T(fb.gain, k.fb * 0.85); T(mix.gain, k.mix * 0.9); T(dark.frequency, 4200 - k.time * 2000); };
            } else if (id === 'wah') {
                // (the worklet's filter goes in when it's loaded; until then it passes the signal)
                const lv = G(1);
                m.fx.connect(lv).connect(tail);
                m.lv = lv;
                m.set = (k) => {
                    T(lv.gain, 0.4 + k.level * 1.6);     // (a band-pass loses most of the level: made up)
                    if (m.node) { T(m.node.parameters.get('sens'), k.sens); T(m.node.parameters.get('peak'), k.peak); }
                };
            } else if (id === 'looper') {
                // the dry always goes through; the loop is added on top at its level
                m.dry.gain.value = 1;
                m.lv = G(0);
                m.lv.connect(tail);
                m.set = (k) => T(m.lv.gain, k.level * 1.2);
            }
            if (prev) prev.out.connect(m.inp);
            prev = m;
            this.pedals[id] = m;
        }
        this.boardIn = this.pedals[PEDALS[0].id].inp;    // (volume -> boardIn and out -> ampIn: linked in _applyAll)
        this.boardOut = prev.out;
        this._applyPedals(true);
        // the worklet pedals: the looper and the auto-wah
        if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
            ctx.audioWorklet.addModule(PEDAL_WORKLET).then(() => {
                if (this.ctx !== ctx) return;
                const L = this.pedals.looper;
                L.node = new AudioWorkletNode(ctx, 'kaj-looper', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
                L.inp.connect(L.node).connect(L.lv);
                L.node.port.onmessage = (e) => { this.looper = e.data; if (this.onLooper) this.onLooper(e.data); };
                const W = this.pedals.wah;
                W.node = new AudioWorkletNode(ctx, 'kaj-autowah', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
                W.fx.disconnect();
                W.fx.connect(W.node).connect(W.lv);
                this._applyPedals(true);
            }).catch((e) => console.warn('[guitar] pedal worklet failed to load:', e && e.message));
        }
    }

    /** The board's switches and knobs onto the graph. */
    _applyPedals(now = false) {
        if (!this.pedals) return;
        const t = this.ctx.currentTime, set = (p, v) => { if (now) p.value = v; else p.setTargetAtTime(v, t, 0.015); };
        for (const P of PEDALS) {
            const m = this.pedals[P.id], st = this.s.pedals[P.id];
            if (P.id === 'looper') set(m.wet.gain, st.on ? 1 : 0);
            else { set(m.dry.gain, st.on ? 0 : 1); set(m.wet.gain, st.on ? 1 : 0); this._link('fx:' + P.id, m.inp, m.fx, st.on, 150); }
            m.set(st.k);
        }
    }

    /** A pedal's switch / knobs: setPedal('od', { on: true }) or setPedal('delay', { k: { time: 0.5 } }). Saved. */
    setPedal(id, patch) {
        const st = this.s.pedals[id];
        if (!st) return;
        if ('on' in patch) st.on = !!patch.on;
        if (patch.k) Object.assign(st.k, patch.k);
        this.s.pedals = normPedals(this.s.pedals);
        this._applyPedals();
        this.save();
    }

    /** The looper's footswitch: record -> play -> overdub -> play ... ('press'), 'stop', or 'clear'. */
    looperCmd(cmd) {
        this._ctx();
        const L = this.pedals && this.pedals.looper;
        if (L && L.node) L.node.port.postMessage(cmd);
        return !!(L && L.node);
    }

    /** Where the amp is (world), so its sound comes from there. */
    setAmpPosition(x, y, z) {
        this.ampPos = { x, y, z };
        const p = this.panner;
        if (!p) return;
        if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
    }

    setPlugged(on) { this.plugged = !!on; this._applyAll(); }

    /** Changes guitar / amp settings ({ pickup, volume, tone } or { amp: {...} }), applies and saves them. */
    set(patch) {
        if (patch.amp) { Object.assign(this.s.amp, patch.amp); delete patch.amp; }
        Object.assign(this.s, patch);
        this.s = normalizeState(this.s, this.inst);
        this._applyAll();
        this.save();
    }

    tune(string, midi) {
        const t = this.s.tuning.slice();
        t[string] = midi;
        this.set({ tuning: t });
    }

    // ---------------------------------------------------------------- playing
    _buffer(midi) {
        let b = this.buffers.get(midi);
        if (!b) {
            const ctx = this.ctx, f = midiFreq(midi), data = pluckSamples(f, ctx.sampleRate, Math.max(2.5, Math.min(6, 7 - Math.log2(f / 82) * 1.6)), { ...this.inst.pluck, pickup: this.inst.pickups[this.s.pickup].at });
            b = ctx.createBuffer(1, data.length, ctx.sampleRate);
            b.copyToChannel(data, 0);
            this.buffers.set(midi, b);
        }
        return b;
    }

    /**
     * Plucks string s at fret f (now, or at audio time `when`), bent up `bend` semitones over about `bendSec`.
     * o (optional): { fx (FX of the note), dur (s it lasts, for slides / staccato / bend curves), slideTo (the fret a
     * slide goes to), legato (hammered on / pulled off / slid into: not picked) }.
     * A string only sounds one note: the last one is damped.
     */
    play(s, f, when = 0, velocity = 1, bend = 0, bendSec = 0.18, o = null) {
        const ctx = this._ctx();
        if (!ctx || s < 0 || s >= this.inst.strings || f < 0 || f > FRETS) return;
        const t = Math.max(ctx.currentTime, when || 0);
        const fx = (o && o.fx) || null, dur = Math.max(0.05, (o && o.dur) || 0.5), legato = !!(o && o.legato);
        // a natural harmonic sounds its interval over the open string; an artificial one an octave over the fretted note
        const midi = this.s.tuning[s] + (fx && fx.harm ? (fx.harm === 'a' ? f + 12 : HARMONICS[f] ?? f + 12) : f);
        const src = ctx.createBufferSource();
        // the recorded string (once loaded): its layer by how hard it's picked, before the make-up gains below
        const touch = velocity * (fx ? (fx.ghost ? 0.45 : 1) * (fx.acc ? 1.3 : 1) : 1) * (legato ? 0.6 : 1);
        const voice = this.inst.samples ? stringVoice(this.inst.samples, midi, touch, this.inst.strings === STRINGS ? s : -1) : null;
        if (voice) { src.buffer = voice.buf; src.playbackRate.value = voice.rate; velocity *= voice.gain; } else src.buffer = this._buffer(midi);
        // (palm mutes, dead notes and harmonics lose most of their level to their filters below: made up, less a little)
        if (fx) velocity *= (fx.ghost ? 0.45 : 1) * (fx.acc === 2 ? 1.5 : fx.acc ? 1.28 : 1) * (fx.dead ? 2 : fx.pm ? 2.6 : 1) * (fx.harm ? 1.4 : 1);
        if (legato) velocity *= 0.6;      // (no pick: the string's set going by the finger, softer)
        const g = ctx.createGain();
        g.gain.value = 0.55 * velocity;
        // palm mutes and dead notes are dull and short; a harmonic is nearly a pure tone; a hammer-on has no pick click
        const lp = fx && fx.dead ? 1100 : fx && fx.pm ? 650 : fx && fx.harm ? midiFreq(midi) * 2.5 : legato ? 3200 : 0;
        let head = g;
        if (lp) { const q = ctx.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = lp; q.Q.value = 0.7; q.connect(g); head = q; }
        src.connect(head);
        g.connect(this.input);
        if (fx && fx.dead) g.gain.setTargetAtTime(0, t + 0.004, 0.012);
        else if (fx && fx.pm) g.gain.setTargetAtTime(0, t + 0.02, 0.09);
        if (fx && fx.st) g.gain.setTargetAtTime(0, t + dur * 0.45, 0.02);
        const prev = this.ringing[s];
        if (prev) { prev.gain.gain.setTargetAtTime(0, t, 0.012); prev.src.stop(t + 0.1); if (prev.osc) prev.osc.stop(t + 0.1); }
        // the pitch: bends, slides, vibrato all ride the source's detune (cents)
        const D = src.detune, fretted = f > 0 && !(fx && (fx.harm || fx.dead));
        if (!(fretted && D)) bend = 0;
        const held = fretted && D ? this.heldBend : 0, base = held * 100;
        let osc = null;
        if (D && fx) {
            const sl = fx.sl;
            D.setValueAtTime(base + (sl === 'inBelow' ? -300 : sl === 'inAbove' ? 300 : 0), t);
            if (sl === 'inBelow' || sl === 'inAbove') D.setTargetAtTime(base, t + 0.005, 0.025);
            let top = base;
            if (fx.bc && fretted) {
                // a drawn bend: through its points over the note (bend and release, pre-bends)
                D.setValueAtTime(base + fx.bc[0][1] * 100, t);
                for (const [u, v] of fx.bc.slice(1)) D.linearRampToValueAtTime(base + v * 100, t + Math.max(0.01, u * dur));
                top = base + fx.bc[fx.bc.length - 1][1] * 100;
            } else if (bend) { D.setTargetAtTime(base + bend * 100, t + 0.03, bendSec / 3); top = base + bend * 100; }
            if ((sl === 'to' || sl === 'legato') && o && o.slideTo != null) {
                // up or down the neck to the next note's fret, in the last part of the note
                D.setValueAtTime(top, t + dur * 0.55);
                D.linearRampToValueAtTime(top + (o.slideTo - f) * 100, t + dur * 0.95);
            } else if (sl === 'outDown' || sl === 'outUp') {
                D.setValueAtTime(top, t + dur * 0.55);
                D.linearRampToValueAtTime(top + (sl === 'outDown' ? -700 : 500), t + dur * 0.95);
                g.gain.setTargetAtTime(0, t + dur * 0.6, dur * 0.15);
            }
            if (fx.vib) {
                osc = ctx.createOscillator();
                osc.frequency.value = 5.5;
                const depth = ctx.createGain();
                depth.gain.setValueAtTime(0, t);
                depth.gain.linearRampToValueAtTime(fretted ? 28 : 12, t + 0.15);
                osc.connect(depth).connect(D);
                osc.start(t);
            }
        } else if (D && (bend || held)) {
            // picked with a bend held it starts up there; its own bend is pushed up after the pick, easing into the pitch
            D.setValueAtTime(base, t);
            if (bend) D.setTargetAtTime(base + bend * 100, t + 0.03, bendSec / 3);
        }
        src.start(t, voice ? voice.at : 0);
        this.ringing[s] = { src, gain: g, f, bend, osc };
        src.onended = () => { if (osc) try { osc.stop(); } catch (e) { /* stopped */ } if (this.ringing[s] && this.ringing[s].src === src) this.ringing[s] = null; };
        if (this.seq.recording && !this.seq.playing && !when) this._record(s, f, bend);
        if (this.onNote) {
            const delay = Math.max(0, (t - ctx.currentTime) * 1000);
            if (delay < 5) this.onNote(s, f, bend, bendSec); else setTimeout(() => this.onNote && this.onNote(s, f, bend, bendSec), delay);
        }
    }

    /** Bends every fretted string sounding (and any played while it's held) `semis` up on top of its own bend; 0 lets them back. */
    holdBend(semis) {
        this.heldBend = semis;
        const ctx = this.ctx;
        if (!ctx) return;
        const t = ctx.currentTime;
        for (const r of this.ringing) {
            if (!r || !(r.f > 0) || !r.src.detune) continue;
            r.src.detune.cancelScheduledValues(t);
            r.src.detune.setTargetAtTime((r.bend + semis) * 100, t, semis ? 0.06 : 0.045);
        }
    }

    /** Damps every string. */
    mute() {
        if (!this.ctx) return;
        for (let s = 0; s < this.inst.strings; s++) { const r = this.ringing[s]; if (r) { r.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015); r.src.stop(this.ctx.currentTime + 0.12); if (r.osc) r.osc.stop(this.ctx.currentTime + 0.12); this.ringing[s] = null; } }
    }

    // ---------------------------------------------------------------- the sequence
    // ---------------------------------------------------------------- songs (saved sequences)
    _songs() {
        try { return JSON.parse((this.storage && this.storage.getItem(this.inst.songsKey)) || '{}') || {}; } catch (e) { return {}; }
    }
    songNames() { return Object.keys(this._songs()).sort((a, b) => a.localeCompare(b)); }
    /** Saves the sequence (steps, BPM, tuning, length) as song `name`. Returns false if storage is full. */
    saveSong(name) {
        name = String(name || '').trim().slice(0, 80);
        if (!name) return false;
        const all = this._songs();
        all[name] = { bpm: this.s.bpm, div: this.s.div, swing: this.s.swing, ts: this.s.ts, tuning: this.s.tuning.slice(), steps: this.s.steps };
        try { if (this.storage) this.storage.setItem(this.inst.songsKey, JSON.stringify(all)); } catch (e) { return false; }
        this.song = name;
        return true;
    }
    /** Loads song `name` into the sequencer (stops it first). */
    loadSong(name) {
        const sg = this._songs()[name];
        if (!sg) return false;
        this.stop();
        this.s = normalizeState(Object.assign({}, this.s, { bpm: sg.bpm, div: sg.div, swing: sg.swing || 0, ts: sg.ts, tuning: sg.tuning, steps: sg.steps }), this.inst);
        this.song = name;
        this._applyAll();
        this.save();
        if (this.onChange) this.onChange();
        return true;
    }
    deleteSong(name) {
        const all = this._songs();
        delete all[name];
        try { if (this.storage) this.storage.setItem(this.inst.songsKey, JSON.stringify(all)); } catch (e) { /* full / private */ }
        if (this.song === name) this.song = null;
    }
    /** A Songsterr track (parsed JSON) in as song `name`, loaded. Returns tabToSong's result (throws on a bad track). */
    importTab(track, name) {
        const sg = tabToSong(track, this.inst);
        if (!sg.steps.some((x) => x.notes.length)) throw new Error('the track has no notes');
        this.stop();
        this.s = normalizeState(Object.assign({}, this.s, { bpm: sg.bpm, swing: sg.swing, ts: sg.ts, tuning: sg.tuning, steps: sg.steps }), this.inst);
        this._applyAll();
        this.save();
        if (!this.saveSong(name)) sg.notSaved = true;
        if (this.onChange) this.onChange();
        return sg;
    }

    get steps() { return this.s.steps; }
    setRecording(on) { this.seq.recording = !!on; }
    /** While true (Shift held, a strum being dragged) every note recorded goes into the same new step: a chord. */
    get chordNext() { return this._chord; }
    set chordNext(on) { this._chord = !!on; if (!on) this._chordStep = null; }
    /** Notes played while recording go in as new steps, or all into one while `chordNext` is held. */
    _record(s, f, bend = 0) {
        const steps = this.s.steps, step = this._chordStep, note = f > 0 && validBend(bend) ? [s, f, bend] : [s, f];
        if (this._chord && step && steps[steps.length - 1] === step) {
            const same = step.notes.findIndex((n) => n[0] === s);
            if (same >= 0) step.notes[same] = note; else step.notes.push(note);
        } else {
            steps.push({ notes: [note] });
            if (this._chord) this._chordStep = steps[steps.length - 1];
        }
        this.save();
        if (this.onChange) this.onChange();
    }
    /** Adds chord `name` (CHORDS) as a step and strums it. */
    addChord(name) {
        if (!CHORDS[name]) return;
        const notes = chordNotes(CHORDS[name]);
        this.s.steps.push({ notes });
        this.save();
        if (this.onChange) this.onChange();
        this.strum(notes);
    }
    /** Strums notes low string to high, a few ms apart (not recorded). */
    strum(notes) {
        const ctx = this._ctx();
        if (!ctx) return;
        notes.slice().sort((a, b) => a[0] - b[0]).forEach(([s, f, b, fx], k) => this.play(s, f, ctx.currentTime + 0.01 + k * 0.012, 0.9, b, 0.18, fx ? { fx, dur: 0.5 } : null));
    }
    addRest() { this.s.steps.push({ notes: [] }); this.save(); if (this.onChange) this.onChange(); }
    undoStep() { this.s.steps.pop(); this.save(); if (this.onChange) this.onChange(); }
    /** A step's own length (a DIVS value), or null to follow the sequence's `div`. */
    setStepDiv(i, div) {
        const st = this.s.steps[i];
        if (!st) return;
        if (DIVS.some((d) => d[0] === div)) st.div = div; else delete st.div;
        delete st.len;
        this.save(); if (this.onChange) this.onChange();
    }
    /** Bends every fretted note of step i by `bend` semitones (BENDS), or straightens them (0 / null). */
    setStepBend(i, bend) {
        const st = this.s.steps[i];
        if (!st) return;
        st.notes = st.notes.map(([s, f, , fx]) => normNote([s, f, f > 0 && validBend(bend) ? bend : 0, fx && Object.assign({}, fx, { bc: undefined })]));
        this.save(); if (this.onChange) this.onChange();
    }
    /** Puts articulation `key` (ARTICULATIONS) on step i (its notes, or the step for tremolo / upstroke); '' clears them. */
    setStepFx(i, key) {
        const st = this.s.steps[i];
        if (!st) return;
        const A = ARTICULATIONS[key];
        delete st.trem; delete st.up;
        st.notes = st.notes.map(([s, f, b, fx]) => normNote([s, f, b, Object.assign(fx && fx.bc ? { bc: fx.bc } : {}, A && A.fx ? A.fx : {})]));
        if (A && A.step) Object.assign(st, A.step);
        this.save(); if (this.onChange) this.onChange();
    }
    /** Starts a new bar in time signature `ts` at step i (a change), or takes the change away (null). */
    setStepTs(i, ts) {
        const st = this.s.steps[i];
        if (!st) return;
        if (validTs(ts)) st.ts = ts.slice(); else delete st.ts;
        this.save(); if (this.onChange) this.onChange();
    }
    removeStep(i) { this.s.steps.splice(i, 1); this.save(); if (this.onChange) this.onChange(); }
    clearSteps() { this.stop(); this.s.steps.length = 0; this.save(); if (this.onChange) this.onChange(); }

    start() {
        const ctx = this._ctx();
        if (!ctx || !this.s.steps.length) return false;
        clearTimeout(this.seq.end);
        Object.assign(this.seq, { playing: true, next: 0, at: ctx.currentTime + 0.06, bpm: this.s.bpm, ts: this.s.ts, pos: 0, legato: new Set() });
        if (this.onSeqStart) this.onSeqStart(this.seq.at);
        clearInterval(this.seq.timer);
        this.seq.timer = setInterval(() => this._schedule(), 25);
        this._schedule();
        return true;
    }

    stop() {
        clearTimeout(this.seq.end);
        this.seq.playing = false;
        clearInterval(this.seq.timer);
        this.seq.timer = 0;
        if (this.onSeqStop) this.onSeqStop();
        if (this.onStep) this.onStep(-1);
    }

    /** The fret of the next note on string s after step i (for a slide to it), or null. */
    _nextFret(i, s) {
        const steps = this.s.steps;
        for (let k = 1; k <= Math.min(16, steps.length); k++) {
            const j = i + k;
            if (j >= steps.length && !this.s.loop) return null;
            const n = steps[j % steps.length].notes.find((x) => x[0] === s);
            if (n) return n[1];
        }
        return null;
    }

    _schedule() {
        const ctx = this.ctx, Q = this.seq;
        if (!Q.playing || !ctx) return;
        while (Q.timer && Q.at < ctx.currentTime + 0.12) {
            const steps = this.s.steps;
            if (Q.next >= steps.length) {
                if (!this.s.loop || !steps.length) {
                    // played through once: stop when the last step has had its time
                    clearInterval(Q.timer);
                    Q.timer = 0;
                    Q.end = setTimeout(() => this.stop(), Math.max(0, (Q.at - ctx.currentTime) * 1000));
                    return;
                }
                Object.assign(Q, { next: 0, bpm: this.s.bpm, ts: this.s.ts, pos: 0 });
                Q.legato.clear();
                if (this.onSeqStart) this.onSeqStart(Q.at);      // (round again: the band too)
            }
            const i = Q.next, step = steps[i];
            if (step.bpm) Q.bpm = step.bpm;
            if (step.ts) { Q.ts = step.ts; Q.pos = 0; }
            // its length (whole notes), stretched or squeezed by the swing (counted from the bar's start, so an odd bar
            // doesn't throw the pairs out), in seconds at the tempo here
            const len = step.len || 1 / (step.div || this.s.div);
            const sec = (len + swingOffset(Q.pos + len, this.s.swing) - swingOffset(Q.pos, this.s.swing)) * 240 / Q.bpm;
            const reps = step.trem ? Math.max(1, Math.round(len * step.trem)) : 1, each = sec / reps;
            // a chord is strummed: low string to high (high to low on an upstroke), a few ms apart
            const notes = step.notes.slice().sort((a, b) => (step.up ? b[0] - a[0] : a[0] - b[0]));
            // a note lasts until the next step: strings this step doesn't pick or tie are damped as it starts
            for (let s = 0; s < this.inst.strings; s++) {
                const r = this.ringing[s];
                if (!r || notes.some((n) => n[0] === s) || (step.tie && step.tie.includes(s))) continue;
                r.gain.gain.setTargetAtTime(0, Q.at, 0.012); r.src.stop(Q.at + 0.1); if (r.osc) r.osc.stop(Q.at + 0.1);
                this.ringing[s] = null;
            }
            notes.forEach(([s, f, b, fx], k) => {
                const legato = Q.legato.has(s), slideTo = fx && (fx.sl === 'to' || fx.sl === 'legato') ? this._nextFret(i, s) : null;
                for (let r = 0; r < reps; r++) {
                    this.play(s, f, Q.at + k * 0.012 + r * each, 0.9 * (step.dyn || 1), b, bendTime(each),
                        { fx, dur: each, slideTo, legato: legato && r === 0 });
                }
                // a hammer-on / pull-off or a legato slide: the next note on this string isn't picked
                if (fx && (fx.hp || fx.sl === 'legato')) Q.legato.add(s); else Q.legato.delete(s);
            });
            const at = Q.at;
            if (this.onStep) setTimeout(() => { if (this.onStep) this.onStep(i); }, Math.max(0, (at - ctx.currentTime) * 1000));
            Q.next++;
            Q.at += sec;
            Q.pos = advanceBar(Q.pos, len, Q.ts).pos;
        }
    }
}
