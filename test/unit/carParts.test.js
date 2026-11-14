import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, BASE_PARTS, RACING_PARTS, PART, SLOT, platformOf, stockParts, fits, slotsFor, shopOnly } from '../../js/game/carParts.js';
import { CAR_MODELS } from '../../js/game/carModels.js';
import { CarBuild } from '../../js/game/carSim.js';

test('200 base parts and 200 racing parts, all different', () => {
    assert.equal(BASE_PARTS.length, 200);
    assert.equal(RACING_PARTS.length, 200);
    assert.equal(PARTS.length, 406, '+ the space parts');
    assert.equal(new Set(PARTS.map((p) => p.id)).size, 406);
    for (const p of PARTS) {
        assert.ok(p.price > 0, p.id);
        assert.ok(Object.values(SLOT).some((s) => s.kind === p.kind), `${p.id}: a slot takes it`);
    }
});

test('every car has a platform and comes with parts that fit it', () => {
    for (const id of Object.keys(CAR_MODELS)) {
        const p = platformOf(id);
        assert.ok(p.family && p.layout && p.cls && p.bolt && p.fuel, id);
        for (const [slot, pid] of Object.entries(stockParts(p))) {
            if (!pid) continue;
            assert.ok(PART[pid], `${id} ${slot}: ${pid} is in the catalogue`);
            assert.ok(fits(PART[pid], p).ok, `${id} ${slot}: ${pid} fits (${fits(PART[pid], p).why})`);
        }
    }
});

test('some parts fit some cars and not others', () => {
    const civic = platformOf('civic'), muscle = platformOf('muscle'), ev = platformOf('ev');
    assert.equal(fits(PART.pistons_v8_forged, civic).ok, false);
    assert.equal(fits(PART.pistons_v8_forged, muscle).ok, true);
    assert.match(fits(PART['wheel_4x100_alloy'], civic).why, /bolt pattern/);
    assert.equal(fits(PART.carb_4bbl, civic).ok, false, 'the Civic is fuel-injected');
    assert.equal(fits(PART.carb_4bbl, muscle).ok, true);
    assert.equal(fits(PART.ecu_tunable, muscle).ok, false, 'a carburetted car has no ECU');
    assert.equal(fits(PART.gearbox_fwd5, muscle).ok, false);
    assert.equal(fits(PART.driveshaft_steel, civic).ok, false, 'front drive: no driveshaft');
    assert.equal(fits(PART.turbo_i4_big, ev).ok, false);
    assert.equal(fits(PART.motor_perf, ev).ok, true);
    // and every car can use a good share of the catalogue
    for (const id of Object.keys(CAR_MODELS)) {
        const n = PARTS.filter((x) => fits(x, platformOf(id)).ok).length;
        assert.ok(n >= 35 && n < 400, `${id}: ${n} parts fit`);
    }
    assert.ok(!slotsFor(civic).some((s) => s.id === 'driveshaft'));
    assert.ok(slotsFor(muscle).some((s) => s.id === 'driveshaft'));
});

test('parts come off in order: what covers a part comes off first, and every bolt has to be out', () => {
    const b = new CarBuild('civic');
    assert.equal(b.canRemove('head').ok, false);
    assert.match(b.canRemove('head').why, /camshaft/);
    assert.equal(b.remove('fanBelt') !== null, true, 'a belt has no bolts');
    for (const s of ['timing', 'camshaft']) {
        while (b.loosen(s) > 0);
        assert.equal(b.parts[s].bolts, 0);
        assert.ok(b.remove(s), s);
    }
    // the oil filter first: nothing covers it
    assert.equal(b.remove('oilFilter'), null, 'bolts still in');
    b.loosen('oilFilter');
    const filter = b.remove('oilFilter');
    assert.equal(filter.id, 'oilfilter_std');
    // back on: loose until it's done up
    assert.ok(b.install('oilFilter', filter));
    assert.equal(b.bolted('oilFilter'), false);
    b.tighten('oilFilter');
    assert.equal(b.bolted('oilFilter'), true);
    // a part that doesn't fit won't go on
    b.remove('airFilter') || (b.loosen('airFilter'), b.remove('airFilter'));
    assert.equal(b.canInstall('airFilter', { id: 'pistons_v8_stock' }).ok, false);
    assert.equal(b.canInstall('camshaft', { id: 'cam_v8_race' }).ok, false);
    assert.equal(b.canInstall('camshaft', { id: 'cam_i4_race' }).ok, true);
});

test('the racing catalogue: rims, paint, aero, nitrous, weight, flight, rockets', () => {
    const by = (k) => RACING_PARTS.filter((p) => p.kind === k).length;
    assert.ok(by('wheel') >= 20 && by('paint') >= 20 && by('spoiler') >= 10 && by('nitrous') >= 5);
    for (const k of ['aero', 'seats', 'cage', 'liftFans', 'flightCore', 'flightComp', 'wings', 'thrusters', 'glideKit', 'rockets']) assert.ok(by(k) >= 2, k);
    assert.ok(shopOnly(PART.paint_race_red) && shopOnly(PART.cage_6pt) && !shopOnly(PART.spoiler_swan));
    // rims still go by bolt pattern; the rest of the body kit fits anything
    const civic = platformOf('civic');
    assert.equal(fits(PART.rim_mesh_4x100, civic).ok, false);
    assert.equal(fits(PART.rim_mesh_5x114, civic).ok, true);
    assert.equal(fits(PART.fans_antigrav, platformOf('ev')).ok, true);
    assert.equal(fits(PART.nos_wet100, platformOf('ev')).ok, false, 'no nitrous on an electric car');
});
