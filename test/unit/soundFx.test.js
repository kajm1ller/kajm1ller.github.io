import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimVoice } from '../../js/game/soundFx.js';

test('claimVoice cuts the oldest past the cap and forgets finished ones', () => {
    const ctx = { currentTime: 0 };
    const cut = [];
    for (let i = 0; i < 5; i++) claimVoice(ctx, 'g1', 3, 1, () => cut.push(i));
    assert.deepEqual(cut, [0, 1]);                       // 5 into a cap of 3: the two oldest go
    ctx.currentTime = 2;                                 // all finished
    for (let i = 5; i < 8; i++) claimVoice(ctx, 'g1', 3, 1, () => cut.push(i));
    assert.deepEqual(cut, [0, 1]);                       // nothing live to cut
    claimVoice(ctx, 'g2', 3, 1, () => cut.push('other'));
    assert.deepEqual(cut, [0, 1]);                       // groups are separate
});
