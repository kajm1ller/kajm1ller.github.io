/**
 * js/game/carSim.js
 *
 * A car's insides and what they do while it's driven, in the manner of a garage sim: every part in its slot has a
 * condition and the bolts holding it, the fluids have levels, and the things you can set (mixture, spark timing,
 * boost, rev limiter, final drive, brake bias, tyre pressures, camber, toe, damping) change how it goes and how it
 * breaks. No three.js: unit tested (test/unit/carSim.test.js).
 *
 *   CarBuild           one car: `parts` (slot -> { id, cond 0..1, bolts tightened }), `fluids`, `adjust`, `state`
 *     working on it:   canRemove / loosen / remove, canInstall / install / tighten, adjustments(slot) / adjust,
 *                      fill(fluid, amount), gauges()
 *     running it:      tryStart() (crank, catch, why not), step(dt, io) -> `out` (what vehicle.js applies: acceleration,
 *                      top speed, brakes, grip, brake balance, steering pull, misfire; `dead` when the engine stops by
 *                      itself, `noDrive` when nothing reaches the wheels), events (what just broke, for the toasts)
 *
 * The engine (petrol): the power is the parts' product, times boost (spooling with revs), times what the mixture and
 * the spark timing make of it. The knock limit falls with boost (less with an intercooler), a lean mixture and heat,
 * and rises with forged pistons and cold plugs: timing past it knocks, and knock eats pistons and the head gasket.
 * A stock ECU can't follow a turbo (it runs lean) and retards the spark a little when it hears knock; a tunable one
 * does what it's told. A carburettor's mixture is its screw, a distributor's timing is where it's turned to. Not
 * enough injector or pump flow for the air going in runs lean too. Heat: the coolant warms with load and is cooled
 * through the thermostat, radiator, pump (on the fan belt) and airflow; too hot and the head gasket goes (coolant
 * lost, white smoke), far too hot and it seizes. Oil: level and quality; a missing or loose filter drains it, too
 * little wipes the bearings and then seizes it. The timing belt wears out and snaps (bent valves). Over the rev limit
 * (only possible with a tunable ECU's limiter raised) the valves float. Clutch and gearbox wear when asked for more
 * torque than they hold. Brakes: pads, discs, fluid, fade and balance. Tyres: tread, pressure, camber and toe.
 * Loose bolts: leaks, rattles, a wheel that wobbles and comes off.
 */

import { PART, SLOT, slotsFor, boltsFor, stockParts, platformOf, fits, FAMILY_INFO } from './carParts.js';

export const SIM = Object.freeze({
    AMBIENT: 20,
    THERMAL: 1 / 6,            // the engine's thermal mass (how fast temperatures move)
    COOL_K: 0.2,
    KM_TIMING: 320,            // km a timing belt lasts (x the part's life)
    KM_PLUGS: 220,
    KM_OIL: 160,
    KM_TYRES: 260,
    KM_SHOCKS: 700,
    KM_BELT: 500,
    WHEEL_OFF_M: 400,          // metres a wheel with loose nuts lasts (all of them loose: sooner)
    CRANK_COST: 0.05,          // of a battery's charge per start
    NO_CRANK: 0.12             // below this the starter just clicks
});

