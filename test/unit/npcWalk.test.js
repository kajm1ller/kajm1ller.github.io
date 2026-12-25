import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import * as THREE from 'three';
import { CityNav } from '../../js/game/cityNav.js';
import { PedestrianSystem } from '../../js/game/pedestrians.js';

const nav = new CityNav(JSON.parse(fs.readFileSync(new URL('../../js/game/data/cityNav.json', import.meta.url), 'utf8')));

test('walkers get where they\'re going, with no jumps, sudden starts or turns on the spot', () => {
    const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav, pedestrians: [] });
    const node = nav.nearestWalkNode(-1838, -704, 500), x = nav.nodeX[node], z = nav.nodeZ[node];
    const ctx = { center: { x, z }, playerPos: { x: x + 300, z }, playerOnFoot: false, vehicles: [] };
    sys._maintainPopulation = () => {};
    const near = nav.walkNodesInRing(x, z, 0, 60, []).slice(0, 40);
    const peds = near.map((n) => sys.spawnPersonAt(nav.nodeX[n], nav.nodeZ[n]));
    for (const p of peds) { p.state = 'walking'; p.ai.phone = false; p.ai.jogger = false; p.ai.walkSpeed = 1.35; }
    const was = peds.map(() => null), gone = peds.map(() => 0), stuck = [];
    let hard = 0, spun = 0, steps = 0;
    for (let i = 0; i < 60 * 40; i++) {
        sys.update(1 / 60, ctx);
        peds.forEach((p, k) => {
            if (p.state !== 'walking' && p.state !== 'crossing') { was[k] = null; return; }
            const q = { x: p.mesh.position.x, z: p.mesh.position.z, v: p.ai.moveSpeed, yaw: p.ai.yaw }, w = was[k];
            if (w) {
                steps++;
                const d = Math.hypot(q.x - w.x, q.z - w.z);
                gone[k] += d;
                assert.ok(d < 0.25, `jumped ${d.toFixed(2)} m`);
                if (Math.abs(q.v - w.v) > 0.2) hard++;
                const t = Math.abs(Math.atan2(Math.sin(q.yaw - w.yaw), Math.cos(q.yaw - w.yaw)));
                if (t * 60 > 7.5) spun++;
            }
            was[k] = q;
        });
    }
    peds.forEach((p, k) => { if (gone[k] < 6) stuck.push(k); });
    assert.ok(hard / steps < 0.002, `${hard} sudden changes of speed in ${steps}`);
    assert.ok(spun / steps < 0.002, `${spun} spins`);
    assert.ok(stuck.length <= peds.length * 0.2, `${stuck.length} of ${peds.length} went nowhere`);
});

test('two people walking at each other step round, without touching', () => {
    const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav, pedestrians: [] });
    const a = sys.spawnPersonAt(0, 0), b = sys.spawnPersonAt(0, 12), ctx = { center: { x: 0, z: 0 }, vehicles: [] };
    a.state = b.state = 'walking'; a.ai.yaw = 0; b.ai.yaw = Math.PI;
    sys._lastCtx = ctx;
    let near = 9;
    for (let i = 0; i < 60 * 10; i++) {
        sys._time += 1 / 60;
        sys._moveTo(a, 0, 12, 1.35, 1 / 60, 0.5);
        sys._moveTo(b, 0, 0, 1.35, 1 / 60, 0.5);
        near = Math.min(near, Math.hypot(a.mesh.position.x - b.mesh.position.x, a.mesh.position.z - b.mesh.position.z));
    }
    assert.ok(near > 0.55, `${near.toFixed(2)} m apart`);
    assert.ok(a.mesh.position.z > 10.5 && b.mesh.position.z < 1.5, 'and got there');
});
