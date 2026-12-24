/**
 * js/game/phoneCall.js
 *
 * The 911 call as you hear it: a phone line. `PhoneLine` speaks each line through the server's voice
 * (Kokoro, tts.js / /api/tts: the operator always af_heart, callers and units their own; without it /api/npc-voice and
 * /api/vlog-voice: an <audio> the Web Audio graph can take, which speechSynthesis can't), into a telephone filter
 * (band-limited to 300-3400 Hz with steep skirts, a presence bump, a little clipping, a compressor) with a faint line
 * hiss under it while the call's open, and an AnalyserNode at the end. The ringback and click tones go in at the same
 * place (`input`). `PhoneEq` draws the analyser as an equalizer on the left of the screen: bars that jump with the
 * voices, red for the caller, blue for the operator, a flat flicker of hiss between lines, nothing typed out.
 * No server voice (a static host, an error)? `fallback(text, o)` says it the old way, and the bars move by themselves.
 */

import { releaseAudio, releaseOnEnd } from './soundFx.js';
import { KOKORO, roleVoice, ttsUrl } from './tts.js';

const VOICE_URL = '/api/npc-voice';
// Who speaks in which voice: the operator / dispatcher is always one voice, callers and units never that one
// (Google has one voice per language, so it's a different accent, and a different pitch on top)
const CALLER_ACCENTS = ['en-GB', 'en-AU', 'en-IN'];
/** The language (voice) for a line: `base` is the language on (null: English, 'zh-CN': Chinese Mode). */
export function voiceLang(who, base, seed = 1) {
    const zh = base && /^zh/i.test(base);
    if (who === 'op') return zh ? 'zh-CN' : 'en';
    if (zh) return 'zh-TW';
    if (who === 'unit') return 'en-GB';
    return CALLER_ACCENTS[Math.floor(mix(seed, 4) * CALLER_ACCENTS.length)];
}
/** How fast (and so how high) it's played: the operator in the middle, everyone else clearly above or below her. */
export function voiceRate(who, female, seed = 1) {
    // (played no slower than it was spoken: slowing a voice down to deepen it dragged every line out)
    const v = 0.98 + mix(seed, 5) * 0.06;
    if (who === 'op') return 1.0;
    return (female ? 1.08 : 1.0) * v;
}

/**
 * A man's voice from the server (server.js /api/vlog-voice: the system's male voice, pitched by SSML without slowing it):
 * the URL for a line, each man his own pitch (Kaj +6 %, callers below him, units lower still), or null for a woman.
 */
export function maleVoiceUrl(text, who, seed = 1) {
    const r = mix(seed, 9);
    const pitch = who === 'kaj' ? 6 : who === 'unit' ? -32 + Math.round(r * 14) : -24 + Math.round(r * 22);
    const rate = who === 'kaj' ? 1.35 : who === 'unit' ? 1.12 : 1.02 + r * 0.12;
    return `/api/vlog-voice?text=${encodeURIComponent(text)}&pitch=${pitch}&rate=${rate.toFixed(2)}`;
}
/** Whether the server's male voice works (cleared the first time it doesn't: Google's from then on). */
export const MALE_VOICE = { ok: true };

function mix(seed, salt) {
    let s = ((seed * 2654435761 + salt * 40503) >>> 0) || 1;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 4294967296;
}

export class PhoneLine {
    /**
     * @param {{ ctx: () => AudioContext | null, fallback?: (text, o) => boolean, transform?: () => ((t: string) => string) | null, lang?: () => string | null,
     *   band?: [number, number], drive?: number, hiss?: number, gain?: number, dest?: (ctx) => AudioNode }} o  (band in Hz, drive: how hard it clips, hiss: the line's noise)
     */
    constructor(o) {
        this.o = Object.assign({ band: [320, 3300], drive: 2.6, hiss: 0.012, gain: 1.1 }, o);
        this.ctx = null;
        this.audio = null;
        this.who = null;           // 'op' | 'caller' | null: whose line is being said
        this.open = false;         // the call is up (hiss on)
        this.faking = 0;           // seconds of a fallback line still being said (the bars move on their own)
        this.serverOk = true;
    }

