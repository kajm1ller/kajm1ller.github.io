import test from 'node:test';
import assert from 'node:assert/strict';
import { pluckSamples, midiFreq, noteName, stepSeconds, normalizeState, tubeCurve, GuitarRig, STANDARD, TUNING_PRESETS, STRINGS, FRETS, SAVE_KEY, CHORDS, chordNotes, BENDS, bendTime, tabToSong, swingOffset, fmtLen, ARTICULATIONS, HARMONICS, barMap, advanceBar, validTs, PEDALS } from '../../js/game/guitar.js';
import { BASS, GuitarRig as BassRigClass, normalizeState as normState, tabToSong as tabSong } from '../../js/game/guitar.js';
import { fretY, NECK } from '../../js/game/guitarModels.js';

test('notes and frets: standard tuning, the 12th fret an octave up, fret spacing halves the string', () => {
    assert.deepEqual(STANDARD.map(noteName), ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
    assert.ok(Math.abs(midiFreq(69) - 440) < 1e-9);
    assert.ok(Math.abs(midiFreq(STANDARD[0] + 12) / midiFreq(STANDARD[0]) - 2) < 1e-9);
    assert.ok(Math.abs((fretY(12) - NECK.SADDLE_Y) * 2 - (fretY(0) - NECK.SADDLE_Y)) < 1e-9);
    for (const t of Object.values(TUNING_PRESETS)) assert.equal(t.length, STRINGS);
});

test('a plucked string sounds at its pitch and dies away', () => {
    const sr = 44100, f = 110;
    let seed = 1; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const d = pluckSamples(f, sr, 2, { rand });
    // autocorrelation peak near one period
    const at = (lag) => { let s = 0; for (let i = 2000; i < 12000; i++) s += d[i] * d[i + lag]; return s; };
    let best = 0, lagBest = 0;
    for (let lag = 200; lag < 800; lag++) { const v = at(lag); if (v > best) { best = v; lagBest = lag; } }
    assert.ok(Math.abs(sr / lagBest - f) < 2, `pitch ${sr / lagBest}`);
    const rms = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return Math.sqrt(s / (b - a)); };
    assert.ok(rms(sr * 1.5, sr * 1.7) < rms(0, sr * 0.2) * 0.6);
});

test('BPM: a quarter at 120 is half a second, sixteenths a quarter of that', () => {
    assert.equal(stepSeconds(120, 4), 0.5);
    assert.equal(stepSeconds(120, 16), 0.125);
    assert.ok(Math.abs(stepSeconds(90, 12) - (60 / 90) / 3) < 1e-12);
});

test('saved state is clamped: tunings in range, bad steps dropped, unknown amp settings reset', () => {
    const s = normalizeState({ tuning: [10, 45, 50, 55, 59, 99], bpm: 9999, div: 7, steps: [{ notes: [[0, 3], [9, 1], [2, 99]] }, null, { notes: [] }], amp: { channel: 'nope', gain: 4, cab: 'x' } });
    assert.equal(s.tuning[0], STANDARD[0] - 7);
    assert.equal(s.tuning[5], STANDARD[5] + 5);
    assert.equal(s.bpm, 300);
    assert.equal(s.div, 8);
    assert.deepEqual(s.steps, [{ notes: [[0, 3]] }, { notes: [] }]);
    assert.equal(s.amp.channel, 'clean');
    assert.equal(s.amp.gain, 1);
    const c = tubeCurve(25, 0.2);
    assert.ok(Math.max(...c) <= 1 && Math.min(...c) >= -1);
});

test('recording: notes become steps (a chord joins the last), unlimited, saved', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) };
    const rig = new GuitarRig({ audio: () => null, storage });
    rig.setRecording(true);
    rig.chordNext = true; rig._record(0, 3); rig._record(1, 2); rig._record(2, 2); rig.chordNext = false;
    for (let i = 0; i < 500; i++) rig._record(i % STRINGS, i % (FRETS + 1));
    rig.addRest();
    assert.equal(rig.steps.length, 502);
    assert.deepEqual(rig.steps[0].notes, [[0, 3], [1, 2], [2, 2]]);
    assert.deepEqual(rig.steps[501].notes, []);
    const again = new GuitarRig({ audio: () => null, storage });
    assert.equal(again.steps.length, 502);
    assert.ok(store.has(SAVE_KEY));
});

