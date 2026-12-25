import test from 'node:test';
import assert from 'node:assert/strict';
import { Ambience, ambienceMix } from '../../js/game/ambience.js';

const at = (o) => ambienceMix({ hour: 12, type: 'PARK', wind: 0.1, x: 0, z: 0, people: [], ...o });

test('birds by day, most at dawn; crickets and owls by night; neither in the rain', () => {
    assert.ok(at({}).birds > 10 && at({}).crickets < 0.01 && at({}).owls < 0.02);
    assert.ok(at({ hour: 6.8 }).birds > at({}).birds * 1.5);
    assert.ok(at({ hour: 23 }).birds < 0.01 && at({ hour: 23 }).crickets > 0.5 && at({ hour: 23 }).owls > 0.5);
    assert.ok(at({ rain: 1 }).birds === 0 && at({ hour: 23, rain: 1 }).crickets === 0);
});

test('the shops are for cars, the park for birds; no traffic, none going by', () => {
    const shops = at({ type: 'COMMERCIAL' });
    assert.ok(shops.cars > at({}).cars * 2 && shops.birds < at({}).birds / 2);
    assert.equal(at({ type: 'COMMERCIAL', traffic: 0 }).cars, 0);
});

test('you hear the people near you, not those across town, and less of everything indoors', () => {
    const crowd = (d) => at({ people: Array.from({ length: 8 }, (_, i) => ({ x: d, z: i })) }).people;
    assert.ok(crowd(4) > 0.6 && crowd(18) > 0 && crowd(18) < crowd(4) && crowd(40) === 0);
    assert.ok(at({ inside: true }).muffle < 0.5 && at({ inCar: true }).muffle < 0.5);
});

/** A stand-in AudioContext: counts what's connected to the speakers and refuses a value that isn't a number. */
function fakeCtx() {
    const C = { state: 'running', currentTime: 0, sampleRate: 8000, destination: { speakers: true }, heard: 0, osc: 0 };
    const param = () => { let v = 0; const ok = (x) => { assert.ok(Number.isFinite(x), 'a number'); v = x; }; return { get value() { return v; }, set value(x) { ok(x); }, setTargetAtTime: ok, setValueAtTime: ok, linearRampToValueAtTime: ok, exponentialRampToValueAtTime(x) { ok(x); assert.ok(x > 0); }, cancelScheduledValues() {} }; };
    const node = (...ps) => { const n = { connect(d) { if (d === C.destination) C.heard++; return d; }, disconnect() { if (n.isOut) C.heard--; }, start() {}, stop() {} }; for (const p of ps) n[p] = param(); return n; };
    Object.assign(C, { createGain: () => node('gain'), createBiquadFilter: () => node('frequency', 'Q'), createStereoPanner: () => node('pan'), createPanner: () => node('positionX', 'positionY', 'positionZ'),
        createOscillator: () => { C.osc++; return node('frequency'); }, createBufferSource: () => node('playbackRate'),
        createBuffer: (c, n) => { const d = Array.from({ length: c }, () => new Float32Array(n)); return { length: n, duration: n / 8000, getChannelData: (i) => d[i] }; } });
    return C;
}

test('nothing\'s made until it\'s turned on, and it comes off the speakers when it\'s turned off', () => {
    const a = new Ambience(), ctx = fakeCtx(), s = { on: false, volume: 1, hour: 8, type: 'OLDER', wind: 0.2, traffic: 1, x: 0, y: 0, z: 0, rx: 1, rz: 0, people: [{ x: 5, z: 0 }] };
    const run = (secs) => { for (let i = 0; i < secs * 60; i++) { ctx.currentTime += 1 / 60; a.update(1 / 60, ctx, s); } };
    run(5);
    assert.equal(a.ctx, null);
    s.on = true;
    run(180);
    a.out.isOut = true;
    assert.equal(ctx.heard, 1);
    assert.ok(a.played.birds > 25 && a.played.cars > 1 && ctx.osc > 100, JSON.stringify(a.played));
    s.hour = 23;
    const birds = a.played.birds;
    run(400);
    assert.ok(a.played.birds <= birds + 1 && a.played.owls > 0);
    s.on = false;
    run(5);
    assert.equal(ctx.heard, 0);
});
