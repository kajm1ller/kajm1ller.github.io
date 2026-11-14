/**
 * js/game/carParts.js
 *
 * What a car is made of, for working on it in the garage (garage.js) and simulating it (carSim.js). No three.js, so
 * it's unit tested (test/unit/carParts.test.js).
 *
 *   platformOf(modelId)  what every car model is underneath: engine family (i3 / i4 / v6 / i6 / v8 / v12 / ev), drive
 *                        layout (FWD / RWD / AWD, as carHandling.js drives it), size class (compact / mid / full / truck),
 *                        wheel bolt pattern, carburettor or fuel injection, cylinders, how much torque the engine makes
 *   SLOTS                the places a part goes: where on the car (bay / under / a corner), how many bolts hold it, what
 *                        has to come off before it can (`over`: the slots that cover it), whether the car runs without it
 *   PARTS                the catalogue the parts website sells (exactly 200): each with a slot `kind`, a price, what it
 *                        fits (`fits`: families, layouts, classes, bolt patterns, fuel) and what it does (`stats`, read by
 *                        carSim.js)
 *   fits(part, platform) whether a part goes on a car, and if not, why
 *   stockParts(platform) the part each slot comes with from the factory
 */

import { CAR_MODELS } from './carModels.js';
import { driveLayout, isOldCar } from './carHandling.js';

export const FAMILIES = ['i3', 'i4', 'v6', 'i6', 'v8', 'v12', 'ev'];
const ICE = ['i3', 'i4', 'v6', 'i6', 'v8', 'v12'];
export const FAMILY_INFO = Object.freeze({
    i3: { name: 'inline-3', cyl: 3, torque: 140, tank: 40 },
    i4: { name: 'inline-4', cyl: 4, torque: 200, tank: 50 },
    v6: { name: 'V6', cyl: 6, torque: 300, tank: 65 },
    i6: { name: 'inline-6 turbo', cyl: 6, torque: 380, tank: 60 },
    v8: { name: 'V8', cyl: 8, torque: 460, tank: 75 },
    v12: { name: 'V12', cyl: 12, torque: 620, tank: 90 },
    ev: { name: 'electric', cyl: 0, torque: 420, tank: 0 }
});
export const CLASSES = ['compact', 'mid', 'full', 'truck'];
export const BOLTS = ['4x100', '5x114', '5x120', '6x139'];
const TRUCKS = new Set(['pickup', 'lifted', 'bigsuv', 'offroader', 'panelvan', 'minitruck']);

/** What a car model is underneath. */
export function platformOf(idOrModel) {
    const m = typeof idOrModel === 'string' ? CAR_MODELS[idOrModel] : idOrModel;
    if (!m) return null;
    const e = m.engine || {};
    const family = e.sound === 'electric' ? 'ev'
        : e.cyl <= 3 ? 'i3' : e.cyl === 4 ? 'i4'
            : e.cyl === 6 ? (e.sound === 'turbo6' ? 'i6' : 'v6')
                : e.cyl >= 12 ? 'v12' : 'v8';
    const layout = driveLayout(m.id);
    const cls = TRUCKS.has(m.id) ? 'truck' : m.length < 4.25 ? 'compact' : m.length < 4.85 ? 'mid' : 'full';
    const bolt = cls === 'truck' ? '6x139' : cls === 'compact' ? '4x100' : layout === 'RWD' ? '5x120' : '5x114';
    const fuel = family === 'ev' ? 'electric' : isOldCar(m.id) ? 'carb' : 'efi';
    const wheelIn = Math.max(13, Math.min(20, Math.round((m.wheels.radius * 2 - 0.29) / 0.0254)));   // (the rim: the tyre's diameter less two sidewalls)
    const fi = FAMILY_INFO[family];
    return {
        id: m.id, name: m.name, family, layout, cls, bolt, fuel, wheelIn, cyl: fi.cyl,
        torque: fi.torque, tank: fi.tank, redline: e.redline || 7000, idle: e.idle || 800,
        // the engine bay (car space: nose at -z): z from just behind the nose to the windscreen base, half width
        bay: { z0: m.nose[0][0] + 0.14, z1: m.cabin.front + 0.04, hw: m.cabin.halfW * 0.92, floor: m.ground + 0.08, top: Math.max(...m.nose.map((p) => p[1])) },
        wheels: m.wheels, length: m.length, width: m.width, ground: m.ground
    };
}

