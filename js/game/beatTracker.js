/**
 * js/game/beatTracker.js
 *
 * Where the beats are in a radio song, so the driver can tap along (carInterior.js). Each song is decoded once
 * (fetch + decodeAudioData) and analysed off its samples, so the beat grid is locked to the song's own clock
 * (`audio.currentTime`) instead of guessed from a live signal:
 *   - onsets: the low end's energy in 10 ms frames, and how sharply it jumps (kick drums, bass notes)
 *   - tempo: the lag (70..180 BPM) at which the onset curve best matches itself (autocorrelation), with a mild
 *     preference for 90..130 BPM so a song isn't counted at double / half speed
 *   - phase: the offset whose comb of beats lands on the most onset energy
 *   - confidence: how much the best lag stands out; a song without a clear beat gets no tapping
 * The analysis functions are pure (test/unit/beatTracker.test.js); RadioBeats does the loading and caching.
 */

export const BEAT_FPS = 100;                  // onset curve frames per second
const ANALYSIS_RATE = 11025;                  // songs are decoded at this rate for the analysis
const MIN_BPM = 70, MAX_BPM = 180;

/**
 * Onset strength curve (BEAT_FPS frames per second) of mono samples: the rise in low-passed energy.
 * @param {Float32Array} samples
 * @param {number} sampleRate
 */
export function onsetEnvelope(samples, sampleRate) {
    const hop = Math.max(1, Math.round(sampleRate / BEAT_FPS));
    const n = Math.floor(samples.length / hop);
    const env = new Float32Array(n);
    // one-pole low-pass at ~180 Hz: the kick and the bass carry the beat
    const a = Math.exp(-2 * Math.PI * 180 / sampleRate);
    let lp = 0, prev = 0;
    for (let f = 0; f < n; f++) {
        let e = 0;
        const s0 = f * hop;
        for (let i = 0; i < hop; i++) {
            lp = a * lp + (1 - a) * samples[s0 + i];
            e += lp * lp;
        }
        const le = Math.log(1e-9 + e / hop);
        env[f] = Math.max(0, le - prev);
        prev = le;
    }
    // take out the slow trend so loud passages don't dominate
    const out = new Float32Array(n);
    const W = 40;
    let sum = 0;
    for (let f = 0; f < n; f++) {
        sum += env[f];
        if (f >= W) sum -= env[f - W];
        const mean = sum / Math.min(f + 1, W);
        out[f] = Math.max(0, env[f] - mean);
    }
    return out;
}

/**
 * Tempo and phase of an onset curve: { period (s), phase (s, the first beat), bpm, confidence }.
 * @param {Float32Array} env from onsetEnvelope
 * @param {number} [fps]
 */
export function estimateBeat(env, fps = BEAT_FPS) {
    const n = env.length;
    const minLag = Math.round(fps * 60 / MAX_BPM), maxLag = Math.round(fps * 60 / MIN_BPM);
    if (n < maxLag * 4) return null;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += env[i];
    mean /= n;
    // autocorrelation at each candidate lag, and its multiples (for the comb below)
    const COMB = 4;
    const top = Math.min(n - 1, maxLag * COMB + 2);
    const ac = new Float32Array(top + 1);
    for (let lag = 1; lag <= top; lag++) {
        let s = 0;
        for (let i = 0; i + lag < n; i++) s += (env[i] - mean) * (env[i + lag] - mean);
        ac[lag] = s / (n - lag);
    }
    let ac0 = 0;
    for (let i = 0; i < n; i++) ac0 += (env[i] - mean) * (env[i] - mean);
    ac0 /= n;
    let best = -Infinity, bestLag = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
        const bpm = 60 * fps / lag;
        // a broad preference for the usual pop / rock range (log-Gaussian round 115 BPM)
        const pref = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.6, 2));
        // a true beat repeats at 2, 3, 4 beats too; a 3-half-beat or 2-beat lag only partly does
        let comb = 0;
        for (let k = 1; k <= COMB; k++) { const L = k * lag; if (L <= top) comb += Math.max(0, Math.max(ac[L], ac[L - 1] || 0, ac[L + 1] || 0)) / k; }
        const score = comb * (0.6 + 0.4 * pref);
        if (score > best) { best = score; bestLag = lag; }
    }
    if (!(best > 0)) return null;
    // refine the lag between frames (parabola through the peak)
    const y0 = ac[bestLag - 1], y1 = ac[bestLag], y2 = ac[bestLag + 1];
    const den = y0 - 2 * y1 + y2;
    const lagF = bestLag + (Math.abs(den) > 1e-12 ? 0.5 * (y0 - y2) / den : 0);
    // how much of the curve repeats at that lag (noise: ~0; a steady kick: 0.3 and up)
    const confidence = ac[bestLag] / (ac0 + 1e-12);

    // phase: the offset whose comb of beats collects the most onset energy
    const steps = Math.max(8, Math.round(lagF));
    let bestPhase = 0, bestSum = -Infinity;
    for (let k = 0; k < steps; k++) {
        const off = (k / steps) * lagF;
        let s = 0;
        for (let t = off; t < n; t += lagF) {
            const i = Math.round(t);
            if (i < n) s += env[i] + 0.5 * ((env[i - 1] || 0) + (env[i + 1] || 0));
        }
        if (s > bestSum) { bestSum = s; bestPhase = off; }
    }
    // refine: find the actual onset near each predicted beat and fit a straight line through them (a period
    // a fraction of a percent out would drift a whole beat over a song)
    let per = lagF, ph = bestPhase;
    for (let pass = 0; pass < 3; pass++) {
        let sk = 0, st = 0, skk = 0, skt = 0, m = 0;
        const win = Math.max(2, Math.round(per * 0.15));
        for (let k = 0; ph + k * per < n; k++) {
            const c = Math.round(ph + k * per);
            let bi = -1, bv = 0;
            for (let i = Math.max(1, c - win); i <= Math.min(n - 2, c + win); i++) {
                if (env[i] > bv && env[i] >= env[i - 1] && env[i] >= env[i + 1]) { bv = env[i]; bi = i; }
            }
            if (bi < 0 || bv < mean * 2) continue;
            sk += k; st += bi; skk += k * k; skt += k * bi; m++;
        }
        if (m < 8) break;
        const d = m * skk - sk * sk;
        if (Math.abs(d) < 1e-9) break;
        const slope = (m * skt - sk * st) / d;
        if (!(slope > per * 0.9 && slope < per * 1.1)) break;
        per = slope;
        ph = (st - slope * sk) / m;
    }
    ph = ((ph % per) + per) % per;
    const period = per / fps;
    return { period, phase: ph / fps, bpm: 60 / period, confidence };
}

