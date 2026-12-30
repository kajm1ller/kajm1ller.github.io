/**
 * js/game/computers/desktop.js
 *
 * KajOS: what's on a computer's screen. Everything is drawn on a canvas that goes on the monitor in the room (computers.js),
 * never on top of the game: windows you drag, resize, stack and put away, a taskbar, notices, and the programs in apps.js.
 *
 * Drawing also lays out what can be clicked: `hit(x, y, w, h, { click, drag, dbl, wheel })` while drawing puts a region
 * under what was just drawn (clipped to the window it's in, the last one on top), and the mouse is matched against the
 * regions of the last picture. A region with `raw: { move, down, up }` gets the mouse itself (a page of the web). It's only drawn again when something changed (`wants(now)`).
 *
 * All sizes are in a 1280 x 800 desktop whatever the canvas is.
 */
import { APPS } from './apps.js';

export const W = 1280, H = 800, BAR = 40;
// (the same rules as the rest of the game's screens, styles/game-ui.css: plain greys, one colour for what's picked or on,
// green and red only for good and bad)
export const UI = {
    ink: '#17191c', soft: '#5f666e', faint: '#8f969e', paper: '#ffffff', panel: '#eff1f3', hover: '#e4e7ea', line: '#d3d7dc', white: '#ffffff',
    main: '#1f5fa8', pale: '#dbe7f5', good: '#1f7d47', warn: '#8f5a00', bad: '#c0342a', bar: '#17191c', barOn: '#363b42', dark: '#14161a',
    sans: 'Barlow, "Segoe UI", system-ui, sans-serif', mono: 'Consolas, "DejaVu Sans Mono", ui-monospace, monospace'
};
/** The wallpapers: one colour, with the contour lines of some hill in a lighter one. */
export const WALLS = ['#24424a', '#3b3350', '#54282a', '#2f4a35', '#343b45'];
const PAPERS = new Map();
const ADS = [
    ['You are visitor 1,000,000', 'Claim your free ringtone'], ['Doctors hate this fan', 'It goes round AND round'], ['Your computer is slow', 'Download more memory'],
    ['Hot soup in your area', 'It is getting cold'], ['Congratulations!', 'You have won a smaller window'], ['Is your firewall lonely?', 'Meet firewalls near Toledo']
];

/** One line of typed text with a caret. */
export class Field {
    constructor(v = '', max = 200) { this.v = v; this.c = v.length; this.max = max; }
    set(v) { this.v = v; this.c = v.length; }
    put(t) { if (this.v.length + t.length > this.max) return; this.v = this.v.slice(0, this.c) + t + this.v.slice(this.c); this.c += t.length; }
    /** True if the key was typing or moving about in it. */
    key(e) {
        const k = e.key;
        if (e.ctrl) {
            if (k === 'a' || k === 'e') this.c = k === 'a' ? 0 : this.v.length;
            else if (k === 'u') this.set('');
            else return false;
            return true;
        }
        if (k.length === 1) this.put(k);
        else if (k === 'Backspace') { if (this.c) { this.v = this.v.slice(0, this.c - 1) + this.v.slice(this.c); this.c--; } }
        else if (k === 'Delete') this.v = this.v.slice(0, this.c) + this.v.slice(this.c + 1);
        else if (k === 'ArrowLeft') this.c = Math.max(0, this.c - 1);
        else if (k === 'ArrowRight') this.c = Math.min(this.v.length, this.c + 1);
        else if (k === 'Home') this.c = 0;
        else if (k === 'End') this.c = this.v.length;
        else return false;
        return true;
    }
}

export class Desk {
    /** `lab` and the machine this is the screen of; `sound(name)` for clicks and dings. */
    constructor(lab, m, { sound = () => {}, clock = () => '', web = null } = {}) {
        this.lab = lab; this.m = m;
        this.web = web;                     // the real web (web.js), one for all of them
        this.mods = 0;                      // Alt 1, Ctrl 2, Shift 8: held down
        this.sound = sound; this.clock = clock;
        this.windows = [];
        this.mouse = { x: W / 2, y: H / 2, down: false };
        this.hits = [];
        this.grab = null;
        this.over = null;
        this.used = false;                  // someone's at it
        this.dirty = true;
        this.t = 0;
        this.notices = [];
        this.ads = [];
        this._adT = 2;
        this._drawn = -1; this._rev = '';
        this._seq = 0;
        this.menu = false;
        this.code = new Field('', 8);
        this.codeBad = false;
        this.termN = 0;
        this.open('files', null, false);
        this.open('terminal');
    }