    _build() {
        if (this.ctx) return true;
        const ctx = this.o.ctx && this.o.ctx();
        if (!ctx) return false;
        this.ctx = ctx;
        const f = (type, freq, q = 0.707, gain = 0) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = freq; n.Q.value = q; n.gain.value = gain; return n; };
        this.input = ctx.createGain();
        // the telephone band, steep both sides, a nasal bump in the middle
        const [lo, hi] = this.o.band;
        const hp1 = f('highpass', lo, 0.9), hp2 = f('highpass', lo, 0.9), lp1 = f('lowpass', hi, 0.9), lp2 = f('lowpass', hi, 0.9);
        const bump = f('peaking', 1700, 1.2, 6), dip = f('peaking', 700, 1, -3);
        // a cheap earpiece: soft clipping
        const shaper = ctx.createWaveShaper();
        const curve = new Float32Array(1024);
        const dr = this.o.drive;
        for (let i = 0; i < curve.length; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * dr) / Math.tanh(dr); }
        shaper.curve = curve;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -24; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.15;
        this.out = ctx.createGain();
        this.out.gain.value = this.o.gain;
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 512;
        this.analyser.smoothingTimeConstant = 0.55;
        this.analyser.minDecibels = -78;
        this.analyser.maxDecibels = -12;
        this.input.connect(hp1); hp1.connect(hp2); hp2.connect(dip); dip.connect(bump); bump.connect(lp1); lp1.connect(lp2);
        lp2.connect(shaper); shaper.connect(comp); comp.connect(this.out);
        this.out.connect(this.analyser);
        this.out.connect((this.o.dest && this.o.dest(ctx)) || ctx.destination);   // (dest: somewhere else, e.g. past the recorded bus)
        // the line's hiss: noise in the band, only while the call's open
        const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (0.6 + 0.4 * Math.sin(i / ctx.sampleRate * 7));
        this.noise = ctx.createBufferSource();
        this.noise.buffer = buf; this.noise.loop = true;
        this.hiss = ctx.createGain(); this.hiss.gain.value = 0;
        this.noise.connect(this.hiss); this.hiss.connect(this.input);
        this.noise.start();
        this.data = new Uint8Array(this.analyser.frequencyBinCount);
        return true;
    }

    /** The call's up or down (the hiss on the line). */
    setOpen(on, hangUp = !on) {
        this.open = on;
        if (!this._build()) return;
        this.hiss.gain.setTargetAtTime(on ? this.o.hiss : 0, this.ctx.currentTime, 0.08);
        if (hangUp) this.stop();
    }

    get speaking() {
        if (this.faking > 0) return true;
        return !!(this.audio && !this.audio.ended && !this.audio.paused && !this.audio.error);
    }

    stop() {
        if (this.audio) { releaseAudio(this.audio, this.audio.__src); this.audio = null; }
        this.who = null;
        this.faking = 0;
    }

    /**
     * Says a line down the phone. @param {{ who: 'op' | 'caller', seed: number, female: boolean }} o
     * @returns {boolean} whether it's being said
     */
    say(text, o) {
        const tf = this.o.transform && this.o.transform();
        const line = String(tf ? tf(text) : text).replace(/\s+/g, ' ').trim().slice(0, 200);
        if (!line) return false;
        this.stop();
        this.who = o.who;
        if (!this.serverOk || !this._build() || typeof Audio === 'undefined') return this._fallback(text, o);
        const base = this.o.lang && this.o.lang(), lang = voiceLang(o.who, base, o.seed || 1);
        // Kokoro's (English): the line fails (busy, or no model after all), the old voice for it
        const K = !base && KOKORO.ok && !o.noKokoro ? roleVoice(o.who, o.seed || 1, o.female) : null;
        const male = !K && !o.female && !base && MALE_VOICE.ok;
        const a = new Audio(K ? ttsUrl(line, K, true) : male ? maleVoiceUrl(line, o.who, o.seed || 1) : `${VOICE_URL}?text=${encodeURIComponent(line)}&lang=${encodeURIComponent(lang)}`);
        if (K) a.addEventListener('error', () => { if (this.audio === a) { this.audio = null; this.say(text, Object.assign({}, o, { noKokoro: true })); } }, { once: true });
        else if (male) a.addEventListener('error', () => { if (this.audio === a) { MALE_VOICE.ok = false; this.audio = null; this.say(text, o); } }, { once: true });
        a.crossOrigin = 'anonymous';
        a.preservesPitch = false;
        a.playbackRate = K ? K.detune : male ? 1 : voiceRate(o.who, o.female, o.seed || 1);
        a.__fxRouted = true;            // (soundFx.js leaves it alone: it's on the phone line already)
        try {
            const src = this.ctx.createMediaElementSource(a);
            src.connect(this.input);
            a.__src = src;
            releaseOnEnd(a, src);
        } catch (e) { return this._fallback(text, o); }
        a.addEventListener('error', () => { if (this.audio === a) { this.serverOk = false; this.audio = null; this._fallback(text, o); } }, { once: true });
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
        this.audio = a;
        return true;
    }

    _fallback(text, o) {
        const ok = this.o.fallback ? this.o.fallback(text, o) : false;
        // (the bars move for about as long as it takes to say)
        this.faking = Math.min(9, 0.9 + String(text).length * 0.065);
        this.who = o.who;
        return ok || true;
    }

    /** The levels the equalizer draws: `n` bands across the phone band, 0..1. */
    levels(n, out, dt) {
        if (this.faking > 0) this.faking -= dt;
        if (!this.analyser || this.faking > 0) {
            const t = performance.now() / 1000, talk = this.faking > 0 ? 1 : 0;
            for (let i = 0; i < n; i++) {
                const k = i / n, shape = Math.exp(-((k - 0.35) ** 2) / 0.08);
                out[i] = talk * shape * (0.35 + 0.65 * Math.abs(Math.sin(t * (7 + i * 1.3) + i * 2.1) * Math.sin(t * 3.1 + i))) + (this.open ? 0.04 * Math.random() : 0);
            }
            return out;
        }
        this.analyser.getByteFrequencyData(this.data);
        const hz = this.ctx.sampleRate / this.analyser.fftSize;
        for (let i = 0; i < n; i++) {
            // log-spaced bands from 300 Hz to 3.4 kHz
            const f0 = 300 * Math.pow(3400 / 300, i / n), f1 = 300 * Math.pow(3400 / 300, (i + 1) / n);
            let a = Math.floor(f0 / hz), b = Math.max(a + 1, Math.ceil(f1 / hz)), s = 0;
            for (let j = a; j < b; j++) s += this.data[j] || 0;
            out[i] = Math.pow(Math.min(1, Math.max(0, (s / (b - a) / 255 - 0.18) / 0.78)), 1.35);
        }
        return out;
    }
}

