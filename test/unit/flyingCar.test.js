import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepFlight, setFlight, FLIGHT, flyingHigh } from '../../js/game/flyingCar.js';

const car = (o = {}) => ({ yaw: 0, speed: 0, velocity: { x: 0, y: 0 }, position: { x: 0, y: 0, z: 0 }, isPlayer: true, engineOn: true, groundPitch: 0, groundRoll: 0, inputThrottle: 0, inputBrake: 0, inputSteer: 0, inputHandbrake: false, inputFloor: false, ...o });
const run = (v, s, ground = () => 0) => { for (let i = 0; i < s * 60; i++) { stepFlight(v, 1 / 60, ground); v.position.x += v.velocity.x / 60; v.position.z += v.velocity.y / 60; } };

test('hovers where it is when nothing is held', () => {
    const v = car(); setFlight(v, true); run(v, 2);
    const y = v.position.y; run(v, 5);
    assert.ok(Math.abs(v.position.y - y) < 0.2, `${y} -> ${v.position.y}`);
    assert.ok(v.position.y >= FLIGHT.MIN_AGL);
});

test('climbs, descends, and stops short of the ground', () => {
    const v = car(); setFlight(v, true);
    v.inputHandbrake = true; run(v, 5);
    assert.ok(v.position.y > 40, `up ${v.position.y}`);
    assert.ok(flyingHigh(v));
    v.inputHandbrake = false; v.inputFloor = true; run(v, 15, () => 4);
    assert.ok(Math.abs(v.position.y - (4 + FLIGHT.MIN_AGL)) < 0.01, `down ${v.position.y}`);
});

test('W flies along its heading, A turns left', () => {
    const v = car(); setFlight(v, true);
    v.inputThrottle = 1; run(v, 4);
    assert.ok(v.position.z < -80 && Math.abs(v.position.x) < 1, `${v.position.x}, ${v.position.z}`);
    assert.ok(v.speed > FLIGHT.MAX * 0.9);
    v.inputSteer = 1; run(v, 1);
    assert.ok(v.yaw > 0.5);
    assert.ok(v.groundRoll > 0, 'banks into the turn');
});

test('with nobody flying it, it sinks and lands; K drops it onto its wheels', () => {
    const v = car({ isPlayer: false }); setFlight(v, true); v.position.y = 20; run(v, 15);
    assert.equal(v.flight.on, false);
    const w = car(); setFlight(w, true); w.position.y = 30; setFlight(w, false);
    assert.equal(w.flight.on, false);
    assert.equal(w.airborne, true);
});

// a car flying on modules with control surfaces (carSim.js flightSpec: glide)
const GLIDER = { ...FLIGHT, MAX: 60, YAW: 1.5, CLIMB: 12, CEILING: 600, glide: { bank: 1, lift: 1.3 } };

test('with control surfaces, past stall speed it banks into its turns like a plane', () => {
    const v = car({ flightSpec: GLIDER }); setFlight(v, true); v.position.y = 100;
    v.inputThrottle = 1; run(v, 5);
    assert.ok(v.flight.g > 0.99, 'on its wings');
    v.inputSteer = 1; run(v, 1.5);
    assert.ok(v.flight.bank > 0.6, `banked ${v.flight.bank}`);
    assert.ok(v.groundRoll > 0.5, 'the body rolls with it');
    const y0 = v.yaw; run(v, 1);
    assert.ok(v.yaw - y0 > 0.3, `turns because it's banked: ${v.yaw - y0}`);
});

test('throttle off, it glides: keeps most of its speed and sinks slowly; a dive speeds it up', () => {
    const v = car({ flightSpec: GLIDER }); setFlight(v, true); v.position.y = 300;
    v.inputThrottle = 1; run(v, 6);
    const s0 = v.speed, y0 = v.position.y;
    v.inputThrottle = 0; run(v, 10);
    assert.ok(v.speed > s0 * 0.6, `glides: ${s0} -> ${v.speed}`);
    assert.ok(y0 - v.position.y < 25, `sinks slowly: ${y0 - v.position.y} m`);
    const hover = car(); setFlight(hover, true); hover.inputThrottle = 1; run(hover, 6); hover.inputThrottle = 0; run(hover, 10);
    assert.ok(hover.speed < 15, 'without wings it just slows down');
    const s1 = v.speed; v.inputFloor = true; run(v, 3);
    assert.ok(v.speed > s1, `the nose down, it speeds up: ${s1} -> ${v.speed}`);
});

test('rocket boosters push it well past its top speed', () => {
    const v = car({ flightSpec: GLIDER }); setFlight(v, true); v.position.y = 100;
    v.inputThrottle = 1; run(v, 6);
    const s0 = v.speed;
    v.flight.push = 50; run(v, 3);
    assert.ok(v.speed > s0 + 35, `${s0} -> ${v.speed}`);
});

test('a flat flight core: it comes down and lands', () => {
    const v = car({ flightSpec: GLIDER }); setFlight(v, true); v.position.y = 30;
    v.flight.noPower = true; run(v, 20);
    assert.equal(v.flight.on, false);
});
