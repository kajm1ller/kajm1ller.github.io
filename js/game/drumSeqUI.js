/**
 * Kaj Simulator - the drum sequencer's screen (DOM): one bar at a time as a grid, rows of drums, a cell per grid line.
 * B on the drum stool opens it. Filled by clicking, or from a Songsterr part's .json (a link or a saved file).
 * Uses guitarUI.js's panel styles.
 */
import { DRUM_DIVS, rowsFor, emptyDrumSong, tabToDrumSong, findDrumTrack, barDiv } from './drumSeq.js';
import { TS_DENS } from './guitar.js';

const CSS = `
.drq-grid{display:grid;gap:2px;overflow:auto;max-height:58vh;padding-bottom:2px}
.gtr-ui button.drq-name{border:0;color:#ddd;font:500 13px/1 var(--ui-font);text-align:right;padding:0 8px 0 0;height:18px;white-space:nowrap;position:sticky;left:0;z-index:1;background:#111316}
.gtr-ui button.drq-name:hover{color:var(--ui-fg);background:#111316}
.gtr-ui button.drq-cell{min-width:20px;height:18px;border:0;border-radius:3px;background:#ffffff14;padding:0}
.gtr-ui button.drq-cell.beat{background:#ffffff2b}
.gtr-ui button.drq-cell:hover{outline:1px solid var(--ui-fg)}
.gtr-ui button.drq-cell.on{background:var(--ui-accent)}
.drq-head{height:4px;border-radius:2px;background:#ffffff14}
.drq-head.now{background:var(--ui-fg)}
.drq-bar input[type=number]{width:58px}
`;
const el = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k === 'text') e.textContent = v;
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (k === 'value' || k === 'checked' || k === 'disabled') e[k] = v;
        else e.setAttribute(k, v);
    }
    e.append(...kids);
    return e;
};