// ------------------------------------------------------------------------------------------------ slots ---------
// [id, name, kind (what part goes there), where ('bay' / 'under' / 'fl'.. a corner), bolts, essential (runs without
//  it?), over (slots that have to come off first), only (when the car has this slot)]
// essential: 'run' the engine won't start / keeps dying without it, 'drive' it runs but doesn't move, 'brake', '' none
// shop: only the auto shop (autoShop.js) can do it (paint booth, welding a cage, stripping the interior)
// where: 'bay' under the bonnet, 'under' underneath, a corner, 'body' on the outside (carStyle.js draws it everywhere),
// 'cabin' inside (nothing to see from the garage)
const S = (id, name, kind, at, bolts, essential, over = [], only = null, shop = false) => ({ id, name, kind, at, bolts, essential, over, only, shop });
const ice = (p) => p.family !== 'ev', ev = (p) => p.family === 'ev';
export const SLOTS = [
    // the engine
    S('pistons', 'Pistons & rods', 'pistons', 'bay', 8, 'run', ['head', 'oilFilter'], ice),
    S('headGasket', 'Head gasket', 'headGasket', 'bay', 0, 'run', ['head'], ice),
    S('head', 'Cylinder head', 'head', 'bay', 10, 'run', ['camshaft', 'intake', 'header', 'sparkPlugs', 'ignition', 'timing'], ice),
    S('camshaft', 'Camshaft', 'camshaft', 'bay', 6, 'run', ['timing'], ice),
    S('timing', 'Timing belt', 'timing', 'bay', 2, 'run', ['fanBelt'], ice),
    S('intake', 'Intake manifold', 'intake', 'bay', 6, 'run', ['fuelDelivery', 'airFilter'], ice),
    S('header', 'Exhaust manifold', 'header', 'bay', 6, '', ['turbo'], ice),
    S('fuelDelivery', 'Fuel injection / carburettor', 'fuelDelivery', 'bay', 4, 'run', ['airFilter'], ice),
    S('airFilter', 'Air filter', 'airFilter', 'bay', 1, '', [], ice),
    S('sparkPlugs', 'Spark plugs', 'sparkPlugs', 'bay', 0, 'run', ['ignition'], ice),    // (bolts: one per cylinder)
    S('ignition', 'Ignition (coil pack / distributor)', 'ignition', 'bay', 2, 'run', [], ice),
    S('ecu', 'ECU', 'ecu', 'bay', 2, 'run', [], (p) => p.fuel === 'efi'),
    S('oilFilter', 'Oil filter', 'oilFilter', 'bay', 1, '', [], ice),
    S('turbo', 'Turbo / supercharger', 'turbo', 'bay', 4, '', ['intercooler'], ice),
    S('intercooler', 'Intercooler', 'intercooler', 'bay', 3, '', [], ice),
    // electric drive
    S('motor', 'Drive motor', 'motor', 'bay', 8, 'run', ['inverter'], ev),
    S('inverter', 'Inverter', 'inverter', 'bay', 4, 'run', [], ev),
    S('pack', 'Traction battery', 'pack', 'under', 12, 'run', [], ev),
    // electrics
    S('battery', 'Battery', 'battery', 'bay', 2, 'run'),
    S('alternator', 'Alternator', 'alternator', 'bay', 3, '', ['fanBelt'], ice),
    S('starter', 'Starter motor', 'starter', 'bay', 2, 'run', [], ice),
    // cooling
    S('radiator', 'Radiator', 'radiator', 'bay', 4, '', ['hoses']),
    S('waterPump', 'Water pump', 'waterPump', 'bay', 4, '', ['fanBelt']),
    S('thermostat', 'Thermostat', 'thermostat', 'bay', 2, '', ['hoses'], ice),
    S('hoses', 'Radiator hoses', 'hoses', 'bay', 4, ''),
    S('fanBelt', 'Fan belt', 'fanBelt', 'bay', 0, '', [], ice),
    S('brakeMaster', 'Brake master cylinder', 'brakeMaster', 'bay', 2, 'brake'),
    // underneath
    S('fuelPump', 'Fuel pump', 'fuelPump', 'under', 4, 'run', [], ice),
    S('flywheel', 'Flywheel', 'flywheel', 'under', 6, 'drive', ['clutch'], ice),
    S('clutch', 'Clutch', 'clutch', 'under', 6, 'drive', ['gearbox'], ice),
    S('gearbox', 'Gearbox', 'gearbox', 'under', 8, 'drive', ['driveshaft', 'axles']),
    S('driveshaft', 'Driveshaft', 'driveshaft', 'under', 4, 'drive', [], (p) => p.layout !== 'FWD'),
    S('axles', 'CV axles', 'axles', 'under', 6, 'drive', [], (p) => p.layout !== 'RWD'),
    S('differential', 'Differential', 'differential', 'under', 8, 'drive', ['driveshaft'], (p) => p.layout !== 'FWD'),
    S('catalytic', 'Catalytic converter', 'catalytic', 'under', 4, '', [], ice),
    S('muffler', 'Muffler', 'muffler', 'under', 2, '', [], ice),
    S('exhaustPipe', 'Exhaust pipe', 'exhaustPipe', 'under', 4, '', ['catalytic', 'muffler'], ice),
    S('swaybar', 'Sway bar', 'swaybar', 'under', 4, ''),
    // the corners
    ...['F', 'R'].flatMap((a) => [
        S('pads' + a, `Brake pads (${a === 'F' ? 'front' : 'rear'})`, 'pads', a === 'F' ? 'front' : 'rear', 2, 'brake', ['wheel' + a + 'L', 'wheel' + a + 'R']),
        S('discs' + a, `Brake discs (${a === 'F' ? 'front' : 'rear'})`, 'discs', a === 'F' ? 'front' : 'rear', 4, 'brake', ['pads' + a]),
        S('shocks' + a, `Shocks (${a === 'F' ? 'front' : 'rear'})`, 'shocks', a === 'F' ? 'front' : 'rear', 4, '', ['wheel' + a + 'L', 'wheel' + a + 'R']),
        S('springs' + a, `Springs (${a === 'F' ? 'front' : 'rear'})`, 'springs', a === 'F' ? 'front' : 'rear', 0, '', ['shocks' + a])
    ]),
    ...['FL', 'FR', 'RL', 'RR'].flatMap((c) => [
        S('wheel' + c, `Wheel (${c})`, 'wheel', c.toLowerCase(), 0, 'drive', ['tyre' + c]),   // (bolts: the lug nuts, per bolt pattern)
        S('tyre' + c, `Tyre (${c})`, 'tyre', c.toLowerCase(), 0, 'drive')
    ]),
    // ---- racing and the rest (none of these come on a car from the factory) ----
    S('nitrous', 'Nitrous kit', 'nitrous', 'bay', 3, '', [], ice),
    S('spoiler', 'Rear spoiler / wing', 'spoiler', 'body', 4, ''),
    S('aero', 'Front splitter / lip', 'aero', 'body', 4, ''),
    S('paint', 'Paint job', 'paint', 'body', 0, '', [], null, true),
    S('seats', 'Seats', 'seats', 'cabin', 4, '', [], null, true),
    S('panels', 'Lightweight panels', 'panels', 'cabin', 6, '', [], null, true),
    S('cage', 'Roll cage', 'cage', 'cabin', 8, '', [], null, true),
    // flying: the fans, a core to power them and a computer to fly them, all three; wings and thrusters go faster
    S('liftFans', 'Lift fans', 'liftFans', 'under', 8, ''),
    S('flightCore', 'Flight power core', 'flightCore', 'bay', 4, ''),
    S('flightComp', 'Flight computer', 'flightComp', 'bay', 2, ''),
    S('wings', 'Fold-out wings', 'wings', 'body', 6, ''),
    S('thrusters', 'Rear thrusters', 'thrusters', 'body', 4, ''),
    // flying like a plane: control surfaces to bank and glide (with wings); rockets for speed, on the road or in the air
    S('glideKit', 'Control surfaces', 'glideKit', 'body', 4, ''),
    S('rockets', 'Rocket boosters', 'rockets', 'body', 4, ''),
    // space (spaceWorld.js): an orbital drive to get there, life support to breathe, a heat shield to come back
    S('spaceDrive', 'Orbital drive', 'spaceDrive', 'body', 6, ''),
    S('lifeSupport', 'Life support', 'lifeSupport', 'cabin', 4, '', [], null, true),
    S('heatShield', 'Heat shield', 'heatShield', 'under', 8, '')
];
export const SLOT = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
/** The slots a platform has. */
export function slotsFor(platform) { return SLOTS.filter((s) => !s.only || s.only(platform)); }
/** How many bolts hold the part in `slotId` on this platform. */
export function boltsFor(slotId, platform, part = null) {
    const s = SLOT[slotId];
    if (s.kind === 'sparkPlugs') return platform.cyl;
    if (s.kind === 'wheel') return platform.bolt[0] === '6' ? 6 : platform.bolt[0] === '4' ? 4 : 5;
    if (s.kind === 'head') return Math.max(8, platform.cyl * 2 + 2);
    if (part && part.bolts !== undefined) return part.bolts;
    return s.bolts;
}

// ------------------------------------------------------------------------------------------------ the catalogue --
const BRANDS = { oem: 'Factory', sport: 'Torqline', race: 'Veloci Racing', value: 'ValuMax', heavy: 'IronHide', ev: 'Voltix' };
const fam = (f) => FAMILY_INFO[f].name;
const P = [];
/** id, slot kind, name, tier, price, fits, stats, extra */
function part(id, kind, name, tier, price, fits, stats = {}, extra = {}) {
    P.push(Object.assign({ id, kind, name, brand: BRANDS[tier] || tier, tier, price, fits, stats }, extra));
}

