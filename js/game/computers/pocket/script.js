/**
 * js/game/computers/pocket/script.js
 *
 * Pocket's scripts: a small JavaScript, read and run by this file alone. Nothing a page writes is ever handed to the real
 * engine (no eval, no Function), and what it can touch is only what's listed here or handed to it: members are looked up by
 * name in tables, so there is no way through an object to the game it's running in. It counts its steps and stops a script
 * that goes on too long.
 *
 * Values: numbers, strings, booleans, null, undefined; arrays (real ones); objects (no prototype; a class's is under CLASS);
 * Fn (functions, a page's or ours); Host (things of the page: { get(k), set(k, v) }); MapBox, SetBox, DateBox.
 *
 *   const vm = new Script({ name: value }); vm.run(text); vm.call(fn, [args]); throws ScriptError { message, line }
 */
export class ScriptError extends Error { constructor(m, line = 0) { super(m); this.line = line; } }
/** Something a script threw. */
class Thrown extends Error { constructor(v, line) { super('thrown'); this.v = v; this.line = line; } }
export class Fn { constructor(call, name = '') { this.call = call; this.name = name; this.props = null; } }
export class Host { constructor(get, set = () => {}) { this.get = get; this.set = set; } }
class MapBox { constructor() { this.m = new Map(); } }
class SetBox { constructor() { this.s = new Set(); } }
class DateBox { constructor(t) { this.d = new Date(t); } }
const CLASS = Symbol('class');
const STEPS = 3e6, LONG = 1e6, MANY = 2e5, DEEP = 120;
export const obj = (o = {}) => Object.assign(Object.create(null), o);
export const native = (f, name = '') => new Fn((self, a) => f(...a), name);

// ---- reading: words ---------------------------------------------------------------------------------------------------
const OPS = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', '**', '{', '}', '(', ')', '[', ']', ';', ',', '<', '>', '+', '-', '*', '/', '%', '&', '|', '^', '!', '~', '?', ':', '=', '.'];
const KEY = new Set('var let const function return if else for while do break continue new delete typeof instanceof in of this null true false undefined throw try catch finally switch case default class extends super async await yield import export void static get set'.split(' '));
const RESERVED = new Set('var let const function return if else for while do break continue new delete typeof instanceof in this null true false throw try catch finally switch case default class extends super import export void'.split(' '));

function words(src, line = 1) {
    const out = [];
    let i = 0;
    const err = (m) => { throw new ScriptError(m, line); };
    const quote = (c) => {
        let s = '';
        for (i++; ; i++) {
            if (i >= src.length || (src[i] === '\n' && c !== '`')) err('A piece of text is not closed');
            if (src[i] === c) { i++; return s; }
            if (src[i] === '\\') {
                const e = src[++i];
                if (e === 'n') s += '\n'; else if (e === 't') s += '\t'; else if (e === 'r') s += '\r'; else if (e === '\n') line++;
                else if (e === 'x') { s += String.fromCharCode(parseInt(src.substr(i + 1, 2), 16) || 0); i += 2; }
                else if (e === 'u') { if (src[i + 1] === '{') { const z = src.indexOf('}', i), n = parseInt(src.slice(i + 2, z), 16); s += n < 0x110000 ? String.fromCodePoint(n) : ''; i = z < 0 ? src.length : z; } else { s += String.fromCharCode(parseInt(src.substr(i + 1, 4), 16) || 0); i += 4; } } else s += e;
            } else { if (src[i] === '\n') line++; s += src[i]; }
        }
    };
    while (i < src.length) {
        const c = src[i];
        if (c === '\n') { line++; i++; if (out.length) out[out.length - 1].nl = true; continue; }
        if (c === ' ' || c === '\t' || c === '\r' || c === '\u00a0') { i++; continue; }
        if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
        if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) err('A comment is not closed'); for (; i < e + 2; i++) if (src[i] === '\n') line++; continue; }
        const at = line;
        if (/[a-zA-Z_$\u00a1-\uffff]/.test(c)) { let e = i + 1; while (e < src.length && /[\w$\u00a1-\uffff]/.test(src[e])) e++; const v = src.slice(i, e); i = e; out.push({ t: KEY.has(v) ? 'key' : 'id', v, line: at }); continue; }
        if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || ''))) {
            const m = /^(0x[0-9a-f_]+|0b[01_]+|0o[0-7_]+|(?:\d[\d_]*)?\.?\d*(?:e[+-]?\d+)?)/i.exec(src.slice(i, i + 60))[0];
            i += m.length; out.push({ t: 'num', v: Number(m.replace(/_/g, '')), line: at }); continue;
        }
        if (c === '"' || c === "'") { out.push({ t: 'str', v: quote(c), line: at }); continue; }
        if (c === '`') {
            const bits = [];
            let s = '';
            for (i++; ; i++) {
                if (i >= src.length) err('A piece of text is not closed');
                if (src[i] === '`') { i++; break; }
                if (src[i] === '\\') { const e = src[++i]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e; continue; }
                if (src[i] === '$' && src[i + 1] === '{') {
                    let d = 1, e = i + 2;
                    for (; e < src.length && d; e++) { if (src[e] === '{') d++; else if (src[e] === '}') d--; else if (src[e] === '`' || src[e] === '"' || src[e] === "'") { const q = src[e]; for (e++; e < src.length && src[e] !== q; e++) if (src[e] === '\\') e++; } }
                    bits.push(s, words(src.slice(i + 2, e - 1), line)); s = ''; i = e - 1; continue;
                }
                if (src[i] === '\n') line++;
                s += src[i];
            }
            bits.push(s);
            out.push({ t: 'tpl', v: bits, line: at }); continue;
        }
        const op = OPS.find((o) => src.startsWith(o, i) && !(o === '?.' && /\d/.test(src[i + 2] || '')));
        if (!op) err(`What is ${c} doing here?`);
        const was = out[out.length - 1];
        if (op[0] === '/' && (!was || (was.t === 'op' && !/^[)\]}]$/.test(was.v)) || (was.t === 'key' && was.v !== 'this' && was.v !== 'super'))) err('Patterns (/.../) are not known here');
        i += op.length;
        out.push({ t: 'op', v: op, line: at });
    }
    out.push({ t: 'end', v: 'the end', line });
    return out;
}

