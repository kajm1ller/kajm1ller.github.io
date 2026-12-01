import test from 'node:test';
import assert from 'node:assert/strict';
import { growTrees } from '../../js/game/ohioNature.js';

// a 10 x 10 block of 10 m cells: woods on the left half, a yard on the right, a road (blocked) down column 5
function grid() {
    const N = 10, g = new Uint8Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) g[j * N + i] = i < 5 ? 10 | (3 << 4) : 1 | (1 << 4);
    for (let j = 0; j < N; j++) g[j * N + 5] |= 64;
    return g;
}

test('growTrees: woods dense, yards sparse, none in a blocked cell, the same every time', () => {
    const a = growTrees(grid(), 10, 10, 0, 0, 50, 50, 1000).trees;
    const woods = a.filter((t) => t.x < 50), yard = a.filter((t) => t.x >= 60);
    assert.ok(woods.length >= 100, `woods ${woods.length}`);
    assert.ok(yard.length < woods.length / 4, `yard ${yard.length}`);
    assert.ok(!a.some((t) => t.x >= 50 && t.x < 60), 'nothing on the road');
    assert.ok(a.every((t) => t.h > 5 && t.r > 0 && Number.isInteger(t.sp)));
    assert.deepEqual(growTrees(grid(), 10, 10, 0, 0, 50, 50, 1000).trees, a);
});

test('growTrees: only within the radius, and skips (counts) cells without ground', () => {
    const near = growTrees(grid(), 10, 10, 0, 0, 0, 0, 30).trees;
    assert.ok(near.every((t) => Math.hypot(t.x, t.z) < 30 + 10));
    const r = growTrees(grid(), 10, 10, 0, 0, 50, 50, 1000, (x) => x > 25);
    assert.ok(r.skipped > 0 && r.trees.every((t) => t.x > 20));
});
