/**
 * Kaj Simulator - the guitar's screens (DOM): the fretboard you play, the tuning, the guitar's knobs and the sequencer
 * (GuitarUI, left click with the Stratocaster out), and the amp's front panel (AmpUI, E at the amp).
 */
import { FRETS, TUNE_RANGE, CHANNELS, CABS, MICS, AMP_PRESETS, DIVS, BENDS, BPM_RANGE, CHORDS, ARTICULATIONS, fmtLen, TS_DENS, barMap, PEDALS, noteName } from './guitar.js';

/** A note as tab marks round its name: /C4 slid into, C4/ slid to the next, C4h hammer-on, C4~ vibrato, <C4> harmonic... */
function noteMark(name, b, fx) {
    if (!fx) return name + (b ? 'b' : '');
    let t = fx.dead ? 'x' : name;
    if (fx.harm) t = '<' + t + '>';
    if (fx.ghost) t = '(' + t + ')';
    if (fx.sl === 'inBelow') t = '/' + t; else if (fx.sl === 'inAbove') t = '\\' + t;
    if (fx.acc) t = (fx.acc === 2 ? '^' : '>') + t;
    if (b || fx.bc) t += 'b';
    if (fx.sl === 'to' || fx.sl === 'legato' || fx.sl === 'outUp') t += '/'; else if (fx.sl === 'outDown') t += '\\';
    if (fx.hp) t += 'h';
    if (fx.vib) t += '~';
    if (fx.st) t += '·';
    if (fx.pm) t = 'pm ' + t;
    return t;
}

const CSS = `
.gtr-ui{position:fixed;left:0;right:0;bottom:0;z-index:160;font:500 13px/1.3 var(--ui-font);color:var(--ui-fg);user-select:none;
 background:linear-gradient(#1b1714f0,#0e0c0bf6);border-top:2px solid #5a4632;padding:10px 14px 12px;display:none}
.gtr-ui.open{display:block}
.gtr-row{display:flex;gap:12px;align-items:stretch;flex-wrap:wrap;margin-top:8px}
.gtr-box{background:none;border:1px solid var(--ui-line);border-radius:var(--ui-radius);padding:7px 9px}
.gtr-box h4{margin:0 0 5px;font-size:13px;color:var(--ui-dim)}
.gtr-ui button,.amp-ui button{min-height:28px;background:var(--ui-raised);color:var(--ui-fg);border:1px solid transparent;border-radius:var(--ui-radius);padding:3px 8px;cursor:pointer;font:inherit}
.gtr-ui button:hover,.amp-ui button:hover{background:var(--ui-hover)}
.gtr-ui button.on,.amp-ui button.on{background:var(--ui-fg);color:var(--ui-ink)}
.gtr-ui select,.gtr-ui input[type=number],.gtr-ui input[type=text],.amp-ui select{min-height:28px;background:var(--ui-raised);color:var(--ui-fg);border:1px solid var(--ui-line);border-radius:var(--ui-radius);padding:2px 4px;font:inherit}
.gtr-board{display:block;width:100%;cursor:pointer;border-radius:6px}
.gtr-tune{display:grid;grid-template-columns:auto auto 44px auto;gap:2px 4px;align-items:center}
.gtr-tune span{text-align:center;font-weight:600}
.gtr-steps{display:flex;gap:4px;overflow-x:auto;max-width:min(760px,92vw);padding-bottom:4px;min-height:34px}
.gtr-step{flex:0 0 auto;background:var(--ui-raised);border:1px solid transparent;border-radius:var(--ui-radius);padding:2px 6px;font-size:13px;position:relative;cursor:pointer}
.gtr-step.rest{color:#999;font-style:italic}.gtr-step.now{background:var(--ui-accent);color:var(--ui-ink)}
.gtr-step b{color:var(--ui-dim);font-weight:600;margin-right:3px}
.gtr-step.bar{border-left:3px solid var(--ui-dim)}.gtr-step i.ts{font-style:normal;font-weight:600;color:var(--ui-accent);margin-right:4px}
.gtr-len{margin-left:4px;font-size:13px;background:none;color:inherit;border:0;border-radius:3px;padding:0}
.gtr-close{position:absolute;right:12px;top:8px}
.gtr-head{display:flex;gap:14px;align-items:center;flex-wrap:wrap;color:var(--ui-dim)}
.gtr-head strong{color:#fff;font-size:15px}
.gtr-ui input[type=range],.amp-ui input[type=range]{accent-color:var(--ui-dim);width:110px}
.amp-ui{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:161;display:none;width:min(820px,96vw);
 background:var(--ui-bg-strong);border:1px solid var(--ui-line);border-radius:var(--ui-radius);padding:14px 18px;color:var(--ui-fg);
 font:500 13px/1.3 var(--ui-font);box-shadow:0 16px 48px rgba(0,0,0,.45);user-select:none}
.amp-ui.open{display:block}
.amp-ui{max-height:94vh;overflow:auto}
.pedals{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 4px}
.pedal{width:142px;border-radius:var(--ui-radius);padding:6px 6px 8px;color:#111;box-shadow:inset 0 -6px 0 rgba(0,0,0,.25),0 2px 6px rgba(0,0,0,.5);display:flex;flex-direction:column;align-items:center;gap:4px}
.pedal h5{margin:0;font:600 13px/1.3 var(--ui-font)}
.pedal .pk{display:flex;gap:2px;justify-content:center}.pedal .amp-knob{width:44px;gap:1px}.pedal .amp-knob label{color:inherit;font-size:13px}.pedal .amp-knob small{display:none}
.pedal .led{width:9px;height:9px;border-radius:50%;background:#400;border:1px solid #000}.pedal .led.on{background:#ff2a1a;box-shadow:0 0 8px #ff3b2a}
.pedal button.fs{background:radial-gradient(#e8eaee,#8b8f96);color:#222;border:1px solid #333;border-radius:50%;width:34px;height:34px;padding:0}
.pedal .lp{font:500 13px/1.3 var(--ui-font);color:#222;text-align:center}.pedal .bar{width:100%;height:4px;background:rgba(0,0,0,.25);border-radius:2px}.pedal .bar i{display:block;height:100%;background:#c22;border-radius:2px}
.amp-ui h3{margin:0 0 10px;font:600 26px/1.3 var(--ui-font);color:#e9e9ec}
.amp-knobs{display:flex;flex-wrap:wrap;gap:14px;margin:10px 0}
.amp-knob{display:flex;flex-direction:column;align-items:center;gap:4px;width:84px}
.amp-knob canvas{cursor:ns-resize}
.amp-knob label{font-size:13px;color:var(--ui-dim)}
.amp-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:6px 0}
`;
function injectCss() {
    if (document.getElementById('gtr-css')) return;
    const s = document.createElement('style');
    s.id = 'gtr-css';
    s.textContent = CSS;
    document.head.appendChild(s);
}
const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'text') e.textContent = v; else if (v !== null && v !== undefined) e.setAttribute(k, v);
    }
    for (const k of kids) if (k) e.append(k);
    return e;
};
/** A button that repeats while held (the BPM clicker). */
function holdButton(text, fn) {
    let t = 0, r = 0;
    const stop = () => { clearTimeout(t); clearInterval(r); };
    return el('button', { text, onmousedown: (e) => { e.preventDefault(); fn(); t = setTimeout(() => { r = setInterval(fn, 70); }, 380); }, onmouseup: stop, onmouseleave: stop });
}