// ---- reading: sentences --------------------------------------------------------------------------------------------------
const BIN = { '??': 1, '||': 2, '&&': 3, '|': 4, '^': 5, '&': 6, '==': 7, '!=': 7, '===': 7, '!==': 7, '<': 8, '>': 8, '<=': 8, '>=': 8, instanceof: 8, in: 8, '<<': 9, '>>': 9, '>>>': 9, '+': 10, '-': 10, '*': 11, '/': 11, '%': 11, '**': 12 };
class Reader {
    constructor(toks) { this.T = toks; this.i = 0; this.deep = 0; }
    get k() { return this.T[this.i]; }
    is(v) { const k = this.k; return k.v === v && (k.t === 'op' || k.t === 'key'); }
    eat(v) { if (this.is(v)) { this.i++; return true; } return false; }
    need(v) { if (!this.eat(v)) this.err(`Expected ${v} but found ${this.k.t === 'str' ? 'some text' : this.k.v}`); }
    err(m, line = this.k.line) { throw new ScriptError(m, line); }
    name() { const k = this.k; if (k.t !== 'id' && !(k.t === 'key' && !RESERVED.has(k.v))) this.err(`Expected a name but found ${k.v}`); this.i++; return k.v; }
    end() { if (this.eat(';') || this.is('}') || this.k.t === 'end') return; if (this.i && this.T[this.i - 1].nl) return; this.err(`Did not expect ${this.k.t === 'str' ? 'text' : this.k.v} here`); }
    all() { const b = []; while (this.k.t !== 'end') b.push(this.state()); return b; }
    block() { this.need('{'); const b = []; while (!this.is('}')) { if (this.k.t === 'end') this.err('A { is not closed'); b.push(this.state()); } this.need('}'); return { t: 'block', b }; }
    state() {
        if (++this.deep > 200) this.err('Too deep');
        const line = this.k.line, s = this.state_();
        this.deep--;
        s.line = line;
        return s;
    }
    state_() {
        const k = this.k;
        if (this.is('{')) return this.block();
        if (this.eat(';')) return { t: 'none' };
        if (k.t === 'id' && this.T[this.i + 1].v === ':' && this.T[this.i + 1].t === 'op') { this.i += 2; return { t: 'label', n: k.v, b: this.state() }; }
        if (k.t !== 'key') { const e = this.expr(); this.end(); return { t: 'do1', e }; }
        switch (k.v) {
            case 'var': case 'let': case 'const': { const d = this.vars(); this.end(); return d; }
            case 'function': { this.i++; if (this.is('*')) this.err('function* is not known here'); const n = this.name(); return { t: 'fdecl', n, f: this.func(n) }; }
            case 'async': case 'import': case 'export': case 'yield': return this.err(`${k.v} is not known here`);
            case 'class': { this.i++; const n = this.name(); return { t: 'let1', n, e: this.klass(n) }; }
            case 'return': { this.i++; const e = this.is(';') || this.is('}') || k.nl || this.k.t === 'end' ? null : this.expr(); this.end(); return { t: 'ret', e }; }
            case 'if': { this.i++; this.need('('); const c = this.expr(); this.need(')'); const a = this.state(), b = this.eat('else') ? this.state() : null; return { t: 'if', c, a, b }; }
            case 'while': { this.i++; this.need('('); const c = this.expr(); this.need(')'); return { t: 'for', c, b: this.state() }; }
            case 'do': { this.i++; const b = this.state(); this.need('while'); this.need('('); const c = this.expr(); this.need(')'); this.eat(';'); return { t: 'for', c, b, once: true }; }
            case 'for': return this.loop();
            case 'break': case 'continue': { this.i++; const n = this.k.t === 'id' && !k.nl ? this.name() : null; this.end(); return { t: k.v, n }; }
            case 'throw': { this.i++; const e = this.expr(); this.end(); return { t: 'throw', e }; }
            case 'try': {
                this.i++;
                const b = this.block();
                let p = null, c = null, f = null;
                if (this.eat('catch')) { if (this.eat('(')) { p = this.pattern(); this.need(')'); } c = this.block(); }
                if (this.eat('finally')) f = this.block();
                return { t: 'try', b, p, c, f };
            }
            case 'switch': {
                this.i++; this.need('('); const e = this.expr(); this.need(')'); this.need('{');
                const c = [];
                while (!this.eat('}')) { let v = null; if (!this.eat('default')) { this.need('case'); v = this.expr(); } this.need(':'); const b = []; while (!this.is('case') && !this.is('default') && !this.is('}')) { if (this.k.t === 'end') this.err('A { is not closed'); b.push(this.state()); } c.push({ v, b }); }
                return { t: 'switch', e, c };
            }
            default: { const e = this.expr(); this.end(); return { t: 'do1', e }; }
        }
    }
    vars(inFor = false) {
        const kind = this.T[this.i++].v, d = [];
        do { const p = this.pattern(); d.push({ p, e: this.eat('=') ? this.assign(inFor) : null }); } while (this.eat(','));
        return { t: 'vars', kind, d };
    }
    pattern() {
        if (this.eat('[')) { const a = []; while (!this.eat(']')) { if (this.eat(',')) { a.push(null); continue; } const rest = this.eat('...'), p = this.pattern(); a.push({ p, rest, d: this.eat('=') ? this.assign() : null }); if (!this.is(']')) this.need(','); } return { t: 'parr', a }; }
        if (this.eat('{')) { const a = []; while (!this.eat('}')) { const rest = this.eat('...'), n = this.k.t === 'str' ? this.T[this.i++].v : this.word(); const p = this.eat(':') ? this.pattern() : { t: 'pid', n }; a.push({ n, p, rest, d: this.eat('=') ? this.assign() : null }); if (!this.is('}')) this.need(','); } return { t: 'pobj', a }; }
        return { t: 'pid', n: this.name() };
    }
    word() { const k = this.k; if (k.t !== 'id' && k.t !== 'key') this.err(`Expected a name but found ${k.v}`); this.i++; return k.v; }
    loop() {
        this.i++; this.need('(');
        let a = null;
        if (this.is('var') || this.is('let') || this.is('const')) {
            const at = this.i, kind = this.T[this.i++].v, p = this.pattern();
            if (this.is('of') || this.is('in')) { const how = this.T[this.i++].v, e = this.expr(); this.need(')'); return { t: 'each', kind, p, how, e, b: this.state() }; }
            this.i = at; a = this.vars();
        } else if (!this.is(';')) {
            const e = this.expr();
            if (this.is('of')) { this.i++; const q = this.expr(); this.need(')'); return { t: 'each', kind: null, p: e, how: 'of', e: q, b: this.state() }; }
            if (e.t === 'bin' && e.op === 'in' && this.is(')')) { this.i++; return { t: 'each', kind: null, p: e.a, how: 'in', e: e.b, b: this.state() }; }
            a = { t: 'do1', e };
        }
        this.need(';');
        const c = this.is(';') ? null : this.expr(); this.need(';');
        const n = this.is(')') ? null : this.expr(); this.need(')');
        return { t: 'for', a, c, n, b: this.state() };
    }
    params() { const a = []; this.need('('); while (!this.eat(')')) { const rest = this.eat('...'), p = this.pattern(); a.push({ p, rest, d: this.eat('=') ? this.assign() : null }); if (!this.is(')')) this.need(','); } return a; }
    func(n) { const p = this.params(); return { t: 'fn', n, p, b: this.block().b }; }
    klass(n) {
        const up = this.eat('extends') ? this.unary() : null, m = [];
        this.need('{');
        while (!this.eat('}')) {
            if (this.eat(';')) continue;
            const next = this.T[this.i + 1], st = this.is('static') && next.v !== '(' && next.v !== '=' ? !!++this.i : false;
            let acc = null;
            if ((this.is('get') || this.is('set')) && !(this.T[this.i + 1].t === 'op' && /^[(=;]$/.test(this.T[this.i + 1].v))) acc = this.T[this.i++].v;
            const name = this.word();
            if (this.is('(')) m.push({ name, st, acc, f: this.func(name) }); else { const e = this.eat('=') ? this.assign() : null; this.end(); m.push({ name, st, e, field: true }); }
        }
        return { t: 'class', n, up, m };
    }
    expr() { const a = this.assign(); if (!this.is(',')) return a; const L = [a]; while (this.eat(',')) L.push(this.assign()); return { t: 'seq', L, line: a.line }; }
    arrow() {
        // is it (a, b) => or a => ?
        const k = this.k;
        if (k.t === 'id' && this.T[this.i + 1].v === '=>' && this.T[this.i + 1].t === 'op') { this.i += 2; return [{ p: { t: 'pid', n: k.v }, rest: false, d: null }]; }
        if (!this.is('(')) return null;
        let d = 0, j = this.i;
        for (; j < this.T.length; j++) { const q = this.T[j]; if (q.t !== 'op') continue; if (q.v === '(' || q.v === '[' || q.v === '{') d++; else if (q.v === ')' || q.v === ']' || q.v === '}') { if (!--d) break; } }
        const z = this.T[j + 1];
        if (!z || z.t !== 'op' || z.v !== '=>') return null;
        const p = this.params();
        this.need('=>');
        return p;
    }
    assign() {
        if (++this.deep > 200) this.err('Too deep');
        try {
            const line = this.k.line;
            if (this.is('async')) this.err('async is not known here');
            const p = this.arrow();
            if (p) { const b = this.is('{') ? this.block().b : [{ t: 'ret', e: this.assign(), line }]; return { t: 'fn', n: '', p, b, arrow: true, line }; }
            const a = this.cond(), k = this.k;
            if (k.t === 'op' && /^(=|\+=|-=|\*=|\/=|%=|\*\*=|<<=|>>=|>>>=|&=|\|=|\^=|&&=|\|\|=|\?\?=)$/.test(k.v)) {
                this.i++;
                const to = k.v === '=' ? this.target(a) : a;
                if (!/^(id|mem|parr|pobj)$/.test(to.t)) this.err('That cannot be given a value');
                return { t: 'set', op: k.v.slice(0, -1), a: to, b: this.assign(), line };
            }
            return a;
        } finally { this.deep--; }
    }
    /** [a, b] = ... and { a } = ... : what was read as a value is a pattern. */
    target(a) {
        if (a.t === 'arr') return { t: 'parr', a: a.L.map((q) => (q ? { p: this.target(q.t === 'spread' ? q.e : q.t === 'set' ? q.a : q), rest: q.t === 'spread', d: q.t === 'set' ? q.b : null } : null)) };
        if (a.t === 'obj') return { t: 'pobj', a: a.L.map((q) => ({ n: q.n, p: this.target(q.e || q.v), rest: !!q.spread, d: null })) };
        return a;
    }
    cond() { const c = this.binary(0); if (!this.eat('?')) return c; const a = this.assign(); this.need(':'); return { t: 'cond', c, a, b: this.assign(), line: c.line }; }
    binary(min) {
        let a = this.unary();
        for (;;) {
            const k = this.k, p = k.t === 'op' || k.v === 'in' || k.v === 'instanceof' ? BIN[k.v] : 0;
            if (!p || p <= min) return a;
            this.i++;
            a = { t: /^(&&|\|\||\?\?)$/.test(k.v) ? 'logic' : 'bin', op: k.v, a, b: this.binary(k.v === '**' ? p - 1 : p), line: k.line };
        }
    }
    unary() {
        const k = this.k;
        if (++this.deep > 200) this.err('Too deep');
        try {
            if (k.t === 'op' && /^(!|-|\+|~)$/.test(k.v) || k.t === 'key' && /^(typeof|void|delete)$/.test(k.v)) { this.i++; return { t: 'un', op: k.v, a: this.unary(), line: k.line }; }
            if (this.is('++') || this.is('--')) { this.i++; const a = this.unary(); return { t: 'step', a, by: k.v === '++' ? 1 : -1, pre: true, line: k.line }; }
            if (this.is('await')) this.err('await is not known here');
            const a = this.post(this.atom());
            if ((this.is('++') || this.is('--')) && !this.T[this.i - 1].nl) { const q = this.T[this.i++]; return { t: 'step', a, by: q.v === '++' ? 1 : -1, line: q.line }; }
            return a;
        } finally { this.deep--; }
    }
    args() { const a = []; this.need('('); while (!this.eat(')')) { a.push(this.eat('...') ? { t: 'spread', e: this.assign() } : this.assign()); if (!this.is(')')) this.need(','); } return a; }
    post(a, call = true) {
        for (;;) {
            const line = this.k.line;
            if (this.eat('.')) a = { t: 'mem', o: a, k: { t: 'val', v: this.word() }, line };
            else if (this.eat('?.')) { if (this.is('(')) a = { t: 'call', f: a, a: this.args(), opt: true, line }; else if (this.eat('[')) { a = { t: 'mem', o: a, k: this.expr(), opt: true, line }; this.need(']'); } else a = { t: 'mem', o: a, k: { t: 'val', v: this.word() }, opt: true, line }; } else if (this.eat('[')) { a = { t: 'mem', o: a, k: this.expr(), line }; this.need(']'); } else if (call && this.is('(')) a = { t: 'call', f: a, a: this.args(), line };
            else return a;
        }
    }
    atom() {
        const k = this.k, line = k.line;
        this.i++;
        if (k.t === 'num' || k.t === 'str') return { t: 'val', v: k.v, line };
        if (k.t === 'id') return { t: 'id', n: k.v, line };
        if (k.t === 'tpl') return { t: 'tpl', L: k.v.map((q) => { if (typeof q === 'string') return { t: 'val', v: q }; const r = new Reader(q), e = r.expr(); if (r.k.t !== 'end') r.err('Something is wrong inside ${ }'); return e; }), line };
        if (k.t === 'op') {
            if (k.v === '(') { const e = this.expr(); this.need(')'); return e; }
            if (k.v === '[') { const L = []; while (!this.eat(']')) { if (this.eat(',')) { L.push(null); continue; } L.push(this.eat('...') ? { t: 'spread', e: this.assign() } : this.assign()); if (!this.is(']')) this.need(','); } return { t: 'arr', L, line }; }
            if (k.v === '{') {
                const L = [];
                while (!this.eat('}')) {
                    if (this.eat('...')) L.push({ spread: true, e: this.assign() });
                    else {
                        const q = this.k, nx = this.T[this.i + 1];
                        if ((q.v === 'get' || q.v === 'set') && nx.t !== 'op') this.err('get and set only work in a class here');
                        let n = null, c = null;
                        if (this.eat('[')) { c = this.assign(); this.need(']'); } else if (q.t === 'str' || q.t === 'num') { n = String(q.v); this.i++; } else n = this.word();
                        if (this.is('(')) L.push({ n, c, v: this.func(n) }); else if (this.eat(':')) L.push({ n, c, v: this.assign() }); else { if (q.t !== 'id' && RESERVED.has(q.v)) this.err(`Expected : but found ${this.k.v}`); L.push({ n, v: { t: 'id', n, line } }); if (this.eat('=')) this.assign(); }
                    }
                    if (!this.is('}')) this.need(',');
                }
                return { t: 'obj', L, line };
            }
        }
        if (k.t === 'key') {
            switch (k.v) {
                case 'true': return { t: 'val', v: true }; case 'false': return { t: 'val', v: false }; case 'null': return { t: 'val', v: null }; case 'undefined': return { t: 'val', v: undefined };
                case 'this': return { t: 'this', line }; case 'function': { const n = this.is('(') ? '' : this.name(); return { ...this.func(n), line, own: n }; }
                case 'class': return { ...this.klass(this.is('{') || this.is('extends') ? '' : this.name()), line };
                case 'super': if (this.is('(')) return { t: 'super', a: this.args(), line }; this.need('.'); return { t: 'supm', k: this.word(), line };
                case 'new': { let f = this.atom(); f = this.post(f, false); return { t: 'new', f, a: this.is('(') ? this.args() : [], line }; }
                default: if (!RESERVED.has(k.v)) return { t: 'id', n: k.v, line };
            }
        }
        this.i--;
        return this.err(k.t === 'end' ? 'It stops in the middle of something' : `Did not expect ${k.v} here`);
    }
}

// ---- running --------------------------------------------------------------------------------------------------------------
class Env {
    constructor(up) { this.up = up; this.v = new Map(); this.fixed = null; }
    find(n) { for (let e = this; e; e = e.up) if (e.v.has(n)) return e; return null; }
}
const SKIP = Symbol('skip');            // (a?.b.c: there was no a, so the rest is left alone)
const GO = { go: true }, STOP = { stop: true };
const isObj = (v) => v !== null && typeof v === 'object';
const plain = (v) => isObj(v) && !Array.isArray(v) && !(v instanceof Fn) && !(v instanceof Host) && !(v instanceof MapBox) && !(v instanceof SetBox) && !(v instanceof DateBox);
export function show(v, d = 0) {
    if (typeof v === 'string') return v;
    if (v === null || typeof v !== 'object') return String(v);
    if (Array.isArray(v)) return d > 4 ? '...' : v.slice(0, 2000).map((q) => (q === null || q === undefined ? '' : show(q, d + 1))).join(',');
    if (v instanceof Fn) return `function ${v.name}`;
    if (v instanceof DateBox) return String(v.d);
    if (plain(v) && v[CLASS] && v[CLASS].err) return `${v.name}: ${v.message}`;
    return '[object]';
}
const num = (v) => (typeof v === 'number' ? v : v === null ? 0 : v instanceof DateBox ? +v.d : isObj(v) ? (Array.isArray(v) && v.length < 2 ? Number(show(v)) : NaN) : Number(v));
const key = (v) => (typeof v === 'string' ? v : show(v));

export class Script {
    /** `globals`: what a page's script can see besides the language's own things. */
    constructor(globals = {}) {
        this.top = new Env(null);
        this.left = 0; this.deep = 0; this.busy = 0;
        this.onGlobal = null;               // (name, value): true if giving one of the page's own names a value did something
        for (const [k, v] of Object.entries({ ...this.own(), ...globals })) this.top.v.set(k, v);
        this.main = new Env(this.top);
    }
    err(m, line) { throw new ScriptError(m, line || this.line); }
    /** Runs a page's script, or the text of an onclick (with `self` as this and names in `extra`). */
    run(text, extra = null, self = undefined) {
        const b = new Reader(words(String(text))).all();
        return this.turn(() => {
            const env = extra ? new Env(this.main) : this.main;
            if (extra) for (const [k, v] of Object.entries(extra)) env.v.set(k, v);
            const r = this.body(b, env, { self, vars: env });
            return r && r.ret ? r.v : undefined;
        });
    }
    call(f, args = [], self = undefined) { return this.turn(() => this.invoke(f, self, args)); }
    turn(f) {
        // (something it did itself, like click(), counts towards the same steps)
        const deep = this.deep;
        if (!this.busy++) this.left = STEPS;
        try { return f(); } catch (e) {
            if (e instanceof Thrown) throw new ScriptError(`Not caught: ${show(e.v)}`, e.line);
            if (e instanceof ScriptError) throw e;
            throw new ScriptError(e instanceof RangeError ? 'It goes too deep' : e.message, this.line);
        } finally { this.busy--; this.deep = deep; }
    }
    tick() { if (--this.left < 0) this.err('It went on too long, so it was stopped'); }
    invoke(f, self, args, line) {
        if (!(f instanceof Fn)) this.err('That is not a function', line);
        this.tick();
        if (++this.deep > DEEP) { this.err('It calls itself too many times', line); }
        const r = f.call(self, args);
        this.deep--;
        return r;
    }

