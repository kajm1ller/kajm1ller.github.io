import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrookwoodHouse, wx, wz, HOUSE_CONFIG, PLAN, zoneLight } from '../../js/game/brookwoodHouse.js';

// the shell's footprint as realBuildings draws it (OSM 190032933 grown by its look's `grow`: 1.1)
const ring = [[-118.75, 61.83], [-109.73, 62.05], [-109.51, 47.97], [-119.41, 47.75], [-119.41, 49.29], [-124.58, 49.18], [-124.69, 57.65], [-118.64, 57.76]];
const inside = (x, z) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i], [xj, zj] = ring[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
    }
    return c;
};

test('the rooms fit inside the house footprint', () => {
    // corners of both floors' outlines (plan px)
    for (const [x, y] of [[762, 84], [973, 84], [973, 443], [821, 443], [762, 405], [592, 171.5], [592, 287], [853, 86.8], [762, 133.8]]) {
        assert.ok(inside(wx(x), wz(y)), `${x},${y} -> ${wx(x).toFixed(2)},${wz(y).toFixed(2)}`);
    }
});

test('floors and stairs', () => {
    const h = new BrookwoodHouse({ floor: 10 });
    assert.equal(h.floorAt(wx(785), wz(385), 10), 10);                    // foyer
    assert.equal(h.floorAt(wx(900), wz(300), 10), 10);                    // living room, from below
    assert.equal(h.floorAt(wx(900), wz(300), 10 + HOUSE_CONFIG.F1), 10 + HOUSE_CONFIG.F1);   // the bedroom above it
    const foot = h.floorAt(wx(778), wz(350), 10), mid = h.floorAt(wx(778), wz(306), 11.3), top = h.floorAt(wx(778), wz(262), 12.5);
    assert.ok(foot < mid && mid < top && top <= 10 + HOUSE_CONFIG.F1, `${foot} ${mid} ${top}`);
    // walking up a step at a time never jumps more than a step
    let y = 10;
    for (let sy = 354; sy >= 259; sy -= 2) { const n = h.floorAt(wx(778), wz(sy), y); assert.ok(n - y < 0.3, `${sy}: ${y} -> ${n}`); y = n; }
    assert.ok(Math.abs(y - (10 + HOUSE_CONFIG.F1)) < 0.1);
    assert.equal(h.floorAt(-130, 40, 10), -Infinity);                      // next door
});

test('the front door', () => {
    const h = new BrookwoodHouse({ floor: 1 });
    const d = h.outsideDoor;
    const fwd = { x: 0, y: 0, z: -1 };
    assert.equal(h.prompt({ x: d.x, y: 0.7, z: d.z + 1 }, fwd).side, 'in');
    assert.equal(h.prompt({ x: d.x, y: 0.7, z: d.z + 1 }, { x: 0, y: 0, z: 1 }), null);   // looking away
    assert.equal(h.prompt({ x: d.x, y: 0.7, z: d.z + 5 }, fwd), null);                    // too far
    const inSpot = h.spot('in');
    assert.equal(h.prompt({ x: inSpot.x, y: inSpot.y, z: inSpot.z }, { x: 0, y: 0, z: 1 }).side, 'out');
    assert.ok(h.floorAt(inSpot.x, inSpot.z, inSpot.y) === 1);
    // nothing solid where you're put
    for (const [x0, z0, x1, z1, y0, y1] of h.colliders) {
        assert.ok(!(inSpot.x > x0 - 0.3 && inSpot.x < x1 + 0.3 && inSpot.z > z0 - 0.3 && inSpot.z < z1 + 0.3 && y0 < 1.8 && y1 > 0.1), 'collider at the inside spot');
    }
});

test('the player (0.8 m wide) walks from the front door up the stairs into the upstairs hall', () => {
    const h = new BrookwoodHouse({ floor: 0 }), R = 0.4;
    const s = h.spot('in');
    let y = s.y, z = s.z;
    const end = wz(235);   // the upstairs hall
    for (; z > end; z -= 0.05) {
        y = h.floorAt(s.x, z, y);
        assert.ok(y > -Infinity, `off the floor at z ${z.toFixed(2)}`);
        for (const [x0, z0, x1, z1, y0, y1] of h.colliders) {
            const hit = s.x + R > x0 && s.x - R < x1 && z + R > z0 && z - R < z1 && y + 1.8 > y0 && y + 0.1 < y1;
            assert.ok(!hit, `blocked at z ${z.toFixed(2)}, y ${y.toFixed(2)} by [${[x0, z0, x1, z1, y0, y1].map((v) => v.toFixed(2))}]`);
        }
    }
    assert.ok(Math.abs(y - HOUSE_CONFIG.F1) < 0.01, `ended at ${y}`);
});

test('every doorway fits the player (0.8 m wide) through it', () => {
    const h = new BrookwoodHouse({ floor: 0 }), R = 0.4;
    const { WALLS1, WALLS2 } = PLAN();
    for (const [walls, base] of [[WALLS1, 0], [WALLS2, HOUSE_CONFIG.F1]]) {
        for (const [x0, y0, x1, y1, open = []] of walls) {
            for (const [a, b, kind] of open) {
                if (kind !== 'door') continue;
                const m = (a + b) / 2, x = x0 === x1 ? wx(x0) : wx(m), z = x0 === x1 ? wz(m) : wz(y0);
                for (const [c0, d0, c1, d1, e0, e1] of h.colliders) {
                    const hit = x + R > c0 && x - R < c1 && z + R * 0.2 > d0 && z - R * 0.2 < d1 && base + 1.8 > e0 && base + 0.1 < e1;
                    if (x0 !== x1) assert.ok(!hit, `door ${a}-${b} on the wall at y ${y0} is blocked`);
                    const hit2 = x + R * 0.2 > c0 && x - R * 0.2 < c1 && z + R > d0 && z - R < d1 && base + 1.8 > e0 && base + 0.1 < e1;
                    if (x0 === x1) assert.ok(!hit2, `door ${a}-${b} on the wall at x ${x0} is blocked`);
                }
            }
        }
    }
});

