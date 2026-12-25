import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SpatialGrid } from '../../js/game/spatialGrid.js';
import { RoadNetwork } from '../../js/game/roadNetwork.js';
import { PoliceSystem, PoliceOfficer, PoliceVehicle, POLICE_TIERS, POLICE_UNITS, POLICE_WEAPONS, BREAK_TIME } from '../../js/game/police.js';

const DT = 1 / 30;
function makeSystem() {
    const scene = new THREE.Scene();
    const grid = new SpatialGrid();
    const roads = new RoadNetwork();
    const sys = new PoliceSystem(scene, grid, roads, null);
    return { sys, scene, grid, roads };
}
function run(env, secs, player, opts = {}) {
    const n = Math.round(secs / DT);
    for (let i = 0; i < n; i++) {
        env.sys.update(DT, player, !!opts.inVeh, env.grid, env.roads, null);
        if (opts.each) opts.each(i);
    }
}
function killWave(sys) {
    while (sys.phase === 'active' && sys.wantedLevel > 0) {
        const o = sys.spawnOfficer({ x: 30, z: 30, yaw: 0 });
        sys.killOfficer(o);
    }
}

test('Waves: breaking an agency gives a break while it holds a perimeter, then the next tier comes for you', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    assert.equal(sys.tier, 0);
    assert.equal(POLICE_TIERS[sys.tier].name, 'POLICE');
    killWave(sys);
    assert.equal(sys.phase, 'break');
    assert.equal(sys.breakTimer, BREAK_TIME);
    assert.ok(BREAK_TIME >= 60, 'a real lull, not a 30 s timer');
    assert.ok(sys.wantedLevel > 0, 'still wanted during the break');
    // No new units arrive during the break, and nobody shoots
    const carsBefore = sys.policeCars.filter((c) => !c.leaving).length;
    run(env, 10, new THREE.Vector3(0, 0, 0));
    assert.equal(sys.policeCars.filter((c) => !c.leaving).length, carsBefore);
    run(env, BREAK_TIME - 9, new THREE.Vector3(0, 0, 0));
    assert.equal(sys.phase, 'active');
    assert.equal(sys.tier, 1);
    assert.ok(sys.lastRadio.includes('S.W.A.T.'), sys.lastRadio);
    assert.ok(sys.policeCars.some((c) => c.policeKind === 'swat' || c.policeKind === 'cruiser'));

    killWave(sys);
    sys.breakTimer = 0.01;
    run(env, 0.1, new THREE.Vector3(0, 0, 0));
    assert.ok(sys.lastRadio.includes('MILITARY'), sys.lastRadio);
    killWave(sys);
    sys.breakTimer = 0.01;
    run(env, 0.1, new THREE.Vector3(0, 0, 0));
    assert.ok(sys.lastRadio.includes('FBI'), sys.lastRadio);
    assert.equal(sys.tier, 3);
    assert.ok(sys.aircraft.some((a) => a.kind === 'ufo'), 'the FBI flies UFOs');
});

test('Tiers: each has its own units, weapons and vehicles', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    for (let t = 0; t < 4; t++) {
        sys.debugWave(t, { x: 0, y: 0, z: 0 });
        const unit = POLICE_TIERS[t].unit;
        for (let i = 0; i < 20; i++) {
            const o = sys.spawnOfficer({ x: 5, z: 5 });
            assert.equal(o.kind, unit);
            assert.ok(POLICE_UNITS[unit].weapons.some(([w]) => w === o.weaponId), `${unit} carries ${o.weaponId}`);
        }
    }
    sys.debugWave(2, { x: 0, y: 0, z: 0 });
    const kinds = new Set();
    for (let i = 0; i < 40; i++) kinds.add(sys.spawnPoliceCar({ x: 0, z: 0 }).policeKind);
    assert.ok(kinds.has('army') && kinds.has('tank'), [...kinds].join());
    const tank = sys.policeCars.find((c) => c.policeKind === 'tank');
    assert.ok(tank.armor < 0.1 && tank.blastHp >= 2, 'tanks shrug off bullets');
    assert.ok(POLICE_UNITS.agent.weapons.some(([w]) => POLICE_WEAPONS[w].kind === 'beam'), 'FBI cancer ray');
    assert.ok(POLICE_UNITS.agent.weapons.some(([w]) => POLICE_WEAPONS[w].teleport), 'FBI displacer');
    // SWAT trucks are armoured
    assert.ok(new PoliceVehicle('s', 0, 0, 0, null, 'swat').armor < 1);
});

