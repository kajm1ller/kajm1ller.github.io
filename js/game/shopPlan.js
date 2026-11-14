/**
 * js/game/shopPlan.js
 *
 * The auto shop's work order (autoShop.js is the shop itself): what you asked for, and everything else the car needs
 * for it to work, worked out the way a mechanic would. No three.js: unit tested (test/unit/shopPlan.test.js).
 *
 *   planWork(build, wanted, o)  wanted: part ids (a set where the car has several of that slot: wheels, tyres, pads,
 *                               discs, shocks, springs go on all of them). Returns { items, total, parts, labour, tune,
 *                               notes }: items [{ slot, id, why, asked, price, labour }]; `why` says what needs it
 *   applyPlan(build, plan)      does the work (CarBuild.shopFit), tunes it on the dyno if anything under the bonnet
 *                               changed, fills a new nitrous bottle; returns the parts that came off
 *   serviceItems(build)         the service menu: worn / broken parts to replace, fluids, a tune, recharge / refill
 *
 * What it adds (each found on a copy of the build with the work done, then again with that added, until nothing's
 * missing):
 *   - anything the car can't run, drive or stop without that's missing or broken
 *   - flying: lift fans, a flight core and a flight computer, all three
 *   - boost (a new turbo / supercharger at what it's made for): pistons and a head gasket that hold it, a tunable ECU
 *     (a stock one can't fuel past the factory boost), an intercooler for a turbo
 *   - nitrous: pistons for the shot; a dry kit on a fuel-injected car, a tunable ECU to add the fuel
 *   - the fuel: injectors / carburettor and a pump that flow what the engine now breathes
 *   - the torque: a clutch and a gearbox that hold it
 *   - the heat: a radiator for a lot more power; an electric car's inverter for a bigger motor
 */
import { PARTS, PART, SLOT, fits, stockParts, boltsFor } from './carParts.js';
import { CarBuild } from './carSim.js';

export const SHOP = Object.freeze({
    RATE: 95,                 // $ an hour
    TUNE: 250,                // a dyno tune on its own (included with engine work)
    FLUIDS: { oil: 45, coolant: 30, brakeFluid: 25, nos: 85, flight: 120, fuel: 3.2 },   // (fuel: $ a litre)
    WORN: 0.35                // replace parts below this condition (service)
});

const ENGINE_KINDS = new Set(['pistons', 'head', 'headGasket', 'camshaft', 'intake', 'header', 'fuelDelivery', 'fuelPump', 'ecu', 'turbo', 'intercooler', 'nitrous', 'ignition', 'sparkPlugs', 'catalytic', 'muffler', 'exhaustPipe', 'airFilter', 'motor', 'inverter']);

/** The slots on this car that take a part of `kind`. */
export function slotsOfKind(build, kind) { return Object.keys(build.parts).filter((s) => SLOT[s].kind === kind); }

/** The cheapest part of `kind` that fits this car and passes `ok(stats, part)`. */
function cheapest(build, kind, ok = () => true) {
    let best = null;
    for (const p of PARTS) if (p.kind === kind && fits(p, build.platform).ok && ok(p.stats, p) && (!best || p.price < best.price)) best = p;
    return best;
}

/** How deep a slot is: the layers of parts over it (what has to come off first, and what's over those). */
function depth(slot, seen = new Set()) {
    if (seen.has(slot)) return 0;
    seen.add(slot);
    let d = 0;
    for (const o of SLOT[slot].over) d = Math.max(d, 1 + depth(o, seen));
    return d;
}

/** Labour ($) for one slot: getting at it, the bolts, a shop-only job's own time. */
export function labourFor(build, slot, partId) {
    const s = SLOT[slot], p = PART[partId];
    let h = 0.25 + boltsFor(slot, build.platform, p) * 0.05 + depth(slot) * 0.35;
    if (s.kind === 'paint') h = 6;
    else if (s.kind === 'cage') h = p.stats.kg > 30 ? 9 : 4;
    else if (s.kind === 'panels') h = 3;
    else if (['liftFans', 'flightCore', 'flightComp', 'wings', 'thrusters', 'glideKit', 'rockets'].includes(s.kind)) h += 2;
    else if (['spaceDrive', 'lifeSupport', 'heatShield'].includes(s.kind)) h += 6;
    return Math.round(h * SHOP.RATE);
}

