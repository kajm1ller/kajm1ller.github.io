/**
 * js/game/carHits.js
 *
 * Where a bullet went into a car, and what it broke there. No three.js: the caller turns the hit into the car's own
 * space first (nose at -z, y up from the ground, carModels.js) and passes the name of the mesh it hit.
 *
 *   const hit = classifyCarHit({ x, y, z }, platformOf(modelId), meshName)
 *     -> { zone, corner?, light?, slots: [slot ids it may hit], leak? }
 *   applyCarHit(build, hit, power, rand)   wears the part it hit in a carSim.js CarBuild (by `power`, 1 = a pistol
 *                                          round), opens a leak, punctures a tyre; returns what it did (or null)
 *
 * Zones: 'tyre' (a corner: the tyre goes down), 'wheel' (a dent in the rim), 'light' (a head / tail lamp shatters),
 * 'bay' (under the bonnet: the radiator up front, the engine in the middle, the battery / ECU to the sides, the oil
 * down low), 'dash' (through the windscreen base or a broken windscreen: the gauges, the screen), 'cabin', 'tank'
 * (the fuel tank under the back seat / boot: a fuel leak), 'under' (the gearbox, exhaust, driveshaft), 'body'.
 */

/** What a hit in each part of the bay can reach, front to back. Weights: how big a target it is. */
const BAY_FRONT = [['radiator', 4], ['hoses', 2], ['intercooler', 2], ['waterPump', 1], ['fanBelt', 1], ['alternator', 1]];
const BAY_MID = [['head', 3], ['pistons', 2], ['ignition', 2], ['sparkPlugs', 2], ['intake', 2], ['fuelDelivery', 2], ['timing', 1], ['camshaft', 1],
    ['airFilter', 1], ['turbo', 1], ['alternator', 1], ['starter', 1], ['header', 1], ['motor', 4], ['inverter', 3]];
const BAY_LOW = [['pistons', 3], ['oilFilter', 2], ['starter', 1], ['headGasket', 1], ['motor', 2]];
const BAY_SIDE = [['battery', 3], ['ecu', 2], ['brakeMaster', 1], ['fuelDelivery', 1], ['inverter', 1]];
const UNDER = [['gearbox', 3], ['exhaustPipe', 2], ['catalytic', 2], ['driveshaft', 2], ['axles', 2], ['clutch', 1], ['muffler', 1], ['pack', 4]];
const TANK = [['fuelPump', 2], ['muffler', 1], ['differential', 1], ['pack', 3]];

/** How much life one pistol round takes off the part it hits, by kind (the radiator's soft, the block isn't). */
const TOUGH = { radiator: 0.6, hoses: 0.8, intercooler: 0.5, waterPump: 0.35, fanBelt: 0.7, alternator: 0.4, battery: 0.45, ecu: 0.6,
    ignition: 0.5, sparkPlugs: 0.4, intake: 0.35, fuelDelivery: 0.45, airFilter: 0.8, head: 0.22, pistons: 0.16, timing: 0.5, camshaft: 0.2,
    headGasket: 0.3, oilFilter: 0.7, starter: 0.35, turbo: 0.35, header: 0.25, brakeMaster: 0.45, motor: 0.18, inverter: 0.35,
    gearbox: 0.18, exhaustPipe: 0.3, catalytic: 0.3, driveshaft: 0.2, axles: 0.25, clutch: 0.2, muffler: 0.4, pack: 0.12, fuelPump: 0.5, differential: 0.15 };

/** Leaks a hole in a part opens (litres-ish of the fluid's 0..1 level a second). */
const LEAKS = { radiator: ['coolant', 0.02], hoses: ['coolant', 0.035], waterPump: ['coolant', 0.012], pistons: ['oil', 0.01], oilFilter: ['oil', 0.03],
    headGasket: ['oil', 0.004], fuelPump: ['fuel', 0.4], fuelDelivery: ['fuel', 0.15], brakeMaster: ['brakeFluid', 0.03] };

/** Which corner a wheel mesh is ('wheel_tire_fl' -> 'FL'). */
function cornerOf(name) {
    const m = /^wheel_(?:tire|hubcap|roller|pivot)_([fr][lr])$/.exec(name || '');
    return m ? m[1].toUpperCase() : null;
}

/**
 * @param {{x:number,y:number,z:number}} p the hit in the car's space (nose at -z)
 * @param {object} P carParts.js platformOf(model): bay, wheels, length, width, ground
 * @param {string} [name] the mesh it hit
 */
