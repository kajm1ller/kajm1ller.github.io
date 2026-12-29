/**
 * js/game/computers/pocket.js
 *
 * Pocket: a small web browser of the game's own (pocket/: it reads the HTML and CSS, lays the page out, draws it and runs
 * its scripts itself, with no other browser behind it). It shows the pages computers in the game have in their /www, which
 * anyone can write in the Notepad, and simple pages of the real web, fetched by the game's server (/pageFetch.js).
 *
 * `openPage` and `showPage` are used by the big Browser too, for the game's own pages.
 */
import { UI, Field } from './desktop.js';
import { Page } from './pocket/page.js';
import { escape } from './pocket/html.js';
import { whereTo } from './web.js';

const KEEP = 'kajsim.pocket';
export const labHost = (d, host) => { const ip = d.lab.net.resolve(host); return !!(ip && d.lab.net.nameOf(ip)); };

/** The lab's first pages were plain text with [[links]]: as HTML. */
export function labHtml(text) {
    if (/^\s*</.test(text)) return text;
    return '<body style="margin:24px 40px;line-height:1.5">' + String(text).split('\n').map((l) => (l.startsWith('# ') ? `<title>${escape(l.slice(2))}</title><h1 style="margin:0 0 .4em">${escape(l.slice(2))}</h1>` : `<div style="min-height:1.5em;white-space:pre-wrap">${escape(l).replace(/\[\[([^|\]]+)\|?([^\]]*)\]\]/g, (a, to, s) => `<a href="${/^https?:/.test(to) ? to : 'http://' + to}">${s || to}</a>`)}</div>`)).join('');
}
const say = (title, text) => `<title>${escape(title)}</title><body style="margin:40px"><h1>${escape(title)}</h1><p>${escape(text)}</p>`;

