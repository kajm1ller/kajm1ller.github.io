/**
 * js/game/computers/pocket/page.js
 *
 * One page in Pocket: the tree (html.js), its styles (css.js), its layout (layout.js), painting it on a canvas, its forms
 * and links, and its scripts (script.js) with the part of the document they may touch.
 *
 *   new Page({ html, at (its whole address), scripts (run them?), load(url, 'css' | 'js' | 'img') -> Promise(text or Blob),
 *              go(url, { post }), say(text), store: { get(), set(o) }, changed(), Field })
 *   page.draw(ctx, x, y, w, h, focus, now), .move/.down/.up(x, y) (in the page's window), .wheel(dy), .key(e), .step(now)
 */
import { parse, write, walk, textOf, el, put, take } from './html.js';
import { BASE, Rules, sheet, decls, compute, selector, matches, ROOT, px } from './css.js';
import { layOut } from './layout.js';
import { Script, ScriptError, Host, Fn, obj, native, show } from './script.js';

const FAMILY = { sans: '"Segoe UI", system-ui, sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: 'Consolas, "DejaVu Sans Mono", monospace', fun: '"Comic Sans MS", "Comic Neue", cursive' };
const fontOf = (s) => `${s.italic ? 'italic ' : ''}${s.weight >= 600 ? 700 : s.weight < 350 ? 300 : 400} ${Math.round(s.size * 10) / 10}px ${FAMILY[s.family]}`;
const widths = new Map();
let pen = null, base = null;
function measure(st, s) {
    const f = st.font || (st.font = fontOf(st)), k = f + s;
    let w = widths.get(k);
    if (w !== undefined) return w;
    if (typeof document === 'undefined') w = s.length * st.size * (st.family === 'mono' ? 0.55 : 0.5);
    else { pen = pen || document.createElement('canvas').getContext('2d'); if (pen.font_ !== f) { pen.font = f; pen.font_ = f; } w = pen.measureText(s).width; }
    if (widths.size > 60000) widths.clear();
    widths.set(k, w);
    return w;
}
const TYPED = /^(text|password|search|email|number|url|tel|date|time|)$/;
const typed = (n) => n.tag === 'textarea' || (n.tag === 'input' && (TYPED.test(kind(n)) || !/^(checkbox|radio|submit|button|reset|range|hidden|file|image|color)$/.test(kind(n))));
const kind = (n) => (n.a.type || 'text').toLowerCase();
const isButton = (n) => n.tag === 'button' || (n.tag === 'input' && /^(submit|button|reset|image)$/.test(kind(n)));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Page {
    constructor(o) {
        this.o = o;
        this.at = new URL(o.at);
        this.doc = parse(o.html);
        let html = this.doc.kids.find((n) => n.tag === 'html');
        if (!html) { html = el('html'); for (const k of [...this.doc.kids]) put(html, k); put(this.doc, html); }
        this.html = html;
        let body = html.kids.find((n) => n.tag === 'body');
        if (!body) { body = el('body'); for (const k of [...html.kids]) if (k.tag !== 'head' && !(k.text !== undefined && !k.text.trim())) put(body, k); put(html, body); }
        this.body = body;
        const b = [...walk(html)].find((n) => n.tag === 'base' && n.a.href);
        if (b) try { this.at = new URL(b.a.href, this.at); } catch (e) { /* (no address) */ }
        this.pics = new Map(); this.sheets = new Map(); this.styles = new Map(); this.timers = []; this.listen = []; this.errors = [];
        this.scroll = 0; this.full = 0; this.w = 0; this.h = 0;
        this.hover = new Set(); this.focus = null; this.pressed = null; this.menu = null;
        this.fresh = true; this.next = 0; this.took = 0; this.ruled = false; this.seq = 0; this.now = 0; this.dead = false; this.canvases = 0;
        this.count = 0; for (const n of walk(this.doc)) { this.count++; if (n.tag === 'input' && n.a.checked !== undefined) n.on = true; }
        this.getStyles();
        if (o.scripts) this.start();
    }
    get title() { const t = [...walk(this.html)].find((n) => n.tag === 'title'); return t ? textOf(t).trim().replace(/\s+/g, ' ').slice(0, 200) : ''; }
    close() { this.dead = true; this.timers = []; for (const p of this.pics.values()) if (p.free) p.free(); this.pics.clear(); }
    stale() { this.fresh = true; if (this.o.changed) this.o.changed(); }
    abs(u) { try { return new URL(String(u).trim(), this.at).href; } catch (e) { return null; } }

    // ---- styles ----------------------------------------------------------------------------------------------------------
    getStyles() {
        for (const n of walk(this.doc)) {
            if (n.tag !== 'link' || !/\bstylesheet\b/i.test(n.a.rel || '') || !n.a.href || this.sheets.has(n) || this.sheets.size > 20) continue;
            this.sheets.set(n, '');
            const u = this.abs(n.a.href);
            if (u) this.o.load(u, 'css').then((t) => { if (this.dead) return; this.sheets.set(n, String(t)); this.ruled = false; this.stale(); }, () => {});
        }
    }
    rules() {
        if (this.ruled === this.w && this.R) return;
        this.ruled = this.w;
        base = base || sheet(BASE, 1000);
        this.R = new Rules();
        this.R.add(base, 0);
        this.R.hover = false;
        for (const n of walk(this.doc)) {
            if (n.tag === 'style') this.R.add(sheet(textOf2(n), this.w)); else if (n.tag === 'link' && this.sheets.get(n)) this.R.add(sheet(this.sheets.get(n), this.w));
        }
    }
    styleOf(n) {
        let s = this.styles.get(n);
        if (s) return s;
        const P = n.up && n.up.tag && n.up.tag !== '#document' ? this.styleOf(n.up) : ROOT, rem = n === this.html || !this.styles.get(this.html) ? 16 : this.styles.get(this.html).size;
        const own = [...this.hints(n), ...(n.a.style ? decls(n.a.style) : [])];
        s = compute(P, this.R.for(n, this), own.length ? own : null, { vw: this.w, vh: this.h, rem });
        s.centre = n.tag === 'center' || (n.a.align || '').toLowerCase() === 'center' || (P.centre && s.align === 'center');
        if (n.a.hidden !== undefined || (n.tag === 'input' && kind(n) === 'hidden')) s.display = 'none';
        this.styles.set(n, s);
        return s;
    }
    /** What the old attributes say, as if written in style="". */
    hints(n) {
        const a = n.a, out = [], say = (k, v) => out.push([k, v, false]), size = (v) => (/^\d+(\.\d+)?$/.test(v) ? v + 'px' : v);
        if (a.bgcolor) say('background-color', a.bgcolor);
        if (a.align && n.tag !== 'img' && n.tag !== 'table') say('text-align', a.align); else if (a.align && /left|right/i.test(a.align)) say('float', a.align); else if (n.tag === 'table' && /center/i.test(a.align || '')) say('margin', '0 auto');
        if (a.width && /^(table|td|th|hr|iframe)$/.test(n.tag)) say('width', size(a.width));
        if (a.height && /^(table|td|th|tr)$/.test(n.tag)) say('height', size(a.height));
        if (n.tag === 'font') { if (a.color) say('color', a.color); if (a.face) say('font-family', a.face); if (a.size) say('font-size', ['10px', '13px', '16px', '18px', '24px', '32px', '48px'][clamp(/^[+-]/.test(a.size) ? 2 + +a.size : +a.size - 1, 0, 6)] || '16px'); }
        if (n.tag === 'body') { if (a.text) say('color', a.text); }
        if (/^(td|th)$/.test(n.tag)) {
            const t = up(n, 'table');
            if (t && t.a.cellpadding !== undefined) say('padding', size(t.a.cellpadding));
            if (t && +t.a.border > 0) say('border', '1px solid #999');
            if (a.nowrap !== undefined) say('white-space', 'nowrap');
        }
        if (n.tag === 'table' && +a.border > 0) say('border', `${a.border}px solid #999`);
        return out;
    }
    measure(st, s) { return measure(st, s); }
    /** The size of something that isn't made of text, or null. */
    natural(n) {
        const a = n.a;
        switch (n.tag) {
            case 'img': {
                const u = a.src && this.abs(a.src), p = u ? this.picture(u) : null, w = parseFloat(a.width), h = parseFloat(a.height);
                if (p && p.w) { const r = p.w / p.h; return { w: w || (h ? h * r : p.w), h: h || (w ? w / r : p.h), ratio: w && h ? w / h : r }; }
                if (w || h) return { w: w || h, h: h || w, ratio: w && h ? w / h : 0 };
                return p && !p.bad ? { w: 24, h: 24, ratio: 0 } : { w: a.alt ? Math.min(300, measure(this.styleOf(n), a.alt) + 10) : 0, h: a.alt ? 22 : 0, ratio: 0 };
            }
            case 'svg': { const v = (a.viewbox || '').split(/[\s,]+/).map(Number), r = v[3] ? v[2] / v[3] : 0, w = parseFloat(a.width), h = parseFloat(a.height); return { w: w || (h && r ? h * r : v[2] || 300), h: h || (w && r ? w / r : v[3] || 150), ratio: r || (w && h ? w / h : 2) }; }
            case 'canvas': { const w = clamp(parseInt(a.width, 10) || 300, 1, 2000), h = clamp(parseInt(a.height, 10) || 150, 1, 2000); return { w, h, ratio: w / h }; }
            case 'input': case 'select': case 'textarea': {
                const s = this.styleOf(n), k = kind(n), tall = Math.max(24, s.lh + px(s.pt, 0) + px(s.pb, 0) + s.bt + s.bb + 6);
                if (n.tag === 'select') return { w: Math.max(60, ...this.options(n).map((q) => measure(s, q.s))) + 34, h: tall, whole: true };
                if (n.tag === 'textarea') return { w: (+a.cols || 30) * 8 + 14, h: (+a.rows || 3) * s.lh + 12, whole: true };
                if (k === 'checkbox' || k === 'radio') return { w: 16, h: 16, whole: true };
                if (k === 'range') return { w: 150, h: 20, whole: true };
                if (k === 'color') return { w: 44, h: 26, whole: true };
                if (isButton(n)) return { w: measure(s, a.value || (k === 'reset' ? 'Reset' : 'Send')) + px(s.pl, 0) + px(s.pr, 0) + 4, h: tall, whole: true };
                return { w: a.size ? +a.size * 8 + 16 : 180, h: tall, whole: true };
            }
            default: return null;
        }
    }
    options(n) { return [...walk(n)].filter((k) => k.tag === 'option').map((k) => ({ n: k, s: textOf(k).trim(), v: k.a.value !== undefined ? k.a.value : textOf(k).trim(), off: k.a.disabled !== undefined })); }
    chosen(n) { if (n.sel === undefined) n.sel = Math.max(0, this.options(n).findIndex((q) => q.n.a.selected !== undefined)); return n.sel; }
    picture(u) {
        let p = this.pics.get(u);
        if (p) return p;
        this.pics.set(u, p = { w: 0, h: 0, img: null, bad: false });
        if (this.pics.size > 400 || typeof Image === 'undefined') { p.bad = true; return p; }
        const from = (blob) => {
            if (this.dead) return;
            const url = URL.createObjectURL(blob), img = new Image();
            p.free = () => URL.revokeObjectURL(url);
            img.onload = () => {
                let w = img.naturalWidth || 150, h = img.naturalHeight || 150;
                const k = Math.min(1, 2400 / Math.max(w, h));
                try {
                    // (drawn once on a canvas of its own: quicker to paint, and a picture that would spoil the screen's canvas is found out here)
                    const c = document.createElement('canvas');
                    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
                    const g = c.getContext('2d');
                    g.drawImage(img, 0, 0, c.width, c.height); g.getImageData(0, 0, 1, 1);
                    p.img = c; p.w = w; p.h = h;
                } catch (e) { p.bad = true; }
                p.free(); p.free = null;
                this.stale();
            };
            img.onerror = () => { p.bad = true; this.stale(); };
            img.src = url;
        };
        if (u.startsWith('svg:')) from(new Blob([this.svgs.get(u)], { type: 'image/svg+xml' }));
        else if (/^data:image\//i.test(u)) { try { const m = /^data:([^;,]+)((?:;[^,]*)?),([\s\S]*)$/i.exec(u), raw = /base64/i.test(m[2]) ? atob(decodeURIComponent(m[3]).replace(/\s/g, '')) : null; from(new Blob([raw === null ? decodeURIComponent(m[3]) : Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: m[1] })); } catch (e) { p.bad = true; } }
        else this.o.load(u, 'img').then(from, () => { p.bad = true; this.stale(); });
        return p;
    }

    // ---- laying out ---------------------------------------------------------------------------------------------------------
    fit() {
        if (!this.fresh || !this.w) return;
        this.fresh = false;
        const t = typeof performance !== 'undefined' ? performance.now() : 0;
        this.rules();
        this.styles.clear();
        this.box = layOut(this, this.html, this.w, this.h);
        this.where = new Map();
        const reach = (b) => { let a = b.y, z = b.y + b.h; for (const f of b.lines) { a = Math.min(a, f.top); z = Math.max(z, f.top + f.h); } for (const k of b.kids) { reach(k); a = Math.min(a, k.y0); z = Math.max(z, k.y1); } b.y0 = a; b.y1 = b.st.over === 'cut' ? Math.min(z, b.y + b.h) : z; if (!this.where.has(b.n)) this.where.set(b.n, b); };
        reach(this.box);
        this.full = Math.max(this.box.y1, this.h);
        this.scroll = clamp(this.scroll, 0, Math.max(0, this.full - this.h));
        if (t) this.took = performance.now() - t;
    }

    // ---- painting -------------------------------------------------------------------------------------------------------------
    draw(c, x, y, w, h, focus, now) {
        this.now = now; this.lit = focus;
        w = Math.max(200, Math.round(w)); h = Math.round(h);
        const sized = w !== this.w || h !== this.h;
        if (sized) { this.w = w; this.h = h; this.fresh = true; }
        // (a big page isn't laid out again for every picture that comes: only so much of the time goes on it)
        if (this.fresh && ((sized && this.took < 60) || !this.box || !(now < this.next))) { this.fit(); this.next = this.took > 20 ? now + this.took / 80 : 0; }
        const bg = this.styles.get(this.html), bb = this.styles.get(this.body) || ROOT, back = bg && (bg.bg || bg.grad) ? bg : bb;
        c.fillStyle = '#fffdf8'; c.fillRect(x, y, w, h);
        if (back.bg) { c.fillStyle = back.bg; c.fillRect(x, y, w, h); }
        if (back.grad) { this.fade(c, back.grad, x, y - this.scroll, w, this.full); c.fillRect(x, y, w, h); }
        c.save();
        c.beginPath(); c.rect(x, y, w, h); c.clip();
        c.translate(x, y - Math.round(this.scroll));
        c.textBaseline = 'alphabetic'; c.textAlign = 'left';
        this.y0 = this.scroll; this.y1 = this.scroll + h; this.back = back;
        this.paint(c, this.box);
        c.restore();
        c.textBaseline = 'middle';
        if (this.full > h) { const k = Math.max(28, h * h / this.full); c.fillStyle = 'rgba(60,70,70,0.4)'; c.beginPath(); c.roundRect(x + w - 8, y + 2 + (h - k - 4) * this.scroll / (this.full - h), 6, k, 3); c.fill(); }
        if (this.menu) this.paintMenu(c, x, y, w, h);
    }
    fade(c, g, x, y, w, h) {
        const a = g.a * Math.PI / 180, sx = Math.sin(a), sy = -Math.cos(a), l = Math.abs(w * sx) + Math.abs(h * sy), G = c.createLinearGradient(x + w / 2 - sx * l / 2, y + h / 2 - sy * l / 2, x + w / 2 + sx * l / 2, y + h / 2 + sy * l / 2);
        try { for (const [col, at] of g.st) G.addColorStop(clamp(at, 0, 1), col); } catch (e) { /* (not a colour) */ }
        c.fillStyle = G;
    }
    shape(c, b) {
        const r = Math.max(0, Math.min(px(b.st.radius, b.w), b.w / 2, b.h / 2));
        c.beginPath();
        if (r) c.roundRect(b.x, b.y, b.w, b.h, r); else c.rect(b.x, b.y, b.w, b.h);
    }
    sides(c, b) {
        const s = b.st;
        if (!(s.bt || s.br || s.bb || s.bl)) return;
        if (s.bt === s.br && s.bt === s.bb && s.bt === s.bl && s.btc === s.bbc && s.blc === s.brc && s.btc === s.blc) {
            const k = s.bt, r = Math.max(0, Math.min(px(s.radius, b.w), b.w / 2, b.h / 2) - k / 2);
            c.beginPath(); c.roundRect(b.x + k / 2, b.y + k / 2, Math.max(0, b.w - k), Math.max(0, b.h - k), r);
            c.strokeStyle = s.btc || s.color; c.lineWidth = k; c.stroke();
            return;
        }
        if (s.bt) { c.fillStyle = s.btc || s.color; c.fillRect(b.x, b.y, b.w, s.bt); }
        if (s.bb) { c.fillStyle = s.bbc || s.color; c.fillRect(b.x, b.y + b.h - s.bb, b.w, s.bb); }
        if (s.bl) { c.fillStyle = s.blc || s.color; c.fillRect(b.x, b.y, s.bl, b.h); }
        if (s.br) { c.fillStyle = s.brc || s.color; c.fillRect(b.x + b.w - s.br, b.y, s.br, b.h); }
    }
    paint(c, b) {
        if (b.y1 < this.y0 || b.y0 > this.y1) return;
        const s = b.st, was = c.globalAlpha;
        if (s.opacity <= 0) return;
        if (s.opacity < 1) c.globalAlpha = was * s.opacity;
        if (s.vis && b.h >= 0) {
            if (s.shadow) { c.save(); c.shadowColor = s.shadow.c; c.shadowBlur = s.shadow.b * 1.5; c.shadowOffsetX = s.shadow.x * 1.5; c.shadowOffsetY = s.shadow.y * 1.5; this.shape(c, b); c.fillStyle = s.bg || '#fff'; c.fill(); c.restore(); }
            if (s !== this.back) { if (s.bg) { this.shape(c, b); c.fillStyle = s.bg; c.fill(); } if (s.grad) { this.fade(c, s.grad, b.x, b.y, b.w, b.h); this.shape(c, b); c.fill(); } }
            this.sides(c, b);
            if (b.mark) this.paintMark(c, b);
            if (b.n.tag) this.thing(c, b);
        }
        const cut = s.over === 'cut';
        if (cut) { c.save(); this.shape(c, b); c.clip(); }
        const up = [];
        for (const k of b.kids) if (k.st.pos !== 'static') up.push(k); else this.paint(c, k);
        for (const f of b.lines) if (f.top + f.h > this.y0 && f.top < this.y1 && f.st.vis) this.words(c, f, b);
        if (up.length) for (const k of up.sort((p, q) => p.st.z - q.st.z)) this.paint(c, k);
        if (cut) c.restore();
        c.globalAlpha = was;
    }
    words(c, f, b) {
        const s = f.st, own = f.n !== b.n && s.display === 'inline';
        if (own && (s.bg || s.bl || s.bt || s.bb)) { const q = { st: s, x: f.x - px(s.pl, 0) - s.bl, y: f.y - s.size * 0.92 - px(s.pt, 0) - s.bt, w: f.w + px(s.pl, 0) + px(s.pr, 0) + s.bl + s.br, h: s.size * 1.2 + px(s.pt, 0) + px(s.pb, 0) + s.bt + s.bb }; if (s.bg) { this.shape(c, q); c.fillStyle = s.bg; c.fill(); } this.sides(c, q); }
        c.font = s.font || (s.font = fontOf(s));
        c.fillStyle = '#111'; c.fillStyle = s.color;
        if (s.letter) { let x = f.x; for (const ch of f.s) { c.fillText(ch, x, f.y); x += measure(s, ch) + s.letter; } } else c.fillText(f.s, f.x, f.y);
        const d = s.deco || s.pdeco;
        if (d === 'u') c.fillRect(f.x, f.y + Math.max(1.5, s.size * 0.1), f.w, Math.max(1, s.size / 16)); else if (d === 's') c.fillRect(f.x, f.y - s.size * 0.28, f.w, Math.max(1, s.size / 16));
    }
    paintMark(c, b) {
        const m = b.mark, s = b.st;
        c.fillStyle = s.color;
        if (m.s) { c.font = fontOf(s); c.textAlign = 'right'; c.fillText(m.s, m.x + 1, m.y + s.size * 0.32); c.textAlign = 'left'; return; }
        const r = s.size * 0.17, x = m.x - r - 4;
        c.beginPath();
        if (m.kind === 'square') c.rect(x - r, m.y - r, r * 2, r * 2); else c.arc(x, m.y, r, 0, 7);
        if (m.kind === 'circle') { c.strokeStyle = s.color; c.lineWidth = 1; c.stroke(); } else c.fill();
    }
    /** Pictures and the parts of forms. */
    thing(c, b) {
        const n = b.n, s = b.st, l = b.x + s.bl + px(s.pl, 0), t = b.y + s.bt + px(s.pt, 0), w = b.w - s.bl - s.br - px(s.pl, 0) - px(s.pr, 0), h = b.h - s.bt - s.bb - px(s.pt, 0) - px(s.pb, 0);
        if (n.tag === 'img' || n.tag === 'svg') {
            let u;
            if (n.tag === 'svg') { this.svgs = this.svgs || new Map(); u = n.key = n.key || `svg:${++this.seq}`; if (!this.svgs.has(u)) this.svgs.set(u, (/xmlns=/.test(n.src || '') ? n.src : (n.src || '<svg></svg>').replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')).replace(/currentColor/g, s.color)); } else u = n.a.src && this.abs(n.a.src);
            const p = u && this.picture(u);
            if (p && p.img && w > 0 && h > 0) { const r = px(s.radius, b.w); if (r) { c.save(); this.shape(c, b); c.clip(); } c.drawImage(p.img, l, t, w, h); if (r) c.restore(); } else if (n.tag === 'img' && w > 8 && h > 8) { c.strokeStyle = '#d3d7dc'; c.lineWidth = 1; c.strokeRect(l + 0.5, t + 0.5, w - 1, h - 1); if (n.a.alt && (!p || p.bad)) { c.save(); c.beginPath(); c.rect(l, t, w, h); c.clip(); c.font = fontOf(s); c.fillStyle = s.color; c.fillText(n.a.alt, l + 5, t + Math.min(h - 5, 16)); c.restore(); } }
            return;
        }
        if (n.tag === 'canvas') { if (n.cv && w > 0 && h > 0) c.drawImage(n.cv, l, t, w, h); return; }
        if (n === this.focus && this.lit && (isButton(n) || n.tag === 'a')) { c.strokeStyle = '#1f5fa8'; c.lineWidth = 2; c.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4); }
        if (!/^(input|select|textarea)$/.test(n.tag)) return;
        const k = kind(n), mid = b.y + b.h / 2, base = mid + s.size * 0.34;
        c.font = fontOf(s); c.fillStyle = s.color;
        if (n.tag === 'select') {
            const o = this.options(n)[this.chosen(n)];
            c.save(); c.beginPath(); c.rect(b.x, b.y, b.w - 22, b.h); c.clip(); c.fillText(o ? o.s : '', b.x + 8, base); c.restore();
            c.beginPath(); c.moveTo(b.x + b.w - 17, mid - 2.5); c.lineTo(b.x + b.w - 12, mid + 3); c.lineTo(b.x + b.w - 7, mid - 2.5); c.strokeStyle = s.color; c.lineWidth = 1.6; c.stroke();
        } else if (k === 'checkbox' && n.tag === 'input') { if (n.on) { c.beginPath(); c.moveTo(b.x + 3.5, mid); c.lineTo(b.x + b.w * 0.42, mid + 4); c.lineTo(b.x + b.w - 3.5, mid - 4.5); c.strokeStyle = '#1f5fa8'; c.lineWidth = 2.4; c.stroke(); } } else if (k === 'radio') {
            c.fillStyle = this.back.bg || '#fffdf8'; c.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
            c.beginPath(); c.arc(b.x + b.w / 2, mid, b.w / 2 - 1, 0, 7); c.fillStyle = '#fffdf8'; c.fill(); c.strokeStyle = '#a9a290'; c.lineWidth = 1; c.stroke();
            if (n.on) { c.beginPath(); c.arc(b.x + b.w / 2, mid, b.w / 4, 0, 7); c.fillStyle = '#1f5fa8'; c.fill(); }
        } else if (k === 'range') {
            c.fillStyle = this.back.bg || '#fffdf8'; c.fillRect(b.x, b.y, b.w, b.h);
            const q = this.range(n); c.fillStyle = '#d3d7dc'; c.fillRect(b.x + 6, mid - 2, b.w - 12, 4); c.fillStyle = '#1f5fa8'; c.fillRect(b.x + 6, mid - 2, (b.w - 12) * q.k, 4); c.beginPath(); c.arc(b.x + 6 + (b.w - 12) * q.k, mid, 7, 0, 7); c.fill();
        } else if (k === 'color') { c.fillStyle = this.value(n) || '#000'; c.fillRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8); } else if (isButton(n)) { c.textAlign = 'center'; c.fillText(n.a.value || (k === 'reset' ? 'Reset' : 'Send'), b.x + b.w / 2, base); c.textAlign = 'left'; } else {
            const f = this.field(n), on = n === this.focus && this.lit, v = k === 'password' ? '•'.repeat(f.v.length) : f.v;
            c.save(); c.beginPath(); c.rect(b.x + 2, b.y + 1, b.w - 4, b.h - 2); c.clip();
            if (n.tag === 'textarea') {
                const L = v.split('\n'); let at = 0, ci = 0;
                for (let i = 0; i < L.length; i++) { if (f.c >= at && f.c <= at + L[i].length) ci = i; at += L[i].length + 1; }
                const rows = Math.max(1, Math.floor((b.h - 8) / s.lh)), top = n.top = clamp(n.top || 0, Math.max(0, ci - rows + 1), ci);
                at = 0;
                L.forEach((q, i) => { const y = b.y + 5 + (i - top) * s.lh + s.lh * 0.72; if (i >= top && i <= top + rows) c.fillText(q, b.x + 7, y); if (on && i === ci && this.now % 1.06 < 0.53) c.fillRect(b.x + 7 + measure(s, q.slice(0, f.c - at)), y - s.size * 0.85, 1.5, s.size * 1.1); at += q.length + 1; });
                if (!v && n.a.placeholder) { c.globalAlpha *= 0.55; c.fillText(n.a.placeholder, b.x + 7, b.y + 5 + s.lh * 0.72); }
            } else {
                const x = b.x + Math.max(7, s.bl + px(s.pl, 0)), cx = measure(s, v.slice(0, f.c)), off = Math.max(0, cx - (b.w - 20));
                c.fillText(v, x - off, base);
                if (on && this.now % 1.06 < 0.53) c.fillRect(x - off + cx, mid - s.size * 0.6, 1.5, s.size * 1.2);
                if (!v && n.a.placeholder) { c.globalAlpha *= 0.55; c.fillText(n.a.placeholder, x, base); }
            }
            c.restore();
            if (on) { c.strokeStyle = '#1f5fa8'; c.lineWidth = 2; c.strokeRect(b.x, b.y, b.w, b.h); }
        }
    }
    menuAt() { const b = this.where.get(this.menu.n), n = this.menu.L.length, h = Math.min(n * 26, this.h * 0.7, 312); if (!b) return null; const y = b.y + b.h - this.scroll, w = Math.max(b.w, 120); return { x: clamp(b.x, 0, Math.max(0, this.w - w)), y: y + h > this.h ? Math.max(0, b.y - this.scroll - h) : y, w, h }; }
    paintMenu(c, x, y) {
        const m = this.menu, r = this.menuAt();
        if (!r) { this.menu = null; return; }
        m.off = clamp(m.off || 0, 0, Math.max(0, m.L.length * 26 - r.h));
        c.save(); c.translate(x + r.x, y + r.y);
        c.fillStyle = '#fffdf8'; c.fillRect(0, 0, r.w, r.h); c.strokeStyle = '#777'; c.lineWidth = 1; c.strokeRect(0.5, 0.5, r.w - 1, r.h - 1);
        c.beginPath(); c.rect(0, 0, r.w, r.h); c.clip(); c.font = `14px ${FAMILY.sans}`; c.textAlign = 'left';
        m.L.forEach((o, i) => { const q = i * 26 - m.off; if (q < -26 || q > r.h) return; if (i === m.i) { c.fillStyle = '#cfe3e2'; c.fillRect(1, q, r.w - 2, 26); } c.fillStyle = o.off ? '#aaa' : '#1d2b33'; c.fillText(o.s, 8, q + 13.5); });
        c.restore();
    }

    // ---- the mouse ------------------------------------------------------------------------------------------------------------
    /** What's at a place on the page (page pixels). */
    under(x, y) {
        const look = (b) => {
            if (y < b.y0 || y > b.y1 || (b.st.over === 'cut' && (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h))) return null;
            const up = b.kids.filter((k) => k.st.pos !== 'static').sort((p, q) => q.st.z - p.st.z);
            for (const k of up) { const r = look(k); if (r) return r; }
            for (const f of b.lines) if (x >= f.x && x < f.x + f.w && y >= f.top && y < f.top + f.h) return f.n;
            for (let i = b.kids.length - 1; i >= 0; i--) if (b.kids[i].st.pos === 'static') { const r = look(b.kids[i]); if (r) return r; }
            return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h && b.st.vis ? b.n : null;
        };
        let n = this.box ? look(this.box) : null;
        while (n && n.tag === '#text') n = n.up;
        return n;
    }
    get cursor() { if (this.menu) return 'default'; const n = this.last && this.over; if (!n) return 'default'; const s = this.styles.get(n), a = up(n, 'a'); return a && a.a.href !== undefined || (s && s.cursor === 'pointer') || up(n, 'button') || up(n, 'summary') || up(n, 'label') ? 'pointer' : typed(n) ? 'text' : s ? s.cursor : 'default'; }
    get link() { const a = this.over && up(this.over, 'a'); return a && a.a.href !== undefined ? this.abs(a.a.href) || '' : ''; }
    move(x, y) {
        this.last = { x, y };
        if (this.menu) { const r = this.menuAt(), i = r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h ? Math.floor((y - r.y + (this.menu.off || 0)) / 26) : -1; if (i >= 0 && i !== this.menu.i) { this.menu.i = i; this.o.changed(); } return; }
        if (this.slide) { this.slideTo(x); return; }
        const n = this.under(x, y + this.scroll);
        if (n !== this.over) {
            const was = this.over;
            this.over = n;
            this.hover = new Set(); for (let u = n; u; u = u.up) this.hover.add(u);
            if (this.R && this.R.hover && this.count < 2500) this.stale(); else this.o.changed();
            if (was) this.fire(was, 'mouseout'); if (n) this.fire(n, 'mouseover');
            for (const [node, type] of [[was, 'mouseleave'], [n, 'mouseenter']]) for (let u = node; u; u = u.up) if (type === 'mouseenter' ? !(was && inside(was, u)) : !(n && inside(n, u))) this.fire(u, type, {}, false);
        }
        if (n) this.fire(n, 'mousemove');
    }
    down(x, y) {
        this.move(x, y);
        if (this.menu) { const r = this.menuAt(), m = this.menu; this.menu = null; if (r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) this.choose(m.n, m.i); this.o.changed(); return; }
        const n = this.over;
        this.pressed = n;
        let f = n;
        while (f && !(typed(f) || f.tag === 'select' || isButton(f) || (f.tag === 'input'))) f = f.up;
        this.look(f && f.a.disabled === undefined ? f : null);
        if (n && !this.fire(n, 'mousedown')) return;
        if (f && typed(f) && f.tag === 'input') { const b = this.where.get(f), F = this.field(f); if (b) { let i = 0; const s = b.st; while (i < F.v.length && b.x + 7 + measure(s, F.v.slice(0, i + 1)) < x + 3) i++; F.c = i; } }
        if (f && f.tag === 'input' && kind(f) === 'range') { this.slide = f; this.slideTo(x); }
    }
    up(x, y) {
        const n = this.under(x, y + this.scroll);
        if (this.slide) { const f = this.slide; this.slide = null; this.fire(f, 'change'); return; }
        if (n) this.fire(n, 'mouseup');
        // (a click is on whatever holds both where it went down and where it came up)
        let u = this.pressed;
        while (u && !(n && inside(n, u))) u = u.up;
        this.pressed = null;
        if (u) this.click(u);
    }
    wheel(dy) {
        if (this.menu) { this.menu.off = (this.menu.off || 0) + dy * 0.5; this.o.changed(); return; }
        if (this.over && !this.fire(this.over, 'wheel', { deltaY: dy })) return;
        this.scrollTo(this.scroll + dy);
    }
    scrollTo(y) { if (!this.box) this.fit(); const s = clamp(y, 0, Math.max(0, this.full - this.h)); if (s !== this.scroll) { this.scroll = s; this.fire(this.doc, 'scroll', {}, false); this.o.changed(); } }
    jump(id) { this.fit(); const n = [...walk(this.doc)].find((q) => q.a && (q.a.id === id || (q.tag === 'a' && q.a.name === id))); const b = n && this.placeOf(n); if (b || id === '' || id === 'top') this.scrollTo(b ? b.y : 0); }
    /** Where a node is, in lines of text too. */
    placeOf(n) {
        this.fit();
        const b = this.where && this.where.get(n);
        if (b) return b;
        let r = null;
        const look = (q) => { for (const f of q.lines) if (inside(f.n, n)) { if (!r) r = { x: f.x, y: f.top, w: f.w, h: f.h }; else { const x1 = Math.max(r.x + r.w, f.x + f.w), y1 = Math.max(r.y + r.h, f.top + f.h); r.x = Math.min(r.x, f.x); r.y = Math.min(r.y, f.top); r.w = x1 - r.x; r.h = y1 - r.y; } } for (const k of q.kids) { if (inside(k.n, n) && !r) r = { x: k.x, y: k.y, w: k.w, h: k.h }; look(k); } };
        if (this.box) look(this.box);
        return r;
    }
    look(n) { if (n === this.focus) return; const was = this.focus; this.focus = n; if (was) { this.fire(was, 'blur', {}, false); if (was.was !== undefined && was.f && was.f.v !== was.was) this.fire(was, 'change'); } if (n) { if (typed(n)) n.was = this.field(n).v; this.fire(n, 'focus', {}, false); } this.stale(); }
    click(n) {
        for (let u = n; u; u = u.up) if (u.a && u.a.disabled !== undefined && /^(button|input|select|textarea)$/.test(u.tag)) return;
        // (a box is ticked before its page hears of it, and unticked if it says no)
        let t = n, box = null;
        const lab = up(n, 'label');
        if (lab && !/^(input|select|textarea|button|a)$/.test(n.tag) && !up(n, 'a') && !up(n, 'button')) { const q = lab.a.for ? [...walk(this.doc)].find((k) => k.a && k.a.id === lab.a.for) : [...walk(lab)].find((k) => /^(input|select|textarea)$/.test(k.tag)); if (q) { this.fire(n, 'click'); if (typed(q)) { this.look(q); return; } n = t = q; } }
        const was = t.on;
        if (t.tag === 'input' && kind(t) === 'checkbox') { t.on = !t.on; box = t; } else if (t.tag === 'input' && kind(t) === 'radio') { box = t; for (const k of this.group(t)) k.on = false; t.on = true; }
        if (box) this.stale();
        if (!this.fire(n, 'click')) { if (box) box.on = was; return; }
        if (box) { if (box.on !== was) { this.fire(box, 'input'); this.fire(box, 'change'); } return; }
        for (let u = n; u && u.tag !== '#document'; u = u.up) {
            if (u.tag === 'a' && u.a.href !== undefined) { this.follow(u.a.href); return; }
            if (u.tag === 'summary' && u.up && u.up.tag === 'details') { if (u.up.a.open === undefined) u.up.a.open = ''; else delete u.up.a.open; this.stale(); this.fire(u.up, 'toggle', {}, false); return; }
            if (u.tag === 'select') { this.menu = { n: u, L: this.options(u), i: this.chosen(u), off: Math.max(0, this.chosen(u) * 26 - 120) }; this.o.changed(); return; }
            if (isButton(u)) { const k = u.tag === 'button' ? (u.a.type || 'submit').toLowerCase() : kind(u), f = up(u, 'form'); if (f && (k === 'submit' || k === 'image')) this.submit(f, u); else if (f && k === 'reset') { for (const q of walk(f)) { if (q.f) { q.f = null; } q.sel = undefined; if (q.tag === 'input') q.on = q.a.checked !== undefined; } this.stale(); } return; }
        }
    }
    follow(href) {
        const h = String(href).trim();
        if (/^javascript:/i.test(h)) { if (this.vm) this.try(() => this.vm.run(decodeURIComponent(h.slice(11)))); return; }
        const u = this.abs(h);
        if (!u || !/^https?:/.test(u)) return;
        if (h[0] === '#' || (u.includes('#') && u.split('#')[0] === this.at.href.split('#')[0])) { this.at = new URL(u); this.jump(decodeURIComponent(u.split('#')[1] || '')); return; }
        this.o.go(u);
    }
    group(n) { const f = up(n, 'form'); return [...walk(f || this.doc)].filter((k) => k.tag === 'input' && kind(k) === 'radio' && k.a.name === n.a.name && up(k, 'form') === f); }
    choose(n, i) { const L = this.options(n); if (!L[i] || L[i].off || n.sel === i) return; n.sel = i; this.stale(); this.fire(n, 'input'); this.fire(n, 'change'); }
    range(n) { const lo = n.a.min === undefined ? 0 : +n.a.min || 0, hi = n.a.max === undefined ? 100 : +n.a.max || 0, st = +n.a.step || 1; if (n.val === undefined) n.val = n.a.value === undefined ? (lo + hi) / 2 : +n.a.value || 0; n.val = clamp(n.val, lo, Math.max(lo, hi)); return { lo, hi, st, k: hi > lo ? (n.val - lo) / (hi - lo) : 0 }; }
    slideTo(x) { const n = this.slide, b = this.where.get(n), q = this.range(n); if (!b) return; const v = q.lo + clamp((x - b.x - 6) / (b.w - 12), 0, 1) * (q.hi - q.lo), r = Math.round((q.lo + Math.round((v - q.lo) / q.st) * q.st) * 1e6) / 1e6; if (r !== n.val) { n.val = r; this.o.changed(); this.fire(n, 'input'); } }

    // ---- forms and keys ---------------------------------------------------------------------------------------------------------
    field(n) { if (!n.f) n.f = new this.o.Field(n.tag === 'textarea' ? textOf(n) : n.a.value || '', clamp(+n.a.maxlength || 20000, 1, 20000)); return n.f; }
    value(n) { if (n.tag === 'select') { const o = this.options(n)[this.chosen(n)]; return o ? o.v : ''; } if (n.tag === 'option') return n.a.value !== undefined ? n.a.value : textOf(n).trim(); if (n.tag === 'input' && kind(n) === 'range') { this.range(n); return String(n.val); } if (typed(n)) return this.field(n).v; return n.a.value !== undefined ? n.a.value : n.tag === 'input' && /^(checkbox|radio)$/.test(kind(n)) ? 'on' : ''; }
    setValue(n, v) { v = String(v); if (n.tag === 'select') { const i = this.options(n).findIndex((o) => o.v === v); if (i >= 0) n.sel = i; } else if (n.tag === 'input' && kind(n) === 'range') n.val = +v || 0; else if (typed(n)) { const f = this.field(n); f.v = v.slice(0, f.max); f.c = f.v.length; } else n.a.value = v; this.stale(); }
    submit(f, by = null) {
        if (!this.fire(f, 'submit')) return;
        const q = new URLSearchParams();
        for (const n of walk(f)) {
            if (!n.a || !n.a.name || n.a.disabled !== undefined || !/^(input|select|textarea|button)$/.test(n.tag)) continue;
            if (isButton(n) ? n !== by : n.tag === 'input' && /^(checkbox|radio)$/.test(kind(n)) && !n.on) continue;
            q.append(n.a.name, this.value(n));
        }
        const u = new URL(this.abs(f.a.action || '') || this.at.href);
        if ((f.a.method || '').toLowerCase() === 'post') { this.o.go(u.href, { post: q.toString() }); return; }
        u.search = q.toString(); u.hash = '';
        this.o.go(u.href);
    }
    /** True: it was for the page (typing, moving down it). */
    key(e) {
        const k = e.key, f = this.focus;
        if (this.menu) { const m = this.menu, by = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0; if (by) { m.i = clamp(m.i + by, 0, m.L.length - 1); m.off = m.i * 26 - 130; } else if (k === 'Enter' || k === ' ') { this.menu = null; this.choose(m.n, m.i); } else if (k === 'Tab') this.menu = null; this.o.changed(); return true; }
        if (e.up) { this.fire(f || this.body, 'keyup', e); return true; }
        if (!this.fire(f || this.body, 'keydown', e)) return true;
        this.o.changed();
        if (k === 'Tab') { const L = [...walk(this.body)].filter((n) => (/^(input|select|textarea|button)$/.test(n.tag) || (n.tag === 'a' && n.a.href !== undefined)) && this.placeOf(n) && n.a.disabled === undefined); if (L.length) { const i = L.indexOf(f), n = L[(i + (e.shift ? -1 : 1) + L.length) % L.length], b = this.placeOf(n); this.look(n); if (b && (b.y < this.scroll || b.y + b.h > this.scroll + this.h)) this.scrollTo(b.y - this.h / 3); } return true; }
        if (f && typed(f)) {
            const F = this.field(f), was = F.v;
            if (k === 'Enter' && f.tag === 'input') { const q = up(f, 'form'); if (f.was !== undefined && f.was !== F.v) { f.was = F.v; this.fire(f, 'change'); } if (q) this.submit(q, [...walk(q)].find((n) => isButton(n) && (n.tag === 'button' ? (n.a.type || 'submit') === 'submit' : kind(n) === 'submit'))); return true; }
            if (k === 'Enter') F.put('\n');
            else if (f.tag === 'textarea' && (k === 'ArrowUp' || k === 'ArrowDown')) { const a = F.v.lastIndexOf('\n', F.c - 1) + 1, col = F.c - a; if (k === 'ArrowUp') { if (a) { const p = F.v.lastIndexOf('\n', a - 2) + 1; F.c = Math.min(a - 1, p + col); } } else { const z = F.v.indexOf('\n', F.c); if (z >= 0) { const q = F.v.indexOf('\n', z + 1); F.c = Math.min(q < 0 ? F.v.length : q, z + 1 + col); } } } else if (!F.key(e)) return false;
            if (F.v !== was) this.fire(f, 'input');
            return true;
        }
        if (f && f.tag !== 'a' && (k === 'Enter' || k === ' ') && /^(button|input|select)$/.test(f.tag)) { this.click(f); return true; }
        if (f && f.tag === 'a' && k === 'Enter') { this.click(f); return true; }
        const by = { ArrowDown: 48, ArrowUp: -48, PageDown: this.h * 0.9, PageUp: -this.h * 0.9, ' ': this.h * (e.shift ? -0.9 : 0.9), Home: -1e9, End: 1e9 }[k];
        if (by && !e.ctrl) { this.scrollTo(this.scroll + by); return true; }
        return !e.ctrl && k.length === 1;
    }
    paste(text) { const f = this.focus; if (!f || !typed(f)) return false; this.field(f).put(f.tag === 'textarea' ? text.replace(/\r/g, '') : text.replace(/\s+/g, ' ')); this.fire(f, 'input'); this.stale(); return true; }

    // ---- scripts -----------------------------------------------------------------------------------------------------------------
    try(f) {
        try { return f(); } catch (e) {
            const m = e instanceof ScriptError ? `${e.message}${e.line ? ` (line ${e.line + (this.lineBase || 0)})` : ''}` : e.message;
            this.errors.push(m);
            if (this.errors.length > 30) { this.timers = []; this.errors.length = 30; }      // (it's broken: no use going on)
            // (one that got stuck would do it again at the next tick, and the game with it: that's the end of its scripts)
            if (/too long, so/.test(m)) { this.timers = []; this.stuck = true; }
            this.o.changed();
            return undefined;
        }
    }
    /** An event, up through what holds it. False: something said not to do the usual. */
    fire(n, type, e = {}, bubbles = true) {
        if (!this.vm || !n || this.stuck) return true;
        let go = true, stop = false, now = null;
        const ev = new Host((k) => {
            switch (k) {
                case 'type': return type; case 'target': return this.host(n); case 'currentTarget': return now;
                case 'key': return e.key; case 'code': return e.code || (e.key && e.key.length === 1 ? 'Key' + e.key.toUpperCase() : e.key); case 'keyCode': return e.vk || 0; case 'repeat': return !!e.repeat;
                case 'ctrlKey': return !!e.ctrl; case 'shiftKey': return !!e.shift; case 'altKey': return !!e.alt; case 'button': return 0; case 'deltaY': return e.deltaY || 0;
                case 'clientX': case 'x': return this.last ? this.last.x : 0; case 'clientY': case 'y': return this.last ? this.last.y : 0; case 'pageY': return this.last ? this.last.y + this.scroll : 0; case 'pageX': return this.last ? this.last.x : 0;
                case 'offsetX': case 'offsetY': { const b = this.placeOf(n), q = this.last || { x: 0, y: 0 }; return !b ? 0 : k === 'offsetX' ? q.x - b.x : q.y + this.scroll - b.y; }
                case 'defaultPrevented': return !go; case 'preventDefault': return native(() => { go = false; }); case 'stopPropagation': case 'stopImmediatePropagation': return native(() => { stop = true; });
                default: return undefined;
            }
        });
        const tell = (at, L, attr) => {
            now = at;
            if (attr) this.try(() => { if (this.vm.run(attr, { event: ev }, at) === false) go = false; });
            for (const l of [...L]) if (l.type === type) { if (l.once) L.splice(L.indexOf(l), 1); this.try(() => { if (this.vm.call(l.f, [ev], at) === false && l.on) go = false; }); }
        };
        for (let u = n; u && !stop; u = u.up) { const h = u.tag !== '#document' && u.a ? u.a['on' + type] : null; if (h || u.ev) tell(this.host(u), u.ev || [], h); if (!bubbles) return go; }
        if (!stop && this.listen.length) tell(this.win, this.listen);
        return go;
    }
    step(now) {
        this.now = now;
        if (!this.timers.length) return;
        for (const t of this.timers.filter((q) => q.at <= now)) {
            if (this.dead || !this.timers.includes(t)) continue;
            if (t.every) t.at = Math.max(now, t.at + t.every); else this.timers.splice(this.timers.indexOf(t), 1);
            this.try(() => this.vm.call(t.f, t.args));
        }
    }
    async start() {
        const page = this, o = this.o;
        const timer = (every) => native((f, ms, ...args) => { if (!(f instanceof Fn) || page.timers.length > 300) return 0; const d = Math.max(every ? 0.016 : 0, (+ms || 0) / 1000), id = ++page.seq; page.timers.push({ id, f, args, at: page.now + d, every: every ? d : 0 }); return id; });
        const clear = native((id) => { const i = page.timers.findIndex((t) => t.id === id); if (i >= 0) page.timers.splice(i, 1); });
        const listen = (list) => [native((type, f, q) => { if (f instanceof Fn) list().push({ type: show(type), f, once: !!(q && typeof q === 'object' && q.once) }); }), native((type, f) => { const L = list(), i = L.findIndex((l) => l.type === type && l.f === f); if (i >= 0) L.splice(i, 1); })];
        const [add, drop] = listen(() => this.listen);
        const place = new Host((k) => ({ href: this.at.href, host: this.at.host, hostname: this.at.hostname, pathname: this.at.pathname, search: this.at.search, hash: this.at.hash, origin: this.at.origin, protocol: this.at.protocol }[k] ?? { reload: native(() => o.go(this.at.href)), assign: native((u) => this.follow(show(u))), replace: native((u) => this.follow(show(u))), toString: native(() => this.at.href) }[k]), (k, v) => { if (k === 'href') this.follow(show(v)); else if (k === 'hash') this.follow('#' + show(v).replace(/^#/, '')); else if (k === 'search') this.follow('?' + show(v).replace(/^\?/, '')); });
        const keep = (f) => { const s = Object.assign(Object.create(null), o.store ? o.store.get() : {}); const r = f(s); return r; };
        const store = obj({ getItem: native((k) => keep((s) => (k in s ? s[k] : null))), setItem: native((k, v) => keep((s) => { s[show(k)] = show(v); if (JSON.stringify(s).length > 20000) throw new ScriptError('There is no more room to keep things'); if (o.store) o.store.set(s); })), removeItem: native((k) => keep((s) => { delete s[k]; if (o.store) o.store.set(s); })), clear: native(() => { if (o.store) o.store.set({}); }) });
        const say = (tag) => native((...a) => { if (tag) this.errors.push(a.map((q) => show(q)).join(' ')); else { this.log = this.log || []; this.log.push(a.map((q) => (q && typeof q === 'object' && !(q instanceof Host) && !(q instanceof Fn) ? JSON.stringify(this.vm.bare(q)) : show(q))).join(' ')); if (this.log.length > 100) this.log.shift(); } o.changed(); });
        const document = this.host(this.doc);
        const names = {
            document, location: place, localStorage: store, sessionStorage: store, console: obj({ log: say(), info: say(), warn: say(), error: say(true) }),
            alert: native((m) => o.say(show(m === undefined ? '' : m))), setTimeout: timer(false), setInterval: timer(true), clearTimeout: clear, clearInterval: clear, cancelAnimationFrame: clear,
            requestAnimationFrame: native((f) => { if (!(f instanceof Fn) || page.timers.length > 300) return 0; const id = ++page.seq; page.timers.push({ id, f, args: [page.now * 1000 + 16], at: page.now + 0.001, every: 0 }); return id; }),
            performance: obj({ now: native(() => page.now * 1000) }), navigator: obj({ userAgent: 'Pocket/1.0 (KajOS)', language: 'en-US' }), addEventListener: add, removeEventListener: drop, scrollTo: native((x, y) => this.scrollTo(x && typeof x === 'object' ? +x.top || 0 : +y || 0))
        };
        this.win = new Host((k) => (k === 'innerWidth' ? this.w : k === 'innerHeight' ? this.h : k === 'scrollY' || k === 'pageYOffset' ? this.scroll : k in names ? names[k] : this.vm && this.vm.main.v.has(k) ? this.vm.main.v.get(k) : undefined), (k, v) => { if (k === 'location') this.follow(show(v)); else if (/^on[a-z]+$/.test(k)) this.on(this.listen, k.slice(2), v); else this.vm.main.v.set(k, v); });
        this.vm = new Script({ ...names, window: this.win, self: this.win, globalThis: this.win, innerWidth: 900, innerHeight: 500, Image: Object.assign(new Fn(() => undefined, 'Image'), { create: () => this.host(el('img')) }) });
        this.vm.onGlobal = (k, v) => { if (k !== 'location' && !(/^on[a-z]+$/.test(k) && v instanceof Fn)) return false; this.win.set(k, v); return true; };
        for (const s of [...walk(this.doc)].filter((n) => n.tag === 'script')) {
            const type = (s.a.type || '').toLowerCase();
            if (type && !/javascript|^module$/.test(type)) continue;
            let t = textOf2(s);
            if (s.a.src) { try { t = await o.load(this.abs(s.a.src), 'js'); } catch (e) { this.errors.push(`${s.a.src} did not come`); continue; } if (this.dead) return; this.lineBase = 0; } else { const at = o.html.indexOf(t); this.lineBase = at >= 0 ? o.html.slice(0, at).split('\n').length - 1 : 0; }
            this.try(() => this.vm.run(t));
        }
        this.lineBase = 0;
        for (const n of [this.doc]) this.fire(n, 'DOMContentLoaded'); this.fire(this.body, 'load');
        this.stale();
    }
    on(L, type, f) { const i = L.findIndex((l) => l.on && l.type === type); if (i >= 0) L.splice(i, 1); if (f instanceof Fn) L.push({ type, f, on: true }); }
    find(root, sel, all) {
        const L = String(sel).split(',').map(selector), out = [];
        if (L.some((q) => !q)) throw new ScriptError(`${sel} is not a selector known here`);
        for (const n of walk(root)) if (n.tag && L.some((q) => matches(n, q.parts, this))) { if (!all) return this.host(n); out.push(this.host(n)); }
        return all ? out : null;
    }
    /** What a script has of a node. */
    host(n) {
        if (n.host) return n.host;
        const page = this, node = (h) => { const q = h instanceof Host ? h.node : null; if (!q) throw new ScriptError('That is not a part of a page'); return q; };
        const changed = () => { page.count = 0; page.stale(); }, elems = () => n.kids.filter((k) => k.tag).map((k) => page.host(k)), text = (h) => (h instanceof Host ? node(h) : { text: show(h), up: null });
        const add = (h, before = null) => { const k = text(h); for (let u = n; u; u = u.up) if (u === k) throw new ScriptError('A thing cannot go inside itself'); if (k.tag === '#frag') { for (const q of [...k.kids]) put(n, q, before); } else put(n, k, before); if (k.tag === 'style' || k.tag === 'link') { page.ruled = false; page.getStyles(); } changed(); return h; };
        const sib = (by) => { const L = n.up ? n.up.kids.filter((k) => k.tag) : []; const k = L[L.indexOf(n) + by]; return k ? page.host(k) : null; };
        const M = {
            appendChild: (h) => add(h), append: (...L) => { for (const h of L) add(h); }, prepend: (...L) => { const f = n.kids[0] || null; for (const h of L) add(h, f); }, insertBefore: (h, b) => add(h, b ? node(b) : null), replaceChildren: (...L) => { for (const k of n.kids) k.up = null; n.kids = []; for (const h of L) add(h); changed(); },
            removeChild: (h) => { const k = node(h); if (k.up === n) take(k); changed(); return h; }, remove: () => { take(n); changed(); }, before: (h) => { if (n.up) { put(n.up, text(h), n); changed(); } }, replaceWith: (h) => { if (n.up) { put(n.up, text(h), n); take(n); changed(); } },
            cloneNode: (deep) => { const q = parse(write(deep ? n : { ...n, kids: [] })).kids[0]; q.up = null; return page.host(q); }, contains: (h) => !!h && inside(node(h), n),
            getAttribute: (k) => { k = show(k).toLowerCase(); return k in n.a ? n.a[k] : null; }, setAttribute: (k, v) => { k = show(k).toLowerCase(); n.a[k] = show(v); if (k === 'value' && n.f && !n.f.v) n.f = null; changed(); }, removeAttribute: (k) => { delete n.a[show(k).toLowerCase()]; changed(); }, hasAttribute: (k) => show(k).toLowerCase() in n.a, toggleAttribute: (k) => { k = show(k); if (k in n.a) delete n.a[k]; else n.a[k] = ''; changed(); },
            querySelector: (s) => page.find(n, s, false), querySelectorAll: (s) => page.find(n, s, true), getElementsByTagName: (t) => [...walk(n)].filter((k) => k.tag && (t === '*' || k.tag === show(t).toLowerCase())).map((k) => page.host(k)), getElementsByClassName: (c) => page.find(n, '.' + show(c).trim().split(/\s+/).join('.'), true),
            matches: (s) => { const q = String(s).split(',').map(selector); return q.some((z) => z && matches(n, z.parts, page)); }, closest: (s) => { const q = String(s).split(',').map(selector); for (let u = n; u && u.tag !== '#document'; u = u.up) if (q.some((z) => z && matches(u, z.parts, page))) return page.host(u); return null; },
            addEventListener: (type, f, q) => { if (f instanceof Fn) (n.ev = n.ev || []).push({ type: show(type), f, once: !!(q && typeof q === 'object' && q.once) }); }, removeEventListener: (type, f) => { const L = n.ev || [], i = L.findIndex((l) => l.type === type && l.f === f); if (i >= 0) L.splice(i, 1); },
            click: () => page.click(n), focus: () => page.look(n), blur: () => { if (page.focus === n) page.look(null); }, submit: () => page.submit(n), select: () => { const f = page.field(n); f.c = f.v.length; }, reset: () => { for (const q of walk(n)) { q.f = null; q.sel = undefined; q.val = undefined; } changed(); }, scrollIntoView: () => { const b = page.placeOf(n); if (b) page.scrollTo(b.y); }, insertAdjacentHTML: (w, h) => { const q = parse(show(h)), L = [...q.kids], at = show(w).toLowerCase(); for (const k of L) { if (at === 'beforeend') put(n, k); else if (at === 'afterbegin') put(n, k, n.kids[L.indexOf(k)] || null); else if (at === 'beforebegin' && n.up) put(n.up, k, n); else if (n.up) put(n.up, k, n.up.kids[n.up.kids.indexOf(n) + 1 + L.indexOf(k)] || null); } changed(); },
            getBoundingClientRect: () => { const b = page.placeOf(n) || { x: 0, y: 0, w: 0, h: 0 }, y = b.y - page.scroll; return obj({ x: b.x, y, left: b.x, top: y, width: b.w, height: b.h, right: b.x + b.w, bottom: y + b.h }); }, getContext: () => (n.tag === 'canvas' ? page.pencil(n) : null)
        };
        if (n === this.doc) Object.assign(M, { getElementById: (id) => { for (const k of walk(n)) if (k.a && k.a.id === id) return page.host(k); return null; }, createElement: (t) => { const q = el(show(t).toLowerCase().replace(/[^a-z0-9-]/g, '') || 'div'); return page.host(q); }, createTextNode: (s) => page.host({ text: show(s), up: null, kids: [], a: {} }), createDocumentFragment: () => page.host(el('#frag')) });
        const fns = new Map(), word = (k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
        const ATTR = /^(id|name|type|placeholder|title|alt|rel|target|min|max|step|lang|dir|htmlFor|colSpan|rowSpan)$/;
        const get = (k) => {
            if (Object.prototype.hasOwnProperty.call(M, k)) { if (!fns.has(k)) fns.set(k, native(M[k], k)); return fns.get(k); }
            if (n === page.doc) { switch (k) { case 'body': return page.host(page.body); case 'documentElement': return page.host(page.html); case 'head': { const q = page.html.kids.find((z) => z.tag === 'head'); return page.host(q || put(page.html, el('head'), page.html.kids[0])); } case 'title': return page.title; case 'location': return page.win.get('location'); case 'activeElement': return page.focus ? page.host(page.focus) : page.host(page.body); case 'readyState': return 'complete'; case 'cookie': return ''; default: } }
            switch (k) {
                case 'textContent': case 'innerText': case 'data': case 'nodeValue': return textOf(n); case 'innerHTML': return n.kids.map(write).join(''); case 'outerHTML': return write(n);
                case 'tagName': case 'nodeName': return n.tag ? n.tag.toUpperCase() : '#text'; case 'nodeType': return n.tag ? 1 : 3; case 'className': return n.a.class || '';
                case 'children': return elems(); case 'childNodes': return n.kids.map((q) => page.host(q)); case 'childElementCount': return elems().length; case 'firstElementChild': return elems()[0] || null; case 'lastElementChild': return elems().pop() || null; case 'firstChild': return n.kids[0] ? page.host(n.kids[0]) : null; case 'lastChild': return n.kids.length ? page.host(n.kids[n.kids.length - 1]) : null;
                case 'parentNode': case 'parentElement': return n.up ? page.host(n.up) : null; case 'nextElementSibling': return sib(1); case 'previousElementSibling': return sib(-1); case 'isConnected': return inside(n, page.doc);
                case 'value': return page.value(n); case 'checked': return !!n.on; case 'disabled': return n.a.disabled !== undefined; case 'hidden': return n.a.hidden !== undefined; case 'open': return n.a.open !== undefined; case 'selected': { const s = up(n, 'select'); return !!s && page.options(s)[page.chosen(s)].n === n; } case 'selectedIndex': return page.chosen(n); case 'options': return page.options(n).map((q) => page.host(q.n));
                case 'href': case 'src': return n.a[k] ? page.abs(n.a[k]) || '' : ''; case 'form': { const f = up(n, 'form'); return f ? page.host(f) : null; }
                case 'width': case 'height': if (n.tag === 'canvas' || n.tag === 'img') return Math.round(page.natural(n)[k[0]]); return n.a[k];
                case 'offsetWidth': case 'clientWidth': case 'scrollWidth': { const b = page.placeOf(n); return b ? Math.round(b.w) : 0; } case 'offsetHeight': case 'clientHeight': { const b = page.placeOf(n); return b ? Math.round(b.h) : 0; } case 'offsetLeft': { const b = page.placeOf(n); return b ? b.x : 0; } case 'offsetTop': { const b = page.placeOf(n); return b ? b.y : 0; } case 'scrollHeight': return page.full; case 'scrollTop': return n.tag === 'html' || n.tag === 'body' ? page.scroll : 0;
                case 'style': return n.sty = n.sty || new Host((p) => { if (p === 'setProperty') return native((a, b) => n.sty.set(show(a), b)); if (p === 'removeProperty') return native((a) => n.sty.set(show(a), '')); if (p === 'getPropertyValue') return native((a) => n.sty.get(show(a))); if (p === 'cssText') return n.a.style || ''; const q = p.startsWith('--') ? p : word(p), d = decls(n.a.style || '').filter((z) => z[0] === q); return d.length ? d[d.length - 1][1] : ''; }, (p, v) => { if (p === 'cssText') n.a.style = show(v); else { const q = p.startsWith('--') ? p : word(p), d = decls(n.a.style || '').filter((z) => z[0] !== q); v = v === null || v === undefined ? '' : show(v).replace(/[;{}]/g, ' ').trim(); if (v) d.push([q, v]); n.a.style = d.map((z) => `${z[0]}: ${z[1]}${z[2] ? ' !important' : ''}`).join('; '); } changed(); });
                case 'classList': { const L = () => (n.a.class || '').split(/\s+/).filter(Boolean), to = (l) => { n.a.class = l.join(' '); changed(); }; return n.cls = n.cls || new Host((p) => ({ add: native((...a) => { const l = L(); for (const c of a) if (!l.includes(show(c))) l.push(show(c)); to(l); }), remove: native((...a) => to(L().filter((c) => !a.map((q) => show(q)).includes(c)))), toggle: native((c, on) => { const l = L(), has = l.includes(c), want = on === undefined ? !has : !!on; if (want && !has) l.push(show(c)); to(want ? l : l.filter((q) => q !== c)); return want; }), contains: native((c) => L().includes(c)), length: L().length }[p])); }
                case 'dataset': return n.data = n.data || new Host((p) => n.a['data-' + word(p)], (p, v) => { n.a['data-' + word(p)] = show(v); changed(); });
                default:
            }
            if (/^on[a-z]+$/.test(k)) { const l = (n.ev || []).find((q) => q.on && q.type === k.slice(2)); return l ? l.f : null; }
            if (ATTR.test(k)) return n.a[k === 'htmlFor' ? 'for' : k.toLowerCase()] || '';
            return n.own ? n.own[k] : undefined;
        };
        const set = (k, v) => {
            switch (k) {
                case 'textContent': case 'innerText': case 'data': case 'nodeValue': if (n.text !== undefined) n.text = show(v); else { for (const q of n.kids) q.up = null; n.kids = []; if (v !== null && v !== undefined && show(v)) n.kids.push({ text: show(v), up: n }); n.f = null; if (n.tag === 'style') page.ruled = false; } break;
                case 'innerHTML': { for (const q of n.kids) q.up = null; n.kids = []; for (const q of [...parse(show(v)).kids]) put(n, q); for (const q of walk(n)) if (q.tag === 'input' && q.a.checked !== undefined) q.on = true; break; }
                case 'className': n.a.class = show(v); break; case 'value': page.setValue(n, show(v)); break; case 'checked': if (v && n.tag === 'input' && kind(n) === 'radio') for (const q of page.group(n)) q.on = false; n.on = !!v; break;
                case 'disabled': case 'hidden': case 'open': if (v) n.a[k] = ''; else delete n.a[k]; break; case 'selectedIndex': n.sel = +v || 0; break; case 'href': case 'src': n.a[k] = show(v); break; case 'style': n.a.style = show(v); break; case 'scrollTop': page.scrollTo(+v || 0); return;
                case 'width': case 'height': n.a[k] = show(v); if (n.cv) { const z = page.natural(n); n.cv[k] = k === 'width' ? z.w : z.h; } break;
                case 'title': if (n === page.doc) { let t = [...walk(page.html)].find((q) => q.tag === 'title'); if (!t) { t = el('title'); put(page.html, t); } t.kids = [{ text: show(v), up: t }]; } else n.a.title = show(v); break;
                default: if (/^on[a-z]+$/.test(k)) { page.on(n.ev = n.ev || [], k.slice(2), v); return; } if (ATTR.test(k)) n.a[k === 'htmlFor' ? 'for' : k.toLowerCase()] = show(v); else { (n.own = n.own || Object.create(null))[k] = v; return; }
            }
            changed();
        };
        n.host = new Host(get, set);
        n.host.node = n;
        return n.host;
    }
    /** A <canvas>'s drawing things. */
    pencil(n) {
        if (n.pen) return n.pen;
        if (typeof document === 'undefined') return null;
        if (++this.canvases > 12) throw new ScriptError('Too many canvases');
        const z = this.natural(n), cv = n.cv = document.createElement('canvas');
        cv.width = z.w; cv.height = z.h;
        const g = cv.getContext('2d'), DO = new Set('fillRect strokeRect clearRect beginPath closePath moveTo lineTo arc arcTo rect ellipse roundRect quadraticCurveTo bezierCurveTo fill stroke clip fillText strokeText save restore translate rotate scale setTransform resetTransform setLineDash'.split(' ')), HAS = new Set('fillStyle strokeStyle lineWidth lineCap lineJoin font textAlign textBaseline globalAlpha globalCompositeOperation shadowColor shadowBlur shadowOffsetX shadowOffsetY'.split(' '));
        const fns = new Map(), plain = (v) => (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? v : Array.isArray(v) ? v.slice(0, 20).map((q) => +q || 0) : 0), fades = new Map();
        const fade = (G) => { const h = new Host((k) => (k === 'addColorStop' ? native((a, c) => { try { G.addColorStop(clamp(+a || 0, 0, 1), show(c)); } catch (e) { /* (not a colour) */ } }) : undefined)); fades.set(h, G); return h; };
        return n.pen = new Host((k) => {
            if (k === 'canvas') return this.host(n);
            if (HAS.has(k)) return typeof g[k] === 'object' ? null : g[k];
            if (fns.has(k)) return fns.get(k);
            let f = null;
            if (DO.has(k)) f = native((...a) => { this.vm.tick(); try { g[k](...a.map(plain)); } catch (e) { throw new ScriptError(`${k}: ${e.message}`); } this.o.changed(); }, k);
            else if (k === 'measureText') f = native((s) => obj({ width: g.measureText(show(s)).width }), k);
            else if (k === 'createLinearGradient' || k === 'createRadialGradient') f = native((...a) => { try { return fade(g[k](...a.map((q) => +q || 0))); } catch (e) { throw new ScriptError(`${k}: ${e.message}`); } }, k);
            else if (k === 'drawImage') f = native((h, ...a) => { const q = h instanceof Host && h.node, p = q && q.tag === 'img' && q.a.src ? this.picture(this.abs(q.a.src)) : null, im = q && q.tag === 'canvas' ? q.cv : p && p.img; if (im) { a = a.map((v) => +v || 0); if (p && a.length === 2) a.push(p.w, p.h); try { g.drawImage(im, ...a); } catch (e) { /* (nothing to draw) */ } this.o.changed(); } }, k);
            if (f) fns.set(k, f);
            return f || undefined;
        }, (k, v) => { if (HAS.has(k)) g[k] = v instanceof Host ? fades.get(v) || '#000' : plain(v); });
    }
}
const textOf2 = (n) => n.kids.map((k) => k.text || '').join('');
function up(n, tag) { for (; n; n = n.up) if (n.tag === tag) return n; return null; }
const inside = (n, u) => { for (; n; n = n.up) if (n === u) return true; return false; };
