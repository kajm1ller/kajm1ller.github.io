import test from 'node:test';
import assert from 'node:assert/strict';
import { Dasher, DASH, offerPay, distTo } from '../../js/game/dasher.js';

const store = { name: 'Taco Bell', x: 0, z: 0, box: [-10, -10, 10, 10] };
const make = () => new Dasher({ stores: () => [store], homeNear: () => ({ x: 1000, z: 0 }), rand: () => 0.5 });

test('a full delivery: offer, accept, pick up once ready, drop off, paid, next offer', () => {
    const d = make();
    d.setOnline(true);
    let ev = null;
    for (let i = 0; i < 600 && ev !== 'offer'; i++) ev = d.update(0.1, 50, 0);
    assert.equal(ev, 'offer');
    assert.ok(d.offer.pay >= DASH.MIN_PAY && d.offer.pay < 6, 'payout is small');
    assert.ok(d.accept());
    assert.equal(d.setOnline(false), false, "can't go offline mid order");
    assert.match(d.pickUp(500, 0), /Go to/);
    assert.match(d.pickUp(15, 0), /being made/);
    d.update(DASH.PREP[1], 15, 0);
    assert.equal(d.pickUp(15, 0), null);
    assert.deepEqual(d.target(), { x: 1000, z: 0, label: 'Customer', kind: 'home' });
    assert.ok(d.dropOff(900, 0).why);
    const r = d.dropOff(1003, 0);
    assert.equal(r.pay, d.earned);
    assert.equal(d.deliveries, 1);
    assert.equal(d.state, 'waiting');
});

test('offers run out and only one is up at a time', () => {
    const d = make();
    d.setOnline(true);
    while (d.update(0.5, 0, 0) !== 'offer');
    assert.equal(d.update(DASH.OFFER_TIME + 1, 0, 0), 'expired');
    assert.equal(d.state, 'waiting');
    assert.equal(d.offer, null);
});

test('pay and distance helpers', () => {
    assert.equal(distTo(store, 13, 14), 5);
    assert.equal(offerPay(0, 0, () => 0), DASH.MIN_PAY);
    assert.equal(offerPay(2, 1, () => 0.5) % 0.25, 0);
});