/** Where `time` (s) is in the beat grid: { beat (index), frac (0..1 through it) }. */
export function beatAt(grid, time) {
    if (!grid) return null;
    const x = (time - grid.phase) / grid.period;
    const beat = Math.floor(x);
    return { beat, frac: x - beat };
}

/**
 * Loads and analyses radio songs (once each, one at a time) and answers where the beat is in the playing one.
 */
export class RadioBeats {
    constructor() {
        this.grids = new Map();      // url -> grid | null (no clear beat) | 'pending'
        this._queue = Promise.resolve();
        this.minConfidence = 0.1;      // (the radio: hip-hop ~0.12-0.3, a jazz ballad none, a loose live band < 0.1)
    }

    /** Starts analysing `url` if it hasn't been (needs an AudioContext for decoding). */
    prepare(url, ctx) {
        if (!url || this.grids.has(url) || typeof fetch !== 'function') return;
        this.grids.set(url, 'pending');
        this._queue = this._queue.then(async () => {
            try {
                const buf = await (await fetch(url, { priority: 'low' })).arrayBuffer();   // (behind anything the game is waiting on)
                // decoded (off the main thread) at 11 kHz: plenty for kick drums, a quarter of the samples
                const OAC = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : null;
                const dec = OAC ? new OAC(1, 1, ANALYSIS_RATE) : ctx;
                if (!dec) throw new Error('no audio context');
                const audio = await dec.decodeAudioData(buf);
                const sr = audio.sampleRate;
                const len = Math.min(audio.length, Math.round(sr * 180));   // ~3 minutes is enough for the tempo
                const chans = [];
                for (let c = 0; c < audio.numberOfChannels; c++) chans.push(audio.getChannelData(c).slice(0, len));
                // the mixing and scanning happen in a worker, so starting a song never holds up a frame
                const grid = await this._analyse(chans, sr);
                this.grids.set(url, grid && grid.confidence >= this.minConfidence ? grid : null);
            } catch (err) {
                this.grids.set(url, null);
            }
        });
    }

    /** Beat grid of channel data, in a worker when there is one (inline otherwise). */
    _analyse(chans, sr) {
        if (!this._worker && typeof Worker !== 'undefined') {
            try {
                this._worker = new Worker(new URL('./beatTracker.js', import.meta.url), { type: 'module' });
            } catch (e) { this._worker = false; }
        }
        if (!this._worker) return Promise.resolve(analyseChannels(chans, sr));
        return new Promise((resolve) => {
            const id = (this._jobId = (this._jobId || 0) + 1);
            const onMsg = (e) => {
                if (!e.data || e.data.id !== id) return;
                this._worker.removeEventListener('message', onMsg);
                resolve(e.data.grid);
            };
            this._worker.addEventListener('message', onMsg);
            this._worker.postMessage({ id, chans, sr }, chans.map((c) => c.buffer));
        });
    }

    /** The beat grid of `url` once it's ready (null: none / not yet). */
    grid(url) {
        const g = this.grids.get(url);
        return g && g !== 'pending' ? g : null;
    }
}

/** Mixes channels to mono and finds the beat grid. */
export function analyseChannels(chans, sr) {
    const len = chans.length ? chans[0].length : 0;
    const mono = new Float32Array(len);
    for (const d of chans) for (let i = 0; i < len; i++) mono[i] += d[i] / chans.length;
    return estimateBeat(onsetEnvelope(mono, sr));
}

// Loaded as a worker (RadioBeats._analyse): analyse what's posted and send the grid back
if (typeof window === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof importScripts === 'function') {
    self.onmessage = (e) => {
        const { id, chans, sr } = e.data || {};
        let grid = null;
        try { grid = analyseChannels(chans, sr); } catch (err) { grid = null; }
        self.postMessage({ id, grid });
    };
}
