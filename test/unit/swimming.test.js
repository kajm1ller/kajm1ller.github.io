import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Swimmer, SWIM, strokeAt } from '../../js/game/swimming.js';
import { WaterSystem, distanceField, depthOf, waveTexture } from '../../js/game/water.js';
import { GrassSystem } from '../../js/game/grass.js';

const still = { fwd: 0, side: 0, yaw: 0, pitch: 0, up: false, down: false, sprint: false };
const run = (s, w, input, seconds) => {
    let z = 0, events = [];
    for (let t = 0; t < seconds; t += 1 / 60) {
        const r = s.step(1 / 60, { ...still, ...input }, w);
        w.y = r.y;
        z += r.dz;
        s.blocked(r.dx, r.dz, 1 / 60);
        if (r.entered) events.push(r.entered);
    }
    return { z, events };
};

test('swimming gets up to speed and keeps it; sprinting is faster; letting go you glide', () => {
    const s = new Swimmer(), w = { y: -SWIM.FLOAT, surface: 0, depth: 5 };
    run(s, w, { fwd: 1 }, 2);
    const a = -run(s, w, { fwd: 1 }, 2).z / 2;
    assert.ok(a > 5.5 && a < 7.5, `${a} m/s`);
    const b = -run(s, w, { fwd: 1, sprint: true }, 3).z / 3;
    assert.ok(b > 9, `${b} m/s`);
    assert.equal(s.mode, 'surface');
    const glide = -run(s, w, {}, 1).z;
    assert.ok(glide > 3 && glide < 9);
});

test('treading water keeps your eyes out of it', () => {
    const s = new Swimmer(), w = { y: -SWIM.FLOAT, surface: 0, depth: 5 };
    for (let i = 0; i < 20; i++) { run(s, w, {}, 0.3); assert.ok(w.y + 1.7 > 0.1 && w.y + 1.7 < 0.5, `eye at ${w.y + 1.7}`); }
});

test('looking down and swimming dives; you go where you look; the bed stops you; Space comes up', () => {
    const s = new Swimmer(), w = { y: -SWIM.FLOAT, surface: 0, depth: 6 };
    const d = run(s, w, { fwd: 1, pitch: -0.9 }, 3);
    assert.deepEqual(d.events, ['surface', 'under']);
    assert.ok(w.y >= -6 - SWIM.LIE - 1e-6 && w.y < -5, `feet at ${w.y}`);
    const up = run(s, w, { up: true }, 3);
    assert.deepEqual(up.events, ['surface']);
    assert.ok(w.y + 1.7 > 0);
});

test('in the shallows you stand on the bed and wade, slower the deeper', () => {
    const s = new Swimmer(), w = { y: -0.3, surface: 0, depth: 0.3 };
    run(s, w, { fwd: 1 }, 1);
    assert.equal(s.mode, 'wade');
    const fast = s.speed;
    assert.ok(Math.abs(w.y + 0.3) < 0.02 && fast > 5);
    w.depth = 1.2;
    run(s, w, { fwd: 1 }, 1);
    assert.ok(s.speed < fast && s.speed > 3);
});

test('the arms\' cycles close on themselves', () => {
    const keys = [[0, [0, 0, 0], [0, 0, 1], [0, 1, 0]], [0.5, [1, 0, 0], [0, 0, 1], [0, 1, 0]], [0.7, [1, 1, 0], [0, 0, 1], [0, 1, 0]]];
    const a = strokeAt(keys, 0.99999), b = strokeAt(keys, 0);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a.p[i] - b.p[i]) < 1e-3);
});

test('the distance to dry land is exact', () => {
    const n = 40, wet = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) wet[y * n + x] = Math.hypot(x - 20, y - 19) < 14 ? 1 : 0;
    const f = distanceField(wet, n);
    for (let i = 0; i < n * n; i += 7) {
        let best = 1e9;
        for (let j = 0; j < n * n; j++) if (!wet[j]) best = Math.min(best, Math.hypot(i % n - j % n, Math.floor(i / n) - Math.floor(j / n)));
        assert.ok(Math.abs(f[i] - (wet[i] ? best - 0.5 : 0)) < 1e-3);
    }
});

test('streamed water can be swum in, deeper towards the middle, across tile edges, and goes away again', () => {
    const w = new WaterSystem(null, []);
    // a 100 m square pond at height 3, over the corner of four tiles
    w.addSurface('a', [-50, -50, 50, -50, 50, 50, -50, -50, 50, 50, -50, 50], new Array(18).fill(3));
    assert.equal(w.surfaceAt(10, 10), 3);
    assert.equal(w.surfaceAt(60, 0), null);
    assert.equal(w.depthAt(60, 0), 0);
    let last = 0;
    for (let x = -49.5; x <= -20; x += 0.5) { const d = w.depthAt(x, 0); assert.ok(d >= last - 0.02, `${x}: ${d} after ${last}`); last = d; }
    assert.ok(Math.abs(w.depthAt(-0.01, 5) - w.depthAt(0.01, 5)) < 0.02);
    assert.ok(Math.abs(w.depthAt(-40, 0) - depthOf(10)) < 0.25);
    w.removeSurface('a');
    assert.equal(w.surfaceAt(10, 10), null);
    assert.equal(w.depthAt(10, 10), 0);
});

test('the wave pattern has finite slopes of the size the shader expects', () => {
    const d = waveTexture().image.data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) { const a = THREE.DataUtils.fromHalfFloat(d[i]), b = THREE.DataUtils.fromHalfFloat(d[i + 1]); s += a * a + b * b; }
    assert.ok(Math.abs(s / (d.length / 4) - 1) < 0.02);
});

test('grass: a blocked rectangle off to the side does not clear the whole lawn', () => {
    // (one that ended left of the window and straddled its top edge wiped every blade until the next rebuild)
    const g = new GrassSystem([], { plants: false });
    g.addBlocker(-400, -260, -300, -100);
    g._rebuildMask(0, 0);
    assert.ok(g.maskData.every((v) => v === 255));
    g.addBlocker(-10, -10, 10, 10);
    g._rebuildMask(0, 0);
    assert.ok(g.maskData.some((v) => v === 0) && g.maskData.filter((v) => v === 0).length < 3000);
});