test('Hiding: out of sight the evade clock runs and they lose you; in sight it stays full', () => {
    const env = makeSystem();
    const { sys } = env;
    let walls = false;
    sys.losCheck = () => !walls;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    const player = new THREE.Vector3(0, 0, 0);
    // Put an officer right in view: seen, the clock stays full
    const o = sys.spawnOfficer({ x: 20, z: 0 });
    o.weaponId = 'pistol';
    run(env, 2, player);
    assert.ok(sys.canSeePlayer);
    const full = sys.wantedCooldown;
    run(env, 3, player);
    assert.ok(sys.wantedCooldown >= full - 0.01, 'clock held while seen');
    assert.ok(sys.policeHaveArrived);

    // Duck behind a wall, far enough that nobody's on top of you: the clock runs, and then they've lost you
    walls = true;
    player.set(400, 0, 0);
    run(env, 3, player);
    assert.ok(!sys.canSeePlayer);
    assert.ok(sys.isEvading);
    assert.ok(sys.wantedCooldown < full);
    run(env, 80, player);
    assert.equal(sys.wantedLevel, 0, 'lost them');
    assert.ok(sys.heatZone, 'the area stays a wanted zone');
    assert.equal(sys.heatZone.tier, 0);
});

test('Wanted zone: a cop who sees you there brings the chase back at the same tier', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.heatZone = { x: 0, z: 0, r: 200, tier: 2, stars: 3, kills: 5, wave: 3, fbiCycle: 0 };
    let cops = [];
    sys.watchers = () => cops;
    sys.losCheck = () => true;
    const player = new THREE.Vector3(10, 0, 10);
    run(env, 1, player);
    assert.equal(sys.wantedLevel, 0, 'nobody has seen you yet');
    assert.ok(sys.inHeatZone);
    cops = [{ x: 20, y: 0, z: 10 }];
    run(env, 0.2, player);
    assert.equal(sys.wantedLevel, 3);
    assert.equal(sys.tier, 2, 'the military again');
    assert.equal(sys.waveKills, 5, 'the wave carries on where it was');
    assert.equal(sys.heatZone, null);

    // Outside the zone, nobody cares
    const env2 = makeSystem();
    env2.sys.heatZone = { x: 0, z: 0, r: 100, tier: 1, stars: 2, kills: 0 };
    env2.sys.watchers = () => [{ x: 1010, y: 0, z: 0 }];
    run(env2, 1, new THREE.Vector3(1000, 0, 0));
    assert.equal(env2.sys.wantedLevel, 0);
    assert.ok(!env2.sys.inHeatZone);
});

test('Police reinforcements keep coming while you are wanted', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    sys.setWantedLevel(3);
    run(env, 20, new THREE.Vector3(0, 0, 0), { inVeh: true });   // (in a car: no arrest)
    assert.ok(sys.policeCars.length >= 3, `${sys.policeCars.length} cars after 20 s`);
});

test('Aircraft take damage, crash, and count towards the wave', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    sys.debugWave(3, { x: 0, y: 0, z: 0 });
    run(env, 0.5, new THREE.Vector3(0, 0, 0));
    const ufo = sys.aircraft[0];
    assert.ok(ufo && ufo.ufo);
    const hit = sys.aircraftHit(new THREE.Vector3(ufo.position.x, ufo.position.y, ufo.position.z - 50), new THREE.Vector3(0, 0, 1), 100);
    assert.ok(hit && hit.craft === ufo);
    const before = sys.waveKills;
    sys.damageAircraft(ufo, 1e6);
    assert.ok(ufo.dying);
    assert.equal(sys.waveKills, before + 3);
    run(env, 15, new THREE.Vector3(0, 0, 0));
    assert.ok(!sys.aircraft.includes(ufo), 'crashed and gone');
});

test('Officers keep their distance by unit and only fire with a clear shot', () => {
    const scene = new THREE.Scene();
    const swat = new PoliceOfficer('s1', 0, 40, 0, scene, null, 'swat', 'rifle');
    let shots = 0;
    for (let i = 0; i < 600; i++) swat.update(DT, { x: 0, y: 0, z: 0 }, false, scene, () => shots++, { weaponsFree: true, canSee: true });
    const d = Math.hypot(swat.position.x, swat.position.z);
    assert.ok(d > 7 && d < 20, `SWAT holds ~9-17 m (${d.toFixed(1)})`);
    assert.ok(shots > 0);
    const blind = new PoliceOfficer('s2', 0, 30, 0, scene, null, 'soldier', 'rifle');
    shots = 0;
    for (let i = 0; i < 600; i++) blind.update(DT, { x: 0, y: 0, z: 0 }, false, scene, () => shots++, { weaponsFree: true, canSee: false, target: { x: 50, z: 50 } });
    assert.equal(shots, 0, 'no shooting at what they cannot see');
    assert.ok(Math.hypot(blind.position.x - 50, blind.position.z - 50) < 3, 'went searching where they were sent');
});

test('Response: units are sent a few at a time from a limited force, not all at once', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    run(env, 1, new THREE.Vector3(0, 0, 0), { inVeh: true });
    const early = sys.policeCars.length;
    assert.ok(early >= 1 && early <= 2, `${early} cars in the first second`);
    run(env, 60, new THREE.Vector3(0, 0, 0), { inVeh: true });
    assert.ok(sys.policeCars.length > early, 'more arrive over time');
    assert.ok(sys.waveCommitted <= POLICE_TIERS[0].force + 4, `${sys.waveCommitted} committed`);
    assert.equal(sys.phase, 'active', 'a minute in, still the first wave');
});