    // statements: nothing, or { ret, v }, STOP / GO (break, continue), { to, stop }
    body(b, env, cx) {
        for (const s of b) if (s.t === 'fdecl') env.v.set(s.n, this.make(s.f, env, cx));
        for (const s of b) { const r = this.state(s, env, cx); if (r) return r; }
        return null;
    }
    state(s, env, cx) {
        this.tick();
        if (s.line) this.line = s.line;
        switch (s.t) {
            case 'do1': this.ev(s.e, env, cx); return null;
            case 'vars': for (const d of s.d) { if (!d.e && s.kind === 'var' && d.p.t === 'pid' && env.v.has(d.p.n)) continue; const v = d.e ? this.named(d.e, d.p.n, env, cx) : undefined; this.bind(d.p, v, s.kind === 'var' ? cx.vars || env : env, cx, true, s.kind === 'const'); } return null;
            case 'let1': env.v.set(s.n, this.ev(s.e, env, cx)); return null;
            case 'if': return this.true(this.ev(s.c, env, cx)) ? this.state(s.a, env, cx) : s.b ? this.state(s.b, env, cx) : null;
            case 'block': return this.body(s.b, new Env(env), cx);
            case 'ret': return { ret: true, v: s.e ? this.ev(s.e, env, cx) : undefined };
            case 'for': {
                let e = env;
                if (s.a) { e = new Env(env); this.state(s.a, e, cx); }
                for (let first = s.once; ; first = false) {
                    this.tick();
                    if (!first && s.c && !this.true(this.ev(s.c, e, cx))) return null;
                    const r = this.state(s.b, e, cx);
                    if (r && r !== GO) { if (r === STOP) return null; if (!(r.to && !r.stop && r.to === s.label)) return r; }
                    // (each time round has its own copy, for functions made in the loop)
                    if (s.a) { const n = new Env(env); n.v = new Map(e.v); n.fixed = e.fixed; e = n; }
                    if (s.n) this.ev(s.n, e, cx);
                }
            }
            case 'each': {
                const o = this.ev(s.e, env, cx), L = s.how === 'of' ? this.list(o) : Array.isArray(o) ? o.map((q, i) => String(i)) : plain(o) ? Object.keys(o) : [];
                for (const v of L) {
                    this.tick();
                    const e = new Env(env);
                    if (s.kind) this.bind(s.p, v, e, cx, true); else this.put(s.p, v, e, cx);
                    const r = this.state(s.b, e, cx);
                    if (r && r !== GO) { if (r === STOP) return null; if (!(r.to && !r.stop && r.to === s.label)) return r; }
                }
                return null;
            }
            case 'break': return s.n ? { to: s.n, stop: true } : STOP;
            case 'continue': return s.n ? { to: s.n } : GO;
            case 'label': { s.b.label = s.n; const r = this.state(s.b, env, cx); return r && r.to === s.n ? null : r; }
            case 'throw': throw new Thrown(this.ev(s.e, env, cx), s.line);
            case 'try': {
                let r = null;
                const deep = this.deep;
                try { r = this.state(s.b, env, cx); } catch (e) {
                    this.deep = deep;
                    if (!s.c || this.left < 0) throw e;
                    const x = new Env(env);
                    if (s.p) this.bind(s.p, e instanceof Thrown ? e.v : this.error(e.message), x, cx, true);
                    r = this.body(s.c.b, x, cx);
                } finally { if (s.f && this.left >= 0) { const q = this.state(s.f, env, cx); if (q) r = q; } }
                return r;
            }
            case 'switch': {
                const v = this.ev(s.e, env, cx), e = new Env(env);
                let at = s.c.findIndex((c) => c.v && this.ev(c.v, e, cx) === v);
                if (at < 0) at = s.c.findIndex((c) => !c.v);
                if (at >= 0) for (const c of s.c.slice(at)) { const r = this.body(c.b, e, cx); if (r) return r === STOP ? null : r; }
                return null;
            }
            default: return null;
        }
    }
    true(v) { return !!v; }
    named(e, n, env, cx) { const v = this.ev(e, env, cx); if (v instanceof Fn && !v.name && n && (e.t === 'fn' || e.t === 'class')) v.name = n; return v; }
    /** Takes a value apart into names. */
    bind(p, v, env, cx, fresh, fixed = false) {
        if (p.t === 'pid') { env.v.set(p.n, v); if (fixed) (env.fixed = env.fixed || new Set()).add(p.n); return; }
        const to = (q, x) => { if (x === undefined && q.d) x = this.ev(q.d, env, cx); if (fresh) this.bind(q.p, x, env, cx, true, fixed); else this.put(q.p, x, env, cx); };
        if (p.t === 'parr') { const L = this.list(v); p.a.forEach((q, i) => { if (q) to(q, q.rest ? L.slice(i) : L[i]); }); return; }
        if (p.t === 'pobj') {
            if (v === null || v === undefined) this.err(`Cannot take ${v} apart`);
            const seen = [];
            for (const q of p.a) { if (q.rest) { const r = obj(); if (plain(v)) for (const k of Object.keys(v)) if (!seen.includes(k)) r[k] = v[k]; to(q, r); } else { seen.push(q.n); to(q, this.get(v, q.n)); } }
        }
    }
    put(a, v, env, cx) {
        if (a.t === 'id' || a.t === 'pid') {
            const e = env.find(a.n);
            if ((!e || e === this.top) && this.onGlobal && this.onGlobal(a.n, v)) return;
            if (!e) { this.main.v.set(a.n, v); return; }
            if (e.fixed && e.fixed.has(a.n)) this.err(`${a.n} is a const: it cannot change`, a.line);
            if (e === this.top) this.main.v.set(a.n, v); else e.v.set(a.n, v);
        } else if (a.t === 'mem') this.set(this.ev(a.o, env, cx), this.ev(a.k, env, cx), v, a.line);
        else if (a.t === 'parr' || a.t === 'pobj') this.bind(a, v, env, cx, false);
        else this.err('That cannot be given a value', a.line);
    }
    list(v) {
        if (Array.isArray(v)) return v;
        if (typeof v === 'string') return [...v];
        if (v instanceof SetBox) return [...v.s];
        if (v instanceof MapBox) return [...v.m].map((e) => [...e]);
        return this.err('That is not a list');
    }
    spread(L, env, cx) { const out = []; for (const a of L) { if (a === null) out.push(undefined); else if (a.t === 'spread') { for (const q of this.list(this.ev(a.e, env, cx))) out.push(q); if (out.length > MANY) this.err('That list is too long'); } else out.push(this.ev(a, env, cx)); } return out; }

