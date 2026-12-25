import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PedestrianSystem } from '../../js/game/pedestrians.js';
import { BLOWS, BodyRagdoll, P } from '../../js/game/bodyRagdoll.js';

const person = (yaw = 0, at = [0, 0]) => {
    const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav: null, pedestrians: [] });
    const ped = sys._makePed(at[0], at[1], yaw, 'adult', 5);
    sys._animate(ped, 1 / 60);
    ped.mesh.rotation.set(0, yaw, 0);
    return { sys, ped };
};
const fall = (rag, fps = 60, each = null) => {
    let t = 0;
    while (!rag.settled && t < 6) { rag.step(1 / fps, () => 0); if (each) each(rag); t += 1 / fps; }
    return t;
};
const dist = (rag, a, b) => Math.hypot(rag.p[a * 3] - rag.p[b * 3], rag.p[a * 3 + 1] - rag.p[b * 3 + 1], rag.p[a * 3 + 2] - rag.p[b * 3 + 2]);

test('Every blow drops them: thrown its way, bones whole, at rest flat on the ground', () => {
    for (const move of Object.keys(BLOWS)) if (move !== 'stomp') for (const fps of [30, 60, 165]) for (const power of [0, 1]) {
        const { ped } = person(Math.random() * 6);
        const rag = new BodyRagdoll(ped.mesh, { dirX: 1, dirZ: 0, move, power, side: 1 });
        const bone = dist(rag, P.HIP_L, P.KN_L);
        let top = 0;
        const t = fall(rag, fps, (r) => {
            for (const v of r.p) assert.ok(Number.isFinite(v));
            assert.ok(Math.abs(dist(r, P.HIP_L, P.KN_L) - bone) < 0.09, 'thigh keeps its length');
            top = Math.max(top, r.p[1]);
        });
        const what = `${move} ${power} at ${fps}`;
        assert.ok(rag.settled && t < 4.5, `${what}: settles (${t.toFixed(1)} s)`);
        assert.ok(rag.p[P.HIPS * 3 + 1] < 0.45 && rag.p[P.NECK * 3 + 1] < 0.5, `${what}: down (${rag.p[1].toFixed(2)}, ${rag.p[4].toFixed(2)})`);
        assert.ok(rag.p[0] > 0.15 && rag.p[0] < 5, `${what}: thrown along it (${rag.p[0].toFixed(2)} m)`);
        assert.ok(top < 2.4, `${what}: not into the sky (${top.toFixed(2)})`);
        assert.ok(rag.hits > 0, `${what}: they land with a thud`);
    }
});

test('The rig ends up where the body is', () => {
    const { ped } = person(1.1, [30000, -42000]);
    const rag = new BodyRagdoll(ped.mesh, { dirX: 0, dirZ: 1, move: 'hook', power: 0.6 });
    const rig = ped.mesh.userData.rig, v = new THREE.Vector3();
    fall(rag, 60, (r) => {
        r.pose();
        ped.mesh.updateMatrixWorld(true);
        for (const [i, j] of [[P.NECK, rig.neck], [P.KN_L, rig.kneeL], [P.KN_R, rig.kneeR], [P.EL_L, rig.elbowL], [P.FT_R, rig.ankleR]]) {
            j.getWorldPosition(v);
            const d = Math.hypot(v.x - r.ox - r.p[i * 3], v.y - r.oy - r.p[i * 3 + 1], v.z - r.oz - r.p[i * 3 + 2]);
            assert.ok(d < 0.2, `joint ${i} off by ${d.toFixed(2)} m`);
        }
    });
});

test('A wall behind them stops them', () => {
    for (let n = 0; n < 6; n++) {
        const { ped } = person(-Math.PI / 2);
        const rag = new BodyRagdoll(ped.mesh, { dirX: 1, dirZ: 0, move: 'kick', power: 1, walls: [{ x: 0.7, z: 0, nx: -1, nz: 0, half: 3 }] });
        let thud = false;
        fall(rag, 60, (r) => { if (r.thud && r.thud.wall) thud = true; });
        for (let i = 0; i < 15; i++) assert.ok(rag.p[i * 3] < 0.72, `point ${i} through it (${rag.p[i * 3].toFixed(2)})`);
        assert.ok(thud, 'heard to hit it');
    }
});

