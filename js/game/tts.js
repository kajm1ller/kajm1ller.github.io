/**
 * js/game/tts.js
 *
 * Everyone's voices: Kitten TTS (micro), made on the server (server.js /api/tts, kokoroTts.js) and played here through the game's
 * own audio (so the drug / drunk effects, the mute and the vlog recordings all have them, and they come from where the
 * person is). `KOKORO.ok`: true once the server says it has the model, false if it never will (a static host, no
 * kokoro-js): then npcVoice.js / phoneCall.js / vlogRecorder.js use the old voices. test/unit/tts.test.js.
 *
 *   ttsVoiceFor(seed, female)   someone's voice for good: { voice, speed, detune }
 *   roleVoice(who, seed, female)  the phone line's / police radio's: the operator always her, callers and units never
 *   ttsUrl(text, V, priority)   the WAV for a line
 *   TtsPlayer                   plays a line (in sentences: the first is heard while the rest are made) into a node
 */

// People's voices: Kitten TTS's (made live in ~0.1 s; capitalised names) and Kokoro's English ones (better, but slow to make:
// their street talk and small talk is baked ahead, tools/bakeVoices.mjs). Leo is Kaj's and Bella the 911 operator's: nobody
// else ever has them. Each person keeps one, at their own pitch.
export const KITTEN_VOICES = Object.freeze({ f: ['Luna', 'Rosie', 'Kiki'], m: ['Jasper', 'Bruno', 'Hugo'] });
export const TTS_VOICES = Object.freeze({
    f: [...KITTEN_VOICES.f, 'af_heart', 'af_bella', 'af_nicole', 'bf_emma', 'af_aoede', 'af_kore', 'af_sarah', 'af_nova', 'bf_isabella', 'af_sky', 'af_alloy', 'bf_alice'],
    m: [...KITTEN_VOICES.m, 'am_michael', 'am_fenrir', 'am_puck', 'bm_george', 'bm_fable', 'am_echo', 'am_eric', 'am_liam', 'am_onyx', 'bm_lewis']
});
export const TTS_CFG = Object.freeze({
    SPEEDS: [1],                             // (one pace, so each line is baked once per voice; the pitch varies)
    DETUNE: [0.96, 1.05],                    // (and played a touch lower / higher each: the pitch)
    CHUNK: 90,                               // longer than this: said a sentence at a time
    CLIP_CACHE: 120
});
/** Fixed people: Kaj (seed 90210, his commentary and orders), the 911 operator / police dispatcher. */
export const KAJ_SEED = 90210;
const FIXED = { [KAJ_SEED]: { voice: 'Leo', speed: 1.05, detune: 1 }, 91100911: { voice: 'Bella', speed: 1, detune: 1 } };

/** Whether the server makes voices: null (not known yet), true, false (never: the old voices). */
export const KOKORO = { ok: null, voices: null, tries: 0 };

function mix(seed, salt) {
    let s = ((seed * 2654435761 + salt * 40503) >>> 0) || 1;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
}

/** Someone's voice, the same every time: { voice, speed, detune }. */
export function ttsVoiceFor(seed, female) {
    if (FIXED[seed]) return FIXED[seed];
    const list = female ? TTS_VOICES.f : TTS_VOICES.m;
    const voice = list[Math.min(list.length - 1, Math.floor(mix(seed, 11) * list.length))];
    const [d0, d1] = TTS_CFG.DETUNE;
    // (women a touch higher at most, men a touch lower at most: pitched against their voice, never across)
    const k = mix(seed, 12);
    return { voice, speed: TTS_CFG.SPEEDS[Math.floor(mix(seed, 13) * TTS_CFG.SPEEDS.length)], detune: female ? 0.985 + k * (d1 - 0.985) : d0 + k * (1.015 - d0) };
}

/** The phone line / police radio: the operator and dispatch are Bella, nobody else ever is. */
export function roleVoice(who, seed, female) {
    if (who === 'op') return FIXED[91100911];
    if (who === 'kaj') return FIXED[KAJ_SEED];
    // (made up on the spot: a Kitten voice, made live without a wait)
    const live = female ? KITTEN_VOICES.f : KITTEN_VOICES.m;
    let V = Object.assign({}, ttsVoiceFor(seed, female), { voice: live[Math.floor(mix(seed, 14) * live.length)] });
    // (units: the men's voices, a little rougher and quicker)
    if (who === 'unit') V = Object.assign({}, V, { speed: 1.1 });
    return V;
}

export function ttsUrl(text, V, priority = false) {
    return `/api/tts?voice=${V.voice}&speed=${V.speed}&p=${priority ? 1 : 0}&text=${encodeURIComponent(text)}`;
}