/** The boost a turbo is run at (the planned one: near what it's made for; a factory turbo: what it was set to). */
function boostOf(b) {
    const t = b.partOf('turbo');
    if (!t) return 0;
    return b._newTurbo ? t.stats.boostMax * 0.9 : Math.min(t.stats.boostMax, b.adjust.boost);
}

/** What the planned build still needs: [{ slot, id, why }] (one per slot; empty when it's all there). */
function needs(b, changedEngine) {
    const out = [], P = b.platform, ev = P.family === 'ev', st = (s) => (b.partOf(s) ? b.partOf(s).stats : {});
    const want = (slot, part, why) => { if (part && b.parts[slot] !== undefined && (!b.parts[slot] || b.parts[slot].id !== part.id)) out.push({ slot, id: part.id, why }); };
    // the essentials: missing or broken
    const stock = stockParts(P);
    for (const [slot, inst] of Object.entries(b.parts)) {
        const s = SLOT[slot];
        if (!s.essential || (inst && inst.cond > 0)) continue;
        const part = PART[stock[slot]] && fits(PART[stock[slot]], P).ok ? PART[stock[slot]] : cheapest(b, s.kind);
        want(slot, part, inst ? `the ${s.name.toLowerCase()} is broken` : `the car needs a ${s.name.toLowerCase().replace(/ \(.*\)/, '')}`);
    }
    // flying: all three modules
    const fly = ['liftFans', 'flightCore', 'flightComp'];
    if (fly.some((s) => b.parts[s])) for (const s of fly) if (!b.parts[s] || b.parts[s].cond <= 0) want(s, cheapest(b, SLOT[s].kind), 'it can\'t fly without one');
    if (b.parts.glideKit && !b.parts.wings) want('wings', cheapest(b, 'wings'), 'control surfaces need wings to bank and glide');
    if (b.parts.spaceDrive) {
        if (!b.parts.lifeSupport) want('lifeSupport', cheapest(b, 'lifeSupport'), 'there\'s no air up there');
        if (!b.parts.heatShield) want('heatShield', cheapest(b, 'heatShield'), 'coming back from orbit at 7.8 km/s burns up anything without one');
        for (const s of fly) if (!b.parts[s]) want(s, cheapest(b, SLOT[s].kind), 'it lifts off on its fans');
    }
    if (b.parts.glideKit) for (const s of fly) if (!b.parts[s]) want(s, cheapest(b, SLOT[s].kind), 'it can\'t fly without one');
    if (ev) {
        const mp = st('motor').power || 1;
        if ((st('inverter').amps || 1) < mp * 0.8) want('inverter', cheapest(b, 'inverter', (x) => x.amps >= mp * 0.8), 'the motor draws more current than the inverter gives');
        return out;
    }
    if (!changedEngine) return out;
    // boost
    const B = boostOf(b), nos = b.parts.nitrous ? st('nitrous') : null, shot = nos ? nos.shot : 0;
    const pistonsNeed = Math.max(B, shot * 2);
    if ((st('pistons').boostMax || 0.8) < pistonsNeed) want('pistons', cheapest(b, 'pistons', (x) => x.boostMax >= pistonsNeed), B >= shot * 2 ? `stock pistons won't hold ${B.toFixed(1)} bar` : `stock pistons won't take a ${Math.round(shot * 285)}-shot`);
    if ((st('headGasket').boostMax || 1) < B) want('headGasket', cheapest(b, 'headGasket', (x) => x.boostMax >= B), `the head gasket has to hold ${B.toFixed(1)} bar`);
    if (P.fuel === 'efi' && !st('ecu').tunable && (B > (b.stockTurbo ? 0.7 : 0.05) || (nos && !nos.wet))) want('ecu', cheapest(b, 'ecu', (x) => x.tunable), nos && !nos.wet && B < 0.05 ? 'a dry nitrous kit needs the ECU to add fuel' : 'a stock ECU can\'t fuel the boost');
    if (b.parts.turbo && st('turbo').spool > 0 && B > 0.45 && !b.parts.intercooler) want('intercooler', cheapest(b, 'intercooler'), 'a turbo needs an intercooler to keep the charge cool');
    // fuel: what the engine breathes, full throttle
    const d = b._derive();
    const demand = d.pm * (1 + B * 0.9) * (nos && !nos.wet ? 1 + shot : 1) * 1.05;
    const fd = b.partOf('fuelDelivery'), fp = b.partOf('fuelPump');
    if (fd && fd.stats.flow < demand) want('fuelDelivery', cheapest(b, 'fuelDelivery', (x) => x.flow >= demand), P.fuel === 'carb' ? 'a bigger carburettor for the air it\'s getting' : 'bigger injectors for the air it\'s getting');
    if (fp && fp.stats.flow < demand) want('fuelPump', cheapest(b, 'fuelPump', (x) => x.flow >= demand), 'a fuel pump that keeps up');
    // torque
    const power = d.pm * (1 + B * 0.62) / (b.stockTurbo ? 1 + 0.5 * 0.62 : 1) * (1 + shot);
    const torque = P.torque * power * 1.05;
    if (b.parts.clutch && st('clutch').cap < torque) want('clutch', cheapest(b, 'clutch', (x) => x.cap >= torque), `the clutch has to hold ${Math.round(torque)} Nm`);
    if (b.parts.gearbox && st('gearbox').cap < torque) want('gearbox', cheapest(b, 'gearbox', (x) => x.cap >= torque), `the gearbox has to take ${Math.round(torque)} Nm`);
    // heat
    if (power > 1.55 && (st('radiator').cool || 1) < 1.5) want('radiator', cheapest(b, 'radiator', (x) => x.cool >= 1.5), 'a bigger radiator for the extra heat');
    return out;
}