    // ---- windows -----------------------------------------------------------------------------------------------------
    get top() { for (let i = this.windows.length - 1; i >= 0; i--) if (!this.windows[i].min) return this.windows[i]; return null; }
    open(id, arg = null, fresh = true) {
        const A = APPS[id];
        if (!A) return null;
        this.menu = false;
        let w = A.many && (fresh || arg) ? null : this.windows.find((x) => x.app === id);
        if (!w) {
            if (this.windows.length >= 14) this.closeWindow(this.windows[0]);
            const n = this._seq++;
            w = { id: n, app: id, title: A.title, w: A.w, h: A.h, x: 90 + (n % 6) * 46, y: 34 + (n % 5) * 34, min: false, big: false, s: {} };
            if (A.at) [w.x, w.y] = A.at;
            this.windows.push(w);
            if (A.init) A.init(w, this, arg);
        } else if (arg && A.arg) A.arg(w, this, arg);
        w.min = false;
        this.raise(w);
        return w;
    }
    raise(w) { this.windows = this.windows.filter((x) => x !== w); this.windows.push(w); this.dirty = true; }
    closeWindow(w) {
        const A = APPS[w.app];
        if (A.close) A.close(w, this);
        this.windows = this.windows.filter((x) => x !== w);
        this.dirty = true;
    }
    /** Runs a line where you can watch it: in the terminal, or a new one if that's busy. */
    inTerminal(line) {
        let w = [...this.windows].reverse().find((x) => x.app === 'terminal' && !x.s.sh.proc && x.s.sh.stack.length === 1);
        if (w) { w.min = false; this.raise(w); } else w = this.open('terminal');
        this.lab.act({ m: this.m.id, sh: w.s.tag, line });
        w.s.up = 0;
    }
    /** Runs a line out of sight; `done(shell)` when it's over. */
    quietly(line, done = null) {
        const s = this.lab.gui(this.m.id, line);
        if (done && s) this._waits = [...(this._waits || []), { s, done }];
        this.dirty = true;
        return s;
    }
    /** What to say about a line run out of sight: its last line. */
    tell(line, title) { this.quietly(line, (s) => { const l = s.lines[s.lines.length - 1]; if (l) this.notice(title, l.s, l.c === 4); }); }
    /** Another player typed in terminal `tag` of this machine: it's on this screen too. */
    mirror(tag) { if (this.m.up && !this.windows.some((w) => w.app === 'terminal' && w.s.tag === tag)) this.open('terminal', tag); }
    notice(title, text, bad = false, act = null) {
        this.notices.push({ title, text: String(text), bad, act, t: this.t });
        if (this.notices.length > 4) this.notices.shift();
        this.dirty = true;
    }

    event(kind, d) {
        const name = (ip) => this.lab.net.nameOf(ip) || ip;
        if (kind === 'message') { this.notice(name(d.from), d.text, false, () => this.open('messages', d.from)); this.sound('ding'); }
        else if (kind === 'alert' && d.from && !(this._warned > this.t)) { this._warned = this.t + 8; this.notice('Someone is at the door', `${name(d.from)}: ${d.text}`, true, () => this.open('security')); this.sound('warn'); }
        else if (kind === 'virus') { this.code.set(''); this.codeBad = false; if (d.kind === 'lock') this.sound('warn'); }
        else if (kind === 'power') {
            this.ads.length = 0;
            // (what was on the screen went with it)
            if (d !== 'on') { for (const w of [...this.windows]) this.closeWindow(w); this.notices.length = 0; this.menu = false; } else { this.sound('start'); this.open('terminal'); }
        }
        this.dirty = true;
    }

    step(dt) {
        this.t += dt;
        const m = this.m;
        if (this._waits) {
            const over = this._waits.filter((w) => !w.s.proc);
            if (over.length) { this._waits = this._waits.filter((w) => w.s.proc); for (const w of over) w.done(w.s); this.dirty = true; }
        }
        if (this.notices.length && this.t - this.notices[0].t > 7) { this.notices.shift(); this.dirty = true; }
        if (m.up && m.virus && m.virus.kind === 'popups') {
            this._adT -= dt;
            if (this._adT <= 0) {
                this._adT = 3 + Math.random() * 4;
                if (this.ads.length < 9) { this.ads.push({ x: 60 + Math.random() * 860, y: 40 + Math.random() * 520, k: Math.floor(Math.random() * ADS.length) }); this.sound('pop'); this.dirty = true; }
            }
        } else if (this.ads.length) { this.ads.length = 0; this.dirty = true; }
        for (const w of this.windows) { const A = APPS[w.app]; if (A.step) A.step(w, this, dt); }
    }

