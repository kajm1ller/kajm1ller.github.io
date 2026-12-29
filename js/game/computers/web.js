/**
 * js/game/computers/web.js
 *
 * The real web on a computer in the game: the other end of webBrowser.js, which runs a Chrome out of sight and sends its
 * pages as pictures. One connection for the whole game, made when a page is first asked for; each tab of the Browser
 * (browser.js) that is on the web is a `page` here: { id, url, title, busy, back, fwd, img, cursor, ask, select, choose, gone }.
 */
const KEEP = 'kajsim.web';
const HOST = /^(localhost|(\d{1,3}\.){3}\d{1,3}|([a-z0-9\u00a1-\uffff_-]+\.)+[a-z\u00a1-\uffff][a-z0-9\u00a1-\uffff-]+)(:\d+)?$/i;

/** What someone typed in the address bar: { kind: 'start' | 'lab' | 'web', at }. `isLab(host)`: is that a computer in the game? */
export function whereTo(text, isLab = () => false) {
    const s = String(text || '').trim();
    if (!s || s === 'start') return { kind: 'start', at: 'start' };
    const bare = s.replace(/^https?:\/\//i, ''), host = bare.split(/[/?#]/)[0];
    if (isLab(host)) return { kind: 'lab', at: bare };
    if (/^https?:\/\/[^\s/]/i.test(s)) return { kind: 'web', at: s };
    if (HOST.test(host)) return { kind: 'web', at: (/^(localhost|127\.)/i.test(host) ? 'http://' : 'https://') + s };
    return { kind: 'web', at: 'https://duckduckgo.com/?q=' + encodeURIComponent(s) };
}

export class Web {
    constructor({ scale = 1.5, changed = () => {}, notice = () => {} } = {}) {
        this.scale = scale; this.changed = changed; this.notice = notice;
        this.pages = new Map();
        this.downloads = [];
        this.state = 'off'; this.why = '';
        this.shown = null;
        this.slow = false;                  // nobody's sitting at it: a few pictures a second will do
        this._n = 0; this._move = null;
        this.stats = { frames: 0 };
        this.kept = { marks: null, seen: [] };
        try { Object.assign(this.kept, JSON.parse(localStorage.getItem(KEEP) || '{}')); } catch (e) { /* (nothing kept) */ }
        if (!Array.isArray(this.kept.seen)) this.kept.seen = [];
        if (!Array.isArray(this.kept.marks)) {
            this.kept.marks = [{ t: 'KajNet', u: 'www' }, { t: 'DuckDuckGo', u: 'https://duckduckgo.com/' }, { t: 'Wikipedia', u: 'https://en.wikipedia.org/' }, { t: 'YouTube', u: 'https://www.youtube.com/' },
                { t: 'OpenStreetMap', u: 'https://www.openstreetmap.org/#map=14/41.3748/-83.6513' }, { t: 'Internet Archive', u: 'https://archive.org/' }];
            if (typeof location !== 'undefined') this.kept.marks.unshift({ t: "Kaj's site", u: location.origin + '/index.html' });
        }
    }
    save() { try { localStorage.setItem(KEEP, JSON.stringify(this.kept)); } catch (e) { /* (full, or not allowed) */ } }
    marked(u) { return this.kept.marks.some((m) => m.u === u); }
    mark(t, u) { if (this.marked(u)) this.kept.marks = this.kept.marks.filter((m) => m.u !== u); else this.kept.marks.push({ t: String(t || u).slice(0, 80), u }); this.save(); }
    been(t, u) {
        if (!/^https?:/.test(u)) return;
        const S = this.kept.seen, i = S.findIndex((q) => q.u === u), q = i >= 0 ? S.splice(i, 1)[0] : { u, n: 0 };
        if (i !== 0) q.n = (q.n || 0) + 1;
        q.t = String(t || u).slice(0, 100);
        S.unshift(q);
        if (S.length > 300) S.length = 300;
        clearTimeout(this._saveT); this._saveT = setTimeout(() => this.save(), 1000);
    }
    /** Places like what's being typed. */
    like(s) {
        const k = s.trim().toLowerCase(), out = [];
        if (!k) return out;
        for (const q of [...this.kept.marks, ...this.kept.seen]) if (out.length < 6 && !out.some((o) => o.u === q.u) && (q.u.toLowerCase().includes(k) || q.t.toLowerCase().includes(k))) out.push(q);
        return out;
    }

    // ---- the connection ----------------------------------------------------------------------------------------------
    _connect() {
        if (this.ws) return;
        this.state = 'connecting'; this._queue = [];
        let ws;
        try { ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/web`); } catch (e) { this._lost(''); return; }
        ws.binaryType = 'arraybuffer';
        ws.onmessage = (e) => { if (typeof e.data === 'string') { let m; try { m = JSON.parse(e.data); } catch (x) { return; } this._msg(m); } else this._frame(e.data); };
        ws.onclose = () => { if (this.ws === ws) this._lost(this.why); };
    }
    _lost(why) {
        this.ws = null; this.shown = null;
        if (!why) why = this.state === 'ready' ? 'The game\'s server went away. Try again when it is back.'
            : /^(localhost|127\.|\[::1\])/.test(location.hostname) ? 'The game\'s server does not answer. The web needs it running (npm start), and Chrome or Edge.'
                : 'The web only works for whoever plays on the computer the game\'s server runs on, at localhost.';
        this.state = 'off'; this.why = '';
        for (const p of [...this.pages.values()]) this._gone(p, why);
        this.downloads = this.downloads.filter((q) => q.said);
        this.changed();
    }
    send(o) { if (this.state === 'ready') this.ws.send(JSON.stringify(o)); else if (this._queue) this._queue.push(o); }
    _gone(p, why) { p.gone = why; p.busy = false; if (p.img && p.img.close) p.img.close(); p.img = null; this.pages.delete(p.id); if (this.shown === p) this.shown = null; if (p.onGone) p.onGone(why); }
    _msg(m) {
        if (m.t === 'ready') { this.state = 'ready'; const q = this._queue; this._queue = null; for (const o of q) this.send(o); return; }
        if (m.t === 'fail') { this.why = m.why; return; }
        if (m.t === 'dl') {
            let q = this.downloads.find((x) => x.dl === m.dl);
            if (!q) this.downloads.push(q = { dl: m.dl });
            Object.assign(q, { name: m.name, state: m.state, got: m.got, size: m.size });
            if (m.state === 'canceled') this.downloads = this.downloads.filter((x) => x !== q);
            this.changed(); return;
        }
        if (m.t === 'saved') { this.notice('Saved', `${m.name} is in your Downloads folder`); return; }
        if (m.t === 'cleared') { this.notice('Browser', 'Cookies, logins and history are gone'); return; }
        const p = this.pages.get(m.id);
        if (m.t === 'new') { const from = this.pages.get(m.from), n = this._page(m.id, m.url); if (from && from.onNew) from.onNew(n); else this.close(n); return; }
        if (!p) return;
        if (m.t === 'tab') { if (m.url === 'about:blank' && p.url) m.url = p.url; const moved = p.url !== m.url; Object.assign(p, { url: m.url, title: m.title, busy: m.busy, back: m.back, fwd: m.fwd }); if (moved) p.select = null; if (!m.busy) this.been(p.title, p.url); }
        else if (m.t === 'gone') this._gone(p, m.why);
        else if (m.t === 'ask') p.ask = m.kind ? { kind: m.kind, text: m.text, value: m.value } : null;
        else if (m.t === 'select') p.select = { items: m.items, at: m.at, x: m.x === null ? p.mx : m.x, y: m.y === null ? p.my + 10 : m.y, w: m.w };
        else if (m.t === 'choose') p.choose = { many: m.many };
        else if (m.t === 'cursor') { p.cursor = m.c; return; }
        else if (m.t === 'copied') { if (m.s && navigator.clipboard) navigator.clipboard.writeText(m.s).catch(() => {}); return; }
        else if (m.t === 'found') p.found = m.n;
        this.changed();
    }
    async _frame(buf) {
        const p = this.pages.get(new DataView(buf).getUint32(0, true));
        if (!p) return;
        try {
            const img = await createImageBitmap(new Blob([new Uint8Array(buf, 4)], { type: 'image/jpeg' }));
            if (p.gone !== undefined) { img.close(); return; }
            if (p.img) p.img.close();
            p.img = img;
            this.stats.frames++;
            this.changed();
        } catch (e) { /* (half a picture: the next will do) */ }
        // the next one once this is dealt with, 30 a second at the most (there can be two on their way: each has its turn)
        const now = performance.now();
        this._due = Math.max(now, (this._due || 0) + (this.slow ? 250 : 33));
        setTimeout(() => this.send({ t: 'got', id: p.id }), this._due - now);
    }

    // ---- pages -------------------------------------------------------------------------------------------------------
    _page(id, url) { const p = { id, url, title: '', busy: true, back: false, fwd: false, img: null, cursor: 'default', w: 0, h: 0, zoom: 1, mx: 0, my: 0 }; this.pages.set(id, p); return p; }
    open(url, w, h) {
        const p = this._page(++this._n, url);
        this._connect();
        p.w = w; p.h = h;
        this.send({ t: 'open', id: p.id, url, w, h, scale: this.scale });
        return p;
    }
    close(p) { if (p.gone !== undefined) return; this.send({ t: 'close', id: p.id }); p.onGone = null; this._gone(p, null); }
    /** The one whose pictures are wanted (null: none). */
    show(p) { if (this.shown === p) return; this.shown = p; if (this.ws) this.send({ t: 'show', id: p ? p.id : 0 }); }
    /** The window it's in is this big; sent when it has stopped changing. */
    fit(p, w, h, now) {
        w = Math.round(w); h = Math.round(h);
        if (p.gone !== undefined || w < 200 || h < 100) return;
        if (p.w === w && p.h === h) { p.want = null; return; }
        if (!p.want || p.want.w !== w || p.want.h !== h) { p.want = { w, h, t: now }; return; }
        if (now - p.want.t < 0.15 && p.w) return;
        p.w = w; p.h = h; p.want = null;
        this.send({ t: 'size', id: p.id, w, h, scale: this.scale });
    }
    // (a mouse says where it is up to 1000 times a second: once a frame is enough)
    move(p, x, y, b, m) { p.mx = x; p.my = y; this._move = { t: 'mouse', id: p.id, k: 'm', x, y, b, m }; }
    flush() { if (this._move) { this.send(this._move); this._move = null; } }
    button(p, k, x, y, b, n, m) { p.mx = x; p.my = y; this._move = { t: 'mouse', id: p.id, k: 'm', x, y, b: k === 'u' ? b : -1, m }; this.flush(); this.send({ t: 'mouse', id: p.id, k, x, y, b, n, m }); }
    wheel(p, x, y, dx, dy, m) { this.flush(); this.send({ t: 'wheel', id: p.id, x, y, dx, dy, m }); }
    key(p, e) { this.send({ t: 'key', id: p.id, k: e.up ? 'u' : 'd', key: e.key, code: e.code, vk: e.vk, r: e.repeat, m: (e.alt ? 1 : 0) | (e.ctrl ? 2 : 0) | (e.shift ? 8 : 0) }); }
    tell(p, t, o = {}) { this.send(Object.assign({ t, id: p.id }, o)); }
    zoom(p, z) { p.zoom = Math.max(0.3, Math.min(4, z)); this.tell(p, 'zoom', { z: p.zoom }); this.changed(); }
    finish(q, keep) { this.send({ t: keep ? 'keep' : 'drop', dl: q.dl }); this.downloads = this.downloads.filter((x) => x !== q); this.changed(); }
    clear() { this._connect(); this.send({ t: 'clear', sites: this.kept.seen.map((q) => q.u) }); this.kept.seen = []; this.save(); this.changed(); }
}
