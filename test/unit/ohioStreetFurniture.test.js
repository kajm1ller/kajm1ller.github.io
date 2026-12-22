import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OhioStreetFurniture, FURNITURE } from '../../js/game/ohioStreetFurniture.js';

// a straight 300 m kerb along +x at z = 0 (in decimetres, as baked); frame()'s normal (-dz, dx) = (0, 1): the road is at -z
const kerb = [0, 0, 3000, 0];
const sideOf = (it) => it.z;

test('neighbourhood kerbs get hydrants and mailboxes, all on the far side from the road', () => {
    const F = new OhioStreetFurniture();
    const items = F.plan({ curbs: [kerb] });
    const kinds = new Set(items.map((i) => i.kind));
    assert.ok([...kinds].some((k) => k.startsWith('hydrant')), 'a hydrant');
    assert.ok([...kinds].some((k) => k.startsWith('mailbox')), 'mailboxes');
    assert.ok(!kinds.has('meter'), 'no parking meters out of town');
    for (const it of items) assert.ok(sideOf(it) > 0.3, `${it.kind} at z ${it.z} is off the road`);
    // facing the road: the model's +z (sin yaw, cos yaw) points to -z
    for (const it of items) assert.ok(Math.cos(it.yaw) < -0.5, `${it.kind} faces the road`);
});

test('kerbs by Main Street paving get meters, bins and benches', () => {
    const F = new OhioStreetFurniture();
    const plaza = [];
    for (let x = 0; x <= 3000; x += 100) plaza.push(x, 40, 30);
    // (meters on about 70% of downtown kerbs, by place: try a few kerbs)
    let all = [];
    for (let k = 0; k < 6; k++) all = all.concat(F.plan({ curbs: [[k * 37, k * 5000, 3000 + k * 37, k * 5000]], plazas: [plaza.map((v, i) => (i % 3 === 1 ? v + k * 5000 : v))] }));
    const kinds = new Set(all.map((i) => i.kind));
    for (const k of ['meter', 'litterBin', 'bench']) assert.ok(kinds.has(k), k);
    assert.ok(!all.some((i) => i.kind.startsWith('mailbox')), 'no mailboxes on Main Street');
});

test('the same things in the same places every time; short kerb pieces get nothing', () => {
    const a = new OhioStreetFurniture().plan({ curbs: [kerb] });
    const b = new OhioStreetFurniture().plan({ curbs: [kerb] });
    assert.deepEqual(a, b);
    assert.equal(new OhioStreetFurniture().plan({ curbs: [[0, 0, (FURNITURE.MIN_KERB - 1) * 10, 0]] }).length, 0);
});

test('chunks are dropped further out than they are loaded (no build / drop churn)', () => {
    assert.ok(FURNITURE.DROP > FURNITURE.LOAD + 800 * 0.71);
});
