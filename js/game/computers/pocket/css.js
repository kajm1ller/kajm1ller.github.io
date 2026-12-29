/**
 * js/game/computers/pocket/css.js
 *
 * Pocket's CSS: reads style sheets, matches selectors, and works out what an element ends up looking like (`compute`).
 * Lengths come out as pixels, or { p, x }: a share of the box it's in, plus pixels. What it doesn't know it leaves out.
 */
export const BASE = `
html,body,div,p,ul,ol,dl,dt,dd,h1,h2,h3,h4,h5,h6,pre,form,fieldset,legend,section,article,aside,header,footer,nav,main,figure,figcaption,address,blockquote,hr,center,details,summary,menu,dir,search,hgroup,xmp{display:block}
head,script,style,title,meta,link,template,noscript,datalist,dialog,param,source,track,area,base,iframe,object,audio,video{display:none}
body{margin:8px} p,ul,ol,dl,pre,blockquote,figure,menu,dir{margin:1em 0} ul,ol,menu,dir{padding-left:40px} ul ul,ol ol,ul ol,ol ul{margin:0}
ul,menu,dir{list-style-type:disc} ul ul{list-style-type:circle} ol{list-style-type:decimal} li{display:list-item} dd{margin-left:40px} blockquote,figure{margin:1em 40px}
h1{font-size:2em;margin:.67em 0} h2{font-size:1.5em;margin:.83em 0} h3{font-size:1.17em;margin:1em 0} h4{margin:1.33em 0} h5{font-size:.83em;margin:1.67em 0} h6{font-size:.67em;margin:2.33em 0}
h1,h2,h3,h4,h5,h6,b,strong,th{font-weight:bold} i,em,cite,var,dfn,address{font-style:italic} u,ins{text-decoration:underline} s,del,strike{text-decoration:line-through}
code,kbd,samp,tt,pre,xmp{font-family:monospace;font-size:.88em} pre code{font-size:1em} pre,xmp{white-space:pre} small,sub,sup{font-size:.83em} big{font-size:1.2em} sub{vertical-align:sub} sup{vertical-align:super}
center table,[align=center] table{text-align:left} mark{background:#ffe94a;color:#000} center{text-align:center} hr{border-top:1px solid #9a9a9a;margin:.5em 0} a[href]{color:#1a56b0;text-decoration:underline;cursor:pointer}
table{display:table;border-spacing:2px} caption{display:table-caption;text-align:center} tr{display:table-row} td,th{display:table-cell;padding:1px;vertical-align:middle} thead,tbody,tfoot{display:table-row-group} th{text-align:center} col,colgroup{display:none}
img,canvas,svg,input,select,textarea,button{display:inline-block} fieldset{border:1px solid #aaa;padding:.4em .8em .7em;margin:0 2px} summary{cursor:pointer}
button,input[type=submit],input[type=button],input[type=reset]{background:#e6e0d3;border:1px solid #a9a290;border-radius:4px;padding:4px 12px;text-align:center;font-size:14px;color:#1d2b33;cursor:pointer;line-height:1.35} button:hover{background:#fffdf8} button:disabled{color:#a49c8b}
input,select,textarea{font-size:14px;color:#1d2b33;background:#fffdf8;border:1px solid #a9a290;border-radius:3px;line-height:1.3;cursor:text} select,input[type=checkbox],input[type=radio],input[type=range]{cursor:pointer}
`;
const INHERIT = ['color', 'size', 'weight', 'italic', 'family', 'lhv', 'align', 'transform', 'ws', 'list', 'vis', 'cursor', 'letter', 'collapse'];
const SIZES = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 };
const SIDES = ['top', 'right', 'bottom', 'left'], K = ['t', 'r', 'b', 'l'];

