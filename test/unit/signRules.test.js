import { test } from 'node:test';
import assert from 'node:assert/strict';
import { junctionControl, parseMph, defaultMph } from '../../tools/ohio/signRules.mjs';

const app = (dx, dz, rank, extra = {}) => ({ dx, dz, rank, incoming: true, roundabout: false, osm: null, ...extra });

test('a side street meeting a main road stops, the main road runs free', () => {
    const c = junctionControl([app(1, 0, 3), app(-1, 0, 3), app(0, 1, 1)]);
    assert.deepEqual(c, [null, null, 'stop']);
});

test('a 4-way of side streets: one axis stops, the other runs free', () => {
    const c = junctionControl([app(1, 0, 1), app(0, 1, 1), app(-1, 0, 1), app(0, -1, 1)], 0.3);
    assert.equal(c.filter((v) => v === 'stop').length, 2);
    assert.equal(c[0] === null, c[2] === null);   // opposite approaches alike
});

test('four equal tertiary approaches are an all-way stop', () => {
    const c = junctionControl([app(1, 0, 2), app(0, 1, 2), app(-1, 0, 2), app(0, -1, 2)]);
    assert.deepEqual(c, ['allway', 'allway', 'allway', 'allway']);
});

test('OSM tags win, and only one-way traffic coming in gets a sign', () => {
    const c = junctionControl([app(1, 0, 1, { osm: 'yield' }), app(-1, 0, 1), app(0, 1, 3, { incoming: false })]);
    assert.deepEqual(c, ['yield', null, null]);
    const all = junctionControl([app(1, 0, 3, { osm: 'all' }), app(-1, 0, 3), app(0, 1, 1)]);
    assert.deepEqual(all, ['allway', 'allway', 'allway']);
});

test('roads into a roundabout yield', () => {
    const c = junctionControl([app(1, 0, 1, { roundabout: true }), app(-1, 0, 1, { roundabout: true }), app(0, 1, 2)]);
    assert.deepEqual(c, [null, null, 'yield']);
});

test('speed limits', () => {
    assert.equal(parseMph('35 mph'), 35);
    assert.equal(parseMph('88'), 55);
    assert.equal(parseMph('none'), 0);
    assert.equal(defaultMph('residential', false), 25);
    assert.equal(defaultMph('secondary', false), 55);
    assert.equal(defaultMph('service', true), 0);
});
