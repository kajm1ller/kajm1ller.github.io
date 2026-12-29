/**
 * js/game/computers/pocket/layout.js
 *
 * Where everything on a page goes: blocks down the page, text and small things broken into lines, floats, tables, flex and
 * grid boxes, and things put somewhere by hand. Makes a tree of boxes in page pixels:
 *   { n, st, x, y, w, h, kids: [box], lines: [text run], mark }, a text run { s, x, y (its baseline), w, top, h, st, n }
 *
 *   layOut(page, root, width) -> the root's box. `page`: styleOf(n), measure(style, text), natural(n) (a picture's or a
 *   field's own size: { w, h, ratio } or null)
 */
import { px } from './css.js';

const OUT = (st) => st.pos === 'absolute' || st.pos === 'fixed';
const SMALL = /^(inline|inline-block|inline-flex|inline-table)$/;

export function shift(b, dx, dy) {
    if (!dx && !dy) return;
    b.x += dx; b.y += dy;
    if (b.lines) for (const f of b.lines) { f.x += dx; f.y += dy; f.top += dy; }
    if (b.kids) for (const k of b.kids) shift(k, dx, dy);
}

export function layOut(page, root, width, height) { return new Layout(page, width, height).root(root); }

class Layout {
    constructor(page, vw, vh) { this.page = page; this.vw = vw; this.vh = vh; this.wide = new Map(); this.inl = new Map(); }
    root(n) {
        const abs = [], b = this.box(n, this.page.styleOf(n), 0, 0, this.vw, this.vw, { floats: [], abs }, { root: true });
        this.place(b, abs, 0, 0, this.vw, Math.max(this.vh, b.h));
        return b;
    }

    // ---- what's in an element ------------------------------------------------------------------------------------------
    /** Its children that show: [node, style] (text has its parent's). */
    kids(n, st, out = []) {
        const shut = n.tag === 'details' && n.a.open === undefined;
        for (const k of n.kids) {
            if (k.text !== undefined) { if (!shut) out.push([k, st]); continue; }
            if (shut && k.tag !== 'summary') continue;
            const s = this.page.styleOf(k);
            if (s.display === 'none') continue;
            if (s.display === 'contents') this.kids(k, s, out); else out.push([k, s]);
        }
        return out;
    }
    /** Does it go in a line of text? (A link round a whole block doesn't.) */
    small(n, st) {
        if (n.text !== undefined) return true;
        if (!SMALL.test(st.display)) return false;
        if (st.display !== 'inline') return true;
        let r = this.inl.get(n);
        if (r === undefined) { r = !this.kids(n, st).some(([k, s]) => k.text === undefined && !s.float && !OUT(s) && !this.small(k, s)); this.inl.set(n, r); }
        return r;
    }

    // ---- how wide things would like to be --------------------------------------------------------------------------------
    /** [narrowest, widest], with its margins. */
    want(n, st) {
        const c = this.wide.get(n);
        if (c) return c;
        const m = px(st.ml, 0) + px(st.mr, 0), own = this.page.natural(n), e = this.extra(st, 0);
        let r;
        if (typeof st.w === 'number') { const w = st.w + (st.box ? 0 : e); r = [w, w]; }
        else if (own) { const w = own.w + (own.whole ? 0 : e); r = [st.w || st.maxW && typeof st.maxW !== 'number' ? Math.min(w, 24) : w, w]; }
        else { r = this.inner(n, st); r = [r[0] + e, r[1] + e]; }
        if (typeof st.minW === 'number') r = r.map((q) => Math.max(q, st.minW + (st.box ? 0 : e)));
        if (typeof st.maxW === 'number') r = r.map((q) => Math.min(q, st.maxW + (st.box ? 0 : e)));
        r = [r[0] + m, Math.max(r[0], r[1]) + m];
        this.wide.set(n, r);
        return r;
    }
    inner(n, st) {
        if (st.display === 'table' || st.display === 'inline-table') { const T = this.table(n, st); return [T.min.reduce((a, b) => a + b, T.gap * (T.cols + 1)), T.max.reduce((a, b) => a + b, T.gap * (T.cols + 1))]; }
        const L = this.kids(n, st).filter(([k, s]) => k.text !== undefined || !OUT(s));
        if (/flex$/.test(st.display) && !st.dir.startsWith('column') || st.display === 'grid' && st.cols && !st.cols.some((c) => c.fill)) {
            const w = L.filter(([k]) => k.text === undefined || k.text.trim()).map(([k, s]) => (k.text !== undefined ? this.lineWant([[k, s]]) : this.want(k, s))), g = st.gapC * Math.max(0, w.length - 1);
            const add = (i) => w.reduce((a, b) => a + b[i], g);
            return st.display === 'grid' ? [Math.max(0, ...w.map((q) => q[0])), Math.max(0, ...w.map((q) => q[1])) * st.cols.length + g] : [st.wrap ? Math.max(0, ...w.map((q) => q[0])) : add(0), add(1)];
        }
        let lo = 0, hi = 0, run = [], fl = 0;
        const flush = () => { if (!run.length) return; const r = this.lineWant(run); lo = Math.max(lo, r[0]); hi = Math.max(hi, r[1] + fl); run = []; };
        for (const [k, s] of L) {
            if (s.float && k.text === undefined) { const r = this.want(k, s); lo = Math.max(lo, r[0]); fl += r[1]; hi = Math.max(hi, fl); } else if (this.small(k, s)) run.push([k, s]);
            else { flush(); fl = 0; const r = this.want(k, s); lo = Math.max(lo, r[0]); hi = Math.max(hi, r[1]); }
        }
        flush();
        return [lo, hi];
    }
    lineWant(run) {
        let lo = 0, hi = 0, line = 0, word = 0;
        for (const it of this.items(run, [])) {
            if (it.k === 'br') { hi = Math.max(hi, line); line = 0; word = 0; } else if (it.k === 'f') { const r = this.want(it.n, it.st); lo = Math.max(lo, r[0]); line += r[1]; } else if (it.k === 'a') continue;
            else {
                const r = it.k === 'b' ? this.want(it.n, it.st) : [it.w, it.w];
                line += r[1];
                if (it.k === 's' && !it.keep) word = 0; else if (it.k === 'b') { lo = Math.max(lo, r[0]); word = 0; } else { word += r[0]; lo = Math.max(lo, word); }
            }
        }
        return [lo, Math.max(hi, line) + 0.5];
    }
    /** Its padding and borders, across. */
    extra(st, cw) { return px(st.pl, cw) + px(st.pr, cw) + st.bl + st.br; }

