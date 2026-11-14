import test from 'node:test';
import assert from 'node:assert/strict';
import { explosionLoudness, EXPLOSION_NEAR, EXPLOSION_FAR } from '../../js/game/guns.js';

test('explosions are full volume up close, fade with distance, silent far away', () => {
    assert.equal(explosionLoudness(0), 1);
    assert.equal(explosionLoudness(EXPLOSION_NEAR), 1);
    let prev = 1;
    for (let d = EXPLOSION_NEAR + 1; d < EXPLOSION_FAR; d += 7) {
        const g = explosionLoudness(d);
        assert.ok(g < prev && g > 0, `quieter at ${d} m`);
        prev = g;
    }
    // roughly half as loud at twice the distance
    assert.ok(Math.abs(explosionLoudness(48) / explosionLoudness(24) - 0.5) < 0.03);
    assert.equal(explosionLoudness(EXPLOSION_FAR), 0);
    assert.equal(explosionLoudness(5000), 0);
});
