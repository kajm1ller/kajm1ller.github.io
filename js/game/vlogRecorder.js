/**
 * js/game/vlogRecorder.js
 *
 * The phone Camera app's videos (game.html VLOG):
 *  - `VlogRecorder`: what the phone's camera sees (frames pushed in from its render target) on a canvas, plus every sound
 *    of the game (soundFx.js busTap: the bus's output, with the music, radio and voices pulled into it while it's open),
 *    recorded with MediaRecorder into a WebM (or MP4 where that's all there is).
 *  - `saveVlog(blob)`: sent to the server, which keeps it in recordings/ (server.js /api/vlog-save, only from the machine
 *    it runs on); anywhere else (or with no server), the browser downloads it.
 *  - `VlogVoice`: Kaj's own voice for his commentary: the server's speech (/api/npc-voice) as an <audio> through the
 *    game's audio graph, so it's in the recording (the browser's speechSynthesis can't be recorded); its own voice and
 *    pitch, different from the 911 operator's and everyone else's.
 */

import { maleVoiceUrl, MALE_VOICE } from './phoneCall.js';

const PICK_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

export class VlogRecorder {
    /** @param {{ width: number, height: number, fps?: number, audio?: () => ({ stream: MediaStream, close(): void } | null) }} o */
    constructor(o) {
        this.o = Object.assign({ fps: 24 }, o);
        this.canvas = document.createElement('canvas');
        this.canvas.width = o.width;
        this.canvas.height = o.height;
        this.g = this.canvas.getContext('2d');
        this.img = this.g.createImageData(o.width, o.height);
        this.rec = null;
        this.tap = null;
        this.chunks = [];
        this.startedAt = 0;
        this.frameAcc = 0;
        this.frames = 0;
    }

    get recording() { return !!this.rec && this.rec.state === 'recording'; }
    get seconds() { return this.recording ? (performance.now() - this.startedAt) / 1000 : 0; }

    /** Starts recording; false if the browser can't. */
    start() {
        if (this.rec || typeof MediaRecorder === 'undefined' || !this.canvas.captureStream) return false;
        this.g.fillStyle = '#000';
        this.g.fillRect(0, 0, this.canvas.width, this.canvas.height);
        const video = this.canvas.captureStream(this.o.fps);
        const tracks = [...video.getVideoTracks()];
        this.tap = this.o.audio ? this.o.audio() : null;
        if (this.tap) tracks.push(...this.tap.stream.getAudioTracks());
        const stream = new MediaStream(tracks);
        this.type = PICK_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
        try {
            this.rec = new MediaRecorder(stream, this.type ? { mimeType: this.type, videoBitsPerSecond: 3500000, audioBitsPerSecond: 160000 } : undefined);
        } catch (e) {
            if (this.tap) this.tap.close();
            this.tap = null;
            return false;
        }
        this.chunks = [];
        this.rec.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
        this.rec.start(1000);
        this.startedAt = performance.now();
        this.frames = 0;
        return true;
    }

    /** Whether a frame is due (at the recording's frame rate). */
    due(dt) {
        if (!this.recording) return false;
        this.frameAcc += dt;
        if (this.frameAcc < 1 / this.o.fps) return false;
        this.frameAcc = Math.min(this.frameAcc - 1 / this.o.fps, 1 / this.o.fps);
        return true;
    }

    /** A frame from a render target's pixels (RGBA, rows bottom up, as WebGL reads them). */
    pushFrame(px) {
        const W = this.canvas.width, H = this.canvas.height, row = W * 4, d = this.img.data;
        for (let y = 0; y < H; y++) d.set(px.subarray((H - 1 - y) * row, (H - y) * row), y * row);
        for (let i = 3; i < d.length; i += 4) d[i] = 255;
        this.g.putImageData(this.img, 0, 0);
        this.frames++;
    }

    /** Stops; resolves with { blob, type, seconds }. */
    stop() {
        const rec = this.rec;
        if (!rec) return Promise.resolve(null);
        const seconds = this.seconds;
        return new Promise((resolve) => {
            rec.onstop = () => {
                const blob = new Blob(this.chunks, { type: this.type || 'video/webm' });
                this.chunks = [];
                resolve({ blob, type: blob.type, seconds });
            };
            try { rec.stop(); } catch (e) { resolve(null); }
            if (this.tap) this.tap.close();
            this.tap = null;
            this.rec = null;
        });
    }
}

/** Keeps the video: the server's recordings/ folder, else a download. Resolves with { file } or { downloaded }. */
export async function saveVlog(blob, type = blob.type) {
    try {
        const r = await fetch('/api/vlog-save', { method: 'POST', headers: { 'Content-Type': type || 'video/webm' }, body: blob });
        if (r.ok) return await r.json();
    } catch (e) { /* no server: download it */ }
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const name = `vlog-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${/mp4/.test(type) ? 'mp4' : 'webm'}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return { downloaded: name };
}

export class VlogVoice {
    /**
     * @param {{ ctx: () => AudioContext | null, lang?: () => string | null, transform?: () => ((t: string) => string) | null,
     *   fallback?: (text: string) => boolean }} o
     */
    constructor(o) {
        this.o = o;
        this.audio = null;
        this.fake = 0;
        this.serverOk = true;
        this.last = '';
    }

    get speaking() {
        if (this.fake > performance.now()) return true;
        return !!(this.audio && !this.audio.ended && !this.audio.error && !(this.audio.paused && this.audio.__started));
    }

    stop() {
        if (this.audio) { try { this.audio.pause(); } catch (e) { /* */ } }
        this.audio = null;
        this.fake = 0;
    }

    say(text) {
        const tf = this.o.transform && this.o.transform();
        const line = String(tf ? tf(text) : text).replace(/\s+/g, ' ').trim().slice(0, 200);
        if (!line) return false;
        this.stop();
        this.last = line;
        const ctx = this.o.ctx && this.o.ctx();
        if (!this.serverOk || !ctx || typeof Audio === 'undefined') return this._fallback(text);
        const zh = this.o.lang && this.o.lang();
        // Kaj: a man's voice (server.js /api/vlog-voice: the system's male voice), else Google's lowered; in Chinese Mode the
        // Taiwanese one lowered
        const male = !zh && MALE_VOICE.ok;
        const a = new Audio(male ? maleVoiceUrl(line, 'kaj', 1)
            : `/api/npc-voice?text=${encodeURIComponent(line)}&lang=${encodeURIComponent(zh ? 'zh-TW' : 'en')}`);
        a.crossOrigin = 'anonymous';
        a.preservesPitch = false;
        a.playbackRate = male ? 1.0 : 1.04;       // (never slowed down)
        if (male) {
            // (no male voice on this server: Google's from now on, this line again)
            a.addEventListener('error', () => { if (this.audio === a) { MALE_VOICE.ok = false; this.audio = null; this.say(text); } }, { once: true });
        }
        try {
            const src = ctx.createMediaElementSource(a);
            const g = ctx.createGain();
            g.gain.value = 1.15;
            src.connect(g);
            g.connect(ctx.destination);
        } catch (e) { return this._fallback(text); }
        a.addEventListener('playing', () => { a.__started = true; }, { once: true });
        a.addEventListener('error', () => { if (this.audio === a) { this.serverOk = false; this.audio = null; this._fallback(text); } }, { once: true });
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
        this.audio = a;
        // (until it starts, count it as speaking for a moment: it's loading)
        this.fake = performance.now() + 1500;
        return true;
    }

    _fallback(text) {
        if (this.o.fallback) this.o.fallback(text);
        this.fake = performance.now() + Math.min(9000, 900 + String(text).length * 62);
        return true;
    }
}
