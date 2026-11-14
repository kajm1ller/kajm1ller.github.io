import test from 'node:test';
import assert from 'node:assert/strict';
import { nailGeo } from '../../js/game/vmArms.js';

test('a nail lies on the fingertip: facing out, and never more than a hair off the skin', () => {
    const len = 0.018, r = 0.0078, flat = 0.9, g = nailGeo(len, r, flat, -len * 0.42, -len - r * 0.6);
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        const past = Math.max(-z - len, 0), R = Math.sqrt(r * r - past * past);    // the capsule's radius at that z
        const off = Math.hypot(x, y / flat) - R;
        assert.ok(off > 0 && off < 0.0006, `vertex ${i} is ${(off * 1000).toFixed(2)} mm off the finger`);
        assert.ok(N.getX(i) * x + N.getY(i) * y > 0, `vertex ${i} faces inwards`);
    }
});
