import { test } from 'node:test';
import assert from 'node:assert/strict';
import { railsAlong } from '../../tools/ohio/buildGuardrails.mjs';
import { roadProfile } from '../../tools/ohio/gradeRoads.mjs';

test('rails run both sides of a ramp and stop where another road is', () => {
    // a 100 m ramp along x; a road crosses near its end (x > 80 is not clear)
    const rails = railsAlong([[0, 0], [100, 0]], 3, (x) => x < 80);
    assert.equal(rails.length, 2);
    for (const r of rails) {
        assert.ok(Math.abs(Math.abs(r[0][1]) - 3) < 1e-9);       // 3 m off the centre line
        assert.ok(r[r.length - 1][0] < 80);
    }
    assert.ok(rails[0][0][1] * rails[1][0][1] < 0);              // one each side
    // too short a stretch is left out
    assert.equal(railsAlong([[0, 0], [6, 0]], 3, () => true).length, 0);
});

test('a road profile is smooth, follows the ground and holds its pinned end', () => {
    // bumpy ground: a slope with a 1 m ripple every 16 m
    const ground = (x) => x * 0.03 + Math.sin(x / 16 * Math.PI * 2);
    const p = roadProfile([[0, 0], [600, 0]], ground, 120, [{ at: 0, y: 5, run: 15 }]);
    assert.ok(Math.abs(p.h[0] - 5) < 1e-9 && Math.abs(p.h[2] - 5) < 1e-9);
    let maxStep = 0;
    for (let i = 20; i + 1 < p.h.length - 20; i++) {
        maxStep = Math.max(maxStep, Math.abs(p.h[i + 1] - p.h[i] - 0.03 * (p.xs[i + 1] - p.xs[i])));
        assert.ok(Math.abs(p.h[i] - p.xs[i] * 0.03) < 0.35, 'stays with the ground');
    }
    assert.ok(maxStep < 0.08, 'the ripples are smoothed out: ' + maxStep);
});