// per engine family (6 x 13 = 78)
for (const f of ICE) {
    const big = FAMILY_INFO[f].torque / 300, cyl = FAMILY_INFO[f].cyl;
    const $ = (x) => Math.round(x * (0.7 + 0.3 * big) / 5) * 5;
    part(`pistons_${f}_stock`, 'pistons', `${fam(f)} pistons & rods`, 'oem', $(420), { family: [f] }, { knock: 0, boostMax: 0.8 });
    part(`pistons_${f}_forged`, 'pistons', `Forged ${fam(f)} pistons & rods`, 'race', $(1150), { family: [f] }, { knock: 3, boostMax: 2.0, power: 1.02 });
    part(`head_${f}_stock`, 'head', `${fam(f)} cylinder head`, 'oem', $(650), { family: [f] }, { power: 1 });
    part(`head_${f}_ported`, 'head', `Ported ${fam(f)} cylinder head`, 'sport', $(1400), { family: [f] }, { power: 1.07, heat: 1.03 });
    part(`cam_${f}_stock`, 'camshaft', `${fam(f)} camshaft`, 'oem', $(260), { family: [f] }, { power: 1 });
    part(`cam_${f}_sport`, 'camshaft', `${fam(f)} sport camshaft`, 'sport', $(520), { family: [f] }, { power: 1.08, idleRough: 0.15 });
    part(`cam_${f}_race`, 'camshaft', `${fam(f)} race camshaft`, 'race', $(980), { family: [f] }, { power: 1.16, idleRough: 0.45, lowEnd: 0.88 });
    part(`gasket_${f}_stock`, 'headGasket', `${fam(f)} head gasket`, 'oem', $(55), { family: [f] }, { heatMax: 122, boostMax: 1.0 });
    part(`gasket_${f}_mls`, 'headGasket', `${fam(f)} MLS head gasket`, 'race', $(160), { family: [f] }, { heatMax: 135, boostMax: 2.2 });
    part(`timing_${f}`, 'timing', `${fam(f)} timing belt kit`, 'oem', $(120), { family: [f] }, { life: 1 });
    part(`intake_${f}_stock`, 'intake', `${fam(f)} intake manifold`, 'oem', $(240), { family: [f] }, { power: 1 });
    part(`intake_${f}_sport`, 'intake', `${fam(f)} short-runner intake`, 'sport', $(560), { family: [f] }, { power: 1.05, lowEnd: 0.96 });
    part(`header_${f}_tube`, 'header', `${fam(f)} tubular headers`, 'sport', $(480), { family: [f] }, { power: 1.06, loud: 0.15, heat: 0.97 });
    if (cyl) part(`header_${f}_stock`, 'header', `${fam(f)} cast exhaust manifold`, 'oem', $(190), { family: [f] }, { power: 1 });
}
// forced induction (10): turbos on the smaller engines, superchargers on the V8 / V12
for (const f of ['i3', 'i4', 'v6', 'i6']) {
    part(`turbo_${f}_small`, 'turbo', `${fam(f)} turbo kit, small`, 'sport', f === 'i3' ? 1450 : 1900, { family: [f], fuel: ['efi', 'carb'] }, { boostMax: 0.8, spool: 0.6 });
    part(`turbo_${f}_big`, 'turbo', `${fam(f)} turbo kit, big`, 'race', f === 'i3' ? 2300 : 3100, { family: [f], fuel: ['efi', 'carb'] }, { boostMax: 1.5, spool: 1.2 });
}
part('blower_v8', 'turbo', 'V8 roots supercharger', 'race', 4200, { family: ['v8'] }, { boostMax: 0.7, spool: 0 });
part('blower_v12', 'turbo', 'V12 twin-screw supercharger', 'race', 5600, { family: ['v12'] }, { boostMax: 0.6, spool: 0 });
// fuel delivery (8): injectors for fuel-injected engines, carburettors for the old ones
part('injectors_stock', 'fuelDelivery', 'Fuel injectors', 'oem', 280, { fuel: ['efi'] }, { flow: 1.25 });
part('injectors_hiflow', 'fuelDelivery', 'High-flow fuel injectors', 'race', 690, { fuel: ['efi'] }, { flow: 1.9 });
part('injectors_mid', 'fuelDelivery', 'Uprated fuel injectors', 'sport', 430, { fuel: ['efi'] }, { flow: 1.5 });
part('carb_2bbl', 'fuelDelivery', '2-barrel carburettor', 'oem', 310, { fuel: ['carb'] }, { flow: 1.15, carb: 1 });
part('carb_4bbl', 'fuelDelivery', '4-barrel carburettor', 'sport', 640, { fuel: ['carb'] }, { flow: 1.45, carb: 1, power: 1.04 });
part('carb_dual', 'fuelDelivery', 'Dual 4-barrel carburettors', 'race', 1350, { fuel: ['carb'], family: ['v8', 'v12'] }, { flow: 1.9, carb: 1, power: 1.07 });
part('fuelpump_stock', 'fuelPump', 'Fuel pump', 'oem', 160, {}, { flow: 1.3 });
part('fuelpump_hiflow', 'fuelPump', 'High-flow fuel pump', 'race', 390, {}, { flow: 2.0 });
// air (3)
part('airfilter_paper', 'airFilter', 'Paper air filter', 'oem', 25, {}, { power: 1 });
part('airfilter_cone', 'airFilter', 'Cotton cone air filter', 'sport', 75, {}, { power: 1.02, loud: 0.05 });
part('airfilter_oiled', 'airFilter', 'Oiled panel air filter', 'value', 45, {}, { power: 1.01 });
// ignition (8)
part('plugs_copper', 'sparkPlugs', 'Copper spark plugs (set)', 'value', 30, {}, { life: 0.6 });
part('plugs_iridium', 'sparkPlugs', 'Iridium spark plugs (set)', 'sport', 95, {}, { life: 1.6, power: 1.01 });
part('plugs_cold', 'sparkPlugs', 'Cold-range spark plugs (set)', 'race', 120, {}, { life: 1.0, knock: 1 });
part('coilpack_stock', 'ignition', 'Ignition coil pack', 'oem', 180, { fuel: ['efi'] }, {});
part('coilpack_hi', 'ignition', 'High-output coil pack', 'race', 340, { fuel: ['efi'] }, { power: 1.01 });
part('distributor_stock', 'ignition', 'Distributor', 'oem', 150, { fuel: ['carb'] }, { dist: 1 });
part('distributor_hei', 'ignition', 'HEI electronic distributor', 'sport', 290, { fuel: ['carb'] }, { dist: 1, power: 1.01 });
part('ecu_stock', 'ecu', 'Engine control unit', 'oem', 450, { fuel: ['efi'] }, { tunable: 0 });
part('ecu_tunable', 'ecu', 'Tunable standalone ECU', 'race', 1250, { fuel: ['efi'] }, { tunable: 1 });
// oil (2)
part('oilfilter_std', 'oilFilter', 'Oil filter', 'oem', 15, {}, { life: 1 });
part('oilfilter_perf', 'oilFilter', 'Performance oil filter', 'sport', 35, {}, { life: 1.6 });
// electrics (8)
part('battery_small', 'battery', 'Battery, group 35', 'oem', 140, { cls: ['compact', 'mid'] }, { capacity: 1 });
part('battery_large', 'battery', 'Battery, group 65', 'oem', 175, { cls: ['mid', 'full', 'truck'] }, { capacity: 1.35 });
part('battery_agm', 'battery', 'AGM battery', 'sport', 260, {}, { capacity: 1.5 });
part('alternator_stock', 'alternator', 'Alternator', 'oem', 210, {}, { output: 1 });
part('alternator_hi', 'alternator', 'High-output alternator', 'heavy', 380, {}, { output: 1.6 });
part('starter_stock', 'starter', 'Starter motor', 'oem', 190, {}, {});
part('starter_gear', 'starter', 'Gear-reduction starter', 'sport', 320, {}, { crank: 1.4 });
part('starter_reman', 'starter', 'Remanufactured starter', 'value', 95, {}, { crank: 0.85 });
// cooling (12)
for (const c of CLASSES) part(`radiator_${c}`, 'radiator', `Radiator (${c})`, 'oem', { compact: 180, mid: 230, full: 290, truck: 340 }[c], { cls: [c] }, { cool: 1 });
part('radiator_alu', 'radiator', 'Aluminium racing radiator', 'race', 620, { cls: ['mid', 'full'] }, { cool: 1.6 });
part('waterpump_stock', 'waterPump', 'Water pump', 'oem', 120, {}, { flow: 1 });
part('waterpump_hi', 'waterPump', 'High-flow water pump', 'sport', 240, {}, { flow: 1.3 });
part('thermostat_82', 'thermostat', 'Thermostat, 82 °C', 'oem', 25, {}, { open: 82 });
part('thermostat_71', 'thermostat', 'Thermostat, 71 °C', 'race', 40, {}, { open: 71 });
part('hoses_rubber', 'hoses', 'Radiator hoses', 'oem', 60, {}, { life: 1 });
part('hoses_silicone', 'hoses', 'Silicone radiator hoses', 'sport', 150, {}, { life: 2 });
part('fanbelt', 'fanBelt', 'Fan belt', 'oem', 30, {}, { life: 1 });
part('intercooler', 'intercooler', 'Front-mount intercooler', 'sport', 540, {}, { cool: 1 });
// brakes (17)
part('brakemaster', 'brakeMaster', 'Brake master cylinder', 'oem', 170, {}, {});
for (const c of CLASSES) {
    const k = { compact: 0.8, mid: 1, full: 1.2, truck: 1.4 }[c];
    part(`pads_${c}_stock`, 'pads', `Brake pads (${c})`, 'oem', Math.round(45 * k), { cls: [c] }, { mu: 1, wear: 1 });
    part(`pads_${c}_perf`, 'pads', `Performance brake pads (${c})`, 'race', Math.round(110 * k), { cls: [c] }, { mu: 1.25, wear: 1.5, fade: 0.6 });
    part(`discs_${c}_stock`, 'discs', `Brake discs (${c})`, 'oem', Math.round(120 * k), { cls: [c] }, { cool: 1 });
    part(`discs_${c}_drilled`, 'discs', `Drilled & slotted discs (${c})`, 'sport', Math.round(260 * k), { cls: [c] }, { cool: 1.5 });
}
// suspension (17)
for (const c of CLASSES) {
    const k = { compact: 0.8, mid: 1, full: 1.2, truck: 1.4 }[c];
    part(`shocks_${c}_stock`, 'shocks', `Shock absorbers (${c}, pair)`, 'oem', Math.round(180 * k), { cls: [c] }, { grip: 1 });
    part(`shocks_${c}_coil`, 'shocks', `Adjustable coilovers (${c}, pair)`, 'race', Math.round(820 * k), { cls: [c] }, { grip: 1.06, adjustable: 1 });
    part(`springs_${c}_stock`, 'springs', `Coil springs (${c}, pair)`, 'oem', Math.round(90 * k), { cls: [c] }, { height: 0 });
    part(`springs_${c}_low`, 'springs', `Lowering springs (${c}, pair)`, 'sport', Math.round(210 * k), { cls: [c] }, { height: -40, grip: 1.04 });
}
part('swaybar', 'swaybar', 'Sway bar', 'sport', 190, {}, { grip: 1.03 });
// drivetrain (16)
for (const [sz, fams] of [['light', ['i3', 'i4']], ['medium', ['v6', 'i6']], ['heavy', ['v8', 'v12']]]) {
    const cap = { light: 300, medium: 520, heavy: 900 }[sz];
    part(`clutch_${sz}_stock`, 'clutch', `Clutch kit (${sz})`, 'oem', { light: 260, medium: 380, heavy: 520 }[sz], { family: fams }, { cap });
    part(`clutch_${sz}_stage2`, 'clutch', `Stage 2 clutch (${sz})`, 'race', { light: 520, medium: 720, heavy: 960 }[sz], { family: fams }, { cap: cap * 1.6 });
}
part('flywheel_stock', 'flywheel', 'Flywheel', 'oem', 240, {}, {});
part('flywheel_light', 'flywheel', 'Lightweight flywheel', 'race', 480, {}, { power: 1.02, idleRough: 0.05 });
part('gearbox_fwd5', 'gearbox', '5-speed transaxle (front drive)', 'oem', 1300, { layout: ['FWD'] }, { cap: 480 });
part('gearbox_rwd5', 'gearbox', '5-speed gearbox (rear drive)', 'oem', 1400, { layout: ['RWD'] }, { cap: 650 });
part('gearbox_rwd6', 'gearbox', '6-speed close-ratio gearbox (rear drive)', 'race', 2900, { layout: ['RWD'] }, { cap: 1100, power: 1.03 });
part('gearbox_awd6', 'gearbox', '6-speed gearbox (all-wheel drive)', 'oem', 2600, { layout: ['AWD'] }, { cap: 900 });
part('driveshaft_steel', 'driveshaft', 'Steel driveshaft', 'oem', 360, { layout: ['RWD', 'AWD'] }, {});
part('driveshaft_carbon', 'driveshaft', 'Carbon driveshaft', 'race', 980, { layout: ['RWD', 'AWD'] }, { power: 1.01 });
part('axles_cv', 'axles', 'CV axles (pair)', 'oem', 320, { layout: ['FWD', 'AWD'] }, {});
part('diff_open', 'differential', 'Open differential', 'oem', 620, { layout: ['RWD', 'AWD'] }, { final: 3.7 });
part('diff_lsd', 'differential', 'Limited-slip differential', 'race', 1450, { layout: ['RWD', 'AWD'] }, { final: 3.7, grip: 1.04, adjustable: 1 });
// exhaust (5)
part('cat_stock', 'catalytic', 'Catalytic converter', 'oem', 380, {}, { power: 1 });
part('cat_hiflow', 'catalytic', 'High-flow catalytic converter', 'sport', 520, {}, { power: 1.03 });
part('muffler_stock', 'muffler', 'Muffler', 'oem', 140, {}, { loud: 0 });
part('muffler_sport', 'muffler', 'Sport muffler', 'sport', 310, {}, { power: 1.03, loud: 0.35 });
part('pipe_stock', 'exhaustPipe', 'Exhaust pipe', 'oem', 160, {}, {});
// wheels (8) and tyres (8)
for (const b of BOLTS) {
    part(`wheel_${b}_steel`, 'wheel', `Steel wheel (${b})`, 'value', 70, { bolt: [b] }, { weight: 1 });
    part(`wheel_${b}_alloy`, 'wheel', `Alloy wheel (${b})`, 'sport', 220, { bolt: [b] }, { weight: 0.85 });
}
for (const t of ['allseason', 'sport', 'offroad', 'track']) {
    part(`tyre_${t}`, 'tyre', { allseason: 'All-season tyre', sport: 'Sport tyre', offroad: 'Off-road tyre', track: 'Semi-slick track tyre' }[t], t === 'allseason' ? 'oem' : t === 'track' ? 'race' : 'sport',
        { allseason: 110, sport: 190, offroad: 210, track: 290 }[t], {}, { grip: { allseason: 1, sport: 1.1, offroad: 0.88, track: 1.22 }[t], wear: { allseason: 1, sport: 1.4, offroad: 0.8, track: 2.6 }[t] });
}
part('tyre_economy', 'tyre', 'Economy tyre', 'value', 75, {}, { grip: 0.93, wear: 0.8 });
part('tyre_runflat', 'tyre', 'Run-flat tyre', 'oem', 240, {}, { grip: 0.98, wear: 0.9, runflat: 1 });
part('tyre_mud', 'tyre', 'Mud-terrain tyre', 'heavy', 260, { cls: ['truck'] }, { grip: 0.85, wear: 0.7 });
part('tyre_winter', 'tyre', 'Winter tyre', 'oem', 150, {}, { grip: 0.96, wear: 1.2 });
// electric drive (7)
part('motor_stock', 'motor', 'Drive motor', 'ev', 4200, { family: ['ev'] }, { power: 1 });
part('motor_perf', 'motor', 'Performance drive motor', 'ev', 7400, { family: ['ev'] }, { power: 1.3, heat: 1.2 });
part('inverter_stock', 'inverter', 'Inverter', 'ev', 1800, { family: ['ev'] }, { amps: 1 });
part('inverter_hi', 'inverter', 'High-current inverter', 'ev', 3200, { family: ['ev'] }, { amps: 1.4 });
part('pack_std', 'pack', 'Traction battery (60 kWh)', 'ev', 9800, { family: ['ev'] }, { kwh: 60 });
part('pack_long', 'pack', 'Traction battery (90 kWh)', 'ev', 14500, { family: ['ev'] }, { kwh: 90 });
part('radiator_ev', 'radiator', 'EV coolant radiator', 'ev', 340, { family: ['ev'] }, { cool: 1.1 });
const BASE_N = P.length;