test('each step (rests too) can have its own length, saved; a bad one is dropped', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) };
    const rig = new GuitarRig({ audio: () => null, storage });
    rig.setRecording(true);
    rig._record(0, 3);
    rig.addRest();
    rig.setStepDiv(0, 2);
    rig.setStepDiv(1, 16);
    assert.deepEqual(new GuitarRig({ audio: () => null, storage }).steps.map((s) => s.div), [2, 16]);
    rig.setStepDiv(1, null);
    assert.equal('div' in rig.steps[1], false);
    assert.deepEqual(normalizeState({ steps: [{ notes: [], div: 7 }] }).steps, [{ notes: [] }]);
});

test('chords: held Shift / a drag makes one new step, the next chord its own; the chord list inserts real shapes', () => {
    const rig = new GuitarRig({ audio: () => null, storage: null });
    rig._record(0, 5);
    rig.chordNext = true; rig._record(1, 2); rig._record(2, 2); rig._record(2, 4); rig.chordNext = false;
    rig.chordNext = true; rig._record(4, 1); rig.chordNext = false;
    assert.deepEqual(rig.steps.map((st) => st.notes), [[[0, 5]], [[1, 2], [2, 4]], [[4, 1]]]);
    rig.addChord('C');
    assert.deepEqual(rig.steps[3].notes, [[1, 3], [2, 2], [3, 0], [4, 1], [5, 0]]);
    rig.addChord('nope');
    assert.equal(rig.steps.length, 4);
    for (const [name, shape] of Object.entries(CHORDS)) {
        assert.ok(/^[x0-9]{6}$/.test(shape), name);
        assert.ok(chordNotes(shape).every(([st, fr]) => st < STRINGS && fr <= FRETS), name);
    }
});

test('bends: kept on fretted notes in the menu, dropped on open strings / odd amounts; recorded and set per step', () => {
    const s = normalizeState({ steps: [{ notes: [[3, 7, 1], [2, 0, 1], [4, 5, 0.7], [1, 2, 2]] }] });
    assert.deepEqual(s.steps[0].notes, [[3, 7, 1], [2, 0], [4, 5], [1, 2, 2]]);
    const rig = new GuitarRig({ audio: () => null, storage: null });
    rig.setRecording(true);
    rig._record(3, 7, BENDS[1][0]); rig._record(2, 0, 1);
    assert.deepEqual(rig.steps.map((st) => st.notes), [[[3, 7, 1]], [[2, 0]]]);
    rig.addChord('A');
    rig.setStepBend(2, 0.5);
    assert.ok(rig.steps[2].notes.every((n) => (n[1] > 0 ? n[2] === 0.5 : n.length === 2)));
    rig.setStepBend(2, null);
    assert.ok(rig.steps[2].notes.every((n) => n.length === 2));
    assert.ok(bendTime(0.05) >= 0.06 && bendTime(10) <= 0.3);
});