export class GuitarUI {
    /**
     * @param {object} o { rig: GuitarRig, onClose(), onAmp() opens the amp's panel (null when you're not by the amp),
     *   plugged: () => bool, onBassAmp() opens the bass amp's panel, for a song with a bass part }
     */
    constructor(o) {
        this.o = o;
        this.rig = o.rig;
        this.isOpen = false;
        this.flash = new Map();       // "s,f" -> time it was played (lights up on the board)
        this.hover = null;
        this.showNames = true;
        this.nowStep = -1;
        injectCss();
        this._build();
        this.rig.onChange = () => this._renderSteps();
        this.rig.onStep = (i) => { this.nowStep = i; this._markStep(); };
        // keys while the board is up: Esc puts it down, Space plays / stops, R records; typing in a box stays in the box
        window.addEventListener('keydown', (e) => {
            if (!this.isOpen) return;
            const typing = e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range';
            if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); return; }
            if (typing) { e.stopImmediatePropagation(); return; }
            if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this._togglePlay(); }
            else if (e.code === 'KeyR' && !e.repeat) { e.stopImmediatePropagation(); this._toggleRec(); }
            if (e.key === 'Shift' && !e.repeat) this.rig.chordNext = true;
        }, true);
        window.addEventListener('keyup', (e) => { if (e.key === 'Shift') this.rig.chordNext = false; }, true);
    }

    _build() {
        const R = this.rig;
        this.root = el('div', { class: 'gtr-ui' });
        this.status = el('span');
        this.root.append(el('div', { class: 'gtr-head' },
            el('strong', { text: R.inst.name }), this.status,
            el('span', { text: 'Click / drag across the strings to play · Shift (held) or a drag: one chord · Bend: the bend menu, or on a step · Space: play / stop · R: record · Esc: put it down' })),
        el('button', { class: 'gtr-close', text: 'Close', onclick: () => this.close() }));
        // the board
        this.canvas = el('canvas', { class: 'gtr-board', height: '196' });
        this.root.append(el('div', { class: 'gtr-row' }, el('div', { style: 'flex:1 1 100%' }, this.canvas)));
        this._wireBoard();
        // tuning
        this.tuneBox = el('div', { class: 'gtr-tune' });
        const preset = el('select', { onchange: (e) => { const t = R.inst.presets[e.target.value]; if (t) R.set({ tuning: t.slice() }); this._renderTuning(); this._draw(); e.target.value = ''; } },
            el('option', { value: '', text: 'Preset…' }), ...Object.keys(R.inst.presets).map((k) => el('option', { value: k, text: k })));
        // guitar
        this.pickupBtns = R.inst.pickups.map((p, i) => el('button', { text: p.name, onclick: () => { R.set({ pickup: i }); this._renderGuitar(); } }));
        this.vol = el('input', { type: 'range', min: '0', max: '1', step: '0.01', oninput: (e) => R.set({ volume: +e.target.value }) });
        this.tone = el('input', { type: 'range', min: '0', max: '1', step: '0.01', oninput: (e) => R.set({ tone: +e.target.value }) });
        // sequencer
        this.recBtn = el('button', { text: '● Record', onclick: () => this._toggleRec() });
        this.playBtn = el('button', { text: '▶ Play', onclick: () => this._togglePlay() });
        this.loop = el('input', { type: 'checkbox', onchange: (e) => R.set({ loop: e.target.checked }) });
        this.bpm = el('input', { type: 'number', min: String(BPM_RANGE[0]), max: String(BPM_RANGE[1]), style: 'width:56px', onchange: (e) => this._setBpm(+e.target.value) });
        this.div = el('select', { onchange: (e) => R.set({ div: +e.target.value }) }, ...DIVS.map(([d, n]) => el('option', { value: String(d), text: `${n} notes` })));
        const setTs = () => { const n = Math.max(1, Math.min(32, Math.round(+this.tsN.value) || 4)); R.set({ ts: [n, +this.tsD.value] }); this._renderSteps(); };
        this.tsN = el('input', { type: 'number', min: '1', max: '32', style: 'width:40px', title: 'beats in a bar', onchange: setTs });
        this.tsD = el('select', { title: 'the beat note', onchange: (e) => { setTs(); e.target.blur(); } }, ...TS_DENS.map((d) => el('option', { value: String(d), text: String(d) })));
        this.swing = el('select', { title: 'swing: each pair of 8ths (or 16ths) played long-short', onchange: (e) => { R.set({ swing: +e.target.value }); e.target.blur(); } },
            el('option', { value: '0', text: 'Straight' }), el('option', { value: '8', text: 'Swing 8ths' }), el('option', { value: '16', text: 'Swing 16ths' }));
        this.steps = el('div', { class: 'gtr-steps' });
        // songs: saved sequences, and Songsterr tracks brought in from the link of the track's .json
        this.songSel = el('select', { title: 'load a saved song', onchange: (e) => { if (e.target.value) { R.loadSong(e.target.value); if (this.o.band) this.o.band.load(e.target.value); } this._renderAll(); e.target.blur(); } });
        // the band: the song's other parts (band.js), each on or off
        this.bandBox = el('span', { style: 'display:flex;flex-wrap:wrap;gap:6px;align-items:center' });
        this.tabUrl = el('input', { type: 'text', placeholder: 'Songsterr track .json link', style: 'flex:1 1 200px;min-width:120px',
            title: "On songsterr.com, open the tab, then your browser's developer tools (F12) > Network, filter \"json\", and copy the link of the request that's just a number + .json (0.json is the first track)" });
        this.tabName = el('input', { type: 'text', placeholder: 'name (optional)', style: 'width:120px' });
        this.tabStatus = el('span', { style: 'color:#aaa' });
        this.tabFile = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: (e) => this._importFile(e.target.files[0]) });
        this.count = el('span', { style: 'color:#aaa' });
        this.ampBtn = el('button', { text: 'Amp controls…', onclick: () => this.o.onAmp && this.o.onAmp() });
        this.root.append(el('div', { class: 'gtr-row' },
            el('div', { class: 'gtr-box' }, el('h4', { text: 'Tuning (each string)' }), this.tuneBox, el('div', { style: 'margin-top:5px;display:flex;gap:4px' }, preset, el('button', { text: 'Standard', onclick: () => { R.set({ tuning: R.inst.standard.slice() }); this._renderTuning(); this._draw(); } }))),
            el('div', { class: 'gtr-box' }, el('h4', { text: 'Guitar' }),
                el('div', { style: 'display:flex;gap:3px;flex-wrap:wrap;max-width:330px' }, ...this.pickupBtns),
                el('div', { style: 'margin-top:6px' }, 'Volume ', this.vol), el('div', {}, 'Tone ', this.tone),
                el('div', { style: 'margin-top:6px;display:flex;gap:4px;align-items:center' },
                    el('button', { text: 'Mute strings', onclick: () => R.mute() }),
                    el('label', {}, (() => { const c = el('input', { type: 'checkbox', onchange: (e) => { this.showNames = e.target.checked; this._draw(); } }); c.checked = true; return c; })(), ' note names')),
                el('div', { style: 'margin-top:6px' }, this.ampBtn)),
            el('div', { class: 'gtr-box', style: 'flex:1 1 380px' }, el('h4', { text: 'Sequence' }),
                el('div', { style: 'display:flex;gap:4px;flex-wrap:wrap;align-items:center' },
                    this.recBtn, el('button', { text: '+ Rest', onclick: () => R.addRest() }),
                    R.inst.chords ? el('select', { title: 'add a chord (standard tuning shapes)', onchange: (e) => { if (e.target.value) R.addChord(e.target.value); e.target.value = ''; e.target.blur(); } },
                        el('option', { value: '', text: '+ Chord' }), ...Object.keys(CHORDS).map((c) => el('option', { value: c, text: `${c}  (${CHORDS[c]})` }))) : '', el('select', { title: 'bend the notes you play (and record) by this much', onchange: (e) => { R.bend = +e.target.value; e.target.blur(); } },
                        el('option', { value: '0', text: 'No bend' }), ...BENDS.map(([b, n]) => el('option', { value: String(b), text: `Bend ${n}` }))),
                    el('button', { text: 'Undo', onclick: () => R.undoStep() }),
                    el('button', { text: 'Clear', onclick: () => { R.clearSteps(); this._renderSeq(); } }), this.playBtn,
                    el('label', {}, this.loop, ' loop'), this.count),
                el('div', { style: 'display:flex;gap:4px;align-items:center;margin:6px 0' }, 'BPM',
                    holdButton('−', () => this._setBpm(R.s.bpm - 1)), this.bpm, holdButton('+', () => this._setBpm(R.s.bpm + 1)),
                    el('button', { text: 'Tap', onmousedown: () => this._tap() }), this.div, this.swing,
                    el('span', { title: "the song's time signature; Shift+click a step to change to it from there", style: 'display:flex;gap:2px;align-items:center' }, 'Time', this.tsN, '/', this.tsD)),
                el('div', { style: 'display:flex;gap:4px;align-items:center;margin:6px 0 0;flex-wrap:wrap' }, 'Songs', this.songSel,
                    el('button', { text: 'Save as…', onclick: () => this._saveSong() }),
                    el('button', { text: 'Delete', onclick: () => { if (this.songSel.value) { if (this.o.band) this.o.band.forget(this.songSel.value); R.deleteSong(this.songSel.value); this._renderSongs(); } } }), this.bandBox),
                el('div', { style: 'display:flex;gap:4px;align-items:center;margin:4px 0 6px;flex-wrap:wrap' }, this.tabUrl, this.tabName,
                    el('button', { text: 'Import tab', onclick: () => this._importUrl() }),
                    el('button', { text: 'File…', title: 'import a saved track .json', onclick: () => this.tabFile.click() }), this.tabFile, this.tabStatus),
                this.steps)));
        document.body.appendChild(this.root);
        window.addEventListener('resize', () => { if (this.isOpen) this._draw(); });
    }

    // ---------------------------------------------------------------- the board
    _layout() {
        const w = this.canvas.clientWidth || 1000, h = 196, open = 54, end = w - 10;
        // frets spaced as on the neck (log), but never cramped at the top
        const raw = (f) => 1 - Math.pow(2, -f / 12), span = raw(FRETS + 0.5);
        const lin = (f) => f / (FRETS + 0.5);
        const xAt = (f) => open + (end - open) * (0.6 * raw(f) / span + 0.4 * lin(f));
        const top = 18, bottom = h - 18, rowY = (s) => bottom - (s / (this.rig.inst.strings - 1)) * (bottom - top);   // high e on top
        return { w, h, open, xAt, rowY, top, bottom };
    }

    _hit(e) {
        const r = this.canvas.getBoundingClientRect(), L = this._layout(), x = e.clientX - r.left, y = e.clientY - r.top;
        let s = 0, best = Infinity;
        for (let i = 0; i < this.rig.inst.strings; i++) { const d = Math.abs(L.rowY(i) - y); if (d < best) { best = d; s = i; } }
        let f = 0;
        if (x >= L.open) { f = FRETS; for (let k = 1; k <= FRETS; k++) if (x < L.xAt(k)) { f = k; break; } }
        return { s, f, y };
    }

    _wireBoard() {
        let down = false, lastS = -1;
        const pluck = (s, f) => { this.rig.play(s, f, 0, 1, this.rig.bend); this.flash.set(s + ',' + f, performance.now()); lastS = s; };
        this.canvas.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            down = true;
            // one click or drag is one step; held Shift keeps adding to the same one
            if (!e.shiftKey) this.rig.chordNext = false;
            this.rig.chordNext = true;
            const h = this._hit(e);
            pluck(h.s, h.f);
        });
        this.canvas.addEventListener('mousemove', (e) => {
            const h = this._hit(e);
            this.hover = h;
            // dragging across the strings strums every one crossed, at the fret under the pointer
            if (down && h.s !== lastS) {
                const dir = Math.sign(h.s - lastS);
                for (let s = lastS + dir; dir && s !== h.s + dir; s += dir) pluck(s, h.f);
            }
        });
        this.canvas.addEventListener('mouseleave', () => { this.hover = null; });
        window.addEventListener('mouseup', (e) => { if (down && !e.shiftKey) this.rig.chordNext = false; down = false; lastS = -1; });
        this.canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.rig.mute(); });
    }

    _draw() {
        const c = this.canvas, L = this._layout(), dpr = Math.min(2, window.devicePixelRatio || 1);
        if (c.width !== Math.round(L.w * dpr)) { c.width = Math.round(L.w * dpr); c.height = Math.round(L.h * dpr); }
        const g = c.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, L.w, L.h);
        // rosewood board with grain, the bone nut, the open-string column
        const wood = g.createLinearGradient(0, 0, 0, L.h);
        wood.addColorStop(0, '#4a2c1d'); wood.addColorStop(0.5, '#3a2216'); wood.addColorStop(1, '#2c1810');
        g.fillStyle = '#1a1512'; g.fillRect(0, 0, L.w, L.h);
        g.fillStyle = wood; g.fillRect(L.open, 6, L.w - L.open - 4, L.h - 12);
        g.globalAlpha = 0.12; g.strokeStyle = '#000';
        for (let i = 0; i < 40; i++) { const y = 8 + ((i * 37) % (L.h - 16)); g.beginPath(); g.moveTo(L.open, y); g.bezierCurveTo(L.w * 0.3, y + 3, L.w * 0.6, y - 3, L.w, y + 1); g.stroke(); }
        g.globalAlpha = 1;
        // inlays
        g.fillStyle = '#e9e0c8';
        const mid = (L.top + L.bottom) / 2;
        for (const f of [3, 5, 7, 9, 15, 17, 19, 21]) { g.beginPath(); g.arc((L.xAt(f) + L.xAt(f - 1)) / 2, mid, 5, 0, 7); g.fill(); }
        for (const dy of [-0.27, 0.27]) { g.beginPath(); g.arc((L.xAt(12) + L.xAt(11)) / 2, mid + dy * (L.bottom - L.top), 5, 0, 7); g.fill(); }
        // frets and their numbers
        g.fillStyle = '#cfd3d8';
        for (let f = 1; f <= FRETS; f++) g.fillRect(L.xAt(f) - 1.5, 6, 3, L.h - 12);
        g.fillStyle = '#efe7d2'; g.fillRect(L.open - 5, 4, 6, L.h - 8);
        g.font = '10px system-ui'; g.fillStyle = '#9b8a76'; g.textAlign = 'center';
        for (let f = 1; f <= FRETS; f++) g.fillText(String(f), (L.xAt(f) + L.xAt(f - 1)) / 2, L.h - 1);
        // strings (wound ones thicker), their tuning in the open column
        const now = performance.now();
        const seqNotes = this.nowStep >= 0 && this.rig.steps[this.nowStep] ? this.rig.steps[this.nowStep].notes : [];
        const N = this.rig.inst.strings, STD = this.rig.inst.standard;
        for (let s = 0; s < N; s++) {
            const y = L.rowY(s), midi = this.rig.s.tuning[s];
            g.strokeStyle = s < 3 ? '#b9b2a6' : '#e2e4e8'; g.lineWidth = N === 4 ? 4 - s * 0.6 : [3.2, 2.7, 2.2, 1.7, 1.3, 1][s];
            g.beginPath(); g.moveTo(L.open - 4, y); g.lineTo(L.w, y); g.stroke();
            g.fillStyle = midi !== STD[s] ? '#ffb08f' : '#d9b47a';
            g.font = 'bold 12px system-ui'; g.textAlign = 'right';
            g.fillText(noteName(midi), L.open - 10, y + 4);
            for (let f = 0; f <= FRETS; f++) {
                const x = f === 0 ? L.open - 26 : (L.xAt(f) + L.xAt(f - 1)) / 2;
                const t = this.flash.get(s + ',' + f), lit = t ? Math.max(0, 1 - (now - t) / 450) : 0;
                const seq = seqNotes.some((n) => n[0] === s && n[1] === f);
                const hov = this.hover && this.hover.s === s && this.hover.f === f;
                if (lit > 0 || seq || hov) {
                    g.fillStyle = seq ? '#ff6a3d' : `rgba(255,${180 - lit * 60},90,${hov && !lit ? 0.45 : 0.35 + lit * 0.65})`;
                    g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
                    g.fillStyle = '#fff'; g.font = 'bold 9px system-ui'; g.textAlign = 'center';
                    g.fillText(noteName(midi + f), x, y + 3);
                } else if (this.showNames && f > 0) {
                    g.fillStyle = 'rgba(255,240,220,0.32)'; g.font = '9px system-ui'; g.textAlign = 'center';
                    g.fillText(noteName(midi + f).replace(/-?\d+$/, ''), x, y - 4);
                }
            }
        }
    }

    // ---------------------------------------------------------------- panels
    _renderTuning() {
        const R = this.rig;
        this.tuneBox.textContent = '';
        const N = R.inst.strings, STD = R.inst.standard;
        for (let s = N - 1; s >= 0; s--) {
            const m = R.s.tuning[s], lo = STD[s] + TUNE_RANGE[0], hi = STD[s] + TUNE_RANGE[1];
            this.tuneBox.append(
                el('small', { text: String(N - s), title: `string ${N - s}`, style: 'color:#998' }),
                el('button', { text: '♭', title: 'tune down a semitone', onclick: () => { if (m > lo) R.tune(s, m - 1); this._renderTuning(); this._draw(); } }),
                el('span', { text: noteName(m), style: m !== STD[s] ? 'color:#ffb08f' : '' }),
                el('button', { text: '♯', title: 'tune up a semitone', onclick: () => { if (m < hi) R.tune(s, m + 1); this._renderTuning(); this._draw(); } }));
        }
    }

    _renderGuitar() {
        const S = this.rig.s;
        this.pickupBtns.forEach((b, i) => b.classList.toggle('on', i === S.pickup));
        this.vol.value = S.volume;
        this.tone.value = S.tone;
        const amp = this.o.plugged && this.o.plugged();
        this.status.textContent = amp ? '· plugged into the amp' : '· unplugged';
        this.ampBtn.disabled = !this.o.ampNear || !this.o.ampNear();
    }

    /** Everything a loaded song can change: tuning, the sequence's settings and steps, the song list. */
    _renderAll() { this._renderTuning(); this._renderGuitar(); this._renderSeq(); this._renderSongs(); }

    _renderSongs() {
        const names = this.rig.songNames();
        this.songSel.textContent = '';
        this.songSel.append(el('option', { value: '', text: names.length ? '— pick —' : '(none saved)' }), ...names.map((n) => el('option', { value: n, text: n })));
        this.songSel.value = this.rig.song && names.includes(this.rig.song) ? this.rig.song : '';
        // the band's parts for this song, each with its switch
        const B = this.o.band;
        this.bandBox.textContent = '';
        if (B && B.parts) {
            this.bandBox.append('Band');
            for (const part of Object.keys(B.parts)) {
                const c = el('input', { type: 'checkbox', onchange: (e) => B.setOn(part, e.target.checked) });
                c.checked = B.on[part] !== false;
                this.bandBox.append(el('label', { title: `play the song's ${part} along with the guitar` }, c, ' ' + part));
            }
            if (B.parts.bass && this.o.onBassAmp) this.bandBox.append(el('button', { text: 'Bass amp…', title: "the band's bass plays through this amp", onclick: () => this.o.onBassAmp() }));
        } else if (B && this.rig.song) this.bandBox.append(el('span', { title: 'Parts are fetched when a song is imported from its link', text: 'No band saved for this song: import its link again', style: 'opacity:.75' }));
    }

    _saveSong() {
        const name = (this.tabName.value || this.rig.song || '').trim() || `Song ${this.rig.songNames().length + 1}`;
        this.tabStatus.textContent = this.rig.saveSong(name) ? `saved "${name}"` : 'could not save (storage full?)';
        this._renderSongs();
    }

    /** A parsed track in: converted, saved as a song and loaded; says how it went. */
    _importTrack(track, fallbackName) {
        try {
            const name = this.tabName.value.trim() || fallbackName;
            const sg = this.rig.importTab(track, name);
            const notes = sg.steps.filter((x) => x.notes.length).length;
            this.tabStatus.textContent = `"${name}": ${notes} notes / chords at ${sg.bpm} BPM` + (sg.swing ? `, swing ${sg.swing}ths` : '') + (sg.notesDropped ? ` (${sg.notesDropped} notes left out)` : '') + (sg.ignored && sg.ignored.length ? ` · not played: ${sg.ignored.join(', ')}` : '') + (sg.notSaved ? ' · not saved (storage full)' : '');
            this.tabName.value = '';
            this._renderAll();
            return { name, sg };
        } catch (e) { this.tabStatus.textContent = 'Import failed: ' + e.message; return null; }
    }

    /** The song's other parts (0.json, 1.json... beside the one imported), for the band. */
    async _importBand(u, done) {
        const B = this.o.band;
        if (!B || !done) return;
        const m = u.pathname.match(/^(.*\/)(\d+)\.json$/i);
        if (!m) { B.importParts(done.name, []); this._renderSongs(); return; }
        const tries = [];
        for (let i = 0; i < 16; i++) tries.push(fetch(u.origin + m[1] + i + '.json').then((res) => (res.ok ? res.json() : null)).catch(() => null));
        const tracks = (await Promise.all(tries)).filter(Boolean);
        const found = B.importParts(done.name, tracks, done.sg.swing, +m[2]);
        if (this.o.onTracks) this.o.onTracks(tracks);
        this.tabStatus.textContent += found.length ? ` · band: ${found.join(', ')}${B.unsaved ? " (storage full: they won't be here next time)" : ''}` : ' · this song has no other parts';
        this._renderSongs();
    }

    async _importUrl() {
        const url = this.tabUrl.value.trim();
        let u;
        try { u = new URL(url); } catch (e) { this.tabStatus.textContent = 'Paste the link of the track .json'; return; }
        if (u.protocol !== 'https:' || !/\.json$/i.test(u.pathname)) { this.tabStatus.textContent = "That isn't a track .json link (https://…/<number>.json)"; return; }
        this.tabStatus.textContent = 'Loading…';
        try {
            const res = await fetch(u.href);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const track = await res.json();
            const ids = u.pathname.split('/').filter(Boolean);
            const done = this._importTrack(track, `Songsterr ${track.songId || ids[0] || ''} – ${track.name || 'track ' + (track.partId ?? ids[ids.length - 1])}`.trim());
            await this._importBand(u, done);
        } catch (e) { this.tabStatus.textContent = 'Import failed: ' + e.message; }
    }

    async _importFile(file) {
        if (!file) return;
        try { const done = this._importTrack(JSON.parse(await file.text()), file.name.replace(/\.json$/i, '')); if (done && this.o.band) { this.o.band.importParts(done.name, []); this._renderSongs(); } } catch (e) { this.tabStatus.textContent = 'Import failed: ' + e.message; }
        this.tabFile.value = '';
    }

    _renderSeq() {
        const S = this.rig.s;
        this.loop.checked = S.loop;
        this.bpm.value = S.bpm;
        this.div.value = String(S.div);
        this.swing.value = String(S.swing || 0);
        this.tsN.value = String(S.ts[0]);
        this.tsD.value = String(S.ts[1]);
        this.recBtn.classList.toggle('on', !!this.rig.seq.recording);
        this.playBtn.textContent = this.rig.seq.playing ? '■ Stop' : '▶ Play';
        this.playBtn.classList.toggle('on', !!this.rig.seq.playing);
        this._renderSteps();
    }

    _renderSteps() {
        const steps = this.rig.steps;
        this.count.textContent = `${steps.length} step${steps.length === 1 ? '' : 's'}`;
        this.steps.textContent = '';
        const bars = barMap(steps, this.rig.s.ts, this.rig.s.div);
        steps.forEach((st, i) => {
            const B = bars[i];
            const label = (st.trem ? '≡' : '') + (st.up ? '↑' : '') + (st.notes.length ? st.notes.map(([s, f, b, fx]) => noteMark(noteName(this.rig.s.tuning[s] + f), b, fx)).join('+') : 'rest') + (st.bpm ? ` ♩=${st.bpm}` : '');
            this.steps.append(el('div', { class: 'gtr-step' + (st.notes.length ? '' : ' rest') + (B.bar ? ' bar' : ''),
                title: (B.bar ? `bar ${B.bar} (${B.ts.join('/')}) · ` : '') + 'click: hear it · Shift+click: time signature change here · right click: remove',
                onclick: (e) => {
                    if (!e.shiftKey) { this.rig.strum(st.notes); return; }
                    this.rig.setStepTs(i, st.ts ? null : [Math.max(1, Math.min(32, Math.round(+this.tsN.value) || 4)), +this.tsD.value]);
                },
                oncontextmenu: (e) => { e.preventDefault(); this.rig.removeStep(i); } },
                (st.ts || i === 0) && B.bar ? el('i', { class: 'ts', text: B.ts.join('/') }) : null,
                el('b', { text: B.bar ? '|' + B.bar : String(i + 1) }), label, this._stepLen(st, i), st.notes.some((n) => n[1] > 0) ? this._stepBend(st, i) : '', st.notes.length ? this._stepFx(st, i) : ''));
        });
        this.steps.scrollLeft = this.steps.scrollWidth;
        this._markStep();
    }

    /** The step's articulation (slides, hammer-ons, vibrato, palm mute, ...; "fx" none). */
    _stepFx(st, i) {
        const stop = (e) => e.stopPropagation(), fx = (st.notes.find((n) => n[3]) || [])[3];
        const cur = Object.keys(ARTICULATIONS).find((k) => {
            const A = ARTICULATIONS[k];
            return A.step ? Object.keys(A.step).every((q) => st[q]) : fx && Object.entries(A.fx).every(([q, v]) => fx[q] === v);
        }) || '';
        const sel = el('select', { class: 'gtr-len', title: 'articulation', onclick: stop, onmousedown: stop, oncontextmenu: stop,
            onchange: (e) => this.rig.setStepFx(i, e.target.value) },
            el('option', { value: '', text: 'fx' }), ...Object.entries(ARTICULATIONS).map(([k, A]) => el('option', { value: k, text: A.name })));
        sel.value = cur;
        return sel;
    }

    /** Bends the step's fretted notes ("—": straight). */
    _stepBend(st, i) {
        const stop = (e) => e.stopPropagation(), b = (st.notes.find((n) => n[2]) || [])[2] || 0;
        const sel = el('select', { class: 'gtr-len', title: 'bend this step', onclick: stop, onmousedown: stop, oncontextmenu: stop,
            onchange: (e) => this.rig.setStepBend(i, +e.target.value || null) },
            el('option', { value: '0', text: '—' }), ...BENDS.map(([v, n]) => el('option', { value: String(v), text: '↗' + n })));
        sel.value = String(b);
        return sel;
    }

    /** The step's own note length; "·" follows the sequence's. */
    _stepLen(st, i) {
        const stop = (e) => e.stopPropagation();
        const sel = el('select', { class: 'gtr-len', title: "this step's length", onclick: stop, onmousedown: stop, oncontextmenu: stop,
            onchange: (e) => this.rig.setStepDiv(i, +e.target.value || null) },
            el('option', { value: '0', text: '·' }), ...DIVS.map(([d, n]) => el('option', { value: String(d), text: n })),
            // (an imported step's exact length: a dotted note, a quintuplet...)
            st.len ? el('option', { value: 'len', text: fmtLen(st.len) }) : null);
        sel.value = st.len ? 'len' : String(st.div || 0);
        return sel;
    }

    _markStep() {
        const kids = this.steps.children;
        for (let i = 0; i < kids.length; i++) kids[i].classList.toggle('now', i === this.nowStep);
        if (this.nowStep >= 0 && kids[this.nowStep]) kids[this.nowStep].scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (this.nowStep < 0) this._renderPlayBtn();
    }

    _renderPlayBtn() {
        this.playBtn.textContent = this.rig.seq.playing ? '■ Stop' : '▶ Play';
        this.playBtn.classList.toggle('on', !!this.rig.seq.playing);
    }

    _togglePlay() {
        if (this.rig.seq.playing) this.rig.stop(); else this.rig.start();
        this._renderPlayBtn();
    }

    _toggleRec() {
        this.rig.setRecording(!this.rig.seq.recording);
        if (this.rig.seq.recording && this.rig.seq.playing) this.rig.stop();
        this._renderSeq();
    }

    _setBpm(v) {
        this.rig.set({ bpm: v });
        this.bpm.value = this.rig.s.bpm;
    }

    _tap() {
        const now = performance.now();
        this._taps = (this._taps || []).filter((t) => now - t < 2500);
        this._taps.push(now);
        if (this._taps.length >= 2) {
            const iv = (this._taps[this._taps.length - 1] - this._taps[0]) / (this._taps.length - 1);
            this._setBpm(Math.round(60000 / iv));
        }
    }

    open() {
        if (this.isOpen) return;
        this.isOpen = true;
        this.root.classList.add('open');
        try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* not locked */ }
        this._renderAll();
        const loop = () => { if (!this.isOpen) return; this._draw(); this._renderGuitarStatus(); requestAnimationFrame(loop); };
        requestAnimationFrame(loop);
    }

    _renderGuitarStatus() {
        const amp = this.o.plugged && this.o.plugged();
        const t = amp ? '· plugged into the amp' : '· unplugged';
        if (this.status.textContent !== t) this.status.textContent = t;
        const off = !this.o.ampNear || !this.o.ampNear();
        if (this.ampBtn.disabled !== off) this.ampBtn.disabled = off;
    }

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.root.classList.remove('open');
        this.rig.chordNext = false;
        if (this.o.onClose) this.o.onClose();
    }
}

