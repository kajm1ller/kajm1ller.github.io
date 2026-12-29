import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import '../../js/game/computers/desktop.js';      // (first: the programs and it import each other)
import { parse, write, walk, textOf } from '../../js/game/computers/pocket/html.js';
import { len, selector, matches } from '../../js/game/computers/pocket/css.js';
import { Script, ScriptError, native } from '../../js/game/computers/pocket/script.js';
import { Page } from '../../js/game/computers/pocket/page.js';
import { labHtml } from '../../js/game/computers/pocket.js';
import * as PAGES from '../../js/game/computers/pages.js';
import { Lab } from '../../js/game/computers/lab.js';
const { atHome } = createRequire(import.meta.url)('../../pageFetch.js');

class Field { constructor(v = '', max = 200) { this.v = v; this.c = v.length; this.max = max; } put(t) { this.v += t; this.c = this.v.length; } key(e) { if (e.key.length === 1) this.put(e.key); return true; } }
const html = (s) => write(parse(s));
function open(source, { w = 800, h = 600, scripts = true, at = 'http://here/', files = {}, went = [], said = [] } = {}) {
    const p = new Page({ html: source, at, scripts, Field, load: (u) => (u in files ? Promise.resolve(files[u]) : Promise.reject(new Error('no'))), go: (u, o) => went.push(o ? [u, o] : u), say: (t) => said.push(t), changed: () => {} });
    p.w = w; p.h = h; p.fresh = true; p.fit();
    return p;
}
const by = (p, id) => [...walk(p.doc)].find((n) => n.a && n.a.id === id);
const at = (p, id) => { const b = p.placeOf(by(p, id)); return [b.x, b.y, b.w, b.h].map((v) => Math.round(v)); };
const run = (code, globals = {}) => new Script(globals).run(code);
const val = (code) => { let out; const vm = new Script({ out: native((v) => { out = v; }) }); vm.run(code); return out; };

test('html: unclosed, stray and nested tags come out as browsers have them', () => {
    assert.equal(html('<p>a<p>b<div>c</div>'), '<p>a</p><p>b</p><div>c</div>');
    assert.equal(html('<ul><li>a<li>b<ul><li>c</ul><li>d</ul>'), '<ul><li>a</li><li>b<ul><li>c</li></ul></li><li>d</li></ul>');
    assert.equal(html('<table><tr><td>a<td>b<tr><td>c</table>x'), '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>x');
    assert.equal(html('a</b> <i>c</i'), 'a <i>c</i>');
    assert.equal(textOf(parse('&lt;b&gt; &amp; &eacute;&#65;&#x42; &nope;')), '<b> & éAB &nope;');
    assert.equal(parse('<a title="x > y" href=z>q</a>').kids[0].a.title, 'x > y');
    assert.equal(parse('<script>if (a < b) "</p>"</script>').kids[0].kids[0].text, 'if (a < b) "</p>"');
    assert.ok(parse('<div>'.repeat(50000)));
});

test('css: lengths, selectors and which rule wins', () => {
    const C = { fs: 20, rem: 16, vw: 1000, vh: 500 };
    assert.equal(len('1.5em', C), 30);
    assert.deepEqual(len('calc(100% - 2 * 10px)', C), { p: 1, x: -20 });
    assert.equal(len('calc((10px + 2rem) / 2)', C), 21);
    assert.equal(len('clamp(10px, 50vw, 300px)', C), 300);
    assert.equal(len('banana', C), undefined);
    const d = parse('<div class="a b"><p id=x>1</p><p>2</p><p data-k="hello">3</p></div>'), P = [...walk(d)].filter((n) => n.tag === 'p');
    const hit = (s) => P.map((n) => +matches(n, selector(s).parts)).join('');
    assert.equal(hit('.a > p'), '111'); assert.equal(hit('p:not(#x)'), '011'); assert.equal(hit('p + p'), '011'); assert.equal(hit('.b p:nth-child(odd)'), '101'); assert.equal(hit('[data-k^=he]'), '001'); assert.equal(hit('span p'), '000');
    assert.equal(selector('p::before'), null);
    const p = open('<style>p{color:red} #x{color:blue} .k{color:green !important} :root{--c:#123456} b{color:var(--c)} i{color:var(--none, tan)} @media (max-width:500px){b{color:pink}} @media print{i{color:lime}}</style><p id=x>a</p><p id=y class=k style="color:black">b</p><b id=b>c</b><i id=i>d</i>');
    const col = (id) => p.styleOf(by(p, id)).color;
    assert.deepEqual(['x', 'y', 'b', 'i'].map(col), ['blue', 'green', '#123456', 'tan']);
    p.w = 400; p.fresh = true; p.fit();
    assert.equal(col('b'), 'pink');
});

