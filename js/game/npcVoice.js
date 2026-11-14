/**
 * js/game/npcVoice.js
 *
 * People's lines read out loud. Everyone has their own voice for good: one of the English voices this browser has (Edge has
 * dozens, Chrome and Windows a handful) picked by their seed and their sex, with its own pitch and pace, so a few voices
 * still make a crowd. With no voices at all (some phones, Linux) the server's /api/npc-voice reads it instead, in one of
 * several accents, pitched per person by playback rate. No DOM but what's passed in; test/unit/npcVoice.test.js.
 */
import { maleVoiceUrl, MALE_VOICE } from './phoneCall.js';

export const VOICE_CFG = Object.freeze({
    PITCH: [0.72, 1.32],
    RATE: [0.9, 1.14],
    MAX_LINE: 14000,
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
    /** @param {Object} o { synth, Utterance, AudioCtor, storage, quiet() (say nothing now), now() } */
    constructor(o = {}) {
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

    get speaking() {
        // (a line runs 14 s at most: a clip that never loaded or speech that never reports its end mustn't silence everyone after it)
        if (this.now() - this.sayAt > VOICE_CFG.MAX_LINE) return false;
        if (this.audio && !this.audio.ended && !this.audio.paused && !this.audio.error) return true;
        return !!(this.synth && (this.synth.speaking || this.synth.pending));
    }

    /** Stops `who` mid-word if it's their line being said. @returns {boolean} whether it was */
    cut(who) {
        if (!who || this.who !== who || !this.speaking) return false;
        this.stop();
        return true;
    }

    stop() {
        this.who = null;
        if (this.synth && this.synth.cancel) this.synth.cancel();
        if (this.audio) { try { this.audio.pause(); } catch (e) { /* */ } this.audio = null; }
    }

    /**
     * Says it. @param {Object} o { seed, female, volume, priority, who (whoever cut(who) should stop) }: a line that's priority (someone talking to you) cuts off
     * whoever was speaking; one that isn't (a passing remark) is dropped if someone is.
     * @returns {boolean} whether it's being said
     */
    say(text, o = {}) {
        const line = speakable(VOICE_LANG.transform ? VOICE_LANG.transform(String(text || '')) : text);
        if (!this.enabled || !line || this.quiet()) return false;
        if (this.speaking) { if (!o.priority) return false; this.stop(); }
        if (this.synth && this.sorted.all.length === 0) this._load();
        const seed = o.seed || 1, vol = Math.max(0, Math.min(1, (o.volume === undefined ? 1 : o.volume) * this.volume));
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
            u.voice = V.voice; u.lang = V.voice.lang; u.pitch = V.pitch; u.rate = V.rate; u.volume = vol;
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