    ev(e, env, cx) {
        switch (e.t) {
            case 'val': return e.v;
            case 'id': { const x = env.find(e.n); if (!x) this.err(`There is no ${e.n}`, e.line); return x.v.get(e.n); }
            case 'this': return cx.self;
            case 'tpl': { let s = ''; for (const q of e.L) s += show(this.ev(q, env, cx)); return this.text(s); }
            case 'arr': return this.spread(e.L, env, cx);
            case 'obj': { const o = obj(); for (const q of e.L) { if (q.spread) { const v = this.ev(q.e, env, cx); if (plain(v)) for (const k of Object.keys(v)) o[k] = v[k]; else if (Array.isArray(v)) v.forEach((x, i) => { o[i] = x; }); } else { const k = q.c ? key(this.ev(q.c, env, cx)) : q.n; o[k] = this.named(q.v, k, env, cx); } } return o; }
            case 'fn': return this.make(e, env, cx);
            case 'class': return this.klass(e, env, cx);
            case 'seq': { let v; for (const q of e.L) v = this.ev(q, env, cx); return v; }
            case 'cond': return this.ev(this.ev(e.c, env, cx) ? e.a : e.b, env, cx);
            case 'logic': { const a = this.ev(e.a, env, cx); return (e.op === '&&' ? a : e.op === '||' ? !a : a === null || a === undefined) ? this.ev(e.b, env, cx) : a; }
            case 'un': {
                if (e.op === 'typeof') { if (e.a.t === 'id' && !env.find(e.a.n)) return 'undefined'; const v = this.ev(e.a, env, cx); return v instanceof Fn ? 'function' : typeof v; }
                if (e.op === 'delete') { if (e.a.t === 'mem') { const o = this.ev(e.a.o, env, cx), k = key(this.ev(e.a.k, env, cx)); if (plain(o)) delete o[k]; } return true; }
                const v = this.ev(e.a, env, cx);
                return e.op === '!' ? !v : e.op === '-' ? -num(v) : e.op === '+' ? num(v) : e.op === '~' ? ~num(v) : undefined;
            }
            case 'step': { const v = num(this.ev(e.a, env, cx)); this.put(e.a, v + e.by, env, cx); return e.pre ? v + e.by : v; }
            case 'bin': return this.sum(e.op, this.ev(e.a, env, cx), this.ev(e.b, env, cx), e.line);
            case 'set': {
                if (!e.op) { const v = this.named(e.b, e.a.n, env, cx); this.put(e.a, v, env, cx); return v; }
                const a = this.ev(e.a, env, cx);
                if (e.op === '&&' || e.op === '||' || e.op === '??') { if (e.op === '&&' ? !a : e.op === '||' ? a : a !== null && a !== undefined) return a; const v = this.ev(e.b, env, cx); this.put(e.a, v, env, cx); return v; }
                const v = this.sum(e.op, a, this.ev(e.b, env, cx), e.line);
                this.put(e.a, v, env, cx);
                return v;
            }
            case 'mem': case 'call': { const v = this.chain(e, env, cx); return v === SKIP ? undefined : v; }
            case 'supm': { const c = cx.home && cx.home.up; const m = c && this.method(c, e.k); return m ? new Fn((_, a) => m.call(cx.self, a), e.k) : undefined; }
            case 'super': { const c = cx.home && cx.home.up; if (!c) this.err('There is nothing above this class', e.line); c.build(cx.self, this.spread(e.a, env, cx)); this.fields(cx.home, cx.self); return undefined; }
            case 'new': {
                const c = this.ev(e.f, env, cx), a = this.spread(e.a, env, cx);
                if (!(c instanceof Fn)) this.err(`${this.nameOf(e.f)} cannot be made with new`, e.line);
                if (c.create) return c.create(a);
                // (an ordinary function used as a class)
                const o = obj();
                o[CLASS] = c.shape = c.shape || { fn: c, m: c.props && c.props.prototype ? c.props.prototype : obj(), up: null };
                const r = this.invoke(c, o, a, e.line);
                return isObj(r) ? r : o;
            }
            default: return this.err('That is not known here', e.line);
        }
    }
    link(e, env, cx) { return e.t === 'mem' || e.t === 'call' ? this.chain(e, env, cx) : this.ev(e, env, cx); }
    /** A member or a call, or SKIP. */
    chain(e, env, cx) {
        if (e.t === 'mem') { const o = this.link(e.o, env, cx); if (o === SKIP || (e.opt && (o === null || o === undefined))) return SKIP; return this.get(o, this.ev(e.k, env, cx), e.line, e.o); }
        let self, f;
        if (e.f.t === 'mem') { self = this.link(e.f.o, env, cx); if (self === SKIP || (e.f.opt && (self === null || self === undefined))) return SKIP; f = this.get(self, this.ev(e.f.k, env, cx), e.line, e.f.o); } else if (e.f.t === 'supm') { f = this.ev(e.f, env, cx); self = cx.self; } else { f = this.link(e.f, env, cx); if (f === SKIP) return SKIP; }
        if (e.opt && (f === null || f === undefined)) return SKIP;
        if (!(f instanceof Fn)) this.err(`${this.nameOf(e.f)} is not a function`, e.line);
        const a = this.spread(e.a, env, cx);
        this.line = e.line;
        return this.invoke(f, self, a, e.line);
    }
    nameOf(e) { return e.t === 'id' ? e.n : e.t === 'mem' && e.k.t === 'val' ? `${this.nameOf(e.o)}.${e.k.v}` : e.t === 'this' ? 'this' : 'that'; }
    text(s) { if (s.length > LONG) this.err('That text is too long'); return s; }
    sum(op, a, b, line) {
        switch (op) {
            case '+': return typeof a === 'number' && typeof b === 'number' ? a + b : typeof a === 'string' || typeof b === 'string' || isObj(a) || isObj(b) ? this.text(show(a) + show(b)) : num(a) + num(b);
            case '-': return num(a) - num(b); case '*': return num(a) * num(b); case '/': return num(a) / num(b); case '%': return num(a) % num(b); case '**': return num(a) ** num(b);
            case '===': return a === b; case '!==': return a !== b;
            case '==': return this.same(a, b); case '!=': return !this.same(a, b);
            case '<': return typeof a === 'string' && typeof b === 'string' ? a < b : num(a) < num(b); case '>': return typeof a === 'string' && typeof b === 'string' ? a > b : num(a) > num(b);
            case '<=': return typeof a === 'string' && typeof b === 'string' ? a <= b : num(a) <= num(b); case '>=': return typeof a === 'string' && typeof b === 'string' ? a >= b : num(a) >= num(b);
            case '&': return num(a) & num(b); case '|': return num(a) | num(b); case '^': return num(a) ^ num(b); case '<<': return num(a) << num(b); case '>>': return num(a) >> num(b); case '>>>': return num(a) >>> num(b);
            case 'in': return Array.isArray(b) ? +a >= 0 && +a < b.length : plain(b) ? Object.prototype.hasOwnProperty.call(b, key(a)) : false;
            case 'instanceof': if (!(b instanceof Fn)) this.err('instanceof needs a class', line); if (b.test) return b.test(a); for (let c = plain(a) ? a[CLASS] : null; c; c = c.up) if (c.fn === b) return true; return false;
            default: return this.err(`${op} is not known here`, line);
        }
    }
    same(a, b) { if (a === b) return true; if ((a === null || a === undefined) && (b === null || b === undefined)) return true; if (a === null || a === undefined || b === null || b === undefined || (isObj(a) && isObj(b))) return false; if (isObj(a)) a = show(a); if (isObj(b)) b = show(b); return typeof a === typeof b ? a === b : num(a) === num(b); }

