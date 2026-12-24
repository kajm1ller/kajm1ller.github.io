import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { KICKS, Kicker, KickLeg, LEG, legPose, solveKnee } from '../../js/game/kick.js';
import { SwingDoor } from '../../js/game/doors.js';
import { PUNCH_MOVES, blowKnock } from '../../js/game/brawl.js';

const run = (k, secs) => { let hit = null; for (let i = 0; i < secs * 60; i++) hit = k.update(1 / 60) || hit; return hit; };
const door = (o = {}) => { const events = []; const d = new SwingDoor(Object.assign({ hu: 0, hv: 0, cu: 1, cv: 0, su: 0, sv: 1, w: 1, onEvent: (e) => events.push(e) }, o)); d.events = events; return d; };

test('a kick lands once, is over in well under a second, and one more press is remembered', () => {
    const k = new Kicker();
    assert.equal(k.request('kick'), 'kick');
    assert.equal(k.request('kick'), null, 'not while the knee is coming up');
    const hit = run(k, 0.3);
    assert.equal(hit.move, 'kick');
    assert.equal(k.request('kick'), 'queued');
    run(k, 0.4);
    assert.ok(k.act && !k.act.hit, 'the next one follows');
    run(k, 1);
    assert.equal(k.act, null);
    assert.equal(k.pose(), null);
});

test('it is one leg hanging off the right hip the whole way through', () => {
    for (const [move, low] of [['kick', false], ['kick', true], ['stomp', false]]) {
        const M = KICKS[move], T = M.w + M.s + M.h + M.r, leg = new KickLeg();
        for (let t = 0; t < T; t += 0.01) {
            const p = legPose(move, t, low);
            assert.ok(p.hip[0] > 0.12 && p.hip[1] < -0.55 && p.hip[2] > -0.15, `${move} hip ${p.hip}`);
            leg.update(p, -0.3);
            const hip = leg.thigh.position, knee = leg.shin.position, ankle = leg.foot.position;
            assert.ok(Math.abs(hip.distanceTo(knee) - LEG.THIGH) < 1e-3 && Math.abs(knee.distanceTo(ankle) - LEG.SHIN) < 1e-3, `${move} at ${t.toFixed(2)}: one length`);
            assert.ok(knee.toArray().concat(leg.foot.quaternion.toArray()).every(Number.isFinite));
        }
    }
    const out = legPose('kick', KICKS.kick.w + KICKS.kick.s + 0.01);
    assert.ok(out.sole[2] < -0.95 && out.n[2] < -0.9, 'sole first, out in front');
});

test('knees bend forward', () => {
    const hip = new THREE.Vector3(0.15, -0.7, 0), ankle = new THREE.Vector3(0.15, -1.2, -0.2);
    assert.ok(solveKnee(hip, ankle).z < -0.25);
});

test('a locked door takes a few kicks, then the frame goes and it never latches again', () => {
    const d = door({ locked: true });
    assert.equal(d.kick(0.5, -0.6, 0.4), 'thud');
    assert.ok(d.shut);
    assert.equal(d.kick(0.5, -0.6, 0.4), 'thud');
    assert.equal(d.kick(0.5, -0.6, 0.4), 'burst');
    let top = 0;
    for (let i = 0; i < 120; i++) { d.step(1 / 60); top = Math.max(top, d.angle); }
    assert.ok(top > 1.5, 'wide open');
    d.swingTo(0, 0.5);
    for (let i = 0; i < 240; i++) d.step(1 / 60);
    assert.ok(!d.shut && d.grab(), 'nothing left to lock');
    assert.deepEqual(d.events.slice(0, 3), ['thud', 'thud', 'burst']);
});

test('a shut door flies open at one kick, away from you whichever way it is hung', () => {
    for (const v of [-0.6, 0.6]) {
        const d = door();
        assert.equal(d.kick(0.5, v, 0.4), 'open');
        for (let i = 0; i < 20; i++) d.step(1 / 60);
        assert.ok(d.at(1)[1] * v < 0, 'to the far side');
    }
});

test('a kick puts people down more often than a punch, most of all at a run', () => {
    const K = PUNCH_MOVES.kick;
    assert.ok(blowKnock(K, { move: 'kick', power: 0 }) > blowKnock(PUNCH_MOVES.cross, { move: 'cross', power: 0 }));
    assert.ok(blowKnock(K, { move: 'kick', power: 1 }) > 0.9);
});
