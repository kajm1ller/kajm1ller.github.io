import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { nearestNote, stringVoice } from '../../js/game/stringSamples.js';
import { chooseNotes } from '../../tools/buildStringSamples.mjs';

const map = (kind) => JSON.parse(fs.readFileSync(new URL(`../../media/${kind}/map.json`, import.meta.url), 'utf8'));

test('a note plays the sample on its own string when one is close, else the nearest pitch', () => {
    const notes = [{ midi: 40, string: 0 }, { midi: 45, string: 1 }, { midi: 50, string: 2 }];
    assert.equal(nearestNote(notes, 44, 0).midi, 40);     // (low E at fret 4: still the low E's sample)
    assert.equal(nearestNote(notes, 44, 1).midi, 45);
    assert.equal(nearestNote(notes, 49, 0).midi, 50);     // (9 up the low E: nearer on the D string)
    assert.equal(nearestNote(notes, 49).midi, 50);
});

test('the baked guitar and bass cover every note the instruments can play, each with its files', () => {
    for (const [kind, lo, hi] of [['guitar', 33, 86], ['bass', 26, 65]]) {
        const m = map(kind);
        for (let midi = lo; midi <= hi; midi++) {
            const n = nearestNote(m, midi);
            assert.ok(Math.abs(n.midi - midi) <= (kind === 'bass' ? 3 : 5), `${kind} ${midi}: nearest ${n.midi}`);
        }
        for (const n of m) for (const takes of n.layers) {
            assert.ok(takes.length >= 1);
            for (const f of takes) assert.ok(fs.existsSync(new URL(`../../media/${kind}/${f}`, import.meta.url)), f);
        }
    }
    assert.equal(stringVoice('guitar', 40), null);      // (nothing loaded under Node: guitar.js falls back to its synth)
});

test('the bake keeps every nth pitch, soft and hard layers, and falls back to hard where a note has no soft takes', () => {
    const found = [];
    for (const midi of [40, 41, 42, 43]) for (const layer of [0, 1]) for (const take of [1, 2, 3]) if (!(midi === 43 && layer === 0)) found.push({ midi, string: -1, layer, take });
    const n = chooseNotes(found, { layers: 2, takes: 2, every: 3 });
    assert.deepEqual(n.map((x) => x.midi), [40, 43]);
    assert.deepEqual(n[0].layers.map((l) => l.map((f) => f.take)), [[1, 2], [1, 2]]);
    assert.equal(n[1].layers[0][0].layer, 1);
});
