import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarBuild } from '../../js/game/carSim.js';

const HARD = { rpm: 5200, throttle: 0.9, speed: 35, brake: 0, slip: 0 };
/** Starts it and drives for `secs` (1/30 s steps); returns { dead, events, out }. */
function drive(b, secs, io = HARD) {
    const r = b.tryStart();
    if (!r.caught) return { dead: 'no start: ' + r.why, events: [] };
    const events = [];
    let o = null;
    for (let t = 0; t < secs; t += 1 / 30) {
        o = b.step(1 / 30, Object.assign({ engineOn: true }, io));
        events.push(...b.takeEvents());
        if (o.dead) return { dead: o.dead, events, out: o, t };
    }
    return { dead: '', events, out: o };
}

test('a stock car runs hard for ten minutes without trouble', () => {
    for (const id of ['civic', 'muscle', 'coupe', 'pickup', 'hatch']) {
        const b = new CarBuild(id), r = drive(b, 600);
        assert.equal(r.dead, '', `${id}: ${r.dead}`);
        assert.ok(b.state.coolantT < 100, `${id} runs cool: ${b.state.coolantT}`);
        assert.ok(r.out.accel > 0.85 && r.out.accel < 1.15, `${id} makes its usual power: ${r.out.accel}`);
        assert.ok(b.parts.pistons.cond > 0.99, `${id}: no damage`);
    }
});

test('starting needs a charged battery, a starter, fuel and spark', () => {
    let b = new CarBuild('civic');
    b.fluids.charge = 0.05;
    assert.equal(b.tryStart().crank, false);
    b = new CarBuild('civic'); b.fluids.fuel = 0;
    let r = b.tryStart();
    assert.equal(r.crank, true); assert.equal(r.caught, false); assert.match(r.why, /fuel/);
    b = new CarBuild('civic'); b.parts.sparkPlugs = null; b.parts.ignition = null;
    assert.equal(b.tryStart().caught, false);
    b = new CarBuild('muscle'); b.adjust.timing = 34;
    assert.match(b.tryStart().why, /advanced/);
    assert.equal(new CarBuild('civic').tryStart().caught, true);
});

test('a big turbo on a stock ECU runs lean and knocks the engine to death; tuned, it lives and makes more power', () => {
    const swap = (b) => {
        b.parts.turbo = { id: 'turbo_i4_big', cond: 1, bolts: 4 };
        b.parts.intercooler = { id: 'intercooler', cond: 1, bolts: 3 };
        b.adjust.boost = 1.1;
        b._changed();
    };
    const raw = new CarBuild('civic');
    swap(raw);
    const r1 = drive(raw, 900);
    assert.ok(r1.dead, 'it blew up');
    assert.ok(r1.events.some((e) => e.slot === 'pistons'), 'the pistons went');
    const tuned = new CarBuild('civic');
    swap(tuned);
    for (const [s, id, bolts] of [['ecu', 'ecu_tunable', 2], ['fuelDelivery', 'injectors_hiflow', 4], ['fuelPump', 'fuelpump_hiflow', 4], ['pistons', 'pistons_i4_forged', 8], ['headGasket', 'gasket_i4_mls', 0], ['radiator', 'radiator_alu', 4]]) tuned.parts[s] = { id, cond: 1, bolts };
    tuned.adjust.afr = 11.8; tuned.adjust.timing = 10;
    tuned._changed();
    const r2 = drive(tuned, 600);
    assert.equal(r2.dead, '', r2.dead);
    assert.ok(r2.out.accel > 1.4, `much stronger: ${r2.out.accel}`);
});

test('no coolant: it overheats, blows the head gasket and seizes', () => {
    const b = new CarBuild('civic');
    b.fluids.coolant = 0.02;
    const r = drive(b, 600);
    assert.ok(r.events.some((e) => e.slot === 'headGasket'));
    assert.ok(r.dead);
});