/**
 * The police radio's voices: every radio line (police.js onRadio) said over a radio (PhoneLine with a narrower,
 * harsher band), one at a time in the order they came, the dispatcher in one voice and each unit in its own;
 * a backlog is trimmed to the newest few. `hold()` true (a 911 call being heard) keeps them waiting.
 */
export class RadioVoices {
    /** @param {PhoneLine} line @param {{ hold?: () => boolean, enabled?: () => boolean }} [o] */
    constructor(line, o = {}) {
        this.line = line;
        this.o = o;
        this.queue = [];
        this.gap = 0;
        this.said = 0;
    }

    push(who, text) {
        if (this.o.enabled && !this.o.enabled()) return;
        this.queue.push({ who: String(who || ''), text: String(text || '') });
        if (this.queue.length > 3) this.queue.splice(0, this.queue.length - 3);
    }

    clear() { this.queue.length = 0; this.line.stop(); this.line.setOpen(false); }

    update(dt) {
        const L = this.line;
        if (L.speaking) { this.gap = 0.35; return; }
        if (L.open && this.gap <= 0.2) L.setOpen(false, false);
        if (this.gap > 0) { this.gap -= dt; return; }
        if (!this.queue.length || (this.o.hold && this.o.hold())) return;
        const { who, text } = this.queue.shift();
        const dispatch = /dispatch/i.test(who);
        let h = 7; for (const ch of who) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        L.setOpen(true);
        L.say(text, { who: dispatch ? 'op' : 'unit', seed: dispatch ? 5550911 : h || 1, female: dispatch ? true : h % 5 === 0 });
        this.said++;
    }
}

