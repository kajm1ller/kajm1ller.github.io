/**
 * Kaj Simulator - the drum sequencer: bars of hits, played on the kit in the living room, filled by hand or from a
 * Songsterr drum part (no DOM: drumSeqUI.js is its screen).
 *
 * A song is { name, swing, loop, div, bars: [{ ts: [beats, note], bpm? (changes here, carries on), hits: [[pos, note, vel]...] }] }:
 * pos is whole notes into the bar, note a drum number (drumSamples.js DRUM_MAP), vel 0..1.2.
 */
import { measureOrder, validTs, swingOffset, BPM_RANGE } from './guitar.js';
import { trackKind, noteVelocity } from './band.js';

export const DRUM_SEQ_KEY = 'kajsim.drums.v1', DRUM_SONGS_KEY = 'kajsim.drums.songs.v1';
export const DRUM_DIVS = [8, 12, 16, 24, 32, 48];
const MAX_BARS = 5000, DEFAULT_VEL = 0.85;

/** The grid's rows, top to bottom as a drummer reads them. */
export const DRUM_ROWS = [
    [49, 'Crash'], [97, 'Crash, choked'], [57, 'Crash 2'], [98, 'Crash 2, choked'], [55, 'Splash'], [95, 'Splash, choked'], [52, 'China'], [96, 'China, choked'],
    [51, 'Ride'], [93, 'Ride edge'], [59, 'Ride 2'], [126, 'Ride 3'], [53, 'Ride bell'], [127, 'Ride bell 2'], [94, 'Ride, choked'],
    [46, 'Hat open'], [92, 'Hat half'], [42, 'Hat closed'], [44, 'Hat pedal'],
    [54, 'Tambourine'], [56, 'Cowbell'], [99, 'Cowbell low'], [100, 'Cowbell low tip'], [101, 'Cowbell tip'], [102, 'Cowbell high'], [103, 'Cowbell high tip'],
    [50, 'High tom'], [48, 'High-mid tom'], [47, 'Mid tom'], [45, 'Low tom'], [43, 'Floor tom'], [41, 'Low floor tom'],
    [38, 'Snare'], [40, 'Snare 2'], [91, 'Rim shot'], [39, 'Clap'], [37, 'Side stick'], [31, 'Side stick 2'], [36, 'Kick'], [35, 'Kick 2']
];
const BASIC_ROWS = new Set([49, 51, 46, 42, 50, 47, 43, 38, 36]);
/** The rows for a song: the basic kit, and anything else it uses (a number the list doesn't have gets a row too). */
export function rowsFor(song) {
    const used = new Set();
    for (const b of song.bars) for (const h of b.hits) used.add(h[1]);
    const known = DRUM_ROWS.filter(([n]) => BASIC_ROWS.has(n) || used.has(n));
    const listed = new Set(DRUM_ROWS.map(([n]) => n));
    return [...[...used].filter((n) => !listed.has(n)).sort((a, b) => a - b).map((n) => [n, `Drum ${n}`]), ...known];
}

export const emptyDrumSong = (name = 'New beat') => ({ name, swing: 0, loop: true, div: 16, bars: [{ ts: [4, 4], bpm: 120, hits: [] }] });

/** Whatever came from storage or a file, made safe to play. */
export function normalizeDrumSong(o) {
    const out = emptyDrumSong(typeof (o && o.name) === 'string' ? o.name.slice(0, 120) : undefined);
    if (!o || typeof o !== 'object') return out;
    out.swing = o.swing === 8 || o.swing === 16 ? o.swing : 0;
    out.loop = o.loop !== false;
    if (DRUM_DIVS.includes(o.div)) out.div = o.div;
    if (Array.isArray(o.bars) && o.bars.length) {
        out.bars = o.bars.slice(0, MAX_BARS).map((b) => {
            const ts = b && validTs(b.ts) ? [b.ts[0], b.ts[1]] : [4, 4], L = ts[0] / ts[1], bar = { ts, hits: [] };
            if (b && Number.isFinite(b.bpm)) bar.bpm = Math.max(BPM_RANGE[0], Math.min(BPM_RANGE[1], b.bpm));
            if (b && Array.isArray(b.hits)) {
                for (const h of b.hits) {
                    if (Array.isArray(h) && h[0] >= 0 && h[0] < L && Number.isInteger(h[1]) && h[1] >= 0 && h[1] < 128) bar.hits.push([+h[0], h[1], Number.isFinite(h[2]) ? Math.max(0.05, Math.min(1.2, h[2])) : DEFAULT_VEL]);
                }
            }
            bar.hits.sort((x, y) => x[0] - y[0]);
            return bar;
        });
        if (!out.bars[0].bpm) out.bars[0].bpm = 120;
    }
    return out;
}