    /** Is there a new picture to draw? */
    wants() {
        const m = this.m, since = this.t - this._drawn;
        if (this.t < this._drawn) return true;
        // (a machine working flat out draws in jerks)
        if (m.up && since < (m.cpu > 88 ? 0.3 : 0.012)) return false;
        if (this.dirty) return true;
        let live = m.state === 'boot' || m.state === 'crash' ? 0.12 : 20;
        for (const w of this.windows) if (!w.min && APPS[w.app].live) live = Math.min(live, APPS[w.app].live);
        if (this.used && m.up) live = Math.min(live, 0.53);          // (the caret)
        if (since >= live) return true;
        return this._sig() !== this._rev;
    }
    _sig() {
        let s = this.m.state + this.lab.rev + (this.m.virus ? this.m.virus.kind : '') + this.clock();
        for (const w of this.windows) if (w.s.sh) s += '|' + w.s.sh.rev + (w.s.sh.proc ? '*' : '');
        return s;
    }

    // ---- the mouse and keyboard ----------------------------------------------------------------------------------------
    _at(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) { const h = this.hits[i]; if (x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h) return h; } return null; }
    move(dx, dy) {
        const M = this.mouse;
        M.x = Math.max(0, Math.min(W - 1, M.x + dx)); M.y = Math.max(0, Math.min(H - 1, M.y + dy));
        if (this.grab && this.grab.raw) { this.grab.raw.move(M.x, M.y, this.grab.b); return; }
        if (this.grab) { this.grab.drag(M.x - this.grab.x0, M.y - this.grab.y0, M.x, M.y); this.dirty = true; return; }
        const h = this._at(M.x, M.y);
        if (h && h.raw) h.raw.move(M.x, M.y, -1);
        const key = h && (h.click || h.drag) ? `${h.x | 0},${h.y | 0},${h.w | 0}` : null;
        if (key !== this.over) { this.over = key; this.dirty = true; }
    }
    press(b = 0) {
        const M = this.mouse, h = this._at(M.x, M.y);
        if (b && !(h && h.raw)) return;
        M.down = true;
        this.sound('click');
        this.dirty = true;
        if (this.menu && !(h && h.menu)) { this.menu = false; if (!h) return; }
        if (!h) return;
        if (h.win && this.windows.includes(h.win) && this.top !== h.win) this.raise(h.win);
        if (h.raw) {
            const L = this._raw, n = L && this.t - L.t < 0.45 && Math.hypot(L.x - M.x, L.y - M.y) < 6 ? L.n % 3 + 1 : 1;
            this._raw = { t: this.t, x: M.x, y: M.y, n };
            this.grab = { raw: h.raw, b, n };
            h.raw.down(M.x, M.y, b, n);
            return;
        }
        const again = this._last && this.t - this._last.t < 0.4 && Math.hypot(this._last.x - M.x, this._last.y - M.y) < 6;
        this._last = again ? null : { t: this.t, x: M.x, y: M.y };
        if (h.drag) this.grab = { drag: h.drag(M.x, M.y) || (() => {}), x0: M.x, y0: M.y };
        if (again && h.dbl) h.dbl(M.x, M.y); else if (h.click) h.click(M.x, M.y);
    }
    release() { const g = this.grab; this.mouse.down = false; if (g && g.raw) g.raw.up(this.mouse.x, this.mouse.y, g.b, g.n); if (g) { this.grab = null; this.dirty = true; } }
    wheel(d) {
        const M = this.mouse;
        for (let i = this.hits.length - 1; i >= 0; i--) {
            const h = this.hits[i];
            if (h.wheel && M.x >= h.x && M.y >= h.y && M.x < h.x + h.w && M.y < h.y + h.h) { h.wheel(Math.sign(d), d); this.dirty = true; return; }
        }
    }
    /** The program that every key goes to as it is, if one's in front. */
    get raw() { const m = this.m, w = this.top; return m.up && !(m.virus && m.virus.kind === 'lock') && w && APPS[w.app].raw ? w : null; }
    /** What the pointer should look like. */
    pointer() { const w = this.raw, h = w && !(this.grab && !this.grab.raw) ? this._at(this.mouse.x, this.mouse.y) : null; return h && h.raw && APPS[h.win.app].cursor ? APPS[h.win.app].cursor(h.win) : 'default'; }
    /** Text from the player's own clipboard. */
    paste(text) {
        const m = this.m, w = this.top;
        if (!m.up) return;
        this.dirty = true;
        if (m.virus && m.virus.kind === 'lock') { this.code.put(text.trim()); return; }
        if (!w) return;
        const A = APPS[w.app];
        if (A.paste) A.paste(w, this, text);
        else if (A.key) for (const c of w.app === 'notepad' ? text.replace(/\r/g, '') : text.split(/[\r\n]/)[0]) A.key(w, this, { key: c === '\n' ? 'Enter' : c });
    }
    key(e) {
        const m = this.m;
        if (e.up) { const w = this.raw; if (w) APPS[w.app].key(w, this, e); return; }
        this.dirty = true;
        this.sound('key');
        if (!m.up) return;
        if (m.virus && m.virus.kind === 'lock') {
            if (e.key === 'Enter') this._unlock(); else if (this.code.key(e)) this.codeBad = false;
            return;
        }
        const w = this.top;
        if (w && APPS[w.app].key) APPS[w.app].key(w, this, e);
    }
    _unlock() { if (!this.lab.act({ m: this.m.id, op: 'unlock', code: this.code.v })) { this.codeBad = true; this.sound('warn'); } this.code.set(''); }

    // ---- drawing -----------------------------------------------------------------------------------------------------------
    draw(ctx, scale) {
        const m = this.m;
        this._drawn = this.t; this.dirty = false; this._rev = this._sig();
        this.hits = [];
        this.c = ctx; this.scale = scale;
        this._clip = [{ x: 0, y: 0, w: W, h: H }];
        this._win = null;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.textBaseline = 'middle';
        if (m.state === 'off') { ctx.fillStyle = '#050607'; ctx.fillRect(0, 0, W, H); return; }
        if (m.state === 'boot') { this._boot(); return; }
        if (m.state === 'crash') { this._crashed(); return; }
        if (m.virus && m.virus.kind === 'lock') { this._locked(); return; }
        this._wall(WALLS[m.wallpaper] || WALLS[0]);
        this._icons();
        for (const w of this.windows) if (!w.min) this._window(w);
        this._ads();
        this._bar();
        this._notices();
    }

    // the drawing kit the programs use
    rect(x, y, w, h, fill, r = 0, stroke = null) {
        const c = this.c;
        c.beginPath();
        if (r) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
        if (fill) { c.fillStyle = fill; c.fill(); }
        if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
    }
    text(s, x, y, { size = 14, col = UI.ink, bold = false, mono = false, align = 'left', max = 0 } = {}) {
        const c = this.c;
        c.font = `${bold ? '600 ' : ''}${size}px ${mono ? UI.mono : UI.sans}`;
        c.fillStyle = col;
        c.textAlign = align;
        s = String(s);
        if (max && c.measureText(s).width > max) { while (s.length > 1 && c.measureText(s + '…').width > max) s = s.slice(0, -1); s += '…'; }
        c.fillText(s, x, y);
        return c.measureText(s).width;
    }
    /** `s` broken into lines no wider than `max`. */
    wrap(s, max, o = {}) {
        this.c.font = `${o.bold ? '600 ' : ''}${o.size || 14}px ${o.mono ? UI.mono : UI.sans}`;
        const out = [];
        for (const para of String(s).split('\n')) {
            let line = '';
            for (const word of para.split(' ')) {
                const t = line ? line + ' ' + word : word;
                if (line && this.c.measureText(t).width > max) { out.push(line); line = word; } else line = t;
            }
            out.push(line);
        }
        return out;
    }
    hit(x, y, w, h, o) {
        const k = this._clip[this._clip.length - 1];
        const x0 = Math.max(x, k.x), y0 = Math.max(y, k.y), x1 = Math.min(x + w, k.x + k.w), y1 = Math.min(y + h, k.y + k.h);
        const hot = x1 > x0 && y1 > y0;
        if (hot) this.hits.push(Object.assign({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, win: this._win }, o));
        const M = this.mouse;
        return hot && this.used && !this.grab && M.x >= x0 && M.y >= y0 && M.x < x1 && M.y < y1;
    }
    clip(x, y, w, h, fn) {
        const k = this._clip[this._clip.length - 1], c = this.c;
        const x0 = Math.max(x, k.x), y0 = Math.max(y, k.y);
        this._clip.push({ x: x0, y: y0, w: Math.max(0, Math.min(x + w, k.x + k.w) - x0), h: Math.max(0, Math.min(y + h, k.y + k.h) - y0) });
        c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
        fn();
        c.restore();
        this._clip.pop();
    }
    btn(label, x, y, w, h, click, { kind = '', on = false, off = false, size = 13 } = {}) {
        const hot = off ? false : this.hit(x, y, w, h, { click });
        const solid = kind === 'bad' ? UI.bad : kind === 'main' || on ? UI.main : null;
        this.rect(x + 0.5, y + 0.5, w - 1, h - 1, off ? UI.panel : solid ? solid : hot ? UI.hover : UI.panel, 4, solid && !off ? null : UI.line);
        if (hot && solid) this.rect(x, y, w, h, 'rgba(255,255,255,0.14)', 4);
        this.text(label, x + w / 2, y + h / 2 + 0.5, { size, align: 'center', col: off ? UI.faint : solid ? '#fff' : UI.ink, max: w - 8 });
    }
    toggle(label, x, y, w, on, click, note = '') {
        const hot = this.hit(x, y, w, note ? 40 : 28, { click });
        if (hot) this.rect(x - 6, y - 2, w + 12, note ? 42 : 30, UI.panel, 4);
        this.rect(x, y + 6, 32, 17, on ? UI.main : '#a4abb3', 8.5);
        this.c.beginPath(); this.c.arc(x + (on ? 23.5 : 8.5), y + 14.5, 6.5, 0, 7); this.c.fillStyle = '#fff'; this.c.fill();
        this.text(label, x + 42, y + 14, { bold: true });
        if (note) this.text(note, x + 42, y + 31, { size: 12, col: UI.soft, max: w - 44 });
    }
    field(f, x, y, w, focus, { mono = false, hint = '', hide = false, click = null } = {}) {
        this.rect(x + 0.5, y + 0.5, w - 1, 27, UI.white, 3, focus ? UI.main : UI.line);
        this.hit(x, y, w, 28, { click: click || (() => {}) });
        this.clip(x + 6, y, w - 12, 28, () => {
            const c = this.c, s = hide ? '•'.repeat(f.v.length) : f.v;
            c.font = `14px ${mono ? UI.mono : UI.sans}`;
            const cx = c.measureText(s.slice(0, f.c)).width, off = Math.max(0, cx - (w - 20));
            if (!s && hint) this.text(hint, x + 7, y + 14, { col: UI.faint, mono });
            this.text(s, x + 7 - off, y + 14, { mono });
            if (focus && this.used && this.t % 1.06 < 0.53) this.rect(x + 7 - off + cx, y + 6, 1.5, 16, UI.ink);
        });
    }
    /** A bar down the side when there's more than fits; the list's wheel. Returns the offset to draw at. */
    scroll(s, key, x, y, w, h, full) {
        const max = Math.max(0, full - h);
        s[key] = Math.max(0, Math.min(max, s[key] || 0));
        this.hit(x, y, w, h, { wheel: (d) => { s[key] = Math.max(0, Math.min(max, s[key] + d * 48)); } });
        if (max > 0) { const k = Math.max(24, h * h / full); this.rect(x + w - 6, y + (h - k) * s[key] / max, 4, k, 'rgba(40,46,54,0.35)', 2); }
        return s[key];
    }
    graph(list, x, y, w, h, top, col) {
        const c = this.c;
        this.rect(x, y, w, h, UI.dark, 3);
        c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1;
        for (let k = 1; k < 4; k++) { c.beginPath(); c.moveTo(x, y + h * k / 4 + 0.5); c.lineTo(x + w, y + h * k / 4 + 0.5); c.stroke(); }
        if (list.length < 2) return;
        c.beginPath();
        list.forEach((v, i) => { const px = x + w - (list.length - 1 - i) * w / 79, py = y + h - 2 - Math.min(1, v / top) * (h - 6); if (i) c.lineTo(px, py); else c.moveTo(px, py); });
        c.strokeStyle = col; c.lineWidth = 2; c.stroke();
        c.lineTo(x + w, y + h); c.lineTo(x + w - (list.length - 1) * w / 79, y + h); c.closePath();
        c.globalAlpha = 0.2; c.fillStyle = col; c.fill(); c.globalAlpha = 1;
    }

    /** The wallpaper, painted once per size and kept (in Firefox it was a third of every picture). */
    _wall(P) {
        const s = this.scale, k = `${s}|${WALLS.indexOf(P)}`;
        if (typeof document === 'undefined') { this._paintWall(P); return; }
        if (!PAPERS.has(k)) {
            const o = document.createElement('canvas'), real = this.c;
            o.width = Math.round(W * s); o.height = Math.round(H * s);
            this.c = o.getContext('2d', { alpha: false, willReadFrequently: true });
            this.c.setTransform(s, 0, 0, s, 0, 0);
            this._paintWall(P);
            this.c = real;
            PAPERS.set(k, o);
        }
        this.c.setTransform(1, 0, 0, 1, 0, 0);
        this.c.drawImage(PAPERS.get(k), 0, 0);
        this.c.setTransform(s, 0, 0, s, 0, 0);
        // (nothing under the pointer but the desktop itself)
        this.hit(0, 0, W, H, { click: () => {} });
    }
    _paintWall(P) {
        const c = this.c;
        c.fillStyle = P; c.fillRect(0, 0, W, H);
        c.strokeStyle = 'rgba(255,255,255,0.07)'; c.lineWidth = 1.5;
        const cx = W * 0.72, cy = H * 0.62;
        for (let r = 40; r < 1300; r += 46) {
            c.beginPath();
            for (let a = 0; a <= 72; a++) {
                const t = a / 72 * Math.PI * 2, k = r * (1 + 0.16 * Math.sin(t * 2 + 0.6) + 0.09 * Math.sin(t * 3 + r / 190) + 0.05 * Math.sin(t * 5 - r / 260));
                const x = cx + Math.cos(t) * k * 1.25, y = cy + Math.sin(t) * k * 0.8;
                if (a) c.lineTo(x, y); else c.moveTo(x, y);
            }
            c.closePath(); c.stroke();
        }
    }
    icon(id, x, y, s) {
        const A = APPS[id], c = this.c;
        this.rect(x, y, s, s, A.col, s * 0.14);
        c.save(); c.translate(x + s / 2, y + s / 2); c.scale(s / 40, s / 40);
        c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.lineWidth = 2.6; c.lineCap = c.lineJoin = 'round';
        A.icon(c);
        c.restore();
    }
    _icons() {
        Object.keys(APPS).forEach((id, i) => {
            const x = 18, y = 14 + i * 74;
            if (this.hit(x - 8, y - 6, 84, 72, { click: () => {}, dbl: () => this.open(id) })) this.rect(x - 8, y - 6, 84, 72, 'rgba(255,255,255,0.16)', 6);
            this.icon(id, x + 13, y, 42);
            this.text(APPS[id].title, x + 34, y + 54, { size: 14, col: '#fff', align: 'center' });
        });
    }
    _window(w) {
        const A = APPS[w.app], focus = this.top === w, c = this.c;
        w.w = Math.max(A.minW || 320, Math.min(W, w.w)); w.h = Math.max(A.minH || 220, Math.min(H - BAR, w.h));
        w.x = Math.max(80 - w.w, Math.min(W - 80, w.x)); w.y = Math.max(0, Math.min(H - BAR - 30, w.y));
        const [x, y, ww, hh] = w.big ? [0, 0, W, H - BAR] : [Math.round(w.x), Math.round(w.y), Math.round(w.w), Math.round(w.h)];
        this._win = w;
        // (its shadow: a few rounded edges rather than a real blur, which cost Firefox 10 ms a window)
        if (!w.big) for (let k = focus ? 7 : 4; k > 0; k--) { c.beginPath(); c.roundRect(x - k * 2 + 1, y - k * 2 + 7, ww + k * 4 - 2, hh + k * 4 - 2, 5 + k * 2); c.strokeStyle = `rgba(0,0,0,${0.2 - k * 0.026})`; c.lineWidth = 2.2; c.stroke(); }
        this.rect(x, y, ww, hh, UI.paper, 5);
        this.hit(x, y, ww, hh, { click: () => {} });
        c.beginPath(); c.roundRect(x, y, ww, 32, [5, 5, 0, 0]); c.fillStyle = focus ? UI.bar : '#565d66'; c.fill();
        this.icon(w.app, x + 8, y + 7, 18);
        this.text(w.title, x + 34, y + 16.5, { col: '#fff', size: 14.5, bold: true, max: ww - 150 });
        this.hit(x, y, ww, 32, {
            dbl: () => { w.big = !w.big; },
            drag: (mx, my) => { const x0 = w.x, y0 = w.y; return (dx, dy) => { if (w.big && Math.hypot(dx, dy) > 6) { w.big = false; w.x = mx - w.w / 2; w.y = my - 16; this.grab.x0 = mx; this.grab.y0 = my; } else if (!w.big) { w.x = x0 + dx; w.y = y0 + dy; } }; }
        });
        [[(bx, by) => { c.moveTo(bx - 5, by - 5); c.lineTo(bx + 5, by + 5); c.moveTo(bx + 5, by - 5); c.lineTo(bx - 5, by + 5); }, () => this.closeWindow(w), UI.bad],
            [(bx, by) => c.rect(bx - 5, by - 4.5, 10, 9), () => { w.big = !w.big; }, '#4a515a'],
            [(bx, by) => { c.moveTo(bx - 5, by + 4); c.lineTo(bx + 5, by + 4); }, () => { w.min = true; }, '#4a515a']].forEach(([mark, f, col], i) => {
            const bx = x + ww - 40 - i * 40;
            if (this.hit(bx, y, 40, 32, { click: f })) { c.beginPath(); c.roundRect(bx, y, 40, 32, i ? 0 : [0, 5, 0, 0]); c.fillStyle = col; c.fill(); }
            c.beginPath(); mark(bx + 20, y + 16); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke();
        });
        this.clip(x, y + 32, ww, hh - 32, () => A.draw(w, this, x, y + 32, ww, hh - 32, focus));
        if (!w.big) {
            c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 1.5;
            for (const k of [5, 9, 13]) { c.beginPath(); c.moveTo(x + ww - k, y + hh - 3); c.lineTo(x + ww - 3, y + hh - k); c.stroke(); }
            this.hit(x + ww - 16, y + hh - 16, 16, 16, { drag: () => { const w0 = w.w, h0 = w.h; return (dx, dy) => { w.w = w0 + dx; w.h = h0 + dy; }; } });
        }
        this._win = null;
    }
    _bar() {
        const y = H - BAR, m = this.m;
        this.rect(0, y, W, BAR, UI.bar);
        this.hit(0, y, W, BAR, { click: () => {} });
        if (this.hit(6, y + 5, 86, 30, { click: () => { this.menu = !this.menu; }, menu: true }) || this.menu) this.rect(6, y + 5, 86, 30, UI.barOn, 4);
        this.text('KajOS', 49, y + 20.5, { col: '#fff', bold: true, size: 16, align: 'center' });
        const list = [...this.windows].sort((a, b) => a.id - b.id), bw = Math.min(150, (W - 420) / Math.max(1, list.length));
        list.forEach((w, i) => {
            const x = 104 + i * bw, on = this.top === w;
            const hot = this.hit(x, y + 5, bw - 5, 30, { click: () => { if (on) w.min = true; else { w.min = false; this.raise(w); } } });
            this.rect(x, y + 5, bw - 5, 30, on ? UI.barOn : hot ? '#2b2f35' : null, 4);
            if (!w.min) this.rect(x + 8, y + 36, bw - 21, 2, on ? '#fff' : '#6b727b');
            this.icon(w.app, x + 7, y + 11, 18);
            this.text(w.title, x + 31, y + 20.5, { col: '#fff', size: 14, max: bw - 42 });
        });
        this.text(this.clock(), W - 14, y + 20.5, { col: '#fff', align: 'right', bold: true });
        const mail = m.inbox.length - (m.seenMail || 0);
        if (mail > 0 && this.hit(W - 128, y + 5, 30, 30, { click: () => this.open('messages') }) !== null) { this.rect(W - 126, y + 11, 26, 18, UI.bad, 9); this.text(mail, W - 113, y + 20.5, { col: '#fff', size: 12, bold: true, align: 'center' }); }
        this.text(`${m.name}  ${m.ip}`, W - 140, y + 20.5, { col: '#a7adb5', size: 14, align: 'right' });
        if (!this.menu) return;
        const ids = Object.keys(APPS), mh = ids.length * 36 + 84, my = y - mh - 6;
        this.rect(6, my, 250, mh, UI.paper, 5, UI.line);
        this.hit(6, my, 250, mh, { menu: true, click: () => {} });
        ids.forEach((id, i) => {
            const iy = my + 8 + i * 36;
            if (this.hit(12, iy, 238, 34, { menu: true, click: () => this.open(id) })) this.rect(12, iy, 238, 34, UI.panel, 5);
            this.icon(id, 20, iy + 5, 24);
            this.text(APPS[id].title, 54, iy + 17.5);
        });
        const py = my + mh - 68;
        this.rect(12, py, 238, 1, UI.line);
        [['Restart', 'reboot'], ['Shut down', 'shutdown']].forEach(([t, line], i) => {
            if (this.hit(12, py + 4 + i * 30, 238, 28, { menu: true, click: () => { this.menu = false; this.quietly(line); } })) this.rect(12, py + 4 + i * 30, 238, 28, UI.panel, 5);
            this.text(t, 54, py + 18.5 + i * 30);
        });
    }
    _notices() {
        this.notices.forEach((n, i) => {
            const w = 320, x = W - w - 12, y = H - BAR - 12 - (this.notices.length - i) * 78;
            this.rect(x, y, w, 70, UI.white, 5, UI.line);
            this.text(n.title, x + 16, y + 18, { bold: true, size: 15, max: w - 30, col: n.bad ? UI.bad : UI.ink });
            this.wrap(n.text, w - 32, { size: 13 }).slice(0, 2).forEach((l, k) => this.text(l, x + 16, y + 38 + k * 17, { size: 13, col: UI.soft, max: w - 28 }));
            this.hit(x, y, w, 70, { click: () => { this.notices = this.notices.filter((q) => q !== n); if (n.act) n.act(); } });
        });
    }
    _ads() {
        for (const a of this.ads) {
            const [t, s] = ADS[a.k], hue = a.k * 57;
            this.rect(a.x, a.y, 300, 170, `hsl(${hue} 75% 38%)`, 4, '#000');
            this.hit(a.x, a.y, 300, 170, { click: () => { this.ads.push({ x: Math.min(940, a.x + 40), y: Math.min(560, a.y + 40), k: (a.k + 1) % ADS.length }); if (this.ads.length > 12) this.ads.shift(); } });
            this.rect(a.x, a.y, 300, 24, '#222');
            this.text(t, a.x + 150, a.y + 70, { size: 20, bold: true, align: 'center', col: '#fff', max: 280 });
            this.text(s, a.x + 150, a.y + 98, { size: 14, align: 'center', col: '#fff' });
            this.rect(a.x + 95, a.y + 118, 110, 32, '#ffe94a', 4, '#000'); this.text('CLICK HERE', a.x + 150, a.y + 134.5, { bold: true, align: 'center', size: 13 });
            this.text('×', a.x + 286, a.y + 12, { col: '#fff', size: 16, align: 'center' });
            this.hit(a.x + 272, a.y, 28, 24, { click: () => { this.ads = this.ads.filter((q) => q !== a); } });
        }
    }
    _boot() {
        const m = this.m, k = Math.max(0, Math.min(1, 1 - m.stateT / 6)), c = this.c;
        this.rect(0, 0, W, H, '#0c0d0f');
        this.text('KajOS', W / 2, 360, { size: 54, bold: true, col: '#fff', align: 'center' });
        this.rect(W / 2 - 130, 420, 260, 4, '#33383f', 2); this.rect(W / 2 - 130, 420, 260 * k, 4, '#f3f4f5', 2);
        ['Memory', 'Disk', 'Clock', `Network: ${m.ip}`, 'Desktop'].slice(0, 1 + Math.floor(k * 5)).forEach((s, i) => this.text(`${s}  ok`, 40, 600 + i * 24, { mono: true, size: 14, col: '#7d848e' }));
    }
    _crashed() {
        const m = this.m;
        this.rect(0, 0, W, H, '#2a1412');
        this.text('This computer fell over', 120, 230, { size: 44, bold: true, col: '#fff' });
        this.text(`Why: ${m.why || 'nobody knows'}.`, 120, 300, { size: 20, col: '#e9c5c1' });
        this.text(`It starts itself up again in ${Math.max(0, Math.ceil(m.stateT))} seconds.`, 120, 334, { size: 20, col: '#e9c5c1' });
        this.text('If it was a flood: turn the firewall on, and look in the log for who sent it.', 120, 390, { size: 16, col: '#d9a59f' });
        this.text(`${m.name}  ${m.ip}  ${Math.round(m.temp)} C`, 120, 620, { mono: true, size: 14, col: '#a3736d' });
    }
    _locked() {
        const v = this.m.virus, x = W / 2 - 230;
        this.rect(0, 0, W, H, '#0c0d0f');
        this.hit(0, 0, W, H, { click: () => {} });
        this.rect(x, 170, 460, 420, '#17191c', 5, null);
        const c = this.c;
        c.strokeStyle = '#ee5d50'; c.lineWidth = 9; c.beginPath(); c.arc(W / 2, 246, 26, Math.PI, 0); c.stroke();
        this.rect(W / 2 - 38, 246, 76, 56, '#ee5d50', 8); this.rect(W / 2 - 4, 262, 8, 24, '#17191c', 4);
        this.text('Locked', W / 2, 336, { size: 30, bold: true, col: '#fff', align: 'center' });
        this.text(`${this.lab.net.nameOf(v.by) || v.by} has the code. Ask nicely.`, W / 2, 370, { col: '#a7adb5', align: 'center' });
        this.field(this.code, x + 130, 400, 200, true, { mono: true, hint: 'four digits' });
        if (this.codeBad) this.text('That is not it.', W / 2, 444, { col: '#ee5d50', align: 'center', size: 13 });
        this.btn('Unlock', x + 130, 462, 200, 32, () => this._unlock(), { kind: 'main' });
        const s = this._rescue;
        const busy = s && s.proc;
        this.btn(busy ? s.lines[s.lines.length - 1].s : 'Start the rescue disk and clean it off', x + 60, 520, 340, 32, () => { if (!busy) this._rescue = this.quietly('clean'); }, {});
        if (busy) this.dirty = true;
    }
}
