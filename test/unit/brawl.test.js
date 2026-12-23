import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Brawler, comboNext, findWallAhead, PUNCH_MOVES, swingPower, blowDamage, blowKnock, REST } from '../../js/game/brawl.js';
import { SpatialGrid } from '../../js/game/spatialGrid.js';

const run = (b, until, max = 2) => {
    let landed = null, t = 0;
    while (!landed && t < max) { landed = b.update(1 / 60); t += 1 / 60; if (until && until(b)) break; }
    return { landed, t };
};

test('A fresh click slaps, the next shoves, then punches; after a pause it slaps again', () => {
    assert.equal(comboNext(null, 0), 'slap');
    assert.equal(comboNext('slap', 0.1, {}, 0.1), 'shove');
    assert.equal(comboNext('shove', 0.1, {}, 0.9), 'jab');
    assert.equal(comboNext('jab', 0.1, {}, 0.9), 'cross');
    assert.equal(comboNext('cross', 0.1, {}, 0.9), 'hook');
    assert.equal(comboNext('hook', 0.1, {}, 0.9), 'uppercut');
    assert.equal(comboNext('uppercut', 0.1, {}, 0.9), 'jab', 'round again');
    assert.equal(comboNext('jab', 0.1, {}, 0.1), 'jab', 'now and then a double jab');
    assert.equal(comboNext('cross', 0.1, {}, 0.1), 'uppercut', 'or the cross straight into the uppercut');
    assert.equal(comboNext('hook', 2), 'slap', 'too slow: back to a slap');
    assert.equal(comboNext('stomp', 0.1), 'slap');
    // one hand holding someone: jab, hook from the free one
    assert.equal(comboNext(null, 0, { rearBusy: true }), 'jab');
    assert.equal(comboNext('jab', 0.1, { rearBusy: true }), 'hook');
    assert.equal(comboNext('hook', 0.1, { rearBusy: true }), 'jab');
});

test('A move winds up before the blow lands, and a late click is thrown next', () => {
    const b = new Brawler();
    b.rand = () => 0.9;
    assert.equal(b.request({}), 'slap');
    assert.equal(b.request({}), null, 'mid wind-up a click is ignored');
    const { landed, t } = run(b);
    assert.ok(landed && landed.move === 'slap');
    assert.ok(t > PUNCH_MOVES.slap.w * 0.85, 'it lands after the wind-up');
    assert.equal(b.request({}), 'queued');
    for (let i = 0; i < 90 && b.act && b.act.move === 'slap'; i++) b.update(1 / 60);
    assert.equal(b.act && b.act.move, 'shove', 'the buffered click became a shove');
    run(b);
    for (let i = 0; i < 90 && b.act; i++) b.update(1 / 60);
    b.request({});
    assert.equal(b.act.move, 'jab', 'then the punches');
    run(b);
    for (let i = 0; i < 90 && b.act; i++) b.update(1 / 60);
    b.request({});
    assert.equal(b.act.move, 'cross');
    assert.equal(b.act.hand, 'rear', 'the cross is the other hand');
});

test('There is no charging: a flick of the mouse with a hook puts weight behind it', () => {
    const hook = () => { const b = new Brawler(); b.last = 'cross'; b.sinceEnd = 0.1; b.rand = () => 0.9; return b; };
    const lazy = hook();
    lazy.request({});
    assert.equal(lazy.act.move, 'hook');
    const a = run(lazy);
    assert.equal(a.landed.power, 0, 'no swing, no weight');

    const hard = hook();
    hard.request({});
    // the lead hand's hook goes right on screen: flick right through the wind-up
    for (let i = 0; i < 4; i++) hard.look(80, 0);
    const h = run(hard);
    assert.ok(h.landed.power > 0.9, `a big flick is a full swing (${h.landed.power})`);
    assert.ok(h.t < a.t, 'and it whips out sooner');

    const wrong = hook();
    wrong.request({});
    for (let i = 0; i < 4; i++) wrong.look(-80, 0);
    assert.equal(run(wrong).landed.power, 0, 'flicking against it does nothing');

    const flicked = hook();
    flicked.look(200, 0);          // already flicking as you click
    flicked.request({});
    assert.ok(run(flicked).landed.power > 0.4);

    const walking = new Brawler();
    walking.request({ momentum: 3.5 });
    assert.ok(Math.abs(run(walking).landed.power - 0.5) < 1e-6, 'walking into it counts too');

    const slap = new Brawler();
    slap.request({});
    assert.equal(slap.act.move, 'slap');
    for (let i = 0; i < 4; i++) slap.look(80, 0);    // (the slap goes right on screen too)
    assert.ok(run(slap).landed.power > 0.9, 'a flick puts weight in a slap as well');

    assert.equal(swingPower(1e4, 0), 1);
    const M = PUNCH_MOVES.hook;
    assert.ok(blowDamage(M, { move: 'hook', power: 1 }, 0.5) > 2 * blowDamage(M, { move: 'hook', power: 0 }, 0.5));
    assert.ok(blowKnock(M, { move: 'hook', power: 1 }) > blowKnock(M, { move: 'hook', power: 0 }));
    assert.ok(blowKnock(PUNCH_MOVES.shove, { move: 'shove', chain: 4 }) > blowKnock(PUNCH_MOVES.shove, { move: 'shove', chain: 1 }), 'shove after shove they lose their feet');
});

