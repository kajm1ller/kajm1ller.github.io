import test from 'node:test';
import assert from 'node:assert/strict';
import { SteeringHands, HANDS, reachOf } from '../../js/game/steeringHands.js';

const dt = 1 / 60;

/** Turns the wheel from `a` to `b` at `rate` rad/s, checking the hands every frame. */
function turn(hands, a, b, rate, check, free = [true, true]) {
    const n = Math.max(1, Math.ceil(Math.abs(b - a) / rate / dt));
    for (let i = 1; i <= n; i++) {
        const w = a + (b - a) * (i / n);
        hands.update(dt, w, free[0], free[1]);
        if (check) check(hands, w);
    }
    return b;
}

function hold(hands, w, secs, check, free = [true, true]) {
    for (let i = 0; i < secs * 60; i++) { hands.update(dt, w, free[0], free[1]); if (check) check(hands, w); }
}

const invariants = (hands) => {
    const moving = hands.hands.filter((h) => h.mode === 'move').length;
    assert.ok(moving <= 1, 'only one hand is ever off the wheel');
    for (const h of hands.hands) {
        const [lo, hi] = reachOf(h);
        assert.ok(Number.isFinite(h.phi), 'finite');
        assert.ok(h.phi >= lo - 1e-6 && h.phi <= hi + 1e-6, `hand within its reach (${h.phi.toFixed(2)})`);
    }
    if (hands.left.mode === 'hold' && hands.right.mode === 'hold') {
        assert.ok(Math.abs(hands.left.phi - hands.right.phi) > 0.2, 'hands are not on top of each other');
    }
};

test('SteeringHands: small corrections are held, no hand over hand', () => {
    const hands = new SteeringHands();
    let w = 0;
    for (let k = 0; k < 6; k++) w = turn(hands, w, (k % 2 ? -1 : 1) * 0.6, 2, invariants);
    assert.equal(hands.transfers, 0);
    // holding: each hand rides the rim
    const l = hands.left;
    assert.equal(l.mode, 'hold');
    assert.ok(Math.abs(l.phi - (w + l.offset)) < 1e-9);
});

test('SteeringHands: full lock goes hand over hand, both ways, and the hands go home after', () => {
    for (const lock of [6.6, -6.6]) {
        const hands = new SteeringHands();
        turn(hands, 0, lock, 5, invariants);
        assert.ok(hands.transfers >= 2, `hand over hand to full lock (${hands.transfers} grips)`);
        hold(hands, lock, 0.6, invariants);
        // back to straight, slowly (the driver turns it back), then steady
        turn(hands, lock, 0, 4, invariants);
        hold(hands, 0, 2.5, invariants);
        for (const h of hands.hands) {
            assert.equal(h.mode, 'hold');
            assert.ok(Math.abs(h.phi - h.home) < HANDS.HOME_AWAY + 0.05, `hand back home (${h.phi.toFixed(2)} vs ${h.home})`);
        }
    }
});

test('SteeringHands: a wheel spinning back on its own slides through loose hands', () => {
    const hands = new SteeringHands();
    turn(hands, 0, 3, 4, invariants);
    const before = hands.transfers;
    let loose = 0;
    turn(hands, 3, 0, 9, (h) => { invariants(h); loose = Math.max(loose, h.left.loose, h.right.loose); });
    assert.ok(loose > 0.5, 'the hands loosen');
    assert.ok(hands.transfers - before <= 1, 'no hand over hand while it unwinds');
});

test('SteeringHands: one hand on the wheel (the other holding a gun) shuffles alone', () => {
    const hands = new SteeringHands();
    turn(hands, 0, 5, 4, invariants, [false, true]);
    assert.equal(hands.left.mode, 'off');
    assert.ok(hands.transfers >= 1, 'the right hand regrips by itself');
    // the left hand comes back and takes a grip without landing on the right
    hold(hands, 5, 1, invariants, [true, true]);
    assert.equal(hands.left.mode, 'hold');
});

test('calm driving relaxes the hands low on the wheel, then rests the right one on the thigh; steering brings them back', () => {
    const hands = new SteeringHands();
    hands.reset(0);
    const step = (secs, w = 0, calm = true) => { for (let i = 0; i < secs * 60; i++) hands.update(dt, w, true, true, calm); };
    // not calm: they stay at nine and three
    step(10, 0, false);
    assert.equal(hands.relaxed, false);
    assert.ok(Math.abs(hands.left.phi - HANDS.HOME) < 1e-6 && Math.abs(hands.right.phi + HANDS.HOME) < 1e-6);
    // calm: low on the wheel
    step(HANDS.RELAX_AFTER + 1.5);
    assert.equal(hands.relaxed, true);
    assert.ok(Math.abs(hands.left.phi - HANDS.RELAX_HOME) < 0.05, `left low (${hands.left.phi.toFixed(2)})`);
    assert.ok(Math.abs(hands.right.phi + HANDS.RELAX_HOME) < 0.05, `right low (${hands.right.phi.toFixed(2)})`);
    // longer: the right hand rests, the left drives alone back at its usual spot
    step(HANDS.REST_AFTER);
    assert.equal(hands.right.mode, 'rest');
    assert.equal(hands.left.mode, 'hold');
    assert.ok(Math.abs(hands.left.phi - HANDS.HOME) < 0.05, `left at its spot (${hands.left.phi.toFixed(2)})`);
    // a turn: calm's over, the right hand comes back onto the wheel and the left keeps hold
    turn(hands, 0, 0.6, 1.5);
    assert.equal(hands.calmTime, 0);
    hold(hands, 0.6, 1);
    assert.equal(hands.right.mode, 'hold');
    assert.equal(hands.left.mode, 'hold');
    invariants(hands);
});

test('a busy hand never goes to rest, and the relaxed spots are within reach', () => {
    const hands = new SteeringHands();
    hands.reset(0);
    for (let i = 0; i < (HANDS.REST_AFTER + 2) * 60; i++) hands.update(dt, 0, false, true, true);
    assert.notEqual(hands.right.mode, 'rest', 'the left hand is busy (the gun): the right keeps driving');
    for (const h of hands.hands) {
        const [lo, hi] = reachOf(h);
        const relaxed = -h.side * HANDS.RELAX_HOME;
        assert.ok(relaxed > lo && relaxed < hi);
    }
});
