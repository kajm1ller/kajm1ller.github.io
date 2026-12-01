import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waterGeometry } from '../../js/game/ohioWater.js';

const ground = (x, z) => 0.01 * x + 2;   // a gentle slope

test('a water area is cut into small up-facing triangles on the ground', () => {
    // a 100 m square in decimetres
    const { pos, tris } = waterGeometry({ polys: [[0, 0, 1000, 0, 1000, 1000, 0, 1000]] }, ground, { x: 50, z: 50 });
    assert.equal(pos.length % 9, 0);
    assert.equal(tris.length, (pos.length / 3) * 2);
    let area = 0;
    for (let i = 0; i < pos.length; i += 9) {
        const a = [pos[i], pos[i + 1], pos[i + 2]], b = [pos[i + 3], pos[i + 4], pos[i + 5]], c = [pos[i + 6], pos[i + 7], pos[i + 8]];
        for (const [p, q] of [[a, b], [b, c], [c, a]]) assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) <= 20 + 1e-6);
        // up: y of (b - a) x (c - a) > 0
        const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        assert.ok(ny > 0);
        area += ny / 2;
        // on the ground (round the origin), lifted a little
        assert.ok(Math.abs(a[1] - ground(a[0] + 50, a[2] + 50) - 0.22) < 1e-6);
    }
    assert.ok(Math.abs(area - 10000) < 1e-3);
});

test('a waterway is a ribbon of its width', () => {
    // 3 m wide, 60 m long along x
    const { pos } = waterGeometry({ lines: [[30, 0, 0, 600, 0]] }, () => 0, { x: 0, z: 0 });
    let area = 0;
    for (let i = 0; i < pos.length; i += 9) area += Math.abs((pos[i + 5] - pos[i + 2]) * (pos[i + 6] - pos[i]) - (pos[i + 3] - pos[i]) * (pos[i + 8] - pos[i + 2])) / 2;
    assert.ok(Math.abs(area - 180) < 1e-3);
});
