/** More little things (docs/FEATURES.md): the sky, the seasons, homes, tracks, animals, landmarks, the street. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hours, treeSeason, dayOfYear } from '../../js/game/lifeKit.js';
import { skyPlan } from '../../js/game/skyShow.js';
import { lightsUp, household, icicleStep } from '../../js/game/homes.js';
import { hailNow, driftNow } from '../../js/game/windBlown.js';
import { trackKind, KIND } from '../../js/game/tracks.js';
import { about, spooked } from '../../js/game/critters.js';
import { rotorSpeed, strokes, gameNight } from '../../js/game/landmarks.js';
import { holeShare, HOLES } from '../../js/game/roadHoles.js';
import { drenches } from '../../js/game/townLife.js';
import { dazzle, adapt } from '../../js/game/glareEyes.js';
import { grimeStep } from '../../js/game/carCabin.js';
import { TrafficNet, LIGHT, stopsLike } from '../../js/game/trafficNet.js';
import { TrafficAgent } from '../../js/game/traffic.js';
import { FootMotion } from '../../js/game/footMotion.js';
import { holdMonth, tempAt, monthAt, daySpells } from '../../js/game/forecast.js';
import { DROP_GROUPS } from '../../js/game/mapPartParse.js';

const sky = (o) => skyPlan({ hour: 12, month: 6, date: 15, day: 3, clear: 1, temp: 70, wind: 0.1, rain: 0, darkness: 0, ...o });

test('hours wrap round midnight', () => {
    assert.equal(hours(23.9, 22, 25), 1); assert.equal(hours(0.5, 22, 25), 1); assert.equal(hours(12, 22, 25), 0);
});

test('fireworks on the Fourth and at New Year, and no other night', () => {
    assert.ok(sky({ month: 6, date: 4, hour: 22.2, darkness: 1 }).fireworks > 0.9);
    assert.ok(sky({ month: 0, date: 1, hour: 0.3, darkness: 1 }).fireworks > 0.9);
    assert.equal(sky({ month: 6, date: 12, hour: 22.2, darkness: 1 }).fireworks, 0);
    assert.equal(sky({ month: 6, date: 4, hour: 22.2, darkness: 1, rain: 0.6 }).fireworks, 0);
});

test('the sky keeps to its hours and seasons', () => {
    assert.equal(sky({}).stars, 0); assert.ok(sky({ hour: 23, darkness: 1 }).stars > 0.9);
    assert.equal(sky({ hour: 23, darkness: 1, clear: 0 }).stars, 0);
    assert.ok(sky({ hour: 13 }).vultures > 0.9); assert.equal(sky({ hour: 13, month: 0, temp: 25 }).vultures, 0);
    assert.ok(sky({ hour: 17, month: 11 }).starlings > 0.9); assert.equal(sky({ hour: 17 }).starlings, 0);
    let n = 0;
    for (let day = 0; day < 2000; day++) n += sky({ hour: 23, darkness: 1, day }).aurora > 0 ? 1 : 0;
    assert.ok(n > 60 && n < 240, `${n} nights of northern lights in 2000`);
});

test('trees: green in July, turned in late October, bare in January, out again in May', () => {
    const at = (m, d) => treeSeason(dayOfYear(m, d));
    assert.deepEqual(at(6, 4), { autumn: 0, bare: 0 });
    assert.ok(at(9, 20).autumn > 0.9 && at(9, 20).bare < 0.1);
    assert.equal(at(0, 15).bare, 1); assert.ok(at(4, 20).bare < 0.05);
});

test('a season picked by hand changes the weather, and gives it back', () => {
    const h = 24 * 20000 + 14, real = monthAt(h);
    holdMonth(6); assert.equal(monthAt(h), 6); const july = tempAt(h); assert.ok(daySpells(20000).every((s) => s.kind !== 'blizzard'));
    holdMonth(0); assert.ok(july - tempAt(h) > 25);
    holdMonth(null); assert.equal(monthAt(h), real);
});

test('homes: the same house always does the same, and not all of them do', () => {
    assert.deepEqual(household(120.5, -300.2), household(120.5, -300.2));
    let xmas = 0, dogs = 0; for (let i = 0; i < 400; i++) { const k = household(i * 17.3, i * -9.1); xmas += k.xmas; dogs += k.dog; }
    assert.ok(xmas > 140 && xmas < 260 && dogs > 90 && dogs < 220, `${xmas} ${dogs}`);
    assert.ok(lightsUp(11, 25) && lightsUp(0, 5) && lightsUp(10, 28)); assert.ok(!lightsUp(0, 20) && !lightsUp(6, 4));
});

test('icicles need snow on the roof and frost, and go in a thaw', () => {
    let k = 0; for (let i = 0; i < 300; i++) k = icicleStep(k, 1, 25, 0.8);
    assert.ok(k > 0.5); assert.equal(icicleStep(0, 1, 25, 0), 0);
    for (let i = 0; i < 300; i++) k = icicleStep(k, 1, 50, 0.2);
    assert.equal(k, 0);
});

test('hail: now and then in a violent storm, never in winter, and it passes', () => {
    let any = 0; for (let s = 0; s < 40; s++) any += Array.from({ length: 200 }, (_, t) => hailNow(1, 5, t, s)).some((k) => k > 0.5);
    assert.ok(any > 8 && any < 32, String(any));
    for (let s = 0; s < 40; s++) for (let t = 0; t < 200; t += 20) { assert.equal(hailNow(1, 0, t, s), 0); assert.equal(hailNow(1, 5, 400, s), 0); }
    assert.ok(driftNow(0.9, 0.6, 20) > 0.9); assert.equal(driftNow(0.9, 0.1, 20), 0); assert.equal(driftNow(0, 0.8, 20), 0);
});

test('what a wheel or a foot leaves behind', () => {
    assert.equal(trackKind({ snow: 0.8, soft: false, wet: 0, damp: 0 }).kind, KIND.SNOW_TYRE);
    assert.equal(trackKind({ foot: true, snow: 0.8, soft: true, wet: 0, damp: 0 }).kind, KIND.SNOW_FOOT);
    assert.equal(trackKind({ snow: 0, soft: true, wet: 0.5, damp: 0 }).kind, KIND.RUT);
    assert.equal(trackKind({ snow: 0, soft: false, wet: 0.1, damp: 0.8 }).kind, KIND.WET_TYRE);
    assert.equal(trackKind({ snow: 0, soft: false, wet: 0, damp: 0 }), null);
    assert.equal(trackKind({ foot: true, snow: 0, soft: true, wet: 1, damp: 1 }), null);
});

test('animals: who is about, and how near you get', () => {
    const o = { hour: 12, month: 5, temp: 70, rain: 0, wind: 0.1, darkness: 0 };
    assert.ok(about(o).squirrels === 1 && about(o).flies === 0);
    assert.ok(about({ ...o, hour: 21.5, darkness: 1 }).flies > 0.9); assert.equal(about({ ...o, hour: 21.5, month: 0, temp: 20, darkness: 1 }).flies, 0);
    assert.ok(spooked(10, 5, false) && !spooked(10, 1.4, false) && spooked(14, 5, true));
});

test('turbines turn in a wind and stop in a gale; the baked skyline holds Bowling Green\'s four', () => {
    assert.ok(rotorSpeed(0.4) > 1.2 && rotorSpeed(0) < 0.1 && rotorSpeed(1) < 0.1);
    const d = JSON.parse(readFileSync(new URL('../../js/game/data/skyline.json', import.meta.url)));
    assert.ok(d.turbines.length / 4 > 400 && d.masts.length / 3 > 1000);
    let near = 0; for (let i = 0; i < d.turbines.length; i += 4) if (Math.hypot(d.turbines[i] + 9200, d.turbines[i + 1] + 1140) < 800) near++;
    assert.equal(near, 4);
    assert.ok(DROP_GROUPS.has('WindTurbine'), 'the map\'s own still ones are left out');
});

test('bells strike the hour by day; one game night a week in autumn', () => {
    assert.equal(strokes(12), 12); assert.equal(strokes(15), 3); assert.equal(strokes(3), 0);
    let n = 0; for (let day = 0; day < 70; day++) n += gameNight(day, 9, 20) > 0.5;
    assert.equal(n, 10); assert.equal(gameNight(5, 3, 20), 0);
});

test('potholes: most in March, fewest in late summer', () => {
    assert.equal(Math.max(...Array.from({ length: 12 }, (_, m) => holeShare(m))), holeShare(2)); assert.ok(holeShare(7) < 0.3 && HOLES.SIZE[1] < 1);
});

test('a car soaks you through a puddle only at speed, close by', () => {
    assert.ok(drenches(14, 1, 2)); assert.ok(!drenches(4, 1, 1) && !drenches(14, 0.1, 1) && !drenches(14, 1, 4));
});

test('the sun blinds you low and dead ahead; eyes shut down quicker than they open', () => {
    assert.ok(dazzle(0.12, 0.99, 1) > 0.9); assert.equal(dazzle(0.8, 0.99, 1), 0); assert.equal(dazzle(0.12, 0.2, 1), 0); assert.equal(dazzle(0.12, 0.99, 0), 0);
    assert.ok(adapt(-1, 1, 0.5) + 1 > 1 - adapt(1, -1, 0.5));
});

test('the windscreen: salt in winter, bugs on a summer evening, and the washers', () => {
    const g = {}; for (let i = 0; i < 120; i++) grimeStep(g, 1, { speed: 28, snow: 0.5, temp: 25, month: 0 });
    assert.ok(g.grime > 0.4 && g.bugs === 0);
    const b = {}; for (let i = 0; i < 200; i++) grimeStep(b, 1, { speed: 30, temp: 78, month: 6, dusk: 1 });
    assert.ok(b.bugs > 0.5);
    for (let i = 0; i < 120; i++) { grimeStep(g, 1 / 60, { speed: 0, temp: 25, washing: true }); grimeStep(b, 1 / 60, { speed: 0, temp: 78, washing: true }); }
    assert.ok(g.grime === 0 && b.bugs < 0.05);
});

test('signals: flashing late at night, dark with the power off, and cars treat both as stop signs', () => {
    const net = { time: 0, flashing: false, lightState: TrafficNet.prototype.lightState }, ctrl = { offset: 0, cycle: 60 };
    assert.ok([LIGHT.RED, LIGHT.GREEN, LIGHT.YELLOW].includes(net.lightState(ctrl, 0)));
    net.flashing = true;
    assert.equal(net.lightState(ctrl, 0), LIGHT.FLASH_YELLOW); assert.equal(net.lightState(ctrl, 1), LIGHT.FLASH_RED);
    const must = (g) => TrafficAgent.prototype._mustStop.call({ net }, { signalGroup: g, junction: { signal: ctrl } });
    assert.ok(!must(0) && must(1));
    ctrl.dark = true; assert.equal(net.lightState(ctrl, 0), LIGHT.DARK); assert.ok(must(0) && must(1) && stopsLike(LIGHT.DARK));
});

test('on ice you go where you were going', () => {
    const run = (grip) => { const f = new FootMotion(); for (let i = 0; i < 120; i++) f.update(1 / 60, { fwd: 1, side: 0, yaw: 0, speed: 4, running: false, grip: 1 }); for (let i = 0; i < 30; i++) f.update(1 / 60, { fwd: 0, side: 0, yaw: 0, speed: 4, running: false, grip }); return Math.hypot(f.vx, f.vz); };
    assert.ok(run(1) < 0.3 && run(0.1) > 1.5);
});
