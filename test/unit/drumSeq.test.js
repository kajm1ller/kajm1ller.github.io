import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DrumSequencer, tabToDrumSong, findDrumTrack, normalizeDrumSong, rowsFor, bestDiv, barDiv } from '../../js/game/drumSeq.js';
import { partEvents } from '../../js/game/band.js';
import { DRUM_MAP } from '../../js/game/drumSamples.js';
import { pieceForNote, bassFinger, aimArm } from '../../js/game/bandCrew.js';
import { BrookwoodHouse } from '../../js/game/brookwoodHouse.js';

const beat = (n, d, frets, extra = {}) => ({ duration: [n, d], notes: frets.map((fret) => ({ string: 0, fret })), ...extra });
const drums = () => ({
    instrumentId: 1024, name: 'Drums', songId: 7, automations: { tempo: [{ measure: 0, bpm: 100 }, { measure: 2, bpm: 80 }] },
    measures: [
        { signature: [4, 4], repeatStart: true, voices: [{ beats: [beat(1, 4, [36, 42]), beat(1, 4, [38]), beat(1, 8, [36], { velocity: 'fff' }), beat(1, 8, [92]), beat(1, 4, [91])] }] },
        { repeatEnd: true, repeat: 2, voices: [{ beats: [beat(1, 1, [49])] }] },
        { signature: [7, 8], voices: [{ beats: [{ rest: true, duration: [1, 8], notes: [{ rest: true }] }, beat(3, 4, [36])] }] }
    ]
});
const fakeStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

test('a Songsterr drum part becomes bars: repeats played out, signatures and tempo changes kept, same notes as the band plays', () => {
    const t = drums(), s = tabToDrumSong(t, 'x');
    assert.equal(s.bars.length, partEvents(t, 'drums').length > 0 ? 5 : 0);       // 2 x 2 repeated + the last
    assert.deepEqual(s.bars[0].ts, [4, 4]);
    assert.equal(s.bars[0].bpm, 100);
    assert.deepEqual(s.bars[4].ts, [7, 8]);
    assert.equal(s.bars[4].bpm, 80);
    assert.deepEqual(s.bars[0].hits.map((h) => h.slice(0, 2)), [[0, 36], [0, 42], [0.25, 38], [0.5, 36], [0.625, 92], [0.75, 91]]);
    assert.ok(s.bars[0].hits[3][2] > s.bars[0].hits[2][2]);                       // (fff is harder)
    assert.equal(s.bars.reduce((n, b) => n + b.hits.length, 0), partEvents(t, 'drums').events.length / 5);
    assert.equal(s.div, 8);
});

test('it finds the drums among a song\'s parts, and refuses what isn\'t one', () => {
    const guitar = { instrumentId: 30, name: 'Lead', measures: [{ voices: [{ beats: [beat(1, 4, [3])] }] }] };
    const silent = { instrumentId: 1024, name: 'Drums', measures: [{ voices: [{ beats: [{ rest: true, duration: [1, 1] }] }] }] };
    assert.equal(findDrumTrack([guitar, silent]), null);
    assert.equal(findDrumTrack([guitar, silent, drums()]).songId, 7);
    assert.throws(() => tabToDrumSong({}, 'x'));
});

test('bad saved data comes out safe to play', () => {
    const s = normalizeDrumSong({ name: 5, swing: 3, div: 7, bars: [{ ts: 'no', bpm: 9999, hits: [[9, 36], [0, 'x'], [-1, 36], [0.5, 200], [0.25, 38, 99], 'junk'] }, null] });
    assert.deepEqual(s.bars[0].ts, [4, 4]);
    assert.equal(s.bars[0].bpm, 300);
    assert.deepEqual(s.bars[0].hits, [[0.25, 38, 1.2]]);
    assert.equal(s.bars[1].hits.length, 0);
    assert.equal(s.swing, 0);
    assert.equal(normalizeDrumSong(null).bars.length, 1);
});

test('editing: cells on and off, bars added and removed, tempo carries, saved songs come back', () => {
    const S = new DrumSequencer({ audio: () => null, hit() {}, storage: fakeStore() });
    S.toggle(0, 4, 38);
    assert.deepEqual(S.song.bars[0].hits, [[0.25, 38, 0.85]]);
    S.toggle(0, 4, 38);
    assert.equal(S.song.bars[0].hits.length, 0);
    S.toggle(0, 99, 38);                                    // (past the bar's end)
    assert.equal(S.song.bars[0].hits.length, 0);
    S.toggle(0, 0, 36);
    S.addBar(0, true);
    assert.equal(S.song.bars[1].hits.length, 1);
    assert.equal(S.bpmAt(1), 120);
    S.setBpm(1, 90);
    S.addBar(1);
    assert.equal(S.bpmAt(2), 90);
    S.removeBar(1);                                         // (its tempo holds for what follows)
    assert.equal(S.bpmAt(1), 90);
    S.removeBar(0);
    assert.ok(S.song.bars[0].bpm);
    S.setTs(0, [3, 4]);
    assert.deepEqual(S.song.bars[0].ts, [3, 4]);
    assert.ok(S.saveSong('mine'));
    S.setSong(normalizeDrumSong(null));
    assert.deepEqual(S.songNames(), ['mine']);
    assert.ok(S.loadSong('mine'));
    assert.deepEqual(S.song.bars[0].ts, [3, 4]);
    assert.equal(rowsFor(normalizeDrumSong({ bars: [{ hits: [[0, 120]] }] }))[0][0], 120);     // (a number the list hasn't got)
});

