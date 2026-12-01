import test from 'node:test';
import assert from 'node:assert/strict';
import { DMT_STAGES, stageAt, dmtEvents } from '../../js/game/dmtSound.js';
import { DMT_TRIP } from '../../js/game/drugs.js';

test('hyperspace stages: one at a time, melting into the next', () => {
    assert.deepEqual(stageAt(0), { a: 0, b: 0, mix: 0 });
    for (let i = 1; i < DMT_STAGES.length; i++) {
        const m = stageAt(DMT_STAGES[i] + 1);
        assert.ok(m.a === i - 1 && m.b === i && m.mix > 0 && m.mix < 1);
        assert.deepEqual(stageAt(DMT_STAGES[i] + 6), { a: i, b: i, mix: 0 });
    }
    assert.ok(DMT_STAGES.at(-1) < DMT_TRIP.OUT - DMT_TRIP.BURST, 'every stage is reached before it goes dark');
});

test('the trip\'s sounds are a function of its clock', () => {
    const all = dmtEvents(0, DMT_TRIP.END, DMT_TRIP);
    const n = (k) => all.filter((e) => e.kind === k).length;
    assert.equal(n('burst'), 1);
    assert.equal(n('swell'), 1);
    assert.equal(n('whoosh'), DMT_STAGES.length - 1);
    assert.ok(n('syll') > 400 && n('bell') > 100 && n('thump') > 100);
    assert.equal(dmtEvents(0, DMT_TRIP.BURST - 3, DMT_TRIP).length, 0, 'nothing scheduled coming up');
    assert.ok(all.every((e) => e.at <= DMT_TRIP.BACK && (e.f === undefined || (e.f > 20 && e.f < 12000))));
    // in pieces it's the same as in one go
    const parts = [];
    for (let t = 0; t < DMT_TRIP.END; t += 0.25) parts.push(...dmtEvents(t, t + 0.25, DMT_TRIP));
    assert.equal(parts.length, all.length);
    // the entities talk most
    const talk = (a, b) => all.filter((e) => e.kind === 'syll' && e.at - DMT_TRIP.BURST >= a && e.at - DMT_TRIP.BURST < b).length / (b - a);
    assert.ok(talk(DMT_STAGES[3], DMT_STAGES[4]) > 2 * talk(DMT_STAGES[2], DMT_STAGES[3]));
});
