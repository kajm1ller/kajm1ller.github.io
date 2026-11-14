/**
 * js/game/chineseMode.js
 *
 * Chinese Mode (the dev menu's button): everything on screen in Chinese.
 * - `toChinese(text)`: English -> Chinese from chineseDict.js (phrases, then words, brands; street names get their
 *   Chinese suffixes), anything else transliterated by sound (`transliterate`), as Chinese does with foreign names.
 *   Key letters ("(E) Enter") and numbers stay as they are.
 * - Canvas text: CanvasRenderingContext2D's fillText / strokeText / measureText translate while the mode's on, so
 *   anything drawn every frame (the phone, the minimap, the HUD canvases) changes at once. Canvases drawn once and
 *   kept as textures (building and street signs, bar fronts, menus, plates) are recorded as they're drawn (every
 *   call and state change, from the last full clear), and replayed when the mode changes, so they're redrawn in the
 *   other language; their textures are re-uploaded (`refreshTextures`). A canvas redrawn too often to record is
 *   left to redraw itself.
 * - The page: a MutationObserver translates every text node (and placeholder / title) as it's written, and puts
 *   the English back when the mode's turned off. Same-origin iframes (the phone's casino) too.
 * - NPC voices speak the Chinese (npcVoice.js VOICE_LANG), the background music is swapped by game.html, Chinese
 *   text bounces and flashes across the screen (`FX`), dragons fly overhead (chineseDragons.js).
 * Debug: window.__CHINESE__ (on, set(on), tr(text), stats()).
 */

import { PHRASES, WORDS, BRANDS } from './chineseDict.js';

export const ZH = { on: false };

// ================================================================================================
// Translation
// ================================================================================================
const STREET = {
    street: '街', st: '街', avenue: '大道', ave: '大道', road: '路', rd: '路', drive: '路', dr: '路', lane: '巷', ln: '巷',
    court: '苑', ct: '苑', place: '广场', pl: '广场', way: '道', circle: '环路', cir: '环路', boulevard: '大道', blvd: '大道',
    parkway: '公园路', pkwy: '公园路', highway: '公路', hwy: '公路', trail: '小径', terrace: '台', square: '广场', pike: '公路'
};
const DIRS = { N: '北', S: '南', E: '东', W: '西' };

// sound -> character, the usual transliteration characters: onset x vowel (a e i o u)
const SYL = {
    '': '阿埃伊奥乌', b: '巴贝比博布', p: '帕佩皮波普', m: '马梅米莫穆', f: '法费菲福富', v: '瓦维维沃武',
    d: '达德迪多杜', t: '塔特蒂托图', n: '纳内尼诺努', l: '拉莱利洛卢', r: '拉雷里罗鲁', g: '加盖吉戈古',
    k: '卡凯基科库', h: '哈赫希霍胡', j: '贾杰吉乔朱', s: '萨塞西索苏', z: '扎泽齐佐祖', sh: '沙谢希肖舒',
    ch: '查切奇乔丘', th: '萨瑟西索苏', w: '瓦韦维沃伍', y: '亚耶伊约尤'
};
const SOLO = {
    b: '布', p: '普', m: '姆', f: '夫', v: '夫', d: '德', t: '特', n: '恩', l: '尔', r: '尔', g: '格', k: '克',
    h: '赫', j: '吉', s: '斯', z: '兹', sh: '什', ch: '奇', th: '斯', w: '乌', y: '伊', ng: '恩'
};
const VCLASS = (v) => (/^(oo|ou|ew|u)/.test(v) ? 4 : /^(ee|ea|ie|i|y)/.test(v) ? 2 : /^(ai|ay|ei|e)/.test(v) ? 1 : /^o/.test(v) ? 3 : 0);