// ================================================================================ the racing catalogue (200) ======
// Sold by the auto shop (autoShop.js, fitted for you) and, all but the shop-only ones, on PartsHound. Stats carSim.js
// reads: power, boostMax / spool, flow, kg (weight: - lighter), df / drag (aero: grip at speed / top speed), shot / wet /
// bottle (nitrous), the flight modules' lift / cap / regen / max / yaw / ceiling / wing / thrust. Looks carStyle.js
// reads: style / color / finish (rims, paint), shape / mat (spoilers, splitters).
BRANDS.track = 'Apex Motorsport'; BRANDS.show = 'Kandy Kustoms'; BRANDS.sky = 'SkyRoad Dynamics'; BRANDS.nos = 'BlueFlame N₂O';

// rims: 7 styles, each in every bolt pattern (28)
export const RIM_STYLES = {
    mesh: { name: 'Cross-mesh', color: 0xc8ccd2, finish: 'polished', kg: -8, price: 340 },
    split5: { name: 'Split 5-spoke', color: 0x3a3d42, finish: 'satin', kg: -10, price: 380 },
    deepdish: { name: 'Deep-dish 3-piece', color: 0xe2e6ea, finish: 'chrome', kg: -4, price: 520 },
    turbofan: { name: 'Turbofan', color: 0xf0f0ee, finish: 'gloss', kg: -12, price: 460 },
    sixspoke: { name: 'Forged 6-spoke', color: 0xb08a3a, finish: 'satin', kg: -16, price: 690 },
    tenspoke: { name: 'Monoblock 10-spoke', color: 0x151618, finish: 'gloss', kg: -14, price: 610 },
    star: { name: 'Chrome star', color: 0xe8ecf0, finish: 'chrome', kg: -2, price: 290 }
};
for (const [st, r] of Object.entries(RIM_STYLES)) {
    for (const b of BOLTS) part(`rim_${st}_${b}`, 'wheel', `${r.name} wheel (${b})`, 'track', r.price, { bolt: [b] }, { weight: 0.8, kg: r.kg / 4, style: st, color: r.color, finish: r.finish });
}
// paint jobs (30, the auto shop's booth only)
const PAINTS = [
    ['gloss', 120, [['Race Red', 0xc4161c], ['Grabber Orange', 0xf26b1d], ['Sunburst Yellow', 0xf6c400], ['Lime Green', 0x7ac943], ['Le Mans Blue', 0x1d4fb8],
        ['Midnight Purple', 0x3b1d5e], ['Pure White', 0xf3f3f1], ['Jet Black', 0x0b0b0c], ['Hot Pink', 0xf0458f], ['Petrol Teal', 0x0f7d82]]],
    ['metallic', 150, [['Silverstone Metallic', 0xb7bcc2], ['Gunmetal', 0x4a4f56], ['Champagne Gold', 0xc9b27c], ['Ocean Blue Metallic', 0x1f5f9e], ['Burgundy Metallic', 0x6b1426],
        ['Emerald Metallic', 0x116b45], ['Copper Metallic', 0xa5562a]]],
    ['pearl', 190, [['Pearl White', 0xf4f1ea], ['Purple-Blue Flip Pearl', 0x4a3a9a], ['Ghost Pearl', 0xd8e0e8]]],
    ['matte', 170, [['Matte Black', 0x18181a], ['Matte Army Green', 0x4b5233], ['Matte Nardo Grey', 0x7a7c7e], ['Satin Blue', 0x2c4a7a]]],
    ['candy', 230, [['Candy Apple Red', 0x9e0a14], ['Candy Tangerine', 0xd8520e], ['Candy Lime', 0x5fae1a]]],
    ['chrome', 420, [['Mirror Chrome', 0xdfe4ea], ['Gold Chrome', 0xd9b24a], ['Rose Gold Chrome', 0xd99a8a]]]
];
for (const [finish, k, list] of PAINTS) {
    for (const [name, color] of list) part('paint_' + name.toLowerCase().replace(/[^a-z]+/g, '_').replace(/_$/, ''), 'paint', `${name} paint job`, 'show', k * 10, {}, { color, finish });
}
// rear spoilers and wings (12): shape (carStyle.js), df grip at speed, drag off the top speed
const SPOILERS = [
    ['lip', 'Boot lip spoiler', 180, 0.02, 0.003, 'paint'], ['ducktail', 'Ducktail spoiler', 320, 0.04, 0.008, 'paint'],
    ['gtlow', 'GT wing, low mount', 650, 0.08, 0.018, 'carbon'], ['gthigh', 'GT wing, high mount', 890, 0.12, 0.028, 'carbon'],
    ['swan', 'Swan-neck wing', 1450, 0.16, 0.026, 'carbon'], ['whale', 'Whale-tail spoiler', 540, 0.06, 0.016, 'paint'],
    ['drag', 'Drag-race wickerbill', 260, 0.03, 0.004, 'black'], ['duckbill', 'Carbon duckbill', 410, 0.05, 0.009, 'carbon'],
    ['active', 'Active aero wing (adjustable)', 2400, 0.14, 0.015, 'carbon'], ['chassis', 'Chassis-mount time-attack wing', 2100, 0.2, 0.035, 'carbon'],
    ['roof', 'Roof spoiler', 220, 0.02, 0.004, 'paint'], ['rally', 'Rally wing', 760, 0.09, 0.022, 'black']
];
for (const [shape, name, price, df, drag, mat] of SPOILERS) part('spoiler_' + shape, 'spoiler', name, 'track', price, {}, { df, drag, shape, mat, adjustable: shape === 'active' ? 1 : 0 });
// front splitters and lips (6)
const AERO = [['lip', 'Front lip', 160, 0.02, 0.004, 'black'], ['splitter', 'Front splitter', 380, 0.05, 0.008, 'black'],
    ['canards', 'Carbon splitter & canards', 820, 0.09, 0.016, 'carbon'], ['timeattack', 'Time-attack splitter', 1250, 0.12, 0.02, 'carbon'],
    ['airdam', 'Air dam', 210, 0.03, 0.002, 'paint'], ['skid', 'Rally skid plate', 290, 0, 0.004, 'alu']];
