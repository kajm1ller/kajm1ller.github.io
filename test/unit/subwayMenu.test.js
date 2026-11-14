import test from 'node:test';
import assert from 'node:assert/strict';
import { SANDWICH, SANDWICHES, BREADS, VEGGIES, SAUCES, newOrder, price, describe, orderItems, sizePrice, SUBWAY_FOODS, COMBO, TAX } from '../../js/game/walmart/subwayMenu.js';
import { buildLayout, findPath, SUBWAY_LINE } from '../../js/game/walmart/walmartLayout.js';

test('prices as the Walmart Subway charges them', () => {
    assert.equal(sizePrice(SANDWICH.bmt, false), 6.59);
    assert.equal(sizePrice(SANDWICH.bmt, true), 10.19);
    const o = newOrder('bmt');
    assert.deepEqual(o.sauces, ['Regular Mayonnaise']);
    assert.equal(o.cheese, 'Provolone');
    assert.equal(price(o).sub, 6.59);
    o.foot = true; o.portion = 1; o.extras.push('Bacon'); o.extraCheese = true; o.combo = true;
    const t = price(o);
    assert.equal(t.sub, Math.round((10.19 + 1.65 * 2 + 2.0 * 2 + 1.2 * 2 + COMBO) * 100) / 100);
    assert.equal(t.tax, Math.round(t.sub * TAX * 100) / 100);
});

test('an order turns into food you can eat; it reads like a Subway receipt', () => {
    const o = newOrder('teriyaki');
    o.foot = true; o.toast = 1; o.bread = 'Hearty Multigrain'; o.veggies.Jalapeños = 2; o.combo = true;
    const ids = orderItems(o);
    assert.equal(ids.length, 3);
    for (const id of ids) assert.ok(SUBWAY_FOODS[id], id);
    assert.match(describe(o), /Footlong Sweet Onion Chicken Teriyaki® on toasted Hearty Multigrain/);
    assert.match(describe(o), /extra Jalapeños/);
    assert.ok(SANDWICHES.length >= 20 && BREADS.length === 5 && VEGGIES.length === 10 && SAUCES.length === 12);
});

test('the Subway line is in its own nook and you can walk up to it from the door', () => {
    const L = buildLayout();
    const sub = L.counters.find((c) => c.kind === 'subway');
    assert.ok(sub && sub.own);
    const e = L.entrances.find((q) => q.name === 'Grocery');
    const p = findPath(L.grid, (e.x0 + e.x1) / 2, e.zIn + 3, (SUBWAY_LINE.x0 + SUBWAY_LINE.x1) / 2, SUBWAY_LINE.zf + 1.0);
    assert.ok(p, 'reachable');
});

test('build your own, priced by its meats; toasted to black it comes out burnt', async () => {
    const { CUSTOM_MEAT, BURNT, meatsOf } = await import('../../js/game/walmart/subwayMenu.js');
    const o = newOrder('custom', 'Flatbread', false);
    assert.equal(price(o).sub, 5.29);
    o.extras.push('Turkey', 'Bacon');
    assert.deepEqual(meatsOf(o), ['Turkey', 'Bacon']);
    assert.equal(price(o).sub, Math.round((5.29 + CUSTOM_MEAT * 2) * 100) / 100);
    assert.equal(orderItems(o)[0], 'sub_custom_6');
    o.toast = BURNT;
    assert.equal(orderItems(o)[0], 'sub_burnt_6');
    assert.match(describe(o), /burnt black Flatbread/);
});