/** One thing off a computer in the game: its text. */
function fromLab(d, u) {
    return new Promise((ok, no) => {
        const ip = d.lab.net.resolve(u.hostname);
        d.lab.net.request(d.m.id, ip, { port: 80, size: 300, data: { op: 'get', path: decodeURIComponent(u.pathname).replace(/^\/+/, '') }, timeout: 4 }, (r) => {
            if (r.error) no(new Error(r.error)); else if (r.data.status !== 200) no(Object.assign(new Error('no page by that name'), { missing: true })); else ok(r.data.text);
        });
    });
}
/** ...off the real web, by way of the server: { text | blob, type, url }. */
async function fromWeb(url, { from = null, post = null, blob = false } = {}) {
    const r = await fetch('/api/page', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, from, post }) }).catch(() => null);
    if (!r || r.status === 404) throw new Error('The game\'s server does not answer.');
    if (r.status === 403) throw new Error('The real web only works for whoever plays on the computer the game\'s server runs on, at localhost.');
    const type = r.headers.get('X-Page-Type') || '', at = decodeURIComponent(r.headers.get('X-Page-Url') || '') || url;
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'It did not come.');
    if (blob) return { blob: new Blob([await r.arrayBuffer()], { type: type.split(';')[0] }), type, url: at };
    const buf = await r.arrayBuffer(), head = new TextDecoder('latin1').decode(buf.slice(0, 2000)), set = (/charset=["']?([\w-]+)/i.exec(type) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1];
    let dec; try { dec = new TextDecoder(set || 'utf-8'); } catch (e) { dec = new TextDecoder(); }
    return { text: dec.decode(buf), type, url: at };
}
const stores = () => { try { return JSON.parse(localStorage.getItem(KEEP) || '{}'); } catch (e) { return {}; } };

/**
 * Fetches a page: a promise of a Page. h: { go(url, { post }), raw (its text only) }. A page of the game's own runs its
 * scripts; the real web's are left out (they're made for far bigger browsers).
 */
export async function openPage(d, url, h, post = null) {
    const u = new URL(url), lab = labHost(d, u.hostname);
    let html, at = u.href;
    if (lab) {
        try { html = await fromLab(d, u); } catch (e) { html = e.missing ? say('404', `${u.hostname} has no page called ${u.pathname}.`) + `<p><a href="http://${u.hostname}">Its front page</a></p>` : say('It does not answer', `${u.hostname}: ${e.message}.`); }
        if (/\.svg$/i.test(u.pathname)) html = `<body style="margin:20px"><img src="${escape(u.href)}">`;
        else if (/\.(txt|css|js)$/i.test(u.pathname)) html = `<pre>${escape(html)}</pre>`; else html = labHtml(html);
    } else {
        try {
            const r = await fromWeb(url, { post });
            at = r.url;
            html = /^image\//.test(r.type) ? `<title>${escape(at.split('/').pop())}</title><body style="margin:20px"><img src="${escape(at)}">` : /html|xml/.test(r.type) || !r.type ? r.text : /^text\/|json/.test(r.type) ? `<pre>${escape(r.text)}</pre>` : say('Not a page', `This is ${r.type}, which Pocket cannot show.`);
        } catch (e) { html = say('It did not come', e.message); }
    }
    if (h.raw) return { html, at };
    const page = new Page({
        html, at, scripts: lab, Field,
        load: async (to, kind) => {
            const v = new URL(to);
            if (!/^https?:$/.test(v.protocol)) throw new Error('no');
            if (labHost(d, v.hostname)) { const t = await fromLab(d, v); return kind === 'img' ? new Blob([t], { type: 'image/svg+xml' }) : t; }
            const r = await fromWeb(to, { from: lab ? null : at, blob: kind === 'img' });
            return kind === 'img' ? r.blob : r.text;
        },
        go: h.go, changed: () => { d.dirty = true; }, say: (t) => d.notice(page.title || u.hostname, t),
        store: { get: () => stores()[u.hostname] || {}, set: (o) => { const all = stores(); all[u.hostname] = o; const k = Object.keys(all); if (k.length > 30) delete all[k[0]]; try { localStorage.setItem(KEEP, JSON.stringify(all)); } catch (e) { /* (full) */ } } }
    });
    page.lab = lab; page.source = html;
    if (u.hash) page.wanted = decodeURIComponent(u.hash.slice(1));
    return page;
}
/** Draws a page in a window and takes the mouse for it. `over`: called when it's pressed. */
export function showPage(d, page, x, y, w, h, focus, over = () => {}) {
    page.draw(d.c, x, y, w, h, focus && d.used, d.t);
    if (page.wanted !== undefined && page.pics.size === [...page.pics.values()].filter((p) => p.img || p.bad).length) { const to = page.wanted; page.wanted = undefined; page.jump(to); }
    d.hit(x, y, w, h, {
        raw: { move: (mx, my) => page.move(mx - x, my - y), down: (mx, my, b) => { over(); if (!b) page.down(mx - x, my - y); }, up: (mx, my, b) => { if (!b) page.up(mx - x, my - y); } },
        wheel: (k, dy) => page.wheel(Math.abs(dy) < 20 ? k * 60 : dy)
    });
}

const START = (d) => `<!doctype html><title>Pocket</title>
<style>
body{margin:0;font-family:sans-serif;background:#f3efe6;color:#1d2b33}
header{background:linear-gradient(120deg,#0f7c7a,#3a62a8);color:#fff;padding:34px 40px}
h1{margin:0 0 6px;font-size:34px} header p{margin:0;opacity:.85}
main{padding:24px 40px;max-width:900px} h2{font-size:18px;margin:22px 0 10px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.grid a{display:block;background:#fffdf8;border:1px solid #c9c1b0;border-radius:8px;padding:14px 16px;color:inherit;text-decoration:none}
.grid a:hover{border-color:#0f7c7a;background:#fff} .grid b{display:block;color:#0f7c7a} .grid span{font-size:13px;color:#5d6b70}
.make{display:inline-block;background:#0f7c7a;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none}
</style>
<header><h1>Pocket</h1><p>A small web browser, all its own work.</p></header>
<main><h2>On this network</h2><div class="grid">
<a href="http://www/"><b>KajNet</b><span>The front page of the lab</span></a>
<a href="http://www/snake.html"><b>Snake</b><span>A game, in a page</span></a>
<a href="http://www/paint.html"><b>Paint</b><span>Draw something</span></a>
<a href="http://www/guide.html"><b>How to make a page</b><span>Everything Pocket knows</span></a>
<a href="http://red-02/"><b>Pixel's corner</b><span>Somebody's home page</span></a>
<a href="http://red-03/"><b>The red side</b><span>Keep out</span></a></div>
<h2>Yours</h2><p>Put a page on ${d.m.name} and anyone on the network can read it.</p><p><a class="make" href="http://pocket/make">Make a page on this computer</a></p>
<h2>Out on the real web</h2><div class="grid">
<a href="https://en.wikipedia.org/wiki/Bowling_Green,_Ohio"><b>Wikipedia</b><span>Bowling Green, Ohio</span></a>
<a href="https://news.ycombinator.com/"><b>Hacker News</b><span>Old, plain and quick</span></a>
<a href="https://text.npr.org/"><b>NPR</b><span>The news, in text only</span></a>
<a href="http://info.cern.ch/hypertext/WWW/TheProject.html"><b>The first web page</b><span>CERN, 1991</span></a></div></main>`;
const FIRST = (name) => `<!doctype html>
<title>${name}</title>
<style>
  body { font-family: sans-serif; margin: 40px; background: #eef4f1; }
  h1 { color: #0f7c7a; }
  .card { background: white; padding: 16px; border-radius: 8px; border: 1px solid #ccc; }
</style>

<h1>Hello from ${name}</h1>
<div class="card">
  <p>This page is /www/index.html on ${name}. Change it, save it, and press reload in Pocket.</p>
  <button id="b">Press me</button> <b id="n">0</b>
</div>
<p><a href="http://www/guide.html">What else can I do?</a></p>

<script>
  let n = 0;
  document.getElementById('b').onclick = () => {
    n++;
    document.getElementById('n').textContent = n;
  };
</script>
`;

export const pocket = {
    title: 'Pocket', col: '#8a4b2f', w: 860, h: 600, at: [170, 50], minW: 420, minH: 260, many: true, raw: true,
    icon(c) { c.beginPath(); c.moveTo(-11, -9); c.lineTo(11, -9); c.lineTo(11, 2); c.quadraticCurveTo(11, 12, 0, 12); c.quadraticCurveTo(-11, 12, -11, 2); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(-5, -1); c.lineTo(0, 4); c.lineTo(5, -1); c.stroke(); },
    init(w, d, arg) { Object.assign(w.s, { back: [], fwd: [], at: null, page: null, url: new Field('', 2000), focus: 'bar', all: false, source: null, n: 0 }); this._visit(w, d, arg || 'http://pocket/'); },
    close(w) { w.s.n = -1; if (w.s.page) w.s.page.close(); },

    _type(w, d) { const t = whereTo(w.s.url.v, (h) => labHost(d, h)); this._go(w, d, t.kind === 'start' ? 'http://pocket/' : t.kind === 'lab' ? 'http://' + t.at : t.at.replace('https://duckduckgo.com/?q=', 'https://lite.duckduckgo.com/lite/?q=')); },
    _go(w, d, url, o = {}) {
        if (url === 'http://pocket/make') { this._make(w, d); return; }
        const s = w.s;
        if (s.at && s.at !== url) { s.back.push([s.at, s.page ? s.page.scroll : 0]); if (s.back.length > 60) s.back.shift(); }
        s.fwd = [];
        this._visit(w, d, url, o);
    },
    _step(w, d, from, to) { const s = w.s, q = from.pop(); if (!q) return; to.push([s.at, s.page ? s.page.scroll : 0]); this._visit(w, d, q[0], { scroll: q[1] }); },
    _visit(w, d, url, { post = null, scroll = 0 } = {}) {
        const s = w.s, n = ++s.n;
        s.at = url; s.busy = true; s.all = false; s.source = null; s.t0 = d.t;
        s.url.set(url === 'http://pocket/' ? '' : url.replace(/^http:\/\//, '').replace(/^([^/]+)\/$/, '$1'));
        s.focus = url === 'http://pocket/' ? 'bar' : 'page';
        d.dirty = true;
        const h = { go: (u, o) => { if (s.n === n) this._go(w, d, u, o); } };
        const got = (page) => {
            if (s.n !== n) { page.close(); return; }
            if (s.page) s.page.close();
            s.page = page; s.busy = false; page.scroll = scroll;
            s.at = page.at.href;
            if (url !== 'http://pocket/') s.url.set(s.at.replace(/^http:\/\//, '').replace(/^([^/]+)\/$/, '$1'));
            w.title = `${page.title || s.url.v || 'Pocket'} - Pocket`;
            d.dirty = true;
        };
        if (url === 'http://pocket/') { const p = new Page({ html: START(d), at: url, scripts: false, Field, load: () => Promise.reject(new Error('no')), go: h.go, changed: () => { d.dirty = true; }, say: () => {} }); p.source = START(d); got(p); return; }
        openPage(d, url, h, post).then(got).catch((e) => { console.warn('[Pocket]', e); if (s.n === n) { s.busy = false; d.notice('Pocket', `That page could not be shown: ${e.message}`, true); d.dirty = true; } });
    },
    /** A first page of this computer's own, and the Notepad to change it in. */
    _make(w, d) {
        const m = d.m, file = '/www/index.html', edit = () => { d.open('notepad', { on: m.id, path: file }); this._go(w, d, `http://${m.name}/`); };
        const page = () => { if (m.read(file) !== null) edit(); else d.quietly(`write ${file} ${FIRST(m.name)}`, () => { d.notice('Pocket', `Your page is at ${m.name}, for everyone on the network`); edit(); }); };
        if (m.services.web.on) page(); else d.quietly('services web on', page);
    },
    step(w, d) { const p = w.s.page; if (p && !w.min) p.step(d.t); },
    cursor(w) { const p = w.s.page; return p && !w.s.source ? p.cursor : 'default'; },

    draw(w, d, x, y, ww, hh, focus) {
        const s = w.s, p = s.page, top = 42;
        d.rect(x, y, ww, top, UI.panel);
        const tool = (tx, ch, f, off) => { if (!off && d.hit(tx, y + 7, 28, 28, { click: f })) d.rect(tx, y + 7, 28, 28, UI.white, 5); d.text(ch, tx + 14, y + 21.5, { size: 17, align: 'center', col: off ? '#b5ad9c' : UI.ink }); };
        tool(x + 8, '←', () => this._step(w, d, s.back, s.fwd), !s.back.length); tool(x + 38, '→', () => this._step(w, d, s.fwd, s.back), !s.fwd.length);
        tool(x + 68, '↻', () => this._visit(w, d, s.at, { scroll: p ? p.scroll : 0 })); tool(x + 98, '⌂', () => this._go(w, d, 'http://pocket/'));
        const bx = x + 132, bw = ww - 132 - 88, bar = focus && s.focus === 'bar';
        d.field(s.url, bx, y + 7, bw, bar, { mono: true, hint: 'A computer\'s name, an address, or words to look for', click: () => { s.all = s.focus !== 'bar'; s.focus = 'bar'; s.url.c = s.url.v.length; } });
        if (bar && s.all && s.url.v) { d.c.font = `14px ${UI.mono}`; d.rect(bx + 6, y + 11, Math.min(bw - 14, d.c.measureText(s.url.v).width + 4), 20, 'rgba(15,124,122,0.28)', 2); }
        d.btn('Source', x + ww - 80, y + 7, 72, 28, () => { s.source = s.source ? null : { off: 0 }; }, { on: !!s.source });
        if (s.busy) { const k = (d.t - s.t0) % 1.6 / 1.6; d.clip(x, y + top - 3, ww, 3, () => d.rect(x + ww * (k * 1.3 - 0.3), y + top - 3, ww * 0.3, 3, UI.teal)); d.dirty = true; }
        const errs = p ? p.errors : [], foot = errs.length ? 30 : 0, py = y + top, ph = hh - top - foot;
        d.rect(x, py, ww, ph, UI.white);
        if (p) d.clip(x, py, ww, ph, () => { if (s.source) this._source(d, s, p, x, py, ww, ph); else showPage(d, p, x, py, ww, ph, focus && s.focus === 'page', () => { s.focus = 'page'; s.all = false; }); });
        else d.text('Loading...', x + 40, py + 46, { size: 18, col: UI.soft });
        const link = p && !s.source ? p.link : '';
        if (link && this.cursor(w) === 'pointer') { d.c.font = `12px ${UI.sans}`; const t = link.replace(/^http:\/\//, ''), lw = Math.min(ww * 0.7, d.c.measureText(t).width + 18); d.rect(x, py + ph - 22, lw, 22, UI.panel, 0, UI.line); d.text(t, x + 8, py + ph - 10.5, { size: 12, col: UI.soft, max: lw - 14 }); }
        if (foot) { d.rect(x, py + ph, ww, foot, '#fbe9e7'); d.text(`Script: ${errs[errs.length - 1]}${errs.length > 1 ? `  (and ${errs.length - 1} more)` : ''}`, x + 12, py + ph + 15.5, { size: 13, col: UI.bad, max: ww - 60 }); if (d.hit(x + ww - 32, py + ph, 30, foot, { click: () => { p.errors = []; } })) d.rect(x + ww - 32, py + ph + 2, 28, foot - 4, UI.white, 4); d.text('×', x + ww - 18, py + ph + 15, { align: 'center', col: UI.bad }); }
    },
    _source(d, s, p, x, y, w, h) {
        const L = p.lines_ || (p.lines_ = p.source.split('\n').slice(0, 20000)), off = d.scroll(s.source, 'off', x, y, w, h, L.length * 19 + 20);
        for (let i = Math.max(0, Math.floor((off - 20) / 19)); i < L.length && i * 19 - off < h; i++) {
            const ly = y + 18 + i * 19 - off;
            d.text(i + 1, x + 44, ly, { mono: true, size: 12, col: '#a49c8b', align: 'right' });
            d.text(L[i].slice(0, 400).replace(/\t/g, '    '), x + 56, ly, { mono: true, size: 13, col: /^\s*<\/?(script|style)/i.test(L[i]) ? '#8a4b2f' : /^\s*</.test(L[i]) ? '#1a56b0' : UI.ink });
        }
    },
    key(w, d, e) {
        const s = w.s, p = s.page, k = e.key;
        if (e.up) { if (p && s.focus === 'page') p.key(e); return; }
        if (k === 'F5' || (e.ctrl && k === 'r')) { this._visit(w, d, s.at, { scroll: p ? p.scroll : 0 }); return; }
        if (e.alt && k === 'ArrowLeft') { this._step(w, d, s.back, s.fwd); return; }
        if (e.alt && k === 'ArrowRight') { this._step(w, d, s.fwd, s.back); return; }
        if (e.ctrl && k === 'l') { s.focus = 'bar'; s.all = true; return; }
        if (e.ctrl && k === 'u') { s.source = s.source ? null : { off: 0 }; return; }
        if (s.focus === 'page' && p) { p.key(e); return; }
        if (k === 'Enter') { this._type(w, d); return; }
        if (e.ctrl && k === 'a') { s.all = true; return; }
        if (s.all && (k.length === 1 && !e.ctrl || k === 'Backspace' || k === 'Delete')) { s.url.set(''); s.all = false; if (k.length > 1) return; }
        s.all = false;
        s.url.key(e);
    },
    paste(w, d, text) { const s = w.s; if (s.focus === 'page' && s.page) { s.page.paste(text); return; } if (s.all) s.url.set(''); s.all = false; s.url.put(text.replace(/\s+/g, ' ').trim()); }
};