for (const [shape, name, price, df, drag, mat] of AERO) part('aero_' + shape, 'aero', name, 'track', price, {}, { df, drag, shape, mat });
// nitrous (6): shot (power on top), wet (adds its own fuel) or dry (leans the engine: needs the fuel to keep up), bottles
part('nos_dry50', 'nitrous', 'Nitrous kit, 50-shot (dry)', 'nos', 690, {}, { shot: 0.18, wet: 0, bottle: 1 });
part('nos_wet75', 'nitrous', 'Nitrous kit, 75-shot (wet)', 'nos', 890, {}, { shot: 0.26, wet: 1, bottle: 1 });
part('nos_wet100', 'nitrous', 'Nitrous kit, 100-shot (wet)', 'nos', 1050, {}, { shot: 0.35, wet: 1, bottle: 1 });
part('nos_wet150', 'nitrous', 'Nitrous kit, 150-shot (wet)', 'nos', 1390, {}, { shot: 0.5, wet: 1, bottle: 1 });
part('nos_pro250', 'nitrous', 'Pro nitrous kit, 250-shot (twin bottles)', 'nos', 2350, {}, { shot: 0.8, wet: 1, bottle: 2 });
part('nos_port300', 'nitrous', 'Direct-port nitrous, 300-shot (twin bottles)', 'nos', 3600, {}, { shot: 1.0, wet: 1, bottle: 2 });
// weight (12): seats, panels (the shop strips / swaps them), cages (heavier, but stiffer: grip)
for (const [id, kind, name, price, st] of [
    ['seats_fibre', 'seats', 'Fibreglass bucket seats', 640, { kg: -18 }], ['seats_carbon', 'seats', 'Carbon bucket seats', 1450, { kg: -30 }],
    ['seats_harness', 'seats', 'Race seats & 6-point harnesses', 1100, { kg: -22, grip: 1.01 }], ['seats_single', 'seats', 'Single-seat conversion', 900, { kg: -45 }],
    ['panels_fibre', 'panels', 'Fibreglass bonnet & boot lid', 780, { kg: -25 }], ['panels_carbon', 'panels', 'Carbon bonnet & boot lid', 1650, { kg: -35 }],
    ['panels_full', 'panels', 'Full carbon body panels', 5200, { kg: -95 }], ['panels_lexan', 'panels', 'Lexan windows & stripped interior', 950, { kg: -60 }],
    ['cage_bar', 'cage', 'Bolt-in roll bar', 480, { kg: 15, grip: 1.02 }], ['cage_6pt', 'cage', '6-point roll cage', 1300, { kg: 32, grip: 1.04 }],
    ['cage_10pt', 'cage', 'Welded 10-point cage', 2600, { kg: 45, grip: 1.065 }], ['cage_chromoly', 'cage', 'Chromoly race cage', 3900, { kg: 28, grip: 1.065 }]
]) part(id, kind, name, 'track', price, {}, st);
// flying (24): lift fans (climb, how much they carry), cores (minutes of flight, recharge as you drive), computers (top
// speed, turning, ceiling), wings (more speed in the air), thrusters (more push), control surfaces (bank
// and glide like a plane; they need wings) and rocket boosters (a burst of speed: O / Alt, on the road too)
for (const [id, name, price, st] of [
    ['fans_commuter', 'Ducted lift fans (commuter)', 6500, { climb: 8, lift: 1 }], ['fans_sport', 'Ducted lift fans (sport)', 9800, { climb: 12, lift: 1.3 }],
    ['fans_twin', 'Twin-rotor lift fans', 14500, { climb: 16, lift: 1.6 }], ['fans_vector', 'Vectored jet lifters', 21000, { climb: 22, lift: 2 }],
    ['fans_antigrav', 'Antigravity plates', 38000, { climb: 26, lift: 3, quiet: 1 }]
]) part(id, 'liftFans', name, 'sky', price, {}, st);
for (const [id, name, price, st] of [
    ['core_battery', 'Flight battery pack', 4800, { cap: 1.5, regen: 0.004 }], ['core_turbine', 'Turbine generator', 8900, { cap: 3, regen: 0.012 }],
    ['core_hydrogen', 'Hydrogen fuel cell', 13500, { cap: 5, regen: 0.01 }], ['core_fusion', 'Compact fusion core', 29000, { cap: 15, regen: 0.03 }],
    ['core_zeropoint', 'Zero-point energy core', 52000, { cap: 0, regen: 1 }]
]) part(id, 'flightCore', name, 'sky', price, {}, st);
for (const [id, name, price, st] of [
    ['fc_stabiliser', 'Hover stabiliser', 3200, { max: 30, yaw: 1.2, ceiling: 120 }], ['fc_standard', 'Flight computer', 6400, { max: 45, yaw: 1.5, ceiling: 300 }],
    ['fc_military', 'Military avionics', 15800, { max: 62, yaw: 1.8, ceiling: 600 }], ['fc_ai', 'AI autopilot suite', 24500, { max: 75, yaw: 2.1, ceiling: 900 }]
]) part(id, 'flightComp', name, 'sky', price, {}, st);
for (const [id, name, price, st] of [
    ['wings_stub', 'Folding stub wings', 5400, { wing: 1.15, span: 0.7 }], ['wings_swept', 'Swept carbon wings', 9800, { wing: 1.3, span: 1 }],
    ['wings_vg', 'Variable-geometry wings', 16500, { wing: 1.45, span: 1.25 }]
]) part(id, 'wings', name, 'sky', price, {}, st);
for (const [id, name, price, st] of [
    ['thr_ducted', 'Rear ducted thrusters', 4600, { thrust: 10, glow: 0x66e0ff }], ['thr_afterburner', 'Afterburner jets', 11200, { thrust: 25, glow: 0xff8a2a }],
    ['thr_ion', 'Ion drive', 19800, { thrust: 40, glow: 0x9a7bff }]
]) part(id, 'thrusters', name, 'sky', price, {}, st);
part('glide_ailerons', 'glideKit', 'Ailerons & elevators (bank & glide)', 'sky', 7800, {}, { bank: 0.9, glide: 1 });
part('glide_fbw', 'glideKit', 'Fly-by-wire control surfaces', 'sky', 14800, {}, { bank: 1.15, glide: 1.4 });
part('rocket_solid', 'rockets', 'Solid-fuel rocket boosters', 'sky', 6400, {}, { push: 35, burn: 6, glow: 0xffa040 });
part('rocket_liquid', 'rockets', 'Liquid-fuel rocket boosters', 'sky', 12900, {}, { push: 50, burn: 12, glow: 0x8fd0ff });
// the engine, per family (24)
for (const f of ICE) {
    const big = FAMILY_INFO[f].torque / 300;
    const $ = (x) => Math.round(x * (0.7 + 0.3 * big) / 5) * 5;
    part(`head_${f}_race`, 'head', `Big-valve race ${fam(f)} head`, 'track', $(2600), { family: [f] }, { power: 1.13, heat: 1.05 });
    part(`cam_${f}_stage3`, 'camshaft', `${fam(f)} stage 3 camshaft`, 'track', $(1500), { family: [f] }, { power: 1.22, idleRough: 0.6, lowEnd: 0.8 });
    part(`pistons_${f}_billet`, 'pistons', `Billet ${fam(f)} pistons & H-beam rods`, 'track', $(2300), { family: [f] }, { knock: 2, boostMax: 2.6, power: 1.05 });
    part(`intake_${f}_itb`, 'intake', `${fam(f)} individual throttle bodies`, 'track', $(1900), { family: [f] }, { power: 1.09, lowEnd: 0.94, loud: 0.1 });
}
// forced induction (8)
part('turbo_i3_ball', 'turbo', 'inline-3 ball-bearing turbo kit', 'track', 2700, { family: ['i3'] }, { boostMax: 1.2, spool: 0.5 });
part('turbo_i4_ball', 'turbo', 'inline-4 ball-bearing turbo kit', 'track', 3400, { family: ['i4'] }, { boostMax: 1.3, spool: 0.55 });
part('turbo_i4_huge', 'turbo', 'inline-4 big single turbo, 2 bar', 'track', 4600, { family: ['i4'] }, { boostMax: 2.0, spool: 1.6 });
part('turbo_v6_twin', 'turbo', 'V6 twin-turbo kit', 'track', 5200, { family: ['v6'] }, { boostMax: 1.4, spool: 0.8 });
part('turbo_i6_single', 'turbo', 'inline-6 big single turbo, 1.8 bar', 'track', 4900, { family: ['i6'] }, { boostMax: 1.8, spool: 1.3 });
part('turbo_v8_twin', 'turbo', 'V8 twin-turbo kit', 'track', 7400, { family: ['v8'] }, { boostMax: 1.3, spool: 0.9 });
part('blower_v8_screw', 'turbo', 'V8 twin-screw supercharger', 'track', 6900, { family: ['v8'] }, { boostMax: 1.0, spool: 0 });
part('turbo_v12_twin', 'turbo', 'V12 twin-turbo kit', 'track', 9800, { family: ['v12'] }, { boostMax: 1.2, spool: 0.9 });
// intercooler (1)
part('intercooler_race', 'intercooler', 'Race intercooler', 'track', 890, {}, { cool: 1.5 });
// fuel, ignition, ECU (10)
part('injectors_1000', 'fuelDelivery', '1000 cc race injectors', 'track', 980, { fuel: ['efi'] }, { flow: 2.5 });
part('injectors_2000', 'fuelDelivery', '2000 cc race injectors', 'track', 1450, { fuel: ['efi'] }, { flow: 3.4 });
part('carb_race', 'fuelDelivery', '1050 cfm race carburettor', 'track', 1650, { fuel: ['carb'] }, { flow: 2.4, carb: 1, power: 1.1 });
part('fuelpump_race', 'fuelPump', 'Race fuel pump', 'track', 620, {}, { flow: 2.6 });
part('fuelpump_twin', 'fuelPump', 'Twin race fuel pumps', 'track', 1150, {}, { flow: 3.5 });
part('ecu_race', 'ecu', 'Motorsport ECU with launch control', 'track', 2400, { fuel: ['efi'] }, { tunable: 1, launch: 1 });
part('ecu_piggyback', 'ecu', 'Piggyback tuner', 'track', 690, { fuel: ['efi'] }, { tunable: 1 });
part('coilpack_race', 'ignition', 'Race coil packs', 'track', 520, { fuel: ['efi'] }, { power: 1.02 });
part('plugs_race', 'sparkPlugs', 'Race spark plugs (set)', 'track', 160, {}, { life: 0.8, knock: 1.5 });
part('oilfilter_race', 'oilFilter', 'Race oil filter', 'track', 65, {}, { life: 2.2 });
// exhaust (4)
part('muffler_straight', 'muffler', 'Straight-through race muffler', 'track', 420, {}, { power: 1.05, loud: 0.6 });
part('cat_race', 'catalytic', 'Race cat (100-cell)', 'track', 690, {}, { power: 1.06, loud: 0.2 });
part('pipe_race', 'exhaustPipe', '3" mandrel-bent exhaust', 'track', 560, {}, { power: 1.04, loud: 0.1 });
part('pipe_titanium', 'exhaustPipe', 'Titanium exhaust system', 'track', 1900, {}, { power: 1.06, loud: 0.15, kg: -12 });
// drivetrain (8)
part('gearbox_seq_fwd', 'gearbox', 'Sequential transaxle (front drive)', 'track', 7800, { layout: ['FWD'] }, { cap: 850, power: 1.05 });
part('gearbox_seq_rwd', 'gearbox', 'Sequential gearbox (rear drive)', 'track', 8900, { layout: ['RWD'] }, { cap: 1700, power: 1.06 });
part('gearbox_seq_awd', 'gearbox', 'Sequential gearbox (all-wheel drive)', 'track', 9600, { layout: ['AWD'] }, { cap: 1500, power: 1.05 });
for (const [sz, fams] of [['light', ['i3', 'i4']], ['medium', ['v6', 'i6']], ['heavy', ['v8', 'v12']]]) {
    const cap = { light: 300, medium: 520, heavy: 900 }[sz] * 2.8;
    part(`clutch_${sz}_twin`, 'clutch', `Twin-plate race clutch (${sz})`, 'track', { light: 1100, medium: 1450, heavy: 1900 }[sz], { family: fams }, { cap });
}
part('diff_torsen', 'differential', 'Torsen differential', 'track', 1900, { layout: ['RWD', 'AWD'] }, { final: 3.7, grip: 1.05, adjustable: 1 });
part('diff_plate', 'differential', 'Plate-type racing LSD', 'track', 2600, { layout: ['RWD', 'AWD'] }, { final: 3.7, grip: 1.07, adjustable: 1 });
// brakes (9)
for (const c of CLASSES) {
    const k = { compact: 0.8, mid: 1, full: 1.2, truck: 1.4 }[c];
    part(`pads_${c}_race`, 'pads', `Race brake pads (${c})`, 'track', Math.round(240 * k), { cls: [c] }, { mu: 1.45, wear: 2.2, fade: 0.35 });
    part(`discs_${c}_carbon`, 'discs', `Carbon-ceramic discs (${c})`, 'track', Math.round(2200 * k), { cls: [c] }, { cool: 2.2, kg: -6 });
}
part('brakemaster_race', 'brakeMaster', 'Race master cylinder', 'track', 480, {}, { mul: 1.1 });
// suspension (8)
for (const c of CLASSES) {
    const k = { compact: 0.8, mid: 1, full: 1.2, truck: 1.4 }[c];
    part(`shocks_${c}_race`, 'shocks', `2-way race coilovers (${c}, pair)`, 'track', Math.round(1900 * k), { cls: [c] }, { grip: 1.1, adjustable: 1 });
    part(`springs_${c}_race`, 'springs', `Race springs (${c}, pair)`, 'track', Math.round(420 * k), { cls: [c] }, { height: -60, grip: 1.07 });
}
// tyres (4)
part('tyre_slick', 'tyre', 'Racing slick', 'track', 420, {}, { grip: 1.38, wear: 4.5 });
part('tyre_semi', 'tyre', 'R-compound semi-slick', 'track', 330, {}, { grip: 1.3, wear: 3.3 });
part('tyre_drag', 'tyre', 'Drag radial', 'track', 290, {}, { grip: 1.15, wear: 3 });
part('tyre_uhp', 'tyre', 'Ultra-high-performance tyre', 'track', 260, {}, { grip: 1.16, wear: 1.7 });
// cooling, electrics, electric drive (6)
part('radiator_race_compact', 'radiator', 'Aluminium racing radiator (compact)', 'track', 520, { cls: ['compact'] }, { cool: 1.5 });
part('radiator_dual', 'radiator', 'Dual-pass race radiator', 'track', 980, { cls: ['mid', 'full'] }, { cool: 2.0 });
part('battery_lithium', 'battery', 'Lithium race battery', 'track', 690, {}, { capacity: 1.1, kg: -12 });
part('motor_race', 'motor', 'Race drive motor', 'ev', 12800, { family: ['ev'] }, { power: 1.6, heat: 1.4 });
part('inverter_race', 'inverter', 'Race inverter', 'ev', 5400, { family: ['ev'] }, { amps: 1.6 });
part('pack_race', 'pack', 'Lightweight race pack (75 kWh)', 'ev', 21000, { family: ['ev'] }, { kwh: 75, kg: -80 });