/**
 * The work order for what you asked for (part ids). o: { worn: true to also replace worn-out parts }.
 * Asked-for parts that don't fit (or the car has nowhere for) come back in `notes`.
 */
export function planWork(build, wanted, o = {}) {
    const plan = { items: [], notes: [], tune: false, parts: 0, labour: 0, total: 0 };
    const sim = CarBuild.from(JSON.parse(JSON.stringify(build.toJSON())));
    let engine = false;
    const add = (slot, id, why, asked) => {
        const ex = plan.items.find((x) => x.slot === slot);
        if (ex) { if (ex.asked && !asked) return; plan.items.splice(plan.items.indexOf(ex), 1); }
        const it = { slot, id, why, asked: !!asked, price: PART[id].price, labour: labourFor(build, slot, id) };
        plan.items.push(it);
        sim.shopFit(slot, id);
        if (ENGINE_KINDS.has(SLOT[slot].kind)) engine = true;
        if (SLOT[slot].kind === 'turbo') { sim.adjust.boost = PART[id].stats.boostMax * 0.9; sim._newTurbo = true; }
    };
    for (const id of wanted) {
        const p = PART[id];
        if (!p) continue;
        const f = fits(p, build.platform);
        if (!f.ok) { plan.notes.push(`${p.name}: doesn't fit (${f.why})`); continue; }
        const slots = slotsOfKind(build, p.kind);
        if (!slots.length) { plan.notes.push(`${p.name}: this car has nowhere for it`); continue; }
        for (const s of slots) add(s, id, 'you asked for it', true);
    }
    if (o.worn) {
        for (const [slot, inst] of Object.entries(build.parts)) {
            if (!inst || inst.cond >= SHOP.WORN || plan.items.some((x) => x.slot === slot)) continue;
            add(slot, inst.id, inst.cond <= 0 ? 'broken' : `worn out (${Math.round(inst.cond * 100)}%)`, false);
        }
    }
    for (let pass = 0; pass < 6; pass++) {
        const n = needs(sim, engine);
        if (!n.length) break;
        for (const x of n) add(x.slot, x.id, x.why, false);
    }
    plan.tune = engine && build.platform.family !== 'ev';
    plan.parts = plan.items.reduce((s, x) => s + x.price, 0);
    plan.labour = plan.items.reduce((s, x) => s + x.labour, 0);
    plan.total = plan.parts + plan.labour;
    return plan;
}

/** Does the work. Returns the parts that came off ([{ id, cond }]) and what the tune set. */
export function applyPlan(build, plan) {
    const off = [];
    for (const it of plan.items) {
        const old = build.shopFit(it.slot, it.id);
        if (old && old.id !== it.id) off.push({ id: old.id, cond: old.cond });
        if (SLOT[it.slot].kind === 'nitrous') build.fluids.nos = 1;
        if (SLOT[it.slot].kind === 'flightCore') build.fluids.flight = 1;
        if (SLOT[it.slot].kind === 'rockets') build.fluids.rocket = 1;
        if (SLOT[it.slot].kind === 'spaceDrive') build.fluids.drive = 1;
    }
    // a seized or gasket-blown engine with new internals runs again
    if (plan.items.some((x) => x.slot === 'pistons')) build.state.seized = false;
    if (plan.items.some((x) => x.slot === 'headGasket')) build.state.gasketBlown = false;
    build.state.dead = '';
    const tuned = plan.tune ? build.tune() : null;
    return { off, tuned };
}

