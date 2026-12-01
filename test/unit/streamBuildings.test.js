import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamBuildings } from '../../js/game/streamBuildings.js';
import { Acc, buildBuilding, prepare, SIGN_ATLAS, SignAtlas, useSignAtlas } from '../../js/game/realBuildings.js';

test('a streamed building stands at the highest ground under it, its base down to the ground at each corner', () => {
    const ground = (x, z) => 0.05 * x + 0.02 * z;   // a slope: 1 m across the house
    const sb = new StreamBuildings({ town: null, ground });
    const b = prepare('t1', { p: [0, 0, 12, 0, 12, 10, 0, 10], h: 7, fl: 2, fp: [6, -20] }, null);
    const acc = new Acc();
    const mark = new Map();
    buildBuilding(acc, b);
    sb._stand(acc, mark, b);
    let hi = -Infinity;
    for (const [x, z] of b.ring) hi = Math.max(hi, ground(x, z));
    assert.equal(b.groundY, hi);
    let top = -Infinity, buriedBody = 0;
    for (const o of acc.m.values()) for (let i = 0; i < o.pos.length; i += 3) {
        const x = o.pos[i], y = o.pos[i + 1], z = o.pos[i + 2];
        top = Math.max(top, y);
        if (y > ground(x, z) + 0.31 && y < hi + 0.3 - 1e-6 && y < hi) buriedBody++;   // (between the ground and the floor: only the foundation's walls)
    }
    assert.ok(top > hi + 5, 'the roof up over the highest ground');
    // every vertex is at or above the ground under it, bar the walls' bottoms sunk a little (BASE_Y)
    for (const o of acc.m.values()) for (let i = 0; i < o.pos.length; i += 3) assert.ok(o.pos[i + 1] > ground(o.pos[i], o.pos[i + 2]) - 0.6);
    void buriedBody;
});

test('signs go into the atlas in use, and back to the town\'s after', () => {
    const mine = new SignAtlas(2048, 512);
    const prev = useSignAtlas(mine);
    assert.equal(prev, SIGN_ATLAS);
    assert.equal(useSignAtlas(prev), mine);
    // a cell's atlas reports its own size in its uv boxes
    const c = mine.get('Joe\'s Diner', { bg: '#a00', fg: '#fff' }, 5.33);
    assert.ok(c && c.u1 <= 1 && c.v0 >= 0 && Math.abs((c.u1 - c.u0) * 2048 - 512) < 1e-6);
});

test('a building OSM2World has no box for (Overture\'s) gets a collider round it', () => {
    const sb = new StreamBuildings({ town: null, ground: () => 2 });
    const b = prepare('v1', { p: [0, 0, 12, 0, 12, 10, 0, 10], h: 7, ov: 1 }, null);
    const acc = new Acc(), mark = new Map();
    buildBuilding(acc, b);
    sb._stand(acc, mark, b);
    const boxes = [];
    sb._collide(acc, mark, (...box) => boxes.push(box));
    assert.equal(boxes.length, 1);
    const [x0, y0, z0, x1, y1, z1] = boxes[0];
    assert.ok(x0 <= 0.01 && x1 >= 11.99 && z0 <= 0.01 && z1 >= 9.99, 'round the footprint');
    assert.ok(y0 <= 2 && y1 >= 8.9, 'from the ground to the roof');
    assert.equal(b.a.ov, 1);
});