const RACING_END = P.length;

// ================================================================================ space (spaceWorld.js) =========
// Orbital drives: accel (m/s² at full throttle along the nose), dv (m/s of burn in a full tank). Reaching orbit takes
// about 9.4 km/s, the Moon from low orbit 3.1 more out and 0.8 to stay, landing there 1.7. Life support: you can't go
// above the fans' ceiling without it. Heat shields: what heating they take coming back (W/m²) and how they wear.
part('drive_chem', 'spaceDrive', 'Methalox orbital booster', 'sky', 85000, {}, { accel: 30, dv: 13000, glow: 0xffb060, bells: 1 });
part('drive_ntr', 'spaceDrive', 'Nuclear thermal drive', 'sky', 190000, {}, { accel: 22, dv: 32000, glow: 0x9fe0ff, bells: 2 });
part('drive_fusion', 'spaceDrive', 'Fusion torch drive', 'sky', 480000, {}, { accel: 40, dv: 150000, glow: 0xd59cff, bells: 3 });
part('ls_sealed', 'lifeSupport', 'Pressure seals & life support', 'sky', 24000, {}, { hours: 240 });   // (ten days: the Moon and back the slow way)
part('shield_ablative', 'heatShield', 'Ablative heat shield', 'sky', 18000, {}, { flux: 6e6, ablate: 1 });
part('shield_ceramic', 'heatShield', 'Ceramic tile heat shield', 'sky', 42000, {}, { flux: 3.5e6, ablate: 0.15 });

