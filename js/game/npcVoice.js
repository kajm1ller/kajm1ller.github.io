/**
 * js/game/npcVoice.js
 *
 * People's lines read out loud. Everyone has their own voice for good. Where the server makes voices (tts.js KOKORO: Kokoro,
 * server.js /api/tts) it's one of Kokoro's, played through the game's audio from where they're standing (`update(ear)`
 * pans it and fades it with distance), so the drug effects, the mute and a vlog's recording all have it. Otherwise (a
 * static host, Chinese Mode, the server failing a line) the old way: one of the English voices this browser has, picked by
 * their seed and their sex, with its own pitch and pace; with no voices at all, the server's /api/npc-voice. No DOM but
 * what's passed in; test/unit/npcVoice.test.js.
 */
import { maleVoiceUrl, MALE_VOICE } from './phoneCall.js';
import { KOKORO, TtsLine, ttsVoiceFor, roleVoice, KITTEN_VOICES } from './tts.js';

export const VOICE_CFG = Object.freeze({
    PITCH: [0.72, 1.32],
    RATE: [0.9, 1.14],
    MAX_LINE: 14000,
    KOKORO_GAIN: 1.35,       // (Kokoro's lines are quieter than the browser's voices were)
    AT_ONCE: 4,              // most Kokoro lines heard at once (the oldest is cut for a new one)
    REMARKS_WITH: 2,         // a passing remark is dropped once this many are already talking
    // How loud a voice is by how far off it is: full within `near` m, half as loud every so often past it (`fall` m), and
    // nothing at all by `far`
    TALK: { near: 1.6, fall: 3.6, far: 30 },
    SHOUT: { near: 3.5, fall: 9, far: 75 },
    ACCENTS: ['en', 'en-GB', 'en-AU', 'en-IN', 'en-CA', 'en-ZA'],
    STORAGE: 'kajsim.npcVoices'
});

const FEMALE = /female|woman|zira|aria|jenny|samantha|hazel|susan|libby|sonia|michelle|emma|ava\b|salli|joanna|karen|moira|tessa|fiona|victoria|serena|catherine|natasha|clara|heather|linda|sara|nancy|ashley|amber|cora|elizabeth|jane|monica|ellie|maisie|mia|molly|neerja|nicole|leah|imani|ezinne|abeo|yan\b|rosa|luna|ana\b|kate|allison|ava|susan|shelley|sandy|flo|grandma/i;
const MALE = /\bmale|david|mark|guy|eric|roger|steve|christopher|andrew|brian|ryan|thomas|william|prabhat|liam|mitchell|connor|daniel|alex|fred|tom\b|oliver|arthur|aaron|rishi|albert|bruce|ralph|junior|grandpa|reed|rocko|eddy/i;

/** Sorts a browser's voices: English only, split by the sound of their names (the rest go on both lists). */
export function sortVoices(list) {
    const en = (list || []).filter((v) => /^en([-_]|$)/i.test(v.lang || ''));
    const f = [], m = [], fs = [], ms = [];
    for (const v of en) {
        const name = v.name || '', isF = !/\bmale/i.test(name) && FEMALE.test(name), isM = MALE.test(name);
        if (isF && !isM) { f.push(v); fs.push(v); }
        else if (isM && !isF) { m.push(v); ms.push(v); }
        else { f.push(v); m.push(v); }
    }
    return { f, m, fs, ms, all: en };     // (fs / ms: only the voices whose names say which they are)
}

/** 0..1: how much of a voice gets to someone `d` metres off. */
export function voiceLoudness(d, shout = false) {
    const C = shout ? VOICE_CFG.SHOUT : VOICE_CFG.TALK;
    if (!(d > C.near)) return 1;
    if (d >= C.far) return 0;
    const out = Math.min(1, (C.far - d) / (C.far * 0.4));      // (eased to nothing over the last stretch)
    return C.fall / (C.fall + d - C.near) * out;
}

