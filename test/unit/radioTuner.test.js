import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fieldDb, couplingDb, receive, mixFor, seekFrom, snapFreq, nightness, BANDS } from '../../js/game/radioTuner.js';

const data = JSON.parse(fs.readFileSync(new URL('../../js/game/data/radioStations.json', import.meta.url), 'utf8'));
const S = data.stations;
const fm = (call) => S.find((s) => s.call === call && s.band === 'FM');
const am = (call) => S.find((s) => s.call === call && s.band === 'AM');

test('the baked stations are real Ohio-area stations with streams', () => {
    assert.ok(S.length > 150);
    for (const s of S) {
        assert.ok(s.stream && /^https?:\/\//.test(s.stream), s.id);
        assert.ok(s.band === 'FM' ? s.freq >= 87.9 && s.freq <= 107.9 : s.freq >= 530 && s.freq <= 1700, s.id);
        assert.ok(s.reach > 0, s.id);
    }
});

test('a station is strong near its tower and gone far away', () => {
    const st = { id: 't', band: 'FM', freq: 100.1, x: 0, z: 0, reach: 40 };
    assert.ok(fieldDb(st, 1000, 0) > 50);
    assert.ok(fieldDb(st, 40000, 0) > 15);              // edge of its reach: still good
    assert.ok(fieldDb(st, 160000, 0) < 0);              // four times out: lost
    assert.ok(fieldDb(st, 60000, 0) > fieldDb(st, 90000, 0));
});

test('AM daytimers sign off at night, clear-channel stations carry far after dark', () => {
    const daytimer = { id: 'd', band: 'AM', freq: 1000, cls: 'D', x: 0, z: 0, reach: 60, nightReach: 0, day: 1, night: 0 };
    assert.ok(fieldDb(daytimer, 20000, 0) > 10);
    assert.ok(fieldDb(daytimer, 20000, 0, 1) < -20);
    const clear = { id: 'c', band: 'AM', freq: 700, cls: 'A', x: 0, z: 0, reach: 250, nightReach: 1200, day: 50, night: 50 };
    let best = -1e9;
    for (let t = 0; t < 200; t += 3) best = Math.max(best, fieldDb(clear, 600000, 0, 1, t));
    assert.ok(best > 10, `skywave ${best}`);
    assert.ok(fieldDb(clear, 700000, 0, 0) < 0);
});

test('tuning: on channel full, half a channel off garbled, two off only for a strong one', () => {
    assert.equal(couplingDb('FM', 0), 0);
    assert.ok(couplingDb('FM', 0.1) < -10 && couplingDb('FM', 0.1) > -20);
    assert.ok(couplingDb('FM', 0.2) < -40);
    assert.equal(couplingDb('FM', 0.6), -Infinity);
    assert.ok(couplingDb('AM', 10) < -20);
    assert.equal(snapFreq('FM', 101.53), 101.5);
    assert.equal(snapFreq('AM', 763), 760);
    assert.equal(snapFreq('FM', 200), BANDS.FM.max);
});

test('in Bowling Green, 104.7 WIOT (Toledo) comes in clean and empty frequencies are static', () => {
    const wiot = fm('WIOT');
    assert.ok(wiot, 'WIOT baked');
    const heard = receive(S, 'FM', 104.7, 0, 0);
    assert.equal(heard[0].st.call, 'WIOT');
    const m = mixFor('FM', heard);
    assert.equal(m.lock && m.lock.call, 'WIOT');
    assert.ok(m.hiss < 0.15 && m.slots[0].gain > 0.9 && !m.mono);
    // somewhere on the dial there is nothing at all
    let empty = 0;
    for (let f = 87.9; f <= 107.9; f += 0.2) if (!receive(S, 'FM', Math.round(f * 10) / 10, 0, 0).some((h) => h.db > 0)) empty++;
    assert.ok(empty > 5, `empty channels ${empty}`);
    assert.equal(mixFor('FM', []).hiss, 1);
});

test('driving away from Toledo, its stations fade into static', () => {
    const wiot = fm('WIOT');
    const near = mixFor('FM', receive(S, 'FM', 104.7, wiot.x + 3000, wiot.z));
    const far = mixFor('FM', receive(S, 'FM', 104.7, wiot.x, wiot.z + 160000));   // ~160 km south
    assert.ok(near.quality > far.quality);
    assert.ok(!far.lock || far.lock.call !== 'WIOT' || far.hiss > near.hiss + 0.2);
});

test('two stations on one FM channel at similar strength fight (capture effect)', () => {
    const a = { id: 'a', call: 'WAAA', band: 'FM', freq: 99.1, x: -50000, z: 0, reach: 40 };
    const b = { id: 'b', call: 'WBBB', band: 'FM', freq: 99.1, x: 50000, z: 0, reach: 40 };
    // somewhere between them they come in about as strong: both heard, flipping
    let fight = 0, both = false;
    for (let x = -20000; x <= 20000; x += 500) {
        const m = mixFor('FM', receive([a, b], 'FM', 99.1, x, 0));
        fight = Math.max(fight, m.fight); both = both || m.slots.length === 2;
    }
    assert.ok(both && fight > 0.5);
    const nearA = mixFor('FM', receive([a, b], 'FM', 99.1, -45000, 0));
    assert.equal(nearA.slots[0].id, 'a');
    assert.ok(nearA.slots.length === 1 || nearA.slots[1].gain < 0.1);
});

test('AM stations on one channel mix and whistle', () => {
    const a = { id: 'a', band: 'AM', freq: 1340, cls: 'C', x: -40000, z: 0, reach: 40, nightReach: 30, day: 1, night: 1 };
    const b = { id: 'b', band: 'AM', freq: 1340, cls: 'C', x: 40000, z: 0, reach: 40, nightReach: 30, day: 1, night: 1 };
    const m = mixFor('AM', receive([a, b], 'AM', 1340, 0, 0));
    assert.equal(m.slots.length, 2);
    assert.ok(m.whistle > 0);
    assert.ok(m.mono && m.cutoff <= 5000);
});

test('right next to a big transmitter it turns up off channel (overload)', () => {
    const big = { id: 'big', band: 'FM', freq: 97.9, x: 0, z: 0, reach: 66 };
    const h = receive([big], 'FM', 98.5, 300, 0);
    assert.ok(h.length && h[0].image);
    assert.equal(receive([big], 'FM', 98.5, 40000, 0).length, 0);
});

test('seek finds the next strong channel and wraps', () => {
    const f = seekFrom(S, 'FM', 104.7, 1, 0, 0);
    assert.ok(f !== null && f !== 104.7);
    const back = seekFrom(S, 'FM', 88.1, -1, 0, 0);
    assert.ok(back !== null);
    assert.equal(seekFrom([], 'FM', 100.1, 1, 0, 0), null);
});

test('night comes on at dusk and goes at dawn', () => {
    assert.equal(nightness(12), 0);
    assert.equal(nightness(23), 1);
    assert.equal(nightness(3), 1);
    assert.ok(nightness(19.6) > 0 && nightness(19.6) < 1);
});

test('the AM clear-channel stations are on the dial', () => {
    assert.ok(am('WLW'), 'WLW 700');
    assert.ok(am('WTAM'), 'WTAM 1100');
});
