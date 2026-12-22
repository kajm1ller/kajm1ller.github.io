import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AirWeapons, AIR_WEAPONS, airLoadout, pickLockTarget, segmentPointDistance, interceptPoint, turnToward, fullAmmo } from '../../js/game/airWeapons.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

test('only the fighter and the military helicopter are armed', () => {
    assert.ok(airLoadout('fighter'));
    assert.ok(airLoadout('military'));
    for (const t of ['cub', 'biplane', 'twin', 'bizjet', 'light', 'rescue', 'news']) assert.equal(airLoadout(t), null);
    for (const lo of Object.values(AIR_WEAPONS)) {
        assert.ok(lo.some((w) => w.kind === 'gun'), 'an explosive gun');
        assert.ok(lo.some((w) => w.kind === 'missile'), 'lock-on missiles');
    }
});

test('the lock picks what is nearest the middle of the cone, in range', () => {
    const o = V(0, 100, 0), dir = V(0, 0, -1);
    const a = { key: 'a', pos: V(30, 100, -300) };     // ~5.7 deg off
    const b = { key: 'b', pos: V(2, 100, -400) };      // ~0.3 deg off
    const far = { key: 'far', pos: V(0, 100, -5000) };
    const behind = { key: 'behind', pos: V(0, 100, 300) };
    const got = pickLockTarget(o, dir, [a, b, far, behind], 0.2, 3000);
    assert.equal(got.target.key, 'b');
    assert.equal(pickLockTarget(o, dir, [far, behind], 0.2, 3000), null);
    assert.equal(pickLockTarget(o, dir, [a], 0.05, 3000), null, 'outside a narrow cone');
    assert.equal(pickLockTarget(o, dir, [a, b], 0.2, 3000, (t) => t.key === 'b').target.key, 'a', 'skip moves on to the next');
});

test('segment distance and intercept', () => {
    assert.equal(segmentPointDistance(V(0, 0, 0), V(10, 0, 0), V(5, 3, 0)), 3);
    assert.equal(segmentPointDistance(V(0, 0, 0), V(10, 0, 0), V(13, 4, 0)), 5);
    const p = interceptPoint(V(0, 0, 0), 100, V(0, 0, -100), V(50, 0, 0));
    assert.ok(Math.abs(p.x - 50) < 1e-9 && Math.abs(p.z + 100) < 1e-9, 'leads a crossing target by its time to go');
});

test('turnToward is rate limited and stays unit length', () => {
    const d = V(0, 0, -1);
    turnToward(d, V(1, 0, 0), 0.1);
    assert.ok(Math.abs(d.length() - 1) < 1e-9);
    assert.ok(Math.abs(Math.acos(d.dot(V(0, 0, -1))) - 0.1) < 1e-6);
    turnToward(d, V(1, 0, 0), 10);
    assert.ok(d.distanceTo(V(1, 0, 0)) < 1e-9);
});

function rig(targets) {
    const impacts = [];
    const scene = new THREE.Scene();
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.5), mat = new THREE.MeshBasicMaterial();
    const aw = new AirWeapons({
        scene, missileGeo: geo, missileMat: mat, rocketMat: mat, tracerGeo: geo, tracerMat: mat,
        raycastWorld: () => null, groundY: () => 0,
        targets: () => targets, onImpact: (p, w, t) => impacts.push({ p: p.clone(), w, t })
    });
    return { aw, impacts };
}

test('a locked missile homes onto a crossing plane', () => {
    const tgt = { key: 'jet', pos: V(0, 300, -900), r: 5, air: true };
    const { aw, impacts } = rig([tgt]);
    const v = { aircraftType: 'fighter', onGround: false, speed: 200 };
    aw.select(v, 'aam');
    const ctl = { trigger: false, origin: V(0, 300, 0), dir: V(0, 0, -1), vel: V(0, 0, -200) };
    for (let i = 0; i < 70; i++) { aw.tick(v, 1 / 60, ctl); aw.update(1 / 60); }
    assert.ok(aw.lock.locked, 'locks after lockTime');
    aw.queue(v);
    aw.tick(v, 1 / 60, { ...ctl, trigger: true });
    assert.equal(aw.stateOf(v).ammo.aam, AIR_WEAPONS.fighter[1].ammo - 1);
    // the target breaks right at 150 m/s
    for (let i = 0; i < 600 && !impacts.length; i++) {
        tgt.pos.x += 150 / 60;
        aw.update(1 / 60);
    }
    assert.equal(impacts.length, 1);
    assert.equal(impacts[0].t, tgt, 'it went off on its target');
});

test('guns fire held, missiles once a click, rearm on the ground', () => {
    const { aw, impacts } = rig([]);
    const v = { aircraftType: 'military', onGround: false, speed: 30 };
    const ctl = { trigger: true, origin: V(0, 50, 0), dir: V(0, -0.5, -1).normalize(), vel: V(0, 0, 0) };
    for (let i = 0; i < 60; i++) { aw.tick(v, 1 / 60, ctl); aw.update(1 / 60); }
    const s = aw.stateOf(v);
    assert.ok(300 - s.ammo.chaingun >= 9, 'about ten rounds a second');
    for (let i = 0; i < 120; i++) aw.update(1 / 60);
    assert.ok(impacts.length > 5 && impacts.every((h) => h.w.id === 'chaingun'), 'rounds burst on the ground');
    aw.select(v, 'atgm');
    aw.queue(v);
    for (let i = 0; i < 180; i++) aw.tick(v, 1 / 60, ctl);
    assert.equal(s.ammo.atgm, 7, 'one missile for one held click');
    assert.equal(aw.cycle(v), 'YOUR GUN');
    assert.equal(aw.selected(v), null);
    v.onGround = true; v.speed = 0;
    for (let i = 0; i < 200; i++) aw.tick(v, 1 / 60, { ...ctl, trigger: false });
    assert.deepEqual(s.ammo, fullAmmo(airLoadout('military')));
});