/** The amp's front panel: power, channel, the knobs (drag up / down or scroll), cabinet, mic, presets, the input jack. */
export class AmpUI {
    /** @param {object} o { rig, onClose(), canPlug: () => bool, plugged: () => bool, onPlug(on), onChange(amp), bandPlayer: () => bool (the band's player has the jack: no unplugging, and a note to set the tone by) } */
    constructor(o) {
        this.o = o;
        this.rig = o.rig;
        this.isOpen = false;
        injectCss();
        this.root = el('div', { class: 'amp-ui' });
        document.body.appendChild(this.root);
        window.addEventListener('keydown', (e) => {
            if (!this.isOpen) return;
            if (e.key === 'Escape' || e.code === 'KeyE') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); }
        }, true);
    }

    _set(patch) {
        this.rig.set({ amp: patch });
        if (this.o.onChange) this.o.onChange(this.rig.s.amp);
    }

    _knob(key, label) {
        return this._knobOf(() => this.rig.s.amp[key], (v) => this._set({ [key]: v }), label);
    }

    /** A knob reading get() and turning with set(v) (0..1). */
    _knobOf(get, set, label) {
        const c = el('canvas', { width: '70', height: '70' });
        const draw = () => {
            const g = c.getContext('2d'), v = get();
            g.clearRect(0, 0, 70, 70);
            for (let i = 0; i <= 10; i++) { const a = (-225 + i * 27) * Math.PI / 180; g.strokeStyle = '#888'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(35 + Math.cos(a) * 28, 35 + Math.sin(a) * 28); g.lineTo(35 + Math.cos(a) * 33, 35 + Math.sin(a) * 33); g.stroke(); }
            const sk = g.createRadialGradient(30, 28, 2, 35, 35, 25); sk.addColorStop(0, '#f4f5f7'); sk.addColorStop(1, '#8d9096');
            g.fillStyle = sk; g.beginPath(); g.arc(35, 35, 24, 0, 7); g.fill();
            g.fillStyle = '#121214'; g.beginPath(); g.arc(35, 35, 16, 0, 7); g.fill();
            const a = (-225 + v * 270) * Math.PI / 180;
            g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(35 + Math.cos(a) * 6, 35 + Math.sin(a) * 6); g.lineTo(35 + Math.cos(a) * 15, 35 + Math.sin(a) * 15); g.stroke();
            num.textContent = (v * 10).toFixed(1);
        };
        const num = el('small', { style: 'color:#aaa' });
        let drag = null;
        c.addEventListener('mousedown', (e) => { drag = { y: e.clientY, v: get() }; e.preventDefault(); });
        window.addEventListener('mousemove', (e) => { if (!drag) return; set(Math.max(0, Math.min(1, drag.v + (drag.y - e.clientY) / 160))); draw(); });
        window.addEventListener('mouseup', () => { drag = null; });
        c.addEventListener('wheel', (e) => { e.preventDefault(); set(Math.max(0, Math.min(1, get() - Math.sign(e.deltaY) * 0.05))); draw(); }, { passive: false });
        c.addEventListener('dblclick', () => { set(0.5); draw(); });
        this._draws.push(draw);
        return el('div', { class: 'amp-knob' }, c, el('label', { text: label }), num);
    }

    _render() {
        const A = this.rig.s.amp;
        this._draws = [];
        this.root.textContent = '';
        const plugged = this.o.plugged && this.o.plugged(), can = this.o.canPlug && this.o.canPlug(), band = this.o.bandPlayer && this.o.bandPlayer();
        const sel = (opts, value, fn) => { const s = el('select', { onchange: (e) => { fn(e.target.value); this._render(); } }, ...opts.map((o) => el('option', { value: o, text: o }))); s.value = value; return s; };
        this.root.append(
            el('button', { class: 'gtr-close', style: 'position:absolute;right:12px;top:10px', text: 'Close', onclick: () => this.close() }),
            el('h3', { text: 'Kaj Deluxe Reverb' }),
            el('div', { class: 'amp-row' },
                el('button', { class: A.on ? 'on' : '', text: A.on ? '⏻ On' : '⏻ Off', onclick: () => { this._set({ on: !A.on }); this._render(); } }),
                el('button', { class: plugged ? 'on' : '', text: plugged ? 'Unplug the guitar' : 'Plug the guitar in', disabled: band || (!plugged && !can) ? '' : null, onclick: () => { this.o.onPlug(!plugged); this._render(); } }),
                band ? el('button', { text: '▶ Test note', onclick: () => this.rig.play(0, 3, 0, 0.36) }) : '',
                el('span', { style: 'color:#999', text: band ? "The band's bass is plugged in" : plugged ? 'Cable in the input jack' : can ? '' : `(hold the ${this.o.rig.inst.name} to plug it in)` })),
            el('div', { class: 'amp-row' }, 'Channel', ...Object.entries(CHANNELS).map(([k, c]) => el('button', { class: A.channel === k ? 'on' : '', text: c.name, onclick: () => { this._set({ channel: k }); this._render(); } }))),
            el('div', { class: 'amp-knobs' },
                this._knob('gain', 'Gain / Drive'), this._knob('bass', 'Bass'), this._knob('mid', 'Mid'), this._knob('treble', 'Treble'),
                this._knob('presence', 'Presence'), this._knob('reverb', 'Reverb'), this._knob('master', 'Master')),
            el('div', { class: 'amp-row' },
                'Cabinet', sel(Object.keys(CABS), A.cab, (v) => this._set({ cab: v })),
                'Mic', sel(Object.keys(MICS), A.mic, (v) => this._set({ mic: v })),
                'Preset', (() => { const s = el('select', { onchange: (e) => { if (AMP_PRESETS[e.target.value]) this._set(Object.assign({}, AMP_PRESETS[e.target.value])); this._render(); } }, el('option', { value: '', text: 'Choose…' }), ...Object.keys(AMP_PRESETS).map((k) => el('option', { value: k, text: k }))); return s; })()),
            el('h3', { text: 'Pedal board', style: 'font-size:18px;margin:12px 0 0' }),
            el('div', { class: 'pedals' }, ...PEDALS.map((P) => this._pedal(P))),
            el('div', { style: 'color:#888;font-size:11px;margin-top:6px', text: 'Drag a knob up / down or scroll it · double click: noon · the round button switches a pedal · with the guitar out: L is the looper footswitch, Shift+L stop (again: clear) · E / Esc: close' }));
        for (const d of this._draws) d();
    }

    /** One pedal: its name, LED and footswitch, its knobs (the looper's buttons and loop bar). */
    _pedal(P) {
        const R = this.rig, st = () => R.s.pedals[P.id];
        const led = el('div', { class: 'led' + (st().on ? ' on' : '') });
        const knobs = el('div', { class: 'pk' }, ...P.knobs.map(([key, label]) => this._knobOf(() => st().k[key], (v) => R.setPedal(P.id, { k: { [key]: v } }), label)));
        const card = el('div', { class: 'pedal', style: `background:${P.color}` }, el('h5', { text: P.name }), led, knobs);
        if (P.id === 'looper') {
            const lp = el('div', { class: 'lp' }), bar = el('i'), btn = (text, cmd, title) => el('button', { text, title, style: 'padding:2px 7px', onclick: () => { if (!R.looperCmd(cmd)) lp.textContent = 'plug in first'; } });
            this._looperView = () => {
                const L = R.looper || {}, names = { empty: 'empty', rec: '● recording', play: '▶ playing', dub: '● overdubbing', stop: '■ stopped' };
                lp.textContent = (names[L.mode] || '') + (L.len ? ` · ${L.len.toFixed(1)} s` : '');
                bar.style.width = ((L.pos || 0) * 100).toFixed(1) + '%';
            };
            this._looperView();
            card.append(el('div', { style: 'display:flex;gap:3px' }, btn('● ▶', 'press', 'record / play / overdub (L)'), btn('■', 'stop', 'stop (Shift+L)'), btn('✕', 'clear', 'clear (Shift+L when stopped)')), el('div', { class: 'bar' }, bar), lp,
                el('button', { class: 'fs', title: st().on ? 'loop playback on' : 'loop playback muted', onclick: () => { R.setPedal(P.id, { on: !st().on }); this._render(); } }));
        } else card.append(el('button', { class: 'fs', title: 'switch it on / off', onclick: () => { R.setPedal(P.id, { on: !st().on }); led.classList.toggle('on', st().on); if (this.o.onChange) this.o.onChange(R.s.amp); } }));
        return card;
    }

    open() {
        if (this.isOpen) return;
        this.isOpen = true;
        try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* not locked */ }
        this._render();
        this.root.classList.add('open');
        const loop = () => { if (!this.isOpen) return; if (this._looperView) this._looperView(); requestAnimationFrame(loop); };
        requestAnimationFrame(loop);
    }

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.root.classList.remove('open');
        if (this.o.onClose) this.o.onClose();
    }
}
