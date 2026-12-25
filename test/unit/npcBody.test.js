import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY, arms, cycleLength, gait, glanceAt, head, newBody, settle, spring, stand } from '../../js/game/npcBody.js';

const joint = () => ({ rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, position: { x: 0, y: 0, z: 0 } });
const rig = () => Object.fromEntries(['body', 'torso', 'neck', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'].map((k) => [k, joint()]));
/** Where an ankle is, ahead and up. */
const ankle = (r, s) => {
    const a = r[`leg${s}`].rotation.x, b = a + r[`knee${s}`].rotation.x;
    return { f: -Math.sin(a) * BODY.THIGH - Math.sin(b) * BODY.SHIN, y: BODY.HIP + r.body.position.y - Math.cos(a) * BODY.THIGH - Math.cos(b) * BODY.SHIN };
};

test('a foot on the ground stays where it landed, walking or running', () => {
    for (const v of [0.6, 1.3, 1.6, 3.2, 5]) {
        const r = rig(), C = cycleLength(v), at = [];
        for (let i = 0; i <= 200; i++) { const x = i / 200 * C; gait(r, i / 200 * Math.PI * 2, v); const a = ankle(r, 'L'); at.push({ x: x + a.f, y: a.y }); }
        const down = at.filter((p) => p.y < BODY.ANKLE + 0.006);
        assert.ok(down.length > 20, `${v} m/s: down for ${down.length}`);
        // (it lands once a cycle: the ones either side of a wrap are a cycle apart)
        const xs = down.map((p) => ((p.x % C) + C) % C).sort((p, q) => p - q);
        let gap = xs[0] + C - xs[xs.length - 1];
        for (let i = 1; i < xs.length; i++) gap = Math.max(gap, xs[i] - xs[i - 1]);
        assert.ok(C - gap < 0.06, `${v} m/s: slid ${(C - gap).toFixed(3)} m`);
        assert.ok(Math.min(...at.map((p) => p.y)) > BODY.ANKLE - 0.03, `${v} m/s: through the ground`);
        assert.ok(Math.max(...at.map((p) => p.y)) > (v > 3 ? 0.25 : 0.09), `${v} m/s: never lifted`);
    }
});

test('knees never bend backwards, and a walk joins up with itself', () => {
    const r = rig();
    for (let v = 0.1; v < 7; v += 0.3) for (let i = 0; i < 60; i++) { gait(r, i / 60 * Math.PI * 2, v); assert.ok(r.kneeL.rotation.x >= 0 && r.kneeR.rotation.x >= 0 && r.kneeL.rotation.x < 2.6); }
    gait(r, 0, 1.3); const a = r.legL.rotation.x; gait(r, Math.PI * 2 - 1e-6, 1.3);
    assert.ok(Math.abs(a - r.legL.rotation.x) < 1e-3);
});

test('standing, the feet stay flat on the ground; turning lifts them in turn', () => {
    const r = rig(), B = newBody(12.3);
    let yaw = 0, left = 0, right = 0;
    for (let i = 0; i < 900; i++) {
        if (i > 600) yaw += 2 / 60;
        stand(r, B, i / 60, 1 / 60, yaw);
        const l = ankle(r, 'L').y, q = ankle(r, 'R').y;
        if (i < 600) assert.ok(Math.abs(l - BODY.ANKLE) < 0.02 && Math.abs(q - BODY.ANKLE) < 0.02);
        else { left = Math.max(left, l); right = Math.max(right, q); assert.ok(Math.min(l, q) < BODY.ANKLE + 0.03); }
    }
    assert.ok(left > 0.09 && right > 0.09);
});

test('springs settle however long the step, and no joint jumps', () => {
    for (const dt of [1 / 144, 1 / 60, 0.1, 0.3]) { const s = [0, 0]; for (let t = 0; t < 4; t += dt) spring(s, 0, 1, 12, 0.8, dt); assert.ok(Math.abs(s[0] - 1) < 0.02, `dt ${dt}`); }
    const r = rig(), B = newBody(3);
    let was = null;
    for (let i = 0; i < 1200; i++) {
        const talking = Math.floor(i / 200) % 2 === 1;
        r.torso.rotation.set(0, 0, 0);
        stand(r, B, i / 60, 1 / 60, 0);
        arms(r, B, i / 60, 1 / 60, talking, { listen: !talking });
        settle(r, B, 1 / 60);
        const h = head(B, 0, 0, 0, 1 / 60), now = [r.shoulderL.rotation.x, r.shoulderR.rotation.z, r.elbowR.rotation.x, h[2]];
        if (was) now.forEach((x, k) => assert.ok(Math.abs(x - was[k]) < 0.2, `joint ${k} jumped ${x - was[k]}`));
        was = now;
    }
});

test('glances are held, not swept', () => {
    let still = 0;
    for (let i = 1; i < 2000; i++) if (Math.abs(glanceAt(i / 60, 0.4) - glanceAt((i - 1) / 60, 0.4)) < 1e-6) still++;
    assert.ok(still > 1500, `${still}`);
});
