import test from 'node:test';
import assert from 'node:assert/strict';
import { SNAG_MENU, SNAG_PRICES, snagTotals, routeLeft, SnagService, SNAG_CONFIG, RoadRouter } from '../../js/game/snag.js';
import { DRUGS } from '../../js/game/drugs.js';

test('Snag menu: every item is a real item with a price; galaxy gas comes in flavours', () => {
    for (const c of SNAG_MENU) for (const [id, price] of c.items) {
        assert.ok(DRUGS[id], `${id} is an item`);
        assert.ok(price > 0);
    }
    const gas = SNAG_MENU.find((c) => c.cat === 'Galaxy Gas').items.map(([id]) => id);
    assert.ok(gas.length >= 5 && gas.every((id) => DRUGS[id].method === 'tank' && DRUGS[id].onset + DRUGS[id].peak + DRUGS[id].fade <= 5));
    assert.ok(SNAG_MENU.some((c) => c.items.some(([id]) => DRUGS[id].food)));
});

test('Snag order money and the route left', () => {
    assert.deepEqual(snagTotals({}), { subtotal: 0, fee: 0, total: 0 });
    const t = snagTotals({ frozenpizza: 2, soda: 1 });
    assert.equal(t.subtotal, Math.round((SNAG_PRICES.frozenpizza * 2 + SNAG_PRICES.soda) * 100) / 100);
    assert.equal(t.total, Math.round((t.subtotal + SNAG_CONFIG.FEE) * 100) / 100);
    assert.equal(routeLeft([[0, 0], [3, 4], [3, 10]], 1, 0, 0), 5 + 6);
    assert.equal(routeLeft([[0, 0]], 1, 0, 0), 0);
});

test('Snag order: packed, then a driver on the way, lost drivers replaced', () => {
    const spawned = [];
    const peds = { spawnControlled: (x, z, y) => { const p = { position: { x, y, z }, mesh: { position: { x, y, z }, rotation: { set() {} }, userData: {}, updateMatrixWorld() {} }, ai: {}, state: 'bar', isDead: false }; p.position = p.mesh.position; spawned.push(p); return p; }, removePed() {} };
    const scene = { add() {}, remove() {} };
    const s = new SnagService({ scene, peds, nav: () => null, groundAt: () => 0 });
    const o = s.placeOrder({ frozenpizza: 1 }, { x: 100, z: 0, nx: 1, nz: 0 }, 9.48);
    assert.equal(s.tracking().status, 'packing');
    s.update(SNAG_CONFIG.PACK_TIME + 0.1, null);
    assert.equal(o.status, 'enroute');
    assert.ok(o.driver && o.eta > 0);
    // knocked off: lost, and after a while another comes
    o.driver.ped.state = 'ragdoll';
    s.update(0.016, null);
    assert.equal(o.status, 'lost');
    s.update(11, null);
    assert.equal(o.status, 'enroute');
    assert.ok(spawned.length >= 2);
});

const fakeWorld = () => {
    const peds = { spawnControlled: (x, z, y) => { const p = { mesh: { position: { x, y, z }, rotation: { set() {} }, userData: {}, updateMatrixWorld() {} }, ai: {}, state: 'bar', isDead: false, velocity: { set(a, b, c) { this.x = a; this.z = c; } } }; p.position = p.mesh.position; return p; }, removePed() {} };
    return new SnagService({ scene: { add() {}, remove() {} }, peds, nav: () => null, groundAt: () => 0 });
};

test('Snag hold-up: hands up, a bag of loot dropped, then they run; your own driver drops your order', () => {
    const s = fakeWorld();
    const d = s._spawn(0, 0, [[0, 0], [100, 0]], { door: { x: 100, z: 0 } });
    let robbed = 0, loot = null;
    s.onRobbed = () => robbed++;
    s.onLoot = (l) => { loot = l; };
    assert.ok(s.holdUp(d, 5, 0));
    assert.ok(!s.holdUp(d, 5, 0));                // (once)
    s.update(1.3, null);
    const bag = s.bags.find((b) => b.loot);
    assert.ok(bag && Object.keys(bag.loot.items).length >= 1 && bag.loot.cash > 0);
    s.update(1.0, null);
    assert.ok(d.lost && d.ped.state === 'fleeing' && !s.isSnag(d.ped));
    s.update(0.016, { x: bag.mesh.position.x, y: 0, z: bag.mesh.position.z });
    assert.ok(loot && robbed === 1 && !s.bags.includes(bag));
    // yours: the order comes in the bag
    const o = s.placeOrder({ frozenpizza: 1 }, { x: 50, z: 0, nx: 0, nz: 1 }, 10);
    s.update(SNAG_CONFIG.PACK_TIME + 0.1, null);
    s.holdUp(o.driver, 0, 0);
    s.update(1.3, null);
    assert.equal(o.status, 'robbed');
    assert.ok(s.bags.some((b) => b.order === o));
});

test('Snag road routes: along the roads, kept to the right-hand side', () => {
    // a little L of road: (0,0) - (100,0) - (100,100)
    const nav = { roadNodeX: [0, 100, 100], roadNodeZ: [0, 0, 100], roads: [
        { a: 0, b: 1, halfWidth: 4, pts: new Float32Array([0, 0, 50, 0, 100, 0]) },
        { a: 1, b: 2, halfWidth: 4, pts: new Float32Array([100, 0, 100, 100]) }
    ] };
    const R = new RoadRouter(nav);
    const pts = R.route(2, 3, 98, 97);
    assert.ok(pts && pts.length >= 4);
    // riding along the first road, kept off its middle by 62% of its half width (2.48 m) to the right-hand side
    assert.ok(Math.abs(Math.abs(pts[1][1]) - 4 * 0.62) < 0.01);
    assert.ok(Math.abs(pts[pts.length - 1][1] - 97) < 0.01);       // (it leaves the road beside the destination, not at the junction)
});
