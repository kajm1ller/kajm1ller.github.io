import test from 'node:test';
import assert from 'node:assert/strict';
import { OhioMap, REGION_SCALE, STREET_SCALE } from '../../js/game/ohioMap.js';

// a tiny /ohiomap: one region tile and one street tile round the origin
const DATA = {
    'index.json': { classes: [], regionSize: 32000, streetSize: 4000, bounds: [-100, -100, 100, 100], region: ['0_0'], street: ['0_0', '-1_0'] },
    'state.json': { roads: [{ n: 'I 75', c: 0, p: [0, 0, 3000, 0] }], labels: [], water: [], rivers: [], rails: [], parks: [], woods: [],
        state: [[0, 0, 100, 0, 100, 100]], places: [{ n: 'Bowling Green', k: 1, pop: 30000, x: 10, z: 10 }] },
    'r/0_0.json': { roads: [{ n: 'Wooster Street', c: 3, p: [0, 50, 2000, 50] }], labels: [], water: [], rivers: [], rails: [], parks: [], woods: [] },
    's/0_0.json': { roads: [{ n: 'Brookwood Drive', c: 6, p: [0, 60, 200, 60] }], labels: [{ n: 'Brookwood Drive', c: 6, x: 100, z: 60, a: 0 }],
        water: [[[0, 0, 10, 0, 10, 10]]], rivers: [], rails: [], parks: [], woods: [] },
};

function setup() {
    const asked = [];
    globalThis.fetch = async (url) => {
        const key = String(url).replace('/ohiomap/', '');
        asked.push(key);
        if (!DATA[key]) return { ok: false, status: 404, json: async () => { throw new Error('404'); } };
        return { ok: true, status: 200, json: async () => DATA[key] };
    };
    return asked;
}
/** A 2D context that only counts what's drawn. */
function fakeCtx() {
    const calls = {};
    return new Proxy({ calls }, {
        get(t, k) { if (k === 'calls') return calls; return (...a) => { calls[k] = (calls[k] || 0) + 1; return { width: 10 }; }; },
        set() { return true; },
    });
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('OhioMap draws the state map far out and asks only for tiles that exist at the level in view', async () => {
    const asked = setup();
    const map = await new OhioMap('/ohiomap/').init();
    let arrived = 0;
    map.onTile = () => { arrived++; };
    const ctx = fakeCtx();
    map.draw(ctx, 400, 700, { x: 0, z: 0, scale: REGION_SCALE / 2, rot: 0.1 });
    assert.deepEqual(asked.sort(), ['index.json', 'state.json']);
    assert.ok(ctx.calls.fillText >= 1, 'the place names are written');
    map.draw(ctx, 400, 700, { x: 1000, z: 1000, scale: (REGION_SCALE + STREET_SCALE) / 2, rot: 0.1 });
    await tick(); await tick();
    assert.ok(asked.includes('r/0_0.json') && !asked.some((a) => a.startsWith('s/')), 'region level: region tiles only');
    map.draw(ctx, 400, 700, { x: 100, z: 60, scale: STREET_SCALE * 4, rot: 0.1 });
    await tick(); await tick();
    assert.ok(asked.includes('s/0_0.json'));
    assert.ok(!asked.includes('s/0_1.json'), 'no request for tiles the index does not list');
    assert.ok(arrived >= 2);
});

test('OhioMap.streetNear names the street once its tile is in', async () => {
    setup();
    const map = await new OhioMap('/ohiomap/').init();
    assert.equal(map.streetNear(100, 62, 25), '');   // (asked for, not here yet)
    await tick(); await tick();
    assert.equal(map.streetNear(100, 62, 25), 'Brookwood Drive');
    assert.equal(map.streetNear(100, 400, 25), '');
});