export function classifyCarHit(p, P, name = '') {
    const corner = cornerOf(name);
    if (corner) return { zone: /tire/.test(name) ? 'tyre' : 'wheel', corner, slots: [] };
    const lamp = /^(head|tail)light_(left|right)$/.exec(name);
    if (lamp) return { zone: 'light', light: lamp[1] + (lamp[2] === 'left' ? 'L' : 'R'), slots: [] };
    if (!P) return { zone: 'body', slots: [] };
    const B = P.bay, L = P.length, ground = P.ground || 0.15;
    const inside = /^(civic_interior|cabin_|interior_static|infotainment|steering_wheel)/.test(name);
    // under the bonnet: between the nose and the windscreen base, below the bonnet's top
    if (p.z >= B.z0 - 0.12 && p.z <= B.z1 && p.y <= B.top + 0.06 && !inside) {
        const k = (p.z - B.z0) / Math.max(0.3, B.z1 - B.z0);   // 0 at the grille, 1 at the bulkhead
        if (p.y < B.floor + 0.18) return { zone: 'bay', slots: BAY_LOW };
        if (k < 0.3) return { zone: 'bay', slots: BAY_FRONT };
        if (Math.abs(p.x) > B.hw * 0.62) return { zone: 'bay', slots: BAY_SIDE };
        if (k > 0.85 && p.y > B.top - 0.2) return { zone: 'dash', slots: [['brakeMaster', 1], ['ecu', 1]] };
        return { zone: 'bay', slots: BAY_MID };
    }
    // the dashboard: just behind the windscreen base, from the bonnet line up (through the windscreen, or from inside)
    if (p.z > B.z1 - 0.05 && p.z < B.z1 + 0.75 && p.y > B.top - 0.25 && p.y < B.top + 0.55) return { zone: 'dash', slots: [] };
    // underneath: the floor pan
    if (p.y < ground + 0.22) return { zone: p.z > L * 0.18 ? 'tank' : 'under', slots: p.z > L * 0.18 ? TANK : UNDER };
    // the back: the fuel tank sits ahead of the rear axle, low
    const rearAxle = P.wheels && P.wheels.rear !== undefined ? P.wheels.rear : L * 0.3;
    if (p.z > rearAxle - 0.9 && p.z < rearAxle + 0.15 && p.y < ground + 0.6) return { zone: 'tank', slots: TANK };
    if (inside || (p.z > B.z1 && p.y > B.top)) return { zone: 'cabin', slots: [] };
    return { zone: 'body', slots: [] };
}

/** Weighted pick of a slot the build has (and that isn't destroyed yet, mostly). */
function pickSlot(build, list, rand) {
    let total = 0;
    const ok = [];
    for (const [slot, w] of list) {
        const i = build.parts[slot];
        if (!i) continue;
        const ww = w * (i.cond > 0 ? 1 : 0.15);
        ok.push([slot, ww]);
        total += ww;
    }
    if (!total) return null;
    let r = rand() * total;
    for (const [slot, w] of ok) { r -= w; if (r <= 0) return slot; }
    return ok[ok.length - 1][0];
}

/**
 * Does a hit's damage to a build (carSim.js CarBuild). Each round has a chance to miss everything that matters
 * (it goes through sheet metal and air). Returns { slot, broke, leak, corner } or null when nothing inside was hit.
 * @param {object} build CarBuild
 * @param {object} hit classifyCarHit()
 * @param {number} power 1 = one pistol round (weapon damage / 100)
 * @param {() => number} rand
 */
export function applyCarHit(build, hit, power = 1, rand = Math.random) {
    if (!build || !hit) return null;
    if (hit.zone === 'tyre') {
        build.puncture(hit.corner, 0.5 + 0.5 * Math.min(1, power));
        return { corner: hit.corner, slot: 'tyre' + hit.corner, broke: false };
    }
    if (hit.zone === 'wheel') {
        const slot = 'wheel' + hit.corner;
        if (build.parts[slot]) build.shot(slot, 0.04 * power);
        // a round through the rim's spokes can still find the tyre behind
        if (rand() < 0.35) build.puncture(hit.corner, 0.4);
        return { corner: hit.corner, slot, broke: false };
    }
    if (!hit.slots || !hit.slots.length) return null;
    if (rand() < 0.25) return null;          // through the gaps
    const slot = pickSlot(build, hit.slots, rand);
    if (!slot) return null;
    const i = build.parts[slot], before = i.cond;
    const amount = (TOUGH[slot] || 0.3) * power * (0.6 + rand() * 0.8);
    build.shot(slot, amount);
    let leak = null;
    const L = LEAKS[slot];
    if (L && rand() < 0.8) { build.leak(L[0], L[1] * Math.min(2, power)); leak = L[0]; }
    if (hit.zone === 'tank') { build.leak('fuel', 0.25 * Math.min(2, power)); leak = 'fuel'; }
    return { slot, broke: before > 0 && i.cond <= 0, leak, cond: i.cond };
}

/** A short line for what a shot did (the toast when it's your own car). */
export function describeCarHit(res, slotName) {
    if (!res) return '';
    if (res.slot && res.slot.startsWith('tyre')) return `Your ${cornerWords(res.corner)} tyre's been shot: it's going down`;
    if (res.broke) return `${slotName} shot through: it's done`;
    if (res.leak === 'coolant') return `${slotName} hit: leaking coolant`;
    if (res.leak === 'oil') return `${slotName} hit: leaking oil`;
    if (res.leak === 'fuel') return `Fuel's pouring out of a bullet hole`;
    if (res.leak === 'brakeFluid') return `${slotName} hit: the brakes are going soft`;
    return '';
}

function cornerWords(c) {
    return { FL: 'front left', FR: 'front right', RL: 'rear left', RR: 'rear right' }[c] || '';
}
