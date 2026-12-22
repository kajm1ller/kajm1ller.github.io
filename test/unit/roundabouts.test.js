import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeRoundabouts, planRoundabout, Roundabouts } from '../../js/game/roundabouts.js';

// a roundabout of radius 16 (ring half width 2.7): a divided approach from the east (entry + exit), a two-way road from
// the north (-z), an exit south
const ROW = [12280, -5710, 160, 27, 1, [
    [0, 0, 1, 33, 1], [200, 200, 2, 33, 0],
    [-1571, -1571, 3, 45, -1],
    [1571, 1571, 2, 45, -1]
]];

test('decode: metres and radians', () => {
    const [rb] = decodeRoundabouts({ roundabouts: [ROW] });
    assert.equal(rb.x, 1228); assert.equal(rb.z, -571); assert.equal(rb.r, 16); assert.equal(rb.half, 2.7);
    assert.equal(rb.legs.length, 4);
    assert.ok(Math.abs(rb.legs[2].ang + Math.PI / 2) < 0.01);
});

test('plan: an island inside the ring, a chevron and yield lines for each entry only, yield signs in BG', () => {
    const [rb] = decodeRoundabouts({ roundabouts: [ROW] });
    const p = planRoundabout(rb);
    assert.ok(p.island);
    assert.ok(Math.abs(p.Ri - 13.3) < 1e-9 && p.Ra < p.Ri && p.Ra > 9);
    assert.equal(p.chevrons.length, 2, 'two entries (the exits get none)');
    for (const c of p.chevrons) {
        assert.ok(Math.hypot(c.x, c.z) < p.Ri, 'on the island');
        // facing out from the centre, towards the entering driver
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), r = Math.hypot(c.x, c.z);
        assert.ok((fx * c.x + fz * c.z) / r > 0.99);
    }
    // the east entry (one-way, half 3.3): teeth across its whole width, outside the ring's outer edge
    const east = p.teeth.filter((t) => t.x > 0);
    assert.ok(east.length >= 5);
    for (const t of east) assert.ok(Math.hypot(t.x, t.z) > p.Ro - 0.2 && Math.hypot(t.x, t.z) < p.Ro + 3);
    // the two-way north road: teeth only on the entering (right-hand) half: heading south (+z) its right is -x
    const north = p.teeth.filter((t) => t.z < -5);
    assert.ok(north.length >= 3);
    for (const t of north) assert.ok(t.x < 0.01, 'right-hand half: ' + t.x);
    assert.equal(p.yields.length, 2);
    // out in Ohio the props bake has the yield signs already
    const [o] = decodeRoundabouts({ roundabouts: [[...ROW.slice(0, 4), 0, ROW[5]]] });
    assert.equal(planRoundabout(o).yields.length, 0);
});

test('builds near the player, drops far away, colliders in and out', () => {
    const inserted = new Set();
    const grid = { insertStatic: (id, b) => { const e = { id, b }; inserted.add(e); return e; }, removeStatic: (e) => inserted.delete(e) };
    const R = new Roundabouts({ ground: () => 2, spatialGrid: grid });
    R.setData({ roundabouts: [ROW] });
    R.update(1228 + 2000, -571);
    assert.equal(R.built.size, 0);
    R.update(1228 + 100, -571);
    assert.equal(R.built.size, 1);
    assert.ok(inserted.size > 20, 'kerb and sign colliders: ' + inserted.size);
    const g = R.built.get(0).group;
    assert.equal(g.position.y, 2);
    assert.ok(g.children.length >= 3, 'island, signs and paint');
    R.update(1228 + 2000, -571);
    assert.equal(R.built.size, 0);
    assert.equal(inserted.size, 0);
});
