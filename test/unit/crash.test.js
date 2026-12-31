import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { resolveHit, crushDepth, stepWreck, Rock } from '../../js/game/crashPhysics.js';
import { fineOf, foldField, DeformSet } from '../../js/game/carDeform.js';
import { CrashSystem } from '../../js/game/carCrash.js';
import { buildCarMesh, getCarModel } from '../../js/game/carModels.js';

const body = (o) => Object.assign({ m: 1400, x: 0, z: 0, vx: 0, vz: 0, w: 0, L: 4.5, W: 1.9 }, o);
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg || ''} ${a} ~ ${b}`);
const model = (id, x, z, yaw = 0) => { const M = getCarModel(id), m = buildCarMesh(id, 0x883322).root; return { id: id + z, model: M, mesh: m, position: new THREE.Vector3(x, 0, z), velocity: new THREE.Vector2(), yaw, length: M.length, width: M.width, speed: 0 }; };
const scene = () => new THREE.Scene();

test('a hit keeps momentum, and a heavy car shoves a light one', () => {
    const A = body({ m: 3000, vz: -20 }), B = body({ m: 1000, z: -4.5 });
    const r = resolveHit(A, B, { x: 0, z: -2.25, nx: 0, nz: 1 });
    near(A.m * r.a.z + B.m * r.b.z, 0, 1e-6, 'momentum');
    assert.ok(r.b.dv > r.a.dv * 2.9, 'the light one gets most of it');
    const after = (A.vz + r.a.z) - (B.vz + r.b.z);
    assert.ok(after >= 0 && after < 1.5, `they hardly bounce: ${after}`);
    const e = (m, v) => m * v * v / 2;
    assert.ok(e(A.m, A.vz + r.a.z) + e(B.m, r.b.z) < e(A.m, A.vz) * 0.8, 'the metal takes the energy');
});

test('hit off centre, a car spins; parting cars are left alone', () => {
    const A = body({ vz: -15 }), B = body({ z: -4 });
    const r = resolveHit(A, B, { x: 0.7, z: -2, nx: 0, nz: 1 });
    assert.ok(Math.abs(r.a.w) > 0.2 && Math.abs(r.b.w) > 0.2);
    assert.equal(resolveHit(body({ vz: 5 }), B, { x: 0, z: -2, nx: 0, nz: 1 }).a.dv, 0);
});

test('a parking bump leaves no mark; 35 mph into a wall takes the nose in about as a crash test does', () => {
    assert.equal(crushDepth(1.2), 0);
    const d = crushDepth(15.6);
    assert.ok(d > 0.45 && d < 0.8, `${d}`);
    assert.ok(crushDepth(10, 0) < crushDepth(10, 1));
    assert.ok(crushDepth(60) <= 0.95);
});

test('a wreck scrubs to a stop: sideways sooner than rolling, and its spin dies', () => {
    const run = (vx, vz, spin, lock) => { const w = { vx, vz, spin, lock }, c = { yaw: 0, length: 4.5, width: 1.9 }; let x = 0, z = 0, t = 0; for (; t < 20 && (w.vx || w.vz || w.spin); t += 1 / 60) { stepWreck(w, c, 1 / 60); c.yaw += w.spin / 60; x += w.vx / 60; z += w.vz / 60; } return { d: Math.hypot(x, z), t }; };
    const side = run(12, 0, 0, 0.2), roll = run(0, -12, 0, 0.2);
    assert.ok(side.d > 6 && side.d < 14, `sideways ${side.d}`);
    assert.ok(roll.d > side.d * 1.6, `rolling ${roll.d}`);
    assert.ok(run(0, 0, 5, 0.8).t < 3);
});

test('the body rocks and settles', () => {
    const r = new Rock();
    r.hit(-14, 0);
    let low = 0, t = 0;
    for (; t < 6 && r.on; t += 1 / 60) { r.step(1 / 60); low = Math.min(low, r.pitch); }
    assert.ok(low < -0.08 && low >= -0.3, `nose down ${low}`);
    assert.ok(t < 5 && r.pitch === 0);
});

test('finer panels cover the same metal with no long edges, and come apart into their pieces', () => {
    const { root } = buildCarMesh('civic');
    const area = (g) => { const P = g.attributes.position, idx = g.index, n = idx ? idx.count : P.count, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let s = 0; for (let i = 0; i < n; i += 3) { const [p, q, r] = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k)); a.fromBufferAttribute(P, p); b.fromBufferAttribute(P, q).sub(a); c.fromBufferAttribute(P, r).sub(a); s += b.cross(c).length() / 2; } return s; };
    for (const name of ['sedan_body', 'car_trim']) {
        const o = root.getObjectByName(name), f = fineOf(o.geometry), P = f.geometry.attributes.position;
        near(area(f.geometry), area(o.geometry), 0.01, name);
        let longest = 0;
        const a = new THREE.Vector3(), b = new THREE.Vector3();
        for (let i = 0; i < P.count; i += 3) for (let k = 0; k < 3; k++) longest = Math.max(longest, a.fromBufferAttribute(P, i + k).distanceTo(b.fromBufferAttribute(P, i + (k + 1) % 3)));
        assert.ok(longest < 0.31, `${longest}`);
        assert.ok(f.comps.length > 3);
    }
});

test('a wall folds the nose and spares the cabin; a pole takes a slot out of it', () => {
    const car = { halfL: 2.3, halfW: 0.9, front: -0.9, rear: 1.4, belt: 0.95, roof: 1.42 }, out = {};
    const at = (f, x, y, z) => { out.x = out.y = out.z = 0; f(x, y, z, out); return out.z; };
    const wall = foldField({ x: 0, y: 0.6, z: -2.3, dx: 0, dy: 0, dz: 1, depth: 0.6, width: 3, seed: 1 }, car);
    assert.ok(at(wall, 0, 0.6, -2.3) > 0.45 && at(wall, 0.85, 0.6, -2.3) > 0.45, 'the whole width');
    assert.ok(at(wall, 0, 0.6, -2.3) > at(wall, 0, 0.6, -1.7) && at(wall, 0, 0.6, -1.7) > at(wall, 0, 0.6, -1), 'less further back');
    assert.ok(at(wall, 0, 0.6, 0.3) < 0.03, 'the cabin holds');
    assert.equal(at(wall, 0, 0.6, 2), 0);
    const pole = foldField({ x: 0, y: 0.6, z: -2.3, dx: 0, dy: 0, dz: 1, depth: 0.6, width: 0.3, seed: 1 }, car);
    assert.ok(at(pole, 0, 0.6, -2.3) > 0.4 && at(pole, 0.85, 0.6, -2.3) === 0);
});

test('two cars meeting: both folded, parts on the road, one wrecked; the body shop puts it all back', () => {
    const S = scene(), X = new CrashSystem({ scene: S });
    const a = model('civic', 0, 0, Math.PI), b = model('sedan', 0.3, 12, 0);
    const before = b.mesh.getObjectByName('sedan_body').geometry, off = b._circleOffsets = [1.5, 0, -1.5];
    X._wreck(b, 0, -20, 0);
    for (let i = 0; i < 150; i++) X.update(1 / 60, [a, b], { x: 0, z: 5 });
    assert.ok(X.stats.crashes >= 1 && X.stats.crashes < 6, `${X.stats.crashes}`);
    assert.ok(a.damage > 0.3 && b.damage > 0.3);
    assert.ok(X.wrecks.has(a), 'nobody drives the other any more');
    assert.ok(X.stats.parts > 0, 'something came off');
    assert.ok(off[0] < 1.5, 'its nose is shorter');
    assert.ok(b.position.z > a.position.z + 2.5, 'not through each other');
    const P = b.mesh.getObjectByName('sedan_body').geometry.attributes.position.array;
    assert.ok(P.every(Number.isFinite), 'no holes in it');
    assert.ok(X.bodyDamage(b) > 0);
    assert.equal(X.repair(b), true);
    assert.equal(b.mesh.getObjectByName('sedan_body').geometry, before);
    assert.deepEqual(off, [1.5, 0, -1.5]);
    assert.equal(b.damage, 0);
    assert.equal(b.mesh.getObjectByName('crash_airbag'), undefined);
});

test('a car shoved clear by the push-apart still counts as a crash', () => {
    const X = new CrashSystem({ scene: scene() });
    const a = model('civic', 0, 0), b = model('civic', 0, 12);
    X.update(1 / 60, [a, b], { x: 0, z: 0 });
    for (let i = 0; i < 60 && !X.stats.crashes; i++) {
        b.position.z -= 0.5;
        const gap = b.position.z - a.position.z;
        if (gap < a.length + 0.3) b.position.z = a.position.z + a.length + 0.3 + 0.35;      // (vehicle.js: out again before anyone looks)
        X.update(1 / 60, [a, b], { x: 0, z: 0 });
    }
    assert.equal(X.stats.crashes, 1);
});

test('a wall reported by vehicle.js is a crash once, however long it leans on it', () => {
    const X = new CrashSystem({ scene: scene() }), v = model('hatch', 0, 0);
    let told = 0;
    X.onPlayerImpact = (closing, s, other, d) => { told++; assert.ok(d.wall && d.fwd < 0); };
    for (let i = 0; i < 90; i++) {
        v.wallHit = { closing: i === 5 ? 14 : 0.4, nx: 0, nz: 1, x: 0, z: -2, slide: 0, vx: 0, vz: -14 };
        X.update(1 / 60, [v], { x: 0, z: 0 }, v);
    }
    assert.equal(X.stats.walls, 1);
    assert.equal(told, 1);
    assert.ok(v.airbag && v.steam && v.crashFront > 0.3);
});