/** A foreign word written in Chinese characters by its sound (Brookwood -> 布鲁克伍德). */
export function transliterate(word) {
    let w = String(word).toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return '';
    w = w.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/qu/g, 'kw').replace(/x/g, 'ks').replace(/gh/g, '').replace(/wh/g, 'w')
        .replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/q/g, 'k').replace(/([b-df-hj-np-tv-z])\1/g, '$1');
    if (w.length > 3 && /[^aeiouy]e$/.test(w)) w = w.slice(0, -1);       // (a silent e)
    const isV = (i) => /[aeiou]/.test(w[i]) || (w[i] === 'y' && i > 0 && !/[aeiou]/.test(w[i - 1]));
    let out = '', i = 0;
    while (i < w.length) {
        const cons = [];
        while (i < w.length && !isV(i)) {
            const two = w.slice(i, i + 2);
            if (two === 'sh' || two === 'ch' || two === 'th' || (two === 'ng' && !isV(i + 2))) { cons.push(two); i += 2; } else cons.push(w[i++]);
        }
        let v = '';
        while (i < w.length && isV(i)) v += w[i++];
        if (v) {
            for (let k = 0; k < cons.length - 1; k++) out += SOLO[cons[k]] || '';
            const on = cons.length ? cons[cons.length - 1] : '';
            out += (SYL[on] || SYL[''])[VCLASS(v)];
        } else {
            for (const c of cons) out += SOLO[c] || '';
        }
    }
    return out.slice(0, 8) || '阿';
}

const MORPH = [
    [/ies$/, 'y', ''], [/ied$/, 'y', '了'], [/ing$/, '', ''], [/ing$/, 'e', ''], [/([b-df-hj-np-tv-z])\1ing$/, '$1', ''],
    [/ed$/, '', '了'], [/ed$/, 'e', '了'], [/([b-df-hj-np-tv-z])\1ed$/, '$1', '了'], [/es$/, '', ''], [/s$/, '', ''], [/ly$/, '', '地'], [/er$/, '', ''], [/est$/, '', '']
];
/** One word: the dictionaries, then their forms (walked, walking, cars), else null. */
function lookWord(lw, capital) {
    if (capital && BRANDS.has(lw)) return BRANDS.get(lw);
    if (WORDS.has(lw)) return WORDS.get(lw);
    if (BRANDS.has(lw)) return BRANDS.get(lw);
    for (const [re, rep, suf] of MORPH) {
        if (!re.test(lw)) continue;
        const base = lw.replace(re, rep);
        if (base.length > 1 && WORDS.has(base)) return WORDS.get(base) + (WORDS.get(base) ? suf : '');
    }
    return null;
}

