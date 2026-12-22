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
import { KOKORO, roleVoice, ttsUrl } from './tts.js';
import { releaseAudio, releaseOnEnd } from './soundFx.js';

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
            this.rec = new MediaRecorder(stream, this.type ? { mimeType: this.type, videoBitsPerSecond: 9000000, audioBitsPerSecond: 192000 } : undefined);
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
        const W = this.canvas.width, H = this.canvas.height, d = this.img.data;
        d.set(px.subarray(0, d.length));
        for (let i = 3; i < d.length; i += 4) d[i] = 255;
        if (!this.raw) {
            this.raw = document.createElement('canvas');
            this.raw.width = W; this.raw.height = H;
            this.rg = this.raw.getContext('2d');
        }
        this.rg.putImageData(this.img, 0, 0);
        // flipped right way up on the GPU, with a little of the game's own grade (its post pass isn't in this render)
        const g = this.g;
        g.save();
        g.setTransform(1, 0, 0, -1, 0, H);
        g.filter = 'contrast(1.1) saturate(1.15)';
        g.drawImage(this.raw, 0, 0);
        g.restore();
        this.frames++;
    }

    /**
     * Reads the render target into the video without stalling: on WebGL2 the pixels go into a pixel buffer and are picked
     * up a frame or two later, once the GPU's done (a plain readPixels waits for everything queued to finish first).
     */
    capture(renderer, rt) {
        const gl = renderer.getContext();
        const W = rt.width, H = rt.height;
        if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) {
            if (!this.px) this.px = new Uint8Array(W * H * 4);
            renderer.readRenderTargetPixels(rt, 0, 0, W, H, this.px);
            this.pushFrame(this.px);
            return;
        }
        if (!this.pbos) {
            this.pbos = [0, 1].map(() => {
                const b = gl.createBuffer();
                gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b);
                gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 4, gl.STREAM_READ);
                return { b, sync: null };
            });
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            this.px = new Uint8Array(W * H * 4);
            this.next = 0;
        }
        this.poll(renderer);
        const slot = this.pbos[this.next];
        if (slot.sync) return;   // (both still in flight: skip this frame rather than wait)
        const fb = renderer.properties.get(rt).__webglFramebuffer;
        if (!fb) return;
        // (the read binding only, and put back: three.js keeps its own record of what's bound)
        const was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.b);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
        slot.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        this.next = 1 - this.next;
    }

    /** Picks up a finished read (call every frame while recording). */
    poll(renderer) {
        if (!this.pbos) return;
        const gl = renderer.getContext();
        // oldest first, so frames stay in order
        for (const k of [this.next, 1 - this.next]) {
            const slot = this.pbos[k];
            if (!slot.sync) continue;
            const st = gl.clientWaitSync(slot.sync, 0, 0);
            if (st === gl.TIMEOUT_EXPIRED) return;
            gl.deleteSync(slot.sync);
            slot.sync = null;
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.b);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.px);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            this.pushFrame(this.px);
        }
    }

    /** Frees the GPU buffers (once it's stopped). */
    dispose(renderer) {
        if (!this.pbos) return;
        const gl = renderer.getContext();
        for (const s of this.pbos) { if (s.sync) gl.deleteSync(s.sync); gl.deleteBuffer(s.b); }
        this.pbos = null;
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
        if (this.audio) releaseAudio(this.audio, this.audio.__src);
        this.audio = null;
        this.fake = 0;
    }

    say(text, noKokoro = false) {
        const tf = this.o.transform && this.o.transform();
        const line = String(tf ? tf(text) : text).replace(/\s+/g, ' ').trim().slice(0, 200);
        if (!line) return false;
        this.stop();
        this.last = line;
        const ctx = this.o.ctx && this.o.ctx();
        if (!this.serverOk || !ctx || typeof Audio === 'undefined') return this._fallback(text);
        const zh = this.o.lang && this.o.lang();
        // Kaj: his Kokoro voice (tts.js, server.js /api/tts); else a man's voice (server.js /api/vlog-voice: the system's
        // male voice), else Google's; in Chinese Mode the Taiwanese one
        const K = !zh && KOKORO.ok && !noKokoro ? roleVoice('kaj', 1, false) : null;
        const male = !K && !zh && MALE_VOICE.ok;
        const a = new Audio(K ? ttsUrl(line, K, true) : male ? maleVoiceUrl(line, 'kaj', 1)
            : `/api/npc-voice?text=${encodeURIComponent(line)}&lang=${encodeURIComponent(zh ? 'zh-TW' : 'en')}`);
        a.crossOrigin = 'anonymous';
        a.preservesPitch = false;
        a.playbackRate = K ? K.detune : male ? 1.0 : 1.04;       // (never slowed down)
        if (K) a.addEventListener('error', () => { if (this.audio === a) { this.audio = null; this.say(text, true); } }, { once: true });
        else if (male) {
            // (no male voice on this server: Google's from now on, this line again)
            a.addEventListener('error', () => { if (this.audio === a) { MALE_VOICE.ok = false; this.audio = null; this.say(text); } }, { once: true });
        }
        try {
            const src = ctx.createMediaElementSource(a);
            const g = ctx.createGain();
            g.gain.value = 1.15;
            src.connect(g);
            g.connect(ctx.destination);
            a.__src = src;
            releaseOnEnd(a, src);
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