// a made-up track in the shape of a Songsterr part (strings counted from the highest, as Songsterr does)
const beat = (num, den, notes, extra = {}) => Object.assign({ duration: [num, den], notes: notes.length ? notes : [{ rest: true }] }, notes.length ? {} : { rest: true }, extra);
const fakeTrack = () => ({
    strings: 6, tuning: [64, 59, 55, 50, 45, 38], automations: { tempo: [{ measure: 0, bpm: 90 }] },
    measures: [
        { signature: [4, 4], voices: [{ beats: [beat(1, 4, [{ string: 5, fret: 3 }]), beat(3, 16, [{ string: 0, fret: 0 }, { string: 1, fret: 1 }]), beat(1, 16, []), beat(1, 12, [{ string: 2, fret: 7, bend: { tone: 100 } }]), beat(1, 6, [{ string: 2, fret: 7, tie: true }]), beat(1, 4, [{ string: 3, fret: 30 }, { string: 4, fret: 2, dead: true }])] }] },
        { repeatStart: true, voices: [{ beats: [beat(1, 1, [{ string: 4, fret: 1 }])] }] },
        { alternateEnding: [1], repeat: 2, voices: [{ beats: [beat(1, 1, [{ string: 4, fret: 2 }])] }] },
        { alternateEnding: [2], voices: [{ beats: [beat(1, 1, [{ string: 4, fret: 3 }])] }] }
    ]
});

test('Songsterr tracks: exact lengths, ties ring on, notation as effects, repeats with endings, tuning, tempo, swing', () => {
    const tr = fakeTrack();
    const b0 = tr.measures[0].voices[0].beats;
    b0[0].notes[0].vibrato = true;
    b0[1].palmMute = true;
    b0[0].notes[0].slide = 'shift';
    b0[3].notes[0].bend = { tone: 100, points: [{ position: 0, tone: 0 }, { position: 30, tone: 100 }, { position: 60, tone: 0 }] };
    b0[1].upStroke = true;
    b0[1].velocity = 'pp';
    b0[0].somethingNew = 1;
    tr.measures[1].tripletFeel = '8th';
    tr.automations.tempo.push({ measure: 3, bpm: 120 });
    const sg = tabToSong(tr);
    assert.equal(sg.bpm, 90);
    assert.equal(sg.swing, 8);
    assert.deepEqual(sg.tuning, [38, 45, 50, 55, 59, 64]);     // drop D, low to high
    // one step per beat, its exact length: measure 1 adds up to a whole note, then the repeat plays 4 whole-note measures
    const total = sg.steps.reduce((a, x) => a + x.len, 0);
    assert.ok(Math.abs(total - 5) < 1e-9, `total ${total}`);
    assert.deepEqual(sg.steps.slice(0, 6).map((x) => fmtLen(x.len)), ['1/4', '3/16', '1/16', '1/12', '1/6', '1/4']);
    const st = sg.steps;
    assert.deepEqual(st[0].notes, [[0, 3, 0, { sl: 'to', vib: 1 }]]);           // Songsterr's string 5 (the lowest) is ours 0
    assert.deepEqual(st[1].notes, [[5, 0, 0, { pm: 1 }], [4, 1, 0, { pm: 1 }]]); // palm mute on the beat: on its notes
    assert.ok(st[1].up && st[1].dyn === 0.4);
    assert.deepEqual(st[3].notes[0][3].bc, [[0, 0], [0.5, 2], [1, 0]]);          // bend and release
    assert.deepEqual(st[4].notes, []);                                            // the tie rings on
    assert.deepEqual(st[5].notes, [[1, 2, 0, { dead: 1 }]]);                      // fret 30 dropped, the dead note kept
    assert.equal(sg.notesDropped, 1);
    assert.deepEqual(sg.ignored, ['somethingNew']);
    // the repeat: 1, 2 (1st ending), 1, 3 (2nd ending), the tempo change on the measure it's in
    assert.deepEqual(st.slice(6).map((x) => x.notes[0][1]), [1, 2, 1, 3]);
    assert.equal(st[9].bpm, 120);
    assert.throws(() => tabToSong({}), /not a Songsterr track/);
    // seven strings: the low B is dropped, the other six kept
    const seven = fakeTrack(); seven.strings = 7; seven.tuning = [64, 59, 55, 50, 45, 40, 35];
    seven.measures[0].voices[0].beats[0].notes = [{ string: 6, fret: 0 }];
    assert.equal(tabToSong(seven).notesDropped, 2);
    // a grace note takes its time from the beat after
    const gr = fakeTrack(); gr.measures[0].voices[0].beats.unshift(beat(1, 16, [{ string: 5, fret: 2 }], { graceNote: 'beforeBeat' }));
    const gs = tabToSong(gr).steps;
    assert.ok(gs[0].len === 1 / 32 && Math.abs(gs[1].len - (1 / 4 - 1 / 32)) < 1e-9);
    // a tied note isn't picked again but its string is kept ringing (the sequencer damps every other string)
    const tt = tabToSong(fakeTrack()).steps.find((x) => x.tie);
    assert.ok(tt && tt.notes.length === 0 && tt.tie[0] === 3);
});