/** The service menu: [{ key, name, price, why }]. */
export function serviceItems(build) {
    const F = build.fluids, P = build.platform, out = [], ev = P.family === 'ev', S = SHOP.FLUIDS;
    const worn = Object.entries(build.parts).filter(([, i]) => i && i.cond < SHOP.WORN);
    if (worn.length) out.push({ key: 'worn', name: `Replace worn and broken parts (${worn.length})`, price: 0, why: worn.map(([s]) => SLOT[s].name).slice(0, 6).join(', ') + (worn.length > 6 ? '...' : '') });
    if (!ev && (F.oil < 0.95 || F.oilQ < 0.8)) out.push({ key: 'oil', name: 'Oil change', price: S.oil, why: `level ${Math.round(F.oil * 100)}%, ${F.oilQ > 0.7 ? 'clean' : F.oilQ > 0.35 ? 'dirty' : 'sludge'}` });
    if (F.coolant < 0.95) out.push({ key: 'coolant', name: 'Coolant top-up', price: S.coolant, why: `${Math.round(F.coolant * 100)}%` });
    if (F.brakeFluid < 0.95) out.push({ key: 'brakeFluid', name: 'Brake fluid', price: S.brakeFluid, why: `${Math.round(F.brakeFluid * 100)}%` });
    if (!ev && F.fuel < P.tank - 1) out.push({ key: 'fuel', name: 'Fill the tank', price: Math.round((P.tank - F.fuel) * S.fuel), why: `${F.fuel.toFixed(0)} / ${P.tank} L` });
    if (build.parts.nitrous && F.nos < 0.99) out.push({ key: 'nos', name: 'Refill the nitrous', price: S.nos * (PART[build.parts.nitrous.id].stats.bottle || 1), why: `${Math.round(F.nos * 100)}%` });
    if (build.parts.spaceDrive && F.drive < 0.99) out.push({ key: 'drive', name: 'Refuel the orbital drive', price: Math.round(2500 + 8000 * (1 - F.drive)), why: `${Math.round(F.drive * 100)}%` });
    if (build.parts.heatShield && build.parts.heatShield.cond < 0.9) out.push({ key: 'shield', name: 'Reline the heat shield', price: 4000, why: `${Math.round(build.parts.heatShield.cond * 100)}%` });
    if (build.parts.rockets && F.rocket < 0.99) out.push({ key: 'rocket', name: 'Refuel the rocket boosters', price: 150, why: `${Math.round(F.rocket * 100)}%` });
    if (build.parts.flightCore && F.flight < 0.99) out.push({ key: 'flight', name: 'Recharge the flight core', price: S.flight, why: `${Math.round(F.flight * 100)}%` });
    if (ev && F.pack < 0.99) out.push({ key: 'pack', name: 'Fast charge', price: 40, why: `${Math.round(F.pack * 100)}%` });
    if (!ev) out.push({ key: 'tune', name: 'Dyno tune', price: SHOP.TUNE, why: 'mixture, timing and boost set safe for what\'s on it' });
    return out;
}

/** Does a service item (not 'worn': that one's a planWork with { worn: true }). */
export function doService(build, key) {
    const F = build.fluids;
    if (key === 'oil') { F.oil = 1; F.oilQ = 1; }
    else if (key === 'coolant') F.coolant = 1;
    else if (key === 'brakeFluid') F.brakeFluid = 1;
    else if (key === 'fuel') F.fuel = build.platform.tank;
    else if (key === 'nos') F.nos = 1;
    else if (key === 'flight') F.flight = 1;
    else if (key === 'rocket') F.rocket = 1;
    else if (key === 'drive') F.drive = 1;
    else if (key === 'shield' && build.parts.heatShield) build.parts.heatShield.cond = 1;
    else if (key === 'pack') F.pack = 1;
    else if (key === 'tune') return build.tune();
    if (key === 'oil' || key === 'coolant') F.charge = Math.max(F.charge, 0.6);
    build._changed();
    return null;
}
