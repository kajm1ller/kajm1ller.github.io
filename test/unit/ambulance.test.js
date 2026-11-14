import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import * as THREE from 'three';
import { CityNav } from '../../js/game/cityNav.js';
import { PedestrianSystem } from '../../js/game/pedestrians.js';
import { NpcLife } from '../../js/game/npcLife.js';
import { BARKS } from '../../js/game/npcLines.js';
import { Vehicle } from '../../js/game/vehicle.js';
import { Ambulances, AMB_CFG } from '../../js/game/ambulance.js';

const nav = new CityNav(JSON.parse(fs.readFileSync(new URL('../../js/game/data/cityNav.json', import.meta.url), 'utf8')));

function setup() {
    const scene = new THREE.Scene();
    const sys = new PedestrianSystem({ scene, nav, pedestrians: [] });
    const node = nav.nearestWalkNode(0, 0, 500);
    const x = nav.nodeX[node], z = nav.nodeZ[node];
    const traffic = { vehicles: [], replicaMode: false, forgetVehicle(v) { this.vehicles.splice(this.vehicles.indexOf(v), 1); } };
    const amb = new Ambulances({ scene, traffic, Vehicle, peds: sys, nav: () => nav, groundAt: () => 0 });
    const said = [];
    const life = new NpcLife({ sys, ambulance: amb, say: (ped, text) => said.push({ ped, text }) });
    life.momentT = 1e9;
    const body = (bx, bz) => { const p = sys.spawnPersonAt(bx, bz); p.isDead = true; p.state = 'dead'; p.hp = 0; return p; };
    return { scene, sys, x, z, traffic, amb, said, life, body };
}

test('the first to see a body calls an ambulance, and nobody else points it, or the others round there, out', () => {
    const { sys, x, z, amb, said, life, body } = setup();
    body(x, z);
    for (let i = 0; i < 4; i++) { const p = sys.spawnPersonAt(x + 2 + i, z); p.state = 'idle'; p.ai.timer = 60; }
    const ctx = { player: { x: x + 3, z }, onFoot: true, night: 0, districtType: () => 'PARK' };
    for (let i = 0; i < 60; i++) life.update(1 / 30, ctx);
    assert.equal(amb.calls.length, 1, 'one call');
    assert.equal(said.filter((q) => BARKS.sawBody.includes(q.text)).length, 1, 'one person said so');
    // another body down the street, more people: still the one call, and no one says a word about it
    body(x + 40, z + 10);
    for (let i = 0; i < 3; i++) { const p = sys.spawnPersonAt(x + 38 + i, z + 10); p.state = 'idle'; p.ai.timer = 60; }
    ctx.player = { x: x + 39, z: z + 10 };
    for (let i = 0; i < 60; i++) life.update(1 / 30, ctx);
    assert.equal(amb.calls.length, 1);
    assert.equal(said.filter((q) => BARKS.sawBody.includes(q.text)).length, 1);
    assert.ok(!amb.call(x + 100, z), 'a call inside the area is the same call');
    assert.ok(amb.call(x + AMB_CFG.COVER + 50, z), 'one well outside it is another');
});

test('one ambulance comes, its crew pick up every body in the area, and it leaves', () => {
    const { sys, x, z, traffic, amb, body } = setup();
    const bodies = [body(x, z), body(x + 3, z + 2), body(x - 4, z + 1)];
    amb.call(x, z);
    const ctx = { player: { x: x + 10, z: z + 10 }, playerCar: null };
    let sawVan = false, sawCrew = false, phase = null;
    for (let i = 0; i < 60 * 600 && amb.calls.length; i++) {
        amb.update(1 / 60, ctx);
        const c = amb.calls[0];
        if (!c) break;
        phase = c.phase;
        if (c.v) sawVan = true;
        if (c.medics.length === 2) sawCrew = true;
        if (c.phase === 'leaving') break;
    }
    assert.ok(sawVan && sawCrew, `van ${sawVan}, crew ${sawCrew}`);
    assert.equal(phase, 'leaving', amb.stats()[0] && JSON.stringify(amb.stats()[0]));
    assert.equal(traffic.vehicles.filter((v) => v.isAmbulance).length, 1, 'one ambulance for all of them');
    for (const b of bodies) assert.ok(!sys.pedestrians.includes(b), 'picked up');
    assert.equal(amb.calls[0].picked, 3);
    assert.equal(sys.pedestrians.filter((p) => p.style === 'medic').length, 0, 'crew back in');
});