test('notation: effects saved and cleaned; swing plays pairs long-short; step articulations', () => {
    const s = normalizeState({ swing: 8, steps: [{ notes: [[2, 5, 0, { sl: 'to', vib: 1, bogus: 1 }], [3, 0, 0, { harm: 'n' }], [1, 3, 0, { sl: 'nope' }]], len: 3 / 16, trem: 16, up: true, bpm: 140, dyn: 0.5 }] });
    assert.deepEqual(s.steps[0], { notes: [[2, 5, 0, { sl: 'to', vib: 1 }], [3, 0, 0, { harm: 'n' }], [1, 3]], len: 3 / 16, trem: 16, up: true, bpm: 140, dyn: 0.5 });
    assert.equal(normalizeState({ swing: 5 }).swing, 0);
    // swing 8ths: the first 8th of each beat takes 2/3 of it, the second 1/3; the beat itself doesn't move
    assert.ok(Math.abs(swingOffset(1 / 8, 8) - (1 / 6 - 1 / 8)) < 1e-12);
    assert.ok(Math.abs(swingOffset(1 / 4, 8)) < 1e-12 && Math.abs(swingOffset(0, 8)) < 1e-12);
    assert.equal(swingOffset(1 / 8, 0), 0);
    const rig = new GuitarRig({ audio: () => null, storage: null });
    rig.addChord('A');
    rig.setStepFx(0, 'pm');
    assert.ok(rig.steps[0].notes.every((n) => n[3] && n[3].pm));
    rig.setStepFx(0, 'trem');
    assert.ok(rig.steps[0].trem === 16 && rig.steps[0].notes.every((n) => !n[3]));
    rig.setStepFx(0, '');
    assert.ok(!rig.steps[0].trem && rig.steps[0].notes.every((n) => n.length === 2));
    assert.ok(Object.values(ARTICULATIONS).every((a) => a.name && (a.fx || a.step)));
    assert.equal(HARMONICS[12], 12);
});

test('songs: an imported tab is saved and loaded, others kept by name', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) };
    const rig = new GuitarRig({ audio: () => null, storage });
    rig.addRest(); rig.saveSong('mine');
    rig.importTab(fakeTrack(), 'Fake tab');
    assert.deepEqual(rig.songNames(), ['Fake tab', 'mine']);
    assert.equal(rig.s.bpm, 90);
    assert.ok(rig.steps.length > 5);
    rig.loadSong('mine');
    assert.equal(rig.steps.length, 1);
    rig.deleteSong('mine');
    assert.deepEqual(rig.songNames(), ['Fake tab']);
    assert.throws(() => rig.importTab({ measures: [{ voices: [{ beats: [] }] }] }, 'x'), /no notes/);
});

