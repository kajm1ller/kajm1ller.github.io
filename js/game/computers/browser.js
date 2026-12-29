/**
 * js/game/computers/browser.js
 *
 * The Browser on a computer's desktop: tabs, an address bar that searches, bookmarks, history, find, zoom, downloads. A tab
 * is at the start page, on a computer of the game's own network (pages in its /www, over net.js), or on the real web
 * (web.js: pictures of a real browser's page, which the mouse and keys go to).
 */
import { UI, Field } from './desktop.js';
import { whereTo } from './web.js';

const STRIP = 32, TOOLS = 42;
const isLab = (d, host) => { const ip = d.lab.net.resolve(host); return !!(ip && d.lab.net.nameOf(ip)); };
const cur = (w) => w.s.tabs[w.s.cur];
const pageOf = (w) => { const t = cur(w); return t && t.kind === 'web' && t.page && t.page.gone === undefined ? t.page : null; };
const size = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1000)} kB`);
const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

export const browser = {
    title: 'Browser', col: '#3a62a8', w: 1060, h: 680, at: [120, 34], minW: 480, minH: 300, many: true, raw: true,
    icon(c) { c.beginPath(); c.arc(0, 0, 12, 0, 7); c.moveTo(-12, 0); c.lineTo(12, 0); c.stroke(); c.beginPath(); c.ellipse(0, 0, 5.5, 12, 0, 0, 7); c.stroke(); },
    init(w, d, arg) { Object.assign(w.s, { tabs: [], cur: 0, url: new Field('', 4000), find: null, focus: 'bar', all: false, pick: -1 }); this._new(w, d, arg || 'start'); },
    close(w, d) { for (const t of w.s.tabs) if (t.page) d.web.close(t.page); w.s.tabs = []; },

    // ---- tabs ---------------------------------------------------------------------------------------------------------
    _new(w, d, to, page = null) {
        const s = w.s, t = { kind: 'start', at: 'start', title: 'New tab', back: [], fwd: [], off: 0 };
        if (s.tabs.length >= 10) return;
        s.tabs.splice(s.tabs.length ? s.cur + 1 : 0, 0, t);
        s.cur = s.tabs.indexOf(t);
        if (page) { t.kind = 'web'; t.at = page.url; this._hold(w, d, t, page); } else this._visit(w, d, to);
        this._tabTo(w, d, s.cur);
    },
    _tabTo(w, d, i) { const s = w.s; s.cur = i; s.find = null; const t = cur(w); this._bar(w); s.focus = t.kind === 'web' ? 'page' : 'bar'; s.all = false; d.dirty = true; },
    _shut(w, d, i) {
        const s = w.s, t = s.tabs[i];
        if (!t) return;
        if (t.page) d.web.close(t.page);
        s.tabs.splice(i, 1);
        if (!s.tabs.length) { d.closeWindow(w); return; }
        this._tabTo(w, d, Math.min(s.tabs.length - 1, i < s.cur ? s.cur - 1 : s.cur));
    },
    /** A page of the real browser's is this tab's. */
    _hold(w, d, t, page) {
        t.page = page;
        page.onNew = (n) => { if (w.s.tabs.length < 10 && d.windows.includes(w)) this._new(w, d, null, n); else d.web.close(n); };
        page.onGone = (why) => { if (why === null) { const i = w.s.tabs.indexOf(t); if (i >= 0) this._shut(w, d, i); } };
    },
    _bar(w) { const t = cur(w), s = w.s; if (s.focus === 'bar' && s.typed) return; s.url.set(t.at === 'start' ? '' : t.at); },

    // ---- going places --------------------------------------------------------------------------------------------------
    _go(w, d, text) { const t = cur(w); t.back.push(t.at); t.fwd = []; w.s.typed = false; this._visit(w, d, text); },
    _visit(w, d, text) {
        const s = w.s, t = cur(w), to = whereTo(text, (h) => isLab(d, h));
        s.typed = false; s.all = false; s.find = null;
        if (to.kind === 'web') {
            t.title = to.at.replace(/^https?:\/\/(www\.)?/, '');
            if (t.kind === 'web' && t.page && t.page.gone === undefined) { t.back.pop(); t.page.busy = true; d.web.tell(t.page, 'go', { url: to.at }); }   // (its own history has where it was)
            else this._hold(w, d, t, d.web.open(to.at, Math.round(s.pw || w.w), Math.round(s.ph || w.h - 32 - STRIP - TOOLS)));
            s.focus = 'page';
        } else {
            if (t.page) { d.web.close(t.page); t.page = null; }
            s.focus = 'bar';
            if (to.kind === 'lab') this._lab(d, t, to.at); else t.title = 'New tab';
        }
        t.kind = to.kind; t.at = to.at; t.off = 0;
        this._bar(w); d.dirty = true;
    },
    _lab(d, t, at) {
        const net = d.lab.net, [host, ...p] = at.split('/'), ip = net.resolve(host), n = t.n = (t.n || 0) + 1;
        t.title = host; t.text = null;
        net.request(d.m.id, ip, { port: 80, size: 300, data: { op: 'get', path: p.join('/') }, timeout: 4 }, (r) => {
            if (t.n !== n) return;
            t.text = r.error ? `# It does not answer\n${host}: ${r.error}.` : r.data.status === 200 ? r.data.text : `# 404\n${host} has no page by that name.\n\n[[${host}|Its front page]]`;
            const h = /^# (.+)/.exec(t.text); if (h) t.title = h[1];
            d.dirty = true;
        });
    },
    _back(w, d) {
        const t = cur(w), p = pageOf(w);
        if (p && p.back) d.web.tell(p, 'back');
        else if (t.back.length) { t.fwd.push(t.at); const to = t.back.pop(); if (t.page) { d.web.close(t.page); t.page = null; } t.kind = 'start'; this._visit(w, d, to); }
    },
    _fwd(w, d) { const t = cur(w), p = pageOf(w); if (p && p.fwd) d.web.tell(p, 'fwd'); else if (t.fwd.length) { t.back.push(t.at); if (t.page) { d.web.close(t.page); t.page = null; } this._visit(w, d, t.fwd.pop()); } },
    _again(w, d, hard = false) { const t = cur(w), p = pageOf(w); if (p) d.web.tell(p, p.busy && !hard ? 'stop' : 'reload', { hard }); else { t.page = null; this._visit(w, d, t.at); } },

    step(w, d) {
        const s = w.s;
        for (const t of s.tabs) if (t.kind === 'web' && t.page && t.page.url && t.page.gone === undefined) { t.title = t.page.title || t.page.url; if (t.at !== t.page.url) { t.at = t.page.url; if (t === cur(w)) { this._bar(w); d.dirty = true; } } }
    },
    /** What the pointer is over a page. */
    cursor(w) { const p = pageOf(w); return p && !p.ask && !p.select && !p.choose ? p.cursor : 'default'; },
    /** The page whose pictures this window wants. */
    page: pageOf,

    // ---- drawing -----------------------------------------------------------------------------------------------------------
    draw(w, d, x, y, ww, hh, focus) {
        const s = w.s, t = cur(w), W = d.web, p = pageOf(w);
        if (!t) return;
        const tw = Math.min(200, (ww - 44) / s.tabs.length);
        d.rect(x, y, ww, STRIP, '#cfc7b6');
        s.tabs.forEach((q, i) => {
            const tx = x + 6 + i * tw, on = q === t;
            const hot = d.hit(tx, y, tw - 3, STRIP, { click: () => this._tabTo(w, d, i) });
            d.rect(tx, y + 5, tw - 3, STRIP, on ? UI.panel : hot ? '#ddd6c7' : '#c3baa7', 6);
            if (q.page && q.page.busy && q.page.gone === undefined) { const c = d.c, a = d.t * 6; c.beginPath(); c.arc(tx + 15, y + 19, 5.5, a, a + 4.4); c.strokeStyle = UI.teal; c.lineWidth = 2; c.stroke(); } else { d.rect(tx + 9, y + 13, 12, 12, q.kind === 'start' ? UI.soft : `hsl(${hue(q.at.replace(/^https?:\/\//, '').split('/')[0])} 45% 45%)`, 3); }
            d.text(q.title, tx + 27, y + 19.5, { size: 12.5, max: tw - 52, col: on ? UI.ink : UI.soft });
            if (d.hit(tx + tw - 24, y + 8, 20, 22, { click: () => this._shut(w, d, i) })) d.rect(tx + tw - 23, y + 10, 18, 18, '#b9b09c', 4);
            d.text('×', tx + tw - 14, y + 19, { size: 14, align: 'center', col: UI.soft });
        });
        const nx = x + 10 + s.tabs.length * tw;
        if (s.tabs.length < 10) { if (d.hit(nx, y + 6, 24, 24, { click: () => this._new(w, d, 'start') })) d.rect(nx, y + 6, 24, 24, '#ddd6c7', 5); d.text('+', nx + 12, y + 18, { size: 18, align: 'center' }); }

        const by = y + STRIP, bx = x + 132, bw = ww - 132 - 122;
        d.rect(x, by, ww, TOOLS, UI.panel);
        this._tool(d, x + 8, by + 7, '←', () => this._back(w, d), !(p && p.back) && !t.back.length);
        this._tool(d, x + 40, by + 7, '→', () => this._fwd(w, d), !(p && p.fwd) && !t.fwd.length);
        this._tool(d, x + 72, by + 7, p && p.busy ? '×' : '↻', () => this._again(w, d));
        this._tool(d, x + 100, by + 7, '⌂', () => this._go(w, d, 'start'));
        const typing = focus && s.focus === 'bar';
        d.field(s.url, bx + 4, by + 7, bw - 4, typing, { hint: 'Search, or type an address', click: () => { s.all = s.focus !== 'bar'; s.focus = 'bar'; s.typed = true; s.url.c = s.url.v.length; } });
        if (typing && s.all && s.url.v) { d.c.font = `14px ${UI.sans}`; d.rect(bx + 10, by + 11, Math.min(bw - 20, d.c.measureText(s.url.v).width + 4), 20, 'rgba(15,124,122,0.28)', 2); }
        const zx = x + ww - 116;
        if (t.kind !== 'start') this._tool(d, zx, by + 7, W.marked(t.at) ? '★' : '☆', () => { W.mark(t.title, t.at); });
        if (p) { d.btn(`${Math.round(p.zoom * 100)}%`, zx + 32, by + 7, 46, 28, () => W.zoom(p, 1), { size: 12 }); this._tool(d, zx + 82, by + 7, '⌕', () => { s.find = s.find || new Field('', 100); s.focus = 'find'; }); }

        // the page
        const px = x, py = by + TOOLS, foot = (s.find ? 38 : 0) + (W.downloads.length ? 38 : 0), pw = ww, ph = hh - STRIP - TOOLS - foot;
        s.pw = pw; s.ph = ph;
        d.rect(px, py, pw, hh - STRIP - TOOLS, UI.white);
        d.clip(px, py, pw, ph, () => {
            if (t.kind === 'web') this._web(w, d, t, px, py, pw, ph); else if (t.kind === 'lab') this._text(w, d, t, px, py, pw, ph); else this._start(w, d, t, px, py, pw, ph);
        });
        let fy = py + ph;
        if (s.find) {
            d.rect(x, fy, ww, 38, UI.panel);
            d.text('Find', x + 14, fy + 19.5, { bold: true });
            d.field(s.find, x + 54, fy + 5, 260, focus && s.focus === 'find', { click: () => { s.focus = 'find'; } });
            d.btn('Before', x + 322, fy + 5, 64, 28, () => this._find(w, d, true)); d.btn('Next', x + 390, fy + 5, 64, 28, () => this._find(w, d), { kind: 'main' });
            if (p && p.found === 0 && s.find.v) d.text('Not on this page', x + 466, fy + 19.5, { col: UI.bad, size: 13 });
            this._tool(d, x + ww - 36, fy + 5, '×', () => { s.find = null; s.focus = 'page'; });
            fy += 38;
        }
        if (W.downloads.length) {
            const q = W.downloads[0], done = q.state === 'completed';
            d.rect(x, fy, ww, 38, '#dfe9e4');
            const n = d.text(q.name, x + 14, fy + 19.5, { bold: true, max: ww * 0.4 });
            d.text(`${done ? size(q.size || q.got) : `${size(q.got)}${q.size ? ` of ${size(q.size)}` : ''}`}${W.downloads.length > 1 ? `, and ${W.downloads.length - 1} more` : ''}`, x + 26 + Math.min(n, ww * 0.4), fy + 19.5, { col: UI.soft, size: 13 });
            if (done) d.btn('Keep it (your Downloads)', x + ww - 286, fy + 5, 176, 28, () => W.finish(q, true), { kind: 'main' });
            d.btn(done ? 'Throw away' : 'Cancel', x + ww - 104, fy + 5, 94, 28, () => W.finish(q, false));
        }
        // what you might be typing
        if (typing && s.typed && !s.all) {
            const L = s.like = W.like(s.url.v);
            if (L.length) {
                d.rect(bx + 4, by + 38, bw - 4, L.length * 30 + 8, UI.white, 4, UI.line);
                L.forEach((q, i) => {
                    const iy = by + 42 + i * 30;
                    if (d.hit(bx + 4, iy, bw - 4, 30, { click: () => this._go(w, d, q.u) }) || s.pick === i) d.rect(bx + 7, iy, bw - 10, 30, UI.panel, 3);
                    const n = d.text(q.t, bx + 16, iy + 15.5, { size: 13.5, max: bw * 0.5 });
                    d.text(q.u.replace(/^https?:\/\//, ''), bx + 28 + Math.min(n, bw * 0.5), iy + 15.5, { size: 12.5, col: UI.soft, max: bw * 0.45 });
                });
            }
        } else s.like = null;
    },
    _tool(d, x, y, ch, click, off = false) { if (!off && d.hit(x, y, 28, 28, { click })) d.rect(x, y, 28, 28, UI.white, 5); d.text(ch, x + 14, y + 14.5, { size: 17, align: 'center', col: off ? '#b5ad9c' : UI.ink }); },

    _web(w, d, t, x, y, ww, hh) {
        const p = t.page, W = d.web, s = w.s, c = d.c;
        if (!p || p.gone !== undefined) {
            d.text('Nothing to show', x + 40, y + 60, { size: 28, bold: true });
            d.wrap(p && p.gone || 'This page is closed.', ww - 80, { size: 16 }).forEach((l, i) => d.text(l, x + 40, y + 104 + i * 24, { size: 16, col: UI.soft }));
            d.btn('Try again', x + 40, y + 170, 110, 32, () => this._again(w, d), { kind: 'main' });
            return;
        }
        W.fit(p, ww, hh, d.t);
        if (p.want) d.dirty = true;
        if (p.img) c.drawImage(p.img, x, y, p.w, p.h);
        else d.text(W.state === 'connecting' ? 'Starting the browser...' : 'Loading...', x + 40, y + 50, { size: 18, col: UI.soft });
        const at = (f) => (mx, my, ...r) => f(mx - x, my - y, ...r);
        d.hit(x, y, ww, hh, {
            raw: {
                move: at((mx, my, b) => W.move(p, mx, my, b, d.mods)),
                down: at((mx, my, b, n) => { s.focus = 'page'; s.typed = false; this._bar(w); W.button(p, 'd', mx, my, b, n, d.mods); }),
                up: at((mx, my, b, n) => W.button(p, 'u', mx, my, b, n, d.mods))
            },
            wheel: (k, dy) => { if (d.mods & 2) W.zoom(p, p.zoom * (k > 0 ? 1 / 1.1 : 1.1)); else { const M = d.mouse; W.wheel(p, M.x - x, M.y - y, d.mods & 8 ? dy : 0, d.mods & 8 ? 0 : dy, d.mods & ~8); } }
        });
        if (p.select) this._select(d, p, x, y, ww, hh);
        if (p.ask) this._ask(w, d, p, x, y, ww, hh);
        if (p.choose) this._choose(d, p, x, y, ww, hh);
    },
    _select(d, p, x, y, ww, hh) {
        const q = p.select, n = q.items.length, h = Math.min(n * 26, hh * 0.6, 340), bw = Math.max(140, q.w);
        const lx = x + Math.max(0, Math.min(ww - bw, q.x)), ly = y + (q.y + h > hh ? Math.max(0, q.y - h - 26) : q.y);
        d.hit(x, y, ww, hh, { click: () => this._pick(d, p, -1), wheel: () => {} });
        d.rect(lx - 1, ly - 1, bw + 2, h + 2, UI.white, 0, '#777');
        if (q.off === undefined) q.off = q.at * 26 - h / 2;
        if (q.on === undefined) q.on = q.at;
        d.clip(lx, ly, bw, h, () => {
            const off = d.scroll(q, 'off', lx, ly, bw, h, n * 26);
            q.items.forEach((o, i) => {
                const iy = ly + i * 26 - off;
                if (iy < ly - 26 || iy > ly + h) return;
                const hot = !o.off && d.hit(lx, iy, bw, 26, { click: () => this._pick(d, p, i) });
                if (hot || q.on === i) d.rect(lx, iy, bw, 26, hot ? '#cfe3e2' : '#e3eeed');
                d.text(o.s, lx + 8, iy + 13.5, { size: 13.5, max: bw - 16, col: o.off ? '#aaa' : UI.ink });
            });
        });
    },
    _pick(d, p, i) { p.select = null; d.web.tell(p, 'pick', { i }); d.dirty = true; },
    _ask(w, d, p, x, y, ww, hh) {
        const q = p.ask, bw = Math.min(460, ww - 40), L = d.wrap(q.kind === 'beforeunload' ? 'Leave this page? What you typed there may be lost.' : q.text, bw - 40).slice(0, 10);
        const h = 108 + L.length * 20 + (q.kind === 'prompt' ? 40 : 0), bx = x + (ww - bw) / 2, by = y + Math.max(8, (hh - h) / 3);
        d.rect(x, y, ww, hh, 'rgba(20,30,35,0.4)'); d.hit(x, y, ww, hh, { click: () => {}, wheel: () => {} });
        d.rect(bx, by, bw, h, UI.paper, 8, UI.line);
        let host = ''; try { host = new URL(p.url).host; } catch (e) { /* no address yet */ }
        d.text(`${host || 'This page'} says`, bx + 20, by + 24, { size: 12.5, col: UI.soft, max: bw - 40 });
        L.forEach((l, i) => d.text(l, bx + 20, by + 50 + i * 20));
        if (q.kind === 'prompt') { q.f = q.f || new Field(q.value || '', 500); d.field(q.f, bx + 20, by + 50 + L.length * 20, bw - 40, true); }
        d.btn('OK', bx + bw - 100, by + h - 42, 80, 30, () => this._answer(d, p, true), { kind: 'main' });
        if (q.kind !== 'alert') d.btn('Cancel', bx + bw - 188, by + h - 42, 80, 30, () => this._answer(d, p, false));
    },
    _answer(d, p, ok) { d.web.tell(p, 'answer', { ok, s: p.ask.f ? p.ask.f.v : '' }); p.ask = null; d.dirty = true; },
    /** A page wants a file: this computer's own. */
    _choose(d, p, x, y, ww, hh) {
        const q = p.choose, bw = Math.min(480, ww - 40), h = Math.min(360, hh - 20), bx = x + (ww - bw) / 2, by = y + 10;
        if (!q.files) {
            q.files = [];
            const walk = (at) => { for (const f of d.m.list(at || '/') || []) if (f.dir) walk(`${at}/${f.name}`); else q.files.push({ path: `${at}/${f.name}`, name: f.name, size: f.size }); };
            walk('');
        }
        d.rect(x, y, ww, hh, 'rgba(20,30,35,0.4)'); d.hit(x, y, ww, hh, { click: () => {}, wheel: () => {} });
        d.rect(bx, by, bw, h, UI.paper, 8, UI.line);
        d.text(`Send a file from ${d.m.name}`, bx + 20, by + 26, { bold: true, size: 16 });
        const list = (files) => { d.web.tell(p, 'files', { list: files.map((f) => ({ name: f.name, text: d.m.read(f.path) || '' })) }); p.choose = null; };
        d.clip(bx + 12, by + 48, bw - 24, h - 96, () => {
            const off = d.scroll(q, 'off', bx + 12, by + 48, bw - 24, h - 96, q.files.length * 30);
            q.files.forEach((f, i) => {
                const iy = by + 48 + i * 30 - off;
                if (iy < by + 18 || iy > by + h) return;
                if (d.hit(bx + 12, iy, bw - 32, 28, { click: () => { if (q.many) f.on = !f.on; else list([f]); } }) || f.on) d.rect(bx + 12, iy, bw - 32, 28, f.on ? '#cfe3e2' : UI.white, 4);
                d.text(f.path, bx + 22, iy + 14.5, { max: bw - 120 }); d.text(`${f.size} B`, bx + bw - 32, iy + 14.5, { align: 'right', size: 12, col: UI.soft });
            });
        });
        if (q.many) d.btn('Send', bx + bw - 188, by + h - 40, 80, 30, () => list(q.files.filter((f) => f.on)), { kind: 'main', off: !q.files.some((f) => f.on) });
        d.btn('Cancel', bx + bw - 100, by + h - 40, 80, 30, () => { p.choose = null; });
    },

    _start(w, d, t, x, y, ww, hh) {
        const W = d.web, s = w.s, bw = Math.min(560, ww - 80), bx = x + (ww - bw) / 2;
        const off = d.scroll(t, 'off', x, y, ww, hh, t.full || 0), y0 = y - off;
        d.text('Where to?', x + ww / 2, y0 + 62, { size: 34, bold: true, align: 'center' });
        d.field(s.url, bx, y0 + 100, bw, s.focus === 'bar' && d.top === w, { hint: 'Search the web, or type an address', click: () => { s.focus = 'bar'; s.typed = true; } });
        const n = Math.max(2, Math.floor((ww - 60) / 150)), cols = Math.min(n, W.kept.marks.length), gx = x + (ww - cols * 150) / 2;
        W.kept.marks.forEach((m, i) => {
            const mx = gx + (i % n) * 150, my = y0 + 156 + Math.floor(i / n) * 104;
            const hot = d.hit(mx + 4, my, 142, 96, { click: () => this._go(w, d, m.u) });
            d.rect(mx + 4, my, 142, 96, hot ? UI.panel : UI.paper, 8, UI.line);
            d.rect(mx + 55, my + 14, 40, 40, `hsl(${hue(m.u.replace(/^https?:\/\//, '').split('/')[0])} 45% 42%)`, 10);
            d.text(m.t.slice(0, 1).toUpperCase(), mx + 75, my + 35, { size: 21, bold: true, col: '#fff', align: 'center' });
            d.text(m.t, mx + 75, my + 74, { size: 13, align: 'center', max: 130 });
            d.hit(mx + 122, my + 2, 22, 22, { click: () => W.mark(m.t, m.u) });
            if (hot) d.text('×', mx + 134, my + 13, { size: 14, col: UI.soft, align: 'center' });
        });
        let hy = y0 + 176 + Math.ceil(W.kept.marks.length / n) * 104;
        const seen = W.kept.seen.slice(0, 40);
        if (seen.length) {
            d.text('Lately', bx, hy, { bold: true, size: 16 });
            d.btn('Clear cookies, logins and history', bx + bw - 230, hy - 14, 230, 28, () => W.clear());
            hy += 26;
            for (const q of seen) {
                if (d.hit(bx - 8, hy, bw + 16, 28, { click: () => this._go(w, d, q.u) })) d.rect(bx - 8, hy, bw + 16, 28, UI.panel, 4);
                const l = d.text(q.t, bx, hy + 14.5, { size: 13.5, max: bw * 0.6 });
                d.text(q.u.replace(/^https?:\/\/(www\.)?/, ''), bx + 12 + l, hy + 14.5, { size: 12, col: UI.soft, max: bw - l - 12 });
                hy += 28;
            }
        }
        t.full = hy + 20 - y0;
    },
    /** A page off a computer in the game. */
    _text(w, d, t, x, y, ww, hh) {
        if (t.text === null) { d.text('Loading...', x + 40, y + 48, { size: 18, col: UI.soft }); return; }
        const off = d.scroll(t, 'off', x, y, ww, hh, t.full || 0);
        let ty = y + 36 - off;
        for (const raw of t.text.split('\n').slice(0, 300)) {
            if (raw.startsWith('# ')) { d.text(raw.slice(2), x + 40, ty + 4, { size: 30, bold: true, max: ww - 70 }); ty += 46; continue; }
            // links: [[where|what it says]]
            const parts = raw.split(/(\[\[[^\]]+\]\])/);
            if (parts.length === 1) { for (const l of d.wrap(raw, ww - 80, { size: 16 })) { d.text(l, x + 40, ty, { size: 16 }); ty += 26; } continue; }
            let tx = x + 40;
            for (const p of parts) {
                const k = /^\[\[([^|\]]+)\|?([^\]]*)\]\]$/.exec(p), s = k ? k[2] || k[1] : p;
                const tw = d.text(s, tx, ty, { size: 16, col: k ? '#1a56b0' : UI.ink });
                if (k) { if (d.hit(tx, ty - 12, tw, 24, { click: () => this._go(w, d, k[1]) })) d.rect(tx, ty + 9, tw, 1.5, '#1a56b0'); }
                if (s) tx += tw + 4;
            }
            ty += 28;
        }
        t.full = ty + off - y - 20;
    },

    // ---- the keyboard ---------------------------------------------------------------------------------------------------
    _find(w, d, back = false) { const p = pageOf(w); if (p && w.s.find && w.s.find.v) d.web.tell(p, 'find', { s: w.s.find.v, back }); },
    key(w, d, e) {
        const s = w.s, p = pageOf(w), k = e.key;
        if (e.up) { if (p && s.focus === 'page' && !p.ask && !p.select && !p.choose) d.web.key(p, e); return; }
        if (p && p.ask) { if (k === 'Enter') this._answer(d, p, true); else if (p.ask.f) p.ask.f.key(e); return; }
        if (p && p.select) {
            const q = p.select, step = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
            if (k === 'Enter' || k === ' ') this._pick(d, p, q.on === undefined ? q.at : q.on);
            else if (k === 'Tab') this._pick(d, p, -1);
            else if (step) { q.on = Math.max(0, Math.min(q.items.length - 1, (q.on === undefined ? q.at : q.on) + step)); q.off = q.on * 26 - 130; }
            else if (k.length === 1) { const i = q.items.findIndex((o) => !o.off && o.s.toLowerCase().startsWith(k.toLowerCase())); if (i >= 0) { q.on = i; q.off = i * 26 - 130; } }
            return;
        }
        if (p && p.choose) return;
        if (k === 'F5' || (e.ctrl && k === 'r')) { this._again(w, d, true); return; }
        if (e.alt && (k === 'ArrowLeft' || k === 'ArrowRight')) { if (k === 'ArrowLeft') this._back(w, d); else this._fwd(w, d); return; }
        if (e.ctrl && k === 'l') { s.focus = 'bar'; s.all = true; s.typed = true; return; }
        if (e.ctrl && k === 'f' && p) { s.find = s.find || new Field('', 100); s.focus = 'find'; return; }
        if (e.ctrl && k === 'd' && cur(w).kind !== 'start') { d.web.mark(cur(w).title, cur(w).at); return; }
        if (e.ctrl && p && /^[-=+0]$/.test(k)) { d.web.zoom(p, k === '0' ? 1 : p.zoom * (k === '-' ? 1 / 1.1 : 1.1)); return; }
        if (e.ctrl && /^[1-9]$/.test(k)) { if (s.tabs[k - 1]) this._tabTo(w, d, k - 1); return; }
        if (s.focus === 'page' && p) { if (e.ctrl && k === 'c' || e.ctrl && k === 'x') d.web.tell(p, 'copy'); if (!(e.ctrl && k === 'c')) d.web.key(p, e); return; }
        if (s.focus === 'find' && s.find) { if (k === 'Enter') this._find(w, d, e.shift); else s.find.key(e); return; }
        // the address
        const L = s.like || [];
        if (k === 'Enter') { const to = L[s.pick] ? L[s.pick].u : s.url.v; s.pick = -1; this._go(w, d, to); return; }
        if ((k === 'ArrowDown' || k === 'ArrowUp') && L.length) { s.pick = Math.max(-1, Math.min(L.length - 1, s.pick + (k === 'ArrowDown' ? 1 : -1))); return; }
        if (e.ctrl && k === 'a') { s.all = true; return; }
        s.focus = 'bar';
        if (s.all && (k.length === 1 && !e.ctrl || k === 'Backspace' || k === 'Delete')) { s.url.set(''); s.all = false; s.typed = true; if (k.length > 1) return; }
        s.all = false; s.typed = true; s.pick = -1;
        s.url.key(e);
    },
    paste(w, d, text) {
        const s = w.s, p = pageOf(w);
        if (p && s.focus === 'page' && !p.ask) { d.web.tell(p, 'text', { s: text }); return; }
        const f = p && p.ask ? p.ask.f : s.focus === 'find' && s.find ? s.find : s.url;
        if (!f) return;
        if (f === s.url) { if (s.all) f.set(''); s.focus = 'bar'; s.all = false; s.typed = true; }
        f.put(text.replace(/\s+/g, ' ').trim());
    }
};
