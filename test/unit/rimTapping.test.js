import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarInterior, TAP_PATTERNS } from '../../js/game/carInterior.js';

test('rim tapping: every pattern names real fingers on real hands', () => {
    for (const P of TAP_PATTERNS) {
        assert.ok(P.per === 1 || P.per === 2);
        for (const step of P.steps) for (const [h, f] of step) assert.ok((h === 'L' || h === 'R') && f >= 0 && f <= 4);
    }
});

test('rim tapping: with the radio on, one finger comes up for each beat and the next one for the next', () => {
    const hold = { mode: 'hold', loose: 0 };
    const me = { hands: { left: hold, right: hold, _wheelVel: 0 }, _reach: 0, _honk: 0 };
    const step = CarInterior.prototype._stepTapping;
    const lifted = (beat, frac) => {
        const out = step.call(me, 1, { beat: { beat, frac }, radioPlaying: true }, false);
        return [...out.L, ...out.R].map((v, i) => (v > 0.3 ? i : -1)).filter((i) => i >= 0).join(',');
    };
    lifted(0, 0.1);                                  // (eases in and picks a pattern)
    me._tap.pat = TAP_PATTERNS[0];                    // across and back: R index, middle, ring, middle
    me._tap.end = 1e9;
    assert.equal(lifted(0, 0.8), '6');               // right middle, landing on beat 1
    assert.equal(lifted(1, 0.8), '7');               // then the ring finger
    assert.equal(lifted(2, 0.1), '');                // down on the rim between taps
    // the radio off: nothing
    for (let i = 0; i < 30; i++) step.call(me, 0.1, { beat: { beat: 3, frac: 0.8 }, radioPlaying: false }, false);
    assert.ok(me._tap.amp < 0.01);
});