const TOKEN = /[A-Za-z][A-Za-z'’]*(?:-[A-Za-z]+)*|\d[\d.,:]*|\s+|[^\sA-Za-z\d]/g;
const CJK = /[㐀-鿿＀-￯　-〿]/;
const PUNCT = { ',': '，', '.': '。', '?': '？', '!': '！', ':': '：', ';': '；' };
const _cache = new Map();

/** The text in Chinese (cached). Text without Latin letters comes back as it is. */
export function toChinese(text) {
    if (typeof text !== 'string') text = String(text);
    if (!/[A-Za-z]/.test(text)) return text;
    let r = _cache.get(text);
    if (r !== undefined) return r;
    r = translate(text);
    if (_cache.size > 20000) _cache.clear();
    _cache.set(text, r);
    return r;
}

function translate(text) {
    const whole = text.trim().toLowerCase();
    if (PHRASES.has(whole)) return text.replace(text.trim(), PHRASES.get(whole));
    if (BRANDS.has(whole) && /[A-Z]/.test(text)) return text.replace(text.trim(), BRANDS.get(whole));
    const toks = text.match(TOKEN) || [];
    const out = [];     // { t: text, zh: is Chinese, cap: came from a capitalised word }
    for (let i = 0; i < toks.length; i++) {
        const tk = toks[i];
        if (/^\s+$/.test(tk)) { out.push({ t: tk, sp: true }); continue; }
        if (!/^[A-Za-z]/.test(tk)) {
            const prev = out.length && out[out.length - 1];
            if (PUNCT[tk] && prev && prev.zh && (i + 1 >= toks.length || /^\s/.test(toks[i + 1]))) out.push({ t: PUNCT[tk], zh: true });
            else if (tk === '?' || tk === '!') out.push({ t: PUNCT[tk], zh: true });
            else out.push({ t: tk });
            continue;
        }
        // a phrase: up to 5 words separated by single spaces
        let hit = null;
        for (let n = 5; n >= 2 && !hit; n--) {
            const end = i + 2 * (n - 1);
            if (end >= toks.length) continue;
            let ok = true;
            for (let k = i + 1; k < end; k += 2) if (!/^ $/.test(toks[k]) || !/^[A-Za-z]/.test(toks[k + 1])) { ok = false; break; }
            if (!ok) continue;
            const ph = toks.slice(i, end + 1).join('').toLowerCase();
            const z = PHRASES.get(ph) ?? (/[A-Z]/.test(tk[0]) ? BRANDS.get(ph) : undefined);
            if (z !== undefined) { hit = z; i = end; }
        }
        if (hit !== null) { if (hit) out.push({ t: hit, zh: true }); continue; }
        out.push(word(tk, toks, i, out));
    }
    // Chinese runs without the spaces between them (and no doubled spaces where a word was dropped)
    const solid = out.filter((o) => o.sp || o.t !== '');
    let s = '';
    for (let k = 0; k < solid.length; k++) {
        const o = solid[k];
        if (!o.sp) { s += o.t; continue; }
        if (/\s$/.test(s) || (!s && k > 0)) continue;
        let b = k + 1; while (b < solid.length && solid[b].sp) b++;
        const pa = solid[k - 1], pb = solid[b];
        if (!pb) { s += o.t; continue; }
        // (a dropped word between: what's either side decides)
        let a2 = k - 1; while (a2 >= 0 && solid[a2].sp) a2--;
        const pz = solid[a2] || pa;
        if (pz && pz.zh && (pb.zh || /^[，。？！：；]/.test(pb.t))) continue;
        s += o.t;
    }
    if (!/^\s/.test(text)) s = s.replace(/^\s+/, '');
    return s;
}

function word(tk, toks, i, out) {
    const capital = /^[A-Z]/.test(tk), allCaps = /^[A-Z][A-Z'’-]*$/.test(tk) && tk.length > 1;
    // key letters ("(E) Enter", "Press Q") stay; N / S / E / W before a name are directions
    if (tk.length === 1) {
        if (DIRS[tk] && /^ $/.test(toks[i + 1] || '') && /^[A-Z][a-z]/.test(toks[i + 2] || '')) return { t: DIRS[tk], zh: true, cap: true };
        // ("a", and "A" starting a sentence; "A / D" and "(A)" are keys)
        if (tk === 'a' || (tk === 'A' && /^ $/.test(toks[i + 1] || '') && /^[a-z]/.test(toks[i + 2] || ''))) return { t: '', zh: true };
        if (tk === 'I') return { t: '我', zh: true };
        return { t: tk };
    }
    let lw = tk.toLowerCase().replace(/’/g, '\'');
    // a street's own word after a name: Brookwood Drive -> 布鲁克伍德路
    const prev = [...out].reverse().find((o) => !o.sp && o.t !== '');
    if (capital && STREET[lw.replace(/\.$/, '')] && prev && prev.cap && prev.zh) return { t: STREET[lw.replace(/\.$/, '')], zh: true, cap: true };
    let poss = '';
    if (/'s$/.test(lw) && !WORDS.has(lw) && !BRANDS.has(lw)) { lw = lw.slice(0, -2); poss = '的'; }
    let z = lookWord(lw, capital);
    if (z === null && lw.includes('-')) {
        const parts = lw.split('-').map((p) => lookWord(p, capital) ?? transliterate(p));
        z = parts.join('');
    }
    if (z === null) {
        if (allCaps && tk.length <= 3) return { t: tk, cap: true };          // (an acronym: BSU, XO)
        z = transliterate(lw);
        return { t: z + poss, zh: true, cap: true };
    }
    return { t: z + poss, zh: true, cap: capital && !WORDS.has(lw) };
}

// ================================================================================================
// Canvas text, and the recording that lets drawn-once canvases be redrawn
// ================================================================================================
const HAS_CANVAS = typeof CanvasRenderingContext2D !== 'undefined' && typeof HTMLCanvasElement !== 'undefined';
const recs = new WeakMap();      // canvas -> { canvas, log, text, live }
const order = [];                // WeakRef(rec), in the order they were first drawn
let replaying = false;
const LOG_CAP = 250000;
const STATE_PROPS = ['fillStyle', 'strokeStyle', 'font', 'textAlign', 'textBaseline', 'direction', 'lineWidth', 'lineCap', 'lineJoin',
    'miterLimit', 'lineDashOffset', 'globalAlpha', 'globalCompositeOperation', 'shadowBlur', 'shadowColor', 'shadowOffsetX',
    'shadowOffsetY', 'imageSmoothingEnabled', 'imageSmoothingQuality', 'filter', 'letterSpacing', 'wordSpacing', 'fontKerning'];
const METHODS = ['save', 'restore', 'scale', 'rotate', 'translate', 'transform', 'setTransform', 'resetTransform', 'beginPath', 'closePath',
    'moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'fill', 'stroke', 'clip',
    'strokeRect', 'setLineDash', 'putImageData'];
const N = {};        // the browser's own methods / setters

function recOf(ctx, make = true) {
    if (replaying) return null;
    const c = ctx.canvas;
    if (!c || !(c instanceof HTMLCanvasElement)) return null;
    let r = recs.get(c);
    if (!r && make) {
        r = { canvas: c, log: [], text: false, live: false };
        recs.set(c, r);
        order.push(typeof WeakRef !== 'undefined' ? new WeakRef(r) : { deref: () => r });
    }
    return r && !r.live ? r : null;
}
function push(r, e) {
    r.log.push(e);
    if (r.log.length > LOG_CAP) { r.live = true; r.log = null; }      // (redrawn all the time: it'll redraw itself)
}
/** Starts a canvas's record afresh (what was on it is gone), keeping the state the drawing after relies on. */
function fresh(r, ctx) {
    const log = [];
    for (const p of STATE_PROPS) if (p in ctx) log.push(['=', p, N.get[p] ? N.get[p].call(ctx) : ctx[p]]);
    const m = ctx.getTransform();
    log.push(['setTransform', [m.a, m.b, m.c, m.d, m.e, m.f]]);
    log.push(['setLineDash', [ctx.getLineDash()]]);
    r.log = log;
}
function covers(ctx, x, y, w, h) {
    const c = ctx.canvas, m = ctx.getTransform();
    if (m.b !== 0 || m.c !== 0) return false;
    const x0 = Math.min(m.a * x + m.e, m.a * (x + w) + m.e), x1 = Math.max(m.a * x + m.e, m.a * (x + w) + m.e);
    const y0 = Math.min(m.d * y + m.f, m.d * (y + h) + m.f), y1 = Math.max(m.d * y + m.f, m.d * (y + h) + m.f);
    return x0 <= 0 && y0 <= 0 && x1 >= c.width && y1 >= c.height;
}

/** The text as it's drawn (Chinese while the mode's on), and a max width that keeps it in the English one's space. */
function zhArgs(ctx, text, maxW) {
    const s = String(text), t = toChinese(s);
    if (t === s) return [s, maxW];
    if (maxW !== undefined) return [t, maxW];
    const wEn = N.measureText.call(ctx, s).width, wZh = N.measureText.call(ctx, t).width;
    return [t, wEn > 0 && wZh > wEn * 1.12 ? wEn * 1.12 : undefined];
}

function installCanvas(win, record) {
    const P = win.CanvasRenderingContext2D.prototype;
    if (P.__zh) return;
    P.__zh = true;
    const own = { fillText: P.fillText, strokeText: P.strokeText, measureText: P.measureText };
    if (record) Object.assign(N, own, { get: {}, set: {} });
    for (const name of ['fillText', 'strokeText']) {
        const fn = own[name];
        P[name] = function (text, x, y, maxW) {
            if (record) {
                const r = recOf(this);
                if (r) { push(r, [name, [text, x, y, maxW]]); r.text = true; }
            }
            if (ZH.on) {
                const [t, mw] = zhArgs(this, text, maxW);
                return mw === undefined ? fn.call(this, t, x, y) : fn.call(this, t, x, y, mw);
            }
            return maxW === undefined ? fn.call(this, text, x, y) : fn.call(this, text, x, y, maxW);
        };
    }
    P.measureText = function (text) {
        return own.measureText.call(this, ZH.on ? toChinese(String(text)) : text);
    };
    if (!record) return;
    for (const name of METHODS) {
        const fn = P[name];
        if (typeof fn !== 'function') continue;
        P[name] = function (...a) {
            const r = recOf(this);
            if (r) push(r, [name, a]);
            return fn.apply(this, a);
        };
    }
    {
        const fn = P.clearRect;
        P.clearRect = function (x, y, w, h) {
            const r = recOf(this);
            const res = fn.call(this, x, y, w, h);
            if (r) { if (covers(this, x, y, w, h)) fresh(r, this); else push(r, ['clearRect', [x, y, w, h]]); }
            return res;
        };
    }
    {
        const fn = P.fillRect;
        P.fillRect = function (x, y, w, h) {
            const r = recOf(this);
            if (r && this.globalAlpha === 1 && this.globalCompositeOperation === 'source-over' && typeof this.fillStyle === 'string'
                && this.fillStyle[0] === '#' && covers(this, x, y, w, h)) fresh(r, this);
            if (r) push(r, ['fillRect', [x, y, w, h]]);
            return fn.call(this, x, y, w, h);
        };
    }
    {
        const fn = P.drawImage;
        P.drawImage = function (...a) {
            const r = recOf(this);
            if (r) {
                const src = a[0], sr = src instanceof HTMLCanvasElement ? recs.get(src) : null;
                // (a canvas with writing on it: what it holds now, since it may be drawn over and used again)
                const snap = sr && sr.text && !sr.live ? { w: src.width, h: src.height, log: sr.log.slice() } : null;
                if (snap) r.text = true;
                push(r, ['drawImage', a, snap]);
            }
            return fn.apply(this, a);
        };
    }
    if (typeof P.reset === 'function') {
        const fn = P.reset;
        P.reset = function () { const r = recOf(this); if (r) r.log = []; return fn.call(this); };
    }
    for (const p of STATE_PROPS) {
        const d = Object.getOwnPropertyDescriptor(P, p);
        if (!d || !d.set) continue;
        N.get[p] = d.get;
        N.set[p] = d.set;
        Object.defineProperty(P, p, {
            configurable: true, enumerable: d.enumerable, get: d.get,
            set(v) { const r = recOf(this); if (r) push(r, ['=', p, v]); d.set.call(this, v); }
        });
    }
    // a canvas resized is wiped (and its context's state reset)
    for (const p of ['width', 'height']) {
        const d = Object.getOwnPropertyDescriptor(win.HTMLCanvasElement.prototype, p);
        if (!d || !d.set) continue;
        Object.defineProperty(win.HTMLCanvasElement.prototype, p, {
            configurable: true, enumerable: d.enumerable, get: d.get,
            set(v) { const r = recs.get(this); if (r && !replaying && !r.live) r.log = []; d.set.call(this, v); }
        });
    }
}
if (HAS_CANVAS) installCanvas(window, true);

const _tmp = new Map();
/** Draws a recorded log onto a canvas from scratch (in whichever language is on now). */
function play(canvas, log) {
    const g = canvas.getContext('2d');
    canvas.width = canvas.width;             // (wipes it and resets the state, as at the start of the record)
    for (const e of log) {
        if (e[0] === '=') { g[e[1]] = e[2]; continue; }
        let a = e[1];
        if (e[0] === 'drawImage' && e[2]) {
            const key = `${e[2].w}x${e[2].h}`;
            let t = _tmp.get(key);
            if (!t) { t = document.createElement('canvas'); t.width = e[2].w; t.height = e[2].h; _tmp.set(key, t); }
            play(t, e[2].log);
            a = [t, ...a.slice(1)];
        }
        try { g[e[0]](...a); } catch (err) { /* (an image that's gone) */ }
    }
}

/** Redraws every recorded canvas with writing on it; the canvases redrawn. */
function replayAll() {
    const done = new Set();
    replaying = true;
    try {
        for (let i = 0; i < order.length; i++) {
            const r = order[i].deref();
            if (!r) { order.splice(i--, 1); continue; }
            if (r.live || !r.text || !r.log) continue;
            play(r.canvas, r.log);
            done.add(r.canvas);
        }
    } finally {
        replaying = false;
    }
    return done;
}

/** Re-uploads every texture in the scenes made from one of the canvases. */
function refreshTextures(scenes, canvases) {
    let n = 0;
    const seen = new Set();
    const look = (m) => {
        if (!m || seen.has(m)) return;
        seen.add(m);
        for (const k in m) {
            const v = m[k];
            if (v && v.isTexture && v.image && canvases.has(v.image)) { v.needsUpdate = true; n++; }
        }
        if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture && v.image && canvases.has(v.image)) { v.needsUpdate = true; n++; } }
    };
    for (const s of scenes) {
        if (!s) continue;
        s.traverse((o) => { for (const m of [].concat(o.material || [])) look(m); });
        if (s.background && s.background.isTexture && canvases.has(s.background.image)) s.background.needsUpdate = true;
    }
    return n;
}

// ================================================================================================
// The page's text
// ================================================================================================
const origText = new WeakMap(), setText = new WeakMap();
const origAttr = new WeakMap();
const ATTRS = ['placeholder', 'title'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'CODE']);
const observers = new Map();     // document -> MutationObserver