test('layout: blocks, margins, floats, flex, grid, tables, positions', () => {
    let p = open('<body style="margin:0"><div id=a style="width:50%;padding:10px;border:1px solid;margin:20px auto;height:40px"></div><div id=b style="margin-top:30px;height:10px"></div>');
    assert.deepEqual(at(p, 'a'), [189, 20, 422, 62]);
    assert.deepEqual(at(p, 'b'), [0, 112, 800, 10], 'the bigger of two margins');
    p = open('<body style="margin:0"><div id=f style="float:right;width:200px;height:100px"></div><p id=t style="margin:0">' + 'word '.repeat(200) + '</p>');
    assert.deepEqual(at(p, 'f'), [600, 0, 200, 100]);
    const L = p.where.get(by(p, 't')).lines;
    assert.ok(L[0].w <= 600 && L[L.length - 1].w <= 800 && L.some((l) => l.w > 600), 'lines are short beside it and long below');
    p = open('<body style="margin:0"><div style="display:flex;gap:10px"><div id=a style="width:100px;height:50px"></div><div id=b style="flex:1"></div><div id=c style="flex:2"></div></div>');
    assert.deepEqual([at(p, 'a'), at(p, 'b'), at(p, 'c')], [[0, 0, 100, 50], [110, 0, 227, 50], [347, 0, 453, 50]]);
    p = open('<body style="margin:0"><div style="display:flex;justify-content:space-between;align-items:center;height:100px"><div id=a style="width:100px;height:20px"></div><div id=b style="width:100px;height:40px"></div></div>');
    assert.deepEqual([at(p, 'a'), at(p, 'b')], [[0, 40, 100, 20], [700, 30, 100, 40]]);
    p = open('<body style="margin:0"><div style="display:grid;grid-template-columns:200px 1fr 1fr;gap:20px"><i id=a>x</i><i id=b>x</i><i id=c>x</i><i id=d style="grid-column:span 2;height:30px">x</i></div>');
    assert.deepEqual([at(p, 'a').slice(0, 1), at(p, 'b')[0], at(p, 'b')[2], at(p, 'c')[0], at(p, 'd')[2]], [[0], 220, 280, 520, 500]);
    p = open('<body style="margin:0"><table id=t cellspacing=0 width=400><tr><td id=a width=100>x<td id=b colspan=2>y<tr><td rowspan=2>1<td>2<td>3<tr><td>4<td id=e>5</table>');
    assert.equal(at(p, 't')[2], 400); assert.equal(at(p, 'a')[2] + at(p, 'b')[2], 400); assert.ok(at(p, 'e')[1] > at(p, 'b')[1]);
    p = open('<body style="margin:0"><div style="position:relative;height:200px;width:300px"><div id=a style="position:absolute;right:10px;bottom:20px;width:50px;height:30px"></div><div id=b style="position:absolute;inset:0"></div></div>');
    assert.deepEqual([at(p, 'a'), at(p, 'b')], [[240, 150, 50, 30], [0, 0, 300, 200]]);
});