    make(f, env, cx) {
        const fn = new Fn(null, f.n || '');
        fn.call = (self, args) => {
            const e = new Env(env), c = f.arrow ? { self: cx.self, home: cx.home, vars: e } : { self, home: fn.home || cx.home, vars: e };
            if (f.own) e.v.set(f.own, fn);
            if (!f.arrow) e.v.set('arguments', args);
            f.p.forEach((p, i) => { let v = p.rest ? args.slice(i) : args[i]; if (v === undefined && p.d) v = this.ev(p.d, e, c); this.bind(p.p, v, e, c, true); });
            const r = this.body(f.b, e, c);
            return r && r.ret ? r.v : undefined;
        };
        return fn;
    }
    klass(k, env, cx) {
        const above = k.up ? this.ev(k.up, env, cx) : null, fn = new Fn(() => this.err(`${k.n || 'A class'} has to be made with new`), k.n);
        if (k.up && !(above instanceof Fn && (above.shape || above.create))) this.err('That cannot be built on', k.line);
        const shape = { fn, m: obj(), get: obj(), set: obj(), up: above ? above.shape || null : null, fields: [], err: !!(above && above.shape && above.shape.err), build: null };
        let make = null;
        for (const m of k.m) {
            if (m.field) { if (m.st) (fn.props = fn.props || obj())[m.name] = m.e ? this.ev(m.e, env, { self: fn }) : undefined; else shape.fields.push([m.name, m.e, env]); continue; }
            const f = this.make(m.f, env, cx);
            f.home = shape;
            if (m.st) (fn.props = fn.props || obj())[m.name] = f; else if (m.name === 'constructor') make = f; else if (m.acc) shape[m.acc][m.name] = f; else shape.m[m.name] = f;
        }
        shape.build = (o, args) => {
            if (!shape.up) this.fields(shape, o);
            if (make) this.invoke(make, o, args); else if (shape.up) { shape.up.build(o, args); this.fields(shape, o); }
        };
        fn.shape = shape;
        fn.create = (args) => { const o = obj(); o[CLASS] = shape; shape.build(o, args); return o; };
        return fn;
    }
    fields(shape, o) { for (const [n, e, env] of shape.fields) o[n] = e ? this.ev(e, env, { self: o, home: shape }) : undefined; }
    method(c, k) { for (; c; c = c.up) if (k in c.m) return c.m[k]; return null; }

