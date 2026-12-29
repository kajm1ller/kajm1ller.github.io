/**
 * js/game/computers/pocket/html.js
 *
 * Pocket's HTML reader: text into a tree of plain nodes, forgiving of everything (unclosed tags, stray ones, no <html> at
 * all) as browsers are. Elements: { tag, a (attributes), kids, up }; text: { text, up }.
 */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'xmp', 'template']);
const BLOCK = new Set('address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul'.split(' '));
// opening one of these closes an open one of those, if nothing in the second list is in between
const CLOSES = {
    li: [['li'], ['ul', 'ol', 'menu']], dt: [['dt', 'dd'], ['dl']], dd: [['dt', 'dd'], ['dl']], option: [['option'], ['select']], optgroup: [['option', 'optgroup'], ['select']],
    tr: [['tr', 'td', 'th'], ['table']], td: [['td', 'th'], ['tr', 'table']], th: [['td', 'th'], ['tr', 'table']],
    tbody: [['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'], ['table']], tfoot: [['thead', 'tbody', 'tr', 'td', 'th'], ['table']], thead: [['tbody', 'tr', 'td', 'th'], ['table']]
};
const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', laquo: '«', raquo: '»',
    times: '×', divide: '÷', deg: '°', plusmn: '±', larr: '←', rarr: '→', uarr: '↑', darr: '↓', hearts: '♥', spades: '♠', clubs: '♣', diams: '♦', check: '✓', star: '☆', starf: '★', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶',
    frac12: '½', frac14: '¼', frac34: '¾', eacute: 'é', egrave: 'è', agrave: 'à', aacute: 'á', ouml: 'ö', uuml: 'ü', auml: 'ä', ccedil: 'ç', ntilde: 'ñ', szlig: 'ß', aring: 'å', oslash: 'ø', aelig: 'æ', shy: '', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '',
    infin: '∞', ne: '≠', le: '≤', ge: '≥', minus: '−', prime: '′', pi: 'π'
};
const MAX_NODES = 30000, MAX_DEEP = 180;

export const unescape = (s) => (s.includes('&') ? s.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);?/gi, (all, k) => {
    if (k[0] === '#') { const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ''; }
    return Object.prototype.hasOwnProperty.call(NAMED, k) ? NAMED[k] : all;
}) : s);
export const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const el = (tag, a = {}) => ({ tag, a: Object.assign(Object.create(null), a), kids: [], up: null });
export const take = (n) => { if (!n.up) return; const i = n.up.kids.indexOf(n); if (i >= 0) n.up.kids.splice(i, 1); n.up = null; };
export function put(up, n, before = null) {
    take(n);
    n.up = up;
    const i = before ? up.kids.indexOf(before) : -1;
    if (i >= 0) up.kids.splice(i, 0, n); else up.kids.push(n);
    return n;
}
export function* walk(n) { for (const k of n.kids || []) { yield k; if (k.kids) yield* walk(k); } }
export function textOf(n) {
    if (n.text !== undefined) return n.text;
    let s = '';
    for (const k of n.kids) s += k.tag === 'br' ? '\n' : k.tag === 'script' || k.tag === 'style' ? '' : textOf(k);
    return s;
}

function attrs(s) {
    const a = Object.create(null), re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    for (let m, n = 0; (m = re.exec(s)) && n < 60; n++) { const k = m[1].toLowerCase(); if (!(k in a)) a[k] = unescape(m[2] ?? m[3] ?? m[4] ?? ''); }
    return a;
}

/** The nodes of `html`, in a new '#document', or under `into`. */
export function parse(html, into = null) {
    const doc = into || el('#document'), N = html.length;
    let up = doc, deep = 0, i = 0, count = 0, body = null, root = null;
    const text = (s) => { if (!s) return; const k = up.kids, l = k[k.length - 1]; if (l && l.text !== undefined) l.text += s; else { k.push({ text: s, up }); count++; } };
    /** Closes up to the nearest of `tags`, if there is one before any of `till`. */
    const close = (tags, till) => {
        let n = up, d = 1;
        while (n && n !== doc && !tags.includes(n.tag)) { if (till.includes(n.tag)) return false; n = n.up; d++; }
        if (!n || n === doc) return false;
        up = n.up || doc; deep -= d;
        return true;
    };
    while (i < N && count < MAX_NODES) {
        const lt = html.indexOf('<', i);
        if (lt < 0) { text(unescape(html.slice(i))); break; }
        if (lt > i) text(unescape(html.slice(i, lt)));
        if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); i = e < 0 ? N : e + 3; continue; }
        const c = html[lt + 1];
        if (c === '!' || c === '?') { const e = html.indexOf('>', lt); i = e < 0 ? N : e + 1; continue; }
        const m = /^<(\/?)([a-zA-Z][^\s/>]*)/.exec(html.slice(lt, lt + 60));
        if (!m) { text('<'); i = lt + 1; continue; }
        // the tag's end, past any > in quotes
        let e = lt + m[0].length, q = '';
        for (; e < N; e++) { const h = html[e]; if (q) { if (h === q) q = ''; } else if (h === '>') break; else if ((h === '"' || h === "'") && /[=\s]/.test(html[e - 1])) q = h; }
        const tag = m[2].toLowerCase(), rest = html.slice(lt + m[0].length, e);
        i = e + 1;
        if (m[1]) {
            if (!VOID.has(tag) && tag !== 'body' && tag !== 'html') close([tag], tag === 'p' ? ['td', 'th', 'div', 'table'] : ['td', 'th'].includes(tag) ? ['table'] : ['table', 'tbody', 'tr', 'thead', 'tfoot', 'ul', 'ol'].includes(tag) ? [] : ['td', 'th']);
            continue;
        }
        if ((tag === 'body' && body) || (tag === 'html' && root)) continue;
        if (tag === 'body') close(['head'], []);
        if (BLOCK.has(tag)) close(['p'], ['td', 'th', 'button', 'table', 'li', 'div']);
        if (CLOSES[tag]) while (close(...CLOSES[tag]));
        const n = { tag, a: attrs(rest), kids: [], up };
        up.kids.push(n);
        count++;
        if (tag === 'body') body = n; else if (tag === 'html') root = n;
        if (RAW.has(tag) || tag === 'svg') {
            const low = html.slice(i).search(new RegExp(`</${tag}[\\s>/]`, 'i')), end = low < 0 ? N : i + low, raw = html.slice(i, end);
            if (tag === 'svg') n.src = `<svg${rest}>${raw}</svg>`;
            else if (raw) n.kids.push({ text: tag === 'textarea' || tag === 'title' ? unescape(raw).replace(/^\n/, '') : raw, up: n });
            const g = html.indexOf('>', end);
            i = low < 0 || g < 0 ? N : g + 1;
            continue;
        }
        if (!VOID.has(tag) && deep < MAX_DEEP) { up = n; deep++; }
    }
    return doc;
}

export function write(n) {
    if (n.text !== undefined) return n.up && /^(script|style)$/.test(n.up.tag) ? n.text : escape(n.text).replace(/&quot;/g, '"');
    const inside = n.kids.map(write).join('');
    if (n.tag === '#document') return inside;
    const a = Object.entries(n.a).map(([k, v]) => ` ${k}="${escape(v)}"`).join('');
    return VOID.has(n.tag) ? `<${n.tag}${a}>` : `<${n.tag}${a}>${inside}</${n.tag}>`;
}