const onLine = (pos, d) => Math.abs(pos * d - Math.round(pos * d)) <= 0.02;
/** The grid for a song: the coarsest with nearly every hit on a line (a bar with more in it gets its own: `barDiv`). */
export function bestDiv(bars) {
    let total = 0;
    const off = DRUM_DIVS.map(() => 0);
    for (const b of bars) for (const [pos] of b.hits) { total++; DRUM_DIVS.forEach((d, i) => { if (!onLine(pos, d)) off[i]++; }); }
    const i = DRUM_DIVS.findIndex((_, k) => off[k] <= total * 0.01);
    return i < 0 ? DRUM_DIVS[DRUM_DIVS.length - 1] : DRUM_DIVS[i];
}

/** The grid a bar is shown on: the song's if every hit in it is on a line, else the coarsest that has them (else the finest). */
export function barDiv(bar, base) {
    const fits = (d) => bar.hits.every((h) => onLine(h[0], d));
    if (fits(base)) return base;
    return DRUM_DIVS.find((d) => d > base && fits(d)) || DRUM_DIVS.find(fits) || DRUM_DIVS[DRUM_DIVS.length - 1];
}

/** A Songsterr drum part as a song: repeats played out, each measure's signature, tempo changes on their bars. */
export function tabToDrumSong(track, name) {
    if (!track || !Array.isArray(track.measures) || !track.measures.length) throw new Error('no measures in it');
    const tempos = (track.automations && Array.isArray(track.automations.tempo) ? track.automations.tempo : []).filter((x) => x && x.bpm > 0);
    const tempoAt = new Map();
    for (const x of tempos.slice(1)) if (!tempoAt.has(x.measure)) tempoAt.set(x.measure, x.bpm);
    const sigOf = [];
    track.measures.forEach((m, i) => { sigOf[i] = validTs(m.signature) ? m.signature : i ? sigOf[i - 1] : [4, 4]; });
    const bars = [];
    for (const mi of measureOrder(track)) {
        const ts = sigOf[mi], L = ts[0] / ts[1], bar = { ts: [ts[0], ts[1]], hits: [] }, seen = new Set();
        if (!bars.length) bar.bpm = tempos.length ? tempos[0].bpm : 120;
        if (tempoAt.has(mi)) bar.bpm = tempoAt.get(mi);
        for (const v of (track.measures[mi].voices || []).slice(0, 4)) {
            let pos = 0;
            for (const b of v.beats || []) {
                const len = Array.isArray(b.duration) && b.duration[1] > 0 ? b.duration[0] / b.duration[1] : 0.25;
                if (b.graceNote) continue;
                if (!b.rest && pos < L - 1e-9) {
                    for (const n of b.notes || []) {
                        const key = pos.toFixed(5) + ':' + n.fret;
                        if (n.rest || n.tie || !Number.isInteger(n.fret) || seen.has(key)) continue;
                        seen.add(key);
                        bar.hits.push([Math.round(pos * 1e5) / 1e5, n.fret, noteVelocity(b, n)]);
                    }
                }
                pos += len;
            }
        }
        bars.push(bar);
    }
    const song = normalizeDrumSong({ name, swing: 0, loop: true, bars });
    song.div = bestDiv(song.bars);
    return song;
}

/** The drum part among parsed Songsterr parts (or null). */
export const findDrumTrack = (tracks) => tracks.find((t) => trackKind(t) === 'drums' && t.measures.some((m) => (m.voices || []).some((v) => (v.beats || []).some((b) => !b.rest)))) || null;

export class DrumSequencer {
    /**
     * @param {object} o { audio() -> AudioContext, hit(note, vel, t), storage }
     */
    constructor(o) {
        this.o = o;
        this.storage = o.storage !== undefined ? o.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
        this.playing = false;
        this.Q = null;
        this.onChange = null;
        let saved = null;
        try { saved = this.storage && JSON.parse(this.storage.getItem(DRUM_SEQ_KEY)); } catch (e) { /* none */ }
        this.song = normalizeDrumSong(saved || emptyDrumSong());
    }

    save() { try { if (this.storage) this.storage.setItem(DRUM_SEQ_KEY, JSON.stringify(this.song)); return true; } catch (e) { return false; } }
    _changed() { this.save(); if (this.onChange) this.onChange(); }

    // ---------------------------------------------------------------- saved songs
    _songs() { try { return (this.storage && JSON.parse(this.storage.getItem(DRUM_SONGS_KEY))) || {}; } catch (e) { return {}; } }
    songNames() { return Object.keys(this._songs()).sort(); }
    /** Saves `song` (default the one loaded) under its name. False if there's no room. */
    saveSong(name, song = this.song) {
        const all = this._songs();
        all[name] = { ...song, name };
        try { if (!this.storage) return false; this.storage.setItem(DRUM_SONGS_KEY, JSON.stringify(all)); } catch (e) { return false; }
        if (song === this.song) { this.song.name = name; this._changed(); }
        return true;
    }
    loadSong(name) { const s = this._songs()[name]; if (s) this.setSong(s); return !!s; }
    deleteSong(name) { const all = this._songs(); delete all[name]; try { if (this.storage) this.storage.setItem(DRUM_SONGS_KEY, JSON.stringify(all)); } catch (e) { /* */ } }
    setSong(s) { this.stop(); this.song = normalizeDrumSong(s); this._changed(); }