test('Knocked down, they come to rest without a jump, lie there and get up; knocked dead, they stay', () => {
    const { sys, ped } = person(0);
    let thuds = 0;
    sys.onThud = () => thuds++;
    sys.knockDown(ped, 0, -1, 1, undefined, { move: 'cross', power: 1 });
    assert.ok(ped.rag);
    const head = new THREE.Vector3(), was = new THREE.Vector3();
    const at = (o) => { ped.mesh.updateMatrixWorld(true); return ped.mesh.userData.rig.neck.getWorldPosition(o); };
    at(was);
    let jump = 0;
    for (let i = 0; i < 60 * 4 && ped.state === 'downed' && !(ped.ai.getUp > 0); i++) {
        const limp = !!ped.rag;
        sys._time += 1 / 60;
        sys._updateDowned(ped, 1 / 60);
        if (!ped.rag) sys._animate(ped, 1 / 60);
        at(head);
        if (!limp || !ped.rag) jump = Math.max(jump, head.distanceTo(was));
        was.copy(head);
    }
    assert.ok(thuds > 0);
    assert.ok(jump < 0.12, `no snap from limp to lying (${jump.toFixed(3)} m in a frame)`);
    assert.ok(ped.ai.getUp > 0, 'getting up');

    const b = person(0);
    b.ped.hp = 5;
    const r = b.sys.punchPed(b.ped, { dirX: 0, dirZ: -1, damage: 50, knock: 0, move: 'uppercut', power: 1, x: 0, y: 1.6, z: 0 });
    assert.ok(r.knockedOut && b.ped.isDead && b.ped.state === 'ragdoll');
    let rested = 0;
    for (let i = 0; i < 60 * 6 && b.ped.state === 'ragdoll'; i++) b.sys.stepDeadRag(b.ped, 1 / 60, () => rested++);
    assert.equal(b.ped.state, 'dead');
    assert.equal(rested, 1);
    assert.ok(b.ped.ragdollCom.y < 0.5);
});

test('What shoves a loose body shoves this one; what takes it over gets it; shot on the ground they go limp there', () => {
    const { sys, ped } = person(0);
    ped.hp = 5;
    sys.punchPed(ped, { dirX: 0, dirZ: -1, damage: 50, knock: 0, move: 'jab', power: 0, x: 0, y: 1.6, z: 0 });
    for (let i = 0; i < 40; i++) sys.stepDeadRag(ped, 1 / 60);
    const x = ped.ragdollCom.x;
    ped.ragdollVel.x += 6;                      // (a car's tyre: game.html runOverBody)
    for (let i = 0; i < 40; i++) sys.stepDeadRag(ped, 1 / 60);
    assert.ok(ped.ragdollCom.x - x > 0.6, `sent along (${(ped.ragdollCom.x - x).toFixed(2)} m)`);

    const b = person(0);
    b.sys.knockDown(b.ped, 0, -1, 3);
    b.sys._updateDowned(b.ped, 1 / 60);
    b.ped.state = 'ragdoll';                    // hit by a car on the way down: the car's own solver has them
    b.ped.ragdollVel = new THREE.Vector3(0, 5, 0);
    assert.equal(b.sys.stepDeadRag(b.ped, 1 / 60), false);
    assert.equal(b.ped.rag, null);

    const c = person(0);
    c.sys.knockDown(c.ped, 0, -1, 9);
    for (let i = 0; i < 200; i++) { c.sys._updateDowned(c.ped, 1 / 60); if (!c.ped.rag) c.sys._animate(c.ped, 1 / 60); }
    c.sys.startShotDeath(c.ped, { x: 0, y: 0.2, z: -1, dirX: 0, dirY: -1, dirZ: -0.2 });
    assert.equal(c.ped.state, 'ragdoll');
    let top = 0;
    for (let i = 0; i < 200 && c.ped.state === 'ragdoll'; i++) { c.sys.stepDeadRag(c.ped, 1 / 60); top = Math.max(top, c.ped.ragdollCom.y); }
    assert.ok(top < 0.6, `they don't stand up to die (${top.toFixed(2)})`);
});
