import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShovelSwing, bladeTip, sweepHits, SHOVEL } from '../../js/game/shovel.js';

test('shovel: a drag moves the blade (with some weight), letting go brings it back, it can only reach so far', () => {
    const s = new ShovelSwing();
    s.drag(300, 0);                        // (not dragging: nothing)
    assert.equal(s.tx, SHOVEL.REST[0]);
    s.begin();
    s.drag(200, -100);                     // right and up
    s.update(0.016);
    assert.ok(s.x > SHOVEL.REST[0] && s.x < s.tx, 'it lags behind the drag');
    for (let i = 0; i < 60; i++) s.update(0.016);
    assert.ok(Math.abs(s.x - s.tx) < 0.02 && Math.abs(s.y - s.ty) < 0.02, 'and catches up');
    s.drag(1e6, 1e6);
    assert.equal(s.tx, SHOVEL.REACH_X);
    assert.equal(s.ty, -SHOVEL.REACH_Y);
    s.end();
    for (let i = 0; i < 300; i++) s.update(0.016);
    assert.ok(Math.abs(s.x - SHOVEL.REST[0]) < 0.05, 'back to rest');
});

test('shovel: the blade is out in front, to the right when dragged right, up when dragged up', () => {
    const s = new ShovelSwing();
    s.x = 0; s.y = 0;
    const mid = bladeTip(s);
    assert.ok(mid.z < -1);
    s.x = 1;
    assert.ok(bladeTip(s).x > mid.x + 0.5);
    s.x = 0; s.y = 1;
    assert.ok(bladeTip(s).y > mid.y + 0.5);
});

test('shovel: a sweep through someone hits them; one that passes wide misses', () => {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const person = { body: [V(0, 0.35, -1.5), V(0, 1.7, -1.5)], r: 0.3, id: 'p' };
    const far = { body: [V(5, 0.35, -1.5), V(5, 1.7, -1.5)], r: 0.3, id: 'far' };
    const hits = sweepHits(V(-1, 1.2, -1.5), V(1, 1.2, -1.5), [person, far]);
    assert.deepEqual(hits.map((h) => h.id), ['p']);
    assert.equal(sweepHits(V(-1, 3, -1.5), V(1, 3, -1.5), [person]).length, 0);
});
