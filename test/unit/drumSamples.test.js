import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DRUM_MAP, drumLayer, drumOnset } from '../../js/game/drumSamples.js';
import { Band } from '../../js/game/band.js';
import { BrookwoodHouse, wx, wz } from '../../js/game/brookwoodHouse.js';

const dir = new URL('../../media/drums/', import.meta.url);
const kit = JSON.parse(fs.readFileSync(new URL('kit.json', dir), 'utf8'));

test('every drum number plays a piece the kit has, and every file it names is there', () => {
    for (const [n, m] of Object.entries(DRUM_MAP)) assert.ok(kit[m.p], `${n}: ${m.p}`);
    // the numbers in a real Songsterr tab (Enter Sandman): Guitar Pro's own above 90 must not fall through to anything else
    for (const n of [36, 41, 43, 44, 45, 46, 47, 48, 49, 50, 52, 57, 91, 92, 97, 98]) assert.ok(DRUM_MAP[n], String(n));
    assert.equal(DRUM_MAP[92].p, 'hatH');
    assert.equal(DRUM_MAP[91].p, 'rim');
    assert.ok(DRUM_MAP[97].choke && DRUM_MAP[98].choke);
    for (const layers of Object.values(kit)) for (const takes of layers) for (const f of takes) assert.ok(fs.existsSync(new URL(f, dir)), f);
});

test('harder hits use harder recordings; a hit starts where the sound does', () => {
    assert.equal(drumLayer(5, 0).layer, 0);
    assert.equal(drumLayer(5, 0.34).layer, 1);     // a ghost note
    assert.equal(drumLayer(5, 0.85).layer, 3);     // a plain hit
    assert.equal(drumLayer(5, 1.2).layer, 4);
    assert.ok(drumLayer(5, 0.85).gain > drumLayer(5, 0.34).gain);
    const d = new Float32Array(48000);
    d[2400] = 0.5;
    assert.ok(Math.abs(drumOnset(d, 48000) - (0.05 - 0.0015)) < 1e-6);
    assert.equal(drumOnset(new Float32Array(10), 48000), 0);
});

test('the band plays every other part of the song, not the one on the guitar', () => {
    const notes = { measures: [{ signature: [4, 4], voices: [{ beats: [{ duration: [1, 4], notes: [{ string: 0, fret: 3 }] }] }] }], tuning: [64, 59, 55, 50, 45, 40], strings: 6 };
    const tr = (partId, instrumentId, name) => ({ ...notes, partId, instrumentId, name });
    const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const band = new Band({ rig: {}, storage });
    const found = band.importParts('Song', [tr(0, 41, 'Lead Vocals'), tr(1, 25, 'Acoustic'), tr(2, 30, 'Lead'), tr(3, 30, 'Rhythm'), tr(4, 34, 'Bass'), tr(5, 1024, 'Drums'), tr(6, 0, 'Piano')], 0, 3);
    assert.deepEqual(found, ['vocals', 'guitar', 'guitar 2', 'bass', 'drums', 'keys']);
    const again = new Band({ rig: {}, storage });
    again.load('Song');
    assert.equal(again.parts['guitar 2'].id, 30);       // (saved with its instrument: it's what picks its tone)
});

test('the Strat and its amp are in the living room, and clear of the way in from the front door', () => {
    const h = new BrookwoodHouse({ floor: 0 }), { stand, amp } = h.guitarSpots(), R = 0.4;
    assert.equal(stand.y, 0);
    assert.equal(amp.y, 0);
    const hits = (x, z) => h.colliders.some(([x0, z0, x1, z1, y0, y1]) => y0 < 1.8 && y1 > 0.1 && x > Math.min(x0, x1) - R && x < Math.max(x0, x1) + R && z > Math.min(z0, z1) - R && z < Math.max(z0, z1) + R);
    assert.ok(hits(stand.x, stand.z) && hits(amp.x, amp.z));
    assert.ok(!hits(stand.x, stand.z + 1.2) && !hits(amp.x, amp.z + 1.3), 'room to stand at them');
    for (let px = 815; px < 900; px += 5) assert.ok(!hits(wx(px), wz(370)), `the way in, at ${px}`);
});