function mix(seed, salt) {
    let s = ((seed * 2654435761 + salt * 40503) >>> 0) || 1;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
}

/**
 * The voice someone has: { voice, pitch, rate } (voice null if the browser has none), the same every time. strict: only
 * a voice known to be that sex (when the browser has one), pitched to match (a man's no higher than 0.95).
 */
export function voiceFor(seed, female, sorted, strict = false) {
    const sure = strict && sorted ? (female ? sorted.fs : sorted.ms) : null;
    const list = sure && sure.length ? sure : sorted ? (female ? sorted.f : sorted.m) : [];
    const use = list && list.length ? list : (sorted && sorted.all) || [];
    const [p0, p1] = VOICE_CFG.PITCH, [r0, r1] = VOICE_CFG.RATE;
    const pitch = p0 + (p1 - p0) * mix(seed, 2);
    return {
        voice: use.length ? use[Math.floor(mix(seed, 1) * use.length)] : null,
        pitch: strict ? (female ? Math.max(1, pitch) : Math.min(0.95, pitch)) : pitch,
        rate: r0 + (r1 - r0) * mix(seed, 3)
    };
}

/**
 * Another language for every voice (Chinese Mode, chineseMode.js): `transform` turns each line into it, `lang` picks the
 * browser's voices for it (or the server's, in that language). null: English as usual.
 */
export const VOICE_LANG = { lang: null, transform: null, server: false };   // (server: the server's voice even where the browser has its own: a recording can hear it)