export class DrumSeqUI {
    /** @param {object} o { seq (DrumSequencer), audition(note), onClose } */
    constructor(o) {
        this.o = o;
        this.isOpen = false;
        this.bar = 0;
        if (typeof document === 'undefined') return;
        document.head.appendChild(el('style', { text: CSS }));
        const S = o.seq;
        this.playBtn = el('button', { text: '▶ Play', onclick: () => { if (S.playing) S.stop(); else S.start(this.bar); this._render(); } });
        this.loop = el('input', { type: 'checkbox', onchange: (e) => { S.song.loop = e.target.checked; S.save(); } });
        this.swing = el('select', { title: 'swing: each pair of 8ths (or 16ths) played long-short', onchange: (e) => { S.song.swing = +e.target.value; S.save(); e.target.blur(); } },
            el('option', { value: '0', text: 'Straight' }), el('option', { value: '8', text: 'Swing 8ths' }), el('option', { value: '16', text: 'Swing 16ths' }));
        this.div = el('select', { title: 'the grid', onchange: (e) => { S.song.div = +e.target.value; S.save(); e.target.blur(); this._render(); } },
            ...DRUM_DIVS.map((d) => el('option', { value: String(d), text: d % 3 ? `1/${d}` : `1/${(d / 3) * 2} triplets` })));
        this.barLabel = el('span', { style: 'min-width:92px;text-align:center' });
        this.bpm = el('input', { type: 'number', min: '20', max: '300', title: 'tempo from this bar on', onchange: (e) => { S.setBpm(this.bar, +e.target.value); } });
        this.tsN = el('input', { type: 'number', min: '1', max: '32', title: 'beats in this bar', onchange: () => this._setTs() });
        this.tsD = el('select', { title: 'the beat note', onchange: () => this._setTs() }, ...TS_DENS.map((d) => el('option', { value: String(d), text: String(d) })));
        this.grid = el('div', { class: 'drq-grid' });
        this.songSel = el('select', { title: 'load a saved beat', onchange: (e) => { if (e.target.value) { S.loadSong(e.target.value); this.bar = 0; this._render(); } e.target.blur(); } });
        this.name = el('input', { type: 'text', placeholder: 'name', style: 'width:150px' });
        this.url = el('input', { type: 'text', placeholder: 'Songsterr part .json link (any part of the song: its drums are found)', style: 'flex:1 1 240px;min-width:140px' });
        this.file = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: (e) => this._importFile(e.target.files[0]) });
        this.status = el('div', { style: 'opacity:.8;margin-top:5px;min-height:1.2em' });
        const nav = (d) => () => this._goBar(this.bar + d);
        this.root = el('div', { class: 'gtr-ui' },
            el('div', { class: 'gtr-row', style: 'margin-top:0;align-items:center;justify-content:space-between' },
                el('b', { text: 'Drum sequencer' }),
                el('button', { text: 'Close (B)', onclick: () => this.close() })),
            el('div', { class: 'gtr-box', style: 'margin-top:6px' },
                el('div', { class: 'drq-bar', style: 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:6px' },
                    this.playBtn, el('label', {}, this.loop, ' loop'), this.swing, this.div,
                    el('button', { text: '|◀', title: 'first bar', onclick: () => this._goBar(0) }), el('button', { text: '◀', onclick: nav(-1) }), this.barLabel, el('button', { text: '▶', onclick: nav(1) }),
                    'BPM', this.bpm, 'Time', this.tsN, '/', this.tsD,
                    el('button', { text: '+ Bar', title: 'a new empty bar after this one', onclick: () => { S.addBar(this.bar); this._goBar(this.bar + 1); } }),
                    el('button', { text: 'Copy bar', title: 'a copy of this bar after it', onclick: () => { S.addBar(this.bar, true); this._goBar(this.bar + 1); } }),
                    el('button', { text: 'Delete bar', onclick: () => { S.removeBar(this.bar); this._goBar(this.bar); } })),
                this.grid),
            el('div', { class: 'gtr-box', style: 'margin-top:6px' },
                el('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;align-items:center' },
                    'Beats', this.songSel,
                    this.name, el('button', { text: 'Save as', onclick: () => this._save() }),
                    el('button', { text: 'Delete', onclick: () => { if (this.songSel.value) { S.deleteSong(this.songSel.value); this._renderSongs(); } } }),
                    el('button', { text: 'New', onclick: () => { S.setSong(emptyDrumSong()); this.bar = 0; this._render(); } })),
                el('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px' },
                    this.url, el('button', { text: 'Import drums', onclick: () => this._importUrl() }), el('button', { text: 'File…', onclick: () => this.file.click() }), this.file),
                this.status));
        // typing in a box isn't playing the drums
        this.root.addEventListener('keydown', (e) => { if (/INPUT|SELECT/.test(e.target.tagName) && e.target.type !== 'checkbox') e.stopPropagation(); });
        // (clicks on the panel aren't clicks on the world)
        for (const ev of ['mousedown', 'mouseup', 'click', 'wheel']) this.root.addEventListener(ev, (e) => e.stopPropagation());
        // (a clicked button doesn't keep the focus: Space is the kick, not that button again)
        this.root.addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') e.target.blur(); }, true);
        window.addEventListener('keydown', (e) => { if (this.isOpen && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); } }, true);
        document.body.appendChild(this.root);
        S.onChange = () => { if (this.isOpen) this._render(); };
    }

    open() {
        if (this.isOpen) return;
        this.isOpen = true;
        this.root.classList.add('open');
        try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* not locked */ }
        this._render();
        const loop = () => { if (!this.isOpen) return; this._follow(); requestAnimationFrame(loop); };
        requestAnimationFrame(loop);
    }
    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.root.classList.remove('open');
        if (this.o.onClose) this.o.onClose();
    }

    _goBar(i) { this.bar = Math.max(0, Math.min(this.o.seq.song.bars.length - 1, i)); this._render(); }
    _setTs() { this.o.seq.setTs(this.bar, [Math.max(1, Math.min(32, Math.round(+this.tsN.value) || 4)), +this.tsD.value]); }

    _render() {
        const S = this.o.seq, song = S.song;
        if (this.bar >= song.bars.length) this.bar = song.bars.length - 1;
        const b = song.bars[this.bar], div = this.viewDiv = barDiv(b, song.div), cols = Math.max(1, Math.round((b.ts[0] / b.ts[1]) * div)), beat = div / b.ts[1];
        this.playBtn.textContent = S.playing ? '■ Stop' : '▶ Play';
        this.loop.checked = song.loop;
        this.swing.value = String(song.swing);
        this.div.value = String(song.div);
        this.barLabel.textContent = `Bar ${this.bar + 1} / ${song.bars.length}`;
        if (document.activeElement !== this.bpm) this.bpm.value = String(Math.round(S.bpmAt(this.bar)));
        if (document.activeElement !== this.tsN) this.tsN.value = String(b.ts[0]);
        this.tsD.value = String(b.ts[1]);
        const G = this.grid;
        G.textContent = '';
        G.style.gridTemplateColumns = `max-content repeat(${cols}, minmax(20px, 1fr))`;
        G.append(el('span'));
        this.heads = [];
        for (let c = 0; c < cols; c++) { const h = el('span', { class: 'drq-head' }); this.heads.push(h); G.append(h); }
        const on = new Set(b.hits.map((h) => h[1] + ':' + Math.round(h[0] * div)));
        const barNow = this.bar;
        for (const [note, name] of rowsFor(song)) {
            G.append(el('button', { class: 'drq-name', text: name, title: 'hear it', onclick: () => this.o.audition(note) }));
            for (let c = 0; c < cols; c++) {
                const isOn = on.has(note + ':' + c);
                G.append(el('button', { class: `drq-cell${c % Math.max(1, Math.round(beat)) === 0 ? ' beat' : ''}${isOn ? ' on' : ''}`, 'aria-label': `${name}, step ${c + 1}${isOn ? ', on' : ''}`, onclick: () => { S.toggle(barNow, c, note, div); if (!isOn) this.o.audition(note); } }));
            }
        }
        this._renderSongs();
    }
    _renderSongs() {
        const S = this.o.seq, names = S.songNames();
        this.songSel.textContent = '';
        this.songSel.append(el('option', { value: '', text: names.length ? '— pick —' : '(none saved)' }), ...names.map((n) => el('option', { value: n, text: n })));
        this.songSel.value = names.includes(S.song.name) ? S.song.name : '';
    }
    /** The bar playing is the one shown, its beat lit. */
    _follow() {
        const S = this.o.seq, p = S.position();
        if (this.playBtn.textContent.startsWith('■') !== S.playing) this.playBtn.textContent = S.playing ? '■ Stop' : '▶ Play';
        if (p && p.bar !== this.bar) this._goBar(p.bar);
        const col = p ? Math.floor(p.pos * this.viewDiv) : -1;
        if (col !== this._col && this.heads) { this.heads.forEach((h, i) => h.classList.toggle('now', i === col)); this._col = col; }
    }

    _save() {
        const S = this.o.seq, name = this.name.value.trim() || S.song.name;
        this.status.textContent = S.saveSong(name) ? `saved "${name}"` : 'could not save (storage full?)';
        this._renderSongs();
    }

    /** A parsed part (and any others of the song) in: its drums become the song loaded, and are saved. */
    _take(tracks, fallback) {
        const tr = findDrumTrack(tracks);
        if (!tr) { this.status.textContent = 'No drum part with notes in that.'; return; }
        const S = this.o.seq, name = `${tr.songId ? 'Songsterr ' + tr.songId + ' – ' : ''}${tr.name || fallback || 'Drums'}`.slice(0, 120);
        const song = tabToDrumSong(tr, name);
        S.setSong(song);
        const saved = S.saveSong(name);
        const hits = S.song.bars.reduce((n, b) => n + b.hits.length, 0);
        this.bar = 0;
        this._render();
        this.status.textContent = `"${name}": ${S.song.bars.length} bars, ${hits} hits at ${Math.round(S.bpmAt(0))} BPM${saved ? '' : " (storage full: it won't be here next time)"}`;
    }
    async _importUrl() {
        let u;
        try { u = new URL(this.url.value.trim()); } catch (e) { this.status.textContent = 'Paste the link of a part .json'; return; }
        const m = u.pathname.match(/^(.*\/)(\d+)\.json$/i);
        if (u.protocol !== 'https:' || !/\.json$/i.test(u.pathname)) { this.status.textContent = "That isn't a part .json link (https://…/<number>.json)"; return; }
        this.status.textContent = 'Loading…';
        try {
            const res = await fetch(u.href);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const tracks = [await res.json()];
            // (the link may be any of the song's parts: the drums are one of those beside it)
            if (!findDrumTrack(tracks) && m) {
                const more = await Promise.all(Array.from({ length: 16 }, (_, i) => fetch(u.origin + m[1] + i + '.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)));
                tracks.push(...more.filter(Boolean));
            }
            this._take(tracks);
        } catch (e) { this.status.textContent = 'Import failed: ' + e.message; }
    }
    async _importFile(file) {
        if (!file) return;
        try { this._take([JSON.parse(await file.text())], file.name.replace(/\.json$/i, '')); } catch (e) { this.status.textContent = 'Import failed: ' + e.message; }
        this.file.value = '';
    }
}
