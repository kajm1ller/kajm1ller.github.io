import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout, findPath, insideFootprint, SERVICE_NOOKS } from '../../js/game/walmart/walmartLayout.js';
import { RX_FOODS, PRESCRIPTIONS } from '../../js/game/walmart/pharmacyRx.js';

test('Customer Service, the Vision Center and the Pharmacy are nooks inside the store you can walk up to', () => {
    const L = buildLayout();
    const e = L.entrances[0];
    for (const [kind, n] of Object.entries(SERVICE_NOOKS)) {
        const c = L.counters.find((q) => q.kind === kind);
        assert.ok(c && c.own, kind);
        for (const [x, z] of [[c.x0, c.z0], [c.x1, c.z1], [c.x0, n.zb + 0.3], [c.x1, n.zb + 0.3]]) assert.ok(insideFootprint(x, z), `${kind} inside the walls`);
        for (const t of [n.serve, n.drop, n.pick, n.consult, n.bp, n.chair].filter(Boolean)) assert.ok(findPath(L.grid, (e.x0 + e.x1) / 2, e.zIn + 3, t.x, t.z), `${kind} reachable`);
    }
    assert.equal(Object.keys(RX_FOODS).length, PRESCRIPTIONS.length);
    for (const d of Object.values(RX_FOODS)) assert.ok(d.food && d.pharmacy && d.heal > 0);
});