    // ---- one box -----------------------------------------------------------------------------------------------------------
    /**
     * Lays `n` out with its border's corner at x, y. `fill`: how wide it is if nothing says; cw: what shares are of.
     * o: { w, h (forced), shrink (only as wide as it needs), hBase (what a height in % is of) }
     */
    box(n, st, x, y, fill, cw, ctx, o = {}) {
        const pl = px(st.pl, cw), pr = px(st.pr, cw), pt = px(st.pt, cw), pb = px(st.pb, cw);
        const ex = pl + pr + st.bl + st.br, ey = pt + pb + st.bt + st.bb, add = st.box ? 0 : ex, addY = st.box ? 0 : ey;
        const own = n.text === undefined ? this.page.natural(n) : null, table = st.display === 'table' || st.display === 'inline-table';
        let w = o.w !== undefined ? o.w : st.w !== null && !(st.fit) ? px(st.w, cw) + add : own ? own.w + (own.whole ? 0 : ex) : null;
        const hOf = (l) => (typeof l === 'number' ? l : l && o.hBase ? px(l, o.hBase) : null);
        let h = o.h !== undefined ? o.h : st.h !== null && hOf(st.h) !== null ? hOf(st.h) + addY : null;
        if (w === null) {
            if (o.shrink || table || st.fit) { const m = px(st.ml, 0) + px(st.mr, 0), q = this.want(n, st); w = Math.max(q[0] - m, Math.min(fill, q[1] - m)); } else w = fill;
        }
        const w0 = w;
        if (o.w === undefined) { if (st.maxW !== null) w = Math.min(w, px(st.maxW, cw) + add); if (st.minW) w = Math.max(w, px(st.minW, cw) + add); }
        w = Math.max(w, ex);
        const b = { n, st, x, y, w, h: 0, kids: [], lines: [] };
        const placed = st.pos !== 'static', abs = placed ? [] : ctx.abs;
        if (own) {
            // a picture keeps its shape unless both sides are said
            if (h === null) h = own.ratio && (st.w !== null || w !== w0 || o.w !== undefined) ? (w - ex) / own.ratio + ey : own.h + (own.whole ? 0 : ey);
            else if (own.ratio && st.w === null && o.w === undefined) b.w = w = Math.min((h - ey) * own.ratio + ex, st.maxW !== null ? px(st.maxW, cw) + add : 1e9);
        } else {
            const ix = x + st.bl + pl, iy = y + st.bt + pt, iw = w - ex, hIn = h !== null ? h - ey : null;
            const apart = o.root || o.w !== undefined || o.shrink || st.float || st.over || OUT(st) || table || st.display !== 'block' && st.display !== 'list-item' && st.display !== 'inline';
            const c = { floats: apart ? [] : ctx.floats, abs };
            let ch;
            if (table) ch = this.tableOut(b, n, st, ix, iy, iw, c);
            else if (/flex$/.test(st.display)) ch = this.flex(b, n, st, ix, iy, iw, hIn !== null ? hIn : st.minH && hOf(st.minH) !== null ? { min: Math.max(0, hOf(st.minH) + addY - ey) } : null, c);
            else if (st.display === 'grid') ch = this.grid(b, n, st, ix, iy, iw, c);
            else ch = this.flow(b, this.kids(n, st), st, ix, iy, iw, c, hIn);
            if (apart) for (const f of c.floats) ch = Math.max(ch, f.y + f.h - iy);
            if (h === null) h = ch + ey;
            if (st.display === 'list-item' && st.list !== 'none') b.mark = this.mark(n, st, ix, iy);
        }
        if (o.h === undefined) { if (st.maxH !== null && hOf(st.maxH) !== null) h = Math.min(h, hOf(st.maxH) + addY); if (st.minH && hOf(st.minH) !== null) h = Math.max(h, hOf(st.minH) + addY); }
        b.h = Math.max(h, ey);
        if (placed && !o.root) this.place(b, abs, x + st.bl, y + st.bt, w - st.bl - st.br, b.h - st.bt - st.bb);
        else if (o.root && placed) ctx.abs.push(...abs);
        if (st.pos === 'relative') shift(b, st.left !== null ? px(st.left, cw) : st.right !== null ? -px(st.right, cw) : 0, st.top !== null ? px(st.top, 0) : st.bottom !== null ? -px(st.bottom, 0) : 0);
        return b;
    }
    /** The ones put somewhere by hand, in the box they're measured from. */
    place(b, abs, x, y, w, h) {
        for (const a of abs) {
            const st = a.st, ml = px(st.ml, w), mr = px(st.mr, w), mt = px(st.mt, w), l = st.left, r = st.right;
            const both = l !== null && r !== null && st.w === null, o = { hBase: h };
            if (both && !this.page.natural(a.n)) o.w = Math.max(0, w - px(l, w) - px(r, w) - ml - mr); else o.shrink = true;
            if (st.top !== null && st.bottom !== null && st.h === null) o.h = Math.max(0, h - px(st.top, h) - px(st.bottom, h) - mt - px(st.mb, w));
            const k = this.box(a.n, st, 0, 0, w, w, { floats: [], abs: [] }, o);
            const kx = l !== null ? x + px(l, w) + (st.ml === null && r !== null ? (w - px(l, w) - px(r, w) - k.w) / 2 : ml) : r !== null ? x + w - px(r, w) - k.w - mr : a.x + ml;
            const ky = st.top !== null ? y + px(st.top, h) + mt : st.bottom !== null ? y + h - px(st.bottom, h) - k.h - px(st.mb, w) : a.y + mt;
            shift(k, kx, ky);
            b.kids.push(k);
        }
        abs.length = 0;
    }
    mark(n, st, x, y) {
        let s = null;
        if (!/^(disc|circle|square)$/.test(st.list)) {
            const L = n.up.kids.filter((k) => k.tag === 'li');
            let i = (parseInt(n.up.a.start, 10) || 1) + L.indexOf(n);
            if (n.a.value) i = parseInt(n.a.value, 10) || i;
            const low = st.list.startsWith('lower');
            if (/alpha/.test(st.list)) { s = ''; for (let q = i; q > 0; q = Math.floor((q - 1) / 26)) s = String.fromCharCode(65 + (q - 1) % 26) + s; } else if (/roman/.test(st.list)) { s = ''; let q = Math.min(i, 3999); for (const [v, t] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (q >= v) { s += t; q -= v; } } else s = String(i);
            s = (low ? s.toLowerCase() : s) + '.';
        }
        return { s, kind: st.list, x: x - 8, y: y + st.lh / 2 };
    }

    // ---- down the page -------------------------------------------------------------------------------------------------------
    /** The room for a line at `y`, between the floats: [x, w]. */
    room(ctx, x, w, y, h = 1) {
        let l = x, r = x + w;
        for (const f of ctx.floats) if (f.y < y + h && f.y + f.h > y) { if (f.side === 'l') l = Math.max(l, f.x + f.w); else r = Math.min(r, f.x); }
        return [l, Math.max(0, r - l)];
    }
    float(b, n, st, x, y, w, ctx) {
        const ml = px(st.ml, w), mr = px(st.mr, w), mt = px(st.mt, w), mb = px(st.mb, w);
        const k = this.box(n, st, 0, 0, w - ml - mr, w, { floats: [], abs: ctx.abs }, { shrink: true }), W = k.w + ml + mr, H = k.h + mt + mb;
        let at = y;
        for (const f of ctx.floats) at = Math.max(at, f.y);        // (never higher than one before it)
        if (st.clear) at = Math.max(at, this.below(ctx, st.clear, at));
        let r = this.room(ctx, x, w, at, H);
        for (let i = 0; i < 200 && r[1] < W && ctx.floats.some((f) => f.y + f.h > at); i++) { at = Math.min(...ctx.floats.filter((f) => f.y + f.h > at).map((f) => f.y + f.h)); r = this.room(ctx, x, w, at, H); }
        const fx = st.float === 'l' ? r[0] : r[0] + r[1] - W;
        shift(k, fx + ml, at + mt);
        b.kids.push(k);
        ctx.floats.push({ x: fx, y: at, w: W, h: H, side: st.float });
    }
    below(ctx, side, y) { for (const f of ctx.floats) if (side === 'both' || side[0] === f.side) y = Math.max(y, f.y + f.h); return y; }
    /** Children one under another; how tall they came to. */
    flow(b, kids, st, x, y, w, ctx, hBase = null) {
        let cy = y, gap = 0, run = [];
        const flush = () => {
            if (!run.length) return;
            const items = this.items(run, []);
            run = [];
            if (!items.some((i) => i.k !== 's' || i.keep)) return;
            const only = items.every((i) => i.k === 'a' || i.k === 'f' || (i.k === 's' && !i.keep));
            const h = this.lines(b, items, st, x, cy + gap, w, ctx);
            if (!only) { cy += gap + h; gap = 0; }
        };
        for (const [k, s] of kids) {
            if (k.text === undefined && !this.small(k, s) && !s.float && !OUT(s)) {
                flush();
                if (s.clear) { const c = this.below(ctx, s.clear, cy + gap); if (c > cy + gap) { cy = c; gap = 0; } }
                const mt = px(s.mt, w), ml = px(s.ml, w), mr = px(s.mr, w);
                const top = gap >= 0 && mt >= 0 ? Math.max(gap, mt) : gap + mt;
                // (a box that keeps to itself goes beside the floats, not under them)
                const alone = (s.over || s.display === 'table' || s.display === 'flex' || s.display === 'grid') && ctx.floats.length, r = alone ? this.room(ctx, x, w, cy + top) : [x, w];
                const c = this.box(k, s, r[0] + ml, cy + top, Math.max(0, r[1] - ml - mr), w, ctx, { hBase });
                const spare = r[1] - c.w - ml - mr;
                if (spare > 0) { if (s.ml === null && s.mr === null || (st.align === 'center' && k.a.align === undefined && st.centre)) shift(c, spare / 2, 0); else if (s.ml === null) shift(c, spare, 0); }
                b.kids.push(c);
                cy = c.y + c.h - (s.pos === 'relative' ? px(s.top, 0) : 0);
                gap = px(s.mb, w);
            } else run.push([k, s]);
        }
        flush();
        return Math.max(0, cy + Math.max(0, gap) - y);
    }

    // ---- lines -----------------------------------------------------------------------------------------------------------------
    /** What's in a run of text and small things, as words (w), spaces (s), gaps (g), boxes (b), breaks (br), floats (f), placed (a). */
    items(run, out) {
        for (const [n, st] of run) {
            if (n.text !== undefined) { this.words(n, st, out); continue; }
            if (OUT(st)) { out.push({ k: 'a', n, st }); continue; }
            if (st.float) { out.push({ k: 'f', n, st }); continue; }
            if (n.tag === 'br') { out.push({ k: 'br', st }); continue; }
            if (n.tag === 'wbr') continue;
            if (st.display !== 'inline' || this.page.natural(n)) { out.push({ k: 'b', n, st }); continue; }
            const l = px(st.ml, 0) + st.bl + px(st.pl, 0), r = px(st.mr, 0) + st.br + px(st.pr, 0);
            if (l) out.push({ k: 'g', w: l });
            this.items(this.kids(n, st), out);
            if (r) out.push({ k: 'g', w: r });
        }
        return out;
    }
    words(n, st, out) {
        let s = n.text;
        if (st.transform === 'uppercase') s = s.toUpperCase(); else if (st.transform === 'lowercase') s = s.toLowerCase(); else if (st.transform === 'capitalize') s = s.replace(/(^|\s)(\S)/g, (a, b, c) => b + c.toUpperCase());
        const at = n.up, w = (t) => this.page.measure(st, t) + st.letter * t.length;
        if (/^pre/.test(st.ws) || st.ws === 'break-spaces') {
            s.replace(/\r/g, '').split('\n').forEach((l, i) => {
                if (i) out.push({ k: 'br', st });
                if (st.ws === 'pre-line') l = l.replace(/[ \t]+/g, ' ');
                for (const t of (st.ws === 'pre' ? [l] : l.split(/( +)/))) if (t) { const q = t.replace(/\t/g, '    '); out.push({ k: q.trim() || st.ws === 'pre' ? 'w' : 's', keep: true, s: q, w: w(q), st, n: at }); }
            });
            return;
        }
        for (const t of s.split(/([ \t\r\n\f]+)/)) {
            if (!t) continue;
            if (/^[ \t\r\n\f]/.test(t)) { const l = out[out.length - 1]; if (!l || (l.k !== 's' && l.k !== 'br')) out.push({ k: 's', s: ' ', w: w(' '), st, n: at, stay: st.ws === 'nowrap' }); } else out.push({ k: 'w', s: t, w: w(t), st, n: at });
        }
    }
    /** Breaks `items` into lines; how tall they are. */
    lines(b, items, st, x, y, w, ctx) {
        const page = this.page;
        let top = y, L = [], used = 0, room = this.room(ctx, x, w, top, st.lh);
        const end = (last) => {
            while (L.length && L[L.length - 1].k === 's' && !L[L.length - 1].keep) used -= L.pop().w;
            if (!L.length) return;
            let up = 0, down = 0, words = false;
            const rise = (q) => { const z = q.st.size, v = q.st.valign; return v === 'super' || q.k === 'w' && /^\d/.test(v || '') ? z * 0.4 : v === 'sub' ? -z * 0.2 : 0; };
            for (const q of L) {
                if (q.k === 'w' || q.k === 's' || q.k === 'br') { const a = q.st.size * 0.8 + (q.st.lh - q.st.size) / 2, r = rise(q); up = Math.max(up, a + r); down = Math.max(down, q.st.lh - a - r); words = true; }
            }
            if (!words && L.some((q) => q.k === 'b')) { const a = st.size * 0.8 + (st.lh - st.size) / 2; up = Math.min(a, 12); down = 3; }
            for (const q of L) if (q.k === 'b') {
                const v = q.st.valign, H = q.H, txt = q.box.lines.length || /^(input|select|button)$/.test(q.n.tag);
                q.up = v === 'middle' ? H / 2 + st.size * 0.28 : v === 'top' || v === 'text-top' ? Math.min(H, up) : txt ? this.base(q) : H;
                up = Math.max(up, q.up); down = Math.max(down, H - q.up);
            }
            const h = up + down, spare = Math.max(0, room[1] - used), base = top + up;
            let at = room[0] + (st.align === 'center' ? spare / 2 : st.align === 'right' ? spare : 0), was = null;
            for (const q of L) {
                if (q.k === 'b') { shift(q.box, at + px(q.st.ml, 0), base - q.up + px(q.st.mt, 0)); b.kids.push(q.box); was = null; }
                else if (q.k === 'w' || q.k === 's') {
                    if (was && was.n === q.n && was.st === q.st) { was.s += q.s; was.w += q.w; } else b.lines.push(was = { s: q.s, x: at, y: base - rise(q), w: q.w, top, h, st: q.st, n: q.n });
                } else was = null;
                at += q.w || 0;
            }
            top += h; L = []; used = 0;
            if (!last) room = this.room(ctx, x, w, top, st.lh);
        };
        const now = items.slice();
        for (let i = 0; i < now.length; i++) {
            const q = now[i];
            if (q.k === 'a') { ctx.abs.push({ n: q.n, st: q.st, x: room[0] + used, y: top }); continue; }
            if (q.k === 'f') { this.float(b, q.n, q.st, x, L.length ? top + st.lh : top, w, ctx); if (!L.length) room = this.room(ctx, x, w, top, st.lh); continue; }
            if (q.k === 'br') { L.push({ ...q, w: 0 }); end(); continue; }
            if (q.k === 's' && !q.keep && !L.length) continue;
            if (q.k === 'b') { const ml = px(q.st.ml, w), mr = px(q.st.mr, w); q.box = this.box(q.n, q.st, 0, 0, Math.max(0, w - ml - mr), w, ctx, { shrink: true }); q.w = q.box.w + ml + mr; q.H = q.box.h + px(q.st.mt, w) + px(q.st.mb, w); }
            // what has to stay together with it: the words right after, with no space between
            let need = q.w;
            if (q.k !== 's') for (let j = i + 1; j < now.length && (now[j].k === 'w' || now[j].k === 'g' || (now[j].k === 's' && now[j].stay)) && need < room[1] && !(q.k === 'b' && now[j].k === 'w'); j++) need += now[j].w;
            const stay = q.keep && q.st.ws === 'pre';
            if (used + need > room[1] + 0.6 && q.k !== 's' && q.k !== 'g' && !stay && (L.some((l) => l.k !== 'g') && (L[L.length - 1].k !== 'w' || q.k === 'b') && !(q.st.ws === 'nowrap' && L.every((l) => l.st && l.st.ws === 'nowrap')) || (!L.length && room[1] < w))) {
                if (!L.length) {   // (no room beside the float even for one word: under it)
                    const f = ctx.floats.filter((z) => z.y + z.h > top && z.y <= top + 1);
                    if (f.length) { top = Math.min(...f.map((z) => z.y + z.h)); room = this.room(ctx, x, w, top, st.lh); }
                    if (room[1] < w && need > room[1]) { i--; if (!f.length) { i++; } else continue; }
                } else { end(); room = this.room(ctx, x, w, top, st.lh); i--; continue; }
            }
            // a word longer than a whole line is cut
            if (q.k === 'w' && q.w > room[1] && used < 1 && room[1] >= w - 0.5 && w > 10 && q.st.ws !== 'nowrap' && q.st.ws !== 'pre' && q.s.length > 1) {
                let lo = 1, hi = q.s.length;
                while (lo < hi) { const m = (lo + hi + 1) >> 1; if (page.measure(q.st, q.s.slice(0, m)) + q.st.letter * m <= w) lo = m; else hi = m - 1; }
                if (lo < q.s.length) {
                    const a = q.s.slice(0, lo), z = q.s.slice(lo);
                    L.push({ ...q, s: a, w: page.measure(q.st, a) + q.st.letter * a.length }); used = L[L.length - 1].w; end();
                    now[i] = { ...q, s: z, w: page.measure(q.st, z) + q.st.letter * z.length };
                    i--; continue;
                }
            }
            L.push(q); used += q.w;
        }
        end(true);
        return top - y;
    }
    /** How far down its first line of text is in a small box. */
    base(q) {
        const f = (b) => { if (b.lines && b.lines.length) return b.lines[b.lines.length - 1].y; for (let i = (b.kids || []).length - 1; i >= 0; i--) { const r = f(b.kids[i]); if (r !== null) return r; } return null; };
        const y = f(q.box);
        return px(q.st.mt, 0) + (y === null ? q.box.h * 0.5 + 5 : y - q.box.y);
    }

    // ---- flex and grid -----------------------------------------------------------------------------------------------------------
    /** Children to lay out one by one; loose text gets a box of its own. */
    parts(b, n, st, x, y, ctx) {
        const out = [];
        for (const [k, s] of this.kids(n, st)) {
            if (k.text !== undefined) {
                if (!k.text.trim()) continue;
                const el = { tag: '#text', a: {}, kids: [k], up: n }, z = Object.assign({}, st, { display: 'block', pos: 'static', float: null, w: null, h: null, minW: 0, maxW: null, minH: 0, maxH: null, mt: 0, mr: 0, mb: 0, ml: 0, pt: 0, pr: 0, pb: 0, pl: 0, bt: 0, br: 0, bb: 0, bl: 0, bg: null, grad: null, shadow: null, grow: 0, shrink: 1, basis: null, self: null, span: 1, order: 0, opacity: 1, over: false });
                out.push([el, z]);
            } else if (OUT(s)) ctx.abs.push({ n: k, st: s, x, y });
            else out.push([k, s.display === 'inline' || s.display === 'inline-block' ? Object.assign({}, s, { display: 'block' }) : s.float ? Object.assign({}, s, { float: null }) : s]);
        }
        return out.sort((a, c) => a[1].order - c[1].order);
    }
    spread(kind, spare, n, gap) {
        if (spare <= 0 || !n) return [kind === 'center' ? spare / 2 : kind === 'end' ? spare : 0, gap];
        switch (kind) { case 'center': return [spare / 2, gap]; case 'end': return [spare, gap]; case 'between': return [0, gap + (n > 1 ? spare / (n - 1) : 0)]; case 'around': return [spare / n / 2, gap + spare / n]; case 'evenly': return [spare / (n + 1), gap + spare / (n + 1)]; default: return [0, gap]; }
    }
    flex(b, n, st, x, y, w, hIn, ctx) {
        const P = this.parts(b, n, st, x, y, ctx), fixed = typeof hIn === 'number' ? hIn : null, least = hIn && hIn.min || 0;
        if (st.dir.endsWith('reverse')) P.reverse();
        const inside = { floats: [], abs: ctx.abs };
        if (st.dir.startsWith('column')) {
            const K = P.map(([k, s]) => {
                const ml = px(s.ml, w), mr = px(s.mr, w), al = s.self || st.items, wide = al === 'stretch' && s.ml !== null && s.mr !== null;
                const c = this.box(k, s, 0, 0, Math.max(0, w - ml - mr), w, inside, { shrink: !wide }), spare = w - c.w - ml - mr;
                shift(c, x + ml + (s.ml === null && s.mr === null || al === 'center' ? spare / 2 : al === 'end' || s.ml === null ? spare : 0), 0);
                return { c, s, mt: px(s.mt, w), mb: px(s.mb, w) };
            });
            const sum = K.reduce((a, k) => a + k.c.h + k.mt + k.mb, st.gapR * Math.max(0, K.length - 1)), H = fixed !== null ? fixed : Math.max(sum, least);
            const grow = K.reduce((a, k) => a + k.s.grow, 0), spare = H - sum;
            const autos = K.reduce((a, k) => a + (k.s.mt === null) + (k.s.mb === null), 0);
            let [at, gap] = this.spread(st.justify, grow || autos ? 0 : spare, K.length, st.gapR);
            at += y;
            for (const k of K) {
                if (k.s.mt === null && spare > 0) at += spare / autos;
                if (grow && spare > 0 && k.s.grow) { const more = k.c.h + spare * k.s.grow / grow, c = this.box(k.c.n, k.s, 0, 0, k.c.w, w, inside, { w: k.c.w, h: more }); shift(c, k.c.x, 0); k.c = c; }
                shift(k.c, 0, at + k.mt); b.kids.push(k.c);
                at += k.mt + k.c.h + k.mb + gap;
                if (k.s.mb === null && spare > 0) at += spare / autos;
            }
            return H;
        }
        // rows: how wide each starts, then what's over or missing shared out
        const K = P.map(([k, s]) => {
            const m = px(s.ml, w) + px(s.mr, w), e = this.extra(s, w), q = this.want(k, s), add = s.box ? 0 : e;
            const start = s.basis !== null ? Math.max(e, px(s.basis, w) + add) : s.w !== null ? px(s.w, w) + add : q[1] - m;
            const lo = s.minW ? px(s.minW, w) + add : s.over ? 0 : Math.min(q[0] - m, s.w !== null ? px(s.w, w) + add : 1e9), hi = s.maxW !== null ? px(s.maxW, w) + add : 1e9;
            return { n: k, s, m, lo, hi, w: Math.max(lo, Math.min(hi, start)) };
        });
        const rows = [[]];
        let sum = 0;
        for (const k of K) { const r = rows[rows.length - 1]; if (st.wrap && r.length && sum + k.w + k.m > w + 0.5) { rows.push([k]); sum = k.w + k.m + st.gapC; } else { r.push(k); sum += k.w + k.m + st.gapC; } }
        let cy = y;
        rows.forEach((R, ri) => {
            if (!R.length) return;
            let free = R.slice();
            for (let t = 0; t < 6 && free.length; t++) {
                const spare = w - R.reduce((a, k) => a + k.w + k.m, st.gapC * (R.length - 1));
                if (Math.abs(spare) < 0.5) break;
                const by = (k) => (spare > 0 ? k.s.grow : k.s.shrink * k.w), all = free.reduce((a, k) => a + by(k), 0);
                if (!all) break;
                const next = [];
                for (const k of free) { const to = k.w + spare * by(k) / (spare > 0 ? Math.max(1, all) : all); k.w = Math.max(k.lo, Math.min(k.hi, to)); if (k.w === to) next.push(k); }
                if (next.length === free.length) break;
                free = next;
            }
            for (const k of R) k.c = this.box(k.n, k.s, 0, 0, k.w, w, inside, { w: k.w, hBase: fixed });
            const tall = (k) => k.c.h + px(k.s.mt, w) + px(k.s.mb, w);
            let H = Math.max(...R.map(tall));
            if (rows.length === 1) H = fixed !== null ? fixed : Math.max(H, least);
            const spare = w - R.reduce((a, k) => a + k.w + k.m, st.gapC * (R.length - 1)), autos = R.reduce((a, k) => a + (k.s.ml === null) + (k.s.mr === null), 0);
            let [at, gap] = this.spread(st.justify, autos ? 0 : spare, R.length, st.gapC);
            at += x;
            for (const k of R) {
                const al = k.s.self || st.items, mt = px(k.s.mt, w);
                if (al === 'stretch' && k.s.h === null && k.c.h < tall(k) + H - tall(k) && !this.page.natural(k.n) && Math.abs(H - tall(k)) > 0.5) k.c = this.box(k.n, k.s, 0, 0, k.w, w, inside, { w: k.w, h: H - mt - px(k.s.mb, w) });
                if (k.s.ml === null && spare > 0) at += spare / autos;
                shift(k.c, at + px(k.s.ml, w), cy + mt + (k.s.mt === null && k.s.mb === null || al === 'center' ? (H - tall(k)) / 2 : al === 'end' ? H - tall(k) : 0));
                b.kids.push(k.c);
                at += k.w + k.m + gap;
                if (k.s.mr === null && spare > 0) at += spare / autos;
            }
            cy += H + (ri < rows.length - 1 ? st.gapR : 0);
        });
        return cy - y;
    }
    grid(b, n, st, x, y, w, ctx) {
        const P = this.parts(b, n, st, x, y, ctx);
        let T = st.cols || [{ fr: 1, min: 0 }];
        const fill = T.find((t) => t.fill);
        if (fill) { const one = Math.max(20, px(fill.fill[0].w !== undefined ? fill.fill[0].w : fill.fill[0].min || 100, w)); T = Array.from({ length: Math.max(1, Math.min(40, Math.floor((w + st.gapC) / (one + st.gapC)))) }, () => fill.fill[0]); }
        const N = T.length, cells = [];
        let r = 0, c = 0;
        for (const [k, s] of P) { const span = Math.min(N, s.span); if (c + span > N) { r++; c = 0; } cells.push({ k, s, r, c, span }); c += span; if (c >= N) { r++; c = 0; } }
        const wide = T.map((t, i) => (t.w !== undefined ? px(t.w, w) : t.auto ? Math.max(0, ...cells.filter((q) => q.c === i && q.span === 1).map((q) => this.want(q.k, q.s)[1])) : px(t.min, w)));
        const fr = T.reduce((a, t) => a + (t.fr || 0), 0), over = w - st.gapC * (N - 1) - wide.reduce((a, q, i) => a + (T[i].fr ? 0 : q), 0);
        if (fr) T.forEach((t, i) => { if (t.fr) wide[i] = Math.max(wide[i], over * t.fr / fr); });
        else { const au = T.filter((t) => t.auto).length; if (au) { const k = over > 0 ? over / au : 0; T.forEach((t, i) => { if (t.auto) wide[i] = Math.max(20, over > 0 ? wide[i] + k : wide[i] + over / au); }); } }
        const xs = [x]; for (let i = 0; i < N; i++) xs.push(xs[i] + wide[i] + st.gapC);
        const inside = { floats: [], abs: ctx.abs };
        let cy = y;
        for (let i = 0; i <= (cells.length ? cells[cells.length - 1].r : -1); i++) {
            const R = cells.filter((q) => q.r === i);
            for (const q of R) { const cw = xs[q.c + q.span] - xs[q.c] - st.gapC, m = px(q.s.ml, cw) + px(q.s.mr, cw), al = q.s.self || st.items; q.cw = cw; q.b = this.box(q.k, q.s, 0, 0, Math.max(0, cw - m), cw, inside, st.justify === 'center' && al === 'center' ? { shrink: true } : {}); q.H = q.b.h + px(q.s.mt, cw) + px(q.s.mb, cw); }
            const H = Math.max(0, ...R.map((q) => q.H));
            for (const q of R) {
                const al = q.s.self || st.items;
                if (al === 'stretch' && q.s.h === null && H - q.H > 0.5 && !this.page.natural(q.k)) q.b = this.box(q.k, q.s, 0, 0, q.b.w, q.cw, inside, { w: q.b.w, h: q.b.h + H - q.H });
                shift(q.b, xs[q.c] + (q.s.ml === null && q.s.mr === null || (st.justify === 'center' && al === 'center') ? (q.cw - q.b.w) / 2 : px(q.s.ml, q.cw)), cy + px(q.s.mt, q.cw) + (al === 'center' ? (H - q.H) / 2 : al === 'end' ? H - q.H : 0));
                b.kids.push(q.b);
            }
            cy += H + st.gapR;
        }
        return Math.max(0, cy - y - (cells.length ? st.gapR : 0));
    }

    // ---- tables -------------------------------------------------------------------------------------------------------------------
    /** Its cells in rows and columns, and how wide each column wants to be. */
    table(n, st) {
        if (!this.tables) this.tables = new Map();
        if (this.tables.has(n)) return this.tables.get(n);
        const rows = [], caps = [], gap = st.collapse ? 0 : n.a.cellspacing !== undefined ? Math.min(40, +n.a.cellspacing || 0) : st.spacing, taken = [];
        const row = (tr, s) => {
            const r = rows.length, R = { n: tr, st: s, cells: [] };
            rows.push(R);
            taken[r] = taken[r] || [];
            let c = 0;
            for (const [k, q] of this.kids(tr, s)) {
                if (k.text !== undefined || OUT(q)) continue;
                while (taken[r][c]) c++;
                const cs = Math.max(1, Math.min(100, +k.a.colspan || 1)), rs = Math.max(1, Math.min(200, +k.a.rowspan || 1));
                for (let i = 0; i < rs; i++) { taken[r + i] = taken[r + i] || []; for (let j = 0; j < cs; j++) taken[r + i][c + j] = true; }
                R.cells.push({ n: k, st: q.display === 'table-cell' ? q : Object.assign({}, q, { display: 'table-cell' }), c, cs, rs });
                c += cs;
            }
        };
        const into = (at, s) => { for (const [k, q] of this.kids(at, s)) { if (k.text !== undefined) continue; if (q.display === 'table-row') row(k, q); else if (q.display === 'table-caption') caps.push([k, q]); else if (q.display === 'table-row-group' || k.tag === 'form') into(k, q); } };
        into(n, st);
        const cols = Math.max(0, ...rows.map((R) => Math.max(0, ...R.cells.map((q) => q.c + q.cs)))), min = new Array(cols).fill(0), max = new Array(cols).fill(0), share = new Array(cols).fill(0);
        const all = rows.flatMap((R) => R.cells);
        for (const q of all) q.want = this.want(q.n, Object.assign(Object.create(q.st), { ml: 0, mr: 0 }));
        for (const q of all) if (q.cs === 1) { min[q.c] = Math.max(min[q.c], q.want[0]); max[q.c] = Math.max(max[q.c], q.want[1]); if (q.st.w && typeof q.st.w === 'object') share[q.c] = Math.max(share[q.c], q.st.w.p); }
        for (const q of all) if (q.cs > 1) for (const [A, i] of [[min, 0], [max, 1]]) { let s = gap * (q.cs - 1); for (let j = 0; j < q.cs; j++) s += A[q.c + j]; if (q.want[i] > s) for (let j = 0; j < q.cs; j++) A[q.c + j] += (q.want[i] - s) / q.cs; }
        const T = { rows, caps, gap, cols, min, max, share };
        this.tables.set(n, T);
        return T;
    }
    tableOut(b, n, st, x, y, w, ctx) {
        const T = this.table(n, st), { gap, cols } = T;
        let cy = y;
        for (const [k, s] of T.caps) { const c = this.box(k, s, x, cy, w, w, { floats: [], abs: ctx.abs }); b.kids.push(c); cy += c.h; }
        if (!cols) return cy - y;
        const room = w - gap * (cols + 1), lo = T.min.reduce((a, c) => a + c, 0);
        let W = T.max.map((m, i) => (T.share[i] ? Math.max(T.min[i], room * T.share[i]) : m));
        const hi = W.reduce((a, c) => a + c, 0);
        if (hi <= room) W = W.map((m) => (hi ? m + (room - hi) * m / hi : room / cols));
        else if (lo < room) { const k = (room - lo) / Math.max(1, hi - lo); W = W.map((m, i) => T.min[i] + (m - T.min[i]) * k); } else W = T.min.map((m) => m * room / Math.max(1, lo));
        const xs = [x + gap]; for (let i = 0; i < cols; i++) xs.push(xs[i] + W[i] + gap);
        cy += gap;
        const tops = [], tall = T.rows.map((R) => {
            let h = typeof R.st.h === 'number' ? R.st.h : 0;
            for (const q of R.cells) { q.w = xs[q.c + q.cs] - xs[q.c] - gap; q.b = this.box(q.n, q.st, 0, 0, q.w, q.w, { floats: [], abs: ctx.abs }, { w: q.w }); if (q.rs === 1) h = Math.max(h, q.b.h); }
            return h;
        });
        const spans = (r, k) => tall.slice(r, r + k).reduce((a, h) => a + h, gap * (Math.min(k, tall.length - r) - 1));
        T.rows.forEach((R, r) => { for (const q of R.cells) if (q.rs > 1) { const s = spans(r, q.rs); if (q.b.h > s) tall[Math.min(tall.length - 1, r + q.rs - 1)] += q.b.h - s; } });
        T.rows.forEach((R, r) => {
            tops[r] = cy;
            const rb = { n: R.n, st: R.st, x: x + gap, y: cy, w: w - gap * 2, h: tall[r], kids: [], lines: [] };
            for (const q of R.cells) {
                const h = q.rs > 1 ? spans(r, q.rs) : tall[r], v = q.st.valign || q.n.a.valign, off = v === 'top' ? 0 : v === 'bottom' ? h - q.b.h : (h - q.b.h) / 2;
                for (const k of q.b.kids) shift(k, 0, off);
                for (const f of q.b.lines) { f.y += off; f.top += off; }
                q.b.h = h;
                shift(q.b, xs[q.c], cy);
                rb.kids.push(q.b);
            }
            b.kids.push(rb);
            cy += tall[r] + gap;
        });
        return cy - y;
    }
}