const CORNERS = ['FL', 'FR', 'RL', 'RR'];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function mulberry(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The settings a car can have and their ranges: [key, label, min, max, step, unit, default, slot it's set at]. */
export const ADJUSTMENTS = [
    ['afr', 'Air / fuel mixture', 10, 17, 0.1, ':1', 12.8, 'fuelDelivery'],
    ['timing', 'Spark timing', -5, 36, 0.5, '° BTDC', 12, 'ignition'],
    ['boost', 'Boost', 0.2, 2.2, 0.05, ' bar', 0.5, 'turbo'],
    ['limiter', 'Rev limiter', 3000, 11000, 100, ' rpm', 7000, 'ecu'],
    ['final', 'Final drive', 2.8, 4.9, 0.05, ':1', 3.7, 'differential'],
    ['brakeBias', 'Brake bias (front)', 0.45, 0.8, 0.01, '', 0.65, 'brakeMaster'],
    ['camberF', 'Camber (front)', -4, 1.5, 0.1, '°', -0.5, 'shocksF'],
    ['camberR', 'Camber (rear)', -4, 1.5, 0.1, '°', -0.5, 'shocksR'],
    ['toe', 'Toe (front)', -1, 1, 0.05, '°', 0, 'shocksF'],
    ['dampF', 'Damping (front)', 1, 10, 1, '', 6, 'shocksF'],
    ['dampR', 'Damping (rear)', 1, 10, 1, '', 6, 'shocksR'],
    ['wing', 'Wing angle', 0, 14, 1, '°', 6, 'spoiler'],
    ...CORNERS.map((c) => ['psi' + c, `Tyre pressure (${c})`, 10, 50, 1, ' psi', 32, 'tyre' + c])
];
export const ADJUST = Object.fromEntries(ADJUSTMENTS.map((a) => [a[0], { key: a[0], label: a[1], min: a[2], max: a[3], step: a[4], unit: a[5], def: a[6], slot: a[7] }]));

export class CarBuild {
    /**
     * @param {string} modelId carModels id
     * @param {object} o { wear: 0..1 how used the parts are, seed }
     */
    constructor(modelId, o = {}) {
        this.model = modelId;
        this.platform = platformOf(modelId);
        if (!this.platform) throw new Error('no such car model: ' + modelId);
        const P = this.platform, rand = mulberry(o.seed || 1), wear = o.wear || 0;
        this.parts = {};
        const stock = stockParts(P);
        this.stockTurbo = !!stock.turbo;          // (a factory turbo's boost is in the stock ECU's map)
        for (const s of slotsFor(P)) {
            const id = stock[s.id];
            this.parts[s.id] = id ? this._inst(id, s.id, wear ? clamp(1 - wear * (0.3 + rand() * 0.9), 0.08, 1) : 1, true) : null;
        }
        const fi = FAMILY_INFO[P.family];
        this.fluids = {
            oil: P.family === 'ev' ? 0 : clamp(1 - wear * rand() * 0.6, 0.2, 1), oilQ: clamp(1 - wear * (0.4 + rand() * 0.6), 0.05, 1),
            coolant: clamp(1 - wear * rand() * 0.5, 0.3, 1), brakeFluid: clamp(1 - wear * rand() * 0.4, 0.4, 1),
            fuel: P.family === 'ev' ? 0 : fi.tank * (wear ? 0.15 + rand() * 0.4 : 0.8), charge: clamp(1 - wear * rand() * 0.7, 0.2, 1),
            pack: P.family === 'ev' ? 0.8 : 0,
            nos: 0,          // the nitrous bottle(s), 0..1
            flight: 1,       // the flight core's charge, 0..1
            rocket: 1,       // the rocket boosters' fuel, 0..1
            drive: 1         // the orbital drive's propellant, 0..1 of its delta-v
        };
        this.adjust = {};
        for (const a of ADJUSTMENTS) this.adjust[a[0]] = a[6];
        this.adjust.limiter = P.redline;
        this.adjust.timing = P.fuel === 'carb' ? 10 : 12;
        this.adjust.afr = P.fuel === 'carb' ? 13.2 : 12.8;
        this.adjust.brakeBias = 0.65;
        this.state = { coolantT: SIM.AMBIENT, brakeT: SIM.AMBIENT, odo: 0, wobble: { FL: 0, FR: 0, RL: 0, RR: 0 }, boost: 0, dead: '', running: false, gearPop: 0, t: 0 };
        this.out = { accel: 1, top: 1, brake: 1, grip: 1, brakeFront: 0.65, pull: 0, misfire: 0, idleRough: 0, knock: 0, smoke: '', loud: 0,
            redline: P.redline, dead: '', noDrive: false, rims: [], lamps: { oil: false, temp: false, battery: false, brake: false, check: false }, afr: 14.7, timing: 12, boost: 0, power: 1 };
        this.events = [];
        this.version = 0;          // bumps on every change to the parts (garage.js redraws)
        this._d = null;
    }

    _inst(id, slot, cond = 1, bolted = true) {
        return { id, cond, bolts: bolted ? boltsFor(slot, this.platform, PART[id]) : 0 };
    }

    // ---------------------------------------------------------------- working on it ----
    /** The part in a slot (its instance), or null. */
    at(slot) { return this.parts[slot] || null; }
    partOf(slot) { const i = this.parts[slot]; return i ? PART[i.id] : null; }
    boltsNeeded(slot) { const i = this.parts[slot]; return boltsFor(slot, this.platform, i ? PART[i.id] : null); }
    bolted(slot) { const i = this.parts[slot]; return !!i && i.bolts >= this.boltsNeeded(slot); }
    /** Installed, in one piece and done up. */
    ok(slot) { const i = this.parts[slot]; return !!i && i.cond > 0 && this.bolted(slot); }

    /** The slots covering this one that still have something in them. */
    blockers(slot) {
        const s = SLOT[slot];
        return (s ? s.over : []).filter((o) => this.parts[o] !== undefined && this.parts[o]);
    }
    canRemove(slot, o = {}) {
        if (!this.parts[slot]) return { ok: false, why: 'nothing there' };
        if (SLOT[slot].shop && !o.shop) return { ok: false, why: 'that\'s a job for the auto shop' };
        const b = this.blockers(slot);
        if (b.length) return { ok: false, why: 'take off the ' + b.map((x) => SLOT[x].name.toLowerCase()).join(', ') + ' first' };
        return { ok: true, why: '' };
    }
    /** Undoes one bolt; returns how many are left in. */
    loosen(slot) {
        const i = this.parts[slot];
        if (!i || !this.canRemove(slot).ok) return -1;
        if (i.bolts > 0) { i.bolts--; this._changed(); }
        return i.bolts;
    }
    /** Takes the part out (every bolt has to be out); returns its instance. */
    remove(slot) {
        const i = this.parts[slot];
        if (!i || !this.canRemove(slot).ok || i.bolts > 0) return null;
        this.parts[slot] = null;
        this._changed();
        return i;
    }
    canInstall(slot, inst, o = {}) {
        if (this.parts[slot] === undefined) return { ok: false, why: 'this car has no ' + (SLOT[slot] ? SLOT[slot].name.toLowerCase() : slot) };
        if (SLOT[slot].shop && !o.shop) return { ok: false, why: 'only the auto shop can fit that' };
        if (this.parts[slot]) return { ok: false, why: 'there\'s already one on' };
        const p = PART[inst && inst.id];
        if (!p) return { ok: false, why: 'unknown part' };
        if (p.kind !== SLOT[slot].kind) return { ok: false, why: 'that\'s a ' + p.name.toLowerCase() };
        const f = fits(p, this.platform);
        if (!f.ok) return { ok: false, why: 'doesn\'t fit: ' + f.why };
        const b = this.blockers(slot);
        if (b.length) return { ok: false, why: 'take off the ' + b.map((x) => SLOT[x].name.toLowerCase()).join(', ') + ' first' };
        if (SLOT[slot].kind === 'tyre' && !this.parts['wheel' + slot.slice(4)]) return { ok: false, why: 'put the wheel on first' };
        return { ok: true, why: '' };
    }
    /** Puts a part in (loose: no bolts yet). */
    install(slot, inst) {
        if (!this.canInstall(slot, inst).ok) return false;
        this.parts[slot] = { id: inst.id, cond: inst.cond === undefined ? 1 : inst.cond, bolts: 0 };
        if (SLOT[slot].kind === 'tyre' || boltsFor(slot, this.platform, PART[inst.id]) === 0) this.parts[slot].bolts = this.boltsNeeded(slot);
        this._freshTyre(slot);
        this._changed();
        return true;
    }
    /**
     * The auto shop (autoShop.js): `partId` straight into `slot`, new and done up, whatever covers it taken off and put
     * back for you. Returns the part that was there (its instance), or null.
     */
    shopFit(slot, partId, cond = 1) {
        if (this.parts[slot] === undefined || !PART[partId] || PART[partId].kind !== SLOT[slot].kind) return null;
        const old = this.parts[slot];
        this.parts[slot] = this._inst(partId, slot, cond, true);
        if (SLOT[slot].kind === 'nitrous' && (!old || PART[old.id].stats.bottle !== PART[partId].stats.bottle)) this.fluids.nos = 1;
        if (SLOT[slot].kind === 'rockets') this.fluids.rocket = 1;
        if (SLOT[slot].kind === 'spaceDrive') this.fluids.drive = 1;
        this._freshTyre(slot);
        this._changed();
        return old;
    }
    /** The auto shop takes the part out of `slot` (nothing goes back in). Returns it. */
    shopRemove(slot) {
        const old = this.parts[slot];
        if (!old) return null;
        this.parts[slot] = null;
        this._changed();
        return old;
    }

    /**
     * A dyno tune (the auto shop): the boost to what the engine and the turbo take, the mixture rich enough under it,
     * the spark a couple of degrees short of knocking at full load (with the nitrous on, if it has any). Only what can
     * be set on this car changes (a stock ECU sets its own). Returns what it set.
     */
    tune() {
        const d = this._derive(), P = this.platform, set = {};
        if (d.ev) return set;
        const tb = d.turbo && this.partOf('turbo');
        let B = 0;
        if (tb) {
            B = Math.min(d.boostMax, d.boostTol * 0.92, this.stockTurbo && !d.tunable && !d.carb ? 0.65 : 9);
            this.adjust.boost = set.boost = +(Math.round(Math.max(0.2, B) / 0.05) * 0.05).toFixed(2);
            B = this.adjust.boost;
        }
        const nos = d.nos ? d.nosShot : 0;
        if (d.tunable) this.adjust.afr = set.afr = B > 0.1 || nos ? 11.8 : 12.8;
        else if (d.carb) this.adjust.afr = set.afr = +clamp(12.4 - B * 2 - nos * 1.5, 10.6, 13.2).toFixed(1);
        if (d.tunable || d.dist) {
            const afr = this._targetAfr(d, 1, B) + (nos && !d.nosWet ? nos * (d.tunable ? 0.6 : 4.5) : 0);
            const limit = 16 + d.knockBonus - B * 7 * d.icK - Math.max(0, afr - 12.8) * 3 - nos * 9;
            this.adjust.timing = set.timing = clamp(Math.round((limit - 2) * 2) / 2, 4, 24);
        }
        if (d.tunable) this.adjust.limiter = set.limiter = P.redline;
        this._d = null;
        return set;
    }

    // ---------------------------------------------------------------- flying ----
    /** What's missing for it to fly ('' when it can). */
    flightWhy() {
        const miss = ['liftFans', 'flightCore', 'flightComp'].filter((s) => !this.ok(s));
        if (miss.length === 3) return 'no flight modules';
        return miss.length ? 'needs ' + miss.map((s) => SLOT[s].name.toLowerCase()).join(' and ') : '';
    }
    /** How it flies with its modules (flyingCar.js FLIGHT's numbers), or null if it can't. */
    flightSpec() {
        if (this._fs && this._fs.v === this.version) return this._fs.spec;
        let spec = null;
        if (!this.flightWhy()) {
            const st = (s) => this.partOf(s).stats;
            const fans = st('liftFans'), comp = st('flightComp');
            const wing = this.ok('wings') ? st('wings').wing : 1, thrust = this.ok('thrusters') ? st('thrusters').thrust : 0;
            spec = { MAX: Math.round(comp.max * wing + thrust), REV: 16, THRUST: 1.3 * (1 + thrust / 40), COAST: 0.5, SIDE: 1.1 + 0.3 * (wing - 1),
                YAW: comp.yaw, CLIMB: fans.climb, MIN_AGL: 0.9, CEILING: comp.ceiling, FOLD: 1.4, wings: this.ok('wings'), thrusters: this.ok('thrusters'),
                // control surfaces (with wings): banks and glides like a plane once it's going fast enough (flyingCar.js)
                glide: this.ok('glideKit') && this.ok('wings') ? { bank: st('glideKit').bank, lift: st('glideKit').glide * wing } : null };
        }
        this._fs = { v: this.version, spec };
        return spec;
    }
    /**
     * Rocket boosters (held: the boost key): the push they give this step in m/s of extra speed (0 when they're not
     * fitted, not lit or out of fuel), burning their fuel.
     */
    rocket(dt, lit) {
        const F = this.fluids, p = this.partOf('rockets');
        if (!lit || !p || !this.ok('rockets') || F.rocket <= 0) { this.rocketOn = false; return 0; }
        F.rocket = Math.max(0, F.rocket - dt / p.stats.burn);
        if (F.rocket <= 0) this._event('The rocket boosters are burnt out: refill them at the auto shop', 'info', 'rockets');
        this.rocketOn = true;
        return p.stats.push;
    }
    /**
     * The orbital drive (spaceWorld.js, and lifting off from the city): at `throttle` 0..1 for dt seconds, the
     * acceleration it gives (m/s², along the nose), burning propellant. 0 if it's not there, broken or dry.
     */
    driveBurn(dt, throttle) {
        const p = this.partOf('spaceDrive'), F = this.fluids;
        if (!p || !this.ok('spaceDrive') || F.drive <= 0 || throttle <= 0) { this.driveOn = false; return 0; }
        const a = p.stats.accel * Math.min(1, throttle);
        F.drive = Math.max(0, F.drive - a * dt / p.stats.dv);
        if (F.drive <= 0) this._event('The orbital drive is out of propellant', 'info', 'spaceDrive');
        this.driveOn = true;
        return a;
    }
    /** The delta-v left in the drive (m/s). */
    deltaV() { const p = this.partOf('spaceDrive'); return p && this.ok('spaceDrive') ? p.stats.dv * this.fluids.drive : 0; }
    /** Why it can't go to space ('' if it can). */
    spaceWhy() {
        if (!this.parts.spaceDrive) return 'no orbital drive';
        if (!this.ok('spaceDrive')) return 'the orbital drive isn\'t working';
        if (!this.ok('lifeSupport')) return 'no life support: you\'d black out up there';
        if (this.fluids.drive <= 0) return 'the orbital drive is out of propellant';
        return '';
    }

    /** A step in the air: drains the flight core (load 0..1, how hard it's working). False once it's flat. */
    flyStep(dt, load = 0.5) {
        const c = this.partOf('flightCore'), F = this.fluids;
        if (!c) return false;
        if (c.stats.cap > 0) F.flight = Math.max(0, F.flight - dt * (0.45 + 0.55 * clamp(load, 0, 1)) / (c.stats.cap * 60));
        if (F.flight <= 0 && !this._flatSaid) { this._flatSaid = true; this._event('The flight core is flat: coming down', 'info', 'flightCore'); }
        if (F.flight > 0.05) this._flatSaid = false;
        return F.flight > 0;
    }

    /** Does up one bolt; returns how many are in. */
    tighten(slot) {
        const i = this.parts[slot];
        if (!i) return -1;
        if (i.bolts < this.boltsNeeded(slot)) { i.bolts++; this._changed(); }
        return i.bolts;
    }

    /** The settings that can be changed at a slot (what you'd turn there), with their values. */
    adjustments(slot) {
        const p = this.partOf(slot), out = [];
        const tun = this.partOf('ecu') && this.partOf('ecu').stats.tunable;
        for (const a of ADJUSTMENTS) {
            const k = a[0];
            if (!p) continue;
            if (k === 'afr' && !((slot === 'fuelDelivery' && p.stats.carb) || (slot === 'ecu' && tun))) continue;
            if (k === 'timing' && !((slot === 'ignition' && p.stats.dist) || (slot === 'ecu' && tun))) continue;
            if (k === 'boost' && !((slot === 'turbo') || (slot === 'ecu' && tun && this.parts.turbo))) continue;
            if (k === 'limiter' && !(slot === 'ecu' && tun)) continue;
            if (k === 'final' && !(slot === 'differential' && p.stats.adjustable)) continue;
            if (k === 'brakeBias' && slot !== 'brakeMaster') continue;
            if ((k === 'camberF' || k === 'toe') && slot !== 'shocksF') continue;
            if (k === 'camberR' && slot !== 'shocksR') continue;
            if ((k === 'dampF' && !(slot === 'shocksF' && p.stats.adjustable)) || (k === 'dampR' && !(slot === 'shocksR' && p.stats.adjustable))) continue;
            if (k.startsWith('psi') && slot !== 'tyre' + k.slice(3)) continue;
            if (k === 'wing' && !(slot === 'spoiler' && p.stats.adjustable)) continue;
            out.push(Object.assign({ value: this.adjust[k] }, ADJUST[k]));
        }
        return out;
    }
    /** Turns a setting by `steps` of its step; returns the new value. */
    adjustBy(key, steps) {
        const a = ADJUST[key];
        if (!a) return null;
        let v = this.adjust[key] + steps * a.step;
        if (key === 'boost') v = Math.min(v, this.partOf('turbo') ? this.partOf('turbo').stats.boostMax * 1.5 : 0.2);
        this.adjust[key] = +clamp(v, a.min, a.max).toFixed(3);
        this._d = null;
        return this.adjust[key];
    }

    /** Pours in fluid ('oil' / 'coolant' / 'brakeFluid' fractions of full, 'fuel' litres, 'pack' fraction); returns how much went in. */
    fill(fluid, amount) {
        const F = this.fluids;
        if (fluid === 'fuel') { const room = this.platform.tank - F.fuel; const k = clamp(amount, 0, room); F.fuel += k; return k; }
        if (!(fluid in F)) return 0;
        const room = 1 - F[fluid], k = clamp(amount, 0, room);
        F[fluid] += k;
        if (fluid === 'oil' && k > 0) F.oilQ = (F.oilQ * (F.oil - k) + k) / F.oil;   // (fresh oil mixes in)
        return k;
    }
    /** Drains the oil (the sump plug): for a change. */
    drainOil() { this.fluids.oil = 0; }

    // ---------------------------------------------------------------- bullets (carHits.js) ----
    /** A round through a part: takes `amount` of its life (tells once if it gives out). */
    shot(slot, amount) { this._wear(slot, amount, 'shot'); this._changed(); }
    /** A hole leaking `fluid` ('coolant' / 'oil' / 'brakeFluid' fraction a second, 'fuel' litres a second); holes add up. */
    leak(fluid, rate) {
        const L = this.state.leaks || (this.state.leaks = {});
        L[fluid] = Math.min(fluid === 'fuel' ? 2 : 0.2, (L[fluid] || 0) + rate);
    }
    /** A tyre shot: it goes down at `rate` (1: flat in about 4 s). */
    puncture(corner, rate = 1) {
        if (!this.parts['tyre' + corner]) return;
        const P = this.state.punct || (this.state.punct = {});
        P[corner] = Math.min(3, (P[corner] || 0) + rate);
    }
    /**
     * A car nobody is driving (shot traffic, a parked car): its holes keep leaking and its shot tyres keep going down.
     * Returns the corners that are flat, as `out.rims` entries (vehicle.js _rimSag).
     */
    settle(dt) {
        const S = this.state, F = this.fluids, flats = [];
        if (S.leaks) for (const f in S.leaks) if (S.leaks[f] > 0 && F[f] !== undefined) F[f] = Math.max(0, F[f] - S.leaks[f] * dt);
        if (S.punct) for (const c of CORNERS) {
            if (!(S.punct[c] > 0) || !this.parts['tyre' + c]) continue;
            const k = 'psi' + c;
            this.adjust[k] = Math.max(0, this.adjust[k] - S.punct[c] * 8 * dt);
            if (this.adjust[k] < 6) flats.push({ c, hub: false, flat: true });
        }
        return flats;
    }
    /** Why it can't go on (an essential part of the engine or drive destroyed, out of oil or fuel), or ''. */
    disabled() {
        for (const s of slotsFor(this.platform)) {
            if (s.essential !== 'run' && s.essential !== 'drive') continue;
            const i = this.parts[s.id];
            if (i && i.cond <= 0 && !s.id.startsWith('tyre') && !s.id.startsWith('wheel')) return `the ${s.name.toLowerCase()} is shot`;
        }
        if (this.platform.family !== 'ev' && this.fluids.fuel <= 0.05) return 'out of fuel';
        if (this.platform.family !== 'ev' && this.fluids.oil <= 0.02) return 'out of oil';
        if (this.state.coolantT > 140 && this.fluids.coolant <= 0.02) return 'overheated';
        return '';
    }
    /** A tyre put on: no hole in it, pumped up. */
    _freshTyre(slot) {
        if (SLOT[slot].kind !== 'tyre') return;
        const c = slot.slice(4);
        if (this.state.punct && this.state.punct[c]) { this.state.punct[c] = 0; this.adjust['psi' + c] = ADJUST['psi' + c].def; }
    }
    /** Every hole patched, every tyre back up (the auto shop, a repair). */
    patchHoles() {
        this.state.leaks = {};
        for (const c of CORNERS) if (this.state.punct && this.state.punct[c]) this.adjust['psi' + c] = ADJUST['psi' + c].def;
        this.state.punct = {};
    }

    /** What the dipsticks and gauges say. */
    gauges() {
        const F = this.fluids, S = this.state;
        return { oil: F.oil, oilQ: F.oilQ, coolant: F.coolant, coolantT: S.coolantT, brakeFluid: F.brakeFluid, fuel: F.fuel, tank: this.platform.tank,
            charge: F.charge, pack: F.pack, odo: S.odo, afr: this.out.afr, timing: this.out.timing, boost: S.boost, knock: this.out.knock,
            nos: this.parts.nitrous ? F.nos : null, flight: this.parts.flightCore ? F.flight : null, rocket: this.parts.rockets ? F.rocket : null, drive: this.parts.spaceDrive ? F.drive : null };
    }

    _changed() { this.version++; this._d = null; }

    // ---------------------------------------------------------------- derived numbers ----
    _derive() {
        const P = this.platform, ok = (s) => this.ok(s), st = (s) => (this.partOf(s) ? this.partOf(s).stats : {});
        const cond = (s) => (this.parts[s] ? this.parts[s].cond : 0);
        const ev = P.family === 'ev';
        let pm = 1;
        for (const s of ['head', 'camshaft', 'intake', 'header', 'airFilter', 'sparkPlugs', 'ignition', 'fuelDelivery', 'catalytic', 'muffler', 'exhaustPipe', 'flywheel', 'gearbox', 'driveshaft', 'pistons', 'motor']) {
            if (!this.parts[s]) continue;
            pm *= st(s).power || 1;
        }
        // worn engine internals breathe and seal worse
        if (!ev) pm *= 0.75 + 0.25 * Math.min(cond('pistons'), 1) * (0.6 + 0.4 * cond('head'));
        else pm *= (0.6 + 0.4 * cond('motor')) * Math.min(1, st('inverter').amps || 0);
        const d = {
            ev, pm,
            tunable: !!(this.partOf('ecu') && st('ecu').tunable),
            carb: !!st('fuelDelivery').carb,
            dist: !!st('ignition').dist,
            turbo: !!this.parts.turbo && ok('turbo'),
            boostMax: this.parts.turbo ? st('turbo').boostMax : 0,
            spool: this.parts.turbo ? st('turbo').spool : 0,
            intercooler: ok('intercooler'),
            icK: ok('intercooler') ? clamp(1 - 0.45 * (st('intercooler').cool || 1), 0.15, 1) : 1,   // (how much of the boost's knock it takes away)
            flow: Math.min(this.parts.fuelDelivery ? st('fuelDelivery').flow * (0.6 + 0.4 * cond('fuelDelivery')) : 0, this.parts.fuelPump ? st('fuelPump').flow * (0.5 + 0.5 * cond('fuelPump')) : 0),
            knockBonus: (st('pistons').knock || 0) + (st('sparkPlugs').knock || 0),
            boostTol: Math.min(st('pistons').boostMax || 0.8, st('headGasket').boostMax || 1),
            heatMax: st('headGasket').heatMax || 122,
            heatMul: (st('head').heat || 1) * (st('header').heat || 1) * (st('motor').heat || 1),
            idleRough: (st('camshaft').idleRough || 0) + (st('flywheel').idleRough || 0),
            lowEnd: (st('camshaft').lowEnd || 1) * (st('intake').lowEnd || 1),
            loud: (st('header').loud || 0) + (st('muffler').loud || 0) + (st('airFilter').loud || 0) + (this.parts.muffler ? 0 : 0.6) + (this.parts.exhaustPipe ? 0 : 0.3),
            clutchCap: this.parts.clutch ? st('clutch').cap : 0,
            gearCap: this.parts.gearbox ? st('gearbox').cap : 0,
            finalStock: 3.7,
            lsd: !!(this.partOf('differential') && st('differential').grip),
            tOpen: this.parts.thermostat ? st('thermostat').open : (ev ? 40 : 30),
            radCool: this.parts.radiator ? st('radiator').cool * (0.4 + 0.6 * cond('radiator')) : 0.05,
            pumpFlow: this.parts.waterPump ? st('waterPump').flow * (0.3 + 0.7 * cond('waterPump')) : 0.1,
            altOut: this.parts.alternator ? st('alternator').output * cond('alternator') : 0,
            battCap: this.parts.battery ? st('battery').capacity : 0,
            crank: this.parts.starter ? (st('starter').crank || 1) * cond('starter') : 0,
            plugLife: st('sparkPlugs').life || 1,
            filterLife: st('oilFilter').life || 1,
            beltLife: st('timing').life || 1
        };
        // grip: tyres per corner and the suspension
        let susp = 1;
        for (const a of ['F', 'R']) {
            const sh = this.parts['shocks' + a], sp = this.parts['springs' + a];
            const sstat = sh ? PART[sh.id].stats : {};
            let k = sh ? (sstat.grip || 1) * (0.82 + 0.18 * sh.cond) : 0.6;
            if (sstat.adjustable) { const dmp = this.adjust['damp' + a]; k *= 1 - 0.006 * (dmp - 6) * (dmp - 6); }
            k *= sp ? (PART[sp.id].stats.grip || 1) : 0.55;
            susp *= Math.sqrt(k);
        }
        if (this.parts.swaybar) susp *= st('swaybar').grip || 1;
        if (d.lsd) susp *= st('differential').grip;
        for (const s of ['seats', 'cage']) if (this.parts[s]) susp *= st(s).grip || 1;
        d.susp = susp;
        d.springsMissing = !this.parts.springsF || !this.parts.springsR;
        // weight (kg off or on), aero (downforce for grip at speed, drag off the top speed), nitrous, the brake master
        let kg = 0;
        for (const [s, i] of Object.entries(this.parts)) if (i && PART[i.id].stats.kg) kg += PART[i.id].stats.kg;
        d.kg = kg;
        d.weightK = 1300 / Math.max(600, 1300 + kg);
        const wing = this.partOf('spoiler') && st('spoiler').adjustable ? this.adjust.wing : 6;
        d.df = (this.parts.spoiler ? (st('spoiler').df || 0) * (0.4 + 0.1 * wing) * (0.5 + 0.5 * cond('spoiler')) : 0) + (this.parts.aero ? st('aero').df || 0 : 0);
        d.drag = (this.parts.spoiler ? (st('spoiler').drag || 0) * (0.5 + wing / 12) : 0) + (this.parts.aero ? st('aero').drag || 0 : 0);
        d.nos = !ev && !!this.parts.nitrous;
        d.nosShot = d.nos ? st('nitrous').shot : 0;
        d.nosWet = d.nos && !!st('nitrous').wet;
        d.nosBottle = d.nos ? st('nitrous').bottle || 1 : 1;
        d.brakeMul = st('brakeMaster').mul || 1;
        this._d = d;
        return d;
    }

    // ---------------------------------------------------------------- starting ----
    /** Turns the key: whether the starter cranks, whether it catches, and if not, roughly why. */
    tryStart() {
        const d = this._d || this._derive(), F = this.fluids;
        const r = { crank: false, caught: false, why: '' };
        if (!this.parts.battery || !this.bolted('battery')) { r.why = this.parts.battery ? 'the battery terminals are loose' : 'there\'s no battery'; return r; }
        if (F.charge < SIM.NO_CRANK) { r.why = 'click... click... (the battery\'s flat)'; return r; }
        if (d.ev) {
            r.crank = true;
            for (const s of ['motor', 'inverter', 'pack']) if (!this.ok(s)) { r.why = `the ${SLOT[s].name.toLowerCase()} isn't working`; return r; }
            if (F.pack <= 0.005) { r.why = 'the traction battery is empty'; return r; }
            r.caught = true; this.state.dead = ''; this.state.running = true; return r;
        }
        if (!this.ok('starter') || d.crank <= 0) { r.why = this.parts.starter ? 'the starter just clicks (bolts?)' : 'there\'s no starter motor'; return r; }
        F.charge = Math.max(0, F.charge - SIM.CRANK_COST / Math.max(0.5, d.battCap));
        r.crank = true;
        if (this.state.seized) { r.why = 'the engine won\'t turn over: it\'s seized'; r.crank = false; return r; }
        for (const s of ['pistons', 'headGasket', 'head', 'camshaft', 'timing', 'intake', 'fuelDelivery', 'ignition', 'fuelPump', 'ecu']) {
            if (this.parts[s] === undefined) continue;
            if (!this.parts[s]) { r.why = `it turns over but won't catch (no ${SLOT[s].name.toLowerCase()})`; return r; }
            if (this.parts[s].cond <= 0) { r.why = `it turns over but won't catch (the ${SLOT[s].name.toLowerCase()} is broken)`; return r; }
        }
        if (F.fuel <= 0.05) { r.why = 'it turns over but there\'s no fuel'; return r; }
        const plugs = this.parts.sparkPlugs;
        if (!plugs || plugs.bolts < Math.ceil(this.platform.cyl / 2) || plugs.cond < 0.05) { r.why = 'it turns over but won\'t fire (spark plugs)'; return r; }
        const t = this.adjust.timing;
        if ((d.dist || d.tunable) && (t < -3 || t > 30)) { r.why = t > 30 ? 'it kicks back against the starter (timing far too advanced)' : 'it coughs and won\'t run (timing far too retarded)'; return r; }
        const afr = this._targetAfr(d, 0.3, 0);
        if (afr < 9.5 || afr > 17.5) { r.why = afr < 9.5 ? 'it floods (far too rich)' : 'it catches and dies (far too lean)'; return r; }
        if (!this.bolted('intake')) { r.why = 'it sputters and stalls (air leak at the intake)'; return r; }
        r.caught = true;
        this.state.dead = '';
        this.state.running = true;
        return r;
    }
    stop() { this.state.running = false; }

    _targetAfr(d, throttle, boost) {
        let afr;
        if (d.carb) afr = this.adjust.afr + boost * 3.2;                       // a carb doesn't know about boost
        else if (d.tunable) afr = this.adjust.afr;
        else afr = (throttle > 0.55 ? 12.8 : 14.7) + Math.max(0, boost - (this.stockTurbo ? 0.65 : 0)) * 2.6;   // the stock map: off the end of it past the factory boost
        return afr;
    }

    // ---------------------------------------------------------------- running ----
    /**
     * One step of a running (or parked) car.
     * @param {number} dt s
     * @param {object} io { engineOn, rpm, throttle 0..1, brake 0..1, speed m/s, slip 0..1 (the tyres'), lights }
     */
    step(dt, io) {
        const d = this._d || this._derive(), F = this.fluids, S = this.state, o = this.out, P = this.platform;
        const speed = Math.abs(io.speed || 0), km = speed * dt / 1000;
        S.odo += km; S.t += dt;
        const on = !!io.engineOn && S.running && !S.dead;
        const thr = on ? clamp(io.throttle || 0, 0, 1) : 0;
        const red = Math.max(1000, d.tunable ? this.adjust.limiter : P.redline);
        const rpmF = clamp((io.rpm || P.idle) / P.redline, 0, 1.6);
        const load = thr * (0.35 + 0.65 * Math.min(1, rpmF));
        let power = 1, misfire = 0, knock = 0, afr = 14.7, timing = this.adjust.timing, boost = 0, nosOn = false;

        if (on && !d.ev) {
            // boost spools with revs (a supercharger's is there at once), on the throttle
            const target = d.turbo ? Math.min(d.tunable || this.parts.turbo ? this.adjust.boost : 0, d.boostMax * 1.5) : 0;
            const spoolK = d.spool > 0 ? clamp((rpmF - 0.2) / (0.3 * d.spool), 0, 1) : 1;
            S.boost += ((target * spoolK * thr) - S.boost) * Math.min(1, dt * 3);
            boost = Math.max(0, S.boost);
            // nitrous (held: io.nos): a shot of power, a leaner mixture if it's a dry kit, a lower knock limit
            nosOn = d.nos && !!io.nos && thr > 0.3 && F.nos > 0 && this.ok('nitrous');
            // the mixture: the target, leaner if the fuel can't keep up with the air or the intake leaks
            afr = this._targetAfr(d, thr, boost);
            if (nosOn) afr += d.nosWet ? -0.3 : d.nosShot * (d.tunable ? 0.6 : 4.5);
            const demand = d.pm * (1 + boost * 0.9) * (0.5 + 0.5 * load);
            if (demand > d.flow && d.flow > 0) afr *= Math.min(1.5, demand / d.flow);
            if (!this.bolted('intake')) afr += 1.4;
            if (this.parts.fuelDelivery) afr += (1 - this.parts.fuelDelivery.cond) * 1.5;
            // spark timing: a stock ECU sets it and backs it off a little when it hears knock
            const limit = 16 + d.knockBonus - boost * 7 * d.icK - Math.max(0, afr - 12.8) * 3 - Math.max(0, S.coolantT - 100) * 0.2 - (nosOn ? d.nosShot * 9 : 0);
            timing = d.tunable || d.dist ? this.adjust.timing : Math.min(12, Math.max(6, limit - 1));
            knock = Math.max(0, timing - limit) * load;
            // what they make of the power
            const afrOff = Math.max(0, Math.abs(afr - 13.5) - 1.3);
            const afrK = clamp(1 - 0.03 * afrOff * afrOff, 0.3, 1);
            const timK = 1 + 0.008 * (Math.min(timing, 24) - 12) - 0.02 * Math.max(0, timing - 28);
            const boostK = (1 + boost * 0.62) / (this.stockTurbo ? 1 + 0.5 * 0.62 : 1);   // (a factory turbo's boost is the car's baseline)
            const low = rpmF < 0.45 ? d.lowEnd : 1;
            // misfire: plugs missing / loose / worn / fouled, the coil or distributor worn, a gasket blown
            const plugs = this.parts.sparkPlugs;
            if (plugs) {
                misfire += (P.cyl - Math.min(P.cyl, plugs.bolts)) / P.cyl;
                misfire += Math.max(0, 0.3 - plugs.cond) * 1.2;
            } else misfire = 1;
            if (this.parts.ignition) misfire += Math.max(0, 0.3 - this.parts.ignition.cond);
            if (S.gasketBlown) misfire += 0.15;
            misfire = clamp(misfire, 0, 1);
            power = d.pm * boostK * afrK * timK * low * (1 - misfire * 0.85) * (nosOn ? 1 + d.nosShot : 1);
            if (S.gasketBlown) power *= 0.78;
            if (nosOn) {
                F.nos = Math.max(0, F.nos - dt * (d.nosShot / 0.35) / (25 * d.nosBottle));
                if (F.nos <= 0) this._event('The nitrous bottle is empty', 'info', 'nitrous');
                // more of a shot than the pistons take
                const tol = d.boostTol * 0.5;
                if (d.nosShot > tol) this._wear('pistons', (d.nosShot - tol) * 0.03 * dt, 'nitrous');
            }

            // ---- damage ----
            if (knock > 0) {
                const k15 = Math.pow(knock, 1.5);
                this._wear('pistons', k15 * 0.0015 * dt, 'knock');
                this._wear('headGasket', k15 * 0.0008 * dt, 'knock');
            }
            if (afr > 15.4 && load > 0.4) this._wear('pistons', (afr - 15.4) * 0.004 * load * dt, 'lean');
            if (afr < 11 && plugs) this._wear('sparkPlugs', (11 - afr) * 0.003 * dt, 'rich');
            if (boost > d.boostTol) { this._wear('pistons', (boost - d.boostTol) * 0.05 * load * dt, 'boost'); this._wear('headGasket', (boost - d.boostTol) * 0.06 * load * dt, 'boost'); }
            const rpmOver = (io.rpm || 0) / P.redline;
            if (rpmOver > 1.04) { this._wear('head', (rpmOver - 1.04) * 0.9 * dt, 'overrev'); this._wear('camshaft', (rpmOver - 1.04) * 0.5 * dt, 'overrev'); }
            // timing belt, plugs: by the km
            this._wear('timing', km / (SIM.KM_TIMING * d.beltLife), 'belt');
            if (plugs) this._wear('sparkPlugs', km / (SIM.KM_PLUGS * d.plugLife), 'plugs');
            if (this.parts.fanBelt) this._wear('fanBelt', km / SIM.KM_BELT, 'fanbelt');
            // clutch and gearbox: more torque than they hold
            const torque = P.torque * power * thr;
            if (d.clutchCap && torque > d.clutchCap * this._condK('clutch')) {
                const over = torque / (d.clutchCap * this._condK('clutch'));
                power /= over;
                this._wear('clutch', (over - 1) * 0.02 * dt, 'clutch');
                o.clutchSlip = true;
            } else o.clutchSlip = false;
            if (d.gearCap && torque > d.gearCap) this._wear('gearbox', (torque / d.gearCap - 1) * 0.008 * dt, 'gearbox');

            // ---- oil ----
            let leak = 0.000004;
            if (!this.parts.oilFilter) leak += 0.02; else if (!this.bolted('oilFilter')) leak += 0.004;
            if (S.gasketBlown) leak += 0.0003;
            F.oil = Math.max(0, F.oil - leak * dt * (0.5 + rpmF));
            F.oilQ = Math.max(0, F.oilQ - km / (SIM.KM_OIL * d.filterLife) - (this.parts.oilFilter ? 0 : km / 20));
            if (F.oil < 0.4) this._wear('pistons', (0.4 - F.oil) * (0.3 + rpmF) * 0.03 * dt, 'oil');
            if (F.oil < 0.08) this._wear('pistons', 0.25 * dt, 'oil');
            if (F.oilQ < 0.3) this._wear('pistons', (0.3 - F.oilQ) * 0.002 * load * dt, 'sludge');
            if (!this.parts.airFilter) this._wear('pistons', km * 0.004, 'dust');

            // ---- fuel ----
            const fam = FAMILY_INFO[P.family];
            F.fuel = Math.max(0, F.fuel - (0.00035 + 0.0055 * load * d.pm * (1 + boost)) * Math.pow(fam.cyl / 4, 0.7) * dt);
        } else if (on && d.ev) {
            power = d.pm;
            F.pack = Math.max(0, F.pack - (0.00002 + 0.0007 * load * d.pm) * (60 / Math.max(30, (this.partOf('pack') || { stats: { kwh: 60 } }).stats.kwh)) * dt);
            if (F.pack < 0.08) power *= F.pack / 0.08;
            afr = 0; timing = 0;
        }

        // ---- heat (the coolant) ----
        const heatIn = on ? (2 + 12.5 * load * (d.ev ? 0.4 : power) * (afr > 15 ? 1 + (afr - 15) * 0.15 : 1) * (timing < 6 && !d.ev ? 1 + (6 - timing) * 0.04 : 1) * d.heatMul) : 0;
        const air = 0.55 + 0.45 * Math.min(1, speed / 20);
        const belt = d.ev || this.ok('fanBelt');
        const flowK = (belt ? d.pumpFlow : 0.08) * Math.min(1, F.coolant * 1.25);
        const open = S.coolantT > d.tOpen ? 1 : 0.12;
        const cool = Math.max(0.03, d.radCool * flowK * open) * air * SIM.COOL_K * (S.coolantT - SIM.AMBIENT) + 0.01 * (S.coolantT - SIM.AMBIENT);
        S.coolantT += (heatIn - cool) * SIM.THERMAL * dt;
        // coolant leaks
        let cleak = 0;
        if (!this.parts.hoses || !this.parts.radiator) cleak += 0.15; else { if (!this.bolted('hoses')) cleak += 0.006; if (!this.bolted('radiator')) cleak += 0.006; }
        if (this.parts.hoses) cleak += (1 - this.parts.hoses.cond) * 0.0004;
        if (S.gasketBlown && on) cleak += 0.002;
        F.coolant = Math.max(0, F.coolant - cleak * dt);
        // bullet holes (leak()): coolant, oil, brake fluid, fuel run out of them
        if (S.leaks) for (const f in S.leaks) if (S.leaks[f] > 0 && F[f] !== undefined) F[f] = Math.max(0, F[f] - S.leaks[f] * dt);
        if (!d.ev && on) {
            if (S.coolantT > d.heatMax) this._wear('headGasket', (S.coolantT - d.heatMax) * 0.012 * dt, 'heat');
            if (S.coolantT > 150) this._wear('pistons', (S.coolantT - 150) * 0.05 * dt, 'heat');
        }
        if (this.parts.headGasket && this.parts.headGasket.cond < 0.15 && !S.gasketBlown) { S.gasketBlown = true; if (this.parts.headGasket.cond > 0) this._event('The head gasket is going: coolant\'s getting into the cylinders'); }
        if (this.parts.headGasket && this.parts.headGasket.cond >= 0.15) S.gasketBlown = false;

        // the flight core recharges (faster with the engine running)
        if (this.parts.flightCore && this.ok('flightCore') && F.flight < 1) F.flight = Math.min(1, F.flight + PART[this.parts.flightCore.id].stats.regen * dt * (on ? 1 : 0.25));

        // ---- electrics ----
        if (on && !d.ev) {
            if (belt && this.ok('alternator')) F.charge = Math.min(1, F.charge + 0.003 * d.altOut * dt);
            else F.charge = Math.max(0, F.charge - (0.0012 + (io.lights ? 0.0015 : 0)) * dt);
        } else if (io.lights) F.charge = Math.max(0, F.charge - 0.0006 * dt);

        // ---- brakes ----
        const brk = clamp(io.brake || 0, 0, 1);
        let bF = 0, bR = 0;
        const energy = brk * speed;
        S.brakeT += (energy * 2.2 - (S.brakeT - SIM.AMBIENT) * (0.015 + 0.012 * speed / 10) * (this._discCool())) * dt;
        for (const a of ['F', 'R']) {
            const pads = this.parts['pads' + a], disc = this.parts['discs' + a];
            const ps = pads ? PART[pads.id].stats : null;
            let mu = 0;
            if (pads && disc && this.bolted('pads' + a)) {
                mu = ps.mu * (pads.cond > 0.05 ? 1 : 0.55) * (0.7 + 0.3 * disc.cond);
                const fade = clamp((S.brakeT - 330) / 400, 0, 1) * (ps.fade || 1);
                mu *= 1 - fade * 0.6;
                this._wear('pads' + a, energy * 0.00004 * ps.wear * dt, 'pads');
                this._wear('discs' + a, energy * (pads.cond > 0.05 ? 0.000008 : 0.0015) * dt, 'discs');
            }
            if (a === 'F') bF = mu; else bR = mu;
        }
        const fluid = this.parts.brakeMaster ? clamp(F.brakeFluid / 0.35, 0, 1) * (0.5 + 0.5 * this.parts.brakeMaster.cond) : 0;
        const bias = this.adjust.brakeBias;
        const brakeTotal = (bF * bias + bR * (1 - bias)) * fluid * d.brakeMul;
        const frontShare = bF * bias + bR * (1 - bias) > 0 ? (bF * bias) / (bF * bias + bR * (1 - bias)) : 0.5;

        // ---- tyres, wheels, suspension ----
        const gripC = {}, slip = clamp(io.slip || 0, 0, 1);
        let lost = 0;
        o.rims.length = 0;
        for (const c of CORNERS) {
            const w = this.parts['wheel' + c], t = this.parts['tyre' + c];
            // no wheel: the hub drags on the road; a wheel with no tyre: the bare rim rolls on it, sliding, sparking,
            // ground down as it goes
            if (!w) { gripC[c] = 0.12; lost++; o.rims.push({ c, hub: true }); continue; }
            if (!t) { gripC[c] = 0.42; o.rims.push({ c, hub: false }); this._wear('wheel' + c, km * 1.6, 'rim'); continue; }
            // shot (puncture()): the air goes out of it; flat, it rides on the sidewall, dragging that corner
            if (S.punct && S.punct[c] > 0 && this.adjust['psi' + c] > 0) this.adjust['psi' + c] = Math.max(0, this.adjust['psi' + c] - S.punct[c] * 8 * dt);
            if (S.punct && S.punct[c] > 0 && this.adjust['psi' + c] < 6) {
                gripC[c] = 0.5 * (0.6 + 0.4 * t.cond);
                o.rims.push({ c, hub: false, flat: true });
                this._wear('tyre' + c, km * 0.8, 'flat');
                continue;
            }
            const ts = PART[t.id].stats, psi = this.adjust['psi' + c];
            const camber = c[0] === 'F' ? this.adjust.camberF : this.adjust.camberR;
            const psiK = 1 - 0.0006 * (psi - 32) * (psi - 32);
            const camK = 1 + 0.025 * clamp(-camber, 0, 2.5) - 0.04 * Math.max(0, -camber - 2.5) - 0.03 * Math.max(0, camber);
            gripC[c] = ts.grip * (0.55 + 0.45 * t.cond) * psiK * camK * (PART[w.id].stats.weight < 1 ? 1.01 : 1);
            const wearK = ts.wear * (1 + slip * 6) * (1 + Math.max(0, 30 - psi) * 0.04) * (1 + Math.abs(camber) * 0.15) * (c[0] === 'F' ? 1 + Math.abs(this.adjust.toe) * 1.2 : 1);
            this._wear('tyre' + c, km / SIM.KM_TYRES * wearK, 'tyre');
            // loose wheel nuts: it wobbles, then it's off
            const need = this.boltsNeeded('wheel' + c), loose = need - w.bolts;
            if (loose > 0) {
                S.wobble[c] += speed * dt * (0.4 + loose / need);
                gripC[c] *= 0.85;
                if (S.wobble[c] > SIM.WHEEL_OFF_M) {
                    this.parts['wheel' + c] = null; this.parts['tyre' + c] = null; S.wobble[c] = 0; this._changed();
                    this._event(`The ${c} wheel came off!`, 'wheelOff', c);
                }
            } else S.wobble[c] = 0;
        }
        for (const a of ['F', 'R']) this._wear('shocks' + a, km / SIM.KM_SHOCKS, 'shocks');
        const avg = (gripC.FL + gripC.FR + gripC.RL + gripC.RR) / 4;
        const pull = clamp((gripC.FR + gripC.RR - gripC.FL - gripC.RL) * 0.5 + (this.adjust.toe > 0.3 ? 0 : 0), -1, 1);

        // ---- the drivetrain ----
        let noDrive = false;
        for (const s of ['clutch', 'gearbox', 'flywheel', 'driveshaft', 'axles', 'differential']) {
            if (this.parts[s] === undefined) continue;
            if (!this.parts[s] || this.parts[s].cond <= 0) { noDrive = true; break; }
            if (!this.bolted(s)) { S.rattle = (S.rattle || 0) + speed * dt; if (S.rattle > 400 && this.parts[s]) { this._wear(s, 1, 'loose'); this._event(`The ${SLOT[s].name.toLowerCase()} shook itself apart (loose bolts)`); } }
        }
        if (this.parts.clutch && this.parts.clutch.cond < 0.2) power *= this.parts.clutch.cond * 5;
        if (this.parts.gearbox && this.parts.gearbox.cond < 0.15 && on) {
            S.gearPop -= dt;
            if (S.gearPop < -3) S.gearPop = 0.5;
            if (S.gearPop > 0) power = 0;
        }

        // ---- the engine stopping by itself ----
        if (on) {
            let why = '';
            if (!d.ev) {
                if (F.fuel <= 0) why = 'Out of fuel';
                else if (!this.ok('fuelPump')) why = 'The fuel pump has failed';
                else if (this.parts.timing && this.parts.timing.cond <= 0) { why = 'The timing belt snapped'; this._wear('head', 0.65, 'belt'); }
                else if (this.parts.pistons && this.parts.pistons.cond <= 0) { why = 'The engine has seized'; S.seized = true; }
                else if (F.charge <= 0.01) why = 'The battery went flat and the ignition died';
                else if (misfire >= 0.98) why = 'The engine stalled (no spark)';
            } else if (F.pack <= 0) why = 'The traction battery is empty';
            if (why) { S.dead = why; S.running = false; this._event(why, S.seized ? 'quiet' : 'dead'); }
        }

        // ---- what the car does with it ----
        const finalK = d.lsd || this.partOf('differential') ? this.adjust.final / d.finalStock : 1;
        o.power = power;
        o.accel = noDrive ? 0 : clamp(Math.pow(Math.max(0, power), 0.85) * Math.pow(finalK, 0.6) * d.weightK, 0, 3.2);
        o.top = noDrive ? 0.2 : clamp(Math.pow(Math.max(0.05, power), 0.33) / Math.pow(finalK, 0.5) * (1 - d.drag), 0.1, 1.9) * (lost ? 0.3 : 1) * Math.pow(0.85, o.rims.length - lost) * (d.springsMissing ? 0.5 : 1);
        o.nos = nosOn;
        // rockets: a shove on top of whatever the engine does
        const push = this.rocket(dt, !!io.nos && !!io.engineOn);
        o.rocket = push > 0;
        if (push) { o.accel = Math.min(3.8, o.accel + push / 20); o.top = Math.min(2.8, o.top * (1 + push / 70)); }
        o.brake = brakeTotal;
        o.brakeFront = frontShare;
        o.grip = clamp(avg * d.susp * (1 + d.df * Math.min(1, (speed / 35) * (speed / 35))), 0.15, 1.8);
        o.pull = pull;
        o.misfire = misfire;
        o.idleRough = d.idleRough + misfire * 0.6;
        o.knock = knock;
        o.afr = afr; o.timing = timing; o.boost = boost;
        o.redline = d.tunable ? Math.max(P.redline * 0.6, this.adjust.limiter) : P.redline;
        o.loud = d.loud;
        o.smoke = !on ? '' : S.gasketBlown ? 'white' : afr < 11 ? 'black' : (this.parts.pistons && this.parts.pistons.cond < 0.35) ? 'blue' : '';
        o.dead = S.dead;
        o.noDrive = noDrive;
        o.overheating = S.coolantT > 112;
        o.lamps.oil = !d.ev && F.oil < 0.3;
        o.lamps.temp = S.coolantT > 108;
        o.lamps.battery = !d.ev && on && !(belt && this.ok('alternator'));
        o.lamps.brake = F.brakeFluid < 0.35 || bF === 0 || bR === 0;
        o.lamps.check = knock > 0.3 || misfire > 0.2 || afr > 15.5;
        return o;
    }

    _condK(slot) { const i = this.parts[slot]; return i ? Math.max(0.05, Math.min(1, i.cond * 4)) : 1; }
    _discCool() { let k = 0; for (const a of ['F', 'R']) { const d = this.parts['discs' + a]; k += d ? PART[d.id].stats.cool : 0.5; } return k / 2; }

    /** Wears a part by `amount` of its life; tells once when it gives out. */
    _wear(slot, amount, cause) {
        const i = this.parts[slot];
        if (!i || amount <= 0 || i.cond <= 0) return;
        const before = i.cond;
        i.cond = Math.max(0, i.cond - amount);
        if (i.cond === 0 && before > 0) {
            this._d = null;
            this.version++;
            this._event(BREAK_TEXT[slot] || BREAK_TEXT[SLOT[slot].kind] || `The ${SLOT[slot].name.toLowerCase()} has failed`, 'broke', slot, cause);
        } else if (Math.floor(before * 10) !== Math.floor(i.cond * 10)) this._d = null;
    }
    _event(text, type = 'info', slot = null, cause = null) { this.events.push({ text, type, slot, cause, t: this.state.t }); }
    /** The events since last asked. */
    takeEvents() { const e = this.events; this.events = []; return e; }

    toJSON() { return { model: this.model, parts: this.parts, fluids: this.fluids, adjust: this.adjust, state: { coolantT: this.state.coolantT, odo: this.state.odo, seized: !!this.state.seized, gasketBlown: !!this.state.gasketBlown } }; }
    static from(json) {
        const b = new CarBuild(json.model);
        for (const k of Object.keys(b.parts)) if (k in json.parts) b.parts[k] = json.parts[k] && PART[json.parts[k].id] ? json.parts[k] : null;
        Object.assign(b.fluids, json.fluids || {});
        Object.assign(b.adjust, json.adjust || {});
        Object.assign(b.state, json.state || {});
        b._changed();
        return b;
    }
}

const BREAK_TEXT = {
    pistons: 'A piston has let go: the engine\'s finished', headGasket: 'The head gasket has blown', head: 'The valves are bent: the head\'s ruined',
    camshaft: 'The camshaft has worn through', timing: 'The timing belt snapped', sparkPlugs: 'The spark plugs are worn out', fanBelt: 'The fan belt snapped',
    clutch: 'The clutch has burnt out', gearbox: 'The gearbox has broken', pads: 'The brake pads are down to the metal', discs: 'The brake discs are scored through',
    tyre: 'A tyre is bald', shocks: 'A shock absorber has blown', wheel: 'A rim has been ground to nothing'
};