test('Escalation: a long fight calls in the next agency; survivors hold a perimeter meanwhile', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.losCheck = () => true;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    sys.playerFired();
    const o = sys.spawnOfficer({ x: 25, z: 0 });
    run(env, 1, new THREE.Vector3(0, 0, 0), { inVeh: true });
    assert.ok(sys.policeHaveArrived);
    sys.waveTime = POLICE_TIERS[0].escalate - 0.5;
    run(env, 1, new THREE.Vector3(0, 0, 0), { inVeh: true });
    assert.equal(sys.phase, 'break');
    assert.ok(!o.leaving && o.perimeter, 'the officer holds a post');
    const post = Math.hypot(o.perimeter.x, o.perimeter.z);
    assert.ok(post > 45 && post < 95, `post ${post.toFixed(0)} m out`);
    assert.ok(sys.radioLog.length > 0, 'it went out on the radio');
});

test('Cover: with guns out, officers fight from behind their stopped car', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.losCheck = () => true;
    sys.triggerCrime('shooting', { x: 0, y: 0, z: 0 });
    sys.playerFired();
    sys.policeHaveArrived = true;
    const car = sys._spawnVehicleAt(0, 22, 0, 'cruiser');
    car.hasDeployedOfficers = true;
    car.holdPosition = true;
    const o = sys.spawnOfficer({ x: 4, z: 18 }, car);
    sys.dispatchT = 1e9;
    run(env, 6, new THREE.Vector3(0, 0, 0), { inVeh: false });
    assert.ok(o.cover && o.cover.car === car, 'took the car as cover');
    const dPlayer = Math.hypot(o.position.x, o.position.z);
    assert.ok(dPlayer > Math.hypot(car.position.x, car.position.z), `behind the car (${dPlayer.toFixed(1)} m vs car ${Math.hypot(car.position.x, car.position.z).toFixed(1)} m)`);
});

test('Officers: suppressed they keep their heads down, and they reload', () => {
    const scene = new THREE.Scene();
    const o = new PoliceOfficer('o1', 0, 20, 0, scene, null, 'police', 'pistol');
    let shots = 0;
    const cover = { x: 0, z: 20 };
    const rules = { weaponsFree: true, canSee: true, cover };
    let reloaded = false;
    for (let i = 0; i < 60 * 40; i++) {
        o.update(1 / 60, { x: 0, y: 0, z: 0 }, false, scene, () => shots++, rules);
        if (o.reloadT > 0) reloaded = true;
    }
    assert.ok(shots > 15, `${shots} shots`);
    assert.ok(reloaded, 'changed magazines');
    // Pinned down: no shots for a while
    let pinned = 0;
    for (let i = 0; i < 60 * 3; i++) {
        o.suppressBy(0.5);
        o.update(1 / 60, { x: 0, y: 0, z: 0 }, false, scene, () => pinned++, rules);
    }
    assert.equal(pinned, 0, 'no shots while pinned');
    assert.ok(o.ducked && o.crouched, 'down behind cover');
});

test('A gun pointed at an officer gets you shot; holding it elsewhere gets you told to drop it', () => {
    const env = makeSystem();
    const { sys } = env;
    sys.losCheck = () => true;
    let said = [];
    sys.onOfficerSay = (o, text, key) => said.push(key);
    sys.triggerCrime('assault', { x: 0, y: 0, z: 0 });
    const o = sys.spawnOfficer({ x: 0, z: 20 });
    sys.playerArmed = true;
    sys.playerAimDir = new THREE.Vector3(1, 0, 0);     // away from them
    run(env, 6, new THREE.Vector3(0, 0, 0));
    assert.ok(!sys.weaponsFree, 'not pointed at them: no shooting');
    assert.ok(said.includes('drop'), said.join());
    const to = new THREE.Vector3(o.position.x, o.position.y + 1.2 - 1.55, o.position.z).normalize();
    sys.playerAimDir = to;
    run(env, 2, new THREE.Vector3(0, 0, 0), { each: () => { sys.playerAimDir = new THREE.Vector3(o.position.x, o.position.y + 1.2 - 1.55, o.position.z).normalize(); } });
    assert.ok(sys.weaponsFree, 'aimed at them: weapons free');
});

test('Turned off, a 911 call that was under way brings nobody', () => {
    const env = makeSystem(), { sys } = env;
    let ended = 0;
    sys.onWitnessed = () => true;
    sys.onFlushWitnessed = () => ended++;
    sys.triggerCrime('assault', { x: 0, y: 0, z: 0 });
    assert.ok(sys.pendingReport);
    sys.setDisabled(true);
    assert.equal(ended, 1);
    assert.equal(sys.pendingReport, null);
    sys.reportCrime('assault', { x: 0, y: 0, z: 0 }, 2);
    run(env, 2, new THREE.Vector3());
    assert.equal(sys.wantedLevel, 0);
    sys.setDisabled(false);
    sys.reportCrime('assault', { x: 0, y: 0, z: 0 }, 2);
    assert.equal(sys.wantedLevel, 2);
});
