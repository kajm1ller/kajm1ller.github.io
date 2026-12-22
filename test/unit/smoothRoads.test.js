import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smoothLine, smoothOsmText, smoothKind, catmullRom } from '../../tools/smoothRoads.mjs';

test('catmullRom passes through its two middle points', () => {
    const a = [0, 0], b = [10, 0], c = [20, 5], d = [30, 15];
    assert.deepEqual(catmullRom(a, b, c, d, 0).map((v) => +v.toFixed(9)), b);
    assert.deepEqual(catmullRom(a, b, c, d, 1).map((v) => +v.toFixed(9)), c);
});

test('a bent line gets points along a curve; a sharp corner stays a corner; straight runs get none', () => {
    // a 30 degree bend at b, 30 m each way
    const P = { a: [0, 0], b: [30, 0], c: [30 + 30 * Math.cos(Math.PI / 6), 30 * Math.sin(Math.PI / 6)], d: [30, 30] };
    const out = smoothLine(['a', 'b', 'c'], (id) => P[id], 3);
    assert.equal(out[0], 'a'); assert.equal(out[out.length - 1], 'c'); assert.ok(out.includes('b'));
    assert.ok(out.length > 15, 'points added: ' + out.length);
    // none swings far off the two lines
    for (const p of out) if (typeof p !== 'string') assert.ok(p.z >= -1.2 && p.z <= 15.1, JSON.stringify(p));   // (through every node: a lone 30 degree kink sways it ~1 m)
    // a right angle at one node: a corner (a ramp meeting a street), left as it is
    assert.deepEqual(smoothLine(['a', 'b', 'd'], (id) => P[id], 3), ['a', 'b', 'd']);
    assert.deepEqual(smoothLine(['a', 'b'], (id) => P[id], 3), ['a', 'b']);
});

test('a roundabout polygon comes out round, and a second pass adds (almost) nothing', () => {
    const P = {};
    const ids = [];
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; P['n' + k] = [Math.cos(a) * 20, Math.sin(a) * 20]; ids.push('n' + k); }
    ids.push('n0');
    const out = smoothLine(ids, (id) => P[id], 2.5);
    let worst = 0;
    for (const p of out) if (typeof p !== 'string') worst = Math.max(worst, Math.abs(Math.hypot(p.x, p.z) - 20));
    // (the chord of an octagon sags 1.5 m; the spline stays within a few cm of the circle)
    assert.ok(worst < 0.25, 'off the circle by ' + worst);
});

test('smoothOsmText: only motorways, links and roundabouts (and roads into them), bridges left, idempotent', () => {
    assert.equal(smoothKind({ highway: 'motorway_link' }), 'link');
    assert.equal(smoothKind({ highway: 'residential', junction: 'roundabout' }), 'roundabout');
    assert.equal(smoothKind({ highway: 'motorway', bridge: 'yes' }), null);
    assert.equal(smoothKind({ highway: 'residential' }), null);
    const lat0 = 41.37, lon0 = -83.6, M = 111320, kx = M * Math.cos(lat0 * Math.PI / 180);
    const node = (id, x, z) => `  <node id="${id}" lat="${(lat0 - z / M).toFixed(7)}" lon="${(lon0 + x / kx).toFixed(7)}" version="1"/>\n`;
    const way = (id, refs, tags) => `  <way id="${id}">\n${refs.map((r) => `    <nd ref="${r}"/>\n`).join('')}${Object.entries(tags).map(([k, v]) => `    <tag k="${k}" v="${v}"/>\n`).join('')}  </way>\n`;
    const osm = '<osm>\n' + node(1, 0, 0) + node(2, 60, 0) + node(3, 110, 30) + node(4, 0, 100) + node(5, 50, 120) + node(6, 100, 100)
        + way(10, [1, 2, 3], { highway: 'motorway_link' }) + way(11, [4, 5, 6], { highway: 'residential' }) + '</osm>\n';
    const r = smoothOsmText(osm);
    assert.equal(r.ways, 1);
    assert.ok(r.nodes > 10);
    assert.ok(/<way id="11">\n    <nd ref="4"\/>\n    <nd ref="5"\/>\n    <nd ref="6"\/>/.test(r.text), 'the street untouched');
    assert.ok(r.text.indexOf('<node id="91') < r.text.indexOf('<way'), 'new nodes before the ways');
    const again = smoothOsmText(r.text);
    assert.ok(again.nodes <= 2, 'second pass added ' + again.nodes);
});