test('time signatures: bars in any meter, changes, short measures padded, swing counted per bar', () => {
    assert.ok(validTs([7, 8]) && validTs([13, 16]) && !validTs([4, 3]) && !validTs([0, 4]));
    assert.equal(normalizeState({ ts: [5, 4] }).ts.join('/'), '5/4');
    assert.equal(normalizeState({ ts: [5, 3] }).ts.join('/'), '4/4');
    // 7/8: seven eighths a bar; a change to 3/4 mid-bar starts a fresh bar
    const eighths = (n) => Array.from({ length: n }, () => ({ notes: [], len: 1 / 8 }));
    const steps = [...eighths(9), { notes: [], len: 1 / 4, ts: [3, 4] }, ...eighths(5)];
    const m = barMap(steps, [7, 8]);
    assert.deepEqual(m.map((x) => x.bar), [1, 0, 0, 0, 0, 0, 0, 2, 0, 3, 0, 0, 0, 0, 4]);
    assert.deepEqual(m[14].ts, [3, 4]);
    // a note held over a bar line: the line falls inside it
    assert.deepEqual(advanceBar(3 / 8, 1, [4, 4]), { pos: 3 / 8, wraps: 1 });
    // the import: 7/8 then 3/4; a short measure and an empty one still take their whole bar
    const tr = { tuning: [64, 59, 55, 50, 45, 40], measures: [
        { signature: [7, 8], voices: [{ beats: [beat(1, 4, [{ string: 0, fret: 1 }]), beat(1, 4, [{ string: 0, fret: 2 }])] }] },   // 4/8 of 7/8 written
        { voices: [{ beats: [] }] },
        { signature: [3, 4], voices: [{ beats: [beat(3, 4, [{ string: 0, fret: 3 }])] }] }
    ] };
    const sg = tabToSong(tr);
    assert.deepEqual(sg.ts, [7, 8]);
    const lens = sg.steps.map((x) => fmtLen(x.len));
    assert.deepEqual(lens, ['1/4', '1/4', '3/8', '7/8', '3/4']);
    assert.deepEqual(sg.steps[4].ts, [3, 4]);
    assert.deepEqual(barMap(sg.steps, sg.ts).map((x) => x.bar), [1, 0, 0, 2, 3]);
});

test('pedal board: ten pedals, a looper among them; switches and knobs saved and clamped', () => {
    assert.equal(PEDALS.length, 10);
    assert.ok(PEDALS.some((p) => p.id === 'looper'));
    assert.equal(new Set(PEDALS.map((p) => p.id)).size, 10);
    const s = normalizeState({ pedals: { od: { on: true, k: { drive: 3, tone: -1 } }, nope: { on: true } } });
    assert.equal(s.pedals.od.on, true);
    assert.deepEqual([s.pedals.od.k.drive, s.pedals.od.k.tone, s.pedals.od.k.level], [1, 0, 0.5]);
    assert.equal(s.pedals.delay.on, false);
    assert.equal(s.pedals.looper.on, true);          // (the looper's on by default: it only plays what you record)
    assert.ok(!('nope' in s.pedals));
    const store = new Map();
    const rig = new GuitarRig({ audio: () => null, storage: { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) } });
    rig.setPedal('delay', { on: true, k: { time: 0.8 } });
    const again = new GuitarRig({ audio: () => null, storage: { getItem: (k) => store.get(k) || null, setItem: () => {} } });
    assert.ok(again.s.pedals.delay.on && again.s.pedals.delay.k.time === 0.8);
    assert.equal(rig.looperCmd('press'), false);      // no audio yet: nothing to press
});

test('the bass: four strings tuned EADG, its own save, a Songsterr bass track comes in with its own tuning', () => {
    const S = normState({ steps: [{ notes: [[3, 5], [4, 5]] }] }, BASS);
    assert.deepEqual(S.tuning, [28, 33, 38, 43]);
    assert.deepEqual(S.steps[0].notes, [[3, 5]]);            // (no fifth string)
    assert.equal(S.amp.cab, '1x15 Bass-ish');
    const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    const rig = new BassRigClass({ inst: BASS, storage });
    rig.save();
    assert.ok(store.has('kajsim.bass.v1') && !store.has('kajsim.guitar.v1'));
    const sg = tabSong({ strings: 4, tuning: [43, 38, 33, 28], measures: [{ signature: [4, 4], voices: [{ beats: [{ duration: [1, 1], notes: [{ string: 3, fret: 3 }] }] }] }] }, BASS);
    assert.deepEqual(sg.tuning, [28, 33, 38, 43]);
    assert.deepEqual(sg.steps[0].notes, [[0, 3]]);           // (Songsterr's string 3 is the low E)
});