// (variants that only duplicated others, so the base catalogue is the 200 the website started with)
const DROP = new Set(['intake_i3_sport', 'intake_v12_sport', 'head_i3_ported', 'head_v12_ported', 'cam_i3_race', 'cam_v12_race',
    'tyre_winter', 'tyre_runflat', 'airfilter_oiled', 'plugs_cold', 'starter_reman', 'injectors_mid', 'coilpack_hi', 'distributor_hei', 'inverter_hi', 'battery_agm']);
P.forEach((p, i) => { p.racing = i >= BASE_N && i < RACING_END; p.space = i >= RACING_END; });
/** Every part: the 200 parts the website started with, then the 200 racing parts. */
export const PARTS = Object.freeze(P.filter((p) => !DROP.has(p.id)));
export const BASE_PARTS = Object.freeze(PARTS.filter((p) => !p.racing && !p.space));
export const RACING_PARTS = Object.freeze(PARTS.filter((p) => p.racing));
export const SPACE_PARTS = Object.freeze(PARTS.filter((p) => p.space));
export const PART = Object.freeze(Object.fromEntries(PARTS.map((p) => [p.id, p])));
/** Only the auto shop fits it (paint, cages, the interior). */
export const shopOnly = (p) => !!SLOTS.find((s) => s.kind === p.kind && s.shop);

