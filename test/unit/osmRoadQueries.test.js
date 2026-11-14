import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OSMRoadNetwork } from '../../js/game/mapLoader.js';

// The collider checks (isNearRoad / crossesBox) use a grid over the road segments; they must answer exactly as a
// scan over every segment does.
function brute(net) {
    return {
        near(x, z, clearance) {
            const th = net.halfRoadWidth + clearance;
            return net.segments.some((s) => {
                const dx = s.p1.x - s.p0.x, dz = s.p1.z - s.p0.z, l2 = dx * dx + dz * dz;
                if (!l2) return false;
                const t = Math.max(0, Math.min(1, ((x - s.p0.x) * dx + (z - s.p0.z) * dz) / l2));
                return Math.hypot(x - s.p0.x - t * dx, z - s.p0.z - t * dz) <= th;
            });
        },
        crosses(minX, minZ, maxX, maxZ) {
            return net.segments.some((s) => {
                const ax = s.p0.x, az = s.p0.z, dx = s.p1.x - ax, dz = s.p1.z - az;
                let t0 = 0, t1 = 1;
                for (const [d, a, lo, hi] of [[dx, ax, minX, maxX], [dz, az, minZ, maxZ]]) {
                    if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return false; continue; }
                    let u0 = (lo - a) / d, u1 = (hi - a) / d;
                    if (u0 > u1) [u0, u1] = [u1, u0];
                    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
                }
                return t0 <= t1;
            });
        }
    };
}

test('isNearRoad / crossesBox through the segment grid match a full scan', () => {
    const net = new OSMRoadNetwork({ cityNav: { roads: [] } });
    net.segments.length = 0;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 400; i++) {
        const p0 = { x: rnd() * 2000 - 1000, z: rnd() * 2000 - 1000 };
        const a = rnd() * Math.PI * 2, len = 5 + rnd() * 150;
        const p1 = { x: p0.x + Math.cos(a) * len, z: p0.z + Math.sin(a) * len };
        net.segments.push({ p0, p1, minX: Math.min(p0.x, p1.x), maxX: Math.max(p0.x, p1.x), minZ: Math.min(p0.z, p1.z), maxZ: Math.max(p0.z, p1.z) });
    }
    const ref = brute(net);
    let hits = 0, crossHits = 0;
    for (let i = 0; i < 3000; i++) {
        const x = rnd() * 2200 - 1100, z = rnd() * 2200 - 1100;
        const near = net.isNearRoad(x, z, 6);
        assert.equal(near, ref.near(x, z, 6), `near ${x},${z}`);
        if (near) hits++;
        const w = 1 + rnd() * 70, d = 1 + rnd() * 70;
        const cr = net.crossesBox(x, z, x + w, z + d);
        assert.equal(cr, ref.crosses(x, z, x + w, z + d), `box ${x},${z}`);
        if (cr) crossHits++;
    }
    assert.ok(hits > 50 && crossHits > 50, 'the test exercises both answers');
    // segments added later are picked up
    net.segments.push({ p0: { x: 5000, z: 5000 }, p1: { x: 5010, z: 5000 }, minX: 5000, maxX: 5010, minZ: 5000, maxZ: 5000 });
    assert.equal(net.isNearRoad(5005, 5001, 2), true);
});
