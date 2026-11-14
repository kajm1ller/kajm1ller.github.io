/**
 * Kaj Simulator - the drums: a real recorded kit (Virtuosity Drums, CC0, baked into media/drums by
 * tools/buildDrumSamples.mjs), for the kit in the living room (drums.js) and the band (band.js).
 *
 *  - `DRUM_MAP`: drum note -> what's played. Songsterr's numbers are General MIDI plus Guitar Pro's own above 90
 *    (91 rim shot, 92 half-open hat, 93 ride edge, 94-98 choked cymbals, 99-103 cowbells).
 *  - `loadDrumSamples()`: fetches and decodes the kit once (any later call gets the same promise). Nothing plays until
 *    it's in, so call it ahead of need.
 *  - `DrumVoice(out)`: plays hits into a node: picks the velocity layer, never the same take twice running, a closed hat
 *    cuts an open one off.
 */

// p: the piece in kit.json; r: pitched from it (the kit has two toms, a song's fills use up to six); g: gain; choke: damped
const tom = (p, r) => ({ p, r });
export const DRUM_MAP = {
    35: { p: 'kick' }, 36: { p: 'kick' },
    31: { p: 'stick' }, 37: { p: 'stick' }, 38: { p: 'snare' }, 39: { p: 'rim', g: 0.7 }, 40: { p: 'snare' }, 91: { p: 'rim' },
    41: tom('ltom', 0.87), 43: tom('ltom', 1), 45: tom('ltom', 1.15), 47: tom('htom', 0.89), 48: tom('htom', 1), 50: tom('htom', 1.13),
    42: { p: 'hatC' }, 44: { p: 'hatP' }, 46: { p: 'hatO' }, 92: { p: 'hatH' },
    49: { p: 'crash' }, 57: { p: 'crash2' }, 52: { p: 'splash', r: 0.9 }, 55: { p: 'splash', r: 1.1 },
    51: { p: 'ride' }, 59: { p: 'ride' }, 93: { p: 'ride' }, 126: { p: 'ride' }, 53: { p: 'bell' }, 127: { p: 'bell' },
    94: { p: 'ride', choke: true }, 95: { p: 'splash', r: 1.1, choke: true }, 96: { p: 'splash', r: 0.9, choke: true }, 97: { p: 'crash', choke: true }, 98: { p: 'crash2', choke: true },
    54: { p: 'tamb' }, 56: { p: 'cowbell' }, 99: { p: 'cowbell', r: 0.84 }, 100: { p: 'cowbell', r: 0.84, g: 0.6 }, 101: { p: 'cowbell', g: 0.6 }, 102: { p: 'cowbell', r: 1.19 }, 103: { p: 'cowbell', r: 1.19, g: 0.6 }
};
// the balance of a kit: each piece's file is at its own full level (measured: the first 150 ms of its hardest hit)
const LEVEL = { kick: 0.75, snare: 1, rim: 1, stick: 0.6, ltom: 0.55, htom: 0.6, hatC: 1, hatH: 0.4, hatO: 0.8, hatP: 0.7, crash: 0.55, crash2: 0.6, splash: 0.8, ride: 1, bell: 0.7, cowbell: 0.3, tamb: 0.6 };
const HATS = new Set(['hatC', 'hatP', 'hatH', 'hatO']);

/** Which velocity layer of n for a hit of `vel` (0..1.2, 0.85 being a plain hit), and how loud within it. */
export function drumLayer(n, vel) {
    const k = Math.max(0, Math.min(1, vel / 1.1));
    return { layer: Math.min(n - 1, Math.floor(k * n)), gain: 0.7 + 0.3 * k };
}

/** Where the hit starts in a decoded sample: mp3s begin with the encoder's silence, which would put every drum late. */
export function drumOnset(data, sampleRate) {
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    for (let i = 0; i < data.length; i++) if (Math.abs(data[i]) > peak * 0.02) return Math.max(0, i / sampleRate - 0.0015);
    return 0;
}

let _kit = null, _loading = null;
export function loadDrumSamples() {
    if (_loading) return _loading;
    _loading = (async () => {
        const base = new URL('../../media/drums/', import.meta.url), get = async (n) => { const r = await fetch(new URL(n, base)); if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`); return r; };
        const names = await (await get('kit.json')).json();
        const dec = new OfflineAudioContext(2, 1, 48000);    // (a buffer plays in any context; this one needs no click to run)
        const one = async (n) => { const buf = await dec.decodeAudioData(await (await get(n)).arrayBuffer()); return { buf, at: drumOnset(buf.getChannelData(0), buf.sampleRate) }; };
        // (a few at a time: all 101 decoding at once takes every core from the game and the audio thread)
        const kit = {}, todo = [];
        for (const [id, layers] of Object.entries(names)) kit[id] = layers.map((takes) => { const row = takes.slice(); row.forEach((n, k) => todo.push([row, k, n])); return row; });
        const worker = async () => { while (todo.length) { const [row, k, n] = todo.shift(); row[k] = await one(n); } };
        await Promise.all([worker(), worker(), worker(), worker()]);
        return (_kit = kit);
    })().catch((e) => { console.warn('Drum samples:', e.message); _loading = null; return null; });
    return _loading;
}

export class DrumVoice {
    /** @param {AudioNode} out where the hits go */
    constructor(out) { this.out = out; this.last = {}; this.open = null; }
    /** A hit at audio time t. Returns its source (or null: an unknown drum, or the kit's not in yet). */
    hit(note, vel, t) {
        const m = DRUM_MAP[note], ctx = this.out.context;
        if (!m || !_kit || !_kit[m.p]) return null;
        const L = _kit[m.p], { layer, gain } = drumLayer(L.length, vel), takes = L[layer];
        const was = this.last[m.p] ?? -1;
        let i = Math.floor(Math.random() * takes.length);
        if (i === was) i = (i + 1) % takes.length;
        this.last[m.p] = i;
        const s = ctx.createBufferSource(), g = ctx.createGain();
        s.buffer = takes[i].buf;
        s.playbackRate.value = (m.r || 1) * (0.995 + Math.random() * 0.01);
        g.gain.setValueAtTime(LEVEL[m.p] * (m.g || 1) * gain * (0.94 + Math.random() * 0.12), t);
        if (HATS.has(m.p)) {
            if (this.open) this.open.gain.setTargetAtTime(0, t, 0.012);
            this.open = m.p === 'hatO' || m.p === 'hatH' ? g : null;
        }
        if (m.choke) g.gain.setTargetAtTime(0, t + 0.09, 0.03);
        s.connect(g).connect(this.out);
        s.start(t, takes[i].at);
        return s;
    }
}