// ---- reading ------------------------------------------------------------------------------------------------------------
/** `s` cut at `sep` (' ': any white space), but not inside brackets or quotes. */
function cut(s, sep) {
    const out = [];
    let d = 0, q = '', from = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c;
        else if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--;
        else if (d <= 0 && (sep === ' ' ? c === ' ' || c === '\n' || c === '\t' : c === sep)) { out.push(s.slice(from, i)); from = i + 1; }
    }
    out.push(s.slice(from));
    return out.map((x) => x.trim()).filter(Boolean);
}
export function decls(text) {
    const out = [];
    for (const d of cut(text, ';')) {
        const i = d.indexOf(':');
        if (i < 1) continue;
        let k = d.slice(0, i).trim(), v = d.slice(i + 1).trim(), big = false;
        if (!k.startsWith('--')) k = k.toLowerCase();
        if (/!\s*important$/i.test(v)) { big = true; v = v.replace(/!\s*important$/i, '').trim(); }
        if (v && v.length < 4000) out.push([k, v, big]);
    }
    return out;
}
function mediaOk(q, vw) {
    return cut(q.toLowerCase(), ',').some((one) => {
        const px = (v) => { const n = parseFloat(v); return /r?em/.test(v) ? n * 16 : n; };
        let ok = !/\bprint\b|\bspeech\b/.test(one);
        for (const m of one.matchAll(/\(([^()]*)\)/g)) {
            const s = m[1].trim();
            let r;
            if ((r = /^min-width\s*:\s*(.+)$/.exec(s))) ok = ok && vw >= px(r[1]);
            else if ((r = /^max-width\s*:\s*(.+)$/.exec(s))) ok = ok && vw <= px(r[1]);
            else if ((r = /^width\s*(>=?|<=?)\s*(.+)$/.exec(s))) ok = ok && (r[1][0] === '>' ? vw >= px(r[2]) : vw <= px(r[2]));
            else if (!/^prefers-color-scheme\s*:\s*light|^hover|^pointer\s*:\s*fine|^any-hover\s*:\s*hover|^min-height/.test(s)) ok = false;
        }
        return /^\s*not\b/.test(one) ? !ok : ok;
    });
}
/** A sheet's rules, in order: { sel (compounds, last first), spec, d }. */
export function sheet(text, vw, out = [], depth = 0) {
    const s = depth ? text : text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--|-->/g, ' ');
    let i = 0;
    while (i < s.length && out.length < 12000) {
        const o = s.indexOf('{', i), semi = s.indexOf(';', i);
        if (o < 0) break;
        const head = s.slice(i, o).trim();
        if (head[0] === '@' && semi >= 0 && semi < o) { i = semi + 1; continue; }     // (@import, @charset)
        let d = 1, e = o + 1, q = '';
        for (; e < s.length && d; e++) { const c = s[e]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '{') d++; else if (c === '}') d--; }
        const body = s.slice(o + 1, d ? e : e - 1);
        i = e;
        if (head[0] === '@') {
            const at = /^@([\w-]+)\s*([\s\S]*)$/.exec(head);
            if (depth < 4 && at && ((at[1] === 'media' && mediaOk(at[2], vw)) || at[1] === 'layer')) sheet(body, vw, out, depth + 1);
            continue;
        }
        const D = decls(body);
        if (D.length) for (const one of cut(head, ',')) { const q1 = selector(one); if (q1) out.push({ sel: q1.parts, spec: q1.spec, d: D, hover: q1.hover }); }
    }
    return out;
}
const PSEUDO = /^(hover|focus|focus-within|active|checked|disabled|enabled|root|link|any-link|visited|empty|first-child|last-child|only-child|first-of-type|last-of-type|nth-child)$/;
const selCache = new Map();
/** 'div.a > b' as [{ tag, id, cls, at, ps, by }], the last first; `by` ties it to the one before it. null: not known here. */
export function selector(text) {
    const s = text.trim();
    if (selCache.has(s)) return selCache.get(s);
    const parts = [];
    let spec = 0, i = 0, by = null, cur = null, ok = true, hover = false;
    while (i < s.length && ok) {
        const r = s.slice(i);
        let m = /^\s*([>+~])\s*|^\s+/.exec(r);
        if (m) { if (cur) parts.push(cur); cur = null; by = m[1] || ' '; i += m[0].length; continue; }
        if (!cur) cur = { tag: null, id: null, cls: [], at: [], ps: [], by: parts.length ? by : null };
        if ((m = /^\*/.exec(r))) { /* any */ }
        else if ((m = /^[a-zA-Z][\w-]*/.exec(r))) { cur.tag = m[0].toLowerCase(); spec += 1; }
        else if ((m = /^#((?:[\w-]|\\.|[^\x00-\x7f])+)/.exec(r))) { cur.id = m[1].replace(/\\/g, ''); spec += 10000; }
        else if ((m = /^\.((?:[\w-]|\\.|[^\x00-\x7f])+)/.exec(r))) { cur.cls.push(m[1].replace(/\\/g, '')); spec += 100; }
        else if ((m = /^\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]/.exec(r))) { cur.at.push([m[1].toLowerCase(), m[2] || '', m[3] ?? m[4] ?? m[5] ?? '']); spec += 100; }
        else if ((m = /^:([a-z-]+)(?:\(((?:[^()]|\([^()]*\))*)\))?/.exec(r))) {
            const k = m[1];
            if (k === 'not' || k === 'is' || k === 'where') {
                const L = cut(m[2] || '', ',').map(selector);
                if (!L.length || L.some((q) => !q)) ok = false;
                else { cur.ps.push([k, L]); if (k !== 'where') spec += Math.max(...L.map((q) => q.spec)); }
            } else if (PSEUDO.test(k)) { cur.ps.push([k, k === 'nth-child' ? nth(m[2]) : null]); spec += 100; if (/hover|focus|active/.test(k)) hover = true; } else ok = false;
        } else ok = false;
        if (ok) i += m[0].length;
    }
    if (cur) parts.push(cur);
    const out = ok && parts.length ? { parts: parts.reverse(), spec, hover } : null;
    if (selCache.size > 20000) selCache.clear();
    selCache.set(s, out);
    return out;
}
function nth(s = '') {
    const t = s.replace(/\s/g, '');
    if (t === 'odd') return [2, 1];
    if (t === 'even') return [2, 0];
    const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(t);
    return m ? [m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : +m[1], +(m[2] || 0)] : [0, +t || -1];
}

// ---- matching -----------------------------------------------------------------------------------------------------------
const sibs = (n) => (n.up ? n.up.kids.filter((k) => k.tag) : [n]);
/** An element's classes, split once for as long as they stay the same. */
const classes = (n) => { const v = n.a.class; if (!v) return NONE; if (n.clsOf !== v) { n.clsOf = v; n.clsIs = [...new Set(v.split(/\s+/))].filter(Boolean); } return n.clsIs; };
const NONE = [];
const hasClass = (n, c) => classes(n).includes(c);
function one(n, q, S) {
    if (q.tag && q.tag !== n.tag) return false;
    if (q.id && n.a.id !== q.id) return false;
    for (const c of q.cls) if (!hasClass(n, c)) return false;
    for (const [k, op, v] of q.at) {
        const a = n.a[k];
        if (a === undefined) return false;
        if (op === '=' ? a !== v : op === '^=' ? !a.startsWith(v) : op === '$=' ? !a.endsWith(v) : op === '*=' ? !a.includes(v) : op === '~=' ? !a.split(/\s+/).includes(v) : op === '|=' ? a !== v && !a.startsWith(v + '-') : false) return false;
    }
    for (const [k, v] of q.ps) if (!state(n, k, v, S)) return false;
    return true;
}
function state(n, k, v, S) {
    switch (k) {
        case 'not': return !v.some((s) => matches(n, s.parts, S));
        case 'is': case 'where': return v.some((s) => matches(n, s.parts, S));
        case 'hover': return !!S.hover && S.hover.has(n);
        case 'active': return !!S.down && !!S.hover && S.hover.has(n);
        case 'focus': return S.focus === n;
        case 'focus-within': for (let f = S.focus; f; f = f.up) if (f === n) return true; return false;
        case 'checked': return !!n.on;
        case 'disabled': return n.a.disabled !== undefined;
        case 'enabled': return n.a.disabled === undefined;
        case 'root': return n.tag === 'html';
        case 'link': case 'any-link': return n.tag === 'a' && n.a.href !== undefined;
        case 'visited': return false;
        case 'empty': return !n.kids.length;
        case 'first-of-type': case 'last-of-type': { const L = sibs(n).filter((x) => x.tag === n.tag); return L[k[0] === 'f' ? 0 : L.length - 1] === n; }
        default: {
            const L = sibs(n), i = L.indexOf(n) + 1;
            if (k === 'first-child') return i === 1;
            if (k === 'last-child') return i === L.length;
            if (k === 'only-child') return L.length === 1;
            return v[0] ? (i - v[1]) % v[0] === 0 && (i - v[1]) / v[0] >= 0 : i === v[1];
        }
    }
}
/** Does `n` match? `S`: { hover (a Set), focus, down }. */
export function matches(n, parts, S = {}, i = 0) {
    if (!n || !n.tag || n.tag === '#document' || !one(n, parts[i], S)) return false;
    if (i === parts.length - 1) return true;
    const by = parts[i].by;
    if (by === '>') return matches(n.up, parts, S, i + 1);
    if (by === '+' || by === '~') {
        const L = sibs(n);
        for (let j = L.indexOf(n) - 1; j >= 0; j--) { if (matches(L[j], parts, S, i + 1)) return true; if (by === '+') return false; }
        return false;
    }
    for (let u = n.up; u; u = u.up) if (matches(u, parts, S, i + 1)) return true;
    return false;
}
/** Rules kept by what they could be about, so each element is only tried against a few. */
export class Rules {
    constructor() { this.by = new Map(); this.n = 0; this.hover = false; }
    add(rules, own = 1) {
        for (const r of rules) {
            const q = r.sel[0], k = q.id ? '#' + q.id : q.cls.length ? '.' + q.cls[0] : q.tag || '*';
            if (!this.by.has(k)) this.by.set(k, []);
            this.by.get(k).push({ sel: r.sel, spec: r.spec, d: r.d, n: this.n++, own });
            if (r.hover) this.hover = true;
        }
    }
    for(n, S) {
        const out = [], look = (k) => { const L = this.by.get(k); if (L) for (const r of L) if (matches(n, r.sel, S)) out.push(r); };
        look('*'); look(n.tag);
        if (n.a.id) look('#' + n.a.id);
        for (const c of classes(n)) look('.' + c);
        return out.sort((a, b) => a.own - b.own || a.spec - b.spec || a.n - b.n);
    }
}

// ---- values -------------------------------------------------------------------------------------------------------------
/** A length: pixels, { p, x }, null ('auto', 'none') or undefined if it isn't one. C: { fs, rem, vw, vh }. */
export function len(v, C) {
    v = v.trim().toLowerCase();
    if (v === '0') return 0;
    if (v === 'auto' || v === 'none' || v === 'normal') return null;
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/.exec(v);
    if (m) {
        const n = +m[1];
        switch (m[2]) {
            case 'px': return n;
            case 'em': return n * C.fs;
            case 'rem': return n * C.rem;
            case '%': return { p: n / 100, x: 0 };
            case 'vw': case 'dvw': return n * C.vw / 100;
            case 'vh': case 'dvh': case 'svh': return n * C.vh / 100;
            case 'vmin': return n * Math.min(C.vw, C.vh) / 100;
            case 'vmax': return n * Math.max(C.vw, C.vh) / 100;
            case 'pt': return n * 4 / 3;
            case 'pc': return n * 16;
            case 'in': return n * 96;
            case 'cm': return n * 37.8;
            case 'mm': return n * 3.78;
            case 'ch': case 'ex': return n * C.fs * 0.52;
            default: return undefined;
        }
    }
    const f = /^(calc|min|max|clamp)\(([\s\S]*)\)$/.exec(v);
    if (!f) return undefined;
    if (f[1] === 'calc') return sum(f[2], C);
    const L = cut(f[2], ',').map((s) => sum(s, C));
    if (!L.length || L.some((q) => q === undefined || q === null) || (f[1] === 'clamp' && L.length < 3)) return undefined;
    const size = (q) => (typeof q === 'number' ? q : q.p * C.vw + q.x), pick = (a, b, hi) => ((size(a) > size(b)) === hi ? a : b);
    return f[1] === 'clamp' ? pick(L[0], pick(L[1], L[2], false), true) : L.reduce((a, b) => pick(a, b, f[1] === 'max'));
}
/** What's in a calc(): shares and pixels added up. */
function sum(s, C) {
    const t = s.match(/(?:calc|min|max|clamp)?\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|(?:\d+\.?\d*|\.\d+)[a-z%]*|[-+*/]/gi) || [];
    let i = 0;
    const atom = () => {
        const x = t[i++];
        if (x === undefined) return undefined;
        if (x === '-' || x === '+') { const v = atom(); return v && { n: v.n, p: x === '-' ? -v.p : v.p, x: x === '-' ? -v.x : v.x }; }
        if (x[0] === '(') { const l = sum(x.slice(1, -1), C); return l === undefined ? undefined : typeof l === 'number' ? { n: false, p: 0, x: l } : { n: false, ...l }; }
        if (/^[\d.]+$/.test(x)) return { n: true, p: 0, x: +x };
        const l = len(x, C);
        return l === undefined || l === null ? undefined : typeof l === 'number' ? { n: false, p: 0, x: l } : { n: false, ...l };
    };
    const times = () => {
        let a = atom();
        while (a && (t[i] === '*' || t[i] === '/')) {
            const op = t[i++], b = atom();
            if (!b) return undefined;
            if (op === '/') { if (!b.n || !b.x) return undefined; a = { n: a.n, p: a.p / b.x, x: a.x / b.x }; } else { const [k, w] = b.n ? [b, a] : [a, b]; if (!k.n) return undefined; a = { n: w.n, p: w.p * k.x, x: w.x * k.x }; }
        }
        return a;
    };
    let a = times();
    while (a && i < t.length) { const op = t[i++], b = times(); if (!b || (op !== '+' && op !== '-')) return undefined; const k = op === '-' ? -1 : 1; a = { n: a.n && b.n, p: a.p + k * b.p, x: a.x + k * b.x }; }
    return a ? (a.p ? { p: a.p, x: a.x } : a.x) : undefined;
}
export const px = (l, base) => (typeof l === 'number' ? l : l ? l.p * base + l.x : 0);

const COL = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([\d\s.,%/a-z+-]*\)|[a-z]{3,22})$/i;
const NOTCOL = /^(none|inherit|initial|unset|auto|solid|dashed|dotted|double|groove|ridge|inset|outset|thin|medium|thick|repeat|cover|contain|center|left|right|top|bottom|fixed|scroll|local|hidden|revert)$/i;
function colour(v, now) {
    v = v.trim();
    const m = /^light-dark\(((?:[^(),]|\([^()]*\))+),/i.exec(v);
    if (m) v = m[1].trim();
    if (/^currentcolor$/i.test(v)) return now;
    return COL.test(v) && !NOTCOL.test(v) ? v : undefined;
}
function gradient(v, now) {
    const m = /^(?:repeating-)?linear-gradient\(([\s\S]*)\)$/i.exec(v.trim());
    if (!m) return null;
    const L = cut(m[1], ',');
    let a = 180;
    if (/deg$/.test(L[0])) a = parseFloat(L.shift());
    else if (/^to /.test(L[0])) { const t = L.shift(), r = /right/.test(t), l = /left/.test(t); a = /top/.test(t) ? (r ? 45 : l ? 315 : 0) : /bottom/.test(t) ? (r ? 135 : l ? 225 : 180) : r ? 90 : 270; }
    const st = L.map((s) => { const p = /\s+([\d.]+)%(?:\s+[\d.]+%)?$/.exec(s); return [colour(p ? s.slice(0, p.index) : s, now), p ? +p[1] / 100 : null]; }).filter((s) => s[0]);
    return st.length > 1 ? { a, st: st.map((s, i) => [s[0], Math.min(1, s[1] === null ? i / (st.length - 1) : s[1])]) } : null;
}
function vars(v, V, d = 0) {
    if (d > 8 || v.length > 4000 || !v.includes('var(')) return v;
    return vars(v.replace(/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*))?\)/g, (a, k, f) => (V[k] !== undefined ? V[k] : f !== undefined ? f : ' \u0001')), V, d + 1);
}

