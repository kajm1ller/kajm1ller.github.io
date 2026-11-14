/**
 * Kaj Simulator - the recorded strings: a Fender guitar and a solid-body bass, each recorded straight off its pickup
 * (no amp: guitar.js's amp, cab and pedals do the rest), baked into media/guitar and media/bass by
 * tools/buildStringSamples.mjs (FreePats FSBS Direct and Karoryfer's Black And Blue Basses, both CC0).
 *
 *  - `loadStringSamples(kind)`: 'guitar' | 'bass', fetched and decoded once (the same promise after). Until it's in,
 *    `stringVoice` returns null and guitar.js plays its synthesized string instead.
 *  - `stringVoice(kind, midi, touch, string)`: the take to play for a note: the nearest sampled pitch (on the same
 *    string when there's one close enough: a wound low string doesn't sound like a plain high one), the soft or hard
 *    layer by how hard it's picked (`touch`, 1 = a plain pick), never the same take twice running. Returns
 *    { buf, rate (playbackRate to reach the pitch), at (s to start from: past the mp3's leading silence), gain }.
 *    `gain` brings every take to the synthesized string's level (attack RMS ~0.25), so the amp sees what it always did.
 */
import { drumOnset } from './drumSamples.js';

const SAME_STRING = 5;     // semitones a sample on the note's own string may be pitched before another string's is nearer enough
const HARD_FROM = 0.75;    // touch from which the hard layer plays
const SOFT_LEVEL = 0.72;   // the soft layer against the hard (both brought to one level first)
// a real string sustains far longer than the synthesized one died away, so at the same attack it's much louder
// overall: brought down until the clean channel stays clean and the output limiter stops squashing it (measured:
// offline renders, peak vs RMS)
const LEVEL = { guitar: 0.15, bass: 0.5 };

const sets = {}, loading = {}, last = {};

/** The attack's RMS over ~120 ms from the onset. */
function attackRms(d, sr, at) {
    const a = Math.floor(at * sr), n = Math.min(d.length - a, Math.floor(sr * 0.12));
    let e = 0;
    for (let i = 0; i < n; i++) e += d[a + i] * d[a + i];
    return Math.sqrt(e / Math.max(1, n)) + 1e-9;
}

export function loadStringSamples(kind) {
    if (loading[kind]) return loading[kind];
    if (typeof OfflineAudioContext === 'undefined' || typeof fetch === 'undefined') return Promise.resolve(null);
    loading[kind] = (async () => {
        const base = new URL(`../../media/${kind}/`, import.meta.url), get = async (n) => { const r = await fetch(new URL(n, base)); if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`); return r; };
        const map = await (await get('map.json')).json();
        const dec = new OfflineAudioContext(1, 1, 48000);
        const todo = [];
        const notes = map.map((n) => ({ midi: n.midi, string: n.string, layers: n.layers.map((takes) => { const row = takes.slice(); row.forEach((f, k) => todo.push([row, k, f])); return row; }) }));
        const one = async (f) => {
            const buf = await dec.decodeAudioData(await (await get(f)).arrayBuffer()), d = buf.getChannelData(0), at = drumOnset(d, buf.sampleRate);
            return { buf, at, norm: 0.25 / attackRms(d, buf.sampleRate, at) };
        };
        // (a few at a time, as the drums do: all at once takes every core from the game)
        const worker = async () => { while (todo.length) { const [row, k, f] = todo.shift(); row[k] = await one(f); } };
        await Promise.all([worker(), worker(), worker()]);
        return (sets[kind] = notes);
    })().catch((e) => { console.warn(`String samples (${kind}):`, e.message); loading[kind] = null; return null; });
    return loading[kind];
}

/** Which sampled note plays `midi` on `string` (-1: any). Exported for the test. */
export function nearestNote(notes, midi, string = -1) {
    let best = null, bd = Infinity, own = null, od = Infinity;
    for (const n of notes) {
        const d = Math.abs(n.midi - midi);
        if (d < bd) { bd = d; best = n; }
        if (n.string === string && d < od) { od = d; own = n; }
    }
    return own && od <= SAME_STRING ? own : best;
}

export function stringVoice(kind, midi, touch = 1, string = -1) {
    const notes = sets[kind];
    if (!notes || !notes.length) return null;
    const n = nearestNote(notes, midi, string), hard = touch >= HARD_FROM ? 1 : 0;
    const takes = n.layers[Math.min(hard, n.layers.length - 1)];
    const key = kind + n.midi + ':' + n.string + ':' + hard, was = last[key] ?? -1;
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && i === was) i = (i + 1) % takes.length;
    last[key] = i;
    const t = takes[i];
    if (!t || !t.buf) return null;      // (still decoding)
    return { buf: t.buf, rate: Math.pow(2, (midi - n.midi) / 12), at: t.at, gain: t.norm * (hard ? 1 : SOFT_LEVEL) * (LEVEL[kind] ?? 1) };
}