test('scripts: the language', () => {
    assert.equal(val('let s = 0; for (let i = 0; i < 5; i++) { if (i === 3) continue; s += i } out(s)'), 7);
    assert.equal(val('const f = (n) => n < 2 ? n : f(n - 1) + f(n - 2); out(f(12))'), 144);
    assert.equal(val('const { a, b: [c, ...d], e = 9 } = { a: 1, b: [2, 3, 4] }; out(`${a}${c}${d.length}${e}`)'), '1229');
    assert.equal(val('let a = 1, b = 2; [a, b] = [b, a]; out(a * 10 + b)'), 21);
    assert.equal(val('class A { n = 1; constructor(x) { this.x = x } get two() { return this.x * 2 } hi() { return "a" + this.n } static make() { return new A(4) } } class B extends A { constructor() { super(5) } hi() { return super.hi() + "b" } } const b = new B(); out([b.hi(), b.two, b instanceof A, A.make().x].join())'), 'a1b,10,true,4');
    assert.equal(val('function P(n) { this.n = n } P.prototype.up = function () { return ++this.n }; const p = new P(3); p.up(); out(p.up())'), 5);
    assert.equal(val('let r = ""; try { null.x } catch (e) { r += e.message } finally { r += "!" } out(r)'), 'null is null: it has no x!'.replace('null is null', 'that is null'));
    assert.equal(val('outer: for (const a of [1, 2, 3]) for (const b of [1, 2, 3]) { if (b === 2) continue outer; if (a === 3) break outer; out(a * 10 + b) }'), 21);
    assert.equal(val('const L = []; for (let i = 0; i < 3; i++) L.push(() => i); out(L.map((f) => f()).join())'), '0,1,2');
    assert.equal(val('switch (3) { case 1: out(1); case 3: out(3); break; default: out(9) }'), 3);
    assert.equal(val('out([3, 1, 2].sort((a, b) => b - a).concat([[0]]).flat().filter(Boolean).reduce((a, b) => a * 10 + b))'), 321);
    assert.equal(val('const m = new Map([["a", 1]]); m.set("b", 2); let s = 0; for (const [k, v] of m) s += v; out(s + new Set([1, 1, 2]).size)'), 5);
    assert.equal(val('out(JSON.stringify(JSON.parse(\'{"a":[1,{"b":null}]}\')))'), '{"a":[1,{"b":null}]}');
    assert.equal(val('var x; if (true) { var x = 4 } out(x ?? 0)'), 4);
    assert.equal(val('let o = { n: { f() { return this.v }, v: 6 } }; out(o?.n?.f() + (o.q?.z.y ?? 1))'), 7);
    assert.throws(() => run('let a = 1;\nlet b = ;'), (e) => e instanceof ScriptError && e.line === 2);
    assert.throws(() => run('const a = 1; a = 2'), /const/);
});

test('scripts: no way out, and no going on for ever', () => {
    const out = ['[].constructor.constructor("return globalThis")()', '"".constructor.constructor("return this")()', '(() => 1).constructor("return process")()', '({}).constructor.constructor("return 1")()', '({}).__proto__.x = 1', '[].__proto__.push = 1', 'process.exit()', 'globalThis.process.exit()', 'eval("1")', 'new Function("return 1")()', 'Math.abs.constructor("return 1")()', 'Object.getPrototypeOf([]).x'];
    for (const s of out) assert.throws(() => run(s), ScriptError, s);
    assert.equal(val('out(typeof [].constructor + typeof "".constructor + typeof (() => 1).constructor + typeof ({}).constructor + typeof (5).constructor)'), 'undefined'.repeat(5));
    run('const o = {}; o.__proto__ = { hacked: 1 }; o["constructor"] = 2; JSON.parse(\'{"__proto__": {"hacked": 1}}\')');
    assert.equal({}.hacked, undefined);
    for (const s of ['while (true) {}', 'for (;;) {}', 'const f = () => f(); f()', 'let s = "ab"; while (true) s += s', 'const a = [1]; while (true) a.push(...a)', '"x".repeat(1e9)', 'new Array(1e9)', 'const a = []; a[1e9] = 1', 'try { while (true) {} } catch (e) { while (true) {} }', 'let o = {}; o.o = o; JSON.stringify(o)', 'const m = [1, 2, 3]; m.map(() => { while (true) {} })']) { const t = Date.now(); assert.throws(() => run(s), ScriptError, s); assert.ok(Date.now() - t < 4000, s); }
    // (setting itself off again and again is still one turn)
    const p = open('<button id=b>x</button><script>const b = document.getElementById("b"); b.onclick = () => {}; while (true) b.click();</script>');
    assert.match(p.errors[0], /too long/);
    const q = open('<script>setInterval(() => { while (true) {} }, 10)</script>');
    for (let i = 1; i < 20; i++) q.step(i);
    assert.equal(q.errors.length, 1, 'and its scripts are over');
});

