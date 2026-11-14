import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FootMotion } from '../../js/game/footMotion.js';

const run = (fm, secs, input, blockX = false) => {
    let steps = 0;
    for (let t = 0; t < secs; t += 1 / 60) {
        const m = fm.update(1 / 60, input);
        if (fm.afterMove(blockX ? 0 : m.dx, m.dz, 1 / 60)) steps++;
    }
    return steps;
};

test('builds up to speed, diagonals are no faster, and it stops', () => {
    const fm = new FootMotion();
    fm.update(1 / 60, { fwd: 1, side: 0, yaw: 0, speed: 7 });
    assert.ok(Math.hypot(fm.vx, fm.vz) < 1, 'not instant');
    run(fm, 1, { fwd: 1, side: 1, yaw: 0, speed: 7 });
    assert.ok(Math.abs(Math.hypot(fm.vx, fm.vz) - 7) < 0.01, 'diagonal at walking speed');
    run(fm, 1, { fwd: 0, side: 0, yaw: 0, speed: 7 });
    assert.equal(Math.hypot(fm.vx, fm.vz), 0);
});

test('footsteps follow distance walked, and a wall stops them', () => {
    const fm = new FootMotion();
    const steps = run(fm, 3, { fwd: 1, side: 0, yaw: 0, speed: 5.2 });
    assert.ok(steps >= 4 && steps <= 6, `steps ${steps}`);   // ~14 m at 2.6 m a step
    const fm2 = new FootMotion();
    // walking straight into a wall along x (yaw -PI/2 faces +x)
    assert.equal(run(fm2, 2, { fwd: 1, side: 0, yaw: -Math.PI / 2, speed: 5 }, true), 0);
});

const step = (fm, secs, input) => {
    for (let t = 0; t < secs; t += 1 / 60) {
        const m = fm.update(1 / 60, input);
        fm.afterMove(m.dx, m.dz, 1 / 60);
    }
};

test('sprinting winds you: a tired sprint is slower and the breathing quicker; it comes back', () => {
    const fm = new FootMotion();
    const sprint = { fwd: 1, side: 0, yaw: 0, speed: 9, running: true };
    step(fm, 2, sprint);
    const fresh = fm.speed;
    const restRate = 1.7;
    step(fm, 14, sprint);
    assert.ok(fm.exertion > 0.9, `winded ${fm.exertion}`);
    assert.ok(fm.speed < fresh * 0.85, `slower ${fm.speed.toFixed(2)} vs ${fresh.toFixed(2)}`);
    assert.ok(fm.breathRate > restRate * 2, 'panting');
    step(fm, 12, { fwd: 0, side: 0, yaw: 0, speed: 9 });
    assert.ok(fm.exertion < 0.1, `got your breath back (${fm.exertion})`);
});

test('hurt: a limp slows you; landings and hits jolt the head, which settles again', () => {
    const fm = new FootMotion();
    fm.hurt = 1;
    step(fm, 2, { fwd: 1, side: 0, yaw: 0, speed: 6 });
    assert.ok(fm.speed < 6 * 0.75, `limping ${fm.speed}`);
    const fm2 = new FootMotion();
    step(fm2, 0.5, { fwd: 0, side: 0, yaw: 0, speed: 6 });
    fm2.land(10);
    step(fm2, 0.08, { fwd: 0, side: 0, yaw: 0, speed: 6 });
    assert.ok(fm2.cam.y < -0.07, `sinks into the knees (${fm2.cam.y.toFixed(3)})`);
    step(fm2, 1.5, { fwd: 0, side: 0, yaw: 0, speed: 6 });
    assert.ok(Math.abs(fm2.cam.y) < 0.02, 'back up');
    fm2.flinch(15);
    step(fm2, 0.06, { fwd: 0, side: 0, yaw: 0, speed: 6 });
    assert.ok(Math.abs(fm2.cam.yaw) + Math.abs(fm2.cam.pitch) + Math.abs(fm2.cam.roll) > 0.01, 'jolted');
    assert.ok(fm2.stagger > 0);
    step(fm2, 2, { fwd: 0, side: 0, yaw: 0, speed: 6 });
    assert.ok(Math.abs(fm2.cam.yaw) < 0.005, 'settles');
});