/** A line in pieces to make one after another: sentences, the short ones kept together. */
export function splitLine(text, max = TTS_CFG.CHUNK) {
    const t = String(text || '').trim();
    if (t.length <= max) return t ? [t] : [];
    const parts = t.match(/[^.!?…]+(?:[.!?…]+["')\]]*|$)\s*/g) || [t];
    const out = [];
    // (the first sentence by itself, so it's heard soon; the rest joined up to `max` a piece)
    for (const p of parts.map((x) => x.trim()).filter(Boolean)) {
        if (out.length >= 2 && out[out.length - 1].length + p.length + 1 <= max) out[out.length - 1] += ' ' + p;
        else out.push(p);
    }
    return out;
}

/** Asks the server (once, then every few seconds while it's still loading the model) whether it makes voices. */
export function ttsProbe(fetchFn = typeof fetch !== 'undefined' ? fetch : null) {
    if (!fetchFn || KOKORO.ok !== null) return;
    if (typeof location !== 'undefined' && location.protocol === 'file:') { KOKORO.ok = false; return; }
    KOKORO.tries++;
    fetchFn('/api/tts/voices').then((r) => (r.ok ? r.json() : null)).then((s) => {
        if (!s || s.failed) { KOKORO.ok = false; return; }
        if (s.ready) { KOKORO.ok = true; KOKORO.voices = new Set(s.voices); return; }
        // (still loading: the old voices until it's up; given up on after ~5 minutes)
        if (KOKORO.tries < 60) setTimeout(() => ttsProbe(fetchFn), 5000); else KOKORO.ok = false;
    }).catch(() => { KOKORO.ok = false; });
}

// Decoded lines by URL (a Promise<AudioBuffer>), the oldest let go
const clips = new Map();
function clip(ctx, url, signal) {
    let p = clips.get(url);
    if (p) { clips.delete(url); clips.set(url, p); return p; }
    p = fetch(url, { signal }).then((r) => {
        if (!r.ok) { const e = new Error('tts ' + r.status); e.status = r.status; throw e; }
        return r.arrayBuffer();
    }).then((a) => ctx.decodeAudioData(a));
    p.catch(() => clips.delete(url));
    clips.set(url, p);
    if (clips.size > TTS_CFG.CLIP_CACHE) clips.delete(clips.keys().next().value);
    return p;
}

/**
 * A line being said: fetched a piece at a time and played back to back into `dest` (through its own gain and a stereo
 * pan, which `place(pan, gain)` moves). `active` from the moment it's asked for to the end of the last piece.
 */
export class TtsLine {
    constructor(ctx, text, V, { dest, volume = 1, priority = false, maxWait = 0, onFail = null, onStart = null } = {}) {
        this.ctx = ctx;
        this.V = V;
        this.ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
        this.out = ctx.createGain();
        this.out.gain.value = volume;
        this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (this.pan) { this.out.connect(this.pan); this.pan.connect(dest || ctx.destination); } else this.out.connect(dest || ctx.destination);
        this.sources = [];
        this.active = true;
        this.started = false;
        this.endAt = 0;
        this.asked = ctx.currentTime;
        this.pieces = (Array.isArray(text) ? text : [text]).flatMap((t) => splitLine(t));   // (several: each split as baked)
        this._run(priority, maxWait, onFail, onStart);
    }

    async _run(priority, maxWait, onFail, onStart) {
        const ctx = this.ctx, signal = this.ac && this.ac.signal;
        // (all asked for at once: the server makes them in order, the first is played as soon as it's here)
        const bufs = this.pieces.map((p) => clip(ctx, ttsUrl(p, this.V, priority), signal));
        let at = 0;
        for (let i = 0; i < bufs.length; i++) {
            let buf;
            try { buf = await bufs[i]; } catch (e) {
                if (!this.active) return;
                this.stop();
                if (onFail) onFail(e, i);
                return;
            }
            if (!this.active) return;
            // (a remark that took too long to make: dropped, it's stale)
            if (i === 0 && maxWait && ctx.currentTime - this.asked > maxWait) { this.stop(); return; }
            if (i === 0 && onStart) onStart();
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = this.V.detune || 1;
            src.connect(this.out);
            at = Math.max(ctx.currentTime + 0.02, at);
            src.start(at);
            at += buf.duration / src.playbackRate.value;
            this.endAt = at;
            this.started = true;
            this.sources.push(src);
        }
        const last = this.sources[this.sources.length - 1];
        if (last) last.onended = () => { if (this.sources[this.sources.length - 1] === last) this._done(); };
        else this._done();
    }

    /** Still being made or said. */
    get speaking() { return this.active && (!this.started || this.ctx.currentTime < this.endAt + 0.05 || this.sources.length < this.pieces.length); }

    /** Where it's heard from: pan -1 (left) .. 1 (right), and its loudness. */
    place(pan, gain) {
        const t = this.ctx.currentTime;
        if (this.pan) this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
        if (gain !== undefined) this.out.gain.setTargetAtTime(Math.max(0, gain), t, 0.05);
    }

    stop() {
        if (!this.active) return;
        if (this.ac) try { this.ac.abort(); } catch (e) { /* */ }
        const t = this.ctx.currentTime;
        this.out.gain.setTargetAtTime(0, t, 0.015);
        for (const s of this.sources) try { s.stop(t + 0.06); } catch (e) { /* not started / done */ }
        this._done(0.1);
    }

    _done(later = 0) {
        this.active = false;
        const out = this.out, pan = this.pan;
        setTimeout(() => { try { out.disconnect(); if (pan) pan.disconnect(); } catch (e) { /* */ } }, later * 1000 + 20);
    }
}