/** Text as it should be said: no quotes, stage directions or emoji. */
export function speakable(text) {
    return String(text || '').replace(/\*[^*]*\*/g, ' ').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}"“”]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export class NpcVoices {
    /** @param {Object} o { synth, Utterance, AudioCtor, storage, quiet() (say nothing now), now(), ctx() (the game's AudioContext: Kokoro's voices go into it) } */
    constructor(o = {}) {
        this.ctxFn = o.ctx || null;
        this.kokoro = o.kokoro || KOKORO;
        this.lines = [];           // (the Kokoro lines being said, several at once: L.who, L.priority, L.at)
        this.ear = null;
        this.synth = o.synth !== undefined ? o.synth : (typeof speechSynthesis !== 'undefined' ? speechSynthesis : null);
        this.Utterance = o.Utterance || (typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : null);
        this.AudioCtor = o.AudioCtor !== undefined ? o.AudioCtor : (typeof Audio !== 'undefined' ? Audio : null);
        this.storage = o.storage !== undefined ? o.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
        this.quiet = o.quiet || (() => false);
        this.now = o.now || (() => Date.now());
        this.sayAt = 0;
        this.volume = 1;
        this.sorted = sortVoices([]);
        this.audio = null;
        this.audioAt = null;       // { pos, shout, base }: whose the server's clip is
        this.spoken = 0;
        this.last = null;
        try { this.enabled = !this.storage || this.storage.getItem(VOICE_CFG.STORAGE) !== '0'; } catch (e) { this.enabled = true; }
        this._load();
        if (this.synth && this.synth.addEventListener) this.synth.addEventListener('voiceschanged', () => this._load());
    }

    _load() { if (this.synth && this.synth.getVoices) this.sorted = sortVoices(this.synth.getVoices()); }

    get count() { return this.sorted.all.length; }

    setEnabled(on) {
        this.enabled = !!on;
        try { if (this.storage) this.storage.setItem(VOICE_CFG.STORAGE, on ? '1' : '0'); } catch (e) { /* (private window) */ }
        if (!on) this.stop();
    }

    /** The Kokoro lines still being said (a line runs 14 s at most: one that never loads mustn't hang about). */
    _live() {
        const t = this.now();
        this.lines = this.lines.filter((L) => {
            if (L.speaking && t - L.at <= VOICE_CFG.MAX_LINE) return true;
            L.stop();
            return false;
        });
        return this.lines;
    }

    /** The old voices (browser speech / a server clip): one at a time. */
    get _classicSpeaking() {
        if (this.now() - this.sayAt > VOICE_CFG.MAX_LINE) return false;
        if (this.audio && !this.audio.ended && !this.audio.paused && !this.audio.error) return true;
        return !!(this.synth && (this.synth.speaking || this.synth.pending));
    }

    /** Anyone talking. */
    get speaking() { return this._live().length > 0 || this._classicSpeaking; }

    /** How many are talking at once. */
    get playing() { return this._live().length + (this._classicSpeaking ? 1 : 0); }

    /** Whether `who` is still saying something. */
    speakingAs(who) {
        return !!who && (this._live().some((L) => L.who === who) || (this.who === who && this._classicSpeaking));
    }

    /** Stops `who` mid-word if they're saying something. @returns {boolean} whether they were */
    cut(who) {
        if (!who) return false;
        let was = false;
        for (const L of this._live()) if (L.who === who) { L.stop(); was = true; }
        if (was) this.lines = this.lines.filter((L) => L.who !== who);
        if (this.who === who && this._classicSpeaking) { this._stopClassic(); was = true; }
        return was;
    }

    stop() {
        for (const L of this.lines) L.stop();
        this.lines = [];
        this._stopClassic();
    }

    _stopClassic() {
        this.who = null;
        if (this.synth && this.synth.cancel) this.synth.cancel();
        if (this.audio) { try { this.audio.pause(); } catch (e) { /* */ } this.audio = null; }
    }

    /**
     * Says it. @param {Object} o { seed, female, volume, priority, who (whoever cut(who) should stop), pos (where they are, a
     * live {x, y, z}: heard from there, louder and fainter as either of you moves; without it, right by you), shout
     * (carries further) }. Kokoro's voices talk over each other (up to AT_ONCE; a passing remark only while
     * fewer than REMARKS_WITH are talking); the old voices are one at a time: priority (someone talking to you) cuts off
     * whoever was speaking, a passing remark is dropped. Someone's new line always cuts off their own last one.
     * `text` can be a few lines one after the other (a cut-in, then what they meant to say): each is fetched as baked.
     * @returns {boolean} whether it's being said
     */
    say(text, o = {}) {
        const parts = (Array.isArray(text) ? text : [text]).map((t) => speakable(VOICE_LANG.transform ? VOICE_LANG.transform(String(t || '')) : t)).filter(Boolean);
        const line = parts.join(' ');
        if (!this.enabled || !line || this.quiet()) return false;
        if (this.synth && this.sorted.all.length === 0) this._load();
        if (o.pos && this.ear && voiceLoudness(this._dist(o.pos), !!o.shout) <= 0) return false;      // (nobody'd hear it)
        const seed = o.seed || 1, vol = Math.max(0, Math.min(1, (o.volume === undefined ? 1 : o.volume) * this.volume));
        if (!VOICE_LANG.lang && this.kokoro.ok) {
            const live = this._live();
            if (!o.priority && live.length >= VOICE_CFG.REMARKS_WITH && !live.some((L) => L.who === o.who && o.who)) return false;
            if (o.who) this.cut(o.who);
            // (too many at once: the oldest remark goes first, else the oldest line)
            while (this.lines.length >= VOICE_CFG.AT_ONCE) {
                const old = this.lines.find((L) => !L.priority) || this.lines[0];
                old.stop();
                this.lines.splice(this.lines.indexOf(old), 1);
            }
            if (this._kokoro(line, o, seed, vol, parts)) return true;
        }
        if (this._classicSpeaking) { if (!o.priority) return false; this._stopClassic(); }
        return this._classic(line, o, seed, vol);
    }

    /** Kokoro's voice for it, into the game's audio. False if it can't be (no running AudioContext yet). */
    _kokoro(line, o, seed, vol, parts = [line]) {
        const ctx = this.ctxFn && this.ctxFn();
        if (!ctx || ctx.state !== 'running' || typeof fetch === 'undefined') return false;
        // (the phone and the radio: made up on the spot, so the operator's voice or a quick Kitten one, roleVoice)
        let V = o.role ? roleVoice(o.role === 'dispatch' ? 'op' : o.role, seed, !!o.female) : ttsVoiceFor(seed, !!o.female);
        // (two sides of one conversation, the 911 operator and the caller, never the same voice)
        if (o.role) {
            this.roleKokoro = this.roleKokoro || {};
            const clash = Object.keys(this.roleKokoro).some((r) => r !== o.role && this.roleKokoro[r] === V.voice);
            if (clash) {
                const list = o.female ? KITTEN_VOICES.f : KITTEN_VOICES.m;
                V = Object.assign({}, V, { voice: list[(list.indexOf(V.voice) + 1) % list.length] });
            }
            this.roleKokoro[o.role] = V.voice;
        }
        this.last = { text: line, voice: V.voice, pitch: V.detune, rate: V.speed, engine: 'kokoro' };
        this.spoken++;
        const at = this.now();
        const L = new TtsLine(ctx, parts, V, {
            volume: vol * VOICE_CFG.KOKORO_GAIN,
            priority: !!o.priority,
            // (a passing remark that took too long to make is dropped: they've moved on)
            maxWait: o.priority ? 0 : 2.5,
            onFail: (e) => {
                if (e && e.name === 'AbortError') return;
                // (no model on this server: the old voices from now on; just this line failing: the old voice for it)
                if (!e || !e.status || e.status === 501 || e.status === 404) this.kokoro.ok = false;
                const i = this.lines.indexOf(L);
                if (i < 0) return;
                this.lines.splice(i, 1);
                if (o.priority || this.now() - at < 2500) this._classic(line, o, seed, vol);
            }
        });
        L.pos = o.pos || null;
        L.base = vol * VOICE_CFG.KOKORO_GAIN;
        L.shout = !!o.shout;
        L.who = o.who || null;
        L.priority = !!o.priority;
        L.at = at;
        this.lines.push(L);
        this._place(L);
        return true;
    }

    /** How far off `p` is (a floor up or down counts for more than the same distance along the street). */
    _dist(p) {
        const e = this.ear;
        return e ? Math.hypot(p.x - e.x, p.z - e.z, e.y !== undefined && p.y !== undefined ? Math.max(0, Math.abs(p.y + 1.5 - e.y) - 0.6) * 2 : 0) : 0;
    }

    /** Where you're hearing from: { x, y, z, rx, rz } (rx, rz: your right). Each frame; the lines being said follow their speakers. */
    update(ear) {
        this.ear = ear;
        for (const L of this.lines) if (L.active && L.pos) this._place(L);
        const A = this.audioAt;
        if (A && A.pos && this.audio) { try { this.audio.volume = Math.max(0, Math.min(1, A.base * voiceLoudness(this._dist(A.pos), A.shout))); } catch (e) { /* */ } }
    }

    _place(L) {
        const e = this.ear, p = L.pos;
        if (!e || !p) return;
        const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz);
        // (to the side they're on, more so the further round and the further off, never all the way)
        const pan = d > 0.3 ? ((dx * e.rx + dz * e.rz) / d) * 0.85 * Math.min(1, d / 1.5) : 0;
        L.place(pan, L.base * voiceLoudness(this._dist(p), L.shout));
    }

    /** The old voices: the browser's own, else the server's Google / system voice. */
    _classic(line, o, seed, vol) {
        // (the browser's own speech can't be turned up or down once it's going: it's as loud as they are far off when they start)
        this.audioAt = o.pos ? { pos: o.pos, shout: !!o.shout, base: vol } : null;
        if (o.pos) vol *= voiceLoudness(this._dist(o.pos), !!o.shout);
        let V = voiceFor(seed, !!o.female, this.sorted, !!o.strict);
        if (VOICE_LANG.lang) {
            // the browser's voices in that language (each person still their own pitch and pace), else the server's
            const want = VOICE_LANG.lang.toLowerCase().split('-')[0];
            const list = this.synth && this.synth.getVoices ? this.synth.getVoices().filter((v) => (v.lang || '').toLowerCase().startsWith(want)) : [];
            V = Object.assign({}, V, { voice: list.length ? list[Math.floor(mix(seed, 1) * list.length)] : null });
            if (!V.voice) {
                this.last = { text: line, voice: null, pitch: V.pitch, rate: V.rate };
                this.spoken++;
                this.who = o.who || null;
                this.sayAt = this.now();
                return this._server(line, seed, !!o.female, V, vol, VOICE_LANG.lang);
            }
            if (VOICE_LANG.server) {
                this.last = { text: line, voice: null, pitch: V.pitch, rate: V.rate };
                this.spoken++;
                this.who = o.who || null;
                this.sayAt = this.now();
                return this._server(line, seed, !!o.female, V, vol, VOICE_LANG.lang);
            }
        }
        // o.role: two sides of one conversation (the 911 operator and the caller) never get the same voice, and the other
        // side's pitched apart too
        if (o.role && V.voice) {
            this.roleVoice = this.roleVoice || {};
            const other = Object.keys(this.roleVoice).find((r) => r !== o.role && this.roleVoice[r] === V.voice.name);
            if (other) {
                const pool = this.synth && this.synth.getVoices ? this.synth.getVoices().filter((v) => v.name !== V.voice.name
                    && (v.lang || '').toLowerCase().split('-')[0] === (V.voice.lang || '').toLowerCase().split('-')[0]) : [];
                if (pool.length) V = Object.assign({}, V, { voice: pool[Math.floor(mix(seed, 7) * pool.length)] });
                else V = Object.assign({}, V, { pitch: Math.max(0.1, Math.min(2, V.pitch + (o.female ? 0.45 : -0.45))) });
            }
            this.roleVoice[o.role] = V.voice.name;
        }
        this.last = { text: line, voice: V.voice && V.voice.name, pitch: V.pitch, rate: V.rate };
        this.spoken++;
        this.who = o.who || null;
        this.sayAt = this.now();
        if (V.voice && this.synth && this.Utterance && !VOICE_LANG.server) {
            const u = new this.Utterance(line);
            u.voice = V.voice; u.lang = V.voice.lang; u.pitch = V.pitch; u.rate = V.rate; u.volume = vol * (this.master === undefined ? 1 : this.master);   // (the browser's speech goes round the game's master volume)
            this.synth.speak(u);
            return true;
        }
        return this._server(line, seed, !!o.female, V, vol);
    }

    /** No voices here: the server's, pitched by how fast it's played. */
    _server(line, seed, female, V, vol, langOverride = null) {
        if (!this.AudioCtor) return false;
        const lang = langOverride || VOICE_CFG.ACCENTS[Math.floor(mix(seed, 4) * VOICE_CFG.ACCENTS.length)];
        // men: the server's male voice at their own pitch; women: Google's, a touch quicker / higher each (never slowed down)
        const male = !female && !langOverride && MALE_VOICE.ok;
        const a = new this.AudioCtor(male ? maleVoiceUrl(line, 'npc', seed) : `/api/npc-voice?text=${encodeURIComponent(line)}&lang=${encodeURIComponent(lang)}`);
        if (male && a.addEventListener) a.addEventListener('error', () => { MALE_VOICE.ok = false; }, { once: true });
        a.preservesPitch = false;
        a.playbackRate = male ? 1 : 1 + mix(seed, 5) * 0.1;
        a.volume = vol;
        const p = a.play && a.play();
        if (p && p.catch) p.catch(() => {});
        this.audio = a;
        return true;
    }
}
