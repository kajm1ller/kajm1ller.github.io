import test from 'node:test';
import assert from 'node:assert/strict';
import { trackKind, partEvents, vowelOf, Band } from '../../js/game/band.js';
import { tabToSong } from '../../js/game/guitar.js';

// made-up parts in the shape of Songsterr's
const beat = (num, den, notes, extra = {}) => Object.assign({ duration: [num, den], notes: notes.length ? notes : [{ rest: true }] }, notes.length ? {} : { rest: true }, extra);
const drums = () => ({ instrumentId: 1024, instrument: 'Drums', strings: 6, automations: { tempo: [{ measure: 0, bpm: 120 }, { measure: 2, bpm: 60 }] }, measures: [
    { signature: [4, 4], voices: [{ beats: [beat(1, 4, [{ string: 0, fret: 36 }]), beat(1, 4, [{ string: 0, fret: 38 }]), beat(1, 4, [{ string: 0, fret: 36 }, { string: 1, fret: 42 }]), beat(1, 4, [{ string: 0, fret: 38 }])] }] },
    { repeatStart: true, repeat: 2, voices: [{ beats: [beat(1, 1, [{ string: 0, fret: 49 }])] }] },
    { voices: [{ beats: [beat(1, 2, [{ string: 0, fret: 36 }])] }] }        // (a short measure: padded to 4/4)
] });

test('band: which tracks are drums, bass, vocals', () => {
    assert.equal(trackKind(drums()), 'drums');
    assert.equal(trackKind({ instrumentId: 33, measures: [] }), 'bass');
    assert.equal(trackKind({ instrumentId: 0, instrument: 'Lead Vocals', measures: [] }), 'vocals');
    assert.equal(trackKind({ instrumentId: 29, instrument: 'Overdriven Guitar', measures: [] }), 'guitar');
    assert.equal(trackKind({}), null);
});

test('band: a part in time, with the repeats and tempo changes the guitar sequence has', () => {
    const { events, length } = partEvents(drums(), 'drums');
    const times = [], notes = [];
    for (let i = 0; i < events.length; i += 5) { times.push(+events[i].toFixed(3)); notes.push(events[i + 1]); }
    // 4/4 at 120: beats every 0.5 s; the repeat plays measure 2 twice (2 s each); the last measure at 60 bpm
    assert.deepEqual(times, [0, 0.5, 1, 1, 1.5, 2, 4, 6]);
    assert.deepEqual(notes, [36, 38, 36, 42, 38, 49, 49, 36]);
    assert.equal(length, 2 + 2 + 2 + 4);
    // the guitar sequence of the same measures is just as long
    const g = drums(); g.instrumentId = 29;
    for (const m of g.measures) for (const b of m.voices[0].beats) for (const n of b.notes) if (!n.rest) { n.string = 0; n.fret = 3; }
    const sg = tabToSong(g);
    let secs = 0, bpm = sg.bpm;
    for (const st of sg.steps) { if (st.bpm) bpm = st.bpm; secs += st.len * 240 / bpm; }
    assert.ok(Math.abs(secs - length) < 1e-6, `guitar ${secs} band ${length}`);
});

test('band: bass from its own tuning; vocals one note each, a vowel per note', () => {
    const bass = { instrumentId: 33, strings: 4, tuning: [43, 38, 33, 28], measures: [{ signature: [4, 4], voices: [{ beats: [beat(1, 2, [{ string: 3, fret: 0 }]), beat(1, 2, [{ string: 0, fret: 5 }])] }] }] };
    const b = partEvents(bass, 'bass').events;
    assert.deepEqual([b[1], b[6]], [28, 48]);
    const vox = { instrumentId: 54, strings: 6, tuning: [64, 59, 55, 50, 45, 40], measures: [{ signature: [4, 4], voices: [{ beats: [beat(1, 2, [{ string: 0, fret: 0 }, { string: 1, fret: 0 }], { lyric: 'oh' }), beat(1, 2, [{ string: 0, fret: 2 }])] }] }] };
    const v = partEvents(vox, 'vocals').events;
    assert.equal(v.length, 10);                 // (two notes: the top one of the first beat only)
    assert.equal(v[4], 3);                      // 'oh' -> o
    assert.ok(v[9] === 0 || v[9] === 4);        // (no syllable: ooh / aah)
    assert.equal(vowelOf('night'), 2);
    assert.equal(vowelOf('...'), -1);
});

test('band: parts saved per song and loaded back', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const rig = { onSeqStart: null, onSeqStop: null, ctx: null };
    const band = new Band({ rig, storage });
    assert.deepEqual(band.importParts('Song', [drums(), { instrumentId: 29, measures: [] }]), ['drums']);
    const again = new Band({ rig: { onSeqStart: null, onSeqStop: null }, storage });
    assert.deepEqual(again.load('Song'), ['drums']);
    assert.equal(again.parts.drums.events.length, band.parts.drums.events.length);
    assert.equal(typeof rig.onSeqStart, 'function');      // (it follows the sequencer)
    again.forget('Song');
    assert.deepEqual(again.load('Song'), []);
});

test('band: the bass part plays into the bass\'s own rig, not a speaker of its own', () => {
    const node = () => ({ gain: { value: 0 }, connect(n) { (this.to = this.to || []).push(n); return n; } });
    const ctx = { createGain: node };
    const input = node(), rig = { ctx, onSeqStart: null, onSeqStop: null }, bassRig = { ctx, input, _ctx: () => ctx, _buffer: (m) => 'rig buffer ' + m };
    const band = new Band({ rig, bassRig, storage: null });
    band.parts = { bass: { events: [], id: 33 } };
    band._ensure();
    band.chains = {};
    const chain = band._chain('bass');
    assert.deepEqual(chain.to, [input]);
    assert.deepEqual(Object.keys(band.outs), []);
    assert.equal(band._string('bass', 33), 'rig buffer 33');
});