test('Holding someone, everything comes from the lead hand; stomps when asked', () => {
    const b = new Brawler();
    b.request({ rearBusy: true });
    assert.equal(b.act.move, 'jab');
    assert.equal(b.act.hand, 'lead');
    const p = b.pose({ grip: 'pin' });
    assert.ok(p.legacy.rear && !p.legacy.lead, 'the holding hand keeps its grip pose');
    const c = new Brawler();
    c.request({ stomp: true });
    assert.equal(c.act.move, 'stomp');
    for (let i = 0; i < 10; i++) c.update(1 / 60);
    assert.ok(c.pose({}).leg, 'the leg shows mid-stomp');
});

test('At rest the hands hang at your sides, out of view; a cross reaches past the middle', () => {
    const b = new Brawler();
    for (let i = 0; i < 120; i++) { b.update(1 / 60); b.pose({ dt: 1 / 60 }); }
    const rest = b.pose({ dt: 1 / 60 });
    assert.ok(Math.abs(rest.lead[0] - REST[0]) < 0.02 && Math.abs(rest.rear[0] + REST[0]) < 0.02, 'one each side');
    // below the bottom of the 70 degree view (tan 35 = 0.7)
    for (const h of [rest.lead, rest.rear]) assert.ok(-h[1] / -h[2] > 1.5, `out of sight (${h[1].toFixed(2)}, ${h[2].toFixed(2)})`);
    // covering up brings them into view
    for (let i = 0; i < 60; i++) b.pose({ dt: 1 / 60, blocking: 1 });
    const up = b.pose({ dt: 1 / 60, blocking: 1 });
    assert.ok(-up.lead[1] / -up.lead[2] < 0.7, 'up in front of the face');
    assert.equal(rest.shape.lead[0], 'relaxed');
    b.last = 'jab'; b.sinceEnd = 0.1; b.rand = () => 0.9;
    b.request({});
    assert.equal(b.act.move, 'cross');
    let maxX = -1, minZ = 0, fist = false;
    for (let i = 0; i < 60; i++) {
        b.update(1 / 60);
        const p = b.pose({ dt: 1 / 60 });
        maxX = Math.max(maxX, p.rear[0]); minZ = Math.min(minZ, p.rear[2]);
        if (b.act && b.act.hit) fist = fist || p.shape.rear[1] === 'fist';
    }
    assert.ok(maxX > 0, `the rear fist crosses past the middle (${maxX})`);
    assert.ok(minZ < -0.5, `and reaches well out (${minZ})`);
    assert.ok(fist, 'a fist when it lands');
});

test('Poses stay small and finite through every move', () => {
    for (const opts of [{}, { stomp: true }, { rearBusy: true }]) {
        for (const pre of [null, 'slap', 'shove', 'jab', 'cross', 'hook', 'uppercut']) {
            const b = new Brawler();
            b.last = pre;
            b.sinceEnd = 0.1;
            b.request(opts);
            for (let i = 0; i < 60; i++) {
                b.look(i % 2 ? 30 : -10, 3);
                b.update(1 / 60);
                const p = b.pose({ moving: 1, walkPhase: i * 0.2, dt: 1 / 60 });
                for (const v of [...p.lead, ...p.rear, p.twist]) assert.ok(Number.isFinite(v) && Math.abs(v) < Math.PI, `${b.last} ${v}`);   // (an uppercut's shoulder reaches ~2.52)
            }
        }
    }
});

test('findWallAhead finds the near face of a building and its normal', () => {
    const grid = new SpatialGrid();
    grid.insertStatic('wall', new THREE.Box3(new THREE.Vector3(2, 0, -5), new THREE.Vector3(6, 8, 5)));
    const w = findWallAhead(grid, 0, 0, 1, 0, 0, 3);
    assert.ok(w, 'found');
    assert.ok(Math.abs(w.x - 2) < 1e-6 && Math.abs(w.dist - 2) < 1e-6);
    assert.equal(w.nx, -1);
    assert.equal(findWallAhead(grid, 0, 0, -1, 0, 0, 3), null, 'nothing behind');
    assert.equal(findWallAhead(grid, 0, 0, 1, 0, 0, 1.5), null, 'out of reach');
    grid.insertStatic('kerb', new THREE.Box3(new THREE.Vector3(-3, 0, -1), new THREE.Vector3(-1, 0.2, 1)));
    assert.equal(findWallAhead(grid, 0, 0, -1, 0, 0, 3), null, 'a kerb is no wall');
});