function skipped(node) {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return true;
    if (SKIP.has(el.tagName) || el.isContentEditable) return true;
    return !!(el.closest && el.closest('[data-zh-skip]'));
}
function doText(n) {
    const v = n.data;
    if (setText.get(n) === v || !/[A-Za-z]/.test(v) || skipped(n)) return;
    const t = toChinese(v);
    origText.set(n, v);
    setText.set(n, t);
    if (t !== v) n.data = t;
}
function doAttrs(el) {
    if (skipped(el)) return;
    for (const a of ATTRS) {
        const v = el.getAttribute && el.getAttribute(a);
        if (!v || !/[A-Za-z]/.test(v)) continue;
        let m = origAttr.get(el);
        if (m && m[a] && m[a].zh === v) continue;
        if (!m) origAttr.set(el, (m = {}));
        const t = toChinese(v);
        m[a] = { en: v, zh: t };
        if (t !== v) el.setAttribute(a, t);
    }
}
function walk(root, fn, fnEl) {
    if (!root) return;
    if (root.nodeType === 3) { fn(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && fnEl) fnEl(root);
    const doc = root.ownerDocument || root;
    const tw = doc.createTreeWalker(root, 5 /* elements + text */);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (n.nodeType === 3) fn(n);
        else if (fnEl) fnEl(n);
    }
}
function observeDoc(doc) {
    if (!doc || !doc.body || observers.has(doc)) return;
    walk(doc.body, doText, doAttrs);
    const mo = new MutationObserver((list) => {
        if (!ZH.on) return;
        for (const m of list) {
            if (m.type === 'characterData') doText(m.target);
            else if (m.type === 'attributes') doAttrs(m.target);
            else for (const n of m.addedNodes) walk(n, doText, doAttrs);
        }
    });
    mo.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    observers.set(doc, mo);
}
function unobserveAll() {
    for (const [doc, mo] of observers) {
        mo.disconnect();
        walk(doc.body, (n) => { if (setText.get(n) === n.data && origText.has(n)) { n.data = origText.get(n); setText.delete(n); } },
            (el) => { const m = origAttr.get(el); if (!m) return; for (const a in m) if (el.getAttribute(a) === m[a].zh) el.setAttribute(a, m[a].en); origAttr.delete(el); });
    }
    observers.clear();
}
/** Same-origin iframes (the phone's casino): their page and their canvas text. */
function frames() {
    if (typeof document === 'undefined') return;
    for (const f of document.querySelectorAll('iframe')) {
        let w = null;
        try { w = f.contentWindow; if (!w || !w.document || !w.document.body) continue; } catch (e) { continue; }
        try { if (w.CanvasRenderingContext2D) installCanvas(w, false); } catch (e) { /* */ }
        observeDoc(w.document);
    }
}