const START = () => ({
    display: 'inline', pos: 'static', float: null, clear: null, w: null, h: null, minW: 0, maxW: null, minH: 0, maxH: null, fit: false, mt: 0, mr: 0, mb: 0, ml: 0, pt: 0, pr: 0, pb: 0, pl: 0,
    bt: 0, br: 0, bb: 0, bl: 0, btc: null, brc: null, bbc: null, blc: null, styled: false, radius: 0, bg: null, grad: null, deco: null, opacity: 1, over: false, box: false, valign: null,
    dir: 'row', wrap: false, grow: 0, shrink: 1, basis: null, gapR: 0, gapC: 0, justify: 'start', items: 'stretch', self: null, cols: null, span: 1, order: 0, z: 0, mask: false, top: null, right: null, bottom: null, left: null, spacing: 2, shadow: null
});
export const ROOT = Object.assign(START(), { color: '#111', size: 16, weight: 400, italic: false, family: 'sans', lhv: 'n1.35', align: 'left', transform: null, ws: 'normal', list: 'disc', vis: true, cursor: 'default', letter: 0, collapse: false, vars: Object.create(null), pdeco: null, lh: 21.6 });

/** What an element looks like: P is its parent's style, `rules` those that match it, `inline` its style="", E { vw, vh, rem }. */
export function compute(P, rules, inline, E) {
    const s = START(), L = [];
    for (const k of INHERIT) s[k] = P[k];
    s.vars = P.vars;
    s.pdeco = P.deco && P.deco !== 'none' ? P.deco : P.pdeco;
    for (const big of [false, true]) { for (const r of rules) for (const d of r.d) if (d[2] === big) L.push(d); if (inline) for (const d of inline) if (d[2] === big) L.push(d); }
    for (const [k, v] of L) if (k.startsWith('--')) { if (s.vars === P.vars) s.vars = Object.create(P.vars); s.vars[k] = vars(v, s.vars); }
    const C = { fs: P.size, rem: E.rem, vw: E.vw, vh: E.vh }, rest = [];
    for (let [k, v] of L) {
        if (k.startsWith('--')) continue;
        if (v.includes('var(')) { v = vars(v, s.vars).trim(); if (v.includes('\u0001')) continue; }
        // (the text's size and colour first: other things are measured in them)
        if (k === 'font-size') fontSize(s, v, C, P);
        else if (k === 'font') font(s, v, C, P);
        else if (k === 'color') { const c = v === 'inherit' ? P.color : colour(v, P.color); if (c) s.color = c; } else rest.push([k, v]);
    }
    C.fs = s.size;
    for (const [k, v] of rest) set(s, k, v, C, P);
    const away = s.pos === 'absolute' || s.pos === 'fixed';
    if (away) s.float = null;
    if ((s.float || away) && (/^inline/.test(s.display) || s.display === 'contents')) s.display = s.display === 'inline-flex' ? 'flex' : 'block';
    if (s.mask) { s.bg = null; s.grad = null; }        // (a colour cut out in a shape it can't cut: better nothing than a block)
    s.lh = typeof s.lhv === 'number' ? s.lhv : +s.lhv.slice(1) * s.size;
    return s;
}
function fontSize(s, v, C, P) {
    v = v.toLowerCase();
    const l = SIZES[v] || (v === 'smaller' ? P.size / 1.2 : v === 'larger' ? P.size * 1.2 : v === 'inherit' ? P.size : len(v, C));
    if (l !== undefined && l !== null) s.size = Math.max(1, Math.min(300, px(l, P.size)));
}
function family(s, v) {
    v = v.toLowerCase();
    if (/mono|courier|consolas|menlo/.test(v)) s.family = 'mono';
    else if (/cursive|comic|fantasy/.test(v)) s.family = 'fun';
    else if (/sans|arial|helvetica|verdana|segoe|system|roboto|tahoma/.test(v)) s.family = 'sans';
    else if (/serif|times|georgia|garamond|palatino/.test(v)) s.family = 'serif';
}
function weight(s, v, P) { s.weight = v === 'bold' || v === 'bolder' ? 700 : v === 'normal' ? 400 : v === 'lighter' ? 300 : v === 'inherit' ? P.weight : parseInt(v, 10) || s.weight; }
function font(s, v, C, P) {
    const m = /^(.*?)((?:\d|\.\d|xx?-|small|medium|large)[^\s/]*)(?:\s*\/\s*([^\s]+))?\s+(.+)$/i.exec(v.replace(/^(.*?)\b([1-9]00)\b/, (a, x, w) => `${x}w${w}`));
    if (!m) return;
    s.italic = /italic|oblique/i.test(m[1]);
    const w = /bold|[1-9]00/i.exec(m[1]);
    s.weight = 400;
    if (w) weight(s, w[0].toLowerCase(), P);
    fontSize(s, m[2], C, P);
    if (m[3]) lineHeight(s, m[3], { ...C, fs: s.size });
    family(s, m[4]);
}
function lineHeight(s, v, C) {
    if (v === 'normal') s.lhv = 'n1.35';
    else if (/^[\d.]+$/.test(v)) s.lhv = 'n' + Math.min(10, +v || 0);
    else { const l = len(v, C); if (l !== undefined && l !== null) s.lhv = Math.max(0, Math.min(1000, px(l, s.size))); }
}
const four = (v) => { const a = cut(v, ' '); return [a[0], a[1] || a[0], a[2] || a[0], a[3] || a[1] || a[0]].map((x) => x || ''); };
const ALIGN = { 'flex-start': 'start', start: 'start', left: 'start', normal: 'stretch', 'flex-end': 'end', end: 'end', right: 'end', center: 'center', 'space-between': 'between', 'space-around': 'around', 'space-evenly': 'evenly', stretch: 'stretch', baseline: 'start' };
function edge(s, k, v, C) {
    let w = 3, c = s.color;
    for (const t of cut(v, ' ')) {
        const l = t === 'thin' ? 1 : t === 'medium' ? 3 : t === 'thick' ? 5 : /^[\d.]/.test(t) ? len(t, C) : undefined;
        if (typeof l === 'number') w = l; else { const q = colour(t, s.color); if (q) c = q; }
    }
    s['b' + k] = /solid|dashed|dotted|double|groove|ridge|inset|outset/.test(v) ? Math.min(100, w) : 0;
    s[`b${k}c`] = c;
}
const SAME = { 'text-decoration': 'deco', 'background-color': 'bg', background: 'bg', display: 'display', width: 'w', height: 'h', 'box-sizing': 'box' };
const DISPLAY = /^(none|block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|inline-table|table-row|table-cell|table-row-group|table-header-group|table-footer-group|table-caption|list-item|contents|flow-root)$/;
function set(s, k, v, C, P) {
    const low = v.toLowerCase();
    if (low === 'inherit') { if (SAME[k]) s[SAME[k]] = P[SAME[k]]; return; }
    if (low === 'initial' || low === 'unset' || low === 'revert') return;
    const L = (key, lo = -1e6) => { const l = len(v, C); if (l !== undefined) s[key] = typeof l === 'number' ? Math.max(lo, Math.min(1e6, l)) : l; };
    const one4 = (put) => four(v).forEach((q, i) => put(q, K[i], i));
    switch (k) {
        case 'display':
            if (!DISPLAY.test(low)) break;
            s.display = low === 'inline-grid' ? 'grid' : low === 'flow-root' ? 'block' : /-group$/.test(low) ? 'table-row-group' : low;
            if (low === 'flow-root') s.over = true;
            break;
        case 'position': s.pos = low === 'sticky' ? 'relative' : /^(static|relative|absolute|fixed)$/.test(low) ? low : s.pos; break;
        case 'float': s.float = low === 'left' || low === 'inline-start' ? 'l' : low === 'right' || low === 'inline-end' ? 'r' : null; break;
        case 'clear': s.clear = low === 'none' ? null : low; break;
        case 'width': case 'inline-size': if (/^(max-content|fit-content|min-content)/.test(low)) s.fit = true; else L('w', 0); break;
        case 'height': case 'block-size': L('h', 0); break;
        case 'min-width': L('minW', 0); break;
        case 'max-width': case 'max-inline-size': L('maxW', 0); break;
        case 'min-height': L('minH', 0); break;
        case 'max-height': L('maxH', 0); break;
        case 'margin': case 'padding': one4((q, e) => { const l = len(q, C); if (l !== undefined) s[k[0] + e] = l === null && k[0] === 'p' ? 0 : l; }); break;
        case 'margin-inline': case 'margin-block': case 'padding-inline': case 'padding-block': {
            const a = cut(v, ' ').map((q) => len(q, C)), side = /inline/.test(k) ? 'lr' : 'tb';
            if (a[0] !== undefined) { s[k[0] + side[0]] = a[0]; s[k[0] + side[1]] = a[1] === undefined ? a[0] : a[1]; }
            break;
        }
        case 'margin-top': case 'margin-right': case 'margin-bottom': case 'margin-left': L('m' + K[SIDES.indexOf(k.slice(7))]); break;
        case 'margin-inline-start': L('ml'); break;
        case 'margin-inline-end': L('mr'); break;
        case 'margin-block-start': L('mt'); break;
        case 'margin-block-end': L('mb'); break;
        case 'padding-top': case 'padding-right': case 'padding-bottom': case 'padding-left': L('p' + K[SIDES.indexOf(k.slice(8))], 0); break;
        case 'padding-inline-start': L('pl', 0); break;
        case 'inset': one4((q, e, i) => { const l = len(q, C); if (l !== undefined) s[SIDES[i]] = l; }); break;
        case 'top': case 'right': case 'bottom': case 'left': L(k); break;
        case 'border': for (const e of K) edge(s, e, low, C); break;
        case 'border-top': case 'border-right': case 'border-bottom': case 'border-left': edge(s, k[7], low, C); break;
        case 'border-width': one4((q, e) => { const l = len(q, C); if (typeof l === 'number' && (s['b' + e] || s.styled)) s['b' + e] = l; }); break;
        case 'border-style': s.styled = !/none|hidden/.test(low); one4((q, e) => { if (/none|hidden/.test(q)) s['b' + e] = 0; else if (!s['b' + e]) { s['b' + e] = 1; s[`b${e}c`] = s[`b${e}c`] || s.color; } }); break;
        case 'border-color': one4((q, e) => { const c = colour(q, s.color); if (c) s[`b${e}c`] = c; }); break;
        case 'border-top-color': case 'border-right-color': case 'border-bottom-color': case 'border-left-color': { const c = colour(v, s.color); if (c) s[`b${k[7]}c`] = c; break; }
        case 'border-top-width': case 'border-right-width': case 'border-bottom-width': case 'border-left-width': { const l = len(v, C); if (l === 0 || s['b' + k[7]]) s['b' + k[7]] = px(l, 0); break; }
        case 'border-radius': { const l = len(cut(v.split('/')[0], ' ')[0] || '', C); if (l !== undefined && l !== null) s.radius = l; break; }
        case 'border-collapse': s.collapse = low === 'collapse'; break;
        case 'border-spacing': { const l = len(cut(v, ' ')[0] || '', C); if (typeof l === 'number') s.spacing = l; break; }
        case 'background': case 'background-color': case 'background-image': {
            const g = gradient(v, s.color);
            if (g) { s.grad = g; break; }
            if (k === 'background-image') { if (low === 'none') s.grad = null; break; }
            const c = cut(v, ' ').map((q) => colour(q, s.color)).find(Boolean);
            if (c || k === 'background') s.bg = !c || c === 'transparent' ? null : c;
            if (k === 'background') s.grad = null;
            break;
        }
        case 'font-weight': weight(s, low, P); break;
        case 'font-style': s.italic = /italic|oblique/.test(low); break;
        case 'font-family': family(s, v); break;
        case 'line-height': lineHeight(s, low, C); break;
        case 'letter-spacing': { const l = len(v, C); s.letter = typeof l === 'number' ? Math.max(-20, Math.min(100, l)) : 0; break; }
        case 'text-align': s.align = /center/.test(low) ? 'center' : /right|end/.test(low) ? 'right' : 'left'; break;
        case 'text-decoration': case 'text-decoration-line': s.deco = /underline/.test(low) ? 'u' : /line-through/.test(low) ? 's' : /none/.test(low) ? 'none' : s.deco; break;
        case 'text-transform': s.transform = low === 'none' ? null : low; break;
        case 'white-space': if (/^(nowrap|pre|pre-wrap|pre-line|normal|break-spaces)$/.test(low)) s.ws = low; break;
        case 'list-style': case 'list-style-type': { const m = /none|disc|circle|square|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman/.exec(low); if (m) s.list = m[0]; break; }
        case 'vertical-align': s.valign = low; break;
        case 'visibility': s.vis = low === 'visible'; break;
        case 'opacity': { const o = parseFloat(v); if (o >= 0) s.opacity = Math.min(1, /%$/.test(v) ? o / 100 : o); break; }
        case 'overflow': case 'overflow-x': case 'overflow-y': if (/hidden|clip|auto|scroll/.test(low)) s.over = /hidden|clip/.test(low) ? 'cut' : s.over || true; break;
        case 'box-sizing': s.box = low === 'border-box'; break;
        case 'mask': case 'mask-image': case '-webkit-mask-image': case '-webkit-mask': s.mask = low !== 'none'; break;
        case 'cursor': s.cursor = low; break;
        case 'z-index': s.z = parseInt(v, 10) || 0; break;
        case 'order': s.order = parseInt(v, 10) || 0; break;
        case 'flex-direction': s.dir = low; break;
        case 'flex-wrap': s.wrap = /^wrap/.test(low); break;
        case 'flex-flow': s.dir = (/(row|column)(-reverse)?/.exec(low) || ['row'])[0]; s.wrap = /(^|\s)wrap/.test(low); break;
        case 'flex-grow': s.grow = Math.max(0, +v || 0); break;
        case 'flex-shrink': s.shrink = Math.max(0, +v || 0); break;
        case 'flex-basis': { const l = len(v, C); if (l !== undefined) s.basis = l; break; }
        case 'flex': {
            if (low === 'none') { s.grow = s.shrink = 0; s.basis = null; break; }
            if (low === 'auto') { s.grow = s.shrink = 1; s.basis = null; break; }
            let n = 0;
            s.basis = 0; s.shrink = 1;
            for (const q of cut(v, ' ')) { if (/^[\d.]+$/.test(q) && n < 2) { if (n++) s.shrink = +q; else s.grow = +q; } else { const l = len(q, C); if (l !== undefined) s.basis = l; if (!n) s.grow = 1; } }
            break;
        }
        case 'gap': case 'grid-gap': { const a = cut(v, ' ').map((q) => px(len(q, C) || 0, C.vw)); s.gapR = a[0] || 0; s.gapC = a[1] === undefined ? s.gapR : a[1]; break; }
        case 'row-gap': s.gapR = px(len(v, C) || 0, C.vw); break;
        case 'column-gap': s.gapC = px(len(v, C) || 0, C.vw); break;
        case 'justify-content': s.justify = ALIGN[low] || 'start'; break;
        case 'align-items': s.items = ALIGN[low] || 'stretch'; break;
        case 'align-self': s.self = ALIGN[low] || null; break;
        case 'grid-template-columns': s.cols = tracks(v, C) || s.cols; break;
        case 'grid-column': { const m = /span\s+(\d+)/.exec(low), q = /^(\d+)\s*\/\s*(-?\d+)$/.exec(low); s.span = m ? +m[1] : q ? (+q[2] === -1 ? 99 : Math.max(1, +q[2] - +q[1])) : 1; break; }
        case 'box-shadow': {
            const c = cut(cut(v, ',')[0] || '', ' '), n = c.map((q) => len(q, C)).filter((q) => typeof q === 'number'), col = c.map((q) => colour(q, s.color)).find(Boolean);
            s.shadow = low !== 'none' && !/inset/.test(low) && n.length > 1 ? { x: n[0], y: n[1], b: Math.min(60, n[2] || 0), c: col || 'rgba(0,0,0,0.3)' } : null;
            break;
        }
        default: break;
    }
}
/** Grid columns: [{ w } | { fr, min } | { auto } | { fill: [...] }] */
function tracks(v, C) {
    const out = [];
    for (const t of cut(v.replace(/\[[^\]]*\]/g, ' '), ' ')) {
        const r = /^repeat\(\s*(\d+|auto-fill|auto-fit)\s*,([\s\S]*)\)$/i.exec(t);
        if (r) {
            const q = tracks(r[2], C);
            if (!q) return null;
            if (/^\d/.test(r[1])) for (let i = 0; i < Math.min(40, +r[1]); i++) out.push(...q); else out.push({ fill: q });
            continue;
        }
        const m = /^minmax\(((?:[^(),]|\([^()]*\))+),((?:[^()]|\([^()]*\))+)\)$/i.exec(t), f = /^([\d.]+)fr$/i.exec(m ? m[2].trim() : t), l = len(m ? m[1] : t, C);
        out.push(f ? { fr: +f[1], min: m && l ? l : 0 } : m ? { w: len(m[2], C) || l || 0 } : l ? { w: l } : { auto: true });
    }
    return out.length ? out : null;
}