test('playing: each hit at its time, across a tempo change and a time change, and round again', () => {
    const ctx = { currentTime: 0 }, hits = [];
    const S = new DrumSequencer({ audio: () => ctx, hit: (n, v, t) => hits.push([n, +t.toFixed(4)]), storage: fakeStore() });
    S.setSong(normalizeDrumSong({ bars: [{ ts: [4, 4], bpm: 120, hits: [[0, 36], [0.5, 38]] }, { ts: [3, 4], bpm: 60, hits: [[0.5, 42]] }] }));
    S.start();
    for (ctx.currentTime = 0; ctx.currentTime < 8; ctx.currentTime += 0.05) S._schedule();
    S.stop();
    const at = 0.08;   // the lead-in
    assert.deepEqual(hits.slice(0, 5).map((h) => h[0]), [36, 38, 42, 36, 38]);
    assert.ok(Math.abs(hits[0][1] - at) < 1e-3);
    assert.ok(Math.abs(hits[1][1] - (at + 1)) < 1e-3);
    assert.ok(Math.abs(hits[2][1] - (at + 2 + 2)) < 1e-3);       // bar 2 at 60 bpm, half a whole note in
    assert.ok(Math.abs(hits[3][1] - (at + 2 + 3)) < 1e-3);       // its 3/4 is 3 s, then round again
    S.setSong(normalizeDrumSong({ loop: false, bars: [{ hits: [[0, 36]] }] }));
    S.start();
    for (ctx.currentTime = 8; ctx.currentTime < 12; ctx.currentTime += 0.05) S._schedule();
    assert.equal(S.playing, false);
    assert.equal(bestDiv([{ hits: [[1 / 12, 36]] }]), 12);
    // one odd hit doesn't change every bar's grid, only its own
    const many = Array.from({ length: 200 }, () => ({ hits: [[0.25, 36]] }));
    assert.equal(bestDiv([...many, { hits: [[1 / 48, 36]] }]), 8);
    assert.equal(barDiv({ hits: [[0.25, 36]] }, 8), 8);
    assert.equal(barDiv({ hits: [[1 / 16, 36]] }, 8), 16);
    assert.equal(barDiv({ hits: [[1 / 7, 36]] }, 8), 48);        // (fits nothing: as fine as it goes)
});

test('every drum number has somewhere on the kit to land', () => {
    for (const n of Object.keys(DRUM_MAP)) assert.ok(pieceForNote(+n), n);
    assert.equal(pieceForNote(36).id, 'kick');
    assert.equal(pieceForNote(91).id, 'snare');
    assert.equal(pieceForNote(92).id, 'hatO');
    assert.equal(pieceForNote(41).id, 'floor');
    assert.equal(pieceForNote(200), null);
});

test('the bass player finds each note on the bass, near where the hand is', () => {
    assert.deepEqual(bassFinger(28), { string: 0, fret: 0 });
    assert.deepEqual(bassFinger(33, 5), { string: 0, fret: 5 });
    assert.deepEqual(bassFinger(43, 12), { string: 1, fret: 10 });
    assert.equal(bassFinger(20), null);       // (below the bass)
});

test('an arm aimed at something the hand can reach gets there', () => {
    const torso = new THREE.Object3D(), shoulder = new THREE.Object3D(), elbow = new THREE.Object3D(), hand = new THREE.Object3D();
    shoulder.position.set(0.27, 0.5, 0);
    elbow.position.set(0, -0.29, 0);
    hand.position.set(0, -0.3, 0);
    torso.add(shoulder); shoulder.add(elbow); elbow.add(hand);
    for (const t of [[0.5, 0.3, 0.3], [0.2, 0.15, 0.25], [0, 0.2, 0.3], [0.6, 0.4, 0.15]]) {
        for (const out of [0, 0.5, -0.4]) {
            aimArm(shoulder, elbow, new THREE.Vector3(...t), out);
            torso.updateMatrixWorld(true);
            const got = hand.getWorldPosition(new THREE.Vector3());
            assert.ok(got.distanceTo(new THREE.Vector3(...t)) < 0.005, `${t} with ${out}: ${got.toArray().map((x) => x.toFixed(3))}`);
        }
    }
});

test('the bass player stands clear of the walls and furniture', () => {
    const h = new BrookwoodHouse({ floor: 0 }), s = h.bassistSpot(), R = 0.35;
    assert.ok(!h.colliders.some(([x0, z0, x1, z1, y0, y1]) => y0 < 1.8 && y1 > 0.1 && s.x > Math.min(x0, x1) - R && s.x < Math.max(x0, x1) + R && s.z > Math.min(z0, z1) - R && s.z < Math.max(z0, z1) + R));
});