// ================================================================================================
// Chinese bouncing and flashing across the screen
// ================================================================================================
const FX_LINES = ['中国模式', '恭喜发财', '龙年大吉', '万事如意', '加油！', '牛逼！', '太棒了！', '福', '发财', '一路平安', '新年快乐',
    '吃了吗？', '好运连连', '心想事成', '大吉大利', '666', '欢迎光临', '你好！', '龙！', '步步高升', '鸿运当头', '财源滚滚',
    '天下第一', '冲冲冲！', '恭喜恭喜', '金玉满堂', '红红火火', '马到成功', '一帆风顺', '飞龙在天'];
const FX = {
    root: null, items: [], next: 1.5, last: 0, raf: 0,
    start() {
        if (typeof document === 'undefined' || this.raf) return;
        if (!this.root) {
            this.root = document.createElement('div');
            this.root.id = 'zh-fx';
            this.root.setAttribute('data-zh-skip', '');
            this.root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9000;overflow:hidden';
            document.body.appendChild(this.root);
        }
        this.root.style.display = 'block';
        this.last = performance.now();
        const tick = (now) => {
            const dt = Math.min(0.1, (now - this.last) / 1000);
            this.last = now;
            this.update(dt, now / 1000);
            this.raf = requestAnimationFrame(tick);
        };
        this.raf = requestAnimationFrame(tick);
    },
    stop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
        for (const it of this.items) it.el.remove();
        this.items.length = 0;
        if (this.root) this.root.style.display = 'none';
    },
    spawn() {
        const el = document.createElement('div');
        const sweep = Math.random() < 0.3;
        const size = sweep ? 90 + Math.random() * 70 : 34 + Math.random() * 70;
        el.textContent = FX_LINES[Math.floor(Math.random() * FX_LINES.length)];
        el.style.cssText = `position:absolute;left:0;top:0;white-space:nowrap;font-weight:900;font-size:${size}px;` +
            'font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","SimHei",sans-serif;-webkit-text-stroke:2px #5a0000;' +
            'will-change:transform,opacity;text-shadow:0 0 18px rgba(255,200,40,0.9),0 4px 0 #7a0000';
        this.root.appendChild(el);
        const W = innerWidth, H = innerHeight, w = el.offsetWidth, h = el.offsetHeight;
        const it = { el, w, h, t: 0, max: sweep ? 2.6 : 4 + Math.random() * 3, hue: Math.random() * 360, sweep, spin: (Math.random() - 0.5) * 0.6 };
        if (sweep) {
            const dir = Math.random() < 0.5 ? 1 : -1;
            it.x = dir > 0 ? -w : W; it.y = H * (0.15 + Math.random() * 0.55);
            it.vx = dir * (W + w) / it.max; it.vy = 0;
        } else {
            it.x = Math.random() * Math.max(1, W - w); it.y = Math.random() * Math.max(1, H - h);
            const a = Math.random() * Math.PI * 2, s = 220 + Math.random() * 260;
            it.vx = Math.cos(a) * s; it.vy = Math.sin(a) * s;
        }
        this.items.push(it);
    },
    update(dt, time) {
        this.next -= dt;
        if (this.next <= 0) {
            if (this.items.length < 5) this.spawn();
            this.next = 1.2 + Math.random() * 3;
        }
        const W = innerWidth, H = innerHeight;
        for (let i = this.items.length - 1; i >= 0; i--) {
            const it = this.items[i];
            it.t += dt;
            if (it.t >= it.max) { it.el.remove(); this.items.splice(i, 1); continue; }
            it.x += it.vx * dt; it.y += it.vy * dt;
            if (!it.sweep) {
                // (bounces off the edges, like an old DVD logo)
                if (it.x < 0) { it.x = 0; it.vx = Math.abs(it.vx); it.hue += 60; }
                if (it.x > W - it.w) { it.x = W - it.w; it.vx = -Math.abs(it.vx); it.hue += 60; }
                if (it.y < 0) { it.y = 0; it.vy = Math.abs(it.vy); it.hue += 60; }
                if (it.y > H - it.h) { it.y = H - it.h; it.vy = -Math.abs(it.vy); it.hue += 60; }
            }
            const k = it.t / it.max, flash = Math.sin(time * 26 + i) > 0.2 ? 1 : 0.55;
            const fade = Math.min(1, it.t * 5) * Math.min(1, (1 - k) * 4);
            const sc = 1 + 0.12 * Math.sin(time * 9 + i * 2) + (it.t < 0.25 ? (0.25 - it.t) * 3 : 0);
            it.el.style.transform = `translate(${it.x.toFixed(1)}px,${it.y.toFixed(1)}px) scale(${sc.toFixed(3)}) rotate(${(Math.sin(time * 3 + i) * 8 * it.spin).toFixed(2)}deg)`;
            it.el.style.opacity = (fade * flash).toFixed(2);
            it.el.style.color = `hsl(${(it.hue + time * 220) % 360},100%,${flash > 0.9 ? 62 : 50}%)`;
        }
    }
};