    // ---------------------------------------------------------------- editing
    /** The tempo a bar plays at (the last change at or before it). */
    bpmAt(i) { for (let k = Math.min(i, this.song.bars.length - 1); k >= 0; k--) if (this.song.bars[k].bpm) return this.song.bars[k].bpm; return 120; }
    /** Turns the cell (column `col` of `div` per whole note) for a drum on or off in bar i. */
    toggle(i, col, note, div = this.song.div) {
        const b = this.song.bars[i];
        if (!b) return;
        const had = b.hits.filter((h) => h[1] === note && Math.round(h[0] * div) === col);
        if (had.length) b.hits = b.hits.filter((h) => !had.includes(h));
        else if (col / div < b.ts[0] / b.ts[1]) { b.hits.push([col / div, note, DEFAULT_VEL]); b.hits.sort((x, y) => x[0] - y[0]); }
        this._changed();
    }
    addBar(after, copy = false) {
        const src = this.song.bars[after] || this.song.bars[this.song.bars.length - 1];
        this.song.bars.splice(after + 1, 0, { ts: [src.ts[0], src.ts[1]], hits: copy ? src.hits.map((h) => [...h]) : [] });
        this._changed();
    }
    removeBar(i) {
        const bars = this.song.bars;
        if (bars.length < 2) { bars[0].hits = []; this._changed(); return; }
        const was = this.bpmAt(i), [gone] = bars.splice(i, 1);
        // (a tempo set on it still holds for the bars after it; the first bar must have one)
        if (gone.bpm && bars[i] && !bars[i].bpm && i > 0) bars[i].bpm = was;
        if (!bars[0].bpm) bars[0].bpm = was;
        this._changed();
    }
    setBpm(i, bpm) { const b = this.song.bars[i]; if (b && Number.isFinite(bpm)) { b.bpm = Math.max(BPM_RANGE[0], Math.min(BPM_RANGE[1], bpm)); this._changed(); } }
    setTs(i, ts) {
        const b = this.song.bars[i];
        if (!b || !validTs(ts)) return;
        b.ts = [ts[0], ts[1]];
        b.hits = b.hits.filter((h) => h[0] < ts[0] / ts[1]);
        this._changed();
    }

    // ---------------------------------------------------------------- playing
    /** Plays from bar `from`, scheduled ahead on the audio clock. */
    start(from = 0) {
        const ctx = this.o.audio();
        if (!ctx) return false;
        const bar = Math.max(0, Math.min(from, this.song.bars.length - 1));
        this.Q = { bar, idx: 0, at: ctx.currentTime + 0.08, bpm: this.bpmAt(bar), marks: [] };
        this._enterBar();
        this.playing = true;
        clearInterval(this._timer);
        this._timer = setInterval(() => this._schedule(), 25);
        this._schedule();
        return true;
    }
    stop() {
        clearInterval(this._timer);
        this._timer = 0;
        this.playing = false;
        this.Q = null;
    }
    _enterBar() {
        const Q = this.Q, b = this.song.bars[Q.bar];
        if (b.bpm) Q.bpm = b.bpm;
        Q.marks.push({ at: Q.at, bar: Q.bar, bpm: Q.bpm });
        if (Q.marks.length > 8) Q.marks.shift();
    }
    _schedule() {
        const Q = this.Q, ctx = this.o.audio();
        if (!Q || !ctx) return;
        const until = ctx.currentTime + 0.12;
        for (;;) {
            const b = this.song.bars[Q.bar];
            if (!b) { this.stop(); return; }           // (a bar removed while it played)
            const sec = 240 / Q.bpm;
            while (Q.idx < b.hits.length) {
                const h = b.hits[Q.idx], t = Q.at + (h[0] + swingOffset(h[0], this.song.swing)) * sec;
                if (t >= until) return;
                this.o.hit(h[1], h[2], Math.max(t, ctx.currentTime));
                Q.idx++;
            }
            const end = Q.at + (b.ts[0] / b.ts[1]) * sec;
            if (end >= until) return;
            Q.at = end;
            Q.idx = 0;
            Q.bar++;
            if (Q.bar >= this.song.bars.length) {
                if (!this.song.loop) { this.stop(); if (this.onChange) this.onChange(); return; }
                Q.bar = 0;
                Q.bpm = this.bpmAt(0);
            }
            this._enterBar();
        }
    }
    /** Where playing has got to: { bar, pos (whole notes into it) }, or null. */
    position() {
        const Q = this.Q, ctx = this.o.audio();
        if (!Q || !ctx) return null;
        const now = ctx.currentTime;
        for (let i = Q.marks.length - 1; i >= 0; i--) {
            const m = Q.marks[i];
            if (m.at <= now) return { bar: m.bar, pos: (now - m.at) * m.bpm / 240 };
        }
        return { bar: Q.marks[0].bar, pos: 0 };
    }
}
