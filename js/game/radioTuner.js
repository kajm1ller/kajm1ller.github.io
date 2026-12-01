/**
 * js/game/radioTuner.js
 *
 * The car radio's tuner: Ohio's real FM and AM stations (js/game/data/radioStations.json, baked from the FCC's records by
 * tools/buildRadioStations.mjs) heard from where you are, each one its real live feed (server.js /api/radio/:id passes the
 * stream through so the Web Audio graph can take it). See docs/FEATURES.md **The car radio (real Ohio stations)**.
 *
 * How a station comes in (all of it pure, below, and tested in test/unit/radioTuner.test.js):
 *  - `fieldDb`: its signal where you are, in dB above the receiver's noise floor. FM from the ERP and antenna height
 *    (the station's 60 dBu contour is `reach`), falling off steeply past it; AM by groundwave from its power and
 *    frequency, at night on its night power (daytimers sign off), and the clear-channel (class A) stations carried
 *    hundreds of km by skywave, fading in and out. Hills and buildings: a slow +-5 dB shadowing as you move.
 *  - `couplingDb`: how much of it gets through at the frequency you're on: on channel, half a channel off (FM's odd
 *    tenths are the channels; sitting on an even tenth gets both neighbours, garbled), the adjacent channel only when
 *    it's strong, and a strong local transmitter right next to you overloads the front end and turns up all over the dial.
 *  - `mixFor`: what you hear. FM's capture effect (the stronger of two stations on a channel takes it; within a few dB they
 *    fight, flipping back and forth), FM quieting (hiss falls away fast as the signal rises), the stereo blend to mono and
 *    the treble cut on a weak signal, multipath picket-fencing at the fringe; AM's stations simply add up, with a
 *    heterodyne whistle between two on one channel, crackle that grows at night and with lightning, and a narrow band.
 * Between stations: static. A station whose feed is down is dead air: its carrier quiets the static, nothing on it.
 *
 * RadioTuner owns the audio: up to SLOTS live streams at once (the station you're on and the ones bleeding into it), each
 * through clean and overdriven paths into a filter (cutoff, mono blend), plus the static, crackle, whistle and lightning,
 * all into `out()` (game.html: the radio's muffle / level nodes, so outside the car you hear it through the bodywork).
 */

export const BANDS = Object.freeze({
    FM: Object.freeze({ min: 87.9, max: 107.9, step: 0.1, chan: 0.2, unit: 'MHz' }),
    AM: Object.freeze({ min: 530, max: 1700, step: 10, chan: 10, unit: 'kHz' })
});
export const SLOTS = 3;
const NOISE_FLOOR = { FM: 30, AM: 28 };    // dB: a station at the edge of its reach is this far above the noise

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const log10 = Math.log10;

/** Snaps a frequency onto the band's tuning steps. */
export function snapFreq(band, f) {
    const B = BANDS[band];
    const n = Math.round((f - B.min) / B.step);
    const v = B.min + Math.max(0, Math.min(Math.round((B.max - B.min) / B.step), n)) * B.step;
    return band === 'FM' ? Math.round(v * 10) / 10 : Math.round(v);
}
/** "101.5" / "760". */
export const freqLabel = (band, f) => (band === 'FM' ? f.toFixed(1) : String(Math.round(f)));

/** 0 by day, 1 by night (AM stations change power at sunset / sunrise; skywave comes up), smooth over the dusk hour. */
export function nightness(hour) {
    const h = ((hour % 24) + 24) % 24;
    return Math.max(smooth(19.0, 20.3, h), 1 - smooth(5.8, 7.0, h));
}