test('stepping through any doorway keeps you on the floor you are on (never dropped to the one below)', () => {
    const h = new BrookwoodHouse({ floor: 0 });
    const { WALLS1, WALLS2 } = PLAN();
    for (const [walls, level] of [[WALLS1, 0], [WALLS2, HOUSE_CONFIG.F1]]) {
        for (const [x0, y0, x1, y1, open = []] of walls) {
            for (const [a, b, kind] of open) {
                if (kind !== 'door' && kind !== 'open') continue;
                const m = (a + b) / 2;
                for (let d = -14; d <= 14; d += 0.5) {   // plan px across the wall, through the doorway
                    const x = x0 === x1 ? wx(x0 + d) : wx(m), z = x0 === x1 ? wz(m) : wz(y0 + d);
                    const f = h.floorAt(x, z, level);
                    assert.equal(f, level, `door ${a}-${b} on the wall (${x0},${y0})-(${x1},${y1}), ${d} px across: floor ${f}`);
                }
            }
        }
    }
});

test("Kaj's room: in through the door to the middle of the room without walking into the furniture", () => {
    const h = new BrookwoodHouse({ floor: 0 }), R = 0.4, F = HOUSE_CONFIG.F1;
    // through the doorway, turning in before the dresser beside it, then on to the middle of the room
    const pts = [[835, 177.5], [868, 177.5], [870, 162], [905, 156]];
    const path = (t) => { const k = Math.min(2.999, t * 3), i = Math.floor(k), f = k - i, [a, b] = [pts[i], pts[i + 1]]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
    for (let t = 0; t <= 1; t += 0.01) {
        const [sx, sy] = path(t), x = wx(sx), z = wz(sy);
        assert.equal(h.floorAt(x, z, F), F, `floor at ${sx},${sy}`);
        for (const [x0, z0, x1, z1, y0, y1] of h.colliders) {
            const hit = x + R > x0 && x - R < x1 && z + R > z0 && z - R < z1 && F + 1.8 > y0 && F + 0.1 < y1;
            assert.ok(!hit, `blocked at plan ${sx.toFixed(1)},${sy.toFixed(1)} by [${[x0, z0, x1, z1, y0, y1].map((v) => v.toFixed(2))}]`);
        }
    }
});

test("Kaj's bed: you can sleep in it, and you get up beside it", () => {
    const h = new BrookwoodHouse({ floor: 0 }), R = 0.4, F = HOUSE_CONFIG.F1;
    const w = h.wakeSpot();
    assert.equal(h.floorAt(w.x, w.z, w.y), F);
    for (const [x0, z0, x1, z1, y0, y1] of h.colliders) {
        assert.ok(!(w.x + R > x0 && w.x - R < x1 && w.z + R > z0 && w.z - R < z1 && F + 1.8 > y0 && F + 0.1 < y1), 'something solid where you get up');
    }
    // standing there, facing the bed: "Sleep"; facing away: nothing; downstairs: nothing
    const dir = { x: -Math.sin(w.yaw), y: 0, z: -Math.cos(w.yaw) };
    assert.equal(h.bedPrompt({ x: w.x, y: F, z: w.z }, dir).side, 'bed');
    assert.equal(h.bedPrompt({ x: w.x, y: F, z: w.z }, { x: -dir.x, y: 0, z: -dir.z }), null);
    assert.equal(h.bedPrompt({ x: w.x, y: 0, z: w.z }, dir), null);
});

test('lights: a switch in every room, in that room; dark at night unless switched on; saved state flips', () => {
    const h = new BrookwoodHouse({ floor: 1 });
    h.build();
    assert.ok(h.switches.length >= 12);
    for (const sw of h.switches) {
        // a step in front of the switch is in its own room (on its floor)
        const p = sw.g.position, x = p.x + sw.n[0] * 0.3, z = p.z + sw.n[1] * 0.3;
        const f = h.floorAt(x, z, sw.base + 0.1);
        assert.ok(Math.abs(f - sw.base) < 0.05, `switch ${sw.g.name} isn't over its floor`);
        assert.equal(h._zonesOf([x, sw.base + 1, z, x, sw.base + 1, z, x, sw.base + 1, z], 'plain')[0], sw.zone, sw.g.name);
    }
    const day = zoneLight(0, true, 0), night = zoneLight(1, true, 0), lit = zoneLight(1, true, 1);
    assert.ok(day[0] > 0.95 && night[0] < 0.1 && lit[0] > 0.75 && lit[0] > lit[2]);   // (a lit room at night: warm)
    assert.ok(zoneLight(0, false, 0)[1] < day[1]);                                    // (no windows: dimmer by day)
    const was = h.lights[9];
    assert.equal(h.toggleLight(9), !was);
    assert.ok(h.switchPrompt({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }) === null);  // (not inside: nothing)
});
