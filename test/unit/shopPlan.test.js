import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarBuild } from '../../js/game/carSim.js';
import { planWork, applyPlan, serviceItems, doService } from '../../js/game/shopPlan.js';

const HARD = { engineOn: true, rpm: 6000, throttle: 1, speed: 35 };
const ids = (p) => p.items.map((x) => x.id);

test('a big turbo brings everything the engine needs, and once fitted and tuned it lives', () => {
    const b = new CarBuild('civic');
    const plan = planWork(b, ['turbo_i4_huge']);
    for (const k of ['pistons', 'headGasket', 'ecu', 'intercooler', 'fuelDelivery', 'fuelPump', 'clutch']) assert.ok(plan.items.some((x) => x.slot === k && !x.asked), `adds the ${k}`);
    assert.ok(plan.items.every((x) => x.why), 'says why');
    assert.ok(plan.tune);
    assert.ok(plan.total > plan.parts, 'labour on top');
    applyPlan(b, plan);
    assert.ok(b.tryStart().caught);
    let o;
    for (let t = 0; t < 600; t += 1 / 30) { o = b.step(1 / 30, HARD); if (o.dead) break; }
    assert.equal(o.dead, '');
    assert.ok(b.parts.pistons.cond > 0.99, 'no knock damage');
    assert.ok(o.accel > 1.6, `much faster: ${o.accel}`);
});

test('a set goes on every corner; a part that does not fit is turned away', () => {
    const b = new CarBuild('civic');
    const p = planWork(b, ['rim_star_5x114', 'tyre_slick', 'rim_mesh_4x100']);
    assert.equal(p.items.filter((x) => x.id === 'rim_star_5x114').length, 4);
    assert.equal(p.items.filter((x) => x.id === 'tyre_slick').length, 4);
    assert.match(p.notes.join(), /bolt pattern/);
});

test('flight: the fans bring a core and a computer; control surfaces bring wings', () => {
    const b = new CarBuild('hatch');
    const p = planWork(b, ['fans_sport', 'glide_ailerons']);
    for (const k of ['flightCore', 'flightComp', 'wings']) assert.ok(ids(p).some((id) => p.items.find((x) => x.id === id && x.slot === k)), k);
    applyPlan(b, p);
    const spec = b.flightSpec();
    assert.ok(spec && spec.glide, 'it flies, and glides');
    assert.equal(new CarBuild('hatch').flightSpec(), null);
});

test('nitrous: a big shot needs stronger pistons; it adds power on the button and runs out', () => {
    const b = new CarBuild('muscle');
    const p = planWork(b, ['nos_wet150']);
    assert.ok(p.items.some((x) => x.slot === 'pistons'));
    applyPlan(b, p);
    assert.equal(b.fluids.nos, 1);
    b.tryStart();
    const off = b.step(1 / 30, HARD).accel, on = b.step(1 / 30, { ...HARD, nos: true }).accel;
    assert.ok(on > off * 1.3, `${off} -> ${on}`);
    for (let t = 0; t < 60; t += 1 / 30) b.step(1 / 30, { ...HARD, nos: true });
    assert.equal(b.fluids.nos, 0);
    assert.ok(b.parts.pistons.cond > 0.95, 'forged pistons take it');
});

test('rocket boosters: a shove while they burn, then empty', () => {
    const b = new CarBuild('civic');
    applyPlan(b, planWork(b, ['rocket_solid']));
    b.tryStart();
    const o0 = { ...b.step(1 / 30, HARD) }, o1 = b.step(1 / 30, { ...HARD, nos: true });
    assert.ok(o1.rocket && o1.accel > o0.accel + 1 && o1.top > o0.top);
    for (let t = 0; t < 8; t += 1 / 30) b.step(1 / 30, { ...HARD, nos: true });
    assert.equal(b.fluids.rocket, 0);
    assert.equal(b.step(1 / 30, { ...HARD, nos: true }).rocket, false);
});

test('paint and weight are shop jobs; lighter is quicker, a wing grips at speed', () => {
    const b = new CarBuild('coupe');
    assert.equal(b.canInstall('paint', { id: 'paint_race_red' }).ok, false, 'not in the garage');
    const base = new CarBuild('coupe'); base.tryStart(); b.tryStart();
    applyPlan(b, planWork(b, ['paint_race_red', 'panels_full', 'seats_carbon', 'spoiler_chassis']));
    assert.equal(b.parts.paint.id, 'paint_race_red');
    const a0 = base.step(1 / 30, HARD), a1 = b.step(1 / 30, HARD);
    assert.ok(a1.accel > a0.accel * 1.05, 'lighter');
    assert.ok(a1.grip > a0.grip * 1.1, 'downforce');
    assert.ok(a1.top < a0.top, 'drag');
});

test('the service menu: worn parts, fluids and a tune', () => {
    const b = new CarBuild('classic', { wear: 0.62, seed: 11 });
    const keys = serviceItems(b).map((s) => s.key);
    assert.ok(keys.includes('worn') && keys.includes('oil') && keys.includes('tune'));
    const w = planWork(b, [], { worn: true });
    assert.ok(w.items.length > 0 && w.items.every((x) => !x.asked));
    applyPlan(b, w);
    assert.ok(Object.values(b.parts).every((i) => !i || i.cond >= 0.35));
    doService(b, 'oil');
    assert.equal(b.fluids.oil, 1);
});