/** Things you pour or fill (not installed, not in the 200): what the garage shelf keeps a stock of. */
export const CONSUMABLES = Object.freeze({
    oil: { name: 'Engine oil 5W-30 (5 L)', price: 35 },
    coolant: { name: 'Coolant (4 L)', price: 22 },
    brakeFluid: { name: 'Brake fluid (1 L)', price: 14 },
    fuel: { name: 'Jerry can of fuel (20 L)', price: 30 },
    nos: { name: 'Nitrous refill (10 lb bottle)', price: 65 }
});

/** Does `part` go on a car with `platform`? Returns { ok, why } (why: what doesn't match). */
export function fits(part, platform) {
    if (!part || !platform) return { ok: false, why: 'unknown' };
    const slot = SLOTS.find((s) => s.kind === part.kind && (!s.only || s.only(platform)));
    if (!slot) return { ok: false, why: platform.family === 'ev' ? 'not on an electric car' : 'nowhere to put it on this car' };
    const f = part.fits || {};
    if (f.family && !f.family.includes(platform.family)) return { ok: false, why: `for ${f.family.map(fam2).join(' / ')} engines` };
    if (f.layout && !f.layout.includes(platform.layout)) return { ok: false, why: `for ${f.layout.join(' / ')} cars` };
    if (f.cls && !f.cls.includes(platform.cls)) return { ok: false, why: `for ${f.cls.join(' / ')} cars` };
    if (f.bolt && !f.bolt.includes(platform.bolt)) return { ok: false, why: `${f.bolt.join(' / ')} bolt pattern (this car is ${platform.bolt})` };
    if (f.fuel && !f.fuel.includes(platform.fuel)) return { ok: false, why: f.fuel.includes('carb') && f.fuel.length === 1 ? 'carburetted engines only' : 'fuel-injected engines only' };
    return { ok: true, why: '' };
}
const fam2 = (f) => FAMILY_INFO[f] ? FAMILY_INFO[f].name : f;

/** The part each slot comes with from the factory (slot id -> part id). */
export function stockParts(platform) {
    const p = platform, f = p.family, c = p.cls;
    const clutch = ['i3', 'i4'].includes(f) ? 'light' : ['v6', 'i6'].includes(f) ? 'medium' : 'heavy';
    const stock = {
        pistons: `pistons_${f}_stock`, headGasket: `gasket_${f}_stock`, head: `head_${f}_stock`, camshaft: `cam_${f}_stock`, timing: `timing_${f}`,
        intake: `intake_${f}_stock`, header: `header_${f}_stock`, fuelDelivery: p.fuel === 'carb' ? 'carb_2bbl' : 'injectors_stock', airFilter: 'airfilter_paper',
        sparkPlugs: 'plugs_copper', ignition: p.fuel === 'carb' ? 'distributor_stock' : 'coilpack_stock', ecu: 'ecu_stock', oilFilter: 'oilfilter_std',
        // the cars that come with one: the turbo-six's (i6 family) and the hot hatch / rally car's small turbo
        turbo: f === 'i6' ? 'turbo_i6_small' : ['hothatch', 'rally'].includes(p.id) ? 'turbo_i4_small' : null,
        intercooler: f === 'i6' || ['hothatch', 'rally'].includes(p.id) ? 'intercooler' : null,
        motor: 'motor_stock', inverter: 'inverter_stock', pack: 'pack_std',
        battery: c === 'compact' ? 'battery_small' : 'battery_large', alternator: 'alternator_stock', starter: 'starter_stock',
        radiator: f === 'ev' ? 'radiator_ev' : `radiator_${c}`, waterPump: 'waterpump_stock', thermostat: 'thermostat_82', hoses: 'hoses_rubber', fanBelt: 'fanbelt',
        brakeMaster: 'brakemaster', fuelPump: 'fuelpump_stock', flywheel: 'flywheel_stock', clutch: `clutch_${clutch}_stock`,
        gearbox: { FWD: 'gearbox_fwd5', RWD: 'gearbox_rwd5', AWD: 'gearbox_awd6' }[p.layout], driveshaft: 'driveshaft_steel', axles: 'axles_cv',
        differential: 'diff_open', catalytic: 'cat_stock', muffler: 'muffler_stock', exhaustPipe: 'pipe_stock', swaybar: null
    };
    for (const a of ['F', 'R']) {
        stock['pads' + a] = `pads_${c}_stock`; stock['discs' + a] = `discs_${c}_stock`;
        stock['shocks' + a] = `shocks_${c}_stock`; stock['springs' + a] = `springs_${c}_stock`;
    }
    for (const k of ['FL', 'FR', 'RL', 'RR']) { stock['wheel' + k] = `wheel_${p.bolt}_${c === 'truck' || c === 'compact' ? 'steel' : 'alloy'}`; stock['tyre' + k] = c === 'truck' ? 'tyre_offroad' : 'tyre_allseason'; }
    const out = {};
    for (const s of slotsFor(p)) out[s.id] = stock[s.id] || null;
    return out;
}
