import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shotPitch } from '../../js/game/guns.js';
import { keyed, plain } from '../../js/game/ui.js';

test('gunshots: each one pitched a little differently, never far, never like the last', () => {
    const st = [];
    for (let i = 0; i < 4000; i++) st.push(12 * Math.log2(shotPitch('test')));
    assert.ok(st.every((s) => Math.abs(s) <= 1.3001), `${Math.max(...st.map(Math.abs))}`);
    for (let i = 1; i < st.length; i++) assert.ok(Math.abs(st[i] - st[i - 1]) >= 0.349, `${st[i - 1]} then ${st[i]}`);
    assert.ok(st.some((s) => s > 1) && st.some((s) => s < -1));
    assert.ok(Math.abs(st.reduce((a, b) => a + b) / st.length) < 0.1, 'as often up as down');
});

test('prompts: keys drawn as keys, the rest escaped', () => {
    assert.equal(keyed('Flat 2:  (E) Knock   (Click) Try the <door>'),
        'Flat 2:<span class="ui-key">E</span>Knock<span class="ui-key">Click</span>Try the &lt;door&gt;');
    assert.equal(keyed('Play a song ($1)'), 'Play a song ($1)');
});

test('notices: no emoji, hearts and symbols kept', () => {
    assert.equal(plain('🔧 The engine died.'), 'The engine died.');
    assert.equal(plain('⚠️ Tornado warning: take cover'), 'Tornado warning: take cover');
    assert.equal(plain('Bye Imogen ❤️'), 'Bye Imogen ❤️');
    assert.equal(plain('3 tacos × 2 → $9'), '3 tacos × 2 → $9');
});

test('the shared look: every variable used is there', () => {
    const css = readFileSync(new URL('../../styles/game-ui.css', import.meta.url), 'utf8');
    const have = new Set([...css.matchAll(/(--ui-[a-z]+(?:-[a-z]+)*)\s*:/g)].map((m) => m[1]));
    const files = ['game.html', 'styles/game-ui.css', 'js/game/fishingUI.js', 'js/game/guitarUI.js', 'js/game/drumSeqUI.js', 'js/game/weaponWheel.js', 'js/game/walmart/walmartGuns.js', 'js/game/lockpick.js'];
    for (const f of files) for (const m of readFileSync(new URL('../../' + f, import.meta.url), 'utf8').matchAll(/var\((--ui-[a-z-]+)/g)) assert.ok(have.has(m[1]), `${f}: ${m[1]}`);
});