    // ---- members -----------------------------------------------------------------------------------------------------------------
    get(o, k, line, of = null) {
        if (o === null || o === undefined) this.err(`${of ? this.nameOf(of) : 'That'} is ${o}: it has no ${key(k)}`, line);
        if (Array.isArray(o)) { if (typeof k === 'number') return o[k]; k = key(k); if (k === 'length') return o.length; if (/^\d+$/.test(k)) return o[+k]; return this.member(ARRAY, k); }
        if (typeof o === 'string') { if (typeof k === 'number') return o[k]; k = key(k); if (k === 'length') return o.length; if (/^\d+$/.test(k)) return o[+k]; return this.member(STRING, k); }
        k = key(k);
        if (o instanceof Host) return o.get(k);
        if (o instanceof Fn) { if (o.props && k in o.props) return o.props[k]; for (let c = o.shape && o.shape.up; c; c = c.up) if (c.fn.props && k in c.fn.props) return c.fn.props[k]; if (k === 'name') return o.name; if (k === 'prototype') { o.props = o.props || obj(); return o.props.prototype = o.shape ? o.shape.m : obj(); } return this.member(FUNC, k); }
        if (o instanceof MapBox) return k === 'size' ? o.m.size : this.member(MAP, k);
        if (o instanceof SetBox) return k === 'size' ? o.s.size : this.member(SET, k);
        if (o instanceof DateBox) return this.member(DATE, k);
        if (typeof o === 'number') return this.member(NUMBER, k);
        if (typeof o === 'boolean') return k === 'toString' ? new Fn((s) => String(s)) : undefined;
        if (k in o) return o[k];
        for (let c = o[CLASS]; c; c = c.up) { if (c.get && k in c.get) return this.invoke(c.get[k], o, []); if (k in c.m) return c.m[k]; }
        if (k === 'constructor' && o[CLASS]) return o[CLASS].fn;
        return this.member(OBJECT, k);
    }
    member(T, k) { const f = Object.prototype.hasOwnProperty.call(T, k) ? T[k] : null; return f ? new Fn((self, a) => { const r = f(self, a, this); if (typeof r === 'string') this.text(r); else if (Array.isArray(r) && r.length > MANY) this.err('That list is too long'); return r; }, k) : undefined; }
    set(o, k, v, line) {
        if (o === null || o === undefined) this.err(`Cannot put ${key(k)} on ${o}`, line);
        if (o instanceof Host) { o.set(key(k), v); return; }
        if (Array.isArray(o)) {
            const i = typeof k === 'number' ? k : key(k) === 'length' ? -1 : Number(key(k));
            if (i === -1 && key(k) === 'length') { const n = num(v); if (n >= 0 && n <= o.length) o.length = n; return; }
            if (!Number.isInteger(i) || i < 0) return;
            if (i > MANY) this.err('That list is too long', line);
            o[i] = v; return;
        }
        if (o instanceof Fn) { o.props = o.props || obj(); o.props[key(k)] = v; return; }
        if (!plain(o)) return;
        k = key(k);
        for (let c = o[CLASS]; c; c = c.up) if (c.set && k in c.set) { this.invoke(c.set[k], o, [v]); return; }
        o[k] = v;
    }
    error(m, name = 'Error') { const o = obj({ message: m, name }); o[CLASS] = this.errs[name].shape; return o; }