test('a page: scripts change it, events go up through it, forms are sent', () => {
    const went = [], said = [];
    const p = open(`<title>T</title><div id=box><button id=b>go</button></div><ul id=l></ul>
<form action="find.html"><input name=q id=q value="a b"><input type=checkbox name=c id=c><input type=radio name=r value=1 id=r1 checked><input type=radio name=r value=2 id=r2><select name=s id=s><option value=x>X<option value=y>Y</select><textarea name=t>hi</textarea><button id=go>Send</button></form>
<a id=a href="other.html#z">link</a><p id=late onclick="alert('hey ' + this.id)">p</p>
<script>
  let n = 0;
  document.getElementById('box').addEventListener('click', (e) => { n++; const li = document.createElement('li'); li.textContent = e.target.id + n; li.className = 'k'; document.querySelector('#l').append(li); });
  document.getElementById('c').onchange = (e) => { document.title = 'ticked ' + e.target.checked; };
  setTimeout(() => { document.getElementById('late').style.marginLeft = '33px'; }, 500);
</script>`, { went, said });
    assert.deepEqual(p.errors, []);
    const press = (id) => { const [x, y, w, h] = at(p, id); p.down(x + w / 2, y + h / 2); p.up(x + w / 2, y + h / 2); };
    press('b'); press('b');
    assert.equal(write(by(p, 'l')), '<ul id="l"><li class="k">b1</li><li class="k">b2</li></ul>');
    press('c'); assert.equal(p.title, 'ticked true');
    press('r2'); assert.deepEqual([!!by(p, 'r1').on, by(p, 'r2').on], [false, true]);
    press('late'); assert.deepEqual(said, ['hey late']);
    const x = at(p, 'late')[0]; p.step(1); assert.equal(at(p, 'late')[0], x + 33);
    press('q'); p.key({ key: 'c' }); press('go');
    press('a');
    assert.deepEqual(went, ['http://here/find.html?q=a+bc&c=on&r=2&s=x&t=hi', 'http://here/other.html#z']);
});

test('a page of the real web runs nothing', () => {
    const p = open('<p id=a onclick="alert(1)">x</p><script>document.title = "ran"</script><a id=b href="javascript:alert(1)">y</a>', { scripts: false });
    p.click(by(p, 'a')); p.click(by(p, 'b'));
    assert.equal(p.title, ''); assert.equal(p.vm, undefined);
});

test('the lab\'s own pages lay out and run without an error', async () => {
    for (const [who, set] of Object.entries(PAGES)) for (const [f, text] of Object.entries(set)) {
        assert.ok(text.length < 19000, `${f} fits in the Notepad`);
        if (!/html$/.test(f) || /getContext/.test(text)) continue;       // (canvases need a real browser)
        const p = open(text, { at: `http://www${f.slice(4)}`, files: { 'http://www/look.css': PAGES.WWW['/www/look.css'] } });
        await new Promise((r) => setTimeout(r, 5));
        p.fresh = true; p.fit(); p.step(1);
        assert.deepEqual(p.errors, [], `${who} ${f}`);
        assert.ok(p.title && p.full > 50, f);
    }
    // a lab kept from before gets them, and keeps what was changed
    const old = new Lab().save();
    delete old.pages;
    const w = old.machines['www'], J = JSON.stringify(old);
    assert.ok(w && J.includes('KajNet'));
    const lab = new Lab(), m = new Lab();
    m.machine('www').write('/www/index.html', '# KajNet\nold'); m.machine('www').remove('/www/snake.html'); m.machine('files').write('/www/index.html', '<b>mine</b>');
    const s = m.save(); delete s.pages;
    lab.load(s);
    assert.match(lab.machine('www').read('/www/index.html'), /^<!doctype/); assert.ok(lab.machine('www').read('/www/snake.html')); assert.equal(lab.machine('files').read('/www/index.html'), '<b>mine</b>');
    assert.match(labHtml('# Hi\nsee [[red-01|Mox]] <b>'), /<a href="http:\/\/red-01">Mox<\/a> &lt;b&gt;/);
});

test('the server fetches nothing from its own network for a page of the web', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '192.168.8.1', '172.20.0.1', '169.254.169.254', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'nonsense']) assert.equal(atHome(a), true, a);
    for (const a of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(atHome(a), false, a);
});