// ================================================================================================
// The switch
// ================================================================================================
const hooks = { scenes: () => [], onChange: null };
let frameTimer = 0;

export const chineseMode = {
    get on() { return ZH.on; },
    /** @param {{ scenes?: () => object[], onChange?: (on: boolean) => void }} o */
    setup(o) { Object.assign(hooks, o); },
    toggle() { return this.set(!ZH.on); },
    set(on) {
        on = !!on;
        if (on === ZH.on) return on;
        ZH.on = on;
        const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
        const canvases = HAS_CANVAS ? replayAll() : new Set();
        const textures = refreshTextures(hooks.scenes() || [], canvases);
        if (on) {
            observeDoc(document);
            frames();
            frameTimer = setInterval(frames, 1500);
            FX.start();
        } else {
            clearInterval(frameTimer);
            unobserveAll();
            FX.stop();
        }
        if (typeof document !== 'undefined') document.documentElement.lang = on ? 'zh-CN' : 'en';
        this.lastSwitch = { canvases: canvases.size, textures, ms: Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - t0) };
        if (hooks.onChange) hooks.onChange(on);
        return on;
    },
    tr: toChinese,
    stats() {
        let n = 0, live = 0, text = 0, entries = 0;
        for (const w of order) { const r = w.deref(); if (!r) continue; n++; if (r.live) live++; else { if (r.text) text++; entries += r.log.length; } }
        return { on: ZH.on, canvases: n, live, withText: text, entries, cache: _cache.size, lastSwitch: this.lastSwitch || null };
    }
};
if (typeof window !== 'undefined') window.__CHINESE__ = chineseMode;
