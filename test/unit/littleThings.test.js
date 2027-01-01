/** The little things (docs/FEATURES.md): the road and the air on the car, lamps, glass, snow, alarms, gates, sirens, animals. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { RoadFeel, Cruise, FEEL, brakeFade, planing, coldGrip, windage, sensorGap, bumperGap } from '../../js/game/roadFeel.js';
import { braking, Stalk, lampPlaces } from '../../js/game/carLamps.js';
import { CAR_MODEL_IDS } from '../../js/game/carModels.js';
import { glassStep } from '../../js/game/carCabin.js';
import { snowStep, SnowCover, dawnMist } from '../../js/game/snowCover.js';
import { tempAt } from '../../js/game/forecast.js';
import { hasAlarm, alarmTone } from '../../js/game/carAlarm.js';
import { armStep } from '../../js/game/crossingGates.js';
import { sirenNear } from '../../js/game/sirens.js';
import { bowStrength } from '../../js/game/rainbow.js';
import { PowerCuts } from '../../js/game/powerCuts.js';
import { Deer, deerHours } from '../../js/game/wildlife.js';
import { echoes } from '../../js/game/echoes.js';
import { breathShows, warmth } from '../../js/game/coldAir.js';

const DT = 1 / 60;
const car = (o = {}) => ({ modelId: 'civic', position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: -(o.speed || 0) }, yaw: 0, speed: 0, length: 4.5, width: 2, height: 1.45, wheelbase: 2.6, brakeDecel: 11, inputBrake: 0, inputThrottle: 0, engineOn: true, yawVel: 0, ...o });
const env = (o = {}) => ({ soft: false, wet: 0, rain: 0, snow: 0, ice: 0, wind: { x: 0, z: 0 }, puddle: () => 0, deck: false, edge: false, cars: [], ...o });

test('one stop leaves the brakes alone, a mountain of them fades them, and they come back', () => {
    const f = new RoadFeel(), v = car({ speed: 30, inputBrake: 1 });
    for (let i = 0; i < 180; i++) { f.step(DT, v, env()); v.speed = Math.max(0, v.speed - 10 * DT); }
    assert.equal(brakeFade(v.brakeT), 1);
    for (let i = 0; i < 60 * 14; i++) { v.speed = 32; f.step(DT, v, env()); }
    assert.ok(v.brakeT > FEEL.GLOW && v.brakeDecel < 8, `${v.brakeT} ${v.brakeDecel}`);
    v.inputBrake = 0;
    for (let i = 0; i < 60 * 120; i++) f.step(DT, v, env());
    assert.ok(Math.abs(v.brakeDecel - 11) < 0.01);
});

test('standing water floats the tyres only when you are quick', () => {
    assert.equal(planing(18, 1), 0);
    assert.ok(planing(30, 1) > 0.8);
    const f = new RoadFeel(), v = car({ speed: 31 });
    f.step(DT, v, env({ wet: 1, puddle: () => 1 }));
    assert.ok(v.surfaceGrip < 0.35);
    assert.ok(f.out.sounds.some(([n]) => n === 'plane'));
    v.speed = 15; for (let i = 0; i < 60; i++) f.step(DT, v, env({ wet: 1, puddle: () => 1 }));
    assert.ok(v.surfaceGrip > 0.85);
});

test('snow and ice: less grip, anti-lock on a new car, locked wheels on an old one', () => {
    assert.ok(coldGrip(1, 0) < 0.6 && coldGrip(0, 1) < 0.35 && coldGrip(0, 0) === 1);
    const a = car({ speed: 15, inputBrake: 1 }), b = car({ speed: 15, inputBrake: 1, modelId: 'classic' });
    new RoadFeel().step(DT, a, env({ snow: 1 })); new RoadFeel().step(DT, b, env({ snow: 1 }));
    assert.ok(a.abs && !a.skidding && b.skidding && !b.abs && b.surfaceGrip < a.surfaceGrip);
    const dry = car({ speed: 15, inputBrake: 1, brakeDecel: 14 });
    new RoadFeel().step(DT, dry, env());
    assert.equal(dry.abs, false);
});

test('a side wind moves a van more than a car, a breeze nothing, and it goes the way it blows', () => {
    const van = { length: 5.4, width: 2.2, height: 2.3 };
    assert.ok(windage(van) > 1.25 * windage(car()));
    const v = car({ speed: 28 });
    new RoadFeel().step(DT, v, env({ wind: { x: 3, z: 0 } }));
    assert.equal(v.velocity.x, 0);
    new RoadFeel().step(DT, v, env({ wind: { x: 15, z: 0 } }));
    assert.ok(v.velocity.x > 0);
});

test('a lorry going by hits you with its wash once', () => {
    const f = new RoadFeel(), v = car({ speed: 25 }), t = { position: { x: -3.5, y: 0, z: -6 }, velocity: { x: 0, y: 25 }, height: 2.4 };
    let n = 0;
    for (let i = 0; i < 30; i++) { t.position.z += 50 * DT; f.step(DT, v, env({ cars: [t] })); n += f.out.sounds.filter(([k]) => k === 'whoosh').length; }
    assert.equal(n, 1);
    assert.ok(v.velocity.x > 0, 'pushed away from it');
});

test('bridge joints at both ends', () => {
    const f = new RoadFeel(), v = car({ speed: 20 });
    f.step(DT, v, env());
    assert.equal(f.out.sounds.length, 0);
    f.step(DT, v, env({ deck: true }));
    assert.equal(f.out.sounds[0][0], 'joint');
    f.step(DT, v, env({ deck: true }));
    assert.equal(f.out.sounds.length, 0);
});

test('cruise control holds a speed and lets go when you brake', () => {
    const c = new Cruise(), v = car({ speed: 25 });
    assert.equal(c.toggle(car({ speed: 4 })), 'slow');
    assert.equal(c.toggle(v), 'on');
    v.speed = 22;
    for (let i = 0; i < 60 * 30; i++) { v.inputThrottle = 0; c.step(v, DT); v.speed += (v.inputThrottle * 6 - 0.0025 * v.speed * v.speed - 0.3) * DT; }
    assert.ok(Math.abs(v.speed - 25) < 0.4, String(v.speed));
    v.inputBrake = 1;
    assert.equal(c.step(v, DT), false);
    assert.equal(c.on, false);
});

test('parking sensors: nothing far off, quicker closer, and the gap is from the bumper', () => {
    assert.equal(sensorGap(3), null);
    assert.ok(sensorGap(1.5) > sensorGap(0.8));
    assert.equal(sensorGap(0.2), 0);
    const wall = { minX: -5, maxX: 5, minZ: 3.25, maxZ: 4, box: { min: { y: 0 }, max: { y: 3 } } };
    assert.ok(Math.abs(bumperGap(car(), [wall], -1) - 1) < 1e-6);
    assert.equal(bumperGap(car(), [wall], 1), Infinity);
    assert.equal(bumperGap(car(), [{ ...wall, box: { min: { y: 0 }, max: { y: 0.15 } } }], -1), Infinity, 'a kerb');
    const other = { position: { x: 0, y: 0, z: 6 }, collisionCircles: [{ x: 0, z: 4.5, radius: 1 }, { x: 0, z: 6, radius: 1 }] };
    assert.ok(Math.abs(bumperGap(car(), [{ entityRef: other }], -1) - 1.25) < 0.01);
});

test('brake lights: slowing or standing, not coasting or parked', () => {
    assert.ok(braking(10, -3) && braking(0, 0));
    assert.ok(!braking(10, -0.5) && !braking(0, 0, { parked: true }) && !braking(12, 1));
});

test('the turn signal cancels itself after the turn, not before', () => {
    const s = new Stalk();
    s.press(-1);
    s.step(0); s.step(0.1);
    assert.equal(s.dir, -1);
    s.step(0.4); s.step(0.2);
    assert.equal(s.dir, -1);
    s.step(0.02);
    assert.equal(s.dir, 0);
    s.press(1); s.press(1);
    assert.equal(s.dir, 0);
});

test('every model has its lamps, on the right sides', () => {
    for (const id of CAR_MODEL_IDS) {
        const P = lampPlaces(id);
        for (const k of ['tail', 'head']) {
            assert.equal(P[k].length, 2, `${id} ${k}`);
            for (const l of P[k]) assert.ok(Math.sign(l.x) === l.side && l.w > 0.03 && l.h > 0.03 && l.h < 0.5 && Math.sign(l.z) === (k === 'tail' ? 1 : -1), `${id} ${k} ${JSON.stringify(l)}`);
        }
    }
});

test('a frosted windscreen clears with the engine, in under a minute, and stays iced without it', () => {
    const g = { mist: 0, frost: 0.95, clear: 0 };
    for (let i = 0; i < 60 * 30; i++) glassStep(g, DT, { temp: 20, running: false });
    assert.equal(g.frost, 0.95);
    let t = 0, heat = 0;
    while (g.frost > 0 && t < 200) { heat = Math.min(1, heat + DT / 100); glassStep(g, DT, { temp: 20, running: true, heat }); t += DT; }
    assert.ok(t > 15 && t < 75, String(t));
    const warm = { mist: 0, frost: 0, clear: 0 };
    for (let i = 0; i < 600; i++) glassStep(warm, DT, { temp: 70, running: false });
    assert.equal(warm.mist, 0);
});

test('snow settles, lies while it freezes, melts in a thaw and washes off in the rain', () => {
    let c = 0;
    for (let i = 0; i < 90; i++) c = snowStep(c, 1, 1, 25);
    assert.equal(c, 1);
    let cold = c, thaw = c, rain = c;
    for (let i = 0; i < 120; i++) { cold = snowStep(cold, 1, 0, 25); thaw = snowStep(thaw, 1, 0, 45); rain = snowStep(rain, 1, 0, 45, 1); }
    assert.ok(cold > 0.9 && thaw < 0.1 && rain === 0);
    const s = new SnowCover();
    for (let i = 0; i < 60; i++) s.step(1, 0, 20, 0, 0.8);
    assert.ok(s.ice > 0.8);
    for (let i = 0; i < 60; i++) s.step(1, 0, 40, 0, 0.8);
    assert.equal(s.ice, 0);
    for (const h of [0, 5000, 8765]) { const k = SnowCover.lying(h); assert.ok(k >= 0 && k <= 1); assert.ok(Number.isFinite(tempAt(h))); }
});

test('mist at dawn, some days, never at noon', () => {
    let some = 0;
    for (let d = 0; d < 400; d++) { if (dawnMist(d * 24 + 6.3) > 0.2) some++; assert.equal(dawnMist(d * 24 + 12), 0); }
    assert.ok(some > 30 && some < 250, String(some));
});

test('alarms: newer parked cars, not wrecks or old ones', () => {
    assert.ok(hasAlarm(car()) && !hasAlarm(car({ modelId: 'classic' })) && !hasAlarm(car({ wrecked: true })));
    for (let k = 0; k < 4; k++) { let on = 0; for (let t = 0; t < 8; t += 0.05) { const [a, f] = alarmTone(k, t); on += a; assert.ok(f > 200 && f < 3000); } assert.ok(on > 40); }
});

test('a crossing arm waits, comes down, and goes back up', () => {
    let k = 0, t = 0;
    for (; t < 3; t += DT) k = armStep(k, t, true, DT);
    assert.equal(k, 0);
    for (; t < 9; t += DT) k = armStep(k, t, true, DT);
    assert.equal(k, 1);
    for (let i = 0; i < 400; i++) k = armStep(k, 0, false, DT);
    assert.equal(k, 0);
});

test('who a siren is for', () => {
    const v = car({ speed: 10 });                  // heading -z
    const S = (x, z, yaw, speed = 20) => [{ x, z, yaw, speed }];
    assert.ok(sirenNear(v, S(0, 50, 0)), 'behind, coming up');
    assert.ok(!sirenNear(v, S(0, -40, 0)), 'gone past');
    assert.ok(sirenNear(v, S(-4, -50, Math.PI)), 'coming the other way');
    assert.ok(!sirenNear(v, S(-4, 30, Math.PI)), 'been and gone');
    assert.ok(!sirenNear(v, S(0, 50, Math.PI / 2)), 'crossing');
    assert.ok(!sirenNear(v, S(40, 50, 0)), 'another street');
    assert.ok(!sirenNear(v, S(0, 50, 0, 0)), 'parked');
});

test('a rainbow wants a low sun, rain and a gap in the cloud', () => {
    const o = { sunY: 0.4, daylight: 1, rain: 0.3, overcast: 0.2, since: 0 };
    assert.ok(bowStrength(o) > 0.8);
    assert.equal(bowStrength({ ...o, sunY: 0.9 }), 0);
    assert.equal(bowStrength({ ...o, overcast: 0.9 }), 0);
    assert.equal(bowStrength({ ...o, rain: 0, since: 500 }), 0);
});

test('a power cut goes dark, only there, and comes back', () => {
    const lamps = {}, P = new PowerCuts([lamps]);
    P.cut(0, 0, 100, 20);
    for (let i = 0; i < 120; i++) P.update(DT);
    assert.equal(lamps.power(10, 10), 0);
    assert.equal(lamps.power(200, 0), 1);
    for (let i = 0; i < 60 * 19; i++) P.update(DT);
    assert.equal(lamps.power(10, 10), 1);
    assert.equal(P.list.length, 0);
});

test('deer graze, look up, run from you, and lie where they fall', () => {
    const g = () => 0, d = new Deer(0, 0, 0);
    d.step(DT, { x: 200, z: 0, speed: 0 }, g);
    assert.equal(d.state, 'graze');
    d.step(DT, { x: 40, z: 0, speed: 1 }, g);
    assert.equal(d.state, 'alert');
    for (let i = 0; i < 180; i++) d.step(DT, { x: 10, z: 0, speed: 1 }, g);
    assert.equal(d.state, 'run');
    assert.ok(d.x < -8, String(d.x));
    d.hit(0, -15, 4);
    for (let i = 0; i < 600; i++) d.step(DT, null, g);
    assert.ok(d.y === 0 && Math.abs(Math.cos(d.roll)) < 0.05 && Math.hypot(d.vx, d.vz) < 0.01);
    assert.ok(deerHours(6.3) > 0.9 && deerHours(13) < 0.2 && deerHours(19.3) > 0.9);
});

test('shots come back off tall walls near by, soonest first', () => {
    const wall = (x, top = 8) => ({ minX: x, maxX: x + 10, minZ: -10, maxZ: 10, box: { min: { y: 0 }, max: { y: top } } });
    const e = echoes(0, 0, 0, [wall(20), wall(-50), wall(30, 1)]);
    assert.equal(e.length, 2);
    assert.ok(Math.abs(e[0][0] - 40 / 343) < 1e-9 && e[0][1] > e[1][1]);
    assert.deepEqual(echoes(0, 0, 0, []), []);
});

test('breath shows in the cold, and engines warm up', () => {
    assert.ok(breathShows(25) === 1 && breathShows(60) === 0);
    const v = car({ isPlayer: true });
    warmth(v, 0);
    assert.ok(warmth(v, 20) < 0.3 && warmth(v, 200) === 1);
});
