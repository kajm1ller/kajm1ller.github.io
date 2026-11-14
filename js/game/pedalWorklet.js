/**
 * Kaj Simulator - the pedal board's sample-level pedals (an AudioWorklet module, loaded by guitar.js):
 *  - 'kaj-looper': records what comes in, then plays it round and round; overdubs on top. Commands by port:
 *    'press' (empty / stopped -> record; recording -> play (the loop's length is set); playing <-> overdub),
 *    'stop', 'clear'. Posts { mode, len (s), pos (0..1) } when the mode changes and a few times a second.
 *  - 'kaj-autowah': an envelope follower sweeping a resonant band-pass (Chamberlin state-variable filter) with how
 *    hard you pick. AudioParams sens (how far a note opens it) and peak (resonance).
 */
const MAX_SECONDS = 90;

class Looper extends AudioWorkletProcessor {
    constructor() {
        super();
        this.max = Math.floor(sampleRate * MAX_SECONDS);
        this.buf = new Float32Array(this.max);
        this.len = 0;
        this.pos = 0;
        this.mode = 'empty';   // empty | rec | play | dub | stop
        this.tick = 0;
        this.port.onmessage = (e) => this._cmd(e.data);
    }

    _post() { this.port.postMessage({ mode: this.mode, len: this.len / sampleRate, pos: this.len ? this.pos / this.len : this.pos / this.max }); }

    _cmd(c) {
        const m = this.mode;
        if (c === 'press') {
            if (m === 'empty') { this.pos = 0; this.mode = 'rec'; }
            else if (m === 'rec') this._close();
            else if (m === 'play') this.mode = 'dub';
            else if (m === 'dub') this.mode = 'play';
            else if (m === 'stop') { this.pos = 0; this.mode = 'play'; }
        } else if (c === 'stop') {
            if (m === 'rec') { this._close(); this.mode = 'stop'; } else if (m !== 'empty') this.mode = 'stop';
        } else if (c === 'clear') {
            this.buf.fill(0, 0, Math.max(this.len, this.pos));
            this.len = this.pos = 0;
            this.mode = 'empty';
        }
        this._post();
    }

    /** Recording ends: what's been recorded is the loop, played from its start. */
    _close() {
        this.len = Math.max(1, this.pos);
        this.pos = 0;
        this.mode = 'play';
    }

    process(inputs, outputs) {
        const out = outputs[0] && outputs[0][0];
        if (!out) return true;
        const inp = inputs[0] && inputs[0][0], n = out.length, m = this.mode, buf = this.buf;
        if (m === 'rec') {
            for (let i = 0; i < n; i++) {
                if (this.pos < this.max) buf[this.pos++] = inp ? inp[i] : 0;
                out[i] = 0;
            }
            if (this.pos >= this.max) { this._close(); this._post(); }
        } else if (m === 'play' || m === 'dub') {
            for (let i = 0; i < n; i++) {
                const y = buf[this.pos];
                out[i] = y;
                // (an overdub lays the new playing on top; the old fades a touch each pass so it never piles up into clipping)
                if (m === 'dub') buf[this.pos] = y * 0.97 + (inp ? inp[i] : 0);
                if (++this.pos >= this.len) this.pos = 0;
            }
        } else out.fill(0);
        if ((this.tick += n) >= sampleRate / 8) { this.tick = 0; if (m !== 'empty' && m !== 'stop') this._post(); }
        return true;
    }
}
registerProcessor('kaj-looper', Looper);

class AutoWah extends AudioWorkletProcessor {
    static get parameterDescriptors() {
        return [{ name: 'sens', defaultValue: 0.5, minValue: 0, maxValue: 1 }, { name: 'peak', defaultValue: 0.5, minValue: 0, maxValue: 1 }];
    }

    constructor() {
        super();
        this.env = 0; this.lp = 0; this.bp = 0;
        this.att = 1 - Math.exp(-1 / (0.003 * sampleRate));
        this.rel = 1 - Math.exp(-1 / (0.15 * sampleRate));
    }

    process(inputs, outputs, P) {
        const y = outputs[0] && outputs[0][0];
        if (!y) return true;
        const x = inputs[0] && inputs[0][0], sens = P.sens[0], damp = 1 / (1 + P.peak[0] * 7);
        for (let i = 0; i < y.length; i++) {
            const v = x ? x[i] : 0, a = Math.abs(v);
            this.env += (a > this.env ? this.att : this.rel) * (a - this.env);
            // the harder the pick, the further up it opens: ~350 Hz shut to ~3 kHz open
            const fc = 350 + Math.min(1, this.env * (2 + sens * 30)) * 2700;
            const f = 2 * Math.sin(Math.PI * Math.min(fc, sampleRate / 7) / sampleRate);
            const hp = v - this.lp - damp * this.bp;
            this.bp += f * hp;
            this.lp += f * this.bp;
            y[i] = this.bp * (1 + damp);
        }
        return true;
    }
}
registerProcessor('kaj-autowah', AutoWah);
