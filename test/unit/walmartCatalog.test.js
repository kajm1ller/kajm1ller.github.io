import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS, DEPTS, PRODUCTS_BY_DEPT, WM_FOODS, ringUp, WM_TAX } from '../../js/game/walmart/walmartCatalog.js';

test('about 2000 products, every department stocked, names and ids unique', () => {
    assert.ok(PRODUCTS.length >= 1950 && PRODUCTS.length <= 2100, `${PRODUCTS.length} products`);
    assert.equal(new Set(PRODUCTS.map((p) => p.id)).size, PRODUCTS.length);
    assert.equal(new Set(PRODUCTS.map((p) => p.name)).size, PRODUCTS.length);
    for (const d of Object.keys(DEPTS)) assert.ok(PRODUCTS_BY_DEPT[d].length >= 10, `${d} has ${PRODUCTS_BY_DEPT[d].length}`);
});

test('every product is drawable and priced', () => {
    const shapes = new Set(['box', 'tallbox', 'flatbox', 'can', 'bottle', 'jug', 'jar', 'bag', 'tube', 'carton', 'blister', 'tray', 'loaf', 'produce',
        'folded', 'hanging', 'shoebox', 'bigbox', 'tire', 'bucket', 'case', 'pot', 'ball', 'roll', 'pack', 'pint']);
    for (const p of PRODUCTS) {
        assert.ok(shapes.has(p.shape), `${p.name}: shape ${p.shape}`);
        assert.ok(p.price > 0 && p.price < 2000, `${p.name}: $${p.price}`);
        assert.ok(p.size.every((v) => v > 0.01 && v < 2), `${p.name}: size`);
        assert.ok(Number.isInteger(p.color), `${p.name}: color`);
    }
});

test('foods are drugs.js entries; groceries are not taxed', () => {
    const ids = Object.keys(WM_FOODS);
    assert.ok(ids.length > 400);
    for (const id of ids) {
        const f = WM_FOODS[id];
        assert.ok(f.doses >= 1 && f.method);
        assert.ok(f.food || f.alcohol);
    }
    const milk = PRODUCTS.find((p) => /Whole Milk Gallon/.test(p.name)), tv = PRODUCTS.find((p) => p.dept === 'electronics' && /TV/.test(p.name));
    const r = ringUp([milk.id, tv.id]);
    assert.equal(r.sub, Math.round((milk.price + tv.price) * 100) / 100);
    assert.equal(r.tax, Math.round(tv.price * WM_TAX * 100) / 100);
});