    // ---- what the language comes with ---------------------------------------------------------------------------------------------
    own() {
        const M = {}, N = (f, n) => native(f, n);
        for (const k of ['abs', 'acos', 'asin', 'atan', 'atan2', 'cbrt', 'ceil', 'cos', 'exp', 'floor', 'hypot', 'log', 'log10', 'log2', 'max', 'min', 'pow', 'random', 'round', 'sign', 'sin', 'sqrt', 'tan', 'trunc']) M[k] = N((...a) => Math[k](...a.map(num)), k);
        const make = (name, call, create, props = {}, test = null) => { const f = new Fn((s, a) => call(...a), name); f.create = create; f.props = obj(props); f.test = test; return f; };
        this.errs = {};
        for (const n of ['Error', 'TypeError', 'RangeError']) {
            const f = new Fn((s, a) => this.error(show(a[0] === undefined ? '' : a[0]), n), n);
            f.shape = { fn: f, m: obj(), up: n === 'Error' ? null : this.errs.Error.shape, err: true, fields: [], build: (o, a) => { o.message = show(a[0] === undefined ? '' : a[0]); o.name = n; } };
            f.create = (a) => this.error(show(a[0] === undefined ? '' : a[0]), n);
            this.errs[n] = f;
        }
        const own = (o) => (plain(o) ? Object.keys(o) : Array.isArray(o) ? o.map((q, i) => String(i)) : []);
        const list = (n) => { n = num(n); if (!(n >= 0 && n <= MANY)) this.err('That list is too long'); return new Array(Math.floor(n)).fill(undefined); };
        return {
            ...this.errs, NaN, Infinity, Math: obj({ ...M, PI: Math.PI, E: Math.E, SQRT2: Math.SQRT2 }),
            parseInt: N((s, r) => parseInt(show(s), r === undefined ? 10 : num(r))), parseFloat: N((s) => parseFloat(show(s))), isNaN: N((v) => Number.isNaN(num(v))), isFinite: N((v) => Number.isFinite(num(v))),
            encodeURIComponent: N((s) => { try { return encodeURIComponent(show(s)); } catch (e) { return ''; } }), decodeURIComponent: N((s) => { try { return decodeURIComponent(show(s)); } catch (e) { return show(s); } }),
            Number: make('Number', (v) => (v === undefined ? 0 : num(v)), null, { isInteger: N((v) => Number.isInteger(v)), isFinite: N((v) => Number.isFinite(v)), isNaN: N((v) => Number.isNaN(v)), parseFloat: N((s) => parseFloat(show(s))), parseInt: N((s, r) => parseInt(show(s), r || 10)), MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER, EPSILON: Number.EPSILON }),
            String: make('String', (v) => (v === undefined ? '' : show(v)), null, { fromCharCode: N((...a) => String.fromCharCode(...a.map(num))), fromCodePoint: N((...a) => a.map((c) => (num(c) >= 0 && num(c) < 0x110000 ? String.fromCodePoint(num(c) | 0) : '')).join('')) }),
            Boolean: N((v) => !!v, 'Boolean'),
            Array: make('Array', (...a) => (a.length === 1 && typeof a[0] === 'number' ? list(a[0]) : a), (a) => (a.length === 1 && typeof a[0] === 'number' ? list(a[0]) : a), { isArray: N((v) => Array.isArray(v)), of: N((...a) => a), from: N((v, f) => { const L = plain(v) ? list(v.length || 0) : this.list(v).slice(); return f ? L.map((q, i) => this.invoke(f, undefined, [q, i])) : L; }) }, (v) => Array.isArray(v)),
            Object: make('Object', () => obj(), () => obj(), { keys: N(own), values: N((o) => own(o).map((k) => o[k])), entries: N((o) => own(o).map((k) => [k, o[k]])), assign: N((o, ...L) => { for (const q of L) for (const k of own(q)) this.set(o, k, q[k]); return o; }), freeze: N((o) => o), fromEntries: N((L) => { const o = obj(); for (const e of this.list(L)) o[key(e[0])] = e[1]; return o; }) }, (v) => isObj(v)),
            Map: make('Map', () => this.err('Map has to be made with new'), (a) => { const m = new MapBox(); if (a[0]) for (const e of this.list(a[0])) m.m.set(e[0], e[1]); return m; }, {}, (v) => v instanceof MapBox),
            Set: make('Set', () => this.err('Set has to be made with new'), (a) => { const s = new SetBox(); if (a[0]) for (const e of this.list(a[0])) s.s.add(e); return s; }, {}, (v) => v instanceof SetBox),
            Date: make('Date', () => String(new Date()), (a) => new DateBox(a.length > 1 ? new Date(...a.map(num)) : a.length ? (a[0] instanceof DateBox ? +a[0].d : typeof a[0] === 'number' ? a[0] : show(a[0])) : Date.now()), { now: N(() => Date.now()) }, (v) => v instanceof DateBox),
            JSON: obj({ stringify: N((v, r, sp) => { const s = JSON.stringify(this.bare(v), null, sp === undefined ? undefined : typeof sp === 'number' ? Math.min(8, sp) : show(sp).slice(0, 8)); return s === undefined ? undefined : this.text(s); }), parse: N((s) => { let v; try { v = JSON.parse(show(s)); } catch (e) { throw new Thrown(this.error('That is not JSON'), this.line); } return this.wrap(v); }) })
        };
    }
    /** A script's value as an ordinary one, for JSON. */
    bare(v, d = 0) { if (d > 40) this.err('That goes round in circles'); this.tick(); if (Array.isArray(v)) return v.map((q) => { const r = this.bare(q, d + 1); return r === undefined ? null : r; }); if (v instanceof DateBox) return v.d; if (v instanceof Fn) return undefined; if (isObj(v) && !plain(v)) return {}; if (plain(v)) { const o = Object.create(null); for (const k of Object.keys(v)) o[k] = this.bare(v[k], d + 1); return o; } return v; }
    wrap(v) { if (Array.isArray(v)) return v.map((q) => this.wrap(q)); if (isObj(v)) { const o = obj(); for (const k of Object.keys(v)) o[k] = this.wrap(v[k]); return o; } return v; }
}

// ---- what each kind of thing can do: (it, arguments, vm) --------------------------------------------------------------------------
const n0 = (v, d = 0) => (v === undefined ? d : num(v));
const cb = (vm, f) => { if (!(f instanceof Fn)) vm.err('That needs a function'); return (...a) => vm.invoke(f, undefined, a); };
const search = (vm, v) => { if (isObj(v)) vm.err('Patterns are not known here'); return show(v); };
const STRING = {
    toString: (s) => s, valueOf: (s) => s, charAt: (s, a) => s.charAt(n0(a[0])), charCodeAt: (s, a) => s.charCodeAt(n0(a[0])), codePointAt: (s, a) => s.codePointAt(n0(a[0])), at: (s, a) => s.at(n0(a[0])),
    indexOf: (s, a) => s.indexOf(show(a[0]), n0(a[1])), lastIndexOf: (s, a) => s.lastIndexOf(show(a[0])), includes: (s, a) => s.includes(show(a[0])), startsWith: (s, a) => s.startsWith(show(a[0]), n0(a[1])), endsWith: (s, a) => s.endsWith(show(a[0])),
    slice: (s, a) => s.slice(n0(a[0]), a[1] === undefined ? undefined : num(a[1])), substring: (s, a) => s.substring(n0(a[0]), a[1] === undefined ? undefined : num(a[1])), substr: (s, a) => s.substr(n0(a[0]), a[1] === undefined ? undefined : num(a[1])),
    toUpperCase: (s) => s.toUpperCase(), toLowerCase: (s) => s.toLowerCase(), trim: (s) => s.trim(), trimStart: (s) => s.trimStart(), trimEnd: (s) => s.trimEnd(),
    split: (s, a, vm) => (a[0] === undefined ? [s] : s.split(search(vm, a[0]), a[1] === undefined ? undefined : num(a[1]))), concat: (s, a) => s + a.map((q) => show(q)).join(''), localeCompare: (s, a) => s.localeCompare(show(a[0])),
    repeat: (s, a, vm) => { const n = n0(a[0]); if (!(n >= 0) || s.length * n > LONG) vm.err('That text is too long'); return s.repeat(n); },
    padStart: (s, a) => s.padStart(Math.min(10000, n0(a[0])), a[1] === undefined ? ' ' : show(a[1])), padEnd: (s, a) => s.padEnd(Math.min(10000, n0(a[0])), a[1] === undefined ? ' ' : show(a[1])),
    replace: (s, a, vm) => { const f = search(vm, a[0]), i = s.indexOf(f); return i < 0 ? s : s.slice(0, i) + (a[1] instanceof Fn ? show(vm.invoke(a[1], undefined, [f, i, s])) : show(a[1])) + s.slice(i + f.length); },
    replaceAll: (s, a, vm) => { const f = search(vm, a[0]), L = f ? s.split(f) : [s], w = a[1] instanceof Fn ? show(vm.invoke(a[1], undefined, [f])) : show(a[1]); if (s.length + L.length * w.length > LONG) vm.err('That text is too long'); return L.join(w); }
};
const NUMBER = { toFixed: (n, a) => n.toFixed(Math.max(0, Math.min(20, n0(a[0])))), toString: (n, a) => n.toString(Math.max(2, Math.min(36, n0(a[0], 10)))), toLocaleString: (n) => n.toLocaleString('en-US'), valueOf: (n) => n, toPrecision: (n, a) => n.toPrecision(Math.max(1, Math.min(20, n0(a[0], 6)))) };
const each = (vm, L, f, go) => { const g = cb(vm, f); for (let i = 0; i < L.length; i++) if (go(g(L[i], i, L), L[i], i)) break; };
const flat = (L, d, out, vm) => { for (const q of L) { vm.tick(); if (Array.isArray(q) && d > 0) flat(q, d - 1, out, vm); else out.push(q); } return out; };
const room = (vm, L, n) => { if (L.length + n > MANY) vm.err('That list is too long'); };
const ARRAY = {
    push: (L, a, vm) => { room(vm, L, a.length); return L.push(...a); }, pop: (L) => L.pop(), shift: (L) => L.shift(), unshift: (L, a, vm) => { room(vm, L, a.length); return L.unshift(...a); },
    slice: (L, a) => L.slice(n0(a[0]), a[1] === undefined ? undefined : num(a[1])), splice: (L, a, vm) => { room(vm, L, a.length); return a.length < 2 ? L.splice(n0(a[0])) : L.splice(n0(a[0]), num(a[1]), ...a.slice(2)); },
    concat: (L, a, vm) => { let out = L.slice(); for (const q of a) { room(vm, out, Array.isArray(q) ? q.length : 1); out = out.concat(Array.isArray(q) ? q : [q]); } return out; }, join: (L, a, vm) => { const s = a[0] === undefined ? ',' : show(a[0]); if (L.length * s.length > LONG) vm.err('That text is too long'); return L.map((q) => (q === null || q === undefined ? '' : show(q))).join(s); },
    reverse: (L) => L.reverse(), indexOf: (L, a) => L.indexOf(a[0], n0(a[1])), lastIndexOf: (L, a) => L.lastIndexOf(a[0]), includes: (L, a) => L.includes(a[0]), at: (L, a) => L.at(n0(a[0])), fill: (L, a) => L.fill(a[0], n0(a[1]), a[2] === undefined ? undefined : num(a[2])),
    forEach: (L, a, vm) => { each(vm, L, a[0], () => false); }, map: (L, a, vm) => { const out = []; each(vm, L, a[0], (r) => { out.push(r); }); return out; }, filter: (L, a, vm) => { const out = []; each(vm, L, a[0], (r, q) => { if (r) out.push(q); }); return out; },
    find: (L, a, vm) => { let v; each(vm, L, a[0], (r, q) => { if (r) v = q; return r; }); return v; }, findIndex: (L, a, vm) => { let v = -1; each(vm, L, a[0], (r, q, i) => { if (r) v = i; return r; }); return v; },
    some: (L, a, vm) => { let v = false; each(vm, L, a[0], (r) => { if (r) v = true; return r; }); return v; }, every: (L, a, vm) => { let v = true; each(vm, L, a[0], (r) => { if (!r) v = false; return !r; }); return v; },
    reduce: (L, a, vm) => { const f = cb(vm, a[0]); let i = 0, v = a[1]; if (a.length < 2) { if (!L.length) vm.err('Nothing to add up'); v = L[i++]; } for (; i < L.length; i++) v = f(v, L[i], i, L); return v; },
    sort: (L, a, vm) => { const f = a[0] === undefined ? null : cb(vm, a[0]), S = L.slice().sort(f ? (x, y) => num(f(x, y)) || 0 : (x, y) => { x = show(x); y = show(y); return x < y ? -1 : x > y ? 1 : 0; }); S.forEach((q, i) => { L[i] = q; }); return L; },
    flat: (L, a, vm) => flat(L, Math.min(20, n0(a[0], 1)), [], vm), flatMap: (L, a, vm) => flat(ARRAY.map(L, a, vm), 1, [], vm), keys: (L) => L.map((q, i) => i), entries: (L) => L.map((q, i) => [i, q]), values: (L) => L.slice(), toString: (L) => show(L)
};
const FUNC = { call: (f, a, vm) => vm.invoke(f, a[0], a.slice(1)), apply: (f, a, vm) => vm.invoke(f, a[0], a[1] ? vm.list(a[1]) : []), bind: (f, a, vm) => new Fn((s, b) => vm.invoke(f, a[0], [...a.slice(1), ...b]), f.name) };
const OBJECT = { hasOwnProperty: (o, a) => Object.prototype.hasOwnProperty.call(o, key(a[0])), toString: (o) => show(o) };
const MAP = { get: (m, a) => m.m.get(a[0]), set: (m, a, vm) => { if (m.m.size > MANY) vm.err('That map is too big'); m.m.set(a[0], a[1]); return m; }, has: (m, a) => m.m.has(a[0]), delete: (m, a) => m.m.delete(a[0]), clear: (m) => { m.m.clear(); }, keys: (m) => [...m.m.keys()], values: (m) => [...m.m.values()], entries: (m) => [...m.m].map((e) => [...e]), forEach: (m, a, vm) => { const f = cb(vm, a[0]); for (const [k, v] of [...m.m]) f(v, k, m); } };
const SET = { add: (m, a, vm) => { if (m.s.size > MANY) vm.err('That set is too big'); m.s.add(a[0]); return m; }, has: (m, a) => m.s.has(a[0]), delete: (m, a) => m.s.delete(a[0]), clear: (m) => { m.s.clear(); }, values: (m) => [...m.s], keys: (m) => [...m.s], forEach: (m, a, vm) => { const f = cb(vm, a[0]); for (const v of [...m.s]) f(v, v, m); } };
const DATE = {};
for (const k of ['getTime', 'getFullYear', 'getMonth', 'getDate', 'getDay', 'getHours', 'getMinutes', 'getSeconds', 'getMilliseconds', 'toDateString', 'toTimeString', 'toString', 'valueOf']) DATE[k] = (d) => d.d[k]();
DATE.toISOString = (d) => (Number.isNaN(+d.d) ? 'Invalid Date' : d.d.toISOString());
DATE.toLocaleTimeString = (d) => d.d.toLocaleTimeString('en-US'); DATE.toLocaleDateString = (d) => d.d.toLocaleDateString('en-US'); DATE.toLocaleString = (d) => d.d.toLocaleString('en-US');