export class PhoneEq {
    /** @param {PhoneLine} line */
    constructor(line, n = 28) {
        this.line = line;
        this.n = n;
        this.lv = new Float32Array(n);
        this.peak = new Float32Array(n);
        this.el = document.createElement('div');
        this.el.id = 'call-eq';
        this.el.style.cssText = 'position:fixed;left:16px;top:56%;transform:translateY(-50%);z-index:45;pointer-events:none;display:none;' +
            'background:rgba(8,8,12,.78);border-left:4px solid #e53935;border-radius:8px;padding:8px 10px 10px;box-shadow:0 4px 18px rgba(0,0,0,.45)';
        this.label = document.createElement('div');
        this.label.style.cssText = 'font:800 12px/1 system-ui,Segoe UI,Arial,sans-serif;letter-spacing:2px;color:#ff8a80;margin-bottom:6px;display:flex;align-items:center;gap:6px';
        this.label.innerHTML = '<span style="width:8px;height:8px;border-radius:50%;background:#e53935;display:inline-block"></span><span>911</span>';
        this.dot = this.label.firstChild;
        this.cv = document.createElement('canvas');
        this.cv.width = 232; this.cv.height = 120;
        this.cv.style.cssText = 'display:block;width:232px;height:120px';
        this.el.append(this.label, this.cv);
        document.body.appendChild(this.el);
        this.g = this.cv.getContext('2d');
        this.state = null;
        this.raf = 0;
        this.last = 0;
    }

    /** @param {{ ringing?: boolean, cut?: boolean } | null} s the call (null: none) */
    show(s) {
        this.state = s;
        const on = !!s;
        this.el.style.display = on ? 'block' : 'none';
        if (on && !this.raf) {
            this.last = performance.now();
            const tick = (now) => { this.draw(Math.min(0.1, (now - this.last) / 1000), now / 1000); this.last = now; this.raf = this.state ? requestAnimationFrame(tick) : 0; };
            this.raf = requestAnimationFrame(tick);
        }
    }

    draw(dt, t) {
        const g = this.g, W = this.cv.width, H = this.cv.height, n = this.n, s = this.state || {};
        this.line.levels(n, this.lv, dt);
        const who = this.line.who, op = who === 'op';
        const col = s.cut ? [255, 170, 60] : op ? [100, 181, 246] : [255, 82, 82];
        this.el.style.borderLeftColor = `rgb(${col.join(',')})`;
        this.dot.style.background = `rgb(${col.join(',')})`;
        this.dot.style.opacity = s.ringing ? (Math.sin(t * 9) > 0 ? 1 : 0.2) : 1;
        g.clearRect(0, 0, W, H);
        // the grid
        g.fillStyle = 'rgba(255,255,255,0.05)';
        for (let y = H; y > 0; y -= 8) g.fillRect(0, y - 1, W, 1);
        const bw = W / n;
        for (let i = 0; i < n; i++) {
            let v = this.lv[i];
            if (s.ringing) v = Math.max(v, (Math.sin(t * 2 * Math.PI / 6 * 3) > -0.2 && (t % 6) < 2 ? 0.25 + 0.1 * Math.sin(i * 0.9 + t * 10) : 0) * Math.exp(-((i / n - 0.22) ** 2) / 0.02));
            if (s.cut) v *= 0.15;
            this.peak[i] = Math.max(v, this.peak[i] - dt * 0.8);
            // stacked segments, brighter towards the top
            const segs = Math.round(v * 14);
            for (let k = 0; k < segs; k++) {
                const a = 0.45 + 0.55 * (k / 14);
                g.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a.toFixed(2)})`;
                g.fillRect(i * bw + 1, H - (k + 1) * (H / 14) + 1, bw - 2, H / 14 - 2);
            }
            g.fillStyle = 'rgba(255,255,255,0.75)';
            g.fillRect(i * bw + 1, H - this.peak[i] * H - 2, bw - 2, 2);
        }
    }
}