test('no oil filter: the oil pours out and the engine seizes', () => {
    const b = new CarBuild('civic');
    b.parts.oilFilter = null; b._changed();
    const r = drive(b, 300);
    assert.ok(r.dead, 'dead');
    assert.ok(b.fluids.oil < 0.1);
    assert.equal(b.tryStart().crank, false, 'seized: it won\'t even turn over');
});

test('loose wheel nuts: the wheel comes off and the car pulls and limps', () => {
    const b = new CarBuild('civic');
    b.parts.wheelFL.bolts = 1;
    const r = drive(b, 120, { rpm: 3000, throttle: 0.4, speed: 15 });
    assert.ok(r.events.some((e) => e.type === 'wheelOff'));
    assert.equal(b.parts.wheelFL, null);
    assert.ok(r.out.top < 0.5, 'limping');
    assert.ok(Math.abs(r.out.pull) > 0.2, 'pulling to one side');
});

test('brake pads wear down to the metal and the brakes get worse; bias sets the balance', () => {
    const b = new CarBuild('civic');
    b.tryStart();
    const fresh = b.step(1 / 30, { engineOn: true, rpm: 2000, brake: 1, speed: 20 }).brake;
    b.parts.padsF.cond = 0.001; b.parts.padsR.cond = 0.001;
    let o;
    for (let i = 0; i < 30; i++) o = b.step(1 / 30, { engineOn: true, rpm: 2000, brake: 1, speed: 20 });
    assert.ok(o.brake < fresh * 0.7, `${o.brake} < ${fresh}`);
    assert.ok(b.parts.discsF.cond < 1, 'the discs get scored');
    b.adjust.brakeBias = 0.75;
    assert.ok(b.step(1 / 30, { engineOn: true, rpm: 2000, brake: 1, speed: 20 }).brakeFront > 0.7);
});

test('tyre pressure and camber change the grip', () => {
    const base = new CarBuild('civic'), flat = new CarBuild('civic'), cambered = new CarBuild('civic');
    for (const c of ['FL', 'FR', 'RL', 'RR']) flat.adjust['psi' + c] = 14;
    cambered.adjust.camberF = -2; cambered.adjust.camberR = -1.5;
    const io = { engineOn: false, speed: 0 };
    const g0 = base.step(0.01, io).grip, g1 = flat.step(0.01, io).grip, g2 = cambered.step(0.01, io).grip;
    assert.ok(g1 < g0, 'soft tyres grip less');
    assert.ok(g2 > g0, 'a little negative camber grips more');
});

test('a build saves and loads', () => {
    const b = new CarBuild('muscle', { wear: 0.5, seed: 7 });
    b.adjust.timing = 14;
    const c = CarBuild.from(JSON.parse(JSON.stringify(b.toJSON())));
    assert.equal(c.model, 'muscle');
    assert.equal(c.adjust.timing, 14);
    assert.deepEqual(c.parts.head, b.parts.head);
    assert.ok(c.parts.head.cond < 1, 'worn parts stay worn');
});

test('a tyre off: the car rides on the bare rim, grips less and grinds the rim down; a wheel off drags the hub', () => {
    const b = new CarBuild('civic');
    b.parts.tyreRL = null; b._changed();
    const r = drive(b, 30, { rpm: 3000, throttle: 0.4, speed: 15 });
    assert.equal(r.dead, '');
    assert.deepEqual(r.out.rims.map((x) => [x.c, x.hub]), [['RL', false]]);
    assert.ok(r.out.grip < new CarBuild('civic').step(0.01, { speed: 0 }).grip, 'less grip on bare metal');
    assert.ok(b.parts.wheelRL.cond < 1, 'the rim gets ground down');
    const c = new CarBuild('civic');
    c.parts.tyreFR = null; c.parts.wheelFR = null; c._changed();
    const o = c.step(0.1, { speed: 5 });
    assert.deepEqual(o.rims.map((x) => [x.c, x.hub]), [['FR', true]]);
    assert.ok(o.top < 0.5, 'dragging a hub, it limps');
});