// ---- deterministic smooth noise (shadowing, multipath, skywave fades) ----
function hash2(ix, iz, seed) {
    let h = (ix * 374761393 + iz * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function valueNoise(x, z, seed) {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz;
}
const seedOf = (st) => { let h = 7; for (const ch of st.id) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; };

/**
 * A station's signal at (x, z) world metres, in dB above the noise floor (<= 0: lost in the noise).
 * @param {object} st  a station from radioStations.json
 * @param {number} night 0..1 (nightness)
 * @param {number} t seconds (skywave fading)
 */
export function fieldDb(st, x, z, night = 0, t = 0) {
    const d = Math.max(0.25, Math.hypot(x - st.x, z - st.z) / 1000);
    const seed = st._seed !== undefined ? st._seed : (st._seed = seedOf(st));
    const shadow = (valueNoise(x / 450, z / 450, seed) - 0.5) * 10;
    if (st.band === 'FM') {
        const r = st.reach;
        const e = d < r ? Math.min(50, 30 * log10(r / d)) : -60 * log10(d / r);
        return e + NOISE_FLOOR.FM + shadow;
    }
    // AM: groundwave by day; at night on the night power (none: a daytimer, off the air), and skywave
    const ground = (r) => (r > 0 ? (d < r ? Math.min(45, 20 * log10(r / d)) : -45 * log10(d / r) - 0.04 * (d - r)) : -Infinity);
    const day = ground(st.reach);
    let nightDb = ground(st.nightReach);
    if (st.nightReach > 0 && d > 120) {
        const fade = (valueNoise(t / 9, 0, seed) - 0.5) * 22 + (valueNoise(t / 1.7, 3, seed) - 0.5) * 8;
        const sky = (st.cls === 'A' ? -10 : -30 + 10 * log10(Math.max(0.25, st.night || 1) / 5)) + fade;
        nightDb = Math.max(nightDb, sky);
    }
    const noiseUp = 8 * night;   // atmospheric noise rises after dark
    if (nightDb === -Infinity) nightDb = -80;
    const e = day + (nightDb - day) * night;
    return e + NOISE_FLOOR.AM + shadow - noiseUp;
}

/** How much of a station `off` away (MHz on FM, kHz on AM) gets through the tuner, in dB (-Infinity: none). */
export function couplingDb(band, off) {
    const o = Math.abs(off);
    if (band === 'FM') {
        const k = Math.round(o * 10);
        return k === 0 ? 0 : k === 1 ? -14 : k === 2 ? -42 : k === 3 ? -58 : -Infinity;
    }
    const k = Math.round(o / 10);
    return k === 0 ? 0 : k === 1 ? -28 : k === 2 ? -48 : -Infinity;
}

/**
 * Every station heard at `freq`, strongest first: [{ st, db (at the tuner, above the noise), sig (its own signal), off }].
 * Includes overload images of a transmitter you're right next to.
 */
export function receive(stations, band, freq, x, z, night = 0, t = 0) {
    const out = [];
    const wide = band === 'FM' ? 1.3 : 60;
    for (const st of stations) {
        if (st.band !== band) continue;
        const off = band === 'FM' ? Math.round((st.freq - freq) * 10) / 10 : st.freq - freq;
        if (Math.abs(off) > wide) continue;
        const sig = fieldDb(st, x, z, night, t);
        if (sig < -10) continue;
        let db = sig + couplingDb(band, off);
        // front-end overload: a big signal (right by its tower) shows up off channel, garbled
        const over = band === 'FM' ? sig - 70 - 8 * Math.abs(off) : sig - 62 - Math.abs(off) / 10 * 4;
        if (over > db) db = over;
        if (db > -8) out.push({ st, db, sig, off, image: over >= sig + couplingDb(band, off) && off !== 0 });
    }
    out.sort((a, b) => b.db - a.db);
    return out;
}

/**
 * What the radio puts out for `heard` (receive's list): the streams and their levels, and the noise.
 * @returns {{ slots: { id, gain, drive }[], hiss, crackle, cutoff, mono, whistle, flutter, fight, quality, lock }}
 */
export function mixFor(band, heard) {
    const m = { slots: [], hiss: 1, crackle: band === 'AM' ? 0.6 : 0, cutoff: band === 'AM' ? 3000 : 9000, mono: band === 'AM', whistle: 0, flutter: 0, fight: 0, quality: 0, lock: null };
    const b = heard[0];
    if (!b || b.db < -6) return m;
    const q = b.db;
    m.quality = clamp01(q / 40);
    const offTune = band === 'FM' ? clamp01(Math.abs(b.off) / 0.1) : clamp01(Math.abs(b.off) / 10);
    if (!offTune && !b.image && q > 6) m.lock = b.st;
    if (band === 'FM') {
        m.hiss = Math.pow(1 - smooth(0, 32, q), 1.6) + offTune * 0.25;
        m.cutoff = 2800 + (15000 - 2800) * smooth(4, 30, q) * (1 - offTune * 0.6);
        m.mono = q < 16 || offTune > 0;
        m.flutter = (1 - smooth(8, 26, q)) * 0.85;
        const drive = Math.min(1, offTune * 0.85 + (1 - smooth(0, 12, q)) * 0.35 + (b.image ? 0.7 : 0));
        m.slots.push({ id: b.st.id, gain: smooth(-4, 14, q), drive });
        const s = heard[1];
        if (s && s.db > -4) {
            const D = q - s.db;
            if (D < 10) {
                m.fight = clamp01(1 - D / 6);
                m.slots.push({ id: s.st.id, gain: (1 - D / 10) * 0.7 * smooth(-4, 10, s.db), drive: Math.min(1, drive + 0.3) });
            }
        }
    } else {
        m.hiss = Math.pow(1 - smooth(0, 36, q), 1.3) * 0.7;
        m.crackle = Math.pow(1 - smooth(-2, 30, q), 1.2);
        m.cutoff = 2200 + 2800 * smooth(5, 30, q);
        let sum = 0;
        for (const h of heard.slice(0, SLOTS)) {
            const g = smooth(-6, 18, h.db) * (h === b ? 1 : 0.85);
            if (g < 0.03) continue;
            sum += g;
            m.slots.push({ id: h.st.id, gain: g, drive: Math.min(1, (1 - smooth(0, 15, h.db)) * 0.45 + (h.image ? 0.6 : 0)) });
        }
        if (sum > 1.2) for (const s of m.slots) s.gain *= 1.2 / sum;
        const co = heard.filter((h) => h.off === 0 && h.db > -2);
        if (co.length > 1 && co[0].db - co[1].db < 20) m.whistle = 0.22 * smooth(-2, 12, co[1].db) * (1 - (co[0].db - co[1].db) / 20);
    }
    return m;
}

/** The next channel with a good signal from `freq` going `dir` (+1 / -1), wrapping round the band; null if none. */
export function seekFrom(stations, band, freq, dir, x, z, night = 0, t = 0) {
    const B = BANDS[band];
    // channels only: FM's odd tenths (87.9, 88.1 ...), AM every 10 kHz
    const chans = [];
    for (let f = B.min; f <= B.max + 1e-6; f += B.chan) chans.push(band === 'FM' ? Math.round(f * 10) / 10 : Math.round(f));
    let i = chans.findIndex((c) => (dir > 0 ? c > freq + 1e-6 : c >= freq - 1e-6));
    if (dir < 0) i = (i < 0 ? chans.length : i) - 1;
    if (i < 0) i = dir > 0 ? 0 : chans.length - 1;
    const strong = new Map();
    for (const st of stations) {
        if (st.band !== band) continue;
        const db = fieldDb(st, x, z, night, t);
        if (db > 14) strong.set(st.freq, Math.max(strong.get(st.freq) || -1e9, db));
    }
    for (let k = 0; k < chans.length; k++) {
        const c = chans[((i + dir * k) % chans.length + chans.length) % chans.length];
        if (strong.has(c)) return c;
    }
    return null;
}

// =====================================================================================================================

function noiseBuffer(ctx, secs, fill) {
    const n = Math.floor(ctx.sampleRate * secs);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    fill(buf.getChannelData(0), ctx.sampleRate);
    return buf;
}

export class RadioTuner {
    /**
     * @param {{ ctx: () => AudioContext | null, out: () => AudioNode | null, url?: string, base?: string }} o
     */
    constructor(o) {
        this.o = Object.assign({ url: '/js/game/data/radioStations.json', base: '/api/radio/', now: '/api/radio-now' }, o);
        this.stations = [];
        this.byId = new Map();
        this.loaded = false;
        this.band = 'FM';
        this.freq = { FM: 101.5, AM: 760 };
        this.active = false;
        this.volume = 0.5;
        this.mix = mixFor('FM', []);
        this.heard = [];
        this.rds = new Map();          // id -> now playing (server's ICY titles)
        this._rdsAt = 0;
        this._tunedAt = 0;
        this._recalc = 0;
        this._g = null;
        this.slots = [];
        this._t = 0;
        this._lastPos = { x: 0, z: 0 };
        this.night = 0;
    }

    load() {
        if (this._loading) return this._loading;
        this._loading = fetch(this.o.url).then((r) => r.json()).then((j) => {
            this.stations = j.stations || [];
            for (const s of this.stations) this.byId.set(s.id, s);
            this.loaded = true;
        }).catch(() => { this.loaded = true; });
        return this._loading;
    }

    // ---- controls ----
    get frequency() { return this.freq[this.band]; }
    setBand(b) { if (BANDS[b] && b !== this.band) { this.band = b; this._tunedAt = this._t; this._recalc = 0; } }
    toggleBand() { this.setBand(this.band === 'FM' ? 'AM' : 'FM'); return this.band; }
    setFreq(f, band = this.band) { this.freq[band] = snapFreq(band, f); if (band === this.band) { this._tunedAt = this._t; this._recalc = 0; } }
    /** One step up / down (FM 0.1 MHz, AM 10 kHz), wrapping round the band. */
    step(dir) {
        const B = BANDS[this.band];
        let f = this.frequency + dir * B.step;
        if (f > B.max + 1e-6) f = B.min; else if (f < B.min - 1e-6) f = B.max;
        this.setFreq(f);
    }
    /** Seek: on to the next channel with a good signal. Returns the frequency, or null when there's nothing. */
    seek(dir) {
        const p = this._lastPos;
        const f = seekFrom(this.stations, this.band, this.frequency, dir, p.x, p.z, this.night, this._t);
        if (f !== null) this.setFreq(f);
        return f;
    }
    setActive(on) {
        on = !!on;
        if (on === this.active) return;
        this.active = on;
        if (!on) for (const s of this.slots) this._unload(s);
        if (this._g) {
            const now = this._g.ctx.currentTime;
            this._g.master.gain.setTargetAtTime(on ? this.volume : 0, now, 0.03);
        }
    }
    setVolume(v) { this.volume = clamp01(v); if (this._g && this.active) this._g.master.gain.setTargetAtTime(this.volume, this._g.ctx.currentTime, 0.03); }
    /** A lightning strike (0..1): a crash on AM, a click on FM. */
    lightning(k = 1) {
        if (!this._g || !this.active) return;
        const g = this._g, now = g.ctx.currentTime, src = g.ctx.createBufferSource();
        src.buffer = g.crashBuf;
        const gain = g.ctx.createGain();
        const peak = (this.band === 'AM' ? 0.9 : 0.12) * k;
        gain.gain.setValueAtTime(peak, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (this.band === 'AM' ? 0.9 : 0.15));
        src.connect(gain); gain.connect(g.master);
        src.start(now, Math.random() * 0.5);
        src.stop(now + 1.2);
        src.onended = () => { try { gain.disconnect(); } catch (e) { /* */ } };
    }

    /** What the display shows. */
    info() {
        const m = this.mix, st = m.lock;
        const bars = Math.round(clamp01(m.quality * 1.15) * 5);
        return {
            band: this.band, freq: this.frequency, label: freqLabel(this.band, this.frequency), unit: BANDS[this.band].unit,
            station: st ? { id: st.id, call: st.call, city: st.city, state: st.state, name: st.name, desc: st.desc } : null,
            rds: st && this.band === 'FM' && m.quality > 0.35 ? (this.rds.get(st.id) || '') : '',
            bars, stereo: this.band === 'FM' && !m.mono && !!st, signal: m.quality,
            loading: !!(st && this.slots.some((s) => s.id === st.id && !s.ready && !s.failed)),
            dead: !!(st && this.slots.some((s) => s.id === st.id && s.failed))
        };
    }

    // ---- audio ----
    _graph() {
        if (this._g) return this._g;
        const ctx = this.o.ctx && this.o.ctx();
        const dest = ctx && this.o.out && this.o.out();
        if (!ctx || !dest) return null;
        const g = { ctx };
        g.master = ctx.createGain(); g.master.gain.value = 0;
        g.master.connect(dest);
        // the stations: into the IF filter (treble cut, mono blend), then the band's low cut
        g.bus = ctx.createGain();
        g.lp = ctx.createBiquadFilter(); g.lp.type = 'lowpass'; g.lp.Q.value = 0.5; g.lp.frequency.value = 9000;
        g.lp2 = ctx.createBiquadFilter(); g.lp2.type = 'lowpass'; g.lp2.Q.value = 0.5; g.lp2.frequency.value = 9000;
        g.hp = ctx.createBiquadFilter(); g.hp.type = 'highpass'; g.hp.frequency.value = 60;
        g.bus.connect(g.lp); g.lp.connect(g.lp2); g.lp2.connect(g.hp); g.hp.connect(g.master);
        g.shaperCurve = (() => {
            const n = 1024, c = new Float32Array(n);
            for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * 6) * 0.8 + (Math.random() - 0.5) * 0.02; }
            return c;
        })();
        // static: FM's hiss (bright, broadband), AM's crackle (pops on brown noise)
        const white = noiseBuffer(ctx, 2.3, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
        g.hissSrc = ctx.createBufferSource(); g.hissSrc.buffer = white; g.hissSrc.loop = true;
        g.hissHp = ctx.createBiquadFilter(); g.hissHp.type = 'highpass'; g.hissHp.frequency.value = 250;
        g.hissLp = ctx.createBiquadFilter(); g.hissLp.type = 'lowpass'; g.hissLp.frequency.value = 11000;
        g.hiss = ctx.createGain(); g.hiss.gain.value = 0;
        g.hissSrc.connect(g.hissHp); g.hissHp.connect(g.hissLp); g.hissLp.connect(g.hiss); g.hiss.connect(g.master);
        const crackle = noiseBuffer(ctx, 3.7, (d, sr) => {
            let b = 0;
            for (let i = 0; i < d.length; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = b * 3.5; }
            for (let k = 0; k < 140; k++) {        // pops and ticks
                const at = Math.floor(Math.random() * (d.length - sr * 0.01)), len = Math.floor(sr * (0.0005 + Math.random() * 0.006)), amp = 0.3 + Math.random() * 0.9;
                for (let j = 0; j < len; j++) d[at + j] += amp * (Math.random() * 2 - 1) * (1 - j / len);
            }
        });
        g.crackSrc = ctx.createBufferSource(); g.crackSrc.buffer = crackle; g.crackSrc.loop = true;
        g.crackLp = ctx.createBiquadFilter(); g.crackLp.type = 'lowpass'; g.crackLp.frequency.value = 3800;
        g.crackle = ctx.createGain(); g.crackle.gain.value = 0;
        g.crackSrc.connect(g.crackLp); g.crackLp.connect(g.crackle); g.crackle.connect(g.master);
        g.crashBuf = noiseBuffer(ctx, 1.8, (d) => { for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.02 ? 1 : 0.45); });
        // heterodyne whistle (two AM stations on one channel)
        g.osc = ctx.createOscillator(); g.osc.type = 'sine'; g.osc.frequency.value = 420;
        g.whistle = ctx.createGain(); g.whistle.gain.value = 0;
        g.osc.connect(g.whistle); g.whistle.connect(g.master);
        g.hissSrc.start(); g.crackSrc.start(); g.osc.start();
        this._g = g;
        for (let i = 0; i < SLOTS; i++) this.slots.push(this._makeSlot(g));
        g.master.gain.value = this.active ? this.volume : 0;
        return g;
    }

    _makeSlot(g) {
        const a = new Audio();
        a.preload = 'none';
        const s = { audio: a, id: null, ready: false, failed: false, failedAt: 0, want: 0, src: null };
        s.src = g.ctx.createMediaElementSource(a);
        s.clean = g.ctx.createGain(); s.clean.gain.value = 0;
        s.shaper = g.ctx.createWaveShaper(); s.shaper.curve = g.shaperCurve; s.shaper.oversample = 'none';
        s.dirty = g.ctx.createGain(); s.dirty.gain.value = 0;
        s.src.connect(s.clean); s.clean.connect(g.bus);
        s.src.connect(s.shaper); s.shaper.connect(s.dirty); s.dirty.connect(g.bus);
        a.addEventListener('playing', () => { if (s.id) { s.ready = true; s.failed = false; } });
        const fail = () => { if (s.id && !s.ready) { s.failed = true; s.failedAt = this._t; } };
        a.addEventListener('error', fail);
        a.addEventListener('ended', () => { if (s.id) { s.ready = false; s.failed = true; s.failedAt = this._t; } });
        return s;
    }

    _load(s, id) {
        s.id = id; s.ready = false; s.failed = false; s.want = this._t;
        s.audio.src = this.o.base + encodeURIComponent(id);
        s.audio.play().catch(() => { /* error event marks it */ });
    }

    _unload(s) {
        if (!s.id) return;
        s.id = null; s.ready = false; s.failed = false;
        try { s.audio.pause(); s.audio.removeAttribute('src'); s.audio.load(); } catch (e) { /* */ }
        if (this._g) { const now = this._g.ctx.currentTime; s.clean.gain.setTargetAtTime(0, now, 0.02); s.dirty.gain.setTargetAtTime(0, now, 0.02); }
    }

    /**
     * Every frame. @param {{ x: number, z: number, hour: number }} p (where the car is, the game clock's hour)
     */
    update(dt, p) {
        this._t += dt;
        this._lastPos.x = p.x; this._lastPos.z = p.z;
        this.night = nightness(p.hour === undefined ? 12 : p.hour);
        if (!this.active) return;
        if (!this.loaded) { this.load(); }
        const g = this._graph();
        if (!g) return;
        // who's heard: ten times a second (and straight after tuning)
        this._recalc -= dt;
        if (this._recalc <= 0) {
            this._recalc = 0.1;
            this.heard = receive(this.stations, this.band, this.frequency, p.x, p.z, this.night, this._t);
            this.mix = mixFor(this.band, this.heard);
        }
        const m = this.mix, now = g.ctx.currentTime, tc = 0.03;

        // streams: load the wanted ones once the dial has rested a moment, keep recent ones a while, drop the rest
        const settled = this._t - this._tunedAt > 0.15;
        for (const w of m.slots) {
            let s = this.slots.find((x) => x.id === w.id);
            if (s) { s.want = this._t; if (s.failed && this._t - s.failedAt > 30) this._load(s, w.id); continue; }
            if (!settled) continue;
            s = this.slots.filter((x) => !m.slots.some((y) => y.id === x.id)).sort((a, b) => (a.id ? a.want : -1) - (b.id ? b.want : -1))[0];
            if (s) this._load(s, w.id);
        }
        for (const s of this.slots) if (s.id && this._t - s.want > 8) this._unload(s);

        // multipath (FM at the fringe): deep, quick dips as the car moves through the standing-wave pattern
        const mainId = m.slots[0] && m.slots[0].id;
        let dip = 0;
        if (m.flutter > 0 && mainId) {
            const st = this.byId.get(mainId);
            const n = valueNoise(p.x / 2.4, p.z / 2.4, (st && st._seed) || 1);
            dip = m.flutter * clamp01(1 - n / 0.32);
        }
        // two stations fighting for a channel: it flips between them
        let flip = 0;
        if (m.fight > 0) flip = m.fight * clamp01((valueNoise(this._t * 3.1, p.x / 40, 77) - 0.35) * 3);

        let carrier = 0;   // a station's carrier (even one with its feed down) quiets the static
        for (const s of this.slots) {
            const w = m.slots.find((x) => x.id === s.id);
            let gain = 0, drive = 0;
            if (w && s.ready) {
                gain = w.gain; drive = w.drive;
                if (s.id === mainId) gain *= (1 - dip) * (1 - flip * 0.75);
                else if (this.band === 'FM') gain *= 0.25 + flip;
            }
            s.clean.gain.setTargetAtTime(gain * (1 - drive), now, tc);
            s.dirty.gain.setTargetAtTime(gain * drive * 0.55, now, tc);
        }
        if (mainId) carrier = 1;
        const hiss = Math.min(1, m.hiss + dip * 0.8 + (carrier ? 0 : 0.1));
        g.hiss.gain.setTargetAtTime((this.band === 'FM' ? 0.16 : 0.07) * hiss, now, tc);
        g.crackle.gain.setTargetAtTime(this.band === 'AM' ? 0.11 * Math.min(1.4, m.crackle + this.night * 0.25) : 0, now, 0.05);
        g.hissLp.frequency.setTargetAtTime(this.band === 'FM' ? 11000 : 4200, now, 0.05);
        g.whistle.gain.setTargetAtTime(m.whistle * 0.12, now, 0.1);
        g.osc.frequency.setTargetAtTime(300 + valueNoise(this._t * 0.15, 0, 5) * 700, now, 0.3);
        g.lp.frequency.setTargetAtTime(m.cutoff, now, 0.05);
        g.lp2.frequency.setTargetAtTime(m.cutoff * 1.1, now, 0.05);
        g.hp.frequency.setTargetAtTime(this.band === 'AM' ? 140 : 50, now, 0.05);
        const ch = m.mono ? 1 : 2;
        if (g.lp.channelCount !== ch) { g.lp.channelCountMode = 'explicit'; g.lp.channelCount = ch; }

        // RDS: what's playing on the station you're locked onto (FM, a good signal)
        if (m.lock && this.band === 'FM' && this._t - this._rdsAt > 8 && this.o.now) {
            this._rdsAt = this._t;
            const id = m.lock.id;
            fetch(`${this.o.now}?ids=${encodeURIComponent(id)}`).then((r) => r.json()).then((j) => { if (j[id]) this.rds.set(id, j[id]); }).catch(() => {});
        }
    }

    stats() {
        return {
            band: this.band, freq: this.frequency, active: this.active, stations: this.stations.length,
            heard: this.heard.slice(0, 5).map((h) => `${h.st.call} ${freqLabel(h.st.band, h.st.freq)} ${h.db.toFixed(1)}dB${h.image ? ' (image)' : ''}`),
            slots: this.slots.map((s) => (s.id ? `${s.id}${s.ready ? '' : s.failed ? ' (dead)' : ' (loading)'}` : '-')),
            mix: { hiss: +this.mix.hiss.toFixed(2), cutoff: Math.round(this.mix.cutoff), mono: this.mix.mono, fight: +this.mix.fight.toFixed(2), flutter: +this.mix.flutter.toFixed(2) }
        };
    }
}
