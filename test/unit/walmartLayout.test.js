import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout, findPath, insideFootprint, STORE } from '../../js/game/walmart/walmartLayout.js';
import { PRODUCTS } from '../../js/game/walmart/walmartCatalog.js';

const L = buildLayout();

test('every department can be walked to from both entrances', () => {
    for (const e of L.entrances) {
        for (const a of L.areas) {
            const p = findPath(L.grid, (e.x0 + e.x1) / 2, e.zOut - 3, (a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2);
            assert.ok(p, `${e.name} -> ${a.name}`);
        }
    }
});

test('nearly every product is on a shelf somewhere; fixtures stay inside and off each other', () => {
    const shown = new Set();
    for (const f of L.fixtures) for (const fc of f.faces) for (const lv of fc.levels) for (const b of lv.blocks) shown.add(b.id);
    assert.ok(shown.size >= PRODUCTS.length * 0.98, `${shown.size} of ${PRODUCTS.length} shown`);
    for (const f of L.fixtures) assert.ok(insideFootprint((f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2), `${f.type} ${f.dept} outside`);
    const shelving = L.fixtures.filter((f) => !['rack', 'table'].includes(f.type));
    for (let i = 0; i < shelving.length; i++) for (let j = i + 1; j < shelving.length; j++) {
        const a = shelving[i], b = shelving[j];
        assert.ok(!(a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.z0 < b.z1 - 0.01 && a.z1 > b.z0 + 0.01), `${a.type} ${a.dept} overlaps ${b.type} ${b.dept}`);
    }
});

test('departments against the walls have wall shelving and their names on the wall; gondolas have endcaps', () => {
    const texts = L.wallSigns.map((s) => s.text);
    for (const t of ['ELECTRONICS', 'TOYS', 'PETS', 'DAIRY', 'YOGURT', 'PORK', 'POULTRY', 'BAKERY', 'GARDEN']) assert.ok(texts.includes(t), `${t} on a wall`);
    assert.ok(L.fixtures.filter((f) => f.wallSide).length >= 8);
    assert.equal(L.fixtures.filter((f) => f.type === 'endcap').length, L.fixtures.filter((f) => f.type === 'gondola').length * 2);
    // wall shelving stands against the outer walls
    for (const f of L.fixtures.filter((q) => q.wallSide)) {
        assert.ok(f.z1 > STORE.z1 - 1.5 || f.x0 < STORE.x0 + 1.5 || f.x1 > STORE.x1 - 1.5, `${f.dept} wall run not at a wall`);
    }
});

test('checkouts: staffable lanes and self-checkouts with queue spots', () => {
    const lanes = L.lanes.filter((l) => !l.self), self = L.lanes.filter((l) => l.self);
    assert.ok(lanes.length >= 12 && self.length >= 4);
    for (const l of L.lanes) assert.ok(l.queueAt && l.pay);
});
