import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, SETTINGS_KEY, cleanSetting, createSettings } from '../../js/game/settings.js';

const store = (init) => { const m = new Map(init ? [[SETTINGS_KEY, init]] : []); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), raw: () => m.get(SETTINGS_KEY) }; };

test('every setting is well formed and its default is valid', () => {
    assert.equal(new Set(SETTINGS.map((d) => d.key)).size, SETTINGS.length);
    for (const d of SETTINGS) assert.equal(cleanSetting(d, d.def), d.def, d.key);
});

test('turning the police off is saved and comes back next time', () => {
    const st = store(), a = createSettings({ storage: st }), seen = [];
    assert.equal(a.get('police'), true);
    a.on('police', (v) => seen.push(v));
    a.set('police', false);
    a.set('police', false);
    assert.deepEqual(seen, [false], 'told once');
    assert.equal(createSettings({ storage: st }).get('police'), false);
});

test('cheats last for the session only', () => {
    const st = store(), a = createSettings({ storage: st });
    a.set('godMode', true); a.set('fov', 90);
    const b = createSettings({ storage: st });
    assert.equal(b.get('godMode'), false);
    assert.equal(b.get('fov'), 90);
});

test('bad values are clamped or refused, broken storage is ignored', () => {
    const a = createSettings();
    assert.equal(a.set('fov', 500), 110);
    assert.equal(a.set('fov', 'x'), 75);
    assert.equal(a.set('fpsCap', '60'), 60);
    assert.equal(a.set('fpsCap', 61), 0);
    assert.equal(a.set('nope', 1), undefined);
    assert.equal(createSettings({ storage: store('{not json') }).get('fov'), 75);
    assert.equal(createSettings({ storage: store('{"fov":null,"police":"no"}') }).get('police'), true);
});

test('reset puts one tab, or everything, back', () => {
    const st = store(), a = createSettings({ storage: st });
    a.set('fov', 90); a.set('mouseSens', 2);
    a.reset('display');
    assert.equal(a.get('fov'), 75);
    assert.equal(a.get('mouseSens'), 2);
    a.reset();
    assert.equal(a.get('mouseSens'), 1);
    assert.equal(st.raw(), '{}');
});
